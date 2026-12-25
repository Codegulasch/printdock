// Meldungen direkt an Handy und Browser (Web Push) – ohne Firebase, ohne Konto, ohne Zusatzpaket.
// Jedes Gerät meldet sich selbst an und wählt, was es wissen will. Der Push-Dienst des Browser-Herstellers
// (Apple, Google, Mozilla, Microsoft) stellt nur zu: Der Inhalt ist Ende-zu-Ende verschlüsselt (RFC 8291),
// der Absender weist sich mit einem eigenen Schlüssel aus (VAPID, RFC 8292).

const crypto = require('crypto');
const { store } = require('./store');

const db = store('push.json', { vapid: null, devices: [] });
db.data.devices ??= [];

const httpError = (status, message) => Object.assign(new Error(message), { status });
const b64 = (buf) => Buffer.from(buf).toString('base64url');
const SUBJECT = 'https://github.com/Codegulasch/printdock';
const MAX_DEVICES = 50;

/** Was ein Gerät ein- und ausschalten kann; events = Ereignisse aus notify.js */
const TOPICS = [
  { id: 'fault', label: 'Störung oder Pause', events: ['error', 'paused', 'emergency', 'offline'], defaultOn: true },
  { id: 'done', label: 'Druck fertig', events: ['finished', 'cancelled'], defaultOn: true },
  { id: 'orders', label: 'Neue Anfrage oder Bestellung', events: ['portalRequest', 'portalAnswer', 'portalShop', 'salesOrder'], defaultOn: true },
  { id: 'spool', label: 'Spule wird knapp', events: ['filamentLow'], defaultOn: false },
  { id: 'care', label: 'Wartung, Feuchte, Trocknen', events: ['maintenance', 'humidity', 'dryingDone'], defaultOn: false },
];
const URGENT = new Set(['error', 'paused', 'emergency', 'finished', 'portalRequest', 'salesOrder', 'portalShop']);

/** Nur echte Push-Dienste: sonst könnte ein Gerät PrintDock auf beliebige Adressen im Heimnetz ansetzen */
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const testHost = process.env.PRINTDOCK_PUSH_TEST_HOST || null; // nur für automatische Tests
function checkEndpoint(endpoint) {
  let u;
  try { u = new URL(String(endpoint)); } catch { throw httpError(400, 'Ungültige Push-Adresse'); }
  if (testHost && u.host === testHost) return u.href;
  if (u.protocol !== 'https:' || u.port || u.username || !HOSTS.some((h) => h.test(u.hostname))) throw httpError(400, 'Dieser Push-Dienst wird nicht unterstützt');
  return u.href;
}

function vapid() {
  if (!db.data.vapid) {
    const e = crypto.createECDH('prime256v1');
    db.data.vapid = { publicKey: b64(e.generateKeys()), privateKey: b64(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)) };
    db.save();
  }
  return db.data.vapid;
}

function vapidHeader(endpoint) {
  const v = vapid();
  const pub = Buffer.from(v.publicKey, 'base64url');
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)), d: v.privateKey } });
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64(sig)}, k=${v.publicKey}`;
}

/** Inhalt für genau ein Gerät verschlüsseln (aes128gcm, ein Datensatz) */
function encrypt(text, keys) {
  const ua = Buffer.from(keys.p256dh, 'base64url');
  const auth = Buffer.from(keys.auth, 'base64url');
  const e = crypto.createECDH('prime256v1');
  const pub = e.generateKeys();
  const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));
  const ikm = hkdf(auth, e.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([pub.length]), pub, data]);
}

const cleanTopics = (list) => TOPICS.map((x) => x.id).filter((id) => (Array.isArray(list) ? list : []).includes(id));
const view = (d) => ({ id: d.id, topics: d.topics, createdAt: d.createdAt, lastResult: d.lastResult || null });
const publicInfo = () => ({ publicKey: vapid().publicKey, topics: TOPICS.map(({ id, label, defaultOn }) => ({ id, label, defaultOn })) });

/** Gerät anmelden oder auffrischen. Die Kennung kennt nur das Gerät selbst (Hash seiner geheimen Push-Adresse). */
function register(body, who) {
  const s = body?.subscription || {};
  const endpoint = checkEndpoint(s.endpoint);
  const p256dh = String(s.keys?.p256dh || '');
  const auth = String(s.keys?.auth || '');
  const pk = Buffer.from(p256dh, 'base64url');
  if (pk.length !== 65 || pk[0] !== 4 || Buffer.from(auth, 'base64url').length !== 16) throw httpError(400, 'Ungültige Push-Anmeldung');
  try { crypto.ECDH.convertKey(pk, 'prime256v1'); } catch { throw httpError(400, 'Ungültige Push-Anmeldung'); }
  const id = crypto.createHash('sha256').update(endpoint).digest('hex');
  let d = db.data.devices.find((x) => x.id === id);
  if (!d) {
    if (db.data.devices.length >= MAX_DEVICES) throw httpError(409, 'Zu viele Geräte angemeldet');
    d = { id, topics: TOPICS.filter((x) => x.defaultOn).map((x) => x.id), createdAt: new Date().toISOString() };
    db.data.devices.push(d);
  }
  Object.assign(d, { endpoint, keys: { p256dh, auth }, userId: who?.id || null });
  if (Array.isArray(body.topics)) d.topics = cleanTopics(body.topics);
  db.save();
  return view(d);
}

const find = (id) => {
  const d = db.data.devices.find((x) => x.id === id);
  if (!d) throw httpError(404, 'Dieses Gerät ist nicht angemeldet');
  return d;
};
function update(id, body) {
  const d = find(id);
  d.topics = cleanTopics(body?.topics);
  db.save();
  return view(d);
}
function remove(id) {
  db.data.devices = db.data.devices.filter((x) => x.id !== id);
  db.save();
  return { ok: true };
}

async function sendTo(d, payload, urgent = true) {
  const at = new Date().toISOString();
  try {
    const res = await fetch(d.endpoint, {
      method: 'POST',
      headers: { Authorization: vapidHeader(d.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(12 * 3600), Urgency: urgent ? 'high' : 'normal' },
      body: encrypt(JSON.stringify(payload), d.keys),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (res.status === 404 || res.status === 410) {
      remove(d.id); // App gelöscht oder Meldungen am Gerät abgeschaltet
      throw new Error('Das Gerät nimmt keine Meldungen mehr an');
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    d.lastResult = { ok: true, at };
  } catch (err) {
    d.lastResult = { ok: false, at, error: err.message };
    throw err;
  } finally {
    db.save();
  }
}

/** Zielseite beim Antippen der Meldung */
function targetOf(event, printer) {
  if (['error', 'paused', 'finished', 'cancelled', 'emergency', 'offline'].includes(event) && printer?.id) return `#printer=${encodeURIComponent(printer.id)}`;
  return { filamentLow: '#spools', humidity: '#hum', dryingDone: '#hum', maintenance: '#maint', portalRequest: '#eingang', portalAnswer: '#eingang', portalShop: '#eingang', salesOrder: '#eingang' }[event] || '#today';
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Geräte, die dieses Ereignis wollen; Geräte gelöschter Benutzer fallen weg */
function devicesFor(event, app) {
  const topic = TOPICS.find((x) => x.events.includes(event))?.id;
  if (!topic) return [];
  if (app?.userKnown) {
    const keep = db.data.devices.filter((d) => !d.userId || app.userKnown(d.userId));
    if (keep.length !== db.data.devices.length) { db.data.devices = keep; db.save(); }
  }
  return db.data.devices.filter((d) => d.topics.includes(topic));
}

function send(devices, msg) {
  const payload = { title: cut(msg.title, 120), body: cut(msg.body || '', 600), tag: `${msg.printer?.id || 'pd'}:${msg.event}`, url: targetOf(msg.event, msg.printer) };
  return Promise.allSettled(devices.map((d) => sendTo(d, payload, URGENT.has(msg.event)).catch((err) => { console.warn(`Meldung an ein Gerät fehlgeschlagen: ${err.message}`); })));
}

async function test(id, msg) {
  await sendTo(find(id), { title: msg.title, body: msg.body, tag: 'pd:test', url: '#today' });
}

module.exports = { TOPICS, publicInfo, register, update, remove, view: (id) => view(find(id)), devicesFor, send, test, encrypt, vapidHeader };
