// =====================================================================
// MODULE 5: exam.js — Authentic NTA CBT Engine, Smart Reattempt & Review
// =====================================================================
window.AppExam = (() => {
  const SESSION_KEY = 'NTA_CBT_AIR1_ACTIVE_SESSION';

  let QUESTIONS_DATA = [];
  let ACTIVE_META = {
    id: null,
    folderId: 'fld_physics',
    title: 'Custom Mock Test',
    subject: 'Physics',
    duration: 90,
    mode: 'exam' // 'exam' | 'tutor'
  };
  let LAST_ATTEMPT = null;
  let timerInterval = null;

  let state = {
    isStarted: false,
    isPaused: false,
    isFinished: false,
    cur: 0,
    remTime: 5400,
    ans: {},
    stat: {},
    timeSpent: {},
    stars: {},
    notes: {},
    srsFlags: {},
    tutorChecked: {},
    candidate: 'CANDIDATE 101',
    meta: null
  };

  let reviewData = { all: [], correct: [], incorrect: [], skipped: [], starred: [], marked: [] };
  let currentReviewFilter = 'all';
  let currentReviewQIdx = 0;

  function normalizeQuestions(arr) {
    return (arr || []).map((q, i) => ({
      id: i + 1,
      text: q.q || q.text || 'Untitled Question',
      image: q.image || null,
      svg: q.svg || null,
      options: Array.isArray(q.options) ? q.options : [],
      correct: typeof q.correct === 'number' ? q.correct : 0,
      solution: q.explanation || q.solution || 'No explanation provided.'
    }));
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
    QUESTIONS_DATA = normalizeQuestions(questions);
    ACTIVE_META = {
      ...ACTIVE_META,
      ...meta
    };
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

  function checkExistingSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && !parsed.isFinished && parsed.remTime > 0 && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        document.getElementById('resume-banner').classList.remove('hidden');
      }
    } catch (e) {}
  }

  function startTest({ questions = null, meta = null, shuffle = false, mode = null } = {}) {
    if (questions) QUESTIONS_DATA = normalizeQuestions(questions);
    if (QUESTIONS_DATA.length === 0) {
      return window.showToast('Load a test (or click "Load 3-Q Demo") first!', 'warn');
    }

    if (shuffle) {
      QUESTIONS_DATA = shuffleArray(QUESTIONS_DATA).map((q, i) => ({ ...q, id: i + 1 }));
    }

    const cfg = AppDB.getSettings();
    const candInput = document.getElementById('candidate-name-input');
    const titleInput = document.getElementById('test-title-input');
    const subjInput = document.getElementById('test-subject-input');
    const folderInput = document.getElementById('test-folder-select');
    const timerInput = document.getElementById('test-timer-input');
    const modeSelect = document.getElementById('test-mode-select');

    const finalMeta = meta ? { ...ACTIVE_META, ...meta } : {
      id: ACTIVE_META.id || ('test_' + Date.now()),
      folderId: folderInput ? folderInput.value : ACTIVE_META.folderId,
      title: (titleInput && titleInput.value.trim()) || ACTIVE_META.title || 'Mock Test',
      subject: (subjInput && subjInput.value.trim()) || ACTIVE_META.subject || 'Physics',
      duration: parseInt((timerInput && timerInput.value) || ACTIVE_META.duration, 10) || 90,
      mode: mode || (modeSelect ? modeSelect.value : 'exam')
    };
    if (mode) finalMeta.mode = mode;
    ACTIVE_META = finalMeta;

    const candidate = (candInput && candInput.value.trim()) || cfg.candidateName || 'CANDIDATE 101';
    AppDB.saveSettings({ candidateName: candidate });

    state = {
      isStarted: true,
      isPaused: false,
      isFinished: false,
      cur: 0,
      remTime: (finalMeta.duration || 90) * 60,
      ans: {},
      stat: {},
      timeSpent: {},
      stars: {},
      notes: {},
      srsFlags: {},
      tutorChecked: {},
      candidate,
      meta: finalMeta
    };

    for (let i = 0; i < QUESTIONS_DATA.length; i++) {
      state.stat[i] = 'not_visited';
      state.timeSpent[i] = 0;
    }

    saveSession();
    launchExamUI();
  }

  function resumeSavedTest() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      QUESTIONS_DATA = parsed.questions || [];
      ACTIVE_META = parsed.meta || ACTIVE_META;
      state = {
        stars: {},
        notes: {},
        srsFlags: {},
        tutorChecked: {},
        ...parsed,
        isPaused: false
      };
      launchExamUI();
    } catch (e) {
      window.showToast('Could not resume session.', 'error');
    }
  }

  function discardSavedState() {
    localStorage.removeItem(SESSION_KEY);
    document.getElementById('resume-banner').classList.add('hidden');
  }

  function saveSession() {
    if (!state.isStarted || state.isFinished) return;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...state, questions: QUESTIONS_DATA }));
    } catch (e) {}
  }

  function launchExamUI() {
    document.getElementById('setup-screen').classList.add('hidden');
    document.getElementById('results-screen').classList.add('hidden');
    document.getElementById('interactive-review-screen').classList.add('hidden');

    document.getElementById('header-candidate-name').innerText = state.candidate;
    const modeTag = ACTIVE_META.mode === 'tutor' ? ' [TUTOR]' : '';
    document.getElementById('header-test-title').innerText = `${ACTIVE_META.subject} — ${ACTIVE_META.title}${modeTag}`;
    document.getElementById('pal-section-name').innerText = `SECTION: ${ACTIVE_META.subject}`;
    document.getElementById('pal-total').innerText = QUESTIONS_DATA.length + ' MCQs';

    initPalette();
    loadQ(state.cur);
    startTimer();
  }

  function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      if (state.isPaused || state.isFinished) return;
      state.remTime--;
      state.timeSpent[state.cur] = (state.timeSpent[state.cur] || 0) + 1;
      updateTimeUI();
      if (state.remTime <= 0) {
        state.remTime = 0;
        finalSubmit();
      } else {
        saveSession();
      }
    }, 1000);
  }

  function updateTimeUI() {
    let m = Math.floor(state.remTime / 60).toString().padStart(2, '0');
    let s = (state.remTime % 60).toString().padStart(2, '0');
    document.getElementById('timer-display').innerText = `${m}:${s}`;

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
    saveSession();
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

  function loadQ(idx) {
    state.cur = idx;
    if (state.stat[idx] === 'not_visited') state.stat[idx] = 'not_answered';

    let q = QUESTIONS_DATA[idx];
    document.getElementById('q-number-badge').innerText = idx + 1;
    document.getElementById('mobile-badge').innerText = idx + 1;

    // Update Star, Note & SRS pills in question top bar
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

    // Sync note box value
    document.getElementById('in-test-note-input').value = state.notes[idx] || '';

    // Question text + diagram
    let qTextHtml = q.text;
    if (q.image) qTextHtml += '<br><img src="' + q.image + '" class="max-w-full h-auto mt-3 border border-gray-300 rounded shadow-sm">';
    if (q.svg) qTextHtml += '<div class="mt-3">' + q.svg + '</div>';
    document.getElementById('question-text').innerHTML = qTextHtml;

    // Options
    let opts = document.getElementById('options-container');
    opts.innerHTML = '';
    const tutorRevealed = (ACTIVE_META.mode === 'tutor' && state.tutorChecked[idx]);

    q.options.forEach((opt, i) => {
      let isSel = state.ans[idx] === i;
      let style = isSel ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600 shadow-sm' : 'bg-white hover:bg-gray-50 border-gray-300';
      if (tutorRevealed) {
        if (i === q.correct) style = 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500';
        else if (isSel && i !== q.correct) style = 'bg-red-50 border-red-500 ring-1 ring-red-500';
      }
      let l = document.createElement('label');
      l.className = `flex items-center p-2.5 sm:p-3.5 border rounded-lg cursor-pointer ${style}`;
      l.innerHTML = `<input type="radio" name="opt" ${isSel ? 'checked' : ''} onchange="AppExam.selectOption(${i})" class="mr-2.5 sm:mr-3 w-4 h-4 text-blue-600 cursor-pointer"><span class="font-bold mr-2 text-xs sm:text-sm text-gray-600">(${i + 1})</span> <span class="flex-1 text-sm sm:text-base font-medium">${opt}</span>`;
      opts.appendChild(l);
    });

    // Tutor mode controls
    const tutorBar = document.getElementById('tutor-mode-bar');
    const tutorSol = document.getElementById('tutor-solution-box');
    if (ACTIVE_META.mode === 'tutor') {
      tutorBar.classList.remove('hidden');
      if (tutorRevealed) {
        tutorSol.innerHTML = `<strong>Correct Answer: (${q.correct + 1})</strong><div class="mt-1">${q.solution}</div>`;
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
    if (window.triggerMathRender) setTimeout(window.triggerMathRender, 20);
    saveSession();
  }

  function selectOption(i) {
    state.ans[state.cur] = i;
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
    saveSession();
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

  function openSubmitModal() { updatePal(); document.getElementById('submit-modal').classList.remove('hidden'); }
  function closeSubmitModal() { document.getElementById('submit-modal').classList.add('hidden'); }

  async function finalSubmit() {
    clearInterval(timerInterval);
    state.isFinished = true;
    closeSubmitModal();
    localStorage.removeItem(SESSION_KEY);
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

    const attemptRecord = {
      id: 'att_' + Date.now(),
      testId: ACTIVE_META.id,
      folderId: ACTIVE_META.folderId || 'fld_physics',
      testTitle: ACTIVE_META.title || 'Mock Test',
      subject: ACTIVE_META.subject || 'General',
      candidate: state.candidate,
      mode: ACTIVE_META.mode || 'exam',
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
    QUESTIONS_DATA = normalizeQuestions(rec.questions || []);
    LAST_ATTEMPT = rec;
    state.ans = rec.ans || {};
    state.stat = rec.stat || {};
    state.timeSpent = rec.timeSpent || {};
    state.stars = rec.stars || {};
    state.notes = rec.notes || {};
    document.getElementById('setup-screen').classList.add('hidden');
    renderScorecard(rec);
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
            </div>
            <div class="text-xs font-mono bg-white px-2 py-1 border rounded shadow-sm text-gray-600">Time: <b>${tM}:${tS}</b></div>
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
        </div>
      `;
    });

    document.getElementById('results-screen').classList.remove('hidden');
    document.getElementById('res-title').innerText = rec.testTitle || 'Examination Scorecard';
    document.getElementById('res-timestamp').innerText = `${new Date(rec.completedAt).toLocaleString()} | ${rec.subject} | Candidate: ${rec.candidate}`;
    document.getElementById('sol-container').innerHTML = html;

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

    if (window.triggerMathRender) setTimeout(window.triggerMathRender, 20);
  }

  // ---------------- SMART REATTEMPT ENGINE ----------------
  function launchSmartReattempt(subset, mode = 'exam') {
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
        id: LAST_ATTEMPT.testId,
        folderId: LAST_ATTEMPT.folderId,
        title: `${LAST_ATTEMPT.testTitle} (${label})`,
        subject: LAST_ATTEMPT.subject,
        duration: estMins,
        mode
      }
    });
    window.showToast(`Started ${label} drill (${subsetQs.length} Qs, ${mode.toUpperCase()} mode)!`, 'success');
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

    // Star & SRS buttons in Review
    const starBtn = document.getElementById('rev-star-btn');
    starBtn.innerText = isStarred ? '★ Starred' : '☆ Star';
    starBtn.className = isStarred
      ? 'px-2.5 py-1 rounded text-xs font-bold bg-amber-400 text-amber-950 border border-amber-500'
      : 'px-2.5 py-1 rounded text-xs font-semibold bg-white text-gray-700 border border-gray-300 hover:bg-amber-50';

    const inSrs = await AppSRS.isEnrolled(rec?.testId, idx, q.text);
    const srsBtn = document.getElementById('rev-srs-btn');
    srsBtn.innerText = inSrs ? '🔁 In SRS Deck' : '🔁 Add to SRS';
    srsBtn.className = inSrs
      ? 'px-2.5 py-1 rounded text-xs font-bold bg-rose-100 text-rose-800 border border-rose-400'
      : 'px-2.5 py-1 rounded text-xs font-semibold bg-white text-gray-700 border border-gray-300 hover:bg-rose-50';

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
      div.innerHTML = `${iconHtml}<span class="flex-1 font-medium text-sm sm:text-base">${opt}</span>`;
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

    if (window.triggerMathRender) setTimeout(window.triggerMathRender, 20);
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

  // Windows / Desktop Keyboard Shortcuts during active Exam
  window.addEventListener('keydown', (e) => {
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
    }
  });

  return {
    normalizeQuestions,
    setLoadedQuestions,
    getLoadedQuestions,
    checkExistingSession,
    startTest,
    resumeSavedTest,
    discardSavedState,
    togglePause,
    selectOption,
    checkTutorNow,
    toggleInTestStar,
    toggleInTestSrs,
    toggleInTestNoteDrawer,
    saveInTestNote,
    appendQuickTag,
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
