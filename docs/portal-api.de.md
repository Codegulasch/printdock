# Druckportal-Schnittstelle

*[English](portal-api.md) · Deutsch*

PrintDock arbeitet mit einem **Druckportal** zusammen – einer Website, auf der Kunden STL/3MF-Dateien hochladen, eine Preisschätzung bekommen und ein Angebot bestätigen. Das Portal läuft auf normalem Webhosting; PrintDock verbindet sich nur **nach draußen** dorthin, das Heimnetz bleibt zu.

Jedes Portal, das die folgende Schnittstelle bietet, lässt sich unter *Einstellungen → Fernzugriff → Druckportal* verbinden (Adresse + API-Schlüssel). PrintDock

- übernimmt bestätigte Aufträge (Modelldateien in die Bibliothek, Auftrag mit Positionen und Statuslink) und meldet den Fortschritt zurück,
- schickt jede Minute einen Schnappschuss „Was druckt gerade?“ (*Werkstatt live*),
- zeigt den Menüpunkt **Druckportal**: Anfragen mit 3D-Vorschau, Angebote, Wartungsmodus, Materialien, Preise, Mailtexte und Einstellungen.

## Grundlagen

- Basisadresse: `<portal>/api/v1/?r=<route>`
- Anmeldung: Header `X-API-Key: <schlüssel>` (oder `Authorization: Bearer <schlüssel>`). Nie als Parameter in der Adresse
- Anfragen und Antworten sind JSON (`Content-Type: application/json`); jede Antwort hat `"ok": true|false`, Fehler zusätzlich `"error": "Text"` und einen passenden HTTP-Status
- Zeiten im ISO-Format in UTC (`2026-10-19T09:00:00Z`)
- Status: `angefragt`, `angebot`, `bestaetigt`, `im_druck`, `versendet`, `abgeschlossen`, `storniert`

## Aufträge

| Route | Methode | Zweck |
|---|---|---|
| `ping` | GET | Verbindungstest → `{ app, version, statuses, admin, shop, unseen, features }`. `admin: true` schaltet den Menüpunkt *Druckportal* frei |
| `orders` | GET | Liste. Optional `status=a,b`, `since=<ISO>`, `items=1` (mit Positionen) |
| `order&id=42` | GET | Ein Auftrag mit `items` und `log` (Verlauf) |
| `file&item=7` | GET | Modelldatei einer Position (binär) |
| `status` | POST | `{ id, status, note, notify, public, tracking }` – Status aus PrintDock |
| `link` | POST | `{ id, share_token, nr }` – PrintDock-Auftrag verknüpfen (Statuslink) |
| `order_update` | POST | `{ id, status, offer_price, offer_shipping, offer_note, message, notify, tracking, admin_note }` – fehlende Felder bleiben unverändert. Status `angebot` braucht einen Preis |
| `order_paid` | POST | `{ id, paid: true|false }` |
| `order_delete` | POST | `{ id }` – löscht den Auftrag samt Dateien |
| `seen` | POST | `{ id }` oder `{ all: true }` – Kunden-Ereignisse als gesehen markieren → `{ marked, unseen }` |

**Kunden-Ereignisse** (ab Portal 1.6): Jeder Auftrag hat `kunde: { event, at }` mit dem letzten Ereignis vom Kunden – `neu` (Anfrage eingegangen), `angenommen`, `abgelehnt` (Angebot) oder `nachricht` (Nachricht von der Statusseite) – und `unseen: true|false`. `unseen` bleibt gesetzt, bis der Auftrag im Admin oder in PrintDock geöffnet bzw. per `seen` markiert wird. PrintDock meldet ein Ereignis einmal je `kunde.at`. Außerdem `terms_at`: Zeitpunkt, zu dem der Kunde die AGB bestätigt hat.

Aufbau eines Auftrags: siehe [englische Fassung](portal-api.md#orders). `weight_g` und `hours` je Stück nutzt PrintDock für den Preisvorschlag.

## Einstellungen, Materialien, Wartung

| Route | Methode | Zweck |
|---|---|---|
| `config` | GET | `{ config, materials, statuses: [{id,label}], mail_keys: {schlüssel: name}, base_url, version }` |
| `config` | POST | Einstellungen ändern – nur die Schlüssel, die GET liefert; alles andere wird abgewiesen |
| `material` | POST | Material anlegen (`id: 0`) oder ändern: `{ id, name, density, price_per_g, colors: [{name, hex}], note, multicolor, active, sort }` |
| `material_delete` | POST | `{ id }` |
| `testmail` | POST | Testmail an die Shop-Adresse |
| `wartung` | GET | Wartungsschalter → `{ an, ziele: { <schlüssel>: { an, text, ok, name, domain, farbe } } }` |
| `wartung&ziel=<schlüssel>` | POST | `{ an: true|false, text }` – ein Ziel; `ziel=alle` schaltet alle |
| `generator` | GET | Teile des Generators → `{ teile: [{ id, name, kurz, material, quelle: mit|eigen, aktiv, vorschau, url }], materials, page }`. `vorschau` öffnet den Generator auch für ausgeblendete Teile |
| `generator_scad&id=<id>` | GET | OpenSCAD-Quelltext → `{ scad }` |
| `generator_save` | POST | `{ teile: [{ id, name?, kurz?, material?, aktiv? }] }` – Reihenfolge der Liste = Reihenfolge im Generator |
| `generator_upload` | POST | `{ id?, name, kurz, material, aktiv, scad }` – neues eigenes Teil oder neue Fassung (max. 300 KB, eingebundene Bibliotheken müssen vorhanden sein, kein import/surface, mindestens ein Regler) |
| `generator_delete` | POST | `{ id }` – nur eigene Teile; eine eigene Fassung eines mitgelieferten Teils macht das Original wieder sichtbar |
| `generator_lib&name=<x.scad>` | GET | Quelltext einer Bibliothek → `{ scad }`. `generator` liefert außerdem `libs: [{ name, size, teile }]` und je Teil `libs` (gebraucht, auch verschachtelt) und `fehlt` |
| `generator_lib_upload` | POST | `{ name, scad }` – Bibliothek speichern (einfacher Dateiname, max. 300 KB). Teile binden sie mit `use <name>` / `include <name>` ein |
| `generator_lib_delete` | POST | `{ name }` – nur, wenn kein Teil sie braucht |
| `werkstatt` | POST | Schnappschuss für Werkstatt live `{ hinweis, drucker: [{ name, farbe, status, was, material, fortschritt, fertig_um }] }` |

Die Liste der Einstellungs-Schlüssel steht in der [englischen Fassung](portal-api.md#settings-materials-maintenance). Ab Portal 1.6 liefert `config` zusätzlich `legal: { agb_vorlage, widerruf_vorlage, fehlt, aktiv, seiten }` – die aus den aktuellen Angaben erzeugten Vorlagen der AGB und der Widerrufsbelehrung, fehlende Pflichtangaben und die Adressen der Seiten. Die Wartungsziele legt das Portal fest – PrintDock zeigt an, was `wartung` liefert, mit Name, Domain und Farbe.

## Shop (ab Portal 1.7)

| Route | Methode | Zweck |
|---|---|---|
| `shop` | GET | `{ items: [{ id, slug, nr, name, category, short, description, specs, price, weight_g, max_qty, visible, show_soldout, generator_id, images, image_urls, sold30, url, variants: [{ id, name, color, stock, min_stock, file, watchers }] }], settings, paypal_ready, unseen, counts, categories, page, legal }` |
| `shop_item` | POST | Artikel anlegen (`id` fehlt/0) oder ändern; `variants` ohne `id` sind neu, fehlende werden gelöscht. `stock` nur bei neuen Varianten mitschicken – sonst `shop_stock` |
| `shop_item_delete` | POST | `{ id }` |
| `shop_stock` | POST | `{ variant_id, delta }` oder `{ variant_id, set }` → `{ stock }`. Geht eine Variante von 0 auf mehr, bekommen wartende Interessenten („Benachrichtigen“) eine Mail |
| `shop_image` | POST | Bild als Rohdaten (JPG, PNG, WebP, max. 15 MB) → `{ name, url }`; `name` in `images` des Artikels eintragen |
| `shop_orders[&status=offen,bezahlt]` | GET | Bestellungen → `{ orders: [{ id, number, status, created_at, paid_at, reserved_until, customer, delivery, ship_name, ship_price, subtotal, total, weight_g, pay_method, tracking, note, unseen, status_url, items, log }], unseen }` |
| `shop_order&id=<id>` | GET | eine Bestellung |
| `shop_order_status` | POST | `{ id, status: bezahlt|versendet|abgeholt|storniert, tracking?, notify? }` – storniert bringt die Ware zurück ins Lager |
| `shop_seen` | POST | `{ id }` oder `{ all: true }` |
| `shop_paypal_test` | POST | Zugangsdaten bei PayPal prüfen |

Status einer Bestellung: `offen` (wartet auf Zahlung, Ware reserviert bis `reserved_until`) → `bezahlt` → `versendet` bzw. `abgeholt`; außerdem `storniert` und `abgelaufen` (nicht rechtzeitig bezahlt, Ware zurück im Lager). Die Shop-Einstellungen (`shop_on`, `shop_versand`, `shop_pack_g`, `shop_free_from`, `shop_abholung`, `shop_paypal`, `shop_ueberweisung`, `shop_bank`, `shop_transfer_days`, `shop_reserve_min`, `paypal_client`, `paypal_secret`, `paypal_mode`) gehen über `config`; `paypal_secret` wird nie ausgegeben (`paypal_secret_set` zeigt, ob eins gespeichert ist), leer lässt es unverändert. `ping` meldet `features: [..., "shop"]` und `shop_unseen`.

### Artikel aus PrintDock (ab Portal 1.8)

Ab 1.8 pflegt PrintDock die Shop-Artikel (*Geschäft → Artikel*) und überträgt sie ins Portal; der Bestand kommt aus dem Lager in PrintDock. `ping` meldet dafür `features: [..., "pd_articles"]`.

| Route | Methode | Zweck |
|---|---|---|
| `shop_item` | POST | zusätzlich `pd_id` (Artikel) und `variants[].pd_id` (`<Artikel>/<Variante>`): ohne `id` wird über `pd_id` gefunden – anlegen oder ändern |
| `shop_item_delete` | POST | auch `{ pd_id }` |
| `shop_stock_pd` | POST | `{ stock: { "<Artikel>/<Variante>": n, … } }` → `{ stock }` – setzt den Bestand mehrerer Varianten |
| `shop_orders` | GET | Positionen tragen `pd_id` der Variante |

## Statusseiten für Kunden

Liefert das Portal auch die Statusseiten der Kunden, bietet es unter derselben Adresse und mit demselben Schlüssel die Schnittstelle des Status-Servers aus [`relay/`](../relay/README.de.md).

## Sicherheit

Der API-Schlüssel kann alles, was der Admin des Portals kann – außer Passwort und Schlüssel selbst zu ändern. Er gehört nur in PrintDock; wird er bekannt, im Portal einen neuen erzeugen und in PrintDock eintragen.
