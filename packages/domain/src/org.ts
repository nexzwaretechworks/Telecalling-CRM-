import { createPrisma, Prisma, type PrismaClient } from '@nexzware/database';
import { env, overlayEnv } from '@nexzware/config';
import { ALL_PERMISSIONS, INTEGRATIONS, type IntegrationKind, maskPhone, normalizePhone, PERMISSIONS, resolveRange } from '@nexzware/shared';
import type { auditQuery, integrationInput, organizationInput, OrgSettings, suppressionInput } from '@nexzware/validation';
import type { z } from 'zod';
import { audit, conflict, inTx, invalid, leadScope, need, notFound, page, paging, showPhone, userLite, type Ctx } from './core';
import { decrypt, encrypt } from './crypto';
import { closeAllForLead } from './followups';
import { suppress } from './leads';

export async function getSettings(ctx: Ctx) {
  need(ctx, 'settings.manage');
  const o = await ctx.deps.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
  return { organization: { name: o.name, website: o.website, phone: o.phone, email: o.email, address: o.address, timezone: o.timezone, currency: o.currency, publicKey: o.publicKey }, settings: ctx.settings };
}
export async function saveSettings(ctx: Ctx, s: OrgSettings) {
  need(ctx, 'settings.manage');
  if (s.calling.windowStart >= s.calling.windowEnd) throw invalid('The calling window must end after it starts.', 'calling.windowEnd');
  if (s.followUp.graceMinutes > s.followUp.escalationMinutes) throw invalid('Escalation must come after the grace period.', 'followUp.escalationMinutes');
  // Image stamps change only through upload and remove.
  s = { ...s, branding: { ...s.branding, assets: ctx.settings.branding.assets } };
  await ctx.deps.prisma.organization.update({ where: { id: ctx.orgId }, data: { settings: s as unknown as Prisma.InputJsonValue } });
  await audit(ctx, 'settings.updated', 'Organization', ctx.orgId, ctx.settings, s);
}
export async function saveOrganization(ctx: Ctx, input: z.output<typeof organizationInput>) {
  need(ctx, 'settings.manage');
  const before = await ctx.deps.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
  await ctx.deps.prisma.organization.update({ where: { id: ctx.orgId }, data: input });
  await audit(ctx, 'organization.updated', 'Organization', ctx.orgId, { name: before.name, website: before.website, phone: before.phone, email: before.email, address: before.address, timezone: before.timezone, currency: before.currency }, input);
}

export async function rolesWithPermissions(ctx: Ctx) {
  need(ctx, 'roles.manage');
  const rows = await ctx.db.role.findMany({ include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } }, orderBy: { createdAt: 'asc' } });
  return { catalog: ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSIONS[key] })), roles: rows.map((r) => ({ id: r.id, key: r.key, name: r.name, users: r._count.users, permissions: r.permissions.map((p) => p.permission.key) })) };
}
export async function setRolePermissions(ctx: Ctx, roleId: string, permissions: string[]) {
  need(ctx, 'roles.manage');
  const role = await ctx.db.role.findFirst({ where: { id: roleId }, include: { permissions: { include: { permission: true } } } });
  if (!role) throw notFound('Role');
  if (role.key === 'SUPER_ADMIN') throw conflict('Super Admin always has every permission, so that nobody can be locked out.');
  await inTx(ctx, async (c) => {
    const rows = await c.db.permission.findMany({ where: { key: { in: permissions } } });
    await c.db.rolePermission.deleteMany({ where: { roleId } });
    await c.db.rolePermission.createMany({ data: rows.map((p) => ({ roleId, permissionId: p.id })) });
    await audit(c, 'role.permissions_updated', 'Role', roleId, role.permissions.map((p) => p.permission.key), rows.map((p) => p.key));
  });
}

const KINDS = Object.keys(INTEGRATIONS) as IntegrationKind[], startedAt = new Date();
/** Runs once when the API or the worker starts. Values saved in Settings replace the ones in .env, one integration at a time. */
export async function applyStoredIntegrations() {
  const prisma = createPrisma(env().DATABASE_URL);
  try { await overlayStored(prisma); } catch (e) { console.error('[integrations] stored settings could not be read:', e instanceof Error ? e.message : e); } finally { await prisma.$disconnect(); }
}
async function overlayStored(prisma: PrismaClient) {
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!org) return;
  for (const r of await prisma.integrationSetting.findMany({ where: { organizationId: org.id, enabled: true } })) {
    const def = INTEGRATIONS[r.kind as IntegrationKind];
    if (!def) continue;
    try { overlayEnv({ ...(def.selector ? { [def.selector]: r.provider } : {}), ...(r.config as Record<string, string>), ...(r.secretsEnc ? (JSON.parse(decrypt(r.secretsEnc)) as Record<string, string>) : {}) }); } catch (e) { console.error(`[integrations] ${r.kind} was not applied:`, e instanceof Error ? e.message : e); }
  }
}
/** What is active in this process, next to what is stored. Secrets are write-only. */
export async function integrations(ctx: Ctx) {
  need(ctx, 'integrations.manage');
  const rows = await ctx.db.integrationSetting.findMany(), d = ctx.deps, live = d.env.MESSAGING_LIVE;
  const active: Record<IntegrationKind, { provider: string; mode: 'live' | 'demo' | 'off'; note: string }> = {
    TELEPHONY: { provider: d.telephony.name, mode: d.telephony.isSimulated ? 'demo' : 'live', note: d.telephony.capabilities.note ?? '' },
    WHATSAPP: { provider: d.whatsapp?.name ?? 'none', mode: live && d.whatsapp ? 'live' : 'demo', note: live && d.whatsapp ? 'Messages are delivered.' : 'Sandbox: messages are logged, not delivered.' }, TELEGRAM: { provider: d.telegram?.name ?? 'none', mode: live && d.telegram ? 'live' : 'demo', note: live && d.telegram ? 'Messages are delivered.' : 'Sandbox: messages are logged, not delivered.' },
    STORAGE: { provider: d.storage.name, mode: 'live', note: d.storage.name === 's3' ? 'Files are kept in your private bucket.' : 'Files are kept on this server. Use S3 in production.' }, AI: { provider: d.ai?.name ?? 'built-in parser', mode: d.ai ? 'live' : 'off', note: d.ai ? (d.ai.isExternal ? 'Text is sent to this provider only after the user agrees.' : 'Runs on your own machine.') : 'Commands use the built-in parser. No data leaves the CRM.' },
  };
  return KINDS.map((kind) => { const r = rows.find((x) => x.kind === kind); return { kind, active: active[kind], stored: r ? { provider: r.provider, enabled: r.enabled, config: r.config as Record<string, string>, secretKeys: r.secretsEnc ? Object.keys(JSON.parse(decrypt(r.secretsEnc)) as object) : [], updatedAt: r.updatedAt, restartNeeded: r.updatedAt > startedAt } : null }; });
}
export async function saveIntegration(ctx: Ctx, kind: string, input: z.output<typeof integrationInput>) {
  need(ctx, 'integrations.manage');
  if (!Object.hasOwn(INTEGRATIONS, kind)) throw notFound('Integration');
  const fields = INTEGRATIONS[kind as IntegrationKind].providers.find((p) => p.value === input.provider)?.fields;
  if (!fields) throw invalid('Choose a provider.', 'provider');
  const ok = (o: object, secret: boolean) => Object.keys(o).every((k) => fields.some((f) => f.key === k && Boolean(f.secret) === secret));
  if (!ok(input.config, false) || !ok(input.secrets, true)) throw invalid('Unknown setting for this provider.', 'config');
  const old = await ctx.db.integrationSetting.findFirst({ where: { kind } });
  const secrets = { ...(old?.secretsEnc && old.provider === input.provider ? (JSON.parse(decrypt(old.secretsEnc)) as Record<string, string>) : {}), ...Object.fromEntries(Object.entries(input.secrets).filter(([, v]) => v)) };
  const data = { provider: input.provider, enabled: input.enabled, config: Object.fromEntries(Object.entries(input.config).filter(([, v]) => v)), secretsEnc: Object.keys(secrets).length ? encrypt(JSON.stringify(secrets)) : null };
  await ctx.db.integrationSetting.upsert({ where: { organizationId_kind: { organizationId: ctx.orgId, kind } }, create: { ...data, organizationId: ctx.orgId, kind }, update: data });
  await audit(ctx, 'integration.updated', 'IntegrationSetting', null, undefined, { kind, provider: input.provider, enabled: input.enabled, secretKeys: Object.keys(input.secrets) });
}

export async function auditLogs(ctx: Ctx, q: z.output<typeof auditQuery>) {
  need(ctx, 'audit.view');
  const r = q.range ? resolveRange(q.range, ctx.now, ctx.tz, q.from, q.to) : null;
  const where: Prisma.AuditLogWhereInput = { AND: [q.entity ? { entity: q.entity } : {}, q.actorId ? { actorId: q.actorId } : {}, q.viaAi ? { viaAi: true } : {}, r ? { createdAt: { gte: r.from, lt: r.to } } : {}, q.search ? { OR: [{ action: { contains: q.search, mode: 'insensitive' } }, { actor: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}] };
  const [items, total] = await Promise.all([ctx.db.auditLog.findMany({ where, include: { actor: userLite }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.auditLog.count({ where })]);
  return page(items, total, q);
}

// ---- privacy --------------------------------------------------------------
export async function suppressionList(ctx: Ctx, q: { page: number; pageSize: number; search?: string }) {
  need(ctx, 'privacy.manage');
  const where: Prisma.SuppressionEntryWhereInput = { active: true, ...(q.search ? { phone: { contains: q.search.replace(/\D/g, '') } } : {}) };
  const [items, total] = await Promise.all([ctx.db.suppressionEntry.findMany({ where, include: { createdBy: userLite }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.suppressionEntry.count({ where })]);
  return page(items.map((s) => ({ ...s, phone: showPhone(ctx, s.phone) })), total, q);
}
export async function addSuppression(ctx: Ctx, input: z.output<typeof suppressionInput>) {
  need(ctx, 'privacy.manage');
  const phone = normalizePhone(input.phone)!;
  await inTx(ctx, async (c) => { await suppress(c, phone, 'administrator', input.reason, input.channel); await audit(c, 'suppression.added', 'SuppressionEntry', null, undefined, { phone: maskPhone(phone), channel: input.channel }); });
}
/** Lifts an opt-out after the customer opts in again. The entry stays as a record. */
export async function liftSuppression(ctx: Ctx, id: string, reason: string) {
  need(ctx, 'privacy.manage');
  await inTx(ctx, async (c) => {
    const s = await c.db.suppressionEntry.findFirst({ where: { id, active: true } });
    if (!s) throw notFound('Entry');
    await c.db.suppressionEntry.update({ where: { id }, data: { active: false } });
    if (s.channel === 'VOICE') await c.db.lead.updateMany({ where: { phone: s.phone }, data: { doNotCall: false, consentStatus: 'UNKNOWN' } });
    await c.db.consentRecord.create({ data: { organizationId: c.orgId, phone: s.phone, channel: s.channel, status: 'UNKNOWN', source: 'administrator', text: reason, recordedById: c.user.id } });
    await audit(c, 'suppression.lifted', 'SuppressionEntry', id, undefined, { reason });
  });
}
export const dataRequests = (ctx: Ctx) => { need(ctx, 'privacy.manage'); return ctx.db.dataRequest.findMany({ include: { lead: { select: { id: true, code: true, name: true } }, requestedBy: userLite }, orderBy: { createdAt: 'desc' }, take: 200 }); };
export async function requestErasure(ctx: Ctx, leadId: string, notes?: string) {
  need(ctx, 'leads.edit');
  const lead = await ctx.db.lead.findFirst({ where: { AND: [{ id: leadId }, leadScope(ctx)] } });
  if (!lead) throw notFound('Enquiry');
  if (await ctx.db.dataRequest.count({ where: { leadId, status: 'PENDING' } })) throw conflict('An erasure request is already open for this person.');
  await ctx.db.dataRequest.create({ data: { organizationId: ctx.orgId, leadId, notes, requestedById: ctx.user.id } });
  await audit(ctx, 'privacy.erasure_requested', 'Lead', leadId);
}
/** Replaces personal data with placeholders. Invoices and call statistics stay for legal and reporting needs, without identity. */
export async function completeErasure(ctx: Ctx, id: string) {
  need(ctx, 'privacy.manage');
  const files: string[] = [];
  await inTx(ctx, async (c) => {
    const r = await c.db.dataRequest.findFirst({ where: { id, status: 'PENDING' }, include: { lead: { include: { customer: { include: { invoices: true } } } } } });
    if (!r?.lead) throw notFound('Open request');
    const l = r.lead;
    if (l.customer?.invoices.some((i) => ['ISSUED', 'PARTIALLY_PAID'].includes(i.status))) throw conflict('Settle or cancel the open invoices first.');
    await suppress(c, l.phone, 'erasure', 'Data erasure request');
    await closeAllForLead(c, l.id, 'Data erased');
    const gone = `erased-${l.code}`, blank = { email: null, address: null };
    await c.db.lead.update({ where: { id: l.id }, data: { ...blank, name: 'Erased person', company: null, phone: gone, altPhone: null, city: null, state: null, remarks: null, customFields: {}, utm: Prisma.DbNull, archivedAt: c.now } });
    if (l.customer) await c.db.customer.update({ where: { id: l.customer.id }, data: { ...blank, name: 'Erased person', company: null, phone: gone, notes: null, status: 'INACTIVE' } });
    await c.db.leadActivity.updateMany({ where: { leadId: l.id }, data: { body: null, meta: Prisma.DbNull } });
    await c.db.callLog.updateMany({ where: { leadId: l.id }, data: { phone: gone, summary: null } });
    await c.db.callDisposition.updateMany({ where: { leadId: l.id }, data: { notes: null } });
    await c.db.followUp.updateMany({ where: { leadId: l.id }, data: { notes: null, completionRemarks: null } });
    await c.db.communicationLog.updateMany({ where: { leadId: l.id }, data: { toAddress: gone, subject: null, body: 'Erased' } });
    await c.db.consentRecord.updateMany({ where: { leadId: l.id }, data: { phone: gone, text: null } });
    for (const a of await c.db.attachment.findMany({ where: { leadId: l.id } })) files.push(a.storageKey);
    for (const x of await c.db.callRecording.findMany({ where: { call: { leadId: l.id } } })) if (x.storageKey) files.push(x.storageKey);
    await c.db.attachment.deleteMany({ where: { leadId: l.id } });
    await c.db.callRecording.deleteMany({ where: { call: { leadId: l.id } } });
    await c.db.$executeRaw`SELECT set_config('app.allow_purge', 'on', true)`;
    await c.db.$executeRaw`UPDATE audit_logs SET before = NULL, after = NULL WHERE organization_id = ${c.orgId}::uuid AND entity = 'Lead' AND entity_id = ${l.id}`;
    await c.db.$executeRaw`UPDATE follow_up_history SET note = NULL WHERE organization_id = ${c.orgId}::uuid AND follow_up_id IN (SELECT id FROM follow_ups WHERE lead_id = ${l.id}::uuid)`;
    await c.db.$executeRaw`SELECT set_config('app.allow_purge', 'off', true)`;
    await c.db.dataRequest.update({ where: { id }, data: { status: 'COMPLETED', completedAt: c.now } });
    await audit(c, 'privacy.erasure_completed', 'DataRequest', id);
  });
  for (const f of files) await ctx.deps.storage.remove(f).catch((e: unknown) => console.error('[privacy] file removal failed', f, e));
}
