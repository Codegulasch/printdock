// Stationen mit Touch-Display (PrintDock Station 2): Statt vier Textzeilen bekommen sie Ansichten
// ({ t: 'view', v: 'spool', … }) und melden Knöpfe zurück ({ t: 'act', do: 'place' }).
// Gezeichnet wird auf der Station, entschieden wird hier. Ältere Stationen erhalten weiter „show“.
//
// Ansichten: idle, spool, blank, pick, new, write, written, copy, place, placed, error, note
// Aktionen:  back, place, store, write, copy, pick, choose {id}, like, fromtag, new, create {m,c,hex,brand}
const colors = require('./colors');
const { density } = require('./filament');

const round = (n) => Math.round(n);
const MIN_GROSS = 30;
const GONE_MS = 6000; // so lange bleibt eine angefangene Auswahl stehen, wenn der Tag kurz wegwackelt
const ACCENT_HEX = { green: '#2F7D45', steel: '#3D5A80', paprika: '#B5301C', petrol: '#0E7490', cobalt: '#3B3FC4', violet: '#7C3AED', magenta: '#BE185D', orange: '#D9531E', graphite: '#334155' };
const accentHex = (a) => ACCENT_HEX[a] || (/^#[0-9a-f]{6}$/i.test(a || '') ? a : ACCENT_HEX.green);

/** Länge in Metern aus Gramm */
function meters(spool) {
  const r = (spool.diameter || 1.75) / 20; // cm
  return round(spool.remaining / density(spool.material) / (Math.PI * r * r) / 100);
}

/** Nettogewicht einer vollen Spule nach dem Gewicht auf der Waage (Leerspule 80 bis 450 g) */
function guessNet(gross) {
  if (!(gross >= MIN_GROSS)) return 1000;
  return [1000, 750, 500, 250, 2000, 3000, 5000].find((n) => gross - n >= 80 && gross - n <= 450) || 1000;
}

/** Häufigste Werte zuerst, danach die Vorgaben */
function top(list, defaults, max) {
  const count = new Map();
  for (const x of list) if (x) count.set(x, (count.get(x) || 0) + 1);
  return [...new Set([...[...count].sort((a, b) => b[1] - a[1]).map((x) => x[0]), ...defaults])].slice(0, max);
}

const methods = {
  accent() {
    return accentHex(this.ctx.accent?.());
  },

  /** Ansicht schicken. Solange conn.modal gesetzt ist, überschreiben Gewicht und Sensorwerte sie nicht. */
  sendView(conn, v, data = {}, { color = null, beep = null } = {}) {
    if (!conn?.open) return;
    conn.modal = ['idle', 'spool'].includes(v) ? null : v;
    conn.shown = { view: v, color };
    conn.send({ t: 'view', v, accent: this.accent(), beep, ...data });
  },

  spoolData(s) {
    const cfg = s.slot && this.ctx.printers().find((p) => p.id === s.slot.printerId);
    const slot = cfg && this.ctx.filament.slotsFor(cfg).find((x) => x.key === s.slot.key);
    return {
      id: s.id, nr: s.nr, m: s.material, c: s.colorName || colors.nameOf(s.color), hex: s.color, brand: s.brand || '',
      g: round(s.remaining), net: round(s.netWeight), len: meters(s), tare: round(s.tare || 0),
      at: cfg ? `${cfg.name}, ${slot?.label || s.slot.key}` : s.location || '',
    };
  },

  /** Zuletzt an dieser Station behandelte Spule, sonst die zuletzt angelegte */
  lastSpool(st, exceptId = null) {
    const list = this.ctx.spools().filter((s) => !s.archived && s.id !== exceptId);
    for (const e of st.log || []) {
      const s = e.spoolId && list.find((x) => x.id === e.spoolId);
      if (s) return s;
    }
    return [...list].sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))[0] || null;
  },

  touchIdle(conn) {
    const st = conn.station;
    const last = this.lastSpool(st);
    const cfg = st.role === 'printer' && st.printerId ? this.ctx.printers().find((p) => p.id === st.printerId) : null;
    this.sendView(conn, 'idle', { name: st.name, printer: cfg?.name || '', last: last ? this.spoolData(last) : null });
  },

  touchSpool(conn, spool, status) {
    const armed = this.ctx.filament.armedView()?.spoolId === spool.id;
    const placed = conn.placed?.spoolId === spool.id ? `Eingelegt: ${conn.placed.text}` : null;
    this.sendView(conn, 'spool', { s: this.spoolData(spool), status: status || placed || (armed ? 'wartet aufs Einlegen' : 'erkannt') }, { color: spool.color });
  },

  touchBlank(conn, beep = 'warn') {
    const { decoded, kind } = conn.tag;
    const d = decoded.data;
    const last = this.lastSpool(conn.station);
    this.sendView(conn, 'blank', {
      kind: decoded.blank ? 'blank' : d ? 'data' : 'unknown', writable: kind === 'ntag',
      data: d ? { m: d.material || 'PLA', c: d.color ? colors.nameOf(d.color) : '', hex: d.color || '#888888', brand: d.brand || '' } : null,
      last: last ? this.spoolData(last) : null,
    }, { color: d?.color, beep });
  },

  touchPlace(conn, spool, beep = null) {
    const a = this.ctx.filament.armedView();
    this.sendView(conn, 'place', { s: this.spoolData(spool), left: a ? Math.max(1, round((Date.parse(a.until) - Date.now()) / 1000)) : 180 }, { color: spool.color, beep });
  },

  touchError(conn, title, text) {
    this.sendView(conn, 'error', { title, text: String(text || '').slice(0, 160) }, { beep: 'error' });
  },

  /** Tag weg: eine Auswahl übersteht kurzes Wackeln, „Jetzt einlegen“ und „Neue Spule auflegen“ bleiben stehen */
  touchGone(conn, spoolId) {
    const armed = this.ctx.filament.armedView();
    if (conn.modal === 'copy' || conn.modal === 'error' || conn.modal === 'placed') return;
    if (armed && armed.source?.stationId === conn.station.id && armed.spoolId === spoolId) {
      const spool = this.ctx.spools().find((s) => s.id === armed.spoolId);
      if (spool) return conn.modal === 'place' ? undefined : this.touchPlace(conn, spool);
    }
    if (['blank', 'pick', 'new'].includes(conn.modal)) {
      clearTimeout(conn.goneTimer);
      conn.goneTimer = setTimeout(() => {
        if (!conn.open || conn.tag || !['blank', 'pick', 'new'].includes(conn.modal)) return;
        conn.modal = null;
        this.idle(conn);
      }, GONE_MS);
      conn.goneTimer.unref?.();
      return;
    }
    if (conn.modal === 'write') return; // der Schreibauftrag meldet sich selbst
    conn.modal = null;
    this.idle(conn);
  },

  onAct(conn, msg) {
    try {
      this.act(conn, msg);
    } catch (err) {
      this.touchError(conn, 'Das ging nicht', err.message);
    }
  },

  act(conn, msg) {
    const st = conn.station;
    const fil = this.ctx.filament;
    const spool = conn.spoolId ? this.ctx.spools().find((s) => s.id === conn.spoolId) : null;
    const need = (x, text = 'Bitte die Spule wieder auflegen.') => {
      if (!x) throw new Error(text);
      return x;
    };
    switch (msg.do) {
      case 'back': {
        const job = [...this.jobs.values()].find((j) => j.stationId === st.id && !j.sent);
        if (job) this.finishJob(job, Object.assign(new Error('An der Station abgebrochen'), { status: 409 }));
        if (fil.armed?.source?.stationId === st.id) fil.disarm();
        conn.copyFrom = null;
        conn.modal = null;
        return this.refresh(conn);
      }
      case 'place': {
        this.place(conn, need(spool), true);
        fil.save();
        if (conn.placed) return this.touchSpool(conn, spool);
        return this.touchPlace(conn, spool, 'ok');
      }
      case 'store': {
        const id = conn.spoolId || fil.armed?.spoolId;
        if (id) {
          fil.store(id);
          conn.placed = null;
        }
        conn.modal = null;
        return this.refresh(conn);
      }
      case 'write':
        return this.touchWrite(conn, need(spool));
      case 'copy': {
        conn.copyFrom = need(spool).id;
        return this.sendView(conn, 'copy', { s: this.spoolData(spool) }, { color: spool.color });
      }
      case 'pick': {
        need(conn.tag);
        const all = this.ctx.spools().filter((s) => !s.archived && !s.rfid);
        const real = all.filter((s) => !s.demo);
        const list = (real.length ? real : all).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
        return this.sendView(conn, 'pick', {
          total: list.length,
          list: list.slice(0, 40).map((s) => ({ id: s.id, nr: s.nr, m: s.material, c: s.colorName || colors.nameOf(s.color), hex: s.color, brand: s.brand || '', g: round(s.remaining), net: round(s.netWeight) })),
        });
      }
      case 'choose': {
        need(conn.tag);
        return this.adopt(conn, need(this.ctx.spools().find((s) => s.id === msg.id && !s.archived), 'Diese Spule gibt es nicht mehr.'), false);
      }
      case 'like': {
        need(conn.tag);
        return this.createLike(conn, need(this.lastSpool(st), 'Es gibt noch keine Spule zum Kopieren.'));
      }
      case 'fromtag': {
        const d = need(need(conn.tag).decoded.data);
        return this.createFrom(conn, { material: d.material || 'PLA', brand: d.brand || '', color: d.color || '#888888', colorName: d.color ? colors.nameOf(d.color) : '', netWeight: d.netWeight, diameter: d.diameter });
      }
      case 'new': {
        need(conn.tag);
        const list = this.ctx.spools().filter((s) => !s.demo);
        return this.sendView(conn, 'new', {
          materials: top(list.map((s) => s.material), ['PLA', 'PETG', 'ASA', 'TPU', 'ABS', 'PLA Silk', 'PA'], 10),
          brands: top(list.map((s) => s.brand), ['Bambu Lab', 'Sunlu', 'eSun', 'Polymaker', 'Prusament'], 10),
          colors: colors.NAMED.map(([c, hex]) => ({ c, hex })),
        });
      }
      case 'create': {
        need(conn.tag);
        const hex = colors.normalize(msg.hex) || '#888888';
        return this.createFrom(conn, { material: String(msg.m || 'PLA'), brand: String(msg.brand || ''), color: hex, colorName: String(msg.c || colors.nameOf(hex)) });
      }
      default:
    }
  },

  /** Neue, volle Spule wie eine vorhandene; das Leergewicht wird neu gewogen, sonst übernommen */
  createLike(conn, src) {
    return this.createFrom(conn, { material: src.material, brand: src.brand, color: src.color, colorName: src.colorName, diameter: src.diameter, netWeight: src.netWeight, price: src.price, location: src.location }, src.tare);
  },

  onCopy(conn, src) {
    try {
      if (conn.tag.decoded.data) throw new Error('Auf diesem Tag steht schon etwas. Nimm eine Spule mit leerem Tag.');
      this.createLike(conn, src);
    } catch (err) {
      this.touchError(conn, 'Nicht kopiert', err.message);
    }
  },

  createFrom(conn, data, tare = 0) {
    const gross = conn.weight?.stable && conn.weight.g >= MIN_GROSS ? conn.weight.g : null;
    const netWeight = data.netWeight || guessNet(gross);
    const learn = gross != null && gross - netWeight >= 40 && gross - netWeight <= 800 && conn.station.autoWeigh !== false;
    const spool = this.ctx.filament.saveSpool({ ...data, netWeight, tare: learn ? 0 : tare || 0 })[0];
    this.log(conn.station, 'new', `${spool.nr} ${spool.material} angelegt`, { spoolId: spool.id, color: spool.color, nr: spool.nr, m: spool.material });
    return this.adopt(conn, spool, true);
  },

  /** Aufliegenden Tag der Spule geben: leere Tags beschreiben, bei anderen nur die Kennung merken */
  adopt(conn, spool, isNew) {
    const fil = this.ctx.filament;
    conn.copyFrom = null;
    conn.busy = true;
    try {
      fil.pendingTag = conn.pending?.tag === conn.tag.uid ? conn.pending : { tag: conn.tag.uid, stationId: conn.station.id };
      fil.rfidAssign(spool.id);
    } finally {
      conn.busy = false;
    }
    conn.pending = null;
    conn.spoolId = spool.id;
    if (conn.tag.decoded.blank && conn.tag.kind === 'ntag') return this.touchWrite(conn, spool, isNew);
    this.touchWritten(conn, spool, isNew ? 'In PrintDock angelegt' : 'Tag zugeordnet');
  },

  touchWrite(conn, spool, isNew = false) {
    conn.isNew = isNew;
    // Mit Link, damit das Handy die Spule öffnet; ist der Tag dafür zu klein oder die Adresse unbekannt, nur OpenSpool
    const url = this.ctx.baseUrl();
    let format = url ? 'universal' : 'openspool';
    try {
      require('./tags').encode(format, spool, { baseUrl: url, capacity: conn.tag?.decoded?.capacity || null });
    } catch {
      format = 'openspool';
    }
    this.write(conn.station.id, spool.id, format).catch(() => {}); // Fehler zeigt die Station schon an
  },

  touchWritten(conn, spool, title = 'Tag beschrieben') {
    conn.modal = 'written';
    this.applyWeight(conn);
    const fresh = this.ctx.spools().find((s) => s.id === spool.id) || spool;
    this.sendView(conn, 'written', { title, s: this.spoolData(fresh) }, { color: fresh.color, beep: 'ok' });
  },
};

module.exports = { methods };
