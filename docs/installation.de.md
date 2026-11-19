# Installation

*[English](installation.md) · Deutsch*

PrintDock läuft überall, wo Node.js 18+ oder Docker läuft. Daten liegen als JSON-Dateien in einem Ordner – keine Datenbank. Beim ersten Öffnen führt ein **Einrichtungsassistent** durch Sprache, Aussehen, Funktionen und Zugang.

> PrintDock ist in der **öffentlichen Beta** – Sicherungen machen, Probleme bitte über [GitHub-Issues](https://github.com/Codegulasch/printdock/issues/new/choose) melden.

| Plattform | Empfohlener Weg |
|---|---|
| Synology, QNAP, Unraid, TrueNAS, Server | [Docker](#docker-nas-server) |
| Raspberry Pi 3/4/5 | [Docker](#docker-nas-server) oder [Installationsskript](#raspberry-pi-ohne-docker) |
| Home Assistant OS / Supervised | [Add-on](#home-assistant-add-on) |
| Windows, macOS, Linux-PC | [PrintDock Desktop](#printdock-desktop-windows-macos-linux) (Programm mit Installer) oder [Node.js](#nodejs-windows-macos-linux) |

Fertige Images: `ghcr.io/codegulasch/printdock` für **amd64**, **arm64** und **armv7**.

Danach geht es weiter mit den [ersten Schritten](getting-started.de.md).

## Docker (NAS, Server)

```bash
mkdir printdock && cd printdock
curl -O https://raw.githubusercontent.com/Codegulasch/printdock/main/docker-compose.yml
docker compose up -d
```

Dann `http://<ip>:3080` öffnen. Daten liegen in `./data`.

Wichtig ist `network_mode: host` (steht schon in der Datei): PrintDock muss die Drucker im Heimnetz direkt erreichen (Bambu-MQTT, Kamera-Streams).

**Synology (Container Manager):** Ordner `docker/printdock` anlegen → *Container Manager → Projekt → Erstellen* → Pfad wählen, Inhalt der `docker-compose.yml` einfügen → *Fertig*.
**QNAP (Container Station):** *Anwendungen → Erstellen* → YAML einfügen.
**Unraid:** Plugin *Compose Manager* → neuen Stack anlegen → YAML einfügen. Alternativ *Docker → Add Container*: Repository `ghcr.io/codegulasch/printdock:latest`, Network Type `host`, Pfad `/data` → `/mnt/user/appdata/printdock`.
**TrueNAS SCALE:** *Apps → Discover → Custom App* → Image `ghcr.io/codegulasch/printdock`, Host-Netzwerk an, Speicher `/data`.

Aktualisieren: `docker compose pull && docker compose up -d`.

Ohne `docker compose`:
```bash
docker run -d --name printdock --restart unless-stopped --network host \
  -e TZ=Europe/Berlin -v "$PWD/data:/data" ghcr.io/codegulasch/printdock:latest
```

## Raspberry Pi ohne Docker

Für Raspberry Pi OS (Bookworm, 32 oder 64 Bit), Debian und Ubuntu:

```bash
curl -fsSL https://raw.githubusercontent.com/Codegulasch/printdock/main/scripts/install.sh | sudo bash
```

Das Skript installiert Node.js und ffmpeg, legt PrintDock nach `/opt/printdock`, die Daten nach `/var/lib/printdock` und richtet den Dienst `printdock` ein (startet mit dem Pi). Zum Aktualisieren denselben Befehl noch einmal ausführen.

```bash
systemctl status printdock     # läuft er?
journalctl -u printdock -f     # Protokoll
```

Ein Pi 3 reicht für mehrere Drucker. Für RTSP-Kameras (Bambu X1/H2D/X2D) ist ein Pi 4 oder 5 angenehmer, weil ffmpeg das Bild umrechnet.

## Home Assistant Add-on

1. *Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories* → `https://github.com/Codegulasch/printdock` hinzufügen.
2. **PrintDock** installieren, starten, *In Seitenleiste anzeigen* einschalten.

Home Assistant und der Mosquitto-Broker werden automatisch verbunden. Läuft auf amd64, aarch64 (Pi 4/5, Green, Yellow) und armv7.

## PrintDock Desktop (Windows, macOS, Linux)

PrintDock als normales Programm – ohne Node.js, ohne Kommandozeile. Download unter [Releases](https://github.com/Codegulasch/printdock/releases/latest):

| System | Datei |
|---|---|
| Windows 10/11 | `PrintDock-Setup-<version>-windows-x64.exe` |
| macOS mit Apple-Chip (M1 …) | `PrintDock-<version>-mac-arm64.dmg` |
| macOS mit Intel-Chip | `PrintDock-<version>-mac-x64.dmg` |
| Linux | `PrintDock-<version>-linux-x86_64.AppImage` |

Beim ersten Start fragt PrintDock Desktop, wie es laufen soll:

- **Auf diesem Rechner** – PrintDock läuft im Programm selbst. Gut ohne Home Assistant oder NAS. Überwacht die Drucker aber nur, solange der Rechner an ist; für Dauerbetrieb sind Add-on, Docker oder Pi besser. Slicer, Handy und Station erreichen es unter `http://<ip-des-rechners>:3080`. Daten liegen im Benutzerordner (Windows `%APPDATA%\PrintDock\data`, macOS `~/Library/Application Support/PrintDock/data`), der Eingangsordner für Slicer-Exporte unter *Dokumente/PrintDock*.
- **Mit bestehendem PrintDock verbinden** – das Programm ist das Fenster zu deinem PrintDock in Home Assistant, auf dem NAS oder dem Pi. Beim Add-on die direkte Adresse mit Port 3080 eintragen (z. B. `http://homeassistant.local:3080`).

Dazu lässt sich der **Umslice-Helfer** einschalten – das separate Helfer-Programm braucht es dann nicht mehr. Läuft PrintDock im Programm selbst, koppelt er sich automatisch, sonst den Kopplungscode aus *Einstellungen → Umslicen* eintragen.

Fenster schließen lässt PrintDock im Hintergrund weiterlaufen – erreichbar über das Symbol in der Taskleiste (Windows/Linux) bzw. der Menüleiste (macOS). Dort auch: im Browser öffnen, Einstellungen, *Beim Anmelden starten*, Protokolle und Beenden. „Öffnen in OrcaSlicer/Bambu Studio …“ öffnet den Slicer wie im Browser.

**Updates:** PrintDock Desktop sieht alle 6 Stunden auf GitHub nach und meldet eine neue Version. Den neuen Installer einfach drüber installieren – Daten und Einstellungen bleiben erhalten.

**Warnung beim ersten Start:** PrintDock Desktop ist (noch) nicht signiert.

- **Windows** zeigt „Der Computer wurde durch Windows geschützt“ → *Weitere Informationen* → *Trotzdem ausführen*. Beim ersten Start im Modus „Auf diesem Rechner“ fragt die Firewall nach dem Netzwerkzugriff – für private Netzwerke erlauben, sonst erreichen Slicer und Handy PrintDock nicht.
- **macOS** blockt den ersten Start („kann nicht geöffnet werden“) → *Systemeinstellungen → Datenschutz & Sicherheit* → ganz unten bei PrintDock *Trotzdem öffnen*. Meldet macOS, die App sei „beschädigt“, einmal im Terminal `xattr -cr /Applications/PrintDock.app` ausführen.
- **Linux:** die AppImage-Datei ausführbar machen (`chmod +x PrintDock-*.AppImage`) und starten.

## Node.js (Windows, macOS, Linux)

Node.js 18 oder neuer von [nodejs.org](https://nodejs.org), dann:

```bash
git clone https://github.com/Codegulasch/printdock.git
cd printdock
npm install
npm start
```

Für Bambu-Kameras mit RTSP zusätzlich ffmpeg: Windows `winget install ffmpeg`, macOS `brew install ffmpeg`.

**Windows:** statt `npm start` besser `scripts\start-windows.cmd` doppelklicken – dann startet PrintDock nach einem Update aus der Oberfläche oder dem Einspielen einer Sicherung von selbst neu. Fernzugriff: Cloudflare Tunnel lädt PrintDock selbst, für Tailscale die Tailscale-App installieren und anmelden (siehe [Fernzugriff](remote-access.de.md)).

## Updates und Plattform-Check

Was auf welcher Installation geht, zeigt *Einstellungen → System → Plattform-Check*. Updates gibt es unter *Einstellungen → System → Updates* – auch in Docker (ab 0.16). Die neue Version liegt dann im Datenordner; ein neueres Image per `docker compose pull` hat wieder Vorrang.

## Einstellungen über Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `3080` | Port der Weboberfläche |
| `DATA_DIR` | `./data` (Docker: `/data`) | Datenordner |
| `PRINTDOCK_LANG` | `de` | Sprache beim ersten Start (`de`, `en`) |
| `TZ` | – | Zeitzone für Uhrzeiten in Meldungen |
| `FFMPEG_PATH` | `ffmpeg` | Pfad zu ffmpeg |

## Datensicherung

Den Datenordner sichern (`./data`, `/var/lib/printdock` bzw. Add-on-Backup). Er enthält Einstellungen, Drucker, Verlauf, Spulen und hochgeladene Dateien. Eine Sicherung als Datei gibt es auch in PrintDock unter *Einstellungen → System → Datensicherung*.
