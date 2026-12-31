import type { Lead } from '@nexzware/database';
import { addMinutes, dateKey, dayRange, nextCallingSlot, OUTCOME_RULES, titleCase } from '@nexzware/shared';
import type { outcomeInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, audit, conflict, inTx, invalid, leadScope, need, notFound, notify, type Ctx } from './core';
import { setPresence } from './calls';
import { ensureDeal, pickSalesExecutive } from './deals';
import { addFollowUp, close, closeAllForLead, moveTo, OPEN_FU } from './followups';
import { assignOne, makePicker, rescore, suppress } from './leads';
import { addMeeting } from './meetings';

/**
 * Applies a call outcome and everything it triggers in one transaction: either all of it is saved or none of it.
 * Works during a live call (the agent types while talking), in after-call work, or for a contact made outside the CRM.
 */
export async function apply(ctx: Ctx, input: z.output<typeof outcomeInput>) {
  need(ctx, 'calls.make');
  const { outcome } = input, rule = OUTCOME_RULES[outcome];
  return inTx(ctx, async (c) => {
    await c.db.$queryRaw`SELECT id FROM leads WHERE id = ${input.leadId}::uuid AND organization_id = ${c.orgId}::uuid FOR UPDATE`;
    const lead = await c.db.lead.findFirst({ where: { AND: [{ id: input.leadId, archivedAt: null }, leadScope(c)] }, include: { campaign: true } });
    if (!lead) throw notFound('Enquiry');
    if (lead.status === 'CONVERTED' && rule.closes && outcome !== 'DO_NOT_CALL') throw conflict('This enquiry is already a customer.');
    const me = c.user.id!;

    if (input.callId) {
      const call = await c.db.callLog.findFirst({ where: { id: input.callId, userId: me, leadId: lead.id }, include: { disposition: true } });
      if (!call) throw notFound('Call');
      if (call.disposition) throw conflict('An outcome is already saved for this call.');
      if (call.state === 'DIALING' || call.state === 'RINGING') throw conflict('Wait until the call connects or ends.');
      const wrapUp = call.state === 'AFTER_CALL_WORK';
      await c.db.callLog.update({ where: { id: call.id }, data: { outcome, ...(wrapUp ? { state: 'ENDED' } : {}) } });
      if (wrapUp) await setPresence(c, me, 'AVAILABLE');
    }
    await c.db.callDisposition.create({ data: { organizationId: c.orgId, callId: input.callId, leadId: lead.id, outcome, notes: input.notes, reason: input.reason, byUserId: me, createdAt: c.now } });
    await activity(c, lead.id, 'OUTCOME', outcome === 'CALL_BACK' ? 'Callback requested' : rule.label, input.notes ?? input.reason, { callId: input.callId, outcome });

    // Talking to the customer fulfils whatever was due by the end of today.
    const reached = !['NO_ANSWER', 'BUSY', 'SWITCHED_OFF'].includes(outcome);
    const open = await c.db.followUp.findMany({ where: { leadId: lead.id, assignedToId: me, status: { in: [...OPEN_FU] } }, orderBy: { dueAt: 'asc' } });
    const endOfDay = dayRange(dateKey(c.now, c.tz), c.tz).to;
    if (reached) for (const f of open.filter((x) => x.dueAt < endOfDay)) await close(c, f, 'COMPLETED', `Call outcome: ${rule.label}`);

    const effects: { followUpId?: string; dealId?: string; meetingId?: string; overlaps?: unknown[]; message: string } = { message: `${rule.label} saved` };
    const setLead = (data: Partial<Pick<Lead, 'status' | 'closeReason' | 'phoneInvalid' | 'nextAttemptAt' | 'language' | 'priority'>>) => c.db.lead.update({ where: { id: lead.id }, data: { ...data, version: { increment: 1 } } });
    const schedule = async (dueAt: Date, extra: { dealId?: string; notes?: string } = {}) => {
      const f = await addFollowUp(c, { leadId: lead.id, assignedToId: me, dueAt, priority: input.priority, remind: input.remind, notes: extra.notes ?? input.notes, dealId: extra.dealId });
      effects.followUpId = f.id; effects.overlaps = f.overlaps;
      return f;
    };
    const when = input.followUpAt ? new Date(input.followUpAt) : null;

    switch (outcome) {
      case 'INTERESTED': case 'QUOTATION_REQUESTED': {
        await setLead({ status: outcome === 'INTERESTED' ? (['QUALIFIED', 'CONVERTED'].includes(lead.status) ? lead.status : 'INTERESTED') : lead.status === 'CONVERTED' ? 'CONVERTED' : 'QUALIFIED', priority: input.priority });
        const { deal } = await ensureDeal(c, lead, outcome === 'INTERESTED' ? 'INTERESTED' : 'QUALIFIED', { value: input.dealValue });
        effects.dealId = deal.id;
        await schedule(when!, { dealId: deal.id });
        if (outcome === 'QUOTATION_REQUESTED') {
          await c.db.task.create({ data: { organizationId: c.orgId, type: 'QUOTATION', title: `Prepare quotation for ${lead.name}`, description: input.notes, assigneeId: deal.ownerId, leadId: lead.id, dealId: deal.id, dueAt: when } });
          const sales = await c.db.user.findMany({ where: { isActive: true, role: { key: 'SALES_EXECUTIVE' } }, select: { id: true } });
          await notify(c, sales.map((s) => s.id), { type: 'QUOTATION_REQUESTED', title: `Quotation requested by ${lead.name}`, body: input.notes, link: `/quotations?new=${lead.id}` });
          effects.message = 'Quotation task created and the sales team notified';
        } else {
          await notify(c, [deal.ownerId], { type: 'LEAD_INTERESTED', title: `${lead.name} is interested`, body: input.notes, link: `/pipeline?deal=${deal.id}` });
          effects.message = 'Opportunity updated and follow-up scheduled';
        }
        break;
      }
      case 'CALL_BACK':
        if (lead.status === 'NEW') await setLead({ status: 'CONTACTED' });
        await schedule(when!);
        effects.message = 'Follow-up saved';
        break;
      case 'NO_ANSWER': case 'BUSY': case 'SWITCHED_OFF': {
        const s = c.settings.calling, cp = lead.campaign?.status === 'ACTIVE' ? lead.campaign : null, max = cp?.maxAttempts ?? s.maxAttempts;
        if (!when && lead.callAttempts >= max) {
          for (const f of open) await close(c, f, 'CANCELLED', `Retry limit of ${max} attempts reached`);
          await setLead({ nextAttemptAt: null });
          const leader = lead.teamId ? (await c.db.team.findFirst({ where: { id: lead.teamId } }))?.leaderId : null;
          await notify(c, [leader], { type: 'RETRY_LIMIT', title: `Retry limit reached: ${lead.name}`, body: `${lead.callAttempts} attempts without an answer`, link: `/leads/${lead.id}` });
          effects.message = `Saved. The limit of ${max} attempts is reached, so no retry was scheduled`;
          break;
        }
        const wait = outcome === 'BUSY' ? s.busyRetryMinutes : cp?.retryMinutes ?? s.noAnswerRetryMinutes;
        const at = when ?? nextCallingSlot(addMinutes(c.now, wait), { start: cp?.callStart ?? s.windowStart, end: cp?.callEnd ?? s.windowEnd, days: s.days }, c.tz);
        await setLead({ nextAttemptAt: at });
        if (open[0]) { const f = await moveTo(c, open[0], at, `${rule.label}: automatic retry`); effects.followUpId = f.id; } else await schedule(at, { notes: input.notes ?? `Retry after: ${rule.label.toLowerCase()}` });
        effects.message = 'Retry scheduled';
        break;
      }
      case 'NOT_INTERESTED':
        await setLead({ status: 'NOT_INTERESTED', closeReason: input.reason });
        await closeAllForLead(c, lead.id, `Not interested: ${input.reason}`);
        if (lead.campaignId) await c.db.campaignLead.updateMany({ where: { leadId: lead.id }, data: { status: 'COMPLETED' } });
        effects.message = 'Enquiry closed';
        break;
      case 'WRONG_NUMBER':
        await setLead({ phoneInvalid: true, status: 'CLOSED', closeReason: 'Wrong number' });
        await closeAllForLead(c, lead.id, 'Wrong number');
        await c.db.campaignLead.updateMany({ where: { leadId: lead.id }, data: { status: 'INVALID' } });
        effects.message = 'Number marked invalid and removed from calling queues';
        break;
      case 'DO_NOT_CALL':
        await suppress(c, lead.phone, 'call-outcome', input.notes ?? 'Customer asked not to be called');
        if (lead.status !== 'CONVERTED') await setLead({ status: 'CLOSED', closeReason: 'Do not call' });
        await audit(c, 'suppression.added', 'Lead', lead.id, undefined, { source: 'call-outcome' });
        effects.message = 'Added to the do-not-call list';
        break;
      case 'DEMO_REQUESTED': {
        const m = input.meeting!, startAt = new Date(m.startAt);
        if (startAt <= c.now) throw invalid('Choose a future meeting time.', 'meeting');
        await setLead({ status: lead.status === 'CONVERTED' ? 'CONVERTED' : 'QUALIFIED' });
        const existing = await c.db.deal.findFirst({ where: { leadId: lead.id, status: 'OPEN' } });
        const ownerId = m.ownerId ?? existing?.ownerId ?? (await pickSalesExecutive(c)) ?? me;
        const { deal } = await ensureDeal(c, lead, 'DEMO_SCHEDULED', { ownerId, value: input.dealValue });
        const mt = await addMeeting(c, { lead, dealId: deal.id, ownerId, startAt, durationMin: m.durationMin, title: m.title, location: m.location, type: 'DEMO', notes: input.notes });
        Object.assign(effects, { dealId: deal.id, meetingId: mt.id, overlaps: mt.overlaps, message: 'Demonstration scheduled' });
        break;
      }
      case 'LANGUAGE_ISSUE': {
        const language = input.language ?? lead.language;
        if (!language) throw invalid('Choose the language the customer prefers.', 'language');
        const able = await c.db.user.findMany({ where: { isActive: true, id: { not: me }, role: { key: 'TELECALLER' }, employee: { languages: { has: language } } }, select: { id: true } });
        await setLead({ language });
        if (!able.length) {
          await notify(c, [lead.teamId ? (await c.db.team.findFirst({ where: { id: lead.teamId } }))?.leaderId : null], { type: 'LANGUAGE_ISSUE', title: `No ${language} speaker for ${lead.name}`, link: `/leads/${lead.id}` });
          effects.message = `No other ${language}-speaking employee is available. Your team leader was notified`;
          break;
        }
        // The scope filter in makePicker would hide other teams, so the hand-over uses organization-wide visibility.
        const wide = { ...c, user: { ...c.user, permissions: new Set([...c.user.permissions, 'scope.all']) } };
        let to = (await (await makePicker(wide, 'LANGUAGE', {}))({ ...lead, language })) ?? able[0].id;
        if (!able.some((u) => u.id === to)) to = able[0].id;
        await assignOne(c, { ...lead }, to, 'LANGUAGE', `Customer prefers ${language}`);
        effects.message = `Reassigned to a ${language}-speaking colleague`;
        break;
      }
    }
    await rescore(c, lead.id);
    await audit(c, 'call.outcome', 'Lead', lead.id, { status: lead.status }, { outcome, callId: input.callId, label: titleCase(outcome) });
    return effects;
  });
}
