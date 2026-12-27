// PrintDock-Stationen: NFC-Leser (PN532), Waage (HX711) und Touch-Display ES3C40P (ältere: ESP32 mit OLED).
// Firmware: https://github.com/Codegulasch/printdock-station
//
// Die Station ist bewusst „dumm“: sie meldet rohe Tag-Seiten, das Gewicht und Tastendrücke und
// zeigt an, was PrintDock ihr schickt. Alles andere – welches Tag-Format, welche Spule, wohin sie
// gehört, Restmenge aus dem Gewicht – entscheidet PrintDock. Verbindung: WebSocket
//   ws://<PrintDock>/api/station/ws      (Protokoll: docs/protocol.md im Station-Repo)
//
// Ablauf an der Station:
//   Spule auflegen → PrintDock erkennt sie (Tag-UID, Link oder OpenSpool/ACE-Daten), zeigt sie an,
//   bucht die Restmenge nach dem Gewicht. Nach „Einlegen“ gilt 3 Minuten: das nächste Fach, in das an
//   einem Drucker eine Spule eingelegt wird, bekommt diese Spule (Bambu: Material und Farbe gehen
//   gleich ans AMS). Unbekannte Tags fragt die Oberfläche einmal ab; leere Tags lassen sich von
//   PrintDock aus beschreiben.
const crypto = require('crypto');
const { store } = require('./store');
const tags = require('./tags');
const colors = require('./colors');
const ws = require('./ws');

const WRITE_TIMEOUT = 60_000;
const MIN_GROSS = 30; // darunter liegt keine Spule auf der Waage
const httpError = (status, message) => Object.assign(new Error(message), { status });
const round = (n) => Math.round(n);
const normUid = (v) => String(v || '').toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 40) || null;

class Stations {
  /**
   * @param ctx { filament, spools() , printers(), baseUrl(), broadcast(event) }
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.db = store('stations.json', { stations: [] });
    this.db.data.stations ??= [];
    this.conns = new Map(); // stationId -> Verbindung
    this.pairing = new Map(); // Geräte-ID -> { conn, code, hello, at }
    this.jobs = new Map(); // jobId -> Schreibauftrag
  }

  get list() {
    return this.db.data.stations;
  }

  save() {
    this.db.save();
    this.changed();
  }

  changed() {
    clearTimeout(this.bcTimer);
    this.bcTimer = setTimeout(() => this.ctx.broadcast('filament', null), 120);
  }

  // ================================================================ Verbindung

  /** HTTP-Upgrade auf /api/station/ws */
  upgrade(req, socket) {
    const conn = ws.accept(req, socket);
    if (!conn) return;
    conn.ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    conn.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      try {
        this.onMessage(conn, msg);
      } catch (err) {
        console.warn(`Station: ${err.message}`);
        conn.send({ t: 'error', msg: err.message });
      }
    });
    conn.on('close', () => {
      if (conn.station) {
        if (this.conns.get(conn.station.id) === conn) this.conns.delete(conn.station.id);
        console.log(`Station „${conn.station.name}“ getrennt`);
        this.changed();
      }
      for (const [id, p] of this.pairing) if (p.conn === conn) this.pairing.delete(id);
    });
    // Ohne „hello“ binnen 10 s wieder trennen
    setTimeout(() => !conn.hello && conn.close(1008, 'hello missing'), 10_000).unref?.();
  }

  onMessage(conn, msg) {
    if (msg.t === 'hello') return this.onHello(conn, msg);
    if (!conn.station) return; // erst nach dem Koppeln
    const st = conn.station;
    st.lastSeen = new Date().toISOString();
    switch (msg.t) {
      case 'tag': return this.onTag(conn, msg);
      case 'tag_gone': return this.onTagGone(conn);
      case 'weight': return this.onWeight(conn, msg);
      case 'button': return this.onButton(conn, msg);
      case 'act': return conn.touch ? this.onAct(conn, msg) : undefined; // Knopf am Touch-Display
      case 'written': return this.onWritten(conn, msg);
      case 'calibrated':
        conn.cal = { ok: msg.ok !== false, at: Date.now() };
        if (msg.ok !== false) !conn.touch && this.show(conn, ['Waage kalibriert', `${msg.grams ?? ''} g`], { beep: 'ok' });
        return this.changed();
      case 'env': {
        // Feuchtesensor an der Station (SHT3x/SHT4x/AHT20/HTU21D)
        const h = Number(msg.h);
        if (!Number.isFinite(h) || h < 0 || h > 100) return;
        const temp = Number.isFinite(Number(msg.temp)) ? Math.round(Number(msg.temp) * 10) / 10 : null;
        const first = !conn.env;
        conn.env = { h: Math.round(h * 10) / 10, temp, sensor: String(msg.sensor || '').slice(0, 20) || null, at: Date.now() };
        this.ctx.onEnv?.(st.id, conn.env.h, temp);
        if (first || !conn.tag) this.changed();
        if (!conn.tag && !conn.spoolId) this.idle(conn);
        return;
      }
      case 'log': return console.log(`Station „${st.name}“: ${String(msg.msg).slice(0, 200)}`);
      default:
    }
  }

  onHello(conn, msg) {
    const hello = {
      id: String(msg.id || '').replace(/[^0-9A-Za-z:_-]/g, '').slice(0, 40),
      name: String(msg.name || '').slice(0, 40),
      fw: String(msg.fw || '').slice(0, 20),
      hw: String(msg.hw || '').slice(0, 30),
      caps: msg.caps && typeof msg.caps === 'object' ? msg.caps : {},
    };
    if (!hello.id) return conn.close(1008, 'id missing');
    conn.hello = hello;
    conn.touch = hello.caps.touch === true;
    const st = msg.token ? this.list.find((s) => s.token && s.token === String(msg.token)) : null;
    if (st) return this.attach(conn, st, hello);
    // Unbekannt → Kopplung: Code auf dem Display, in PrintDock bestätigen
    if (!this.pairing.has(hello.id) && this.pairing.size >= 10) return conn.close(1013, 'too many pairing requests');
    const prev = this.pairing.get(hello.id);
    const code = prev?.code || String(crypto.randomInt(100000, 1000000));
    this.pairing.set(hello.id, { conn, code, hello, at: Date.now(), ip: conn.ip });
    conn.send({ t: 'pair', code, accent: this.accent() });
    if (!conn.touch) this.show(conn, ['Koppeln', `Code ${code}`, 'in PrintDock bestätigen'], { color: '#3B82F6' });
    console.log(`Station ${hello.id} möchte sich koppeln – Code ${code}`);
    this.changed();
  }

  attach(conn, st, hello) {
    const old = this.conns.get(st.id);
    if (old && old !== conn) old.close(4000, 'replaced');
    conn.station = st;
    Object.assign(st, { hwId: hello.id, fw: hello.fw, hw: hello.hw, caps: hello.caps, ip: conn.ip, lastSeen: new Date().toISOString() });
    if (!hello.caps?.scale) st.autoWeigh = st.autoWeigh ?? false;
    this.conns.set(st.id, conn);
    this.db.save();
    conn.send({ t: 'welcome', id: st.id, name: st.name, token: st.token, accent: this.accent() });
    this.idle(conn);
    console.log(`Station „${st.name}“ verbunden (${conn.ip}, Firmware ${hello.fw || '?'})`);
    this.changed();
  }

  /** Kopplung bestätigen (aus der Oberfläche). */
  accept(hwId, body = {}) {
    const p = this.pairing.get(hwId);
    if (!p || !p.conn.open) throw httpError(404, 'Die Station wartet nicht mehr – bitte neu starten');
    if (body.code && String(body.code) !== p.code) throw httpError(400, 'Der Code stimmt nicht');
    const st = {
      id: `st-${crypto.randomBytes(4).toString('hex')}`,
      name: String(body.name || p.hello.name || `Station ${this.list.length + 1}`).slice(0, 40),
      token: crypto.randomBytes(18).toString('base64url'),
      role: 'storage',
      printerId: null,
      slotKey: null,
      autoWeigh: true,
      createdAt: new Date().toISOString(),
    };
    this.list.push(st);
    this.pairing.delete(hwId);
    this.db.save();
    this.attach(p.conn, st, p.hello);
    this.show(p.conn, ['Gekoppelt', st.name], { beep: 'ok', color: '#22C55E' });
    setTimeout(() => { p.conn.modal = null; this.refresh(p.conn); }, 2500).unref?.();
    return this.publicStation(st);
  }

  reject(hwId) {
    const p = this.pairing.get(hwId);
    if (p) {
      p.conn.send({ t: 'pair_rejected' });
      p.conn.close(4001, 'rejected');
      this.pairing.delete(hwId);
    }
    this.changed();
  }

  update(id, body = {}) {
    const st = this.byId(id);
    if (body.name !== undefined) st.name = String(body.name).trim().slice(0, 40) || st.name;
    if (body.role !== undefined) st.role = body.role === 'printer' ? 'printer' : 'storage';
    if (body.printerId !== undefined) {
      const cfg = body.printerId ? this.ctx.printers().find((p) => p.id === body.printerId) : null;
      if (body.printerId && !cfg) throw httpError(404, 'Drucker nicht gefunden');
      st.printerId = cfg?.id || null;
    }
    if (body.slotKey !== undefined) st.slotKey = body.slotKey || null;
    if (st.role !== 'printer') Object.assign(st, { printerId: null, slotKey: null });
    if (body.autoWeigh !== undefined) st.autoWeigh = Boolean(body.autoWeigh);
    if (body.notify !== undefined) st.notify = Boolean(body.notify);
    this.save();
    const conn = this.conns.get(st.id);
    if (conn) this.idle(conn);
    return this.publicStation(st);
  }

  remove(id) {
    const st = this.byId(id);
    const conn = this.conns.get(id);
    if (conn) {
      conn.send({ t: 'forget' }); // Station löscht ihren Schlüssel und fragt neu
      conn.close(4002, 'removed');
    }
    this.db.data.stations = this.list.filter((s) => s !== st);
    this.save();
  }

  /** Verlauf je Station („Zuletzt an der Station“): die letzten 20 Ereignisse, bleibt über Neustarts erhalten. */
  log(st, kind, text, extra = {}) {
    if (!st) return;
    st.log = [{ at: new Date().toISOString(), kind, text, ...extra }, ...(st.log || [])].slice(0, 20);
    this.db.save();
    this.changed();
  }

  /** Letzte automatische Buchung einer Station zurücknehmen (10 Minuten lang). */
  undo(id) {
    const st = this.byId(id);
    const conn = this.conns.get(id);
    const last = conn?.lastApply;
    if (!last || Date.now() - last.at > 10 * 60_000) throw httpError(409, 'Nichts zum Zurücknehmen');
    const spool = this.ctx.spools().find((x) => x.id === last.spoolId);
    if (!spool) throw httpError(404, 'Spule nicht gefunden');
    this.ctx.filament.setRemaining(spool, last.before, `Wiegen an „${st.name}“ zurückgenommen`, 'correction');
    this.ctx.filament.save();
    conn.lastApply = null;
    this.log(st, 'undo', `${spool.nr}: Wiegen zurückgenommen – wieder ${round(last.before)} g`, { spoolId: spool.id, color: spool.color, nr: spool.nr, g: round(last.before) });
    return { ok: true, remaining: spool.remaining };
  }

  byId(id) {
    const st = this.list.find((s) => s.id === id);
    if (!st) throw httpError(404, 'Station nicht gefunden');
    return st;
  }

  online(id) {
    const c = this.conns.get(id);
    if (!c?.open) throw httpError(409, 'Die Station ist nicht verbunden');
    return c;
  }

  // ================================================================ Tags

  findSpool(uid, decoded) {
    const list = this.ctx.spools().filter((s) => !s.archived);
    return (uid && list.find((s) => normUid(s.rfid) === uid))
      || (decoded?.spoolRef && list.find((s) => s.nr === decoded.spoolRef || s.id === decoded.spoolRef))
      || null;
  }

  onTag(conn, msg) {
    const uid = normUid(msg.uid);
    if (!uid) return;
    clearTimeout(conn.goneTimer);
    const again = conn.touch && conn.lastUid === uid && ['blank', 'pick', 'new'].includes(conn.modal); // nur kurz weggewackelt
    conn.lastUid = uid;
    const kind = String(msg.kind || 'ntag').toLowerCase();
    const decoded = msg.pages ? tags.decode(msg.pages) : { format: kind === 'ntag' ? 'unknown' : kind, data: null, capacity: null };
    conn.tag = { uid, kind, decoded, at: Date.now() };
    conn.spoolId = null;
    conn.applied = null;
    this.changed();
    if (again) return;
    conn.modal = null;
    // Wartet ein Schreibauftrag auf einen Tag?
    const job = [...this.jobs.values()].find((j) => j.stationId === conn.station.id && !j.sent);
    if (job) return this.sendWrite(conn, job);
    // „Kopieren“ am Touch-Display: neuer Tag = neue, volle Spule derselben Sorte
    if (conn.copyFrom && !this.findSpool(uid, decoded)) {
      const src = this.ctx.spools().find((s) => s.id === conn.copyFrom);
      if (src) return this.onCopy(conn, src);
    }
    conn.copyFrom = null;
    this.identify(conn, true);
  }

  /** Hinweis an alle Oberflächen: etwas wurde auf die Station gelegt */
  announce(conn, spool) {
    const st = conn.station;
    if (st.notify === false) return;
    const g = conn.weight?.g >= MIN_GROSS ? round(conn.weight.g) : null;
    this.ctx.broadcast('stationTag', spool
      ? { id: st.id, name: st.name, spoolId: spool.id, nr: spool.nr, material: spool.material, colorName: spool.colorName || '', color: spool.color, remaining: spool.remaining, gross: g }
      : { id: st.id, name: st.name, unknown: true, blank: Boolean(conn.tag?.decoded?.blank), uid: conn.tag?.uid, gross: g });
  }

  /** Erkannten Tag einer Spule zuordnen und anzeigen. */
  identify(conn, fresh = false) {
    const { uid, decoded, kind } = conn.tag;
    const fil = this.ctx.filament;
    const st = conn.station;
    const spool = this.findSpool(uid, decoded);
    if (!spool) {
      fil.pendingTag = {
        tag: uid, kind, at: new Date().toISOString(), stationId: st.id, stationName: st.name,
        printerId: st.role === 'printer' ? st.printerId : null, slotKey: st.role === 'printer' ? st.slotKey : null,
        format: decoded.format, data: decoded.data || null, capacity: decoded.capacity, blank: Boolean(decoded.blank),
        writable: kind === 'ntag',
      };
      fil.save();
      if (conn.touch) {
        conn.pending = fil.pendingTag;
        this.touchBlank(conn);
        if (fresh) this.announce(conn, null);
        return;
      }
      const d = decoded.data;
      const lines = d ? ['Neue Spule erkannt', `${d.material || ''} ${d.color ? colors.nameOf(d.color) : ''}`.trim(), 'in PrintDock anlegen'] : [decoded.blank ? 'Leerer Tag' : 'Unbekannter Tag', uid.slice(0, 14), 'in PrintDock zuordnen'];
      this.show(conn, lines, { color: d?.color || null, beep: 'warn' });
      if (fresh) this.announce(conn, null);
      return;
    }
    // Tag zeigt (per Link) auf die Spule, kennt aber die UID noch nicht → merken
    if (normUid(spool.rfid) !== uid) {
      for (const s of this.ctx.spools()) if (s !== spool && normUid(s.rfid) === uid) s.rfid = null;
      spool.rfid = uid;
    }
    if (fil.pendingTag?.tag === uid) fil.pendingTag = null;
    conn.spoolId = spool.id;
    conn.applied = null; // Gewicht neu auswerten (bucht nur bei echter Änderung)
    this.place(conn, spool);
    fil.save();
    this.showSpool(conn, spool);
    this.applyWeight(conn);
    if (fresh) this.announce(conn, spool);
  }

  /** Station am Drucker mit festem Platz: gleich einlegen; sonst aufs Einlegen warten. */
  place(conn, spool, explicit = false) {
    const st = conn.station;
    const fil = this.ctx.filament;
    if (st.role === 'printer' && st.printerId) {
      const cfg = this.ctx.printers().find((p) => p.id === st.printerId);
      const slots = cfg ? fil.slotsFor(cfg) : [];
      const key = st.slotKey && slots.some((s) => s.key === st.slotKey) ? st.slotKey : slots.length === 1 ? slots[0].key : null;
      if (cfg && key && fil.placeSpool(spool, cfg.id, key, { push: true }) !== false) {
        conn.placed = { spoolId: spool.id, text: `${cfg.name} · ${slots.find((s) => s.key === key)?.label || key}` };
        this.log(st, 'placed', `${spool.nr} eingelegt: ${conn.placed.text}`, { spoolId: spool.id, color: spool.color, nr: spool.nr, w: conn.placed.text });
        return;
      }
    }
    conn.placed = null;
    // Lager/Werkbank: nicht von selbst aufs Einlegen warten (nur per Knopf an der Station oder in PrintDock)
    if (st.role === 'printer' || explicit) fil.arm(spool, { stationId: st.id, printerId: st.role === 'printer' ? st.printerId : null });
  }

  /** „Gleich einlegen (nächstes Fach)“ aus der Oberfläche */
  armSpool(id, spoolId) {
    const conn = this.online(id);
    const spool = this.ctx.spools().find((s) => s.id === spoolId);
    if (!spool) throw httpError(404, 'Spule nicht gefunden');
    this.place(conn, spool, true);
    if (conn.touch) {
      this.touchPlace(conn, spool, 'ok');
      return { ok: true };
    }
    this.show(conn, [`${spool.nr} ${spool.material}`, 'jetzt einlegen', 'nächstes Fach'], { color: spool.color, beep: 'ok' });
    return { ok: true };
  }

  onTagGone(conn) {
    const was = conn.spoolId;
    conn.tag = null;
    conn.spoolId = null;
    conn.applied = null;
    this.changed();
    if (conn.touch) return this.touchGone(conn, was);
    this.idle(conn);
  }

  // ================================================================ Waage

  onWeight(conn, msg) {
    const g = Number(msg.g);
    if (!Number.isFinite(g)) return;
    const prev = conn.weight;
    conn.weight = { g: Math.round(g * 10) / 10, stable: Boolean(msg.stable), at: Date.now() };
    // Live-Anzeige (Station-Seite, Wiegen-Dialog): höchstens alle 400 ms
    if (!this.liveTimer?.[conn.station.id]) {
      this.liveTimer ||= {};
      this.liveTimer[conn.station.id] = setTimeout(() => {
        delete this.liveTimer[conn.station.id];
        this.ctx.broadcast('station', { id: conn.station.id, weight: conn.weight });
      }, 400);
    }
    if (conn.weight.stable && (!prev?.stable || Math.abs(prev.g - g) >= 2)) {
      this.changed();
      this.applyWeight(conn);
    }
  }

  /** Spule liegt auf und das Gewicht ist ruhig → Restmenge buchen (bzw. Leerspule lernen). */
  applyWeight(conn, force = false) {
    const w = conn.weight;
    const st = conn.station;
    if (!conn.spoolId || !w?.stable || w.g < MIN_GROSS || st.autoWeigh === false) return;
    if (Date.now() - w.at > 10_000) return;
    const spool = this.ctx.spools().find((s) => s.id === conn.spoolId);
    if (!spool) return;
    const key = `${spool.id}:${Math.round(w.g / 2)}`;
    if (conn.applied === key && !force) return;
    conn.applied = key;
    const fil = this.ctx.filament;
    if (spool.tare > 0) {
      spool.weighedAt = new Date().toISOString();
      const rest = Math.max(0, round(w.g - spool.tare));
      if (Math.abs(rest - spool.remaining) >= 2 || force) {
        const before = spool.remaining;
        fil.setRemaining(spool, rest, `gewogen an „${st.name}“: ${round(w.g)} g brutto`, 'weigh');
        fil.save();
        conn.lastApply = { spoolId: spool.id, before, after: rest, at: Date.now() };
        this.logWeigh(st, spool, before, rest);
      }
      this.showSpool(conn, spool, `Rest ${rest} g`);
      return;
    }
    // Neue, volle Spule: Leergewicht = brutto − netto
    const unused = spool.remaining >= spool.netWeight - 0.5 && !spool.lastUsedAt;
    const tare = round(w.g - spool.netWeight);
    if (unused && tare >= 40 && tare <= 800) {
      spool.tare = tare;
      fil.save();
      console.log(`Station: Leerspule ${spool.nr} = ${tare} g (gewogen)`);
      this.log(st, 'tare', `${spool.nr} ${spool.material}: Leerspule ${tare} g gelernt`, { spoolId: spool.id, color: spool.color, nr: spool.nr, m: spool.material, g: tare });
      this.showSpool(conn, spool, `Leerspule ${tare} g gespeichert`);
      return;
    }
    this.showSpool(conn, spool, 'Leerspule fehlt');
  }

  /** Spule auf der Waage einer Station wiegen (Wiegen-Dialog, Inventur): Restmenge bzw. Leergewicht lernen */
  weighSpool(stationId, spoolId) {
    const conn = this.online(stationId);
    const w = conn.weight;
    if (!w || Date.now() - w.at > 10_000) throw httpError(409, 'Die Waage meldet kein Gewicht');
    if (!w.stable) throw httpError(409, 'Gewicht ist noch nicht ruhig – kurz warten');
    if (w.g < MIN_GROSS) throw httpError(409, 'Keine Spule auf der Waage');
    const spool = this.ctx.spools().find((s) => s.id === spoolId);
    if (!spool) throw httpError(404, 'Spule nicht gefunden');
    const fil = this.ctx.filament;
    if (!(spool.tare > 0)) {
      const unused = spool.remaining >= spool.netWeight - 0.5 && !spool.lastUsedAt;
      const tare = round(w.g - spool.netWeight);
      if (!unused || tare < 40 || tare > 800) throw httpError(400, 'Für diese Spule ist kein Leergewicht hinterlegt – bitte bei der Spule eintragen');
      spool.tare = tare;
      spool.weighedAt = new Date().toISOString();
      fil.save();
      this.log(conn.station, 'tare', `${spool.nr} ${spool.material}: Leerspule ${tare} g gelernt`, { spoolId: spool.id, color: spool.color, nr: spool.nr, m: spool.material, g: tare });
      return { spool, gross: w.g, learnedTare: tare };
    }
    const before = spool.remaining;
    fil.setRemaining(spool, Math.max(0, round(w.g - spool.tare)), `gewogen an „${conn.station.name}“: ${round(w.g)} g brutto`, 'weigh');
    fil.save();
    conn.lastApply = { spoolId: spool.id, before, after: spool.remaining, at: Date.now() };
    this.logWeigh(conn.station, spool, before, spool.remaining);
    conn.spoolId ||= spool.id;
    this.showSpool(conn, spool, `Rest ${spool.remaining} g`);
    return { spool, gross: w.g };
  }

  logWeigh(st, spool, before, after) {
    // Mehrere Buchungen derselben Spule kurz hintereinander (Spule wackelt, wird nachgelegt) = ein Eintrag
    const top = st.log?.[0];
    if (top?.kind === 'weigh' && top.spoolId === spool.id && Date.now() - Date.parse(top.at) < 120_000 && top.before != null) {
      st.log.shift();
      before = top.before;
    }
    const diff = round(after - before);
    this.log(st, 'weigh', `${spool.nr} ${spool.material} gewogen – ${round(after)} g Rest`, { spoolId: spool.id, color: spool.color, diff, before, nr: spool.nr, m: spool.material, c: spool.colorName || '', g: round(after) });
  }

  tare(id) {
    this.online(id).send({ t: 'tare' });
    return { ok: true };
  }

  calibrate(id, grams) {
    const g = Number(grams);
    if (!(g >= 10 && g <= 20000)) throw httpError(400, 'Bitte das Gewicht des Prüfgewichts in Gramm angeben (z. B. 1000)');
    this.online(id).send({ t: 'calibrate', grams: g });
    return { ok: true };
  }

  identifyStation(id) {
    const conn = this.online(id);
    conn.send({ t: 'blink' });
    this.show(conn, ['Hier bin ich', conn.station.name], { beep: 'ok', color: '#F59E0B' });
    setTimeout(() => {
      if (conn.touch && conn.modal !== 'note') return;
      conn.modal = null;
      this.refresh(conn);
    }, 3000).unref?.();
    return { ok: true };
  }

  // ================================================================ Taste

  onButton(conn, msg) {
    if (msg.press === 'long') return; // lang = Tara, macht die Station selbst
    if (conn.spoolId) {
      const spool = this.ctx.spools().find((s) => s.id === conn.spoolId);
      if (spool) {
        this.place(conn, spool, true); // Taste an der Station = jetzt einlegen
        this.applyWeight(conn, true);
        this.showSpool(conn, spool);
      }
      return;
    }
    this.idle(conn);
  }

  // ================================================================ Tag beschreiben

  /**
   * Schreibauftrag: Spule auf einen Tag an der Station schreiben. Liegt schon ein Tag auf,
   * sofort; sonst wartet die Station bis zu 60 s darauf.
   */
  write(id, spoolId, format = 'universal') {
    const conn = this.online(id);
    const spool = this.ctx.spools().find((s) => s.id === spoolId);
    if (!spool) throw httpError(404, 'Spule nicht gefunden');
    if (!tags.FORMATS.includes(format)) throw httpError(400, 'Unbekanntes Tag-Format');
    if (format !== 'openspool' && format !== 'ace' && !this.ctx.baseUrl()) throw httpError(400, 'Die Adresse von PrintDock im Heimnetz ist nicht bekannt');
    for (const j of this.jobs.values()) if (j.stationId === id) this.finishJob(j, httpError(409, 'Durch einen neuen Schreibauftrag ersetzt'));
    return new Promise((resolve, reject) => {
      const job = { id: crypto.randomBytes(4).toString('hex'), stationId: id, spoolId, format, resolve, reject, sent: false };
      job.timer = setTimeout(() => {
        this.finishJob(job, httpError(408, 'Kein Tag aufgelegt'));
        if (conn.open) {
          conn.modal = null;
          this.refresh(conn);
        }
      }, WRITE_TIMEOUT);
      this.jobs.set(job.id, job);
      if (conn.tag) this.sendWrite(conn, job);
      else this.show(conn, ['Tag auflegen', `für ${spool.nr} ${spool.material}`], { color: spool.color, beep: 'ok', view: ['write', { step: 0, s: this.spoolData(spool) }] });
      this.changed();
    });
  }

  sendWrite(conn, job) {
    const spool = this.ctx.spools().find((s) => s.id === job.spoolId);
    try {
      if (!spool) throw httpError(404, 'Spule nicht gefunden');
      if (conn.tag.kind !== 'ntag') throw httpError(400, 'Dieser Tag lässt sich nicht beschreiben (nur NTAG213/215/216 bzw. MIFARE Ultralight)');
      const enc = tags.encode(job.format, spool, { baseUrl: this.ctx.baseUrl(), capacity: conn.tag.decoded?.capacity || null });
      job.sent = true;
      job.uid = conn.tag.uid;
      conn.send({ t: 'write', job: job.id, uid: conn.tag.uid, start: enc.pages[0].page, data: enc.pages.map((p) => p.hex).join('') });
      this.show(conn, ['Schreibe …', `${spool.nr} ${spool.material}`], { color: spool.color, view: ['write', { step: 1, isNew: Boolean(conn.isNew), s: this.spoolData(spool) }] });
    } catch (err) {
      this.show(conn, ['Nicht beschrieben', err.message.slice(0, 40)], { beep: 'error', color: '#EF4444', view: ['error', { title: 'Tag nicht beschrieben', text: err.message }] });
      this.finishJob(job, err);
    }
  }

  onWritten(conn, msg) {
    const job = this.jobs.get(String(msg.job));
    if (!job) return;
    if (!msg.ok) {
      this.show(conn, ['Schreiben fehlgeschlagen', String(msg.error || '').slice(0, 40)], { beep: 'error', color: '#EF4444', view: ['error', { title: 'Schreiben fehlgeschlagen', text: 'Lass die Spule ruhig liegen und versuche es noch einmal.' }] });
      return this.finishJob(job, httpError(502, `Station: ${msg.error || 'Schreiben fehlgeschlagen'}`));
    }
    // Zur Kontrolle liest die Station den Tag erneut
    const check = msg.pages ? tags.decode(msg.pages) : null;
    const spool = this.ctx.spools().find((s) => s.id === job.spoolId);
    const okRead = !check || (job.format === 'ace' ? check.format === 'ace' : job.format === 'openspool' ? Boolean(check.data) : check.spoolRef === spool?.nr);
    if (!okRead) {
      this.show(conn, ['Prüfung fehlgeschlagen', 'bitte erneut'], { beep: 'error', color: '#EF4444', view: ['error', { title: 'Prüfung fehlgeschlagen', text: 'Auf dem Tag steht nicht, was geschrieben wurde. Versuche es noch einmal oder nimm einen anderen Tag.' }] });
      return this.finishJob(job, httpError(502, 'Der Tag enthält nach dem Schreiben nicht die erwarteten Daten'));
    }
    const uid = normUid(msg.uid) || job.uid;
    if (spool) {
      for (const s of this.ctx.spools()) if (s !== spool && normUid(s.rfid) === uid) s.rfid = null;
      spool.rfid = uid;
      if (this.ctx.filament.pendingTag?.tag === uid) this.ctx.filament.pendingTag = null;
    }
    if (conn.tag) conn.tag.decoded = check || conn.tag.decoded;
    this.finishJob(job, null, { ok: true, uid, format: job.format });
    console.log(`Station „${conn.station.name}“: ${spool?.nr} auf Tag ${uid} geschrieben (${job.format})`);
    if (!conn.touch) this.show(conn, ['Tag beschrieben ✓', `${spool?.nr || ''} ${spool?.material || ''}`], { beep: 'ok', color: spool?.color });
    if (spool) this.log(conn.station, 'write', `Tag für ${spool.nr} beschrieben (${job.format})`, { spoolId: spool.id, color: spool.color, nr: spool.nr });
    if (conn.touch) {
      conn.isNew = false;
      conn.spoolId = spool?.id || null;
      return spool ? this.touchWritten(conn, spool) : this.idle(conn);
    }
    setTimeout(() => conn.open && conn.tag && this.identify(conn), 1500).unref?.();
  }

  finishJob(job, err, result) {
    if (!this.jobs.has(job.id)) return;
    clearTimeout(job.timer);
    this.jobs.delete(job.id);
    if (err) job.reject(err);
    else job.resolve(result);
    this.changed();
  }

  // ================================================================ Anzeige

  show(conn, lines, { color = null, beep = null, view = null } = {}) {
    if (!conn?.open) return;
    if (conn.touch) return view ? this.sendView(conn, view[0], view[1], { color, beep }) : this.sendView(conn, 'note', { title: String(lines[0] ?? ''), text: lines.slice(1).map((l) => String(l ?? '').trim()).filter(Boolean).join('\n') }, { color, beep });
    conn.shown = { lines, color };
    conn.send({ t: 'show', lines: lines.map((l) => String(l ?? '').slice(0, 40)), color: colors.normalize(color) || null, beep });
  }

  showSpool(conn, spool, status = null) {
    if (conn.touch) return conn.modal ? undefined : this.touchSpool(conn, spool, status);
    const where = conn.placed?.spoolId === spool.id ? `→ ${conn.placed.text}` : this.ctx.filament.armed?.spoolId === spool.id ? 'jetzt einlegen' : null;
    this.show(conn, [
      `${spool.nr} ${spool.material}`,
      `${spool.colorName || ''}${spool.brand ? ` · ${spool.brand}` : ''}`.trim() || ' ',
      status || `${round(spool.remaining)} g von ${round(spool.netWeight)} g`,
      where || ' ',
    ], { color: spool.color });
  }

  idle(conn) {
    const st = conn.station;
    if (!st) return;
    if (conn.touch) return conn.modal ? undefined : this.touchIdle(conn);
    const cfg = st.role === 'printer' && st.printerId ? this.ctx.printers().find((p) => p.id === st.printerId) : null;
    const env = conn.env ? `Feuchte ${Math.round(conn.env.h)} %${conn.env.temp != null ? ` · ${conn.env.temp.toFixed(1)} °C` : ''}` : null;
    if (conn.hello?.caps?.nfc === false) return this.show(conn, [st.name, env || 'Feuchtesensor', this.ctx.envTarget?.(st.id) || 'in PrintDock zuordnen']);
    this.show(conn, [st.name, cfg ? cfg.name : 'Spule auflegen', cfg ? 'Spule auflegen' : env || ' ', cfg && env ? env : ' ']);
  }

  /** Anzeige nach einer Unterbrechung wiederherstellen. */
  refresh(conn) {
    if (!conn.open) return;
    const spool = conn.spoolId && this.ctx.spools().find((s) => s.id === conn.spoolId);
    if (spool) this.showSpool(conn, spool);
    else if (conn.tag) this.identify(conn);
    else this.idle(conn);
  }

  // ---- Rückmeldungen aus der Filamentverwaltung

  /** Gescannte Spule wurde an einem Drucker eingelegt. */
  onPlaced(spool, cfg, slot, source) {
    const conn = source?.stationId && this.conns.get(source.stationId);
    if (!conn?.open) return;
    conn.placed = { spoolId: spool.id, text: `${cfg.name} · ${slot.label}` };
    this.log(conn.station, 'placed', `${spool.nr} eingelegt: ${conn.placed.text}`, { spoolId: spool.id, color: spool.color, nr: spool.nr, w: conn.placed.text });
    this.show(conn, [`${spool.nr} eingelegt`, cfg.name, slot.label], { beep: 'ok', color: spool.color, view: ['placed', { s: this.spoolData(spool), printer: cfg.name, slot: slot.label }] });
    setTimeout(() => {
      if (conn.touch && conn.modal !== 'placed') return; // inzwischen wird etwas anderes angezeigt
      conn.modal = null;
      this.refresh(conn);
    }, 4000).unref?.();
  }

  /** Unbekannter Tag wurde in der Oberfläche einer Spule zugeordnet. */
  onTagAssigned(spool, pending) {
    const conn = pending?.stationId && this.conns.get(pending.stationId);
    if (!conn?.open || conn.tag?.uid !== pending.tag) return;
    this.log(conn.station, 'tag', `Tag ${pending.tag} der Spule ${spool.nr} zugeordnet`, { spoolId: spool.id, color: spool.color, nr: spool.nr, u: pending.tag });
    if (conn.busy) return; // die Station macht selbst weiter (station-touch.js)
    conn.modal = null;
    conn.spoolId = spool.id;
    this.showSpool(conn, spool);
    this.applyWeight(conn);
  }

  // ================================================================ Oberfläche

  publicStation(st) {
    const c = this.conns.get(st.id);
    const spool = c?.spoolId ? this.ctx.spools().find((s) => s.id === c.spoolId) : null;
    return {
      id: st.id, name: st.name, role: st.role, printerId: st.printerId, slotKey: st.slotKey, autoWeigh: st.autoWeigh !== false, notify: st.notify !== false,
      log: (st.log || []).slice(0, 8),
      lastApply: c?.lastApply && Date.now() - c.lastApply.at < 10 * 60_000 ? { spoolId: c.lastApply.spoolId, before: c.lastApply.before, after: c.lastApply.after, at: new Date(c.lastApply.at).toISOString() } : null,
      fw: st.fw || null, hw: st.hw || null, ip: st.ip || null, caps: st.caps || {}, lastSeen: st.lastSeen || null,
      online: Boolean(c?.open),
      tag: c?.tag ? { uid: c.tag.uid, kind: c.tag.kind, format: c.tag.decoded?.format || null, capacity: c.tag.decoded?.capacity || null, data: c.tag.decoded?.data || null, spoolRef: c.tag.decoded?.spoolRef || null, blank: Boolean(c.tag.decoded?.blank) } : null,
      spool: spool ? { id: spool.id, nr: spool.nr, material: spool.material, colorName: spool.colorName || '', color: spool.color, brand: spool.brand || '', remaining: spool.remaining, netWeight: spool.netWeight, tare: spool.tare || 0, location: spool.location || '', slot: spool.slot || null, weighedAt: spool.weighedAt || null, diameter: spool.diameter || null } : null,
      weight: c?.weight || null,
      env: c?.env ? { h: c.env.h, temp: c.env.temp, sensor: c.env.sensor, at: new Date(c.env.at).toISOString() } : null,
      writing: [...this.jobs.values()].some((j) => j.stationId === st.id),
    };
  }

  view() {
    return {
      list: this.list.map((s) => this.publicStation(s)),
      pairing: [...this.pairing.values()].filter((p) => p.conn.open).map((p) => ({ id: p.hello.id, code: p.code, caps: p.hello.caps || {}, name: p.hello.name, fw: p.hello.fw, hw: p.hello.hw, ip: p.ip, at: new Date(p.at).toISOString() })),
    };
  }
}

Object.assign(Stations.prototype, require('./station-touch').methods);

module.exports = { Stations };
