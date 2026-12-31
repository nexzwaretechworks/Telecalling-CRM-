import { formatDayTime } from '@nexzware/shared';
import { brand, docBrand } from './brand';
import { isUniqueViolation, Prisma, type Lead } from '@nexzware/database';
import { dateKey, LIVE_CALL_STATES, normalizePhone, resolveRange, type AssignMethod, type LeadStatus } from '@nexzware/shared';
import type { assignInput, bulkStatusInput, LeadQuery, leadInput, leadUpdate, mergeInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, assertRefs, audit, can, conflict, forbidden, inTx, invalid, leadScope, need, nextCode, notFound, notify, page, paging, realtime, requireUser, showPhone, userFilter, userLite, visibleUsers, type Ctx } from './core';
import { closeWrapUps } from './calls';
import { toCsv, toPdf, toXlsx } from './exporters';
import { addFollowUp, closeAllForLead, handTo, OPEN_FU, refreshLeadNext } from './followups';
import { CALL_TIMES, CONTACT_METHODS, PRIORITY_LABELS, STATUS_LABELS } from '@nexzware/shared';

/** The admin's wording for a status, lower-cased for sentences. */
export const statusLabel = (c: Ctx, s: string) => (c.settings.enquiry.statusLabels[s as LeadStatus] ?? STATUS_LABELS[s] ?? s).toLowerCase();

export const leadInclude = { service: userLite, source: { select: { id: true, name: true, key: true } }, campaign: userLite, assignedTo: userLite, team: userLite } satisfies Prisma.LeadInclude;
export const present = <T extends { phone: string; altPhone?: string | null }>(ctx: Ctx, l: T): T => ({ ...l, phone: showPhone(ctx, l.phone), altPhone: l.altPhone ? showPhone(ctx, l.altPhone) : l.altPhone });

/** Leads that count towards conversion. See KPI_DEFINITIONS.conversionRate. */
export const eligibleWhere: Prisma.LeadWhereInput = { archivedAt: null, mergedIntoId: null, phoneInvalid: false, doNotCall: false };
export function searchWhere(search: string): Prisma.LeadWhereInput {
  const c = { contains: search, mode: 'insensitive' as const }, digits = search.replace(/\D/g, '');
  return { OR: [{ name: c }, { company: c }, { email: c }, { code: c }, { customProduct: c }, { tags: { has: search.trim().toLowerCase() } }, ...(digits.length >= 4 ? [{ phone: { contains: digits.length === 10 ? digits : digits.replace(/^0+/, '') } }] : [])] };
}
export async function whereFor(ctx: Ctx, q: LeadQuery): Promise<Prisma.LeadWhereInput> {
  const and: Prisma.LeadWhereInput[] = [leadScope(ctx), { mergedIntoId: null }, q.archived ? { archivedAt: { not: null } } : { archivedAt: null }];
  if (q.eligible) and.push(eligibleWhere);
  if (q.search) and.push(searchWhere(q.search));
  if (q.status) and.push({ status: { in: q.status.split(',') as LeadStatus[] } });
  if (q.assignedToId === 'none') and.push({ assignedToId: null });
  else if (q.assignedToId === 'any') and.push({ assignedToId: { not: null } });
  else if (q.assignedToId) and.push({ assignedToId: q.assignedToId === 'me' ? ctx.user.id : q.assignedToId });
  if (q.teamId) { const users = await userFilter(ctx, { teamId: q.teamId }); and.push({ assignedToId: { in: users ?? [] } }); }
  if (q.city) and.push({ city: { equals: q.city, mode: 'insensitive' } });
  if (q.enquiryType) and.push({ enquiryType: { in: q.enquiryType.split(',') } });
  if (q.tag) and.push({ tags: { has: q.tag.trim().toLowerCase() } });
  for (const k of ['priority', 'serviceId', 'sourceId', 'campaignId', 'language', 'doNotCall', 'interestLevel', 'learningMode', 'studentId'] as const) if (q[k] !== undefined) and.push({ [k]: q[k] });
  if (q.range) { const r = resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to); and.push({ [q.dateField]: { gte: r.from, lt: r.to } }); }
  return { AND: and };
}
export async function list(ctx: Ctx, q: LeadQuery) {
  need(ctx, 'leads.view');
  const where = await whereFor(ctx, q);
  const orderBy = (q.sort === 'createdAt' || q.sort === 'name' || q.sort === 'score' ? { [q.sort]: q.dir } : { [q.sort]: { sort: q.dir, nulls: 'last' } }) as Prisma.LeadOrderByWithRelationInput;
  const [items, total] = await Promise.all([ctx.db.lead.findMany({ where, include: leadInclude, orderBy: [orderBy, { id: 'desc' }], ...paging(q) }), ctx.db.lead.count({ where })]);
  return page(items.map((l) => present(ctx, l)), total, q);
}
export async function getLead(ctx: Ctx, id: string) {
  const l = await ctx.db.lead.findFirst({ where: { AND: [{ id }, leadScope(ctx)] } });
  if (!l) throw notFound('Enquiry');
  return l;
}
export async function detail(ctx: Ctx, id: string) {
  need(ctx, 'leads.view');
  const l = await ctx.db.lead.findFirst({
    where: { AND: [{ id }, leadScope(ctx)] },
    include: { ...leadInclude, student: { select: studentSelect }, admission: { select: { id: true, code: true, paymentStatus: true } }, createdBy: userLite, customer: { select: { id: true, code: true } }, attachments: { include: { uploadedBy: userLite }, orderBy: { createdAt: 'desc' } }, consents: { orderBy: { createdAt: 'desc' }, take: 20 }, deals: { include: { stage: true, owner: userLite }, orderBy: { createdAt: 'desc' } }, assignments: { include: { fromUser: userLite, toUser: userLite, byUser: userLite }, orderBy: { createdAt: 'desc' }, take: 20 }, mergedFrom: { select: { id: true, code: true, name: true } } },
  });
  if (!l) throw notFound('Enquiry');
  // The student's numbers are masked exactly like the enquiry's, for roles without leads.view_phone.
  const student = l.student && { ...l.student, phone: showPhone(ctx, l.student.phone), whatsapp: l.student.whatsapp ? showPhone(ctx, l.student.whatsapp) : null };
  return { ...present(ctx, l), student };
}
export async function timeline(ctx: Ctx, id: string) {
  await getLead(ctx, id);
  return ctx.db.leadActivity.findMany({ where: { leadId: id }, include: { actor: userLite }, orderBy: { occurredAt: 'desc' }, take: 200 });
}

export const isSuppressed = async (ctx: Ctx, phone: string, channel: 'VOICE' | 'WHATSAPP' | 'TELEGRAM' = 'VOICE') => Boolean(await ctx.db.suppressionEntry.findFirst({ where: { phone, channel, active: true } }));
/** The most recent open enquiry for a number. A student can hold several, one per course. */
export const findDuplicate = (ctx: Ctx, phone: string) => ctx.db.lead.findFirst({ where: { phone, archivedAt: null, mergedIntoId: null }, include: { assignedTo: userLite }, orderBy: { createdAt: 'desc' } });
export const studentSelect = { id: true, code: true, name: true, phone: true, whatsapp: true, email: true, location: true, qualification: true, college: true, experience: true, doNotContact: true } satisfies Prisma.StudentSelect;
export const findStudent = (ctx: Ctx, phone: string) => ctx.db.student.findFirst({
  where: { phone, archivedAt: null },
  include: { enquiries: { where: { archivedAt: null, mergedIntoId: null }, select: { id: true, code: true, status: true, createdAt: true, customProduct: true, nextFollowUpAt: true, service: { select: { id: true, name: true } }, assignedTo: userLite }, orderBy: { createdAt: 'desc' } } },
});
/** What the enquiry form shows when a number is already registered: the student and their courses, so nothing is overwritten silently. */
export function duplicateInfo(ctx: Ctx, s: NonNullable<Awaited<ReturnType<typeof findStudent>>>) {
  const latest = s.enquiries[0];
  return { duplicate: { id: latest?.id ?? null, code: latest?.code ?? s.code, name: s.name, student: { id: s.id, code: s.code, name: s.name, phone: showPhone(ctx, s.phone) }, enquiries: s.enquiries.map((e) => ({ id: e.id, code: e.code, status: e.status, course: e.service?.name ?? e.customProduct ?? null, counsellor: e.assignedTo?.name ?? null, createdAt: e.createdAt, nextFollowUpAt: e.nextFollowUpAt })) } };
}

/** Tells the enquiry form, while the number is typed, whether it already belongs to a customer. Nothing is changed. */
export async function checkPhone(ctx: Ctx, raw: string) {
  need(ctx, 'leads.create');
  const phone = normalizePhone(raw);
  if (!phone) return { duplicate: null };
  const s = await findStudent(ctx, phone);
  return s && s.enquiries.length ? duplicateInfo(ctx, s) : { duplicate: null };
}
/** 0 to 100. A transparent rule score: contact details, budget, source quality and engagement. */
export function scoreLead(l: { email?: string | null; company?: string | null; budget?: unknown; priority?: string; status?: string; sourceKey?: string | null; lastContactedAt?: Date | null }): number {
  let s = 10;
  if (l.email) s += 8; if (l.company) s += 7;
  const b = Number(l.budget ?? 0); s += b >= 200_000 ? 20 : b >= 50_000 ? 12 : b > 0 ? 6 : 0;
  s += { website: 15, referral: 18, google_ads: 10, incoming_call: 15, whatsapp: 10 }[l.sourceKey ?? ''] ?? 4;
  s += { HIGH: 10, NORMAL: 4, LOW: 0 }[l.priority ?? 'NORMAL'] ?? 0;
  s += { INTERESTED: 18, QUALIFIED: 25, CONVERTED: 30, CONTACTED: 6, NOT_INTERESTED: -30, CLOSED: -30 }[l.status ?? ''] ?? 0;
  return Math.max(0, Math.min(100, s));
}
export async function rescore(c: Ctx, id: string) {
  const l = await c.db.lead.findFirstOrThrow({ where: { id }, include: { source: true } });
  await c.db.lead.update({ where: { id }, data: { score: scoreLead({ ...l, sourceKey: l.source?.key }) } });
}

/** Tags are stored trimmed, lower case and once each, so filters and search match however they were typed. */
export const cleanTags = (t?: string[]) => (t === undefined ? undefined : [...new Set(t.map((x) => x.trim().toLowerCase()).filter(Boolean))]);
/**
 * Checks custom field values against the fields an admin defined in Settings, Enquiry.
 * Unknown keys are kept as they are (older imports and integrations store their own), but defined ones must fit their type.
 */
export function checkCustomFields(ctx: Ctx, values: Record<string, string> | undefined, creating: boolean) {
  const defs = ctx.settings.enquiry.customFields.filter((f) => !f.hidden);
  const v = values ?? {};
  for (const f of defs) {
    const x = (v[f.key] ?? '').trim();
    if (!x) { if (f.required && (creating || f.key in v)) throw invalid(`Enter ${f.label}.`, `customFields.${f.key}`); continue; }
    if (f.type === 'number' && !/^-?\d+(\.\d+)?$/.test(x.replace(/,/g, ''))) throw invalid(`${f.label} must be a number.`, `customFields.${f.key}`);
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(x)) throw invalid(`Choose a date for ${f.label}.`, `customFields.${f.key}`);
    if (f.type === 'select' && !f.options.includes(x)) throw invalid(`Choose one of the options for ${f.label}.`, `customFields.${f.key}`);
  }
}
/** An enquiry type must be one the admin offers, unless the enquiry already had it. */
export function checkEnquiryType(ctx: Ctx, type: string | null | undefined, current?: string | null) {
  if (!type || type === current) return;
  if (!ctx.settings.enquiry.types.some((t) => t.key === type && !t.hidden)) throw invalid('Choose an enquiry type from the list.', 'enquiryType');
}

type LeadCreate = Omit<z.output<typeof leadInput>, 'assignedToId' | 'followUpAt' | 'followUpType'> & { utm?: object };
const CLOSING = ['NOT_INTERESTED', 'CLOSED'];
/** Creates a lead in an open transaction. A suppressed number is stored as do-not-call, so re-importing never bypasses an opt-out. */
export async function insertLead(c: Ctx, input: LeadCreate, activityTitle = 'Enquiry created') {
  const phone = normalizePhone(input.phone);
  if (!phone) throw invalid('Enter a valid phone number.', 'phone');
  const { whatsapp, qualification, experience, studentId, status, ...fields } = input;
  fields.tags = cleanTags(fields.tags) ?? [];
  if (!fields.serviceId && fields.customProduct && !c.settings.enquiry.allowCustomProduct) throw invalid('Choose a product or service from the list.', 'customProduct');
  if (fields.serviceId) fields.customProduct = null;
  if (status === 'CONVERTED') throw invalid('An enquiry is converted when its conversion is confirmed.', 'status');
  if (status && CLOSING.includes(status)) throw invalid('Save the enquiry first, then close it with a reason.', 'status');
  // One student per number. A second course is a new enquiry for the same student, and only when the person confirms it.
  const student = await findStudent(c, phone);
  // A student with no open enquiry left (all archived or merged) simply gets the new one: there is nothing to overwrite.
  if (student && student.enquiries.length && studentId !== student.id) throw conflict(`${student.name} (${student.code}) is already registered with this number.`, duplicateInfo(c, student));
  if (!student && studentId) throw invalid('That customer has a different mobile number.', 'phone');
  if (student && input.serviceId && student.enquiries.some((e) => e.service?.id === input.serviceId)) throw conflict(`${student.name} already has an open enquiry for this product / service. Add a note to it instead.`, duplicateInfo(c, student));
  const studentData = { whatsapp: normalizePhone(whatsapp) ?? undefined, email: input.email ?? undefined, location: input.city ?? undefined, qualification: qualification ?? undefined, college: input.company ?? undefined, experience: experience ?? undefined };
  const [suppressed, source] = [await isSuppressed(c, phone), input.sourceId ? await c.db.leadSource.findFirst({ where: { id: input.sourceId } }) : await c.db.leadSource.findFirst({ where: { key: 'manual' } })];
  try {
    const s = student
      ? await c.db.student.update({ where: { id: student.id }, data: Object.fromEntries(Object.entries(studentData).filter(([k, v]) => v !== undefined && !student![k as keyof typeof studentData])) })
      : await c.db.student.create({ data: { organizationId: c.orgId, code: await nextCode(c, 'student'), name: input.name, phone, ...studentData, createdById: c.user.id, createdAt: c.now } });
    const lead = await c.db.lead.create({
      data: { ...fields, status: status ?? 'NEW', studentId: s.id, organizationId: c.orgId, code: await nextCode(c, 'lead'), phone, altPhone: normalizePhone(input.altPhone), country: input.country ?? 'India', sourceId: source?.id, doNotCall: suppressed || s.doNotContact, createdById: c.user.id, createdAt: c.now, score: scoreLead({ ...input, sourceKey: source?.key }), customFields: input.customFields ?? {} },
    });
    if (student) await activity(c, lead.id, 'CREATED', `New product / service enquiry for existing customer ${s.code}`, null, { studentId: s.id });
    await activity(c, lead.id, source?.key === 'website' ? 'ENQUIRY' : 'CREATED', activityTitle, input.remarks, { source: source?.name });
    if (suppressed) await activity(c, lead.id, 'COMPLIANCE', 'Number is on the do-not-call list', 'The earlier opt-out still applies.');
    return lead;
  } catch (e) { if (isUniqueViolation(e)) throw conflict('Another employee has just added this customer or product / service enquiry.'); throw e; }
}
export async function create(ctx: Ctx, input: z.output<typeof leadInput>) {
  need(ctx, 'leads.create');
  await assertRefs(ctx, input);
  checkEnquiryType(ctx, input.enquiryType); checkCustomFields(ctx, input.customFields, true);
  const { assignedToId, followUpAt, followUpType, ...rest } = input;
  return inTx(ctx, async (c) => {
    const lead = await insertLead(c, rest);
    const to = assignedToId ?? (can(c, 'leads.assign') ? null : c.user.id);
    if (to && to !== c.user.id) need(c, 'leads.assign');
    if (to) await assignOne(c, lead, to, 'MANUAL');
    if (followUpAt) await addFollowUp(c, { leadId: lead.id, assignedToId: (to ?? c.user.id)!, dueAt: new Date(followUpAt), type: followUpType ?? 'CALL', priority: rest.interestLevel === 'HOT' ? 'HIGH' : 'NORMAL', notes: rest.remarks });
    await audit(c, 'lead.created', 'Lead', lead.id, undefined, { code: lead.code, name: lead.name });
    return present(c, await c.db.lead.findFirstOrThrow({ where: { id: lead.id } }));
  });
}
export async function update(ctx: Ctx, id: string, input: z.output<typeof leadUpdate>) {
  need(ctx, 'leads.edit');
  await assertRefs(ctx, input);
  const { version, phone: rawPhone, altPhone, whatsapp, qualification, experience, reason, ...rest } = input;
  return inTx(ctx, async (c) => {
    const before = await getLead(c, id);
    checkEnquiryType(c, rest.enquiryType, before.enquiryType);
    // A partial update keeps the other custom values: the form may show only some fields.
    if (rest.customFields) { checkCustomFields(c, rest.customFields, false); rest.customFields = { ...((before.customFields as Record<string, string>) ?? {}), ...rest.customFields }; }
    if (rest.tags) rest.tags = cleanTags(rest.tags);
    if (rest.serviceId) rest.customProduct = null;
    const data: Prisma.LeadUncheckedUpdateInput = { ...rest };
    let newPhone: string | null = null;
    // People who see masked numbers cannot change them: the form never had the real value.
    if (rawPhone && can(c, 'leads.view_phone')) {
      const phone = normalizePhone(rawPhone)!;
      if (phone !== before.phone) {
        const other = await findStudent(c, phone);
        if (other && other.id !== before.studentId) throw conflict(`This number already belongs to ${other.name} (${other.code}).`, duplicateInfo(c, other));
        newPhone = phone; Object.assign(data, { phone, phoneInvalid: false, doNotCall: await isSuppressed(c, phone) });
      }
    }
    if (altPhone !== undefined && can(c, 'leads.view_phone')) data.altPhone = normalizePhone(altPhone);
    if (rest.status === 'CONVERTED' && before.status !== 'CONVERTED') throw invalid('An enquiry is converted when its conversion is confirmed.', 'status');
    const closing = rest.status && rest.status !== before.status && CLOSING.includes(rest.status);
    if (closing && !reason) throw invalid('Give a reason for closing this enquiry.', 'reason');
    if (closing) data.closeReason = reason;
    const { count } = await c.db.lead.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
    if (!count) throw conflict('Someone else edited this enquiry. Reload to see the latest details.');
    const after = await c.db.lead.findFirstOrThrow({ where: { id } });
    if (closing) await closeAllForLead(c, id, reason!);
    if (after.studentId) {
      // Personal details belong to the student, so every course enquiry shows the same.
      const s: Prisma.StudentUncheckedUpdateInput = {};
      if (input.name) s.name = after.name;
      if (input.email !== undefined) s.email = after.email;
      if (input.company !== undefined) s.college = after.company;
      if (input.city !== undefined) s.location = after.city;
      if (whatsapp !== undefined) s.whatsapp = normalizePhone(whatsapp);
      if (qualification !== undefined) s.qualification = qualification;
      if (experience !== undefined) s.experience = experience;
      if (newPhone) { s.phone = newPhone; await c.db.lead.updateMany({ where: { studentId: after.studentId, id: { not: id } }, data: { phone: newPhone } }); }
      if (Object.keys(s).length) await c.db.student.update({ where: { id: after.studentId }, data: s });
    }
    await rescore(c, id);
    if (rest.status && rest.status !== before.status) await activity(c, id, 'STATUS', `Status changed to ${statusLabel(c, rest.status)}`, closing ? reason : null, { from: before.status, to: rest.status });
    else await activity(c, id, 'EDIT', 'Enquiry details updated');
    // Notes are never lost: the earlier text stays in the history when the notes are edited.
    if (rest.remarks !== undefined && (rest.remarks ?? '') !== (before.remarks ?? '') && before.remarks) await activity(c, id, 'NOTE', 'Enquiry notes edited', `Earlier notes:\n${before.remarks}`);
    await audit(c, 'lead.updated', 'Lead', id, before, after);
    return present(c, after);
  });
}
export async function addNote(ctx: Ctx, id: string, body: string) { await getLead(ctx, id); await inTx(ctx, (c) => activity(c, id, 'NOTE', 'Note added', body)); }

export async function setArchived(ctx: Ctx, ids: string[], archived: boolean) {
  need(ctx, 'leads.archive');
  return inTx(ctx, async (c) => {
    const rows = await c.db.lead.findMany({ where: { AND: [{ id: { in: ids }, mergedIntoId: null }, leadScope(c)] } });
    for (const l of rows) {
      if (!archived && (await c.db.lead.findFirst({ where: { studentId: l.studentId, serviceId: l.serviceId, archivedAt: null, mergedIntoId: null, id: { not: l.id } } }))) throw conflict(`${l.name} cannot be restored: the customer already has an open enquiry for this product / service.`);
      await c.db.lead.update({ where: { id: l.id }, data: { archivedAt: archived ? c.now : null } });
      if (archived) await closeAllForLead(c, l.id, 'Enquiry archived');
      await activity(c, l.id, 'STATUS', archived ? 'Enquiry archived' : 'Enquiry restored');
    }
    await audit(c, archived ? 'lead.archived' : 'lead.restored', 'Lead', null, undefined, { ids: rows.map((r) => r.id) });
    return { count: rows.length };
  });
}
/**
 * Deletes enquiries for good, with their follow-ups, reminders, calendar entries, activity, files and messages.
 * Enquiries behind a conversion, quotation or admission are refused: those records must stay, so archive them instead.
 * Calls stay in the call history without the enquiry. The audit log keeps who deleted what.
 */
export async function remove(ctx: Ctx, ids: string[]) {
  need(ctx, 'leads.delete');
  const { count, files } = await inTx(ctx, async (c) => {
    const rows = await c.db.lead.findMany({ where: { AND: [{ id: { in: ids } }, leadScope(c)] }, select: { id: true, code: true, name: true, studentId: true } });
    if (!rows.length) throw notFound('Enquiry');
    const leadIds = rows.map((r) => r.id);
    const kept = await c.db.lead.findMany({ where: { id: { in: leadIds }, OR: [{ deals: { some: {} } }, { quotations: { some: {} } }, { admission: { isNot: null } }] }, select: { name: true } });
    if (kept.length) throw conflict(`${kept.map((k) => k.name).join(', ')} ${kept.length === 1 ? 'has' : 'have'} a conversion, quotation or admission and cannot be deleted. Archive instead.`);
    // A call still in progress keeps its enquiry: it must be ended first. Ended calls waiting for an outcome are closed,
    // so nobody is left with a call bar (and a blocked dialer) for an enquiry that no longer exists.
    const live = await c.db.callLog.findMany({ where: { leadId: { in: leadIds }, state: { in: LIVE_CALL_STATES } }, select: { lead: { select: { name: true } } } });
    if (live.length) throw conflict(`${[...new Set(live.map((l) => l.lead?.name))].join(', ')} ${live.length === 1 ? 'is' : 'are'} on a call. End the call before deleting the enquiry.`);
    await closeWrapUps(c, { leadId: { in: leadIds } }, 'Enquiry deleted before the outcome was saved');
    const attachments = await c.db.attachment.findMany({ where: { leadId: { in: leadIds } }, select: { id: true, storageKey: true } });
    await c.db.attachment.updateMany({ where: { previousId: { in: attachments.map((a) => a.id) } }, data: { previousId: null } });
    // Follow-up history is append-only; deleting the enquiry is the one sanctioned purge, limited to this transaction.
    await c.db.$executeRaw`SELECT set_config('app.allow_purge', 'on', true)`;
    await c.db.lead.deleteMany({ where: { id: { in: leadIds } } });
    await c.db.$executeRaw`SELECT set_config('app.allow_purge', 'off', true)`;
    const studentIds = [...new Set(rows.map((r) => r.studentId).filter((s): s is string => !!s))];
    if (studentIds.length) await c.db.student.deleteMany({ where: { id: { in: studentIds }, enquiries: { none: {} } } });
    await audit(c, 'lead.deleted', 'Lead', null, undefined, { leads: rows.map((r) => ({ id: r.id, code: r.code, name: r.name })) });
    return { count: rows.length, files: attachments.map((a) => a.storageKey) };
  });
  for (const key of files) await ctx.deps.storage.remove(key).catch(() => {});
  return { count };
}
export async function bulkStatus(ctx: Ctx, input: z.output<typeof bulkStatusInput>) {
  need(ctx, 'leads.edit');
  return inTx(ctx, async (c) => {
    const rows = await c.db.lead.findMany({ where: { AND: [{ id: { in: input.leadIds }, archivedAt: null, status: { not: 'CONVERTED' } }, leadScope(c)] } });
    const closes = input.status === 'NOT_INTERESTED' || input.status === 'CLOSED';
    for (const l of rows) {
      await c.db.lead.update({ where: { id: l.id }, data: { status: input.status, closeReason: closes ? input.reason : null, version: { increment: 1 } } });
      if (closes) await closeAllForLead(c, l.id, input.reason!);
      await activity(c, l.id, 'STATUS', `Status changed to ${statusLabel(c, input.status)}`, input.reason, { from: l.status, to: input.status });
    }
    await audit(c, 'lead.bulk_status', 'Lead', null, undefined, { status: input.status, ids: rows.map((r) => r.id) });
    return { count: rows.length, skipped: input.leadIds.length - rows.length };
  });
}

// ---- assignment -----------------------------------------------------------
/** Moves one lead to an employee, with its open follow-ups, assignment history and a notification. */
export async function assignOne(c: Ctx, lead: Lead, userId: string, method: string, reason?: string, quiet = false) {
  if (lead.assignedToId === userId) return false;
  const u = await requireUser(c, userId);
  // The old assignee is part of the condition, so two people assigning at once cannot both win.
  const { count } = await c.db.lead.updateMany({ where: { id: lead.id, assignedToId: lead.assignedToId }, data: { assignedToId: userId, teamId: u.teamMember?.teamId ?? lead.teamId, version: { increment: 1 } } });
  if (!count) throw conflict(`${lead.name} was just assigned by someone else.`);
  await c.db.leadAssignment.create({ data: { organizationId: c.orgId, leadId: lead.id, fromUserId: lead.assignedToId, toUserId: userId, method, reason, byUserId: c.user.id, createdAt: c.now } });
  if (lead.assignedToId) for (const f of await c.db.followUp.findMany({ where: { leadId: lead.id, assignedToId: lead.assignedToId, status: { in: [...OPEN_FU] } } })) await handTo(c, f, userId);
  await activity(c, lead.id, 'ASSIGNMENT', `Assigned to ${u.name}`, reason, { method });
  if (!quiet && userId !== c.user.id) await notify(c, [userId], { type: 'LEAD_ASSIGNED', title: `New enquiry: ${lead.name}`, body: lead.company ?? undefined, link: `/leads/${lead.id}` });
  await realtime(c, { userId }, 'queue.changed');
  return true;
}
/** Chooses an assignee for each lead. Rule-based methods fall back to the least-loaded employee when nobody matches. */
export async function makePicker(c: Ctx, method: AssignMethod, opts: { userId?: string; teamId?: string }) {
  if (method === 'MANUAL') return () => opts.userId!;
  const visible = visibleUsers(c);
  const pool = await c.db.user.findMany({
    where: { isActive: true, role: { key: 'TELECALLER' }, ...(opts.teamId ? { teamMember: { teamId: opts.teamId } } : {}), ...(visible ? { id: { in: visible } } : {}) },
    include: { employee: true, _count: { select: { assignedLeads: { where: { archivedAt: null, status: { in: ['NEW', 'CONTACTED', 'INTERESTED'] } } } } } }, orderBy: { createdAt: 'asc' },
  });
  if (!pool.length) return () => undefined;
  const load = new Map(pool.map((u) => [u.id, u._count.assignedLeads]));
  const least = (us: typeof pool) => { const best = us.reduce((a, b) => (load.get(b.id)! < load.get(a.id)! ? b : a)); load.set(best.id, load.get(best.id)! + 1); return best.id; };
  if (method === 'ROUND_ROBIN') {
    const key = `rr:${opts.teamId ?? 'org'}`;
    const prev = await c.db.counter.findFirst({ where: { key } });
    let i = prev?.value ?? 0;
    return async () => { const u = pool[i++ % pool.length]; await c.db.counter.upsert({ where: { organizationId_key: { organizationId: c.orgId, key } }, create: { organizationId: c.orgId, key, value: i }, update: { value: i } }); return u.id; };
  }
  const same = (a: string[] | undefined, b?: string | null) => Boolean(b && a?.some((x) => x.toLowerCase() === b.toLowerCase()));
  return (l: Pick<Lead, 'language' | 'city' | 'state' | 'serviceId'>) => {
    const match = method === 'LANGUAGE' ? pool.filter((u) => same(u.employee?.languages, l.language)) : method === 'LOCATION' ? pool.filter((u) => same(u.employee?.locations, l.city) || same(u.employee?.locations, l.state)) : method === 'SERVICE' ? pool.filter((u) => same(u.employee?.serviceIds, l.serviceId)) : pool;
    return least(match.length ? match : pool);
  };
}
export async function assign(ctx: Ctx, input: z.output<typeof assignInput>) {
  need(ctx, 'leads.assign');
  const visible = visibleUsers(ctx);
  if (input.userId && visible && !visible.includes(input.userId)) throw forbidden('You can only assign enquiries to your own team.');
  return inTx(ctx, async (c) => {
    // Lock in id order so that two bulk assignments cannot deadlock or interleave.
    await c.db.$queryRaw`SELECT id FROM leads WHERE organization_id = ${c.orgId}::uuid AND id = ANY(${input.leadIds}::uuid[]) ORDER BY id FOR UPDATE`;
    const leads = await c.db.lead.findMany({ where: { AND: [{ id: { in: input.leadIds }, archivedAt: null }, leadScope(c)] }, orderBy: { createdAt: 'asc' } });
    const pick = await makePicker(c, input.method, input);
    const per: Record<string, number> = {};
    for (const l of leads) {
      const to = await pick(l);
      if (!to) throw invalid('No active telecaller is available for this rule.', 'teamId');
      if (await assignOne(c, l, to, input.method, input.reason, leads.length > 1)) per[to] = (per[to] ?? 0) + 1;
    }
    if (leads.length > 1) for (const [userId, n] of Object.entries(per)) await notify(c, [userId], { type: 'LEAD_ASSIGNED', title: `${n} new enquiries assigned to you`, link: '/leads?assignedToId=me' });
    const count = Object.values(per).reduce((a, b) => a + b, 0);
    await audit(c, 'lead.assigned', 'Lead', null, undefined, { method: input.method, count, per });
    return { count, unchanged: leads.length - count };
  });
}
export async function claim(ctx: Ctx, id: string) {
  need(ctx, 'leads.claim');
  return inTx(ctx, async (c) => {
    const { count } = await c.db.lead.updateMany({ where: { id, assignedToId: null, archivedAt: null, doNotCall: false, OR: [{ teamId: null }, { teamId: c.user.teamId }] }, data: { assignedToId: c.user.id, teamId: c.user.teamId, version: { increment: 1 } } });
    if (!count) throw conflict('This enquiry has already been taken by someone else.');
    await c.db.leadAssignment.create({ data: { organizationId: c.orgId, leadId: id, toUserId: c.user.id, method: 'CLAIM', byUserId: c.user.id, createdAt: c.now } });
    await activity(c, id, 'ASSIGNMENT', `Claimed by ${c.user.name}`);
    return { id };
  });
}
export async function unassigned(ctx: Ctx, q: { page: number; pageSize: number }) {
  need(ctx, 'leads.claim');
  const where: Prisma.LeadWhereInput = { assignedToId: null, archivedAt: null, mergedIntoId: null, doNotCall: false, phoneInvalid: false, OR: [{ teamId: null }, { teamId: ctx.user.teamId }] };
  const [items, total] = await Promise.all([ctx.db.lead.findMany({ where, include: leadInclude, orderBy: [{ score: 'desc' }, { createdAt: 'asc' }], ...paging(q) }), ctx.db.lead.count({ where })]);
  return page(items.map((l) => present(ctx, l)), total, q);
}

// ---- duplicates and merge -------------------------------------------------
/** Exact phone duplicates cannot exist among active leads, so this looks for shared emails, alternate numbers and matching name + company. */
export async function duplicates(ctx: Ctx) {
  need(ctx, 'leads.merge');
  const pairs = await ctx.db.$queryRaw<{ a: string; b: string; reason: string }[]>`
    SELECT a.id AS a, b.id AS b, CASE WHEN lower(a.email) = lower(b.email) THEN 'Same email' WHEN a.alt_phone = b.phone OR b.alt_phone = a.phone THEN 'Alternate phone matches' ELSE 'Same name and company' END AS reason
    FROM leads a JOIN leads b ON a.organization_id = b.organization_id AND a.created_at <= b.created_at AND a.id <> b.id AND (a.created_at < b.created_at OR a.id < b.id)
      AND (lower(a.email) = lower(b.email) OR a.alt_phone = b.phone OR b.alt_phone = a.phone OR (lower(a.name) = lower(b.name) AND lower(a.company) = lower(b.company)))
    WHERE a.organization_id = ${ctx.orgId}::uuid AND a.archived_at IS NULL AND b.archived_at IS NULL AND a.merged_into_id IS NULL AND b.merged_into_id IS NULL LIMIT 100`;
  const rows = await ctx.db.lead.findMany({ where: { AND: [{ id: { in: pairs.flatMap((p) => [p.a, p.b]) } }, leadScope(ctx)] }, include: leadInclude });
  const by = new Map(rows.map((l) => [l.id, present(ctx, l)]));
  return pairs.flatMap((p) => (by.has(p.a) && by.has(p.b) ? [{ reason: p.reason, primary: by.get(p.a)!, duplicate: by.get(p.b)! }] : []));
}
/** Moves every record to the surviving lead, fills its blanks and keeps the duplicate as a pointer. Nothing is deleted. */
export async function merge(ctx: Ctx, input: z.output<typeof mergeInput>) {
  need(ctx, 'leads.merge');
  return inTx(ctx, async (c) => {
    const p = await getLead(c, input.primaryId), d = await getLead(c, input.duplicateId);
    if (p.archivedAt || d.archivedAt || p.mergedIntoId || d.mergedIntoId) throw conflict('Only active enquiries can be merged.');
    const [pc, dc] = [await c.db.customer.findFirst({ where: { leadId: p.id } }), await c.db.customer.findFirst({ where: { leadId: d.id } })];
    if (pc && dc) throw conflict('Both enquiries are already customers, so they cannot be merged automatically.');
    const where = { leadId: d.id }, data = { leadId: p.id };
    for (const m of ['leadActivity', 'leadAssignment', 'attachment', 'callLog', 'callDisposition', 'deal', 'followUp', 'meeting', 'quotation', 'supportTicket', 'communicationLog', 'consentRecord', 'task', 'customer', 'note'] as const) await (c.db[m] as unknown as { updateMany: (a: object) => Promise<unknown> }).updateMany({ where, data });
    const inP = new Set((await c.db.campaignLead.findMany({ where: { leadId: p.id } })).map((x) => x.campaignId));
    for (const cl of await c.db.campaignLead.findMany({ where })) if (inP.has(cl.campaignId)) await c.db.campaignLead.delete({ where: { id: cl.id } }); else await c.db.campaignLead.update({ where: { id: cl.id }, data });
    const fill: Record<string, unknown> = {};
    for (const k of ['company', 'email', 'address', 'city', 'state', 'language', 'serviceId', 'sourceId', 'campaignId', 'budget', 'assignedToId', 'teamId'] as const) if (p[k] === null && d[k] !== null) fill[k] = d[k];
    if (!p.altPhone && d.phone !== p.phone) fill.altPhone = d.phone;
    await c.db.lead.update({ where: { id: d.id }, data: { mergedIntoId: p.id, archivedAt: c.now } });
    await c.db.lead.update({ where: { id: p.id }, data: { ...fill, remarks: [p.remarks, d.remarks].filter(Boolean).join('\n') || null, doNotCall: p.doNotCall || d.doNotCall, callAttempts: p.callAttempts + d.callAttempts, version: { increment: 1 } } });
    await refreshLeadNext(c, p.id);
    await activity(c, p.id, 'MERGE', `Merged with ${d.code} (${d.name})`, 'All history was kept.');
    await audit(c, 'lead.merged', 'Lead', p.id, { primary: p, duplicate: d }, { primaryId: p.id });
    return { id: p.id };
  });
}

// ---- compliance -----------------------------------------------------------
export async function suppress(c: Ctx, phone: string, source: string, reason?: string, channel: 'VOICE' | 'WHATSAPP' | 'TELEGRAM' = 'VOICE') {
  await c.db.suppressionEntry.upsert({ where: { organizationId_phone_channel: { organizationId: c.orgId, phone, channel } }, create: { organizationId: c.orgId, phone, channel, source, reason, createdById: c.user.id }, update: { active: true, source, reason } });
  const leads = await c.db.lead.findMany({ where: { phone } });
  for (const l of leads) {
    await c.db.consentRecord.create({ data: { organizationId: c.orgId, leadId: l.id, phone, channel, status: 'WITHDRAWN', source, text: reason, recordedById: c.user.id, createdAt: c.now } });
    if (channel === 'VOICE') { await c.db.lead.update({ where: { id: l.id }, data: { doNotCall: true, consentStatus: 'WITHDRAWN' } }); await closeAllForLead(c, l.id, 'Customer opted out of calls'); await c.db.campaignLead.updateMany({ where: { leadId: l.id }, data: { status: 'SUPPRESSED' } }); }
  }
  if (!leads.length) await c.db.consentRecord.create({ data: { organizationId: c.orgId, phone, channel, status: 'WITHDRAWN', source, text: reason, recordedById: c.user.id, createdAt: c.now } });
}
export async function recordConsent(ctx: Ctx, id: string, input: { status: 'GRANTED' | 'DENIED' | 'WITHDRAWN'; channel: 'VOICE' | 'WHATSAPP' | 'TELEGRAM'; text?: string }) {
  need(ctx, 'leads.edit');
  const lead = await getLead(ctx, id);
  return inTx(ctx, async (c) => {
    if (input.status === 'WITHDRAWN') await suppress(c, lead.phone, 'customer-request', input.text, input.channel);
    else {
      await c.db.consentRecord.create({ data: { organizationId: c.orgId, leadId: id, phone: lead.phone, channel: input.channel, status: input.status, source: 'agent', text: input.text, recordedById: c.user.id, createdAt: c.now } });
      if (input.channel === 'VOICE') await c.db.lead.update({ where: { id }, data: { consentStatus: input.status } });
    }
    await activity(c, id, 'COMPLIANCE', `Consent ${input.status.toLowerCase()} for ${input.channel.toLowerCase()}`, input.text);
    await audit(c, 'consent.recorded', 'Lead', id, undefined, input);
  });
}
export async function exportLeads(ctx: Ctx, q: LeadQuery, format: 'csv' | 'xlsx' | 'pdf') {
  need(ctx, 'leads.export');
  const rows = await ctx.db.lead.findMany({ where: await whereFor(ctx, q), include: { ...leadInclude, createdBy: userLite }, orderBy: { createdAt: 'desc' }, take: 20_000 });
  const e = ctx.settings.enquiry, fields = e.customFields.filter((f) => !f.hidden);
  const head = ['Enquiry ID', 'Full Name', 'Company', 'Mobile', 'Email', 'City', 'State', 'Language', 'Product / Service', 'Source', 'Campaign', 'Budget (INR)', 'Priority', 'Status', 'Assigned to', 'Team', 'Do not call', 'Created', 'Last contacted', 'Next follow-up',
    'Enquiry type', 'PIN code', 'Preferred contact', 'Preferred calling time', 'Tags', 'Created by', ...fields.map((f) => f.label)];
  const day = (d: Date | null) => (d ? formatDayTime(d, ctx.tz) : '');
  const typeName = (k: string | null) => (k ? e.types.find((t) => t.key === k)?.label ?? k : '');
  const nameOf = (list: readonly (readonly [string, string])[], k: string | null) => (k ? list.find((x) => x[0] === k)?.[1] ?? k : '');
  const data = rows.map((l) => [l.code, l.name, l.company, showPhone(ctx, l.phone), l.email, l.city, l.state, l.language, l.service?.name ?? l.customProduct, l.source?.name, l.campaign?.name, l.budget ? Number(l.budget) : '', e.priorityLabels[l.priority] ?? PRIORITY_LABELS[l.priority] ?? l.priority, STATUS_LABELS[l.status] ? (e.statusLabels[l.status] ?? STATUS_LABELS[l.status]) : l.status, l.assignedTo?.name, l.team?.name, l.doNotCall ? 'Yes' : 'No', day(l.createdAt), day(l.lastContactedAt), day(l.nextFollowUpAt),
    typeName(l.enquiryType), l.pincode, nameOf(CONTACT_METHODS, l.preferredContact), nameOf(CALL_TIMES, l.preferredCallTime), l.tags.join(', '), l.createdBy?.name, ...fields.map((f) => ((l.customFields ?? {}) as Record<string, string>)[f.key] ?? '')]);
  await audit(ctx, 'lead.exported', 'Lead', null, undefined, { count: rows.length, format });
  const name = `enquiries-${dateKey(ctx.now, ctx.tz)}.${format}`;
  if (format === 'pdf') {
    // A page is too narrow for every column, so the PDF keeps the ones a telecaller reads first.
    const pick = [0, 1, 3, 20, 8, 13, 14, 19], d = await docBrand(ctx);
    return { name, data: await toPdf('Enquiries', `${d.b.productName} · ${rows.length} enquiries · ${formatDayTime(ctx.now, ctx.tz)}`, pick.map((i) => head[i]!), data.map((r) => pick.map((i) => r[i])), d) };
  }
  return { name, data: format === 'csv' ? toCsv(head, data) : await toXlsx('Enquiries', head, data, { b: await brand(ctx), title: 'Enquiries', now: ctx.now }) };
}
