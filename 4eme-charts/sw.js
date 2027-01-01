/* 4eme Charts : réseau d'abord (toujours la dernière version), copie locale si pas de connexion.
   Ne touche qu'à ses propres copies (préfixe 4eme-charts-). */
const C = '4eme-charts-v2';
const LWC = 'https://cdn.jsdelivr.net/npm/lightweight-charts@';
const SHELL = ['./', 'css/app.css', 'js/util.js', 'js/data.js', 'js/ind.js', 'js/signals.js', 'js/smc.js', 'js/sr.js', 'js/draw.js', 'js/view.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon-192.png', LWC + '5.2.1/dist/lightweight-charts.standalone.production.js'];
// une seule copie par fichier : la plus récente, quel que soit son « ?v= »
const key = url => { const u = new URL(url, self.registration.scope); u.search = ''; u.hash = ''; return u.href.replace(/index\.html$/, ''); };
const keep = async (url, res) => (await caches.open(C)).put(key(url), res);
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(Promise.all(SHELL.map(u => fetch(u, { cache: 'reload' }).then(r => r.ok && keep(u, r)).catch(() => {})))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('4eme-charts-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const mine = r.url.startsWith(self.registration.scope);
  if (!mine && !r.url.startsWith(LWC)) return; // les prix en direct ne passent jamais par ici
  e.respondWith(fetch(r).then(res => { if (res.ok || res.type === 'opaque') e.waitUntil(keep(r.url, res.clone()).catch(() => {})); return res; })
    .catch(() => caches.open(C).then(c => c.match(key(r.url))).then(m => m || Response.error())));
});
// toucher une notification rouvre l'application
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { for (const c of list) if ('focus' in c) return c.focus(); return self.clients.openWindow('./'); }));
});
