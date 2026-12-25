'use strict';
/* PrintDock – Akzentfarbe: Aus einer einzigen Farbe entstehen alle Töne (Leiste, Knöpfe, zarte Fläche, dunkles Thema).
   Weiße Schrift bleibt dabei immer lesbar. Statusfarben hängen nie davon ab. */

const ACCENT_HEX = { green: '#2F7D45', steel: '#3D5A80', paprika: '#B5301C', petrol: '#0E7490', cobalt: '#3B3FC4', violet: '#7C3AED', magenta: '#BE185D', orange: '#D9531E', graphite: '#334155' };
const accentHex = (a) => ACCENT_HEX[a] || (/^#[0-9a-f]{6}$/i.test(a || '') ? a : ACCENT_HEX.green);

const PDF_RGB = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PDF_HEX = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const PDF_MIX = (a, b, p) => a.map((v, i) => (v * (100 - p) + b[i] * p) / 100);

const accentTones = (() => {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const W = [255, 255, 255], K = [0, 0, 0], NACHT = PDF_RGB('#1F2320');
  const bis = (c, ziel, gegen, soll, p = 0) => { while (p < 100 && kontrast(PDF_MIX(c, ziel, p), gegen) < soll) p += 2; return PDF_MIX(c, ziel, p); };
  // Fürs dunkle Thema heller werden, ohne auszubleichen: gleicher Farbton, Helligkeit steigt
  const heller = (c) => {
    const [r, g, b] = c.map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let l = (mx + mn) / 2;
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    const h = !d ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const f = (n, L) => { const k = (n + h * 2) % 12; return (L - s * 0.88 * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
    let out = c;
    for (; l < 0.95 && kontrast(out, NACHT) < 7.8; l += 0.01) out = [f(0, l), f(8, l), f(4, l)];
    return out;
  };
  return (a) => {
    const roh = PDF_RGB(accentHex(a));
    const ton = bis(roh, K, W, 4.5);
    const dunkel = bis(ton, K, W, 7, 24);
    const hell = heller(roh);
    return {
      a1: PDF_HEX(ton), a1bg: PDF_HEX(PDF_MIX(ton, W, 88)), rail: PDF_HEX(dunkel), railmut: PDF_HEX(PDF_MIX(dunkel, W, 80)),
      a2: PDF_HEX(hell), a2bg: PDF_HEX(PDF_MIX(NACHT, hell, 16)), a2ink: PDF_HEX(PDF_MIX(hell, K, 84)), rail2: PDF_HEX(PDF_MIX(dunkel, K, 38)),
    };
  };
})();

/** Töne als CSS-Variablen setzen. Theme-Pakete überschreiben sie weiterhin (eigenes Stylesheet, höhere Priorität). */
function applyAccent(a) {
  let el = document.getElementById('pd-accent');
  if (!el) { el = document.createElement('style'); el.id = 'pd-accent'; document.head.append(el); }
  const css = `:root{${Object.entries(accentTones(a)).map(([k, v]) => `--${k}:${v}`).join(';')}}`;
  if (el.textContent !== css) el.textContent = css;
}

/** Räumliche Spule in echter Filamentfarbe; der Wickel ist so dick wie die Restmenge. size = Höhe in Pixeln */
const spoolArt = (() => {
  const cache = new Map();
  const P = (r, w, z) => `${(r * Math.cos(w) + z).toFixed(1)} ${(r * Math.sin(w) - z).toFixed(1)}`;
  const mantel = (r, a, b, c, n) => {
    let s = '';
    for (let i = 0; i < n; i++) {
      const u = -Math.PI * 0.75 + (Math.PI * i) / n, v = u + Math.PI / n, m = (u + v) / 2;
      const up = Math.max(0, -Math.sin(m)), rt = Math.max(0, Math.cos(m)), q = (up * up) / (up * up + rt * rt);
      const col = PDF_HEX(PDF_MIX(PDF_MIX(c, [0, 0, 0], 34), PDF_MIX(c, [255, 255, 255], 34), q * 100));
      s += `<path d="M${P(r, u, a)}A${r} ${r} 0 0 1 ${P(r, v, a)}L${P(r, v, b)}A${r} ${r} 0 0 0 ${P(r, u, b)}Z" fill="${col}" stroke="${col}" stroke-width=".7"/>`;
    }
    return s;
  };
  const kreis = (r, z, c) => `<circle cx="${z}" cy="${-z}" r="${r}" fill="${PDF_HEX(c)}"/>`;
  const G = PDF_RGB('#DADBD6'), KERN = PDF_RGB('#C4C6C0');
  const seg = (a, b) => { const q = (r, w) => P(r, (w * Math.PI) / 180, 0); return `M${q(72, a)}A72 72 0 0 1 ${q(72, b)}L${q(33, b)}A33 33 0 0 0 ${q(33, a)}Z`; };
  const front = `M-82 0A82 82 0 1 1 82 0A82 82 0 1 1-82 0ZM-20 0A20 20 0 1 1 20 0A20 20 0 1 1-20 0Z${[-81, 39, 159].map((a) => seg(a, a + 102)).join('')}`;
  const hinten = mantel(82, 46, 51, G, 8) + kreis(82, 46, G);
  const vorn = `${mantel(82, 0, 5, G, 8)}<path d="${front}" fill="${PDF_HEX(G)}" fill-rule="evenodd"/>`;
  return (color, pct, size = 54) => {
    const c = /^#[0-9a-f]{6}/i.test(color || '') ? color.slice(0, 7) : null;
    const p = Math.round(Math.max(0, Math.min(100, Number(pct) || 0)) / 4) * 4;
    const key = `${c}|${p}`;
    let g = cache.get(key);
    if (!g) {
      const r = Math.round(30 + 48 * (p / 100));
      const f = p ? PDF_RGB(c || '#9A9E98') : KERN;
      g = `<g transform="matrix(.866 .5 0 1 0 0)">${hinten}${mantel(r, 5, 46, f, 10)}${kreis(r, 5, f)}${vorn}</g>`;
      cache.set(key, g);
    }
    return `<svg class="spule" width="${Math.round(size * 0.88)}" height="${size}" viewBox="-73 -120 190 216" aria-hidden="true">${g}</svg>`;
  };
})();
