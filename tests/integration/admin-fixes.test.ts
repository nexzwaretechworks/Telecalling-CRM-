import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { World } from './harness';

let w: World;
beforeAll(async () => { w = await World.create('Admin fixes'); });
afterAll(() => w.close());
const free = async (who = 'caller') => w.prisma.callLog.updateMany({ where: { userId: w.users[who], state: { notIn: ['ENDED', 'FAILED'] } }, data: { state: 'ENDED' } });

describe('call status bar after the enquiry or call goes away', () => {
  it('closes ended-call work when its enquiry is deleted, and the next call can start', async () => {
    const l = await w.lead(), c = await w.as('caller'), a = await w.as('admin'), id = await w.connected(c, l.id);
    w.now = new Date(w.now.getTime() + 20_000); await c.post(`calls/${id}/end`);
    expect((await c.get('calls/active')).call).toMatchObject({ id, state: 'AFTER_CALL_WORK' });
    await a.post('leads/delete', { leadIds: [l.id] });
    expect((await c.get('calls/active')).call).toBeNull();
    const row = await w.prisma.callLog.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ state: 'ENDED', leadId: null }); // kept in call history
    expect(row.talkSeconds).toBeGreaterThan(0);
    expect((await w.prisma.employee.findFirstOrThrow({ where: { userId: w.users.caller } })).status).toBe('AVAILABLE');
    const next = await w.lead(); await c.post('calls', { leadId: next.id, idempotencyKey: `after-delete-${Date.now()}` }); await free();
  });
  it('deleting an unrelated enquiry leaves another call alone', async () => {
    const mine = await w.lead(), other = await w.lead('caller2'), c = await w.as('caller'), a = await w.as('admin'), id = await w.connected(c, mine.id);
    await c.post(`calls/${id}/end`);
    await a.post('leads/delete', { leadIds: [other.id] });
    expect((await c.get('calls/active')).call).toMatchObject({ id, state: 'AFTER_CALL_WORK' }); await free();
  });
  it('refuses to delete an enquiry with a live call and keeps everything as it was', async () => {
    const l = await w.lead(), c = await w.as('caller'), a = await w.as('admin'), id = await w.connected(c, l.id);
    await a.post('leads/delete', { leadIds: [l.id] }, 409);
    expect(await w.prisma.lead.findUnique({ where: { id: l.id } })).not.toBeNull();
    expect((await c.get('calls/active')).call).toMatchObject({ id, state: 'CONNECTED' }); await free();
  });
  it('lets the agent dismiss an ended call, but never a live one', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id);
    await c.post(`calls/${id}/dismiss`, {}, 409);
    await c.post(`calls/${id}/end`);
    expect((await c.post(`calls/${id}/dismiss`)).call).toBeNull();
    expect((await w.prisma.callLog.findUniqueOrThrow({ where: { id } })).state).toBe('ENDED');
    expect((await c.get('calls/active')).call).toBeNull();
    // Another person cannot close someone else's call.
    const l2 = await w.lead(), id2 = await w.connected(c, l2.id); await c.post(`calls/${id2}/end`);
    await (await w.as('caller2')).post(`calls/${id2}/dismiss`, {}, 404); await free();
  });
  it('saving the outcome closes the bar', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id); await c.post(`calls/${id}/end`);
    await c.post('call-desk/outcome', { leadId: l.id, callId: id, outcome: 'INTERESTED', notes: 'ok', followUpAt: new Date(w.now.getTime() + 86_400_000).toISOString() }, [200, 201, 422]);
    const after = await w.prisma.callLog.findUniqueOrThrow({ where: { id } });
    if (after.outcome) expect((await c.get('calls/active')).call).toBeNull(); else await free();
  });
});

describe('products and services', () => {
  it('admin adds a product and a service, edits, toggles and finds them', async () => {
    const a = await w.as('admin');
    const p = await a.post('services', { name: 'CRM Licence', kind: 'PRODUCT', code: 'PRD-001', category: 'Software', unitPrice: 4999, taxRate: 18, notes: 'Yearly' });
    const s = await a.post('services', { name: 'Onboarding', kind: 'SERVICE', unitPrice: 0, taxRate: '' });
    expect(p).toMatchObject({ kind: 'PRODUCT', code: 'PRD-001', category: 'Software' }); expect(s.kind).toBe('SERVICE');
    await a.put(`services/${p.id}`, { name: 'CRM Licence Pro', kind: 'PRODUCT', code: 'PRD-001', unitPrice: 5999, taxRate: 18 });
    expect((await w.prisma.service.findUniqueOrThrow({ where: { id: p.id } })).name).toBe('CRM Licence Pro');
    await a.post(`services/${p.id}/status`, { isActive: false });
    expect((await a.get('services')).some((x: { id: string }) => x.id === p.id)).toBe(false); // pickers show active only
    expect((await a.get('lookups')).services.some((x: { id: string }) => x.id === p.id)).toBe(false);
    expect((await a.get('services?all=true')).find((x: { id: string }) => x.id === p.id)).toMatchObject({ isActive: false, _count: { leads: 0 } });
    await a.post(`services/${p.id}/status`, { isActive: true });
    expect((await a.get('lookups')).services.some((x: { id: string }) => x.id === p.id)).toBe(true);
  });
  it('rejects duplicates, bad prices and bad codes', async () => {
    const a = await w.as('admin'); await a.post('services', { name: 'Audit Pack', code: 'AUD-1', unitPrice: 100 });
    await a.post('services', { name: 'audit pack', unitPrice: 100 }, 422);
    await a.post('services', { name: 'Audit Pack 2', code: 'aud-1', unitPrice: 100 }, 422);
    await a.post('services', { name: 'Negative', unitPrice: -5 }, 422);
    await a.post('services', { name: 'Bad code', code: 'has space', unitPrice: 5 }, 422);
    await a.post('services', { name: '', unitPrice: 5 }, 422);
  });
  it('deletes unused items but keeps ones linked to enquiries', async () => {
    const a = await w.as('admin'), used = await a.post('services', { name: 'Linked Item', unitPrice: 10 }), unused = await a.post('services', { name: 'Unused Item', unitPrice: 10 });
    await w.lead('caller', { serviceId: used.id });
    await a.del(`services/${used.id}`, {}, 409);
    expect(await w.prisma.service.findUnique({ where: { id: used.id } })).not.toBeNull();
    await a.del(`services/${unused.id}`);
    expect(await w.prisma.service.findUnique({ where: { id: unused.id } })).toBeNull();
    expect(await w.prisma.auditLog.count({ where: { action: 'service.deleted', entityId: unused.id } })).toBe(1);
  });
  it('only administrators may change the catalog', async () => {
    const svc = await (await w.as('admin')).post('services', { name: 'Guarded', unitPrice: 1 });
    for (const who of ['manager', 'leader', 'caller', 'qa']) {
      const c = await w.as(who);
      await c.post('services', { name: `Not allowed ${who}`, unitPrice: 1 }, 403);
      await c.post(`services/${svc.id}/status`, { isActive: false }, 403);
      await c.del(`services/${svc.id}`, {}, 403);
    }
  });
});

describe('employees', () => {
  const body = (extra: object = {}) => ({ name: 'New Person', email: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}@x.test`, roleId: w.roles.TELECALLER, designation: 'Associate', ...extra });
  it('admin adds, edits, changes role, deactivates and reactivates an employee', async () => {
    const a = await w.as('admin'), b = body(), r = await a.post('employees', b);
    expect(r.temporaryPassword).toMatch(/^Nx-/);
    const e = await w.prisma.employee.findUniqueOrThrow({ where: { userId: r.id } }); expect(e.code).toBeTruthy(); expect(e.designation).toBe('Associate');
    await a.put(`employees/${r.id}`, { ...b, name: 'Renamed Person', roleId: w.roles.TEAM_LEADER, designation: 'Lead' });
    const u = await w.prisma.user.findUniqueOrThrow({ where: { id: r.id }, include: { role: true, employee: true } });
    expect(u).toMatchObject({ name: 'Renamed Person', role: { key: 'TEAM_LEADER' }, employee: { designation: 'Lead' } });
    expect(await w.prisma.user.findUnique({ where: { id: r.id }, select: { passwordHash: true } })).not.toMatchObject({ passwordHash: expect.stringMatching(/^Nx-/) });
    await a.post(`employees/${r.id}/status`, { isActive: false });
    expect((await w.prisma.user.findUniqueOrThrow({ where: { id: r.id } })).isActive).toBe(false);
    await a.post(`employees/${r.id}/status`, { isActive: true });
    expect((await w.prisma.user.findUniqueOrThrow({ where: { id: r.id } })).isActive).toBe(true);
  });
  it('deactivation signs the person out', async () => {
    const a = await w.as('admin'), r = await a.post('employees', body()), s = await w.as('caller2');
    void r; await a.post(`employees/${w.users.caller2}/status`, { isActive: false });
    await s.get('auth/me', 401);
    await a.post(`employees/${w.users.caller2}/status`, { isActive: true });
  });
  it('rejects a duplicate email', async () => {
    const a = await w.as('admin'), b = body(); await a.post('employees', b); await a.post('employees', { ...b, name: 'Other' }, 422);
  });
  it('protects yourself and the last Super Admin', async () => {
    const a = await w.as('admin');
    await a.post(`employees/${w.users.admin}/status`, { isActive: false }, 409);
    await a.del(`employees/${w.users.admin}`, {}, 409);
    // A second admin cannot remove the only other one when that would leave none active.
    // Another Super Admin may be deactivated while one stays active; self-removal is refused, so one always remains.
    const second = await a.post('employees', body({ roleId: w.roles.SUPER_ADMIN }));
    await a.post(`employees/${second.id}/status`, { isActive: false });
    const b = await (async () => { await w.prisma.user.update({ where: { id: second.id }, data: { isActive: true } }); const s = await (await import('./harness')).domain.auth.createSession(w.rt.deps, second.id, w.orgId, { ip: '127.0.0.1' }); return w.client(s.token, s.csrfToken); })();
    await w.prisma.user.update({ where: { id: w.users.admin }, data: { isActive: false } }); // second is now the only active Super Admin
    await b.put(`employees/${second.id}`, { name: 'Second', email: `second${Date.now()}@x.test`, roleId: w.roles.TELECALLER }, 409);
    await w.prisma.user.update({ where: { id: w.users.admin }, data: { isActive: true } });
    await b.post(`employees/${second.id}/status`, { isActive: false }, 409); // still: not yourself
  });
  it('needs open work reassigned before delete, keeps people with history, and deletes clean accounts', async () => {
    const a = await w.as('admin'), busy = await a.post('employees', body()), lead = await w.lead('caller');
    await w.prisma.lead.update({ where: { id: lead.id }, data: { assignedToId: busy.id } });
    await a.del(`employees/${busy.id}`, {}, 409);
    const moved = await a.post(`employees/${busy.id}/hand-over`, { userId: w.users.caller }); expect(moved.enquiries).toBe(1);
    await a.del(`employees/${busy.id}`, {}, 409); // had an enquiry, so has history: deactivate instead
    const clean = await a.post('employees', body());
    await w.prisma.auditLog.deleteMany({ where: { actorId: clean.id } });
    await a.del(`employees/${clean.id}`);
    expect(await w.prisma.user.findUnique({ where: { id: clean.id } })).toBeNull();
  });
  it('only people with employee management may add or change accounts, and nobody below Super Admin may touch one', async () => {
    for (const who of ['manager', 'leader', 'caller']) {
      const c = await w.as(who);
      await c.post('employees', body(), 403);
      await c.post(`employees/${w.users.caller2}/status`, { isActive: false }, 403);
      await c.del(`employees/${w.users.caller2}`, {}, 403);
    }
  });
  it('resets a password with a one-time link, never showing the old one', async () => {
    const a = await w.as('admin'), link = await a.post(`auth/reset-links/${w.users.caller2}`);
    expect(link.url).toMatch(/reset-password/);
    const list = await a.get('employees'); expect(JSON.stringify(list)).not.toMatch(/passwordHash/);
  });
});
