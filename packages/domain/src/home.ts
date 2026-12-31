import { addDays, dateKey, dayRange, KPI, zonedToUtc, type LeadStatus } from '@nexzware/shared';
import { leadScope, need, showPhone, userLite, visibleUsers, type Ctx } from './core';

const OPEN = { in: ['PENDING', 'OVERDUE'] as ('PENDING' | 'OVERDUE')[] };
/** Statuses that count as an interested customer on the dashboard. */
const INTERESTED: LeadStatus[] = ['INTERESTED', 'DEMO_SCHEDULED', 'FEES_DISCUSSION'];
/** Everything the dashboard shows, from live data and limited to what the person may see. */
export async function summary(ctx: Ctx) {
  need(ctx, 'leads.view');
  const today = dateKey(ctx.now, ctx.tz), t = dayRange(today, ctx.tz), v = visibleUsers(ctx);
  const lead = { AND: [leadScope(ctx), { archivedAt: null, mergedIntoId: null }] };
  const fu = { ...(v ? { assignedToId: { in: v } } : {}), lead: { archivedAt: null } };
  const fuInclude = { lead: { select: { id: true, code: true, name: true, phone: true, interestLevel: true, service: { select: { name: true } } } }, assignedTo: userLite };
  const month0 = today.slice(0, 7) + '-01', start = zonedToUtc(monthsBack(month0, 5), '00:00', ctx.tz);
  const [total, newToday, todayCount, pending, overdue, admissions, converted, todayList, upcoming, recent, byCourse, adm, calendar, interested, bySource, perOwner, perOwnerWon, perOwnerDone] = await Promise.all([
    ctx.db.lead.count({ where: lead }),
    ctx.db.lead.count({ where: { AND: [lead, { createdAt: { gte: t.from, lt: t.to } }] } }),
    ctx.db.followUp.count({ where: { ...fu, status: OPEN, dueAt: { gte: t.from, lt: t.to } } }),
    ctx.db.followUp.count({ where: { ...fu, status: 'PENDING' } }),
    // The same rule as the Follow-ups Overdue tab: overdue once the reminder sweep marks it so, after the grace period.
    ctx.db.followUp.count({ where: { ...fu, status: 'OVERDUE' } }),
    ctx.db.admission.count({ where: { lead: leadScope(ctx) } }),
    ctx.db.lead.count({ where: { AND: [lead, { status: 'CONVERTED' }] } }),
    ctx.db.followUp.findMany({ where: { ...fu, status: OPEN, dueAt: { lt: t.to } }, include: fuInclude, orderBy: { dueAt: 'asc' }, take: 25 }),
    ctx.db.followUp.findMany({ where: { ...fu, status: 'PENDING', dueAt: { gte: ctx.now } }, include: fuInclude, orderBy: { dueAt: 'asc' }, take: 8 }),
    ctx.db.lead.findMany({ where: lead, select: { id: true, code: true, name: true, status: true, interestLevel: true, enquiryType: true, customProduct: true, createdAt: true, service: { select: { name: true } }, source: { select: { name: true } }, assignedTo: userLite, createdBy: userLite }, orderBy: { createdAt: 'desc' }, take: 8 }),
    ctx.db.lead.groupBy({ by: ['serviceId', 'customProduct'], where: lead, _count: { _all: true } }),
    ctx.db.admission.findMany({ where: { lead: leadScope(ctx), admissionDate: { gte: start } }, select: { admissionDate: true } }),
    ctx.db.followUp.findMany({ where: { ...fu, status: OPEN, dueAt: { gte: zonedToUtc(month0, '00:00', ctx.tz), lt: zonedToUtc(monthsBack(month0, -1), '00:00', ctx.tz) } }, select: { dueAt: true } }),
    ctx.db.lead.count({ where: { AND: [lead, { status: { in: INTERESTED } }] } }),
    ctx.db.lead.groupBy({ by: ['sourceId'], where: lead, _count: { _all: true } }),
    // Employee performance for this month: enquiries handled, conversions and follow-ups completed.
    ctx.db.lead.groupBy({ by: ['assignedToId'], where: { AND: [lead, { assignedToId: { not: null } }, { createdAt: { gte: zonedToUtc(month0, '00:00', ctx.tz) } }] }, _count: { _all: true } }),
    ctx.db.lead.groupBy({ by: ['assignedToId'], where: { AND: [lead, { assignedToId: { not: null } }, { convertedAt: { gte: zonedToUtc(month0, '00:00', ctx.tz) } }] }, _count: { _all: true } }),
    ctx.db.followUp.groupBy({ by: ['assignedToId'], where: { ...fu, status: 'COMPLETED', completedAt: { gte: zonedToUtc(month0, '00:00', ctx.tz) } }, _count: { _all: true } }),
  ]);
  const [courses, sourceRows] = await Promise.all([
    ctx.db.service.findMany({ where: { id: { in: byCourse.map((b) => b.serviceId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    ctx.db.leadSource.findMany({ where: { id: { in: bySource.map((b) => b.sourceId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
  ]);
  const ownerIds = [...new Set([...perOwner, ...perOwnerWon, ...perOwnerDone].map((r) => r.assignedToId).filter((x): x is string => !!x))];
  const owners = ownerIds.length ? await ctx.db.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) : [];
  const n = (rows: { assignedToId: string | null; _count: { _all: number } }[], id: string) => rows.find((r) => r.assignedToId === id)?._count._all ?? 0;
  // Typed products are counted under their own name, next to catalogue items with the same name.
  const productCounts = new Map<string, number>();
  for (const b of byCourse) { const name = (b.serviceId ? courses.find((c) => c.id === b.serviceId)?.name : b.customProduct?.trim()) || 'No product or service'; productCounts.set(name, (productCounts.get(name) ?? 0) + b._count._all); }
  const sourceCounts = new Map<string, number>();
  for (const b of bySource) { const name = sourceRows.find((s) => s.id === b.sourceId)?.name ?? 'Not recorded'; sourceCounts.set(name, (sourceCounts.get(name) ?? 0) + b._count._all); }
  const months = Array.from({ length: 6 }, (_, i) => monthsBack(month0, 5 - i).slice(0, 7));
  const phone = <T extends { lead: { phone: string } }>(f: T) => ({ ...f, lead: { ...f.lead, phone: showPhone(ctx, f.lead.phone) } });
  return {
    cards: { total, newToday, todayFollowUps: todayCount, pending, overdue, admissions, interested },
    conversion: { converted, total, rate: KPI.conversionRate(converted, total) },
    today: todayList.map(phone), upcoming: upcoming.map(phone), recent,
    byCourse: [...productCounts].map(([course, count]) => ({ course, count })).sort((a, b) => b.count - a.count),
    bySource: [...sourceCounts].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    team: owners.map((u) => { const enquiries = n(perOwner, u.id), won = n(perOwnerWon, u.id); return { id: u.id, name: u.name, enquiries, conversions: won, followUpsDone: n(perOwnerDone, u.id), rate: KPI.conversionRate(won, enquiries) }; })
      .sort((a, b) => b.conversions - a.conversions || b.enquiries - a.enquiries).slice(0, 10),
    monthlyAdmissions: months.map((m) => ({ month: m, count: adm.filter((a) => dateKey(a.admissionDate, ctx.tz).startsWith(m)).length })),
    calendarDays: [...new Set(calendar.map((f) => dateKey(f.dueAt, ctx.tz)))],
    today_: today, tomorrow: addDays(today, 1),
  };
}
/** First day of the month n months before (negative: after) the given first-of-month day. */
function monthsBack(first: string, n: number) {
  const y = +first.slice(0, 4), m = +first.slice(5, 7) - 1 - n, d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
