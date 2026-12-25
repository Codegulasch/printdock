/* PrintDock – Hintergrundskript der App: nimmt Meldungen an und zeigt eine eigene Seite, wenn PrintDock nicht erreichbar ist.
   Es speichert bewusst keine Seiten und keine Daten zwischen – PrintDock zeigt immer den Stand vom Server. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* leere Meldung */ }
  e.waitUntil(self.registration.showNotification(m.title || 'PrintDock', {
    body: m.body || '', tag: m.tag || 'pd', renotify: true, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { url: m.url || '#today' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = String(e.notification.data?.url || '#today');
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => c.url.startsWith(self.registration.scope));
    if (open.length) {
      const c = await open[0].focus().catch(() => open[0]);
      c.postMessage({ type: 'pd-open', hash });
      return;
    }
    await self.clients.openWindow(new URL(hash, self.registration.scope).href);
  })());
});

const OFFLINE = () => {
  const de = /^de/i.test(self.navigator.language || 'de');
  const [title, text, btn] = de
    ? ['PrintDock ist nicht erreichbar', 'Prüfe deine Internetverbindung. Läuft PrintDock zu Hause und ist der Tunnel an?', 'Nochmal versuchen']
    : ['PrintDock is unreachable', 'Check your internet connection. Is PrintDock running at home and the tunnel up?', 'Try again'];
  return new Response(`<!doctype html><html lang="${de ? 'de' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>PrintDock</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;box-sizing:border-box;text-align:center;font:16px/1.4 system-ui,sans-serif;background:#ECEEEB;color:#211A16}
h1{font-size:22px;margin:0}p{margin:0;max-width:320px;color:#565B55}button{margin-top:12px;height:48px;padding:0 24px;border:0;border-radius:8px;background:#2F7D45;color:#fff;font:600 16px system-ui,sans-serif}
@media(prefers-color-scheme:dark){body{background:#141614;color:#F0F2EF}p{color:#A7ADA6}}</style></head>
<body><h1>${title}</h1><p>${text}</p><button onclick="location.reload()">${btn}</button></body></html>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(OFFLINE));
});
