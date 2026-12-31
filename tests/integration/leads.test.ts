import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { domain, World } from './harness';

let w: World;
beforeAll(async () => { w = await World.create('Leads'); });
afterAll(() => w.close());
const inDays = (n: number, h = 11) => { const d = new Date(w.now.getTime() + n * 86_400_000); return new Date(`${d.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:00:00+05:30`).toISOString(); };

describe('duplicates', () => {
  it('sees through different ways of writing a number', async () => {
    const a = await w.as('admin'); await a.post('leads', { name: 'First', phone: '+91 10555 00001' });
    for (const phone of ['1055500001', '01055500001', '91 10555-00001']) expect((await a.post('leads', { name: 'Second', phone }, 409)).error.details.duplicate.name).toBe('First');
  });
  it('keeps one lead when two people add the same number together', async () => {
    const a = await w.as('admin'), rs = await Promise.all([1, 2, 3, 4].map((i) => a.post('leads', { name: `Racer ${i}`, phone: '+91 10555 00002' }, [201, 409])));
    expect(rs.filter((r) => r.id)).toHaveLength(1);
  });
  it('merges two leads without losing history', async () => {
    const a = await w.as('admin'), one = await w.lead(), two = await w.lead('caller', { email: 'keep@me.test' }); await a.post(`leads/${two.id}/notes`, { body: 'Important note' });
    await a.post('leads/merge', { primaryId: one.id, duplicateId: two.id });
    const kept = await a.get(`leads/${one.id}`); expect(kept.email).toBe('keep@me.test'); expect(JSON.stringify(await a.get(`leads/${one.id}/timeline`))).toContain('Important note');
    expect((await a.get('leads?pageSize=200')).items.some((l: { id: string }) => l.id === two.id)).toBe(false);
  });
});

describe('assignment', () => {
  it('gives an unassigned lead to exactly one of many claimers', async () => {
    const a = await w.as('admin'), l = await a.post('leads', { name: 'Open lead', phone: '+91 10555 00100' }), people = await Promise.all(['caller', 'caller2', 'leader', 'caller', 'caller2'].map((k) => w.as(k)));
    const rs = await Promise.all(people.map((c) => c.post(`leads/${l.id}/claim`, {}, [200, 201, 409, 404]))); expect(rs.filter((r) => !r.error)).toHaveLength(1);
    expect(await w.prisma.leadAssignment.count({ where: { leadId: l.id } })).toBe(1);
  });
  it('shares leads fairly, also when two managers press the button at once', async () => {
    const a = await w.as('admin'), ids = [] as string[]; for (let i = 0; i < 8; i++) ids.push((await a.post('leads', { name: `Fair ${i}`, phone: `+91 10555 002${String(i).padStart(2, '0')}` })).id);
    const team = await w.prisma.team.findFirstOrThrow({ where: { organizationId: w.orgId } });
    await Promise.all([a.post('leads/assign', { leadIds: ids.slice(0, 4), method: 'ROUND_ROBIN', teamId: team.id }), a.post('leads/assign', { leadIds: ids.slice(4), method: 'ROUND_ROBIN', teamId: team.id })]);
    const n = await w.prisma.lead.groupBy({ by: ['assignedToId'], where: { id: { in: ids } }, _count: { _all: true } }); expect(n.map((x) => x._count._all).sort()).toEqual([4, 4]);
  });
  it('matches by language', async () => {
    await w.prisma.employee.updateMany({ where: { userId: w.users.caller2 }, data: { languages: ['Hindi'] } }); const l = await w.lead('caller', { language: 'Hindi' }), a = await w.as('admin'), team = await w.prisma.team.findFirstOrThrow({ where: { organizationId: w.orgId } });
    await a.post('leads/assign', { leadIds: [l.id], method: 'LANGUAGE', teamId: team.id }); expect((await a.get(`leads/${l.id}`)).assignedTo.id).toBe(w.users.caller2);
  });
  it('moves open follow-ups to the new owner', async () => {
    const l = await w.lead('caller'), c = await w.as('caller'), f = await c.post('follow-ups', { leadId: l.id, dueAt: inDays(2) }), a = await w.as('admin'); await a.post('leads/assign', { leadIds: [l.id], method: 'MANUAL', userId: w.users.caller2 });
    expect((await w.prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).assignedToId).toBe(w.users.caller2);
  });
});

describe('editing', () => {
  it('refuses an outdated edit instead of overwriting', async () => {
    const l = await w.lead(), a = await w.as('admin'), body = { name: 'A', phone: l.phone }; const v = (await a.get(`leads/${l.id}`)).version;
    await a.patch(`leads/${l.id}`, { ...body, version: v }); await a.patch(`leads/${l.id}`, { ...body, name: 'B', version: v }, 409); expect((await a.get(`leads/${l.id}`)).name).toBe('A');
  });
  it('explains form errors by field', async () => {
    const r = await (await w.as('admin')).post('leads', { name: '', phone: '12', email: 'x' }, 422); expect(r.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['email', 'name', 'phone']);
  });
  it('filters, searches and pages on the server', async () => {
    const a = await w.as('admin'), svc = (await a.get('lookups')).services[0]; await w.lead('caller', { name: 'Needle Person', serviceId: svc.id, priority: 'HIGH', city: 'Salem' });
    expect((await a.get('leads?search=needle')).total).toBe(1); expect((await a.get(`leads?serviceId=${svc.id}&priority=HIGH`)).total).toBe(1);
    const p1 = await a.get('leads?pageSize=2&page=1&sort=name&dir=asc'), p2 = await a.get('leads?pageSize=2&page=2&sort=name&dir=asc'); expect(p1.items).toHaveLength(2); expect(p1.items[0].id).not.toBe(p2.items[0].id); expect(p1.total).toBe(p2.total);
  });
  it('exports what the filter shows and neutralises formulas', async () => {
    await w.lead('caller', { name: '=cmd()', company: '+SUM(A1)' }); const a = await w.as('admin'), r = await w.http().get('/api/v1/leads/export?format=csv&search=cmd').set('Cookie', `nx_session=${a.token}`);
    expect(r.text.trim().split('\n')).toHaveLength(2); expect(r.text).not.toMatch(/(^|,)"?=cmd/m); expect(r.text).not.toMatch(/,"?\+SUM/);
  });
});

describe('follow-ups', () => {
  it('warns about overlaps without blocking', async () => {
    const a = await w.lead(), b = await w.lead(), c = await w.as('caller'); await c.post('follow-ups', { leadId: a.id, dueAt: inDays(9) }); expect((await c.post('follow-ups', { leadId: b.id, dueAt: inDays(9) })).overlaps).toHaveLength(1);
  });
  it('refuses a time in the past', async () => { const l = await w.lead(); await (await w.as('caller')).post('follow-ups', { leadId: l.id, dueAt: inDays(-1) }, 422); });
  it('snoozes, then reminds again', async () => {
    const l = await w.lead(), c = await w.as('caller'), f = await c.post('follow-ups', { leadId: l.id, dueAt: new Date(w.now.getTime() + 3_600_000).toISOString() }), t = w.now;
    w.now = new Date(t.getTime() + 45 * 60_000); await w.reminders(); await (await w.as('caller')).post(`follow-ups/${f.id}/snooze`, { minutes: 5 }); w.now = new Date(t.getTime() + 50 * 60_000);
    const before = await w.prisma.notification.count({ where: { userId: w.users.caller } }); await w.reminders(); expect(await w.prisma.notification.count({ where: { userId: w.users.caller } })).toBe(before + 1); w.now = t;
  });
  it('delivers each reminder once when many workers race', async () => {
    const l = await w.lead(), c = await w.as('caller'), f = await c.post('follow-ups', { leadId: l.id, dueAt: new Date(w.now.getTime() + 20 * 60_000).toISOString() }), t = w.now, r = await w.prisma.reminder.findFirstOrThrow({ where: { followUpId: f.id, kind: 'PRE' } });
    w.now = new Date(t.getTime() + 6 * 60_000); const out = await Promise.all([1, 2, 3, 4, 5].map(() => domain.followUps.processReminder(w.rt.deps, r.id))); expect(out.filter((x) => x === 'sent')).toHaveLength(1); w.now = t;
  });
  it('catches up after the server was down, without reminding about finished work', async () => {
    const [a, b] = [await w.lead(), await w.lead()], c = await w.as('caller'), due = new Date(w.now.getTime() + 3_600_000).toISOString(), t = w.now, f = await c.post('follow-ups', { leadId: a.id, dueAt: due }), g = await c.post('follow-ups', { leadId: b.id, dueAt: due }); await c.post(`follow-ups/${g.id}/complete`, { remarks: 'Done early' });
    w.now = new Date(t.getTime() + 3 * 3_600_000); await w.reminders(); // the queue lost everything; only the database remembers
    expect((await w.prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).status).toBe('OVERDUE'); expect(await w.prisma.notification.count({ where: { userId: w.users.leader, type: 'FOLLOW_UP_ESCALATION' } })).toBeGreaterThan(0);
    expect(await w.prisma.reminder.count({ where: { followUpId: g.id, status: 'SENT' } })).toBe(0); w.now = t;
  });
});

describe('website enquiries', () => {
  const post = (body: object, key = w.key) => w.http().post('/api/v1/public/leads').set('X-Site-Key', key).send(body), ok = { name: 'Web Visitor', phone: '+91 10555 00900', service: 'Web development', message: 'Need a site', consent: { accepted: true, text: 'I agree' }, utm: { source: 'google' } };
  it('creates, assigns and schedules one lead, and joins a repeat to it', async () => {
    expect((await post(ok)).status).toBe(202); expect((await post({ ...ok, message: 'Also an app' })).status).toBe(202);
    const rows = await w.prisma.lead.findMany({ where: { organizationId: w.orgId, phone: '+911055500900' }, include: { source: true, followUps: true, consents: true } }); expect(rows).toHaveLength(1); expect(rows[0]!.source!.key).toBe('website'); expect(rows[0]!.assignedToId).toBeTruthy(); expect(rows[0]!.followUps.length).toBeGreaterThan(0); expect(rows[0]!.consents.length).toBe(2);
  });
  it('refuses a wrong key and missing consent, and swallows bots', async () => {
    expect((await post(ok, 'pk_wrong')).status).toBe(401); expect((await post({ ...ok, consent: { accepted: false, text: '' } })).status).toBe(422);
    expect((await post({ ...ok, phone: '+91 10555 00901', website: 'http://spam' })).status).toBe(202); expect(await w.prisma.lead.count({ where: { phone: '+911055500901' } })).toBe(0);
  });
  it('is rate limited', async () => { let hit = false; for (let i = 0; i < 12 && !hit; i++) hit = (await post(ok)).status === 429; expect(hit).toBe(true); });
});

describe('privacy', () => {
  it('erases a person on request and keeps the totals', async () => {
    const l = await w.lead('caller', { name: 'Forget Me', email: 'forget@me.test' }), a = await w.as('admin'); await a.post(`leads/${l.id}/erasure`, { notes: 'By email' }); const req = (await a.get('admin/data-requests')).find((r: { lead: { id: string } }) => r.lead.id === l.id); await a.patch(`admin/data-requests/${req.id}/complete`, {});
    const row = await w.prisma.lead.findUniqueOrThrow({ where: { id: l.id } }); expect(row).toMatchObject({ name: 'Erased person', email: null }); expect(row.phone).not.toContain(l.phone.slice(-6));
  });
});
