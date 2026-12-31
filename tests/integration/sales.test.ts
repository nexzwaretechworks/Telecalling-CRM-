import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { domain, World, type Client } from './harness';

let w: World, sales: Client, manager: Client;
beforeAll(async () => { w = await World.create('Sales'); sales = await w.as('sales'); manager = await w.as('manager'); });
afterAll(() => w.close());
const soon = () => new Date(w.now.getTime() + 86_400_000).toISOString();
const deal = async (value = 100000) => { const l = await w.lead('sales'), d = await sales.post('deals', { leadId: l.id, value, nextFollowUpAt: soon() }); return { lead: l, id: d.id as string }; };
const win = async (value = 100000) => { const d = await deal(value); await w.stage(sales, d.id, 'QUALIFIED'); await w.stage(sales, d.id, 'PROPOSAL_SENT', { quotationAmount: value }); return { ...d, won: await w.stage(sales, d.id, 'DEAL_WON', { confirmWon: true, finalValue: value }) }; };

describe('pipeline rules', () => {
  it('refuses jumps and missing details', async () => {
    const { id } = await deal(0); await w.stage(sales, id, 'NEGOTIATION', {}, 422); await w.stage(sales, id, 'DEAL_WON', { confirmWon: true, finalValue: 5 }, 422); await w.stage(sales, id, 'QUALIFIED'); await w.stage(sales, id, 'PROPOSAL_SENT', {}, 422); await w.stage(sales, id, 'DEAL_LOST', {}, 422);
    await w.stage(sales, id, 'PROPOSAL_SENT', { quotationAmount: 500 }); expect(await w.stage(sales, id, 'DEAL_LOST', { lossReason: 'Price' })).toMatchObject({ status: 'LOST' });
  });
  it('lets one of two simultaneous moves win', async () => {
    const { id } = await deal(), d = await sales.get(`deals/${id}`), body = (stage: string) => ({ stage, version: d.version, nextFollowUpAt: soon() }), rs = await Promise.all(['CONTACTED', 'INTERESTED'].map((s) => sales.post(`deals/${id}/move`, body(s), [201, 409]))); expect(rs.filter((r) => !r.error)).toHaveLength(1);
  });
  it('needs a next follow-up on open deals', async () => { const { id, lead } = await deal(); await w.prisma.followUp.updateMany({ where: { leadId: lead.id }, data: { status: 'CANCELLED' } }); const d = await sales.get(`deals/${id}`); await sales.post(`deals/${id}/move`, { stage: 'CONTACTED', version: d.version }, 422); });
  it('never reopens a won deal', async () => { const { id } = await win(); await w.stage(sales, id, 'NEGOTIATION', {}, 422); });
});

describe('money', () => {
  it('adds paise exactly', async () => {
    const l = await w.lead('sales'), q = await sales.post('quotations', { leadId: l.id, expiresOn: '2027-03-31', items: [{ description: 'A', quantity: 3, unitPrice: 0.1, taxRate: 0 }, { description: 'B', quantity: 1, unitPrice: 0.2, taxRate: 0 }, { description: 'C', quantity: 1.5, unitPrice: 333.33, discountPct: 7.5, taxRate: 18 }] });
    expect(q).toMatchObject({ subtotal: '500.5', discount: '37.5', tax: '83.25', total: '546.25' });
  });
  it('numbers documents without gaps or repeats under load', async () => {
    const l = await w.lead('sales'), qs = await Promise.all(Array.from({ length: 6 }, () => sales.post('quotations', { leadId: l.id, expiresOn: '2027-03-31', items: [{ description: 'X', quantity: 1, unitPrice: 1 }] }))), n = qs.map((q) => Number(q.number.split('/').pop())).sort((a, b) => a - b); expect(new Set(n).size).toBe(6); expect(n[5]! - n[0]!).toBe(5);
  });
  it('makes PDF files', async () => { const l = await w.lead('sales'), q = await sales.post('quotations', { leadId: l.id, expiresOn: '2027-03-31', items: [{ description: 'X', quantity: 1, unitPrice: 1 }] }), r = await w.http().get(`/api/v1/quotations/${q.id}/pdf`).set('Cookie', `nx_session=${sales.token}`).buffer().parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }); expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-'); });
  it('marks an invoice paid only through confirmed payments', async () => {
    const { won } = await win(1000), inv = won.invoiceId as string, pay = (amount: number, key: string, status?: number) => manager.post(`invoices/${inv}/payments`, { amount, method: 'UPI', reference: `UTR-${key}`, paidOn: '2027-03-01', idempotencyKey: `payment-${key}` }, status), state = async () => (await w.prisma.invoice.findUniqueOrThrow({ where: { id: inv } })).status;
    await pay(100, 'early', 409); await manager.post(`invoices/${inv}/issue`); await sales.post(`invoices/${inv}/payments`, { amount: 1, method: 'UPI', reference: 'x', paidOn: '2027-03-01', idempotencyKey: 'sales-tries' }, 403);
    await pay(400, 'one'); await pay(400, 'one'); expect(await state()).toBe('PARTIALLY_PAID'); await pay(700, 'over', 422); await manager.post(`invoices/${inv}/cancel`, {}, 409); await pay(600, 'two'); expect(await state()).toBe('PAID');
    expect(await w.prisma.payment.count({ where: { invoiceId: inv } })).toBe(2);
  });
  it('expires quotations by itself', async () => { const l = await w.lead('sales'), q = await sales.post('quotations', { leadId: l.id, expiresOn: '2027-03-01', items: [{ description: 'X', quantity: 1, unitPrice: 1 }] }), t = w.now; w.at('2027-03-02', '00:01'); await domain.runMaintenance(w.rt.deps); w.now = t; expect((await w.prisma.quotation.findUniqueOrThrow({ where: { id: q.id } })).status).toBe('EXPIRED'); });
});

describe('reports', () => {
  it('agree with the dashboard and with the lists behind it', async () => {
    const c = await w.as('caller'); for (const s of ['answer', 'answer', 'no_answer']) { const l = await w.lead(), id = await w.connected(c, l.id, s); if (s === 'answer') { w.now = new Date(w.now.getTime() + 60_000); await c.post(`calls/${id}/end`); await c.post('call-desk/outcome', { leadId: l.id, callId: id, outcome: 'NOT_INTERESTED', reason: 'Test' }); } }
    const dash = await manager.get('dashboard?range=today'), k = Object.fromEntries(dash.kpis.map((x: { key: string; value: number }) => [x.key, x.value])), day = (await manager.get('reports/daily-calls?range=today')).rows[0], list = await manager.get('calls?range=today'), rev = (await manager.get('reports/revenue?range=today')).rows;
    expect(k.calls).toBe(3); expect(day.calls).toBe(3); expect(list.total).toBe(3); expect(k.connected).toBe(2); expect(day.connected).toBe(2); expect((await manager.get('calls?range=today&connected=true')).total).toBe(2); expect(day.rate).toBe(66.7);
    const won = await w.prisma.deal.aggregate({ where: { organizationId: w.orgId, status: 'WON' }, _sum: { finalValue: true } }); expect(k.revenue).toBe(Number(won._sum.finalValue)); expect(JSON.stringify(rev)).toContain(String(k.revenue));
  });
  it('gives every report in every format', async () => {
    for (const { key } of await manager.get('reports') as { key: string }[]) { const r = await manager.get(`reports/${key}?range=month`); expect(r.columns.length).toBeGreaterThan(1); for (const f of ['csv', 'xlsx', 'pdf']) { const x = await w.http().get(`/api/v1/reports/${key}?range=month&format=${f}`).set('Cookie', `nx_session=${manager.token}`); expect([key, f, x.status]).toEqual([key, f, 200]); } }
  });
  it('limits a team leader to the team', async () => { const l = await w.as('leader'), rows = (await l.get('reports/employee-productivity?range=month')).rows as { name: string }[]; expect(rows.map((r) => r.name)).not.toContain('sales'); });
});

describe('quality, support, messages, attendance', () => {
  it('scores a call once, never by the caller, and lets the caller acknowledge', async () => {
    const qa = await w.as('qa'), c = await w.as('caller'), call = (await qa.get('calls?connected=true&reviewed=false')).items[0], crit = await qa.get('quality/criteria') as { id: string; maxPoints: number }[], scores = crit.map((x) => ({ criterionId: x.id, points: x.maxPoints }));
    await qa.post('quality/reviews', { callId: call.id, scores: scores.map((s) => ({ ...s, points: 99 })) }, 422); await qa.post('quality/reviews', { callId: call.id, scores: scores.slice(1) }, 422); await c.post('quality/reviews', { callId: call.id, scores }, 403);
    const r = await qa.post('quality/reviews', { callId: call.id, scores }); expect(r.total).toBe(100); await qa.post('quality/reviews', { callId: call.id, scores }, 409); await qa.post(`quality/reviews/${r.id}/acknowledge`, {}, 404); await c.post(`quality/reviews/${r.id}/acknowledge`);
  });
  it('needs a resolution before a ticket closes', async () => { const s = await w.as('support'), cust = (await s.get('customers')).items[0], t = await s.post('tickets', { customerId: cust.id, subject: 'Help', description: 'Broken' }); await s.patch(`tickets/${t.id}`, { status: 'RESOLVED' }, 422); await s.patch(`tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Fixed' }); });
  it('keeps messages in the sandbox and respects opt-outs', async () => {
    const l = await w.lead('sales'), m = await sales.post('messages', { leadId: l.id, channel: 'WHATSAPP', body: 'Hi {{first_name}}' }); expect(m).toMatchObject({ isSandbox: true, body: 'Hi Customer' }); await domain.messaging.deliver(w.rt.deps, w.orgId, m.id, true); expect((await w.prisma.communicationLog.findUniqueOrThrow({ where: { id: m.id } })).providerMessageId).toMatch(/^sandbox/);
    await (await w.as('admin')).post('admin/suppression', { phone: l.phone, channel: 'WHATSAPP' }); await sales.post('messages', { leadId: l.id, channel: 'WHATSAPP', body: 'Again' }, 409);
  });
  it('counts working time without breaks', async () => {
    const t = w.now, step = async (m: number, a: string) => { w.now = new Date(w.now.getTime() + m * 60_000); await (await w.as('caller2')).post(`attendance/${a}`); }; await step(0, 'in'); await step(60, 'break-start'); await step(15, 'break-end'); await step(45, 'out');
    const row = (await manager.get(`attendance?range=today&userId=${w.users.caller2}`))[0]; expect(row).toMatchObject({ workedMinutes: 105, breakMinutes: 15 }); w.now = t;
  });
});

describe('AI assistant', () => {
  it('changes nothing before the user confirms, and marks the audit entry', async () => {
    const l = await w.lead('caller', { name: 'Kavitha Raman' }), c = await w.as('caller'), n = () => w.prisma.followUp.count({ where: { leadId: l.id } }), r = await c.post('ai/command', { text: 'Kavitha-ku naalaikku kaalai 11 manikku callback podu' }); expect(r.confirm).toHaveLength(1); expect(await n()).toBe(0);
    await (await w.as('caller2')).post('ai/command', { text: 'x', confirmToken: r.confirm[0].token }, 400); await c.post('ai/command', { text: 'x', confirmToken: r.confirm[0].token }); expect(await n()).toBe(1);
    expect((await w.prisma.followUp.findFirstOrThrow({ where: { leadId: l.id } })).dueAt.toISOString()).toBe('2027-03-02T05:30:00.000Z'); expect(await w.prisma.auditLog.count({ where: { viaAi: true, organizationId: w.orgId } })).toBeGreaterThan(0);
  });
  it('has no more rights than its user', async () => { const l = await w.lead('caller2', { name: 'Hidden Harish' }), c = await w.as('caller'); expect((await c.post('ai/command', { text: 'Schedule a callback for Hidden Harish tomorrow at 11 am' })).confirm).toBeUndefined(); await c.post('ai/command', { text: 'Prepare a quotation of 5000 for Hidden Harish' }, 403); expect(l.id).toBeTruthy(); });
  it('asks before it sends anything outside, and survives a broken provider', async () => {
    let sent = 0; const deps = w.rt.deps, old = deps.ai; deps.ai = { name: 'Outside', isExternal: true, canTranscribe: false, json: async () => { sent++; throw new Error('quota'); }, transcribe: async () => '' } as never;
    try { const c = await w.as('caller'); expect((await c.post('ai/command', { text: 'blorp the frobnicator' })).needsConsent).toBe('Outside'); expect(sent).toBe(0); expect((await c.post('ai/command', { text: 'blorp the frobnicator', allowExternal: true })).message).toMatch(/could not answer/); expect(sent).toBe(1); } finally { deps.ai = old; }
  });
});
