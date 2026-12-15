// =====================================================================
// MODULE 1: db.js — IndexedDB, Nested Anki Folders, Trash & Safe Merge
// =====================================================================
window.AppDB = (() => {
  const DB_NAME = 'NTA_CBT_AIR1_DB';
  const DB_VERSION = 1;
  const SETTINGS_KEY = 'NTA_CBT_AIR1_SETTINGS';
  let dbPromise = null;

  const DEFAULT_SETTINGS = {
    candidateName: 'CANDIDATE 101',
    paceTargetSec: 60,
    autoEnrollWrongSrs: true,
    autoEnrollSlowSrs: false,
    // Anki-Style Custom SRS Intervals
    srsAgainMins: 10,
    srsHardDays: 3,
    srsGoodDays: 7,
    srsEasyDays: 15,
    srsEaseMult: 2.3,
    srsMaxDays: 60,
    autoBackupDrive: true,
    geminiApiKey: '',
    driveUrl: '',
    driveFolderName: 'NTA_CBT_Tests',
    drivePin: '',
    driveFolderUrl: '',
    lanHostUrl: '',
    lanPin: ''
  };

  function getSettings() {
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}) };
    } catch (e) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(partial) {
    const merged = { ...getSettings(), ...partial };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        ['folders', 'tests', 'attempts', 'srs'].forEach(store => {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function put(storeName, item) {
    const db = await openDB();
    const record = { ...item, updatedAt: item.updatedAt || new Date().toISOString() };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function get(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllRaw(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAll(storeName) {
    const all = await getAllRaw(storeName);
    return all.filter(x => !x.deletedAt);
  }

  async function getTrashed(storeName) {
    const all = await getAllRaw(storeName);
    return all.filter(x => !!x.deletedAt);
  }

  async function softDelete(storeName, id) {
    const rec = await get(storeName, id);
    if (!rec) return null;
    rec.deletedAt = new Date().toISOString();
    rec.updatedAt = new Date().toISOString();
    return put(storeName, rec);
  }

  async function restore(storeName, id) {
    const rec = await get(storeName, id);
    if (!rec) return null;
    delete rec.deletedAt;
    rec.updatedAt = new Date().toISOString();
    return put(storeName, rec);
  }

  async function hardDelete(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function ensureDefaultFolders() {
    const existing = await getAllRaw('folders');
    if (existing.length > 0) return;
    const defaults = [
      { id: 'fld_physics', name: 'Physics', parentId: null, color: 'blue', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_chemistry', name: 'Chemistry', parentId: null, color: 'amber', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_biology', name: 'Biology', parentId: null, color: 'emerald', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_fullmocks', name: 'Full Mocks', parentId: null, color: 'purple', updatedAt: '2026-01-01T00:00:00.000Z' }
    ];
    for (const f of defaults) await put('folders', f);
  }

  function getFolderPath(folderId, foldersList) {
    const map = Object.fromEntries((foldersList || []).map(f => [f.id, f]));
    const parts = [];
    let cur = map[folderId];
    let guard = 0;
    while (cur && guard < 12) {
      parts.unshift(cur.name);
      cur = cur.parentId ? map[cur.parentId] : null;
      guard++;
    }
    return parts.join(' / ') || 'General';
  }

  function getDescendantFolderIds(rootId, foldersList) {
    const ids = new Set([rootId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of (foldersList || [])) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          added = true;
        }
      }
    }
    return ids;
  }

  async function exportFullState() {
    return {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      folders: await getAll('folders'),
      tests: await getAll('tests'),
      attempts: await getAll('attempts'),
      srs: await getAll('srs')
    };
  }

  async function mergeFullState(incoming) {
    if (!incoming || typeof incoming !== 'object') return exportFullState();
    const stores = ['folders', 'tests', 'attempts', 'srs'];
    for (const storeName of stores) {
      const incomingList = Array.isArray(incoming[storeName]) ? incoming[storeName] : [];
      for (const item of incomingList) {
        if (!item || !item.id || item.deletedAt) continue;
        const local = await get(storeName, item.id);
        if (!local) {
          await put(storeName, item);
        } else if (local.deletedAt) {
          await put(storeName, { ...item, deletedAt: undefined });
        } else if (String(item.updatedAt || '') > String(local.updatedAt || '')) {
          await put(storeName, item);
        }
      }
    }
    return exportFullState();
  }

  return {
    getSettings,
    saveSettings,
    put,
    get,
    getAll,
    getAllRaw,
    getTrashed,
    softDelete,
    restore,
    hardDelete,
    ensureDefaultFolders,
    getFolderPath,
    getDescendantFolderIds,
    exportFullState,
    mergeFullState
  };
})();
