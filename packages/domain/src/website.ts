import { addMinutes, LEAD_SOURCES, nextCallingSlot, normalizePhone } from '@nexzware/shared';
import type { publicLeadInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, DomainError, inTx, notify, systemCtx, type Deps } from './core';
import { addFollowUp } from './followups';
import { assignOne, findDuplicate, insertLead, isSuppressed, makePicker } from './leads';

/** Website enquiry: validate, screen for spam, de-duplicate, create or update, assign, notify, schedule and record. */
export async function submitWebsiteLead(deps: Deps, publicKey: string, input: z.output<typeof publicLeadInput>, meta: { ip?: string }) {
  const org = await deps.prisma.organization.findUnique({ where: { publicKey } });
  if (!org) throw new DomainError(401, 'BAD_KEY', 'The site key is not valid.');
  const received = { received: true, message: 'Thank you. Our team will contact you soon.' };
  const links = (input.message?.match(/https?:\/\//g) ?? []).length;
  if (input.website || links > 3) return received; // Looks like a bot. Answer normally so that it learns nothing.
  await inTx(await systemCtx(deps, org.id), async (c) => {
    const phone = normalizePhone(input.phone)!;
    const service = input.service ? await c.db.service.findFirst({ where: { name: { equals: input.service, mode: 'insensitive' } } }) : null;
    const message = [input.message, input.service && !service ? `Product / Service asked for: ${input.service}` : ''].filter(Boolean).join('\n') || undefined;
    const source = await c.db.leadSource.upsert({ where: { organizationId_key: { organizationId: c.orgId, key: 'website' } }, create: { organizationId: c.orgId, key: 'website', name: LEAD_SOURCES[0][1] }, update: {} });
    const details = { sourcePage: input.sourcePage, utm: input.utm };
    const existing = await findDuplicate(c, phone);
    let lead = existing;
    if (existing) {
      await c.db.lead.update({ where: { id: existing.id }, data: { company: existing.company ?? input.company, email: existing.email ?? input.email, serviceId: existing.serviceId ?? service?.id, ...(['NOT_INTERESTED', 'CLOSED'].includes(existing.status) ? { status: 'NEW' as const, closeReason: null } : {}), version: { increment: 1 } } });
      await activity(c, existing.id, 'ENQUIRY', 'New website enquiry', message, details);
    } else {
      await insertLead(c, { name: input.name, company: input.company, phone, email: input.email, serviceId: service?.id, sourceId: source.id, remarks: message, consentStatus: 'GRANTED', utm: details, priority: 'NORMAL' }, 'Website enquiry');
      lead = await findDuplicate(c, phone);
    }
    const l = lead!;
    await c.db.consentRecord.create({ data: { organizationId: c.orgId, leadId: l.id, phone, channel: 'VOICE', status: 'GRANTED', source: 'website', text: `${input.consent.text} (IP ${meta.ip ?? 'unknown'})`, createdAt: c.now } });
    let assignee = l.assignedToId;
    if (!assignee) { assignee = (await (await makePicker(c, c.settings.sales.autoAssignWebsiteLeads, {}))(l)) ?? null; if (assignee) await assignOne(c, l, assignee, c.settings.sales.autoAssignWebsiteLeads, 'Website enquiry', true); }
    if (!assignee) return;
    // An earlier opt-out still blocks calls. A person must confirm the change of mind first.
    if (await isSuppressed(c, phone)) { await notify(c, [assignee], { type: 'WEBSITE_LEAD', title: `Website enquiry from ${l.name}`, body: 'This number is on the do-not-call list. Reply by email.', link: `/leads/${l.id}` }); return; }
    const s = c.settings.calling, wish = input.preferredCallbackAt ? new Date(input.preferredCallbackAt) : null;
    const at = nextCallingSlot(wish && wish > c.now ? wish : addMinutes(c.now, c.settings.sales.websiteFollowUpMinutes), { start: s.windowStart, end: s.windowEnd, days: s.days }, c.tz);
    if (!(await c.db.followUp.count({ where: { leadId: l.id, status: { in: ['PENDING', 'OVERDUE'] }, dueAt: { lte: at } } }))) await addFollowUp(c, { leadId: l.id, assignedToId: assignee, dueAt: at, priority: 'HIGH', notes: message ?? 'Website enquiry: first call' });
    await notify(c, [assignee], { type: 'WEBSITE_LEAD', title: `Website enquiry from ${l.name}`, body: message?.slice(0, 140), link: `/leads/${l.id}` });
  });
  return received;
}
