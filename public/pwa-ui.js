'use strict';
/* PrintDock – als App auf dem Home-Bildschirm und Meldungen auf dieses Gerät (Web Push).
   Beides braucht eine eigene HTTPS-Adresse; in der Home-Assistant-Seitenleiste geht es nicht. */

const pwa = { state: null, prompt: null, info: null, device: null, busy: false };
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inIngress = /\/api\/hassio_ingress\//.test(location.pathname) || window.self !== window.top;
const isApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const pwaStore = {
  get: () => { try { return JSON.parse(localStorage.getItem('pd-push') || 'null'); } catch { return null; } },
  set: (v) => { try { if (v) localStorage.setItem('pd-push', JSON.stringify(v)); else localStorage.removeItem('pd-push'); } catch { /* privat */ } },
};

/** Warum es (noch) nicht geht: 'address' | 'install' | 'browser' | 'denied' | null */
function pushWhy() {
  if (inIngress || !window.isSecureContext) return 'address';
  if (isIOS && !isApp()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'browser';
  if (Notification.permission === 'denied') return 'denied';
  return null;
}
const PUSH_WHY = {
  address: 'Meldungen und die Installation als App brauchen eine eigene Adresse mit https://. Einrichten unter Einstellungen → Fernzugriff, danach PrintDock dort öffnen.',
  install: 'Erst PrintDock auf den Home-Bildschirm legen, dann von dort öffnen und hier einschalten.',
  browser: 'Dieser Browser kann keine Meldungen empfangen.',
  denied: 'Meldungen sind für PrintDock gesperrt. In den Einstellungen des Handys bei PrintDock wieder erlauben.',
};

const pushKey = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const swReady = async () => {
  await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
  return navigator.serviceWorker.ready;
};

/** Anmeldung dieses Geräts holen (ask = darf neu anmelden) und dem Server mitteilen */
async function pushSync(ask = false, topics) {
  const reg = await swReady();
  pwa.info ||= await api('push');
  let sub = await reg.pushManager.getSubscription();
  // Server hat einen neuen Schlüssel (z. B. Datenordner neu): alte Anmeldung ist wertlos
  if (sub?.options?.applicationServerKey) {
    const cur = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (cur !== pwa.info.publicKey) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub && ask) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey(pwa.info.publicKey) });
  if (!sub) { pwa.device = null; return null; }
  pwa.device = await api('push', { method: 'POST', body: { subscription: sub.toJSON(), topics } });
  pwaStore.set({ topics: pwa.device.topics });
  return pwa.device;
}

async function pushOn() {
  // Die Abfrage muss direkt aus dem Fingertipp kommen, sonst zeigt das iPhone sie nicht
  if ((await Notification.requestPermission()) !== 'granted') throw new Error(t('Ohne Erlaubnis kann PrintDock keine Meldungen schicken.'));
  await pushSync(true, pwaStore.get()?.topics);
}
async function pushOff() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration('./');
  const sub = await reg?.pushManager?.getSubscription();
  if (pwa.device) await api(`push/${pwa.device.id}`, { method: 'DELETE' }).catch(() => {});
  await sub?.unsubscribe();
  pwa.device = null;
  pwaStore.set(null);
}

/** Kästen auf der Seite „Mehr“: auf den Home-Bildschirm legen, Meldungen */
function mobilAppHTML() {
  const why = pushWhy();
  const install = !isApp() && !inIngress && window.isSecureContext
    ? `<section class="m-box m-app"><h3>${t('Als App auf den Home-Bildschirm')}</h3>${pwa.prompt ? `<button type="button" class="b m-wide" data-pwa="install">${t('Installieren')}</button>`
      : isIOS ? `<ol><li>${t('In Safari auf „Teilen“ tippen')}</li><li>${t('„Zum Home-Bildschirm“ wählen')}</li><li>${t('PrintDock von dort öffnen')}</li></ol>`
        : `<p>${t('Im Browsermenü „App installieren“ oder „Zum Startbildschirm“ wählen.')}</p>`}</section>` : '';
  if (!on('notifications')) return install;
  const topics = pwa.info?.topics || [];
  const body = why ? `<p>${t(PUSH_WHY[why])}</p>`
    : pwa.device ? `${topics.map((x) => `<label class="m-li"><span>${esc(t(x.label))}</span><span class="tgl"><input type="checkbox" role="switch" data-push-topic="${x.id}" ${pwa.device.topics.includes(x.id) ? 'checked' : ''}><span class="sw"></span></span></label>`).join('')}
      <div class="m-acts n2"><button type="button" class="b" data-pwa="test">${t('Testmeldung')}</button><button type="button" class="b" data-pwa="off">${t('Ausschalten')}</button></div>`
      : `<p>${t('Druck fertig, Störung oder neue Bestellung: PrintDock meldet sich direkt auf diesem Handy.')}</p><button type="button" class="b b-go m-wide" data-pwa="on" ${pwa.busy ? 'disabled' : ''}>${t('Meldungen einschalten')}</button>`;
  return `${install}<section class="m-box m-app"><h3>${t('Meldungen auf diesem Handy')}</h3>${body}</section>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pwa]');
  if (!b || pwa.busy) return;
  const act = b.dataset.pwa;
  if (act === 'install') {
    const p = pwa.prompt;
    pwa.prompt = null;
    p?.prompt();
    await p?.userChoice;
    return render();
  }
  pwa.busy = true;
  if (act === 'on') await run(pushOn, t('Meldungen sind an'));
  if (act === 'off') await run(pushOff, t('Meldungen sind aus'));
  if (act === 'test') await run(() => api(`push/${pwa.device.id}/test`, { method: 'POST' }), t('Testmeldung ist unterwegs'));
  pwa.busy = false;
  render();
});
document.addEventListener('change', async (e) => {
  const c = e.target.closest?.('[data-push-topic]');
  if (!c || !pwa.device) return;
  const set = new Set(pwa.device.topics);
  if (c.checked) set.add(c.dataset.pushTopic); else set.delete(c.dataset.pushTopic);
  const r = await run(() => api(`push/${pwa.device.id}`, { method: 'PUT', body: { topics: [...set] } }));
  if (r) { pwa.device = r; pwaStore.set({ topics: r.topics }); }
  render();
});

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pwa.prompt = e; if (S.app && mobil.page === 'more') render(); });
window.addEventListener('appinstalled', () => { pwa.prompt = null; if (S.app) render(); });

if ('serviceWorker' in navigator && !inIngress && window.isSecureContext) {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'pd-open') openHash(e.data.hash); });
  // Nach der Anmeldung (Daten geladen): Hintergrundskript bereitstellen, bestehende Anmeldung für Meldungen auffrischen
  const wait = () => {
    if (!S.app?.setupDone || !S.live) return setTimeout(wait, 1500);
    if (!on('notifications') || pushWhy()) return swReady().catch(() => {});
    const again = Notification.permission === 'granted' && Boolean(pwaStore.get());
    pushSync(again, pwaStore.get()?.topics).then(() => { if (mobil.page === 'more') render(); }).catch(() => {});
  };
  setTimeout(wait, 1500);
}

// Zurück in der App: Das Handy trennt die Live-Verbindung im Hintergrund – gleich neu verbinden statt alte Werte zu zeigen
{
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (es && S.app?.loggedIn && (es.readyState === 2 || Date.now() - hiddenAt > 20_000)) connect();
  });
}
