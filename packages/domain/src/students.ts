import type { Prisma } from '@nexzware/database';
import { normalizePhone } from '@nexzware/shared';
import type { z } from 'zod';
import type { studentQuery, studentUpdate } from '@nexzware/validation';
import { activity, audit, conflict, inTx, leadScope, need, notFound, page, paging, showPhone, userLite, type Ctx } from './core';
import { closeAllForLead } from './followups';
import { leadInclude } from './leads';
import { visibleWhere } from './notes';

/** A student is visible to anyone who can see at least one of their enquiries. */
const visible = (ctx: Ctx): Prisma.StudentWhereInput => ({ enquiries: { some: { AND: [{ mergedIntoId: null }, leadScope(ctx)] } } });
const present = <T extends { phone: string; whatsapp: string | null }>(ctx: Ctx, s: T): T => ({ ...s, phone: showPhone(ctx, s.phone), whatsapp: s.whatsapp ? showPhone(ctx, s.whatsapp) : null });

export async function list(ctx: Ctx, q: z.output<typeof studentQuery>) {
  need(ctx, 'leads.view');
  const and: Prisma.StudentWhereInput[] = [visible(ctx), { archivedAt: null }];
  if (q.search) { const digits = q.search.replace(/\D/g, ''); and.push({ OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] }); }
  const where = { AND: and };
  const [items, total] = await Promise.all([ctx.db.student.findMany({ where, include: { _count: { select: { enquiries: true, admissions: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...paging(q) }), ctx.db.student.count({ where })]);
  return page(items.map((s) => present(ctx, s)), total, q);
}
async function load(ctx: Ctx, id: string) {
  const s = await ctx.db.student.findFirst({ where: { AND: [{ id }, visible(ctx)] } });
  if (!s) throw notFound('Customer');
  return s;
}
/** Everything for the student profile: details, each course enquiry, notes, follow-ups, documents and one timeline. */
export async function profile(ctx: Ctx, id: string) {
  need(ctx, 'leads.view');
  const s = await load(ctx, id);
  const enquiries = await ctx.db.lead.findMany({ where: { AND: [{ studentId: s.id, mergedIntoId: null }, leadScope(ctx)] }, include: { ...leadInclude, admission: { include: { service: { select: { id: true, name: true } } } } }, orderBy: { createdAt: 'desc' } });
  const ids = enquiries.map((e) => e.id);
  const [followUps, notes, attachments, timeline] = await Promise.all([
    ctx.db.followUp.findMany({ where: { leadId: { in: ids } }, include: { assignedTo: userLite, lead: { select: { id: true, code: true, name: true } } }, orderBy: { dueAt: 'desc' }, take: 200 }),
    ctx.db.note.findMany({ where: { AND: [{ archivedAt: null }, { OR: [{ studentId: s.id }, { leadId: { in: ids } }] }, visibleWhere(ctx)] }, include: { owner: userLite, lead: { select: { id: true, code: true } } }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }] }),
    ctx.db.attachment.findMany({ where: { leadId: { in: ids }, replacedAt: null }, include: { uploadedBy: userLite, lead: { select: { id: true, code: true } } }, orderBy: { createdAt: 'desc' } }),
    ctx.db.leadActivity.findMany({ where: { leadId: { in: ids } }, include: { actor: userLite, lead: { select: { id: true, code: true } } }, orderBy: { occurredAt: 'desc' }, take: 300 }),
  ]);
  return { student: present(ctx, s), enquiries: enquiries.map((e) => ({ ...e, phone: showPhone(ctx, e.phone) })), followUps, notes, attachments, timeline };
}
/** Edits personal details once for every course enquiry. Do not contact stops all scheduled follow-ups. */
export async function update(ctx: Ctx, id: string, input: z.output<typeof studentUpdate>) {
  need(ctx, 'leads.edit');
  return inTx(ctx, async (c) => {
    const s = await load(c, id);
    const data: Prisma.StudentUncheckedUpdateInput = { name: input.name, email: input.email, location: input.location, qualification: input.qualification, college: input.college, experience: input.experience, contactPreference: input.contactPreference };
    const lead: Prisma.LeadUncheckedUpdateManyInput = { name: input.name, email: input.email, city: input.location, company: input.college };
    if (input.whatsapp !== undefined) data.whatsapp = normalizePhone(input.whatsapp);
    if (input.phone && c.user.permissions.has('leads.view_phone')) {
      const phone = normalizePhone(input.phone)!;
      if (phone !== s.phone) {
        const other = await c.db.student.findFirst({ where: { phone, archivedAt: null, id: { not: s.id } } });
        if (other) throw conflict(`This number already belongs to ${other.name} (${other.code}).`);
        data.phone = phone; lead.phone = phone;
      }
    }
    if (input.doNotContact !== undefined && input.doNotContact !== s.doNotContact) {
      data.doNotContact = input.doNotContact;
      lead.doNotCall = input.doNotContact;
    }
    await c.db.student.update({ where: { id: s.id }, data });
    await c.db.lead.updateMany({ where: { studentId: s.id }, data: { ...lead, version: { increment: 1 } } });
    if (input.doNotContact === true && !s.doNotContact) {
      for (const l of await c.db.lead.findMany({ where: { studentId: s.id, archivedAt: null } })) {
        await closeAllForLead(c, l.id, 'Customer asked not to be contacted');
        await activity(c, l.id, 'COMPLIANCE', 'Customer asked not to be contacted', input.reason ?? null);
      }
    }
    const after = await c.db.student.findFirstOrThrow({ where: { id: s.id } });
    await audit(c, 'student.updated', 'Customer', s.id, s, after);
    return present(c, after);
  });
}
