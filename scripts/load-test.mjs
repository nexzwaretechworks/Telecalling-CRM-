#!/usr/bin/env node
/**
 * Controlled load test on a throwaway copy. Never point it at real data: it creates its own database (nexzware_perf),
 * its own API and worker on port 4200, synthetic enquiries marked PERF-, and drops all of it at the end.
 *
 *   npm run test:performance -- [--sizes=1000,10000,50000,100000] [--users=10,25,50,100,250] [--seconds=20] [--keep]
 *
 * Each virtual user has its own session (the API limits requests per person) and waits 1 second between actions, about
 * the pace of a busy telecaller. Mix per action: dashboard 20%, enquiry list 25%, search 15%, follow-ups today 15%,
 * enquiry detail 15%, notifications 10%. The load stops rising when errors pass 5% or P95 passes 10 seconds.
 */
/* global performance, AbortSignal, setInterval, clearInterval */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* optional */ }
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const SIZES = arg('sizes', '1000,10000,50000,100000').split(',').map(Number), USERS = arg('users', '10,25,50,100,250').split(',').map(Number);
const SECONDS = Number(arg('seconds', '20')), KEEP = process.argv.includes('--keep'), PORT = 4200, THINK_MS = 1000;
const base = new URL(process.env.DATABASE_URL), perf = new URL(base); perf.pathname = '/nexzware_perf';
const redisUrl = `${(process.env.REDIS_URL ?? 'redis://localhost:6379').replace(/\/\d+$/, '')}/8`;
if (process.env.NODE_ENV === 'production') { console.error('Refused: the load test never runs with NODE_ENV=production.'); process.exit(1); }
if (!['localhost', '127.0.0.1', '::1'].includes(base.hostname)) { console.error('Refused: the load test only runs against a local PostgreSQL server.'); process.exit(1); }

const env = { ...process.env, NODE_ENV: 'development', DATABASE_URL: perf.toString(), REDIS_URL: redisUrl, API_PORT: String(PORT), API_URL: `http://localhost:${PORT}`, APP_URL: 'http://localhost:3200', TELEPHONY_PROVIDER: 'mock', MESSAGING_LIVE: 'false', DEMO_LOGIN: 'false', AI_PROVIDER: 'none', STORAGE_LOCAL_PATH: path.join(os.tmpdir(), 'nexzware-perf-storage') };
Object.assign(process.env, env);
const sql = async (url, q, params) => { const c = new pg.Client({ connectionString: url.toString() }); await c.connect(); try { return (await c.query(q, params)).rows; } finally { await c.end(); } };
const maint = new URL(base); maint.pathname = '/postgres';
const kids = [];
const stopAll = () => { for (const p of kids) if (p.exitCode === null) { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' }); else p.kill('SIGTERM'); } };

async function setup() {
  if ((await sql(maint, `SELECT 1 FROM pg_database WHERE datname = 'nexzware_perf'`)).length) await sql(maint, 'DROP DATABASE nexzware_perf WITH (FORCE)');
  await sql(maint, 'CREATE DATABASE nexzware_perf');
  execFileSync('npx', ['--no-install', 'prisma', 'migrate', 'deploy'], { cwd: path.join(root, 'packages/database'), env, stdio: 'pipe', shell: process.platform === 'win32' });
  const { Redis } = await import('ioredis'); const r = new Redis(redisUrl); await r.flushdb(); r.disconnect();
  const domain = await import('../packages/domain/dist/index.js');
  const deps = domain.createDeps();
  const { org, roles } = await domain.createOrganization(deps.deps.prisma, { name: 'Perf Org', slug: 'perf-org' });
  const max = Math.max(...USERS), people = [];
  for (let i = 0; i < max; i++) {
    const role = i % 5 === 0 ? 'MANAGEMENT' : 'TELECALLER';
    const u = await deps.deps.prisma.user.create({ data: { organizationId: org.id, roleId: roles[role], email: `perf${i}@perf.invalid`, name: `Perf User ${i}`, passwordHash: 'unset' } });
    await deps.deps.prisma.employee.create({ data: { organizationId: org.id, userId: u.id, code: `PERF-E${i}`, status: 'AVAILABLE' } });
    const s = await domain.auth.createSession(deps.deps, u.id, org.id, { ip: '127.0.0.1' });
    people.push({ id: u.id, role, token: s.token, csrf: s.csrfToken });
  }
  return { org, deps, domain, people };
}

/** Grows the enquiry table to n rows with plain SQL. Codes PERF-..., numbers +91 10 9..., spread over the telecallers. */
async function growTo(orgId, people, n) {
  const have = Number((await sql(perf, 'SELECT count(*) n FROM leads'))[0].n);
  if (have >= n) return;
  const callers = people.filter((p) => p.role === 'TELECALLER').map((p) => p.id);
  const t = performance.now();
  await sql(perf, `
    INSERT INTO leads (id, organization_id, code, name, phone, city, status, assigned_to_id, created_at, updated_at, tags)
    SELECT gen_random_uuid(), $1, 'PERF-' || lpad(g::text, 7, '0'), (ARRAY['Arun','Divya','Karthik','Meena','Suresh','Lakshmi','Vijay','Priya'])[1 + g % 8] || ' ' || g,
      '+91109' || lpad(g::text, 7, '0'), (ARRAY['Chennai','Coimbatore','Madurai','Bengaluru'])[1 + g % 4],
      (ARRAY['NEW','CONTACTED','INTERESTED','FOLLOW_UP','NOT_INTERESTED','CONVERTED']::"LeadStatus"[])[1 + g % 6], ($3::uuid[])[1 + g % array_length($3::uuid[], 1)],
      now() - (g % 365) * interval '1 day', now(), ARRAY[]::text[]
    FROM generate_series($2::int + 1, $4::int) g`, [orgId, have, callers, n]);
  // One open follow-up for every fifth new enquiry, due within the next two weeks.
  await sql(perf, `
    INSERT INTO follow_ups (id, organization_id, code, lead_id, assigned_to_id, due_at, status, updated_at)
    SELECT gen_random_uuid(), organization_id, 'PERF-F' || code, id, assigned_to_id, now() + (random() * 14) * interval '1 day', 'PENDING', now()
    FROM leads WHERE code > 'PERF-' || lpad($1::text, 7, '0') AND right(code, 1) IN ('0','5')`, [have]);
  await sql(perf, 'ANALYZE leads; ANALYZE follow_ups');
  console.log(`  dataset: ${n.toLocaleString('en-IN')} enquiries (+${(n - have).toLocaleString('en-IN')} in ${((performance.now() - t) / 1000).toFixed(1)} s)`);
}

const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0);
async function level(people, users, leadIds) {
  const lat = [], per = {}, errors = { http: 0, rateLimited: 0, network: 0 }, end = Date.now() + SECONDS * 1000;
  const conns = [], active = [];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const action = () => { const r = Math.random(); return r < 0.2 ? ['dashboard', 'home'] : r < 0.45 ? ['list', `leads?page=${1 + Math.floor(Math.random() * 20)}&pageSize=25`] : r < 0.6 ? ['search', `leads?search=${pick(['Arun', 'Meena', 'Chennai', '1234', 'Priya 9'])}`] : r < 0.75 ? ['follow-ups', 'follow-ups?view=today'] : r < 0.9 ? ['detail', `leads/${pick(leadIds)}`] : ['notifications', 'notifications'] };
  const vu = async (p) => {
    while (Date.now() < end) {
      const [kind, url] = action(), t = performance.now();
      try {
        const r = await fetch(`http://localhost:${PORT}/api/v1/${url}`, { headers: { Cookie: `nx_session=${p.token}`, 'X-CSRF-Token': p.csrf }, signal: AbortSignal.timeout(30_000) });
        await r.arrayBuffer();
        const ms = performance.now() - t; lat.push(ms); (per[kind] ??= []).push(ms);
        // 404 on detail is expected when a manager-only enquiry is opened by a telecaller; it is still a served request.
        if (r.status === 429) errors.rateLimited++; else if (r.status >= 500 || (r.status >= 400 && !(kind === 'detail' && r.status === 404))) errors.http++;
      } catch { errors.network++; }
      await new Promise((ok) => setTimeout(ok, THINK_MS * (0.5 + Math.random())));
    }
  };
  const sampler = setInterval(async () => { try { const [row] = await sql(maint, `SELECT count(*) n, count(*) FILTER (WHERE state = 'active' AND pid <> pg_backend_pid()) a FROM pg_stat_activity WHERE datname = 'nexzware_perf'`); conns.push(Number(row.n)); active.push(Number(row.a)); } catch { /* ignore */ } }, 500);
  const cpu0 = procStats(), pg0 = pgCpu(), t0 = performance.now();
  await Promise.all(people.slice(0, users).map(vu));
  clearInterval(sampler);
  const wall = (performance.now() - t0) / 1000, cpu1 = procStats(), pg1 = pgCpu();
  lat.sort((a, b) => a - b);
  const total = lat.length + errors.network, failed = errors.http + errors.network + errors.rateLimited;
  return {
    users, requests: total, throughput: +(total / wall).toFixed(1), avg: +(lat.reduce((s, x) => s + x, 0) / (lat.length || 1)).toFixed(1),
    p50: +pct(lat, 50).toFixed(1), p95: +pct(lat, 95).toFixed(1), p99: +pct(lat, 99).toFixed(1), errorRate: +((failed / (total || 1)) * 100).toFixed(2), errors,
    byKind: Object.fromEntries(Object.entries(per).map(([k, v]) => { v.sort((a, b) => a - b); return [k, { n: v.length, p95: +pct(v, 95).toFixed(1) }]; })),
    dbConnectionsMax: Math.max(0, ...conns), dbActiveAvg: active.length ? +(active.reduce((t, x) => t + x, 0) / active.length).toFixed(1) : null, apiCpuPercent: cpu0 && cpu1 ? +(((cpu1.cpu - cpu0.cpu) / wall) * 100 / os.cpus().length).toFixed(1) : null, apiMemoryMB: cpu1 ? Math.round(cpu1.mem / 1048576) : null,
    apiCores: cpu0 && cpu1 ? +((cpu1.cpu - cpu0.cpu) / wall).toFixed(2) : null, postgresCores: pg0 !== null && pg1 !== null ? +((pg1 - pg0) / wall).toFixed(2) : null,
  };
}

/** CPU seconds used by all PostgreSQL server processes on this machine. */
function pgCpu() {
  try {
    if (process.platform === 'win32') return Number(execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process postgres -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum'], { encoding: 'utf8' }).trim());
    return execFileSync('ps', ['-C', 'postgres', '-o', 'time='], { encoding: 'utf8' }).trim().split(/\s+/).reduce((t, x) => { const [h, m, sec] = x.split(':').map(Number); return t + h * 3600 + m * 60 + sec; }, 0);
  } catch { return null; }
}
/** CPU seconds and memory of the API process (Windows: PowerShell; elsewhere: ps). */
let apiPid = 0;
function procStats() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('powershell', ['-NoProfile', '-Command', `$p = Get-CimInstance Win32_Process -Filter "ParentProcessId=${apiPid} or ProcessId=${apiPid}" | Where-Object { $_.Name -eq 'node.exe' } | Select-Object -First 1; $g = Get-Process -Id $p.ProcessId; "$($g.CPU) $($g.WorkingSet64)"`], { encoding: 'utf8' }).trim().split(' ');
      return { cpu: Number(out[0]), mem: Number(out[1]) };
    }
    const [cpu, rss] = execFileSync('ps', ['-o', 'time=,rss=', '-p', String(apiPid)], { encoding: 'utf8' }).trim().split(/\s+/);
    const [h, m, s] = cpu.split(':').map(Number); return { cpu: h * 3600 + m * 60 + s, mem: Number(rss) * 1024 };
  } catch { return null; }
}

async function waitReady() {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://localhost:${PORT}/api/v1/health/ready`)).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  throw new Error('The API did not start. See .e2e-logs/perf-api.log');
}

const results = [];
try {
  console.log(`Load test: datasets ${SIZES.join(', ')}; users ${USERS.join(', ')}; ${SECONDS} s per level; ${os.cpus().length} CPU cores, ${Math.round(os.totalmem() / 1073741824)} GB RAM.`);
  const { org, deps, people } = await setup();
  fs.mkdirSync(path.join(root, '.e2e-logs'), { recursive: true });
  const api = spawn('node', [...(process.env.API_NODE_ARGS ? process.env.API_NODE_ARGS.split(' ') : []), 'apps/api/dist/main.js'], { cwd: root, env, stdio: ['ignore', fs.openSync(path.join(root, '.e2e-logs/perf-api.log'), 'w'), fs.openSync(path.join(root, '.e2e-logs/perf-api.log'), 'a')] });
  const worker = spawn('node', ['apps/worker/dist/main.js'], { cwd: root, env, stdio: ['ignore', fs.openSync(path.join(root, '.e2e-logs/perf-worker.log'), 'w'), 'ignore'] });
  kids.push(api, worker); apiPid = api.pid;
  await waitReady();
  for (const size of SIZES) {
    await growTo(org.id, people, size);
    const leadIds = (await sql(perf, 'SELECT id FROM leads ORDER BY random() LIMIT 500')).map((r) => r.id);
    for (const users of USERS) {
      const r = await level(people, users, leadIds);
      results.push({ size, ...r });
      console.log(`  ${String(size).padStart(6)} enquiries, ${String(users).padStart(3)} users: ${r.requests} req, ${r.throughput} req/s, avg ${r.avg} ms, P95 ${r.p95} ms, P99 ${r.p99} ms, errors ${r.errorRate}% (429: ${r.errors.rateLimited}), DB conns ${r.dbConnectionsMax} (busy avg ${r.dbActiveAvg}), API ${r.apiCores} cores, API mem ${r.apiMemoryMB} MB`);
      if (r.errorRate > 5 || r.p95 > 10_000) { console.log(`  stopping: the copy is unstable at ${users} users on ${size} enquiries`); break; }
    }
  }
  // Background job delay: 30 follow-ups due 20 seconds from now; measure how late the worker delivers their reminders.
  const due = new Date(Date.now() + 20_000), owners = people.filter((p) => p.role === 'TELECALLER').slice(0, 30);
  const leads = await sql(perf, `SELECT DISTINCT ON (assigned_to_id) id, assigned_to_id FROM leads WHERE assigned_to_id = ANY($1) ORDER BY assigned_to_id, code`, [owners.map((o) => o.id)]);
  const made = [], refused = {};
  for (const l of leads) {
    const o = owners.find((x) => x.id === l.assigned_to_id);
    const r = await fetch(`http://localhost:${PORT}/api/v1/follow-ups`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `nx_session=${o.token}`, 'X-CSRF-Token': o.csrf }, body: JSON.stringify({ leadId: l.id, dueAt: due.toISOString() }) });
    if (r.ok) made.push((await r.json()).id); else { const t = (await r.text()).slice(0, 160); refused[t] = (refused[t] ?? 0) + 1; }
  }
  if (Object.keys(refused).length) console.log('  follow-ups refused:', refused);
  await new Promise((r) => setTimeout(r, 45_000));
  const d = await sql(perf, `SELECT count(*) FILTER (WHERE sent_at IS NOT NULL)::int AS sent, count(*)::int AS n, avg(extract(epoch FROM sent_at - fire_at))::float AS avg, max(extract(epoch FROM sent_at - fire_at))::float AS max FROM reminders WHERE kind = 'DUE' AND follow_up_id = ANY($1::uuid[])`, [made]);
  const job = { followUps: made.length, reminders: d[0].n, delivered: d[0].sent, avgDelaySec: d[0].avg && +d[0].avg.toFixed(2), maxDelaySec: d[0].max && +d[0].max.toFixed(2) };
  console.log(`  reminder delivery: ${job.delivered} of ${job.reminders} due reminders sent; average ${job.avgDelaySec} s, worst ${job.maxDelaySec} s after their time`);
  const dbSize = (await sql(perf, `SELECT pg_size_pretty(pg_database_size('nexzware_perf')) s`))[0].s;
  console.log(`  database size with ${Math.max(...SIZES).toLocaleString('en-IN')} enquiries: ${dbSize}`);
  fs.writeFileSync(path.join(root, '.e2e-logs/perf-results.json'), JSON.stringify({ at: new Date().toISOString(), cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, ramGB: Math.round(os.totalmem() / 1073741824), seconds: SECONDS, thinkMs: THINK_MS, results, job, dbSize }, null, 2));
  console.log('Results saved to .e2e-logs/perf-results.json');
  await deps.close();
} finally {
  stopAll();
  if (!KEEP) { await sql(maint, 'DROP DATABASE IF EXISTS nexzware_perf WITH (FORCE)').catch(() => {}); console.log('Synthetic data removed: database nexzware_perf dropped.'); }
}
