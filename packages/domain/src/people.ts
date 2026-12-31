import { isUniqueViolation } from '@nexzware/database';
import { dateKey, dayRange, KPI, normalizePhone, timeKey, type Presence } from '@nexzware/shared';
import type { employeeInput, shiftInput, targetsInput, teamInput } from '@nexzware/validation';
import type { z } from 'zod';
import { hashPassword } from './auth';
import { openCall, setPresence } from './calls';
import { assertRefs, audit, conflict, inTx, invalid, need, nextCode, notFound, notify, requireUser, userFilter, userLite, visibleUsers, type Ctx } from './core';
import { randomToken } from './crypto';
import { handTo, OPEN_FU } from './followups';
import { assignOne } from './leads';

const uniq = async <T>(fn: () => Promise<T>, message: string, field: string) => { try { return await fn(); } catch (e) { if (isUniqueViolation(e)) throw invalid(message, field); throw e; } };

// ---- employees ------------------------------------------------------------
/** Names, roles and availability of colleagues. Used by pickers and call transfer. */
export async function directory(ctx: Ctx) {
  const rows = await ctx.db.user.findMany({ where: { isActive: true }, select: { id: true, name: true, role: { select: { key: true, name: true } }, employee: { select: { status: true, languages: true } }, teamMember: { select: { teamId: true } } }, orderBy: { name: 'asc' } });
  const v = visibleUsers(ctx); // "mine": people whose work this user may see and assign
  return rows.map((u) => ({ id: u.id, name: u.name, mine: !v || v.includes(u.id), role: u.role.key, roleName: u.role.name, status: u.employee?.status ?? 'OFFLINE', languages: u.employee?.languages ?? [], teamId: u.teamMember?.teamId ?? null }));
}
export async function employees(ctx: Ctx, q: { search?: string; teamId?: string }) {
  need(ctx, 'employees.view');
  const v = visibleUsers(ctx), s = q.search ? { contains: q.search, mode: 'insensitive' as const } : null;
  const rows = await ctx.db.user.findMany({
    where: { AND: [v ? { id: { in: v } } : {}, q.teamId ? { teamMember: { teamId: q.teamId } } : {}, s ? { OR: [{ name: s }, { email: s }, { employee: { code: s } }] } : {}] },
    select: { id: true, name: true, email: true, phone: true, isActive: true, lastLoginAt: true, role: { select: { id: true, key: true, name: true } }, teamMember: { select: { team: userLite } }, targets: true, employee: { include: { manager: userLite, shift: true } } }, orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
  });
  return rows.map(({ targets, ...u }) => ({ ...u, daily: targets.find((t) => t.period === 'DAILY') ?? null, monthly: targets.find((t) => t.period === 'MONTHLY') ?? null }));
}
async function saveTargets(c: Ctx, userId: string, t: z.output<typeof targetsInput>) {
  const put = (period: string, data: { calls?: number; conversions?: number; revenue?: number }) => c.db.employeeTarget.upsert({ where: { userId_period: { userId, period } }, create: { organizationId: c.orgId, userId, period, ...data }, update: data });
  await put('DAILY', { calls: t.dailyCalls });
  await put('MONTHLY', { conversions: t.monthlyConversions, revenue: t.monthlyRevenue });
}
export async function setTargets(ctx: Ctx, userId: string, t: z.output<typeof targetsInput>) {
  need(ctx, 'targets.manage');
  const v = visibleUsers(ctx);
  if (v && !v.includes(userId)) throw notFound('Employee');
  await requireUser(ctx, userId);
  await inTx(ctx, async (c) => {
    await saveTargets(c, userId, t);
    await audit(c, 'targets.updated', 'User', userId, undefined, t);
    if (userId !== c.user.id) await notify(c, [userId], { type: 'TARGETS_UPDATED', title: 'Your targets were updated', body: targetText(t), link: '/overview' });
  });
}
const targetText = (t: { dailyCalls?: number | null; monthlyConversions?: number | null; monthlyRevenue?: number | null }) =>
  [t.dailyCalls != null && `${t.dailyCalls} calls a day`, t.monthlyConversions != null && `${t.monthlyConversions} conversions a month`, t.monthlyRevenue != null && `₹${t.monthlyRevenue.toLocaleString('en-IN')} revenue a month`].filter(Boolean).join(', ');
export async function saveEmployee(ctx: Ctx, input: z.output<typeof employeeInput>, id?: string) {
  need(ctx, 'employees.manage');
  if (id) await manageable(ctx, id); // a Super Admin account can be edited only by a Super Admin
  await assertRefs(ctx, input);
  if (input.managerId) await requireUser(ctx, input.managerId);
  const role = await ctx.db.role.findFirstOrThrow({ where: { id: input.roleId } });
  // Only someone who can edit roles may hand out the Super Admin role.
  if (role.key === 'SUPER_ADMIN') need(ctx, 'roles.manage');
  if (id === ctx.user.id && (!input.isActive || role.key !== ctx.user.role)) throw conflict('You cannot deactivate yourself or change your own role.');
  if (id && (!input.isActive || role.key !== 'SUPER_ADMIN')) await keepAnAdmin(ctx, id);
  const temporary = id || input.password ? null : `Nx-${randomToken(9)}1`;
  const user = await uniq(() => inTx(ctx, async (c) => {
    const data = { name: input.name, email: input.email.toLowerCase(), phone: normalizePhone(input.phone), roleId: input.roleId, isActive: input.isActive };
    const hash = input.password ?? temporary ? await hashPassword((input.password ?? temporary)!) : undefined;
    const before = id ? await c.db.user.findFirst({ where: { id }, select: { roleId: true, employee: { select: { shiftId: true, managerId: true } }, teamMember: { select: { teamId: true } } } }) : null;
    if (id && !before) throw notFound('Employee');
    const u = id ? await c.db.user.update({ where: { id }, data: { ...data, ...(hash ? { passwordHash: hash } : {}) } }) : await c.db.user.create({ data: { ...data, organizationId: c.orgId, passwordHash: hash! } });
    if (id && (!input.isActive || hash)) await c.db.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: c.now } });
    const e = { department: input.department, designation: input.designation, managerId: input.managerId, shiftId: input.shiftId, joiningDate: input.joiningDate ? new Date(input.joiningDate) : null, languages: input.languages, locations: input.locations, serviceIds: input.serviceIds };
    await c.db.employee.upsert({ where: { userId: u.id }, create: { ...e, organizationId: c.orgId, userId: u.id, code: await nextCode(c, 'employee') }, update: e });
    if (input.teamId) await c.db.teamMember.upsert({ where: { userId: u.id }, create: { organizationId: c.orgId, userId: u.id, teamId: input.teamId }, update: { teamId: input.teamId } });
    else await c.db.teamMember.deleteMany({ where: { userId: u.id } });
    await saveTargets(c, u.id, input);
    await audit(c, id ? 'employee.updated' : 'employee.created', 'User', u.id, undefined, { ...input, password: undefined });
    // Tell the employee when someone else changes their role, team, shift or manager.
    if (before && input.isActive && u.id !== c.user.id) {
      const changes: string[] = [], same = (a?: string | null, b?: string | null) => (a ?? null) === (b ?? null);
      if (before.roleId !== input.roleId) changes.push(`Role: ${role.name}`);
      if (!same(before.teamMember?.teamId, input.teamId)) changes.push(input.teamId ? `Team: ${(await c.db.team.findFirst({ where: { id: input.teamId }, select: { name: true } }))?.name ?? 'changed'}` : 'Removed from your team');
      if (!same(before.employee?.shiftId, input.shiftId)) changes.push(input.shiftId ? `Shift: ${(await c.db.shift.findFirst({ where: { id: input.shiftId }, select: { name: true } }))?.name ?? 'changed'}` : 'No fixed shift');
      if (!same(before.employee?.managerId, input.managerId)) changes.push(input.managerId ? `Manager: ${(await c.db.user.findFirst({ where: { id: input.managerId }, select: { name: true } }))?.name ?? 'changed'}` : 'No manager');
      if (changes.length) await notify(c, [u.id], { type: 'EMPLOYEE_UPDATED', title: 'Your work details changed', body: changes.join(' · '), link: '/profile' });
    }
    return u;
  }), 'Another account already uses this email.', 'email');
  return { id: user.id, temporaryPassword: temporary };
}
/** Refuses a change that would leave the organization without an active Super Admin. */
async function keepAnAdmin(ctx: Ctx, userId: string) {
  const u = await ctx.db.user.findFirst({ where: { id: userId }, select: { isActive: true, role: { select: { key: true } } } });
  if (!u?.isActive || u.role.key !== 'SUPER_ADMIN') return;
  const others = await ctx.db.user.count({ where: { id: { not: userId }, isActive: true, role: { key: 'SUPER_ADMIN' } } });
  if (!others) throw conflict('This is the last active Super Admin. Make someone else a Super Admin first.');
}
/** Can this person change the account? Only a Super Admin may change another Super Admin. */
async function manageable(ctx: Ctx, id: string) {
  need(ctx, 'employees.manage');
  const u = await ctx.db.user.findFirst({ where: { id }, include: { role: true } });
  if (!u) throw notFound('Employee');
  if (u.role.key === 'SUPER_ADMIN' && ctx.user.role !== 'SUPER_ADMIN') throw conflict('Only a Super Admin can change a Super Admin account.');
  return u;
}
/** Activates or deactivates an account. Deactivating signs the person out everywhere; their history is kept. */
export async function setEmployeeStatus(ctx: Ctx, id: string, isActive: boolean) {
  const u = await manageable(ctx, id);
  if (id === ctx.user.id) throw conflict('You cannot deactivate yourself.');
  if (!isActive) await keepAnAdmin(ctx, id);
  if (!isActive && (await openCall(ctx, id))) throw conflict(`${u.name} is on a call. Try again when the call is finished.`);
  await inTx(ctx, async (c) => {
    await c.db.user.update({ where: { id }, data: { isActive } });
    if (!isActive) { await c.db.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: c.now } }); await setPresence(c, id, 'OFFLINE'); }
    await audit(c, isActive ? 'employee.activated' : 'employee.deactivated', 'User', id, { isActive: u.isActive }, { isActive });
  });
  return { ok: true };
}
/**
 * Deletes an account that has no history (for example one added by mistake). Anyone with open work must hand it over
 * first; anyone with calls, enquiries, follow-ups, conversions, attendance or audit entries is deactivated instead,
 * so reports and audit logs stay complete.
 */
export async function removeEmployee(ctx: Ctx, id: string) {
  const u = await manageable(ctx, id);
  if (id === ctx.user.id) throw conflict('You cannot delete your own account.');
  await keepAnAdmin(ctx, id);
  const [openLeads, openFollowUps] = await Promise.all([
    ctx.db.lead.count({ where: { assignedToId: id, archivedAt: null, status: { notIn: ['CONVERTED', 'CLOSED', 'NOT_INTERESTED'] } } }),
    ctx.db.followUp.count({ where: { assignedToId: id, status: { in: [...OPEN_FU] } } }),
  ]);
  if (openLeads || openFollowUps) throw conflict(`${u.name} still has ${openLeads} open enquiries and ${openFollowUps} open follow-ups. Hand them over first.`);
  const history = (await Promise.all([
    ctx.db.callLog.count({ where: { userId: id } }), ctx.db.lead.count({ where: { OR: [{ assignedToId: id }, { createdById: id }] } }), ctx.db.followUp.count({ where: { OR: [{ assignedToId: id }, { createdById: id }] } }),
    ctx.db.deal.count({ where: { ownerId: id } }), ctx.db.callDisposition.count({ where: { byUserId: id } }), ctx.db.attendance.count({ where: { userId: id } }), ctx.db.auditLog.count({ where: { actorId: id } }),
    ctx.db.leadAssignment.count({ where: { OR: [{ fromUserId: id }, { toUserId: id }, { byUserId: id }] } }),
  ])).reduce((a, b) => a + b, 0);
  if (history) throw conflict(`${u.name} has calls, enquiries or other history in the CRM. Deactivate the account instead, so reports and audit logs stay complete.`);
  await inTx(ctx, async (c) => {
    await c.db.user.delete({ where: { id } });
    await audit(c, 'employee.deleted', 'User', id, { name: u.name, email: u.email, role: u.role.key }, undefined);
  });
  return { ok: true };
}
export const roles = (ctx: Ctx) => ctx.db.role.findMany({ select: { id: true, key: true, name: true }, orderBy: { createdAt: 'asc' } });
export const shifts = (ctx: Ctx) => ctx.db.shift.findMany({ orderBy: { startTime: 'asc' } });
export async function saveShift(ctx: Ctx, input: z.output<typeof shiftInput>, id?: string) {
  need(ctx, 'employees.manage');
  if (id && !(await ctx.db.shift.findFirst({ where: { id } }))) throw notFound('Shift');
  return id ? ctx.db.shift.update({ where: { id }, data: input }) : ctx.db.shift.create({ data: { ...input, organizationId: ctx.orgId } });
}

// ---- teams ----------------------------------------------------------------
export const teams = (ctx: Ctx) => { const v = visibleUsers(ctx); return ctx.db.team.findMany({ where: v ? { OR: [{ leaderId: ctx.user.id }, { members: { some: { userId: ctx.user.id! } } }] } : {}, include: { leader: userLite, members: { include: { user: { select: { id: true, name: true, role: { select: { name: true } } } } } }, _count: { select: { leads: { where: { archivedAt: null } } } } }, orderBy: { name: 'asc' } }); };
export async function saveTeam(ctx: Ctx, input: z.output<typeof teamInput>, id?: string) {
  need(ctx, 'teams.manage');
  for (const u of [...input.memberIds, ...(input.leaderId ? [input.leaderId] : [])]) await requireUser(ctx, u);
  return uniq(() => inTx(ctx, async (c) => {
    const prev = id ? await c.db.team.findFirst({ where: { id }, select: { leaderId: true, members: { select: { userId: true } } } }) : null;
    if (id && !prev) throw notFound('Team');
    const data = { name: input.name, leaderId: input.leaderId ?? null };
    const t = id ? await c.db.team.update({ where: { id }, data }) : await c.db.team.create({ data: { ...data, organizationId: c.orgId } });
    await c.db.teamMember.deleteMany({ where: { OR: [{ teamId: t.id }, { userId: { in: input.memberIds } }] } });
    if (input.memberIds.length) await c.db.teamMember.createMany({ data: input.memberIds.map((userId) => ({ organizationId: c.orgId, teamId: t.id, userId })) });
    await audit(c, id ? 'team.updated' : 'team.created', 'Team', t.id, undefined, input);
    const joined = input.memberIds.filter((m) => m !== c.user.id && !prev?.members.some((x) => x.userId === m));
    await notify(c, joined, { type: 'TEAM_JOINED', title: `You joined the ${t.name} team`, link: '/overview' });
    if (input.leaderId && input.leaderId !== prev?.leaderId && input.leaderId !== c.user.id) await notify(c, [input.leaderId], { type: 'TEAM_LEADER', title: `You now lead the ${t.name} team`, link: '/monitoring' });
    return t;
  }), 'A team with this name already exists.', 'name');
}

// ---- attendance and presence ----------------------------------------------
const dateOnly = (day: string) => new Date(`${day}T00:00:00Z`);
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const todayRecord = (ctx: Ctx) => ctx.db.attendance.findFirst({ where: { userId: ctx.user.id!, date: dateOnly(dateKey(ctx.now, ctx.tz)) }, include: { breaks: { orderBy: { startAt: 'asc' } } } });
export async function clock(ctx: Ctx, action: 'in' | 'out' | 'break-start' | 'break-end') {
  need(ctx, 'attendance.self');
  const userId = ctx.user.id!;
  return inTx(ctx, async (c) => {
    const rec = await todayRecord(c), onBreak = rec?.breaks.find((b) => !b.endAt);
    if (action === 'in') {
      if (rec && !rec.clockOut) throw conflict('You are already clocked in.');
      if (rec) await c.db.attendance.update({ where: { id: rec.id }, data: { clockOut: null } });
      else {
        const shift = (await c.db.employee.findFirst({ where: { userId }, include: { shift: true } }))?.shift;
        const late = shift ? minutes(timeKey(c.now, c.tz)) - minutes(shift.startTime) : 0;
        await uniq(() => c.db.attendance.create({ data: { organizationId: c.orgId, userId, date: dateOnly(dateKey(c.now, c.tz)), clockIn: c.now, lateMinutes: shift && late > shift.graceMinutes ? late : 0 } }), 'You are already clocked in.', 'clock');
      }
      await setPresence(c, userId, 'AVAILABLE');
    } else {
      if (!rec || rec.clockOut) throw conflict('Clock in first.');
      if (await openCall(c)) throw conflict('Finish your current call first.');
      if (action === 'out') {
        if (onBreak) await c.db.break.update({ where: { id: onBreak.id }, data: { endAt: c.now } });
        await c.db.attendance.update({ where: { id: rec.id }, data: { clockOut: c.now } });
        await setPresence(c, userId, 'OFFLINE');
      } else if (action === 'break-start') {
        if (onBreak) throw conflict('You are already on a break.');
        await c.db.break.create({ data: { organizationId: c.orgId, attendanceId: rec.id, startAt: c.now } });
        await setPresence(c, userId, 'ON_BREAK');
      } else {
        if (!onBreak) throw conflict('You are not on a break.');
        await c.db.break.update({ where: { id: onBreak.id }, data: { endAt: c.now } });
        await setPresence(c, userId, 'AVAILABLE');
      }
    }
    return todayRecord(c);
  });
}
export async function changePresence(ctx: Ctx, status: Presence) {
  if (await openCall(ctx)) throw conflict('Your status is set automatically during a call.');
  const rec = await todayRecord(ctx), onBreak = rec?.breaks.find((b) => !b.endAt);
  if (status === 'ON_BREAK' && rec && !rec.clockOut) { if (!onBreak) await clock(ctx, 'break-start'); return; }
  if (status !== 'ON_BREAK' && onBreak) await clock(ctx, 'break-end');
  await setPresence(ctx, ctx.user.id, status);
}
export function workedMinutes(a: { clockIn: Date; clockOut: Date | null; breaks: { startAt: Date; endAt: Date | null }[] }, now: Date, day: string, tz: string) {
  // A forgotten clock-out counts only to the end of that day.
  const end = a.clockOut ?? new Date(Math.min(now.getTime(), dayRange(day, tz).to.getTime()));
  const pause = a.breaks.reduce((s, b) => s + ((b.endAt ?? end).getTime() - b.startAt.getTime()), 0);
  return { worked: Math.max(0, Math.round((end.getTime() - a.clockIn.getTime() - pause) / 60_000)), breaks: Math.round(pause / 60_000) };
}
export async function attendance(ctx: Ctx, q: { fromDay: string; toDay: string; userId?: string; teamId?: string }) {
  const users = ctx.user.permissions.has('attendance.view') ? await userFilter(ctx, q) : [ctx.user.id!];
  const rows = await ctx.db.attendance.findMany({ where: { date: { gte: dateOnly(q.fromDay), lte: dateOnly(q.toDay) }, ...(users ? { userId: { in: users } } : {}) }, include: { user: { select: { id: true, name: true, employee: { select: { code: true, shift: true } } } }, breaks: true }, orderBy: [{ date: 'desc' }, { clockIn: 'asc' }], take: 1000 });
  return rows.map((a) => { const day = a.date.toISOString().slice(0, 10), w = workedMinutes(a, ctx.now, day, ctx.tz); return { id: a.id, day, user: { id: a.user.id, name: a.user.name }, code: a.user.employee?.code, shift: a.user.employee?.shift?.name ?? null, clockIn: a.clockIn, clockOut: a.clockOut, lateMinutes: a.lateMinutes, workedMinutes: w.worked, breakMinutes: w.breaks, onBreak: a.breaks.some((b) => !b.endAt) }; });
}

// ---- live monitoring ------------------------------------------------------
export async function monitoring(ctx: Ctx, q: { teamId?: string }) {
  need(ctx, 'monitoring.view');
  const users = await userFilter(ctx, q), today = dayRange(dateKey(ctx.now, ctx.tz), ctx.tz), range = { gte: today.from, lt: today.to };
  const people = await ctx.db.user.findMany({ where: { isActive: true, role: { key: { in: ['TELECALLER', 'SALES_EXECUTIVE', 'TEAM_LEADER'] } }, ...(users ? { id: { in: users } } : {}) }, select: { id: true, name: true, role: { select: { name: true } }, employee: { select: { status: true, statusSince: true, code: true } }, teamMember: { select: { team: userLite } }, targets: { where: { period: 'DAILY' } } }, orderBy: { name: 'asc' } });
  const ids = people.map((p) => p.id), inUsers = { userId: { in: ids } };
  const [calls, connected, interested, overdue, won, live] = await Promise.all([
    ctx.db.callLog.groupBy({ by: ['userId'], where: { ...inUsers, startedAt: range }, _count: { _all: true }, _sum: { talkSeconds: true } }), ctx.db.callLog.groupBy({ by: ['userId'], where: { ...inUsers, startedAt: range, connectedAt: { not: null } }, _count: { _all: true } }),
    ctx.db.callLog.groupBy({ by: ['userId'], where: { ...inUsers, startedAt: range, outcome: 'INTERESTED' }, _count: { _all: true } }), ctx.db.followUp.groupBy({ by: ['assignedToId'], where: { assignedToId: { in: ids }, status: 'OVERDUE' }, _count: { _all: true } }),
    ctx.db.lead.groupBy({ by: ['assignedToId'], where: { assignedToId: { in: ids }, convertedAt: range }, _count: { _all: true } }), ctx.db.callLog.findMany({ where: { ...inUsers, state: { in: ['DIALING', 'RINGING', 'CONNECTED', 'ON_HOLD', 'TRANSFERRING'] } }, select: { userId: true, state: true, startedAt: true, connectedAt: true, isSimulated: true } }),
  ]);
  const n = (rows: { userId?: string | null; assignedToId?: string | null; _count: { _all: number } }[], id: string) => rows.find((r) => (r.userId ?? r.assignedToId) === id)?._count._all ?? 0;
  return {
    serverNow: ctx.now,
    rows: people.map((p) => {
      const total = n(calls, p.id), target = p.targets[0]?.calls ?? 0;
      return { id: p.id, name: p.name, code: p.employee?.code, role: p.role.name, team: p.teamMember?.team.name ?? null, status: p.employee?.status ?? 'OFFLINE', statusSince: p.employee?.statusSince ?? null, call: live.find((c) => c.userId === p.id) ?? null, calls: total, connected: n(connected, p.id), talkSeconds: calls.find((c) => c.userId === p.id)?._sum.talkSeconds ?? 0, interested: n(interested, p.id), overdue: n(overdue, p.id), conversions: n(won, p.id), target, progress: KPI.targetAchievement(total, target) };
    }),
  };
}

/**
 * Hands one employee's open work to another, usually when the first is deactivated: every open enquiry, with its
 * follow-ups and reminders, and any open follow-up not tied to an enquiry. Converted and closed enquiries keep their
 * counsellor, so reports still credit the person who did the work.
 */
export async function handOver(ctx: Ctx, fromId: string, toId: string) {
  need(ctx, 'employees.manage');
  if (fromId === toId) throw invalid('Choose a different employee.', 'userId');
  return inTx(ctx, async (c) => {
    const from = await c.db.user.findFirst({ where: { id: fromId } });
    if (!from) throw notFound('Employee');
    const to = await requireUser(c, toId);
    if (!to.isActive) throw invalid('Choose an active employee.', 'userId');
    // Counted first: follow-ups of a handed-over enquiry move with it, so counting in the second loop alone would miss them.
    const followUps = await c.db.followUp.count({ where: { assignedToId: fromId, status: { in: [...OPEN_FU] } } });
    const leads = await c.db.lead.findMany({ where: { assignedToId: fromId, archivedAt: null, mergedIntoId: null, status: { notIn: ['CONVERTED', 'CLOSED', 'NOT_INTERESTED'] } } });
    for (const l of leads) await assignOne(c, l, toId, 'HANDOVER', `Handed over from ${from.name}`, true);
    for (const f of await c.db.followUp.findMany({ where: { assignedToId: fromId, status: { in: [...OPEN_FU] } } })) await handTo(c, f, toId);
    await audit(c, 'employee.handover', 'User', fromId, undefined, { to: toId, enquiries: leads.length, followUps });
    if (leads.length || followUps) await notify(c, [toId], { type: 'LEAD_ASSIGNED', title: `${leads.length} enquiries handed over to you`, body: `From ${from.name}`, link: '/leads?assignedToId=me' });
    return { enquiries: leads.length, followUps };
  });
}
