const { contextBridge, ipcRenderer } = require('electron');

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
  }
});
