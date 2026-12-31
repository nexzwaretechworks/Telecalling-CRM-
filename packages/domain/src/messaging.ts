import { brand } from './brand';
import type { Channel, Prisma } from '@nexzware/database';
import type { sendMessageInput, templateInput } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, audit, conflict, emit, inTx, need, notFound, page, paging, showPhone, systemCtx, userLite, visibleUsers, type Ctx, type Deps } from './core';
import { getLead, isSuppressed } from './leads';
import { quotation } from './sales';

// Messages go out by WhatsApp or Telegram. EMAIL and SMS stay in the database enum only for old records.
type MsgChannel = 'WHATSAPP' | 'TELEGRAM';
export const templates = (ctx: Ctx) => ctx.db.messageTemplate.findMany({ where: { isActive: true }, orderBy: [{ channel: 'asc' }, { name: 'asc' }] });
export async function saveTemplate(ctx: Ctx, input: z.output<typeof templateInput>, id?: string) {
  need(ctx, 'templates.manage');
  if (id && !(await ctx.db.messageTemplate.findFirst({ where: { id } }))) throw notFound('Template');
  const t = id ? await ctx.db.messageTemplate.update({ where: { id }, data: input }) : await ctx.db.messageTemplate.create({ data: { ...input, organizationId: ctx.orgId } });
  await audit(ctx, 'template.saved', 'MessageTemplate', t.id, undefined, input);
  return t;
}
/** Real delivery needs three things: MESSAGING_LIVE=true, a configured provider for the channel and an eligible customer. */
export function channelMode(deps: Deps, ch: MsgChannel): { live: boolean; provider: string } {
  const on = deps.env.MESSAGING_LIVE;
  if (ch === 'WHATSAPP') return { live: on && Boolean(deps.whatsapp), provider: on && deps.whatsapp ? deps.whatsapp.name : 'sandbox' };
  return { live: on && Boolean(deps.telegram), provider: on && deps.telegram ? deps.telegram.name : 'sandbox' };
}
export const channels = (ctx: Ctx) => (['WHATSAPP', 'TELEGRAM'] as const).map((channel) => ({ channel, ...channelMode(ctx.deps, channel) }));

export async function send(ctx: Ctx, input: z.output<typeof sendMessageInput>) {
  need(ctx, 'messages.send');
  const lead = await getLead(ctx, input.leadId);
  if (await isSuppressed(ctx, lead.phone, input.channel)) throw conflict(`This customer has opted out of ${input.channel.toLowerCase()} messages.`);
  if (lead.consentStatus === 'WITHDRAWN' || lead.consentStatus === 'DENIED') throw conflict('This customer has not consented to messages.');
  const to = input.channel === 'TELEGRAM' ? (lead.customFields as Record<string, string>)?.telegramChatId ?? (channelMode(ctx.deps, 'TELEGRAM').live ? null : lead.phone) : lead.phone;
  if (!to) throw conflict('This customer has not opened a Telegram chat with your bot. Add their chat id as the custom field "telegramChatId".');
  const mode = channelMode(ctx.deps, input.channel);
  if (mode.live && lead.consentStatus !== 'GRANTED') throw conflict('Record the customer’s consent before you send real messages.');
  if (input.quotationId) { const q = await quotation(ctx, input.quotationId); if (q.leadId !== lead.id) throw notFound('Quotation'); if (!['APPROVED', 'SENT', 'ACCEPTED'].includes(q.status)) throw conflict('Only an approved quotation can be sent.'); }
  const first = lead.name.split(' ')[0];
  const b = await brand(ctx), course = lead.serviceId ? (await ctx.db.service.findFirst({ where: { id: lead.serviceId }, select: { name: true } }))?.name ?? '' : '';
  const values: Record<string, string> = { name: lead.name, first_name: first, company: lead.company ?? '', college: lead.company ?? '', course: course || (lead.customProduct ?? ''), product: course || (lead.customProduct ?? ''), agent: ctx.user.name, org_name: b.name, org_product: b.productName, org_phone: b.phone, org_telegram: b.telegram, org_email: b.email, org_website: b.website, org_address: b.address };
  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => values[k] ?? m);
  return inTx(ctx, async (c) => {
    const m = await c.db.communicationLog.create({ data: { organizationId: c.orgId, leadId: lead.id, channel: input.channel, toAddress: to, subject: input.subject ? fill(input.subject) : null, body: fill(input.body), provider: mode.provider, isSandbox: !mode.live, sentById: c.user.id } });
    if (input.quotationId) await c.db.quotation.updateMany({ where: { id: input.quotationId, status: 'APPROVED' }, data: { status: 'SENT', sentAt: c.now } });
    await activity(c, lead.id, 'MESSAGE', `${input.channel === 'WHATSAPP' ? 'WhatsApp message' : 'Telegram message'}${mode.live ? '' : ' (sandbox)'}`, m.subject ?? m.body.slice(0, 200), { communicationId: m.id, quotationId: input.quotationId });
    await emit(c, { type: 'deliver', communicationId: m.id, orgId: c.orgId });
    return m;
  });
}
/** Runs in the worker. Throws on a provider failure so that the queue retries with back-off. */
export async function deliver(deps: Deps, orgId: string, id: string, lastAttempt: boolean) {
  const ctx = await systemCtx(deps, orgId);
  const m = await ctx.db.communicationLog.findFirst({ where: { id }, include: { lead: true } });
  if (!m || !['QUEUED', 'FAILED'].includes(m.status)) return;
  const attempts = m.attempts + 1;
  try {
    let messageId = `sandbox-${m.id}`;
    if (!m.isSandbox) {
      if (m.channel !== 'WHATSAPP' && m.channel !== 'TELEGRAM') { await ctx.db.communicationLog.update({ where: { id }, data: { status: 'FAILED', attempts, error: 'This channel is no longer available' } }); return; }
      if (await isSuppressed(ctx, m.lead.phone, m.channel)) { await ctx.db.communicationLog.update({ where: { id }, data: { status: 'BLOCKED', error: 'Customer opted out' } }); return; }
      messageId = (m.channel === 'WHATSAPP' ? await deps.whatsapp!.send(m.toAddress, m.body) : await deps.telegram!.send(m.toAddress, m.body)).id;
    }
    await ctx.db.communicationLog.update({ where: { id }, data: { status: 'SENT', attempts, sentAt: ctx.now, providerMessageId: messageId, error: null } });
  } catch (e) {
    await ctx.db.communicationLog.update({ where: { id }, data: { status: lastAttempt ? 'FAILED' : 'QUEUED', attempts, error: e instanceof Error ? e.message.slice(0, 500) : 'Unknown error' } });
    throw e;
  }
}
export async function retry(ctx: Ctx, id: string) {
  need(ctx, 'messages.send');
  const { count } = await ctx.db.communicationLog.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'QUEUED' } });
  if (!count) throw conflict('Only a failed message can be retried.');
  await emit(ctx, { type: 'deliver', communicationId: id, orgId: ctx.orgId });
}
export async function list(ctx: Ctx, q: { page: number; pageSize: number; search?: string; channel?: string; status?: string; leadId?: string }) {
  need(ctx, 'messages.view');
  const v = visibleUsers(ctx);
  const where: Prisma.CommunicationLogWhereInput = { AND: [v ? { OR: [{ sentById: { in: v } }, { lead: { assignedToId: { in: v } } }] } : {}, q.channel ? { channel: q.channel as Channel } : {}, q.status ? { status: q.status as 'SENT' } : {}, q.leadId ? { leadId: q.leadId } : {}, q.search ? { OR: [{ body: { contains: q.search, mode: 'insensitive' } }, { lead: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}] };
  const [items, total] = await Promise.all([ctx.db.communicationLog.findMany({ where, include: { lead: { select: { id: true, name: true, company: true } }, sentBy: userLite }, orderBy: { createdAt: 'desc' }, ...paging(q) }), ctx.db.communicationLog.count({ where })]);
  return page(items.map((m) => ({ ...m, toAddress: m.channel === 'EMAIL' ? m.toAddress : showPhone(ctx, m.toAddress) })), total, q); // old email records keep their address
}
