// =====================================================================
// MODULE 3: srs.js — Subject → Chapter SRS Builder & Spaced Repetition
// =====================================================================
window.AppSRS = (() => {
  let drillQueue = [];
  let drillIdx = 0;
  let drillTimer = null;
  let drillElapsed = 0;
  let drillAnswered = false;
  let drillSelected = null;
  let drillScopeLabel = '';

  // Deck filter & collapse state
  let activeSubjectFilter = 'all'; // 'all' | 'fld_physics' | 'fld_chemistry' | 'fld_biology' | 'unassigned'
  let activeChapterFilter = 'all'; // 'all' | chapterId | 'unassigned_<subjectId>'
  let activeDueOnly = false;
  let activeSearchQuery = '';
  let collapsedSubjects = new Set();
  let collapsedChapters = new Set();
  let editorCardId = null;
  let cachedFolders = [];

  const UNASSIGNED_SUBJECT_ID = 'unassigned';
  const SUBJECT_META = {
    fld_physics: { id: 'fld_physics', name: 'Physics', icon: '⚛' },
    fld_chemistry: { id: 'fld_chemistry', name: 'Chemistry', icon: '🧪' },
    fld_biology: { id: 'fld_biology', name: 'Biology', icon: '🧬' },
    [UNASSIGNED_SUBJECT_ID]: { id: UNASSIGNED_SUBJECT_ID, name: 'Unassigned / General', icon: '📦' }
  };
  const SUBJECT_ORDER = ['fld_physics', 'fld_chemistry', 'fld_biology', UNASSIGNED_SUBJECT_ID];

  function makeCardId(testId, qIndex, qText) {
    const hash = Array.from(String(qText || '')).reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0);
    return `srs_${testId || 'custom'}_${qIndex}_${Math.abs(hash)}`;
  }

  function isCardDue(card, nowMs = Date.now()) {
    return new Date(card.dueAt || 0).getTime() <= nowMs;
  }

  function getSubjectNameById(subjectId) {
    return (SUBJECT_META[subjectId] && SUBJECT_META[subjectId].name) || 'Unassigned / General';
  }

  function resolveCardPlacement(card, folders) {
    const fList = Array.isArray(folders) ? folders : cachedFolders;
    const fMap = new Map(fList.map(f => [f.id, f]));

    let subjectId = '';
    let chapterId = '';
    let chapterName = '';

    // 1. Explicit chapterId
    if (card && card.chapterId && card.chapterId !== 'unassigned' && !String(card.chapterId).startsWith('unassigned_')) {
      const ch = fMap.get(card.chapterId);
      if (ch) {
        chapterId = ch.id;
        chapterName = ch.chapterNo ? `${ch.chapterNo}. ${ch.name}` : ch.name;
        subjectId = AppDB.getRootSubjectId(ch.id, fList) || '';
      } else if (card.chapterName) {
        chapterId = card.chapterId;
        chapterName = card.chapterName;
      }
    }

    // 2. Legacy folderId pointing to a chapter folder
    if (!chapterId && card && card.folderId && fMap.has(card.folderId)) {
      const f = fMap.get(card.folderId);
      if (f && f.isChapter) {
        chapterId = f.id;
        chapterName = f.chapterNo ? `${f.chapterNo}. ${f.name}` : f.name;
        subjectId = AppDB.getRootSubjectId(f.id, fList) || subjectId;
      } else if (f) {
        const root = AppDB.getRootSubjectId(f.id, fList);
        if (root && SUBJECT_META[root]) subjectId = root;
      }
    }

    // 3. Explicit subjectId or subject string matching Physics/Chemistry/Biology
    if (!subjectId && card && card.subjectId && SUBJECT_META[card.subjectId]) {
      subjectId = card.subjectId;
    }
    if (!subjectId && card && card.subject && typeof AppDB.resolveSubjectIdFromName === 'function') {
      const resolved = AppDB.resolveSubjectIdFromName(card.subject);
      if (resolved && SUBJECT_META[resolved]) subjectId = resolved;
    }

    if (!subjectId || !SUBJECT_META[subjectId]) {
      subjectId = UNASSIGNED_SUBJECT_ID;
    }
    if (!chapterId) {
      chapterId = `unassigned_${subjectId}`;
      chapterName = 'Unassigned / General';
    }

    return {
      subjectId,
      subjectName: getSubjectNameById(subjectId),
      chapterId,
      chapterName
    };
  }

  function computeNextSchedule(card, quality) {
    const cfg = AppDB.getSettings();
    const againMins = Math.max(1, parseInt(cfg.srsAgainMins, 10) || 10);
    const hardBase = Math.max(1, parseInt(cfg.srsHardDays, 10) || 3);
    const goodBase = Math.max(1, parseInt(cfg.srsGoodDays, 10) || 7);
    const easyBase = Math.max(1, parseInt(cfg.srsEasyDays, 10) || 15);
    const mult = Math.max(1.2, parseFloat(cfg.srsEaseMult) || 2.3);
    const maxCap = Math.max(7, parseInt(cfg.srsMaxDays, 10) || 60);

    // Optional FSRS-inspired stability/difficulty dynamic scheduling
    if (cfg.srsAlgorithm === 'fsrs') {
      let stability = Math.max(0.5, Number(card.stability) || Math.max(1, Number(card.intervalDays) || 1));
      let difficulty = Math.min(10, Math.max(1, Number(card.difficulty) || 5));
      let reps = card.reps || 0;
      let lapses = card.lapses || 0;
      let nextDays = 0;
      let nextMs = 0;
      let label = '';

      if (quality === 'again') {
        reps = 0;
        lapses++;
        difficulty = Math.min(10, difficulty + 0.8);
        stability = Math.max(0.5, stability * 0.45);
        nextDays = 0;
        nextMs = againMins * 60 * 1000;
        label = againMins >= 60 ? `${Math.round(againMins / 60)}h` : `${againMins}m`;
      } else if (quality === 'hard') {
        reps++;
        difficulty = Math.min(10, difficulty + 0.25);
        const factor = 1.2 + (10 - difficulty) * 0.05;
        stability = Math.min(maxCap, Math.max(hardBase, stability * factor));
        nextDays = Math.min(maxCap, Math.max(1, Math.round(stability)));
        nextMs = nextDays * 24 * 60 * 60 * 1000;
        label = `${nextDays}d`;
      } else if (quality === 'good') {
        reps++;
        difficulty = Math.max(1, difficulty - 0.1);
        const factor = 1.9 + (10 - difficulty) * 0.14;
        stability = reps <= 1 ? goodBase : Math.min(maxCap, Math.max(goodBase, stability * factor));
        nextDays = Math.min(maxCap, Math.max(1, Math.round(stability)));
        nextMs = nextDays * 24 * 60 * 60 * 1000;
        label = `${nextDays}d`;
      } else {
        reps++;
        difficulty = Math.max(1, difficulty - 0.45);
        const factor = 2.6 + (10 - difficulty) * 0.18;
        stability = reps <= 1 ? easyBase : Math.min(maxCap, Math.max(easyBase, stability * factor));
        nextDays = Math.min(maxCap, Math.max(1, Math.round(stability)));
        nextMs = nextDays * 24 * 60 * 60 * 1000;
        label = `${nextDays}d`;
      }
      return { nextDays, nextMs, ease: card.ease || mult, reps, stability, difficulty, lapses, label };
    }

    let ease = card.ease || mult;
    let reps = (card.reps || 0);
    let nextMs = 0;
    let nextDays = 0;
    let label = '';

    if (quality === 'again') {
      reps = 0;
      nextDays = 0;
      nextMs = againMins * 60 * 1000;
      ease = Math.max(1.3, ease - 0.2);
      label = againMins >= 60 ? `${Math.round(againMins / 60)}h` : `${againMins}m`;
    } else if (quality === 'hard') {
      reps = reps + 1;
      nextDays = reps <= 1 ? hardBase : Math.min(maxCap, Math.max(hardBase, Math.round((card.intervalDays || hardBase) * 1.4)));
      nextMs = nextDays * 24 * 60 * 60 * 1000;
      label = `${nextDays}d`;
    } else if (quality === 'good') {
      reps = reps + 1;
      nextDays = reps <= 1 ? goodBase : Math.min(maxCap, Math.max(goodBase, Math.round((card.intervalDays || goodBase) * ease)));
      nextMs = nextDays * 24 * 60 * 60 * 1000;
      label = `${nextDays}d`;
    } else {
      reps = reps + 1;
      ease = Math.min(3.5, ease + 0.15);
      nextDays = reps <= 1 ? easyBase : Math.min(maxCap, Math.max(easyBase, Math.round((card.intervalDays || easyBase) * ease * 1.25)));
      nextMs = nextDays * 24 * 60 * 60 * 1000;
      label = `${nextDays}d`;
    }

    return { nextDays, nextMs, ease, reps, label };
  }

  async function enrollQuestion({ testId, testTitle, subject, subjectId, folderId, chapterId, chapterName, qIndex, question, lastTimeSec = 0, note = '' }) {
    const id = makeCardId(testId, qIndex, question.text || question.q);
    const existing = await AppDB.get('srs', id);
    const now = new Date().toISOString();
    const cfg = AppDB.getSettings();
    const folders = await AppDB.getAll('folders');
    const placement = resolveCardPlacement({ subjectId, subject, folderId, chapterId, chapterName }, folders);
    const hasRealChapter = placement.chapterId && !String(placement.chapterId).startsWith('unassigned_');

    const record = existing ? {
      ...existing,
      deletedAt: undefined,
      question,
      subjectId: existing.subjectId || placement.subjectId,
      chapterId: existing.chapterId || (hasRealChapter ? placement.chapterId : ''),
      chapterName: existing.chapterName || (hasRealChapter ? placement.chapterName : ''),
      note: note || existing.note || '',
      lastTimeSec: lastTimeSec || existing.lastTimeSec || 0,
      dueAt: now,
      updatedAt: now
    } : {
      id,
      testId: testId || 'custom',
      testTitle: testTitle || 'Mock Test',
      subject: subject || placement.subjectName,
      subjectId: placement.subjectId,
      folderId: folderId || (hasRealChapter ? placement.chapterId : ''),
      chapterId: hasRealChapter ? placement.chapterId : '',
      chapterName: hasRealChapter ? placement.chapterName : '',
      qIndex,
      question,
      note: note || '',
      intervalDays: 0,
      ease: parseFloat(cfg.srsEaseMult) || 2.3,
      reps: 0,
      lastTimeSec,
      bestTimeSec: lastTimeSec || null,
      reviewHistory: [],
      dueAt: now,
      createdAt: now,
      updatedAt: now
    };
    return AppDB.put('srs', record);
  }

  async function isEnrolled(testId, qIndex, qText) {
    const id = makeCardId(testId, qIndex, qText);
    const rec = await AppDB.get('srs', id);
    return !!(rec && !rec.deletedAt);
  }

  async function toggleQuestion(payload) {
    const id = makeCardId(payload.testId, payload.qIndex, payload.question.text || payload.question.q);
    const rec = await AppDB.get('srs', id);
    if (rec && !rec.deletedAt) {
      await AppDB.softDelete('srs', id);
      window.showToast('Removed from Spaced Repetition deck.', 'info');
      await refreshSrsDashboard();
      return false;
    } else {
      await enrollQuestion(payload);
      window.showToast('Added to NEET Spaced Repetition Speed Deck!', 'success');
      await refreshSrsDashboard();
      return true;
    }
  }

  async function autoEnrollFromAttempt(attempt) {
    const cfg = AppDB.getSettings();
    let count = 0;
    const qs = attempt.questions || [];
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      if (!q) continue;
      const myAns = attempt.ans ? attempt.ans[i] : undefined;
      const t = attempt.timeSpent ? (attempt.timeSpent[i] || 0) : 0;
      const isWrong = myAns !== undefined && myAns !== q.correct;
      const isSlow = cfg.autoEnrollSlowSrs && t > (cfg.paceTargetSec || 60);
      const isManualSrs = attempt.srsFlags && attempt.srsFlags[i];

      if ((cfg.autoEnrollWrongSrs && isWrong) || isSlow || isManualSrs) {
        await enrollQuestion({
          testId: attempt.testId,
          testTitle: attempt.testTitle,
          subject: attempt.subject,
          subjectId: attempt.subjectId,
          folderId: attempt.folderId,
          chapterId: attempt.chapterId,
          qIndex: i,
          question: q,
          lastTimeSec: t,
          note: (attempt.notes && attempt.notes[i]) ? attempt.notes[i] : ''
        });
        count++;
      }
    }
    await refreshSrsDashboard();
    return count;
  }

  async function getDueCards() {
    const all = await AppDB.getAll('srs');
    const now = Date.now();
    return all.filter(c => isCardDue(c, now))
      .sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
  }

  function renderForecastHtml(allCards) {
    const days = [];
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    for (let d = 0; d < 7; d++) {
      const dt = new Date(startOfToday);
      dt.setDate(startOfToday.getDate() + d);
      const nextDt = new Date(dt);
      nextDt.setDate(dt.getDate() + 1);
      const count = (allCards || []).filter(c => {
        const ts = new Date(c.dueAt || 0).getTime();
        if (d === 0) return ts < nextDt.getTime();
        return ts >= dt.getTime() && ts < nextDt.getTime();
      }).length;
      const label = d === 0 ? 'Today' : dt.toLocaleDateString(undefined, { weekday: 'short' });
      days.push({ label, count });
    }
    const maxC = Math.max(1, ...days.map(x => x.count));
    return `
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2">
        <div class="flex items-center justify-between text-[11px] font-bold">
          <span class="text-slate-700 uppercase tracking-wide">7-Day Due Forecast</span>
          <span class="text-indigo-600">${AppDB.getSettings().srsAlgorithm === 'fsrs' ? 'FSRS-lite Adaptive' : 'Classic SM-2'}</span>
        </div>
        <div class="grid grid-cols-7 gap-1.5 items-end h-16 pt-2">
          ${days.map((d, i) => {
            const pct = Math.max(d.count > 0 ? 18 : 6, Math.round((d.count / maxC) * 100));
            return `
              <div class="flex flex-col items-center justify-end h-full gap-1">
                <span class="text-[10px] font-extrabold ${d.count > 0 ? (i === 0 ? 'text-rose-600' : 'text-indigo-700') : 'text-slate-400'}">${d.count}</span>
                <div class="w-full max-w-[34px] rounded-t-md ${d.count > 0 ? (i === 0 ? 'bg-rose-500' : 'bg-indigo-500') : 'bg-slate-200'}" style="height:${pct}%"></div>
              </div>
            `;
          }).join('')}
        </div>
        <div class="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-slate-500">
          ${days.map(d => `<span>${d.label}</span>`).join('')}
        </div>
      </div>
    `;
  }

  // ---------------- HIERARCHY GROUPING & FILTERING ----------------
  function buildGroupedCards(allCards, folders) {
    const nowMs = Date.now();
    const subjectBuckets = {};
    SUBJECT_ORDER.forEach(sid => {
      subjectBuckets[sid] = {
        ...SUBJECT_META[sid],
        total: 0,
        due: 0,
        chapters: {}
      };
    });

    const enriched = (allCards || []).map(c => {
      const p = resolveCardPlacement(c, folders);
      return { card: c, placement: p, due: isCardDue(c, nowMs) };
    });

    for (const item of enriched) {
      const { card, placement, due } = item;
      const sb = subjectBuckets[placement.subjectId] || subjectBuckets[UNASSIGNED_SUBJECT_ID];
      sb.total++;
      if (due) sb.due++;
      if (!sb.chapters[placement.chapterId]) {
        sb.chapters[placement.chapterId] = {
          id: placement.chapterId,
          name: placement.chapterName,
          isUnassigned: String(placement.chapterId).startsWith('unassigned_'),
          total: 0,
          due: 0,
          cards: []
        };
      }
      const cb = sb.chapters[placement.chapterId];
      cb.total++;
      if (due) cb.due++;
      cb.cards.push(card);
    }

    // Sort cards inside each chapter by due date ascending
    for (const sid of SUBJECT_ORDER) {
      const sb = subjectBuckets[sid];
      Object.values(sb.chapters).forEach(cb => {
        cb.cards.sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
      });
    }

    return { subjectBuckets, enriched };
  }

  function setSubjectFilter(subjectId) {
    activeSubjectFilter = subjectId || 'all';
    activeChapterFilter = 'all';
    refreshSrsDashboard();
  }

  function setChapterFilter(chapterId) {
    activeChapterFilter = chapterId || 'all';
    refreshSrsDashboard();
  }

  function toggleDueOnly() {
    activeDueOnly = !activeDueOnly;
    refreshSrsDashboard();
  }

  function setSearchQuery(q) {
    activeSearchQuery = String(q || '').trim().toLowerCase();
    refreshSrsDashboard();
  }

  function toggleSubjectCollapse(subjectId) {
    if (collapsedSubjects.has(subjectId)) collapsedSubjects.delete(subjectId);
    else collapsedSubjects.add(subjectId);
    refreshSrsDashboard();
  }

  function toggleChapterCollapse(chapterId) {
    if (collapsedChapters.has(chapterId)) collapsedChapters.delete(chapterId);
    else collapsedChapters.add(chapterId);
    refreshSrsDashboard();
  }

  function renderFilterBar(subjectBuckets) {
    const filterEl = document.getElementById('srs-filter-bar');
    if (!filterEl) return;

    const pillCls = (active) => active
      ? 'px-2.5 py-1.5 rounded-full text-[11px] font-bold bg-slate-900 text-white border border-slate-900 whitespace-nowrap'
      : 'px-2.5 py-1.5 rounded-full text-[11px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 whitespace-nowrap';

    const allTotal = SUBJECT_ORDER.reduce((s, sid) => s + subjectBuckets[sid].total, 0);
    const allDue = SUBJECT_ORDER.reduce((s, sid) => s + subjectBuckets[sid].due, 0);

    const pillsHtml = [
      `<button type="button" onclick="AppSRS.setSubjectFilter('all')" class="${pillCls(activeSubjectFilter === 'all')}">All (${allTotal}${allDue > 0 ? ` • ${allDue} due` : ''})</button>`,
      ...SUBJECT_ORDER.map(sid => {
        const sb = subjectBuckets[sid];
        if (sid === UNASSIGNED_SUBJECT_ID && sb.total === 0 && activeSubjectFilter !== sid) return '';
        const shortName = sid === UNASSIGNED_SUBJECT_ID ? 'Unassigned' : sb.name;
        return `<button type="button" onclick="AppSRS.setSubjectFilter('${sid}')" class="${pillCls(activeSubjectFilter === sid)}">${sb.icon} ${shortName} (${sb.total}${sb.due > 0 ? ` • ${sb.due} due` : ''})</button>`;
      })
    ].join('');

    // Build chapter options matching the selected subject
    const chapterOpts = [];
    const targetSubjects = activeSubjectFilter === 'all' ? SUBJECT_ORDER : [activeSubjectFilter];
    for (const sid of targetSubjects) {
      const sb = subjectBuckets[sid];
      if (!sb) continue;
      Object.values(sb.chapters)
        .sort((a, b) => (a.isUnassigned ? 1 : 0) - (b.isUnassigned ? 1 : 0) || a.name.localeCompare(b.name))
        .forEach(cb => {
          const prefix = activeSubjectFilter === 'all' ? `${sb.icon} ${sb.name === 'Unassigned / General' ? 'Unassigned' : sb.name} → ` : '';
          chapterOpts.push(`<option value="${window.escapeHtml(cb.id)}" ${activeChapterFilter === cb.id ? 'selected' : ''}>${window.escapeHtml(prefix + cb.name)} (${cb.total})</option>`);
        });
    }

    filterEl.innerHTML = `
      <div class="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-xs">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">${pillsHtml}</div>
        <div class="flex flex-col sm:flex-row gap-2">
          <select aria-label="Filter by chapter" onchange="AppSRS.setChapterFilter(this.value)" class="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold">
            <option value="all">All Chapters</option>
            ${chapterOpts.join('')}
          </select>
          <input type="text" value="${window.escapeHtml(activeSearchQuery)}" oninput="AppSRS.setSearchQuery(this.value)" placeholder="Search cards..." class="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs select-text focus:ring-2 focus:ring-indigo-500 focus:outline-none">
          <button type="button" onclick="AppSRS.toggleDueOnly()" class="px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap ${activeDueOnly ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'}">
            ${activeDueOnly ? '✓ Due Only' : 'Due Only'}
          </button>
        </div>
      </div>
    `;
  }

  function renderCardRowHtml(c, nowMs) {
    const isDue = isCardDue(c, nowMs);
    const dueLabel = isDue
      ? `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[10px]">DUE NOW</span>`
      : `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold text-[10px]">Due ${new Date(c.dueAt).toLocaleDateString()}</span>`;
    const qPreview = String(c.question?.text || c.question?.q || '').replace(/<[^>]+>/g, '').slice(0, 140);
    const intervalTag = c.reps > 0 ? `<span class="text-[10px] font-semibold bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded">${c.intervalDays || 0}d • ${c.reps} rep${c.reps === 1 ? '' : 's'}</span>` : `<span class="text-[10px] font-semibold bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded">New</span>`;
    const safeId = window.escapeHtml(c.id).replace(/'/g, '&#39;');
    return `
      <div class="p-3 border border-slate-200 rounded-xl bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${dueLabel}
            ${intervalTag}
            ${c.bestTimeSec ? `<span class="text-[10px] font-mono bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded">Best: ${c.bestTimeSec}s</span>` : ''}
            ${c.testTitle ? `<span class="text-[10px] text-slate-500 truncate max-w-[180px]">&bull; ${window.escapeHtml(c.testTitle)}</span>` : ''}
          </div>
          <div class="text-xs text-slate-800 mt-1 leading-relaxed break-words">${window.escapeHtml(qPreview)}${String(c.question?.text || c.question?.q || '').length > 140 ? '…' : ''}</div>
          ${c.note ? `<div class="text-[10px] text-indigo-700 font-medium mt-0.5 truncate">📝 ${window.escapeHtml(c.note)}</div>` : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-none">
          <button type="button" onclick="AppSRS.startSingleCard('${safeId}')" class="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold">Drill</button>
          <button type="button" onclick="AppSRS.openCardEditor('${safeId}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold">Edit</button>
          <button type="button" onclick="AppSRS.removeCard('${safeId}')" class="px-2 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-[11px] font-semibold">Del</button>
        </div>
      </div>
    `;
  }

  async function refreshSrsDashboard() {
    const all = await AppDB.getAll('srs');
    cachedFolders = await AppDB.getAll('folders');
    const nowMs = Date.now();
    const due = all.filter(c => isCardDue(c, nowMs)).sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
    const cfg = AppDB.getSettings();

    const dueBadge = document.getElementById('srs-due-badge');
    if (dueBadge) dueBadge.innerText = due.length;
    const topDue = document.getElementById('top-srs-due-count');
    if (topDue) topDue.innerText = due.length;

    const forecastEl = document.getElementById('srs-forecast-bar');
    if (forecastEl) forecastEl.innerHTML = renderForecastHtml(all);

    const statsEl = document.getElementById('srs-stats-bar');
    if (statsEl) {
      const capLabel = cfg.srsDailyCap > 0 ? `Cap: ${cfg.srsDailyCap}/day` : 'No cap';
      statsEl.innerHTML = `
        <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-center">
          <div class="text-[10px] font-bold text-rose-700 uppercase">Due Now</div>
          <div class="text-xl font-extrabold text-rose-800">${due.length}</div>
        </div>
        <div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-center">
          <div class="text-[10px] font-bold text-indigo-700 uppercase">Total Deck</div>
          <div class="text-xl font-extrabold text-indigo-900">${all.length}</div>
        </div>
        <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-center">
          <div class="text-[10px] font-bold text-emerald-700 uppercase">${cfg.srsAlgorithm === 'fsrs' ? 'FSRS-lite' : 'Intervals'}</div>
          <div class="text-xs font-extrabold text-emerald-800 mt-1">${capLabel}</div>
        </div>
      `;
    }

    const { subjectBuckets } = buildGroupedCards(all, cachedFolders);
    renderFilterBar(subjectBuckets);

    const listEl = document.getElementById('srs-cards-list');
    if (!listEl) return;
    if (all.length === 0) {
      listEl.innerHTML = `<div class="text-center py-10 px-4 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white space-y-2"><div class="font-bold text-slate-700">No questions in your SRS deck yet.</div><div>Wrong answers auto-add after tests, or tap <strong>+ New Card</strong> above to build a Subject &rarr; Chapter flashcard.</div></div>`;
      return;
    }

    const visibleSubjects = SUBJECT_ORDER.filter(sid => {
      if (activeSubjectFilter !== 'all' && sid !== activeSubjectFilter) return false;
      return subjectBuckets[sid].total > 0;
    });

    const renderedSections = [];
    for (const sid of visibleSubjects) {
      const sb = subjectBuckets[sid];
      const chList = Object.values(sb.chapters)
        .filter(cb => activeChapterFilter === 'all' || cb.id === activeChapterFilter)
        .sort((a, b) => (a.isUnassigned ? 1 : 0) - (b.isUnassigned ? 1 : 0) || a.name.localeCompare(b.name));

      const chBlocks = [];
      let subjMatchedTotal = 0;
      let subjMatchedDue = 0;

      for (const cb of chList) {
        const filteredCards = cb.cards.filter(c => {
          if (activeDueOnly && !isCardDue(c, nowMs)) return false;
          if (activeSearchQuery) {
            const hay = `${c.question?.text || c.question?.q || ''} ${c.note || ''} ${c.testTitle || ''} ${cb.name} ${sb.name}`.toLowerCase();
            if (!hay.includes(activeSearchQuery)) return false;
          }
          return true;
        });
        if (filteredCards.length === 0) continue;

        const chDue = filteredCards.filter(c => isCardDue(c, nowMs)).length;
        subjMatchedTotal += filteredCards.length;
        subjMatchedDue += chDue;
        const chCollapsed = collapsedChapters.has(cb.id);
        const safeChId = window.escapeHtml(cb.id).replace(/'/g, '&#39;');
        const safeChName = window.escapeHtml(cb.name);

        chBlocks.push(`
          <div class="border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden">
            <div class="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onclick="AppSRS.toggleChapterCollapse('${safeChId}')" class="flex items-center gap-2 text-left min-w-0 flex-1">
                <span class="text-slate-400 text-xs flex-none">${chCollapsed ? '▸' : '▾'}</span>
                <span class="font-bold text-xs text-slate-900 truncate">${safeChName}</span>
                <span class="px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[10px] font-bold flex-none">${filteredCards.length}</span>
                ${chDue > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold flex-none">${chDue} due</span>` : ''}
              </button>
              <div class="flex items-center gap-1.5 flex-none">
                <button type="button" onclick="AppSRS.startScopedDrill('chapter', '${safeChId}', false)" ${chDue === 0 ? 'disabled' : ''} class="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold">Due (${chDue})</button>
                <button type="button" onclick="AppSRS.startScopedDrill('chapter', '${safeChId}', true)" class="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold">All</button>
              </div>
            </div>
            ${chCollapsed ? '' : `<div class="px-2.5 pb-2.5 space-y-2">${filteredCards.map(c => renderCardRowHtml(c, nowMs)).join('')}</div>`}
          </div>
        `);
      }

      if (chBlocks.length === 0) continue;
      const isSubjCollapsed = collapsedSubjects.has(sid);
      renderedSections.push(`
        <div class="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div class="px-3.5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <button type="button" onclick="AppSRS.toggleSubjectCollapse('${sid}')" class="flex items-center gap-2 text-left min-w-0 flex-1">
              <span class="text-slate-500 text-xs flex-none">${isSubjCollapsed ? '▸' : '▾'}</span>
              <span class="text-sm">${sb.icon}</span>
              <span class="font-extrabold text-sm text-slate-900 truncate">${sb.name}</span>
              <span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold flex-none">${subjMatchedTotal}</span>
              ${subjMatchedDue > 0 ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold flex-none">${subjMatchedDue} due</span>` : ''}
            </button>
            <div class="flex items-center gap-1.5 flex-none">
              <button type="button" onclick="AppSRS.startScopedDrill('subject', '${sid}', false)" ${subjMatchedDue === 0 ? 'disabled' : ''} class="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xl text-[11px] font-bold">⚡ Drill Due (${subjMatchedDue})</button>
              <button type="button" onclick="AppSRS.startScopedDrill('subject', '${sid}', true)" class="px-2.5 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-[11px] font-bold">All</button>
            </div>
          </div>
          ${isSubjCollapsed ? '' : `<div class="p-3 space-y-2.5">${chBlocks.join('')}</div>`}
        </div>
      `);
    }

    if (renderedSections.length === 0) {
      listEl.innerHTML = `<div class="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white">No SRS cards match your current filters.</div>`;
      return;
    }

    listEl.innerHTML = renderedSections.join('');
    if (window.renderMath) window.renderMath(listEl);
  }

  // ---------------- SRS CARD BUILDER / EDITOR MODAL ----------------
  function populateEditorChapterSelect(subjectId, selectedChapterId = '') {
    const chSel = document.getElementById('srs-edit-chapter');
    if (!chSel) return;
    if (!subjectId || subjectId === UNASSIGNED_SUBJECT_ID) {
      chSel.innerHTML = `<option value="">Unassigned / General</option>`;
      chSel.value = '';
      return;
    }
    const chapters = (cachedFolders || [])
      .filter(f => f.isChapter && !f.deletedAt && AppDB.getRootSubjectId(f.id, cachedFolders) === subjectId)
      .sort((a, b) => (a.classLevel || 11) - (b.classLevel || 11) || (a.chapterNo || 999) - (b.chapterNo || 999) || String(a.name).localeCompare(String(b.name)));

    chSel.innerHTML = `<option value="">Unassigned / General</option>` + chapters.map(ch => {
      const label = `${ch.classLevel ? `[Cl ${ch.classLevel}] ` : ''}${ch.chapterNo ? `${ch.chapterNo}. ` : ''}${ch.name}`;
      return `<option value="${window.escapeHtml(ch.id)}">${window.escapeHtml(label)}</option>`;
    }).join('');
    if (selectedChapterId && chapters.some(c => c.id === selectedChapterId)) {
      chSel.value = selectedChapterId;
    } else {
      chSel.value = '';
    }
  }

  function onEditorSubjectChange() {
    const sid = document.getElementById('srs-edit-subject')?.value || UNASSIGNED_SUBJECT_ID;
    populateEditorChapterSelect(sid, '');
  }

  async function openCardEditor(cardId = null) {
    cachedFolders = await AppDB.getAll('folders');
    editorCardId = cardId || null;

    const titleEl = document.getElementById('srs-edit-modal-title');
    const subjSel = document.getElementById('srs-edit-subject');
    const qInput = document.getElementById('srs-edit-qtext');
    const solInput = document.getElementById('srs-edit-solution');
    const noteInput = document.getElementById('srs-edit-note');
    const previewBox = document.getElementById('srs-edit-preview');
    if (previewBox) previewBox.classList.add('hidden');

    if (cardId) {
      const card = await AppDB.get('srs', cardId);
      if (!card) return window.showToast('SRS card not found.', 'warn');
      const p = resolveCardPlacement(card, cachedFolders);
      if (titleEl) titleEl.innerText = 'Edit SRS Card';
      if (subjSel) subjSel.value = p.subjectId;
      populateEditorChapterSelect(p.subjectId, String(p.chapterId).startsWith('unassigned_') ? '' : p.chapterId);
      if (qInput) qInput.value = (card.question && (card.question.text || card.question.q)) || '';
      const opts = (card.question && Array.isArray(card.question.options)) ? card.question.options : ['', '', '', ''];
      for (let i = 0; i < 4; i++) {
        const el = document.getElementById(`srs-edit-opt-${i}`);
        if (el) el.value = opts[i] || '';
      }
      const corIdx = Math.min(3, Math.max(0, Number(card.question && card.question.correct) || 0));
      const radio = document.querySelector(`input[name="srs-edit-correct"][value="${corIdx}"]`);
      if (radio) radio.checked = true;
      if (solInput) solInput.value = (card.question && (card.question.solution || card.question.explanation)) || '';
      if (noteInput) noteInput.value = card.note || '';
    } else {
      if (titleEl) titleEl.innerText = 'New SRS Flashcard';
      const defaultSubj = activeSubjectFilter !== 'all' ? activeSubjectFilter : 'fld_physics';
      if (subjSel) subjSel.value = defaultSubj;
      const defaultCh = (activeChapterFilter !== 'all' && !String(activeChapterFilter).startsWith('unassigned_')) ? activeChapterFilter : '';
      populateEditorChapterSelect(defaultSubj, defaultCh);
      if (qInput) qInput.value = '';
      for (let i = 0; i < 4; i++) {
        const el = document.getElementById(`srs-edit-opt-${i}`);
        if (el) el.value = '';
      }
      const radio = document.querySelector('input[name="srs-edit-correct"][value="0"]');
      if (radio) radio.checked = true;
      if (solInput) solInput.value = '';
      if (noteInput) noteInput.value = '';
    }

    document.getElementById('srs-editor-modal')?.classList.remove('hidden');
  }

  function closeCardEditor() {
    document.getElementById('srs-editor-modal')?.classList.add('hidden');
    editorCardId = null;
  }

  function previewEditorMath() {
    const box = document.getElementById('srs-edit-preview');
    if (!box) return;
    const q = document.getElementById('srs-edit-qtext')?.value || '';
    const sol = document.getElementById('srs-edit-solution')?.value || '';
    const opts = [0, 1, 2, 3].map(i => document.getElementById(`srs-edit-opt-${i}`)?.value || '').filter(Boolean);
    box.innerHTML = `
      <div class="text-[10px] font-bold text-indigo-700 uppercase mb-1">Math Preview</div>
      <div class="text-xs font-semibold text-slate-900 mb-1.5">${q || '<em>(Empty question)</em>'}</div>
      ${opts.length ? `<div class="grid grid-cols-2 gap-1 text-[11px] mb-1.5">${opts.map((o, i) => `<div class="px-2 py-1 bg-white border border-slate-200 rounded">${i + 1}. ${o}</div>`).join('')}</div>` : ''}
      ${sol ? `<div class="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2"><strong>Solution:</strong> ${sol}</div>` : ''}
    `;
    box.classList.remove('hidden');
    if (window.renderMath) window.renderMath(box);
  }

  async function saveCardFromEditor() {
    const qText = (document.getElementById('srs-edit-qtext')?.value || '').trim();
    if (!qText) return window.showToast('Please enter a question prompt first.', 'warn');

    const options = [0, 1, 2, 3].map(i => (document.getElementById(`srs-edit-opt-${i}`)?.value || '').trim());
    const nonEmptyOpts = options.filter(Boolean);
    if (nonEmptyOpts.length < 2) {
      return window.showToast('Please enter at least 2 answer options.', 'warn');
    }
    const checkedRadio = document.querySelector('input[name="srs-edit-correct"]:checked');
    const rawCorrect = checkedRadio ? parseInt(checkedRadio.value, 10) : 0;
    const correct = Math.min(Math.max(0, rawCorrect), 3);

    const subjectId = document.getElementById('srs-edit-subject')?.value || UNASSIGNED_SUBJECT_ID;
    const subjectName = getSubjectNameById(subjectId);
    const chapterIdRaw = document.getElementById('srs-edit-chapter')?.value || '';
    const chObj = chapterIdRaw ? cachedFolders.find(f => f.id === chapterIdRaw) : null;
    const chapterName = chObj ? (chObj.chapterNo ? `${chObj.chapterNo}. ${chObj.name}` : chObj.name) : '';
    const solution = (document.getElementById('srs-edit-solution')?.value || '').trim();
    const note = (document.getElementById('srs-edit-note')?.value || '').trim();
    const now = new Date().toISOString();
    const cfg = AppDB.getSettings();

    if (editorCardId) {
      const existing = await AppDB.get('srs', editorCardId);
      if (!existing) return window.showToast('Original card not found.', 'error');
      const updated = {
        ...existing,
        subject: subjectName,
        subjectId,
        folderId: chObj ? chObj.id : (subjectId !== UNASSIGNED_SUBJECT_ID ? subjectId : ''),
        chapterId: chObj ? chObj.id : '',
        chapterName,
        note,
        question: {
          ...(existing.question || {}),
          text: qText,
          options,
          correct,
          solution
        },
        updatedAt: now
      };
      await AppDB.put('srs', updated);
      window.showToast('SRS card updated (schedule preserved)!', 'success');
    } else {
      const newRec = {
        id: makeCardId('custom', Date.now(), qText),
        testId: 'custom',
        testTitle: chapterName || 'Custom SRS Card',
        subject: subjectName,
        subjectId,
        folderId: chObj ? chObj.id : (subjectId !== UNASSIGNED_SUBJECT_ID ? subjectId : ''),
        chapterId: chObj ? chObj.id : '',
        chapterName,
        qIndex: 0,
        question: { text: qText, options, correct, solution },
        note,
        intervalDays: 0,
        ease: parseFloat(cfg.srsEaseMult) || 2.3,
        reps: 0,
        lastTimeSec: 0,
        bestTimeSec: null,
        reviewHistory: [],
        dueAt: now,
        createdAt: now,
        updatedAt: now
      };
      await AppDB.put('srs', newRec);
      window.showToast(`Added card to ${subjectName}${chapterName ? ' → ' + chapterName : ''}!`, 'success');
    }

    closeCardEditor();
    await refreshSrsDashboard();
  }

  async function removeCard(id) {
    await AppDB.softDelete('srs', id);
    await refreshSrsDashboard();
    window.showToast('Moved SRS card to Trash.', 'info');
  }

  async function startDueDrill(includeAll = false) {
    let queue = includeAll ? await AppDB.getAll('srs') : await getDueCards();
    const cap = parseInt(AppDB.getSettings().srsDailyCap, 10) || 0;
    if (!includeAll && cap > 0 && queue.length > cap) {
      queue = queue.slice(0, cap);
      window.showToast(`Daily cap applied: drilling top ${cap} due cards.`, 'info');
    }
    drillQueue = queue;
    drillScopeLabel = includeAll ? 'All Deck' : 'Due Now';
    if (drillQueue.length === 0) {
      return window.showToast(includeAll ? 'Your SRS deck is empty!' : 'All caught up! No cards due right now.', 'info');
    }
    drillIdx = 0;
    document.getElementById('srs-drill-modal').classList.remove('hidden');
    loadDrillCard();
  }

  async function startScopedDrill(scopeType, scopeId, includeAll = false) {
    const all = await AppDB.getAll('srs');
    const folders = await AppDB.getAll('folders');
    const nowMs = Date.now();
    let label = '';
    let queue = all.filter(c => {
      const p = resolveCardPlacement(c, folders);
      if (scopeType === 'subject') {
        label = p.subjectId === scopeId ? p.subjectName : label;
        return p.subjectId === scopeId;
      }
      if (scopeType === 'chapter') {
        label = p.chapterId === scopeId ? `${p.subjectName} → ${p.chapterName}` : label;
        return p.chapterId === scopeId;
      }
      return true;
    });
    if (!includeAll) {
      queue = queue.filter(c => isCardDue(c, nowMs));
    }
    queue.sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
    const cap = parseInt(AppDB.getSettings().srsDailyCap, 10) || 0;
    if (!includeAll && cap > 0 && queue.length > cap) {
      queue = queue.slice(0, cap);
      window.showToast(`Daily cap applied: drilling top ${cap} due cards.`, 'info');
    }
    if (queue.length === 0) {
      return window.showToast(includeAll ? 'No cards in this section yet.' : 'No due cards in this section right now!', 'info');
    }
    drillQueue = queue;
    drillScopeLabel = label || 'Filtered Drill';
    drillIdx = 0;
    document.getElementById('srs-drill-modal').classList.remove('hidden');
    loadDrillCard();
  }

  async function startCramDrill(daysAhead = 3) {
    const all = await AppDB.getAll('srs');
    const cutoff = Date.now() + daysAhead * 24 * 60 * 60 * 1000;
    drillQueue = all
      .filter(c => new Date(c.dueAt || 0).getTime() <= cutoff)
      .sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
    drillScopeLabel = `Cram Next ${daysAhead}d`;
    if (drillQueue.length === 0) {
      return window.showToast(`No cards due within the next ${daysAhead} days!`, 'info');
    }
    drillIdx = 0;
    document.getElementById('srs-drill-modal').classList.remove('hidden');
    window.showToast(`Cram mode: ${drillQueue.length} card(s) due in next ${daysAhead}d`, 'info');
    loadDrillCard();
  }

  async function startSingleCard(id) {
    const c = await AppDB.get('srs', id);
    if (!c) return;
    drillQueue = [c];
    drillScopeLabel = '';
    drillIdx = 0;
    document.getElementById('srs-drill-modal').classList.remove('hidden');
    loadDrillCard();
  }

  function closeDrill() {
    if (drillTimer) clearInterval(drillTimer);
    document.getElementById('srs-drill-modal').classList.add('hidden');
    refreshSrsDashboard();
  }

  function loadDrillCard() {
    if (drillTimer) clearInterval(drillTimer);
    const card = drillQueue[drillIdx];
    if (!card) {
      closeDrill();
      return window.showToast('SRS Speed Drill Complete!', 'success');
    }

    drillElapsed = 0;
    drillAnswered = false;
    drillSelected = null;

    const p = resolveCardPlacement(card, cachedFolders);
    document.getElementById('srs-drill-progress').innerText = `Card ${drillIdx + 1} / ${drillQueue.length}${drillScopeLabel ? ` • ${drillScopeLabel}` : ''}`;
    document.getElementById('srs-drill-meta').innerText = `${p.subjectName} → ${p.chapterName}${card.testTitle ? ` • ${card.testTitle}` : ''}`;
    document.getElementById('srs-drill-rating-bar').classList.add('hidden');
    document.getElementById('srs-drill-solution-box').classList.add('hidden');
    document.getElementById('srs-drill-ai-output').classList.add('hidden');

    // Update Anki button labels dynamically for this card
    document.getElementById('srs-btn-again').innerText = `Again (${computeNextSchedule(card, 'again').label})`;
    document.getElementById('srs-btn-hard').innerText = `Hard (${computeNextSchedule(card, 'hard').label})`;
    document.getElementById('srs-btn-good').innerText = `Good (${computeNextSchedule(card, 'good').label})`;
    document.getElementById('srs-btn-easy').innerText = `Easy (${computeNextSchedule(card, 'easy').label})`;

    const q = card.question;
    let qHtml = q.text || q.q || '';
    if (q.image) qHtml += `<br><img src="${q.image}" class="max-w-full h-auto mt-2 border rounded">`;
    if (q.svg) qHtml += `<div class="mt-2">${q.svg}</div>`;
    document.getElementById('srs-drill-qtext').innerHTML = qHtml;

    const noteEl = document.getElementById('srs-drill-note');
    if (card.note) {
      noteEl.innerText = `Your Note: ${card.note}`;
      noteEl.classList.remove('hidden');
    } else {
      noteEl.classList.add('hidden');
    }

    const optsEl = document.getElementById('srs-drill-options');
    optsEl.innerHTML = '';
    (q.options || []).forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.className = 'w-full text-left p-3 border border-gray-300 rounded-xl bg-white hover:bg-blue-50 transition flex items-center gap-2.5 text-sm font-medium';
      btn.innerHTML = `<span class="w-6 h-6 rounded-full border border-gray-400 flex items-center justify-center text-xs font-bold flex-none">${i + 1}</span><span class="flex-1">${opt}</span>`;
      btn.onclick = () => selectDrillOption(i);
      optsEl.appendChild(btn);
    });

    updateDrillStopwatchUI();
    drillTimer = setInterval(() => {
      if (!drillAnswered) {
        drillElapsed++;
        updateDrillStopwatchUI();
      }
    }, 1000);

    if (window.renderMath) window.renderMath(document.getElementById('srs-drill-modal'));
  }

  function updateDrillStopwatchUI() {
    const el = document.getElementById('srs-drill-stopwatch');
    const target = AppDB.getSettings().paceTargetSec || 60;
    el.innerText = `${drillElapsed}s`;
    if (drillElapsed < Math.round(target * 0.75)) {
      el.className = 'font-mono font-bold px-2.5 py-1 rounded-lg text-xs bg-emerald-100 text-emerald-800 border border-emerald-300';
    } else if (drillElapsed <= target) {
      el.className = 'font-mono font-bold px-2.5 py-1 rounded-lg text-xs bg-amber-100 text-amber-800 border border-amber-300';
    } else {
      el.className = 'font-mono font-bold px-2.5 py-1 rounded-lg text-xs bg-red-100 text-red-800 border border-red-300 animate-pulse';
    }
  }

  function selectDrillOption(optIdx) {
    if (drillAnswered) return;
    drillAnswered = true;
    drillSelected = optIdx;
    if (drillTimer) clearInterval(drillTimer);

    const card = drillQueue[drillIdx];
    const q = card.question;
    const isCorrect = optIdx === q.correct;

    const btns = document.getElementById('srs-drill-options').children;
    for (let i = 0; i < btns.length; i++) {
      btns[i].disabled = true;
      if (i === q.correct) {
        btns[i].className = 'w-full text-left p-3 border-2 border-emerald-500 bg-emerald-50 rounded-xl flex items-center gap-2.5 text-sm font-bold text-emerald-950';
      } else if (i === optIdx && !isCorrect) {
        btns[i].className = 'w-full text-left p-3 border-2 border-red-500 bg-red-50 rounded-xl flex items-center gap-2.5 text-sm font-bold text-red-950';
      }
    }

    document.getElementById('srs-drill-solution').innerHTML = q.solution || 'No explanation provided.';
    document.getElementById('srs-drill-solution-box').classList.remove('hidden');
    document.getElementById('srs-drill-rating-bar').classList.remove('hidden');
    if (window.renderMath) window.renderMath(document.getElementById('srs-drill-solution-box'));
  }

  async function rateCard(quality) {
    const card = drillQueue[drillIdx];
    const sched = computeNextSchedule(card, quality);
    const nowIso = new Date().toISOString();
    card.intervalDays = sched.nextDays;
    card.ease = sched.ease;
    card.reps = sched.reps;
    if (sched.stability !== undefined) card.stability = sched.stability;
    if (sched.difficulty !== undefined) card.difficulty = sched.difficulty;
    if (sched.lapses !== undefined) card.lapses = sched.lapses;
    card.dueAt = new Date(Date.now() + sched.nextMs).toISOString();
    card.lastTimeSec = drillElapsed;
    if (drillSelected === card.question.correct) {
      card.bestTimeSec = card.bestTimeSec ? Math.min(card.bestTimeSec, drillElapsed) : drillElapsed;
    }
    const hist = Array.isArray(card.reviewHistory) ? card.reviewHistory.slice(-19) : [];
    hist.push({ at: nowIso, quality, timeSec: drillElapsed });
    card.reviewHistory = hist;
    card.updatedAt = nowIso;

    await AppDB.put('srs', card);
    drillIdx++;
    loadDrillCard();
  }

  function askAiCurrentCard(mode) {
    const card = drillQueue[drillIdx];
    if (!card) return;
    AppAI.askEmbeddedGemini(
      card.question,
      drillSelected,
      drillElapsed,
      card.note,
      mode,
      document.getElementById('srs-drill-ai-output')
    );
  }

  return {
    enrollQuestion,
    isEnrolled,
    toggleQuestion,
    autoEnrollFromAttempt,
    getDueCards,
    refreshSrsDashboard,
    setSubjectFilter,
    setChapterFilter,
    toggleDueOnly,
    setSearchQuery,
    toggleSubjectCollapse,
    toggleChapterCollapse,
    openCardEditor,
    closeCardEditor,
    onEditorSubjectChange,
    previewEditorMath,
    saveCardFromEditor,
    removeCard,
    startDueDrill,
    startScopedDrill,
    startCramDrill,
    startSingleCard,
    closeDrill,
    rateCard,
    askAiCurrentCard
  };
})();
