import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { domain, World } from './harness';

let w: World, other: World;
beforeAll(async () => { w = await World.create('Access'); other = await World.create('Access Rival'); });
afterAll(async () => { await w.close(); await other.close(); });

describe('sign-in', () => {
  const login = (email: string, password: string, code?: string) => w.http().post('/api/v1/auth/login').send({ email, password, code });
  let email: string;
  beforeAll(async () => { email = 'login@access.test'; await (await w.as('admin')).post('employees', { name: 'Login', email, roleId: w.roles.TELECALLER, password: 'Correct-horse-9' }); });
  it('stores Argon2id and never returns the hash', async () => {
    const u = await w.prisma.user.findUniqueOrThrow({ where: { email } });
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(await (await w.as('admin')).get('employees'))).not.toContain('argon2id');
  });
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const a = await login(email, 'nope'), b = await login('nobody@access.test', 'nope');
    expect([a.status, b.status]).toEqual([401, 401]); expect(a.body.error.message).toBe(b.body.error.message);
  });
  it('locks the account after repeated failures', async () => {
    const e2 = 'lock@access.test'; await (await w.as('admin')).post('employees', { name: 'Lock', email: e2, roleId: w.roles.TELECALLER, password: 'Correct-horse-9' });
    let last = 0; for (let i = 0; i < 8; i++) last = (await login(e2, 'wrong')).status;
    expect((await login(e2, 'Correct-horse-9')).status).not.toBe(201); expect([401, 423, 429]).toContain(last);
  });
  it('needs a session and the CSRF token', async () => {
    expect((await w.http().get('/api/v1/leads')).status).toBe(401);
    const c = await w.as('caller');
    expect((await w.http().post('/api/v1/presence').set('Cookie', `nx_session=${c.token}`).send({ status: 'ON_BREAK' })).body.error.code).toBe('CSRF');
  });
  it('ends idle, expired and revoked sessions', async () => {
    const c = await w.as('caller'), t = w.now; w.now = new Date(t.getTime() + 25 * 3_600_000); await c.get('auth/me', 401); w.now = t;
    const d = await w.as('caller'); await d.post('auth/logout'); await d.get('auth/me', 401);
  });
  it('signs a disabled employee out at once', async () => {
    const id = await w.user('leaver', 'TELECALLER'), c = await w.as('leaver'); await c.get('auth/me'); await w.prisma.user.update({ where: { id }, data: { isActive: false } }); await c.get('auth/me', 401);
  });
  it('supports two-step sign-in', async () => {
    const e3 = 'mfa@access.test'; await (await w.as('admin')).post('employees', { name: 'Mfa', email: e3, roleId: w.roles.TELECALLER, password: 'Correct-horse-9' });
    w.users.mfa = (await w.prisma.user.findUniqueOrThrow({ where: { email: e3 } })).id;
    const c = await w.as('mfa'), { secret } = await c.post('auth/mfa/start');
    await c.post('auth/mfa/enable', { code: '000000' }, 422).catch(() => c.post('auth/mfa/enable', { code: '000000' }, 400));
    await c.post('auth/mfa/enable', { code: domain.totp(secret) });
    expect((await login(e3, 'Correct-horse-9')).status).not.toBe(201);
    expect((await login(e3, 'Correct-horse-9', domain.totp(secret))).status).toBe(201);
  });
  it('counts signed-in people one by one, so an office on one address does not lock itself out', async () => {
    await w.user('busy', 'TELECALLER'); const a = await w.as('busy'), b = await w.as('qa'); let hit = false;
    for (let i = 0; i < 700 && !hit; i += 50) hit = (await Promise.all(Array.from({ length: 50 }, () => w.http().get('/api/v1/auth/me').set('Cookie', `nx_session=${a.token}`)))).some((r) => r.status === 429);
    expect(hit).toBe(true); await b.get('auth/me');
  });
  it('limits password guessing by address', async () => {
    let limited = false; for (let i = 0; i < 90 && !limited; i++) limited = (await login('x@access.test', 'x')).status === 429;
    expect(limited).toBe(true);
  });
});

describe('roles', () => {
  // One row per rule: who may call it, everyone else gets 403.
  const rules: [string, string[]][] = [
    ['admin/settings', ['admin']], ['admin/audit-logs', ['admin']], ['admin/roles', ['admin']], ['admin/integrations', ['admin']], ['admin/suppression', ['admin']],
    ['monitoring', ['admin', 'manager', 'leader']], ['invoices', ['admin', 'manager', 'sales']], ['quotations', ['admin', 'manager', 'sales']], ['tickets', ['admin', 'manager', 'support']],
    ['deals', ['admin', 'manager', 'leader', 'caller', 'sales']], ['customers', ['admin', 'manager', 'leader', 'sales', 'support']], ['campaigns', ['admin', 'manager', 'leader', 'caller']], ['leads', ['admin', 'manager', 'leader', 'caller', 'sales', 'support']], ['call-desk/queue', ['admin', 'leader', 'caller', 'sales', 'support']],
  ];
  it.each(rules)('GET %s is only for %j', async (path, allowed) => {
    for (const who of ['admin', 'manager', 'leader', 'caller', 'sales', 'qa', 'support']) await (await w.as(who)).get(path, allowed.includes(who) ? 200 : 403);
  });
  it('refuses writes beyond the role', async () => {
    const l = await w.lead('caller'), c = await w.as('caller'), qa = await w.as('qa');
    await c.post('leads/assign', { leadIds: [l.id], method: 'MANUAL', userId: w.users.caller2 }, 403);
    await c.post('leads/archive', { leadIds: [l.id] }, 403); await c.get('leads/export?format=csv', 403); await c.post('teams', { name: 'Mine' }, 403);
    await qa.post('calls', { leadId: l.id, idempotencyKey: 'qa-tries-1' }, 403); await c.put('admin/organization', { name: 'x', timezone: 'Asia/Kolkata' }, 403);
  });
  it('shows a telecaller only their own leads, and hides full numbers', async () => {
    const mine = await w.lead('caller'), theirs = await w.lead('caller2'), c = await w.as('caller');
    expect((await c.get(`leads/${mine.id}`)).phone).toMatch(/X/); await c.get(`leads/${theirs.id}`, 404); await c.patch(`leads/${theirs.id}`, { phone: theirs.phone, name: 'Stolen', version: 1 }, 404);
    expect((await (await w.as('leader')).get(`leads/${theirs.id}`)).phone).toBe(theirs.phone);
  });
  it('keeps a team leader inside the team', async () => {
    await w.user('outsider', 'TELECALLER'); const l = await w.lead('outsider'); await (await w.as('leader')).get(`leads/${l.id}`, 404);
    const own = await w.lead('caller'); await (await w.as('leader')).post('leads/assign', { leadIds: [own.id], method: 'MANUAL', userId: w.users.outsider }, 403);
  });
  it('applies permission changes immediately, and never to Super Admin', async () => {
    const a = await w.as('admin'), c = await w.as('support'); await c.get('tickets');
    const perms = (await a.get('admin/roles')).roles.find((r: { key: string }) => r.key === 'CUSTOMER_SUPPORT').permissions as string[];
    await a.put(`admin/roles/${w.roles.CUSTOMER_SUPPORT}`, { permissions: perms.filter((p) => p !== 'tickets.view') }); await c.get('tickets', 403);
    await a.put(`admin/roles/${w.roles.CUSTOMER_SUPPORT}`, { permissions: perms }); await a.put(`admin/roles/${w.roles.SUPER_ADMIN}`, { permissions: [] }, 409);
  });
});

describe('organizations', () => {
  it('cannot read, change or refer to another organization', async () => {
    const l = await w.lead(), r = await other.as('admin'), o = await other.lead();
    await r.get(`leads/${l.id}`, 404); await r.patch(`leads/${l.id}`, { name: 'Taken', phone: l.phone, version: 1 }, 404); await r.post('leads/archive', { leadIds: [l.id] }, [200, 201, 404]);
    expect((await w.prisma.lead.findUniqueOrThrow({ where: { id: l.id } })).archivedAt).toBeNull();
    await r.post('leads/assign', { leadIds: [o.id], method: 'MANUAL', userId: w.users.caller }, [403, 404, 422]);
    await r.post('follow-ups', { leadId: l.id, dueAt: new Date(w.now.getTime() + 3.6e6).toISOString() }, 404);
    expect((await r.get(`search?q=${encodeURIComponent(l.name)}`)).leads ?? []).toEqual([]);
    expect((await r.get('leads')).items.every((x: { id: string }) => x.id !== l.id)).toBe(true);
    await r.post('teams', { name: 'Mixed', memberIds: [w.users.caller] }, [403, 404, 422]);
  });
  it('lets two organizations hold the same number', async () => { const l = await w.lead(); await (await other.as('admin')).post('leads', { name: 'Same person', phone: l.phone }); });
});

describe('audit', () => {
  it('records who changed what, and refuses edits in the database', async () => {
    const l = await w.lead(), row = await w.prisma.auditLog.findFirstOrThrow({ where: { entity: 'Lead', entityId: l.id, action: 'lead.created' } });
    expect(row.actorId).toBe(w.users.admin);
    await expect(w.prisma.auditLog.update({ where: { id: row.id }, data: { action: 'changed' } })).rejects.toThrow(); await expect(w.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
  it('encrypts integration secrets and never sends them back', async () => {
    const a = await w.as('admin'); await a.put('admin/integrations/AI', { provider: 'groq', enabled: false, config: { GROQ_MODEL: 'm' }, secrets: { GROQ_API_KEY: 'gsk_super_secret' } });
    expect(JSON.stringify(await a.get('admin/integrations'))).not.toContain('gsk_super_secret');
    expect(JSON.stringify(await w.prisma.integrationSetting.findMany({ where: { organizationId: w.orgId } }))).not.toContain('gsk_super_secret');
    expect(JSON.stringify(await a.get('admin/audit-logs'))).not.toContain('gsk_super_secret');
    await a.put('admin/integrations/AI', { provider: 'groq', enabled: false, config: { DATABASE_URL: 'x' }, secrets: {} }, 422);
  });
});
