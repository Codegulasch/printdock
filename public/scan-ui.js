'use strict';
/* PrintDock – Spulen-Etikett (QR-Code) mit der Kamera scannen. Android/Chrome erkennt Codes selbst,
   fürs iPhone rechnet vendor/jsqr.js. Ohne Kamerazugriff (kein https, Home-Assistant-Seitenleiste) geht ein Foto. */

/** Bild → Text des QR-Codes oder null */
const qrRead = (() => {
  let det;
  let lib;
  const canvas = document.createElement('canvas');
  const loadLib = () => (lib ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `vendor/jsqr.js?v=${UI_VERSION || ''}`;
    s.onload = ok;
    s.onerror = () => { lib = null; no(new Error(t('Der Scanner konnte nicht geladen werden'))); };
    document.head.append(s);
  }));
  return async (src, w, h, max = 720) => {
    if (det === undefined) {
      det = null;
      try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new BarcodeDetector({ formats: ['qr_code'] }); } catch { /* nicht vorhanden */ }
    }
    if (det) {
      try { return (await det.detect(src))[0]?.rawValue || null; } catch { det = null; }
    }
    await loadLib();
    const k = Math.min(1, max / Math.max(w, h));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(src, 0, 0, canvas.width, canvas.height);
    const px = c.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(px.data, px.width, px.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
})();

/** Etikett von PrintDock? → Spule öffnen. Fremde Codes werden nur gemeldet, nie geöffnet. */
function scanHit(text) {
  const m = /#spool=([^&\s]+)/.exec(text || '');
  if (!m) return false;
  let nr = m[1];
  try { nr = decodeURIComponent(nr); } catch { /* unverändert */ }
  const sp = (S.fil?.spools || []).find((x) => x.nr === nr || x.id === nr);
  if (!sp) { toast(t('Spule {n} gibt es in PrintDock nicht', { n: nr }), true); return true; }
  spoolSheet(sp);
  return true;
}

async function scanDialog() {
  const nfc = typeof nfcSupport === 'function' && nfcSupport().ok;
  const d = openDialog(`<div class="m-scan"><header><h2>${t('Spule scannen')}</h2><button type="button" class="mh-ib" data-close aria-label="${esc(t('Schließen'))}">${M_IC.close}</button></header>
    <div class="sc-cam"><video playsinline muted autoplay></video><i></i></div>
    <p data-sc-msg>${t('QR-Code auf dem Spulen-Etikett in den Rahmen halten.')}</p>
    <footer><label class="b">${t('Foto aufnehmen')}<input type="file" accept="image/*" capture="environment" data-sc-photo></label>${nfc ? `<button type="button" class="b" data-sc-nfc>${t('NFC-Tag lesen')}</button>` : ''}</footer></div>`, { cls: 'm-full' });
  const video = $('video', d);
  const msg = (txt, bad = false) => { const el = $('[data-sc-msg]', d); if (el) { el.textContent = txt; el.classList.toggle('bad', bad); } };
  let stream = null;
  let done = false;
  const stop = () => { done = true; stream?.getTracks().forEach((x) => x.stop()); };
  d.addEventListener('close', stop);
  const hit = (text) => {
    if (done || !text) return false;
    if (!/#spool=/.test(text)) { msg(t('Das ist kein Spulen-Etikett von PrintDock.'), true); return false; }
    stop();
    navigator.vibrate?.(60);
    d.close();
    return scanHit(text);
  };
  $('[data-sc-photo]', d).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const img = await createImageBitmap(f);
      let text = null;
      for (const max of [900, 1600, 480]) if ((text = await qrRead(img, img.width, img.height, max))) break;
      if (!text) msg(t('Kein QR-Code erkannt. Näher herangehen und nochmal versuchen.'), true);
      else hit(text);
    } catch (err) { msg(err.message, true); }
    e.target.value = '';
  });
  $('[data-sc-nfc]', d)?.addEventListener('click', () => { d.close(); nfcScanDialog(); });
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('kein Zugriff');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
  } catch (err) {
    $('.sc-cam', d)?.setAttribute('hidden', '');
    msg(err.name === 'NotAllowedError' ? t('Der Kamerazugriff ist gesperrt. Mit „Foto aufnehmen“ geht es trotzdem.') : t('Das Livebild geht hier nicht. Mit „Foto aufnehmen“ den QR-Code fotografieren.'));
    return;
  }
  if (done) return stop();
  video.srcObject = stream;
  await video.play().catch(() => {});
  while (!done) {
    if (video.videoWidth) {
      try { hit(await qrRead(video, video.videoWidth, video.videoHeight)); } catch (err) { msg(err.message, true); break; }
    }
    await new Promise((r) => setTimeout(r, 160));
  }
}
