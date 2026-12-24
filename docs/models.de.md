# Modelle (OpenSCAD)

Parametrische Modelle direkt in PrintDock: Code, Customizer und 3D-Vorschau im Browser, gerechnet mit OpenSCAD 2025 (als WebAssembly, Rechenkern Manifold). Installiert werden muss nichts – auf keinem Rechner.

Einschalten unter *Einstellungen → Allgemein → Funktionen → Modelle (OpenSCAD)* (standardmäßig an).

## Modell anlegen

- **Neues Modell** startet mit einem Beispiel (Schlüsselanhänger mit Namen), oder **.scad hochladen** – vorhandene Dateien laufen unverändert.
- Der **Editor** hat zwei Reiter: *Anpassen* (Formular) und *Code*. Rechts die 3D-Vorschau: ziehen zum Drehen, Mausrad oder zwei Finger zum Zoomen, Doppelklick setzt zurück. Darunter Maße, Volumen (mit Gewicht bei 100 % PLA) und die Meldungen von OpenSCAD; ein Klick auf eine Fehlermeldung springt zur Zeile.
- `Strg+Enter` rendert den geänderten Code, `Strg+S` speichert.

## Customizer als Formular

PrintDock liest die Parameter genau wie der Customizer in OpenSCAD:

```openscad
/* [Anhänger] */            // Abschnitt im Formular
// Text auf dem Anhänger    // Kommentar darüber = Beschriftung
name = "Stefan";
// Schriftgröße (mm)
schriftgroesse = 10; // [5:1:20]          → Schieberegler von 5 bis 20
form = "rund"; // [rund:Abgerundet, eckig:Eckig]   → Auswahlliste
oese = true;                                → Häkchen
/* [Hidden] */              // alles darunter erscheint nicht im Formular
```

Ohne Kommentar macht PrintDock aus dem Variablennamen eine Beschriftung (`oese_d` → „Oese d“) – mit klaren Kommentaren wird das Formular deutlich besser.

**Vorlagen** speichern einen Satz Werte unter einem Namen (z. B. „Lüftergitter 120 mm“).

## Druckdatei

- **STL** lädt das Ergebnis herunter.
- **Druckdatei anlegen** rendert mit den aktuellen Werten, legt die STL in die *Dateien* und ordnet sie einem Teil zu (neu oder vorhanden). Ist *Umslicen* eingeschaltet, kannst du gleich Drucker ankreuzen: der Helfer auf deinem PC slict die STL dann mit OrcaSlicer.

## Bibliotheken und Schriften

*Modelle → Bibliotheken & Schriften* gilt für alle Modelle:

- einzelne `.scad`-Dateien → `use <datei.scad>`
- ein ZIP, z. B. BOSL2 direkt von GitHub: der Ordner `BOSL2-master` wird zu `BOSL2` → `include <BOSL2/std.scad>`
- Schriften (`.ttf`/`.otf`) → `text("Hallo", font="Roboto")`. DejaVu Sans ist immer dabei.

## Personalisierte Teile im Verkauf

Bei einer Artikel-Variante (*Geschäft → Artikel → Was gedruckt wird*) kann statt eines Teils ein **Modell** gewählt werden. Dann legst du fest, welche Vorlage gilt und welcher Parameter woher seinen Wert bekommt: Personalisierung des Käufers, Variante (passt auch zu Auswahllisten, z. B. „Farbe: Blau“ → `blau`), Vorname, Name oder Bestellnummer.

Bei jeder Bestellung rendert PrintDock das Modell mit diesen Werten, legt ein eigenes Teil an (z. B. „Anhänger: Emil“) und erst dann den Auftrag. Gleiche Werte nutzen dasselbe Teil. Mit eingeschaltetem *Umslicen* wird das neue Teil automatisch für alle Drucker mit gelerntem Profil geslict.

## Wo gerechnet wird

Gerechnet wird **im Browser des Geräts, an dem du sitzt** – am Mac auf dem Mac, am Laptop auf dem Laptop. PrintDock lädt OpenSCAD beim ersten Öffnen des Editors einmal (rund 11 MB, danach aus dem Cache) und rechnet im Hintergrund, die Oberfläche bleibt bedienbar. Die Vorschau zeichnet die Grafikkarte (WebGL), so drehen auch große Modelle flüssig. Unter der Vorschau steht, wo und wie lange gerechnet wurde.

Kann ein Browser das nicht, rechnet der PrintDock-Server. Personalisierte Teile für Bestellungen rechnet immer der Server.

**Vorschau: schnell** rechnet mit `$preview = true` und begrenzt `$fn`/`$fa`/`$fs`. Die STL und die Druckdatei kommen immer in voller Qualität. Am meisten bringt das, wenn das Modell die Auflösung an `$preview` hängt, z. B.:

```openscad
$fn    = $preview ? 48 : 160;
slices = $preview ? 40 : 200;
linear_extrude(h, twist = 120, slices = slices) …
```

## Einstellungen

- **Rechenkern:** Manifold (schnell, Standard) oder CGAL (wie ältere OpenSCAD-Versionen). Scheitert Manifold, versucht PrintDock automatisch CGAL.
- **Zeitlimit** je Berechnung (Standard 120 s).

## Gut zu wissen

- 3MF-Export von OpenSCAD ist in dieser Ausgabe nicht verfügbar; PrintDock erzeugt STL.
- Sehr große Modelle brauchen auf einem Raspberry Pi spürbar länger als am PC.
- OpenSCAD steht unter der GPL (Version 2 oder neuer) und wird als eigenständiges Programm (npm-Paket `openscad-wasm-prebuilt`) mitinstalliert; Lizenztext im Paket (`COPYING`).
