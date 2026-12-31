#!/usr/bin/env node
/**
 * Smoke test for a running copy: read-only, safe against production.
 *   node scripts/smoke.mjs [base-url]     default http://localhost:3000, or SMOKE_URL
 * Checks the API is live and ready (database and Redis), the sign-in page and its assets load, private routes refuse
 * anonymous requests, demo sign-in is off, and API documentation is hidden in production.
 */
/* global performance, AbortSignal */
const base = (process.argv[2] ?? process.env.SMOKE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const expectProd = process.env.SMOKE_PRODUCTION === 'true' || base.startsWith('https://');
let failed = 0;
const check = async (name, fn) => {
  const t = performance.now();
  try { await fn(); console.log(`  ok    ${name} (${Math.round(performance.now() - t)} ms)`); } catch (e) { failed++; console.log(`  FAIL  ${name}: ${e instanceof Error ? e.message : e}`); }
};
const get = (p, init) => fetch(`${base}${p}`, { redirect: 'manual', signal: AbortSignal.timeout(15_000), ...init });
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

console.log(`Smoke test against ${base}${expectProd ? ' (production rules)' : ''}`);
await check('API is live', async () => { const r = await get('/api/v1/health'); must(r.ok, `status ${r.status}`); });
await check('API is ready: database and Redis answer', async () => { const r = await get('/api/v1/health/ready'); must(r.ok, `status ${r.status} ${await r.text()}`); });
await check('sign-in page loads with its scripts', async () => {
  const r = await get('/login'); must(r.ok, `status ${r.status}`);
  const html = await r.text(), assets = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]).slice(0, 8);
  must(assets.length > 0, 'no Next.js assets referenced');
  for (const a of assets) { const x = await get(a); must(x.ok, `${a} returned ${x.status}`); }
});
await check('public brand details load', async () => { const r = await get('/api/v1/public/brand'); must(r.ok, `status ${r.status}`); must((await r.json()).productName, 'no product name'); });
await check('private data refuses anonymous requests', async () => { for (const p of ['/api/v1/leads', '/api/v1/employees', '/api/v1/home']) { const r = await get(p); must(r.status === 401, `${p} returned ${r.status}`); } });
await check('changes without a session are refused', async () => { const r = await get('/api/v1/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); must(r.status === 401 || r.status === 403, `status ${r.status}`); });
await check('demo sign-in is off', async () => { const r = await get('/api/v1/auth/demo-accounts'); must(r.ok, `status ${r.status}`); const list = await r.json(); must(Array.isArray(list) && list.length === 0, `${list.length} demo account(s) offered`); });
await check('unknown pages return 404', async () => { const r = await get('/this-page-does-not-exist'); must(r.status === 404, `status ${r.status}`); });
if (expectProd) {
  await check('API documentation is hidden', async () => { const r = await get('/api/docs'); must(r.status === 404, `status ${r.status}`); });
  await check('security headers are sent', async () => {
    const h = (await get('/login')).headers;
    for (const k of ['strict-transport-security', 'x-content-type-options', 'content-security-policy']) must(h.get(k), `missing ${k}`);
  });
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll smoke checks passed.');
process.exit(failed ? 1 : 0);
