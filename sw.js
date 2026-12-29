// Norwegian Flashcards – offline support.
// The page is fetched from the network first (so updates show up right away)
// and falls back to the saved copy when offline. Fonts are cached as they load.
const CACHE = 'norsk-v403';
const STATE = 'norsk-state'; // reminder settings and today's count, written by the page
// Norsk Grammatikk lives on the same address and shares the cache storage:
// only this app's own old copies (norsk-v1, norsk-v2 …) are ever deleted here.
const OLD = /^norsk-v\d+$/;
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => OLD.test(k) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Pages: network first, saved copy when offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req)
      .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res; })
      .catch(() => caches.match('./index.html')));
    return;
  }

  // Google Fonts: serve saved copy, refresh in the background.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(res => { c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
    return;
  }

  // Our own files (manifest, icons): network first, saved copy when offline.
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req)
      .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res; })
      .catch(() => caches.match(req)));
  }
  // Everything else (e.g. the visit counter) goes straight to the network.
});

// ---- Daily reminder ----
// With the app closed, Chrome and Edge may wake this worker now and then (installed app only).
// Same rule as in the page: once a day, after the chosen time, only when the goal isn't reached.
const localDay = off => { const d = new Date(); d.setDate(d.getDate() - off); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
async function remind() {
  const box = await caches.open(STATE), hit = await box.match('./reminder-state');
  if (!hit) return;
  const s = await hit.json(), today = localDay(0), d = new Date();
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (!s.on || hm < s.time || s.fired === today) return;
  const n = s.day === today ? s.n : 0;
  if (n >= s.goal) return;
  const open = await self.clients.matchAll({ type: 'window' });
  if (open.some(c => c.focused)) return;
  // the saved streak is still right if it was saved today, or yesterday with the goal reached
  const st = s.day === today || (s.day === localDay(1) && s.n >= s.goal) ? s.streak : 0;
  await box.put('./reminder-state', new Response(JSON.stringify({ ...s, fired: today })));
  await self.registration.showNotification('Norsk Flashcards', {
    body: `Today ${n} / ${s.goal}. ` + (st ? `Keep your ${st}-day streak!` : 'Time for a few cards.'),
    tag: 'daily', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'en'
  });
}
self.addEventListener('periodicsync', e => { if (e.tag === 'daily-reminder') e.waitUntil(remind()); });

// A click on the notification opens Daily practice.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async cs => {
    if (cs.length) { cs[0].postMessage('open-daily'); return cs[0].focus(); }
    return self.clients.openWindow('./#daily');
  }));
});
