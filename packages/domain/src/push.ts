import { COMPANY } from '@nexzware/shared';
import type { Env } from '@nexzware/config';
import webpush from 'web-push';
import { can, invalid, type Ctx, type Deps } from './core';

/**
 * Browser push (Web Push with VAPID).
 * The private key stays on the server: only the public key ever leaves it, through status().
 */

// Push services of the major browsers. A subscription must point at one of them, so the server never posts to an arbitrary address.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/];
export function checkEndpoint(endpoint: string) {
  let u: URL;
  try { u = new URL(endpoint); } catch { throw invalid('This is not a push address.', 'endpoint'); }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !PUSH_HOSTS.some((h) => h.test(u.hostname))) throw invalid('This browser uses a push service the CRM does not accept.', 'endpoint');
}

let applied: string | null = null;
/** Applies the VAPID keys once. Returns why push cannot work, or null when it can. */
function vapid(e: Env): 'missing' | 'invalid' | null {
  if (!e.VAPID_PUBLIC_KEY || !e.VAPID_PRIVATE_KEY) return 'missing';
  const subject = e.VAPID_SUBJECT || e.APP_URL, key = `${e.VAPID_PUBLIC_KEY}|${subject}`;
  if (applied === key) return null;
  try { webpush.setVapidDetails(subject, e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY); applied = key; return null; } catch { return 'invalid'; }
}
/** True when browsers will allow push from APP_URL: https, or plain http on this computer only. */
export const secureOrigin = (appUrl: string) => appUrl.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(appUrl);

export interface PushPayload { userId: string; title: string; body: string; link?: string; tag?: string }
/** Keeps only the kind of alert, for example "Overdue" from "Overdue: Priya, ABC College". */
export function privateText(title: string) {
  const kind = title.includes(':') ? title.slice(0, title.indexOf(':')).trim() : 'New notification';
  return { title: kind || 'New notification', body: `Open ${COMPANY.productName} to see the details.` };
}
export interface PushResult { sent: number; failed: number; removed: number; errors: string[] }
// The push service says the subscription can never work again: unknown, expired, malformed, or made with other VAPID keys.
const GONE = new Set([400, 403, 404, 410]);
const MAX_FAILURES = 10;

/** Sends to every browser the person turned on. Removes subscriptions that are gone or keep failing. */
export async function sendPush(deps: Deps, p: PushPayload): Promise<PushResult> {
  const r: PushResult = { sent: 0, failed: 0, removed: 0, errors: [] };
  if (vapid(deps.env)) return r;
  // Lock screens show notifications to anyone nearby. Unless the person opted in, student names and notes stay out of the payload.
  const user = await deps.prisma.user.findUnique({ where: { id: p.userId }, select: { pushDetails: true } });
  const shown = user?.pushDetails || p.tag === 'nx-test' ? { title: p.title, body: p.body } : privateText(p.title);
  const payload = JSON.stringify({ ...shown, link: p.link ?? '/overview', tag: p.tag });
  for (const s of await deps.prisma.pushSubscription.findMany({ where: { userId: p.userId } })) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys as { p256dh: string; auth: string } }, payload, { TTL: 86_400, urgency: 'high', timeout: 10_000 });
      await deps.prisma.pushSubscription.updateMany({ where: { id: s.id }, data: { lastSuccessAt: deps.now(), failureCount: 0, lastError: null } });
      r.sent++;
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode, detail = (err as { body?: string }).body || (err as Error).message;
      const error = `${code ?? 'network'}: ${String(detail).trim().slice(0, 200)}`;
      r.failed++; r.errors.push(error);
      if ((code && GONE.has(code)) || s.failureCount + 1 >= MAX_FAILURES) { await deps.prisma.pushSubscription.deleteMany({ where: { id: s.id } }); r.removed++; }
      else await deps.prisma.pushSubscription.updateMany({ where: { id: s.id }, data: { lastFailureAt: deps.now(), lastError: error, failureCount: { increment: 1 } } });
      console.error(`[push] ${error}${r.removed ? ' (subscription removed)' : ''}`);
    }
  }
  return r;
}

export interface SubscriptionInput { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string | null }
/** Saves this browser for the signed-in person. Saving the same browser again updates it instead of adding a copy. */
export async function subscribe(ctx: Ctx, s: SubscriptionInput, currentEndpoint?: string) {
  if (vapid(ctx.deps.env)) throw invalid('Browser notifications are not set up on the server.');
  checkEndpoint(s.endpoint);
  const userAgent = s.userAgent?.slice(0, 300) ?? null;
  if (currentEndpoint && currentEndpoint !== s.endpoint) await ctx.db.pushSubscription.deleteMany({ where: { userId: ctx.user.id!, endpoint: currentEndpoint } });
  // Already saved for this person: refresh it and keep its delivery history.
  const { count } = await ctx.db.pushSubscription.updateMany({ where: { endpoint: s.endpoint, userId: ctx.user.id! }, data: { keys: s.keys, userAgent } });
  if (!count) {
    // One row per browser. A browser that signs in as someone else, even in another organization, moves to that person.
    await ctx.deps.prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
    await ctx.db.pushSubscription.create({ data: { organizationId: ctx.orgId, userId: ctx.user.id!, endpoint: s.endpoint, keys: s.keys, userAgent } });
  }
  return status(ctx, s.endpoint);
}
/** Turns notifications off for one browser, or for all of the person's browsers when no address is given. */
export async function unsubscribe(ctx: Ctx, endpoint?: string) {
  const { count } = await ctx.db.pushSubscription.deleteMany({ where: { userId: ctx.user.id!, ...(endpoint ? { endpoint } : {}) } });
  return { removed: count };
}

/** What the browser needs to subscribe, and how delivery has gone. Administrators also see totals for the organization. */
export async function status(ctx: Ctx, endpoint?: string) {
  const e = ctx.deps.env, problem = vapid(e);
  const mine = await ctx.db.pushSubscription.findMany({ where: { userId: ctx.user.id! }, orderBy: { createdAt: 'desc' }, select: { endpoint: true, userAgent: true, createdAt: true, lastSuccessAt: true, lastFailureAt: true, lastError: true } });
  const here = endpoint ? mine.find((m) => m.endpoint === endpoint) : undefined;
  const latest = (xs: (Date | null)[]) => xs.reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null);
  let organization = null;
  if (can(ctx, 'settings.manage')) {
    const all = await ctx.db.pushSubscription.findMany({ select: { userId: true, lastSuccessAt: true, lastFailureAt: true, lastError: true } });
    const failed = all.filter((x) => x.lastFailureAt).sort((a, b) => b.lastFailureAt!.getTime() - a.lastFailureAt!.getTime())[0];
    organization = { browsers: all.length, people: new Set(all.map((x) => x.userId)).size, lastSuccessAt: latest(all.map((x) => x.lastSuccessAt)), lastFailure: failed ? { at: failed.lastFailureAt, error: failed.lastError } : null };
  }
  return {
    configured: !problem,
    problem: problem === 'missing' ? 'The VAPID keys are not set in the server .env file.' : problem === 'invalid' ? 'The VAPID keys in the server .env file are not valid.' : !secureOrigin(e.APP_URL) ? 'Browsers allow notifications only on https:// addresses or on localhost. Set APP_URL to the https address.' : null,
    publicKey: problem ? null : e.VAPID_PUBLIC_KEY!,
    thisBrowser: here ? { subscribed: true, lastSuccessAt: here.lastSuccessAt, lastFailureAt: here.lastFailureAt, lastError: here.lastError } : { subscribed: false, lastSuccessAt: null, lastFailureAt: null, lastError: null },
    browsers: mine.map(({ endpoint: _e, ...m }) => m),
    lastSuccessAt: latest(mine.map((m) => m.lastSuccessAt)),
    organization,
  };
}

/** Sends a test notification to the signed-in person's browsers straight away and reports what the push services answered. */
export async function test(ctx: Ctx, endpoint?: string) {
  if (vapid(ctx.deps.env)) throw invalid('Browser notifications are not set up on the server.');
  if (!(await ctx.db.pushSubscription.count({ where: { userId: ctx.user.id! } }))) throw invalid('Turn on notifications in this browser first.');
  const at = new Intl.DateTimeFormat('en-IN', { timeZone: ctx.tz, hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(ctx.now);
  const result = await sendPush(ctx.deps, { userId: ctx.user.id!, title: `${COMPANY.productName} test notification`, body: `Notifications work on this device. Sent at ${at}.`, link: '/profile', tag: 'nx-test' });
  return { ...result, status: await status(ctx, endpoint) };
}
