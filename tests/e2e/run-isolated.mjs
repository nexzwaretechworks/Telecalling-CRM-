// Runs the browser tests against a separate copy of the CRM: its own database (nexzware_e2e), Redis database 7,
// storage folder and ports 3100/4100. Your normal database and running dev servers are not touched.
// Usage: npm run test:e2e:isolated [-- playwright arguments]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';

const root = path.resolve(import.meta.dirname, '../..');
process.loadEnvFile(path.join(root, '.env'));
const db = new URL(process.env.DATABASE_URL); const name = 'nexzware_e2e'; db.pathname = `/${name}`;
const redis = new URL(process.env.REDIS_URL || 'redis://localhost:6379'); redis.pathname = '/7';
const WEB = 3100, API = 4100;
const env = { ...process.env, NODE_ENV: 'development', DATABASE_URL: db.href, REDIS_URL: redis.href, API_PORT: String(API), APP_URL: `http://localhost:${WEB}`, API_URL: `http://localhost:${API}`, API_INTERNAL_URL: `http://localhost:${API}`, DEMO_LOGIN: 'true', STORAGE_LOCAL_PATH: path.join(root, 'storage-e2e'), NEXT_DIST_DIR: '.next-e2e', E2E_BASE_URL: `http://localhost:${WEB}`, MESSAGING_LIVE: 'false', TELEPHONY_PROVIDER: 'mock' };
const kids = [];
const run = (cmd, args, cwd = root, extra = {}) => new Promise((ok, bad) => { const p = spawn(cmd, args, { cwd, env: { ...env, ...extra }, stdio: 'inherit', shell: true }); p.on('exit', (c) => (c === 0 ? ok() : bad(new Error(`${cmd} ${args.join(' ')} exited with ${c}`)))); });
const bg = (label, cmd, args, cwd = root, extra = {}) => { const p = spawn(cmd, args, { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], shell: true }); const log = fs.createWriteStream(path.join(root, '.e2e-logs', `${label}.log`)); p.stdout.pipe(log); p.stderr.pipe(log); kids.push(p); return p; };
const up = async (url, secs) => { for (let i = 0; i < secs; i++) { try { if ((await fetch(url)).status < 500) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 1000)); } throw new Error(`${url} did not answer within ${secs}s (see .e2e-logs)`); };
const stop = () => { for (const p of kids) { if (p.exitCode !== null) continue; if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' }); else p.kill('SIGTERM'); } };

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stop(); process.exit(130); });
const busy = (port) => new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.destroy(); r(true); }); c.on('error', () => r(false)); });

let code = 1;
try {
  for (const port of [WEB, API]) if (await busy(port)) throw new Error(`Port ${port} is in use, perhaps by an earlier test run. Stop that program first.`);
  fs.mkdirSync(path.join(root, '.e2e-logs'), { recursive: true });
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
  fs.rmSync(env.STORAGE_LOCAL_PATH, { recursive: true, force: true });
  await run('npx', ['prisma', 'migrate', 'deploy'], path.join(root, 'packages/database'));
  await run('npm', ['run', 'build:libs']);
  await run('node', ['packages/domain/dist/seed/run.js']);
  // A production build: pages are compiled once, so parallel tests do not wait on the dev compiler.
  if (!process.env.E2E_SKIP_BUILD) await run('npx', ['next', 'build'], path.join(root, 'apps/web'), { NODE_ENV: 'production' });
  bg('api', 'node', ['apps/api/dist/main.js']); bg('worker', 'node', ['apps/worker/dist/main.js']); bg('web', 'npx', ['next', 'start', '-p', String(WEB)], path.join(root, 'apps/web'), { NODE_ENV: 'production' });
  await up(`http://localhost:${API}/api/health`, 90); await up(`http://localhost:${WEB}/login`, 180);
  await run('npx', ['playwright', 'test', ...process.argv.slice(2)]); code = 0;
} catch (e) { console.error(e instanceof Error ? e.message : e); }
finally { stop(); }
process.exit(code);
