import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExotelProvider } from '@nexzware/telephony';
import { domain, World } from './harness';

let w: World;
beforeAll(async () => { w = await World.create('Calls'); });
afterAll(() => w.close());
const event = (callId: string, eventId: string, state: 'RINGING' | 'CONNECTED' | 'ENDED') => domain.calls.applyEvent(w.rt.deps, w.orgId, { callId, eventId, state, occurredAt: w.now });
const save = (c: Awaited<ReturnType<World['as']>>, leadId: string, callId: string, outcome: string, extra: object = {}, status?: number) => c.post('call-desk/outcome', { leadId, callId, outcome, ...extra }, status);
const free = async (who = 'caller') => w.prisma.callLog.updateMany({ where: { userId: w.users[who], state: { notIn: ['ENDED', 'FAILED'] } }, data: { state: 'ENDED' } });

describe('call states', () => {
  it('applies each provider event once and ignores late ones', async () => {
    const l = await w.lead(), c = await w.as('caller'), r = await c.post('calls', { leadId: l.id, idempotencyKey: 'states-0001' });
    expect(await event(r.id, 'e1', 'RINGING')).toBe('applied'); expect(await event(r.id, 'e1', 'RINGING')).toBe('duplicate'); expect(await event(r.id, 'e2', 'CONNECTED')).toBe('applied'); expect(await event(r.id, 'e3', 'RINGING')).toBe('ignored');
    w.now = new Date(w.now.getTime() + 30_000); expect(await event(r.id, 'e4', 'ENDED')).toBe('applied'); expect(await event(r.id, 'e5', 'CONNECTED')).toBe('ignored');
    expect(await w.prisma.callLog.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ state: 'AFTER_CALL_WORK', talkSeconds: 30 });
    await free();
  });
  it('subtracts hold time, and refuses controls at the wrong moment', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id), step = (s: number) => { w.now = new Date(w.now.getTime() + s * 1000); };
    step(10); await c.post(`calls/${id}/hold`); await c.post(`calls/${id}/mute`, {}, 409); step(20); await c.post(`calls/${id}/resume`); await c.post(`calls/${id}/mute`); step(5); await c.post(`calls/${id}/end`);
    expect(await w.prisma.callLog.findUniqueOrThrow({ where: { id } })).toMatchObject({ talkSeconds: 15, holdSeconds: 20, muted: false }); await c.post(`calls/${id}/end`, {}, 409); await free();
  });
  it('starts one call for a double click and one per line', async () => {
    const [a, b] = [await w.lead(), await w.lead()], c = await w.as('caller');
    const same = await Promise.all([1, 2, 3].map(() => c.post('calls', { leadId: a.id, idempotencyKey: 'double-click-1' }, [200, 201, 409])));
    expect(await w.prisma.callLog.count({ where: { leadId: a.id } })).toBe(1); expect(same.some((x) => x.id)).toBe(true);
    await c.post('calls', { leadId: b.id, idempotencyKey: 'second-line-1' }, 409); await free();
  });
  it('never lets two people ring the same customer', async () => {
    const l = await w.lead('caller'), one = await w.as('caller'), two = await w.as('leader');
    const rs = await Promise.all([one, two].map((c, i) => c.post('calls', { leadId: l.id, idempotencyKey: `race-line-${i}` }, [201, 409])));
    expect(rs.filter((r) => r.id)).toHaveLength(1); await free(); await free('leader');
  });
  it('marks unanswered, busy and failed calls as not connected', async () => {
    const c = await w.as('caller');
    for (const s of ['no_answer', 'busy', 'fail']) { const l = await w.lead(), id = await w.connected(c, l.id, s), row = await w.prisma.callLog.findUniqueOrThrow({ where: { id } }); expect(row.connectedAt).toBeNull(); expect(['ENDED', 'FAILED']).toContain(row.state); expect(row.failureReason).toBeTruthy(); }
  });
  it('transfers to an available colleague only', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id);
    await w.prisma.employee.updateMany({ where: { userId: w.users.caller2 }, data: { status: 'ON_BREAK' } }); await c.post(`calls/${id}/transfer`, { userId: w.users.caller2 }, 409);
    await w.prisma.employee.updateMany({ where: { userId: w.users.caller2 }, data: { status: 'AVAILABLE' } }); await c.post(`calls/${id}/transfer`, { userId: w.users.caller2 });
    const d = await w.as('caller2'), inbound = (await d.get('calls/active')).call; expect(inbound).toMatchObject({ direction: 'INBOUND', state: 'RINGING' }); await d.post(`calls/${inbound.id}/accept`); await free(); await free('caller2');
  });
  it('closes a call whose provider went silent', async () => {
    const l = await w.lead(), c = await w.as('caller'), r = await c.post('calls', { leadId: l.id, idempotencyKey: 'silent-0001' }); w.effects = []; w.now = new Date(w.now.getTime() + 4 * 60_000);
    await domain.calls.sweepStaleCalls(w.rt.deps); expect((await w.prisma.callLog.findUniqueOrThrow({ where: { id: r.id } })).state).toBe('FAILED');
  });
});

describe('who may be called', () => {
  it('blocks do-not-call customers everywhere, for good', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id); await c.post(`calls/${id}/end`); await save(c, l.id, id, 'DO_NOT_CALL');
    await c.post('calls', { leadId: l.id, idempotencyKey: 'dnc-0001' }, 409); expect((await c.get('call-desk/queue?tab=all')).items.some((x: { id: string }) => x.id === l.id)).toBe(false);
    await c.post('messages', { leadId: l.id, channel: 'WHATSAPP', body: 'Hi' }, [201, 409]);
    // Deleting and adding the person again does not lose the opt-out.
    const a = await w.as('admin'); await a.post('leads/archive', { leadIds: [l.id] }); const again = await a.post('leads', { name: 'Back again', phone: l.phone, assignedToId: w.users.caller });
    await c.post('calls', { leadId: again.id, idempotencyKey: 'dnc-0002' }, 409);
  });
  it('blocks wrong numbers, archived leads and paused campaigns', async () => {
    const c = await w.as('caller'), a = await w.as('admin'), wrong = await w.lead(), id = await w.connected(c, wrong.id); await c.post(`calls/${id}/end`); await save(c, wrong.id, id, 'WRONG_NUMBER'); await c.post('calls', { leadId: wrong.id, idempotencyKey: 'wrong-0001' }, 409);
    const l = await w.lead(), cp = await a.post('campaigns', { name: 'Spring', startDate: '2027-03-01', memberIds: [w.users.caller] }); await a.post(`campaigns/${cp.id}/leads`, { leadIds: [l.id] }); await a.post(`campaigns/${cp.id}/status`, { status: 'ACTIVE' }); await a.post(`campaigns/${cp.id}/status`, { status: 'PAUSED' });
    await c.post('calls', { leadId: l.id, idempotencyKey: 'paused-0001' }, 409);
  });
  it('refuses real calls outside calling hours and before the compliance check', async () => {
    const l = await w.lead(), sim = w.rt.deps.telephony, t = w.now, real = Object.assign(Object.create(Object.getPrototypeOf(sim)), sim, { placeCall: () => { throw new Error('A test must never place a call'); } });
    Object.defineProperty(real, 'isSimulated', { value: false }); w.rt.deps.telephony = real;
    try { w.at('2027-03-02', '22:00'); await expect((await w.as('caller')).post('calls', { leadId: l.id, idempotencyKey: 'late-0001' }, 201)).rejects.toThrow(/permitted calling hours/); w.at('2027-03-02', '12:00'); await expect((await w.as('caller')).post('calls', { leadId: l.id, idempotencyKey: 'late-0002' }, 201)).rejects.toThrow(/compliance/); } finally { w.rt.deps.telephony = sim; w.now = t; }
  });
});

describe('outcomes', () => {
  it('needs what the outcome promises', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id); await c.post(`calls/${id}/end`);
    await save(c, l.id, id, 'CALL_BACK', {}, 422); await save(c, l.id, id, 'NOT_INTERESTED', {}, 422); await save(c, l.id, id, 'DEMO_REQUESTED', {}, 422);
    await save(c, l.id, id, 'NOT_INTERESTED', { reason: 'No budget' }); await save(c, l.id, id, 'NOT_INTERESTED', { reason: 'Twice' }, 409); expect((await c.get(`leads/${l.id}`)).status).toBe('NOT_INTERESTED');
  });
  it('retries an unanswered call by itself, inside calling hours', async () => {
    const t = w.now; w.at('2027-03-05', '18:30'); const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id, 'no_answer'); await save(c, l.id, id, 'NO_ANSWER');
    const f = await w.prisma.followUp.findFirst({ where: { leadId: l.id } }), lead = await w.prisma.lead.findUniqueOrThrow({ where: { id: l.id } }), next = f?.dueAt ?? lead.nextAttemptAt!;
    expect(next.toISOString()).toBe(new Date('2027-03-06T10:00:00+05:30').toISOString()); w.now = t;
  });
  it('books the demo and opens the deal in one step', async () => {
    const l = await w.lead(), c = await w.as('caller'), id = await w.connected(c, l.id); await c.post(`calls/${id}/end`); const at = new Date(w.now.getTime() + 86_400_000).toISOString();
    const r = await save(c, l.id, id, 'DEMO_REQUESTED', { meeting: { startAt: at } }); expect(r.meetingId).toBeTruthy(); expect((await w.prisma.deal.findFirstOrThrow({ where: { leadId: l.id }, include: { stage: true } })).stage.key).toBe('DEMO_SCHEDULED');
  });
});

describe('Exotel webhooks', () => {
  it('checks the secret, applies once and accepts any order', async () => {
    const sim = w.rt.deps.telephony; w.rt.deps.telephony = new ExotelProvider({ apiKey: 'k', apiToken: 't', accountSid: 'sid', callerId: '+911000000000', webhookSecret: 'hook-secret-123', apiHost: 'api.exotel.com', publicUrl: 'https://crm.example.com' } as never);
    try {
      const l = await w.lead(), call = await w.prisma.callLog.create({ data: { organizationId: w.orgId, leadId: l.id, userId: w.users.caller2, direction: 'OUTBOUND', callType: 'SERVICE', provider: 'exotel', providerCallId: 'exo-1', phone: l.phone, idempotencyKey: 'exo-key-1', startedAt: w.now } });
      const post = (token: string, body: object) => w.http().post(`/api/v1/webhooks/telephony/exotel?token=${token}`).send(body);
      expect((await post('wrong', { CallSid: 'exo-1' })).status).toBe(401);
      const done = { CallSid: 'exo-1', EventType: 'terminal', Status: 'completed', ConversationDuration: '42', CustomField: call.id, DateUpdated: '2027-03-01 10:10:00' }, first = await post('hook-secret-123', done), second = await post('hook-secret-123', done);
      expect(first.status).toBe(200); expect(second.body.status).toBe('duplicate');
      expect(await w.prisma.callLog.findUniqueOrThrow({ where: { id: call.id } })).toMatchObject({ state: 'AFTER_CALL_WORK', talkSeconds: 42 });
      await post('hook-secret-123', { CallSid: 'exo-1', EventType: 'answered', Status: 'in-progress', CustomField: call.id }); expect((await w.prisma.callLog.findUniqueOrThrow({ where: { id: call.id } })).state).toBe('AFTER_CALL_WORK');
      expect((await post('hook-secret-123', { CallSid: 'someone-else', EventType: 'terminal', Status: 'completed' })).body.status).toBe('unknown-call');
    } finally { w.rt.deps.telephony = sim; }
  });
});
