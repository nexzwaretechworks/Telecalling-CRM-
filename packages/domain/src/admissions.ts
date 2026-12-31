import type { Prisma } from '@nexzware/database';
import { dayRange, resolveRange } from '@nexzware/shared';
import type { admissionInput, admissionQuery, admissionUpdate } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, audit, conflict, inTx, invalid, leadScope, need, nextCode, notFound, page, paging, realtime, userLite, type Ctx } from './core';
import { closeAllForLead } from './followups';
import { getLead } from './leads';

/** Pending until money comes in, Paid once the agreed fee is covered. */
export const paymentStatusOf = (agreed: number, paid: number) => (paid <= 0 ? 'PENDING' : paid >= agreed ? 'PAID' : 'PARTIALLY_PAID');
const include = { lead: { select: { id: true, code: true, name: true, phone: true } }, student: { select: { id: true, code: true, name: true } }, service: { select: { id: true, name: true } }, counsellor: userLite } satisfies Prisma.AdmissionInclude;
const present = <T extends { courseFee: Prisma.Decimal; agreedFee: Prisma.Decimal; amountPaid: Prisma.Decimal }>(a: T) => ({ ...a, balance: Number(a.agreedFee) - Number(a.amountPaid) });

/**
 * Confirms an admission. In one transaction: the admission is recorded, the enquiry becomes Converted and every open
 * follow-up and reminder for it stops. One admission per enquiry.
 */
export async function convert(ctx: Ctx, input: z.output<typeof admissionInput>) {
  need(ctx, 'deals.manage');
  return inTx(ctx, async (c) => {
    await c.db.$queryRaw`SELECT id FROM leads WHERE id = ${input.leadId}::uuid AND organization_id = ${c.orgId}::uuid FOR UPDATE`;
    const lead = await getLead(c, input.leadId);
    if (lead.archivedAt) throw conflict('Restore this enquiry before confirming a conversion.');
    if (await c.db.admission.findFirst({ where: { leadId: lead.id } })) throw conflict('This enquiry already has a conversion.');
    if (lead.status === 'CONVERTED') throw conflict('This enquiry is already converted.');
    const serviceId = input.serviceId ?? lead.serviceId;
    if (serviceId && !(await c.db.service.findFirst({ where: { id: serviceId } }))) throw notFound('Product / Service');
    const a = await c.db.admission.create({
      data: {
        organizationId: c.orgId, code: await nextCode(c, 'admission'), leadId: lead.id, studentId: lead.studentId, serviceId, admissionDate: dayRange(input.admissionDate, c.tz).from, batch: input.batch,
        courseFee: input.courseFee, agreedFee: input.agreedFee, amountPaid: input.amountPaid, paymentStatus: paymentStatusOf(input.agreedFee, input.amountPaid), counsellorId: lead.assignedToId ?? c.user.id, remarks: input.remarks, createdById: c.user.id, createdAt: c.now,
      },
    });
    await c.db.lead.update({ where: { id: lead.id }, data: { status: 'CONVERTED', convertedAt: c.now, closeReason: null, version: { increment: 1 } } });
    await closeAllForLead(c, lead.id, 'Converted');
    await activity(c, lead.id, 'STATUS', `Converted (${a.code})`, input.remarks, { admissionId: a.id, from: lead.status, to: 'CONVERTED' });
    await audit(c, 'admission.created', 'Conversion', a.id, undefined, a);
    await realtime(c, { monitor: true }, 'monitor.changed');
    return present(await c.db.admission.findFirstOrThrow({ where: { id: a.id }, include }));
  });
}
async function load(c: Ctx, id: string) {
  const a = await c.db.admission.findFirst({ where: { id, lead: leadScope(c) } });
  if (!a) throw notFound('Conversion');
  return a;
}
export async function update(ctx: Ctx, id: string, input: z.output<typeof admissionUpdate>) {
  need(ctx, 'deals.manage');
  return inTx(ctx, async (c) => {
    const a = await load(c, id);
    const agreed = input.agreedFee ?? Number(a.agreedFee), paid = input.amountPaid ?? Number(a.amountPaid);
    if (paid > agreed) throw invalid('Paid cannot be more than the agreed amount.', 'amountPaid');
    const { count } = await c.db.admission.updateMany({
      where: { id, version: input.version },
      data: { batch: input.batch, agreedFee: input.agreedFee, amountPaid: input.amountPaid, remarks: input.remarks, admissionDate: input.admissionDate ? dayRange(input.admissionDate, c.tz).from : undefined, paymentStatus: paymentStatusOf(agreed, paid), version: { increment: 1 } },
    });
    if (!count) throw conflict('Someone else edited this conversion. Reload to see the latest details.');
    const after = await c.db.admission.findFirstOrThrow({ where: { id }, include });
    if (paid !== Number(a.amountPaid)) await activity(c, a.leadId, 'PAYMENT', `Fee paid updated: ${paid} of ${agreed}`, null, { admissionId: id });
    await audit(c, 'admission.updated', 'Conversion', id, a, after);
    return present(after);
  });
}
export async function whereFor(ctx: Ctx, q: z.output<typeof admissionQuery>): Promise<Prisma.AdmissionWhereInput> {
  const and: Prisma.AdmissionWhereInput[] = [{ lead: leadScope(ctx) }];
  if (q.serviceId) and.push({ serviceId: q.serviceId });
  if (q.counsellorId) and.push({ counsellorId: q.counsellorId });
  if (q.paymentStatus) and.push({ paymentStatus: q.paymentStatus });
  if (q.search) and.push({ OR: [{ code: { contains: q.search, mode: 'insensitive' } }, { lead: { name: { contains: q.search, mode: 'insensitive' } } }, { lead: { code: { contains: q.search, mode: 'insensitive' } } }] });
  if (q.range) { const r = resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to); and.push({ admissionDate: { gte: r.from, lt: r.to } }); }
  return { AND: and };
}
export async function list(ctx: Ctx, q: z.output<typeof admissionQuery>) {
  need(ctx, 'deals.view');
  const where = await whereFor(ctx, q);
  const [items, total, sums] = await Promise.all([
    ctx.db.admission.findMany({ where, include, orderBy: [{ admissionDate: 'desc' }, { id: 'desc' }], ...paging(q) }),
    ctx.db.admission.count({ where }),
    ctx.db.admission.aggregate({ where, _sum: { agreedFee: true, amountPaid: true } }),
  ]);
  const agreed = Number(sums._sum.agreedFee ?? 0), paid = Number(sums._sum.amountPaid ?? 0);
  return { ...page(items.map(present), total, q), totals: { agreed, paid, balance: agreed - paid } };
}
export async function detail(ctx: Ctx, id: string) {
  need(ctx, 'deals.view');
  const a = await load(ctx, id);
  return present(await ctx.db.admission.findFirstOrThrow({ where: { id: a.id }, include: { ...include, createdBy: userLite } }));
}
