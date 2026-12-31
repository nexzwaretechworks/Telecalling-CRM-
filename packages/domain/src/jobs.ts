import { Queue, type ConnectionOptions } from 'bullmq';
import IORedis from 'ioredis';
import { createAiProvider } from '@nexzware/ai';
import { env as loadEnv, type Env } from '@nexzware/config';
import { createPrisma } from '@nexzware/database';
import { TelegramProvider } from '@nexzware/telegram';
import { ExotelProvider, MockTelephonyProvider } from '@nexzware/telephony';
import { moduleOn } from '@nexzware/shared';
import { WhatsAppProvider } from '@nexzware/whatsapp';
import { archiveRecordings, sweepStaleCalls } from './calls';
import { sweepCampaigns } from './campaigns';
import { systemCtx, type Deps, type Effect } from './core';
import { sweepInactiveDeals } from './deals';
import { createStorage } from './storage';

export const QUEUES = { reminders: 'nx-reminders', simulator: 'nx-simulator', messages: 'nx-messages', maintenance: 'nx-maintenance' } as const;
export const EVENTS_CHANNEL = 'nx:events';
export const redisConnection = (url: string) => new IORedis(url, { maxRetriesPerRequest: null });

export function createProviders(e: Env) {
  return {
    telephony: e.TELEPHONY_PROVIDER === 'exotel' ? new ExotelProvider({ apiKey: e.TELEPHONY_API_KEY!, apiToken: e.TELEPHONY_API_SECRET!, accountSid: e.TELEPHONY_ACCOUNT_ID!, callerId: e.TELEPHONY_CALLER_ID!, webhookSecret: e.TELEPHONY_WEBHOOK_SECRET!, callbackBase: e.API_URL, host: e.TELEPHONY_API_HOST }) : new MockTelephonyProvider(),
    whatsapp: e.WHATSAPP_ACCESS_TOKEN && e.WHATSAPP_PHONE_NUMBER_ID ? new WhatsAppProvider({ accessToken: e.WHATSAPP_ACCESS_TOKEN, phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID }) : null,
    telegram: e.TELEGRAM_BOT_TOKEN ? new TelegramProvider({ botToken: e.TELEGRAM_BOT_TOKEN }) : null, ai: createAiProvider(e), storage: createStorage(e),
  };
}
/** Real wiring for the API and the worker: PostgreSQL, Redis, queues and providers. */
export function createDeps() {
  const e = loadEnv(), redis = redisConnection(e.REDIS_URL), connection = redis as unknown as ConnectionOptions;
  const keep = { removeOnComplete: { age: 3600, count: 1000 }, removeOnFail: { age: 7 * 86_400 } };
  const q = { reminders: new Queue(QUEUES.reminders, { connection, defaultJobOptions: { ...keep, attempts: 5, backoff: { type: 'exponential', delay: 2000 } } }), simulator: new Queue(QUEUES.simulator, { connection, defaultJobOptions: keep }), messages: new Queue(QUEUES.messages, { connection, defaultJobOptions: { ...keep, attempts: 4, backoff: { type: 'exponential', delay: 5000 } } }), maintenance: new Queue(QUEUES.maintenance, { connection, defaultJobOptions: keep }) };
  const run = async (fx: Effect) => {
    switch (fx.type) {
      case 'realtime': await redis.publish(EVENTS_CHANNEL, JSON.stringify(fx.event)); break;
      case 'reminders':
        for (const id of fx.cancel) await q.reminders.remove(`r-${id}`).catch(() => 0); // an active job re-checks the database anyway
        for (const r of fx.schedule) await q.reminders.add('reminder', { id: r.id }, { jobId: `r-${r.id}`, delay: Math.max(0, r.fireAt.getTime() - Date.now()) });
        break;
      case 'simulate': await q.simulator.add('event', { ...fx.event, delayMs: undefined }, { delay: fx.event.delayMs }); break;
      case 'deliver': await q.messages.add('deliver', { id: fx.communicationId, orgId: fx.orgId }); break;
      case 'push': if (e.VAPID_PUBLIC_KEY) await q.messages.add('push', fx); break;
    }
  };
  const deps: Deps = { prisma: createPrisma(e.DATABASE_URL), env: e, now: () => new Date(), ...createProviders(e), runEffects: async (all) => { for (const fx of all) await run(fx); }, cache: { get: (k) => redis.get(k), set: (k, v, ttl) => redis.set(k, v, 'EX', ttl) } };
  return { deps, redis, queues: q, close: async () => { await Promise.all(Object.values(q).map((x) => x.close())); redis.disconnect(); await deps.prisma.$disconnect(); } };
}

export { sendPush } from './push';
/** Every 10 minutes: campaigns, quiet deals, expired quotations and stale calls, for the modules that are on. */
export async function runMaintenance(deps: Deps) {
  await sweepStaleCalls(deps);
  await archiveRecordings(deps).catch((e: unknown) => console.error('[recordings] archive run failed', e));
  for (const o of await deps.prisma.organization.findMany({ select: { id: true } })) {
    const ctx = await systemCtx(deps, o.id), m = ctx.settings.modules;
    // Switched-off modules do no background work. Their records wait untouched until the module is turned on again.
    if (moduleOn(m, 'campaigns')) await sweepCampaigns(ctx);
    if (moduleOn(m, 'pipeline')) await sweepInactiveDeals(ctx);
    if (moduleOn(m, 'quotations')) await ctx.db.quotation.updateMany({ where: { status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT'] }, expiresAt: { lte: ctx.now } }, data: { status: 'EXPIRED' } });
  }
}
/** Daily: applies the retention periods from Settings. */
export async function runRetention(deps: Deps) {
  for (const o of await deps.prisma.organization.findMany({ select: { id: true } })) {
    const ctx = await systemCtx(deps, o.id), r = ctx.settings.retention, ago = (d: number) => new Date(ctx.now.getTime() - d * 86_400_000);
    // Recordings are deleted only after an administrator approves it (Settings → Data retention, off by default). Then the
    // period applies to old recordings too, so shortening it frees disk space the next night.
    if (r.deleteOldRecordings) for (let round = 0; round < 50; round++) {
      const batch = await ctx.db.callRecording.findMany({ where: { OR: [{ deleteAfter: { lte: ctx.now } }, { createdAt: { lt: ago(r.recordingDays) } }] }, take: 500 });
      for (const x of batch) { if (x.storageKey) await deps.storage.remove(x.storageKey).catch(() => undefined); await ctx.db.callRecording.delete({ where: { id: x.id } }); }
      if (batch.length < 500) break;
    }
    await ctx.db.notification.deleteMany({ where: { createdAt: { lt: ago(r.notificationDays) } } });
    await ctx.db.session.deleteMany({ where: { expiresAt: { lt: ago(7) } } });
    await ctx.db.lead.updateMany({ where: { status: { in: ['CLOSED', 'NOT_INTERESTED'] }, archivedAt: null, updatedAt: { lt: ago(r.closedLeadDays) } }, data: { archivedAt: ctx.now } });
  }
}
