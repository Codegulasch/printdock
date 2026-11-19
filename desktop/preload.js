// Brücke für die Einrichtungsseite (pages/setup.html) – nur diese drei Aufrufe.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pd', {
  get: () => ipcRenderer.invoke('setup:get'),
  test: (url) => ipcRenderer.invoke('setup:test', url),
  save: (s) => ipcRenderer.invoke('setup:save', s),
});
