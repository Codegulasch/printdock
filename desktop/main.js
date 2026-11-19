// PrintDock Desktop – PrintDock als Programm für Windows, macOS und Linux.
//
// Zwei Betriebsarten:
//   server  – PrintDock läuft auf diesem Rechner (eigener Prozess), das Fenster zeigt es an.
//   connect – das Fenster zeigt ein bestehendes PrintDock (Home Assistant, NAS, Pi).
// Dazu optional der Umslice-Helfer (helper/printdock-slicer.js) als Hintergrundprozess.
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, utilityProcess, nativeImage, Notification } = require('electron');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const REPO = 'Codegulasch/printdock';
const DEFAULT_PORT = 3080;

// ------------------------------------------------------------------ Texte

const LANG = /^de/i.test(app.getLocale?.() || Intl.DateTimeFormat().resolvedOptions().locale || '') ? 'de' : 'en';
const T = {
  open: ['PrintDock öffnen', 'Open PrintDock'],
  browser: ['Im Browser öffnen', 'Open in browser'],
  settings: ['Einstellungen …', 'Settings …'],
  autostart: ['Beim Anmelden starten', 'Start at login'],
  logs: ['Protokolle öffnen', 'Open logs'],
  quit: ['PrintDock beenden', 'Quit PrintDock'],
  reload: ['Neu laden', 'Reload'],
  srvRun: ['Server läuft · Port {p}', 'Server running · port {p}'],
  srvStart: ['Server startet …', 'Server starting …'],
  srvDown: ['Server gestoppt', 'Server stopped'],
  connTo: ['Verbunden mit {u}', 'Connected to {u}'],
  helperOff: ['Umslice-Helfer: aus', 'Reslice helper: off'],
  helperOk: ['Umslice-Helfer: verbunden', 'Reslice helper: connected'],
  helperWait: ['Umslice-Helfer: startet …', 'Reslice helper: starting …'],
  helperNoOrca: ['Umslice-Helfer: OrcaSlicer nicht gefunden', 'Reslice helper: OrcaSlicer not found'],
  helperBadCode: ['Umslice-Helfer: Kopplungscode passt nicht', 'Reslice helper: pairing code does not match'],
  helperLost: ['Umslice-Helfer: keine Verbindung', 'Reslice helper: no connection'],
  update: ['Update {v} herunterladen', 'Download update {v}'],
  updateTitle: ['PrintDock {v} ist da', 'PrintDock {v} is available'],
  updateBody: ['Klicken, um das neue Installationsprogramm herunterzuladen.', 'Click to download the new installer.'],
  bgTitle: ['PrintDock läuft weiter', 'PrintDock keeps running'],
  bgBody: ['PrintDock überwacht deine Drucker im Hintergrund weiter. Beenden über das Symbol in der Taskleiste.', 'PrintDock keeps monitoring your printers in the background. Quit via the tray icon.'],
  starting: ['PrintDock startet …', 'PrintDock is starting …'],
  connecting: ['Verbinde mit {u} …', 'Connecting to {u} …'],
  offline: ['{u} ist nicht erreichbar. Neuer Versuch in wenigen Sekunden …', '{u} cannot be reached. Retrying in a few seconds …'],
  crashed: ['Der PrintDock-Server ist mehrfach abgestürzt. Details stehen im Protokoll.', 'The PrintDock server crashed repeatedly. See the log for details.'],
  portBusy: ['Port {p} ist belegt – PrintDock nutzt stattdessen Port {q}.', 'Port {p} is in use – PrintDock uses port {q} instead.'],
};
const t = (k, v = {}) => String(T[k][LANG === 'de' ? 0 : 1]).replace(/\{(\w+)\}/g, (_, x) => (v[x] ?? ''));

// ------------------------------------------------------------------ Pfade und Einstellungen

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const USER = app.getPath('userData');
const DATA_DIR = path.join(USER, 'data');
const LOG_DIR = path.join(USER, 'logs');
const CFG_FILE = path.join(USER, 'desktop.json');
const APP_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'printdock') : path.join(__dirname, '..');
const ASSETS = path.join(__dirname, 'assets');
fs.mkdirSync(LOG_DIR, { recursive: true });

let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
} catch {
  cfg = {};
}
function saveCfg() {
  fs.mkdirSync(USER, { recursive: true });
  fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 2));
}

function logger(name) {
  const file = path.join(LOG_DIR, `${name}.log`);
  try {
    if (fs.statSync(file).size > 5 * 1024 * 1024) fs.renameSync(file, `${file}.1`);
  } catch {}
  const out = fs.createWriteStream(file, { flags: 'a' });
  return (line) => out.write(`${new Date().toISOString()} ${String(line).replace(/\s+$/, '')}\n`);
}
const logApp = logger('desktop');
logApp(`PrintDock Desktop ${app.getVersion()} · ${process.platform} ${process.arch} · ${APP_ROOT}`);

// ------------------------------------------------------------------ Zustand

let win = null;
let setupWin = null;
let tray = null;
let quitting = false;
let server = null; // { proc, port, ready }
let serverState = 'down';
let crashes = [];
let helper = null;
let helperState = 'off';
let helperRetry = null;
let latest = null; // { version, url }
let reconnectTimer = null;
const startHidden = process.argv.includes('--hidden') || app.getLoginItemSettings?.().wasOpenedAtLogin;

const baseUrl = () => (cfg.mode === 'connect' ? String(cfg.url || '').replace(/\/+$/, '') : server ? `http://127.0.0.1:${server.port}` : null);

// ------------------------------------------------------------------ Server

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port);
  });
}

async function startServer() {
  if (server) return;
  let port = Number(cfg.port) || DEFAULT_PORT;
  if (!(await portFree(port))) {
    let q = port + 1;
    while (q < port + 20 && !(await portFree(q))) q++;
    logApp(t('portBusy', { p: port, q }));
    notify('PrintDock', t('portBusy', { p: port, q }));
    port = q;
    cfg.port = q;
    saveCfg();
  }
  const log = logger('server');
  const inbox = path.join(app.getPath('documents'), 'PrintDock');
  const proc = utilityProcess.fork(path.join(APP_ROOT, 'server.js'), [], {
    cwd: APP_ROOT,
    stdio: 'pipe',
    serviceName: 'PrintDock Server',
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR,
      INBOX_DIR: process.env.INBOX_DIR || inbox,
      PRINTDOCK_RESTART: 'exit',
      PRINTDOCK_DESKTOP: '1',
      PRINTDOCK_DESKTOP_VERSION: app.getVersion(),
    },
  });
  server = { proc, port, ready: false };
  serverState = 'starting';
  updateTray();
  proc.stdout?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(log));
  proc.stderr?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log(`! ${l}`)));
  proc.on('exit', (code) => {
    log(`--- beendet (Code ${code})`);
    const was = server;
    server = null;
    serverState = 'down';
    updateTray();
    if (quitting || cfg.mode !== 'server' || was?.stopping) return;
    // 75 = gewollter Neustart (nach Update/Sicherung), sonst Absturz
    if (code !== 75) {
      crashes = crashes.filter((x) => Date.now() - x < 60000).concat(Date.now());
      if (crashes.length > 4) {
        showStatus(t('crashed'), false);
        return;
      }
    }
    setTimeout(() => startServer().then(() => waitReady().then(loadMain)), code === 75 ? 300 : 3000);
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    const s = server;
    s.stopping = true;
    s.proc.once('exit', () => resolve());
    s.proc.kill();
    setTimeout(resolve, 4000);
  });
}

async function waitReady(maxMs = 90000) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    if (!server) return false;
    try {
      const r = await fetch(`http://127.0.0.1:${server.port}/api/app`, { signal: AbortSignal.timeout(2000) });
      if (r.status < 500) {
        server.ready = true;
        serverState = 'running';
        updateTray();
        return true;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

// ------------------------------------------------------------------ Umslice-Helfer

function helperCode() {
  if (cfg.mode === 'connect') return cfg.helperCode || '';
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'reslice.json'), 'utf8')).token || '';
  } catch {
    return '';
  }
}

async function startHelper() {
  clearTimeout(helperRetry);
  if (helper || quitting || !cfg.helper) {
    if (!cfg.helper) (helperState = 'off'), updateTray();
    return;
  }
  const url = baseUrl();
  let code = helperCode();
  // Im Servermodus legt PrintDock den Kopplungscode beim ersten Start an – kurz darauf warten
  for (let i = 0; !code && cfg.mode === 'server' && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    code = helperCode();
  }
  if (!url || !code) {
    helperState = 'badCode';
    updateTray();
    return;
  }
  const log = logger('helper');
  const proc = utilityProcess.fork(path.join(APP_ROOT, 'helper', 'printdock-slicer.js'), ['--url', url, '--code', code], {
    stdio: 'pipe',
    serviceName: 'PrintDock Slicer-Helfer',
    env: { ...process.env, PRINTDOCK_DESKTOP: '1' },
  });
  helper = proc;
  helperState = 'wait';
  updateTray();
  const onLine = (l) => {
    log(l);
    if (/Verbunden mit|Connected to/.test(l)) helperState = 'ok';
    else if (/OrcaSlicer nicht gefunden|OrcaSlicer not found/.test(l)) helperState = 'noOrca';
    else if (/Kopplungscode passt nicht|pairing code does not match|Falscher Kopplungscode/i.test(l)) helperState = 'badCode';
    else if (/Keine Verbindung|No connection/.test(l)) helperState = 'lost';
    updateTray();
  };
  proc.stdout?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(onLine));
  proc.stderr?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => onLine(`! ${l}`)));
  proc.on('exit', (code) => {
    log(`--- beendet (Code ${code})`);
    if (helper === proc) helper = null;
    if (quitting || !cfg.helper || proc.stopping) return;
    if (helperState === 'ok' || helperState === 'wait') helperState = 'lost';
    updateTray();
    // OrcaSlicer fehlt / Code falsch: seltener erneut versuchen (z. B. nach der Installation von OrcaSlicer)
    helperRetry = setTimeout(startHelper, helperState === 'noOrca' || helperState === 'badCode' ? 5 * 60000 : 15000);
  });
}

function stopHelper() {
  clearTimeout(helperRetry);
  if (!helper) return;
  helper.stopping = true;
  helper.kill();
  helper = null;
}

// ------------------------------------------------------------------ Fenster

function iconPath(name) {
  return path.join(ASSETS, name);
}

function createWindow() {
  const b = cfg.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1360,
    height: b.height || 880,
    x: b.x,
    y: b.y,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: 'PrintDock',
    icon: iconPath('icon.png'),
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
  if (b.maximized) win.maximize();
  const wc = win.webContents;

  // Links: PrintDock selbst im Fenster, alles andere (Webseiten, orcaslicer://, bambustudio:// …) nach außen
  const sameOrigin = (url) => {
    try {
      const base = baseUrl();
      return base && new URL(url).origin === new URL(base).origin;
    } catch {
      return false;
    }
  };
  wc.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: iconPath('icon.png') } };
    if (/^(https?|mailto):/i.test(url) || /^[a-z][\w+.-]*:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || sameOrigin(url)) return;
    e.preventDefault();
    shell.openExternal(url).catch(() => {});
  });
  wc.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3 || url.startsWith('file:')) return; // -3 = abgebrochen
    if (cfg.mode === 'connect') {
      showStatus(t('offline', { u: cfg.url }), true);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(loadMain, 8000);
    }
  });

  const saveBounds = () => {
    if (!win || win.isMinimized()) return;
    cfg.bounds = { ...(win.isMaximized() ? cfg.bounds : win.getBounds()), maximized: win.isMaximized() };
    saveCfg();
  };
  win.on('resized', saveBounds);
  win.on('moved', saveBounds);
  win.on('maximize', saveBounds);
  win.on('unmaximize', saveBounds);
  win.on('close', (e) => {
    if (quitting) return;
    // Fenster schließen = in den Hintergrund (Server und Helfer laufen weiter)
    if (cfg.mode === 'server' || cfg.helper) {
      e.preventDefault();
      win.hide();
      if (!cfg.bgHintShown && process.platform !== 'darwin') {
        notify(t('bgTitle'), t('bgBody'));
        cfg.bgHintShown = true;
        saveCfg();
      }
    }
  });
  win.on('closed', () => (win = null));
  win.once('ready-to-show', () => {
    if (!startHidden) win.show();
  });
}

function showWindow() {
  if (!cfg.mode) return openSetup();
  if (!win) {
    createWindow();
    loadMain();
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function showStatus(msg, spinner) {
  if (!win) return;
  win.loadFile(path.join(__dirname, 'pages', 'status.html'), { query: { msg, spin: spinner ? '1' : '', lang: LANG } }).catch(() => {});
}

async function loadMain() {
  if (!win) return;
  clearTimeout(reconnectTimer);
  if (cfg.mode === 'connect') {
    if (!cfg.url) return openSetup();
    if (!win.webContents.getURL()) showStatus(t('connecting', { u: cfg.url }), true);
    win.loadURL(cfg.url).catch(() => {});
    return;
  }
  if (!server?.ready) {
    showStatus(t('starting'), true);
    if (!server) await startServer();
    if (!(await waitReady())) return;
  }
  win.loadURL(baseUrl()).catch(() => {});
}

// ------------------------------------------------------------------ Einrichtung

function openSetup() {
  if (setupWin) return setupWin.focus();
  setupWin = new BrowserWindow({
    width: 620,
    height: 820,
    resizable: true,
    minimizable: false,
    maximizable: false,
    title: 'PrintDock',
    icon: iconPath('icon.png'),
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    parent: win && win.isVisible() ? win : undefined,
    modal: Boolean(win && win.isVisible()),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  setupWin.loadFile(path.join(__dirname, 'pages', 'setup.html'), { query: { lang: LANG } });
  setupWin.on('closed', () => {
    setupWin = null;
    if (!cfg.mode && !quitting) app.quit();
  });
}

ipcMain.handle('setup:get', () => ({
  mode: cfg.mode || 'server',
  url: cfg.url || '',
  port: cfg.port || DEFAULT_PORT,
  helper: cfg.helper ?? false,
  helperCode: cfg.helperCode || '',
  autostart: Boolean(cfg.autostart),
  firstRun: !cfg.mode,
  version: app.getVersion(),
  platform: process.platform,
  dataDir: DATA_DIR,
}));

ipcMain.handle('setup:test', async (_e, url) => {
  try {
    let u = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
    const r = await fetch(`${u}/api/app`, { signal: AbortSignal.timeout(6000) });
    if (r.status === 401 || r.status === 403) return { ok: true, url: u, login: true };
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.version) return { ok: false, error: `HTTP ${r.status}` };
    return { ok: true, url: u, version: j.version };
  } catch (err) {
    return { ok: false, error: err.cause?.code || err.message };
  }
});

ipcMain.handle('setup:save', async (_e, s) => {
  const before = { ...cfg };
  let url = String(s.url || '').trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
  cfg.mode = s.mode === 'connect' ? 'connect' : 'server';
  cfg.url = url;
  cfg.port = Math.min(65535, Math.max(1024, Number(s.port) || DEFAULT_PORT));
  cfg.helper = Boolean(s.helper);
  cfg.helperCode = String(s.helperCode || '').trim();
  setAutostart(Boolean(s.autostart));
  saveCfg();

  // Betriebsart oder Port geändert: Server passend starten/stoppen
  const serverChanged = before.mode !== cfg.mode || (cfg.mode === 'server' && before.port !== cfg.port);
  if (serverChanged) {
    stopHelper();
    if (cfg.mode !== 'server' || (server && server.port !== cfg.port)) await stopServer();
  }
  if (serverChanged || before.url !== cfg.url || before.helper !== cfg.helper || before.helperCode !== cfg.helperCode) stopHelper();
  setupWin?.close();
  if (!win) createWindow();
  await loadMain();
  if (!startHidden || before.mode) win?.show();
  startHelper();
  updateTray();
  if (!before.mode) startUpdateChecks();
  return true;
});

// ------------------------------------------------------------------ Autostart

function setAutostart(on) {
  cfg.autostart = on;
  if (process.platform === 'linux') {
    const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
    const file = path.join(dir, 'printdock.desktop');
    try {
      if (on) {
        fs.mkdirSync(dir, { recursive: true });
        const exe = process.env.APPIMAGE || process.execPath;
        fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=PrintDock\nExec="${exe}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
      } else fs.rmSync(file, { force: true });
    } catch (err) {
      logApp(`Autostart: ${err.message}`);
    }
    return;
  }
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

// ------------------------------------------------------------------ Updates

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

async function checkUpdate() {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PrintDock-Desktop' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return;
    const j = await r.json();
    const v = String(j.tag_name || '').replace(/^v/, '');
    if (!v || !newer(v, app.getVersion())) return;
    const ext = { win32: '.exe', darwin: '.dmg', linux: '.AppImage' }[process.platform];
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const asset = (j.assets || []).find((a) => a.name.endsWith(ext) && a.name.includes(arch)) || (j.assets || []).find((a) => a.name.endsWith(ext));
    if (!asset) return; // Release ohne Installer (z. B. noch im Bau)
    latest = { version: v, url: j.html_url || `https://github.com/${REPO}/releases/latest` };
    updateTray();
    if (cfg.updateNotified !== v) {
      cfg.updateNotified = v;
      saveCfg();
      notify(t('updateTitle', { v }), t('updateBody'), () => shell.openExternal(latest.url));
    }
  } catch (err) {
    logApp(`Update-Prüfung: ${err.message}`);
  }
}

// ------------------------------------------------------------------ Taskleiste / Menüleiste

function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: iconPath('icon.png') });
  if (onClick) n.on('click', onClick);
  n.show();
}

function helperLabel() {
  return t({ off: 'helperOff', ok: 'helperOk', wait: 'helperWait', noOrca: 'helperNoOrca', badCode: 'helperBadCode', lost: 'helperLost' }[helperState] || 'helperOff');
}

function statusLabel() {
  if (cfg.mode === 'connect') return t('connTo', { u: cfg.url || '–' });
  return serverState === 'running' ? t('srvRun', { p: server?.port }) : serverState === 'starting' ? t('srvStart') : t('srvDown');
}

function menuTemplate() {
  return [
    { label: t('open'), click: showWindow },
    { label: t('browser'), enabled: Boolean(baseUrl()), click: () => shell.openExternal(cfg.mode === 'connect' ? cfg.url : `http://localhost:${server?.port || cfg.port || DEFAULT_PORT}`) },
    { type: 'separator' },
    { label: statusLabel(), enabled: false },
    { label: helperLabel(), enabled: false },
    ...(latest ? [{ type: 'separator' }, { label: t('update', { v: latest.version }), click: () => shell.openExternal(latest.url) }] : []),
    { type: 'separator' },
    { label: t('settings'), click: openSetup },
    { label: t('autostart'), type: 'checkbox', checked: Boolean(cfg.autostart), click: (it) => (setAutostart(it.checked), saveCfg()) },
    { label: t('logs'), click: () => shell.openPath(LOG_DIR) },
    { type: 'separator' },
    { label: t('quit'), click: () => app.quit() },
  ];
}

function updateTray() {
  if (!tray) return;
  tray.setToolTip(`PrintDock · ${statusLabel()}`);
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function createTray() {
  const img = process.platform === 'darwin' ? nativeImage.createFromPath(iconPath('trayTemplate.png')) : nativeImage.createFromPath(iconPath('tray.png'));
  if (process.platform === 'darwin') img.setTemplateImage(true);
  tray = new Tray(img);
  if (process.platform !== 'darwin') tray.on('click', showWindow);
  updateTray();
}

function appMenu() {
  const isMac = process.platform === 'darwin';
  const tpl = [
    ...(isMac
      ? [{ label: 'PrintDock', submenu: [{ role: 'about' }, { type: 'separator' }, { label: t('settings'), accelerator: 'Cmd+,', click: openSetup }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit', label: t('quit') }] }]
      : [{ label: 'PrintDock', submenu: [{ label: t('settings'), click: openSetup }, { label: t('browser'), click: () => baseUrl() && shell.openExternal(baseUrl().replace('127.0.0.1', 'localhost')) }, { type: 'separator' }, { label: t('quit'), click: () => app.quit() }] }]),
    { role: 'editMenu' },
    { role: 'viewMenu', submenu: [{ role: 'reload', label: t('reload') }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

// ------------------------------------------------------------------ Start

app.on('second-instance', showWindow);
app.on('activate', showWindow); // macOS: Klick aufs Dock-Symbol
app.on('window-all-closed', () => {
  // Läuft weder Server noch Helfer, darf PrintDock mit dem letzten Fenster enden (außer macOS)
  if (process.platform !== 'darwin' && cfg.mode !== 'server' && !cfg.helper && !setupWin) app.quit();
});
app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', (e) => {
  if (!server && !helper) return;
  e.preventDefault();
  stopHelper();
  stopServer().then(() => app.exit(0));
});

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('de.codegulasch.printdock');
  appMenu();
  createTray();
  if (!cfg.mode) return openSetup();
  createWindow();
  await loadMain();
  startHelper();
  startUpdateChecks();
});

function startUpdateChecks() {
  setTimeout(checkUpdate, 30000);
  setInterval(checkUpdate, 6 * 3600 * 1000);
}

process.on('uncaughtException', (err) => logApp(`Fehler: ${err.stack || err.message}`));
