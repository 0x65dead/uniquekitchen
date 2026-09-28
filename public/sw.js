/*
 * Offline support for static assets only.
 *
 * ── Why this worker does not cache pages ──────────────────────────────────
 *
 * Every document this app serves renders <SiteHeader /> from the root layout,
 * and SiteHeader server-renders the signed-in shopper's first name and their
 * cart count. An HTML response is therefore per-user, but the Cache API is
 * per-origin: one shared, URL-keyed store with no notion of who was signed in
 * when the entry was written, and nothing clears it at sign-out.
 *
 * The previous version cached navigations and precached `/` and `/shop`. On a
 * shared device — common enough here to design for — the next person to open
 * the app on a flaky connection was served the previous shopper's document,
 * their given name in the header. No session came with it, so this leaked
 * identity rather than access, but it leaked it to exactly the people most
 * likely to recognise the name.
 *
 * So: navigations are not intercepted at all. They fall through to the
 * network, which is what the browser would do with no worker installed. Only
 * the three assets below are cached, and none of them varies by user.
 *
 * ── The version bump is load-bearing ──────────────────────────────────────
 *
 * Clients that ran the old worker still hold personalised HTML under
 * `uk-shell-v1`. Renaming the cache and deleting every other key on activate
 * is what actually purges them; shipping this file without the rename would
 * leave the leaked documents sitting on those devices. For the same reason
 * the worker must stay registered — dropping <ServiceWorkerRegister /> would
 * leave the old worker installed and running, with no update to replace it.
 */

const CACHE = 'uk-shell-v2';

/* User-neutral by construction. No HTML: see above. */
const STATIC = ['/manifest.webmanifest', '/brand/icon-192.png', '/brand/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Deletes uk-shell-v1, and any future stale version, rather than
      // orphaning it on the device forever.
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const u = new URL(event.request.url);
  if (u.origin !== self.location.origin || event.request.method !== 'GET') return;

  // Documents are personalised. Not cached, not served from cache, not
  // intercepted — the network answers, exactly as it would with no worker.
  if (event.request.mode === 'navigate') return;

  // Only the precached, user-neutral assets. Anything else goes to the network.
  if (!STATIC.includes(u.pathname)) return;

  event.respondWith(caches.match(event.request).then((hit) => hit || fetch(event.request)));
});
