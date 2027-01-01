const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  platform: process.platform,
  isElectron: true,
  getLanSyncInfo: () => ipcRenderer.invoke('get-lan-sync-info'),
  setLanSyncPin: (pin) => ipcRenderer.invoke('set-lan-sync-pin', pin),
  onLanSyncIncoming: (cb) => {
    ipcRenderer.on('lan-sync-incoming', (event, payload) => cb(payload));
  },
  sendLanSyncResponse: (payload) => {
    ipcRenderer.send('lan-sync-response', payload);
  },
  getZoomFactor: () => {
    try { return webFrame.getZoomFactor(); } catch (e) { return 1.0; }
  },
  setZoomFactor: (factor) => {
    try {
      const clamped = Math.min(3.5, Math.max(0.5, Number(factor) || 1.0));
      webFrame.setZoomFactor(clamped);
      return clamped;
    } catch (e) {
      return 1.0;
    }
  }
});
