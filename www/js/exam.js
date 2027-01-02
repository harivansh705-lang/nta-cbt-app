// =====================================================================
// MODULE 5: exam.js — Authentic NTA CBT Engine, Smart Reattempt & Review
// =====================================================================
window.AppExam = (() => {
  const SESSION_KEY = 'NTA_CBT_AIR1_ACTIVE_SESSION';
  const PORTAL_ZOOM_KEY = 'NTA_CBT_PORTAL_ZOOM';
  const ZOOM_MIN = 0.6;
  const ZOOM_MAX = 3.0;
  const ZOOM_STEP = 0.15;

  let QUESTIONS_DATA = [];
  let ACTIVE_META = {
    id: null,
    sourceTestId: null,
    folderId: 'fld_physics',
    subjectId: 'fld_physics',
    chapterId: null,
    classLevel: null,
    title: 'Custom Mock Test',
    subject: 'Physics',
    duration: 90,
    mode: 'test', // 'test' | 'practice' (legacy 'exam'/'tutor' accepted)
    attemptName: '',
    filterLabel: 'All Questions'
  };
  let LAST_ATTEMPT = null;
  let timerInterval = null;
  let lastIdbDraftSaveAt = 0;
  let bannerDraftId = null;
  let portalZoom = loadSavedZoom();

  function loadSavedZoom() {
    try {
      const v = parseFloat(localStorage.getItem(PORTAL_ZOOM_KEY));
      if (Number.isFinite(v) && v >= ZOOM_MIN && v <= ZOOM_MAX) return Math.round(v * 100) / 100;
    } catch (e) {}
    return 1.0;
  }

  let state = {
    isStarted: false,
    isPaused: false,
    isFinished: false,
    draftId: null,
    cur: 0,
    remTime: 5400,
    ans: {},
    stat: {},
    timeSpent: {},
    stars: {},
    notes: {},
    srsFlags: {},
    tutorChecked: {},
    eliminated: {},
    answerChanges: [],
    errorReasons: {},
    candidate: 'CANDIDATE 101',
    meta: null
  };

  let reviewData = { all: [], correct: [], incorrect: [], skipped: [], starred: [], marked: [] };
  let currentReviewFilter = 'all';
  let currentReviewQIdx = 0;

  function normalizeMode(m) {
    if (m === 'practice' || m === 'tutor') return 'practice';
    return 'test';
  }

  function normalizeQuestions(arr, sourceCtx = null) {
    const ctx = sourceCtx || {};
    return (arr || []).map((q, i) => {
      const text = q.q || q.text || 'Untitled Question';
      const existingMeta = q._meta || {};
      const srcTestId = existingMeta.sourceTestId || ctx.sourceTestId || ctx.id || 'custom';
      const srcQIdx = existingMeta.sourceQIndex !== undefined ? existingMeta.sourceQIndex : i;
      const qKey = existingMeta.qKey || (window.AppDB && AppDB.makeQuestionKey
        ? AppDB.makeQuestionKey(srcTestId, srcQIdx, text)
        : `qk_${srcTestId}_${srcQIdx}`);
      const askedCount = (window.AppDB && typeof AppDB.parseAskedCount === 'function')
        ? AppDB.parseAskedCount({ ...q, text, _meta: existingMeta })
        : (existingMeta.askedCount ?? null);
      return {
        id: i + 1,
        text,
        image: q.image || null,
        svg: q.svg || null,
        options: Array.isArray(q.options) ? q.options : [],
        correct: typeof q.correct === 'number' ? q.correct : 0,
        solution: q.explanation || q.solution || 'No explanation provided.',
        askedCount,
        _meta: {
          qKey,
          sourceTestId: srcTestId,
          sourceQIndex: srcQIdx,
          sourceTitle: existingMeta.sourceTitle || ctx.title || 'Mock Test',
          subjectId: existingMeta.subjectId || ctx.subjectId || null,
          chapterId: existingMeta.chapterId || ctx.chapterId || null,
          classLevel: existingMeta.classLevel !== undefined ? existingMeta.classLevel : (ctx.classLevel ?? null),
          askedCount
        }
      };
    });
  }

  function getQuestionTagPayload(q, fallbackIdx = 0) {
    const m = (q && q._meta) || {};
    const testId = m.sourceTestId || ACTIVE_META.sourceTestId || ACTIVE_META.id || 'custom';
    const sourceQIndex = m.sourceQIndex !== undefined ? m.sourceQIndex : fallbackIdx;
    const qKey = m.qKey || AppDB.makeQuestionKey(testId, sourceQIndex, q && q.text);
    return {
      qKey,
      testId,
      sourceQIndex,
      sourceTitle: m.sourceTitle || ACTIVE_META.title || 'Mock Test',
      subjectId: m.subjectId || ACTIVE_META.subjectId || null,
      chapterId: m.chapterId || ACTIVE_META.chapterId || null,
      classLevel: m.classLevel !== undefined ? m.classLevel : (ACTIVE_META.classLevel ?? null),
      questionSnapshot: q ? {
        text: q.text,
        options: q.options,
        correct: q.correct,
        solution: q.solution,
        image: q.image || null,
        svg: q.svg || null
      } : null
    };
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function setLoadedQuestions(questions, meta = {}) {
    ACTIVE_META = {
      ...ACTIVE_META,
      ...meta,
      sourceTestId: meta.sourceTestId || meta.id || ACTIVE_META.sourceTestId,
      mode: normalizeMode(meta.mode || ACTIVE_META.mode)
    };
    QUESTIONS_DATA = normalizeQuestions(questions, ACTIVE_META);
    updateSetupSummary();
  }

  function getLoadedQuestions() {
    return { questions: QUESTIONS_DATA, meta: ACTIVE_META };
  }

  function updateSetupSummary() {
    const n = QUESTIONS_DATA.length;
    const elCount = document.getElementById('setup-q-count');
    const elMarks = document.getElementById('setup-total-marks');
    const elTopic = document.getElementById('setup-topic-label');
    const elPal = document.getElementById('pal-total');
    if (elCount) elCount.innerText = n;
    if (elMarks) elMarks.innerText = n * 4;
    if (elTopic) elTopic.innerText = n > 0 ? ACTIVE_META.title : 'None loaded';
    if (elPal) elPal.innerText = n + ' MCQs';
  }

  function buildDraftFromLocalSession(parsed) {
    if (!parsed || parsed.isFinished || !Array.isArray(parsed.questions) || parsed.questions.length === 0) return null;
    const meta = parsed.meta || {};
    const sourceTestId = meta.sourceTestId || meta.id || parsed.sourceTestId || 'custom';
    const qs = normalizeQuestions(parsed.questions, meta);
    const totalElapsed = Object.values(parsed.timeSpent || {}).reduce((a, b) => a + (b || 0), 0);
    const fallbackId = `draft_legacy_${sourceTestId}_${qs.length}`;
    const draftId = parsed.draftId || fallbackId;
    const updatedAt = parsed.updatedAt || parsed.savedAt || new Date().toISOString();
    return {
      id: draftId,
      sourceTestId,
      testId: sourceTestId,
      folderId: meta.folderId || 'fld_physics',
      subjectId: meta.subjectId || null,
      chapterId: meta.chapterId || null,
      classLevel: meta.classLevel ?? null,
      title: meta.title || 'Mock Test',
      subject: meta.subject || 'Physics',
      attemptName: meta.attemptName || '',
      filterLabel: meta.filterLabel || 'All Questions',
      mode: normalizeMode(meta.mode),
      status: 'in_progress',
      isPaused: !!parsed.isPaused,
      cur: Math.min(Math.max(0, Number(parsed.cur) || 0), qs.length - 1),
      ans: { ...(parsed.ans || {}) },
      stat: { ...(parsed.stat || {}) },
      timeSpent: { ...(parsed.timeSpent || {}) },
      elapsedSec: totalElapsed,
      remTime: Number.isFinite(parsed.remTime) ? parsed.remTime : (meta.duration || 90) * 60,
      stars: { ...(parsed.stars || {}) },
      notes: { ...(parsed.notes || {}) },
      srsFlags: { ...(parsed.srsFlags || {}) },
      tutorChecked: { ...(parsed.tutorChecked || {}) },
      questionKeys: qs.map((q, i) => (q._meta && q._meta.qKey) || AppDB.makeQuestionKey(sourceTestId, i, q.text)),
      questions: qs,
      candidate: parsed.candidate || AppDB.getSettings().candidateName || 'CANDIDATE 101',
      meta: { ...meta },
      updatedAt
    };
  }

  async function migrateLegacySessionToDraft() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw || !window.AppDB || typeof AppDB.saveDraft !== 'function') return null;
      const parsed = JSON.parse(raw);
      const draft = buildDraftFromLocalSession(parsed);
      if (!draft) return null;

      const existing = await AppDB.getDraft(draft.id);
      if (existing) {
        if (existing.status === 'completed' || existing.status === 'discarded') {
          if (!isExamActive()) localStorage.removeItem(SESSION_KEY);
          return null;
        }
        if (String(existing.updatedAt || '') >= String(draft.updatedAt || '')) {
          return existing;
        }
      }
      const saved = await AppDB.saveDraft(draft, { keepTimestamp: true });
      // Ensure localStorage carries the assigned draftId so future checks stay linked.
      if (parsed.draftId !== draft.id || !parsed.updatedAt) {
        try {
          localStorage.setItem(SESSION_KEY, JSON.stringify({ ...parsed, draftId: draft.id, updatedAt: saved.updatedAt }));
        } catch (e) {}
      }
      return saved;
    } catch (e) {
      return null;
    }
  }

  async function flushDraftForSync() {
    try {
      if (isExamActive() && QUESTIONS_DATA.length > 0 && window.AppDB && typeof AppDB.saveDraft === 'function') {
        if (!state.draftId) {
          state.draftId = `draft_${ACTIVE_META.sourceTestId || ACTIVE_META.id || 'custom'}_${Date.now()}`;
        }
        const rec = buildDraftRecord();
        await AppDB.saveDraft(rec);
        try {
          localStorage.setItem(SESSION_KEY, JSON.stringify({ ...state, updatedAt: rec.updatedAt, questions: QUESTIONS_DATA }));
        } catch (e) {}
        lastIdbDraftSaveAt = Date.now();
        return rec;
      }
      return await migrateLegacySessionToDraft();
    } catch (e) {
      return null;
    }
  }

  async function reconcileLocalSessionWithDrafts() {
    // Never overwrite or interrupt a live running exam.
    if (isExamActive()) return false;
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw && window.AppDB && typeof AppDB.getDraft === 'function') {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.draftId) {
          const idbDraft = await AppDB.getDraft(parsed.draftId);
          if (idbDraft && (idbDraft.status === 'completed' || idbDraft.status === 'discarded')) {
            localStorage.removeItem(SESSION_KEY);
          } else if (idbDraft && idbDraft.status === 'in_progress' && String(idbDraft.updatedAt || '') > String(parsed.updatedAt || '')) {
            try {
              localStorage.setItem(SESSION_KEY, JSON.stringify({
                isStarted: false,
                isPaused: !!idbDraft.isPaused,
                isFinished: false,
                draftId: idbDraft.id,
                cur: idbDraft.cur || 0,
                remTime: idbDraft.remTime,
                ans: { ...(idbDraft.ans || {}) },
                stat: { ...(idbDraft.stat || {}) },
                timeSpent: { ...(idbDraft.timeSpent || {}) },
                stars: { ...(idbDraft.stars || {}) },
                notes: { ...(idbDraft.notes || {}) },
                srsFlags: { ...(idbDraft.srsFlags || {}) },
                tutorChecked: { ...(idbDraft.tutorChecked || {}) },
                candidate: idbDraft.candidate || AppDB.getSettings().candidateName || 'CANDIDATE 101',
                meta: { ...(idbDraft.meta || {}) },
                updatedAt: idbDraft.updatedAt,
                questions: idbDraft.questions || []
              }));
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
    await checkExistingSession();
    return true;
  }

  function formatDraftSummary(d) {
    const total = Array.isArray(d.questions) ? d.questions.length : (d.questionKeys ? d.questionKeys.length : 0);
    const answered = d.ans ? Object.keys(d.ans).filter(k => d.ans[k] !== undefined && d.ans[k] !== null).length : 0;
    const curQ = Math.min(Math.max(1, (Number(d.cur) || 0) + 1), Math.max(1, total));
    const isPractice = normalizeMode(d.mode) === 'practice';
    const modeTxt = isPractice ? 'Practice' : 'Test';
    const timeSec = isPractice
      ? Object.values(d.timeSpent || {}).reduce((a, b) => a + (b || 0), 0)
      : Math.max(0, Number(d.remTime) || 0);
    const mm = String(Math.floor(timeSec / 60)).padStart(2, '0');
    const ss = String(timeSec % 60).padStart(2, '0');
    const timeLabel = isPractice ? `${mm}:${ss} elapsed` : `${mm}:${ss} left`;
    const updatedLabel = d.updatedAt ? new Date(d.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'recently';
    return { total, answered, curQ, isPractice, modeTxt, timeLabel, updatedLabel };
  }

  async function checkExistingSession() {
    const banner = document.getElementById('resume-banner');
    if (!banner) return;
    try {
      if (!isExamActive()) {
        await migrateLegacySessionToDraft();
      }
      let activeDrafts = [];
      if (window.AppDB && typeof AppDB.getActiveDrafts === 'function') {
        activeDrafts = await AppDB.getActiveDrafts();
      }
      // Fallback if IDB returned empty but legacy localStorage has an unfinished session
      if (activeDrafts.length === 0) {
        const raw = localStorage.getItem(SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && !parsed.isFinished && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
            const legacy = buildDraftFromLocalSession(parsed);
            if (legacy) activeDrafts = [legacy];
          }
        }
      }
      activeDrafts = activeDrafts.filter(d => d && Array.isArray(d.questions) && d.questions.length > 0);
      activeDrafts.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

      if (activeDrafts.length > 0) {
        bannerDraftId = activeDrafts[0].id || null;
        const countEl = document.getElementById('resume-banner-count');
        const listEl = document.getElementById('resume-banner-list');
        if (countEl) countEl.innerText = `${activeDrafts.length}`;

        if (listEl) {
          const esc = (s) => (window.escapeHtml ? window.escapeHtml(s) : String(s || ''));
          listEl.innerHTML = activeDrafts.map(d => {
            const info = formatDraftSummary(d);
            const modeBadge = info.isPractice
              ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
              : '<span class="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
            const filterBadge = d.filterLabel && d.filterLabel !== 'All Questions'
              ? `<span class="px-1.5 py-0.5 rounded-md bg-white text-amber-900 border border-amber-200 text-[10px] font-semibold">${esc(d.filterLabel)}</span>`
              : '';
            const safeId = esc(d.id).replace(/'/g, '&#39;');
            return `
              <div class="p-3 bg-white border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="font-extrabold text-xs sm:text-sm text-slate-900 truncate max-w-[260px] sm:max-w-sm">${esc(d.title || 'Mock Test')}</span>
                    ${modeBadge}
                    ${filterBadge}
                  </div>
                  <div class="text-[11px] text-slate-600 mt-0.5">
                    Q<strong>${info.curQ}/${info.total}</strong> &bull; <strong>${info.answered}</strong> answered &bull; ${info.timeLabel} &bull; Saved ${esc(info.updatedLabel)}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 flex-none">
                  <button type="button" onclick="AppExam.discardDraft('${safeId}')" class="px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-200 rounded-lg text-[11px] font-bold">Discard</button>
                  <button type="button" onclick="AppExam.resumeDraft('${safeId}')" class="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-extrabold shadow-xs">▶ Resume</button>
                </div>
              </div>
            `;
          }).join('');
        } else {
          // Legacy single-line fallback
          const first = activeDrafts[0];
          const info = formatDraftSummary(first);
          const titleEl = document.getElementById('resume-banner-title');
          const descEl = document.getElementById('resume-banner-desc');
          if (titleEl) titleEl.innerText = `Unfinished ${info.modeTxt}: ${first.title || 'Mock Test'}`;
          if (descEl) descEl.innerText = `Q${info.curQ}/${info.total} • ${info.answered} answered • ${info.timeLabel}`;
        }
        banner.classList.remove('hidden');
      } else {
        bannerDraftId = null;
        banner.classList.add('hidden');
      }
    } catch (e) {}
  }

  function startTest({ questions = null, meta = null, shuffle = false, mode = null } = {}) {
    const candInput = document.getElementById('candidate-name-input');
    const titleInput = document.getElementById('test-title-input');
    const subjInput = document.getElementById('test-subject-input');
    const folderInput = document.getElementById('test-folder-select');
    const timerInput = document.getElementById('test-timer-input');
    const modeSelect = document.getElementById('test-mode-select');

    const finalMeta = meta ? {
      ...ACTIVE_META,
      ...meta,
      sourceTestId: meta.sourceTestId || meta.id || ACTIVE_META.sourceTestId,
      attemptName: meta.attemptName || '',
      filterLabel: meta.filterLabel || 'All Questions'
    } : {
      id: ACTIVE_META.id || ('test_' + Date.now()),
      sourceTestId: ACTIVE_META.id || ('test_' + Date.now()),
      folderId: folderInput ? folderInput.value : ACTIVE_META.folderId,
      subjectId: ACTIVE_META.subjectId || null,
      chapterId: ACTIVE_META.chapterId || (folderInput ? folderInput.value : null),
      classLevel: ACTIVE_META.classLevel ?? null,
      title: (titleInput && titleInput.value.trim()) || ACTIVE_META.title || 'Mock Test',
      subject: (subjInput && subjInput.value.trim()) || ACTIVE_META.subject || 'Physics',
      duration: parseInt((timerInput && timerInput.value) || ACTIVE_META.duration, 10) || 90,
      mode: mode || (modeSelect ? modeSelect.value : 'test'),
      attemptName: '',
      filterLabel: 'All Questions'
    };
    if (mode) finalMeta.mode = mode;
    finalMeta.mode = normalizeMode(finalMeta.mode);
    ACTIVE_META = finalMeta;

    if (questions) {
      QUESTIONS_DATA = normalizeQuestions(questions, finalMeta);
    } else if (QUESTIONS_DATA.length > 0) {
      QUESTIONS_DATA = normalizeQuestions(QUESTIONS_DATA, finalMeta);
    }
    if (QUESTIONS_DATA.length === 0) {
      return window.showToast('Load a test (or click "Load 3-Q Demo") first!', 'warn');
    }

    if (shuffle) {
      QUESTIONS_DATA = shuffleArray(QUESTIONS_DATA).map((q, i) => ({ ...q, id: i + 1 }));
    }

    const cfg = AppDB.getSettings();
    const candidate = (candInput && candInput.value.trim()) || cfg.candidateName || 'CANDIDATE 101';
    AppDB.saveSettings({ candidateName: candidate });

    state = {
      isStarted: true,
      isPaused: false,
      isFinished: false,
      draftId: `draft_${finalMeta.sourceTestId || finalMeta.id || 'custom'}_${Date.now()}`,
      cur: 0,
      remTime: (finalMeta.duration || 90) * 60,
      ans: {},
      stat: {},
      timeSpent: {},
      stars: {},
      notes: {},
      srsFlags: {},
      tutorChecked: {},
      eliminated: {},
      answerChanges: [],
      errorReasons: {},
      candidate,
      meta: finalMeta
    };

    for (let i = 0; i < QUESTIONS_DATA.length; i++) {
      state.stat[i] = 'not_visited';
      state.timeSpent[i] = 0;
    }

    saveSession({ forceIdb: true });
    launchExamUI();
  }

  function buildDraftRecord() {
    const sourceTestId = ACTIVE_META.sourceTestId || ACTIVE_META.id || null;
    const totalElapsed = Object.values(state.timeSpent || {}).reduce((a, b) => a + (b || 0), 0);
    return {
      id: state.draftId || `draft_${sourceTestId || 'custom'}_${Date.now()}`,
      sourceTestId,
      testId: sourceTestId || ACTIVE_META.id,
      folderId: ACTIVE_META.folderId || 'fld_physics',
      subjectId: ACTIVE_META.subjectId || null,
      chapterId: ACTIVE_META.chapterId || null,
      classLevel: ACTIVE_META.classLevel ?? null,
      title: ACTIVE_META.title || 'Mock Test',
      subject: ACTIVE_META.subject || 'Physics',
      attemptName: ACTIVE_META.attemptName || '',
      filterLabel: ACTIVE_META.filterLabel || 'All Questions',
      mode: normalizeMode(ACTIVE_META.mode),
      status: state.isFinished ? 'completed' : 'in_progress',
      isPaused: !!state.isPaused,
      cur: state.cur || 0,
      ans: { ...state.ans },
      stat: { ...state.stat },
      timeSpent: { ...state.timeSpent },
      elapsedSec: totalElapsed,
      remTime: state.remTime,
      stars: { ...state.stars },
      notes: { ...state.notes },
      srsFlags: { ...state.srsFlags },
      tutorChecked: { ...state.tutorChecked },
      eliminated: { ...(state.eliminated || {}) },
      answerChanges: Array.isArray(state.answerChanges) ? [...state.answerChanges] : [],
      errorReasons: { ...(state.errorReasons || {}) },
      questionKeys: QUESTIONS_DATA.map((q, i) => (q._meta && q._meta.qKey) || AppDB.makeQuestionKey(sourceTestId || ACTIVE_META.id, i, q.text)),
      questions: QUESTIONS_DATA,
      candidate: state.candidate,
      meta: { ...ACTIVE_META },
      updatedAt: new Date().toISOString()
    };
  }

  async function resumeDraft(draftId) {
    try {
      const draft = await AppDB.getDraft(draftId);
      if (!draft || draft.status !== 'in_progress' || !Array.isArray(draft.questions) || draft.questions.length === 0) {
        await checkExistingSession();
        return window.showToast('Saved draft is no longer available.', 'warn');
      }
      ACTIVE_META = {
        ...ACTIVE_META,
        ...(draft.meta || {}),
        id: draft.sourceTestId || draft.testId || (draft.meta && draft.meta.id),
        sourceTestId: draft.sourceTestId || draft.testId || (draft.meta && draft.meta.sourceTestId),
        folderId: draft.folderId || ACTIVE_META.folderId,
        subjectId: draft.subjectId || null,
        chapterId: draft.chapterId || null,
        classLevel: draft.classLevel ?? null,
        title: draft.title || 'Mock Test',
        subject: draft.subject || 'Physics',
        mode: normalizeMode(draft.mode),
        attemptName: draft.attemptName || '',
        filterLabel: draft.filterLabel || 'All Questions'
      };
      QUESTIONS_DATA = normalizeQuestions(draft.questions, ACTIVE_META);
      const safeCur = Math.min(Math.max(0, Number(draft.cur) || 0), QUESTIONS_DATA.length - 1);
      state = {
        isStarted: true,
        isPaused: false,
        isFinished: false,
        draftId: draft.id,
        cur: safeCur,
        remTime: Number.isFinite(draft.remTime) ? draft.remTime : (ACTIVE_META.duration || 90) * 60,
        ans: { ...(draft.ans || {}) },
        stat: { ...(draft.stat || {}) },
        timeSpent: { ...(draft.timeSpent || {}) },
        stars: { ...(draft.stars || {}) },
        notes: { ...(draft.notes || {}) },
        srsFlags: { ...(draft.srsFlags || {}) },
        tutorChecked: { ...(draft.tutorChecked || {}) },
        eliminated: { ...(draft.eliminated || {}) },
        answerChanges: Array.isArray(draft.answerChanges) ? [...draft.answerChanges] : [],
        errorReasons: { ...(draft.errorReasons || {}) },
        candidate: draft.candidate || AppDB.getSettings().candidateName || 'CANDIDATE 101',
        meta: { ...ACTIVE_META }
      };
      saveSession({ forceIdb: false });
      launchExamUI();
      window.showToast(`Resumed at Q${safeCur + 1} / ${QUESTIONS_DATA.length}!`, 'success');
    } catch (e) {
      window.showToast('Could not resume saved session.', 'error');
    }
  }

  async function performDiscardDraft(draftId, onConfirmed) {
    try {
      await AppDB.discardDraft(draftId);
      if (state.draftId === draftId) {
        state.draftId = null;
        localStorage.removeItem(SESSION_KEY);
      } else {
        try {
          const raw = localStorage.getItem(SESSION_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.draftId === draftId) localStorage.removeItem(SESSION_KEY);
          }
        } catch (e) {}
      }
      if (bannerDraftId === draftId) bannerDraftId = null;
      await checkExistingSession();
      const cfg = AppDB.getSettings();
      if (cfg.driveUrl && cfg.autoBackupDrive) AppSync.runFullDriveSync(true);
      if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
      if (typeof onConfirmed === 'function') onConfirmed();
      window.showToast('Resumable session discarded.', 'info');
    } catch (e) {}
  }

  async function discardDraft(draftId, { confirmed = false, onConfirmed = null } = {}) {
    if (!draftId) return;
    if (!confirmed && window.AppUI && typeof AppUI.openConfirmModal === 'function') {
      let label = 'this resumable session';
      try {
        const d = window.AppDB && AppDB.getDraft ? await AppDB.getDraft(draftId) : null;
        if (d && d.title) label = `"${d.title}"`;
      } catch (e) {}
      AppUI.openConfirmModal({
        title: 'Discard Resumable Test?',
        message: `Are you sure you want to discard ${label}? All saved answers, timer progress, and question statuses in this session will be removed.`,
        confirmText: 'Discard Test',
        danger: true,
        onConfirm: async () => { await performDiscardDraft(draftId, onConfirmed); }
      });
      return;
    }
    await performDiscardDraft(draftId, onConfirmed);
  }

  async function resumeSavedTest() {
    try {
      if (bannerDraftId && window.AppDB && typeof AppDB.getDraft === 'function') {
        const syncedDraft = await AppDB.getDraft(bannerDraftId);
        if (syncedDraft && syncedDraft.status === 'in_progress' && Array.isArray(syncedDraft.questions) && syncedDraft.questions.length > 0) {
          return await resumeDraft(bannerDraftId);
        }
      }
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.draftId && window.AppDB && typeof AppDB.getDraft === 'function') {
        const idbDraft = await AppDB.getDraft(parsed.draftId);
        if (idbDraft && idbDraft.status === 'in_progress' && Array.isArray(idbDraft.questions) && idbDraft.questions.length > 0) {
          return await resumeDraft(idbDraft.id);
        }
        if (idbDraft && (idbDraft.status === 'completed' || idbDraft.status === 'discarded')) {
          localStorage.removeItem(SESSION_KEY);
          await checkExistingSession();
          return window.showToast('That session was already completed or discarded on another device.', 'info');
        }
      }
      ACTIVE_META = parsed.meta || ACTIVE_META;
      QUESTIONS_DATA = normalizeQuestions(parsed.questions || [], ACTIVE_META);
      const safeCur = Math.min(Math.max(0, Number(parsed.cur) || 0), Math.max(0, QUESTIONS_DATA.length - 1));
      const fallbackDraftId = parsed.draftId || `draft_legacy_${ACTIVE_META.sourceTestId || ACTIVE_META.id || 'custom'}_${QUESTIONS_DATA.length}`;
      state = {
        stars: {},
        notes: {},
        srsFlags: {},
        tutorChecked: {},
        ...parsed,
        draftId: fallbackDraftId,
        cur: safeCur,
        isStarted: true,
        isFinished: false,
        isPaused: false
      };
      saveSession({ forceIdb: true });
      launchExamUI();
    } catch (e) {
      window.showToast('Could not resume session.', 'error');
    }
  }

  async function performDiscardSavedState() {
    try {
      let targetDraftId = bannerDraftId;
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!targetDraftId && parsed && parsed.draftId) targetDraftId = parsed.draftId;
      }
      if (targetDraftId && window.AppDB && AppDB.discardDraft) {
        await AppDB.discardDraft(targetDraftId);
      }
    } catch (e) {}
    bannerDraftId = null;
    localStorage.removeItem(SESSION_KEY);
    await checkExistingSession();
    if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    window.showToast('Resumable session discarded.', 'info');
  }

  async function discardSavedState({ confirmed = false } = {}) {
    if (!confirmed && window.AppUI && typeof AppUI.openConfirmModal === 'function') {
      AppUI.openConfirmModal({
        title: 'Discard Resumable Test?',
        message: 'Are you sure you want to discard this saved test session? All saved progress and answers will be removed.',
        confirmText: 'Discard Test',
        danger: true,
        onConfirm: async () => { await performDiscardSavedState(); }
      });
      return;
    }
    await performDiscardSavedState();
  }

  function saveSession({ forceIdb = false } = {}) {
    if (!state.isStarted || state.isFinished) return;
    const now = Date.now();
    if (!state.draftId) {
      state.draftId = `draft_${ACTIVE_META.sourceTestId || ACTIVE_META.id || 'custom'}_${now}`;
    }
    const updatedAt = new Date(now).toISOString();
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...state, updatedAt, questions: QUESTIONS_DATA }));
    } catch (e) {}
    if (forceIdb || (now - lastIdbDraftSaveAt) >= 5000) {
      lastIdbDraftSaveAt = now;
      if (window.AppDB && typeof AppDB.saveDraft === 'function' && QUESTIONS_DATA.length > 0) {
        const rec = buildDraftRecord();
        rec.updatedAt = updatedAt;
        AppDB.saveDraft(rec, { keepTimestamp: true }).catch(() => {});
      }
    }
  }

  async function saveAndExitSession() {
    if (!state.isStarted || state.isFinished) {
      document.getElementById('setup-screen').classList.remove('hidden');
      return;
    }
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    saveSession({ forceIdb: true });
    if (window.AppDB && typeof AppDB.saveDraft === 'function' && QUESTIONS_DATA.length > 0) {
      try { await AppDB.saveDraft(buildDraftRecord()); } catch (e) {}
    }
    state.isStarted = false;
    state.isPaused = false;
    document.getElementById('pause-modal').classList.add('hidden');
    document.getElementById('in-test-note-drawer').classList.add('hidden');
    document.getElementById('setup-screen').classList.remove('hidden');
    document.getElementById('results-screen').classList.add('hidden');
    document.getElementById('interactive-review-screen').classList.add('hidden');
    await checkExistingSession();
    const cfg = AppDB.getSettings();
    if (cfg.driveUrl && cfg.autoBackupDrive) AppSync.runFullDriveSync(true);
    if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    if (window.AppUI && window.AppUI.switchDashTab) window.AppUI.switchDashTab('bank');
    window.showToast('Progress auto-saved! Tap Resume anytime to continue.', 'success');
  }

  // ---------------- IN-PORTAL ZOOM ENGINE (60% – 300%) ----------------
  function applyPortalZoom(nextZoom, save = true) {
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(nextZoom * 100) / 100));
    portalZoom = clamped;
    const pct = Math.round(clamped * 100);
    const qWrap = document.getElementById('q-zoom-wrapper');
    if (qWrap) {
      qWrap.style.zoom = String(clamped);
    }
    const revWrap = document.getElementById('rev-zoom-wrapper');
    if (revWrap) {
      revWrap.style.zoom = String(clamped);
    }
    const badge = document.getElementById('portal-zoom-badge');
    if (badge) badge.innerText = `${pct}%`;
    const revBadge = document.getElementById('rev-zoom-badge');
    if (revBadge) revBadge.innerText = `${pct}%`;
    if (save) {
      try { localStorage.setItem(PORTAL_ZOOM_KEY, String(clamped)); } catch (e) {}
    }
  }

  function zoomIn() {
    applyPortalZoom(portalZoom + ZOOM_STEP, true);
  }

  function zoomOut() {
    applyPortalZoom(portalZoom - ZOOM_STEP, true);
  }

  function resetZoom() {
    applyPortalZoom(1.0, true);
  }

  function getZoomLevel() {
    return portalZoom;
  }

  function launchExamUI() {
    document.getElementById('setup-screen').classList.add('hidden');
    document.getElementById('results-screen').classList.add('hidden');
    document.getElementById('interactive-review-screen').classList.add('hidden');
    const resumeBanner = document.getElementById('resume-banner');
    if (resumeBanner) resumeBanner.classList.add('hidden');

    const isPractice = normalizeMode(ACTIVE_META.mode) === 'practice';
    document.getElementById('header-candidate-name').innerText = state.candidate;
    const modeTag = isPractice ? ' [PRACTICE]' : '';
    document.getElementById('header-test-title').innerText = `${ACTIVE_META.subject} — ${ACTIVE_META.title}${modeTag}`;
    document.getElementById('pal-section-name').innerText = `SECTION: ${ACTIVE_META.subject}`;
    document.getElementById('pal-total').innerText = QUESTIONS_DATA.length + ' MCQs';

    const saveExitBtn = document.getElementById('btn-save-exit');
    if (saveExitBtn) {
      saveExitBtn.classList.remove('hidden');
      saveExitBtn.innerText = isPractice ? '← Save & Exit' : '← Save';
    }

    const submitBtn = document.getElementById('btn-exam-submit');
    if (submitBtn) {
      submitBtn.innerText = isPractice ? 'FINISH PRACTICE' : 'SUBMIT';
      submitBtn.className = isPractice
        ? 'px-4 sm:px-5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm uppercase rounded shadow border border-indigo-700'
        : 'px-5 sm:px-6 py-1.5 bg-[#5cb85c] hover:bg-[#4cae4c] text-white font-bold text-xs sm:text-sm uppercase rounded shadow border border-[#4cae4c]';
    }

    applyPortalZoom(portalZoom, false);
    initPalette();
    loadQ(state.cur);
    startTimer();
  }

  function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    const isPractice = normalizeMode(ACTIVE_META.mode) === 'practice';
    timerInterval = setInterval(() => {
      if (state.isPaused || state.isFinished || !state.isStarted) return;
      if (!isPractice) {
        state.remTime--;
      }
      state.timeSpent[state.cur] = (state.timeSpent[state.cur] || 0) + 1;
      updateTimeUI();
      if (!isPractice && state.remTime <= 0) {
        state.remTime = 0;
        finalSubmit();
      } else {
        saveSession({ forceIdb: false });
      }
    }, 1000);
  }

  function updateTimeUI() {
    const isPractice = normalizeMode(ACTIVE_META.mode) === 'practice';
    const timerEl = document.getElementById('timer-display');
    if (isPractice) {
      const totalElapsed = Object.values(state.timeSpent || {}).reduce((a, b) => a + (b || 0), 0);
      const pm = Math.floor(totalElapsed / 60).toString().padStart(2, '0');
      const ps = (totalElapsed % 60).toString().padStart(2, '0');
      timerEl.innerText = `${pm}:${ps}`;
    } else {
      let m = Math.floor(state.remTime / 60).toString().padStart(2, '0');
      let s = (state.remTime % 60).toString().padStart(2, '0');
      timerEl.innerText = `${m}:${s}`;
    }

    let qs = state.timeSpent[state.cur] || 0;
    let qm = Math.floor(qs / 60).toString().padStart(2, '0');
    let qsec = (qs % 60).toString().padStart(2, '0');
    const badge = document.getElementById('q-timer-badge');
    badge.innerText = `${qm}:${qsec}`;

    // NEET Pace Alert
    const target = AppDB.getSettings().paceTargetSec || 60;
    if (qs >= Math.round(target * 1.5)) {
      badge.className = 'text-red-700 bg-red-100 border-red-400 font-mono px-1.5 rounded border font-bold animate-pulse';
    } else if (qs >= target) {
      badge.className = 'text-amber-800 bg-amber-100 border-amber-400 font-mono px-1.5 rounded border font-bold';
    } else {
      badge.className = 'text-gray-800 font-mono bg-white px-1.5 border rounded font-bold';
    }
  }

  function togglePause() {
    state.isPaused = !state.isPaused;
    document.getElementById('pause-modal').classList.toggle('hidden', !state.isPaused);
    document.getElementById('pause-icon').innerText = state.isPaused ? '▶' : '⏸';
    saveSession({ forceIdb: true });
  }

  function initPalette() {
    let grid = document.getElementById('palette-grid');
    grid.innerHTML = '';
    for (let i = 0; i < QUESTIONS_DATA.length; i++) {
      let b = document.createElement('button');
      b.id = `pb-${i}`;
      b.innerText = i + 1;
      b.onclick = () => loadQ(i);
      grid.appendChild(b);
    }
  }

  function updateInTestTagUI() {
    const q = QUESTIONS_DATA[state.cur];
    if (!q) return;
    const payload = getQuestionTagPayload(q, state.cur);
    const activeTags = window.AppTags ? AppTags.getQuestionTags(payload.qKey) : [];
    const btn = document.getElementById('btn-in-test-tags');
    if (btn) {
      btn.className = activeTags.length > 0
        ? 'px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-400'
        : 'px-2 py-0.5 rounded text-[11px] font-semibold bg-white text-gray-600 border border-gray-300 hover:bg-indigo-50';
      btn.innerText = activeTags.length > 0 ? `🏷 Tags (${activeTags.length})` : '🏷 Tags';
    }
    const pillsRow = document.getElementById('in-test-tag-pills');
    if (pillsRow) {
      if (activeTags.length > 0 && window.AppTags) {
        pillsRow.innerHTML = AppTags.renderTagPillsHtml(payload.qKey, true);
        pillsRow.classList.remove('hidden');
      } else {
        pillsRow.innerHTML = '';
        pillsRow.classList.add('hidden');
      }
    }
  }

  function openInTestTags() {
    const q = QUESTIONS_DATA[state.cur];
    if (!q || !window.AppTags) return;
    const payload = getQuestionTagPayload(q, state.cur);
    AppTags.openQuickTagModal(payload, () => {
      updateInTestTagUI();
      saveSession({ forceIdb: true });
    });
  }

  function loadQ(idx) {
    state.cur = idx;
    if (state.stat[idx] === 'not_visited') state.stat[idx] = 'not_answered';

    let q = QUESTIONS_DATA[idx];
    const isPractice = normalizeMode(ACTIVE_META.mode) === 'practice';
    document.getElementById('q-number-badge').innerText = idx + 1;
    document.getElementById('mobile-badge').innerText = idx + 1;

    // Update Star, Note, SRS & Tags pills in question top bar
    const isStarred = !!state.stars[idx];
    const starBtn = document.getElementById('btn-in-test-star');
    starBtn.className = isStarred
      ? 'px-2 py-0.5 rounded text-[11px] font-bold bg-amber-400 text-amber-950 border border-amber-500 shadow-xs'
      : 'px-2 py-0.5 rounded text-[11px] font-semibold bg-white text-gray-600 border border-gray-300 hover:bg-amber-50';
    starBtn.innerText = isStarred ? '★ Starred' : '☆ Star';

    const hasNote = !!(state.notes[idx] && state.notes[idx].trim());
    const noteBtn = document.getElementById('btn-in-test-note');
    noteBtn.className = hasNote
      ? 'px-2 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-900 border border-blue-400'
      : 'px-2 py-0.5 rounded text-[11px] font-semibold bg-white text-gray-600 border border-gray-300 hover:bg-blue-50';
    noteBtn.innerText = hasNote ? '📝 Note*' : '📝 Note';

    const isSrs = !!state.srsFlags[idx];
    const srsBtn = document.getElementById('btn-in-test-srs');
    srsBtn.className = isSrs
      ? 'px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-400'
      : 'px-2 py-0.5 rounded text-[11px] font-semibold bg-white text-gray-600 border border-gray-300 hover:bg-rose-50';
    srsBtn.innerText = isSrs ? '🔁 In SRS' : '🔁 SRS';

    updateInTestTagUI();

    // Sync note box value
    document.getElementById('in-test-note-input').value = state.notes[idx] || '';

    // Question text + diagram
    let qTextHtml = q.text;
    if (q.image) qTextHtml += '<br><img src="' + q.image + '" class="max-w-full h-auto mt-3 border border-gray-300 rounded shadow-sm">';
    if (q.svg) qTextHtml += '<div class="mt-3">' + q.svg + '</div>';
    const qTextEl = document.getElementById('question-text');
    qTextEl.innerHTML = qTextHtml;

    // Options (with Elimination / Strike-through on right-click or ⊘ button)
    let opts = document.getElementById('options-container');
    opts.innerHTML = '';
    const practiceRevealed = (isPractice && state.tutorChecked[idx]);
    const elimList = (state.eliminated && Array.isArray(state.eliminated[idx])) ? state.eliminated[idx] : [];

    q.options.forEach((opt, i) => {
      let isSel = state.ans[idx] === i;
      let isElim = elimList.includes(i);
      let style = isSel ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600 shadow-sm' : 'bg-white hover:bg-gray-50 border-gray-300';
      if (practiceRevealed) {
        if (i === q.correct) style = 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500';
        else if (isSel && i !== q.correct) style = 'bg-red-50 border-red-500 ring-1 ring-red-500';
      }
      let l = document.createElement('label');
      l.className = `flex items-center p-2.5 sm:p-3.5 border rounded-xl cursor-pointer transition ${style} ${isElim ? 'option-eliminated' : ''}`;
      l.oncontextmenu = (ev) => { ev.preventDefault(); toggleEliminateOption(i); };
      l.innerHTML = `<input type="radio" name="opt" ${isSel ? 'checked' : ''} onchange="AppExam.selectOption(${i})" class="mr-2.5 sm:mr-3 w-4 h-4 text-blue-600 cursor-pointer flex-none"><span class="font-bold mr-2 text-xs sm:text-sm text-gray-600 flex-none">(${i + 1})</span> <span class="opt-text-body flex-1 text-sm sm:text-base font-medium min-w-0">${opt}</span><button type="button" onclick="AppExam.toggleEliminateOption(${i}, event)" title="Strike out / eliminate option" class="ml-2 px-1.5 py-0.5 rounded-md text-xs font-bold flex-none transition ${isElim ? 'bg-slate-800 text-white' : 'text-gray-400 hover:bg-gray-200 hover:text-gray-700'}">⊘</button>`;
      opts.appendChild(l);
    });

    // Practice Mode instant answer & explanation box
    const tutorBar = document.getElementById('tutor-mode-bar');
    const tutorSol = document.getElementById('tutor-solution-box');
    if (isPractice) {
      tutorBar.classList.remove('hidden');
      if (practiceRevealed) {
        const myAns = state.ans[idx];
        const statusBadge = myAns === undefined
          ? '<span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[11px] font-bold">Answer Revealed</span>'
          : myAns === q.correct
          ? '<span class="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold">✓ Correct (+4)</span>'
          : '<span class="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold">✗ Incorrect (-1)</span>';
        tutorSol.innerHTML = `<div class="flex items-center justify-between gap-2 mb-1.5 flex-wrap"><strong>Correct Answer: (${q.correct + 1})</strong>${statusBadge}</div><div class="mt-1 leading-relaxed">${q.solution}</div>`;
        tutorSol.classList.remove('hidden');
      } else {
        tutorSol.classList.add('hidden');
      }
    } else {
      tutorBar.classList.add('hidden');
      tutorSol.classList.add('hidden');
    }

    document.getElementById('btn-back').disabled = (idx === 0);
    document.getElementById('btn-next').disabled = (idx === QUESTIONS_DATA.length - 1);

    updatePal();
    updateTimeUI();
    if (window.renderMath) window.renderMath(document.getElementById('q-area'));
    saveSession({ forceIdb: true });
  }

  function toggleEliminateOption(i, ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    state.eliminated = state.eliminated || {};
    const curArr = Array.isArray(state.eliminated[state.cur]) ? [...state.eliminated[state.cur]] : [];
    const pos = curArr.indexOf(i);
    if (pos >= 0) curArr.splice(pos, 1);
    else curArr.push(i);
    state.eliminated[state.cur] = curArr;
    loadQ(state.cur);
  }

  function toggleToolsPopover() {
    document.getElementById('exam-tools-popover')?.classList.toggle('hidden');
  }

  function closeToolsPopover() {
    document.getElementById('exam-tools-popover')?.classList.add('hidden');
  }

  function selectOption(i) {
    const prev = state.ans[state.cur];
    if (prev !== undefined && prev !== i) {
      state.answerChanges = Array.isArray(state.answerChanges) ? state.answerChanges : [];
      state.answerChanges.push({ qIdx: state.cur, from: prev, to: i, at: Date.now() });
    }
    state.ans[state.cur] = i;
    state.stat[state.cur] = 'answered';
    if (normalizeMode(ACTIVE_META.mode) === 'practice') {
      state.tutorChecked[state.cur] = true;
    }
    loadQ(state.cur);
  }

  function checkTutorNow() {
    state.tutorChecked[state.cur] = true;
    loadQ(state.cur);
  }

  function toggleInTestStar() {
    state.stars[state.cur] = !state.stars[state.cur];
    loadQ(state.cur);
  }

  function toggleInTestSrs() {
    state.srsFlags[state.cur] = !state.srsFlags[state.cur];
    loadQ(state.cur);
  }

  function toggleInTestNoteDrawer() {
    const box = document.getElementById('in-test-note-drawer');
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) {
      document.getElementById('in-test-note-input').focus();
    }
  }

  function saveInTestNote() {
    state.notes[state.cur] = document.getElementById('in-test-note-input').value;
    saveSession({ forceIdb: true });
    const hasNote = !!(state.notes[state.cur] && state.notes[state.cur].trim());
    const noteBtn = document.getElementById('btn-in-test-note');
    noteBtn.innerText = hasNote ? '📝 Note*' : '📝 Note';
  }

  function appendQuickTag(tag) {
    const inp = document.getElementById('in-test-note-input');
    const curVal = inp.value.trim();
    if (!curVal.includes(`[${tag}]`)) {
      inp.value = curVal ? `${curVal} [${tag}]` : `[${tag}] `;
    }
    saveInTestNote();
  }

  function handleAction(action) {
    if (action === 'saveNext') {
      state.stat[state.cur] = state.ans[state.cur] !== undefined ? 'answered' : 'not_answered';
    } else if (action === 'clear') {
      delete state.ans[state.cur];
      state.stat[state.cur] = 'not_answered';
    } else if (action === 'saveMark') {
      state.stat[state.cur] = state.ans[state.cur] !== undefined ? 'marked_answered' : 'marked';
    } else if (action === 'markNext') {
      state.stat[state.cur] = 'marked';
    }

    if (action === 'clear') loadQ(state.cur);
    else navigateQuestion(1);
  }

  function navigateQuestion(dir) {
    if (QUESTIONS_DATA[state.cur + dir]) loadQ(state.cur + dir);
    document.getElementById('palette-sidebar').classList.add('translate-x-full');
  }

  function toggleMobilePalette() {
    document.getElementById('palette-sidebar').classList.toggle('translate-x-full');
  }

  function updatePal() {
    let counts = { 'not_visited': 0, 'not_answered': 0, 'answered': 0, 'marked': 0, 'marked_answered': 0 };
    for (let i = 0; i < QUESTIONS_DATA.length; i++) {
      let st = state.stat[i] || 'not_visited';
      counts[st]++;
      let b = document.getElementById(`pb-${i}`);
      if (!b) continue;
      b.className = `w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center font-bold text-xs transition relative shadow-xs nta-${st.replace('_', '-')}`;
      if (i === state.cur) b.classList.add('ring-2', 'ring-blue-600', 'ring-offset-1', 'z-10');
      // Subtle amber star indicator on palette if starred without altering NTA shape/color
      b.innerHTML = `${i + 1}${state.stars[i] ? '<span class="absolute -top-1 -right-1 text-[9px] text-amber-500 drop-shadow">★</span>' : ''}`;
    }

    document.getElementById('stat-not-visited').innerText = counts.not_visited;
    document.getElementById('stat-not-answered').innerText = counts.not_answered;
    document.getElementById('stat-answered').innerText = counts.answered;
    document.getElementById('stat-marked').innerText = counts.marked;
    document.getElementById('stat-marked-answered').innerText = counts.marked_answered;

    document.getElementById('modal-total').innerText = QUESTIONS_DATA.length;
    document.getElementById('modal-ans').innerText = counts.answered + counts.marked_answered;
    document.getElementById('modal-notans').innerText = counts.not_answered;
    document.getElementById('modal-marked').innerText = counts.marked;
  }

  function openSubmitModal() {
    // Practice Mode has no end-of-test submit gate — save and finish immediately.
    if (normalizeMode(ACTIVE_META.mode) === 'practice') {
      finalSubmit();
      return;
    }
    updatePal();
    document.getElementById('submit-modal').classList.remove('hidden');
  }
  function closeSubmitModal() { document.getElementById('submit-modal').classList.add('hidden'); }

  async function finalSubmit() {
    clearInterval(timerInterval);
    state.isFinished = true;
    const completedDraftId = state.draftId;
    state.draftId = null;
    if (completedDraftId && bannerDraftId === completedDraftId) bannerDraftId = null;
    closeSubmitModal();
    localStorage.removeItem(SESSION_KEY);
    if (completedDraftId && window.AppDB && typeof AppDB.completeDraft === 'function') {
      try { await AppDB.completeDraft(completedDraftId); } catch (e) {}
    }
    document.getElementById('in-test-note-drawer').classList.add('hidden');

    let cor = 0, wrg = 0, un = 0, totTime = 0, corTime = 0, wrgTime = 0, timeWasters = 0;
    QUESTIONS_DATA.forEach((q, i) => {
      let myAns = state.ans[i];
      let t = state.timeSpent[i] || 0;
      totTime += t;
      if (myAns === undefined) un++;
      else if (myAns === q.correct) { cor++; corTime += t; }
      else { wrg++; wrgTime += t; if (t >= 90) timeWasters++; }
    });

    const score = (cor * 4) - (wrg * 1);
    const maxScore = QUESTIONS_DATA.length * 4;
    const accuracy = (cor + wrg) > 0 ? Math.round((cor / (cor + wrg)) * 100) : 0;
    const normMode = normalizeMode(ACTIVE_META.mode);
    const sourceTestId = ACTIVE_META.sourceTestId || ACTIVE_META.id || null;

    // Smart default attempt name scoped to the source test
    let attemptName = (ACTIVE_META.attemptName || '').trim();
    if (!attemptName) {
      try {
        const allAtts = await AppDB.getAll('attempts');
        const priorCount = sourceTestId
          ? allAtts.filter(a => (a.sourceTestId || a.testId) === sourceTestId).length
          : allAtts.length;
        attemptName = `${normMode === 'practice' ? 'Practice' : 'Attempt'} #${priorCount + 1}`;
      } catch (e) {
        attemptName = normMode === 'practice' ? 'Practice' : 'Attempt';
      }
    }

    const attemptRecord = {
      id: 'att_' + Date.now(),
      draftId: completedDraftId || null,
      testId: sourceTestId || ACTIVE_META.id,
      sourceTestId,
      folderId: ACTIVE_META.folderId || 'fld_physics',
      subjectId: ACTIVE_META.subjectId || null,
      chapterId: ACTIVE_META.chapterId || null,
      classLevel: ACTIVE_META.classLevel ?? null,
      testTitle: ACTIVE_META.title || 'Mock Test',
      attemptName,
      filterLabel: ACTIVE_META.filterLabel || 'All Questions',
      subject: ACTIVE_META.subject || 'General',
      candidate: state.candidate,
      mode: normMode,
      completedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      score,
      maxScore,
      correct: cor,
      wrong: wrg,
      unattempted: un,
      accuracy,
      totalTimeSec: totTime,
      avgCorSec: cor ? Math.round(corTime / cor) : 0,
      avgWrgSec: wrg ? Math.round(wrgTime / wrg) : 0,
      timeWasters,
      ans: { ...state.ans },
      stat: { ...state.stat },
      timeSpent: { ...state.timeSpent },
      stars: { ...state.stars },
      notes: { ...state.notes },
      srsFlags: { ...state.srsFlags },
      eliminated: { ...(state.eliminated || {}) },
      answerChanges: Array.isArray(state.answerChanges) ? [...state.answerChanges] : [],
      errorReasons: { ...(state.errorReasons || {}) },
      questionKeys: QUESTIONS_DATA.map((q, i) => (q._meta && q._meta.qKey) || AppDB.makeQuestionKey(sourceTestId || ACTIVE_META.id, i, q.text)),
      questions: QUESTIONS_DATA
    };

    LAST_ATTEMPT = attemptRecord;
    await AppDB.put('attempts', attemptRecord);

    // Auto-enroll wrong / flagged questions into SRS
    const enrolledCount = await AppSRS.autoEnrollFromAttempt(attemptRecord);
    if (enrolledCount > 0) {
      window.showToast(`Auto-added ${enrolledCount} question(s) to NEET Spaced Repetition!`, 'info');
    }

    // Silent auto-backup to Google Drive if connected
    const cfg = AppDB.getSettings();
    if (cfg.driveUrl && cfg.autoBackupDrive) {
      AppSync.runFullDriveSync(true);
    }

    if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    renderScorecard(attemptRecord);
  }

  function openSavedAttempt(rec) {
    ACTIVE_META = {
      ...ACTIVE_META,
      id: rec.testId,
      sourceTestId: rec.sourceTestId || rec.testId,
      folderId: rec.folderId || ACTIVE_META.folderId,
      subjectId: rec.subjectId || null,
      chapterId: rec.chapterId || null,
      classLevel: rec.classLevel ?? null,
      title: rec.testTitle || 'Mock Test',
      subject: rec.subject || 'General',
      mode: normalizeMode(rec.mode),
      attemptName: rec.attemptName || '',
      filterLabel: rec.filterLabel || 'All Questions'
    };
    QUESTIONS_DATA = normalizeQuestions(rec.questions || [], ACTIVE_META);
    LAST_ATTEMPT = rec;
    state.ans = rec.ans || {};
    state.stat = rec.stat || {};
    state.timeSpent = rec.timeSpent || {};
    state.stars = rec.stars || {};
    state.notes = rec.notes || {};
    document.getElementById('setup-screen').classList.add('hidden');
    renderScorecard(rec);
  }

  function openScorecardTags(idx) {
    const q = QUESTIONS_DATA[idx];
    if (!q || !window.AppTags) return;
    const payload = getQuestionTagPayload(q, idx);
    AppTags.openQuickTagModal(payload, () => {
      if (LAST_ATTEMPT) renderScorecard(LAST_ATTEMPT);
    });
  }

  function renderScorecard(rec) {
    reviewData = { all: [], correct: [], incorrect: [], skipped: [], starred: [], marked: [] };
    let html = '';

    QUESTIONS_DATA.forEach((q, i) => {
      let qTextHtml = q.text;
      if (q.image) qTextHtml += '<br><img src="' + q.image + '" class="max-w-full h-auto mt-2 border border-gray-300 rounded">';
      if (q.svg) qTextHtml += '<div class="mt-2">' + q.svg + '</div>';

      let myAns = rec.ans ? rec.ans[i] : undefined;
      let t = rec.timeSpent ? (rec.timeSpent[i] || 0) : 0;
      let st = rec.stat ? rec.stat[i] : '';
      let isStarred = !!(rec.stars && rec.stars[i]);
      let note = rec.notes ? (rec.notes[i] || '') : '';
      const qPayload = getQuestionTagPayload(q, i);
      const qTagPills = window.AppTags ? AppTags.renderTagPillsHtml(qPayload.qKey, true) : '';
      const qTagCount = window.AppTags ? AppTags.getQuestionTagIds(qPayload.qKey).length : 0;

      reviewData.all.push(i);
      if (isStarred) reviewData.starred.push(i);
      if (st === 'marked' || st === 'marked_answered') reviewData.marked.push(i);

      let tM = String(Math.floor(t / 60)).padStart(2, '0');
      let tS = String(t % 60).padStart(2, '0');
      let statusText, bgBorder, cardCat;

      if (myAns === undefined) {
        reviewData.skipped.push(i);
        statusText = '<span class="bg-gray-200 text-gray-700 px-2 py-0.5 rounded text-xs font-bold">Unattempted (0)</span>';
        bgBorder = 'border-gray-200 bg-white';
        cardCat = 'skipped';
      } else if (myAns === q.correct) {
        reviewData.correct.push(i);
        statusText = '<span class="bg-green-100 text-green-800 px-2 py-0.5 rounded text-xs font-bold">Correct (+4)</span>';
        bgBorder = 'border-green-300 bg-green-50/20';
        cardCat = 'correct';
      } else {
        reviewData.incorrect.push(i);
        statusText = '<span class="bg-red-100 text-red-800 px-2 py-0.5 rounded text-xs font-bold">Incorrect (-1)</span>';
        bgBorder = 'border-red-300 bg-red-50/20';
        cardCat = 'incorrect';
      }

      const isImportantForPrint = (cardCat === 'incorrect' || isStarred);

      html += `
        <div class="solution-card p-4 sm:p-5 rounded-xl border shadow-sm ${bgBorder} ${isImportantForPrint ? 'print-key-item' : 'print-non-key'}" data-cat="${cardCat}">
          <div class="flex flex-wrap justify-between items-center gap-2 mb-3 pb-2.5 border-b">
            <div class="font-black text-blue-900 text-sm sm:text-base flex items-center gap-2 flex-wrap">
              <span>Question ${i + 1}</span>
              ${statusText}
              ${isStarred ? '<span class="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-xs font-bold">★ Starred</span>' : ''}
              ${(st === 'marked' || st === 'marked_answered') ? '<span class="bg-purple-100 text-purple-800 px-2 py-0.5 rounded text-xs font-bold">Marked</span>' : ''}
              ${qTagPills}
            </div>
            <div class="flex items-center gap-1.5 print-hide">
              <button onclick="AppExam.openScorecardTags(${i})" class="px-2 py-1 rounded text-[11px] font-bold border ${qTagCount > 0 ? 'bg-indigo-50 text-indigo-800 border-indigo-300' : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50'}">🏷 ${qTagCount > 0 ? `Tags (${qTagCount})` : 'Tag'}</button>
              <div class="text-xs font-mono bg-white px-2 py-1 border rounded shadow-sm text-gray-600">Time: <b>${tM}:${tS}</b></div>
            </div>
          </div>
          <div class="mb-3 text-sm sm:text-base font-medium text-gray-800">${qTextHtml}</div>
          ${note ? `<div class="mb-3 p-2.5 bg-blue-50 border border-blue-200 rounded text-xs text-blue-900"><strong>📝 Your In-Test Note:</strong> ${window.escapeHtml(note)}</div>` : ''}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm mb-3">
            <div class="p-3 border rounded ${myAns === undefined ? 'bg-gray-50' : (myAns === q.correct ? 'bg-green-100 border-green-300' : 'bg-red-100 border-red-300')}">
              <b class="text-gray-700">Your Response:</b> ${myAns !== undefined ? `<br><span class="font-medium">(${myAns + 1}) ${q.options[myAns]}</span>` : '<br><span class="italic text-gray-500">Not Attempted</span>'}
            </div>
            <div class="p-3 border rounded bg-blue-50 border-blue-200 text-blue-900">
              <b>Correct Answer:</b><br><span class="font-medium">(${q.correct + 1}) ${q.options[q.correct]}</span>
            </div>
          </div>
          <div class="text-sm text-amber-900 bg-amber-50 border border-amber-200 p-3 rounded-lg shadow-sm">
            <b class="flex items-center gap-1.5 mb-1 text-amber-800">⚡ Solution / Explanation:</b> ${q.solution}
          </div>
          ${(cardCat !== 'correct' && window.AppAnalytics) ? (() => {
            const curReason = (rec.errorReasons && rec.errorReasons[i]) || '';
            return `
              <div class="mt-2.5 flex flex-wrap items-center gap-1.5 print-hide">
                <span class="text-[10px] font-bold text-slate-500 uppercase mr-1">Why missed?</span>
                ${AppAnalytics.ERROR_REASONS.map(er => {
                  const active = curReason === er.id;
                  return `<button type="button" onclick="AppExam.setErrorReason(${i}, '${er.id}')" class="px-2 py-0.5 rounded-full text-[10px] font-bold border transition ${active ? 'bg-slate-900 text-white border-slate-900' : er.bg + ' hover:opacity-80'}">${er.label}</button>`;
                }).join('')}
              </div>
            `;
          })() : ''}
        </div>
      `;
    });

    document.getElementById('results-screen').classList.remove('hidden');
    const attTag = rec.attemptName ? ` — ${rec.attemptName}` : '';
    const modeLabel = normalizeMode(rec.mode) === 'practice' ? 'Practice' : 'Test';
    document.getElementById('res-title').innerText = (rec.testTitle || 'Examination Scorecard') + attTag;
    document.getElementById('res-timestamp').innerText = `${new Date(rec.completedAt).toLocaleString()} | ${modeLabel} | ${rec.filterLabel || 'All Questions'} | ${rec.subject} | Candidate: ${rec.candidate}`;
    const solEl = document.getElementById('sol-container');
    solEl.innerHTML = html;

    document.getElementById('r-score').innerText = rec.score;
    document.getElementById('r-max-score').innerText = `out of ${rec.maxScore}`;
    document.getElementById('r-correct').innerText = rec.correct;
    document.getElementById('r-wrong').innerText = rec.wrong;
    document.getElementById('r-unattempted').innerText = rec.unattempted;
    document.getElementById('r-acc').innerText = rec.accuracy + '%';

    let totM = String(Math.floor((rec.totalTimeSec || 0) / 60)).padStart(2, '0');
    let totS = String((rec.totalTimeSec || 0) % 60).padStart(2, '0');
    document.getElementById('r-total-time').innerText = `${totM}m ${totS}s spent`;

    // Negative Marking & Speed Insights Bar
    document.getElementById('r-neg-loss').innerText = `-${rec.wrong}`;
    document.getElementById('r-if-skipped').innerText = `${rec.score + rec.wrong} / ${rec.maxScore}`;
    document.getElementById('r-avg-times').innerText = `${rec.avgCorSec || 0}s cor / ${rec.avgWrgSec || 0}s wrg`;
    document.getElementById('r-time-wasters').innerText = `${rec.timeWasters || 0} Qs (>90s wrong)`;

    // Update Smart Reattempt counts
    document.getElementById('reatt-cnt-wrong').innerText = reviewData.incorrect.length;
    document.getElementById('reatt-cnt-marked').innerText = reviewData.marked.length;
    document.getElementById('reatt-cnt-skipped').innerText = reviewData.skipped.length;
    document.getElementById('reatt-cnt-starred').innerText = reviewData.starred.length;

    // Review counts
    document.getElementById('rev-cnt-all').innerText = reviewData.all.length;
    document.getElementById('rev-cnt-correct').innerText = reviewData.correct.length;
    document.getElementById('rev-cnt-incorrect').innerText = reviewData.incorrect.length;
    document.getElementById('rev-cnt-skipped').innerText = reviewData.skipped.length;
    document.getElementById('rev-cnt-starred').innerText = reviewData.starred.length;

    renderDeepAnalyticsPanel(rec);
    if (window.renderMath) window.renderMath(solEl);
  }

  async function renderDeepAnalyticsPanel(rec) {
    const el = document.getElementById('scorecard-deep-analytics');
    if (!el || !window.AppAnalytics) return;
    const paceSec = AppDB.getSettings().paceTargetSec || 60;
    const matrixHtml = AppAnalytics.renderTimeMatrixHtml(rec, paceSec);
    const flips = AppAnalytics.computeAnswerFlipImpact(rec);
    const allAttempts = await AppDB.getAll('attempts');
    const movement = AppAnalytics.computeMovementComparison(rec, allAttempts);
    const errAgg = AppAnalytics.aggregateErrorReasons([rec]);

    const flipsHtml = flips.total > 0 ? `
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
        <div>
          <span class="font-extrabold text-slate-800">Option Changes (${flips.total}):</span>
          <span class="ml-1.5 text-emerald-700 font-bold">+${flips.wToR} W→R</span>
          <span class="ml-1.5 text-red-600 font-bold">${flips.rToW} R→W</span>
          ${flips.wToW > 0 ? `<span class="ml-1.5 text-slate-500">${flips.wToW} W→W</span>` : ''}
        </div>
        <span class="px-2 py-0.5 rounded-full text-[11px] font-extrabold ${flips.netMarks >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">Net ${flips.netMarks >= 0 ? '+' : ''}${flips.netMarks} marks</span>
      </div>
    ` : '';

    const moveHtml = movement ? `
      <div class="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs space-y-1.5">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <span class="font-extrabold text-indigo-950">Movement vs "${window.escapeHtml(movement.priorName)}"</span>
          <span class="px-2 py-0.5 rounded-full font-extrabold text-[11px] ${movement.scoreDelta >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">${movement.scoreDelta >= 0 ? '+' : ''}${movement.scoreDelta} marks</span>
        </div>
        <div class="flex flex-wrap gap-2 text-[11px] font-bold">
          <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">Wrong → Right: ${movement.fixed}</span>
          <span class="px-2 py-0.5 rounded bg-red-100 text-red-800">Right → Wrong: ${movement.regressed}</span>
          <span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800">Skipped → Right: ${movement.skipToRight}</span>
          <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700">Still Wrong: ${movement.stayedWrong}</span>
        </div>
      </div>
    ` : '';

    const errHtml = errAgg.total > 0 ? `
      <div class="flex flex-wrap items-center gap-1.5 pt-1">
        <span class="text-[10px] font-bold text-slate-500 uppercase">Error Breakdown:</span>
        ${AppAnalytics.ERROR_REASONS.filter(er => errAgg.counts[er.id] > 0).map(er =>
          `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${er.bg}">${er.label}: ${errAgg.counts[er.id]}</span>`
        ).join('')}
      </div>
    ` : '';

    el.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3 print-hide">
        <div class="font-extrabold text-xs sm:text-sm text-slate-900">📊 Score Booster — Time &amp; Outcome Matrix</div>
        ${matrixHtml}
        ${flipsHtml}
        ${moveHtml}
        ${errHtml}
      </div>
    `;
  }

  async function setErrorReason(qIdx, reasonId) {
    if (!LAST_ATTEMPT) return;
    LAST_ATTEMPT.errorReasons = LAST_ATTEMPT.errorReasons || {};
    if (LAST_ATTEMPT.errorReasons[qIdx] === reasonId) delete LAST_ATTEMPT.errorReasons[qIdx];
    else LAST_ATTEMPT.errorReasons[qIdx] = reasonId;
    LAST_ATTEMPT.updatedAt = new Date().toISOString();
    await AppDB.put('attempts', LAST_ATTEMPT);
    renderScorecard(LAST_ATTEMPT);
  }

  // ---------------- SMART REATTEMPT ENGINE ----------------
  function launchSmartReattempt(subset, mode = 'test') {
    if (!LAST_ATTEMPT) return;
    let indices = [];
    let label = '';
    if (subset === 'wrong') { indices = reviewData.incorrect; label = 'Wrong Only'; }
    else if (subset === 'marked') { indices = reviewData.marked; label = 'Marked Only'; }
    else if (subset === 'skipped') { indices = reviewData.skipped; label = 'Skipped Only'; }
    else if (subset === 'starred') { indices = reviewData.starred; label = 'Starred Only'; }
    else if (subset === 'wrong_skipped') {
      indices = Array.from(new Set([...reviewData.incorrect, ...reviewData.skipped])).sort((a, b) => a - b);
      label = 'Wrong + Skipped';
    }

    if (indices.length === 0) {
      return window.showToast(`No questions found in "${label}"!`, 'warn');
    }

    const subsetQs = indices.map(idx => LAST_ATTEMPT.questions[idx]);
    const estMins = Math.max(5, Math.ceil(subsetQs.length * 1.5));
    startTest({
      questions: subsetQs,
      meta: {
        id: LAST_ATTEMPT.sourceTestId || LAST_ATTEMPT.testId,
        sourceTestId: LAST_ATTEMPT.sourceTestId || LAST_ATTEMPT.testId,
        folderId: LAST_ATTEMPT.folderId,
        subjectId: LAST_ATTEMPT.subjectId || null,
        chapterId: LAST_ATTEMPT.chapterId || null,
        classLevel: LAST_ATTEMPT.classLevel ?? null,
        title: `${LAST_ATTEMPT.testTitle}`,
        filterLabel: label,
        subject: LAST_ATTEMPT.subject,
        duration: estMins,
        mode: normalizeMode(mode)
      }
    });
    window.showToast(`Started ${label} drill (${subsetQs.length} Qs, ${normalizeMode(mode).toUpperCase()} mode)!`, 'success');
  }

  function printScorecard(onlyMistakesAndStarred = false) {
    document.body.classList.toggle('print-mistakes-only', onlyMistakesAndStarred);
    window.print();
    setTimeout(() => document.body.classList.remove('print-mistakes-only'), 500);
  }

  // ---------------- INTERACTIVE REVIEW ENGINE ----------------
  function openInteractiveReview(initialFilter = 'all') {
    document.getElementById('results-screen').classList.add('hidden');
    document.getElementById('interactive-review-screen').classList.remove('hidden');
    applyPortalZoom(portalZoom, false);
    setReviewFilter(initialFilter);
  }

  function closeInteractiveReview() {
    document.getElementById('interactive-review-screen').classList.add('hidden');
    document.getElementById('results-screen').classList.remove('hidden');
  }

  function setReviewFilter(filter) {
    currentReviewFilter = filter;
    ['all', 'correct', 'incorrect', 'skipped', 'starred'].forEach(f => {
      let t = document.getElementById(`tab-${f}`);
      if (!t) return;
      t.classList.remove('border-indigo-600', 'border-green-600', 'border-red-600', 'border-gray-500', 'border-amber-500', 'bg-white');
      t.classList.add('border-transparent');
    });

    let activeTab = document.getElementById(`tab-${filter}`);
    if (activeTab) {
      activeTab.classList.remove('border-transparent');
      activeTab.classList.add('bg-white');
      if (filter === 'all') activeTab.classList.add('border-indigo-600');
      else if (filter === 'correct') activeTab.classList.add('border-green-600');
      else if (filter === 'incorrect') activeTab.classList.add('border-red-600');
      else if (filter === 'skipped') activeTab.classList.add('border-gray-500');
      else if (filter === 'starred') activeTab.classList.add('border-amber-500');
    }

    const grid = document.getElementById('rev-grid');
    grid.innerHTML = '';

    (reviewData[filter] || []).forEach(qIdx => {
      let btn = document.createElement('button');
      btn.className = 'w-11 h-11 border border-gray-300 rounded flex flex-col items-center justify-center font-bold text-xs bg-white hover:bg-gray-100 transition shadow-sm relative';
      let label = document.createElement('span');
      label.innerText = qIdx + 1;
      btn.appendChild(label);
      let dot = document.createElement('div');
      dot.className = 'w-1.5 h-1.5 rounded-full mt-0.5';
      if (reviewData.correct.includes(qIdx)) dot.classList.add('bg-green-500');
      else if (reviewData.incorrect.includes(qIdx)) dot.classList.add('bg-red-500');
      else dot.classList.add('bg-gray-300');
      btn.appendChild(dot);
      btn.onclick = () => loadReviewQ(qIdx);
      grid.appendChild(btn);
    });

    if ((reviewData[filter] || []).length > 0) {
      loadReviewQ(reviewData[filter][0]);
    } else {
      document.getElementById('rev-q-text').innerHTML = '<div class="text-center text-gray-500 italic py-10">No questions in this category.</div>';
      document.getElementById('rev-q-options').innerHTML = '';
      document.getElementById('rev-q-solution').innerHTML = '';
      document.getElementById('rev-btn-prev').disabled = true;
      document.getElementById('rev-btn-next').disabled = true;
    }
  }

  function updateReviewTagUI(q, idx) {
    const payload = getQuestionTagPayload(q, idx);
    const activeTags = window.AppTags ? AppTags.getQuestionTags(payload.qKey) : [];
    const tagsBtn = document.getElementById('rev-tags-btn');
    if (tagsBtn) {
      tagsBtn.innerText = activeTags.length > 0 ? `🏷 Tags (${activeTags.length})` : '🏷 Tags';
      tagsBtn.className = activeTags.length > 0
        ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-100 text-indigo-900 border border-indigo-400'
        : 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-300 hover:bg-indigo-50';
    }
    const pillsEl = document.getElementById('rev-tag-pills');
    if (pillsEl) {
      if (activeTags.length > 0 && window.AppTags) {
        pillsEl.innerHTML = AppTags.renderTagPillsHtml(payload.qKey, false);
        pillsEl.classList.remove('hidden');
      } else {
        pillsEl.innerHTML = '';
        pillsEl.classList.add('hidden');
      }
    }
  }

  function openReviewTags() {
    const q = QUESTIONS_DATA[currentReviewQIdx];
    if (!q || !window.AppTags) return;
    const payload = getQuestionTagPayload(q, currentReviewQIdx);
    AppTags.openQuickTagModal(payload, () => {
      updateReviewTagUI(q, currentReviewQIdx);
    });
  }

  async function loadReviewQ(idx) {
    currentReviewQIdx = idx;
    let q = QUESTIONS_DATA[idx];
    let rec = LAST_ATTEMPT;
    let myAns = rec?.ans?.[idx];
    let t = rec?.timeSpent?.[idx] || 0;
    let isStarred = !!(rec?.stars?.[idx]);
    let note = rec?.notes?.[idx] || '';

    document.getElementById('rev-q-num-badge').innerText = idx + 1;
    document.getElementById('rev-ai-output').classList.add('hidden');

    // Star, SRS & Tags buttons in Review
    const starBtn = document.getElementById('rev-star-btn');
    starBtn.innerText = isStarred ? '★ Starred' : '☆ Star';
    starBtn.className = isStarred
      ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-400 text-amber-950 border border-amber-500'
      : 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-gray-700 border border-gray-300 hover:bg-amber-50';

    const inSrs = await AppSRS.isEnrolled(rec?.testId, idx, q.text);
    const srsBtn = document.getElementById('rev-srs-btn');
    srsBtn.innerText = inSrs ? '🔁 In SRS' : '🔁 SRS';
    srsBtn.className = inSrs
      ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-100 text-rose-800 border border-rose-400'
      : 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-gray-700 border border-gray-300 hover:bg-rose-50';

    updateReviewTagUI(q, idx);

    document.getElementById('rev-note-input').value = note;

    let revText = q.text;
    if (q.image) revText += '<br><img src="' + q.image + '" class="max-w-full h-auto mt-3 border border-gray-300 rounded shadow-sm">';
    if (q.svg) revText += '<div class="mt-3">' + q.svg + '</div>';
    document.getElementById('rev-q-text').innerHTML = revText;

    document.getElementById('rev-q-time').innerText = `${t}s`;
    document.getElementById('rev-q-correct').innerText = q.correct + 1;

    let statusEl = document.getElementById('rev-q-status');
    if (myAns === undefined) { statusEl.innerText = 'Skipped'; statusEl.className = 'font-bold text-gray-500'; }
    else if (myAns === q.correct) { statusEl.innerText = 'Correct'; statusEl.className = 'font-bold text-green-600'; }
    else { statusEl.innerText = 'Incorrect'; statusEl.className = 'font-bold text-red-600'; }

    let optsContainer = document.getElementById('rev-q-options');
    optsContainer.innerHTML = '';
    q.options.forEach((opt, i) => {
      let div = document.createElement('div');
      div.className = 'p-3.5 border rounded-xl flex items-center gap-3 ';
      let isMyAns = (myAns === i);
      let isCorrect = (q.correct === i);
      let iconHtml = '';
      if (isCorrect) {
        div.className += 'bg-green-50/50 border-green-500 text-green-900 shadow-sm';
        iconHtml = '<div class="w-6 h-6 flex-none rounded-full flex items-center justify-center bg-green-500 text-white font-bold text-xs">✓</div>';
      } else if (isMyAns && !isCorrect) {
        div.className += 'bg-red-50/50 border-red-500 text-red-900 shadow-sm';
        iconHtml = '<div class="w-6 h-6 flex-none rounded-full flex items-center justify-center bg-red-500 text-white font-bold text-xs">✗</div>';
      } else {
        div.className += 'bg-white border-gray-300 text-gray-700';
        iconHtml = `<div class="w-6 h-6 flex-none rounded-full flex items-center justify-center border border-gray-400 font-bold text-xs text-gray-500">${i + 1}</div>`;
      }
      div.innerHTML = `${iconHtml}<span class="flex-1 font-medium text-sm sm:text-base min-w-0">${opt}</span>`;
      optsContainer.appendChild(div);
    });

    document.getElementById('rev-q-solution').innerHTML = q.solution;

    let currentList = reviewData[currentReviewFilter] || [];
    let pos = currentList.indexOf(currentReviewQIdx);
    document.getElementById('rev-btn-prev').disabled = (pos <= 0);
    document.getElementById('rev-btn-next').disabled = (pos >= currentList.length - 1);

    const gridBtns = document.getElementById('rev-grid').children;
    for (let i = 0; i < gridBtns.length; i++) {
      let num = parseInt(gridBtns[i].querySelector('span').innerText, 10);
      gridBtns[i].classList.toggle('ring-2', num === idx + 1);
      gridBtns[i].classList.toggle('ring-indigo-500', num === idx + 1);
    }

    if (window.renderMath) window.renderMath(document.getElementById('interactive-review-screen'));
  }

  async function toggleReviewStar() {
    if (!LAST_ATTEMPT) return;
    LAST_ATTEMPT.stars = LAST_ATTEMPT.stars || {};
    LAST_ATTEMPT.stars[currentReviewQIdx] = !LAST_ATTEMPT.stars[currentReviewQIdx];
    LAST_ATTEMPT.updatedAt = new Date().toISOString();
    await AppDB.put('attempts', LAST_ATTEMPT);
    // Recompute starred array
    reviewData.starred = Object.keys(LAST_ATTEMPT.stars).filter(k => LAST_ATTEMPT.stars[k]).map(Number);
    document.getElementById('rev-cnt-starred').innerText = reviewData.starred.length;
    loadReviewQ(currentReviewQIdx);
  }

  async function toggleReviewSrs() {
    if (!LAST_ATTEMPT) return;
    const q = QUESTIONS_DATA[currentReviewQIdx];
    await AppSRS.toggleQuestion({
      testId: LAST_ATTEMPT.testId,
      testTitle: LAST_ATTEMPT.testTitle,
      subject: LAST_ATTEMPT.subject,
      folderId: LAST_ATTEMPT.folderId,
      qIndex: currentReviewQIdx,
      question: q,
      lastTimeSec: LAST_ATTEMPT.timeSpent?.[currentReviewQIdx] || 0,
      note: LAST_ATTEMPT.notes?.[currentReviewQIdx] || ''
    });
    loadReviewQ(currentReviewQIdx);
  }

  async function saveReviewNote() {
    if (!LAST_ATTEMPT) return;
    LAST_ATTEMPT.notes = LAST_ATTEMPT.notes || {};
    LAST_ATTEMPT.notes[currentReviewQIdx] = document.getElementById('rev-note-input').value;
    LAST_ATTEMPT.updatedAt = new Date().toISOString();
    await AppDB.put('attempts', LAST_ATTEMPT);
    window.showToast('Note saved!', 'success');
  }

  function reviewAiAction(mode) {
    if (!LAST_ATTEMPT) return;
    const q = QUESTIONS_DATA[currentReviewQIdx];
    const myAns = LAST_ATTEMPT.ans?.[currentReviewQIdx];
    const t = LAST_ATTEMPT.timeSpent?.[currentReviewQIdx] || 0;
    const note = LAST_ATTEMPT.notes?.[currentReviewQIdx] || '';
    if (mode === 'copy') {
      AppAI.copyQuestionForGemini(q, myAns, t, note);
    } else {
      AppAI.askEmbeddedGemini(q, myAns, t, note, mode, document.getElementById('rev-ai-output'));
    }
  }

  function reviewNext() {
    let list = reviewData[currentReviewFilter] || [];
    let pos = list.indexOf(currentReviewQIdx);
    if (pos > -1 && pos < list.length - 1) loadReviewQ(list[pos + 1]);
  }

  function reviewPrev() {
    let list = reviewData[currentReviewFilter] || [];
    let pos = list.indexOf(currentReviewQIdx);
    if (pos > 0) loadReviewQ(list[pos - 1]);
  }

  function getLastAttempt() { return LAST_ATTEMPT; }
  function isExamActive() { return !!(state.isStarted && !state.isFinished); }

  function isPortalZoomContext() {
    const setupEl = document.getElementById('setup-screen');
    const resEl = document.getElementById('results-screen');
    const revEl = document.getElementById('interactive-review-screen');
    const setupHidden = !setupEl || setupEl.classList.contains('hidden');
    const resHidden = !resEl || resEl.classList.contains('hidden');
    const revVisible = !!(revEl && !revEl.classList.contains('hidden'));
    return (setupHidden && resHidden) || revVisible;
  }

  // Persist active draft immediately when app is backgrounded, hidden, or closed
  const flushDraftOnExit = () => {
    if (state.isStarted && !state.isFinished) {
      saveSession({ forceIdb: true });
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushDraftOnExit();
  });
  window.addEventListener('pagehide', flushDraftOnExit);
  window.addEventListener('beforeunload', flushDraftOnExit);

  // Capture-phase Zoom Shortcuts: Ctrl/Cmd + (+, =, NumpadAdd), (-, _, NumpadSubtract), (0, Numpad0)
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const isZoomIn = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' || e.code === 'Equal';
    const isZoomOut = e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract' || e.code === 'Minus';
    const isZoomReset = e.key === '0' || e.code === 'Numpad0' || e.code === 'Digit0';
    if (!isZoomIn && !isZoomOut && !isZoomReset) return;

    if (isPortalZoomContext()) {
      e.preventDefault();
      e.stopPropagation();
      if (isZoomIn) zoomIn();
      else if (isZoomOut) zoomOut();
      else resetZoom();
    } else if (window.desktopBridge && typeof window.desktopBridge.getZoomFactor === 'function' && typeof window.desktopBridge.setZoomFactor === 'function') {
      e.preventDefault();
      e.stopPropagation();
      const cur = window.desktopBridge.getZoomFactor() || 1.0;
      const next = isZoomReset ? 1.0 : isZoomIn ? Math.min(3.5, cur + 0.15) : Math.max(0.5, cur - 0.15);
      window.desktopBridge.setZoomFactor(Math.round(next * 100) / 100);
    }
  }, true);

  // Windows / Desktop Keyboard Shortcuts during active Exam
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!state.isStarted || state.isPaused || state.isFinished) return;
    if (!document.getElementById('setup-screen').classList.contains('hidden')) return;
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (['1', '2', '3', '4'].includes(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      if (QUESTIONS_DATA[state.cur] && idx < QUESTIONS_DATA[state.cur].options.length) {
        selectOption(idx);
      }
    } else if (e.key === 'ArrowRight') {
      navigateQuestion(1);
    } else if (e.key === 'ArrowLeft') {
      navigateQuestion(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleAction('saveNext');
    } else if (e.key.toLowerCase() === 's') {
      toggleInTestStar();
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      toggleInTestNoteDrawer();
    } else if (e.key.toLowerCase() === 't') {
      e.preventDefault();
      openInTestTags();
    } else if (e.key.toLowerCase() === 'x') {
      e.preventDefault();
      if (window.AppTools) AppTools.toggleScratchpad();
    } else if (e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (window.AppTheme) AppTheme.toggleZenMode();
    } else if (e.key === '?') {
      e.preventDefault();
      if (window.AppTools) AppTools.openShortcuts();
    }
  });

  // Mobile Swipe Gestures (Practice Mode & Interactive Review; ignored on wide KaTeX / zoomed / scratchpad)
  function attachSwipeHandler(elId, onNext, onPrev, enabledCheck) {
    let startX = 0, startY = 0, valid = false;
    document.addEventListener('touchstart', (e) => {
      const container = document.getElementById(elId);
      if (!container || !container.contains(e.target)) { valid = false; return; }
      if (enabledCheck && !enabledCheck()) { valid = false; return; }
      if (portalZoom > 1.05) { valid = false; return; }
      if (e.target.closest('.katex-display, .math-display-wrap, input, textarea, select, canvas')) { valid = false; return; }
      if (e.touches.length !== 1) { valid = false; return; }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      valid = true;
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (!valid || !e.changedTouches || e.changedTouches.length !== 1) return;
      valid = false;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) >= 75 && Math.abs(dy) <= 45) {
        if (dx < 0) onNext();
        else onPrev();
      }
    }, { passive: true });
  }

  attachSwipeHandler(
    'q-area',
    () => navigateQuestion(1),
    () => navigateQuestion(-1),
    () => isExamActive() && !state.isPaused && normalizeMode(ACTIVE_META.mode) === 'practice'
  );
  attachSwipeHandler(
    'rev-scroll-area',
    () => reviewNext(),
    () => reviewPrev(),
    () => {
      const el = document.getElementById('interactive-review-screen');
      return !!(el && !el.classList.contains('hidden'));
    }
  );

  // Close tools popover when clicking outside
  document.addEventListener('click', (e) => {
    const pop = document.getElementById('exam-tools-popover');
    if (!pop || pop.classList.contains('hidden')) return;
    if (!pop.contains(e.target) && !e.target.closest('#btn-exam-tools')) {
      pop.classList.add('hidden');
    }
  });

  return {
    normalizeMode,
    normalizeQuestions,
    setLoadedQuestions,
    getLoadedQuestions,
    checkExistingSession,
    flushDraftForSync,
    reconcileLocalSessionWithDrafts,
    startTest,
    resumeDraft,
    discardDraft,
    resumeSavedTest,
    discardSavedState,
    saveAndExitSession,
    togglePause,
    applyPortalZoom,
    zoomIn,
    zoomOut,
    resetZoom,
    getZoomLevel,
    toggleEliminateOption,
    toggleToolsPopover,
    closeToolsPopover,
    selectOption,
    checkTutorNow,
    toggleInTestStar,
    toggleInTestSrs,
    toggleInTestNoteDrawer,
    saveInTestNote,
    appendQuickTag,
    openInTestTags,
    openReviewTags,
    openScorecardTags,
    setErrorReason,
    handleAction,
    navigateQuestion,
    toggleMobilePalette,
    openSubmitModal,
    closeSubmitModal,
    finalSubmit,
    openSavedAttempt,
    launchSmartReattempt,
    printScorecard,
    openInteractiveReview,
    closeInteractiveReview,
    setReviewFilter,
    toggleReviewStar,
    toggleReviewSrs,
    saveReviewNote,
    reviewAiAction,
    reviewNext,
    reviewPrev,
    getLastAttempt,
    isExamActive
  };
})();
