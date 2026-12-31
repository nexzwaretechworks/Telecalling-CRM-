import type { Prisma } from '@nexzware/database';
import type { criteriaInput, reviewInput } from '@nexzware/validation';
import type { z } from 'zod';
import { audit, conflict, inTx, invalid, need, notFound, notify, page, paging, userFilter, userLite, type Ctx } from './core';

export const criteria = (ctx: Ctx) => ctx.db.qualityCriterion.findMany({ where: { isActive: true }, orderBy: { position: 'asc' } });
export async function saveCriteria(ctx: Ctx, input: z.output<typeof criteriaInput>) {
  need(ctx, 'quality.configure');
  return inTx(ctx, async (c) => {
    // Old criteria are retired, not deleted: past reviews keep the names and points they were scored with.
    await c.db.qualityCriterion.updateMany({ where: { isActive: true }, data: { isActive: false } });
    for (const [position, x] of input.criteria.entries()) {
      const old = x.id ? await c.db.qualityCriterion.findFirst({ where: { id: x.id } }) : null, data = { name: x.name, maxPoints: x.maxPoints, position, isActive: true };
      if (old) await c.db.qualityCriterion.update({ where: { id: old.id }, data }); else await c.db.qualityCriterion.create({ data: { ...data, organizationId: c.orgId } });
    }
    await audit(c, 'quality.criteria_updated', 'QualityCriterion', null, undefined, input.criteria);
    return criteria(c);
  });
}
const include = { employee: userLite, reviewer: userLite, call: { select: { id: true, startedAt: true, talkSeconds: true, outcome: true, isSimulated: true, lead: { select: { id: true, name: true } } } } } satisfies Prisma.QualityReviewInclude;
export async function reviews(ctx: Ctx, q: { page: number; pageSize: number; userId?: string; teamId?: string }) {
  need(ctx, 'quality.view');
  const users = await userFilter(ctx, q), where: Prisma.QualityReviewWhereInput = users ? { employeeId: { in: users } } : {};
  const [items, total, avg] = await Promise.all([ctx.db.qualityReview.findMany({ where, include, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.qualityReview.count({ where }), ctx.db.qualityReview.aggregate({ where, _avg: { total: true } })]);
  return { ...page(items, total, q), average: Math.round((avg._avg.total ?? 0) * 10) / 10 };
}
export async function review(ctx: Ctx, input: z.output<typeof reviewInput>) {
  need(ctx, 'quality.review');
  return inTx(ctx, async (c) => {
    const call = await c.db.callLog.findFirst({ where: { id: input.callId, connectedAt: { not: null } }, include: { review: true, lead: true } });
    if (!call?.userId) throw notFound('Connected call');
    if (call.review) throw conflict('This call is already reviewed.');
    if (call.userId === c.user.id) throw conflict('You cannot review your own call.');
    const list = await criteria(c);
    const scores = list.map((k) => {
      const s = input.scores.find((x) => x.criterionId === k.id);
      if (!s) throw invalid(`Score "${k.name}".`, 'scores');
      if (s.points > k.maxPoints) throw invalid(`"${k.name}" has at most ${k.maxPoints} points.`, 'scores');
      return { name: k.name, points: s.points, max: k.maxPoints };
    });
    const r = await c.db.qualityReview.create({ data: { organizationId: c.orgId, callId: call.id, employeeId: call.userId, reviewerId: c.user.id!, scores, total: scores.reduce((t, s) => t + s.points, 0), maxTotal: scores.reduce((t, s) => t + s.max, 0), comments: input.comments, improvements: input.improvements, coaching: input.coaching } });
    await notify(c, [call.userId], { type: 'QUALITY_REVIEW', title: `Quality score ${r.total}/${r.maxTotal}`, body: `Call with ${call.lead?.name ?? 'customer'}`, link: '/quality' });
    await audit(c, 'quality.reviewed', 'QualityReview', r.id, undefined, { total: r.total });
    return r;
  });
}
export async function acknowledge(ctx: Ctx, id: string) {
  const { count } = await ctx.db.qualityReview.updateMany({ where: { id, employeeId: ctx.user.id!, acknowledgedAt: null }, data: { acknowledgedAt: ctx.now } });
  if (!count) throw notFound('Review awaiting your acknowledgement');
}
