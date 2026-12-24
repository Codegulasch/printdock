// Verkaufskanäle: jeder Kanal ist ein eigener Adapter mit denselben Aufgaben.
//
//   meta                       { id, label, hint, fields[], carriers[], oauth }
//   authStart(cfg, redirect)   → { url, state, verifier }          (nur OAuth-Kanäle)
//   authFinish(cfg, {...})     → auth                              (nur OAuth-Kanäle)
//   ensureToken(cfg, auth)     → neue auth oder null
//   fetchOrders(cfg, auth, o)  → [einheitliche Bestellung]
//   ship(cfg, auth, extId, t)  → aktualisierte Bestellung oder null
//   setStock(cfg, auth, a, n)  → Bestand eines Artikels melden (optional)
//   test(cfg, auth)            → { ok }
//
// Neue Kanäle (eBay, Shopify, WooCommerce …) kommen hier dazu, ohne den Kern anzufassen.

const druckportal = require('./druckportal');

const ADAPTERS = {
  etsy: require('./etsy'),
  shop: druckportal.shop, // Portal-Shop (eigenes Druckportal, ohne eigene Zugangsdaten)
  portal: druckportal.portal, // Auftragsdruck des Druckportals
};

const get = (id) => ADAPTERS[id] || null;
const list = () => Object.values(ADAPTERS).map((a) => a.meta);

module.exports = { get, list, ids: () => Object.keys(ADAPTERS), setPortal: druckportal.setPortal };
