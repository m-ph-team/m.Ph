// Mini Pharmacy service worker: network first so the team's updates show up at once,
// with a cached copy so the app still opens without internet.
// keep this the same as APP_VER in index.html (bump both together)
const CACHE = 'mph-v33';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './catalog/catalog.js', './catalog/more.js', './vendor/zxing-reader.js', './vendor/zxing_reader.wasm', './sync.js', './firebase-config.js', './vendor/firebase.js'];

self.addEventListener('install', (e) => {
  // also keep the medicine pictures listed in catalog.js, so they show without internet
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(SHELL);
      try {
        const txt = await (await fetch('./catalog/catalog.js')).text();
        const imgs = [...new Set(txt.match(/catalog\/img\/[\w.-]+/g) || [])].map((p) => './' + p);
        await c.addAll(imgs);
      } catch (err) {}
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  // only cache normal web requests (skip browser-extension and other schemes)
  if (e.request.method !== 'GET' || !e.request.url.startsWith('http')) return;
  // medicine-name lookups on other sites go straight to the internet (never answer them with the app page)
  const url = new URL(e.request.url);
  const keep = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net/.test(url.host);
  if (!keep) return;
  // the app's own files always ask the site if there is a newer copy (skip the phone's 10-minute browser cache),
  // so a change shows up the next time the app is opened. A plain new request (not a copy of the page's own
  // request) is used, because iPhone Safari does not always keep the "no-cache" setting on a copied page request.
  const nav = e.request.mode === 'navigate';
  const own = url.origin === location.origin;
  // the page itself is saved once as ./index.html (the "?v=" the update button adds is only there to skip old copies)
  const key = nav && own ? new URL('./index.html', self.registration.scope).href : e.request;
  const req = own ? new Request(e.request.url, { cache: nav ? 'no-store' : 'no-cache', credentials: 'same-origin' }) : e.request;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !res.redirected) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        // Safari refuses to show a page that came through a redirect here, so let the browser follow it itself
        if (nav && res.redirected) return Response.redirect(res.url, 302);
        return res;
      })
      .catch(() => caches.match(key, { ignoreSearch: nav }).then((r) => r || (nav ? caches.match('./index.html') : Response.error())))
  );
});

// alerts sent by the server (tools/alerts/send.mjs): show them even when the app is closed
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'الصيدلية الصغيرة', {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png',
    tag: d.tag || 'mph-alert', renotify: true, data: { url: d.url || './' },
  }));
});

// tapping a medicine-time alert opens the app on the schedule page
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './#meds', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) { c.navigate ? c.navigate(target) : null; return c.focus(); }
      return self.clients.openWindow(target);
    })
  );
});
