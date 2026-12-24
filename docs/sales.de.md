# Verkauf (Etsy und weitere Kanäle)

Der Bereich **Verkauf** holt Bestellungen aus deinen Verkaufskanälen in einen Eingang und macht daraus PrintDock-Aufträge:

**Bestellung kommt rein → Artikel ist zugeordnet → Auftrag wird angelegt (auf Wunsch gleich eingeplant) → gedruckt → Versenden mit Sendungsnummer → zurück an den Kanal**

Einschalten unter *Einstellungen → Allgemein → Funktionen → Verkauf*. Dazu gehören Rechnungen, Kunden, Lager, Regeln und DHL-Etiketten. Jeder Kanal lässt sich danach unter *Einstellungen → Verkauf → Kanäle* einzeln an- und ausschalten. Den Anfang macht Etsy; eBay, Shopify und WooCommerce folgen.

## Etsy verbinden

Du brauchst eine eigene, kostenlose Etsy-App – nur für deinen Shop.

1. Auf [etsy.com/developers](https://www.etsy.com/developers/your-apps) mit deinem Shop-Konto anmelden → *Create a New App*. Name z. B. „PrintDock“, als Zweck „nur für meinen eigenen Shop“.
2. Unter *Your Apps* den **Keystring** und das **Shared Secret** kopieren und in PrintDock unter *Einstellungen → Verkauf → Kanäle → Etsy* eintragen.
3. Die **Rücksprung-Adresse** (steht in PrintDock unter dem Feld) bei Etsy als *Callback URL* hinterlegen – Zeichen für Zeichen gleich.
4. *Speichern*, dann *Mit Etsy verbinden* und bei Etsy *Allow Access* klicken.

PrintDock meldet sich mit OAuth 2.0 + PKCE an; dein Etsy-Passwort sieht PrintDock nie. Das Zugriffstoken gilt eine Stunde, das Refresh-Token 90 Tage – PrintDock erneuert beides bei jedem Abruf selbst. Ist PrintDock länger als 90 Tage aus, einfach neu verbinden.

**Kommt der Browser nach der Freigabe nicht zu PrintDock zurück** (z. B. weil Etsy die Adresse nicht annimmt oder PrintDock nur im Heimnetz erreichbar ist): Die Adresszeile enthält trotzdem einen langen Link mit `code=…&state=…`. Den komplett kopieren und in PrintDock über *Adresse einfügen …* verbinden. Als Rücksprung-Adresse kannst du dann auch eine beliebige feste Adresse eintragen, z. B. deine Cloudflare-Adresse.

> Hinweis Home-Assistant-Add-on: Über die Home-Assistant-Oberfläche (Ingress) ändert sich die Adresse ständig. Trag als Rücksprung-Adresse eine feste Adresse ein (direkter Port oder Fernzugriff) oder nutze *Adresse einfügen …*.

## Artikel

Unter *Geschäft → Artikel* steht alles, was du verkaufst – **eine Liste für alle Kanäle**. Ein Artikel hat Name, Preis, Gewicht, Versandkarton, Bilder und Texte und eine oder mehrere **Varianten** (z. B. Farben). Je Variante legst du fest, **was gedruckt wird**:

- ein **Teil**, eine **Datei** oder ein **personalisiertes Modell**
- **Stück je Artikel**: z. B. ein 4er-Set Untersetzer = 4 Stück
- **Je Platte**: so viele Stück passen in einen Druck
- **Sets** mit verschiedenen Teilen: *Weiteres Teil (Set)*

Das **Lager** zählt fertige Stück je Variante. *Nachdrucken* legt einen Lager-Auftrag mit allen Teilen der Variante an; jedes fertige Stück zählt den Bestand hoch.

**Im Portal-Shop anbieten** (ab Druckportal 1.8): Schalter im Artikel. PrintDock überträgt Texte, Bilder, Varianten und Bestand ins Portal und hält sie aktuell. Beim ersten Verbinden mit einem Portal 1.8 übernimmt PrintDock die vorhandenen Shop-Artikel einmal – danach pflegst du sie nur noch hier.

**Etsy-Angebote verknüpfen:** Angebote tauchen mit der ersten Bestellung unter *Noch nicht verknüpft* auf. *Verknüpfen* verbindet sie mit einer Artikel-Variante, *Neuer Artikel daraus* legt den Artikel gleich an. Etsy-Angebote werden über die **SKU** erkannt, ohne SKU über Angebot + Variante. Tipp: Gib jeder Variante bei Etsy eine SKU – dann bleibt die Verknüpfung auch bei geänderten Angeboten stabil. Auf Wunsch meldet PrintDock den Lagerbestand an Etsy.

Ältere Zuordnungen (Etsy-Angebot → Teil) wurden beim Update auf 0.32 automatisch zu Artikeln; der Lagerbestand eines Teils, das nur zu einem Angebot gehörte, gehört jetzt der Variante.

Sobald alle Artikel einer offenen Bestellung verknüpft sind, legt PrintDock den Auftrag selbst an (abschaltbar je Kanal). Personalisierung, Nachricht des Käufers und Geschenkhinweis stehen in den Notizen des Auftrags, *Versand bis* wird zum Termin.

## Kanäle des Druckportals

Hängt ein Druckportal an PrintDock (*Webseiten → Verbindung*), laufen zwei weitere Kanäle ohne eigene Zugangsdaten:

- **Portal-Shop** (ab Portal 1.8): bezahlte Shop-Bestellungen. Liegt die Variante im Lager, wird gleich daraus versendet und abgebucht – sonst wird ein Auftrag angelegt. Abholungen werden im Portal als „abgeholt“ gemeldet.
- **Druckportal** (Auftragsdruck): Aufträge, sobald der Kunde das Angebot angenommen hat. *Auftrag anlegen* übernimmt die hochgeladenen Dateien. Betrag = Angebotspreis + Versand.

Beide bekommen wie Etsy-Bestellungen Rechnung, Lieferschein, Kundenkarte und Versand mit Sendungsnummer (die Sendungsnummer geht ans Portal, der Kunde bekommt die Mail vom Portal). Auftragsdruck-Anfragen haben keine Lieferadresse – für ein DHL-Etikett trägst du sie einmal in der Kundenkarte ein, das Etikett nimmt sie von dort.

## Bestellungen

| Status | Bedeutung |
|---|---|
| Neu | Alles zugeordnet, aber noch kein Auftrag (automatisch anlegen ist aus) |
| Zuordnen | Mindestens ein Angebot ist noch nicht mit einem Artikel verknüpft (bzw. für die Variante ist nicht festgelegt, was gedruckt wird) |
| In Produktion | Auftrag läuft |
| Versandbereit | Auftrag fertig gedruckt – oder *Aus dem Lager* gewählt |
| Versendet | Versendet (in PrintDock oder direkt bei Etsy) |
| Storniert | Bei Etsy storniert |

*Versenden* fragt nach Versanddienstleister und Sendungsnummer und meldet beides an Etsy – der Käufer bekommt dann die Versandmail von Etsy. Ohne Haken bei *An Etsy melden* wird die Bestellung nur in PrintDock abgehakt. Nach dem Versand wird der fertige Auftrag archiviert.

Bestellungen, die du direkt bei Etsy versendest oder die dort storniert werden, gleicht PrintDock beim nächsten Abruf ab.

## Rechnungen (GoBD)

Unter *Geschäft → Rechnungen*. Vorher einmal *Einstellungen → Verkauf → Firma & Belege* ausfüllen (Name, Anschrift, Steuernummer oder USt-IdNr., auf Wunsch Bank). Kleinunternehmer nach § 19 UStG einfach anhaken.

- **Entwurf → Festschreiben:** Ein Entwurf hat keine Nummer und lässt sich frei ändern oder löschen. *Festschreiben* vergibt die nächste fortlaufende Nummer (Format einstellbar, z. B. `RE-{JJJJ}-{NNNN}`), erzeugt das PDF und trägt den Beleg ins Belegjournal ein.
- **Unveränderbar:** Festgeschriebene Rechnungen lassen sich in PrintDock weder ändern noch löschen. Korrektur nur über **Stornieren** (Stornorechnung mit eigener Nummer und Bezug) und ggf. eine neue Rechnung.
- **Hash-Kette:** Jeder Beleg steht als eigene Zeile in `belege/journal.jsonl`, mit SHA-256 über den Inhalt, den vorherigen Beleg und die PDF-/XML-Datei. *Prüfen* zeigt geänderte Belege, geänderte oder fehlende Dateien und Nummernlücken.
- **E-Rechnung:** Jedes PDF ist ein PDF/A-3 mit eingebetteter E-Rechnung (Factur-X/ZUGFeRD, Profil EN 16931). Für Firmenkunden (Firma oder USt-IdNr. eingetragen) oder auf Wunsch für alle gibt es zusätzlich eine XRechnung-Datei – dafür müssen bei dir und beim Kunden E-Mail-Adressen eingetragen sein.
- **Automatik:** Rechnungen von Hand, als Entwurf bei Eingang der Bestellung oder **beim Versenden automatisch festschreiben**. Weicht der Bestellbetrag von den Positionen ab (z. B. vom Marktplatz eingezogene Steuer), bleibt es beim Entwurf mit Hinweis.
- **Export für den Steuerberater:** Belegpaket (ZIP mit allen PDFs, XML, Rechnungsausgangsbuch, Journal, Prüfprotokoll, DATEV), DATEV-Buchungsstapel (EXTF 700, SKR 03/04, Konten einstellbar), Rechnungsausgangsbuch als CSV und eine Vorlage für die **Verfahrensdokumentation**.

> PrintDock schafft die technischen Voraussetzungen (Unveränderbarkeit, Nachvollziehbarkeit, Aufbewahrung), die Verantwortung für die GoBD liegt aber beim Unternehmer. Lass Einstellungen, Konten und die Verfahrensdokumentation einmal von deinem Steuerberater prüfen. Sonderfälle wie OSS, Reverse Charge oder vom Marktplatz abgeführte Umsatzsteuer deckt PrintDock nicht automatisch ab.

## Lieferschein und Kunden

- *Lieferschein* in jeder Bestellung: PDF mit eigener Nummer (`LS-{JJJJ}-{NNNN}`), Artikeln, Personalisierung und Abhak-Kästchen.
- *Geschäft → Kunden*: entstehen automatisch aus Bestellungen (gleiche E-Mail bzw. Name + PLZ) mit Kundennummer, Bestellungen, Umsatz und Rechnungen. Firma und USt-IdNr. ergänzen – sie landen auf der nächsten Rechnung.

## Lager und Bestand bei Etsy

- *Geschäft → Lager*: fertige Teile auf Vorrat mit Mindestbestand. *Aus dem Lager* bei einer Bestellung bucht die Teile ab (*Doch drucken* bucht zurück), *Nachdrucken* legt einen Lager-Auftrag an und schreibt jedes fertig gedruckte Stück gut.
- **Bestand an Etsy melden** (je Artikel in der Zuordnung): *Lagerbestand melden* (so viele Sets, wie aus dem Lager gebildet werden können) oder *Auf Bestellung drucken* (immer eine feste Menge). PrintDock holt dafür das Inventar des Angebots, ändert nur die Menge der passenden Variante und schreibt es zurück. Braucht die Etsy-Berechtigung für Angebote – Verbindungen von vor 0.27 einmal *Neu verbinden*.

## Regeln

*Einstellungen → Verkauf → Regeln* greifen bei jeder neuen Bestellung von oben nach unten. Bedingungen: Kanal, Artikel/SKU enthält, Land (z. B. `DE` oder `!DE`), Betrag von/bis, Nachricht oder Personalisierung, Geschenk. Aktionen: Markierung, anhalten (kein Auftrag bis *Weiter*), aus dem Lager wenn vorrätig, Priorität des Auftrags, gleich einplanen ja/nein.

## DHL-Versandetiketten

Unter *Einstellungen → Verkauf → Firma & Belege → DHL*. Du brauchst einen API-Key aus dem [DHL Developer Portal](https://developer.dhl.com) (App mit der „Parcel DE Shipping“-API) und für echte Etiketten deinen Zugang zum DHL-Geschäftskundenportal (Benutzer, Passwort, 10-stellige EKP, Teilnahme meist `01`).

- **Sandbox** zum Ausprobieren: nur API-Key nötig, PrintDock nutzt die Test-Zugangsdaten von DHL. Etiketten aus der Sandbox sind ungültig.
- In der Bestellung *DHL-Etikett*: Gewicht wählen, PrintDock erstellt das Etikett (national DHL Paket oder Kleinpaket, EU-Länder DHL Paket International) und öffnet das PDF. Die Sendungsnummer wird beim Versenden übernommen. Nicht übergebene Etiketten lassen sich stornieren.
- Länder außerhalb der EU brauchen Zollangaben – dafür bitte das DHL-Portal nutzen.

## Versandkartons (Laser)

Unter *Geschäft → Versandkartons*. Kartons aus Wellpappe mit dem Laser schneiden – gedacht für den Snapmaker Ray (600 × 400 mm) mit LightBurn, funktioniert aber mit jedem Laser, der SVG oder DXF liest.

- **Karton anlegen:** Bauart wählen – *Versandkarton mit Deckel (FEFCO 0427)*, ohne Kleber, oder *Faltkarton (FEFCO 0201)* mit Klebelasche –, Innenmaß und Material eingeben. Die Vorschau zeigt den Zuschnitt sofort, dazu Außenmaß, Größe des Zuschnitts, ob er auf den Laser passt, Gewicht des Kartons und das passende Versandformat.
- **LightBurn-Projekt (.lbrn2):** Die Ebenen sind schon fertig: C00 schwarz = Gravur (Füllung), C01 blau = Rillen, C02 rot = Schneiden – mit den Laserwerten aus dem Material und in der richtigen Reihenfolge (erst gravieren, dann rillen, zuletzt schneiden). Außerdem gibt es SVG und DXF mit denselben Farben.
- **Material:** Dicke, Grammatur (fürs Gewicht), Schnittbreite (wird ausgeglichen) und Rillen – *Perforation* (Schnitt, Steg, Schnitt) für dicke Wellpappe oder *angeritzt* (durchgehende Linie mit wenig Leistung). Die mitgelieferten Werte sind Startwerte für einen 20-W-Diodenlaser – bitte einmal mit einem Materialtest an deine Pappe anpassen.
- **Bogen:** *Bogen (n)* legt so viele gleiche Kartons wie möglich auf einen Pappbogen (Größe unter *Laser und Versand*).
- **Versandformat:** PrintDock prüft Außenmaß und Gewicht gegen deine Formate (voreingestellt DHL Kleinpaket 35,3 × 25 × 8 cm bis 1 kg und DHL Paket) und schlägt bei einem knapp zu hohen Karton die Innenhöhe vor, mit der er noch als Kleinpaket durchgeht. Die Grenzen sind einstellbar.
- **Verbindung zum Verkauf:** Im Artikel (*Geschäft → Artikel*) bekommt jeder Artikel seinen Karton und optional ein Gewicht (sonst rechnet PrintDock mit dem Filamentgewicht aus der Druckdatei). In der Bestellung steht dann der Karton (änderbar), das Versandgewicht (Ware + Karton + Polster) und die Gravur. Das DHL-Etikett übernimmt Gewicht und – falls passend – das Kleinpaket.
- **Persönliche Gravur:** Vorlage z. B. `Danke, {vorname}!` (weitere Platzhalter: `{name}`, `{nummer}`, `{shop}`, `{datum}`, `|` für eine neue Zeile). Der Text kommt auf den Deckel oder die Vorderseite und lässt sich je Bestellung ändern.
- **Kartons für Bestellungen lasern:** Bestellungen auswählen, PrintDock verteilt deren Kartons auf Bögen – jeder mit seiner eigenen Gravur – und merkt sich, welche schon gelasert sind.

Hinweis: Die Zuschnitte sind parametrisch berechnet und noch nicht an jeder Pappsorte erprobt. Lasere vor der ersten Serie einen Probekarton. Prüfe beim Öffnen der .lbrn2-Datei kurz, dass die Gravur nicht gespiegelt ist; falls doch, nimm die SVG-Datei.

## Noch nicht drin

- weitere Kanäle (eBay, Shopify, WooCommerce) – kommen als eigene Module
- Rechnungen per E-Mail verschicken
- Versandetiketten anderer Dienstleister (DPD, GLS, Hermes)
