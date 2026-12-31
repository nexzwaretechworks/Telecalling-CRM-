import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { World } from './harness';

/** The complete business flow from the brief, through the HTTP API, with a test clock. The numbers are the 29 steps. */
let w: World;
beforeAll(async () => { w = await World.create('Workflow'); });
afterAll(() => w.close());
const iso = (d: string, t: string) => new Date(`${d}T${t}:00+05:30`).toISOString();

it('takes a lead from an Excel file to a won customer', async () => {
  const admin = await w.as('admin');
  // 1-2: the administrator adds a team leader's team and a telecaller, with a password that works.
  const email = 'asha@workflow.test', made = await admin.post('employees', { name: 'Asha', email, roleId: w.roles.TELECALLER, password: 'Asha-pass-2027', languages: ['Tamil'], dailyCalls: 10 });
  const asha = (made.id ?? (await w.prisma.user.findUniqueOrThrow({ where: { email } })).id) as string; w.users.asha = asha;
  const team = await admin.post('teams', { name: 'Launch team', leaderId: w.users.leader, memberIds: [asha] });
  expect((await admin.get('teams')).find((t: { id: string }) => t.id === team.id).members).toHaveLength(1);

  // 3-5: the team leader uploads an Excel file. Repeated and wrong numbers are found before anything is saved.
  const leader = await w.as('leader'), book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Leads');
  sheet.addRows([['Name', 'Company', 'Phone', 'Service', 'Budget'], ['Ravi', 'Ravi Stores', '+91 10700 00001', 'Web development', 50000], ['Ravi again', '', '1070000001', '', ''], ['Bad number', '', '12', '', ''], ['Mala', 'Mala Textiles', '+91 10700 00002', 'E-commerce', '']]);
  const file = Buffer.from(await book.xlsx.writeBuffer());
  const pre = await request(w.app.getHttpServer()).post('/api/v1/leads/import').set('Cookie', `nx_session=${leader.token}`).set('X-CSRF-Token', leader.csrf).attach('file', file, 'leads.xlsx');
  expect(pre.body).toMatchObject({ total: 4, valid: 2, duplicate: 1, invalid: 1 });
  expect(await w.prisma.lead.count({ where: { organizationId: w.orgId } })).toBe(0);
  // 6: the good rows are saved and assigned to the telecaller.
  expect(await leader.post(`leads/import/${pre.body.id}/commit`, { assignMethod: 'MANUAL', userId: asha })).toMatchObject({ created: 2, skipped: 0 });
  await leader.post(`leads/import/${pre.body.id}/commit`, { assignMethod: 'MANUAL', userId: asha }, 409);

  // 7-8: the telecaller signs in with the real form and sees the lead.
  const login = await w.http().post('/api/v1/auth/login').send({ email, password: 'Asha-pass-2027' });
  expect(login.status).toBe(201);
  const cookie = login.headers['set-cookie']![0]!; expect(cookie).toMatch(/HttpOnly/i);
  let caller = await w.as('asha');
  const lead = (await caller.get('leads?search=Ravi')).items[0]; expect(lead).toMatchObject({ company: 'Ravi Stores', status: 'NEW' });

  // 9-11: a simulated call rings, connects, runs and ends in after-call work.
  const callId = await w.connected(caller, lead.id);
  expect((await caller.get('calls/active')).call).toMatchObject({ id: callId, state: 'CONNECTED', isSimulated: true });
  w.now = new Date(w.now.getTime() + 180_000);
  await caller.post(`calls/${callId}/end`);
  expect((await caller.get('calls/active')).call).toMatchObject({ state: 'AFTER_CALL_WORK', talkSeconds: 180 });
  // The next call is refused until the outcome is saved.
  const other = (await caller.get('leads?search=Mala')).items[0];
  await caller.post('calls', { leadId: other.id, idempotencyKey: 'too-early-1' }, 409);

  // 12-14: Call Back, tomorrow at 11:00.
  const saved = await caller.post('call-desk/outcome', { leadId: lead.id, callId, outcome: 'CALL_BACK', notes: 'Wants to compare prices', followUpAt: iso('2027-03-02', '11:00') });
  const fu = saved.followUpId as string; expect(fu).toBeTruthy();
  expect((await caller.get('follow-ups?view=tomorrow')).items.map((f: { id: string }) => f.id)).toEqual([fu]);
  const cal = await caller.get(`calendar?from=${encodeURIComponent(iso('2027-03-02', '00:00'))}&to=${encodeURIComponent(iso('2027-03-03', '00:00'))}`);
  expect(cal).toHaveLength(1); expect(cal[0]).toMatchObject({ startAt: iso('2027-03-02', '11:00') });
  const plan = await w.prisma.reminder.findMany({ where: { followUpId: fu }, orderBy: [{ fireAt: 'asc' }, { kind: 'asc' }] });
  expect(plan.map((r) => [r.kind, r.fireAt.toISOString()])).toEqual([['PRE', iso('2027-03-02', '10:45')], ['DUE', iso('2027-03-02', '11:00')], ['OVERDUE', iso('2027-03-02', '11:10')], ['ESCALATION', iso('2027-03-02', '11:30')], ['REPEAT', iso('2027-03-02', '11:30')], ['ESCALATION_2', expect.any(String)]].slice(0, plan.length));

  // 15-16: nothing at 10:44, one reminder at 10:45, and none twice.
  const inbox = async (who: string) => ((await (await w.as(who)).get('notifications')).items as { type: string }[]).map((n) => n.type);
  w.at('2027-03-02', '10:44'); expect(await w.reminders()).toBe(0);
  w.at('2027-03-02', '10:45'); expect(await w.reminders()).toBe(1); expect(await w.reminders()).toBe(0);
  expect(await inbox('asha')).toContain('FOLLOW_UP_REMINDER');
  // 17: overdue at 11:10, not before.
  w.at('2027-03-02', '11:09'); await w.reminders(); caller = await w.as('asha');
  expect((await caller.get(`follow-ups/${fu}`)).status).toBe('PENDING');
  w.at('2027-03-02', '11:10'); await w.reminders();
  expect((await caller.get(`follow-ups/${fu}`)).status).toBe('OVERDUE');
  expect(await inbox('leader')).not.toContain('FOLLOW_UP_ESCALATION');
  // 18: the team leader hears about it at 11:30.
  w.at('2027-03-02', '11:30'); await w.reminders();
  expect(await inbox('leader')).toContain('FOLLOW_UP_ESCALATION');

  // 19-20: rescheduling replaces every waiting reminder.
  caller = await w.as('asha'); w.effects = [];
  await caller.post(`follow-ups/${fu}/reschedule`, { dueAt: iso('2027-03-02', '16:00'), reason: 'Customer is in a meeting' });
  const after = await w.prisma.reminder.findMany({ where: { followUpId: fu } });
  expect(after.filter((r) => r.status === 'SCHEDULED').every((r) => r.fireAt >= new Date(iso('2027-03-02', '15:45')))).toBe(true);
  expect(w.effects.find((e) => e.type === 'reminders')).toMatchObject({ type: 'reminders' });
  expect((await caller.get(`follow-ups/${fu}`)).status).toBe('PENDING');

  // 21-23: the second call completes the follow-up, and "Interested" opens a deal.
  w.at('2027-03-02', '15:50'); caller = await w.as('asha');
  const call2 = await w.connected(caller, lead.id); w.now = new Date(w.now.getTime() + 60_000); await caller.post(`calls/${call2}/end`);
  const hot = await caller.post('call-desk/outcome', { leadId: lead.id, callId: call2, outcome: 'INTERESTED', notes: 'Ready for a demo', dealValue: 60000, followUpAt: iso('2027-03-03', '12:00') });
  expect((await caller.get(`follow-ups/${fu}`)).status).toBe('COMPLETED');
  expect(await w.prisma.reminder.count({ where: { followUpId: fu, status: 'SCHEDULED' } })).toBe(0);
  const dealId = hot.dealId as string, sales = await w.as('sales');
  expect((await sales.get(`deals/${dealId}`))).toMatchObject({ stage: { key: 'INTERESTED' }, status: 'OPEN' });

  // 24: a demo is booked and the deal moves.
  await sales.post('meetings', { leadId: lead.id, dealId, type: 'DEMO', startAt: iso('2027-03-04', '15:00') });
  expect((await sales.get(`deals/${dealId}`)).stage.key).toBe('DEMO_SCHEDULED');
  // 25: quotation with approval.
  const q = await sales.post('quotations', { leadId: lead.id, dealId, expiresOn: '2027-03-20', items: [{ description: 'Business website', quantity: 1, unitPrice: 60000, discountPct: 10, taxRate: 18 }] });
  expect(q.total).toBe('63720');
  await sales.post(`quotations/${q.id}/send`, {}, 409); await sales.post(`quotations/${q.id}/submit`); await sales.post(`quotations/${q.id}/approve`, {}, 403);
  await (await w.as('manager')).post(`quotations/${q.id}/approve`); await sales.post(`quotations/${q.id}/send`);
  await w.stage(sales, dealId, 'PROPOSAL_SENT');
  // 26-27: negotiation, then won.
  await w.stage(sales, dealId, 'NEGOTIATION');
  const before = await (await w.as('manager')).get('dashboard?range=today');
  await w.stage(sales, dealId, 'DEAL_WON', { finalValue: 63720 }, 422);
  const won = await w.stage(sales, dealId, 'DEAL_WON', { confirmWon: true, finalValue: 63720 });
  // 28: customer, invoice, onboarding task and handover exist.
  const customer = await (await w.as('support')).get(`customers/${won.customerId}`);
  expect(customer).toMatchObject({ name: 'Ravi', status: 'ACTIVE' }); expect(customer.tasks[0].type).toBe('ONBOARDING'); expect(customer.handovers).toHaveLength(1);
  expect(customer.invoices[0]).toMatchObject({ status: 'DRAFT', total: '63720', paid: '0' });
  // 29: the dashboard moved and the whole history is still there.
  const now = await (await w.as('manager')).get('dashboard?range=today'), kpi = (d: { kpis: { key: string; value: number }[] }, k: string) => d.kpis.find((x) => x.key === k)!.value;
  expect(kpi(now, 'converted') - kpi(before, 'converted')).toBe(1); expect(kpi(now, 'revenue') - kpi(before, 'revenue')).toBe(63720);
  const types = ((await (await w.as('manager')).get(`leads/${lead.id}/timeline`)) as { type: string }[]).map((t) => t.type);
  for (const t of ['CREATED', 'ASSIGNMENT', 'CALL', 'OUTCOME', 'FOLLOW_UP', 'MEETING', 'QUOTATION', 'DEAL', 'CUSTOMER']) expect(types).toContain(t);
  expect(await w.prisma.dealStageHistory.count({ where: { dealId } })).toBeGreaterThanOrEqual(5);
});
