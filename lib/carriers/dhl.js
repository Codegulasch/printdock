// DHL-Versandetiketten über die „DHL Parcel DE Shipping API“ v2 (Post & Paket Deutschland)
//
// Zugang (zweistufig): API-Key aus dem DHL Developer Portal (Header dhl-api-key) +
// Benutzer/Passwort des Geschäftskundenportals (Basic Auth). Abrechnungsnummer = EKP (10) + Verfahren (2) + Teilnahme (2).
// Sandbox: Benutzer „user-valid“, Passwort „SandboxPasswort2023!“, EKP 3333333333, Teilnahme 01.

const API = {
  live: process.env.DHL_API_BASE || 'https://api-eu.dhl.com/parcel/de/shipping/v2',
  sandbox: process.env.DHL_SANDBOX_BASE || process.env.DHL_API_BASE || 'https://api-sandbox.dhl.com/parcel/de/shipping/v2',
};
const SANDBOX_LOGIN = { user: 'user-valid', password: 'SandboxPasswort2023!', ekp: '3333333333', participation: '01' };
const TIMEOUT = 30000;

// Produkte und Verfahren (2 Stellen der Abrechnungsnummer)
const PRODUCTS = [
  { value: 'V01PAK', label: 'DHL Paket (national)', procedure: '01', domestic: true },
  { value: 'V62KP', label: 'DHL Kleinpaket (national)', procedure: '62', domestic: true },
  { value: 'V53WPAK', label: 'DHL Paket International', procedure: '53', domestic: false },
];

// Länder der EU-Zollunion (ohne Zollangaben verschickbar)
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'DE'];
const ISO3 = { DE: 'DEU', AT: 'AUT', CH: 'CHE', BE: 'BEL', BG: 'BGR', HR: 'HRV', CY: 'CYP', CZ: 'CZE', DK: 'DNK', EE: 'EST', FI: 'FIN', FR: 'FRA', GR: 'GRC', HU: 'HUN', IE: 'IRL', IT: 'ITA', LV: 'LVA', LT: 'LTU', LU: 'LUX', MT: 'MLT', NL: 'NLD', PL: 'POL', PT: 'PRT', RO: 'ROU', SK: 'SVK', SI: 'SVN', ES: 'ESP', SE: 'SWE', GB: 'GBR', NO: 'NOR', US: 'USA', CA: 'CAN', AU: 'AUS', LI: 'LIE', IS: 'ISL' };

const httpError = (status, message) => Object.assign(new Error(message), { status });
const cut = (s, n) => String(s ?? '').trim().slice(0, n);

/** „Hauptstr. 12a“ → { street: 'Hauptstr.', house: '12a' } */
function splitStreet(line) {
  const s = String(line || '').trim().replace(/\s+/g, ' ');
  let m = s.match(/^(.*?[^\d\s])[\s,]+(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)$/);
  if (m) return { street: m[1].replace(/,$/, '').trim(), house: m[2].replace(/\s+/g, '') };
  m = s.match(/^(\d+\s*[a-zA-Z]?)[\s,]+(.+)$/); // „12 Rue …“ (Frankreich, USA)
  if (m) return { street: m[2].trim(), house: m[1].replace(/\s+/g, '') };
  return { street: s, house: '' };
}

function address(a, { email = '', phone = '' } = {}) {
  const st = splitStreet(a.street);
  const country = String(a.country || 'DE').toUpperCase();
  const iso3 = ISO3[country];
  if (!iso3) throw httpError(400, `Land ${country} wird hier nicht unterstützt – Etikett bitte im DHL-Portal erstellen`);
  const out = {
    name1: cut(a.company || a.name, 50),
    ...(a.company && a.name && a.company !== a.name ? { name2: cut(a.name, 50) } : {}),
    addressStreet: cut(st.street, 50),
    ...(st.house ? { addressHouse: cut(st.house, 10) } : {}),
    ...(a.street2 ? { additionalAddressInformation1: cut(a.street2, 60) } : {}),
    postalCode: cut(a.zip, 10),
    city: cut(a.city, 40),
    country: iso3,
    ...(email ? { email: cut(email, 80) } : {}),
    ...(phone ? { phone: cut(phone, 20) } : {}),
  };
  if (!out.name1 || !out.addressStreet || !out.city) throw httpError(400, 'Adresse unvollständig (Name, Straße, Ort)');
  return out;
}

function login(cfg) {
  if (cfg.sandbox) return { ...SANDBOX_LOGIN, apiKey: cfg.apiKey };
  return { user: cfg.user, password: cfg.password, ekp: String(cfg.ekp || '').replace(/\D/g, ''), participation: String(cfg.participation || '01').replace(/\D/g, '').padStart(2, '0'), apiKey: cfg.apiKey };
}

function check(cfg) {
  const l = login(cfg);
  if (!l.apiKey) throw httpError(400, 'DHL: API-Key fehlt (DHL Developer Portal)');
  if (!cfg.sandbox && (!l.user || !l.password)) throw httpError(400, 'DHL: Benutzer und Passwort des Geschäftskundenportals fehlen');
  if (l.ekp.length !== 10) throw httpError(400, 'DHL: Die EKP (Kundennummer) hat 10 Ziffern');
  return l;
}

async function request(cfg, method, pathAndQuery, body) {
  const l = check(cfg);
  const base = cfg.sandbox ? API.sandbox : API.live;
  let res;
  try {
    res = await fetch(`${base}${pathAndQuery}`, {
      method,
      headers: { 'dhl-api-key': l.apiKey, Authorization: `Basic ${Buffer.from(`${l.user}:${l.password}`).toString('base64')}`, Accept: 'application/json', 'Accept-Language': 'de-DE', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (err) {
    throw httpError(502, `DHL nicht erreichbar: ${err.cause?.code || err.message}`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.status === 401) throw httpError(401, 'DHL: Anmeldung abgelehnt – API-Key, Benutzer oder Passwort prüfen');
  if (res.status === 403) throw httpError(403, 'DHL: keine Berechtigung (API-Key für diese Schnittstelle freigeschaltet?)');
  if (!data) throw httpError(502, `DHL: unerwartete Antwort (${res.status})`);
  return { status: res.status, data };
}

/** Fehlertexte aus der DHL-Antwort einsammeln */
function messages(item, data) {
  const out = [];
  for (const v of item?.validationMessages || []) out.push(`${v.property ? `${v.property}: ` : ''}${v.validationMessage}${v.validationState === 'Warning' ? ' (Hinweis)' : ''}`);
  if (!out.length && item?.sstatus?.detail) out.push(item.sstatus.detail);
  if (!out.length && data?.detail) out.push(data.detail);
  if (!out.length && data?.status?.detail) out.push(data.status.detail);
  return out;
}

function productFor(cfg, country, wanted) {
  const c = String(country || 'DE').toUpperCase();
  if (c === 'DE') {
    const p = PRODUCTS.find((x) => x.value === (wanted || cfg.product) && x.domestic) || PRODUCTS[0];
    return p;
  }
  if (!EU.includes(c)) throw httpError(400, `${c} liegt außerhalb der EU – dafür sind Zollangaben nötig. Etikett bitte im DHL-Geschäftskundenportal erstellen.`);
  return PRODUCTS.find((x) => x.value === 'V53WPAK');
}

/**
 * Etikett erstellen.
 *   shipper: Absender (Firmendaten), consignee: Empfänger (Bestellung), weightG, refNo
 * → { shipmentNo, pdf (Buffer), product, warnings[] }
 */
async function createLabel(cfg, { shipper, consignee, weightG, refNo = '', product = null, email = '' }) {
  const l = check(cfg);
  const p = productFor(cfg, consignee.country, product);
  const billingNumber = `${l.ekp}${p.procedure}${l.participation}`;
  const shipment = {
    product: p.value,
    billingNumber,
    refNo: cut(refNo, 35).length >= 8 ? cut(refNo, 35) : cut(`PrintDock ${refNo}`, 35), // DHL: 8–35 Zeichen
    creationSoftware: 'PrintDock',
    shipDate: new Date().toISOString().slice(0, 10),
    shipper: address(shipper, { email: shipper.email, phone: shipper.phone }),
    consignee: address(consignee, { email: cfg.notifyBuyer ? email : '' }),
    details: { weight: { uom: 'g', value: Math.max(10, Math.min(31500, Math.round(Number(weightG) || cfg.weightG || 500))) } },
  };
  const q = new URLSearchParams({ docFormat: 'PDF', ...(cfg.printFormat ? { printFormat: cfg.printFormat } : {}) });
  const { status, data } = await request(cfg, 'POST', `/orders?${q}`, { profile: 'STANDARD_GRUPPENPROFIL', shipments: [shipment] });
  const item = data.items?.[0];
  if (status >= 400 || !item?.shipmentNo || !item?.label?.b64) {
    throw httpError(400, `DHL: ${messages(item, data).join(' · ') || `Etikett abgelehnt (${status})`}`);
  }
  return {
    shipmentNo: String(item.shipmentNo),
    pdf: Buffer.from(item.label.b64, 'base64'),
    product: p.value,
    warnings: messages(item, null).filter((m) => /Hinweis/.test(m)),
    sandbox: Boolean(cfg.sandbox),
  };
}

async function cancelLabel(cfg, shipmentNo) {
  const q = new URLSearchParams({ profile: 'STANDARD_GRUPPENPROFIL', shipment: shipmentNo });
  const { status, data } = await request(cfg, 'DELETE', `/orders?${q}`);
  const item = data.items?.[0];
  if (status >= 400 || (item?.sstatus?.statusCode && item.sstatus.statusCode >= 400)) throw httpError(400, `DHL: ${messages(item, data).join(' · ') || 'Stornieren abgelehnt (schon übergeben?)'}`);
  return true;
}

/** Verbindung prüfen: Validierung eines Testpakets an die eigene Adresse */
async function test(cfg, shipper) {
  const l = check(cfg);
  const p = PRODUCTS[0];
  const { status, data } = await request(cfg, 'POST', '/orders?validate=true', {
    profile: 'STANDARD_GRUPPENPROFIL',
    shipments: [{ product: p.value, billingNumber: `${l.ekp}${p.procedure}${l.participation}`, refNo: 'PrintDock-Test', shipper: address(shipper), consignee: address(shipper), details: { weight: { uom: 'g', value: 500 } } }],
  });
  const item = data.items?.[0];
  if (status >= 400) throw httpError(400, `DHL: ${messages(item, data).join(' · ') || status}`);
  return { ok: true, warnings: messages(item, null) };
}

module.exports = { createLabel, cancelLabel, test, splitStreet, PRODUCTS, EU };
