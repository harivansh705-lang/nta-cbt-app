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
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
    setVal('candidate-name-input', cfg.candidateName || 'CANDIDATE 101');
    setVal('set-pace-target', cfg.paceTargetSec || 60);
    setChk('set-auto-srs-wrong', cfg.autoEnrollWrongSrs !== false);
    setChk('set-auto-srs-slow', !!cfg.autoEnrollSlowSrs);
    setVal('set-srs-again-mins', cfg.srsAgainMins || 10);
    setVal('set-srs-hard-days', cfg.srsHardDays || 3);
    setVal('set-srs-good-days', cfg.srsGoodDays || 7);
    setVal('set-srs-easy-days', cfg.srsEasyDays || 15);
    setVal('set-srs-ease-mult', cfg.srsEaseMult || 2.3);
    setVal('set-srs-max-days', cfg.srsMaxDays || 60);
    setVal('set-srs-algo', cfg.srsAlgorithm || 'classic');
    setVal('set-srs-daily-cap', cfg.srsDailyCap || 0);
    setVal('set-neet-date', cfg.neetExamDate || '2027-05-02');
    setVal('set-daily-goal', cfg.dailyGoalQs || 60);
    setVal('set-theme-select', (window.AppTheme && AppTheme.getTheme()) || cfg.theme || 'light');
    setChk('set-keep-light-exam', cfg.keepLightExam !== false);
    setVal('set-gemini-key', cfg.geminiApiKey || '');
  }

  async function init() {
    const isNativeCapacitor = !!(
      window.Capacitor &&
      (typeof window.Capacitor.isNativePlatform === 'function'
        ? window.Capacitor.isNativePlatform()
        : (typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() !== 'web'))
    );

    if (isNativeCapacitor) {
      // Never let a Service Worker cache mask Capgo OTA bundles inside the native APK.
      try {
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
      } catch (e) {}
    } else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // Offline-safe background OTA check for Capacitor Android
    if (window.AppOTA) {
      window.AppOTA.notifyReady();
      setTimeout(() => { window.AppOTA.checkForUpdate(); }, 1500);
    }

    try { if (window.AppTheme) AppTheme.init(); } catch (e) { console.error('Theme init failed:', e); }
    try { await AppDB.ensureDefaultFolders(); } catch (e) { console.error('Folder init failed:', e); }
    try { if (window.AppTags) await AppTags.refreshCache(); } catch (e) { console.error('Tag init failed:', e); }
    try { loadSettingsInputs(); } catch (e) { console.error('Settings load failed:', e); }

    const inputField = document.getElementById('input-modal-field');
    if (inputField) {
      inputField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitInputModal(); }
        if (e.key === 'Escape') closeInputModal();
      });
    }

    // Global Ctrl/Cmd + K shortcut for offline question search
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.AppTools) AppTools.openSearch();
      } else if (e.key === 'Escape') {
        if (window.AppTools) {
          AppTools.closeSearch();
          AppTools.closeShortcuts();
        }
      }
    });

    try { await AppExam.checkExistingSession(); } catch (e) { console.error('Session check failed:', e); }
    try { AppSync.initElectronSyncListener(); } catch (e) { console.error('Electron sync init failed:', e); }
    try { await AppSync.refreshSyncModalUI(); } catch (e) { console.error('Sync UI refresh failed:', e); }
    try { await refreshAllDashboardViews(); } catch (e) { console.error('Dashboard refresh failed:', e); }
    try { switchDashTab('setup'); } catch (e) { console.error('Tab switch failed:', e); }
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
    const safeRun = async (label, fn) => {
      try { await fn(); } catch (e) { console.error(`Dashboard refresh (${label}) failed:`, e); }
    };
    if (window.AppExam && typeof window.AppExam.isExamActive === 'function' && !window.AppExam.isExamActive()) {
      await safeRun('session', () => window.AppExam.checkExistingSession());
    }
    await safeRun('folders', populateFolderSelects);
    await safeRun('home', renderHomeOverview);
    await safeRun('library', renderFoldersAndTests);
    await safeRun('history', renderAttemptsHistory);
    await safeRun('srs', () => AppSRS.refreshSrsDashboard());
    await safeRun('mistakes', renderMistakeNotebook);
    await safeRun('trash', renderTrashBin);
  }
  window.refreshAllDashboardViews = refreshAllDashboardViews;

  async function renderHomeOverview() {
    const folders = await AppDB.getAll('folders');
    const tests = await AppDB.getAll('tests');
    const attempts = (await AppDB.getAll('attempts')).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    const drafts = AppDB.getActiveDrafts ? await AppDB.getActiveDrafts() : [];
    const srsAll = await AppDB.getAll('srs');
    const due = await AppSRS.getDueCards();
    const cfg = AppDB.getSettings();

    const avgAcc = attempts.length
      ? Math.round(attempts.reduce((s, a) => s + (a.accuracy || 0), 0) / attempts.length)
      : 0;

    document.getElementById('kpi-tests-count').innerText = tests.length;
    document.getElementById('kpi-attempts-count').innerText = attempts.length;
    document.getElementById('kpi-avg-acc').innerText = attempts.length ? `${avgAcc}%` : '—';
    document.getElementById('kpi-srs-due').innerText = due.length;
    document.getElementById('top-srs-due-count').innerText = due.length;

    // NEET Countdown, Daily Goal & Streak Heatmap
    if (window.AppAnalytics) {
      const examDate = cfg.neetExamDate || '2027-05-02';
      const daysLeft = AppAnalytics.getDaysToNeet(examDate);
      const daysEl = document.getElementById('home-neet-days');
      if (daysEl) daysEl.innerText = daysLeft !== null ? (daysLeft >= 0 ? daysLeft : 0) : '—';
      const dateLbl = document.getElementById('home-neet-date-label');
      if (dateLbl) {
        const dt = new Date(`${examDate}T00:00:00`);
        dateLbl.innerText = !Number.isNaN(dt.getTime())
          ? `Target: ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
          : 'Set Exam Date';
      }
      const homeDateInp = document.getElementById('home-neet-date-input');
      if (homeDateInp && homeDateInp.value !== examDate) homeDateInp.value = examDate;

      const goal = Math.max(10, parseInt(cfg.dailyGoalQs, 10) || 60);
      const activity = AppAnalytics.computeStudyActivity(attempts, drafts, srsAll);
      const pct = Math.min(100, Math.round((activity.todayCount / goal) * 100));
      const gTxt = document.getElementById('home-daily-goal-text');
      const gBar = document.getElementById('home-daily-goal-bar');
      const sEl = document.getElementById('home-streak-days');
      if (gTxt) gTxt.innerText = `${activity.todayCount} / ${goal} Qs (${pct}%)`;
      if (gBar) gBar.style.width = `${pct}%`;
      if (sEl) sEl.innerText = `${activity.streak} day${activity.streak === 1 ? '' : 's'}`;

      // Score & Accuracy Trend chart on Home
      const trendEl = document.getElementById('home-trend-chart');
      if (trendEl) trendEl.innerHTML = AppAnalytics.renderTrendSvg(attempts);

      // Weakest Chapters card (top 3 lowest accuracy chapters with at least 1 solved question)
      const weakEl = document.getElementById('home-weak-chapters');
      if (weakEl) {
        const chStats = [];
        for (const f of folders) {
          if (!f.isChapter || f.deletedAt) continue;
          const chTests = tests.filter(t => t.folderId === f.id);
          if (chTests.length === 0) continue;
          const m = AppAnalytics.computeChapterMastery(chTests, attempts);
          if (m.acc !== null && m.acc < 85) {
            chStats.push({ ch: f, m });
          }
        }
        chStats.sort((a, b) => a.m.acc - b.m.acc);
        if (chStats.length === 0) {
          weakEl.innerHTML = `<div class="text-xs text-slate-500 py-3 text-center">Take a chapter test to surface weak chapters automatically.</div>`;
        } else {
          weakEl.innerHTML = chStats.slice(0, 3).map(({ ch, m }) => `
            <button onclick="AppUI.openWeakChapter('${ch.parentId}', '${ch.id}')" class="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:border-rose-300 bg-slate-50/70 transition space-y-1">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-bold text-slate-800 truncate">${ch.chapterNo ? `${ch.chapterNo}. ` : ''}${window.escapeHtml(ch.name)}</span>
                <span class="font-extrabold flex-none ${m.acc < 50 ? 'text-red-600' : 'text-amber-700'}">${m.acc}%</span>
              </div>
              ${AppAnalytics.renderMasteryBarHtml(m, true)}
            </button>
          `).join('');
        }
      }
    }

    const recEl = document.getElementById('home-recent-list');
    if (recEl) {
      if (attempts.length === 0) {
        recEl.innerHTML = `
          <div class="text-center py-6 text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <div class="font-bold text-slate-700 mb-1">No exams taken yet</div>
            <div>Tap <strong>+ Import Paper</strong> or open <strong>Library</strong> to start your first test.</div>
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

  function openWeakChapter(subjectId, chapterId) {
    switchDashTab('bank');
    if (window.AppLibrary) {
      if (subjectId) AppLibrary.selectSubject(subjectId);
      AppLibrary.openChapter(chapterId);
    }
  }

  function openQuickImportModal() {
    document.getElementById('quick-import-modal')?.classList.remove('hidden');
  }

  function closeQuickImportModal() {
    document.getElementById('quick-import-modal')?.classList.add('hidden');
  }

  function openTrashFromSettings() {
    closeSyncModal();
    switchDashTab('trash');
  }

  // ---------------- FOLDER SELECT HELPERS ----------------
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

    const hdrEl = document.getElementById('history-analytics-header');
    if (hdrEl && window.AppAnalytics) {
      const errAgg = AppAnalytics.aggregateErrorReasons(attempts);
      const errPills = errAgg.total > 0
        ? AppAnalytics.ERROR_REASONS.filter(er => errAgg.counts[er.id] > 0)
            .map(er => `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold border ${er.bg}">${er.label}: ${errAgg.counts[er.id]}</span>`).join('')
        : `<span class="text-[11px] text-slate-500">Tag missed questions inside any Scorecard to track error patterns.</span>`;
      hdrEl.innerHTML = attempts.length > 0 ? `
        <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
          <div class="font-extrabold text-xs sm:text-sm text-slate-900">📈 Overall Score &amp; Accuracy Trend</div>
          ${AppAnalytics.renderTrendSvg(attempts)}
          <div class="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <span class="text-[10px] font-extrabold text-slate-500 uppercase mr-1">Error Patterns:</span>
            ${errPills}
          </div>
        </div>
      ` : '';
    }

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

  function printMistakeBooklet() {
    if (!window.AppTools) return;
    const items = (window._mistakeCache || []).map(it => ({
      question: it.q,
      sourceTitle: `${it.att.subject} • ${it.att.testTitle} (Q${it.idx + 1})`,
      metaLabel: `${it.isStarred ? '★ ' : ''}${it.isWrong ? 'Wrong' : 'Review'}`,
      note: it.note || ''
    }));
    AppTools.printBooklet('Mistake & Revision Booklet', items);
  }

  function saveAppSettings() {
    const getVal = (id, fallback) => { const el = document.getElementById(id); return el ? el.value : fallback; };
    const getChk = (id, fallback) => { const el = document.getElementById(id); return el ? el.checked : fallback; };
    const paceTargetSec = Math.max(15, parseInt(getVal('set-pace-target', 60), 10) || 60);
    const autoEnrollWrongSrs = getChk('set-auto-srs-wrong', true);
    const autoEnrollSlowSrs = getChk('set-auto-srs-slow', false);
    const srsAgainMins = Math.max(1, parseInt(getVal('set-srs-again-mins', 10), 10) || 10);
    const srsHardDays = Math.max(1, parseInt(getVal('set-srs-hard-days', 3), 10) || 3);
    const srsGoodDays = Math.max(1, parseInt(getVal('set-srs-good-days', 7), 10) || 7);
    const srsEasyDays = Math.max(1, parseInt(getVal('set-srs-easy-days', 15), 10) || 15);
    const srsEaseMult = Math.max(1.2, parseFloat(getVal('set-srs-ease-mult', 2.3)) || 2.3);
    const srsMaxDays = Math.max(7, parseInt(getVal('set-srs-max-days', 60), 10) || 60);
    const srsAlgorithm = getVal('set-srs-algo', 'classic') === 'fsrs' ? 'fsrs' : 'classic';
    const srsDailyCap = Math.max(0, parseInt(getVal('set-srs-daily-cap', 0), 10) || 0);
    const neetExamDate = String(getVal('set-neet-date', '2027-05-02')).trim();
    const dailyGoalQs = Math.max(10, parseInt(getVal('set-daily-goal', 60), 10) || 60);
    const theme = getVal('set-theme-select', 'light') === 'dark' ? 'dark' : 'light';
    const keepLightExam = getChk('set-keep-light-exam', true);
    const geminiApiKey = String(getVal('set-gemini-key', '')).trim();

    const prevDate = AppDB.getSettings().neetExamDate || '2027-05-02';
    const nextPatch = {
      paceTargetSec,
      autoEnrollWrongSrs,
      autoEnrollSlowSrs,
      srsAgainMins,
      srsHardDays,
      srsGoodDays,
      srsEasyDays,
      srsEaseMult,
      srsMaxDays,
      srsAlgorithm,
      srsDailyCap,
      neetExamDate,
      dailyGoalQs,
      theme,
      keepLightExam,
      geminiApiKey
    };
    if (neetExamDate && neetExamDate !== prevDate) {
      nextPatch.neetExamDateUpdatedAt = new Date().toISOString();
    }
    AppDB.saveSettings(nextPatch);
    if (window.AppTheme) {
      AppTheme.setTheme(theme);
      AppTheme.setKeepLightExam(keepLightExam);
    }
    AppSRS.refreshSrsDashboard();
    renderHomeOverview();
    window.showToast('Preferences, goals & SRS settings saved!', 'success');
  }

  function toggleExamDateEditor() {
    const wrap = document.getElementById('home-neet-date-editor');
    if (!wrap) return;
    const willOpen = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      const inp = document.getElementById('home-neet-date-input');
      if (inp) {
        inp.value = AppDB.getSettings().neetExamDate || '2027-05-02';
        inp.focus();
      }
    }
  }

  function saveExamDate(val) {
    const raw = String(val || document.getElementById('home-neet-date-input')?.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return window.showToast('Please select a valid exam date.', 'warn');
    }
    AppDB.saveSettings({
      neetExamDate: raw,
      neetExamDateUpdatedAt: new Date().toISOString()
    });
    const setInp = document.getElementById('set-neet-date');
    if (setInp) setInp.value = raw;
    const wrap = document.getElementById('home-neet-date-editor');
    if (wrap) wrap.classList.add('hidden');
    renderHomeOverview();
    const dt = new Date(`${raw}T00:00:00`);
    window.showToast(`Exam date updated to ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}!`, 'success');
  }

  let updateCheckBusy = false;
  async function checkForAppUpdates() {
    if (updateCheckBusy) return;
    if (!window.AppOTA || typeof AppOTA.manualCheckForUpdate !== 'function') {
      return window.showToast('Update checker unavailable right now.', 'warn');
    }
    updateCheckBusy = true;
    const topBtn = document.getElementById('top-update-btn');
    const topIcon = document.getElementById('top-update-icon');
    const setBtn = document.getElementById('settings-update-btn');
    const statusBox = document.getElementById('ota-manual-status');

    const applyStatus = ({ state, message }) => {
      if (topBtn) topBtn.disabled = (state === 'checking' || state === 'updating' || state === 'reloading');
      if (setBtn) {
        setBtn.disabled = (state === 'checking' || state === 'updating' || state === 'reloading');
        setBtn.innerText = state === 'checking' ? 'Checking...' : state === 'updating' ? 'Downloading...' : state === 'reloading' ? 'Reloading...' : '↻ Check for Updates';
      }
      if (topIcon) {
        topIcon.classList.toggle('animate-spin', state === 'checking' || state === 'updating' || state === 'reloading');
      }
      if (statusBox) {
        const cls = state === 'uptodate' || state === 'reloading' || state === 'ready'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : state === 'offline' || state === 'error'
            ? 'bg-amber-50 border-amber-300 text-amber-900'
            : 'bg-indigo-50 border-indigo-200 text-indigo-800';
        statusBox.className = `p-2.5 rounded-xl border text-xs font-semibold ${cls}`;
        statusBox.innerText = message;
        statusBox.classList.remove('hidden');
      }
    };

    try {
      const res = await AppOTA.manualCheckForUpdate(applyStatus);
      const toastType = (res && (res.state === 'uptodate' || res.state === 'reloading' || res.state === 'ready'))
        ? 'success'
        : (res && (res.state === 'offline' || res.state === 'error')) ? 'warn' : 'info';
      if (res && res.state === 'uptodate') window.showToast(`You're up to date (${res.version}).`, 'success');
      else if (res && res.state === 'offline') window.showToast(res.message || 'Offline — could not check updates.', 'warn');
      else if (res && res.state === 'error') window.showToast(res.message || 'Update check failed.', 'warn');
      else if (res && res.state === 'ready') window.showToast(`Update v${res.version} ready after your exam.`, 'info');
      else if (res && res.state === 'reloading') window.showToast(`Updating to v${res.version} & reloading...`, toastType);
    } finally {
      updateCheckBusy = false;
      if (topBtn) topBtn.disabled = false;
      if (topIcon) topIcon.classList.remove('animate-spin');
      if (setBtn && setBtn.innerText !== 'Reloading...') {
        setBtn.disabled = false;
        setBtn.innerText = '↻ Check for Updates';
      }
    }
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
    openWeakChapter,
    openQuickImportModal,
    closeQuickImportModal,
    openTrashFromSettings,
    toggleExamDateEditor,
    saveExamDate,
    checkForAppUpdates,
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
    printMistakeBooklet,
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
