const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('path');
const { startLanSyncServer } = require('./syncServer');
const { getStartPagePath, checkAndDownloadOtaUpdate } = require('./otaUpdater');

let mainWindow = null;
let syncPin = String(Math.floor(100000 + Math.random() * 900000));
let lanServerHandle = null;
let pendingResolvers = new Map();
let reqSeq = 1;

function requestRendererMerge(incomingData) {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return reject(new Error('Laptop app window is not open.'));
    }
    const reqId = reqSeq++;
    const timer = setTimeout(() => {
      pendingResolvers.delete(reqId);
      reject(new Error('Laptop sync timed out.'));
    }, 20000);
    pendingResolvers.set(reqId, { resolve, reject, timer });
    mainWindow.webContents.send('lan-sync-incoming', { reqId, incomingData });
  });
}

ipcMain.on('lan-sync-response', (event, { reqId, ok, data, error }) => {
  const entry = pendingResolvers.get(reqId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pendingResolvers.delete(reqId);
  if (ok) entry.resolve(data);
  else entry.reject(new Error(error || 'Renderer merge failed'));
});

ipcMain.handle('get-lan-sync-info', () => {
  if (!lanServerHandle) return null;
  return lanServerHandle.getInfo();
});

ipcMain.handle('set-lan-sync-pin', (event, newPin) => {
  if (newPin && String(newPin).trim().length >= 4) {
    syncPin = String(newPin).trim();
  }
  return lanServerHandle ? lanServerHandle.getInfo() : null;
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 620,
    title: 'NTA CBT Portal AIR 1',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const bundledIndex = path.join(__dirname, '..', 'www', 'index.html');
  const { filePath, isOta } = getStartPagePath(bundledIndex, app.getPath('userData'));
  let fellBack = false;

  const fallbackToBundled = () => {
    if (isOta && !fellBack && mainWindow && !mainWindow.isDestroyed()) {
      fellBack = true;
      mainWindow.loadFile(bundledIndex).catch(() => {});
    }
  };

  if (isOta) {
    const onFailLoad = (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (isMainFrame) {
        mainWindow.webContents.removeListener('did-fail-load', onFailLoad);
        fallbackToBundled();
      }
    };
    mainWindow.webContents.on('did-fail-load', onFailLoad);
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.removeListener('did-fail-load', onFailLoad);
    });
  }

  mainWindow.loadFile(filePath).catch(fallbackToBundled);

  // Raise Electron native visual zoom cap so Ctrl+/pinch zoom can enlarge content comfortably.
  // In-portal keyboard zoom (Ctrl + + / = / NumpadAdd / - / 0) is handled cleanly in the renderer
  // with zero double-zoom conflicts.
  mainWindow.webContents.on('did-finish-load', () => {
    try {
      mainWindow.webContents.setVisualZoomLevelLimits(1, 5);
    } catch (e) {}
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
}

app.whenReady().then(() => {
  lanServerHandle = startLanSyncServer(() => syncPin, requestRendererMerge);
  createWindow();

  // Check for OTA web-bundle updates in the background for the next launch.
  setTimeout(() => {
    checkAndDownloadOtaUpdate(app.getPath('userData')).catch(() => {});
  }, 2500);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (lanServerHandle && lanServerHandle.server) {
    try { lanServerHandle.server.close(); } catch (e) {}
  }
  if (process.platform !== 'darwin') app.quit();
});
