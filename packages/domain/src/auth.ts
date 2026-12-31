import { brandFrom } from './brand';
import argon2 from 'argon2';
import { forOrganization } from '@nexzware/database';
import type { z } from 'zod';
import type { changePasswordInput, loginInput, profileInput } from '@nexzware/validation';
import { COMPANY, normalizePhone } from '@nexzware/shared';
import { audit, buildCtx, DomainError, inTx, invalid, type Ctx, type Deps } from './core';
import { decrypt, encrypt, newTotpSecret, randomToken, sha256, verifyTotp } from './crypto';

export const hashPassword = (p: string) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
const MAX_FAILURES = 5, LOCK_MINUTES = 15;
let decoy: string | undefined;

/** Sign in with an email address or an employee ID such as EMP-00001. */
async function findLogin(deps: Deps, login: string) {
  const v = login.trim();
  if (v.includes('@')) return deps.prisma.user.findUnique({ where: { email: v.toLowerCase() } });
  // Employee IDs are unique per company only: an ID that matches in two companies signs in nobody.
  const emp = await deps.prisma.employee.findMany({ where: { code: { equals: v, mode: 'insensitive' } }, select: { userId: true }, take: 2 });
  return emp.length === 1 ? deps.prisma.user.findUnique({ where: { id: emp[0]!.userId } }) : null;
}
export async function login(deps: Deps, input: z.output<typeof loginInput>, meta: { ip?: string; userAgent?: string }) {
  const user = await findLogin(deps, input.email);
  const now = deps.now();
  const bad = () => new DomainError(401, 'BAD_CREDENTIALS', 'The email or password is not correct.');
  if (!user || !user.isActive) { decoy ??= await hashPassword('decoy-password-1'); await argon2.verify(decoy, input.password); throw bad(); }
  if (user.lockedUntil && user.lockedUntil > now) throw new DomainError(429, 'LOCKED', `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.`);
  const fail = async () => {
    const n = user.failedLogins + 1;
    await deps.prisma.user.update({ where: { id: user.id }, data: { failedLogins: n >= MAX_FAILURES ? 0 : n, lockedUntil: n >= MAX_FAILURES ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null } });
  };
  if (!(await argon2.verify(user.passwordHash, input.password))) { await fail(); throw bad(); }
  if (user.mfaEnabled) {
    if (!input.code) throw new DomainError(401, 'MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app.');
    if (!verifyTotp(decrypt(user.mfaSecret!), input.code)) { await fail(); throw new DomainError(401, 'MFA_INVALID', 'That code is not valid. Try the current one.'); }
  }
  return { ...(await createSession(deps, user.id, user.organizationId, meta)), remember: input.remember };
}

export async function createSession(deps: Deps, userId: string, orgId: string, meta: { ip?: string; userAgent?: string }) {
  const ctx = await buildCtx(deps, orgId, userId, { ip: meta.ip });
  const token = randomToken(), csrfToken = randomToken(24);
  const expiresAt = new Date(ctx.now.getTime() + ctx.settings.security.sessionHours * 3_600_000);
  await ctx.db.session.create({ data: { organizationId: orgId, userId, tokenHash: sha256(token), csrfToken, expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300), lastSeenAt: ctx.now } });
  await ctx.db.user.update({ where: { id: userId }, data: { lastLoginAt: ctx.now, failedLogins: 0, lockedUntil: null } });
  await audit(ctx, 'auth.login', 'User', userId);
  return { token, csrfToken, expiresAt };
}

/** Resolves a session cookie. Returns null when it is unknown, expired, revoked or idle for too long. */
export async function resolveSession(deps: Deps, token: string, ip?: string) {
  const s = await deps.prisma.session.findUnique({ where: { tokenHash: sha256(token) } });
  const now = deps.now();
  if (!s || s.revokedAt || s.expiresAt <= now) return null;
  const ctx = await buildCtx(deps, s.organizationId, s.userId, { ip }).catch(() => null);
  if (!ctx || now.getTime() - s.lastSeenAt.getTime() > ctx.settings.security.idleMinutes * 60_000) return null;
  if (now.getTime() - s.lastSeenAt.getTime() > 60_000) await deps.prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: now } });
  return { ctx, sessionId: s.id, csrfToken: s.csrfToken };
}
export async function revokeSession(ctx: Ctx, sessionId: string) {
  const { count } = await ctx.db.session.updateMany({ where: { id: sessionId, userId: ctx.user.id!, revokedAt: null }, data: { revokedAt: ctx.now } });
  if (count) await audit(ctx, 'auth.session_revoked', 'Session', sessionId);
  return { revoked: count };
}
export const listSessions = (ctx: Ctx) => ctx.db.session.findMany({ where: { userId: ctx.user.id!, revokedAt: null, expiresAt: { gt: ctx.now } }, select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true }, orderBy: { lastSeenAt: 'desc' } });

export async function changePassword(ctx: Ctx, input: z.output<typeof changePasswordInput>, keepSessionId: string) {
  const u = await ctx.db.user.findUniqueOrThrow({ where: { id: ctx.user.id! } });
  if (!(await argon2.verify(u.passwordHash, input.current))) throw invalid('Your current password is not correct.', 'current');
  await ctx.db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(input.next) } });
  await ctx.db.session.updateMany({ where: { userId: u.id, id: { not: keepSessionId }, revokedAt: null }, data: { revokedAt: ctx.now } });
  await audit(ctx, 'auth.password_changed', 'User', u.id);
}
export async function updateProfile(ctx: Ctx, input: z.output<typeof profileInput>) {
  await ctx.db.user.update({ where: { id: ctx.user.id! }, data: { ...input, phone: input.phone === undefined ? undefined : normalizePhone(input.phone) } });
}
export async function startMfa(ctx: Ctx) {
  const secret = newTotpSecret();
  await ctx.db.user.update({ where: { id: ctx.user.id! }, data: { mfaSecret: encrypt(secret), mfaEnabled: false } });
  return { secret, uri: `otpauth://totp/${encodeURIComponent(`${COMPANY.productName}:${ctx.user.email}`)}?secret=${secret}&issuer=${encodeURIComponent(COMPANY.productName)}` };
}
export async function toggleMfa(ctx: Ctx, code: string, enable: boolean) {
  const u = await ctx.db.user.findUniqueOrThrow({ where: { id: ctx.user.id! } });
  if (!u.mfaSecret || !verifyTotp(decrypt(u.mfaSecret), code)) throw invalid('That code is not valid. Try the current one.', 'code');
  await inTx(ctx, async (c) => {
    await c.db.user.update({ where: { id: u.id }, data: enable ? { mfaEnabled: true } : { mfaEnabled: false, mfaSecret: null } });
    await audit(c, enable ? 'auth.mfa_enabled' : 'auth.mfa_disabled', 'User', u.id);
  });
}
export async function me(ctx: Ctx) {
  const [u, org, unread] = await Promise.all([
    ctx.db.user.findUniqueOrThrow({ where: { id: ctx.user.id! }, include: { employee: true, teamMember: { include: { team: true } } } }),
    ctx.deps.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } }),
    ctx.db.notification.count({ where: { userId: ctx.user.id!, readAt: null } }),
  ]);
  const t = ctx.deps.telephony;
  return {
    user: { id: u.id, name: u.name, email: u.email, phone: u.phone, role: ctx.user.role, roleName: ctx.user.roleName, theme: u.theme, soundAlerts: u.soundAlerts, pushDetails: u.pushDetails, timezone: u.timezone, mfaEnabled: u.mfaEnabled, team: u.teamMember?.team.name ?? null, status: u.employee?.status ?? 'OFFLINE', serviceIds: u.employee?.serviceIds ?? [] },
    permissions: [...ctx.user.permissions], modulesOff: ctx.user.modulesOff, organization: { name: org.name, timezone: org.timezone, currency: org.currency }, brand: (({ gstin: _g, ...b }) => b)(brandFrom(org, ctx.settings)), unread,
    telephony: { provider: t.name, isSimulated: t.isSimulated, connected: !(t.isSimulated && ctx.deps.env.NODE_ENV === 'production'), capabilities: t.capabilities }, followUp: ctx.settings.followUp, enquiry: ctx.settings.enquiry, ai: { provider: ctx.deps.ai?.name ?? null, isExternal: ctx.deps.ai?.isExternal ?? false, canTranscribe: ctx.deps.ai?.canTranscribe ?? false },
    messagingLive: ctx.deps.env.MESSAGING_LIVE, vapidPublicKey: ctx.deps.env.VAPID_PUBLIC_KEY ?? null,
  };
}
/** Development only: the role picker on the sign-in page. */
export async function demoAccounts(deps: Deps) {
  if (!deps.env.DEMO_LOGIN || deps.env.NODE_ENV === 'production') return [];
  const org = await deps.prisma.organization.findFirst({ where: { slug: 'nexzware' } });
  if (!org) return [];
  return forOrganization(deps.prisma, org.id).user.findMany({ where: { email: { endsWith: '@demo.nexzware.local' } }, select: { id: true, name: true, email: true, role: { select: { key: true, name: true } } }, orderBy: { createdAt: 'asc' } });
}
export async function demoLogin(deps: Deps, userId: string, meta: { ip?: string; userAgent?: string }) {
  const account = (await demoAccounts(deps)).find((a) => a.id === userId);
  if (!account) throw new DomainError(404, 'NOT_FOUND', 'Demo sign-in is not available.');
  const u = await deps.prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return createSession(deps, u.id, u.organizationId, meta);
}

// ---- password reset --------------------------------------------------------
const RESET_MINUTES = 60;
/**
 * An administrator creates a one-time link for an employee who forgot their password and hands it over in person or by
 * phone. The link works once, for an hour. Only a hash of it is stored.
 */
export async function issueReset(ctx: Ctx, userId: string) {
  if (!ctx.user.permissions.has('employees.manage')) throw new DomainError(403, 'FORBIDDEN', 'Only an administrator can create a password reset link.');
  const u = await ctx.db.user.findFirst({ where: { id: userId } });
  if (!u) throw new DomainError(404, 'NOT_FOUND', 'Employee not found.');
  if (u.id === ctx.user.id) throw invalid('Change your own password from your profile.');
  const token = randomToken(32), expiresAt = new Date(ctx.now.getTime() + RESET_MINUTES * 60_000);
  await ctx.db.passwordReset.updateMany({ where: { userId: u.id, usedAt: null }, data: { usedAt: ctx.now } });
  await ctx.db.passwordReset.create({ data: { organizationId: ctx.orgId, userId: u.id, tokenHash: sha256(token), expiresAt, createdById: ctx.user.id, createdAt: ctx.now } });
  await audit(ctx, 'auth.reset_issued', 'User', u.id);
  return { url: `${ctx.deps.env.APP_URL.replace(/\/$/, '')}/reset-password?token=${token}`, expiresAt };
}
export async function checkReset(deps: Deps, token: string) {
  const r = await deps.prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { select: { name: true, isActive: true } } } });
  if (!r || r.usedAt || r.expiresAt <= deps.now() || !r.user.isActive) throw new DomainError(410, 'RESET_EXPIRED', 'This reset link has expired or was already used. Ask your administrator for a new one.');
  return r;
}
export async function resetPassword(deps: Deps, token: string, password: string) {
  const r = await checkReset(deps, token);
  const ctx = await buildCtx(deps, r.organizationId, r.userId);
  await inTx(ctx, async (c) => {
    const { count } = await c.db.passwordReset.updateMany({ where: { id: r.id, usedAt: null }, data: { usedAt: c.now } });
    if (!count) throw new DomainError(410, 'RESET_EXPIRED', 'This reset link was already used.');
    await c.db.user.update({ where: { id: r.userId }, data: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null } });
    await c.db.session.updateMany({ where: { userId: r.userId, revokedAt: null }, data: { revokedAt: c.now } });
    await audit(c, 'auth.password_reset', 'User', r.userId);
  });
  return { ok: true };
}
/** "Forgot password" on the sign-in page. Email is off, so administrators are told in the app. The answer never reveals whether the account exists. */
export async function forgotPassword(deps: Deps, login: string) {
  const u = await findLogin(deps, login);
  if (!u || !u.isActive) return { ok: true };
  const db = forOrganization(deps.prisma, u.organizationId), now = deps.now();
  const admins = await db.user.findMany({ where: { isActive: true, id: { not: u.id }, role: { permissions: { some: { permission: { key: 'employees.manage' } } } } }, select: { id: true } });
  const key = `forgot:${u.id}:${now.toISOString().slice(0, 13)}`;
  for (const a of admins) {
    if (await db.notification.findFirst({ where: { userId: a.id, dedupeKey: key } })) continue;
    await db.notification.create({ data: { organizationId: u.organizationId, userId: a.id, type: 'PASSWORD_RESET_REQUEST', title: `${u.name} asked for a password reset`, body: 'Open Employees, choose the employee and create a reset link.', link: '/employees', dedupeKey: key, createdAt: now } });
  }
  return { ok: true };
}
