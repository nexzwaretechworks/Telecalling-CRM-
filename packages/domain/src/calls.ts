import { randomUUID } from 'node:crypto';
import { isUniqueViolation, type CallLog, type Prisma } from '@nexzware/database';
import { canMoveCall, dateKey, dayRange, formatDuration, inCallingWindow, LIVE_CALL_STATES, OPEN_CALL_STATES, resolveRange, type CallState, type Presence } from '@nexzware/shared';
import type { callQuery, queueQuery, startCallInput } from '@nexzware/validation';
import { TelephonyError } from '@nexzware/telephony';
import type { z } from 'zod';
import { activity, conflict, DomainError, emit, inTx, invalid, leadScope, need, notFound, notify, page, paging, realtime, showPhone, systemCtx, userFilter, userLite, visibleUsers, type Ctx, type Deps } from './core';
import { getLead, isSuppressed, leadInclude, present, searchWhere } from './leads';

const include = { lead: { select: { id: true, code: true, name: true, company: true } }, user: userLite, campaign: userLite, transferTo: userLite, disposition: true, recording: { select: { id: true, isSimulated: true, durationSec: true } }, review: { select: { id: true, total: true, maxTotal: true } } } satisfies Prisma.CallLogInclude;
type CallRow = Prisma.CallLogGetPayload<{ include: typeof include }>;
const presentCall = (ctx: Ctx, c: CallRow) => ({ ...c, phone: showPhone(ctx, c.phone) });

export async function setPresence(c: Ctx, userId: string | null, status: Presence) {
  if (!userId) return;
  await c.db.employee.updateMany({ where: { userId, status: { not: status } }, data: { status, statusSince: c.now } });
  await realtime(c, { userId }, 'presence', { status });
  await realtime(c, { monitor: true }, 'monitor.changed');
}
export const openCall = (ctx: Ctx, userId = ctx.user.id!) => ctx.db.callLog.findFirst({ where: { userId, state: { in: OPEN_CALL_STATES } }, orderBy: { startedAt: 'desc' } });
/** Survives page changes and refreshes: the browser asks the server which call is open. */
export async function active(ctx: Ctx) {
  const c = await ctx.db.callLog.findFirst({ where: { userId: ctx.user.id!, state: { in: OPEN_CALL_STATES } }, include, orderBy: { startedAt: 'desc' } });
  return c ? { ...presentCall(ctx, c), serverNow: ctx.now } : null;
}

/**
 * The one place that closes after-call work without an outcome: used when the agent dismisses the call and when the
 * enquiry behind it is deleted. Only calls waiting for an outcome are touched; live calls are never closed here.
 * Each agent is set available again and their open tabs are told to refresh.
 */
export async function closeWrapUps(c: Ctx, where: Prisma.CallLogWhereInput, note: string) {
  const rows = await c.db.callLog.findMany({ where: { AND: [where, { state: 'AFTER_CALL_WORK' }] }, select: { id: true, userId: true, direction: true } });
  if (!rows.length) return 0;
  await c.db.callLog.updateMany({ where: { id: { in: rows.map((r) => r.id) }, state: 'AFTER_CALL_WORK' }, data: { state: 'ENDED', lastEventAt: c.now, failureReason: note } });
  for (const r of rows) {
    await setPresence(c, r.userId, 'AVAILABLE');
    if (r.userId) await realtime(c, { userId: r.userId }, 'call.updated', { id: r.id, state: 'ENDED', direction: r.direction });
  }
  return rows.length;
}
/** Closes the agent's ended call without an outcome. A call still in progress must be ended first. */
export async function dismiss(ctx: Ctx, id: string) {
  need(ctx, 'calls.make');
  const call = await mine(ctx, id);
  if (LIVE_CALL_STATES.includes(call.state)) throw conflict('End the call before closing it.');
  if (call.state === 'AFTER_CALL_WORK') await inTx(ctx, (c) => closeWrapUps(c, { id, userId: ctx.user.id! }, 'Closed without an outcome'));
  return active(ctx);
}

export async function checkEligibility(ctx: Ctx, lead: Prisma.LeadGetPayload<{ include: { campaign: true } }>, callType: string) {
  const s = ctx.settings.calling, warnings: string[] = [];
  if (lead.archivedAt) throw conflict('This enquiry is archived.');
  if (lead.phoneInvalid) throw conflict('This number is marked as wrong. Correct it before calling.');
  if (lead.doNotCall || (await isSuppressed(ctx, lead.phone))) throw conflict('This customer is on the do-not-call list.');
  if (callType === 'PROMOTIONAL') {
    if (s.requireConsentForPromotional && lead.consentStatus !== 'GRANTED') throw conflict('Promotional calls need recorded consent for this customer.');
    const cp = lead.campaign && ['ACTIVE', 'PAUSED'].includes(lead.campaign.status) ? lead.campaign : null;
    if (cp?.status === 'PAUSED') throw conflict(`The campaign "${cp.name}" is paused.`);
    const w = { start: cp?.callStart ?? s.windowStart, end: cp?.callEnd ?? s.windowEnd, days: s.days };
    if (!inCallingWindow(ctx.now, w, ctx.tz)) {
      const text = `Outside the permitted calling hours (${w.start} to ${w.end}).`;
      if (ctx.deps.telephony.isSimulated) warnings.push(`${text} Allowed only because this is a demo call.`); else throw conflict(text);
    }
    if (!ctx.deps.telephony.isSimulated && !s.complianceVerified) throw conflict('An administrator must confirm the calling-compliance checklist in Settings before real promotional calls.');
  }
  return warnings;
}

/** In production the demo telephony provider must not invent calls, recordings or call statistics. */
export const callingConnected = (ctx: Ctx) => !(ctx.deps.telephony.isSimulated && ctx.deps.env.NODE_ENV === 'production');
const NOT_CONNECTED = 'Calling from the CRM is not connected yet. Dial the number from your phone, then record the outcome on the follow-up.';

export async function start(ctx: Ctx, input: z.output<typeof startCallInput>) {
  need(ctx, 'calls.make');
  if (!callingConnected(ctx)) throw conflict(NOT_CONNECTED);
  const provider = ctx.deps.telephony;
  const again = await ctx.db.callLog.findFirst({ where: { idempotencyKey: input.idempotencyKey, userId: ctx.user.id! } });
  if (again) return { id: again.id, warnings: [] as string[] };
  const lead = await ctx.db.lead.findFirst({ where: { AND: [{ id: input.leadId }, leadScope(ctx)] }, include: { campaign: true } });
  if (!lead) throw notFound('Enquiry');
  const warnings = await checkEligibility(ctx, lead, input.callType);
  const open = await openCall(ctx);
  if (open) throw conflict(open.state === 'AFTER_CALL_WORK' ? 'Save the outcome of your last call first.' : 'You already have a call in progress.', { callId: open.id });
  let call: CallLog;
  try {
    call = await inTx(ctx, async (c) => {
      const row = await c.db.callLog.create({ data: { organizationId: c.orgId, leadId: lead.id, userId: c.user.id, campaignId: lead.campaignId, direction: 'OUTBOUND', callType: input.callType, provider: provider.name, isSimulated: provider.isSimulated, phone: lead.phone, idempotencyKey: input.idempotencyKey, startedAt: c.now } });
      await c.db.lead.update({ where: { id: lead.id }, data: { callAttempts: { increment: 1 } } });
      if (lead.campaignId) await c.db.campaignLead.updateMany({ where: { leadId: lead.id, campaignId: lead.campaignId }, data: { attempts: { increment: 1 }, status: 'IN_PROGRESS' } });
      await setPresence(c, c.user.id, 'RINGING');
      return row;
    });
  } catch (e) { if (isUniqueViolation(e)) throw conflict('This customer or your line is already on a call.'); throw e; }
  // The provider is contacted after the commit: the unique indexes have already ruled out a second identical call.
  try {
    const agent = await ctx.db.user.findUniqueOrThrow({ where: { id: ctx.user.id! }, select: { phone: true } });
    const res = await provider.placeCall({ correlationId: call.id, agentPhone: agent.phone, customerPhone: lead.phone, record: ctx.settings.calling.recordCalls, scenario: input.scenario });
    await ctx.db.callLog.update({ where: { id: call.id }, data: { providerCallId: res.providerCallId } });
    for (const s of res.simulated ?? []) await emit(ctx, { type: 'simulate', event: { orgId: ctx.orgId, callId: call.id, eventId: `sim:${s.state}`, state: s.state, failureReason: s.failureReason, delayMs: s.delayMs } });
  } catch (e) {
    const reason = e instanceof TelephonyError ? e.message : 'The telephony provider could not be reached.';
    await applyEvent(ctx.deps, ctx.orgId, { callId: call.id, eventId: 'place-failed', state: 'FAILED', occurredAt: ctx.now, failureReason: reason });
    throw new DomainError(502, 'TELEPHONY', reason);
  }
  await realtime(ctx, { userId: ctx.user.id! }, 'call.updated');
  return { id: call.id, warnings };
}

export interface CallEventInput { callId?: string; provider?: string; providerCallId?: string; eventId: string; state: CallState; occurredAt: Date; talkSeconds?: number; recordingUrl?: string; failureReason?: string; payload?: object }
/** The single path for every call change: webhooks, the simulator and agent controls. Duplicate and out-of-order events are recorded once and change nothing. */
export async function applyEvent(deps: Deps, orgId: string, ev: CallEventInput): Promise<'applied' | 'duplicate' | 'ignored' | 'unknown-call'> {
  const ctx = await systemCtx(deps, orgId);
  return inTx(ctx, async (c) => {
    const found = await c.db.callLog.findFirst({ where: ev.callId ? { id: ev.callId } : { provider: ev.provider, providerCallId: ev.providerCallId }, select: { id: true } });
    if (!found) return 'unknown-call';
    await c.db.$queryRaw`SELECT id FROM call_logs WHERE id = ${found.id}::uuid FOR UPDATE`;
    const call = await c.db.callLog.findUniqueOrThrow({ where: { id: found.id }, include: { lead: true, recording: true } });
    const inserted = await c.db.callEvent.createMany({ data: [{ organizationId: orgId, callId: call.id, type: ev.state, providerEventId: ev.eventId, occurredAt: ev.occurredAt, payload: ev.payload ? (JSON.parse(JSON.stringify(ev.payload)) as Prisma.InputJsonValue) : undefined }], skipDuplicates: true });
    if (!inserted.count) return 'duplicate';
    if (ev.eventId === 'sim:timeout' && call.state !== 'RINGING') return 'ignored'; // the call was answered in time
    const talked = Boolean(call.connectedAt) || (ev.talkSeconds ?? 0) > 0;
    const ending = ev.state === 'ENDED' || ev.state === 'AFTER_CALL_WORK';
    const to: CallState = ending ? (talked && call.userId && !call.outcome ? 'AFTER_CALL_WORK' : 'ENDED') : ev.state;
    if (!canMoveCall(call.state, to)) return 'ignored';
    const at = ev.occurredAt, d: Prisma.CallLogUncheckedUpdateInput = { state: to, lastEventAt: at };
    const heldFor = call.heldAt ? Math.max(0, Math.round((at.getTime() - call.heldAt.getTime()) / 1000)) : 0;
    if (to === 'RINGING') d.ringingAt = at;
    if (to === 'CONNECTED') { if (!call.connectedAt) d.connectedAt = at; if (call.heldAt) { d.holdSeconds = call.holdSeconds + heldFor; d.heldAt = null; } }
    if (to === 'ON_HOLD') d.heldAt = at;
    if (ending || to === 'FAILED') {
      d.endedAt = at; d.muted = false; d.failureReason = ev.failureReason;
      if (talked) {
        const start = call.connectedAt ?? new Date(at.getTime() - ev.talkSeconds! * 1000);
        const hold = call.holdSeconds + heldFor;
        Object.assign(d, { connectedAt: start, holdSeconds: hold, heldAt: null, talkSeconds: ev.talkSeconds ?? Math.max(0, Math.round((at.getTime() - start.getTime()) / 1000) - hold) });
      } else if (call.direction === 'INBOUND') d.missed = true;
    }
    const after = await c.db.callLog.update({ where: { id: call.id }, data: d });
    if (to === 'CONNECTED' && !call.connectedAt && call.leadId) await c.db.lead.update({ where: { id: call.leadId }, data: { lastContactedAt: at, ...(call.lead?.status === 'NEW' ? { status: 'CONTACTED' } : {}) } });
    if (ending || to === 'FAILED') {
      const name = call.lead?.name ?? showPhone(c, call.phone);
      if (talked && !call.recording && (ev.recordingUrl || (call.isSimulated && c.settings.calling.recordCalls))) await c.db.callRecording.create({ data: { organizationId: orgId, callId: call.id, externalUrl: ev.recordingUrl, isSimulated: call.isSimulated, durationSec: after.talkSeconds, mime: ev.recordingUrl ? 'audio/mpeg' : 'audio/wav', deleteAfter: new Date(at.getTime() + c.settings.retention.recordingDays * 86_400_000) } });
      if (call.leadId) await activity({ ...c, user: { ...c.user, id: call.userId } }, call.leadId, 'CALL', talked ? `${call.direction === 'INBOUND' ? 'Incoming' : 'Outgoing'} call · ${formatDuration(after.talkSeconds)}` : after.missed ? 'Missed incoming call' : `Call not connected${ev.failureReason ? ` (${ev.failureReason})` : ''}`, call.isSimulated ? 'Demo call' : null, { callId: call.id }, at);
      if (after.missed) await notify(c, [call.userId], { type: 'MISSED_CALL', title: `Missed call from ${name}`, link: call.leadId ? `/call-desk?lead=${call.leadId}` : '/calls?missed=true', dedupeKey: `missed:${call.id}` });
    }
    await setPresence(c, call.userId, to === 'AFTER_CALL_WORK' ? 'AFTER_CALL_WORK' : to === 'ENDED' || to === 'FAILED' ? 'AVAILABLE' : to === 'DIALING' || to === 'RINGING' ? 'RINGING' : 'ON_CALL');
    if (call.userId) await realtime(c, { userId: call.userId }, 'call.updated', { id: call.id, state: to, direction: call.direction });
    return 'applied';
  });
}

async function mine(ctx: Ctx, id: string) {
  const c = await ctx.db.callLog.findFirst({ where: { id, userId: ctx.user.id! }, include: { lead: true } });
  if (!c) throw notFound('Call');
  return c;
}
export type Control = 'mute' | 'unmute' | 'hold' | 'resume' | 'end' | 'accept' | 'decline';
export async function control(ctx: Ctx, id: string, action: Control) {
  need(ctx, 'calls.make');
  const call = await mine(ctx, id), cap = ctx.deps.telephony.capabilities;
  const supported = { mute: cap.mute, unmute: cap.mute, hold: cap.hold, resume: cap.hold, end: cap.hangup, accept: cap.inbound, decline: cap.inbound }[action];
  if (!supported) throw new DomainError(409, 'UNSUPPORTED', cap.note ?? 'Your telephony provider does not support this control.');
  if (action === 'mute' || action === 'unmute') {
    if (call.state !== 'CONNECTED') throw conflict('You can mute only while the call is connected.');
    await ctx.db.callLog.update({ where: { id }, data: { muted: action === 'mute' } });
    await realtime(ctx, { userId: ctx.user.id! }, 'call.updated');
  } else {
    if ((action === 'accept' || action === 'decline') && (call.direction !== 'INBOUND' || call.state !== 'RINGING')) throw conflict('This call is no longer ringing.');
    const state: CallState = action === 'hold' ? 'ON_HOLD' : action === 'resume' || action === 'accept' ? 'CONNECTED' : 'ENDED';
    const r = await applyEvent(ctx.deps, ctx.orgId, { callId: id, eventId: `agent:${action}:${randomUUID()}`, state, occurredAt: ctx.now, failureReason: call.connectedAt || state !== 'ENDED' ? undefined : action === 'decline' ? 'declined' : 'cancelled' });
    if (r !== 'applied') throw conflict('The call has already changed. The latest state is shown.');
  }
  return active(ctx);
}
/** Hands the live call to a colleague. Their phone rings and this agent moves to after-call work. */
export async function transfer(ctx: Ctx, id: string, userId: string) {
  need(ctx, 'calls.make');
  if (!ctx.deps.telephony.capabilities.transfer) throw new DomainError(409, 'UNSUPPORTED', ctx.deps.telephony.capabilities.note ?? 'Transfer is not supported.');
  const call = await mine(ctx, id);
  if (call.state !== 'CONNECTED' && call.state !== 'ON_HOLD') throw conflict('Only a connected call can be transferred.');
  const target = await ctx.db.user.findFirst({ where: { id: userId, isActive: true, employee: { status: 'AVAILABLE' } }, include: { employee: true } });
  if (!target || target.id === ctx.user.id) throw conflict('Choose a colleague who is available.');
  if (await openCall(ctx, userId)) throw conflict(`${target.name} is on another call.`);
  await applyEvent(ctx.deps, ctx.orgId, { callId: id, eventId: `agent:transfer:${randomUUID()}`, state: 'TRANSFERRING', occurredAt: ctx.now });
  await ctx.db.callLog.update({ where: { id }, data: { transferToId: userId } });
  await applyEvent(ctx.deps, ctx.orgId, { callId: id, eventId: `agent:transferred:${randomUUID()}`, state: 'ENDED', occurredAt: ctx.now });
  await inTx(ctx, async (c) => {
    if (call.leadId) await activity(c, call.leadId, 'CALL', `Call transferred to ${target.name}`);
    await ringIn(c, userId, call.leadId, call.phone);
  });
  return active(ctx);
}
async function ringIn(c: Ctx, userId: string, leadId: string | null, phone: string) {
  const call = await c.db.callLog.create({ data: { organizationId: c.orgId, leadId, userId, direction: 'INBOUND', callType: 'SERVICE', provider: c.deps.telephony.name, isSimulated: c.deps.telephony.isSimulated, providerCallId: `mock-in-${randomUUID()}`, phone, state: 'RINGING', startedAt: c.now, ringingAt: c.now } });
  await setPresence(c, userId, 'RINGING');
  await emit(c, { type: 'simulate', event: { orgId: c.orgId, callId: call.id, eventId: 'sim:timeout', state: 'ENDED', failureReason: 'no-answer', delayMs: 25_000 } });
  await realtime(c, { userId }, 'call.updated', { id: call.id, state: 'RINGING', direction: 'INBOUND' });
  return call;
}
export async function simulateIncoming(ctx: Ctx, leadId?: string) {
  need(ctx, 'calls.make');
  if (!ctx.deps.telephony.isSimulated || !callingConnected(ctx)) throw conflict('Simulated calls are available only in demo mode.');
  if (await openCall(ctx)) throw conflict('Finish your current call first.');
  const lead = leadId ? await getLead(ctx, leadId) : await ctx.db.lead.findFirst({ where: { assignedToId: ctx.user.id, archivedAt: null, status: { in: ['NEW', 'CONTACTED', 'INTERESTED'] } }, orderBy: { updatedAt: 'asc' } });
  if (!lead) throw invalid('You have no enquiries that could call in.');
  return inTx(ctx, async (c) => ({ id: (await ringIn(c, ctx.user.id!, lead.id, lead.phone)).id }));
}
/** Closes calls whose provider never reported an end, so an agent is not locked out. */
export async function sweepStaleCalls(deps: Deps) {
  const now = deps.now().getTime();
  const rows = await deps.prisma.callLog.findMany({ where: { OR: [{ state: { in: ['DIALING', 'RINGING'] }, startedAt: { lt: new Date(now - 3 * 60_000) } }, { state: { in: LIVE_CALL_STATES }, startedAt: { lt: new Date(now - 4 * 3_600_000) } }] }, take: 100 });
  for (const c of rows) await applyEvent(deps, c.organizationId, { callId: c.id, eventId: 'sweep', state: c.connectedAt ? 'ENDED' : 'FAILED', occurredAt: deps.now(), failureReason: 'No final status from the provider' });
  return rows.length;
}

// ---- queue and history ----------------------------------------------------
export async function queue(ctx: Ctx, q: z.output<typeof queueQuery>) {
  need(ctx, 'calls.make');
  const today = dayRange(dateKey(ctx.now, ctx.tz), ctx.tz);
  const base: Prisma.LeadWhereInput = {
    AND: [{ assignedToId: ctx.user.id, archivedAt: null, mergedIntoId: null, doNotCall: false, phoneInvalid: false, status: { in: ['NEW', 'CONTACTED', 'INTERESTED', 'QUALIFIED'] } }, { OR: [{ campaignId: null }, { campaign: { status: { notIn: ['PAUSED', 'CANCELLED'] } } }] },
      q.serviceId ? { serviceId: q.serviceId } : {}, q.campaignId ? { campaignId: q.campaignId } : {}, q.priority ? { priority: q.priority } : {}, q.language ? { language: q.language } : {}, q.search ? searchWhere(q.search) : {}],
  };
  const mineOpen = { assignedToId: ctx.user.id!, status: { in: ['PENDING', 'OVERDUE'] as ('PENDING' | 'OVERDUE')[] } };
  const tabs: Record<string, Prisma.LeadWhereInput> = { due: { followUps: { some: { ...mineOpen, dueAt: { gte: today.from, lt: today.to } } } }, all: {}, priority: { priority: 'HIGH' }, overdue: { followUps: { some: { assignedToId: ctx.user.id!, status: 'OVERDUE' } } } };
  const w = (t: string) => ({ AND: [base, tabs[t]] });
  // Due calls hidden by the service filter are still counted, so nobody misses one.
  const dueElsewhere = q.serviceId ? await ctx.db.lead.count({ where: { AND: [{ assignedToId: ctx.user.id, archivedAt: null, doNotCall: false, phoneInvalid: false }, { OR: [{ serviceId: null }, { serviceId: { not: q.serviceId } }] }, tabs.due] } }) : 0;
  const [rows, due, all, priority, overdue] = await Promise.all([
    ctx.db.lead.findMany({ where: w(q.tab), include: { service: userLite, followUps: { where: mineOpen, orderBy: { dueAt: 'asc' }, take: 1, select: { id: true, dueAt: true, status: true, priority: true } } }, orderBy: [{ nextFollowUpAt: { sort: 'asc', nulls: 'last' } }, { priority: 'desc' }, { score: 'desc' }, { id: 'asc' }], take: 200 }),
    ...['due', 'all', 'priority', 'overdue'].map((t) => ctx.db.lead.count({ where: w(t) })),
  ]);
  return { items: rows.map((l) => ({ id: l.id, code: l.code, name: l.name, company: l.company, phone: showPhone(ctx, l.phone), priority: l.priority, status: l.status, service: l.service, followUp: l.followUps[0] ?? null })), counts: { due, all, priority, overdue } as Record<string, number>, dueElsewhere };
}
export async function deskLead(ctx: Ctx, id: string) {
  const l = await ctx.db.lead.findFirst({ where: { AND: [{ id }, leadScope(ctx)] }, include: { ...leadInclude, campaign: { select: { id: true, name: true, script: true } }, followUps: { where: { status: { in: ['PENDING', 'OVERDUE'] } }, orderBy: { dueAt: 'asc' }, take: 1 } } });
  if (!l) throw notFound('Enquiry');
  return present(ctx, l);
}
export async function progress(ctx: Ctx) {
  const t = dayRange(dateKey(ctx.now, ctx.tz), ctx.tz);
  const [calls, target] = await Promise.all([ctx.db.callLog.count({ where: { userId: ctx.user.id!, startedAt: { gte: t.from, lt: t.to } } }), ctx.db.employeeTarget.findFirst({ where: { userId: ctx.user.id!, period: 'DAILY' } })]);
  return { calls, target: target?.calls || 80 };
}
export async function whereFor(ctx: Ctx, q: Partial<z.output<typeof callQuery>>): Promise<Prisma.CallLogWhereInput> {
  const users = await userFilter(ctx, q), r = q.range ? resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to) : null;
  return {
    AND: [users ? { userId: { in: users } } : {}, r ? { startedAt: { gte: r.from, lt: r.to } } : {}, q.campaignId ? { campaignId: q.campaignId } : {}, q.serviceId ? { lead: { serviceId: q.serviceId } } : {}, q.direction ? { direction: q.direction } : {}, q.outcome ? { outcome: q.outcome } : {}, q.leadId ? { leadId: q.leadId } : {},
      q.connected === undefined ? {} : { connectedAt: q.connected ? { not: null } : null }, q.missed ? { missed: true } : {}, q.hasRecording ? { recording: { isNot: null } } : {}, q.reviewed === undefined ? {} : { review: q.reviewed ? { isNot: null } : { is: null } }, q.search ? { lead: searchWhere(q.search) } : {}],
  };
}
export async function list(ctx: Ctx, q: z.output<typeof callQuery>) {
  need(ctx, 'calls.view');
  const where = await whereFor(ctx, q);
  const [items, total] = await Promise.all([ctx.db.callLog.findMany({ where, include, orderBy: { startedAt: 'desc' }, ...paging(q) }), ctx.db.callLog.count({ where })]);
  return page(items.map((c) => presentCall(ctx, c)), total, q);
}
export async function recording(ctx: Ctx, callId: string) {
  need(ctx, 'recordings.listen');
  const users = visibleUsers(ctx);
  const r = await ctx.db.callRecording.findFirst({ where: { callId, call: users ? { userId: { in: users } } : {} } });
  if (!r) throw notFound('Recording');
  return r;
}
/** Downloads a provider recording with our credentials, and only from the provider's own domain. */
export async function fetchProviderRecording(deps: Deps, url: string): Promise<Buffer> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)exotel\.(com|in)$/.test(u.hostname)) throw new DomainError(502, 'RECORDING', 'The recording address is not from the telephony provider.');
  const f = await fetch(u, { headers: { Authorization: `Basic ${Buffer.from(`${deps.env.TELEPHONY_API_KEY}:${deps.env.TELEPHONY_API_SECRET}`).toString('base64')}` }, signal: AbortSignal.timeout(60_000) });
  if (!f.ok) throw new DomainError(502, 'RECORDING', 'The provider did not return the recording.');
  return Buffer.from(await f.arrayBuffer());
}
/**
 * Copies provider recordings into our own storage (the VPS disk by default), so they stay playable after the provider
 * deletes them and play without a round trip to the provider. Runs from the 10-minute housekeeping job.
 */
export async function archiveRecordings(deps: Deps, limit = 50) {
  const now = deps.now(), orgs = await deps.prisma.organization.findMany({ select: { id: true } });
  let saved = 0;
  for (const o of orgs) {
    const ctx = await systemCtx(deps, o.id);
    if (!ctx.settings.retention.archiveRecordings) continue;
    // Providers need a minute or two to publish the file. After 7 days we stop trying and keep streaming from the provider.
    const due = await ctx.db.callRecording.findMany({ where: { storageKey: null, isSimulated: false, externalUrl: { not: null }, createdAt: { lte: new Date(now.getTime() - 120_000), gte: new Date(now.getTime() - 7 * 86_400_000) } }, orderBy: { createdAt: 'asc' }, take: limit });
    for (const r of due) {
      try {
        const data = await fetchProviderRecording(deps, r.externalUrl!), key = `${o.id}/recordings/${dateKey(r.createdAt, ctx.tz).slice(0, 7)}/${r.id}.mp3`;
        await deps.storage.put(key, data, r.mime);
        await ctx.db.callRecording.update({ where: { id: r.id }, data: { storageKey: key } });
        saved++;
      } catch (e) { console.error(`[recordings] could not archive ${r.id}:`, (e as Error).message); }
    }
  }
  return saved;
}
/** A quiet two-note tone. Simulated calls have no audio, and the player labels this clip as a demo. */
export function demoWav(seconds = 6, rate = 8000): Buffer {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / rate, on = t % 1 < 0.35; b.writeInt16LE(on ? Math.round(Math.sin(2 * Math.PI * (Math.floor(t) % 2 ? 440 : 330) * t) * 3500) : 0, 44 + i * 2); }
  return b;
}
