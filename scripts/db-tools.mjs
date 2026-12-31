#!/usr/bin/env node
/**
 * Database maintenance for Telecalling CRM: backup, verified restore test, integrity checks and demo-data cleanup.
 *
 *   node scripts/db-tools.mjs backup              pg_dump to backups/, then restore it into a throwaway database and compare
 *   node scripts/db-tools.mjs verify              integrity checks: constraints, migrations, administrator, roles, dashboard figures
 *   node scripts/db-tools.mjs cleanup             dry run: shows what would be removed, changes nothing
 *   node scripts/db-tools.mjs cleanup --execute   backs up, then removes in one transaction
 *
 * Safety rules built in:
 *   - cleanup is a dry run unless --execute is given, and a backup is taken and verified before any change;
 *   - against a production or non-local database, --execute also needs --confirm=<database name>;
 *   - only records with reliable markers are touched (see MARKERS below), never by name, email or date alone;
 *   - running it twice is safe: the second run finds nothing.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* variables may come from the environment */ }
const args = process.argv.slice(2), cmd = args[0], flag = (f) => args.includes(f), opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const DATABASE_URL = opt('database-url') ?? process.env.DATABASE_URL;
if (!DATABASE_URL) fail('DATABASE_URL is not set.');
const url = new URL(DATABASE_URL), dbName = url.pathname.slice(1), local = ['localhost', '127.0.0.1', '::1', 'postgres', 'db'].includes(url.hostname);
const production = process.env.NODE_ENV === 'production';

function fail(msg) { console.error(`\nStopped: ${msg}\n`); process.exit(1); }
const say = (...m) => console.log(...m);

/** Finds pg_dump / pg_restore: PG_BIN, then PATH, then the usual Windows install folder. */
function pgTool(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const dirs = [process.env.PG_BIN, ...(process.env.PATH ?? '').split(path.delimiter)];
  if (process.platform === 'win32') {
    const base = 'C:/Program Files/PostgreSQL';
    if (fs.existsSync(base)) for (const v of fs.readdirSync(base).sort((a, b) => Number(b) - Number(a))) dirs.push(path.join(base, v, 'bin'));
  }
  for (const d of dirs.filter(Boolean)) if (fs.existsSync(path.join(d, exe))) return path.join(d, exe);
  fail(`${name} was not found. Install the PostgreSQL client tools or set PG_BIN.`);
}
const pgEnv = () => ({ ...process.env, PGPASSWORD: decodeURIComponent(url.password) });
const conn = (db = dbName) => ['-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), '-d', db];
async function client(db = dbName) { const u = new URL(DATABASE_URL); u.pathname = `/${db}`; const c = new pg.Client({ connectionString: u.toString() }); await c.connect(); return c; }

/** Row count of every table: the fingerprint that a restore must reproduce. */
async function fingerprint(c) {
  const { rows } = await c.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`);
  const out = {};
  for (const { tablename } of rows) out[tablename] = Number((await c.query(`SELECT count(*)::bigint AS n FROM "${tablename}"`)).rows[0].n);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
async function backup() {
  const dir = path.join(root, 'backups'); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19), file = path.join(dir, `${dbName}-${stamp}.dump`);
  say(`Backing up ${dbName} on ${url.hostname} to ${path.relative(root, file)} ...`);
  execFileSync(pgTool('pg_dump'), [...conn(), '-Fc', '-f', file], { env: pgEnv(), stdio: ['ignore', 'inherit', 'inherit'] });
  const size = fs.statSync(file).size;
  if (size < 1024) fail(`The backup is only ${size} bytes.`);
  // Restore into a throwaway database and compare every table's row count.
  const check = `${dbName}_restore_check_${Date.now()}`, admin = await client('postgres');
  try {
    await admin.query(`CREATE DATABASE "${check}"`);
    execFileSync(pgTool('pg_restore'), [...conn(check), '--no-owner', '--no-privileges', '--exit-on-error', file], { env: pgEnv(), stdio: ['ignore', 'inherit', 'inherit'] });
    const a = await client(), b = await client(check);
    const [fa, fb] = [await fingerprint(a), await fingerprint(b)]; await a.end(); await b.end();
    const diff = Object.keys({ ...fa, ...fb }).filter((t) => fa[t] !== fb[t]);
    if (diff.length) fail(`The restored copy differs in: ${diff.map((t) => `${t} (${fa[t]} vs ${fb[t]})`).join(', ')}. Keep the database as it is and investigate.`);
    const rows = Object.values(fa).reduce((s, n) => s + n, 0);
    say(`Backup verified: restored into ${check}; ${Object.keys(fa).length} tables and ${rows} rows match. Size ${(size / 1024).toFixed(1)} KiB.`);
  } finally { await admin.query(`DROP DATABASE IF EXISTS "${check}" WITH (FORCE)`); await admin.end(); }
  return file;
}

// ---------------------------------------------------------------------------------------------------------------
async function verify() {
  const c = await client(), problems = [], ok = (m) => say(`  ok    ${m}`), bad = (m) => { problems.push(m); say(`  FAIL  ${m}`); };
  say(`Integrity checks on ${dbName} (${url.hostname}):`);
  const invalid = (await c.query(`SELECT conrelid::regclass::text AS t, conname FROM pg_constraint WHERE NOT convalidated`)).rows;
  { if (invalid.length) bad(`constraints not validated: ${invalid.map((r) => `${r.t}.${r.conname}`).join(', ')}`); else ok('every foreign key and check constraint is validated, so no orphaned rows can exist'); }
  const disabled = (await c.query(`SELECT tgrelid::regclass::text AS t FROM pg_trigger WHERE tgisinternal AND tgenabled = 'D'`)).rows;
  { if (disabled.length) bad(`foreign-key triggers disabled on: ${[...new Set(disabled.map((r) => r.t))].join(', ')}`); else ok('no foreign-key enforcement is switched off'); }
  const mig = (await c.query(`SELECT count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)::int AS broken, count(*)::int AS n FROM _prisma_migrations`)).rows[0];
  { if (mig.broken) bad(`${mig.broken} migration(s) failed or rolled back`); else ok(`${mig.n} migrations applied, none failed`); }
  const orgs = (await c.query(`SELECT o.name, count(u.id) FILTER (WHERE u.is_active AND r.key = 'SUPER_ADMIN')::int AS admins FROM organizations o LEFT JOIN users u ON u.organization_id = o.id LEFT JOIN roles r ON r.id = u.role_id GROUP BY o.id, o.name`)).rows;
  if (!orgs.length) say('  info  no organization yet: run "npm run create-admin" on a new installation');
  for (const o of orgs) { if (o.admins) ok(`organization "${o.name}" has ${o.admins} active super administrator(s)`); else bad(`organization "${o.name}" has no active super administrator`); }
  const roles = (await c.query(`SELECT r.key, count(rp.*)::int AS n FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id GROUP BY r.id, r.key`)).rows;
  const empty = roles.filter((r) => r.n === 0 && r.key !== 'CUSTOM');
  { if (empty.length) bad(`roles without permissions: ${empty.map((r) => r.key).join(', ')}`); else ok(`${roles.length} roles, each with permissions`); }
  const dup = (await c.query(`SELECT count(*)::int AS n FROM (SELECT organization_id, phone FROM leads WHERE archived_at IS NULL AND merged_into_id IS NULL GROUP BY 1, 2 HAVING count(*) > 1 AND count(DISTINCT service_id) < count(*)) d`)).rows[0].n;
  { if (dup) say(`  info  ${dup} mobile number(s) have more than one open enquiry for the same product or service; review them under Enquiries → Duplicates`); else ok('no duplicate open enquiries for the same mobile number and product'); }
  const stuck = (await c.query(`SELECT count(*)::int AS n FROM reminders r JOIN follow_ups f ON f.id = r.follow_up_id WHERE r.status = 'SCHEDULED' AND f.status IN ('COMPLETED', 'CANCELLED')`)).rows[0].n;
  { if (stuck) bad(`${stuck} reminder(s) still scheduled for finished follow-ups`); else ok('no reminders left scheduled for finished follow-ups'); }
  const late = (await c.query(`SELECT count(*)::int AS n FROM reminders WHERE status = 'SCHEDULED' AND fire_at < now() - interval '1 hour'`)).rows[0].n;
  { if (late) say(`  info  ${late} reminder(s) are more than an hour past due: the worker is probably not running`); else ok('no reminder is waiting more than an hour'); }
  const fu = (await c.query(`SELECT count(*)::int AS n FROM follow_ups f JOIN leads l ON l.id = f.lead_id WHERE f.status IN ('PENDING','OVERDUE') AND (l.archived_at IS NOT NULL OR l.merged_into_id IS NOT NULL)`)).rows[0].n;
  { if (fu) say(`  info  ${fu} open follow-up(s) belong to archived or merged enquiries`); else ok('no open follow-ups on archived or merged enquiries'); }
  // Demo data in a live database is a launch blocker; on a development database it is only reported.
  const demo = { users: await c.query(`SELECT count(*)::int AS n FROM users WHERE ${MARKERS.seedUsers}`), leads: await c.query(`SELECT count(*)::int AS n FROM leads WHERE ${MARKERS.seedLeads}`), calls: await c.query(`SELECT count(*)::int AS n FROM call_logs WHERE ${MARKERS.simulatedCalls}`) };
  const [du, dl, dc] = [demo.users, demo.leads, demo.calls].map((r) => r.rows[0].n);
  if (!(du + dl + dc)) ok('no demo accounts, demo enquiries or simulated calls');
  else if (production) bad(`demo data present: ${du} demo account(s), ${dl} demo enquiry(ies), ${dc} simulated call(s). Run: node scripts/db-tools.mjs cleanup`);
  else say(`  info  demo data present (${du} accounts, ${dl} enquiries, ${dc} simulated calls): fine for development, never in production`);
  const t = await fingerprint(c);
  say(`  info  ${Object.values(t).reduce((s, n) => s + n, 0)} rows in ${Object.keys(t).length} tables; leads ${t.leads ?? 0}, customers ${t.customers ?? 0}, follow-ups ${t.follow_ups ?? 0}, users ${t.users ?? 0}`);
  await c.end();
  if (problems.length) { console.error(`\n${problems.length} problem(s) found.`); process.exit(1); }
  say('\nAll integrity checks passed.');
}

// ---------------------------------------------------------------------------------------------------------------
/**
 * The only evidence used to call a record demo or simulated. Each is set by the software itself, never typed by a person.
 */
const MARKERS = {
  seedUsers: `email LIKE '%@demo.nexzware.local'`, // the demo seed's own domain; .local cannot receive mail
  seedLeads: `code LIKE 'NXL-%' AND phone LIKE '+9110%'`, // seed numbering (the app issues ENQ-) AND a seed number range (+91 10 is not allocated)
  simulatedCalls: `is_simulated = true`, // set by the mock telephony provider: no real call took place
};

async function cleanup() {
  const execute = flag('--execute');
  if (execute && (production || !local) && opt('confirm') !== dbName) fail(`${dbName} on ${url.hostname} looks like a live database. Re-run with --confirm=${dbName} after reading the dry run.`);
  const c = await client();
  const count = async (sql) => Number((await c.query(sql)).rows[0].n);
  say(`${execute ? 'CLEANUP' : 'DRY RUN (nothing is changed)'} on ${dbName} (${url.hostname})\n`);

  // 1. Seed data: reported, never removed piecemeal.
  const seedUsers = await count(`SELECT count(*) n FROM users WHERE ${MARKERS.seedUsers}`), seedLeads = await count(`SELECT count(*) n FROM leads WHERE ${MARKERS.seedLeads}`);
  const realUsers = await count(`SELECT count(*) n FROM users WHERE NOT (${MARKERS.seedUsers})`);
  say(`Demo seed: ${seedUsers} demo user(s), ${seedLeads} demo enquiry(ies).`);
  if (seedUsers || seedLeads) {
    say(realUsers
      ? '  This database mixes demo data with real accounts. Demo enquiries are linked to deals, quotations and invoices that the\n  database protects from deletion, so they are NOT removed automatically. Review them by hand.'
      : '  This database was created by the demo seed and has no genuine account. Do not launch from it: create a new, empty\n  database, run "npm run db:migrate" and "npm run create-admin" (docs/09-ENVIRONMENT-SETUP.md).');
  }

  // 2. Simulated calls: removed with their events and recordings. The enquiries they belong to are kept.
  const calls = (await c.query(`SELECT id FROM call_logs WHERE ${MARKERS.simulatedCalls}`)).rows.map((r) => r.id);
  const recs = calls.length ? (await c.query(`SELECT storage_key FROM call_recordings WHERE call_id = ANY($1)`, [calls])).rows.map((r) => r.storage_key).filter(Boolean) : [];
  say(`Simulated calls (demo telephony): ${calls.length}, with ${recs.length} generated recording file(s).`);

  // 3. Sandbox messages are records of what a person chose to send; they are reported, not removed.
  say(`Sandbox messages (stored, never sent): ${await count(`SELECT count(*) n FROM communication_logs WHERE is_sandbox`)} - kept, shown as Sandbox in the CRM.`);

  // 4. Leftover databases of interrupted test runs.
  const admin = await client('postgres');
  const testDbs = (await admin.query(`SELECT datname FROM pg_database WHERE datname ~ '^nexzware_test_[0-9]+(_[0-9]+_[0-9]+)?$' OR datname ~ '_restore_check_[0-9]+$' ORDER BY 1`)).rows.map((r) => r.datname)
    // The name carries its creation time in milliseconds. Younger ones may belong to a test run that is still going.
    .filter((d) => { const ms = Number(/(\d{13})/.exec(d)?.[1]); return ms && Date.now() - ms > 6 * 3_600_000; });
  say(`Leftover test databases on this server: ${testDbs.length}${testDbs.length ? `\n  ${testDbs.join('\n  ')}` : ''}`);

  if (!calls.length && !testDbs.length) { say('\nNothing to remove.'); await c.end(); await admin.end(); return; }

  // What the delete would touch, including cascades, measured inside a transaction.
  const before = await fingerprint(c);
  await c.query('BEGIN');
  try {
    if (calls.length) await c.query(`DELETE FROM call_logs WHERE ${MARKERS.simulatedCalls}`);
    const after = await fingerprint(c), changed = Object.keys(before).filter((t) => before[t] !== after[t]);
    say(`\nRows that ${execute ? 'are' : 'would be'} removed:${changed.length ? '' : ' none'}`);
    for (const t of changed) say(`  ${t.padEnd(24)} ${before[t] - after[t]}`);
    if (!execute) { await c.query('ROLLBACK'); await admin.end(); say('\nDry run finished: the transaction was rolled back. Run "npm run db:cleanup:demo" to apply it.'); return; }
    await c.query('ROLLBACK'); // the real delete runs only after a verified backup
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { await c.end(); }

  const file = await backup();
  const w = await client();
  try {
    await w.query('BEGIN');
    const r = calls.length ? await w.query(`DELETE FROM call_logs WHERE ${MARKERS.simulatedCalls}`) : { rowCount: 0 };
    await w.query('COMMIT');
    say(`\nRemoved ${r.rowCount} simulated call(s). Backup: ${path.relative(root, file)}`);
  } catch (e) { await w.query('ROLLBACK').catch(() => {}); throw e; } finally { await w.end(); }
  const store = path.resolve(root, process.env.STORAGE_LOCAL_PATH ?? './storage');
  for (const key of recs) { const f = path.resolve(store, key); if (f.startsWith(store + path.sep) && fs.existsSync(f)) fs.rmSync(f); }
  if (recs.length) say(`Removed ${recs.length} generated recording file(s) from local storage.`);
  for (const d of testDbs) await admin.query(`DROP DATABASE IF EXISTS "${d}" WITH (FORCE)`);
  if (testDbs.length) say(`Dropped ${testDbs.length} leftover test database(s).`);
  await admin.end();
}

const commands = { backup, verify, cleanup };
if (!commands[cmd]) fail(`Unknown command "${cmd ?? ''}". Use backup, verify or cleanup [--execute] [--confirm=<database>].`);
commands[cmd]().catch((e) => fail(e instanceof Error ? e.message : String(e)));
