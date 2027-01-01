// =====================================================================
// MODULE 6: app.js — ExamGoal Shell + Anki Nested Folders & SRS Options
// =====================================================================
window.escapeHtml = function(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
};

// LaTeX rendering is provided by ./math.js (window.renderMath / window.triggerMathRender).

window.copyTextSafe = function(text, successMsg = 'Copied to clipboard!') {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => window.showToast(successMsg, 'success'),
      () => fallbackCopy(text, successMsg)
    );
  } else {
    fallbackCopy(text, successMsg);
  }
};

function fallbackCopy(text, successMsg) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) window.showToast(successMsg, 'success');
    else window.showToast('Could not copy automatically.', 'warn');
  } catch (e) {
    window.showToast('Could not copy automatically.', 'warn');
  }
}

let _toastTimer = null;
window.showToast = function(msg, type = 'info') {
  const box = document.getElementById('toast-box');
  const colors = {
    info: 'bg-slate-900 border-slate-700',
    success: 'bg-emerald-700 border-emerald-500',
    error: 'bg-red-700 border-red-500',
    warn: 'bg-amber-700 border-amber-500'
  };
  box.className = `fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-[140] px-4 py-2.5 rounded-xl shadow-2xl text-xs sm:text-sm font-semibold text-white border max-w-[92vw] text-center toast-anim ${colors[type] || colors.info}`;
  box.innerText = msg;
  box.classList.remove('hidden');
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => box.classList.add('hidden'), 3200);
};

window.AppUI = (() => {
  let activeFolderFilter = 'all';
  let collapsedFolders = new Set();
  let mistakeFilter = 'all';
  let deferredInstallPrompt = null;

  let dialogConfirmCb = null;
  let dialogInputCb = null;

  function openInputModal({ title, label, placeholder = '', defaultValue = '', confirmText = 'Create', onConfirm }) {
    dialogInputCb = onConfirm;
    document.getElementById('input-modal-title').innerText = title;
    document.getElementById('input-modal-label').innerText = label;
    const field = document.getElementById('input-modal-field');
    field.placeholder = placeholder;
    field.value = defaultValue;
    document.getElementById('input-modal-submit').innerText = confirmText;
    document.getElementById('app-input-modal').classList.remove('hidden');
    setTimeout(() => { field.focus(); field.select(); }, 30);
  }

  function closeInputModal() {
    document.getElementById('app-input-modal').classList.add('hidden');
    dialogInputCb = null;
  }

  async function submitInputModal() {
    const val = document.getElementById('input-modal-field').value.trim();
    if (!val) {
      window.showToast('Please enter a name first.', 'warn');
      return;
    }
    const cb = dialogInputCb;
    closeInputModal();
    if (cb) await cb(val);
  }

  function openConfirmModal({ title, message, confirmText = 'Confirm', danger = false, onConfirm }) {
    dialogConfirmCb = onConfirm;
    document.getElementById('confirm-modal-title').innerText = title;
    document.getElementById('confirm-modal-msg').innerText = message;
    const btn = document.getElementById('confirm-modal-ok');
    btn.innerText = confirmText;
    btn.className = danger
      ? 'px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-sm'
      : 'px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-sm';
    document.getElementById('app-confirm-modal').classList.remove('hidden');
  }

  function closeConfirmModal() {
    document.getElementById('app-confirm-modal').classList.add('hidden');
    dialogConfirmCb = null;
  }

  async function submitConfirmModal() {
    const cb = dialogConfirmCb;
    closeConfirmModal();
    if (cb) await cb();
  }

  function loadSettingsInputs() {
    const cfg = AppDB.getSettings();
    document.getElementById('candidate-name-input').value = cfg.candidateName || 'CANDIDATE 101';
    document.getElementById('set-pace-target').value = cfg.paceTargetSec || 60;
    document.getElementById('set-auto-srs-wrong').checked = cfg.autoEnrollWrongSrs !== false;
    document.getElementById('set-auto-srs-slow').checked = !!cfg.autoEnrollSlowSrs;
    document.getElementById('set-srs-again-mins').value = cfg.srsAgainMins || 10;
    document.getElementById('set-srs-hard-days').value = cfg.srsHardDays || 3;
    document.getElementById('set-srs-good-days').value = cfg.srsGoodDays || 7;
    document.getElementById('set-srs-easy-days').value = cfg.srsEasyDays || 15;
    document.getElementById('set-srs-ease-mult').value = cfg.srsEaseMult || 2.3;
    document.getElementById('set-srs-max-days').value = cfg.srsMaxDays || 60;
    document.getElementById('set-gemini-key').value = cfg.geminiApiKey || '';
  }

  async function init() {
    await AppDB.ensureDefaultFolders();
    if (window.AppTags) await AppTags.refreshCache();
    loadSettingsInputs();

    const inputField = document.getElementById('input-modal-field');
    if (inputField) {
      inputField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitInputModal(); }
        if (e.key === 'Escape') closeInputModal();
      });
    }

    AppExam.checkExistingSession();
    AppSync.initElectronSyncListener();
    await AppSync.refreshSyncModalUI();
    await refreshAllDashboardViews();
    switchDashTab('setup');

    const isNativeCapacitor = !!(
      window.Capacitor &&
      (typeof window.Capacitor.isNativePlatform === 'function'
        ? window.Capacitor.isNativePlatform()
        : (typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() !== 'web'))
    );

    if (isNativeCapacitor) {
      // Never let a Service Worker cache mask Capgo OTA bundles inside the native APK.
      if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
        navigator.serviceWorker.getRegistrations()
          .then(regs => Promise.all(regs.map(r => r.unregister())))
          .catch(() => {});
      }
      if ('caches' in window && caches.keys) {
        caches.keys()
          .then(ks => Promise.all(ks.filter(k => k.startsWith('nta-cbt-')).map(k => caches.delete(k))))
          .catch(() => {});
      }
    } else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // Offline-safe background OTA check for Capacitor Android
    if (window.AppOTA) {
      window.AppOTA.notifyReady();
      setTimeout(() => { window.AppOTA.checkForUpdate(); }, 1500);
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('pwa-install-btn');
    if (btn) btn.classList.remove('hidden');
  });

  async function triggerPwaInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    const btn = document.getElementById('pwa-install-btn');
    if (btn) btn.classList.add('hidden');
  }

  const TAB_TITLES = {
    setup: { title: 'Home & Quick Launch', sub: 'Import question papers, pick mode, or jump into a test' },
    bank: { title: 'Subjects, Chapters & Tests', sub: 'Physics, Chemistry & Biology with Practice/Test Launch & Multi-Tag Roll-Up' },
    history: { title: 'Exam Attempts & Analytics', sub: 'Review scorecards, rename attempts, and launch smart reattempts' },
    srs: { title: 'NEET SRS Speed-Builder', sub: 'Anki-style custom spaced repetition to build NEET speed' },
    mistakes: { title: 'Mistake Notebook', sub: 'All ★ Starred questions, Wrong answers, and In-Test Notes in one place' },
    trash: { title: 'Trash & Recovery Bin', sub: 'Restore accidentally deleted chapters, tests, attempts, tags, or SRS cards' }
  };

  function switchDashTab(tab) {
    const meta = TAB_TITLES[tab] || TAB_TITLES.setup;
    const tEl = document.getElementById('app-page-title');
    const sEl = document.getElementById('app-page-subtitle');
    if (tEl) tEl.innerText = meta.title;
    if (sEl) sEl.innerText = meta.sub;

    ['setup', 'bank', 'history', 'srs', 'mistakes', 'trash'].forEach(t => {
      const panel = document.getElementById(`dash-panel-${t}`);
      if (panel) panel.classList.toggle('hidden', t !== tab);

      const sideBtn = document.getElementById(`nav-side-${t}`);
      if (sideBtn) {
        if (t === tab) {
          sideBtn.classList.add('bg-indigo-50', 'text-indigo-700', 'font-bold', 'border-indigo-200');
          sideBtn.classList.remove('text-slate-600', 'hover:bg-slate-100', 'border-transparent');
        } else {
          sideBtn.classList.remove('bg-indigo-50', 'text-indigo-700', 'font-bold', 'border-indigo-200');
          sideBtn.classList.add('text-slate-600', 'hover:bg-slate-100', 'border-transparent');
        }
      }

      const mobBtn = document.getElementById(`nav-mob-${t}`);
      if (mobBtn) {
        if (t === tab) {
          mobBtn.classList.add('text-indigo-700', 'font-bold');
          mobBtn.classList.remove('text-slate-500');
        } else {
          mobBtn.classList.remove('text-indigo-700', 'font-bold');
          mobBtn.classList.add('text-slate-500');
        }
      }
    });

    if (tab === 'setup') {
      renderHomeOverview();
      if (window.AppExam && typeof window.AppExam.isExamActive === 'function' && !window.AppExam.isExamActive()) {
        window.AppExam.checkExistingSession();
      }
    }
    if (tab === 'bank') renderFoldersAndTests();
    if (tab === 'history') renderAttemptsHistory();
    if (tab === 'srs') AppSRS.refreshSrsDashboard();
    if (tab === 'mistakes') renderMistakeNotebook();
    if (tab === 'trash') renderTrashBin();
  }

  async function refreshAllDashboardViews() {
    if (window.AppExam && typeof window.AppExam.isExamActive === 'function' && !window.AppExam.isExamActive()) {
      await window.AppExam.checkExistingSession();
    }
    await populateFolderSelects();
    await renderHomeOverview();
    await renderFoldersAndTests();
    await renderAttemptsHistory();
    await AppSRS.refreshSrsDashboard();
    await renderMistakeNotebook();
    await renderTrashBin();
  }
  window.refreshAllDashboardViews = refreshAllDashboardViews;

  async function renderHomeOverview() {
    const tests = await AppDB.getAll('tests');
    const attempts = (await AppDB.getAll('attempts')).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    const due = await AppSRS.getDueCards();

    const avgAcc = attempts.length
      ? Math.round(attempts.reduce((s, a) => s + (a.accuracy || 0), 0) / attempts.length)
      : 0;

    document.getElementById('kpi-tests-count').innerText = tests.length;
    document.getElementById('kpi-attempts-count').innerText = attempts.length;
    document.getElementById('kpi-avg-acc').innerText = attempts.length ? `${avgAcc}%` : '—';
    document.getElementById('kpi-srs-due').innerText = due.length;
    document.getElementById('top-srs-due-count').innerText = due.length;

    const recEl = document.getElementById('home-recent-list');
    if (recEl) {
      if (attempts.length === 0) {
        recEl.innerHTML = `
          <div class="text-center py-6 text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <div class="font-bold text-slate-700 mb-1">No exams taken yet</div>
            <div>Import a JSON/TXT paper or tap <strong>Load 3-Q Demo</strong> to start your first test.</div>
          </div>`;
      } else {
        recEl.innerHTML = attempts.slice(0, 4).map(a => `
          <div class="p-2.5 rounded-xl border border-slate-200 bg-white hover:border-indigo-300 transition flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="font-bold text-xs text-slate-900 truncate">${window.escapeHtml(a.testTitle)}</div>
              <div class="text-[11px] text-slate-500">${window.escapeHtml(a.subject)} &bull; Acc ${a.accuracy}% &bull; ${new Date(a.completedAt).toLocaleDateString()}</div>
            </div>
            <div class="flex items-center gap-2 flex-none">
              <span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 font-extrabold text-xs">${a.score}/${a.maxScore}</span>
              <button onclick="AppUI.openAttemptScorecard('${a.id}')" class="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold">Review</button>
            </div>
          </div>
        `).join('');
      }
    }
  }

  // ---------------- ANKI NESTED FOLDERS TREE ----------------
  function buildFolderTreeList(folders, parentId = null, depth = 0, visited = new Set()) {
    const children = folders
      .filter(f => (f.parentId || null) === parentId && !visited.has(f.id))
      .sort((a, b) => {
        if (a.isChapter && b.isChapter) return (a.chapterNo || 999) - (b.chapterNo || 999);
        return String(a.name).localeCompare(String(b.name));
      });
    let result = [];
    for (const child of children) {
      visited.add(child.id);
      result.push({ folder: child, depth });
      result = result.concat(buildFolderTreeList(folders, child.id, depth + 1, visited));
    }
    return result;
  }

  async function populateFolderSelects() {
    const folders = await AppDB.getAll('folders');
    const ordered = buildFolderTreeList(folders);
    const sel = document.getElementById('test-folder-select');
    if (sel) {
      const prev = sel.value;
      sel.innerHTML = ordered.map(({ folder }) =>
        `<option value="${folder.id}">${window.escapeHtml(AppDB.getFolderPath(folder.id, folders))}</option>`
      ).join('');
      if (prev && folders.some(f => f.id === prev)) sel.value = prev;
    }
  }

  function createNewFolder(parentId = null) {
    openInputModal({
      title: parentId ? 'Create Nested Sub-Folder' : 'Create Root Folder',
      label: parentId ? 'Sub-Folder Name' : 'Folder Name',
      placeholder: parentId ? 'e.g. Mechanics, Rotational Motion' : 'e.g. Physics, Allen Mocks',
      defaultValue: '',
      confirmText: 'Create Folder',
      onConfirm: async (name) => {
        const newId = 'fld_' + Date.now();
        await AppDB.put('folders', {
          id: newId,
          name,
          parentId: parentId || null,
          updatedAt: new Date().toISOString()
        });
        if (parentId) collapsedFolders.delete(parentId);
        activeFolderFilter = newId;
        await refreshAllDashboardViews();
        window.showToast(`Created "${name}"!`, 'success');
      }
    });
  }

  async function renameFolder(id) {
    const folder = await AppDB.get('folders', id);
    if (!folder) return;
    openInputModal({
      title: 'Rename Folder',
      label: 'New Folder Name',
      placeholder: 'Enter folder name',
      defaultValue: folder.name,
      confirmText: 'Rename',
      onConfirm: async (name) => {
        folder.name = name;
        folder.updatedAt = new Date().toISOString();
        await AppDB.put('folders', folder);
        await refreshAllDashboardViews();
        window.showToast(`Renamed to "${name}"`, 'success');
      }
    });
  }

  function deleteFolder(id) {
    openConfirmModal({
      title: 'Move Folder to Trash?',
      message: 'This folder will move to the Trash bin (recoverable anytime). Tests inside remain safe under "All Tests".',
      confirmText: 'Move to Trash',
      danger: true,
      onConfirm: async () => {
        await AppDB.softDelete('folders', id);
        if (activeFolderFilter === id) activeFolderFilter = 'all';
        await refreshAllDashboardViews();
        window.showToast('Folder moved to Trash.', 'info');
      }
    });
  }

  function toggleFolderCollapse(id) {
    if (collapsedFolders.has(id)) collapsedFolders.delete(id);
    else collapsedFolders.add(id);
    renderFoldersAndTests();
  }

  function selectFolderFilter(folderId) {
    activeFolderFilter = folderId;
    renderFoldersAndTests();
  }

  async function moveTestToFolder(testId, newFolderId) {
    const rec = await AppDB.get('tests', testId);
    if (!rec) return;
    rec.folderId = newFolderId;
    rec.updatedAt = new Date().toISOString();
    await AppDB.put('tests', rec);
    await refreshAllDashboardViews();
    window.showToast('Moved test to folder!', 'success');
  }

  // ---------------- IMPORT & SAVE TESTS ----------------
  async function processImportedJSON(parsed, inferredTitle = null) {
    let rawQs = null;
    let meta = {};
    if (Array.isArray(parsed)) rawQs = parsed;
    else if (parsed && Array.isArray(parsed.questions)) {
      rawQs = parsed.questions;
      meta = parsed;
    }
    if (!rawQs || rawQs.length === 0) {
      return window.showToast('Invalid JSON: Expected an array of questions [ ... ].', 'error');
    }

    const titleField = document.getElementById('test-title-input');
    const subjField = document.getElementById('test-subject-input');
    const timerField = document.getElementById('test-timer-input');
    const folderField = document.getElementById('test-folder-select');

    const title = meta.title || inferredTitle || titleField.value.trim() || `Mock Test (${rawQs.length} Qs)`;
    const subject = meta.subject || subjField.value.trim() || 'Physics';
    const duration = parseInt(meta.duration || timerField.value, 10) || 90;
    const folderId = meta.folderId || folderField.value || 'fld_physics';

    titleField.value = title;
    subjField.value = subject;
    timerField.value = duration;

    const normalized = AppExam.normalizeQuestions(rawQs);
    const testId = meta.id || ('test_' + Date.now());
    AppExam.setLoadedQuestions(normalized, { id: testId, folderId, title, subject, duration });

    if (document.getElementById('auto-save-bank-chk').checked) {
      await saveCurrentTestToBank(false);
    } else {
      window.showToast(`Loaded ${normalized.length} questions!`, 'success');
    }
  }

  function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const inferred = file.name.replace(/\.(json|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        await processImportedJSON(JSON.parse(e.target.result.trim()), inferred);
      } catch (err) {
        window.showToast('Invalid JSON inside file!', 'error');
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  async function loadFromTextarea() {
    try {
      const raw = document.getElementById('q-json-input').value.trim();
      if (!raw) return window.showToast('Paste a JSON question array first.', 'warn');
      await processImportedJSON(JSON.parse(raw));
    } catch (e) {
      window.showToast('Invalid JSON format!', 'error');
    }
  }

  async function loadDemoQuestions() {
    await processImportedJSON({
      title: 'Demo Physics - Work, Energy & Power',
      subject: 'Physics',
      folderId: 'fld_physics',
      duration: 15,
      questions: [
        {
          q: 'A particle moves under a force $\\vec{F} = (3\\hat{i} + 4\\hat{j})\\text{ N}$ from origin to $\\vec{r} = (2\\hat{i} + 3\\hat{j})\\text{ m}$. The work done by the force is:',
          options: ['$12\\text{ J}$', '$18\\text{ J}$', '$24\\text{ J}$', '$6\\text{ J}$'],
          correct: 1,
          explanation: '$W = \\vec{F} \\cdot \\vec{r} = (3)(2) + (4)(3) = 6 + 12 = 18\\text{ J}$.'
        },
        {
          q: 'If the linear momentum of a body is increased by $50\\%$, its kinetic energy increases by:',
          options: ['$50\\%$', '$100\\%$', '$125\\%$', '$225\\%$'],
          correct: 2,
          explanation: '$K = \\frac{p^2}{2m} \\Rightarrow \\frac{K_2}{K_1} = (1.5)^2 = 2.25 \\Rightarrow \\Delta K = 125\\%$.'
        },
        {
          q: 'A block of mass $2\\text{ kg}$ is dropped from height $40\\text{ cm}$ onto a spring ($k = 1960\\text{ N/m}$). Maximum compression is ($g = 9.8\\text{ m/s}^2$):',
          options: ['$0.1\\text{ m}$', '$0.2\\text{ m}$', '$0.05\\text{ m}$', '$0.4\\text{ m}$'],
          correct: 0,
          explanation: '$mg(h+x) = \\frac{1}{2}kx^2 \\Rightarrow 19.6(0.4+x) = 980x^2 \\Rightarrow x = 0.1\\text{ m}$.'
        }
      ]
    });
  }

  async function saveCurrentTestToBank(alsoUploadDrive = false) {
    const { questions, meta } = AppExam.getLoadedQuestions();
    if (!questions || questions.length === 0) return window.showToast('Load questions first!', 'warn');
    const title = document.getElementById('test-title-input').value.trim() || meta.title || 'Mock Test';
    const subject = document.getElementById('test-subject-input').value.trim() || meta.subject || 'Physics';
    const duration = parseInt(document.getElementById('test-timer-input').value, 10) || 90;
    const folderId = document.getElementById('test-folder-select').value || meta.folderId || 'fld_physics';
    const id = meta.id || ('test_' + Date.now());

    const rec = {
      id,
      folderId,
      title,
      subject,
      duration,
      questionCount: questions.length,
      questions,
      updatedAt: new Date().toISOString()
    };
    await AppDB.put('tests', rec);
    AppExam.setLoadedQuestions(questions, rec);
    await refreshAllDashboardViews();

    if (alsoUploadDrive) {
      await AppSync.uploadSingleTestToDrive(id);
    } else {
      window.showToast(`Saved "${title}" to folder!`, 'success');
      const cfg = AppDB.getSettings();
      if (cfg.driveUrl && cfg.autoBackupDrive) AppSync.runFullDriveSync(true);
    }
  }

  // ---------------- RENDER NESTED ANKI FOLDERS & TESTS ----------------
  function renderFolderNodesHtml(folders, tests, parentId = null, depth = 0) {
    const children = folders
      .filter(f => (f.parentId || null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (children.length === 0) return '';

    return children.map(f => {
      const subChildren = folders.filter(x => x.parentId === f.id);
      const hasKids = subChildren.length > 0;
      const isCollapsed = collapsedFolders.has(f.id);
      const descIds = AppDB.getDescendantFolderIds(f.id, folders);
      const cnt = tests.filter(t => descIds.has(t.folderId)).length;
      const isActive = activeFolderFilter === f.id;

      return `
        <div class="space-y-1">
          <div style="margin-left:${depth * 16}px" class="flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-xl border text-xs transition ${isActive ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'}">
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              ${hasKids
                ? `<button onclick="AppUI.toggleFolderCollapse('${f.id}')" class="w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 font-bold text-[10px]">${isCollapsed ? '▸' : '▾'}</button>`
                : `<span class="w-5 text-center opacity-40 text-[10px]">•</span>`}
              <button onclick="AppUI.selectFolderFilter('${f.id}')" class="flex-1 text-left truncate font-bold">
                📁 ${window.escapeHtml(f.name)} <span class="opacity-75 font-semibold">(${cnt})</span>
              </button>
            </div>
            <div class="flex items-center gap-1 flex-none">
              <button onclick="AppUI.createNewFolder('${f.id}')" title="Add nested sub-folder" class="px-1.5 py-0.5 rounded text-[10px] font-bold ${isActive ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700'}">+ Sub</button>
              <button onclick="AppUI.renameFolder('${f.id}')" title="Rename folder" class="px-1.5 py-0.5 rounded text-[10px] opacity-75 hover:opacity-100">✎</button>
              <button onclick="AppUI.deleteFolder('${f.id}')" title="Move folder to Trash" class="px-1.5 py-0.5 rounded text-xs opacity-75 hover:opacity-100 hover:text-red-400">&times;</button>
            </div>
          </div>
          ${(!isCollapsed && hasKids) ? renderFolderNodesHtml(folders, tests, f.id, depth + 1) : ''}
        </div>
      `;
    }).join('');
  }

  async function renderFoldersAndTests() {
    if (window.AppLibrary && typeof window.AppLibrary.render === 'function') {
      await window.AppLibrary.render();
      return;
    }
  }

  function refreshLibraryViews() {
    return renderFoldersAndTests();
  }

  async function startSavedTest(id) {
    if (window.AppLibrary && typeof window.AppLibrary.openLaunchModal === 'function') {
      await window.AppLibrary.openLaunchModal(id);
      return;
    }
    const rec = await AppDB.get('tests', id);
    if (!rec) return;
    AppExam.startTest({ questions: rec.questions, meta: rec, mode: 'test' });
  }

  // ---------------- ATTEMPTS HISTORY ----------------
  async function renderAttemptsHistory() {
    const attempts = (await AppDB.getAll('attempts')).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    const drafts = (window.AppDB && typeof AppDB.getActiveDrafts === 'function')
      ? await AppDB.getActiveDrafts()
      : [];
    const badge = document.getElementById('history-count-badge');
    if (badge) badge.innerText = attempts.length + (drafts.length > 0 ? `+${drafts.length}` : '');
    const listEl = document.getElementById('attempt-history-list');
    if (!listEl) return;

    const draftsHtml = drafts.length > 0 ? `
      <div class="space-y-2 pb-3 mb-3 border-b border-slate-200">
        <div class="text-[11px] font-extrabold text-amber-800 uppercase tracking-wide flex items-center gap-1.5">
          <span>⏯ Incomplete Sessions (To Resume)</span>
          <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px]">${drafts.length}</span>
        </div>
        ${drafts.map(d => {
          const total = Array.isArray(d.questions) ? d.questions.length : (d.questionKeys ? d.questionKeys.length : 0);
          const answered = d.ans ? Object.keys(d.ans).filter(k => d.ans[k] !== undefined && d.ans[k] !== null).length : 0;
          const curQ = Math.min(Math.max(1, (Number(d.cur) || 0) + 1), Math.max(1, total));
          const isPractice = AppExam.normalizeMode(d.mode) === 'practice';
          const modeBadge = isPractice
            ? '<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
            : '<span class="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
          const filterBadge = d.filterLabel && d.filterLabel !== 'All Questions'
            ? `<span class="px-2 py-0.5 rounded-md bg-white text-amber-900 border border-amber-200 text-[10px] font-semibold">${window.escapeHtml(d.filterLabel)}</span>`
            : '';
          return `
            <div class="p-3.5 border border-amber-300 rounded-2xl bg-amber-50/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-bold text-sm text-amber-950 truncate">${window.escapeHtml(d.title || 'Mock Test')}</span>
                  ${modeBadge}
                  ${filterBadge}
                </div>
                <div class="text-xs text-amber-900 mt-1">
                  Q<strong>${curQ}/${total}</strong> &bull; <strong>${answered}</strong> answered &bull; Saved ${d.updatedAt ? new Date(d.updatedAt).toLocaleString() : 'recently'}
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5 flex-none">
                <button onclick="AppExam.resumeDraft('${d.id}')" class="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-extrabold shadow-xs">▶ Resume</button>
                <button onclick="AppExam.discardDraft('${d.id}')" class="px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-amber-300 rounded-lg text-xs font-bold">Discard</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    if (attempts.length === 0) {
      listEl.innerHTML = draftsHtml + `<div class="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white">No completed exams yet. Submit a test or finish a Practice session to view scorecards, negative-marking analysis, and targeted reattempts.</div>`;
      return;
    }

    listEl.innerHTML = draftsHtml + attempts.map(a => {
      const isPractice = AppExam.normalizeMode(a.mode) === 'practice';
      const modeBadge = isPractice
        ? '<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
        : '<span class="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
      const filterBadge = a.filterLabel && a.filterLabel !== 'All Questions'
        ? `<span class="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">${window.escapeHtml(a.filterLabel)}</span>`
        : '';
      const displayTitle = a.attemptName ? `${a.testTitle} — ${a.attemptName}` : a.testTitle;
      return `
        <div class="p-3.5 border border-slate-200 rounded-2xl bg-white hover:border-indigo-300 transition shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-bold text-sm text-slate-900 truncate">${window.escapeHtml(displayTitle)}</span>
              ${modeBadge}
              ${filterBadge}
              <span class="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 font-extrabold text-xs">${a.score} / ${a.maxScore}</span>
              <span class="px-2 py-0.5 rounded-md bg-red-50 text-red-700 text-[10px] font-bold">-${a.wrong} neg</span>
            </div>
            <div class="text-xs text-slate-500 mt-1">
              Correct: <strong class="text-emerald-700">${a.correct}</strong> &bull; Wrong: <strong class="text-red-600">${a.wrong}</strong> &bull; Acc: <strong class="text-slate-800">${a.accuracy}%</strong> &bull; ${new Date(a.completedAt).toLocaleString()}
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5 flex-none">
            <button onclick="AppLibrary.renameAttempt('${a.id}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold">✎ Rename</button>
            <button onclick="AppUI.openAttemptScorecard('${a.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs">Analysis</button>
            <button onclick="AppSync.uploadSingleResultToDrive('${a.id}')" class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold">Drive</button>
            <button onclick="AppUI.trashItem('attempts', '${a.id}')" class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-xs font-semibold">Trash</button>
          </div>
        </div>
      `;
    }).join('');
  }

  async function openAttemptScorecard(id) {
    const rec = await AppDB.get('attempts', id);
    if (rec) AppExam.openSavedAttempt(rec);
  }

  // ---------------- MISTAKE NOTEBOOK ----------------
  function setMistakeFilter(f) {
    mistakeFilter = f;
    ['all', 'starred', 'wrong', 'noted'].forEach(key => {
      const b = document.getElementById(`mfilt-${key}`);
      if (!b) return;
      if (key === f) {
        b.classList.add('bg-slate-900', 'text-white', 'border-slate-900');
        b.classList.remove('bg-white', 'text-slate-700', 'border-slate-200');
      } else {
        b.classList.remove('bg-slate-900', 'text-white', 'border-slate-900');
        b.classList.add('bg-white', 'text-slate-700', 'border-slate-200');
      }
    });
    renderMistakeNotebook();
  }

  async function renderMistakeNotebook() {
    const attempts = await AppDB.getAll('attempts');
    const items = [];
    const seen = new Set();

    attempts.sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '')).forEach(att => {
      (att.questions || []).forEach((q, idx) => {
        const myAns = att.ans ? att.ans[idx] : undefined;
        const isWrong = myAns !== undefined && myAns !== q.correct;
        const isStarred = !!(att.stars && att.stars[idx]);
        const note = (att.notes && att.notes[idx] || '').trim();
        if (!isWrong && !isStarred && !note) return;

        const key = `${att.testId}_${idx}`;
        if (seen.has(key)) return;
        seen.add(key);

        if (mistakeFilter === 'starred' && !isStarred) return;
        if (mistakeFilter === 'wrong' && !isWrong) return;
        if (mistakeFilter === 'noted' && !note) return;

        items.push({ att, q, idx, myAns, isWrong, isStarred, note, timeSec: att.timeSpent?.[idx] || 0 });
      });
    });

    const badge = document.getElementById('mistakes-count-badge');
    if (badge) badge.innerText = items.length;

    const container = document.getElementById('mistake-notebook-list');
    if (!container) return;

    if (items.length === 0) {
      container.innerHTML = `<div class="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white">No items match this filter yet. Any ★ Starred question, Wrong answer, or In-Test Note appears here automatically.</div>`;
      return;
    }

    window._mistakeCache = items;
    container.innerHTML = items.map((it, mIdx) => {
      const preview = (it.q.text || '').replace(/<[^>]+>/g, '').slice(0, 150);
      return `
        <div class="p-3.5 border border-slate-200 rounded-2xl bg-white space-y-2 shadow-xs">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${it.isStarred ? '<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">★ Starred</span>' : ''}
              ${it.isWrong ? '<span class="px-2 py-0.5 rounded-md bg-red-100 text-red-800 text-[10px] font-bold">Wrong</span>' : ''}
              <span class="text-xs font-bold text-indigo-900">${window.escapeHtml(it.att.subject)}</span>
              <span class="text-[11px] text-slate-500">&bull; ${window.escapeHtml(it.att.testTitle)} (Q${it.idx + 1})</span>
            </div>
            <span class="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded">${it.timeSec}s</span>
          </div>
          <div class="text-xs sm:text-sm text-slate-800">${window.escapeHtml(preview)}...</div>
          ${it.note ? `<div class="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900"><strong>📝 Note:</strong> ${window.escapeHtml(it.note)}</div>` : ''}
          <div class="flex flex-wrap gap-1.5 pt-1">
            <button onclick="AppUI.enrollMistakeToSrs(${mIdx})" class="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-xs font-bold">🔁 Add to SRS</button>
            <button onclick="AppUI.copyMistakeForGemini(${mIdx})" class="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-xs font-bold">🤖 Copy for Gemini</button>
            <button onclick="AppUI.openAttemptScorecard('${it.att.id}')" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold">Open Test</button>
          </div>
        </div>
      `;
    }).join('');
    if (window.renderMath) window.renderMath(container);
  }

  async function enrollMistakeToSrs(mIdx) {
    const it = window._mistakeCache?.[mIdx];
    if (!it) return;
    await AppSRS.enrollQuestion({
      testId: it.att.testId,
      testTitle: it.att.testTitle,
      subject: it.att.subject,
      folderId: it.att.folderId,
      qIndex: it.idx,
      question: it.q,
      lastTimeSec: it.timeSec,
      note: it.note
    });
    window.showToast('Added to NEET SRS Speed Deck!', 'success');
  }

  function copyMistakeForGemini(mIdx) {
    const it = window._mistakeCache?.[mIdx];
    if (!it) return;
    AppAI.copyQuestionForGemini(it.q, it.myAns, it.timeSec, it.note);
  }

  function drillAllMistakes(mode = 'practice') {
    const items = window._mistakeCache || [];
    if (items.length === 0) return window.showToast('No questions in current Mistake Notebook filter.', 'warn');
    AppExam.startTest({
      questions: items.map(i => i.q),
      meta: {
        id: 'mistake_drill_' + Date.now(),
        folderId: 'fld_fullmocks',
        title: `Mistake Notebook Drill (${mistakeFilter.toUpperCase()})`,
        subject: 'Mixed Revision',
        duration: Math.max(5, Math.ceil(items.length * 1.5)),
        mode
      }
    });
  }

  // ---------------- SOFT-DELETE TRASH BIN ----------------
  async function trashItem(storeName, id) {
    await AppDB.softDelete(storeName, id);
    await refreshAllDashboardViews();
    window.showToast('Moved to Trash (restore anytime).', 'info');
  }

  async function renderTrashBin() {
    const trashedFolders = (await AppDB.getTrashed('folders')).map(x => ({ ...x, _store: 'folders', _label: `${x.isChapter ? '📖 Chapter' : '📁 Folder'}: ${x.name}` }));
    const trashedTests = (await AppDB.getTrashed('tests')).map(x => ({ ...x, _store: 'tests', _label: `📄 Test: ${x.title}` }));
    const trashedAttempts = (await AppDB.getTrashed('attempts')).map(x => ({ ...x, _store: 'attempts', _label: `📊 Attempt: ${x.testTitle} (${x.score}/${x.maxScore})` }));
    const trashedSrs = (await AppDB.getTrashed('srs')).map(x => ({ ...x, _store: 'srs', _label: `🔁 SRS Card: ${x.testTitle} (Q${(x.qIndex || 0) + 1})` }));
    const trashedTags = (await AppDB.getTrashed('tags')).map(x => ({ ...x, _store: 'tags', _label: `🏷 Tag: ${x.name}` }));
    const all = [...trashedFolders, ...trashedTests, ...trashedAttempts, ...trashedSrs, ...trashedTags];

    const badge = document.getElementById('trash-count-badge');
    if (badge) badge.innerText = all.length;

    const listEl = document.getElementById('trash-bin-list');
    if (!listEl) return;
    if (all.length === 0) {
      listEl.innerHTML = `<div class="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white">Trash is empty. Deleted items stay here safely so accidental taps never wipe your history.</div>`;
      return;
    }

    listEl.innerHTML = all.map(item => `
      <div class="p-3 border border-slate-200 rounded-xl bg-white flex items-center justify-between gap-2 text-xs">
        <div class="min-w-0">
          <div class="font-bold text-slate-800 truncate">${window.escapeHtml(item._label)}</div>
          <div class="text-[10px] text-slate-500">Deleted ${new Date(item.deletedAt).toLocaleString()}</div>
        </div>
        <div class="flex gap-1.5 flex-none">
          <button onclick="AppUI.restoreTrashed('${item._store}', '${item.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs">Restore</button>
          <button onclick="AppUI.hardDeleteTrashed('${item._store}', '${item.id}')" class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg font-semibold text-xs">Erase</button>
        </div>
      </div>
    `).join('');
  }

  async function restoreTrashed(storeName, id) {
    await AppDB.restore(storeName, id);
    if (window.AppTags) await AppTags.refreshCache();
    await refreshAllDashboardViews();
    window.showToast('Restored from Trash!', 'success');
  }

  function hardDeleteTrashed(storeName, id) {
    openConfirmModal({
      title: 'Erase Permanently?',
      message: 'This will remove the item from this device permanently. (Any cloud Google Drive backup remains safe.)',
      confirmText: 'Erase Permanently',
      danger: true,
      onConfirm: async () => {
        await AppDB.hardDelete(storeName, id);
        await refreshAllDashboardViews();
        window.showToast('Permanently erased from device.', 'info');
      }
    });
  }

  // ---------------- SYNC & SETTINGS MODAL ----------------
  function openSyncModal(tab = 'wifi') {
    loadSettingsInputs();
    AppSync.refreshSyncModalUI();
    document.getElementById('sync-modal').classList.remove('hidden');
    switchSyncTab(tab);
  }

  function closeSyncModal() {
    document.getElementById('sync-modal').classList.add('hidden');
  }

  function switchSyncTab(tab) {
    ['wifi', 'drive', 'settings'].forEach(t => {
      document.getElementById(`sync-panel-${t}`).classList.toggle('hidden', t !== tab);
      const btn = document.getElementById(`sync-tab-${t}`);
      if (t === tab) {
        btn.classList.add('border-emerald-700', 'text-emerald-900', 'bg-white');
        btn.classList.remove('border-transparent', 'text-slate-600');
      } else {
        btn.classList.remove('border-emerald-700', 'text-emerald-900', 'bg-white');
        btn.classList.add('border-transparent', 'text-slate-600');
      }
    });
  }

  function saveAppSettings() {
    const paceTargetSec = Math.max(15, parseInt(document.getElementById('set-pace-target').value, 10) || 60);
    const autoEnrollWrongSrs = document.getElementById('set-auto-srs-wrong').checked;
    const autoEnrollSlowSrs = document.getElementById('set-auto-srs-slow').checked;
    const srsAgainMins = Math.max(1, parseInt(document.getElementById('set-srs-again-mins').value, 10) || 10);
    const srsHardDays = Math.max(1, parseInt(document.getElementById('set-srs-hard-days').value, 10) || 3);
    const srsGoodDays = Math.max(1, parseInt(document.getElementById('set-srs-good-days').value, 10) || 7);
    const srsEasyDays = Math.max(1, parseInt(document.getElementById('set-srs-easy-days').value, 10) || 15);
    const srsEaseMult = Math.max(1.2, parseFloat(document.getElementById('set-srs-ease-mult').value) || 2.3);
    const srsMaxDays = Math.max(7, parseInt(document.getElementById('set-srs-max-days').value, 10) || 60);
    const geminiApiKey = document.getElementById('set-gemini-key').value.trim();

    AppDB.saveSettings({
      paceTargetSec,
      autoEnrollWrongSrs,
      autoEnrollSlowSrs,
      srsAgainMins,
      srsHardDays,
      srsGoodDays,
      srsEasyDays,
      srsEaseMult,
      srsMaxDays,
      geminiApiKey
    });
    AppSRS.refreshSrsDashboard();
    window.showToast('Anki SRS intervals & preferences saved!', 'success');
  }

  function returnToDashboard(tab = 'bank') {
    document.getElementById('results-screen').classList.add('hidden');
    document.getElementById('interactive-review-screen').classList.add('hidden');
    document.getElementById('setup-screen').classList.remove('hidden');
    switchDashTab(tab);
  }

  window.addEventListener('DOMContentLoaded', init);

  return {
    switchDashTab,
    triggerPwaInstall,
    openInputModal,
    closeInputModal,
    submitInputModal,
    openConfirmModal,
    closeConfirmModal,
    submitConfirmModal,
    createNewFolder,
    renameFolder,
    deleteFolder,
    toggleFolderCollapse,
    selectFolderFilter,
    moveTestToFolder,
    handleFileUpload,
    loadFromTextarea,
    loadDemoQuestions,
    saveCurrentTestToBank,
    startSavedTest,
    openAttemptScorecard,
    setMistakeFilter,
    enrollMistakeToSrs,
    copyMistakeForGemini,
    drillAllMistakes,
    trashItem,
    restoreTrashed,
    hardDeleteTrashed,
    openSyncModal,
    closeSyncModal,
    switchSyncTab,
    saveAppSettings,
    returnToDashboard,
    renderFoldersAndTests,
    refreshLibraryViews
  };
})();
