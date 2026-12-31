import type { Prisma } from '@nexzware/database';
import type { ticketInput, ticketUpdate } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, audit, inTx, invalid, need, nextCode, notFound, notify, page, paging, requireUser, userLite, type Ctx } from './core';

const include = { customer: { select: { id: true, name: true, company: true, code: true } }, assignee: userLite, createdBy: userLite } satisfies Prisma.SupportTicketInclude;
export async function list(ctx: Ctx, q: { page: number; pageSize: number; search?: string; status?: string; mine?: boolean }) {
  need(ctx, 'tickets.view');
  const s = q.search ? { contains: q.search, mode: 'insensitive' as const } : null;
  const where: Prisma.SupportTicketWhereInput = { AND: [q.status ? { status: { in: q.status.split(',') as 'OPEN'[] } } : {}, q.mine ? { assigneeId: ctx.user.id } : {}, s ? { OR: [{ code: s }, { subject: s }, { customer: { name: s } }, { customer: { company: s } }] } : {}] };
  const [items, total] = await Promise.all([ctx.db.supportTicket.findMany({ where, include, orderBy: [{ createdAt: 'desc' }], ...paging(q) }), ctx.db.supportTicket.count({ where })]);
  return page(items, total, q);
}
export async function get(ctx: Ctx, id: string) {
  need(ctx, 'tickets.view');
  const t = await ctx.db.supportTicket.findFirst({ where: { id }, include: { ...include, comments: { include: { author: userLite }, orderBy: { createdAt: 'asc' } } } });
  if (!t) throw notFound('Ticket');
  return t;
}
export async function create(ctx: Ctx, input: z.output<typeof ticketInput>) {
  need(ctx, 'tickets.manage');
  return inTx(ctx, async (c) => {
    const customer = input.customerId ? await c.db.customer.findFirst({ where: { id: input.customerId } }) : null;
    if (input.customerId && !customer) throw notFound('Customer');
    if (input.leadId && !(await c.db.lead.findFirst({ where: { id: input.leadId } }))) throw notFound('Enquiry');
    if (!customer && !input.leadId) throw invalid('Choose a customer.', 'customerId');
    if (input.assigneeId) await requireUser(c, input.assigneeId);
    const t = await c.db.supportTicket.create({ data: { ...input, leadId: input.leadId ?? customer?.leadId, assigneeId: input.assigneeId ?? c.user.id, organizationId: c.orgId, code: await nextCode(c, 'ticket'), createdById: c.user.id } });
    if (t.leadId) await activity(c, t.leadId, 'TICKET', `Support ticket ${t.code} opened`, t.subject, { ticketId: t.id });
    if (t.assigneeId !== c.user.id) await notify(c, [t.assigneeId], { type: 'TICKET', title: `Ticket ${t.code}: ${t.subject}`, link: `/support?id=${t.id}` });
    await audit(c, 'ticket.created', 'SupportTicket', t.id, undefined, { code: t.code });
    return t;
  });
}
export async function update(ctx: Ctx, id: string, input: z.output<typeof ticketUpdate>) {
  need(ctx, 'tickets.manage');
  const t = await get(ctx, id);
  if (input.assigneeId) await requireUser(ctx, input.assigneeId);
  const done = input.status === 'RESOLVED' || input.status === 'CLOSED';
  if (done && !input.resolution && !t.resolution) throw invalid('Describe how it was resolved.', 'resolution');
  return inTx(ctx, async (c) => {
    const n = await c.db.supportTicket.update({ where: { id }, data: { ...input, ...(done ? { resolvedAt: t.resolvedAt ?? c.now } : input.status ? { resolvedAt: null } : {}) } });
    if (input.assigneeId && input.assigneeId !== t.assigneeId) await notify(c, [input.assigneeId], { type: 'TICKET', title: `Ticket ${t.code}: ${t.subject}`, link: `/support?id=${id}` });
    if (input.status && input.status !== t.status && t.leadId) await activity(c, t.leadId, 'TICKET', `Ticket ${t.code} is ${input.status.toLowerCase().replace('_', ' ')}`, input.resolution, { ticketId: id });
    await audit(c, 'ticket.updated', 'SupportTicket', id, { status: t.status, assigneeId: t.assigneeId }, input);
    return n;
  });
}
export async function comment(ctx: Ctx, id: string, body: string) {
  need(ctx, 'tickets.manage');
  await get(ctx, id);
  return ctx.db.ticketComment.create({ data: { organizationId: ctx.orgId, ticketId: id, authorId: ctx.user.id, body } });
}
