import { createHash } from 'node:crypto';
import { readFile, stat, statfs } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { addDays, dateKey, formatINR, inCallingWindow, moduleOn, modulesOff, resolveRange, timeKey, weekday, zonedToUtc, type ModuleKey, type RoleKey } from '@nexzware/shared';
import { analyticsQuery, type AlertSettings } from '@nexzware/validation';
import { employeeStats } from './analytics';
import { audit, DomainError, need, notify, systemCtx, type Ctx, type Deps } from './core';

/**
 * Automated alerts. The worker runs `runAlerts` every minute.
 * - Every alert is claimed in alert_logs first (unique per organization, kind and key), so it goes out once even with several workers.
 * - Team leaders get alerts for their own teams. Super Admin and Management get organization-wide alerts.
 * - Many alerts of one kind for one person become a single summary, and each person gets at most `maxPerHour` alerts an hour.
 * - Inactivity clocks count only working time: the calling window and days, minus holidays, leave, breaks and meetings.
 */
export const ALERT_KINDS = ['missedFollowUp', 'unassignedLead', 'highPriorityNoResponse', 'dailyReport', 'weeklyReport', 'monthlyTarget', 'callback', 'failedCalls', 'quotationFollowUp', 'paymentOverdue', 'storage', 'backup', 'integrations'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
const MODULE_OF: Partial<Record<AlertKind, ModuleKey>> = { quotationFollowUp: 'quotations', paymentOverdue: 'payments' };
const ADMIN_ROLES: RoleKey[] = ['SUPER_ADMIN', 'MANAGEMENT'];
const AWAY = new Set(['ON_BREAK', 'IN_MEETING']);
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

interface Person { id: string; name: string; role: RoleKey; teamId: string | null; status: string; onLeave: boolean }
interface Org { ctx: Ctx; a: AlertSettings; today: string; people: Map<string, Person>; leaderOf: Map<string, string>; admins: string[]; superAdmins: string[] }
interface Item { key: string; title: string; body: string; link: string; to: (string | null | undefined)[]; data?: Record<string, unknown> }
interface Summary { title: (n: number) => string; link: string }

// ---- working time ---------------------------------------------------------
const windowOf = (c: Ctx) => ({ start: c.settings.calling.windowStart, end: c.settings.calling.windowEnd, days: c.settings.calling.days });
export function isWorkingNow(c: Ctx, a: AlertSettings, at = c.now) {
  if (!a.businessHoursOnly) return true;
  return !a.holidays.includes(dateKey(at, c.tz)) && inCallingWindow(at, windowOf(c), c.tz);
}
/** Minutes of working time between two instants: inside the calling window, on calling days, not on holidays. */
export function workingMinutes(c: Ctx, a: AlertSettings, from: Date, to: Date) {
  if (to <= from) return 0;
  if (!a.businessHoursOnly) return (to.getTime() - from.getTime()) / MIN;
  const w = windowOf(c); let total = 0;
  for (let d = dateKey(from, c.tz), n = 0; d <= dateKey(to, c.tz) && n < 62; d = addDays(d, 1), n++) {
    if (!w.days.includes(weekday(d)) || a.holidays.includes(d)) continue;
    const s = Math.max(from.getTime(), zonedToUtc(d, w.start, c.tz).getTime()), e = Math.min(to.getTime(), zonedToUtc(d, w.end, c.tz).getTime());
    if (e > s) total += (e - s) / MIN;
  }
  return total;
}
/** Minutes of approved breaks and meetings of one person inside [from, to). */
async function awayMinutes(c: Ctx, userId: string, from: Date, to: Date) {
  const overlap = (s: Date, e: Date | null) => Math.max(0, Math.min(to.getTime(), (e ?? to).getTime()) - Math.max(from.getTime(), s.getTime())) / MIN;
  const [breaks, meetings] = await Promise.all([
    c.db.break.findMany({ where: { attendance: { userId }, startAt: { lt: to }, OR: [{ endAt: null }, { endAt: { gt: from } }] }, select: { startAt: true, endAt: true } }),
    c.db.meeting.findMany({ where: { ownerId: userId, status: { not: 'CANCELLED' }, startAt: { lt: to }, endAt: { gt: from } }, select: { startAt: true, endAt: true } }),
  ]);
  return [...breaks, ...meetings].reduce((t, x) => t + overlap(x.startAt, x.endAt), 0);
}

// ---- recipients and delivery ----------------------------------------------
async function load(deps: Deps, orgId: string): Promise<Org> {
  const ctx = await systemCtx(deps, orgId), today = dateKey(ctx.now, ctx.tz), day = new Date(`${today}T00:00:00Z`);
  const [users, teams, leaves] = await Promise.all([
    ctx.db.user.findMany({ where: { isActive: true }, select: { id: true, name: true, role: { select: { key: true } }, teamMember: { select: { teamId: true } }, employee: { select: { status: true } } } }),
    ctx.db.team.findMany({ select: { id: true, leaderId: true } }),
    ctx.db.leave.findMany({ where: { startDate: { lte: day }, endDate: { gte: day } }, select: { userId: true } }),
  ]);
  const away = new Set(leaves.map((l) => l.userId)), people = new Map<string, Person>();
  for (const u of users) people.set(u.id, { id: u.id, name: u.name, role: u.role.key as RoleKey, teamId: u.teamMember?.teamId ?? null, status: u.employee?.status ?? 'OFFLINE', onLeave: away.has(u.id) });
  const list = [...people.values()];
  return {
    ctx, a: ctx.settings.alerts, today, people, leaderOf: new Map(teams.filter((t) => t.leaderId).map((t) => [t.id, t.leaderId!])),
    admins: list.filter((p) => ADMIN_ROLES.includes(p.role) && !p.onLeave).map((p) => p.id), superAdmins: list.filter((p) => p.role === 'SUPER_ADMIN').map((p) => p.id),
  };
}
const leaderFor = (o: Org, teamId: string | null | undefined, userId?: string | null) => o.leaderOf.get(teamId ?? '') ?? o.leaderOf.get(o.people.get(userId ?? '')?.teamId ?? '');
const fmt = (c: Ctx, d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: c.tz, hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(d);

/** Claims new items in alert_logs, then notifies each recipient once, grouping and throttling as needed. Returns how many items were new. */
async function deliver(o: Org, kind: AlertKind, items: Item[], summary?: Summary) {
  if (!items.length) return 0;
  const c = o.ctx, mod = MODULE_OF[kind];
  const fresh = new Set((await c.db.alertLog.createManyAndReturn({
    data: items.map((i) => ({ organizationId: c.orgId, kind, key: i.key, recipients: new Set(i.to.filter(Boolean)).size, data: { title: i.title, link: i.link }, createdAt: c.now })), skipDuplicates: true, select: { key: true },
  })).map((r) => r.key));
  const byUser = new Map<string, Item[]>();
  for (const i of items) {
    if (!fresh.has(i.key)) continue;
    for (const id of new Set(i.to.filter((x): x is string => Boolean(x)))) {
      const p = o.people.get(id);
      if (!p || (mod && modulesOff(c.settings.modules, p.role).includes(mod))) continue; // only people who can open the record
      byUser.set(id, [...(byUser.get(id) ?? []), i]);
    }
  }
  const since = new Date(c.now.getTime() - HOUR), type = `ALERT_${kind.replace(/[A-Z]/g, (x) => `_${x}`).toUpperCase()}`;
  for (const [userId, list] of byUser) {
    const sent = await c.db.notification.count({ where: { userId, type: { startsWith: 'ALERT_' }, createdAt: { gte: since } } });
    if (sent >= o.a.maxPerHour) {
      const hour = Math.floor(c.now.getTime() / HOUR);
      await notify(c, [userId], { type: 'ALERT_HELD', title: 'More alerts are waiting', body: `You reached ${o.a.maxPerHour} alerts this hour. The rest are in the alert history.`, link: '/settings?tab=alerts', dedupeKey: `alert-held:${hour}` });
      continue;
    }
    if (summary && list.length > 3) {
      const hash = createHash('sha1').update(list.map((i) => i.key).sort().join('|')).digest('hex').slice(0, 16);
      await notify(c, [userId], { type, title: summary.title(list.length), body: list.slice(0, 3).map((i) => i.title).join(' · ') + (list.length > 3 ? ` and ${list.length - 3} more` : ''), link: summary.link, data: { kind, count: list.length }, dedupeKey: `alert:${kind}:sum:${hash}` });
    } else for (const i of list) await notify(c, [userId], { type, title: i.title, body: i.body, link: i.link, data: { kind, ...i.data }, dedupeKey: `alert:${kind}:${i.key}` });
  }
  return fresh.size;
}
/** For once-a-period alerts: true only for the first caller. */
const claimOnce = async (o: Org, kind: AlertKind, key: string) => (await o.ctx.db.alertLog.createMany({ data: [{ organizationId: o.ctx.orgId, kind, key, createdAt: o.ctx.now }], skipDuplicates: true })).count === 1;

// ---- the checks -----------------------------------------------------------
async function unassignedLeads(o: Org) {
  const { ctx: c, a } = o, m = a.unassignedLead.minutes;
  const leads = await c.db.lead.findMany({ where: { assignedToId: null, archivedAt: null, mergedIntoId: null, status: 'NEW', createdAt: { lte: new Date(c.now.getTime() - m * MIN), gte: new Date(c.now.getTime() - 14 * DAY) } }, select: { id: true, code: true, name: true, company: true, teamId: true, createdAt: true }, orderBy: { createdAt: 'asc' }, take: 300 });
  const items = leads.filter((l) => workingMinutes(c, a, l.createdAt, c.now) >= m).map((l) => ({
    key: l.id, title: `Unassigned for ${m}+ min: ${l.name}`, body: `${l.code}${l.company ? ` · ${l.company}` : ''} · came in ${fmt(c, l.createdAt)}. Assign it so that someone calls.`, link: `/leads/${l.id}`, to: [...o.admins, o.leaderOf.get(l.teamId ?? '')], data: { leadId: l.id },
  }));
  return deliver(o, 'unassignedLead', items, { title: (n) => `${n} new enquiries are still unassigned`, link: '/leads?assignedToId=none&status=NEW' });
}
async function highPriorityNoResponse(o: Org) {
  const { ctx: c, a } = o, m = a.highPriorityNoResponse.minutes;
  const leads = await c.db.lead.findMany({
    where: { priority: 'HIGH', status: 'NEW', assignedToId: { not: null }, lastContactedAt: null, callAttempts: 0, archivedAt: null, mergedIntoId: null, createdAt: { gte: new Date(c.now.getTime() - 7 * DAY), lte: new Date(c.now.getTime() - m * MIN) } },
    select: { id: true, code: true, name: true, teamId: true, assignedToId: true, createdAt: true, assignments: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } }, take: 300,
  });
  const items: Item[] = [];
  for (const l of leads) {
    const p = o.people.get(l.assignedToId!), start = l.assignments[0]?.createdAt ?? l.createdAt;
    if (!p || AWAY.has(p.status)) continue; // on an approved break or in a meeting right now: the clock is paused
    const idle = workingMinutes(c, a, start, c.now) - (p.onLeave ? 0 : await awayMinutes(c, p.id, start, c.now));
    if (idle < m) continue;
    items.push({
      key: `${l.id}:${start.toISOString()}`, title: `No response to high-priority enquiry: ${l.name}`, body: `${l.code} · assigned to ${p.name}${p.onLeave ? ' (on leave)' : ''} ${Math.round(idle)} working minutes ago, no call yet.`, link: `/leads/${l.id}`,
      to: [p.onLeave ? null : p.id, leaderFor(o, l.teamId, p.id), ...o.admins], data: { leadId: l.id },
    });
  }
  return deliver(o, 'highPriorityNoResponse', items, { title: (n) => `${n} high-priority enquiries have no response`, link: '/leads?priority=HIGH&status=NEW' });
}
async function callbacks(o: Org) {
  const { ctx: c, a } = o, ahead = a.callback.minutesBefore, pre = c.settings.followUp.reminderMinutes;
  const due = await c.db.followUp.findMany({ where: { status: 'PENDING', type: 'CALL', dueAt: { gt: c.now, lte: new Date(c.now.getTime() + ahead * MIN) } }, include: { lead: { select: { name: true, company: true } } }, take: 500 });
  const items: Item[] = [];
  for (const f of due) {
    const p = o.people.get(f.assignedToId);
    if (f.remind && Math.abs(pre - ahead) <= 2 && !p?.onLeave) continue; // the normal reminder already covers it
    items.push({
      key: `${f.id}:${f.version}`, title: `Callback at ${fmt(c, f.dueAt)}: ${f.lead.name}`, body: `${f.lead.company ? `${f.lead.company} · ` : ''}${f.notes ?? 'Customer callback'}${p?.onLeave ? ` · ${p.name} is on leave, please reassign` : ''}`, link: `/follow-ups?id=${f.id}`,
      to: [p?.onLeave ? null : f.assignedToId, p?.onLeave ? leaderFor(o, f.teamId, f.assignedToId) : null], data: { followUpId: f.id, leadId: f.leadId },
    });
  }
  return deliver(o, 'callback', items, { title: (n) => `${n} customer callbacks are due soon`, link: '/follow-ups?range=today' });
}
async function failedCalls(o: Org) {
  const { ctx: c, a } = o, n = a.failedCalls.attempts;
  // Unanswered calls since the last connected call to the same lead, in the last 30 days.
  const rows = await c.db.$queryRaw<{ lead_id: string; fails: number; last_ok: Date | null }[]>`
    SELECT c.lead_id, count(*)::int AS fails, s.last_ok FROM call_logs c
    LEFT JOIN LATERAL (SELECT max(o.started_at) AS last_ok FROM call_logs o WHERE o.lead_id = c.lead_id AND o.connected_at IS NOT NULL) s ON true
    WHERE c.organization_id = ${c.orgId}::uuid AND c.lead_id IS NOT NULL AND c.connected_at IS NULL AND c.state IN ('ENDED', 'FAILED') AND c.started_at > now() - interval '30 days' AND (s.last_ok IS NULL OR c.started_at > s.last_ok)
    GROUP BY c.lead_id, s.last_ok HAVING count(*) >= ${n} LIMIT 300`;
  if (!rows.length) return 0;
  const leads = new Map((await c.db.lead.findMany({ where: { id: { in: rows.map((r) => r.lead_id) }, archivedAt: null, status: { notIn: ['CONVERTED', 'NOT_INTERESTED', 'CLOSED'] } }, select: { id: true, name: true, code: true, teamId: true, assignedToId: true } })).map((l) => [l.id, l]));
  const items = rows.flatMap((r) => {
    const l = leads.get(r.lead_id);
    if (!l) return [];
    return [{ key: `${l.id}:${r.last_ok?.toISOString() ?? 'never'}`, title: `${r.fails} unanswered calls: ${l.name}`, body: `${l.code} · try another time, WhatsApp, or check the number.`, link: `/leads/${l.id}`, to: [l.assignedToId, leaderFor(o, l.teamId, l.assignedToId), ...o.admins], data: { leadId: l.id, fails: r.fails } }];
  });
  return deliver(o, 'failedCalls', items, { title: (k) => `${k} enquiries have repeated unanswered calls`, link: '/calls?outcome=NO_ANSWER' });
}
async function quotationFollowUps(o: Org) {
  const { ctx: c, a } = o, days = a.quotationFollowUp.days;
  const qs = await c.db.quotation.findMany({ where: { status: 'SENT', sentAt: { lte: new Date(c.now.getTime() - days * DAY) } }, include: { lead: { select: { name: true, teamId: true } }, deal: { select: { ownerId: true, teamId: true } } }, take: 300 });
  const items = qs.flatMap((q) => {
    const round = Math.floor((c.now.getTime() - q.sentAt!.getTime()) / (days * DAY)); // again every `days`, at most three times
    if (round > 3) return [];
    const owner = q.deal?.ownerId ?? q.createdById;
    return [{ key: `${q.id}:${round}`, title: `Follow up on quotation ${q.number}`, body: `${q.lead.name} · ${formatINR(q.total)} · sent ${fmt(c, q.sentAt!)}, no answer yet.`, link: `/quotations?id=${q.id}`, to: [owner, q.createdById, leaderFor(o, q.deal?.teamId ?? q.lead.teamId, owner), ...o.admins], data: { quotationId: q.id } }];
  });
  return deliver(o, 'quotationFollowUp', items, { title: (n) => `${n} quotations are waiting for an answer`, link: '/quotations?status=SENT' });
}
async function paymentsOverdue(o: Org) {
  const { ctx: c, a } = o;
  const inv = await c.db.invoice.findMany({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueAt: { lte: new Date(c.now.getTime() - a.paymentOverdue.graceDays * DAY) } }, include: { customer: { select: { name: true } }, deal: { select: { ownerId: true, teamId: true } } }, take: 300 });
  const items = inv.map((i) => {
    const week = Math.floor((c.now.getTime() - i.dueAt!.getTime()) / (7 * DAY)); // weekly until paid
    return { key: `${i.id}:${week}`, title: `Payment overdue: ${i.number}`, body: `${i.customer.name} · ${formatINR(Number(i.total) - Number(i.paid))} due since ${fmt(c, i.dueAt!)}`, link: `/payments?id=${i.id}`, to: [i.deal?.ownerId, leaderFor(o, i.deal?.teamId, i.deal?.ownerId), ...o.admins], data: { invoiceId: i.id } };
  });
  return deliver(o, 'paymentOverdue', items, { title: (n) => `${n} invoices are overdue`, link: '/payments?status=ISSUED' });
}

type Stat = Awaited<ReturnType<typeof employeeStats>>[number];
function digest(rows: Stat[]) {
  const t = rows.reduce((s, r) => ({ calls: s.calls + r.calls, connected: s.connected + r.connected, talk: s.talk + r.talk, done: s.done + r.done, due: s.due + r.due, converted: s.converted + r.converted, revenue: s.revenue + r.revenue }), { calls: 0, connected: 0, talk: 0, done: 0, due: 0, converted: 0, revenue: 0 });
  const ranked = [...rows].filter((r) => r.calls > 0 || r.due > 0).sort((x, y) => y.converted - x.converted || y.connected - x.connected || y.calls - x.calls);
  const top = ranked.slice(0, 3).map((r) => `${r.name} (${r.calls} calls, ${r.converted} won)`).join(', ');
  const idle = rows.filter((r) => r.calls === 0).map((r) => r.name);
  return `${t.calls} calls, ${t.connected} connected, ${Math.round(t.talk / 60)} min talk · follow-ups ${t.done}/${t.due} done · ${t.converted} converted, ${formatINR(t.revenue)}.${top ? ` Top: ${top}.` : ''}${idle.length ? ` No calls: ${idle.slice(0, 5).join(', ')}${idle.length > 5 ? ` +${idle.length - 5}` : ''}.` : ''}`;
}
async function performanceReport(o: Org, kind: 'dailyReport' | 'weeklyReport') {
  const { ctx: c, a } = o, s = a[kind], now = timeKey(c.now, c.tz);
  if (now < s.time || a.holidays.includes(o.today)) return 0;
  if (kind === 'weeklyReport' ? weekday(o.today) !== a.weeklyReport.day : !c.settings.calling.days.includes(weekday(o.today))) return 0;
  if (!(await claimOnce(o, kind, o.today))) return 0;
  const range = kind === 'dailyReport' ? 'today' : 'week', name = kind === 'dailyReport' ? 'Daily' : 'Weekly';
  const rows = await employeeStats(c, analyticsQuery.parse({}), resolveRange(range, c.now, c.tz)).catch(async (e: unknown) => { await c.db.alertLog.deleteMany({ where: { kind, key: o.today } }); throw e; }); // retried next minute
  const link = `/reports?report=employee-productivity&range=${range}`;
  for (const [teamId, leaderId] of o.leaderOf) {
    const team = rows.filter((r) => r.teamId === teamId);
    if (team.length) await notify(c, [leaderId], { type: `ALERT_${kind === 'dailyReport' ? 'DAILY' : 'WEEKLY'}_REPORT`, title: `${name} team report · ${team[0]!.team}`, body: digest(team), link, dedupeKey: `alert:${kind}:${o.today}:${teamId}` });
  }
  await notify(c, o.admins, { type: `ALERT_${kind === 'dailyReport' ? 'DAILY' : 'WEEKLY'}_REPORT`, title: `${name} performance report`, body: digest(rows), link, dedupeKey: `alert:${kind}:${o.today}` });
  return 1;
}
async function monthlyTargets(o: Org) {
  const { ctx: c, a } = o, month = o.today.slice(0, 7), dayOfMonth = +o.today.slice(8, 10);
  const targets = await c.db.employeeTarget.findMany({ where: { period: 'MONTHLY', OR: [{ revenue: { gt: 0 } }, { conversions: { gt: 0 } }] }, select: { userId: true, revenue: true, conversions: true } });
  if (!targets.length) return 0;
  const stats = new Map((await employeeStats(c, analyticsQuery.parse({}), resolveRange('month', c.now, c.tz))).map((r) => [r.id, r]));
  const items: Item[] = [], levels = [...a.monthlyTarget.levels].sort((x, y) => y - x);
  for (const t of targets) {
    const p = o.people.get(t.userId), s = stats.get(t.userId);
    if (!p || !s) continue;
    const byRevenue = Number(t.revenue) > 0, pct = Math.floor(byRevenue ? (s.revenue / Number(t.revenue)) * 100 : (s.converted / t.conversions) * 100);
    const what = byRevenue ? `${formatINR(s.revenue)} of ${formatINR(t.revenue)}` : `${s.converted} of ${t.conversions} conversions`, hit = levels.find((l) => pct >= l);
    const to = [p.id, leaderFor(o, p.teamId, p.id), ...o.admins];
    if (hit) items.push({ key: `${t.userId}:${month}:${hit}`, title: hit >= 100 ? `Target achieved: ${p.name} 🎯` : `${p.name} reached ${hit}% of the monthly target`, body: `${what} this month (${pct}%).`, link: '/reports?report=employee-productivity&range=month', to, data: { userId: p.id, pct } });
    else if (dayOfMonth >= 25 && pct < Math.min(...levels)) items.push({ key: `${t.userId}:${month}:behind`, title: `${p.name} is behind the monthly target`, body: `${what} with ${dayOfMonth} days of the month gone (${pct}%).`, link: '/reports?report=employee-productivity&range=month', to, data: { userId: p.id, pct } });
  }
  return deliver(o, 'monthlyTarget', items, { title: (n) => `${n} monthly target updates`, link: '/reports?report=employee-productivity&range=month' });
}
async function integrationFailures(o: Org) {
  const { ctx: c, a } = o, w = a.integrations.windowMinutes, since = new Date(c.now.getTime() - w * MIN), bucket = Math.floor(c.now.getTime() / (w * MIN));
  const [messages, webhooks, callsFailed, push] = await Promise.all([
    c.db.communicationLog.count({ where: { status: 'FAILED', updatedAt: { gte: since } } }),
    c.db.webhookEvent.count({ where: { status: 'FAILED', updatedAt: { gte: since } } }),
    c.db.callLog.count({ where: { state: 'FAILED', isSimulated: false, failureReason: { not: null }, startedAt: { gte: since } } }),
    c.db.pushSubscription.count({ where: { lastFailureAt: { gte: since } } }),
  ]);
  const sources: [string, string, number, string][] = [['messages', 'WhatsApp / Telegram delivery', messages, '/communication?status=FAILED'], ['webhooks', 'Incoming webhooks', webhooks, '/settings?tab=integrations'], ['telephony', 'Telephony provider', callsFailed, '/calls'], ['push', 'Web push', push, '/settings?tab=integrations']];
  const items = sources.filter((s) => s[2] >= a.integrations.failures).map(([k, label, n, link]) => ({ key: `${k}:${bucket}`, title: `Integration problem: ${label}`, body: `${n} failures in the last ${w} minutes. Check the provider settings and status.`, link, to: o.superAdmins, data: { source: k, count: n } }));
  return deliver(o, 'integrations', items);
}

// ---- server health (shared by all organizations) --------------------------
export async function diskUsage(deps: Deps) {
  // The disk that holds uploads and recordings. Before the first upload the folder may not exist yet, so measure its nearest parent.
  let dir = resolve(deps.env.STORAGE_LOCAL_PATH);
  while (!(await stat(dir).then(() => true, () => false)) && dirname(dir) !== dir) dir = dirname(dir);
  try { const s = await statfs(dir); const total = s.blocks * s.bsize, free = s.bavail * s.bsize; return { path: dir, totalBytes: total, freeBytes: free, usedPct: total ? Math.round(((total - free) / total) * 1000) / 10 : 0 }; }
  catch (e) { return { path: dir, totalBytes: 0, freeBytes: 0, usedPct: 0, error: (e as Error).message }; }
}
export const backupStatusFile = (deps: Deps) => join(resolve(deps.env.STORAGE_LOCAL_PATH), '.system', 'backup-status.json');
export async function backupStatus(deps: Deps): Promise<{ status: 'ok' | 'failed' | 'unknown'; at: string | null; message: string | null; ageHours: number | null }> {
  try {
    const j = JSON.parse(await readFile(backupStatusFile(deps), 'utf8')) as { status?: string; at?: string; message?: string };
    const at = j.at && !Number.isNaN(Date.parse(j.at)) ? j.at : null;
    return { status: j.status === 'ok' ? 'ok' : 'failed', at, message: j.message ?? null, ageHours: at ? Math.round(((deps.now().getTime() - Date.parse(at)) / HOUR) * 10) / 10 : null };
  } catch { return { status: 'unknown', at: null, message: null, ageHours: null }; }
}
async function serverHealth(o: Org, disk: Awaited<ReturnType<typeof diskUsage>>, backup: Awaited<ReturnType<typeof backupStatus>>) {
  const { a } = o; let n = 0;
  if (a.storage.enabled && !('error' in disk && disk.error)) {
    const level = [...a.storage.levels].sort((x, y) => y - x).find((l) => disk.usedPct >= l);
    if (level) n += await deliver(o, 'storage', [{ key: `${level}:${o.today}`, title: `Server storage ${disk.usedPct}% full`, body: `Passed the ${level}% warning level. ${(disk.freeBytes / 1024 ** 3).toFixed(1)} GB free. Remove old files or add disk space.`, link: '/settings?tab=alerts', to: o.superAdmins, data: { usedPct: disk.usedPct, level } }]);
  }
  if (a.backup.enabled && backup.status !== 'unknown') {
    if (backup.status === 'failed') n += await deliver(o, 'backup', [{ key: `failed:${backup.at ?? o.today}`, title: 'Database backup failed', body: backup.message ?? 'The last backup did not finish. Check the backup log on the server.', link: '/settings?tab=alerts', to: o.superAdmins }]);
    else if ((backup.ageHours ?? 0) > a.backup.maxAgeHours) n += await deliver(o, 'backup', [{ key: `stale:${o.today}`, title: 'No recent database backup', body: `The last good backup was ${backup.ageHours} hours ago. Check the backup cron job.`, link: '/settings?tab=alerts', to: o.superAdmins }]);
  }
  return n;
}

// ---- entry points ---------------------------------------------------------
const CHECKS: [AlertKind, (o: Org) => Promise<number>, boolean][] = [
  // [kind, check, only during working hours]
  ['unassignedLead', unassignedLeads, true], ['highPriorityNoResponse', highPriorityNoResponse, true], ['callback', callbacks, false], ['failedCalls', failedCalls, true],
  ['quotationFollowUp', quotationFollowUps, true], ['paymentOverdue', paymentsOverdue, true], ['monthlyTarget', monthlyTargets, true], ['integrations', integrationFailures, false],
  ['dailyReport', (o) => performanceReport(o, 'dailyReport'), false], ['weeklyReport', (o) => performanceReport(o, 'weeklyReport'), false],
];
export async function runAlerts(deps: Deps, opts: { only?: AlertKind[]; orgId?: string } = {}) {
  const { only } = opts, [disk, backup] = await Promise.all([diskUsage(deps), backupStatus(deps)]), result: Record<string, number> = {};
  for (const { id } of await deps.prisma.organization.findMany({ where: opts.orgId ? { id: opts.orgId } : {}, select: { id: true } })) {
    const o = await load(deps, id), working = isWorkingNow(o.ctx, o.a);
    for (const [kind, check, daytime] of CHECKS) {
      const mod = MODULE_OF[kind];
      if ((only && !only.includes(kind)) || !o.a[kind].enabled || (mod && !moduleOn(o.ctx.settings.modules, mod)) || (daytime && !working)) continue;
      try { result[kind] = (result[kind] ?? 0) + (await check(o)); } catch (e) { console.error(`[alerts] ${kind} failed:`, (e as Error).message); }
    }
    if (!only || only.includes('storage') || only.includes('backup')) try { result.health = (result.health ?? 0) + (await serverHealth(o, disk, backup)); } catch (e) { console.error('[alerts] health failed:', (e as Error).message); }
  }
  return result;
}

/** Settings → Alerts: server health and the latest alerts. */
export async function overview(ctx: Ctx) {
  need(ctx, 'settings.manage');
  const since = new Date(ctx.now.getTime() - 7 * DAY);
  const [disk, backup, recent, counts] = await Promise.all([
    diskUsage(ctx.deps), backupStatus(ctx.deps),
    ctx.db.alertLog.findMany({ where: { createdAt: { gte: since }, recipients: { gt: 0 } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ctx.db.alertLog.groupBy({ by: ['kind'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
  ]);
  return { disk, backup, recent, counts: Object.fromEntries(counts.map((c) => [c.kind, c._count._all])), workingNow: isWorkingNow(ctx, ctx.settings.alerts), timezone: ctx.tz };
}
export async function leaves(ctx: Ctx) {
  need(ctx, 'employees.view');
  const from = new Date(`${addDays(dateKey(ctx.now, ctx.tz), -30)}T00:00:00Z`);
  return ctx.db.leave.findMany({ where: { endDate: { gte: from } }, orderBy: { startDate: 'asc' }, include: { user: { select: { id: true, name: true } } }, take: 500 });
}
export async function addLeave(ctx: Ctx, x: { userId: string; startDate: string; endDate: string; reason?: string }) {
  if (!ctx.user.permissions.has('employees.manage') && !ctx.user.permissions.has('settings.manage') && !(ctx.user.permissions.has('scope.team') && ctx.user.memberIds.includes(x.userId))) throw new DomainError(403, 'FORBIDDEN', 'You can record leave only for your own team.');
  const u = await ctx.db.user.findFirst({ where: { id: x.userId, isActive: true } });
  if (!u) throw new DomainError(404, 'NOT_FOUND', 'Employee was not found.');
  const row = await ctx.db.leave.create({ data: { organizationId: ctx.orgId, userId: x.userId, startDate: new Date(`${x.startDate}T00:00:00Z`), endDate: new Date(`${x.endDate}T00:00:00Z`), reason: x.reason ?? null, createdById: ctx.user.id } });
  await audit(ctx, 'leave.create', 'Leave', row.id, null, row);
  return row;
}
export async function removeLeave(ctx: Ctx, id: string) {
  const row = await ctx.db.leave.findFirst({ where: { id } });
  if (!row) throw new DomainError(404, 'NOT_FOUND', 'Leave was not found.');
  if (!ctx.user.permissions.has('employees.manage') && !ctx.user.permissions.has('settings.manage') && !(ctx.user.permissions.has('scope.team') && ctx.user.memberIds.includes(row.userId))) throw new DomainError(403, 'FORBIDDEN', 'You can change leave only for your own team.');
  await ctx.db.leave.delete({ where: { id } });
  await audit(ctx, 'leave.delete', 'Leave', id, row, null);
}
/** Settings → Alerts → "Run checks now": runs the checks at once instead of waiting for the next minute. */
export async function runNow(ctx: Ctx) {
  need(ctx, 'settings.manage');
  return runAlerts(ctx.deps, { orgId: ctx.orgId });
}
