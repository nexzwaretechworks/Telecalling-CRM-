import { randomUUID } from 'node:crypto';
import { isUniqueViolation, type Prisma } from '@nexzware/database';
import { calcTotals, zonedToUtc, addDays } from '@nexzware/shared';
import type { customerUpdate, paymentInput, quotationInput, serviceInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, assertRefs, audit, conflict, inTx, invalid, need, nextDocNumber, notFound, notify, page, paging, showPhone, userLite, visibleUsers, type Ctx } from './core';
import { getLead } from './leads';

// ---- services catalog -----------------------------------------------------
const LINKS = { leads: true, deals: true, admissions: true, quotationItems: true, campaigns: true } as const;
/** Active items only, for pickers; with all, the full catalog with how many records use each item (for the admin page). */
export const services = (ctx: Ctx, all = false) => all
  ? ctx.db.service.findMany({ include: { _count: { select: LINKS } }, orderBy: { name: 'asc' } })
  : ctx.db.service.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
export async function saveService(ctx: Ctx, input: z.output<typeof serviceInput>, id?: string) {
  need(ctx, 'settings.manage');
  if (id && !(await ctx.db.service.findFirst({ where: { id } }))) throw notFound('Product / Service');
  const data = { ...input, upcomingBatchAt: input.upcomingBatchAt ? zonedToUtc(input.upcomingBatchAt, '00:00', ctx.tz) : input.upcomingBatchAt };
  if (input.discountedFee != null && input.discountedFee > input.unitPrice) throw invalid('The discounted price cannot be more than the list price.', 'discountedFee');
  // Duplicates are checked without regard to letter case, so "CRM Setup" and "crm setup" are not both created.
  const other = id ? { id: { not: id } } : {};
  if (await ctx.db.service.findFirst({ where: { ...other, name: { equals: input.name, mode: 'insensitive' } }, select: { id: true } })) throw invalid('A product / service with this name already exists.', 'name');
  if (input.code && (await ctx.db.service.findFirst({ where: { ...other, code: { equals: input.code, mode: 'insensitive' } }, select: { id: true } }))) throw invalid('Another product / service already uses this code.', 'code');
  try {
    const s = id ? await ctx.db.service.update({ where: { id }, data }) : await ctx.db.service.create({ data: { ...data, organizationId: ctx.orgId } });
    await audit(ctx, id ? 'service.updated' : 'service.created', 'Service', s.id, undefined, s);
    return s;
  } catch (e) { if (isUniqueViolation(e)) throw invalid('A product / service with this name already exists.', 'name'); throw e; }
}

/** A course's own brochure PDF. Without one, the CRM prints a brochure from the course details. */
export async function uploadBrochure(ctx: Ctx, id: string, name: string, data: Buffer) {
  need(ctx, 'settings.manage');
  const s = await ctx.db.service.findFirst({ where: { id } });
  if (!s) throw notFound('Product / Service');
  if (!/\.pdf$/i.test(name) || data.subarray(0, 5).toString() !== '%PDF-') throw invalid('Upload the brochure as a PDF file.', 'file');
  if (data.length > ctx.settings.enquiry.uploadMb * 1024 * 1024) throw invalid(`Files can be at most ${ctx.settings.enquiry.uploadMb} MB.`, 'file');
  const key = `${ctx.orgId}/courses/${id}/${randomUUID()}.pdf`;
  await ctx.deps.storage.put(key, data, 'application/pdf');
  if (s.brochureKey) await ctx.deps.storage.remove(s.brochureKey).catch(() => undefined);
  await ctx.db.service.update({ where: { id }, data: { brochureKey: key, brochureName: name.replace(/[^\w.\- ()]/g, '_').slice(0, 150) } });
  await audit(ctx, 'service.brochure_uploaded', 'Service', id);
  return { ok: true };
}
export async function removeBrochure(ctx: Ctx, id: string) {
  need(ctx, 'settings.manage');
  const s = await ctx.db.service.findFirst({ where: { id } });
  if (!s) throw notFound('Product / Service');
  if (s.brochureKey) await ctx.deps.storage.remove(s.brochureKey).catch(() => undefined);
  await ctx.db.service.update({ where: { id }, data: { brochureKey: null, brochureName: null } });
  return { ok: true };
}

/** Offers an item on new enquiries again, or stops offering it. Existing enquiries, conversions and quotations keep it. */
export async function setServiceStatus(ctx: Ctx, id: string, isActive: boolean) {
  need(ctx, 'settings.manage');
  const s = await ctx.db.service.findFirst({ where: { id } });
  if (!s) throw notFound('Product / Service');
  const after = await ctx.db.service.update({ where: { id }, data: { isActive } });
  await audit(ctx, isActive ? 'service.activated' : 'service.deactivated', 'Service', id, { isActive: s.isActive }, { isActive });
  return after;
}
/** Deletes an item nobody has used. Items on enquiries, conversions, quotations or campaigns are kept for history: deactivate them instead. */
export async function removeService(ctx: Ctx, id: string) {
  need(ctx, 'settings.manage');
  const s = await ctx.db.service.findFirst({ where: { id }, include: { _count: { select: LINKS } } });
  if (!s) throw notFound('Product / Service');
  const n = s._count, used = n.leads + n.deals + n.admissions + n.quotationItems + n.campaigns;
  if (used) throw conflict(`${s.name} is used on ${[n.leads && `${n.leads} enquir${n.leads === 1 ? 'y' : 'ies'}`, n.deals + n.admissions && `${n.deals + n.admissions} conversion${n.deals + n.admissions === 1 ? '' : 's'}`, n.quotationItems && `${n.quotationItems} quotation line${n.quotationItems === 1 ? '' : 's'}`, n.campaigns && `${n.campaigns} campaign${n.campaigns === 1 ? '' : 's'}`].filter(Boolean).join(', ')}. Deactivate it instead, so that history is kept.`);
  await inTx(ctx, async (c) => {
    await c.db.service.delete({ where: { id } });
    await audit(c, 'service.deleted', 'Service', id, { name: s.name, code: s.code, kind: s.kind }, undefined);
  });
  if (s.brochureKey) await ctx.deps.storage.remove(s.brochureKey).catch(() => undefined);
  return { ok: true };
}

// ---- quotations -----------------------------------------------------------
const qScope = (ctx: Ctx): Prisma.QuotationWhereInput => { const v = visibleUsers(ctx); return v ? { OR: [{ createdById: { in: v } }, { deal: { ownerId: { in: v } } }] } : {}; };
export async function quotations(ctx: Ctx, q: { page: number; pageSize: number; search?: string; status?: string }) {
  need(ctx, 'quotations.view');
  const where: Prisma.QuotationWhereInput = { AND: [qScope(ctx), q.status ? { status: q.status as 'DRAFT' } : {}, q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { lead: { name: { contains: q.search, mode: 'insensitive' } } }, { lead: { company: { contains: q.search, mode: 'insensitive' } } }] } : {}] };
  const [items, total] = await Promise.all([ctx.db.quotation.findMany({ where, include: { lead: { select: { id: true, name: true, company: true } }, createdBy: userLite, approvedBy: userLite }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.quotation.count({ where })]);
  return page(items, total, q);
}
export async function quotation(ctx: Ctx, id: string) {
  need(ctx, 'quotations.view');
  const q = await ctx.db.quotation.findFirst({ where: { AND: [{ id }, qScope(ctx)] }, include: { items: { orderBy: { position: 'asc' } }, lead: { select: { id: true, code: true, name: true, company: true, email: true, address: true, city: true, phone: true } }, createdBy: userLite, approvedBy: userLite } });
  if (!q) throw notFound('Quotation');
  return { ...q, lead: { ...q.lead, phone: showPhone(ctx, q.lead.phone) } };
}
export async function saveQuotation(ctx: Ctx, input: z.output<typeof quotationInput>, id?: string) {
  need(ctx, 'quotations.manage');
  for (const i of input.items) await assertRefs(ctx, { serviceId: i.serviceId });
  return inTx(ctx, async (c) => {
    const lead = await getLead(c, input.leadId);
    const deal = input.dealId ? await c.db.deal.findFirst({ where: { id: input.dealId, leadId: lead.id } }) : await c.db.deal.findFirst({ where: { leadId: lead.id, status: 'OPEN' } });
    if (input.dealId && !deal) throw notFound('Conversion');
    const t = calcTotals(input.items), expiresAt = zonedToUtc(addDays(input.expiresOn, 1), '00:00', c.tz);
    if (expiresAt <= c.now) throw invalid('The expiry date must be today or later.', 'expiresOn');
    const data = { leadId: lead.id, dealId: deal?.id, subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, terms: input.terms ?? c.settings.documents.terms, expiresAt };
    let q;
    if (id) {
      const old = await c.db.quotation.findFirst({ where: { AND: [{ id }, qScope(c)] } });
      if (!old) throw notFound('Quotation');
      if (old.status !== 'DRAFT' && old.status !== 'REJECTED') throw conflict('Only a draft can be edited. Create a new quotation instead.');
      await c.db.quotationItem.deleteMany({ where: { quotationId: id } });
      q = await c.db.quotation.update({ where: { id }, data: { ...data, status: 'DRAFT' } });
    } else q = await c.db.quotation.create({ data: { ...data, organizationId: c.orgId, number: await nextDocNumber(c, c.settings.documents.quotationPrefix), createdById: c.user.id, createdAt: c.now } });
    await c.db.quotationItem.createMany({ data: input.items.map((i, position) => ({ ...i, organizationId: c.orgId, quotationId: q.id, position, lineTotal: t.lineTotals[position] })) });
    if (!id) await activity(c, lead.id, 'QUOTATION', `Quotation ${q.number} created`, null, { quotationId: q.id, total: t.total });
    if (deal) await c.db.deal.update({ where: { id: deal.id }, data: { lastActivityAt: c.now, inactiveNotifiedAt: null } });
    await audit(c, id ? 'quotation.updated' : 'quotation.created', 'Quotation', q.id, undefined, { number: q.number, total: t.total });
    return q;
  });
}
const FLOW: Record<string, { from: string[]; to: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SENT' | 'ACCEPTED' }> = {
  submit: { from: ['DRAFT'], to: 'PENDING_APPROVAL' }, approve: { from: ['PENDING_APPROVAL'], to: 'APPROVED' }, reject: { from: ['PENDING_APPROVAL', 'SENT'], to: 'REJECTED' }, send: { from: ['APPROVED'], to: 'SENT' }, accept: { from: ['SENT'], to: 'ACCEPTED' },
};
export async function quotationAction(ctx: Ctx, id: string, action: string) {
  const f = FLOW[action];
  if (!f) throw notFound('Action');
  const before = await quotation(ctx, id);
  need(ctx, action === 'approve' || (action === 'reject' && before.status === 'PENDING_APPROVAL') ? 'quotations.approve' : 'quotations.manage');
  return inTx(ctx, async (c) => {
    if (before.expiresAt <= c.now && action !== 'reject') throw conflict('This quotation has expired. Create a new one.');
    const { count } = await c.db.quotation.updateMany({ where: { id, status: { in: f.from as 'DRAFT'[] } }, data: { status: f.to, ...(action === 'approve' ? { approvedById: c.user.id, approvedAt: c.now } : {}), ...(action === 'send' ? { sentAt: c.now } : {}) } });
    if (!count) throw conflict(`This is not possible while the quotation is ${before.status.toLowerCase().replace('_', ' ')}.`);
    if (action === 'submit') await notify(c, (await c.db.user.findMany({ where: { isActive: true, role: { key: 'MANAGEMENT' } }, select: { id: true } })).map((u) => u.id), { type: 'QUOTATION_APPROVAL', title: `Approve quotation ${before.number}`, link: `/quotations?id=${id}` });
    if (action === 'approve' || action === 'reject') await notify(c, [before.createdById], { type: 'QUOTATION_DECISION', title: `Quotation ${before.number} ${f.to.toLowerCase()}`, link: `/quotations?id=${id}` });
    await activity(c, before.leadId, 'QUOTATION', `Quotation ${before.number} ${f.to.toLowerCase().replace('_', ' ')}`, null, { quotationId: id });
    await audit(c, `quotation.${action}`, 'Quotation', id, { status: before.status }, { status: f.to });
    return { status: f.to };
  });
}

// ---- customers ------------------------------------------------------------
const cScope = (ctx: Ctx): Prisma.CustomerWhereInput => { const v = visibleUsers(ctx); return !v || ctx.user.permissions.has('customers.manage') ? {} : { OR: [{ ownerId: { in: v } }, { lead: { assignedToId: { in: v } } }] }; };
export async function customers(ctx: Ctx, q: { page: number; pageSize: number; search?: string }) {
  need(ctx, 'customers.view');
  const s = q.search ? { contains: q.search, mode: 'insensitive' as const } : null;
  const where: Prisma.CustomerWhereInput = { AND: [cScope(ctx), s ? { OR: [{ name: s }, { company: s }, { code: s }, { email: s }] } : {}] };
  const [items, total] = await Promise.all([ctx.db.customer.findMany({ where, include: { owner: userLite, invoices: { select: { total: true, paid: true, status: true } }, _count: { select: { deals: true, tickets: true } } }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.customer.count({ where })]);
  return page(items.map(({ invoices, ...c }) => { const live = invoices.filter((i) => i.status !== 'CANCELLED'); return { ...c, phone: showPhone(ctx, c.phone), billed: live.reduce((t, i) => t + Number(i.total), 0).toFixed(2), outstanding: live.reduce((t, i) => t + Number(i.total) - Number(i.paid), 0).toFixed(2) }; }), total, q);
}
export async function customer(ctx: Ctx, id: string) {
  need(ctx, 'customers.view');
  const c = await ctx.db.customer.findFirst({
    where: { AND: [{ id }, cScope(ctx)] },
    include: { owner: userLite, deals: { include: { stage: true } }, invoices: { include: { payments: true }, orderBy: { createdAt: 'desc' } }, tasks: { include: { assignee: userLite }, orderBy: { createdAt: 'desc' } }, handovers: true, tickets: { orderBy: { createdAt: 'desc' } }, lead: { select: { id: true, code: true, activities: { orderBy: { occurredAt: 'desc' }, take: 50, include: { actor: userLite } } } } },
  });
  if (!c) throw notFound('Customer');
  return { ...c, phone: showPhone(ctx, c.phone) };
}
export async function updateCustomer(ctx: Ctx, id: string, input: z.output<typeof customerUpdate>) {
  need(ctx, 'customers.manage');
  const before = await customer(ctx, id);
  await ctx.db.customer.update({ where: { id }, data: input });
  await audit(ctx, 'customer.updated', 'Customer', id, { name: before.name, status: before.status }, input);
}
export async function tasks(ctx: Ctx, q: { status?: string }) {
  const v = visibleUsers(ctx);
  return ctx.db.task.findMany({ where: { ...(v ? { assigneeId: { in: v } } : {}), status: (q.status as 'OPEN') ?? 'OPEN' }, include: { assignee: userLite, customer: userLite, lead: { select: { id: true, name: true } } }, orderBy: { dueAt: 'asc' }, take: 100 });
}
export async function completeTask(ctx: Ctx, id: string) {
  const v = visibleUsers(ctx);
  const { count } = await ctx.db.task.updateMany({ where: { id, status: 'OPEN', ...(v ? { assigneeId: { in: v } } : {}) }, data: { status: 'DONE', completedAt: ctx.now } });
  if (!count) throw notFound('Open task');
  const t = await ctx.db.task.findFirstOrThrow({ where: { id } });
  if (t.type === 'ONBOARDING' && t.dealId) await ctx.db.serviceHandover.updateMany({ where: { dealId: t.dealId }, data: { status: 'IN_PROGRESS' } });
  if (t.leadId) await activity(ctx, t.leadId, 'TASK', `Task done: ${t.title}`);
}

// ---- invoices and payments ------------------------------------------------
const iScope = (ctx: Ctx): Prisma.InvoiceWhereInput => { const v = visibleUsers(ctx); return v ? { deal: { ownerId: { in: v } } } : {}; };
export async function invoices(ctx: Ctx, q: { page: number; pageSize: number; search?: string; status?: string }) {
  need(ctx, 'payments.view');
  const s = q.search ? { contains: q.search, mode: 'insensitive' as const } : null;
  const where: Prisma.InvoiceWhereInput = { AND: [iScope(ctx), q.status ? { status: q.status as 'DRAFT' } : {}, s ? { OR: [{ number: s }, { customer: { name: s } }, { customer: { company: s } }] } : {}] };
  const [items, total, sums, open] = await Promise.all([
    ctx.db.invoice.findMany({ where, include: { customer: { select: { id: true, name: true, company: true, code: true } }, payments: { include: { confirmedBy: userLite }, orderBy: { paidAt: 'desc' } } }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.invoice.count({ where }),
    ctx.db.invoice.aggregate({ where: { AND: [iScope(ctx), { status: { not: 'CANCELLED' } }] }, _sum: { total: true, paid: true } }), ctx.db.invoice.count({ where: { AND: [iScope(ctx), { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueAt: { lt: ctx.now } }] } }),
  ]);
  const billed = Number(sums._sum.total ?? 0), received = Number(sums._sum.paid ?? 0);
  return { ...page(items, total, q), summary: { billed: billed.toFixed(2), received: received.toFixed(2), outstanding: (billed - received).toFixed(2), overdue: open } };
}
export async function invoice(ctx: Ctx, id: string) {
  need(ctx, 'payments.view');
  const i = await ctx.db.invoice.findFirst({ where: { AND: [{ id }, iScope(ctx)] }, include: { customer: true, payments: true } });
  if (!i) throw notFound('Invoice');
  return i;
}
export async function invoiceAction(ctx: Ctx, id: string, action: 'issue' | 'cancel') {
  need(ctx, 'payments.manage');
  const { count } = await ctx.db.invoice.updateMany({ where: { id, ...(action === 'issue' ? { status: 'DRAFT' } : { status: { in: ['DRAFT', 'ISSUED'] }, paid: 0 }) }, data: action === 'issue' ? { status: 'ISSUED', issuedAt: ctx.now } : { status: 'CANCELLED' } });
  if (!count) throw conflict(action === 'issue' ? 'Only a draft can be issued.' : 'An invoice with payments cannot be cancelled.');
  await audit(ctx, `invoice.${action}`, 'Invoice', id);
}
/** The only way an invoice becomes paid: an authorized person confirms a payment, with a reference. */
export async function addPayment(ctx: Ctx, invoiceId: string, input: z.output<typeof paymentInput>) {
  need(ctx, 'payments.manage');
  return inTx(ctx, async (c) => {
    const again = await c.db.payment.findFirst({ where: { idempotencyKey: input.idempotencyKey } });
    if (again) return again;
    await c.db.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId}::uuid AND organization_id = ${c.orgId}::uuid FOR UPDATE`;
    const inv = await invoice(c, invoiceId);
    if (inv.status !== 'ISSUED' && inv.status !== 'PARTIALLY_PAID') throw conflict('Issue the invoice before recording a payment.');
    const due = inv.total.sub(inv.paid);
    if (due.lt(input.amount)) throw invalid(`The outstanding balance is only ₹${due.toFixed(2)}.`, 'amount');
    const { paidOn, ...rest } = input, paidAt = zonedToUtc(paidOn, '12:00', c.tz);
    if (paidAt.getTime() > c.now.getTime() + 86_400_000) throw invalid('The payment date is in the future.', 'paidOn');
    const p = await c.db.payment.create({ data: { ...rest, organizationId: c.orgId, invoiceId, paidAt, confirmedById: c.user.id, source: 'MANUAL' } });
    const paid = inv.paid.add(p.amount);
    await c.db.invoice.update({ where: { id: invoiceId }, data: { paid, status: paid.gte(inv.total) ? 'PAID' : 'PARTIALLY_PAID' } });
    await audit(c, 'payment.confirmed', 'Invoice', invoiceId, { paid: inv.paid }, { paid, reference: p.reference, method: p.method });
    if (inv.customer.leadId) await activity(c, inv.customer.leadId, 'PAYMENT', `Payment of ₹${p.amount.toFixed(2)} recorded`, `${p.method.replace('_', ' ')} · ${p.reference}`, { invoiceId });
    return p;
  });
}


// ---- enquiry sources ------------------------------------------------------
/** Adds or renames an enquiry source. The key stays fixed once made, so imports and reports keep matching. */
/** Hides a source from forms, or offers it again. Enquiries that use it and reports keep it. */
export async function setSourceHidden(ctx: Ctx, id: string, hidden: boolean) {
  need(ctx, 'settings.manage');
  if (!(await ctx.db.leadSource.findFirst({ where: { id } }))) throw notFound('Source');
  const s = await ctx.db.leadSource.update({ where: { id }, data: { hidden } });
  await audit(ctx, hidden ? 'source.hidden' : 'source.shown', 'LeadSource', id, undefined, { name: s.name });
  return s;
}
export async function saveSource(ctx: Ctx, name: string, id?: string, hidden?: boolean) {
  need(ctx, 'settings.manage');
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 60) throw invalid('Enter a name of up to 60 characters.', 'name');
  const same = await ctx.db.leadSource.findFirst({ where: { name: { equals: clean, mode: 'insensitive' }, ...(id ? { id: { not: id } } : {}) } });
  if (same) throw invalid('A source with this name already exists.', 'name');
  if (id) {
    if (!(await ctx.db.leadSource.findFirst({ where: { id } }))) throw notFound('Source');
    const s = await ctx.db.leadSource.update({ where: { id }, data: { name: clean, ...(hidden === undefined ? {} : { hidden }) } });
    await audit(ctx, 'source.renamed', 'LeadSource', id, undefined, { name: clean });
    return s;
  }
  const base = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'source';
  let key = base;
  for (let i = 2; await ctx.db.leadSource.findFirst({ where: { key } }); i++) key = `${base}_${i}`;
  const s = await ctx.db.leadSource.create({ data: { organizationId: ctx.orgId, key, name: clean } });
  await audit(ctx, 'source.created', 'LeadSource', s.id, undefined, { name: clean });
  return s;
}
