// Telecalling CRM service worker: shows push notifications, even when no CRM tab is open.

// A new version takes over straight away instead of waiting for every CRM tab to close.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const options = { body: d.body || '', icon: '/branding/icon-192.png', badge: '/branding/favicon-48.png', data: { link: d.link || '/overview' }, timestamp: Date.now() };
  // A tag replaces an older notification about the same thing instead of stacking a copy.
  if (d.tag) { options.tag = d.tag; options.renotify = true; }
  e.waitUntil(self.registration.showNotification(d.title || 'Telecalling CRM', options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.link) || '/overview', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
    const tab = all.find((c) => new URL(c.url).origin === self.location.origin && 'navigate' in c);
    return tab ? tab.navigate(url).then((c) => (c || tab).focus()) : self.clients.openWindow(url);
  }));
});

// The browser can replace an expired subscription. Save the new one for the signed-in person so delivery continues.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const old = e.oldSubscription;
    const sub = e.newSubscription || (old && old.options ? await self.registration.pushManager.subscribe(old.options) : null);
    if (!sub) return;
    const me = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
    if (!me.ok) return; // signed out: the next start-up check subscribes again
    const { csrfToken } = await me.json(), j = sub.toJSON();
    await fetch('/api/v1/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, previousEndpoint: old ? old.endpoint : undefined }) });
  })().catch(() => {}));
});
