// PrintDock – herstellerübergreifende 3D-Drucker-Verwaltung
// Start: node server.js   (Port über PORT, Datenordner über DATA_DIR)

require('./lib/env'); // zuerst: Umgebung (Add-on) vervollständigen
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { drivers, byId } = require('./drivers');
const { CameraManager, serveSnapshot, serveMjpeg, ffmpegPath, ffmpegAvailable } = require('./camera');
const { Notifier, CHANNELS, EVENTS, detectEvents, buildMessage } = require('./notify');
const files = require('./lib/files');
const slicer = require('./lib/slicer');
const { Production } = require('./lib/production');
const { Filament } = require('./lib/filament');
const demoData = require('./lib/demo-data');
const { HomeAssistant } = require('./lib/homeassistant');
const { Wled } = require('./lib/wled');
const { ScreenPackage, MAX: SCREEN_PKG_MAX } = require('./lib/screenpkg');
const app = require('./lib/app');
const stats = require('./lib/stats');
const hms = require('./lib/hms');
let ha = null; // wird nach Produktion/Filament angelegt
let wled = null; // WLED-Statuslicht (Modul „wled“)
let relay = null; // Status-Server für Kunden-Links
let portal = null; // Druckportal: Aufträge abholen, Status zurückmelden, Werkstatt live
let archive = null; // Archiv aller Drucke (auch am Drucker/im Slicer gestartete)
let sales = null; // Verkauf (Etsy …), Rechnungen, Lager

const PORT = Number(process.env.PORT) || 3080;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const screenPkg = new ScreenPackage(DATA_DIR); // Update-Paket für PrintDock Screen
const PUBLIC_DIR = path.join(__dirname, 'public');
const PRINTERS_FILE = path.join(DATA_DIR, 'printers.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const CHANNELS_FILE = path.join(DATA_DIR, 'notifications.json');
const HISTORY_MAX = 20000; // Archiv: so viele Drucke bleiben gespeichert
const MASK = '••••••';

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------------------------------------------------------------- Speicher

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file); // atomar, damit bei Stromausfall nichts halb geschrieben ist
}

let printerConfigs = readJson(PRINTERS_FILE, []);
let history = readJson(HISTORY_FILE, []);
let channels = readJson(CHANNELS_FILE, []);
const channelResults = new Map(); // id -> letztes Versandergebnis (nur im Speicher)

const savePrinters = () => writeJson(PRINTERS_FILE, printerConfigs);
const saveHistory = () => writeJson(HISTORY_FILE, history.slice(-HISTORY_MAX));
const saveChannels = () => writeJson(CHANNELS_FILE, channels);
// Neue Ereignisse fürs Druckportal: in bestehenden Kanälen einmalig einschalten
for (const ev of ['portalRequest', 'portalAnswer', 'salesOrder']) {
  if (!channels.some((c) => !c.knownEvents?.includes(ev))) continue;
  for (const c of channels) {
    if (c.knownEvents?.includes(ev)) continue;
    if (Array.isArray(c.events) && !c.events.includes(ev)) c.events.push(ev);
    c.knownEvents = [...new Set([...(c.knownEvents || []), ev])];
  }
  saveChannels();
}

// ---------------------------------------------------------------- Felder (Formulare)

/**
 * Prüft Eingaben gegen eine Feldbeschreibung (aus Treiber- bzw. Kanal-Meta).
 * Unveränderte Geheimnisse (MASK) werden aus der bestehenden Konfiguration übernommen.
 */
function validateFields(fields, input = {}, existing = null) {
  const config = {};
  for (const f of fields) {
    let v = input[f.key];
    if (typeof v === 'string') v = v.trim();
    if (f.secret && (v === MASK || v === undefined) && existing) v = existing[f.key];
    if (v === '' || v == null) v = f.default;
    if (f.type === 'number' && v != null) v = Number(v);
    if (f.type === 'select' && !f.options.some((o) => o.value === v)) v = f.default;
    if (f.required && (v === undefined || v === '')) throw httpError(400, `Feld „${f.label}“ fehlt`);
    if (v !== undefined) config[f.key] = v;
  }
  return config;
}

function maskFields(fields, config = {}) {
  const secret = new Set(fields.filter((f) => f.secret).map((f) => f.key));
  const out = {};
  for (const [k, v] of Object.entries(config)) out[k] = secret.has(k) && v ? MASK : v;
  return out;
}

// ---------------------------------------------------------------- Laufzeit

/** id -> { driver, job, lastState, offlineTimer } */
const runtime = new Map();
const clients = new Set();
const cameras = new CameraManager();

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
  if (event === 'production') wled?.refreshAll();
  if (event === 'printers') wled?.changed();
  if (event === 'production') { portal?.changed(); sales?.onProduction(); }
  if (!ha) return;
  if (event === 'printers') setTimeout(() => ha.publishDiscovery(), 500);
  if (['production', 'history'].includes(event)) relay?.changed();
  if (['production', 'filament', 'history'].includes(event)) {
    clearTimeout(broadcast.sumTimer);
    broadcast.sumTimer = setTimeout(() => {
      ha.publishSummary();
      ha.publishAllStates();
    }, 1000);
  }
}

const notifier = new Notifier({
  getChannels: () => channels,
  getSnapshot: (printerId) => {
    const rt = runtime.get(printerId);
    return rt ? cameras.trySnapshot(printerId, rt.driver) : null;
  },
  onResult: (id, result) => {
    channelResults.set(id, result);
    broadcast('channels', null);
  },
});

const production = new Production({
  printers: () => printerConfigs,
  runtime,
  history: () => history,
  broadcast,
  notify: (event, cfg, status, extra) => {
    const st = status || runtime.get(cfg.id)?.driver.status || null;
    notifier.dispatch(event, cfg, st, extra).catch((err) => console.warn(err.message));
  },
});

// Umslicen mit OrcaSlicer (Helfer auf dem PC)
const reslice = require('./lib/reslice');
reslice.init({ printers: () => printerConfigs, modelOf: (p) => production.modelOf(p), moduleOn: (m) => app.moduleOn(m), broadcast, lang: () => app.lang });

// Teile: vorhandene Dateien beim ersten Start mit dieser Version je einem Teil zuordnen
try { require('./lib/parts').migrate(); } catch (err) { console.warn(`Teile: ${err.message}`); }

// Eingangsordner: Dateien aus Slicern ohne Druck-Host (Bambu Studio) automatisch übernehmen
const { Inbox } = require('./lib/inbox');
const inbox = new Inbox({ production, broadcast });
inbox.start();


const filament = new Filament({
  printers: () => printerConfigs,
  runtime,
  broadcast,
  getQueueItem: (id) => production.getItem(id),
  notify: (event, cfg, status, extra) => {
    notifier.dispatch(event, cfg, status || runtime.get(cfg.id)?.driver.status || null, extra).catch((err) => console.warn(err.message));
  },
});
filament.detachRealFromDemo(); // Demo-Drucker nur mit Demo-Spulen (ab 0.24)

// Als Add-on: echte IP des Home-Assistant-Rechners für Slicer und Downloads ermitteln
require('./lib/hostinfo').refresh(PORT).then((i) => i.ip && console.log(`Erreichbar im Heimnetz unter http://${i.ip}:${i.port || PORT}`));

// Optionale Spoolman-Anbindung: Spulen kommen aus Spoolman, Verbrauch geht zurück
const { Spoolman } = require('./lib/spoolman');
const spoolman = new Spoolman({ db: require('./lib/filament').db, filament, printers: () => printerConfigs });
filament.ext = spoolman;

// PrintDock-Stationen (NFC-Leser + Waage + Display, eigene Firmware)
const { Stations } = require('./lib/stations');
const tags = require('./lib/tags');
const stations = new Stations({
  filament,
  spools: () => require('./lib/filament').db.data.spools,
  printers: () => printerConfigs,
  baseUrl: () => ha?.directUrl || '',
  accent: () => app.accent,
  broadcast,
});
filament.ctx.onPlaced = (spool, cfg, slot, source) => stations.onPlaced(spool, cfg, slot, source);
filament.ctx.onTagAssigned = (spool, pending) => stations.onTagAssigned(spool, pending);
stations.ctx.onEnv = (stationId, pct, temp) => filament.stationEnv(stationId, pct, temp);
stations.ctx.envTarget = (stationId) => {
  const src = require('./lib/filament').db.data.humSources.find((x) => x.kind === 'station' && x.stationId === stationId);
  if (!src) return null;
  if (src.target.type === 'storage') return src.target.name;
  const cfg = printerConfigs.find((p) => p.id === src.target.printerId);
  return [cfg?.name, src.target.unit].filter(Boolean).join(' · ');
};
filament.migrateHumidityEntities(savePrinters);

// Trocknen per Knopf (Bambu AMS 2 Pro/HT, Klipper-Makro, Home Assistant)
const { Drying } = require('./lib/drying');
const drying = new Drying({
  db: require('./lib/filament').db,
  filament,
  printers: () => printerConfigs,
  runtime,
  ha: () => ha,
  broadcast,
  notify: (event, who, entry) => notifier.dispatch(event, who, null, entry).catch((err) => console.warn(err.message)),
});
// Feuchte-Check vor dem Start (Grenzwerte je Material)
const { HumCheck } = require('./lib/humcheck');
const humcheck = new HumCheck({ filament, drying });
production.ctx.humBlock = (p, f, options) => (require('./lib/app').moduleOn('filament') ? humcheck.blockReason(p, f, options) : null);
production.ctx.dryActive = (key) => Boolean(drying.data.dryJobs[key]) || Boolean(drying.view().find((x) => x.key === key)?.active);
// Trocknen gilt als erledigt, wenn die Spulen an der Stelle seit dem Start als getrocknet vermerkt sind
production.ctx.dryDone = (a) => {
  const cfg = printerConfigs.find((p) => p.id === a.printerId);
  if (!cfg) return false;
  const unit = a.key.split('|')[1] || null;
  const spools = filament.slotsFor(cfg).filter((sl) => !unit || sl.unit === unit).map((sl) => filament.spoolAt(cfg.id, sl.key)).filter(Boolean);
  return !spools.length || spools.some((sp) => sp.driedAt && Date.parse(sp.driedAt) >= Date.parse(a.at) - 60_000);
};

// Belegung an den Drucker übertragen (Bambu-AMS: Material und Farbe des Fachs)
filament.ctx.pushSlot = async (cfg, key, spool) => {
  const rt = runtime.get(cfg.id);
  if (!rt || !(cfg.driver === 'bambu' || (cfg.driver === 'anycubic' && /^ace/.test(key)) || (cfg.driver === 'demo' && /^(ams|ext)/.test(key)))) return;
  const [tempMin, tempMax] = tags.tempsFor(spool.material);
  await rt.driver.command('filament_setting', { key, material: spool.material, color: spool.color, tempMin, tempMax });
  console.log(`[${cfg.name}] ${key}: ${spool.material} ${spool.color} gesetzt (${spool.nr})`);
};

ha = new HomeAssistant({
  printers: () => printerConfigs,
  runtime,
  broadcast,
  production,
  filament,
  summary: () => ({ ...production.summary(), ...filament.summary() }),
  port: PORT,
});
CHANNELS.homeassistant.ha = ha;
wled = new Wled({ printers: () => printerConfigs, runtime, production });

const ACTIVE = new Set(['preparing', 'printing', 'paused']);
const ENDED = { finished: 'erfolgreich', cancelled: 'abgebrochen', error: 'fehlgeschlagen' };

// Laufende Druckjobs überstehen einen Neustart von PrintDock (sonst wird das Druckende verpasst)
const jobsDb = require('./lib/store').store('jobs.json', {});
let jobsSaveTimer = null;
function saveJobs(now = false) {
  clearTimeout(jobsSaveTimer);
  if (now) return jobsDb.save();
  jobsSaveTimer = setTimeout(() => jobsDb.save(), 20_000);
}
function persistJob(cfg, rt, now = false) {
  if (rt.job) jobsDb.data[cfg.id] = rt.job;
  else delete jobsDb.data[cfg.id];
  saveJobs(now);
}

/**
 * Bisherige Druckzeit, die der Drucker beim Erkennen eines Drucks meldet – nur, wenn sie zum Fortschritt passt.
 * Manche Drucker melden falsche Einheiten oder noch die Zeit des letzten Drucks (Anycubic zeigte so 15 h für einen
 * Druck unter einer Minute). Unplausibel: mehr als 10 Minuten bei unter 2 %, oder deutlich mehr, als Fortschritt
 * und Restzeit zusammen ergeben. Dann zählt PrintDock ab jetzt selbst.
 */
function plausibleElapsed(status) {
  const e = Number(status.elapsedSec) || 0;
  if (e <= 0) return 0;
  const p = Number(status.progress);
  if (e > 7 * 86400) return 0;
  if (Number.isFinite(p) && p < 2 && e > 600) return 0;
  const rem = Number(status.remainingSec);
  if (Number.isFinite(p) && p > 0 && p < 100 && Number.isFinite(rem) && rem > 0) {
    const total = rem / (1 - p / 100); // geschätzte Gesamtdauer
    if (e > total * 1.5 + 600) return 0;
  }
  return e;
}

/** Verfolgt den laufenden Druckjob und schreibt beim Ende einen Verlaufseintrag. */
function trackJob(cfg, rt, status) {
  // Nach einem Neustart übernommener Job: erst eine Minute lang den echten Zustand abwarten
  // (manche Drucker melden beim Verbinden kurz „bereit“, bevor der volle Status da ist)
  if (rt.job?.restored && !ACTIVE.has(status.state) && Date.now() - rt.createdAt < 60_000) return null;
  if (ACTIVE.has(status.state)) {
    if (!rt.job || (status.file && rt.job.file !== status.file)) {
      rt.job = { id: crypto.randomUUID(), file: status.file, startedAt: Date.now() - plausibleElapsed(status) * 1000 };
      archive?.onJobStart(cfg, rt, status);
      energy.start(cfg, rt.job).catch(() => {});
      persistJob(cfg, rt, true);
    }
    if (rt.job.restored) {
      delete rt.job.restored;
      delete rt.job.recovered; // läuft noch – das Ende sehen wir live
    }
    rt.job.lastAt = Date.now();
    persistJob(cfg, rt);
    rt.job.lastProgress = status.progress;
    if (status.remainingSec != null) rt.job.lastRemaining = status.remainingSec;
    if (status.activeSlot) {
      rt.job.activeSlot = status.activeSlot;
      // benutzte Plätze merken – für die Filament-Zuordnung bei Mehrfarb-Drucken, die nicht aus PrintDock kamen
      rt.job.slotsUsed ||= [];
      if (!rt.job.slotsUsed.includes(status.activeSlot) && rt.job.slotsUsed.length < 16) rt.job.slotsUsed.push(status.activeSlot);
    }
    if (status.filamentUsedMm != null) rt.job.filamentMm = status.filamentUsedMm;
    return null;
  }
  let entry = null;
  // Manche Drucker (z. B. Anycubic im LAN-Modus, einige Klipper-Firmwares) springen nach dem Druck
  // direkt auf „bereit“ – ohne „fertig“ dazwischen. Dann am Fortschritt entscheiden.
  let endState = ENDED[status.state] ? status.state : null;
  if (!endState && rt.job && status.state === 'idle') {
    const nearlyDone = (rt.job.lastProgress ?? 0) >= 95 || (rt.job.lastRemaining != null && rt.job.lastRemaining <= 180 && (rt.job.lastProgress ?? 0) >= 80);
    endState = nearlyDone ? 'finished' : 'cancelled';
    console.log(`[${cfg.name}] Druckende ohne Abschlussmeldung erkannt (Fortschritt ${Math.round(rt.job.lastProgress ?? 0)} %) → ${endState === 'finished' ? 'fertig' : 'abgebrochen'}`);
  }
  if (rt.job && endState) {
    // übernommener Job: Ende = letztes Lebenszeichen, nicht jetzt
    const endedAt = rt.job.recovered && rt.job.lastAt ? rt.job.lastAt : Date.now();
    entry = {
      id: crypto.randomUUID(),
      printerId: cfg.id,
      printerName: cfg.name,
      file: rt.job.file || status.file,
      result: endState,
      progress: endState === 'finished' ? 100 : rt.job.lastProgress ?? null,
      startedAt: new Date(rt.job.startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      durationSec: Math.round((endedAt - rt.job.startedAt) / 1000),
      message: status.message || null,
      activeSlot: rt.job.activeSlot || null,
      filamentMm: rt.job.filamentMm || null,
      ...(rt.job.recovered ? { recovered: true } : {}),
      ...(rt.job.l1Photo ? { l1Photo: rt.job.l1Photo } : {}),
      ...(require('./lib/demo').isDemo(cfg) ? { demo: true } : {}),
    };
    archive?.enrich(entry, rt.job);
    failures.onEnded(entry);
    history.push(entry);
    saveHistory();
    broadcast('history', entry);
    console.log(`[${cfg.name}] Druck ${ENDED[endState]}: ${entry.file}`);
    finishExtras(cfg, rt, rt.job, entry).catch((err) => console.warn(`[${cfg.name}] ${err.message}`));
  }
  // Bei 'offline' den Job behalten – der Drucker kann zurückkommen und weiterdrucken.
  if (status.state !== 'offline' && rt.job) {
    rt.job = null;
    persistJob(cfg, rt, true);
  }
  return entry;
}

// Notaus über Home Assistant (Rauch, Hitze → Steckdosen aus)
const { Emergency } = require('./lib/emergency');
const emergency = new Emergency({
  ha: () => ha,
  printers: () => printerConfigs,
  broadcast,
  notify: (cfg, entry) => notifier.dispatch('emergency', cfg, runtime.get(cfg.id)?.driver.status || null, entry).catch((err) => console.warn(err.message)),
});

// Startregeln je Drucker: Zeitfenster, günstiger Strom (nur automatische Starts)
const { StartRules } = require('./lib/startrules');
const startRules = new StartRules({ ha: () => ha, printers: () => printerConfigs });
production.ctx.startRule = (p, f) => startRules.check(p, f);

// Hängende Warteschlangen-Einträge („druckt“, Drucker aber längst bereit)
production.ctx.hasJob = (printerId) => Boolean(runtime.get(printerId)?.job);
production.ctx.onHistoryLinked = () => saveHistory();
production.ctx.externalJob = (printerId) => {
  const j = runtime.get(printerId)?.job;
  return j?.external ? j.file || '?' : null;
};
/** Druckende nachtragen, das PrintDock verpasst hat: Verlaufseintrag, Auftrag, Filament wie bei einem echten Ende */
production.ctx.resolveLost = (q, result, { auto = false } = {}) => {
  const cfg = printerConfigs.find((p) => p.id === q.printerId);
  const startedAt = Date.parse(q.startedAt) || Date.now();
  const endedAt = q.lastSeenAt && q.lastSeenAt > startedAt ? q.lastSeenAt : Date.now();
  const entry = {
    id: crypto.randomUUID(),
    printerId: q.printerId,
    printerName: cfg?.name || '?',
    file: files.get(q.fileId)?.name || '?',
    result,
    progress: result === 'finished' ? 100 : q.lastProgress ?? null,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    durationSec: Math.round((endedAt - startedAt) / 1000),
    message: auto ? 'Druckende nachträglich erkannt' : 'Von Hand abgeschlossen',
    recovered: true,
    ...(require('./lib/demo').isDemo(cfg) ? { demo: true } : {}),
  };
  if (result !== 'finished' && !auto) entry.failOpen = false;
  history.push(entry);
  production.closeItem(q, entry);
  try {
    if (cfg && app.moduleOn('filament')) filament.onJobEnd(cfg, entry);
  } catch (err) {
    console.warn(`Filament-Abbuchung fehlgeschlagen: ${err.message}`);
  }
  if (app.partLabels && result === 'finished' && entry.orderId) entry.labelPending = true;
  saveHistory();
  broadcast('history', null);
  console.log(`[${entry.printerName}] Hängender Eintrag abgeschlossen: ${entry.file} → ${result}`);
  return entry;
};

// Automatische Druckerwahl: liegt das Filament der Datei im Drucker?
production.ctx.fit = (p, f) => (require('./lib/app').moduleOn('filament') ? filament.fitFor(p, f) : { ok: true, score: 0 });
// Automatische Sicherung (täglich)
const backupInfo = () => ({ version: require('./package.json').version, printers: printerConfigs.length, auto: true });
require('./lib/autobackup').schedule(backupInfo);
const { Costs } = require('./lib/costs');
const costs = new Costs({ filament, history: () => history, printers: () => printerConfigs });
const { Remote } = require('./lib/remote');
const remote = new Remote({ port: PORT, broadcast, authEnabled: () => require('./lib/app').authEnabled });
const { Shop } = require('./lib/shop');
const shop = new Shop({ db: require('./lib/filament').db, filament, broadcast });
const { Reserve } = require('./lib/reserve');
const reserve = new Reserve({ printers: () => printerConfigs, runtime, filament, production, shop });
const { Failures } = require('./lib/failures');
const failures = new Failures({ history: () => history, saveHistory: () => saveHistory(), production, broadcast });
const { EnergyTracker } = require('./lib/energy');
const energy = new EnergyTracker({ ha });
// Fotos: im Datenordner oder am eingestellten Speicherort (NAS) – lesen an beiden Stellen
const storage = require('./lib/storage');
const PHOTO_DIR = storage.DEFAULT.photos;
storage.onChange = () => {
  broadcast('storage', null);
  broadcast('files', null);
};
const photoPath = (name) => storage.find('photos', name);
/** Foto lokal verfügbar (liegt es per SMB auf dem NAS, wird es geholt) – Pfad oder null */
const photoFile = (name) => storage.ensureLocal('photos', name).catch(() => null);
function photoWrite(name, buf) {
  const { dir } = storage.writeDir('photos');
  fs.writeFileSync(path.join(dir, name), buf);
}

// Archiv: Drucke, die nicht aus PrintDock kamen, erkennen, Datei vom Drucker holen, Auftrag zuordnen
const { Archive } = require('./lib/archive');
archive = new Archive({
  history: () => history, saveHistory: () => saveHistory(), broadcast, production, files, app,
  printers: () => printerConfigs, runtime, persistJob: (cfg, rt) => persistJob(cfg, rt),
});
// Status-Server für Kunden-Links (relay/): freigegebene Aufträge dorthin veröffentlichen
const { Relay } = require('./lib/relay');
relay = new Relay({ production, history: () => history, photoDir: PHOTO_DIR, photoPath, photoFile, lang: () => app.lang });
production.ctx.onShareRemoved = (token) => relay.remove(token);
// Druckportal (eigenes Portal mit PrintDock-Schnittstelle): bestätigte Aufträge abholen, Fortschritt zurückmelden, Werkstatt live
const { Portal } = require('./lib/portal');
portal = new Portal({
  production, printers: () => printerConfigs, runtime, relay, costs,
  // neue Anfragen im Portal → Benachrichtigung (ein Sammel-Hinweis je Abfrage)
  notify: (orders) => notifier.dispatch('portalRequest', { id: 'druckportal', name: 'Druckportal' }, null, { orders }).catch((err) => console.warn(err.message)),
  // Kunde hat ein Angebot angenommen oder abgelehnt
  notifyAnswer: (orders) => notifier.dispatch('portalAnswer', { id: 'druckportal', name: 'Druckportal' }, null, { orders }).catch((err) => console.warn(err.message)),
  // Shop: neue bezahlte Bestellung bzw. Bestellung per Überweisung
  notifyShop: (orders) => notifier.dispatch('portalShop', { id: 'druckportal', name: 'Druckportal' }, null, { orders }).catch((err) => console.warn(err.message)),
  shopEvents: (list) => broadcast('portalShop', list),
  salesShop: () => app.moduleOn('sales') && sales?.chReady('shop'),
  // neue Ereignisse → Einblendung in der Oberfläche
  events: (list) => broadcast('portalEvent', list),
  changed: () => broadcast('portal', null),
});

// Verkauf: Bestellungen aus Verkaufskanälen (Etsy …) → Auftrag → Versand mit Sendungsnummer zurück an den Kanal
const { Sales } = require('./lib/sales');
const { Invoices } = require('./lib/invoices');
const invoices = new Invoices({ broadcast, audit: (e) => audit.log({ user: 'Rechnungen', method: 'POST', path: `invoices/${e.action} ${e.number}` }) });
sales = new Sales({
  production,
  broadcast,
  portal: () => (portal.on ? portal : null),
  invoices,
  moduleOn: () => app.moduleOn('sales'),
  scadOn: () => app.moduleOn('scad'),
  // neues personalisiertes Teil: für alle Drucker mit gelerntem Profil umslicen lassen (wenn eingeschaltet)
  onScadPart: (partId) => {
    if (!app.moduleOn('reslice')) return;
    for (const p of reslice.view().profiles.filter((x) => x.learned)) reslice.createJob({ partId, printerId: p.printerId, by: 'Verkauf' }).catch((err) => console.warn(`Umslicen: ${err.message}`));
  },
  notify: (orders) => notifier.dispatch('salesOrder', { id: 'verkauf', name: 'Verkauf' }, null, { orders }).catch((err) => console.warn(err.message)),
});
const laser = new (require('./lib/laser').Laser)({ boxes: sales.boxes, broadcast });
sales.start();
// Shop- und Auftragsdruck-Bestellungen des Druckportals laufen als Verkaufskanäle
require('./lib/channels').setPortal(portal);

/** Nach dem Druck: Stromverbrauch und Foto des fertigen Teils an den Verlaufseintrag hängen */
async function finishExtras(cfg, rt, job, entry) {
  let changed = false;
  const kwh = await energy.finish(cfg, job);
  if (kwh != null) {
    entry.energyKwh = kwh;
    changed = true;
  }
  if (require('./lib/app').photos && entry.result === 'finished' && rt.driver.status?.camera !== false) {
    const jpg = await notifier.getSnapshot(cfg.id);
    if (jpg?.length) {
      photoWrite(`${entry.id}.jpg`, jpg);
      entry.photo = true;
      changed = true;
    }
  }
  // Etikett für das fertige Teil vormerken (nur Auftragsdrucke)
  if (require('./lib/app').partLabels && entry.result === 'finished' && entry.orderId) {
    entry.labelPending = true;
    changed = true;
  }
  if (changed) {
    saveHistory();
    broadcast('history', null);
  }
}

/** Etiketten für fertige Auftragsteile: Daten je Verlaufseintrag */
function partLabels(entries) {
  return entries.map((h) => {
    const o = production.orders().find((x) => x.id === h.orderId);
    if (!o) return null;
    const done = history.filter((x) => x.orderId === o.id && x.result === 'finished').sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt));
    return {
      id: h.id, orderId: o.id, nr: o.nr, title: o.title, customer: o.customer || '', file: h.file, endedAt: h.endedAt,
      n: done.findIndex((x) => x.id === h.id) + 1, of: o.qty, shareToken: o.shareToken || null,
      color: filament.spoolRecords().find((sp) => sp.id === h.filament?.[0]?.spoolId)?.color || null,
    };
  }).filter(Boolean);
}

/** Foto nach der ersten Schicht (Option): ab Schicht 2 bzw. 3 % Fortschritt einmal je Druck */
function firstLayerPhoto(cfg, rt, status) {
  if (!app.firstLayer || !rt.job || rt.job.l1 || status.state !== 'printing') return;
  const second = status.layer != null ? status.layer >= 2 : (status.progress ?? 0) >= 3;
  if (!second || status.camera === false) return;
  rt.job.l1 = true;
  (async () => {
    const jpg = await notifier.getSnapshot(cfg.id);
    if (!jpg?.length) return;
    const name = `l1-${cfg.id.slice(0, 8)}-${Date.now()}.jpg`;
    photoWrite(name, jpg);
    if (rt.job) {
      rt.job.l1Photo = name;
      persistJob(cfg, rt, true);
    }
    broadcast('firstLayer', { printerId: cfg.id, photo: name });
    notifier.dispatch('firstLayer', cfg, status, { file: status.file, photo: name }).catch((err) => console.warn(err.message));
    console.log(`[${cfg.name}] Foto der ersten Schicht gespeichert`);
  })().catch((err) => console.warn(`[${cfg.name}] Erste Schicht: ${err.message}`));
}

// Demo-Drucker: Platte automatisch räumen (Einstellungen → Demo-Daten) – nach der eingestellten Wartezeit
// seit Druckende; Drucker, die schon beim Einschalten der Option warten, werden gleich geräumt
setInterval(() => {
  if (!app.demo?.autoClear) return;
  const { isDemo } = require('./lib/demo');
  for (const cfg of printerConfigs.filter(isDemo)) {
    const rt = runtime.get(cfg.id);
    const state = rt?.driver.status?.state;
    if (!rt || !['finished', 'cancelled', 'idle'].includes(state) || production.plateClear(cfg.id)) continue;
    if (rt.lastEndAt && Date.now() - rt.lastEndAt < (Number(app.demo.autoClearSec) || 0) * 1000) continue;
    production.setPlateClear(cfg.id, true);
    console.log(`[${cfg.name}] Demo: Platte automatisch geräumt`);
    broadcast('production', null);
  }
}, 3000).unref();

async function startPrinter(cfg) {
  const Driver = byId[cfg.driver];
  if (!Driver) {
    console.warn(`Unbekannter Treiber "${cfg.driver}" für ${cfg.name}`);
    return;
  }
  const driver = new Driver(cfg.config || {});
  const saved = jobsDb.data[cfg.id];
  const rt = { driver, job: saved ? { ...saved, restored: true, recovered: true } : null, lastState: undefined, offlineTimer: null, createdAt: Date.now() };
  runtime.set(cfg.id, rt);
  driver.on('status', (status) => {
    if (runtime.get(cfg.id) !== rt) return; // veraltete Instanz
    const entry = trackJob(cfg, rt, status);
    firstLayerPhoto(cfg, rt, status);
    detectEvents(rt, status, entry, (event, e) => {
      notifier.dispatch(event, cfg, rt.driver.status, e).catch((err) => console.warn(err.message));
    });
    const filOn = app.moduleOn('filament');
    if (filOn) filament.onStatus(cfg, status);
    production.onStatus(cfg, status, entry);
    if (entry) {
      try {
        if (filOn) filament.onJobEnd(cfg, entry);
      } catch (err) {
        console.warn(`Filament-Abbuchung fehlgeschlagen: ${err.message}`);
      }
      archive?.afterEnd(entry, cfg, rt); // Fremddruck: Datei holen, eindeutigen Auftrag zuordnen
      saveHistory(); // Auftrag, Warteschlange und Filament nachgetragen
      ha.onJobEnd(cfg);
      rt.lastEndAt = Date.now(); // für „Platte automatisch räumen“ bei Demo-Druckern
    }
    if (ACTIVE.has(status.state)) ha.cancelAutoOff(cfg.id);
    ha.publishState(cfg);
    wled.onStatus(cfg, status, entry);
    broadcast('status', { id: cfg.id, status });
  });
  try {
    await driver.start();
  } catch (err) {
    driver.setOffline(err.message);
  }
}

async function stopPrinter(id) {
  const rt = runtime.get(id);
  if (!rt) return;
  runtime.delete(id);
  clearTimeout(rt.offlineTimer);
  cameras.drop(id);
  try {
    await rt.driver.stop();
  } catch {
    /* egal */
  }
}

function publicPrinter(cfg) {
  const fields = byId[cfg.driver]?.meta.fields || [];
  return {
    id: cfg.id,
    name: cfg.name,
    driver: cfg.driver,
    settings: cfg.settings || {},
    demo: Boolean(cfg.demo),
    firstLayer: runtime.get(cfg.id)?.job?.l1Photo || null,
    power: ha?.power[cfg.id] ?? null,
    canStart: byId[cfg.driver]?.prototype.startPrint !== require('./drivers/base').BaseDriver.prototype.startPrint,
    config: maskFields(fields, cfg.config),
    status: runtime.get(cfg.id)?.driver.status || null,
  };
}

function validatePrinter(body, existing) {
  const name = String(body.name || '').trim();
  if (!name) throw httpError(400, 'Name fehlt');
  const Driver = byId[body.driver];
  if (!Driver) throw httpError(400, 'Unbekannte Anbindung');
  const prev = existing?.driver === body.driver ? existing.config : null;
  const st = body.settings || {};
  const settings = {
    model: String(st.model || '').trim().slice(0, 80),
    area: String(st.area || '').replace(/[^\w-]/g, '').slice(0, 40), // Bereich (Printfarm, Raum)
    autoStart: st.autoStart === true || st.autoStart === 'true',
    hoursOffset: Math.max(0, Number(st.hoursOffset) || 0),
    slots: String(st.slots || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 16).join(', '),
    powerEntity: /^(switch|light|input_boolean)\.[\w]+$/.test(String(st.powerEntity || '').trim()) ? String(st.powerEntity).trim() : '',
    energyEntity: /^sensor\.[\w]+$/.test(String(st.energyEntity || '').trim()) ? String(st.energyEntity).trim() : '',
    autoOff: st.autoOff === true || st.autoOff === 'true',
    autoOffDelay: Math.max(1, Math.min(240, Number(st.autoOffDelay) || 10)),
    autoOffMaxTemp: Math.max(30, Math.min(120, Number(st.autoOffMaxTemp) || 50)),
    wledHost: require('./lib/wled').cleanHost(st.wledHost),
    wledSeg: Math.max(0, Math.min(31, Number(st.wledSeg) || 0)),
    wledBri: Math.max(1, Math.min(255, Number(st.wledBri) || 128)),
    wledProgress: st.wledProgress !== false && st.wledProgress !== 'false',
    ...require('./lib/startrules').cleanRules(st),
  };
  return { name, driver: body.driver, settings, config: validateFields(Driver.meta.fields, body.config, prev) };
}

function publicChannel(c) {
  return { ...c, config: maskFields(CHANNELS[c.type]?.fields || [], c.config), lastResult: channelResults.get(c.id) || null };
}

function validateChannel(body, existing) {
  const name = String(body.name || '').trim();
  const type = CHANNELS[body.type];
  if (!type) throw httpError(400, 'Unbekannter Kanaltyp');
  const prev = existing?.type === body.type ? existing.config : null;
  const validEvents = new Set(EVENTS.map((e) => e.id));
  return {
    name: name || type.label,
    type: body.type,
    enabled: body.enabled !== false,
    attachImage: Boolean(body.attachImage) && type.image,
    events: (Array.isArray(body.events) ? body.events : []).filter((e) => validEvents.has(e)),
    config: validateFields(type.fields, body.config, prev),
    knownEvents: EVENTS.map((e) => e.id), // alle Ereignisse, die beim Speichern zur Auswahl standen
  };
}

// ---------------------------------------------------------------- HTTP

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * PrintDock neu starten (z. B. nach dem Einspielen einer Sicherung).
 * Add-on: über den Supervisor. Docker/systemd (PRINTDOCK_RESTART=exit): Prozess beenden, der Dienst startet neu.
 * Sonst: 'manual' – von Hand neu starten.
 */
async function restartSelf() {
  if (process.env.SUPERVISOR_TOKEN) {
    setTimeout(() => {
      fetch('http://supervisor/addons/self/restart', { method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` } })
        .catch((err) => console.warn(`Neustart über den Supervisor fehlgeschlagen: ${err.message}`));
    }, 800);
    return 'auto';
  }
  if (process.env.PRINTDOCK_RESTART === 'exit') {
    setTimeout(() => process.exit(75), 800);
    return 'auto';
  }
  return 'manual';
}

const updater = require('./lib/updater');
/** Neuere Version bekannt? (für den Hinweis in der Oberfläche) */
function updateAvailable() {
  const last = updater.settings().last;
  return last?.latest && updater.cmp(last.latest, require('./package.json').version) > 0 ? last.latest.replace(/^v/, '') : null;
}
// Alle 6 Stunden nach Updates sehen (Fehler still – z. B. privates Repository ohne Token).
// Eine neue Version wird einmal gemeldet (Oberfläche und – wenn eingeschaltet – Benachrichtigung „Update verfügbar“).
const updNote = require('./lib/store').store('update-notice.json', { notified: null });
setTimeout(function autoCheck() {
  updater.check().then((r) => {
    broadcast('app', null);
    if (r?.newer && r.latest && updNote.data.notified !== r.latest) {
      updNote.data.notified = r.latest;
      updNote.save();
      console.log(`Update verfügbar: ${r.latest}`);
      notifier.dispatch('update', { id: 'printdock', name: 'PrintDock' }, null, { version: String(r.latest).replace(/^v/, '') }).catch(() => {});
    }
  }).catch((err) => console.warn(`Update-Prüfung: ${err.message}`));
  setTimeout(autoCheck, 6 * 3600_000).unref();
}, 90_000).unref();

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) reject(httpError(413, 'Anfrage zu groß'));
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {});
      } catch {
        reject(httpError(400, 'Ungültiges JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const APP_VERSION = require('./package.json').version;
const audit = require('./lib/audit');
/** Was Bediener (Rolle „operator“) ändern dürfen: Druckbetrieb, Filament am Drucker, Nachbearbeitung */
const OPERATOR_WRITES = [
  /^scad\/[^/]+\/(render|export)$/, /^scad\/params$/,
  /^queue$/, /^queue\/[^/]+$/, /^queue\/[^/]+\/(start|dry-start|dry-cancel|resolve|requeue)$/, /^queue\/reorder$/,
  /^printers\/[^/]+\/(plate-clear|command|power)$/,
  /^history\/[^/]+\/(fail|unfail|requeue|dismiss)$/, /^archive\/[^/]+\/(assign|reprint)$/,
  /^orders\/[^/]+\/(plan|post|mode)$/, /^labels\/printed$/,
  /^spools\/[^/]+\/(weigh|book|dried)$/, /^filament\/(assign|from-slot|ignore|disarm|dry)$/,
  /^reslice\/jobs(\/[^/]+(\/retry)?)?$/, /^reslice\/dismiss$/,
  /^rfid(\/.*)?$/, /^stations\/[^/]+\/(weigh|tare|identify|write)$/,
  /^push(\/[a-f0-9]{64}(\/test)?)?$/,
  /^filament\/shop\/order(\/[^/]+\/arrived)?$/,
  /^sales\/orders\/[^/]+\/(ship|seen|production|stock|label|hold|box)$/, /^sales\/seen$/, /^sales\/boxes\/(plan|cut)$/, /^sales\/stock\/(adjust|restock)$/,
];
function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Verboten' });
  fs.readFile(file, (err, buf) => {
    if (err) return sendJson(res, 404, { error: 'Nicht gefunden' });
    // index.html: Skripte mit Versionsnummer laden, damit nach einem Update nie alte Dateien aus dem Cache kommen
    if (file.endsWith('index.html')) buf = Buffer.from(buf.toString('utf8').replace(/(src|href)="((?:[\w-]+\/)?[\w-]+\.(?:js|svg|webmanifest))"/g, `$1="$2?v=${APP_VERSION}"`));
    const etag = `"${crypto.createHash('sha1').update(buf).digest('base64').slice(0, 20)}"`;
    // Immer beim Server nachfragen (304, wenn unverändert) – Browser und Home-Assistant-App cachen sonst alte Stände
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, headers);
    res.end(buf);
  });
}

/** Kompakte Daten für PrintDock Screen: nächste Aufträge, Spulen an den Werkzeugen, Lager, fällige Wartung. */
function screenView(cfg, req) {
  const fil = require('./lib/app').moduleOn('filament') ? filament.view() : { spools: [], printers: [] };
  const spoolOut = (s) => s && { id: s.id, nr: s.nr, material: s.material, brand: s.brand || '', colorName: s.colorName || '', color: s.color, remaining: Math.round(s.remaining || 0) };
  const pf = fil.printers.find((p) => p.id === cfg.id);
  const slots = (pf?.slots || []).map((sl) => ({ key: sl.key, label: sl.label, material: sl.material || null, spool: spoolOut(fil.spools.find((s) => s.id === sl.spoolId)) || null }));
  const spools = fil.spools.filter((s) => !s.archived && (!s.slot || s.slot.printerId === cfg.id)).sort((a, b) => String(a.material).localeCompare(b.material) || String(a.nr).localeCompare(b.nr)).slice(0, 80).map(spoolOut);
  const queue = production.queueView()
    .filter((q) => ['queued', 'sending', 'printing'].includes(q.status) && (q.printerId === cfg.id || (!q.printerId && q.modelMatch !== false)))
    .slice(0, 12)
    .map((q) => ({
      id: q.id, status: q.status, mine: q.printerId === cfg.id,
      name: q.part?.name || q.file?.name || 'Auftrag',
      order: q.order ? `${q.order.nr || ''} ${q.order.title || ''}`.trim() : '',
      estimatedSec: q.file?.meta?.estimatedSec || null,
      materials: (q.file?.meta?.materials || []).slice(0, 4).map((m) => ({ type: m.type || '', color: m.color || null, grams: m.grams || null })),
      wait: q.waitReason || null,
    }));
  const tasks = production.maintenanceView().tasks.filter((t) => t.printerId === cfg.id)
    .map((t) => ({ id: t.id, title: t.title, state: t.state, remaining: t.remaining, unit: t.unitLabel, ratio: Math.round(t.ratio * 100) }));
  const screenUpdate = req ? screenPkg.offerFor(String(req.headers['x-screen-version'] || '').trim()) : null;
  return { printer: { id: cfg.id, name: cfg.name }, plateCheck: Boolean(require('./lib/app').plateCheck), queue, slots, spools, maintenance: tasks, version: APP_VERSION, screenUpdate };
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const [, resource, id, action] = parts;

  // ---- App-Einstellungen und Login (ohne Anmeldung erreichbar)
  if (resource === 'app' && !id && req.method === 'GET') app.renew(req, res);
  if (resource === 'app' && !id && req.method === 'GET') return sendJson(res, 200, { ...app.publicSettings(req), directUrl: ha.directUrl, statusBase: relay?.linkBase() || null, update: updateAvailable() });
  if (resource === 'login' && req.method === 'POST') {
    const lb = await readBody(req);
    app.login(req, res, lb);
    audit.log({ user: String(lb.user || '').slice(0, 40), method: 'POST', path: 'login' });
    return sendJson(res, 200, { ok: true });
  }
  if (resource === 'logout' && req.method === 'POST') {
    app.logout(req, res);
    return sendJson(res, 200, { ok: true });
  }
  // Ersteinrichtung ist ohne Login möglich, solange sie nicht abgeschlossen ist
  const setupOpen = !app.publicSettings(req).setupDone;
  if (!app.isAuthed(req) && !(setupOpen && resource === 'app')) throw httpError(401, 'Bitte anmelden');

  // Rollen: Bediener dürfen schauen und den Druckbetrieb bedienen, aber nichts einstellen
  const me = app.who(req);
  const sub = parts.slice(1).join('/');
  if (me.role === 'operator') {
    const adminGet = /^(backup|autobackup|storage|remote|relay|portal|users|audit|printers\/[^/]+\/diagnostics|update|sales\/invoices|sales\/customers)/.test(sub);
    if ((req.method === 'GET' && adminGet) || (req.method !== 'GET' && !OPERATOR_WRITES.some((re) => re.test(sub)))) throw httpError(403, 'Nur für Admins – als Bediener nicht erlaubt');
  }
  if (req.method !== 'GET' && resource !== 'push') { // Geräte frischen ihre Anmeldung bei jedem Start auf
    audit.log({ user: me.name || (me.kind === 'local' ? 'Heimnetz' : me.kind === 'open' ? null : me.kind), role: me.role, method: req.method, path: sub });
  }

  // ---- Status-Server für Kunden-Links
  if (resource === 'relay') {
    if (!id && req.method === 'GET') return sendJson(res, 200, relay.view());
    if (!id && req.method === 'PUT') return sendJson(res, 200, await relay.save(await readBody(req)));
    if (id === 'test' && req.method === 'POST') return sendJson(res, 200, await relay.test());
    if (id === 'sync' && req.method === 'POST') {
      await relay.syncAll();
      return sendJson(res, 200, relay.view());
    }
  }

  // ---- Eigenes Erscheinungsbild (Theme-Pakete)
  if (resource === 'themes') {
    const themes = require('./lib/themes');
    if (!id && req.method === 'GET') return sendJson(res, 200, themes.list());
    if (!id && req.method === 'POST') {
      const buf = await new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (c) => { size += c.length; if (size > 8.5 * 1024 * 1024) { reject(httpError(413, 'Theme-Paket ist zu groß (höchstens 8 MB)')); req.destroy(); } else chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
      });
      const th = themes.install(buf);
      broadcast('app', null);
      return sendJson(res, 200, th);
    }
    if (id && req.method === 'DELETE') {
      themes.remove(id);
      if (app.publicSettings(req).skin === id) app.save({ skin: 'printdock' });
      broadcast('app', null);
      return sendJson(res, 200, themes.list());
    }
  }

  // ---- Eingang: Bestellungen und Anfragen aus allen Quellen (Verkauf, Druckportal, Portal-Shop)
  if (resource === 'eingang' && req.method === 'GET') {
    const salesOn = app.moduleOn('sales');
    const portalOn = Boolean(portal?.on) && me.role !== 'operator';
    const ordersOn = app.moduleOn('orders');
    return sendJson(res, 200, await require('./lib/eingang').build({ sales, portal, production, salesOn, portalOn, ordersOn }, { refresh: url.searchParams.get('refresh') === '1' }));
  }

  // ---- Modelle (OpenSCAD im Browser bearbeiten, auf dem Server rendern)
  if (resource === 'scad') {
    if (!app.moduleOn('scad')) throw httpError(409, 'Modelle sind ausgeschaltet (Einstellungen → Allgemein → Funktionen)');
    const scad = require('./lib/scad');
    const [, , b2, b3, b4] = parts;
    const readBig = (max) => new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(httpError(413, 'Datei zu groß')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
    const json = async () => { const b = await readBig(8 * 1024 * 1024); try { return b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw httpError(400, 'Ungültiges JSON'); } };
    const sendStl = (r, name) => {
      res.writeHead(200, {
        'Content-Type': 'model/stl', 'Content-Length': r.stl.length, 'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Scad-Info': Buffer.from(JSON.stringify({ log: r.log, ms: r.ms, cached: r.cached, backend: r.backend, info: r.info })).toString('base64'),
      });
      res.end(r.stl);
    };
    const renderErr = (err) => { if (err.log) return sendJson(res, err.status || 422, { error: err.message, log: err.log }); throw err; };
    if (!b2 && req.method === 'GET') return sendJson(res, 200, scad.list());
    if (!b2 && req.method === 'POST') { const r = await scad.save(null, await json()); broadcast('scad', null); return sendJson(res, 201, r); }
    if (b2 === 'template' && req.method === 'GET') return sendJson(res, 200, { code: scad.TEMPLATE });
    // Schriften + Bibliothek in einem Paket für das Rechnen im Browser
    if (b2 === 'bundle' && req.method === 'GET') {
      const b = scad.bundle();
      const etag = `"${b.version}"`;
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.buf.length, ETag: etag, 'Cache-Control': 'no-cache', 'X-Scad-Engine': require('./lib/scad-engine').engine().version });
      return res.end(b.buf);
    }
    if (b2 === 'settings' && req.method === 'PUT') return sendJson(res, 200, scad.saveSettings(await json()));
    if (b2 === 'lib' && !b3 && req.method === 'GET') return sendJson(res, 200, scad.libList());
    if (b2 === 'lib' && !b3 && req.method === 'POST') {
      const name = decodeURIComponent(req.headers['x-filename'] || '');
      if (!name) throw httpError(400, 'Dateiname fehlt');
      const r = scad.libAdd(name, await readBig(40 * 1024 * 1024));
      broadcast('scad', null);
      return sendJson(res, 200, r);
    }
    if (b2 === 'lib' && b3 && req.method === 'DELETE') { const r = scad.libRemove(decodeURIComponent(parts.slice(3).join('/'))); broadcast('scad', null); return sendJson(res, 200, r); }
    // Vorschau für ungespeicherten Code (Editor) – Parameter lesen
    if (b2 === 'params' && req.method === 'POST') return sendJson(res, 200, await scad.readParams(String((await json()).code || '')));
    if (b2 && !b3 && req.method === 'GET') return sendJson(res, 200, scad.get(b2));
    if (b2 && !b3 && req.method === 'PUT') { const r = await scad.save(b2, await json()); broadcast('scad', null); return sendJson(res, 200, r); }
    if (b2 && !b3 && req.method === 'DELETE') { const r = scad.remove(b2); broadcast('scad', null); return sendJson(res, 200, r); }
    if (b2 && b3 === 'source' && req.method === 'GET') {
      const m = scad.get(b2);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${m.name}.scad`)}` });
      return res.end(m.code);
    }
    if (b2 && b3 === 'render' && req.method === 'POST') {
      const body = await json();
      try { return sendStl(await scad.renderModel(b2, body), `${scad.get(b2).name}.stl`); } catch (err) { return renderErr(err); }
    }
    if (b2 && b3 === 'stl' && req.method === 'GET') {
      const values = (() => { try { return JSON.parse(url.searchParams.get('values') || '{}'); } catch { return {}; } })();
      try { return sendStl(await scad.renderModel(b2, { values, presetId: url.searchParams.get('preset') || undefined }), `${url.searchParams.get('name') || scad.get(b2).name}.stl`); } catch (err) { return renderErr(err); }
    }
    if (b2 && b3 === 'export' && req.method === 'POST') {
      // im Browser gerechnet: STL kommt als Datei, die Angaben stehen in ?meta=
      const isStl = /model\/stl|octet-stream/.test(req.headers['content-type'] || '');
      const body = isStl ? { ...(() => { try { return JSON.parse(url.searchParams.get('meta') || '{}'); } catch { return {}; } })(), stl: await readBig(300 * 1024 * 1024) } : await json();
      let r;
      try { r = await scad.exportModel(b2, body); } catch (err) { return renderErr(err); }
      broadcast('files', null);
      // gleich umslicen (wenn eingeschaltet und gewünscht)
      const jobs = [];
      if (r.part && Array.isArray(body.slicePrinters) && app.moduleOn('reslice')) {
        for (const printerId of body.slicePrinters.slice(0, 10)) {
          try { jobs.push(await reslice.createJob({ partId: r.part.id, printerId, by: me.name || null })); } catch (err) { jobs.push({ printerId, error: err.message }); }
        }
      }
      return sendJson(res, 200, { ...r, jobs });
    }
    if (b2 && b3 === 'presets' && !b4 && req.method === 'POST') { const r = scad.savePreset(b2, await json()); broadcast('scad', null); return sendJson(res, 200, r); }
    if (b2 && b3 === 'presets' && b4 && req.method === 'DELETE') { const r = scad.removePreset(b2, b4); broadcast('scad', null); return sendJson(res, 200, r); }
    throw httpError(404, 'Unbekannte Adresse');
  }

  // ---- Laser: Materialtest und Rippenlampe
  if (resource === 'laser') {
    if (!app.moduleOn('laser')) throw httpError(409, 'Laser ist ausgeschaltet (Einstellungen → Allgemein → Funktionen)');
    const [, , b2, b3, b4] = parts;
    const q = (k, def = '') => url.searchParams.get(k) ?? def;
    const file = (f) => {
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.buf.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
      res.end(f.buf);
    };
    if (!b2 && req.method === 'GET') return sendJson(res, 200, laser.view());
    if (b2 === 'lamp' && !b3 && req.method === 'PUT') return sendJson(res, 200, laser.saveLamp(await readBody(req)));
    if (b2 === 'lamp' && b3 === 'file' && req.method === 'GET') return file(laser.lampFile({ sheet: q('sheet', '1'), format: q('format', 'lbrn2') }));
    if (b2 === 'materials') {
      if (!b3 && req.method === 'POST') return sendJson(res, 200, laser.saveMaterial(null, await readBody(req)));
      if (b3 && !b4 && req.method === 'PUT') return sendJson(res, 200, laser.saveMaterial(b3, await readBody(req)));
      if (b3 && !b4 && req.method === 'DELETE') return sendJson(res, 200, laser.removeMaterial(b3));
      if (b3 && b4 === 'test' && req.method === 'POST') return sendJson(res, 200, laser.newTest(b3, await readBody(req)));
      if (b3 && b4 === 'test' && req.method === 'GET') return file(laser.testFile(b3, q('format', 'lbrn2')));
      if (b3 && b4 === 'pick' && req.method === 'POST') return sendJson(res, 200, laser.pick(b3, await readBody(req)));
      if (b3 && b4 === 'fit' && req.method === 'GET') return file(laser.fitFile(b3, q('format', 'lbrn2')));
      if (b3 && b4 === 'fit' && req.method === 'POST') return sendJson(res, 200, laser.pickFit(b3, await readBody(req)));
    }
    throw httpError(404, 'Unbekannte Adresse');
  }

  // ---- Verkauf (Etsy und weitere Kanäle)
  if (resource === 'sales') {
    const sendFile = (f, inline = true) => {
      res.writeHead(200, { 'Content-Type': f.type || 'application/pdf', 'Content-Length': f.buf.length, 'Cache-Control': 'no-store', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` });
      res.end(f.buf);
    };
    {
      const [, , b2, b3, b4, b5] = parts;
      if (b2 && app.moduleOn('sales')) {
        // Rechnungen
        if (b2 === 'invoices') {
          if (!b3 && req.method === 'GET') return sendJson(res, 200, invoices.list({ q: url.searchParams.get('q') || '', from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '', status: url.searchParams.get('status') || '' }));
          if (b3 === 'settings' && req.method === 'GET') return sendJson(res, 200, invoices.view());
          if (b3 === 'settings' && req.method === 'PUT') return sendJson(res, 200, invoices.saveSettings(await readBody(req)));
          if (b3 === 'company' && req.method === 'PUT') return sendJson(res, 200, invoices.saveCompany(await readBody(req)));
          if (b3 === 'verify' && req.method === 'GET') return sendJson(res, 200, invoices.verify());
          if (b3 === 'drafts' && !b4 && req.method === 'POST') return sendJson(res, 200, invoices.newDraft(await readBody(req)));
          if (b3 === 'drafts' && b4 && !b5 && req.method === 'PUT') return sendJson(res, 200, invoices.saveDraft(b4, await readBody(req)));
          if (b3 === 'drafts' && b4 && !b5 && req.method === 'DELETE') { invoices.deleteDraft(b4); return sendJson(res, 200, { ok: true }); }
          if (b3 === 'drafts' && b4 && b5 === 'finalize' && req.method === 'POST') return sendJson(res, 200, await invoices.finalize(b4, { who: me.name || me.kind || null }));
          if (b3 === 'drafts' && b4 && b5 === 'preview' && req.method === 'GET') return sendFile({ buf: await invoices.preview(b4), name: 'Entwurf.pdf' });
          if (b3 === 'export' && b4 === 'datev' && req.method === 'GET') { const r = invoices.datev({ from: url.searchParams.get('from'), to: url.searchParams.get('to') }); return sendFile({ buf: r.buf, name: r.name, type: 'text/csv; charset=windows-1252' }, false); }
          if (b3 === 'export' && b4 === 'zip' && req.method === 'GET') { const r = invoices.exportZip({ from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '' }); return sendFile({ buf: r.buf, name: r.name, type: 'application/zip' }, false); }
          if (b3 === 'export' && b4 === 'ledger' && req.method === 'GET') return sendFile({ buf: invoices.ledgerCsv({ from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '' }), name: 'Rechnungsausgangsbuch.csv', type: 'text/csv; charset=utf-8' }, false);
          if (b3 === 'procedure' && req.method === 'GET') return sendFile({ buf: Buffer.from(invoices.procedureDoc(), 'utf8'), name: 'Verfahrensdokumentation.md', type: 'text/markdown; charset=utf-8' }, false);
          if (b3 && !b4 && req.method === 'GET') return sendJson(res, 200, invoices.get(b3));
          if (b3 && b4 === 'pdf' && req.method === 'GET') return sendFile(invoices.file(b3, 'pdf'), url.searchParams.get('dl') !== '1');
          if (b3 && b4 === 'xml' && req.method === 'GET') return sendFile(invoices.file(b3, 'xml'), false);
          if (b3 && b4 === 'cancel' && req.method === 'POST') return sendJson(res, 200, await invoices.cancel(b3, { reason: (await readBody(req)).reason, who: me.name || me.kind || null }));
          if (b3 && b4 === 'paid' && req.method === 'POST') { const b = await readBody(req); return sendJson(res, 200, invoices.setPaid(b3, b.paid !== false, b.how)); }
        }
        // Kunden
        if (b2 === 'customers') {
          if (!b3 && req.method === 'GET') return sendJson(res, 200, sales.customerList());
          if (!b3 && req.method === 'POST') return sendJson(res, 200, sales.customers.saveCustomer(null, await readBody(req)));
          if (b3 && req.method === 'GET') return sendJson(res, 200, sales.customer(b3));
          if (b3 && req.method === 'PUT') return sendJson(res, 200, sales.customers.saveCustomer(b3, await readBody(req)));
          if (b3 && req.method === 'DELETE') { sales.customers.remove(b3); return sendJson(res, 200, { ok: true }); }
        }
        // Artikel (was verkauft wird – Shop, Etsy …)
        if (b2 === 'items') {
          const A = sales.catalog;
          if (!b3 && req.method === 'GET') return sendJson(res, 200, { articles: A.list(), options: A.options(), shop: { ready: portal.shopArticles(), on: portal.on, supported: portal.shop.supported, version: portal.state.version || null, base: portal.on ? portal.base() : null }, channels: sales.articles() });
          if (!b3 && req.method === 'POST') return sendJson(res, 200, A.create(await readBody(req)));
          if (b3 === 'images' && !b4 && req.method === 'POST') {
            const buf = await new Promise((resolve, reject) => {
              const chunks = [];
              let size = 0;
              req.on('data', (c) => { size += c.length; if (size > 8 * 1024 * 1024) { reject(httpError(413, 'Bild ist zu groß (höchstens 8 MB)')); req.destroy(); } else chunks.push(c); });
              req.on('end', () => resolve(Buffer.concat(chunks)));
              req.on('error', reject);
            });
            return sendJson(res, 200, A.addImage(buf));
          }
          if (b3 === 'images' && b4 && req.method === 'GET') {
            const f = A.imageFile(b4);
            if (!f) return sendJson(res, 404, { error: 'Bild nicht gefunden' });
            res.writeHead(200, { 'Content-Type': b4.endsWith('.png') ? 'image/png' : b4.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
            return fs.createReadStream(f).pipe(res);
          }
          if (b3 === 'photo' && req.method === 'POST') {
            // Foto vom letzten fertigen Druck einer der Druckdateien als Artikelbild übernehmen
            const ids = new Set();
            for (const r of ((await readBody(req)).refs || []).map(String)) {
              if (r.startsWith('f:')) ids.add(r.slice(2));
              if (r.startsWith('p:')) for (const v of require('./lib/parts').variants(r.slice(2)) || []) ids.add(v.id);
            }
            const h = history.filter((x) => x.photo && x.result === 'finished' && ids.has(x.fileId)).sort((a, b) => String(b.endedAt || b.startedAt || '').localeCompare(String(a.endedAt || a.startedAt || '')))[0];
            if (!h) throw httpError(404, 'Kein Foto gefunden – Fotos entstehen nach dem Druck, wenn der Drucker eine Kamera hat und „Foto nach dem Druck“ an ist.');
            const file = await photoFile(`${h.id}.jpg`);
            if (!file) throw httpError(404, 'Foto nicht mehr vorhanden');
            return sendJson(res, 200, A.addImage(fs.readFileSync(file)));
          }
          if (b3 === 'sync' && req.method === 'POST') return sendJson(res, 200, { ...(await A.syncAll()), stock: await A.pushShopStock().catch((err) => ({ error: err.message })) });
          if (b3 === 'import' && req.method === 'POST') return sendJson(res, 200, await A.importShop());
          if (b3 && !b4 && req.method === 'PUT') return sendJson(res, 200, A.update(b3, await readBody(req)));
          if (b3 && !b4 && req.method === 'DELETE') return sendJson(res, 200, await A.remove(b3));
          if (b3 && b4 === 'sync' && req.method === 'POST') { await A.syncShop(b3); await A.pushShopStock().catch(() => {}); return sendJson(res, 200, A.view(A.get(b3))); }
        }
        // Kanal-Artikel (Etsy …) mit einem Artikel verknüpfen
        if (b2 === 'links' && req.method === 'PUT') return sendJson(res, 200, sales.linkArticle(await readBody(req)));
        // Lager
        if (b2 === 'stock') {
          if (!b3 && req.method === 'GET') return sendJson(res, 200, { items: sales.stock.list(), restock: sales.stock.restockView() });
          if (b3 === 'moves' && req.method === 'GET') return sendJson(res, 200, sales.stock.moves(url.searchParams.get('ref') || null));
          if (b3 === 'adjust' && req.method === 'POST') return sendJson(res, 200, sales.stock.adjust(await readBody(req)));
          if (b3 === 'restock' && req.method === 'POST') return sendJson(res, 200, sales.stock.restock(await readBody(req)));
          if (b3 === 'remove' && req.method === 'POST') return sendJson(res, 200, sales.stock.remove((await readBody(req)).ref));
          if (b3 === 'sync' && req.method === 'POST') { const b = await readBody(req); return sendJson(res, 200, await sales.syncArticleStock(b.channel, b.key)); }
        }
        // Regeln
        if (b2 === 'rules') {
          if (!b3 && req.method === 'POST') return sendJson(res, 200, sales.saveRule(null, await readBody(req)));
          if (b3 && !b4 && req.method === 'PUT') return sendJson(res, 200, sales.saveRule(b3, await readBody(req)));
          if (b3 && !b4 && req.method === 'DELETE') return sendJson(res, 200, sales.deleteRule(b3));
          if (b3 && b4 === 'move' && req.method === 'POST') return sendJson(res, 200, sales.moveRule(b3, Number((await readBody(req)).dir)));
        }
        // DHL
        if (b2 === 'dhl') {
          if (!b3 && req.method === 'PUT') return sendJson(res, 200, sales.saveDhl(await readBody(req)));
          if (b3 === 'test' && req.method === 'POST') return sendJson(res, 200, await sales.dhlTest());
        }
        // Versandkartons
        if (b2 === 'boxes') {
          const B = sales.boxes;
          const q = (k, def = '') => url.searchParams.get(k) ?? def;
          if (!b3 && req.method === 'GET') return sendJson(res, 200, B.view());
          if (!b3 && req.method === 'POST') return sendJson(res, 200, B.saveBox(null, await readBody(req)));
          if (b3 === 'settings' && req.method === 'PUT') return sendJson(res, 200, B.saveSettings(await readBody(req)));
          if (b3 === 'preview' && req.method === 'POST') return sendJson(res, 200, B.preview(await readBody(req)));
          if (b3 === 'materials' && !b4 && req.method === 'POST') return sendJson(res, 200, B.saveMaterial(null, await readBody(req)));
          if (b3 === 'materials' && b4 && req.method === 'PUT') return sendJson(res, 200, B.saveMaterial(b4, await readBody(req)));
          if (b3 === 'materials' && b4 && req.method === 'DELETE') return sendJson(res, 200, B.removeMaterial(b4));
          if (b3 === 'orders' && req.method === 'GET') return sendJson(res, 200, sales.boxCandidates());
          if (b3 === 'plan' && !b4 && req.method === 'POST') return sendJson(res, 200, sales.boxPlanView((await readBody(req)).ids || []));
          if (b3 === 'plan' && b4 === 'file' && req.method === 'GET') return sendFile(sales.boxPlanFile(q('ids').split(',').filter(Boolean), q('sheet', '1'), q('format', 'lbrn2')), false);
          if (b3 === 'cut' && req.method === 'POST') { const b = await readBody(req); return sendJson(res, 200, sales.markBoxCut(b.ids || [], b.on !== false)); }
          if (b3 && !b4 && req.method === 'PUT') return sendJson(res, 200, B.saveBox(b3, await readBody(req)));
          if (b3 && !b4 && req.method === 'DELETE') return sendJson(res, 200, B.removeBox(b3));
          if (b3 && b4 === 'file' && req.method === 'GET') return sendFile(B.file(b3, { format: q('format', 'lbrn2'), count: q('count', '1'), text: q('text') }), false);
        }
        // Bestellung: Rechnung, Lieferschein, Etikett, Anhalten, Karton
        if (b2 === 'orders' && b3) {
          if (b4 === 'invoice' && req.method === 'POST') return sendJson(res, 200, sales.invoiceDraft(b3));
          if (b4 === 'delivery' && req.method === 'GET') return sendFile(await sales.deliveryNote(b3));
          if (b4 === 'label' && req.method === 'POST') return sendJson(res, 200, await sales.createLabel(b3, await readBody(req)));
          if (b4 === 'label' && req.method === 'GET') return sendFile(sales.labelFile(b3));
          if (b4 === 'label' && req.method === 'DELETE') return sendJson(res, 200, await sales.cancelLabel(b3));
          if (b4 === 'hold' && req.method === 'POST') return sendJson(res, 200, sales.setHold(b3, (await readBody(req)).on !== false));
          if (b4 === 'box' && req.method === 'PUT') return sendJson(res, 200, sales.setOrderBox(b3, await readBody(req)));
          if (b4 === 'boxfile' && req.method === 'GET') return sendFile(sales.orderBoxFile(b3, { format: url.searchParams.get('format') || 'lbrn2', text: url.searchParams.get('text') ?? undefined }), false);
        }
      }
    }

    const [, , a2, a3, a4] = parts; // sales/<a2>/<a3>/<a4>
    if (!id && req.method === 'GET') return sendJson(res, 200, sales.view());
    if (!app.moduleOn('sales')) throw httpError(409, 'Verkauf ist ausgeschaltet (Einstellungen → Allgemein → Funktionen)');
    if (id === 'sync' && req.method === 'POST') return sendJson(res, 200, await sales.sync());
    if (id === 'seen' && req.method === 'POST') return sendJson(res, 200, sales.seen());
    if (id === 'articles' && req.method === 'GET') return sendJson(res, 200, sales.articles());
    if (id === 'articles' && req.method === 'PUT') return sendJson(res, 200, sales.saveMapping(await readBody(req)));
    if (id === 'orders') {
      if (!a3 && req.method === 'GET') return sendJson(res, 200, sales.orders({ status: url.searchParams.get('status') || '' }));
      if (a3 && !a4 && req.method === 'GET') return sendJson(res, 200, sales.order(a3));
      if (a3 && !a4 && req.method === 'DELETE') { sales.remove(a3); return sendJson(res, 200, { ok: true }); }
      if (a3 && a4 === 'production' && req.method === 'POST') return sendJson(res, 200, await sales.createProductionAsync(a3, { plan: Boolean((await readBody(req)).plan) }));
      if (a3 && a4 === 'stock' && req.method === 'POST') return sendJson(res, 200, sales.setFromStock(a3, (await readBody(req)).on !== false));
      if (a3 && a4 === 'ship' && req.method === 'POST') return sendJson(res, 200, await sales.ship(a3, await readBody(req)));
      if (a3 && a4 === 'seen' && req.method === 'POST') return sendJson(res, 200, sales.seen(a3));
      if (a3 && a4 === 'unlink' && req.method === 'POST') return sendJson(res, 200, sales.unlinkProduction(a3));
    }
    if (id === 'channels' && a3) {
      if (!a4 && req.method === 'PUT') return sendJson(res, 200, sales.saveChannel(a3, await readBody(req)));
      if (a4 === 'connect' && req.method === 'POST') return sendJson(res, 200, sales.connectStart(a3, (await readBody(req)).redirectUri));
      if (a4 === 'finish' && req.method === 'POST') return sendJson(res, 200, await sales.connectFinish(a3, await readBody(req)));
      if (a4 === 'disconnect' && req.method === 'POST') return sendJson(res, 200, sales.disconnect(a3));
      if (a4 === 'test' && req.method === 'POST') return sendJson(res, 200, await sales.testChannel(a3));
      if (a4 === 'sync' && req.method === 'POST') return sendJson(res, 200, await sales.sync(a3));
      // Rücksprung von der Anmeldung beim Kanal (Browser kommt hierher zurück)
      if (a4 === 'callback' && req.method === 'GET') {
        let ok = true;
        let msg = '';
        try {
          if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error_description') || url.searchParams.get('error'));
          const ch = await sales.connectFinish(a3, { code: url.searchParams.get('code'), state: url.searchParams.get('state') });
          msg = `${ch.label} verbunden${ch.account?.shopName ? `: ${ch.account.shopName}` : ''}`;
        } catch (err) {
          ok = false;
          msg = err.message;
        }
        const e = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>PrintDock</title>${ok ? '<meta http-equiv="refresh" content="2;url=../../../../#saleschan">' : ''}<body style="font:16px system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1rem"><h2>${ok ? '✓' : '✗'} ${e(msg)}</h2><p><a href="../../../../#saleschan">Zurück zu PrintDock</a></p></body>`);
      }
    }
  }

  // ---- Druckportal (Aufträge, Status, Werkstatt live)
  if (resource === 'portal') {
    if (!id && req.method === 'GET') return sendJson(res, 200, portal.view());
    if (!id && req.method === 'PUT') return sendJson(res, 200, await portal.save(await readBody(req)));
    if (id === 'test' && req.method === 'POST') {
      await portal.test();
      return sendJson(res, 200, portal.view());
    }
    if (id === 'sync' && req.method === 'POST') return sendJson(res, 200, await portal.poll());
    if (id === 'werkstatt' && req.method === 'POST') {
      await portal.pushWerkstatt();
      return sendJson(res, 200, portal.view());
    }
    if (id === 'werkstatt' && req.method === 'GET') return sendJson(res, 200, portal.werkstattData());

    // Portal steuern: Anfragen, Angebote, Einstellungen, Materialien, Wartung
    if (id === 'inbox' && req.method === 'GET') return sendJson(res, 200, await portal.list(url.searchParams.get('refresh') === '1'));
    if (id === 'seen' && req.method === 'POST') return sendJson(res, 200, await portal.markSeen(null));
    if (id === 'orders' && action) {
      const act = parts[4] || '';
      if (!act && req.method === 'GET') return sendJson(res, 200, await portal.order(action));
      if (act === 'update' && req.method === 'POST') return sendJson(res, 200, await portal.orderUpdate(action, await readBody(req)));
      if (act === 'paid' && req.method === 'POST') return sendJson(res, 200, await portal.orderPaid(action, (await readBody(req)).paid));
      if (act === 'import' && req.method === 'POST') return sendJson(res, 200, await portal.takeOver(action));
      if (act === 'seen' && req.method === 'POST') return sendJson(res, 200, await portal.markSeen(action));
      if (!act && req.method === 'DELETE') return sendJson(res, 200, await portal.orderDelete(action));
    }
    if (id === 'items' && action && req.method === 'GET') {
      const act = parts[4] || '';
      if (act === 'mesh') {
        const buf = await portal.mesh(action, url.searchParams.get('name') || '');
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=600', 'Content-Length': buf.length });
        return res.end(buf);
      }
      if (act === 'file') {
        const f = await portal.file(action, url.searchParams.get('name') || '');
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': f.buf.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
        return res.end(f.buf);
      }
    }
    if (id === 'config' && req.method === 'GET') return sendJson(res, 200, await portal.config());
    if (id === 'config' && req.method === 'PUT') return sendJson(res, 200, await portal.saveConfig(await readBody(req)));
    if (id === 'materials' && !action && req.method === 'POST') return sendJson(res, 200, await portal.materialSave(await readBody(req)));
    if (id === 'materials' && action && req.method === 'DELETE') return sendJson(res, 200, await portal.materialDelete(action));
    if (id === 'testmail' && req.method === 'POST') return sendJson(res, 200, await portal.testmail());
    if (id === 'generator') {
      const act = parts[4] || '';
      if (!action && req.method === 'GET') return sendJson(res, 200, await portal.generator());
      if (!action && req.method === 'PUT') return sendJson(res, 200, await portal.generatorSave((await readBody(req)).teile));
      if (action === 'upload' && req.method === 'POST') return sendJson(res, 200, await portal.generatorUpload(await readBody(req)));
      if (action && act === 'scad' && req.method === 'GET') return sendJson(res, 200, await portal.generatorScad(action));
      if (action === 'zip' && req.method === 'POST') {
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => { size += c.length; if (size > 20.5 * 1024 * 1024) { reject(httpError(413, 'Die Zip ist zu groß (höchstens 20 MB)')); req.destroy(); } else chunks.push(c); });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        return sendJson(res, 200, await portal.generatorZip(buf));
      }
      if (action === 'import' && req.method === 'POST') return sendJson(res, 200, await portal.generatorImport(await readBody(req)));
      if (action === 'lib' && act && req.method === 'GET') return sendJson(res, 200, await portal.generatorLib(decodeURIComponent(act)));
      if (action === 'lib' && act && req.method === 'DELETE') return sendJson(res, 200, await portal.generatorLibDelete(decodeURIComponent(act)));
      if (action === 'lib' && !act && req.method === 'POST') { const b = await readBody(req); return sendJson(res, 200, await portal.generatorLibUpload(b.name, b.scad)); }
      if (action && !act && req.method === 'DELETE') return sendJson(res, 200, await portal.generatorDelete(action));
    }
    if (id === 'shop') {
      // /api/portal/shop[/items[/:id] | /stock | /image | /restock | /seen | /paypal-test | /settings | /orders[/:id/(status|seen)]]
      const act = parts[4] || '';
      const sub = parts[5] || '';
      if (!action && req.method === 'GET') return sendJson(res, 200, await portal.shopData());
      if (action === 'items' && !act && req.method === 'POST') return sendJson(res, 200, await portal.shopItemSave(await readBody(req)));
      if (action === 'items' && act && req.method === 'DELETE') return sendJson(res, 200, await portal.shopItemDelete(act));
      if (action === 'stock' && req.method === 'POST') { const b = await readBody(req); return sendJson(res, 200, await portal.shopStock(b.variantId, b)); }
      if (action === 'restock' && req.method === 'POST') {
        const r = await portal.shopRestock(await readBody(req));
        broadcast('production', null);
        return sendJson(res, 200, r);
      }
      if (action === 'seen' && req.method === 'POST') return sendJson(res, 200, await portal.shopSeen(null));
      if (action === 'paypal-test' && req.method === 'POST') return sendJson(res, 200, await portal.shopPaypalTest());
      if (action === 'settings' && req.method === 'PUT') { await portal.saveConfig(await readBody(req)); return sendJson(res, 200, await portal.shopData()); }
      if (action === 'orders' && !act && req.method === 'GET') return sendJson(res, 200, await portal.shopOrders(url.searchParams.get('status') || ''));
      if (action === 'orders' && act && sub === 'status' && req.method === 'POST') return sendJson(res, 200, await portal.shopOrderStatus(act, await readBody(req)));
      if (action === 'orders' && act && sub === 'seen' && req.method === 'POST') return sendJson(res, 200, await portal.shopSeen(act));
      if (action === 'photo' && req.method === 'POST') {
        // Foto vom letzten fertigen Druck einer der Druckdateien (Kamera nach dem Druck) als Artikelbild übernehmen
        const refs = ((await readBody(req)).refs || []).map(String);
        const ids = new Set();
        for (const r of refs) {
          if (r.startsWith('f:')) ids.add(r.slice(2));
          if (r.startsWith('p:')) for (const v of require('./lib/parts').variants(r.slice(2)) || []) ids.add(v.id);
        }
        const h = history.filter((x) => x.photo && x.result === 'finished' && ids.has(x.fileId)).sort((a, b) => String(b.endedAt || b.startedAt || '').localeCompare(String(a.endedAt || a.startedAt || '')))[0];
        if (!h) throw httpError(404, 'Kein Foto gefunden – Fotos entstehen nach dem Druck, wenn der Drucker eine Kamera hat und „Foto nach dem Druck“ an ist.');
        const file = await photoFile(`${h.id}.jpg`);
        if (!file) throw httpError(404, 'Foto nicht mehr vorhanden');
        return sendJson(res, 200, await portal.shopImage(fs.readFileSync(file)));
      }
      if (action === 'image' && req.method === 'POST') {
        const buf = await new Promise((resolve, reject) => {
          const chunks = [];
          let size = 0;
          req.on('data', (c) => { size += c.length; if (size > 15 * 1024 * 1024) { reject(httpError(413, 'Das Bild ist zu groß (höchstens 15 MB)')); req.destroy(); } else chunks.push(c); });
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
        return sendJson(res, 200, await portal.shopImage(buf));
      }
    }
    if (id === 'wartung' && !action && req.method === 'GET') return sendJson(res, 200, await portal.wartung());
    if (id === 'wartung' && action && req.method === 'PUT') {
      const b = await readBody(req);
      return sendJson(res, 200, await portal.setWartung(action, b.an, b.text));
    }
  }

  // ---- Plattform-Check
  if (resource === 'platform' && req.method === 'GET') {
    return sendJson(res, 200, await require('./lib/platform').check({
      ffmpeg: ffmpegAvailable, ffmpegPath, ha, remote, port: PORT, directUrl: ha.directUrl,
      inboxDir: require('./lib/inbox').INBOX_DIR, backupDir: require('./lib/autobackup').BACKUP_DIR, storage,
    }));
  }

  // ---- Benutzer und Protokoll (nur Admins, siehe oben)
  if (resource === 'users') {
    if (!id && req.method === 'GET') return sendJson(res, 200, app.usersView());
    if (!id && req.method === 'POST') return sendJson(res, 201, app.saveUser(await readBody(req)));
    if (id && req.method === 'PUT') return sendJson(res, 200, app.saveUser(await readBody(req), id));
    if (id && req.method === 'DELETE') return sendJson(res, 200, app.removeUser(id));
  }
  if (resource === 'audit' && req.method === 'GET') return sendJson(res, 200, audit.list({ limit: Math.min(1000, Number(url.searchParams.get('limit')) || 300), user: url.searchParams.get('user') || null }));

  // ---- Fernzugriff (Tailscale, Cloudflare Tunnel)
  if (resource === 'remote') {
    if (!id && req.method === 'GET') return sendJson(res, 200, remote.view());
    if (!id && req.method === 'PUT') return sendJson(res, 200, await remote.save(await readBody(req)));
    if (id === 'tailscale' && action === 'logout' && req.method === 'POST') return sendJson(res, 200, await remote.tailscaleLogout());
  }

  if (resource === 'app') {
    if (!id && req.method === 'PUT') {
      const before = app.moduleOn('homeassistant');
      app.save(await readBody(req));
      remote.authChanged();
      if (before !== app.moduleOn('homeassistant')) ha.init().catch(() => {});
      broadcast('app', null);
      return sendJson(res, 200, { ...app.publicSettings(req), directUrl: ha.directUrl, update: updateAvailable() });
    }
    if (id === 'key' && req.method === 'GET') return sendJson(res, 200, { apiKey: app.apiKey });
  }

  if (resource === 'stats' && req.method === 'GET') {
    const days = Math.max(0, Math.min(3650, Number(url.searchParams.get('days') ?? 30) || 0));
    // Demo-Drucke zählen nicht, sobald es echte Drucker gibt
    const { isDemo, separate } = require('./lib/demo');
    const sep = separate(printerConfigs);
    const demoIds = new Set(printerConfigs.filter(isDemo).map((p) => p.id));
    return sendJson(res, 200, stats.compute({
      history: sep ? history.filter((h) => !h.demo && !demoIds.has(h.printerId)) : history,
      usage: sep ? filament.usageRecords().filter((u) => !u.demo && !demoIds.has(u.printerId)) : filament.usageRecords(),
      printers: sep ? printerConfigs.filter((p) => !isDemo(p)) : printerConfigs, days,
    }));
  }

  if (resource === 'events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': verbunden\n\n');
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      clients.delete(res);
    });
    return;
  }

  if (resource === 'drivers' && req.method === 'GET') {
    return sendJson(res, 200, drivers.map((D) => D.meta));
  }

  // ---- Fotos (erste Schicht)
  if (resource === 'photos' && id && req.method === 'GET') {
    const name = String(id).replace(/[^\w.-]/g, '');
    const file = /\.jpg$/.test(name) ? await photoFile(name) : null;
    if (!file) throw httpError(404, 'Kein Foto');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
    return fs.createReadStream(file).pipe(res);
  }

  // ---- Verlauf
  // ---- Archiv: Suche, Filter, Export, Auftrag zuordnen, nochmal drucken
  if (resource === 'archive') {
    const deco = (h) => ({ ...h, costs: costs.forEntry(h) });
    if (id === 'export.csv' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="printdock-archiv-${new Date().toISOString().slice(0, 10)}.csv"` });
      return res.end(archive.csv(url.searchParams, deco));
    }
    if (!id && req.method === 'GET') return sendJson(res, 200, archive.query(url.searchParams, deco));
    if (id && action === 'candidates' && req.method === 'GET') return sendJson(res, 200, archive.candidates(id));
    if (id && action === 'assign' && req.method === 'POST') return sendJson(res, 200, archive.assign(id, await readBody(req)));
    if (id && action === 'reprint' && req.method === 'POST') return sendJson(res, 201, archive.reprint(id, await readBody(req)));
  }
  if (resource === 'history') {
    if (id && action === 'photo' && req.method === 'GET') {
      const file = await photoFile(`${String(id).replace(/[^\w-]/g, '')}.jpg`);
      if (!file) throw httpError(404, 'Kein Foto');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(file).pipe(res);
    }
    if (id && req.method === 'POST' && ['fail', 'unfail', 'requeue', 'dismiss'].includes(action)) {
      const body = action === 'fail' || action === 'requeue' ? await readBody(req) : {};
      if (action === 'fail') return sendJson(res, 200, failures.mark(id, body));
      if (action === 'unfail') return sendJson(res, 200, failures.unmark(id));
      if (action === 'requeue') return sendJson(res, 200, failures.requeue(id, body));
      return sendJson(res, 200, failures.dismiss(id));
    }
    if (req.method === 'GET') {
      const limit = Math.min(Number(url.searchParams.get('limit')) || 200, HISTORY_MAX);
      return sendJson(res, 200, history.slice(-limit).reverse().map((h) => ({ ...h, costs: costs.forEntry(h) })));
    }
    if (req.method === 'DELETE' && !id) {
      history = [];
      // nur die eigenen Fotos löschen (am Speicherort liegen ggf. auch andere Dinge)
      for (const d of new Set([PHOTO_DIR, storage.target('photos')])) {
        try {
          for (const n of fs.readdirSync(d)) if (/\.jpg$/i.test(n)) fs.rmSync(path.join(d, n), { force: true });
        } catch {
          /* Ordner fehlt */
        }
      }
      storage.clearRemote('photos').catch(() => {}); // auch auf dem NAS (SMB)
      saveHistory();
      return sendJson(res, 200, { ok: true });
    }
  }

  // ---- Benachrichtigungen
  if (resource === 'notification-types' && req.method === 'GET') {
    return sendJson(res, 200, {
      events: EVENTS,
      channels: Object.entries(CHANNELS).map(([key, c]) => ({ id: key, label: c.label, hint: c.hint, fields: c.fields, image: c.image })),
    });
  }

  // ---- Meldungen direkt an dieses Handy bzw. diesen Browser (Web Push). Jedes Gerät verwaltet nur sich selbst.
  if (resource === 'push') {
    const webpush = require('./lib/webpush');
    if (!id && req.method === 'GET') return sendJson(res, 200, webpush.publicInfo());
    if (!id && req.method === 'POST') return sendJson(res, 200, webpush.register(await readBody(req), me));
    if (id && !action && req.method === 'GET') return sendJson(res, 200, webpush.view(id));
    if (id && !action && req.method === 'PUT') return sendJson(res, 200, webpush.update(id, await readBody(req)));
    if (id && !action && req.method === 'DELETE') return sendJson(res, 200, webpush.remove(id));
    if (id && action === 'test' && req.method === 'POST') {
      try {
        await webpush.test(id, buildMessage('test', null, null));
      } catch (err) {
        throw err.status ? err : httpError(502, `Senden fehlgeschlagen: ${err.message}`);
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  if (resource === 'notifications') {
    if (!id && req.method === 'GET') return sendJson(res, 200, channels.map(publicChannel));
    if (!id && req.method === 'POST') {
      const c = { id: crypto.randomUUID(), ...validateChannel(await readBody(req)) };
      channels.push(c);
      saveChannels();
      broadcast('channels', null);
      return sendJson(res, 201, publicChannel(c));
    }
    const idx = channels.findIndex((c) => c.id === id);
    if (idx < 0) throw httpError(404, 'Kanal nicht gefunden');
    if (!action && req.method === 'PUT') {
      channels[idx] = { id, ...validateChannel(await readBody(req), channels[idx]) };
      saveChannels();
      broadcast('channels', null);
      return sendJson(res, 200, publicChannel(channels[idx]));
    }
    // Schnellschalter aus der Liste: Kamerabild an/aus, Kanal an/aus
    if (action === 'set' && req.method === 'POST') {
      const b = await readBody(req);
      if (typeof b.attachImage === 'boolean') channels[idx].attachImage = b.attachImage;
      if (typeof b.enabled === 'boolean') channels[idx].enabled = b.enabled;
      saveChannels();
      broadcast('channels', null);
      return sendJson(res, 200, publicChannel(channels[idx]));
    }
    if (!action && req.method === 'DELETE') {
      channels.splice(idx, 1);
      channelResults.delete(id);
      saveChannels();
      broadcast('channels', null);
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'test' && req.method === 'POST') {
      // Mit Kamerabild des ersten Druckers, der eine Kamera hat
      const withCam = printerConfigs.find((p) => runtime.get(p.id)?.driver.status.camera);
      try {
        await notifier.test(channels[idx], withCam || null, withCam ? runtime.get(withCam.id).driver.status : null);
      } catch (err) {
        throw httpError(502, `Senden fehlgeschlagen: ${err.message}`);
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  // ---- Übersicht
  if (resource === 'summary' && req.method === 'GET') return sendJson(res, 200, { ...production.summary(), ...filament.summary(), storageProblems: storage.problems() });

  // ---- Home Assistant
  if (resource === 'ha') {
    if (!id && req.method === 'GET') return sendJson(res, 200, ha.publicSettings());
    if (!id && req.method === 'PUT') {
      const r = await ha.saveSettings(await readBody(req));
      broadcast('ha', null);
      return sendJson(res, 200, r);
    }
    if (id === 'test' && req.method === 'POST') return sendJson(res, 200, await ha.test());
    if (id === 'entities' && req.method === 'GET') {
      const kind = url.searchParams.get('kind');
      return sendJson(res, 200, await ha.entities(kind === 'dryer' ? ['switch', 'input_boolean', 'button', 'input_button', 'script', 'number', 'input_number', 'climate', 'fan'] : undefined));
    }
    if (id === 'humidity-sensors' && req.method === 'GET') return sendJson(res, 200, await ha.humiditySensors());
    if (id === 'energy-sensors' && req.method === 'GET') return sendJson(res, 200, await ha.energySensors());
    if (id === 'emergency' && !action && req.method === 'GET') return sendJson(res, 200, emergency.view());
    if (id === 'emergency' && !action && req.method === 'PUT') return sendJson(res, 200, emergency.save(await readBody(req)));
    if (id === 'emergency' && action === 'test' && req.method === 'POST') return sendJson(res, 200, await emergency.test((await readBody(req)).id));
    if (id === 'blueprints' && !action && req.method === 'GET') return sendJson(res, 200, ha.blueprints());
    if (id === 'blueprints' && action === 'install' && req.method === 'POST') return sendJson(res, 200, await ha.installBlueprints());
    if (id === 'blueprints' && action && req.method === 'GET') {
      const f = ha.blueprintPath(action);
      if (!f) throw httpError(404, 'Vorlage nicht gefunden');
      res.writeHead(200, { 'Content-Type': 'text/yaml; charset=utf-8', 'Content-Disposition': `attachment; filename="${path.basename(f)}"` });
      return fs.createReadStream(f).pipe(res);
    }
    if (id === 'notify-services' && req.method === 'GET') return sendJson(res, 200, await ha.notifyServices());
    if (id === 'restart' && req.method === 'POST') return sendJson(res, 200, await ha.restartCore());
    if (id === 'card' && req.method === 'POST') {
      if (ha.publicSettings().addon) {
        ha.cardInstalled = false;
        await ha.installCard();
        return sendJson(res, 200, ha.publicSettings().card);
      }
      return sendJson(res, 200, await ha.registerCardResource());
    }
  }

  // ---- Updates
  if (resource === 'update') {
    if (!id && req.method === 'GET') return sendJson(res, 200, updater.settings());
    if (!id && req.method === 'PUT') return sendJson(res, 200, updater.saveSettings(await readBody(req)));
    if (id === 'check' && req.method === 'POST') {
      const r = await updater.check();
      broadcast('app', null);
      return sendJson(res, 200, r);
    }
    if (id === 'install' && req.method === 'POST') return sendJson(res, 200, await updater.install(restartSelf));
    if (id === 'file' && req.method === 'POST') {
      const buf = await new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (c) => { size += c.length; if (size > 60 * 1024 * 1024) { reject(httpError(413, 'Datei ist zu groß (höchstens 60 MB)')); req.destroy(); } else chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
      });
      return sendJson(res, 200, await updater.installFile(buf, restartSelf, { force: /[?&]force=1/.test(req.url) }));
    }
  }

  // ---- Datensicherung
  // ---- Speicherort (NAS) für Druckdateien, Fotos, Sicherungen
  if (resource === 'storage') {
    if (!id && req.method === 'GET') return sendJson(res, 200, storage.view());
    if (!id && req.method === 'PUT') return sendJson(res, 200, await storage.change(await readBody(req)));
    if (id === 'test' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.mode !== 'smb' && !String(b.path || '').trim()) throw httpError(400, 'Bitte einen Pfad angeben');
      return sendJson(res, 200, await storage.test(b.mode ? b : { mode: 'folder', path: b.path }));
    }
    if (id === 'sync' && req.method === 'POST') return sendJson(res, 200, { moved: await storage.catchUp() });
  }
  if (resource === 'autobackup') {
    const ab = require('./lib/autobackup');
    if (!id && req.method === 'GET') return sendJson(res, 200, ab.view());
    if (!id && req.method === 'PUT') return sendJson(res, 200, ab.save(await readBody(req)));
    if (id === 'run' && req.method === 'POST') return sendJson(res, 200, await ab.run(backupInfo()));
    if (id === 'file' && req.method === 'GET') {
      const n = path.basename(String(url.searchParams.get('name') || ''));
      const f = ab.filePath(n) || (/^printdock-.*\.zip$/.test(n) ? await storage.ensureLocal('backups', n).catch(() => null) : null);
      if (!f) throw httpError(404, 'Sicherung nicht gefunden');
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${path.basename(f)}"` });
      return fs.createReadStream(f).pipe(res);
    }
  }
  if (resource === 'backup') {
    const backup = require('./lib/backup');
    const { DATA_DIR } = require('./lib/store');
    if (!id && req.method === 'GET') {
      const day = new Date().toISOString().slice(0, 10);
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="printdock-backup-${day}.zip"`, 'Cache-Control': 'no-store' });
      try {
        await backup.writeBackup(DATA_DIR, res, { version: require('./package.json').version, printers: printerConfigs.length }, { extra: storage.backupExtras() });
        res.end();
      } catch (err) {
        console.warn(`Sicherung: ${err.message}`);
        res.destroy();
      }
      return;
    }
    if (id === 'restore' && req.method === 'POST') {
      const part = path.join(DATA_DIR, `${backup.PENDING}.part`);
      await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(part);
        req.pipe(out);
        out.on('finish', resolve);
        out.on('error', reject);
        req.on('error', reject);
      });
      let info;
      try {
        info = backup.inspect(part);
      } catch (err) {
        fs.rmSync(part, { force: true });
        return sendJson(res, 400, { error: err.status ? err.message : 'Das ist keine PrintDock-Sicherung' });
      }
      fs.renameSync(part, path.join(DATA_DIR, backup.PENDING));
      const restart = await restartSelf();
      return sendJson(res, 200, { ...info, restart });
    }
  }

  // ---- Demo-Daten
  if (resource === 'demo') {
    const ctx = { printerConfigs, startPrinter, stopPrinter, savePrinters, history, saveHistory, production, filament, broadcast };
    if (!id && req.method === 'GET') return sendJson(res, 200, { loaded: printerConfigs.some((p) => p.demo) });
    if (id === 'load' && req.method === 'POST') return sendJson(res, 200, await demoData.load(ctx));
    if (id === 'remove' && req.method === 'POST') return sendJson(res, 200, await demoData.remove(ctx));
  }

  // ---- Filament
  if (resource === 'spoolman') {
    if (!id && req.method === 'GET') return sendJson(res, 200, spoolman.publicSettings());
    if (!id && req.method === 'PUT') {
      const r = await spoolman.saveSettings(await readBody(req));
      broadcast('filament', null);
      return sendJson(res, 200, r);
    }
    if (id === 'test' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.url !== undefined) await spoolman.saveSettings({ url: b.url });
      return sendJson(res, 200, await spoolman.test());
    }
    if (id === 'sync' && req.method === 'POST') {
      const r = await spoolman.sync();
      return sendJson(res, 200, { ...r, settings: spoolman.publicSettings() });
    }
  }
  if (resource === 'filament') {
    if (!id && req.method === 'GET') return sendJson(res, 200, { ...filament.view(), spoolman: spoolman.publicSettings(), stations: stations.view(), dryers: drying.view() });
    if (id === 'dryers') {
      const b = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
      if (!action && req.method === 'POST') return sendJson(res, 201, drying.saveDryer(b));
      if (action && req.method === 'PUT') return sendJson(res, 200, drying.saveDryer(b, action));
      if (action && req.method === 'DELETE') { drying.deleteDryer(action); return sendJson(res, 200, { ok: true }); }
    }
    if (id === 'dry' && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, b.stop ? await drying.stop(b.key) : await drying.start(b.key, b));
    }
    if (id === 'disarm' && req.method === 'POST') { filament.disarm(); return sendJson(res, 200, { ok: true }); }
    // Feuchte-Messstellen (Sensor aus Home Assistant oder PrintDock Station → AMS/ACE-Einheit, Drucker oder Trockenbox)
    if (id === 'hum-sources') {
      const sid = action;
      if (!sid && req.method === 'POST') { const r = filament.saveHumSource(await readBody(req)); ha.pollHumidity().catch(() => {}); return sendJson(res, 201, r); }
      if (sid && req.method === 'PUT') { const r = filament.saveHumSource(await readBody(req), sid); ha.pollHumidity().catch(() => {}); return sendJson(res, 200, r); }
      if (sid && req.method === 'DELETE') { filament.deleteHumSource(sid); return sendJson(res, 200, { ok: true }); }
    }
    if (id === 'assign' && req.method === 'POST') {
      const b = await readBody(req);
      filament.assign(b.printerId, b.key, b.spoolId || null);
      return sendJson(res, 200, { ok: true });
    }
    if (id === 'from-slot' && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 201, filament.fromSlot(b.printerId, b.key, b));
    }
    if (id === 'ignore' && req.method === 'POST') {
      const b = await readBody(req);
      filament.ignoreSlot(b.printerId, b.key);
      return sendJson(res, 200, { ok: true });
    }
    if (id === 'settings' && req.method === 'PUT') return sendJson(res, 200, filament.saveSettings(await readBody(req)));
    if (id === 'humcheck' && req.method === 'GET') return sendJson(res, 200, humcheck.view());
    if (id === 'humcheck' && req.method === 'PUT') {
      const r = humcheck.save(await readBody(req));
      production.dispatch();
      return sendJson(res, 200, r);
    }
    if (id === 'mapping' && req.method === 'GET') {
      const cfg = printerConfigs.find((p) => p.id === url.searchParams.get('printerId'));
      // queueId = Eintrag der Warteschlange; fileId = Datei, die noch nicht eingereiht ist (Schnellstart am Handy)
      const fid = url.searchParams.get('fileId');
      const item = fid ? (files.get(fid) ? { id: null, fileId: fid, options: {} } : null) : production.getItem(url.searchParams.get('queueId'));
      if (!cfg || !item) throw httpError(404, 'Drucker oder Eintrag nicht gefunden');
      const map = filament.mappingFor(cfg, files.get(item.fileId), item.options);
      // Reservierungen anderer offener Drucke auf den Spulen dieses Druckers (Warnung im Startdialog)
      try {
        const r = reserve.compute();
        const recs = filament.spoolRecords();
        map.reservedOthers = {};
        for (const sl of map.slots) {
          const sp = sl.spool && recs.find((x) => x.nr === sl.spool.nr && !x.archived);
          if (!sp) continue;
          const others = Object.entries(r.items).filter(([qid]) => qid !== item.id).flatMap(([, it]) => it.uses.filter((u) => u.spoolId === sp.id));
          if (others.length) map.reservedOthers[sl.key] = { grams: others.reduce((a, u) => a + u.grams, 0), jobs: others.length };
        }
      } catch (err) {
        console.warn(`Reservierung: ${err.message}`);
      }
      return sendJson(res, 200, map);
    }
    if (id === 'reservations' && req.method === 'GET') return sendJson(res, 200, { ...reserve.compute(), shop: shop.view() });
    // Einkauf: Bezugsquellen und Bestellungen
    if (id === 'shop') {
      const b = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
      const oid = parts[4];
      if (!action && req.method === 'GET') return sendJson(res, 200, shop.view());
      if (action === 'source' && req.method === 'PUT') return sendJson(res, 200, shop.saveSource(b));
      if (action === 'order' && !oid && req.method === 'POST') return sendJson(res, 201, shop.order(b));
      if (action === 'order' && oid && parts[5] === 'arrived' && req.method === 'POST') return sendJson(res, 200, shop.arrived(oid));
      if (action === 'order' && oid && req.method === 'DELETE') { shop.remove(oid); return sendJson(res, 200, { ok: true }); }
    }
    if (id === 'check' && req.method === 'GET') {
      const cfg = printerConfigs.find((p) => p.id === url.searchParams.get('printerId'));
      const item = production.getItem(url.searchParams.get('queueId'));
      if (!cfg || !item) throw httpError(404, 'Drucker oder Eintrag nicht gefunden');
      return sendJson(res, 200, filament.check(cfg, files.get(item.fileId), item.options));
    }
  }
  if (resource === 'spools' && action === 'dried' && req.method === 'POST') return sendJson(res, 200, filament.dried(id));
  if (resource === 'spools' && action === 'store' && req.method === 'POST') return sendJson(res, 200, filament.store(id, (await readBody(req)).location));
  // RFID/NFC: Leser am Drucker (ESPHome) oder Handy melden einen Tag bzw. eine Spulennummer
  if (resource === 'rfid' && !id && req.method === 'POST') return sendJson(res, 200, filament.rfidScan(await readBody(req)));
  if (resource === 'rfid' && id === 'phone' && req.method === 'POST') return sendJson(res, 200, filament.phoneScan(await readBody(req)));
  if (resource === 'rfid' && id === 'assign' && req.method === 'POST') return sendJson(res, 200, filament.rfidAssign((await readBody(req)).spoolId));
  if (resource === 'rfid' && id === 'dismiss' && req.method === 'POST') { filament.pendingTag = null; filament.save(); return sendJson(res, 200, { ok: true }); }
  // Neue Spule aus einem gelesenen Tag (OpenSpool/Anycubic-Daten) anlegen
  if (resource === 'rfid' && id === 'create' && req.method === 'POST') {
    const p = filament.pendingTag;
    if (!p) throw httpError(404, 'Kein offener Tag');
    const b = await readBody(req);
    const d = p.data || {};
    const spool = filament.saveSpool({
      material: b.material || d.material || 'PLA', brand: b.brand ?? d.brand ?? '', color: b.color || d.color || '#888888',
      colorName: b.colorName || (d.color ? require('./lib/colors').nameOf(d.color) : ''), netWeight: b.netWeight || d.netWeight || 1000,
      diameter: d.diameter || 1.75, remaining: b.remaining, tare: b.tare, rfid: p.tag,
    })[0];
    return sendJson(res, 201, filament.rfidAssign(spool.id));
  }
  // Inhalt eines Tags (fürs Beschreiben mit dem Handy): Link und OpenSpool-Daten
  if (resource === 'spools' && action === 'tag' && req.method === 'GET') {
    const sp = require('./lib/filament').db.data.spools.find((s) => s.id === id);
    if (!sp) throw httpError(404, 'Spule nicht gefunden');
    return sendJson(res, 200, { url: tags.spoolUrl(ha?.directUrl || '', sp), openspool: tags.openSpoolJson(sp) });
  }
  // ---- Stationen
  if (resource === 'stations') {
    const b = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
    if (!id && req.method === 'GET') return sendJson(res, 200, stations.view());
    if (id === 'pair' && req.method === 'POST') return sendJson(res, 201, stations.accept(b.id, b));
    if (id === 'reject' && req.method === 'POST') { stations.reject(b.id); return sendJson(res, 200, { ok: true }); }
    if (id && !action && req.method === 'PUT') return sendJson(res, 200, stations.update(id, b));
    if (id && !action && req.method === 'DELETE') { stations.remove(id); return sendJson(res, 200, { ok: true }); }
    if (action === 'tare' && req.method === 'POST') return sendJson(res, 200, stations.tare(id));
    if (action === 'undo' && req.method === 'POST') return sendJson(res, 200, stations.undo(id));
    if (action === 'arm' && req.method === 'POST') return sendJson(res, 200, stations.armSpool(id, b.spoolId));
    if (action === 'weigh' && req.method === 'POST') return sendJson(res, 200, stations.weighSpool(id, b.spoolId));
    if (action === 'calibrate' && req.method === 'POST') return sendJson(res, 200, stations.calibrate(id, b.grams));
    if (action === 'identify' && req.method === 'POST') return sendJson(res, 200, stations.identifyStation(id));
    if (action === 'write' && req.method === 'POST') return sendJson(res, 200, await stations.write(id, b.spoolId, b.format || 'universal'));
  }
  if (resource === 'spools') {
    if (!id && req.method === 'POST') return sendJson(res, 201, filament.saveSpool(await readBody(req)));
    if (id && !action && req.method === 'PUT') return sendJson(res, 200, filament.saveSpool(await readBody(req), id));
    if (id && !action && req.method === 'DELETE') {
      filament.deleteSpool(id);
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'weigh' && req.method === 'POST') return sendJson(res, 200, filament.weigh(id, (await readBody(req)).gross));
    if (action === 'book' && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, filament.book(id, b.grams, b.note));
    }
  }

  // ---- Dateien
  // ---- Teile (Modell mit Varianten je Drucker)
  // ---- Umslicen (OrcaSlicer über den Helfer)
  if (resource === 'reslice') {
    if (!id && req.method === 'GET') { const v = reslice.view(); if (me.role === 'operator') delete v.token; return sendJson(res, 200, v); }
    if (id === 'token' && req.method === 'POST') { if (me.role === 'operator') throw httpError(403, 'Nur für Admins'); reslice.newToken(); return sendJson(res, 200, reslice.view()); }
    if (id === 'plan' && req.method === 'GET') return sendJson(res, 200, await reslice.plan(url.searchParams.get('part'), url.searchParams.get('printer')));
    if (id === 'dismiss' && req.method === 'POST') { const b = await readBody(req); reslice.dismiss(b.partId, b.printerId); return sendJson(res, 200, { ok: true }); }
    if (id === 'profiles' && action && req.method === 'DELETE') { reslice.removeProfile(action); return sendJson(res, 200, reslice.view()); }
    if (id === 'jobs' && !action && req.method === 'POST') return sendJson(res, 201, await reslice.createJob({ ...(await readBody(req)), by: me.name || null }));
    if (id === 'jobs' && action && req.method === 'DELETE') { reslice.removeJob(action); return sendJson(res, 200, { ok: true }); }
    if (id === 'jobs' && action && parts[4] === 'retry' && req.method === 'POST') return sendJson(res, 200, reslice.retryJob(action));
    if (id === 'helper.js' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Disposition': 'attachment; filename="printdock-slicer.js"' });
      return fs.createReadStream(path.join(__dirname, 'helper', 'printdock-slicer.js')).pipe(res);
    }
  }

  if (resource === 'parts') {
    const parts = require('./lib/parts');
    const prs = () => printerConfigs.map((p) => ({ id: p.id, name: p.name, model: production.modelOf(p) }));
    if (!id && req.method === 'GET') return sendJson(res, 200, parts.view(prs()));
    if (!id && req.method === 'POST') { const p = parts.create((await readBody(req)).name); broadcast('files', null); return sendJson(res, 201, p); }
    if (id && !action && req.method === 'PUT') { const p = parts.update(id, await readBody(req)); broadcast('files', null); return sendJson(res, 200, p); }
    if (id && !action && req.method === 'DELETE') {
      if (production.queueView().some((q) => q.partId === id && ['queued', 'sending', 'printing'].includes(q.status))) throw httpError(409, 'Das Teil ist noch in der Warteschlange eingeplant');
      parts.remove(id);
      broadcast('files', null);
      return sendJson(res, 200, { ok: true });
    }
  }
  if (resource === 'files') {
    if (!id && req.method === 'GET') {
      // neu geslicte Version: Aufträge, die noch die ältere Datei nutzen
      return sendJson(res, 200, files.list().map((f) => (f.replaces ? { ...f, replacesOrders: production.ordersUsingFile(f.replaces), replacesName: files.get(f.replaces)?.name || null } : f)));
    }
    if (!id && req.method === 'POST') {
      const name = decodeURIComponent(req.headers['x-filename'] || '');
      if (!name) throw httpError(400, 'Dateiname fehlt');
      const f = await files.addFromStream(req, name, { source: 'upload' });
      broadcast('files', null);
      return sendJson(res, 201, f);
    }
    const f = files.get(id);
    if (!f) throw httpError(404, 'Datei nicht gefunden');
    if (!action && req.method === 'GET') return sendJson(res, 200, f);
    if (action === 'assign' && req.method === 'POST') {
      const b = await readBody(req);
      const valid = new Set(printerConfigs.map((p) => p.id));
      const part = require('./lib/parts').assignFile(id, { partId: b.partId, partName: b.partName, targets: Array.isArray(b.targets) ? b.targets.filter((x) => valid.has(x)) : undefined });
      broadcast('files', null);
      broadcast('production', null);
      reslice.learn(id).catch((err) => console.warn(`Profil lernen: ${err.message}`));
      return sendJson(res, 200, { file: files.get(id), part });
    }
    if (!action && req.method === 'PATCH') {
      const updated = files.update(id, await readBody(req));
      broadcast('files', null);
      return sendJson(res, 200, updated);
    }
    if (!action && req.method === 'DELETE') {
      if (production.queueView().some((q) => q.fileId === id && ['queued', 'sending', 'printing'].includes(q.status))) {
        throw httpError(409, 'Datei ist noch in der Warteschlange eingeplant');
      }
      files.remove(id);
      broadcast('files', null);
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'thumb' && req.method === 'GET') {
      if (!f.thumb) throw httpError(404, 'Kein Vorschaubild');
      res.writeHead(200, { 'Content-Type': f.thumb, 'Cache-Control': 'max-age=86400' });
      return fs.createReadStream(files.thumbPath(f)).pipe(res);
    }
    if (action === 'dl' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': f.size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'Access-Control-Allow-Origin': '*',
      });
      return fs.createReadStream(await files.localPath(f)).pipe(res);
    }
  }

  // ---- Warteschlange
  if (resource === 'queue') {
    if (!id && req.method === 'GET') return sendJson(res, 200, production.queueView());
    if (!id && req.method === 'POST') return sendJson(res, 201, production.addToQueue(await readBody(req)));
    if (id === 'reorder' && req.method === 'POST') {
      production.reorder((await readBody(req)).ids || []);
      return sendJson(res, 200, { ok: true });
    }
    if (id === 'clear-finished' && req.method === 'POST') {
      production.clearFinished();
      return sendJson(res, 200, { ok: true });
    }
    if (!action && req.method === 'PUT') return sendJson(res, 200, production.updateItem(id, await readBody(req)));
    if (!action && req.method === 'DELETE') {
      production.removeItem(id);
      return sendJson(res, 200, { ok: true });
    }
    // Filament-Zuordnung aus dem Startdialog übernehmen (Bambu: als ams_mapping an den Drucker)
    const applySlotMap = (body) => {
      if (!Array.isArray(body.slotMap) || !body.slotMap.length) return;
      const item = production.getItem(id);
      const cfg = printerConfigs.find((p) => p.id === body.printerId);
      if (!item || !cfg) return;
      const options = { ...(item.options || {}), slotMap: body.slotMap };
      const file = files.get(item.fileId);
      if (filament.canMap(cfg, file)) {
        if (['moonraker', 'octoprint', 'anycubic'].includes(cfg.driver)) options.toolMap = filament.toolMapFor(cfg, file, body.slotMap.map(String));
        else options.amsMapping = filament.amsMappingFor(file, body.slotMap.map(String));
      }
      production.updateItem(id, { options });
    };
    if (action === 'start' && req.method === 'POST') {
      const body = await readBody(req);
      if (app.plateCheck && body.plateConfirmed !== true) throw httpError(409, 'Bitte bestätigen, dass die Druckplatte geräumt ist');
      applySlotMap(body);
      if (body.printerId && body.plateConfirmed) production.setPlateClear(body.printerId, true);
      return sendJson(res, 200, await production.start(id, body.printerId, { manual: true }));
    }
    // Feuchte-Check für den Startdialog
    if (action === 'humcheck' && req.method === 'GET') {
      const item = production.getItem(id);
      const cfg = printerConfigs.find((p) => p.id === url.searchParams.get('printerId'));
      if (!item || !cfg) throw httpError(404, 'Drucker oder Eintrag nicht gefunden');
      const slotMap = url.searchParams.get('slotMap') ? url.searchParams.get('slotMap').split(',') : undefined;
      return sendJson(res, 200, app.moduleOn('filament') ? humcheck.check(cfg, files.get(item.fileId), { ...(item.options || {}), ...(slotMap ? { slotMap } : {}) }) : { ok: true, issues: [] });
    }
    // Erst trocknen, danach automatisch starten
    if (action === 'dry-start' && req.method === 'POST') {
      const body = await readBody(req);
      if (app.plateCheck && body.plateConfirmed !== true) throw httpError(409, 'Bitte bestätigen, dass die Druckplatte geräumt ist');
      if (!printerConfigs.some((p) => p.id === body.printerId)) throw httpError(404, 'Drucker nicht gefunden');
      const d = drying.find(String(body.key || ''));
      applySlotMap(body);
      if (!d.active) await drying.start(d.key, { unload: Boolean(d.loaded) });
      if (body.plateConfirmed) production.setPlateClear(body.printerId, true);
      return sendJson(res, 200, production.setAfterDry(id, { key: d.key, printerId: body.printerId, at: new Date().toISOString(), name: d.name }));
    }
    if (action === 'dry-cancel' && req.method === 'POST') return sendJson(res, 200, production.setAfterDry(id, null));
    if (action === 'requeue' && req.method === 'POST') return sendJson(res, 200, production.requeue(id));
    // Hängenden Eintrag von Hand abschließen: „war fertig“ bzw. „abgebrochen“
    if (action === 'resolve' && req.method === 'POST') {
      const q = production.getItem(id);
      if (!q) throw httpError(404, 'Eintrag nicht gefunden');
      if (!['printing', 'sending'].includes(q.status)) throw httpError(409, 'Eintrag läuft nicht');
      const st = runtime.get(q.printerId)?.driver.status;
      if (st && ACTIVE.has(st.state) && runtime.get(q.printerId)?.job) throw httpError(409, 'Der Drucker druckt gerade – erst am Drucker beenden');
      const result = (await readBody(req)).result === 'finished' ? 'finished' : 'cancelled';
      if (q.status === 'sending') q.status = 'printing';
      return sendJson(res, 200, production.ctx.resolveLost(q, result));
    }
  }

  // ---- Aufträge
  if (resource === 'orders') {
    if (!id && req.method === 'GET') return sendJson(res, 200, production.orders().map((o) => ({ ...o, costs: costs.forOrder(o), shareUrl: o.shareToken ? relay.linkFor(o.shareToken) : null })));
    if (!id && req.method === 'POST') return sendJson(res, 201, production.saveOrder(await readBody(req)));
    if (!action && req.method === 'PUT') return sendJson(res, 200, production.saveOrder(await readBody(req), id));
    if (!action && req.method === 'DELETE') {
      production.deleteOrder(id);
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'plan' && req.method === 'POST') return sendJson(res, 200, production.planOrder(id, await readBody(req)));
    if (action === 'mode' && req.method === 'POST') return sendJson(res, 200, production.orderMode(id, (await readBody(req)).mode));
    if (action === 'use-file' && req.method === 'POST') {
      const b = await readBody(req);
      const r = production.useFile(id, b.from, b.to);
      if (!production.ordersUsingFile(b.from).length) files.update(b.to, { replacesDone: true });
      broadcast('files', null);
      return sendJson(res, 200, r);
    }
    if (action === 'share' && req.method === 'POST') return sendJson(res, 200, production.shareOrder(id, (await readBody(req)).enabled !== false));
    if (action === 'post' && req.method === 'POST') return sendJson(res, 200, production.setPost(id, await readBody(req)));
    if (action === 'archive' && req.method === 'POST') return sendJson(res, 200, production.archiveOrder(id, (await readBody(req)).archived !== false));
  }

  // ---- Wartung
  if (resource === 'maintenance') {
    if (!id && req.method === 'GET') return sendJson(res, 200, production.maintenanceView());
    if (id === 'tasks' && !action && req.method === 'POST') return sendJson(res, 201, production.saveTask(await readBody(req)));
    if (id === 'templates' && req.method === 'POST') return sendJson(res, 200, production.addTemplates((await readBody(req)).printerId));
    const taskId = action;
    if (id === 'tasks' && taskId) {
      const sub = parts[4];
      if (!sub && req.method === 'PUT') return sendJson(res, 200, production.saveTask(await readBody(req), taskId));
      if (!sub && req.method === 'DELETE') {
        production.deleteTask(taskId);
        return sendJson(res, 200, { ok: true });
      }
      if (sub === 'done' && req.method === 'POST') {
        production.taskDone(taskId, (await readBody(req)).note);
        return sendJson(res, 200, { ok: true });
      }
    }
  }

  // ---- Etiketten für fertige Teile
  if (resource === 'labels') {
    if (!id && req.method === 'GET') {
      const orderId = url.searchParams.get('order');
      const list = orderId ? history.filter((h) => h.orderId === orderId && h.result === 'finished') : history.filter((h) => h.labelPending);
      return sendJson(res, 200, partLabels(list));
    }
    if (id === 'printed' && req.method === 'POST') {
      const ids = new Set((await readBody(req)).ids || []);
      for (const h of history) if (ids.has(h.id)) delete h.labelPending;
      saveHistory();
      broadcast('history', null);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ---- Eingangsordner (z. B. Export aus Bambu Studio)
  if (resource === 'inbox' && req.method === 'GET') return sendJson(res, 200, inbox.view());

  // ---- Einstellungen (Slicer)
  if (resource === 'settings') {
    if (req.method === 'GET') return sendJson(res, 200, { ...slicer.getSettings(), inbox: inbox.view() });
    if (req.method === 'PUT') {
      const s2 = slicer.saveSettings(await readBody(req));
      broadcast('settings', null);
      return sendJson(res, 200, s2);
    }
  }

  // ---- Drucker
  // ---- PrintDock Screen: Update-Paket hochladen (Admin) und anzeigen
  if (resource === 'screen-package' && !id) {
    if (req.method === 'GET') return sendJson(res, 200, { package: screenPkg.view() });
    if (req.method === 'DELETE') { screenPkg.remove(); broadcast('printers', null); return sendJson(res, 200, { package: null }); }
    if (req.method === 'POST') {
      const buf = await new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (c) => { size += c.length; if (size > SCREEN_PKG_MAX) { reject(httpError(413, 'Paket ist zu groß')); req.destroy(); } else chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
      });
      const pkg = screenPkg.save(buf);
      broadcast('printers', null);
      return sendJson(res, 200, { package: pkg });
    }
  }

  // ---- PrintDock Screen: eigene Oberfläche auf dem Snapmaker U1 holt hier kompakt, was sie anzeigt
  if (resource === 'screen' && id) {
    const cfg = printerConfigs.find((p) => p.id === id);
    if (!cfg) throw httpError(404, 'Drucker nicht gefunden');
    if (!action && req.method === 'GET') return sendJson(res, 200, screenView(cfg, req));
    const b = req.method === 'POST' ? await readBody(req) : {};
    if (action === 'start' && req.method === 'POST') {
      if (b.plateConfirmed) production.setPlateClear(cfg.id, true);
      else if (app.plateCheck) throw httpError(409, 'Bitte bestätigen, dass die Druckplatte geräumt ist');
      await production.start(String(b.itemId || ''), cfg.id, { manual: true });
      return sendJson(res, 200, screenView(cfg, req));
    }
    if (action === 'assign' && req.method === 'POST') {
      filament.assign(cfg.id, String(b.key || ''), b.spoolId || null);
      return sendJson(res, 200, screenView(cfg, req));
    }
    if (action === 'plate' && req.method === 'POST') {
      production.setPlateClear(cfg.id, b.clear !== false);
      return sendJson(res, 200, screenView(cfg, req));
    }
    if (action === 'package' && req.method === 'GET') {
      if (!screenPkg.view()) throw httpError(404, 'In PrintDock liegt kein Screen-Paket');
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': screenPkg.view().size, 'Content-Disposition': 'attachment; filename="printdock-screen-u1.tar.gz"' });
      return fs.createReadStream(screenPkg.file).pipe(res);
    }
    if (action === 'maint' && req.method === 'POST') {
      const task = production.maintenanceView().tasks.find((t) => t.id === b.taskId && t.printerId === cfg.id);
      if (!task) throw httpError(404, 'Wartung nicht gefunden');
      production.taskDone(task.id, 'am Drucker abgehakt (PrintDock Screen)');
      return sendJson(res, 200, screenView(cfg, req));
    }
  }

  if (resource === 'printers') {
    if (!id && req.method === 'GET') return sendJson(res, 200, printerConfigs.map(publicPrinter));

    if (!id && req.method === 'POST') {
      const cfg = { id: crypto.randomUUID(), ...validatePrinter(await readBody(req)) };
      printerConfigs.push(cfg);
      savePrinters();
      await startPrinter(cfg);
      broadcast('printers', null);
      return sendJson(res, 201, publicPrinter(cfg));
    }

    const idx = printerConfigs.findIndex((p) => p.id === id);
    if (idx < 0) throw httpError(404, 'Drucker nicht gefunden');
    const existing = printerConfigs[idx];

    if (!action && req.method === 'PUT') {
      const cfg = { id, ...validatePrinter(await readBody(req), existing) };
      printerConfigs[idx] = cfg;
      savePrinters();
      await stopPrinter(id);
      await startPrinter(cfg);
      broadcast('printers', null);
      return sendJson(res, 200, publicPrinter(cfg));
    }

    if (!action && req.method === 'DELETE') {
      await stopPrinter(id);
      printerConfigs.splice(idx, 1);
      savePrinters();
      production.printerRemoved(id);
      filament.printerRemoved(id);
      wled.forget(id);
      broadcast('printers', null);
      return sendJson(res, 200, { ok: true });
    }

    // WLED-Statuslicht testen (Adresse aus dem offenen Dialog, auch ungespeichert)
    if (action === 'wled-test' && req.method === 'POST') return sendJson(res, 200, await wled.test(existing, await readBody(req)));
    if (action === 'wled' && req.method === 'GET') return sendJson(res, 200, wled.view(existing.id));

    // PrintDock Screen koppeln: Adresse und Schlüssel als Datei in die Klipper-Konfiguration des Druckers legen
    if (action === 'screen-pair' && req.method === 'POST') {
      if (existing.driver !== 'moonraker') throw httpError(400, 'PrintDock Screen gibt es nur für Klipper-Drucker (Moonraker)');
      const url = ha.directUrl;
      const payload = { url, key: app.apiKey, printerId: existing.id, name: existing.name, pairedAt: new Date().toISOString() };
      const form = new FormData();
      form.append('root', 'config');
      form.append('file', new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), 'printdock-screen.json');
      const { postForm } = require('./drivers/base');
      const c = existing.config || {};
      try {
        await postForm(`http://${c.host}:${c.port || 7125}/server/files/upload`, form, { headers: c.apiKey ? { 'X-Api-Key': c.apiKey } : {}, timeoutMs: 15000 });
      } catch (err) {
        throw httpError(502, `Drucker nicht erreichbar: ${err.message}`);
      }
      return sendJson(res, 200, { ok: true, url });
    }

    if (action === 'power' && req.method === 'POST') {
      await ha.setPower(id, Boolean((await readBody(req)).on));
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'hms' && req.method === 'GET') {
      const st = runtime.get(id)?.driver.status;
      return sendJson(res, 200, await hms.describe(st?.hms || [], existing.settings?.model || '', app.lang));
    }

    if (action === 'diagnostics' && req.method === 'GET') {
      const rt = runtime.get(id);
      if (!rt) throw httpError(409, 'Drucker nicht aktiv');
      const data = { printdock: require('./package.json').version, platform: `${process.platform} ${process.arch}, Node ${process.version}`, ffmpeg: (await ffmpegAvailable()) ? ffmpegPath() : null, driver: existing.driver, model: existing.settings?.model || null, at: new Date().toISOString(), status: rt.driver.status };
      try { Object.assign(data, await rt.driver.diagnostics()); } catch (err) { data.error = err.message; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="printdock-${existing.driver}-${id.slice(0, 8)}.json"` });
      return res.end(JSON.stringify(data, null, 2));
    }

    if (action === 'area' && req.method === 'PUT') {
      const cfg = printerConfigs.find((x) => x.id === id);
      if (!cfg) throw httpError(404, 'Drucker nicht gefunden');
      const area = String((await readBody(req)).area || '').replace(/[^\w-]/g, '').slice(0, 40);
      if (area && !(app.areas || []).some((a) => a.id === area)) throw httpError(400, 'Bereich nicht gefunden');
      cfg.settings = { ...(cfg.settings || {}), area };
      savePrinters();
      broadcast('printers', null);
      return sendJson(res, 200, { ok: true, area });
    }
    if (action === 'plate-clear' && req.method === 'POST') {
      production.setPlateClear(id, true);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'command' && req.method === 'POST') {
      const { cmd, ...args } = await readBody(req);
      const demoOnly = cmd === 'demo_slot' && existing.driver === 'demo'; // für Tests und die Station-Simulation
      if (!['pause', 'resume', 'cancel', 'light', 'speed'].includes(cmd) && !demoOnly) throw httpError(400, 'Unbekannter Befehl');
      const rt = runtime.get(id);
      if (!rt) throw httpError(409, 'Drucker nicht aktiv');
      await rt.driver.command(cmd, args);
      console.log(`[${existing.name}] Befehl: ${cmd}`);
      return sendJson(res, 200, { ok: true });
    }

    if ((action === 'camera.jpg' || action === 'camera.mjpg') && req.method === 'GET') {
      const rt = runtime.get(id);
      if (!rt) throw httpError(409, 'Drucker nicht aktiv');
      let session;
      try {
        session = await cameras.get(id, rt.driver);
      } catch (err) {
        throw httpError(502, err.message);
      }
      if (!session) throw httpError(404, 'Dieser Drucker hat keine Kamera');
      return action === 'camera.jpg' ? serveSnapshot(res, session) : serveMjpeg(req, res, session);
    }
  }

  throw httpError(404, 'Unbekannter Endpunkt');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/slicer') && (await slicer.handleOctoPrint(req, res, url, production))) return;
    // Umslice-Helfer auf dem PC (eigener Kopplungscode, keine Anmeldung)
    if (url.pathname.startsWith('/helper/') && (await reslice.handleHelper(req, res, url))) return;
    // „Gerät“-Ansicht im Slicer (OrcaSlicer zeigt die Host-Adresse als Webseite): zur Oberfläche weiterleiten
    if (/^\/slicer(\/[^/]+)?\/?$/.test(url.pathname) && req.method === 'GET') {
      res.writeHead(302, { Location: '/' });
      return res.end();
    }
    if (url.pathname === '/printdock-card.js') {
      // Home-Assistant-Karte – ohne Anmeldung, damit Home Assistant sie laden kann
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(path.join(__dirname, 'dist', 'printdock-card.js')).pipe(res);
    }
    // Kunden-Statusseite: ohne Anmeldung, nur mit geheimem Link
    const sm = /^\/status\/([a-f0-9]{24})(?:\/photo\/([\w-]+))?\/?$/.exec(url.pathname);
    if (sm && req.method === 'GET') {
      const sp = require('./lib/statuspage');
      const sctx = { production, history: () => history, lang: app.lang, photoDir: PHOTO_DIR, photoPath, brand: relay?.view().brand?.name ? relay.view().brand : null };
      if (sm[2]) {
        const n = sp.photoName(sctx, sm[1], sm[2]);
        const f = n ? await photoFile(n) : null;
        if (!f) throw httpError(404, 'Nicht gefunden');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
        return fs.createReadStream(f).pipe(res);
      }
      const r = sp.render(sctx, sm[1]);
      res.writeHead(r.status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
      return res.end(r.html);
    }
    // Theme-Pakete aus dem Datenordner: erzeugtes Stylesheet, Logo, Schriften
    const tm = /^\/themes\/([a-z0-9-]{1,40})\/([\w.-]+)$/.exec(url.pathname);
    if (tm && req.method === 'GET') {
      const themes = require('./lib/themes');
      if (tm[2] === 'theme.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(themes.css(tm[1]));
      }
      const f = themes.file(tm[1], tm[2]);
      if (!f) throw httpError(404, 'Nicht gefunden');
      const type = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' }[path.extname(f).toLowerCase()] || 'application/octet-stream';
      // SVG aus fremden Paketen nie als Dokument mit Skripten ausführen
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:", 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(f).pipe(res);
    }
    // OpenSCAD-Engine für den Browser (aus dem npm-Paket aufbereitet, siehe lib/scad-engine.js)
    const om = /^\/vendor\/openscad\/openscad\.(mjs|wasm)$/.exec(url.pathname);
    if (om && req.method === 'GET') {
      const e = require('./lib/scad-engine').engine();
      const etag = `"${e.version}"`;
      const headers = { 'Content-Type': om[1] === 'wasm' ? 'application/wasm' : 'text/javascript; charset=utf-8', ETag: etag, 'Cache-Control': url.searchParams.get('v') === e.version ? 'public, max-age=31536000, immutable' : 'no-cache' };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
      const buf = om[1] === 'wasm' ? e.wasm : e.js;
      res.writeHead(200, { ...headers, 'Content-Length': buf.length });
      return res.end(buf);
    }
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res);
  } catch (err) {
    if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message });
  }
});

// Stationen verbinden sich per WebSocket (eigener Schlüssel je Station, keine Anmeldung nötig)
server.on('upgrade', (req, socket) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  if (p === '/api/station/ws' || p === '/station') return stations.upgrade(req, socket);
  socket.destroy();
});

// ---------------------------------------------------------------- Start

server.on('error', async (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} ist schon belegt – vermutlich läuft PrintDock bereits (z. B. in einem anderen Terminalfenster).`);
    console.error('  • Laufende Instanz dort mit Strg+C beenden, oder');
    console.error(`  • herausfinden, was den Port nutzt:  lsof -i :${PORT}   (Windows: netstat -ano | findstr :${PORT})`);
    console.error(`  • oder einen anderen Port nehmen:    PORT=3081 npm start   (Windows: set PORT=3081 && npm start)\n`);
  } else {
    console.error(`Server konnte nicht starten: ${err.message}`);
  }
  for (const id of [...runtime.keys()]) await stopPrinter(id);
  process.exit(1);
});

(async () => {
  for (const cfg of printerConfigs) await startPrinter(cfg);
  server.listen(PORT, () => {
    console.log(`PrintDock läuft auf http://localhost:${PORT}  (Daten: ${DATA_DIR})`);
    console.log(`${printerConfigs.length} Drucker, ${channels.length} Benachrichtigungskanal/-kanäle`);
    remote.init();
    ffmpegAvailable().then((ok) => console.log(ok ? `ffmpeg: ${ffmpegPath()}` : 'ffmpeg nicht gefunden – RTSP-Kameras (Bambu X1/H2D/X2D) zeigen kein Bild. Windows: winget install Gyan.FFmpeg'));
  });
})();

async function shutdown() {
  saveJobs(true);
  sales.stop();
  audit.flush();
  remote.kill('tailscale');
  remote.kill('cloudflare');
  for (const id of [...runtime.keys()]) await stopPrinter(id);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
