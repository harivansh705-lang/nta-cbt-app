// =====================================================================
// MODULE 4: sync.js — Same-Wi-Fi Direct Sync, Google Drive Sync & Backup
// =====================================================================
window.AppSync = (() => {
  function isElectron() {
    return !!(window.desktopBridge && window.desktopBridge.isElectron);
  }

  function countActiveDrafts(data) {
    const arr = (data && Array.isArray(data.drafts)) ? data.drafts : [];
    return arr.filter(d => d && !d.deletedAt && d.status === 'in_progress' && Array.isArray(d.questions) && d.questions.length > 0).length;
  }

  async function flushBeforeExport() {
    try {
      if (window.AppExam && typeof window.AppExam.flushDraftForSync === 'function') {
        await window.AppExam.flushDraftForSync();
      }
    } catch (e) {}
  }

  async function afterMergeRefresh(markSynced = true) {
    if (markSynced && window.AppDB && AppDB.saveSettings) {
      AppDB.saveSettings({ lastSyncedAt: new Date().toISOString() });
    }
    try {
      if (window.AppTheme && typeof window.AppTheme.updateSyncIndicator === 'function') {
        window.AppTheme.updateSyncIndicator();
      }
    } catch (e) {}
    try {
      if (window.AppTags && typeof window.AppTags.refreshCache === 'function') {
        await window.AppTags.refreshCache();
      }
    } catch (e) {}
    try {
      if (window.AppExam && typeof window.AppExam.reconcileLocalSessionWithDrafts === 'function') {
        await window.AppExam.reconcileLocalSessionWithDrafts();
      }
    } catch (e) {}
    if (window.refreshAllDashboardViews) {
      await window.refreshAllDashboardViews();
    }
  }

  async function initElectronSyncListener() {
    if (!isElectron() || !window.desktopBridge.onLanSyncIncoming) return;
    window.desktopBridge.onLanSyncIncoming(async ({ reqId, incomingData }) => {
      try {
        await flushBeforeExport();
        const merged = await AppDB.mergeFullState(incomingData);
        window.desktopBridge.sendLanSyncResponse({ reqId, ok: true, data: merged });
        const draftCnt = countActiveDrafts(merged);
        window.showToast(
          draftCnt > 0
            ? `Synced over Wi-Fi! (${draftCnt} resumable session${draftCnt === 1 ? '' : 's'})`
            : 'Synced live with your Android phone over Wi-Fi!',
          'success'
        );
        await afterMergeRefresh();
      } catch (err) {
        window.desktopBridge.sendLanSyncResponse({ reqId, ok: false, error: err.message });
      }
    });
  }

  async function refreshSyncModalUI() {
    const cfg = AppDB.getSettings();
    document.getElementById('sync-lan-url-input').value = cfg.lanHostUrl || '';
    document.getElementById('sync-lan-pin-input').value = cfg.lanPin || '';

    document.getElementById('drive-folder-input').value = cfg.driveFolderName || 'NTA_CBT_Tests';
    document.getElementById('drive-url-input').value = cfg.driveUrl || '';
    document.getElementById('drive-pin-input').value = cfg.drivePin || '';
    document.getElementById('drive-autobackup-chk').checked = cfg.autoBackupDrive !== false;

    const openLink = document.getElementById('drive-open-folder-link');
    if (cfg.driveFolderUrl) {
      openLink.href = cfg.driveFolderUrl;
      openLink.classList.remove('hidden');
    } else {
      openLink.classList.add('hidden');
    }

    const dot = document.getElementById('sync-status-dot');
    if (cfg.driveUrl || isElectron()) {
      dot.classList.remove('bg-gray-400');
      dot.classList.add('bg-emerald-400');
    }

    const hostBox = document.getElementById('wifi-host-box');
    const clientBox = document.getElementById('wifi-client-box');
    if (isElectron()) {
      hostBox.classList.remove('hidden');
      const info = await window.desktopBridge.getLanSyncInfo();
      if (info) {
        document.getElementById('wifi-host-url').innerText = info.primaryUrl;
        document.getElementById('wifi-host-pin').innerText = info.pin;
        const altEl = document.getElementById('wifi-host-alt-ips');
        altEl.innerText = info.ips.length > 1 ? `Other IPs: ${info.ips.slice(1).map(ip => `http://${ip}:${info.port}`).join(', ')}` : 'Make sure Phone & Laptop are on the same Wi-Fi or hotspot.';
      }
      clientBox.classList.add('opacity-75');
    } else {
      hostBox.classList.add('hidden');
      clientBox.classList.remove('opacity-75');
    }
  }

  async function syncWithLaptopOverWifi() {
    const url = document.getElementById('sync-lan-url-input').value.trim().replace(/\/+$/, '');
    const pin = document.getElementById('sync-lan-pin-input').value.trim();
    const statusEl = document.getElementById('wifi-sync-status');

    if (!url || !url.startsWith('http')) {
      statusEl.className = 'p-2.5 rounded border text-xs bg-red-50 border-red-200 text-red-800';
      statusEl.innerText = 'Enter the Laptop Sync Address shown on your Windows app (e.g., http://192.168.1.5:47821).';
      statusEl.classList.remove('hidden');
      return;
    }

    AppDB.saveSettings({ lanHostUrl: url, lanPin: pin });
    statusEl.className = 'p-2.5 rounded border text-xs bg-blue-50 border-blue-200 text-blue-800';
    statusEl.innerText = 'Connecting to Laptop over Wi-Fi and merging folders, tests, resumable sessions, attempts & SRS...';
    statusEl.classList.remove('hidden');

    try {
      await flushBeforeExport();
      const localData = await AppDB.exportFullState();
      const resp = await fetch(`${url}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, data: localData })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Sync rejected by laptop.');
      }
      const mergedLocal = await AppDB.mergeFullState(json.data);
      const draftCnt = countActiveDrafts(mergedLocal);
      statusEl.className = 'p-2.5 rounded border text-xs bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold';
      statusEl.innerText = `Wi-Fi Sync Complete! Both Phone and Laptop now have all ${mergedLocal.tests.length} tests, ${mergedLocal.attempts.length} attempts, ${draftCnt} resumable session${draftCnt === 1 ? '' : 's'}, and ${mergedLocal.srs.length} SRS cards.`;
      window.showToast('Phone & Laptop synced successfully!', 'success');
      await afterMergeRefresh();
    } catch (err) {
      statusEl.className = 'p-2.5 rounded border text-xs bg-red-50 border-red-200 text-red-800';
      statusEl.innerText = 'Wi-Fi Sync failed: ' + err.message + ' (Check same Wi-Fi & Windows Firewall allow).';
    }
  }

  // ---------------- GOOGLE DRIVE SYNC (SAFE MERGE-ONLY) ----------------
  async function callDriveBridge(payload) {
    const cfg = AppDB.getSettings();
    if (!cfg.driveUrl) {
      throw new Error('Google Drive URL not configured yet.');
    }
    const resp = await fetch(cfg.driveUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        ...payload,
        folderName: cfg.driveFolderName || 'NTA_CBT_Tests',
        pin: cfg.drivePin || ''
      })
    });
    const data = await resp.json();
    if (!data || !data.ok) throw new Error(data?.error || 'Google Drive sync error');
    return data;
  }

  async function saveAndTestDrive() {
    const driveUrl = document.getElementById('drive-url-input').value.trim();
    const driveFolderName = document.getElementById('drive-folder-input').value.trim() || 'NTA_CBT_Tests';
    const drivePin = document.getElementById('drive-pin-input').value.trim();
    const autoBackupDrive = document.getElementById('drive-autobackup-chk').checked;
    const statusEl = document.getElementById('drive-conn-status');

    if (!driveUrl.startsWith('https://script.google.com/')) {
      statusEl.className = 'p-2.5 rounded border text-xs bg-red-50 border-red-200 text-red-800';
      statusEl.innerText = 'Enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).';
      statusEl.classList.remove('hidden');
      return;
    }

    AppDB.saveSettings({ driveUrl, driveFolderName, drivePin, autoBackupDrive });
    statusEl.className = 'p-2.5 rounded border text-xs bg-blue-50 border-blue-200 text-blue-800';
    statusEl.innerText = 'Testing connection and preparing dedicated Drive folder...';
    statusEl.classList.remove('hidden');

    try {
      const res = await callDriveBridge({ action: 'ping' });
      AppDB.saveSettings({ driveFolderUrl: res.folderUrl || '' });
      statusEl.className = 'p-2.5 rounded border text-xs bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold';
      statusEl.innerText = `Connected! Folder "${res.folderName}" is ready in Google Drive.`;
      await refreshSyncModalUI();
      window.showToast('Google Drive connected!', 'success');
    } catch (err) {
      statusEl.className = 'p-2.5 rounded border text-xs bg-red-50 border-red-200 text-red-800';
      statusEl.innerText = 'Failed: ' + err.message;
    }
  }

  async function runFullDriveSync(silent = false) {
    const cfg = AppDB.getSettings();
    if (!cfg.driveUrl) {
      if (!silent) window.showToast('Connect Google Drive in Sync Settings first.', 'warn');
      return false;
    }
    try {
      if (!silent) window.showToast('Syncing folders, tests, resumable sessions, history & SRS with Google Drive...', 'info');
      await flushBeforeExport();
      const localData = await AppDB.exportFullState();
      const res = await callDriveBridge({ action: 'fullSync', data: localData });
      const mergedLocal = await AppDB.mergeFullState(res.data);
      if (res.folderUrl) AppDB.saveSettings({ driveFolderUrl: res.folderUrl });
      if (!silent) {
        const draftCnt = countActiveDrafts(mergedLocal);
        const serverHasDrafts = !!(res.data && Array.isArray(res.data.drafts));
        if (draftCnt > 0 && !serverHasDrafts) {
          window.showToast('Drive Sync done, but redeploy Code.gs to sync resumable sessions!', 'warn');
        } else {
          window.showToast(
            draftCnt > 0
              ? `Google Drive Sync Complete! (${draftCnt} resumable session${draftCnt === 1 ? '' : 's'})`
              : 'Google Drive Full Sync Complete!',
            'success'
          );
        }
      }
      await afterMergeRefresh();
      return true;
    } catch (err) {
      if (!silent) window.showToast('Drive Sync failed: ' + err.message, 'error');
      return false;
    }
  }

  async function uploadSingleTestToDrive(testId) {
    try {
      const test = await AppDB.get('tests', testId);
      if (!test) return;
      window.showToast(`Uploading "${test.title}" to Google Drive...`, 'info');
      const res = await callDriveBridge({ action: 'uploadTest', test });
      test.driveFileId = res.fileId;
      test.driveFileUrl = res.fileUrl;
      await AppDB.put('tests', test);
      await runFullDriveSync(true);
      window.showToast(`Uploaded "${test.title}" to Drive!`, 'success');
      if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    } catch (err) {
      window.showToast(err.message, 'error');
    }
  }

  async function uploadSingleResultToDrive(attemptId) {
    try {
      const rec = await AppDB.get('attempts', attemptId);
      if (!rec) return;
      window.showToast('Uploading scorecard result to Google Drive...', 'info');
      const res = await callDriveBridge({ action: 'uploadResult', result: rec });
      rec.driveFileId = res.fileId;
      rec.driveFileUrl = res.fileUrl;
      await AppDB.put('attempts', rec);
      await runFullDriveSync(true);
      window.showToast('Result saved to Google Drive Results folder!', 'success');
      if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    } catch (err) {
      window.showToast(err.message, 'error');
    }
  }

  // ---------------- 1-TAP FULL LOCAL BACKUP / RESTORE ----------------
  async function downloadFullBackup() {
    await flushBeforeExport();
    const data = await AppDB.exportFullState();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NTA_CBT_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.showToast('Full backup downloaded!', 'success');
  }

  function restoreFullBackupFromFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        await AppDB.mergeFullState(parsed);
        window.showToast('Backup merged safely! All tests, drafts, attempts & SRS restored.', 'success');
        await afterMergeRefresh();
      } catch (err) {
        window.showToast('Invalid backup file.', 'error');
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  function copyAppsScriptCode() {
    const snippet = `// Paste into script.google.com -> Deploy -> Web app (Execute as: Me, Access: Anyone)
// Future-proof: automatically merges ALL array/list keys & preserves extra keys — no redeploy needed for new data types!
const DEFAULT_FOLDER_NAME = 'NTA_CBT_Tests';
const ACCESS_PIN = '';
function getOrCreateFolder(p,n){const i=p.getFoldersByName(n);return i.hasNext()?i.next():p.createFolder(n);}
function getWorkspaceFolders(fn){const rn=(fn||DEFAULT_FOLDER_NAME).trim()||DEFAULT_FOLDER_NAME;const r=getOrCreateFolder(DriveApp.getRootFolder(),rn);return{root:r,testsFolder:getOrCreateFolder(r,'Tests'),resultsFolder:getOrCreateFolder(r,'Results'),syncFolder:getOrCreateFolder(r,'Sync'),rootName:rn};}
function jsonOut(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function sanitizeName(n){return String(n||'Untitled').replace(/[^a-zA-Z0-9_\\- ]/g,'').trim().replace(/\\s+/g,'_').slice(0,80)||'Untitled';}
function upsertJsonFile(f,fn,obj,eid){const s=JSON.stringify(obj,null,2);if(eid){try{const x=DriveApp.getFileById(eid);if(!x.isTrashed()){x.setName(fn);x.setContent(s);return x;}}catch(e){}}const b=f.getFilesByName(fn);if(b.hasNext()){const x=b.next();x.setContent(s);return x;}return f.createFile(fn,s,MimeType.PLAIN_TEXT);}
function isPlainObj(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function mergeLists(ca,la){const m=Object.create(null);(Array.isArray(ca)?ca:[]).forEach(i=>{if(i&&i.id)m[i.id]=i;});(Array.isArray(la)?la:[]).forEach(i=>{if(!i||!i.id)return;const p=m[i.id];if(!p||String(i.updatedAt||'')>=String(p.updatedAt||'')){if(p&&!p.deletedAt&&i.deletedAt)return;m[i.id]=i;}});return Object.keys(m).map(k=>m[k]);}
function mergeDrafts(ca,la,atts){const done=Object.create(null);(Array.isArray(atts)?atts:[]).forEach(a=>{if(a&&!a.deletedAt&&a.draftId)done[a.draftId]=1;});(Array.isArray(ca)?ca:[]).forEach(d=>{if(d&&!d.deletedAt&&d.status==='completed')done[d.id]=1;});(Array.isArray(la)?la:[]).forEach(d=>{if(d&&!d.deletedAt&&d.status==='completed')done[d.id]=1;});const m=Object.create(null);const add=i=>{if(!i||!i.id)return;const p=m[i.id];const c=!!done[i.id]||i.status==='completed'||(p&&p.status==='completed');if(c){if(!p||p.status!=='completed'||(i.status==='completed'&&String(i.updatedAt||'')>=String(p.updatedAt||''))){const nt=p&&String(p.updatedAt||'')>String(i.updatedAt||'')?p.updatedAt:(i.updatedAt||new Date().toISOString());m[i.id]=Object.assign({},p||{},i,{status:'completed',updatedAt:nt});}return;}if(!p||String(i.updatedAt||'')>=String(p.updatedAt||'')){if(p&&!p.deletedAt&&i.deletedAt)return;m[i.id]=Object.assign({},i,{questions:(Array.isArray(i.questions)&&i.questions.length>0)?i.questions:(p&&p.questions)||i.questions});}};(Array.isArray(ca)?ca:[]).forEach(add);(Array.isArray(la)?la:[]).forEach(add);return Object.keys(m).map(k=>m[k]);}
function mergeSyncState(cs,inc){const out={};const skip={syncedAt:1,__proto__:1,constructor:1,prototype:1};const keys={};Object.keys(cs||{}).forEach(k=>{if(!skip[k])keys[k]=1;});Object.keys(inc||{}).forEach(k=>{if(!skip[k])keys[k]=1;});Object.keys(keys).forEach(k=>{if(k==='drafts')return;const cv=cs[k],iv=inc[k];if(Array.isArray(cv)||Array.isArray(iv)){out[k]=mergeLists(cv,iv);}else if(iv!==undefined&&cv!==undefined){if(isPlainObj(cv)&&isPlainObj(iv)){out[k]=(cv.updatedAt!==undefined||iv.updatedAt!==undefined)?(String(iv.updatedAt||'')>=String(cv.updatedAt||'')?iv:cv):Object.assign({},cv,iv);}else if(k==='schemaVersion'&&typeof cv==='number'&&typeof iv==='number'){out[k]=Math.max(cv,iv);}else{out[k]=iv;}}else{out[k]=iv!==undefined?iv:cv;}});if(keys.drafts)out.drafts=mergeDrafts(cs.drafts,inc.drafts,out.attempts);return out;}
function handleRequest(p){if(ACCESS_PIN&&String(p.pin||'')!==String(ACCESS_PIN))return jsonOut({ok:false,error:'Invalid PIN'});const a=p.action||'ping';const{root,testsFolder,resultsFolder,syncFolder,rootName}=getWorkspaceFolders(p.folderName);if(a==='ping')return jsonOut({ok:true,folderName:rootName,folderId:root.getId(),folderUrl:root.getUrl()});if(a==='fullSync'){let cs={};const it=syncFolder.getFilesByName('master_sync.json');if(it.hasNext()){try{const parsed=JSON.parse(it.next().getBlob().getDataAsString('UTF-8'));if(isPlainObj(parsed))cs=parsed;}catch(e){}}const inc=isPlainObj(p.data)?p.data:{};const mg=mergeSyncState(cs,inc);mg.syncedAt=new Date().toISOString();upsertJsonFile(syncFolder,'master_sync.json',mg,null);return jsonOut({ok:true,folderName:rootName,folderUrl:root.getUrl(),data:mg});}if(a==='uploadTest'){const t=p.test;if(!t||!Array.isArray(t.questions))return jsonOut({ok:false,error:'Missing test questions.'});const f=upsertJsonFile(testsFolder,sanitizeName(t.title)+'_'+(t.id||Date.now())+'.json',t,t.driveFileId);return jsonOut({ok:true,fileId:f.getId(),fileName:f.getName(),fileUrl:f.getUrl(),folderUrl:testsFolder.getUrl()});}if(a==='uploadResult'){const r=p.result;if(!r)return jsonOut({ok:false,error:'Missing result.'});const f=upsertJsonFile(resultsFolder,sanitizeName(r.testTitle)+'_Result_'+new Date().toISOString().replace(/[:.]/g,'-').slice(0,19)+'.json',r,r.driveFileId);return jsonOut({ok:true,fileId:f.getId(),fileName:f.getName(),fileUrl:f.getUrl(),folderUrl:resultsFolder.getUrl()});}if(a==='list'){const lf=f=>{const o=[],fs=f.getFiles();while(fs.hasNext()){const fl=fs.next();if(!fl.isTrashed())o.push({id:fl.getId(),name:fl.getName(),updatedAt:fl.getLastUpdated().toISOString(),url:fl.getUrl()});}return o.sort((x,y)=>y.updatedAt.localeCompare(x.updatedAt));};return jsonOut({ok:true,folderName:rootName,folderUrl:root.getUrl(),tests:lf(testsFolder),results:lf(resultsFolder)});}if(a==='download'){const fl=DriveApp.getFileById(p.fileId);return jsonOut({ok:true,fileId:fl.getId(),fileName:fl.getName(),data:JSON.parse(fl.getBlob().getDataAsString('UTF-8'))});}return jsonOut({ok:false,error:'Unknown action: '+a});}
function doGet(e){try{return handleRequest((e&&e.parameter)||{});}catch(err){return jsonOut({ok:false,error:err.message});}}
function doPost(e){try{return handleRequest(JSON.parse((e&&e.postData&&e.postData.contents)||'{}'));}catch(err){return jsonOut({ok:false,error:err.message});}}`;
    window.copyTextSafe(snippet, 'Future-proof Code.gs copied! Paste into script.google.com');
  }

  return {
    isElectron,
    initElectronSyncListener,
    refreshSyncModalUI,
    syncWithLaptopOverWifi,
    saveAndTestDrive,
    runFullDriveSync,
    uploadSingleTestToDrive,
    uploadSingleResultToDrive,
    downloadFullBackup,
    restoreFullBackupFromFile,
    copyAppsScriptCode
  };
})();
