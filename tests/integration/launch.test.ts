import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zonedToUtc } from '@nexzware/shared';
import { World } from './harness';

/**
 * Launch-readiness checks: an empty business database, the employee lifecycle through the real HTTP API,
 * every follow-up category, the dashboard agreeing with the lists, and the notification read cycle.
 * Each World is a synthetic organization in a throwaway database; nothing here touches real data.
 */
let w: World, empty: World;
beforeAll(async () => { w = await World.create('Launch'); empty = await World.create('Launch Empty'); });
afterAll(async () => { await w.close(); await empty.close(); });
const iso = (day: string, time: string) => zonedToUtc(day, time).toISOString();
let n = 0;
const phone = () => `+91 10555 ${String(++n).padStart(5, '0')}`;

/** Signs in through POST /auth/login like a browser and returns a client that carries the cookie and CSRF token. */
async function signIn(world: World, email: string, password: string) {
  const r = await world.http().post('/api/v1/auth/login').send({ email, password });
  if (r.status !== 201 && r.status !== 200) return { status: r.status };
  const cookie = ([r.headers['set-cookie']].flat() as string[]).find((c) => c.startsWith('nx_session='))!;
  const token = /nx_session=([^;]+)/.exec(cookie)![1]!;
  const me = await world.http().get('/api/v1/auth/me').set('Cookie', `nx_session=${token}`);
  return { status: r.status, client: world.client(token, me.body.csrfToken as string) };
}

describe('an empty business database', () => {
  it('shows zero everywhere instead of invented figures', async () => {
    const a = await empty.as('admin');
    const h = await a.get('home');
    expect(h.cards).toMatchObject({ total: 0, newToday: 0, todayFollowUps: 0, pending: 0, overdue: 0, admissions: 0, interested: 0 });
    expect(h.recent).toEqual([]); expect(h.today).toEqual([]);
    const fu = await a.get('follow-ups?view=all');
    expect(fu.total).toBe(0);
    expect(Object.values(fu.counts as Record<string, number>).every((v) => v === 0)).toBe(true);
    expect((await a.get('leads')).total).toBe(0);
    expect((await a.get('customers')).total).toBe(0);
    expect((await a.get('notifications')).unread).toBe(0);
  });
  it('accepts the first genuine enquiry and counts it', async () => {
    const a = await empty.as('admin');
    const l = await a.post('leads', { name: 'First Customer', phone: phone() });
    expect(l.code).toMatch(/^ENQ-0*1$/);
    expect((await a.get('home')).cards.total).toBe(1);
  });
});

describe('employee lifecycle through the API (workflow 4)', () => {
  const email = 'new.caller@launch.test', password = 'Launch-pass-7';
  let id = '', team = '';
  it('admin creates an employee with a role and a team, who then signs in', async () => {
    const a = await w.as('admin');
    team = (await a.post('teams', { name: 'Launch Team', leaderId: w.users.leader })).id;
    id = (await a.post('employees', { name: 'New Caller', email, roleId: w.roles.TELECALLER, password, teamId: team })).id;
    const s = await signIn(w, email, password);
    expect(s.status).toBe(201);
    const me = await s.client!.get('auth/me');
    expect(me.user.role).toBe('TELECALLER');
  });
  it('the employee receives an assigned enquiry, is notified, and schedules a follow-up', async () => {
    const a = await w.as('admin'), s = (await signIn(w, email, password)).client!;
    const l = await a.post('leads', { name: 'Assigned To New', phone: phone(), assignedToId: id });
    const mine = await s.get('leads');
    expect(mine.items.map((x: { id: string }) => x.id)).toContain(l.id);
    const notes = await s.get('notifications');
    expect(notes.unread).toBeGreaterThan(0);
    await s.post('follow-ups', { leadId: l.id, dueAt: iso('2027-03-03', '11:00') });
    const cal = await s.get(`calendar?from=${iso('2027-03-03', '00:00')}&to=${iso('2027-03-04', '00:00')}`);
    expect(cal.some((e: { type: string }) => e.type === 'FOLLOW_UP')).toBe(true);
  });
  it('the team leader sees the new member’s enquiries; another team’s caller does not', async () => {
    const lead = await w.prisma.lead.findFirstOrThrow({ where: { name: 'Assigned To New' } });
    const leader = await w.as('leader');
    await leader.get(`leads/${lead.id}`);
    await (await w.as('caller')).get(`leads/${lead.id}`, [403, 404]);
  });
  it('deactivating revokes the live session and blocks new sign-ins; hand over moves open work', async () => {
    const a = await w.as('admin'), s = (await signIn(w, email, password)).client!;
    await s.get('auth/me');
    const row = ((await a.get('employees')) as { id: string; name: string; email: string; role: { id: string } }[]).find((e) => e.id === id)!;
    await a.put(`employees/${id}`, { name: row.name, email: row.email, roleId: row.role.id, teamId: team, isActive: false });
    await s.get('auth/me', 401);
    expect((await signIn(w, email, password)).status).toBe(401);
    const moved = await a.post(`employees/${id}/hand-over`, { userId: w.users.caller2 });
    expect(moved).toEqual({ enquiries: 1, followUps: 1 });
    const lead = await w.prisma.lead.findFirstOrThrow({ where: { name: 'Assigned To New' } });
    expect(lead.assignedToId).toBe(w.users.caller2);
    expect(await w.prisma.followUp.count({ where: { leadId: lead.id, assignedToId: w.users.caller2, status: 'PENDING' } })).toBe(1);
    expect(await w.prisma.calendarEvent.count({ where: { followUp: { leadId: lead.id }, userId: w.users.caller2 } })).toBe(1);
  });
  it('an admin cannot deactivate their own account', async () => {
    const a = await w.as('admin'), row = ((await a.get('employees')) as { id: string; name: string; email: string; role: { id: string } }[]).find((e) => e.id === w.users.admin)!;
    await a.put(`employees/${w.users.admin}`, { name: row.name, email: row.email, roleId: row.role.id, isActive: false }, 409);
  });
});

describe('follow-up categories (workflow 2)', () => {
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    w.at('2027-03-01', '09:00');
    const c = await w.as('caller');
    const add = async (k: string, day: string, time: string, extra: object = {}) => {
      const l = await w.lead('caller');
      ids[k] = (await c.post('follow-ups', { leadId: l.id, dueAt: iso(day, time), ...extra })).id;
    };
    await add('today', '2027-03-01', '15:00');
    await add('tomorrow', '2027-03-02', '11:00');
    await add('upcoming', '2027-03-10', '11:00');
    await add('high', '2027-03-05', '11:00', { priority: 'HIGH' });
    await add('late', '2027-03-01', '10:00');
    await add('done', '2027-03-04', '11:00');
    await add('cancel', '2027-03-04', '12:00');
    await add('move', '2027-03-04', '13:00');
    const fu = async (k: string) => c.get(`follow-ups/${ids[k]}`);
    await c.post(`follow-ups/${ids.done}/complete`, { outcome: 'INTERESTED', remarks: 'Spoke to them', version: (await fu('done')).version });
    await c.post(`follow-ups/${ids.cancel}/cancel`, { remarks: 'Customer asked us not to call this week' });
    await c.post(`follow-ups/${ids.move}/reschedule`, { dueAt: iso('2027-03-06', '13:00'), reason: 'Customer is travelling', version: (await fu('move')).version });
  });
  const inView = async (view: string) => ((await (await w.as('caller')).get(`follow-ups?view=${view}&pageSize=100`)).items as { id: string }[]).map((x) => x.id);

  it('lists each follow-up in the right category', async () => {
    w.at('2027-03-01', '09:00');
    expect(await inView('today')).toEqual(expect.arrayContaining([ids.today, ids.late]));
    expect(await inView('tomorrow')).toContain(ids.tomorrow);
    expect(await inView('upcoming')).toEqual(expect.arrayContaining([ids.upcoming, ids.high, ids.move]));
    expect(await inView('high')).toContain(ids.high);
    expect(await inView('completed')).toEqual([ids.done]);
    expect(await inView('rescheduled')).toEqual([ids.move]);
    expect(await inView('cancelled')).toEqual([ids.cancel]);
    expect(await inView('upcoming')).not.toContain(ids.cancel);
  });
  it('counts every category, including cancelled', async () => {
    const r = await (await w.as('caller')).get('follow-ups');
    expect(r.counts).toMatchObject({ completed: 1, rescheduled: 1, cancelled: 1, high: 1 });
  });
  it('cancelling and rescheduling update the calendar and stop obsolete reminders', async () => {
    const cancelled = await w.prisma.calendarEvent.findFirstOrThrow({ where: { followUpId: ids.cancel } });
    expect(cancelled.status).toBe('CANCELLED');
    expect(await w.prisma.reminder.count({ where: { followUpId: ids.cancel, status: 'SCHEDULED' } })).toBe(0);
    const moved = await w.prisma.calendarEvent.findFirstOrThrow({ where: { followUpId: ids.move } });
    expect(moved.startAt.toISOString()).toBe(iso('2027-03-06', '13:00'));
    const live = await w.prisma.reminder.findMany({ where: { followUpId: ids.move, status: 'SCHEDULED' } });
    expect(live.length).toBeGreaterThan(0);
    expect(live.every((r) => r.fireAt >= zonedToUtc('2027-03-06', '00:00'))).toBe(true);
  });
  it('turns a missed follow-up overdue after the grace period, and the dashboard agrees with the list', async () => {
    const c = await w.as('caller');
    w.at('2027-03-01', '10:05'); await w.reminders();
    const during = { home: (await c.get('home')).cards.overdue, list: (await c.get('follow-ups')).counts.overdue };
    expect(during.home).toBe(during.list);
    w.at('2027-03-01', '11:30'); await w.reminders();
    expect(await inView('overdue')).toContain(ids.late);
    const after = { home: (await c.get('home')).cards.overdue, list: (await c.get('follow-ups')).counts.overdue };
    expect(after.home).toBe(after.list);
    expect(after.list).toBeGreaterThanOrEqual(1);
  });
  it('changes day at midnight in India, not at midnight UTC', async () => {
    // 23:50 IST on 1 March is 18:20 UTC; 00:15 IST on 2 March is still 1 March in UTC.
    w.at('2027-03-01', '23:50');
    expect(await inView('tomorrow')).toContain(ids.tomorrow);
    expect(await inView('today')).not.toContain(ids.tomorrow);
    w.at('2027-03-02', '00:15');
    expect(w.now.toISOString()).toBe('2027-03-01T18:45:00.000Z');
    expect(await inView('today')).toContain(ids.tomorrow);
    expect(await inView('tomorrow')).not.toContain(ids.tomorrow);
    expect(await inView('today')).not.toContain(ids.today);
  });
});

describe('notifications (workflow 5)', () => {
  it('creates a notification on assignment, opens the right record, and keeps the unread count right', async () => {
    const a = await w.as('admin'), c = await w.as('caller2');
    await c.post('notifications/read-all');
    expect((await c.get('notifications')).unread).toBe(0);
    const l = await a.post('leads', { name: 'Notify Me', phone: phone(), assignedToId: w.users.caller2 });
    const list = await c.get('notifications');
    expect(list.unread).toBe(1);
    const item = list.items[0] as { id: string; link: string; readAt: string | null };
    expect(item.link).toContain(l.id);
    await c.post(`notifications/${item.id}/read`);
    expect((await c.get('notifications')).unread).toBe(0);
  });
  it('one employee cannot mark another employee’s notification as read', async () => {
    const a = await w.as('admin');
    await a.post('leads', { name: 'Not Yours', phone: phone(), assignedToId: w.users.caller2 });
    const theirs = ((await (await w.as('caller2')).get('notifications')).items as { id: string; readAt: string | null }[]).find((x) => !x.readAt)!;
    await (await w.as('caller')).post(`notifications/${theirs.id}/read`);
    expect((await w.prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
  });
});

describe('sales conversion: rejected, lost and cancelled outcomes (workflow 3)', () => {
  const soon = () => new Date(w.now.getTime() + 86_400_000).toISOString();
  const quote = async (dealId?: string) => {
    const l = await w.lead('sales'), s = await w.as('sales');
    return s.post('quotations', { leadId: l.id, dealId, expiresOn: '2027-12-31', items: [{ description: 'Annual plan', quantity: 1, unitPrice: 25000, taxRate: 18 }] }) as Promise<{ id: string }>;
  };
  it('a manager can reject a quotation; it can then be neither sent nor accepted', async () => {
    const s = await w.as('sales'), m = await w.as('manager'), q = await quote();
    await s.post(`quotations/${q.id}/submit`);
    expect(await m.post(`quotations/${q.id}/reject`)).toEqual({ status: 'REJECTED' });
    await s.post(`quotations/${q.id}/send`, {}, 409);
    await s.post(`quotations/${q.id}/accept`, {}, 409);
    const n = await w.prisma.notification.findFirst({ where: { userId: w.users.sales, type: 'QUOTATION_DECISION', link: { contains: q.id } } });
    expect(n?.title).toMatch(/rejected/);
  });
  it('records a customer turning down a sent quotation', async () => {
    const s = await w.as('sales'), m = await w.as('manager'), q = await quote();
    await s.post(`quotations/${q.id}/submit`); await m.post(`quotations/${q.id}/approve`); await s.post(`quotations/${q.id}/send`);
    expect(await s.post(`quotations/${q.id}/reject`)).toEqual({ status: 'REJECTED' });
  });
  it('a lost deal needs a reason, keeps it, and cannot be reopened', async () => {
    const s = await w.as('sales'), l = await w.lead('sales'), d = await s.post('deals', { leadId: l.id, value: 50000, nextFollowUpAt: soon() });
    await w.stage(s, d.id, 'DEAL_LOST', {}, 422);
    await w.stage(s, d.id, 'DEAL_LOST', { lossReason: 'Chose another vendor' });
    const lost = await s.get(`deals/${d.id}`);
    expect(lost).toMatchObject({ status: 'LOST', lossReason: 'Chose another vendor' });
    await w.stage(s, d.id, 'NEGOTIATION', {}, [409, 422]);
  });
  it('a cancelled invoice accepts no payment', async () => {
    const s = await w.as('sales'), m = await w.as('manager'), l = await w.lead('sales');
    const d = await s.post('deals', { leadId: l.id, value: 30000, nextFollowUpAt: soon() });
    await w.stage(s, d.id, 'QUALIFIED'); await w.stage(s, d.id, 'PROPOSAL_SENT', { quotationAmount: 30000 });
    const won = await w.stage(s, d.id, 'DEAL_WON', { confirmWon: true, finalValue: 30000 });
    const inv = won.invoiceId as string;
    await m.post(`invoices/${inv}/cancel`);
    await m.post(`invoices/${inv}/payments`, { amount: 100, method: 'UPI', reference: 'UTR-cancelled', paidOn: '2027-03-01', idempotencyKey: 'pay-cancelled' }, 409);
    expect((await w.prisma.invoice.findUniqueOrThrow({ where: { id: inv } })).status).toBe('CANCELLED');
    expect(await w.prisma.payment.count({ where: { invoiceId: inv } })).toBe(0);
  });
});

describe('browser caching of personal data', () => {
  it('tells browsers and proxies not to keep API answers', async () => {
    const c = await w.as('caller');
    const r = await w.http().get('/api/v1/auth/me').set('Cookie', `nx_session=${c.token}`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers.etag).toBeUndefined();
    expect((await w.http().get('/api/v1/leads')).headers['cache-control']).toBe('no-store');
  });
});

describe('deleting enquiries', () => {
  it('lets a Super Admin delete an enquiry with its follow-ups, reminders, calendar entries and activity, and logs it', async () => {
    const a = await w.as('admin'), c = await w.as('caller'), l = await w.lead('caller');
    const f = await c.post('follow-ups', { leadId: l.id, dueAt: new Date(w.now.getTime() + 86_400_000).toISOString() });
    await c.post(`follow-ups/${f.id}/reschedule`, { dueAt: new Date(w.now.getTime() + 2 * 86_400_000).toISOString(), reason: 'Asked to call later', version: (await c.get(`follow-ups/${f.id}`)).version });
    expect(await w.prisma.followUpHistory.count({ where: { followUpId: f.id } })).toBeGreaterThan(0);
    expect(await a.post('leads/delete', { leadIds: [l.id] })).toEqual({ count: 1 });
    expect(await w.prisma.lead.count({ where: { id: l.id } })).toBe(0);
    expect(await w.prisma.followUp.count({ where: { id: f.id } })).toBe(0);
    expect(await w.prisma.followUpHistory.count({ where: { followUpId: f.id } })).toBe(0);
    expect(await w.prisma.reminder.count({ where: { followUpId: f.id } })).toBe(0);
    expect(await w.prisma.calendarEvent.count({ where: { followUpId: f.id } })).toBe(0);
    const log = await w.prisma.auditLog.findFirstOrThrow({ where: { action: 'lead.deleted' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(log.after)).toContain(l.id);
    await a.get(`leads/${l.id}`, 404);
  });
  it('keeps history tables append-only outside a deletion', async () => {
    await expect(w.prisma.$executeRaw`DELETE FROM follow_up_history`).rejects.toThrow(/append-only/);
  });
  it('refuses a telecaller, who may only archive', async () => {
    const l = await w.lead('caller');
    await (await w.as('caller')).post('leads/delete', { leadIds: [l.id] }, 403);
    expect(await w.prisma.lead.count({ where: { id: l.id } })).toBe(1);
  });
  it('refuses an enquiry with a quotation, and deletes nothing of a mixed selection', async () => {
    const s = await w.as('sales'), l = await w.lead('sales'), other = await w.lead('sales');
    await s.post('quotations', { leadId: l.id, expiresOn: '2027-12-31', items: [{ description: 'Annual plan', quantity: 1, unitPrice: 25000, taxRate: 18 }] });
    await (await w.as('admin')).post('leads/delete', { leadIds: [l.id, other.id] }, 409);
    expect(await w.prisma.lead.count({ where: { id: { in: [l.id, other.id] } } })).toBe(2);
  });
});

describe('telephony not connected in production', () => {
  it('refuses demo calls and reports calling as not connected, so no fake calls or recordings are created', async () => {
    const deps = w.rt.deps, real = deps.env;
    deps.env = { ...real, NODE_ENV: 'production' };
    try {
      const c = await w.as('caller'), l = await w.lead('caller');
      expect((await c.get('auth/me')).telephony).toMatchObject({ isSimulated: true, connected: false });
      const before = await w.prisma.callLog.count();
      const r = await c.post('calls', { leadId: l.id, idempotencyKey: 'prod-demo-1' }, 409);
      expect(JSON.stringify(r)).toMatch(/not connected/);
      await c.post('calls/simulate-incoming', { leadId: l.id }, 409);
      expect(await w.prisma.callLog.count()).toBe(before);
    } finally { deps.env = real; }
    expect((await (await w.as('caller')).get('auth/me')).telephony.connected).toBe(true);
  });
});
