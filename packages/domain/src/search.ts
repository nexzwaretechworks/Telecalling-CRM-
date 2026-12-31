import { can, leadScope, showPhone, visibleUsers, type Ctx } from './core';
import { dealScope } from './deals';
import { searchWhere } from './leads';

export async function globalSearch(ctx: Ctx, q: string) {
  if (q.trim().length < 2) return { leads: [], deals: [], customers: [], tickets: [] };
  const s = { contains: q.trim(), mode: 'insensitive' as const }, v = visibleUsers(ctx);
  const [leads, deals, customers, tickets] = await Promise.all([
    can(ctx, 'leads.view') ? ctx.db.lead.findMany({ where: { AND: [leadScope(ctx), { archivedAt: null }, searchWhere(q.trim())] }, select: { id: true, code: true, name: true, company: true, phone: true, status: true }, take: 7, orderBy: { score: 'desc' } }) : [],
    can(ctx, 'deals.view') ? ctx.db.deal.findMany({ where: { AND: [dealScope(ctx), { OR: [{ title: s }, { code: s }] }] }, select: { id: true, code: true, title: true, status: true }, take: 5 }) : [],
    can(ctx, 'customers.view') ? ctx.db.customer.findMany({ where: { AND: [v && !can(ctx, 'customers.manage') ? { OR: [{ ownerId: { in: v } }, { lead: { assignedToId: { in: v } } }] } : {}, { OR: [{ name: s }, { company: s }, { code: s }] }] }, select: { id: true, code: true, name: true, company: true }, take: 5 }) : [],
    can(ctx, 'tickets.view') ? ctx.db.supportTicket.findMany({ where: { OR: [{ code: s }, { subject: s }] }, select: { id: true, code: true, subject: true, status: true }, take: 5 }) : [],
  ]);
  return { leads: leads.map((l) => ({ ...l, phone: showPhone(ctx, l.phone) })), deals, customers, tickets };
}
