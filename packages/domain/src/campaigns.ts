import type { CampaignStatus, Prisma } from '@nexzware/database';
import { addDays, KPI, zonedToUtc } from '@nexzware/shared';
import type { campaignInput, campaignLeadsInput } from '@nexzware/validation';
import type { z } from 'zod';
import { assertRefs, audit, conflict, inTx, leadScope, need, notFound, page, paging, requireUser, userLite, visibleUsers, type Ctx } from './core';
import { assignOne, isSuppressed } from './leads';

const scope = (ctx: Ctx): Prisma.CampaignWhereInput => { const v = visibleUsers(ctx); return v ? { OR: [{ createdById: ctx.user.id }, { members: { some: { userId: { in: v } } } }, { teamId: { in: [...ctx.user.ledTeamIds, ...(ctx.user.teamId ? [ctx.user.teamId] : [])] } }] } : {}; };
const include = { service: userLite, team: userLite, createdBy: userLite, members: { include: { user: userLite } } } satisfies Prisma.CampaignInclude;

async function stats(ctx: Ctx, id: string) {
  const [byStatus, calls, connected, interested, converted] = await Promise.all([
    ctx.db.campaignLead.groupBy({ by: ['status'], where: { campaignId: id }, _count: { _all: true } }), ctx.db.callLog.count({ where: { campaignId: id, direction: 'OUTBOUND' } }), ctx.db.callLog.count({ where: { campaignId: id, direction: 'OUTBOUND', connectedAt: { not: null } } }),
    ctx.db.callLog.count({ where: { campaignId: id, outcome: 'INTERESTED' } }), ctx.db.lead.count({ where: { campaignId: id, status: 'CONVERTED' } }),
  ]);
  const total = byStatus.reduce((s, r) => s + r._count._all, 0), pending = byStatus.find((r) => r.status === 'PENDING')?._count._all ?? 0;
  return { leads: total, worked: total - pending, progress: KPI.targetAchievement(total - pending, total), calls, connected, connectionRate: KPI.connectionRate(connected, calls), interested, converted };
}
export async function list(ctx: Ctx, q: { page: number; pageSize: number; search?: string; status?: string }) {
  need(ctx, 'campaigns.view');
  const where: Prisma.CampaignWhereInput = { AND: [scope(ctx), q.status ? { status: q.status as CampaignStatus } : {}, q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}] };
  const [items, total] = await Promise.all([ctx.db.campaign.findMany({ where, include, orderBy: { startDate: 'desc' }, ...paging(q) }), ctx.db.campaign.count({ where })]);
  return page(await Promise.all(items.map(async (c) => ({ ...c, stats: await stats(ctx, c.id) }))), total, q);
}
export async function get(ctx: Ctx, id: string) {
  need(ctx, 'campaigns.view');
  const c = await ctx.db.campaign.findFirst({ where: { AND: [{ id }, scope(ctx)] }, include });
  if (!c) throw notFound('Campaign');
  return { ...c, stats: await stats(ctx, id) };
}
export async function save(ctx: Ctx, input: z.output<typeof campaignInput>, id?: string) {
  need(ctx, 'campaigns.manage');
  await assertRefs(ctx, input);
  for (const u of input.memberIds) await requireUser(ctx, u);
  if (id) await get(ctx, id);
  const { memberIds, startDate, endDate, ...rest } = input;
  return inTx(ctx, async (c) => {
    const data = { ...rest, startDate: zonedToUtc(startDate, '00:00', c.tz), endDate: endDate ? zonedToUtc(addDays(endDate, 1), '00:00', c.tz) : null };
    const cp = id ? await c.db.campaign.update({ where: { id }, data }) : await c.db.campaign.create({ data: { ...data, organizationId: c.orgId, createdById: c.user.id } });
    await c.db.campaignMember.deleteMany({ where: { campaignId: cp.id } });
    if (memberIds.length) await c.db.campaignMember.createMany({ data: memberIds.map((userId) => ({ organizationId: c.orgId, campaignId: cp.id, userId })) });
    await audit(c, id ? 'campaign.updated' : 'campaign.created', 'Campaign', cp.id, undefined, input);
    return cp;
  });
}
const NEXT: Record<CampaignStatus, CampaignStatus[]> = { DRAFT: ['SCHEDULED', 'ACTIVE', 'CANCELLED'], SCHEDULED: ['ACTIVE', 'DRAFT', 'CANCELLED'], ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'], PAUSED: ['ACTIVE', 'COMPLETED', 'CANCELLED'], COMPLETED: [], CANCELLED: [] };
export async function setStatus(ctx: Ctx, id: string, status: CampaignStatus) {
  need(ctx, 'campaigns.manage');
  const c = await get(ctx, id);
  if (!NEXT[c.status].includes(status)) throw conflict(`A ${c.status.toLowerCase()} campaign cannot become ${status.toLowerCase()}.`);
  if (status === 'ACTIVE' && !c.stats.leads) throw conflict('Add enquiries before you start the campaign.');
  await ctx.db.campaign.update({ where: { id }, data: { status } });
  await audit(ctx, 'campaign.status', 'Campaign', id, { status: c.status }, { status });
  return { status };
}
/** Adds eligible leads and shares them out among the members. Suppressed, invalid and already-enrolled leads are skipped and counted. */
export async function addLeads(ctx: Ctx, id: string, input: z.output<typeof campaignLeadsInput>) {
  need(ctx, 'campaigns.manage');
  const cp = await get(ctx, id);
  if (cp.status === 'COMPLETED' || cp.status === 'CANCELLED') throw conflict('This campaign is closed.');
  return inTx(ctx, async (c) => {
    const leads = await c.db.lead.findMany({
      where: { AND: [leadScope(c), { archivedAt: null, mergedIntoId: null, status: { in: ['NEW', 'CONTACTED', 'INTERESTED'] } }, input.leadIds ? { id: { in: input.leadIds } } : { campaignId: null, ...(input.serviceId ? { serviceId: input.serviceId } : {}), ...(input.sourceId ? { sourceId: input.sourceId } : {}), ...(input.city ? { city: { equals: input.city, mode: 'insensitive' } } : {}) }] }, take: input.leadIds ? undefined : input.limit, orderBy: { score: 'desc' },
    });
    const res = { added: 0, suppressed: 0, invalid: 0, busy: 0 };
    let i = 0;
    for (const l of leads) {
      if (l.phoneInvalid) { res.invalid++; continue; }
      if (l.doNotCall || (await isSuppressed(c, l.phone))) { res.suppressed++; continue; }
      if (l.campaignId) { res.busy++; continue; }
      await c.db.campaignLead.create({ data: { organizationId: c.orgId, campaignId: id, leadId: l.id } });
      const updated = await c.db.lead.update({ where: { id: l.id }, data: { campaignId: id } });
      if (cp.members.length && !l.assignedToId) await assignOne(c, updated, cp.members[i++ % cp.members.length].userId, 'CAMPAIGN', cp.name, true);
      res.added++;
    }
    await audit(c, 'campaign.leads_added', 'Campaign', id, undefined, res);
    return res;
  });
}
/** Starts scheduled campaigns and completes finished ones. */
export async function sweepCampaigns(ctx: Ctx) {
  await ctx.db.campaign.updateMany({ where: { status: 'SCHEDULED', startDate: { lte: ctx.now } }, data: { status: 'ACTIVE' } });
  await ctx.db.campaign.updateMany({ where: { status: { in: ['ACTIVE', 'PAUSED'] }, endDate: { lte: ctx.now } }, data: { status: 'COMPLETED' } });
}
