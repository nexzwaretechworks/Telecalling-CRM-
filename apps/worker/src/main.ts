import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';
import { alerts, calls, createDeps, followUps, org, messaging, QUEUES, redisConnection, runMaintenance, runRetention, sendPush, type SimEvent } from '@nexzware/domain';

async function main() {
  await org.applyStoredIntegrations();
  const { deps, queues, close } = createDeps(), connection = redisConnection(deps.env.REDIS_URL) as unknown as ConnectionOptions;
  const workers = [
    new Worker(QUEUES.reminders, async (j: Job<{ id: string }>) => followUps.processReminder(deps, j.data.id), { connection, concurrency: 5 }),
    new Worker(QUEUES.simulator, async (j: Job<Omit<SimEvent, 'delayMs'>>) => calls.applyEvent(deps, j.data.orgId, { ...j.data, occurredAt: deps.now() }), { connection, concurrency: 20 }),
    new Worker(QUEUES.messages, async (j: Job) => {
      if (j.name === 'deliver') await messaging.deliver(deps, j.data.orgId, j.data.id, j.attemptsMade + 1 >= (j.opts.attempts ?? 1));
      else if (j.name === 'push') await sendPush(deps, j.data);
    }, { connection, concurrency: 5 }),
    new Worker(QUEUES.maintenance, async (j: Job) => {
      if (j.name === 'sweep') return followUps.sweepReminders(deps);
      if (j.name === 'housekeeping') return runMaintenance(deps);
      if (j.name === 'alerts') return alerts.runAlerts(deps);
      return runRetention(deps);
    }, { connection }),
  ];
  for (const w of workers) { w.on('failed', (j, e) => console.error(`[worker] ${w.name}/${j?.name} failed:`, e.message)); w.on('error', (e) => console.error('[worker]', e.message)); }
  // PostgreSQL is the source of truth. The sweep delivers anything a lost job, a Redis restart or downtime left behind.
  const recovered = await followUps.sweepReminders(deps);
  await calls.sweepStaleCalls(deps);
  await queues.maintenance.upsertJobScheduler('sweep', { every: 15_000 }, { name: 'sweep' });
  await queues.maintenance.upsertJobScheduler('housekeeping', { every: 600_000 }, { name: 'housekeeping' });
  // Automated alerts: every minute. Report times, thresholds and on/off switches come from Settings → Alerts.
  await queues.maintenance.upsertJobScheduler('alerts', { every: 60_000 }, { name: 'alerts' });
  await queues.maintenance.upsertJobScheduler('retention', { pattern: '30 2 * * *', tz: deps.env.DEFAULT_TIMEZONE }, { name: 'retention' });
  console.log(`Worker ready. ${recovered} reminder(s) recovered.`);
  // Health check for Docker: the file is refreshed only while Redis and PostgreSQL answer.
  const beat = async () => { try { await Promise.all([(connection as unknown as { ping: () => Promise<string> }).ping(), deps.prisma.$queryRaw`SELECT 1`]); await writeFile(join(tmpdir(), 'nx-worker-heartbeat'), String(Date.now())); } catch (e) { console.error('[worker] health check failed:', (e as Error).message); } };
  await beat(); setInterval(() => void beat(), 30_000).unref();
  const stop = async () => { await Promise.all(workers.map((w) => w.close())); await close(); process.exit(0); };
  process.on('SIGTERM', () => void stop()); process.on('SIGINT', () => void stop());
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
