/**
 * NTA CBT Portal AIR 1 — Google Drive Full Sync Bridge (Google Apps Script)
 * Merge-Only Safe Sync: Deleting on one device NEVER wipes your Drive backup.
 *
 * SETUP (2 minutes, one-time):
 * 1. Open https://script.google.com -> New project.
 * 2. Paste this entire script and click Deploy -> New deployment -> Web app.
 * 3. Execute as: Me | Who has access: Anyone -> Deploy & authorize.
 * 4. Copy the Web App URL and paste it in the app on your phone & laptop.
 */

const DEFAULT_FOLDER_NAME = 'NTA_CBT_Tests';
const ACCESS_PIN = ''; // Optional: set a personal PIN (e.g. '4829') for extra privacy

function getOrCreateFolder(parent, name) {
  const iter = parent.getFoldersByName(name);
  return iter.hasNext() ? iter.next() : parent.createFolder(name);
}

function getWorkspaceFolders(folderName) {
  const rootName = (folderName || DEFAULT_FOLDER_NAME).trim() || DEFAULT_FOLDER_NAME;
  const root = getOrCreateFolder(DriveApp.getRootFolder(), rootName);
  const testsFolder = getOrCreateFolder(root, 'Tests');
  const resultsFolder = getOrCreateFolder(root, 'Results');
  const syncFolder = getOrCreateFolder(root, 'Sync');
  return { root, testsFolder, resultsFolder, syncFolder, rootName };
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sanitizeName(name) {
  return String(name || 'Untitled').replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'Untitled';
}

function upsertJsonFile(folder, fileName, contentObj, existingFileId) {
  const contentStr = JSON.stringify(contentObj, null, 2);
  if (existingFileId) {
    try {
      const f = DriveApp.getFileById(existingFileId);
      if (!f.isTrashed()) { f.setName(fileName); f.setContent(contentStr); return f; }
    } catch (e) {}
  }
  const byName = folder.getFilesByName(fileName);
  if (byName.hasNext()) {
    const f = byName.next();
    f.setContent(contentStr);
    return f;
  }
  return folder.createFile(fileName, contentStr, MimeType.PLAIN_TEXT);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Merge-only: preserves every record across devices; newer updatedAt wins, never deletes existing cloud records
function mergeLists(cloudArr, localArr) {
  const map = Object.create(null);
  (Array.isArray(cloudArr) ? cloudArr : []).forEach(item => {
    if (item && item.id) map[item.id] = item;
  });
  (Array.isArray(localArr) ? localArr : []).forEach(item => {
    if (!item || !item.id) return;
    const prev = map[item.id];
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      // Never propagate accidental local soft-deletes to wipe cloud items unless both are deleted
      if (prev && !prev.deletedAt && item.deletedAt) return;
      map[item.id] = item;
    }
  });
  return Object.keys(map).map(k => map[k]);
}

function mergeDrafts(cloudArr, localArr, mergedAttempts) {
  const completedIds = Object.create(null);
  (Array.isArray(mergedAttempts) ? mergedAttempts : []).forEach(a => {
    if (a && !a.deletedAt && a.draftId) completedIds[a.draftId] = 1;
  });
  (Array.isArray(cloudArr) ? cloudArr : []).forEach(d => {
    if (d && !d.deletedAt && d.status === 'completed') completedIds[d.id] = 1;
  });
  (Array.isArray(localArr) ? localArr : []).forEach(d => {
    if (d && !d.deletedAt && d.status === 'completed') completedIds[d.id] = 1;
  });

  const map = Object.create(null);
  const addItem = (item) => {
    if (!item || !item.id) return;
    const prev = map[item.id];
    const isDone = !!completedIds[item.id] || item.status === 'completed' || (prev && prev.status === 'completed');
    if (isDone) {
      if (!prev || prev.status !== 'completed' || (item.status === 'completed' && String(item.updatedAt || '') >= String(prev.updatedAt || ''))) {
        const newerTs = prev && String(prev.updatedAt || '') > String(item.updatedAt || '')
          ? prev.updatedAt
          : (item.updatedAt || new Date().toISOString());
        map[item.id] = Object.assign({}, prev || {}, item, { status: 'completed', updatedAt: newerTs });
      }
      return;
    }
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      if (prev && !prev.deletedAt && item.deletedAt) return;
      map[item.id] = Object.assign({}, item, {
        questions: (Array.isArray(item.questions) && item.questions.length > 0) ? item.questions : (prev && prev.questions) || item.questions
      });
    }
  };

  (Array.isArray(cloudArr) ? cloudArr : []).forEach(addItem);
  (Array.isArray(localArr) ? localArr : []).forEach(addItem);
  return Object.keys(map).map(k => map[k]);
}

// Future-proof dynamic merge: merges ALL array/list keys across cloud & incoming with mergeLists
// (and prevents completed drafts from ever resurrecting as in_progress)
// while preserving any other non-metadata keys generically so new app data types never require redeploying Code.gs
function mergeSyncState(cloudState, incoming) {
  const cs = isPlainObject(cloudState) ? cloudState : {};
  const inc = isPlainObject(incoming) ? incoming : {};
  const out = {};
  const skip = { syncedAt: 1, __proto__: 1, constructor: 1, prototype: 1 };
  const keys = Object.create(null);

  Object.keys(cs).forEach(k => { if (!skip[k]) keys[k] = 1; });
  Object.keys(inc).forEach(k => { if (!skip[k]) keys[k] = 1; });

  Object.keys(keys).forEach(k => {
    if (k === 'drafts') return;
    const cVal = cs[k];
    const iVal = inc[k];
    if (Array.isArray(cVal) || Array.isArray(iVal)) {
      out[k] = mergeLists(cVal, iVal);
    } else if (iVal !== undefined && cVal !== undefined) {
      if (isPlainObject(cVal) && isPlainObject(iVal)) {
        if (cVal.updatedAt !== undefined || iVal.updatedAt !== undefined) {
          out[k] = String(iVal.updatedAt || '') >= String(cVal.updatedAt || '') ? iVal : cVal;
        } else {
          out[k] = Object.assign({}, cVal, iVal);
        }
      } else if (k === 'schemaVersion' && typeof cVal === 'number' && typeof iVal === 'number') {
        out[k] = Math.max(cVal, iVal);
      } else {
        out[k] = iVal;
      }
    } else {
      out[k] = iVal !== undefined ? iVal : cVal;
    }
  });

  if (keys.drafts) {
    out.drafts = mergeDrafts(cs.drafts, inc.drafts, out.attempts);
  }

  return out;
}

function handleRequest(payload) {
  if (ACCESS_PIN && String(payload.pin || '') !== String(ACCESS_PIN)) {
    return jsonOut({ ok: false, error: 'Invalid Access PIN.' });
  }

  const action = payload.action || 'ping';
  const { root, testsFolder, resultsFolder, syncFolder, rootName } = getWorkspaceFolders(payload.folderName);

  if (action === 'ping') {
    return jsonOut({ ok: true, folderName: rootName, folderId: root.getId(), folderUrl: root.getUrl() });
  }

  if (action === 'fullSync') {
    const masterName = 'master_sync.json';
    let cloudState = {};
    const iter = syncFolder.getFilesByName(masterName);
    if (iter.hasNext()) {
      try {
        const parsed = JSON.parse(iter.next().getBlob().getDataAsString('UTF-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          cloudState = parsed;
        }
      } catch (e) {}
    }

    const incoming = (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data))
      ? payload.data
      : {};
    const merged = mergeSyncState(cloudState, incoming);
    merged.syncedAt = new Date().toISOString();

    upsertJsonFile(syncFolder, masterName, merged, null);

    return jsonOut({
      ok: true,
      folderName: rootName,
      folderUrl: root.getUrl(),
      data: merged
    });
  }

  if (action === 'uploadTest') {
    const test = payload.test;
    if (!test || !Array.isArray(test.questions)) return jsonOut({ ok: false, error: 'Missing test questions.' });
    const fileName = sanitizeName(test.title) + '_' + (test.id || Date.now()) + '.json';
    const file = upsertJsonFile(testsFolder, fileName, test, test.driveFileId);
    return jsonOut({ ok: true, fileId: file.getId(), fileName: file.getName(), fileUrl: file.getUrl(), folderUrl: testsFolder.getUrl() });
  }

  if (action === 'uploadResult') {
    const result = payload.result;
    if (!result) return jsonOut({ ok: false, error: 'Missing result.' });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = sanitizeName(result.testTitle) + '_Result_' + stamp + '.json';
    const file = upsertJsonFile(resultsFolder, fileName, result, result.driveFileId);
    return jsonOut({ ok: true, fileId: file.getId(), fileName: file.getName(), fileUrl: file.getUrl(), folderUrl: resultsFolder.getUrl() });
  }

  if (action === 'list') {
    const listF = (f) => {
      const out = [], files = f.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        if (!file.isTrashed()) out.push({ id: file.getId(), name: file.getName(), updatedAt: file.getLastUpdated().toISOString(), url: file.getUrl() });
      }
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    };
    return jsonOut({ ok: true, folderName: rootName, folderUrl: root.getUrl(), tests: listF(testsFolder), results: listF(resultsFolder) });
  }

  if (action === 'download') {
    const file = DriveApp.getFileById(payload.fileId);
    return jsonOut({ ok: true, fileId: file.getId(), fileName: file.getName(), data: JSON.parse(file.getBlob().getDataAsString('UTF-8')) });
  }

  return jsonOut({ ok: false, error: 'Unknown action: ' + action });
}

function doGet(e) { try { return handleRequest((e && e.parameter) || {}); } catch (err) { return jsonOut({ ok: false, error: err.message }); } }
function doPost(e) { try { return handleRequest(JSON.parse((e && e.postData && e.postData.contents) || '{}')); } catch (err) { return jsonOut({ ok: false, error: err.message }); } }
