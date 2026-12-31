import type { Lead, Prisma } from '@nexzware/database';
import { canMoveStage, KPI, PIPELINE_STAGES, resolveRange, type StageKey } from '@nexzware/shared';
import type { dealInput, dealUpdate, moveDealInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, assertRefs, audit, conflict, DomainError, inTx, invalid, need, nextCode, nextDocNumber, notFound, notify, realtime, requireUser, showPhone, userFilter, userLite, visibleUsers, type Ctx } from './core';
import { addFollowUp, closeAllForLead, moveTo, OPEN_FU } from './followups';
import { getLead, rescore } from './leads';

const include = { stage: true, service: userLite, owner: userLite, lead: { select: { id: true, code: true, name: true, company: true, phone: true, nextFollowUpAt: true, lastContactedAt: true, assignedToId: true } } } satisfies Prisma.DealInclude;
const stageBy = async (c: Ctx, key: StageKey) => { const s = await c.db.pipelineStage.findFirst({ where: { key } }); if (!s) throw notFound('Conversions stage'); return s; };
const label = (key: string) => PIPELINE_STAGES.find((s) => s[0] === key)?.[1] ?? key;

export function dealScope(ctx: Ctx): Prisma.DealWhereInput {
  const users = visibleUsers(ctx);
  if (!users) return {};
  return { OR: [{ ownerId: { in: users } }, { lead: { assignedToId: { in: users } } }, ...(ctx.user.ledTeamIds.length ? [{ teamId: { in: ctx.user.ledTeamIds } }] : [])] };
}
/** The sales executive with the fewest open deals. */
export async function pickSalesExecutive(c: Ctx): Promise<string | null> {
  const users = await c.db.user.findMany({ where: { isActive: true, role: { key: 'SALES_EXECUTIVE' } }, include: { _count: { select: { deals: { where: { status: 'OPEN' } } } } }, orderBy: { createdAt: 'asc' } });
  return users.sort((a, b) => a._count.deals - b._count.deals)[0]?.id ?? null;
}
async function recordStage(c: Ctx, deal: { id: string; stageId: string; stageEnteredAt: Date } | null, dealId: string, toStageId: string, note?: string) {
  await c.db.dealStageHistory.create({ data: { organizationId: c.orgId, dealId, fromStageId: deal?.stageId, toStageId, byUserId: c.user.id, note, daysInStage: deal ? Math.floor((c.now.getTime() - deal.stageEnteredAt.getTime()) / 86_400_000) : 0, createdAt: c.now } });
}
/** Creates the lead's open opportunity or moves the existing one forward. Never moves a deal backwards. */
export async function ensureDeal(c: Ctx, lead: Lead, stage: StageKey, x: { value?: number; ownerId?: string | null } = {}) {
  const target = await stageBy(c, stage);
  const open = await c.db.deal.findFirst({ where: { leadId: lead.id, status: 'OPEN' }, include: { stage: true } });
  if (open) {
    const forward = target.position > open.stage.position;
    const d = await c.db.deal.update({ where: { id: open.id }, data: { ...(forward ? { stageId: target.id, probability: target.probability, stageEnteredAt: c.now } : {}), ...(x.value ? { value: x.value } : {}), lastActivityAt: c.now, inactiveNotifiedAt: null, version: { increment: 1 } } });
    if (forward) await recordStage(c, open, open.id, target.id, 'Moved by call outcome');
    return { deal: d, created: false };
  }
  const service = lead.serviceId ? await c.db.service.findFirst({ where: { id: lead.serviceId } }) : null;
  const ownerId = x.ownerId ?? (await pickSalesExecutive(c));
  const d = await c.db.deal.create({
    data: { organizationId: c.orgId, code: await nextCode(c, 'deal'), leadId: lead.id, title: `${lead.company ?? lead.name}${service ? ` · ${service.name}` : ''}`, serviceId: lead.serviceId, value: x.value ?? lead.budget ?? service?.unitPrice ?? 0, stageId: target.id, probability: target.probability, ownerId, teamId: lead.teamId, priority: lead.priority, stageEnteredAt: c.now, lastActivityAt: c.now, createdAt: c.now, expectedCloseAt: new Date(c.now.getTime() + 30 * 86_400_000) },
  });
  await recordStage(c, null, d.id, target.id, 'Opportunity created');
  await activity(c, lead.id, 'DEAL', `Opportunity created: ${d.title}`, null, { dealId: d.id });
  return { deal: d, created: true };
}
async function ensureNext(c: Ctx, deal: { id: string; leadId: string; ownerId: string | null }, nextFollowUpAt?: string) {
  const open = await c.db.followUp.findFirst({ where: { leadId: deal.leadId, status: { in: [...OPEN_FU] } }, orderBy: { dueAt: 'asc' } });
  if (nextFollowUpAt) {
    const at = new Date(nextFollowUpAt);
    if (open) { if (open.dueAt.getTime() !== at.getTime()) await moveTo(c, open, at, 'Updated from the conversions board'); return; }
    await addFollowUp(c, { leadId: deal.leadId, dealId: deal.id, assignedToId: deal.ownerId ?? c.user.id!, dueAt: at });
  } else if (!open) throw invalid('Every open opportunity needs a next follow-up. Choose a date and time.', 'nextFollowUpAt');
}
export async function create(ctx: Ctx, input: z.output<typeof dealInput>) {
  need(ctx, 'deals.manage');
  await assertRefs(ctx, input);
  const lead = await getLead(ctx, input.leadId);
  if (input.ownerId) await requireUser(ctx, input.ownerId);
  return inTx(ctx, async (c) => {
    if (await c.db.deal.count({ where: { leadId: lead.id, status: 'OPEN' } })) throw conflict('This enquiry already has an open conversion.');
    const { deal } = await ensureDeal(c, { ...lead, serviceId: input.serviceId ?? lead.serviceId }, 'NEW_LEAD', { value: input.value, ownerId: input.ownerId ?? c.user.id });
    const d = await c.db.deal.update({ where: { id: deal.id }, data: { ...(input.title ? { title: input.title } : {}), priority: input.priority, expectedCloseAt: input.expectedCloseAt ?? deal.expectedCloseAt, value: input.value } });
    await ensureNext(c, d, input.nextFollowUpAt);
    await audit(c, 'deal.created', 'Deal', d.id, undefined, d);
    return d;
  });
}
async function lockDeal(c: Ctx, id: string, version: number) {
  await c.db.$queryRaw`SELECT id FROM deals WHERE id = ${id}::uuid AND organization_id = ${c.orgId}::uuid FOR UPDATE`;
  const d = await c.db.deal.findFirst({ where: { AND: [{ id }, dealScope(c)] }, include: { stage: true, lead: true } });
  if (!d) throw notFound('Conversion');
  if (d.version !== version) throw conflict('Someone else changed this conversion. The board has been refreshed.');
  return d;
}
export async function update(ctx: Ctx, id: string, { version, ...input }: z.output<typeof dealUpdate>) {
  need(ctx, 'deals.manage');
  await assertRefs(ctx, input);
  if (input.ownerId) await requireUser(ctx, input.ownerId);
  return inTx(ctx, async (c) => {
    const d = await lockDeal(c, id, version);
    if (d.status !== 'OPEN') throw conflict('A closed conversion cannot be edited.');
    const n = await c.db.deal.update({ where: { id }, data: { ...input, lastActivityAt: c.now, inactiveNotifiedAt: null, version: { increment: 1 } } });
    await audit(c, 'deal.updated', 'Deal', id, d, n);
    if (input.ownerId && input.ownerId !== d.ownerId) await notify(c, [input.ownerId], { type: 'DEAL_ASSIGNED', title: `Conversion assigned to you: ${n.title}`, link: `/pipeline?deal=${id}` });
    return n;
  });
}
/** Every stage change passes through here, including drag and drop. The browser's own checks are only a convenience. */
export async function move(ctx: Ctx, id: string, input: z.output<typeof moveDealInput>) {
  need(ctx, 'deals.manage');
  return inTx(ctx, async (c) => {
    const d = await lockDeal(c, id, input.version), from = d.stage.key as StageKey, to = input.stage;
    if (!canMoveStage(from, to)) throw new DomainError(422, 'INVALID_TRANSITION', `A conversion cannot move from ${label(from)} to ${label(to)}.`);
    const target = await stageBy(c, to);
    const data: Prisma.DealUncheckedUpdateInput = { stageId: target.id, probability: target.probability, stageEnteredAt: c.now, lastActivityAt: c.now, inactiveNotifiedAt: null, version: { increment: 1 } };
    if (to === 'PROPOSAL_SENT') {
      const q = await c.db.quotation.findFirst({ where: { dealId: id, status: { notIn: ['REJECTED', 'EXPIRED'] } }, orderBy: { createdAt: 'desc' } });
      const amount = input.quotationAmount ?? (q ? Number(q.total) : 0);
      if (!(amount > 0)) throw invalid('Quotation Sent needs a quotation amount.', 'quotationAmount');
      data.value = amount;
    }
    let result: { customerId?: string; invoiceId?: string } = {};
    if (to === 'DEAL_LOST') {
      if (!input.lossReason) throw invalid('Give the reason this conversion was lost.', 'lossReason');
      Object.assign(data, { status: 'LOST', lossReason: input.lossReason, competitor: input.competitor, closedAt: c.now });
      await closeAllForLead(c, d.leadId, `Conversion lost: ${input.lossReason}`);
      await c.db.lead.update({ where: { id: d.leadId }, data: { status: 'CLOSED', closeReason: input.lossReason } });
    } else if (to === 'DEAL_WON') {
      if (!input.confirmWon) throw invalid('Confirm that the customer has accepted.', 'confirmWon');
      if (!input.finalValue || input.finalValue <= 0) throw invalid('Enter the final price.', 'finalValue');
      Object.assign(data, { status: 'WON', finalValue: input.finalValue, closedAt: c.now });
      result = await win(c, d, input.finalValue);
      data.customerId = result.customerId;
    } else {
      if (d.status === 'LOST') { Object.assign(data, { status: 'OPEN', lossReason: null, competitor: null, closedAt: null }); await c.db.lead.update({ where: { id: d.leadId }, data: { status: 'CONTACTED', closeReason: null } }); }
      await ensureNext(c, d, input.nextFollowUpAt);
    }
    const n = await c.db.deal.update({ where: { id }, data, include });
    await recordStage(c, d, id, target.id, input.note ?? input.lossReason);
    await activity(c, d.leadId, 'DEAL', `Conversion moved to ${label(to)}`, input.note ?? input.lossReason, { dealId: id, from, to });
    await rescore(c, d.leadId);
    await audit(c, 'deal.moved', 'Deal', id, { stage: from }, { stage: to, finalValue: input.finalValue, lossReason: input.lossReason });
    await realtime(c, { all: true }, 'pipeline.changed');
    return { ...n, ...result };
  });
}
async function win(c: Ctx, d: Prisma.DealGetPayload<{ include: { lead: true } }>, finalValue: number) {
  const l = d.lead;
  let customer = await c.db.customer.findFirst({ where: { OR: [{ leadId: l.id }, { phone: l.phone }] } });
  customer ??= await c.db.customer.create({ data: { organizationId: c.orgId, code: await nextCode(c, 'customer'), name: l.name, company: l.company, phone: l.phone, email: l.email, address: l.address, city: l.city, state: l.state, leadId: l.id, ownerId: d.ownerId, createdAt: c.now } });
  const q = await c.db.quotation.findFirst({ where: { dealId: d.id, status: { in: ['APPROVED', 'SENT', 'ACCEPTED'] } }, include: { items: { orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'desc' } });
  const useQuote = q && Number(q.total) === finalValue;
  const invoice = await c.db.invoice.create({
    data: {
      organizationId: c.orgId, number: await nextDocNumber(c, c.settings.documents.invoicePrefix), customerId: customer.id, dealId: d.id, quotationId: useQuote ? q.id : null, createdAt: c.now, dueAt: new Date(c.now.getTime() + 15 * 86_400_000),
      lines: useQuote ? q.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), discountPct: String(i.discountPct), taxRate: String(i.taxRate), lineTotal: String(i.lineTotal) })) : [{ description: d.title, quantity: '1', unitPrice: finalValue.toFixed(2), discountPct: '0', taxRate: '0', lineTotal: finalValue.toFixed(2) }],
      subtotal: useQuote ? Number(q.subtotal) - Number(q.discount) : finalValue, tax: useQuote ? q.tax : 0, total: finalValue,
    },
  });
  if (q) await c.db.quotation.update({ where: { id: q.id }, data: { status: 'ACCEPTED', customerId: customer.id } });
  const support = await c.db.user.findMany({ where: { isActive: true, role: { key: 'CUSTOMER_SUPPORT' } }, select: { id: true }, take: 5 });
  await c.db.task.create({ data: { organizationId: c.orgId, title: `Onboard ${customer.company ?? customer.name}`, type: 'ONBOARDING', description: `Welcome call, requirement sign-off and kick-off for ${d.title}.`, customerId: customer.id, dealId: d.id, leadId: l.id, assigneeId: support[0]?.id ?? d.ownerId, dueAt: new Date(c.now.getTime() + 2 * 86_400_000) } });
  await c.db.serviceHandover.upsert({ where: { dealId: d.id }, create: { organizationId: c.orgId, customerId: customer.id, dealId: d.id, scope: d.title }, update: {} });
  await c.db.lead.update({ where: { id: l.id }, data: { status: 'CONVERTED', convertedAt: c.now } });
  await closeAllForLead(c, l.id, 'Converted');
  const leader = d.teamId ? (await c.db.team.findFirst({ where: { id: d.teamId } }))?.leaderId : null;
  const managers = await c.db.user.findMany({ where: { isActive: true, role: { key: 'MANAGEMENT' } }, select: { id: true } });
  await notify(c, [...support.map((s) => s.id), leader, l.assignedToId, ...managers.map((m) => m.id)], { type: 'DEAL_WON', title: `Converted: ${d.title}`, body: `${customer.code} · onboarding can start`, link: `/customers/${customer.id}` });
  await activity(c, l.id, 'CUSTOMER', `Became customer ${customer.code}`, `Invoice draft ${invoice.number} created.`, { customerId: customer.id, invoiceId: invoice.id });
  return { customerId: customer.id, invoiceId: invoice.id };
}

export async function board(ctx: Ctx, q: { ownerId?: string; serviceId?: string; priority?: string; search?: string; status?: string; range?: 'today' | 'yesterday' | 'week' | 'month' | 'custom'; from?: string; to?: string }) {
  need(ctx, 'deals.view');
  const r = q.range ? resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to) : null;
  const status: Prisma.DealWhereInput = q.status ? { status: q.status as 'OPEN' } : r ? {} : { OR: [{ status: 'OPEN' }, { closedAt: { gte: new Date(ctx.now.getTime() - 30 * 86_400_000) } }] };
  const where: Prisma.DealWhereInput = {
    AND: [dealScope(ctx), status, q.ownerId ? { ownerId: q.ownerId } : {}, q.serviceId ? { serviceId: q.serviceId } : {}, q.priority ? { priority: q.priority as 'HIGH' } : {}, r ? { closedAt: { gte: r.from, lt: r.to } } : {},
      q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { lead: { name: { contains: q.search, mode: 'insensitive' } } }, { lead: { company: { contains: q.search, mode: 'insensitive' } } }] } : {}],
  };
  const [stages, deals] = await Promise.all([ctx.db.pipelineStage.findMany({ orderBy: { position: 'asc' } }), ctx.db.deal.findMany({ where, include, orderBy: [{ priority: 'desc' }, { expectedCloseAt: 'asc' }], take: 1000 })]);
  return {
    stages,
    deals: deals.map((d) => ({ ...d, lead: { ...d.lead, phone: showPhone(ctx, d.lead.phone) }, daysInStage: Math.floor((ctx.now.getTime() - d.stageEnteredAt.getTime()) / 86_400_000), overdue: d.status === 'OPEN' && Boolean((d.lead.nextFollowUpAt && d.lead.nextFollowUpAt < ctx.now) || (d.expectedCloseAt && d.expectedCloseAt < ctx.now)) })),
  };
}
export async function detail(ctx: Ctx, id: string) {
  need(ctx, 'deals.view');
  const d = await ctx.db.deal.findFirst({ where: { AND: [{ id }, dealScope(ctx)] }, include: { ...include, stageHistory: { include: { fromStage: true, toStage: true, byUser: userLite }, orderBy: { createdAt: 'desc' } }, meetings: { orderBy: { startAt: 'desc' } }, quotations: { select: { id: true, number: true, total: true, status: true }, orderBy: { createdAt: 'desc' } } } });
  if (!d) throw notFound('Conversion');
  return { ...d, lead: { ...d.lead, phone: showPhone(ctx, d.lead.phone) } };
}
export async function analytics(ctx: Ctx, q: { ownerId?: string }) {
  need(ctx, 'deals.view');
  const users = await userFilter(ctx, { userId: q.ownerId });
  const deals = await ctx.db.deal.findMany({ where: { AND: [dealScope(ctx), users && q.ownerId ? { ownerId: { in: users } } : {}] }, select: { status: true, value: true, finalValue: true, probability: true, createdAt: true, closedAt: true, ownerId: true, owner: userLite, lossReason: true, stageHistory: { select: { toStageId: true } }, stageId: true } });
  const sum = (xs: typeof deals, f: (d: (typeof deals)[number]) => number) => Math.round(xs.reduce((s, d) => s + f(d), 0) * 100) / 100;
  const open = deals.filter((d) => d.status === 'OPEN'), won = deals.filter((d) => d.status === 'WON'), lost = deals.filter((d) => d.status === 'LOST');
  const stages = await ctx.db.pipelineStage.findMany({ orderBy: { position: 'asc' } });
  const reached = (stageId: string) => deals.filter((d) => d.stageId === stageId || d.stageHistory.some((h) => h.toStageId === stageId)).length;
  const reasons = new Map<string, number>();
  for (const d of lost) reasons.set(d.lossReason ?? 'Unknown', (reasons.get(d.lossReason ?? 'Unknown') ?? 0) + 1);
  const owners = new Map<string, { id: string; name: string; open: number; won: number; lost: number; wonValue: number }>();
  for (const d of deals) if (d.owner) { const o = owners.get(d.owner.id) ?? { ...d.owner, open: 0, won: 0, lost: 0, wonValue: 0 }; if (d.status === 'OPEN') o.open++; else if (d.status === 'WON') { o.won++; o.wonValue += Number(d.finalValue); } else o.lost++; owners.set(d.owner.id, o); }
  return {
    totalValue: sum(open, (d) => Number(d.value)), weightedValue: sum(open, (d) => (Number(d.value) * d.probability) / 100), wonValue: sum(won, (d) => Number(d.finalValue)), lostValue: sum(lost, (d) => Number(d.value)), openCount: open.length, wonCount: won.length, lostCount: lost.length,
    conversionRate: KPI.conversionRate(won.length, won.length + lost.length), averageDealSize: won.length ? Math.round(sum(won, (d) => Number(d.finalValue)) / won.length) : 0, averageClosingDays: won.length ? Math.round(won.reduce((s, d) => s + (d.closedAt!.getTime() - d.createdAt.getTime()) / 86_400_000, 0) / won.length) : 0,
    stageConversion: stages.filter((s) => s.key !== 'DEAL_LOST').map((s) => ({ name: s.name, count: reached(s.id) })), lossReasons: [...reasons].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), executives: [...owners.values()].sort((a, b) => b.wonValue - a.wonValue),
  };
}
/** Tells the owner's team leader, or management, once per quiet spell. */
export async function sweepInactiveDeals(ctx: Ctx) {
  const before = new Date(ctx.now.getTime() - ctx.settings.sales.inactiveDays * 86_400_000);
  const deals = await ctx.db.deal.findMany({ where: { status: 'OPEN', lastActivityAt: { lt: before }, inactiveNotifiedAt: null }, include: { team: true, owner: userLite }, take: 200 });
  const managers = deals.length ? (await ctx.db.user.findMany({ where: { isActive: true, role: { key: 'MANAGEMENT' } }, select: { id: true } })).map((m) => m.id) : [];
  for (const d of deals) await inTx(ctx, async (c) => {
    await notify(c, d.team?.leaderId ? [d.team.leaderId, d.ownerId] : [...managers, d.ownerId], { type: 'DEAL_INACTIVE', title: `No activity for ${ctx.settings.sales.inactiveDays} days: ${d.title}`, body: d.owner ? `Owner: ${d.owner.name}` : undefined, link: `/pipeline?deal=${d.id}`, dedupeKey: `inactive:${d.id}:${d.lastActivityAt.toISOString()}` });
    await c.db.deal.update({ where: { id: d.id }, data: { inactiveNotifiedAt: c.now } });
  });
  return deals.length;
}
