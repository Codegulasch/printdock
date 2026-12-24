'use strict';
// WLED-Statuslicht: ein LED-Streifen mit WLED je Drucker zeigt den Zustand
//   frei = grün, druckt = blau (mit Fortschrittsbalken), wartet = gelb, Störung = rot, aus = Drucker nicht erreichbar
// Am Druckende blinkt der Streifen kurz grün. Gesprochen wird die JSON-API von WLED (http://<host>/json/state).
const http = require('http');
const app = require('./app');

const COLORS = { free: '1F9D55', print: '2B7BE4', wait: 'D3940A', error: 'D9363E' };
const DIM = { print: '0B2140' }; // noch nicht gedruckter Teil des Balkens
const ACTIVE = new Set(['preparing', 'printing']);
const BLINK_MS = 6000;
const REFRESH_MS = 60_000; // WLED nach einem Neustart wieder auf Stand bringen

function cleanHost(v) {
  const h = String(v || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[\w.-]+(:\d{1,5})?$/.test(h) ? h.slice(0, 120) : '';
}

function request(host, method, path, body) {
  return new Promise((resolve, reject) => {
    const [hostname, port] = host.split(':');
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      { hostname, port: port || 80, method, path, timeout: 2500, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`WLED antwortet mit ${res.statusCode}`));
          try {
            resolve(buf ? JSON.parse(buf) : {});
          } catch {
            reject(new Error('Antwort ist kein WLED'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('WLED antwortet nicht')));
    const why = { ENOTFOUND: 'Adresse nicht gefunden', ECONNREFUSED: 'Verbindung abgelehnt', EHOSTUNREACH: 'Gerät nicht erreichbar', ETIMEDOUT: 'antwortet nicht', ECONNRESET: 'Verbindung abgebrochen' };
    req.on('error', (e) => reject(new Error(why[e.code] || e.message)));
    if (data) req.write(data);
    req.end();
  });
}

class Wled {
  constructor(ctx) {
    this.ctx = ctx; // { printers(), runtime, production }
    this.mem = new Map(); // printerId -> { key, at, len, host, seg, blinkUntil, timer, error }
    setInterval(() => this.refreshAll(true), REFRESH_MS).unref();
  }

  enabled() {
    return app.moduleOn('wled');
  }

  conf(cfg) {
    const s = cfg.settings || {};
    return { host: cleanHost(s.wledHost), seg: Math.max(0, Math.min(31, Number(s.wledSeg) || 0)), bri: Math.max(1, Math.min(255, Number(s.wledBri) || 128)), progress: s.wledProgress !== false };
  }

  // Zustand → Farbe
  kind(cfg, s) {
    if (!s || !s.online || s.state === 'offline') return 'off';
    if (s.state === 'error') return 'error';
    if (ACTIVE.has(s.state)) return 'print';
    if (s.state === 'paused') return 'wait';
    if (app.moduleOn('queue') && this.ctx.production && !this.ctx.production.plateClear(cfg.id)) return 'wait'; // Platte räumen
    return 'free';
  }

  async segLength(m, c) {
    if (m.len && m.host === c.host && m.seg === c.seg) return m.len;
    const st = await request(c.host, 'GET', '/json/state');
    const seg = (st.seg || []).find((x) => (x.id ?? 0) === c.seg) || (st.seg || [])[0];
    m.len = seg ? Math.max(1, (seg.stop ?? seg.len ?? 30) - (seg.start ?? 0)) : 30;
    m.host = c.host;
    m.seg = c.seg;
    return m.len;
  }

  payload(kind, c, len, progress) {
    if (kind === 'off') return { on: false };
    if (kind === 'print' && c.progress) {
      const lit = Math.max(0, Math.min(len, Math.round((len * (progress || 0)) / 100)));
      const i = [];
      if (lit > 0) i.push(0, lit, COLORS.print);
      if (lit < len) i.push(lit, len, DIM.print);
      return { on: true, bri: c.bri, seg: [{ id: c.seg, fx: 0, frz: false, col: [COLORS.print], i }] };
    }
    return { on: true, bri: c.bri, seg: [{ id: c.seg, fx: 0, frz: false, col: [COLORS[kind]] }] };
  }

  async apply(cfg, force = false) {
    if (!this.enabled()) return;
    const c = this.conf(cfg);
    if (!c.host) return;
    const m = this.mem.get(cfg.id) || {};
    this.mem.set(cfg.id, m);
    if (m.blinkUntil > Date.now()) return;
    if (m.busy) {
      m.again = m.again || 1;
      if (force) m.again = 2;
      return;
    }
    m.busy = true;
    const s = this.ctx.runtime.get(cfg.id)?.driver.status;
    const kind = this.kind(cfg, s);
    try {
      const len = kind === 'print' && c.progress ? await this.segLength(m, c) : m.len || 0;
      const lit = kind === 'print' && c.progress ? Math.round((len * (s?.progress || 0)) / 100) : 0;
      const key = `${c.host}|${c.seg}|${c.bri}|${kind}|${lit}`;
      if (force || key !== m.key) {
        m.key = key;
        await request(c.host, 'POST', '/json/state', this.payload(kind, c, len, s?.progress));
        m.error = null;
      }
    } catch (err) {
      m.key = null; // nächstes Mal neu versuchen
      if (m.error !== err.message) console.warn(`[${cfg.name}] WLED ${c.host}: ${err.message}`);
      m.error = err.message;
    } finally {
      m.busy = false;
    }
    if (m.again) {
      const f = m.again === 2;
      m.again = 0;
      return this.apply(cfg, f);
    }
  }

  // aus dem Status-Handler des Druckers (entry = gerade beendeter Druck)
  onStatus(cfg, s, entry) {
    if (!this.enabled() || !this.conf(cfg).host) return;
    if (entry && s.state === 'finished') return this.blink(cfg);
    this.apply(cfg);
  }

  async blink(cfg) {
    const c = this.conf(cfg);
    const m = this.mem.get(cfg.id) || {};
    this.mem.set(cfg.id, m);
    m.blinkUntil = Date.now() + BLINK_MS;
    clearTimeout(m.timer);
    m.timer = setTimeout(() => {
      m.blinkUntil = 0;
      this.apply(cfg, true);
    }, BLINK_MS);
    try {
      await request(c.host, 'POST', '/json/state', { on: true, bri: c.bri, seg: [{ id: c.seg, fx: 1, sx: 210, ix: 128, frz: false, col: [COLORS.free, '000000'] }] });
    } catch (err) {
      m.error = err.message;
    }
  }

  refreshAll(force = false) {
    if (!this.enabled()) return;
    for (const cfg of this.ctx.printers()) this.apply(cfg, force);
  }

  forget(id) {
    const m = this.mem.get(id);
    if (m) clearTimeout(m.timer);
    this.mem.delete(id);
  }

  // Einstellungen geändert: neu verbinden
  changed() {
    for (const cfg of this.ctx.printers()) {
      const m = this.mem.get(cfg.id);
      const c = this.conf(cfg);
      if (m && (m.host !== c.host || m.seg !== c.seg)) m.len = 0;
      if (m) m.key = null;
    }
    this.refreshAll(true);
  }

  view(id) {
    const m = this.mem.get(id);
    return { error: m?.error || null, leds: m?.len || null };
  }

  // Test aus dem Druckerdialog: alle Farben nacheinander, dann wieder der echte Zustand
  async test(cfg, body = {}) {
    const c = { ...this.conf(cfg), ...(body.host !== undefined ? { host: cleanHost(body.host) } : {}), ...(body.seg !== undefined ? { seg: Math.max(0, Math.min(31, Number(body.seg) || 0)) } : {}), ...(body.bri ? { bri: Math.max(1, Math.min(255, Number(body.bri))) } : {}) };
    if (!c.host) throw Object.assign(new Error('Keine WLED-Adresse angegeben'), { status: 400 });
    const info = await request(c.host, 'GET', '/json/info').catch((e) => {
      throw Object.assign(new Error(`WLED unter ${c.host} nicht erreichbar: ${e.message}`), { status: 502 });
    });
    const m = this.mem.get(cfg.id) || {};
    this.mem.set(cfg.id, m);
    m.len = 0;
    const len = await this.segLength(m, c);
    m.blinkUntil = Date.now() + 6000;
    clearTimeout(m.timer);
    const steps = [this.payload('free', c, len), this.payload('print', { ...c, progress: true }, len, 50), this.payload('wait', c, len), this.payload('error', c, len)];
    (async () => {
      for (const p of steps) {
        await request(c.host, 'POST', '/json/state', p).catch(() => {});
        await new Promise((r) => setTimeout(r, 1300));
      }
      m.blinkUntil = 0;
      m.key = null;
      this.apply(cfg, true);
    })();
    return { ok: true, name: info.name || c.host, version: info.ver || '', leds: len };
  }
}

module.exports = { Wled, cleanHost, COLORS };
