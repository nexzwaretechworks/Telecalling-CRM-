import type { Lead, Prisma } from '@nexzware/database';
import { addMinutes } from '@nexzware/shared';
import type { meetingInput, meetingUpdate } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, conflict, inTx, invalid, need, notFound, notify, realtime, requireUser, userLite, visibleUsers, type Ctx } from './core';
import { addFollowUp, close, moveTo, OPEN_FU, overlaps } from './followups';
import { ensureDeal } from './deals';
import { getLead } from './leads';

export interface NewMeeting { lead: Lead; dealId?: string | null; ownerId: string; startAt: Date; durationMin: number; title?: string; location?: string; type: string; notes?: string }
/** Books the meeting, blocks the calendar and adds a follow-up, so the normal reminder and escalation rules cover it. */
export async function addMeeting(c: Ctx, x: NewMeeting) {
  if (x.startAt <= c.now) throw invalid('Choose a future meeting time.', 'startAt');
  await requireUser(c, x.ownerId);
  const endAt = addMinutes(x.startAt, x.durationMin), clash = await overlaps(c, x.ownerId, x.startAt, endAt);
  const title = x.title ?? `${x.type === 'DEMO' ? 'Demo' : 'Meeting'}: ${x.lead.company ?? x.lead.name}`;
  const m = await c.db.meeting.create({ data: { organizationId: c.orgId, title, leadId: x.lead.id, dealId: x.dealId, ownerId: x.ownerId, startAt: x.startAt, endAt, type: x.type, location: x.location, notes: x.notes, createdById: c.user.id } });
  await c.db.calendarEvent.create({ data: { organizationId: c.orgId, userId: x.ownerId, title, type: 'MEETING', startAt: x.startAt, endAt, meetingId: m.id } });
  const f = await addFollowUp(c, { leadId: x.lead.id, dealId: x.dealId, assignedToId: x.ownerId, dueAt: x.startAt, durationMin: Math.min(x.durationMin, 240), type: 'MEETING', priority: 'HIGH', notes: title });
  await c.db.calendarEvent.deleteMany({ where: { followUpId: f.id } }); // the meeting itself is already on the calendar
  await activity(c, x.lead.id, 'MEETING', `${title} scheduled`, x.notes, { meetingId: m.id, startAt: x.startAt });
  if (x.ownerId !== c.user.id) await notify(c, [x.ownerId], { type: 'MEETING', title: `New meeting: ${title}`, link: '/calendar' });
  return { ...m, overlaps: clash };
}
export async function create(ctx: Ctx, input: z.output<typeof meetingInput>) {
  need(ctx, 'meetings.manage');
  return inTx(ctx, async (c) => {
    const lead = await getLead(c, input.leadId);
    const deal = input.dealId ? await c.db.deal.findFirst({ where: { id: input.dealId, leadId: lead.id } }) : await c.db.deal.findFirst({ where: { leadId: lead.id, status: 'OPEN' } });
    if (input.dealId && !deal) throw notFound('Conversion');
    const ownerId = input.ownerId ?? c.user.id!;
    if (deal && input.type === 'DEMO') await ensureDeal(c, lead, 'DEMO_SCHEDULED');
    return addMeeting(c, { ...input, lead, dealId: deal?.id, ownerId, startAt: new Date(input.startAt) });
  });
}
const scoped = (ctx: Ctx): Prisma.MeetingWhereInput => { const v = visibleUsers(ctx); return v ? { ownerId: { in: v } } : {}; };
export async function update(ctx: Ctx, id: string, input: z.output<typeof meetingUpdate>) {
  need(ctx, 'meetings.manage');
  return inTx(ctx, async (c) => {
    const m = await c.db.meeting.findFirst({ where: { AND: [{ id }, scoped(c)] } });
    if (!m) throw notFound('Meeting');
    if (m.status !== 'SCHEDULED') throw conflict('This meeting is already closed.');
    const fu = await c.db.followUp.findFirst({ where: { leadId: m.leadId, type: 'MEETING', assignedToId: m.ownerId, dueAt: m.startAt, status: { in: [...OPEN_FU] } } });
    const startAt = input.startAt ? new Date(input.startAt) : m.startAt;
    const endAt = addMinutes(startAt, input.durationMin ?? Math.round((m.endAt.getTime() - m.startAt.getTime()) / 60_000));
    if (input.startAt && startAt <= c.now) throw invalid('Choose a future meeting time.', 'startAt');
    const n = await c.db.meeting.update({ where: { id }, data: { status: input.status, notes: input.notes, startAt, endAt } });
    await c.db.calendarEvent.updateMany({ where: { meetingId: id }, data: { startAt, endAt, status: n.status === 'SCHEDULED' ? 'ACTIVE' : n.status === 'CANCELLED' ? 'CANCELLED' : 'DONE' } });
    if (fu && n.status !== 'SCHEDULED') await close(c, fu, n.status === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED', `Meeting ${n.status.toLowerCase().replace('_', ' ')}`);
    else if (fu && input.startAt) { await moveTo(c, fu, startAt, 'Meeting moved'); }
    await activity(c, m.leadId, 'MEETING', input.status ? `Meeting ${input.status.toLowerCase().replace('_', ' ')}` : 'Meeting rescheduled', input.notes, { meetingId: id });
    await realtime(c, { userId: m.ownerId }, 'followup.changed');
    return n;
  });
}
export const list = (ctx: Ctx, q: { from?: Date; to?: Date }) => ctx.db.meeting.findMany({ where: { AND: [scoped(ctx), q.from ? { startAt: { gte: q.from, lt: q.to } } : {}] }, include: { lead: { select: { id: true, name: true, company: true } }, owner: userLite }, orderBy: { startAt: 'desc' }, take: 200 });
