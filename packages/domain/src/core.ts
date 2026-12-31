import { randomUUID } from 'node:crypto';
import type { AiProvider } from '@nexzware/ai';
import type { Env } from '@nexzware/config';
import { forOrganization, Prisma, type PrismaClient, type Tx, type Db } from '@nexzware/database';
import { ALL_PERMISSIONS, dateKey, formatPhone, maskPhone, MODULES, modulesOff, type CallState, type ModuleKey, type Permission, type RoleKey } from '@nexzware/shared';
import type { TelegramProvider } from '@nexzware/telegram';
import type { TelephonyProvider } from '@nexzware/telephony';
import type { OrgSettings } from '@nexzware/validation';
import type { WhatsAppProvider } from '@nexzware/whatsapp';
import { mergeSettings } from './settings';
import type { Storage } from './storage';

export class DomainError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly details?: unknown) { super(message); }
}
export const notFound = (what: string) => new DomainError(404, 'NOT_FOUND', `${what} was not found, or you do not have access to it.`);
export const forbidden = (message = 'You do not have permission to do this.') => new DomainError(403, 'FORBIDDEN', message);
export const conflict = (message: string, details?: unknown) => new DomainError(409, 'CONFLICT', message, details);
export const invalid = (message: string, field?: string) => new DomainError(422, 'VALIDATION', message, field ? [{ path: field, message }] : undefined);

export interface RealtimeEvent { orgId: string; to: { userId?: string; monitor?: boolean; all?: boolean }; name: string; payload: unknown }
export interface SimEvent { orgId: string; callId: string; eventId: string; state: CallState; failureReason?: string; delayMs: number }
export type Effect =
  | { type: 'realtime'; event: RealtimeEvent } | { type: 'reminders'; schedule: { id: string; fireAt: Date }[]; cancel: string[] }
  | { type: 'simulate'; event: SimEvent } | { type: 'deliver'; communicationId: string; orgId: string } | { type: 'push'; userId: string; orgId: string; title: string; body: string; link?: string };

/** Everything the domain needs from outside. Tests replace the clock and the effect runner. */
export interface Deps {
  prisma: PrismaClient; env: Env; now: () => Date; telephony: TelephonyProvider; whatsapp: WhatsAppProvider | null; telegram: TelegramProvider | null; ai: AiProvider | null; storage: Storage;
  runEffects: (effects: Effect[]) => Promise<void>;
  cache?: { get: (k: string) => Promise<string | null>; set: (k: string, v: string, ttlSec: number) => Promise<unknown> };
}
export interface Actor { id: string | null; name: string; email: string; role: RoleKey | 'SYSTEM'; roleName: string; permissions: Set<string>; modulesOff: ModuleKey[]; tz: string; teamId: string | null; ledTeamIds: string[]; memberIds: string[] }
export interface Ctx { deps: Deps; orgId: string; db: Tx; root: Db; user: Actor; settings: OrgSettings; tz: string; now: Date; ip?: string; viaAi?: boolean; effects?: Effect[] }

export async function buildCtx(deps: Deps, orgId: string, userId: string, extra: { ip?: string; viaAi?: boolean } = {}): Promise<Ctx> {
  const db = forOrganization(deps.prisma, orgId);
  const [org, u] = await Promise.all([
    deps.prisma.organization.findUniqueOrThrow({ where: { id: orgId } }),
    db.user.findFirst({ where: { id: userId, isActive: true }, include: { role: { include: { permissions: { include: { permission: true } } } }, teamMember: true, ledTeams: { include: { members: true } } } }),
  ]);
  if (!u) throw new DomainError(401, 'UNAUTHENTICATED', 'Sign in again.');
  const settings = mergeSettings(org.settings, deps.env), off = modulesOff(settings.modules, u.role.key as RoleKey);
  // A switched-off module takes its permissions with it, so its API refuses and its pages disappear. Its data stays.
  const withheld = new Set<string>(off.flatMap((k) => MODULES[k].permissions));
  const user: Actor = {
    id: u.id, name: u.name, email: u.email, role: u.role.key as RoleKey, roleName: u.role.name, permissions: new Set(u.role.permissions.map((p) => p.permission.key).filter((p) => !withheld.has(p))), modulesOff: off, tz: u.timezone, teamId: u.teamMember?.teamId ?? null,
    ledTeamIds: u.ledTeams.map((t) => t.id), memberIds: [...new Set([u.id, ...u.ledTeams.flatMap((t) => t.members.map((m) => m.userId))])],
  };
  return { deps, orgId, db: db as unknown as Tx, root: db, user, settings, tz: org.timezone, now: deps.now(), ...extra };
}
/** Context for background jobs, webhooks and website leads. */
export async function systemCtx(deps: Deps, orgId: string): Promise<Ctx> {
  const org = await deps.prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  const db = forOrganization(deps.prisma, orgId);
  return {
    deps, orgId, db: db as unknown as Tx, root: db, settings: mergeSettings(org.settings, deps.env), tz: org.timezone, now: deps.now(),
    user: { id: null, name: 'System', email: '', role: 'SYSTEM', roleName: 'System', permissions: new Set(ALL_PERMISSIONS), modulesOff: [], tz: org.timezone, teamId: null, ledTeamIds: [], memberIds: [] },
  };
}

export const can = (ctx: Ctx, p: Permission) => ctx.user.permissions.has(p);
export function need(ctx: Ctx, ...ps: Permission[]) { for (const p of ps) if (!can(ctx, p)) throw forbidden(); }

/** Runs work in one transaction. Notifications, jobs and socket messages go out only after the commit. */
export async function inTx<T>(ctx: Ctx, fn: (c: Ctx) => Promise<T>): Promise<T> {
  if (ctx.effects) return fn(ctx);
  const effects: Effect[] = [];
  const result = await ctx.root.$transaction((tx) => fn({ ...ctx, db: tx as unknown as Tx, effects }), { timeout: 30_000, maxWait: 10_000 });
  await flush(ctx, effects);
  return result;
}
async function flush(ctx: Ctx, effects: Effect[]) {
  if (effects.length) await ctx.deps.runEffects(effects).catch((e: unknown) => console.error('[effects] delivery failed; the sweeper will retry reminders', e));
}
export async function emit(ctx: Ctx, ...effects: Effect[]) { if (ctx.effects) ctx.effects.push(...effects); else await flush(ctx, effects); }
export const realtime = (ctx: Ctx, to: RealtimeEvent['to'], name: string, payload: unknown = {}) => emit(ctx, { type: 'realtime', event: { orgId: ctx.orgId, to, name, payload } });

const PREFIX = { lead: 'ENQ', followUp: 'FUP', deal: 'OPP', customer: 'NXC', ticket: 'TKT', employee: 'EMP', student: 'STU', admission: 'ADM' } as const;
const PAD: Partial<Record<keyof typeof PREFIX, number>> = { lead: 6 };
export async function nextNumber(ctx: Ctx, key: string): Promise<number> {
  const rows = await ctx.db.$queryRaw<{ value: number }[]>`INSERT INTO counters (id, organization_id, key, value, updated_at) VALUES (${randomUUID()}::uuid, ${ctx.orgId}::uuid, ${key}, 1, now())
    ON CONFLICT (organization_id, key) DO UPDATE SET value = counters.value + 1, updated_at = now() RETURNING value`;
  return rows[0].value;
}
export const nextCode = async (ctx: Ctx, key: keyof typeof PREFIX) => `${PREFIX[key]}-${String(await nextNumber(ctx, key)).padStart(PAD[key] ?? 5, '0')}`;
export async function nextDocNumber(ctx: Ctx, prefix: string) {
  const day = dateKey(ctx.now, ctx.tz), y = +day.slice(0, 4), fy = +day.slice(5, 7) >= 4 ? y : y - 1; // Indian financial year
  const label = `${prefix}/${String(fy).slice(2)}-${String(fy + 1).slice(2)}`;
  return `${label}/${String(await nextNumber(ctx, label)).padStart(4, '0')}`;
}

const json = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
export async function audit(ctx: Ctx, action: string, entity: string, entityId?: string | null, before?: unknown, after?: unknown) {
  await ctx.db.auditLog.create({ data: { organizationId: ctx.orgId, actorId: ctx.user.id, action, entity, entityId, before: json(before), after: json(after), ip: ctx.ip, viaAi: ctx.viaAi ?? false } });
}
export async function activity(ctx: Ctx, leadId: string, type: string, title: string, body?: string | null, meta?: object, occurredAt = ctx.now) {
  await ctx.db.leadActivity.create({ data: { organizationId: ctx.orgId, leadId, type, title, body, meta: json(meta), actorId: ctx.user.id, occurredAt } });
}
export interface NotifyInput { type: string; title: string; body?: string; link?: string; data?: object; dedupeKey?: string }
export async function notify(ctx: Ctx, userIds: (string | null | undefined)[], n: NotifyInput) {
  for (const userId of new Set(userIds.filter((x): x is string => Boolean(x)))) {
    const { count } = await ctx.db.notification.createMany({ data: [{ organizationId: ctx.orgId, userId, type: n.type, title: n.title, body: n.body, link: n.link, data: json(n.data), dedupeKey: n.dedupeKey ?? null, createdAt: ctx.now }], skipDuplicates: true });
    if (!count) continue;
    await realtime(ctx, { userId }, 'notification', n);
    await emit(ctx, { type: 'push', userId, orgId: ctx.orgId, title: n.title, body: n.body ?? '', link: n.link });
  }
}

/** Data scope. null means the whole organization. */
export const visibleUsers = (ctx: Ctx): string[] | null => (can(ctx, 'scope.all') ? null : can(ctx, 'scope.team') ? ctx.user.memberIds : [ctx.user.id!]);
export function leadScope(ctx: Ctx): Prisma.LeadWhereInput {
  const users = visibleUsers(ctx);
  if (!users) return {};
  const or: Prisma.LeadWhereInput[] = [{ assignedToId: { in: users } }, { deals: { some: { ownerId: { in: users } } } }, { followUps: { some: { assignedToId: { in: users }, status: { in: ['PENDING', 'OVERDUE'] } } } }];
  if (ctx.user.ledTeamIds.length) or.push({ teamId: { in: ctx.user.ledTeamIds } });
  if (can(ctx, 'leads.assign')) or.push({ assignedToId: null, teamId: null });
  if (can(ctx, 'customers.manage')) or.push({ customer: { isNot: null } });
  return { OR: or };
}
/** Narrows a requested employee/team filter to what the caller may see. */
export async function userFilter(ctx: Ctx, q: { userId?: string; teamId?: string }): Promise<string[] | null> {
  const visible = visibleUsers(ctx);
  let wanted: string[] | null = null;
  if (q.userId) wanted = [q.userId];
  else if (q.teamId) {
    const team = await ctx.db.team.findFirst({ where: { id: q.teamId }, include: { members: true } });
    wanted = team ? [...team.members.map((m) => m.userId), ...(team.leaderId ? [team.leaderId] : [])] : [];
  }
  if (!visible) return wanted;
  return wanted ? wanted.filter((x) => visible.includes(x)) : visible;
}
export const showPhone = (ctx: Ctx, e164: string) => (can(ctx, 'leads.view_phone') ? formatPhone(e164) : maskPhone(e164));
export const userLite = { select: { id: true, name: true } } as const;
export const page = <T>(items: T[], total: number, q: { page: number; pageSize: number }) => ({ items, total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)) });
export const paging = (q: { page: number; pageSize: number }) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });
export async function requireUser(ctx: Ctx, userId: string) {
  const u = await ctx.db.user.findFirst({ where: { id: userId, isActive: true }, include: { role: true, teamMember: true, employee: true } });
  if (!u) throw notFound('Employee');
  return u;
}
/** Confirms that ids sent by a client belong to this organization before they are stored as references. */
export async function assertRefs(ctx: Ctx, refs: { serviceId?: string | null; sourceId?: string | null; campaignId?: string | null; teamId?: string | null; shiftId?: string | null; roleId?: string | null; customerId?: string | null }) {
  const where = (id: string) => ({ where: { id }, select: { id: true } });
  const checks: [string, string | null | undefined, (id: string) => Promise<unknown>][] = [
    ['Product or service', refs.serviceId, (id) => ctx.db.service.findFirst(where(id))], ['Enquiry source', refs.sourceId, (id) => ctx.db.leadSource.findFirst(where(id))], ['Campaign', refs.campaignId, (id) => ctx.db.campaign.findFirst(where(id))],
    ['Team', refs.teamId, (id) => ctx.db.team.findFirst(where(id))], ['Shift', refs.shiftId, (id) => ctx.db.shift.findFirst(where(id))], ['Role', refs.roleId, (id) => ctx.db.role.findFirst(where(id))], ['Customer', refs.customerId, (id) => ctx.db.customer.findFirst(where(id))],
  ];
  for (const [name, id, find] of checks) if (id && !(await find(id))) throw notFound(name);
}
