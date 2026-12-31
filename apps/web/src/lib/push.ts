'use client';
import { api } from './api';

/** What GET /push/status returns. The server only ever sends the VAPID public key. */
export interface PushStatus {
  configured: boolean; problem: string | null; publicKey: string | null;
  thisBrowser: { subscribed: boolean; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null };
  browsers: { userAgent: string | null; createdAt: string; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null }[];
  lastSuccessAt: string | null;
  organization: { browsers: number; people: number; lastSuccessAt: string | null; lastFailure: { at: string; error: string | null } | null } | null;
}
export interface PushTestResult { sent: number; failed: number; removed: number; errors: string[]; status: PushStatus }

// Set when the person turns notifications off here, so the start-up check does not turn them back on.
const OFF = 'nx-push-off';
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const toBytes = (b64: string) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const sameKey = (sub: PushSubscription, publicKey: string) => {
  const k = sub.options.applicationServerKey;
  if (!k) return false;
  const a = new Uint8Array(k), b = toBytes(publicKey);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};

export async function registration() {
  if (!pushSupported()) return null;
  // register() returns the existing registration and checks for a newer sw.js, so it is safe to call on every start.
  await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
  return navigator.serviceWorker.ready;
}
export async function currentSubscription() { return (await registration())?.pushManager.getSubscription() ?? null; }

/** Subscribes with the server's key (replacing a subscription made with an older key) and saves it for the signed-in person. */
async function subscribeAndSave(publicKey: string) {
  const r = await registration();
  if (!r) throw new Error('This browser does not support notifications.');
  let sub = await r.pushManager.getSubscription(), previous: string | undefined;
  if (sub && !sameKey(sub, publicKey)) { previous = sub.endpoint; await sub.unsubscribe(); sub = null; }
  sub ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
  const j = sub.toJSON();
  return api<PushStatus>('push/subscribe', { body: { endpoint: j.endpoint, keys: j.keys, previousEndpoint: previous } });
}

export async function enablePush(publicKey: string) {
  if (!pushSupported()) throw new Error('This browser does not support notifications.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.' : 'Allow notifications when the browser asks.');
  localStorage.removeItem(OFF);
  return subscribeAndSave(publicKey);
}
export async function disablePush() {
  localStorage.setItem(OFF, '1');
  const sub = await currentSubscription();
  await api('push/unsubscribe', { body: { endpoint: sub?.endpoint } });
  await sub?.unsubscribe();
}

let startup: Promise<void> | null = null;
/**
 * Runs once when the CRM opens: registers the service worker and, if this person allowed notifications earlier,
 * makes sure the browser's subscription exists, uses the current server key and is saved on the server.
 * It never asks for permission by itself. That needs a click on Enable.
 */
export function syncPushOnStartup() {
  if (!pushSupported()) return Promise.resolve();
  startup ??= (async () => {
    try {
      await registration();
      if (Notification.permission !== 'granted' || localStorage.getItem(OFF)) return;
      const s = await api<PushStatus>('push/status');
      if (s.publicKey) await subscribeAndSave(s.publicKey);
    } catch (e) { console.warn('[push] start-up check failed', e); }
  })();
  return startup;
}
/**
 * Resolves when the start-up check has finished, so a status display does not read a subscription it is still replacing.
 * It starts the check if it has not started yet, because React runs a page's effects before the app shell's.
 */
export const pushStartupDone = () => syncPushOnStartup();
