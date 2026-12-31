import type { FollowUp, Prisma } from '@nexzware/database';
import { addDays, addMinutes, dateKey, dayRange, resolveRange, type Priority } from '@nexzware/shared';
import { CALL_OUTCOMES, STATUS_LABELS } from '@nexzware/shared';
import type { calendarQuery, completeInput, followUpInput, followUpQuery, rescheduleInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, conflict, emit, forbidden, inTx, invalid, leadScope, need, nextCode, notFound, notify, page, paging, realtime, requireUser, showPhone, systemCtx, userFilter, userLite, visibleUsers, type Ctx, type Deps } from './core';

export const OPEN_FU = ['PENDING', 'OVERDUE'] as const;
const openWhere = { in: [...OPEN_FU] };

/** Cancels every waiting reminder and, while the follow-up is open, schedules a fresh set for its current time. */
async function syncReminders(c: Ctx, f: FollowUp) {
  const old = await c.db.reminder.findMany({ where: { followUpId: f.id, status: 'SCHEDULED' }, select: { id: true } });
  if (old.length) await c.db.reminder.updateMany({ where: { id: { in: old.map((r) => r.id) } }, data: { status: 'CANCELLED' } });
  let schedule: { id: string; fireAt: Date }[] = [];
  if (f.status === 'PENDING') {
    const s = c.settings.followUp;
    const rows: { kind: 'PRE' | 'DUE' | 'OVERDUE' | 'REPEAT' | 'ESCALATION' | 'ESCALATION_2'; fireAt: Date }[] = [
      { kind: 'DUE', fireAt: f.dueAt }, { kind: 'OVERDUE', fireAt: addMinutes(f.dueAt, s.graceMinutes) }, { kind: 'ESCALATION', fireAt: addMinutes(f.dueAt, s.escalationMinutes) },
    ];
    if (f.remind && f.reminderAt && f.reminderAt > c.now) rows.unshift({ kind: 'PRE', fireAt: f.reminderAt });
    if (s.repeatMinutes > 0) rows.push({ kind: 'REPEAT', fireAt: addMinutes(f.dueAt, s.repeatMinutes) });
    if (s.secondEscalationMinutes > 0) rows.push({ kind: 'ESCALATION_2', fireAt: addMinutes(f.dueAt, s.secondEscalationMinutes) });
    schedule = await c.db.reminder.createManyAndReturn({ data: rows.map((r) => ({ ...r, organizationId: c.orgId, followUpId: f.id, version: f.version })), select: { id: true, fireAt: true } });
  }
  await emit(c, { type: 'reminders', schedule, cancel: old.map((r) => r.id) });
}
async function history(c: Ctx, f: { id: string }, action: string, x: Partial<Prisma.FollowUpHistoryUncheckedCreateInput> = {}) {
  await c.db.followUpHistory.create({ data: { organizationId: c.orgId, followUpId: f.id, action, actorId: c.user.id, createdAt: c.now, ...x } });
}
/** lead.nextFollowUpAt always mirrors the earliest open follow-up. */
export async function refreshLeadNext(c: Ctx, leadId: string) {
  const next = await c.db.followUp.findFirst({ where: { leadId, status: openWhere }, orderBy: { dueAt: 'asc' }, select: { dueAt: true } });
  await c.db.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: next?.dueAt ?? null } });
}
async function changed(c: Ctx, f: { assignedToId: string }) {
  await realtime(c, { userId: f.assignedToId }, 'followup.changed');
  await realtime(c, { monitor: true }, 'monitor.changed');
}
export async function overlaps(c: Ctx, userId: string, startAt: Date, endAt: Date, ignoreId?: string) {
  const rows = await c.db.calendarEvent.findMany({ where: { userId, status: 'ACTIVE', startAt: { lt: endAt }, endAt: { gt: startAt }, ...(ignoreId ? { NOT: { OR: [{ followUpId: ignoreId }, { meetingId: ignoreId }] } } : {}) }, select: { title: true, startAt: true, endAt: true }, take: 5 });
  return rows;
}

export interface NewFollowUp { leadId: string; assignedToId: string; dueAt: Date; dealId?: string | null; type?: string; priority?: Priority; notes?: string | null; remind?: boolean; durationMin?: number }
/** Internal creation, used by outcomes, deals and website leads. The caller has already checked access. */
export async function addFollowUp(c: Ctx, x: NewFollowUp) {
  if (x.dueAt <= c.now) throw invalid('Choose a future date and time.', 'followUpAt');
  const [lead, assignee] = [await c.db.lead.findFirst({ where: { id: x.leadId }, include: { student: { select: { doNotContact: true } } } }), await requireUser(c, x.assignedToId)];
  if (!lead) throw notFound('Enquiry');
  if (lead.student?.doNotContact) throw conflict('This customer asked not to be contacted, so follow-ups cannot be scheduled.');
  const durationMin = x.durationMin ?? 15, endAt = addMinutes(x.dueAt, durationMin), remind = x.remind ?? true;
  const clash = await overlaps(c, x.assignedToId, x.dueAt, endAt);
  const f = await c.db.followUp.create({
    data: {
      organizationId: c.orgId, code: await nextCode(c, 'followUp'), leadId: lead.id, dealId: x.dealId, assignedToId: x.assignedToId, teamId: assignee.teamMember?.teamId ?? lead.teamId, dueAt: x.dueAt, durationMin, timezone: assignee.timezone, type: x.type ?? 'CALL',
      priority: x.priority ?? 'NORMAL', notes: x.notes, remind, reminderAt: remind ? addMinutes(x.dueAt, -c.settings.followUp.reminderMinutes) : null, createdById: c.user.id, createdAt: c.now,
    },
  });
  await c.db.calendarEvent.create({ data: { organizationId: c.orgId, userId: f.assignedToId, title: `${titleFor(f.type)}: ${lead.name}`, type: 'FOLLOW_UP', startAt: f.dueAt, endAt, followUpId: f.id } });
  await syncReminders(c, f);
  await history(c, f, 'CREATED', { toStatus: 'PENDING', toDueAt: f.dueAt, note: x.notes });
  await activity(c, lead.id, 'FOLLOW_UP', 'Follow-up scheduled', x.notes, { followUpId: f.id, dueAt: f.dueAt });
  await refreshLeadNext(c, lead.id);
  if (f.assignedToId !== c.user.id) await notify(c, [f.assignedToId], { type: 'FOLLOW_UP_ASSIGNED', title: `New follow-up: ${lead.name}`, body: x.notes ?? undefined, link: `/follow-ups?id=${f.id}` });
  await changed(c, f);
  return { ...f, overlaps: clash };
}
const titleFor = (type: string) => ({ CALL: 'Call', MEETING: 'Meeting', EMAIL: 'Email', WHATSAPP: 'WhatsApp', VISIT: 'Office visit', PAYMENT: 'Payment follow-up', DEMO_CLASS: 'Demo', FEE_DISCUSSION: 'Price Discussion', GENERAL: 'Reminder' })[type] ?? 'Follow-up';

export async function create(ctx: Ctx, input: z.output<typeof followUpInput>) {
  need(ctx, 'followups.manage');
  return inTx(ctx, async (c) => {
    const lead = await c.db.lead.findFirst({ where: { AND: [{ id: input.leadId, archivedAt: null }, leadScope(c)] } });
    if (!lead) throw notFound('Enquiry');
    if (lead.doNotCall && input.type === 'CALL') throw conflict('This customer is on the do-not-call list.');
    const assignedToId = input.assignedToId ?? c.user.id!;
    if (assignedToId !== c.user.id) { need(c, 'followups.reassign'); const v = visibleUsers(c); if (v && !v.includes(assignedToId)) throw forbidden('You can only assign follow-ups to your own team.'); }
    if (input.dealId && !(await c.db.deal.findFirst({ where: { id: input.dealId, leadId: lead.id } }))) throw notFound('Conversion');
    return addFollowUp(c, { ...input, assignedToId, dueAt: new Date(input.dueAt) });
  });
}

/** Loads and row-locks a follow-up the caller may change, so the reminder worker and the user cannot race. */
async function lock(c: Ctx, id: string) {
  await c.db.$queryRaw`SELECT id FROM follow_ups WHERE id = ${id}::uuid AND organization_id = ${c.orgId}::uuid FOR UPDATE`;
  const f = await c.db.followUp.findFirst({ where: { id }, include: { lead: true } });
  const visible = visibleUsers(c);
  if (!f || (visible && !visible.includes(f.assignedToId))) throw notFound('Follow-up');
  return f;
}
const mustBeOpen = (f: FollowUp) => { if (f.status !== 'PENDING' && f.status !== 'OVERDUE') throw conflict(`This follow-up is already ${f.status.toLowerCase()}.`); };

export async function reschedule(ctx: Ctx, id: string, input: z.output<typeof rescheduleInput>) {
  need(ctx, 'followups.manage');
  return inTx(ctx, async (c) => {
    const f = await lock(c, id);
    mustBeOpen(f);
    if (input.version && input.version !== f.version) throw conflict('Someone else changed this follow-up. Reload and try again.');
    return moveTo(c, f, new Date(input.dueAt), input.reason);
  });
}
export async function moveTo(c: Ctx, f: FollowUp, dueAt: Date, reason: string) {
  if (dueAt <= c.now) throw invalid('Choose a future date and time.', 'dueAt');
  const clash = await overlaps(c, f.assignedToId, dueAt, addMinutes(dueAt, f.durationMin), f.id);
  const n = await c.db.followUp.update({
    where: { id: f.id },
    data: { dueAt, previousDueAt: f.dueAt, rescheduleReason: reason, rescheduleCount: { increment: 1 }, version: { increment: 1 }, status: 'PENDING', overdueAt: null, escalatedAt: null, reminderAt: f.remind ? addMinutes(dueAt, -c.settings.followUp.reminderMinutes) : null },
  });
  await c.db.calendarEvent.updateMany({ where: { followUpId: f.id }, data: { startAt: dueAt, endAt: addMinutes(dueAt, f.durationMin), status: 'ACTIVE' } });
  await syncReminders(c, n);
  await history(c, f, 'RESCHEDULED', { fromStatus: f.status, toStatus: 'PENDING', fromDueAt: f.dueAt, toDueAt: dueAt, note: reason });
  await activity(c, f.leadId, 'FOLLOW_UP', 'Follow-up rescheduled', reason, { followUpId: f.id, from: f.dueAt, to: dueAt });
  await refreshLeadNext(c, f.leadId);
  await changed(c, n);
  return { ...n, overlaps: clash };
}
/** Reminds again shortly. The due time, overdue rule and escalation do not move. */
export async function snooze(ctx: Ctx, id: string, minutes: number) {
  need(ctx, 'followups.manage');
  return inTx(ctx, async (c) => {
    const f = await lock(c, id);
    mustBeOpen(f);
    const fireAt = addMinutes(c.now, minutes);
    const r = await c.db.reminder.create({ data: { organizationId: c.orgId, followUpId: f.id, kind: 'DUE', version: f.version, fireAt } });
    await emit(c, { type: 'reminders', schedule: [{ id: r.id, fireAt }], cancel: [] });
    await history(c, f, 'SNOOZED', { note: `Reminder snoozed for ${minutes} minutes` });
    return { fireAt };
  });
}
export async function close(c: Ctx, f: FollowUp, status: 'COMPLETED' | 'CANCELLED', remarks?: string | null) {
  const n = await c.db.followUp.update({ where: { id: f.id }, data: { status, completionRemarks: remarks, completedAt: status === 'COMPLETED' ? c.now : null, version: { increment: 1 } } });
  await c.db.calendarEvent.updateMany({ where: { followUpId: f.id }, data: { status: status === 'COMPLETED' ? 'DONE' : 'CANCELLED' } });
  await syncReminders(c, n);
  await history(c, f, status, { fromStatus: f.status, toStatus: status, note: remarks });
  await activity(c, f.leadId, 'FOLLOW_UP', status === 'COMPLETED' ? 'Follow-up completed' : 'Follow-up cancelled', remarks, { followUpId: f.id });
  await refreshLeadNext(c, f.leadId);
  await changed(c, n);
  return n;
}
export async function finish(ctx: Ctx, id: string, status: 'COMPLETED' | 'CANCELLED', remarks?: string) {
  need(ctx, 'followups.manage');
  return inTx(ctx, async (c) => {
    const f = await lock(c, id);
    mustBeOpen(f);
    const n = await close(c, f, status, remarks);
    if (f.dealId) await warnIfDealHasNoNext(c, f.dealId, f.leadId);
    return n;
  });
}
const OUTCOME_LABEL: Record<(typeof CALL_OUTCOMES)[number], string> = { INTERESTED: 'Interested', CALL_BACK: 'Asked to call back', NO_ANSWER: 'No answer', BUSY: 'Busy', NOT_INTERESTED: 'Not interested', SWITCHED_OFF: 'Switched off', WRONG_NUMBER: 'Wrong number', DEMO_REQUESTED: 'Demo requested', JOINING: 'Ready to buy' };
/**
 * The completion form: outcome, notes, interest, status and the next follow-up, saved together or not at all.
 * Closing statuses need the remarks as the reason and stop every other reminder for the enquiry.
 */
export async function complete(ctx: Ctx, id: string, input: z.output<typeof completeInput>) {
  need(ctx, 'followups.manage');
  return inTx(ctx, async (c) => {
    const f = await lock(c, id);
    mustBeOpen(f);
    const status = input.status && input.status !== f.lead.status ? input.status : undefined;
    if (status === 'CONVERTED') throw invalid('Use Mark as converted to confirm a conversion.', 'status');
    const closing = status === 'NOT_INTERESTED' || status === 'CLOSED';
    if (closing && !input.remarks) throw invalid('Write the reason for closing this enquiry in the remarks.', 'remarks');
    if (closing && input.next) throw invalid('A closed enquiry cannot have a next follow-up.', 'next');
    const remarks = [input.outcome ? OUTCOME_LABEL[input.outcome] : null, input.remarks].filter(Boolean).join(': ') || null;
    const n = await close(c, f, 'COMPLETED', remarks);
    await c.db.lead.update({ where: { id: f.leadId }, data: { lastContactedAt: c.now, ...(input.interestLevel ? { interestLevel: input.interestLevel } : {}), ...(status ? { status, closeReason: closing ? input.remarks : null } : {}), version: { increment: 1 } } });
    if (status) await activity(c, f.leadId, 'STATUS', `Status changed to ${(c.settings.enquiry.statusLabels[status] ?? STATUS_LABELS[status] ?? status).toLowerCase()}`, closing ? input.remarks : null, { from: f.lead.status, to: status });
    if (input.interestLevel && input.interestLevel !== f.lead.interestLevel) await activity(c, f.leadId, 'EDIT', `Interest level set to ${input.interestLevel.toLowerCase()}`);
    if (closing) await closeAllForLead(c, f.leadId, input.remarks!);
    let next = null;
    if (input.next) next = await addFollowUp(c, { leadId: f.leadId, assignedToId: f.assignedToId, dueAt: new Date(input.next.dueAt), type: input.next.type, priority: input.next.priority, notes: input.next.notes ?? null, dealId: f.dealId });
    else if (f.dealId) await warnIfDealHasNoNext(c, f.dealId, f.leadId);
    return { ...n, next };
  });
}
async function warnIfDealHasNoNext(c: Ctx, dealId: string, leadId: string) {
  const deal = await c.db.deal.findFirst({ where: { id: dealId, status: 'OPEN' } });
  if (deal && !(await c.db.followUp.count({ where: { leadId, status: openWhere } }))) await notify(c, [deal.ownerId], { type: 'DEAL_NEEDS_FOLLOW_UP', title: `${deal.title} has no next follow-up`, body: 'Every open opportunity needs one. Schedule it now.', link: `/pipeline?deal=${deal.id}` });
}
export async function closeAllForLead(c: Ctx, leadId: string, remarks: string) {
  for (const f of await c.db.followUp.findMany({ where: { leadId, status: openWhere } })) await close(c, f, 'CANCELLED', remarks);
}
export async function reassign(ctx: Ctx, id: string, userId: string) {
  need(ctx, 'followups.reassign');
  return inTx(ctx, async (c) => {
    const f = await lock(c, id);
    mustBeOpen(f);
    const v = visibleUsers(c);
    if (v && !v.includes(userId)) throw forbidden('You can only assign follow-ups to your own team.');
    return handTo(c, f, userId);
  });
}
export async function handTo(c: Ctx, f: FollowUp, userId: string) {
  const u = await requireUser(c, userId);
  const n = await c.db.followUp.update({ where: { id: f.id }, data: { assignedToId: userId, teamId: u.teamMember?.teamId ?? f.teamId } });
  await c.db.calendarEvent.updateMany({ where: { followUpId: f.id }, data: { userId } });
  await history(c, f, 'REASSIGNED', { note: `Reassigned to ${u.name}` });
  await changed(c, f); await changed(c, n);
  return n;
}

// ---- reads ----------------------------------------------------------------
const include = { lead: { select: { id: true, code: true, name: true, company: true, phone: true, doNotCall: true, status: true, interestLevel: true, studentId: true, service: { select: { id: true, name: true } } } }, assignedTo: userLite, team: userLite, createdBy: userLite } satisfies Prisma.FollowUpInclude;
export async function whereFor(ctx: Ctx, q: Pick<z.output<typeof followUpQuery>, 'view' | 'status' | 'userId' | 'teamId' | 'leadId' | 'campaignId' | 'serviceId' | 'range' | 'from' | 'to' | 'search'>): Promise<Prisma.FollowUpWhereInput> {
  const users = await userFilter(ctx, q);
  const today = dateKey(ctx.now, ctx.tz), t = dayRange(today, ctx.tz), tm = dayRange(addDays(today, 1), ctx.tz);
  const views: Record<string, Prisma.FollowUpWhereInput> = {
    today: { dueAt: { gte: t.from, lt: t.to }, status: openWhere }, tomorrow: { dueAt: { gte: tm.from, lt: tm.to }, status: openWhere }, upcoming: { dueAt: { gte: ctx.now }, status: 'PENDING' }, overdue: { status: 'OVERDUE' },
    high: { priority: 'HIGH', status: openWhere }, completed: { status: 'COMPLETED' }, cancelled: { status: 'CANCELLED' }, rescheduled: { rescheduleCount: { gt: 0 } }, open: { status: openWhere }, all: {},
  };
  const r = q.range ? resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to) : null;
  return {
    AND: [views[q.view], users ? { assignedToId: { in: users } } : {}, q.status ? { status: q.status } : {}, q.leadId ? { leadId: q.leadId } : {}, q.campaignId ? { lead: { campaignId: q.campaignId } } : {}, q.serviceId ? { lead: { serviceId: q.serviceId } } : {}, r ? { dueAt: { gte: r.from, lt: r.to } } : {},
      q.search ? { lead: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { company: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }] } } : {}],
  };
}
export async function list(ctx: Ctx, q: z.output<typeof followUpQuery>) {
  const where = await whereFor(ctx, q);
  const base = { userId: q.userId, teamId: q.teamId, leadId: q.leadId, campaignId: q.campaignId, serviceId: q.serviceId, search: q.search };
  const views = ['today', 'tomorrow', 'upcoming', 'overdue', 'high', 'completed', 'rescheduled', 'cancelled'] as const;
  const [items, total, ...counts] = await Promise.all([
    ctx.db.followUp.findMany({ where, include, orderBy: { dueAt: q.view === 'completed' || q.view === 'cancelled' ? 'desc' : 'asc' }, ...paging(q) }), ctx.db.followUp.count({ where }),
    ...views.map(async (view) => ctx.db.followUp.count({ where: await whereFor(ctx, { ...base, view }) })),
  ]);
  return { ...page(items.map((f) => ({ ...f, lead: { ...f.lead, phone: showPhone(ctx, f.lead.phone) } })), total, q), counts: Object.fromEntries(views.map((v, i) => [v, counts[i]])) as Record<(typeof views)[number], number> };
}
export async function detail(ctx: Ctx, id: string) {
  const v = visibleUsers(ctx);
  const f = await ctx.db.followUp.findFirst({ where: { id, ...(v ? { assignedToId: { in: v } } : {}) }, include: { ...include, history: { include: { actor: userLite }, orderBy: { createdAt: 'asc' } }, reminders: { orderBy: { fireAt: 'asc' } } } });
  if (!f) throw notFound('Follow-up');
  return { ...f, lead: { ...f.lead, phone: showPhone(ctx, f.lead.phone) } };
}
export async function calendar(ctx: Ctx, q: z.output<typeof calendarQuery>) {
  const users = await userFilter(ctx, q);
  return ctx.db.calendarEvent.findMany({
    where: { status: { not: 'CANCELLED' }, startAt: { lt: new Date(q.to) }, endAt: { gt: new Date(q.from) }, ...(users ? { userId: { in: users } } : {}), ...(q.serviceId ? { OR: [{ followUp: { lead: { serviceId: q.serviceId } } }, { meeting: { lead: { serviceId: q.serviceId } } }] } : {}) }, orderBy: { startAt: 'asc' }, take: 2000,
    include: { user: userLite, followUp: { select: { id: true, status: true, priority: true, leadId: true, version: true } }, meeting: { select: { id: true, status: true, leadId: true, location: true } } },
  });
}

// ---- scheduled processing -------------------------------------------------
/**
 * Handles one reminder exactly once. The status change SCHEDULED -> SENT is the claim, so duplicate jobs, several workers
 * and the recovery sweep can all call this safely.
 */
export async function processReminder(deps: Deps, reminderId: string): Promise<'sent' | 'skipped'> {
  const row = await deps.prisma.reminder.findUnique({ where: { id: reminderId } });
  if (!row || row.status !== 'SCHEDULED' || row.fireAt > deps.now()) return 'skipped';
  return inTx(await systemCtx(deps, row.organizationId), async (c) => {
    await c.db.$queryRaw`SELECT id FROM follow_ups WHERE id = ${row.followUpId}::uuid FOR UPDATE`;
    const claim = await c.db.reminder.updateMany({ where: { id: row.id, status: 'SCHEDULED' }, data: { status: 'SENT', sentAt: c.now } });
    if (!claim.count) return 'skipped';
    const f = await c.db.followUp.findFirstOrThrow({ where: { id: row.followUpId }, include: { lead: true, assignedTo: { include: { teamMember: { include: { team: true } } } } } });
    const stale = f.version !== row.version || f.status === 'COMPLETED' || f.status === 'CANCELLED' || (row.kind === 'PRE' && c.now >= f.dueAt);
    if (stale) { await c.db.reminder.updateMany({ where: { id: row.id }, data: { status: 'CANCELLED', sentAt: null } }); return 'skipped'; }
    const at = new Intl.DateTimeFormat('en-IN', { timeZone: f.timezone, hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(f.dueAt);
    const data = { followUpId: f.id, leadId: f.leadId }, link = `/follow-ups?id=${f.id}`, who = `${f.lead.name}${f.lead.company ? `, ${f.lead.company}` : ''}`;
    const markOverdue = async () => {
      if (f.status !== 'PENDING') return;
      await c.db.followUp.update({ where: { id: f.id }, data: { status: 'OVERDUE', overdueAt: c.now } });
      await history(c, f, 'OVERDUE', { fromStatus: 'PENDING', toStatus: 'OVERDUE', note: 'Not completed within the grace period' });
      await notify(c, [f.assignedToId], { type: 'FOLLOW_UP_OVERDUE', title: `Overdue: ${who}`, body: `Was due ${at}`, link, data, dedupeKey: `overdue:${f.id}:${f.version}` });
    };
    if (row.kind === 'PRE' || row.kind === 'DUE') {
      const title = row.kind === 'PRE' ? `Upcoming ${titleFor(f.type).toLowerCase()}: ${who}` : `${titleFor(f.type)} due now: ${who}`;
      await notify(c, [f.assignedToId], { type: row.kind === 'PRE' ? 'FOLLOW_UP_REMINDER' : 'FOLLOW_UP_DUE', title, body: `${at}${f.notes ? ` · ${f.notes}` : ''}`, link, data, dedupeKey: `reminder:${row.id}` });
    } else if (row.kind === 'OVERDUE') await markOverdue();
    else if (row.kind === 'REPEAT') {
      await markOverdue();
      const late = Math.round((c.now.getTime() - f.dueAt.getTime()) / 60_000);
      await notify(c, [f.assignedToId], { type: 'FOLLOW_UP_OVERDUE', title: `Still pending: ${who}`, body: `Was due ${at}, now ${late} minutes late`, link, data, dedupeKey: `reminder:${row.id}` });
    }
    else {
      await markOverdue();
      if (!c.settings.alerts.missedFollowUp.enabled) { await changed(c, f); return 'sent'; } // Settings → Alerts switched escalation off
      // An approved break or meeting pauses the escalation clock: look again in 10 minutes, for up to an hour.
      const emp = await c.db.employee.findFirst({ where: { userId: f.assignedToId }, select: { status: true, statusSince: true } });
      if (emp && (emp.status === 'ON_BREAK' || emp.status === 'IN_MEETING') && c.now.getTime() - emp.statusSince.getTime() < 3_600_000) {
        const again = await c.db.reminder.create({ data: { organizationId: c.orgId, followUpId: f.id, kind: row.kind, version: row.version, fireAt: addMinutes(c.now, 10) } });
        await emit(c, { type: 'reminders', schedule: [{ id: again.id, fireAt: again.fireAt }], cancel: [] });
        return 'sent';
      }
      let to: (string | null | undefined)[] = [f.assignedTo.teamMember?.team.leaderId];
      if (row.kind === 'ESCALATION_2' || !to[0]) to = (await c.db.user.findMany({ where: { isActive: true, role: { key: { in: ['MANAGEMENT', 'SUPER_ADMIN'] } } }, select: { id: true } })).map((u) => u.id);
      const late = Math.round((c.now.getTime() - f.dueAt.getTime()) / 60_000);
      await notify(c, to, { type: 'FOLLOW_UP_ESCALATION', title: `Escalation: ${f.assignedTo.name} missed ${who}`, body: `Due ${at}, now ${late} minutes late`, link, data, dedupeKey: `escalation:${row.id}` });
      if (!f.escalatedAt) await c.db.followUp.update({ where: { id: f.id }, data: { escalatedAt: c.now } });
      await history(c, f, 'ESCALATED', { note: row.kind === 'ESCALATION' ? 'Team leader notified' : 'Management notified' });
    }
    await changed(c, f);
    return 'sent';
  });
}
/** Finds due reminders that no job delivered, for example after the server was down. Oldest first. */
export async function sweepReminders(deps: Deps, limit = 500) {
  const due = await deps.prisma.reminder.findMany({ where: { status: 'SCHEDULED', fireAt: { lte: deps.now() } }, orderBy: { fireAt: 'asc' }, take: limit, select: { id: true } });
  let sent = 0;
  for (const r of due) if ((await processReminder(deps, r.id)) === 'sent') sent++;
  return sent;
}
