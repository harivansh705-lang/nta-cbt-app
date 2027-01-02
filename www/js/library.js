// =====================================================================
// MODULE: library.js — Subject -> Chapter -> Test -> Nested Attempts,
//                      Launch Sheet & Scoped Multi-Tag Roll-Up
// =====================================================================
window.AppLibrary = (() => {
  // Navigation & filter state
  let activeSubjectId = 'fld_physics'; // 'fld_physics' | 'fld_chemistry' | 'fld_biology' | 'other'
  let subjectView = 'chapters';        // 'chapters' | 'tags'
  let classFilter = 'all';             // 'all' | '11' | '12' | 'other'
  let activeChapterId = null;          // null | chapter folder id
  let chapterTab = 'tests';            // 'tests' | 'tags'
  let chapterTagFilter = new Set();    // multi-select tagIds inside Chapter Tags
  let subjectTagFilter = new Set();    // multi-select tagIds inside Subject Tags
  let subjectTagClass = 'all';         // 'all' | '11' | '12'
  let subjectTagChapters = new Set();  // multi-select chapterIds inside Subject Tags
  let expandedTestIds = new Set();     // expanded nested Attempts rows
  let searchQuery = '';

  // Modal state
  let launchState = null; // { test, chapter, subject, mode, categories: Set, tagIds: Set, qSets }
  let importChapterCtx = null; // { chapterId, subjectId, classLevel, label }
  let editChapterId = null;

  function getSubjectMeta(id) {
    return AppDB.SUBJECTS.find(s => s.id === id) || { id: 'other', name: 'Other / General', short: 'OTH', color: 'slate', icon: '📦' };
  }

  function getTestQuestionKeys(test) {
    return (test.questions || []).map((q, i) =>
      (q._meta && q._meta.qKey) || AppDB.makeQuestionKey(test.id, i, q.text || q.q)
    );
  }

  function getAttemptsForTest(testId, allAttempts) {
    return (allAttempts || [])
      .filter(a => (a.sourceTestId || a.testId) === testId)
      .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
  }

  function buildTestQuestionSets(test, allAttempts) {
    const qs = test.questions || [];
    const qKeys = getTestQuestionKeys(test);
    const keyToIdx = new Map();
    qKeys.forEach((k, i) => keyToIdx.set(k, i));

    const testAttempts = getAttemptsForTest(test.id, allAttempts); // newest first
    const latestAnsStatus = new Map(); // qIdx -> 'correct' | 'wrong'
    const markedSet = new Set();

    for (const att of testAttempts) {
      const attQs = att.questions || [];
      const attKeys = Array.isArray(att.questionKeys) ? att.questionKeys : [];
      for (let i = 0; i < attQs.length; i++) {
        let origIdx = -1;
        const aKey = attKeys[i] || (attQs[i] && attQs[i]._meta && attQs[i]._meta.qKey);
        if (aKey && keyToIdx.has(aKey)) {
          origIdx = keyToIdx.get(aKey);
        } else if (attQs.length === qs.length && attQs[i] && qs[i] && (attQs[i].text || attQs[i].q) === (qs[i].text || qs[i].q)) {
          origIdx = i;
        }
        if (origIdx < 0) continue;

        const ans = att.ans ? att.ans[i] : undefined;
        if (ans !== undefined && !latestAnsStatus.has(origIdx)) {
          latestAnsStatus.set(origIdx, ans === qs[origIdx].correct ? 'correct' : 'wrong');
        }
        const st = att.stat ? att.stat[i] : '';
        const isStar = !!(att.stars && att.stars[i]);
        if (isStar || st === 'marked' || st === 'marked_answered') {
          markedSet.add(origIdx);
        }
      }
    }

    const unattempted = new Set();
    const wrong = new Set();
    for (let i = 0; i < qs.length; i++) {
      const status = latestAnsStatus.get(i);
      if (!status) unattempted.add(i);
      else if (status === 'wrong') wrong.add(i);
    }

    // Tag -> Set<qIdx>
    const tagSets = {};
    for (const t of AppTags.getCachedTags()) tagSets[t.id] = new Set();
    for (let i = 0; i < qKeys.length; i++) {
      const tids = AppTags.getQuestionTagIds(qKeys[i]);
      for (const tid of tids) {
        if (!tagSets[tid]) tagSets[tid] = new Set();
        tagSets[tid].add(i);
      }
    }

    // Repeat frequency [Asked N×] extraction
    const parseAsked = (window.AppDB && typeof AppDB.parseAskedCount === 'function')
      ? AppDB.parseAskedCount
      : (typeof window.parseAskedCount === 'function' ? window.parseAskedCount : () => null);
    const askedCounts = qs.map(q => parseAsked(q));
    let askedTaggedCount = 0;
    let askedUntaggedCount = 0;
    const askedPresetCounts = { eq1: 0, gt2: 0, gt5: 0, gt10: 0 };
    for (const n of askedCounts) {
      if (n === null || n === undefined) {
        askedUntaggedCount++;
      } else {
        askedTaggedCount++;
        if (n === 1) askedPresetCounts.eq1++;
        if (n > 2) askedPresetCounts.gt2++;
        if (n > 5) askedPresetCounts.gt5++;
        if (n > 10) askedPresetCounts.gt10++;
      }
    }

    return {
      qKeys,
      unattempted,
      wrong,
      marked: markedSet,
      tagSets,
      askedCounts,
      askedTaggedCount,
      askedUntaggedCount,
      askedPresetCounts,
      total: qs.length
    };
  }

  function getDraftsForTest(testId, drafts) {
    return (drafts || [])
      .filter(d => d && d.status === 'in_progress' && (d.sourceTestId || d.testId) === testId)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  function getDraftProgressSummary(d) {
    const total = Array.isArray(d.questions) ? d.questions.length : (d.questionKeys ? d.questionKeys.length : 0);
    const answered = d.ans ? Object.keys(d.ans).filter(k => d.ans[k] !== undefined && d.ans[k] !== null).length : 0;
    const curQ = Math.min(Math.max(1, (Number(d.cur) || 0) + 1), Math.max(1, total));
    return { total, answered, curQ };
  }

  function matchesAskedFilter(askedCount, state) {
    const preset = state.askedPreset || 'all';
    if (preset === 'all') return true;
    const isTagged = askedCount !== null && askedCount !== undefined && Number.isFinite(askedCount);
    if (!isTagged) return !!state.includeUntaggedAsked;
    if (preset === '1') return askedCount === 1;
    if (preset === 'gt2') return askedCount > 2;
    if (preset === 'gt5') return askedCount > 5;
    if (preset === 'gt10') return askedCount > 10;
    if (preset === 'custom') {
      const rawMin = String(state.askedMin || '').trim();
      const rawMax = String(state.askedMax || '').trim();
      const min = rawMin !== '' ? Math.max(0, parseInt(rawMin, 10)) : 1;
      const max = rawMax !== '' ? Math.max(0, parseInt(rawMax, 10)) : Infinity;
      if (!Number.isFinite(min) && rawMin !== '') return false;
      if (Number.isNaN(max)) return false;
      return askedCount >= min && askedCount <= max;
    }
    return true;
  }

  function getFilteredTestIndices(state) {
    const { categories, tagIds, qSets } = state;
    let base;
    if (categories.size === 0 && tagIds.size === 0) {
      base = Array.from({ length: qSets.total }, (_, i) => i);
    } else {
      const result = new Set();
      if (categories.has('unattempted')) qSets.unattempted.forEach(i => result.add(i));
      if (categories.has('wrong')) qSets.wrong.forEach(i => result.add(i));
      if (categories.has('marked')) qSets.marked.forEach(i => result.add(i));
      tagIds.forEach(tid => {
        if (qSets.tagSets[tid]) qSets.tagSets[tid].forEach(i => result.add(i));
      });
      base = Array.from(result).sort((a, b) => a - b);
    }
    if ((state.askedPreset || 'all') === 'all') return base;
    return base.filter(i => matchesAskedFilter(qSets.askedCounts[i], state));
  }

  function describeAskedFilter(state) {
    const preset = state.askedPreset || 'all';
    if (preset === 'all') return '';
    let label = '';
    if (preset === '1') label = 'Asked 1×';
    else if (preset === 'gt2') label = 'Asked > 2×';
    else if (preset === 'gt5') label = 'Asked > 5×';
    else if (preset === 'gt10') label = 'Asked > 10×';
    else if (preset === 'custom') {
      const rawMin = String(state.askedMin || '').trim();
      const rawMax = String(state.askedMax || '').trim();
      if (rawMin && rawMax) label = `Asked ${rawMin}×–${rawMax}×`;
      else if (rawMin) label = `Asked ≥ ${rawMin}×`;
      else if (rawMax) label = `Asked ≤ ${rawMax}×`;
      else label = 'Asked (Tagged)';
    }
    if (state.includeUntaggedAsked) label += ' + Untagged';
    return label;
  }

  function describeLaunchFilter(state) {
    const parts = [];
    if (state.categories.has('unattempted')) parts.push('Unattempted');
    if (state.categories.has('wrong')) parts.push('Wrong / Mistakes');
    if (state.categories.has('marked')) parts.push('Marked / Bookmarked');
    state.tagIds.forEach(tid => {
      const t = AppTags.getTagById(tid);
      if (t) parts.push(`Tag: ${t.name}`);
    });
    const askedLabel = describeAskedFilter(state);
    if (askedLabel) parts.push(askedLabel);
    return parts.length > 0 ? parts.join(' • ') : 'All Questions';
  }

  // ---------------- MAIN RENDER ----------------
  async function render() {
    const root = document.getElementById('library-root');
    if (!root) return;

    await AppTags.refreshCache();
    const folders = await AppDB.getAll('folders');
    const tests = (await AppDB.getAll('tests')).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const attempts = await AppDB.getAll('attempts');
    const drafts = (window.AppDB && typeof AppDB.getActiveDrafts === 'function')
      ? await AppDB.getActiveDrafts()
      : [];
    const badge = document.getElementById('bank-count-badge');
    if (badge) badge.innerText = tests.length;

    const folderMap = Object.fromEntries(folders.map(f => [f.id, f]));

    // Validate activeChapterId still exists
    if (activeChapterId && !folderMap[activeChapterId]) {
      activeChapterId = null;
    }

    // Subject counts
    const subjectTestCounts = { fld_physics: 0, fld_chemistry: 0, fld_biology: 0, other: 0 };
    tests.forEach(t => {
      const sid = AppDB.getRootSubjectId(t.folderId, folders);
      if (sid && subjectTestCounts[sid] !== undefined) subjectTestCounts[sid]++;
      else subjectTestCounts.other++;
    });

    // If viewing inside a specific Chapter
    if (activeChapterId) {
      const ch = folderMap[activeChapterId];
      renderChapterDetail(root, ch, folders, tests, attempts, drafts);
      if (window.renderMath) window.renderMath(root);
      return;
    }

    const subjTabsHtml = AppDB.SUBJECTS.map(s => {
      const active = activeSubjectId === s.id;
      const styles = {
        blue: active ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300',
        amber: active ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300',
        emerald: active ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
      }[s.color];
      return `
        <button onclick="AppLibrary.selectSubject('${s.id}')" class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border font-bold text-xs sm:text-sm transition ${styles}">
          <span class="flex items-center gap-1.5"><span>${s.icon}</span><span>${s.name}</span></span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${active ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-600'}">${subjectTestCounts[s.id]}</span>
        </button>
      `;
    }).join('');

    const otherActive = activeSubjectId === 'other';
    const otherTabHtml = `
      <button onclick="AppLibrary.selectSubject('other')" class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border font-bold text-xs sm:text-sm transition ${otherActive ? 'bg-slate-800 text-white border-slate-800 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}">
        <span class="flex items-center gap-1.5"><span>📦</span><span>Other</span></span>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${otherActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}">${subjectTestCounts.other}</span>
      </button>
    `;

    let bodyHtml = '';
    if (activeSubjectId === 'other') {
      bodyHtml = renderOtherLegacySection(folders, tests, attempts, drafts);
    } else if (subjectView === 'tags') {
      bodyHtml = renderSubjectTagsView(activeSubjectId, folders, tests);
    } else {
      bodyHtml = renderSubjectChaptersView(activeSubjectId, folders, tests, attempts, drafts);
    }

    const viewSwitchHtml = activeSubjectId !== 'other' ? `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex bg-slate-200/80 p-1 rounded-xl text-xs font-bold">
          <button onclick="AppLibrary.setSubjectView('chapters')" class="px-3.5 py-1.5 rounded-lg transition ${subjectView === 'chapters' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">📖 Chapters</button>
          <button onclick="AppLibrary.setSubjectView('tags')" class="px-3.5 py-1.5 rounded-lg transition ${subjectView === 'tags' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">🏷 ${getSubjectMeta(activeSubjectId).name} Tags</button>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button onclick="AppTools.openBuilder('${activeSubjectId}')" class="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs">🧩 Mix Builder</button>
          <button onclick="AppTags.openTagManager()" class="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold">🏷 Tags</button>
          ${subjectView === 'chapters' ? `<button onclick="AppLibrary.openAddChapter()" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs">+ Chapter</button>` : ''}
        </div>
      </div>
    ` : `
      <div class="flex items-center justify-between gap-2">
        <div class="text-xs text-slate-500">Full Mocks &amp; legacy folders stay accessible here — zero data lost.</div>
        <button onclick="AppTags.openTagManager()" class="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold">🏷 Manage Tags</button>
      </div>
    `;

    const prevSearchFocused = document.activeElement && document.activeElement.id === 'lib-search-input';
    const prevSelStart = prevSearchFocused ? document.activeElement.selectionStart : null;

    root.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">${subjTabsHtml}${otherTabHtml}</div>
      ${viewSwitchHtml}
      ${bodyHtml}
    `;
    if (prevSearchFocused) {
      const inp = document.getElementById('lib-search-input');
      if (inp) {
        inp.focus();
        if (prevSelStart !== null) {
          try { inp.setSelectionRange(prevSelStart, prevSelStart); } catch (e) {}
        }
      }
    }
    if (window.renderMath) window.renderMath(root);
  }

  function renderSubjectChaptersView(subjectId, folders, tests, attempts, drafts = []) {
    const chapters = AppDB.getChaptersForSubject(subjectId, folders);
    const chapterIds = new Set(chapters.map(c => c.id));
    const subjectFolderIds = AppDB.getDescendantFolderIds(subjectId, folders);

    // Unmapped tests under this subject (e.g., saved directly to Physics root or legacy sub-folder)
    const legacyTests = tests.filter(t => subjectFolderIds.has(t.folderId) && !chapterIds.has(t.folderId));

    const q = searchQuery.toLowerCase().trim();
    const filteredChapters = chapters.filter(ch => {
      if (classFilter === '11' && String(ch.classLevel) !== '11') return false;
      if (classFilter === '12' && String(ch.classLevel) !== '12') return false;
      if (classFilter === 'other') return false;
      if (q) {
        const chMatch = ch.name.toLowerCase().includes(q) || String(ch.chapterNo).includes(q);
        const testMatch = tests.some(t => t.folderId === ch.id && (t.title || '').toLowerCase().includes(q));
        return chMatch || testMatch;
      }
      return true;
    });

    const filteredLegacy = (classFilter === 'all' || classFilter === 'other')
      ? legacyTests.filter(t => !q || (t.title || '').toLowerCase().includes(q))
      : [];

    const clsPill = (val, label) => `
      <button onclick="AppLibrary.setClassFilter('${val}')" class="px-3 py-1 rounded-full text-xs font-bold border transition ${classFilter === val ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">${label}</button>
    `;

    const chapterRowsHtml = filteredChapters.length > 0 ? filteredChapters.map((ch) => {
      const chTests = tests.filter(t => t.folderId === ch.id);
      const chTestIds = new Set(chTests.map(t => t.id));
      const chDraftCount = (drafts || []).filter(d => d.status === 'in_progress' && (chTestIds.has(d.sourceTestId || d.testId) || d.chapterId === ch.id)).length;
      const taggedCount = AppTags.getChapterTaggedRecords(ch.id).length;
      const mastery = window.AppAnalytics ? AppAnalytics.computeChapterMastery(chTests, attempts) : null;
      const accCls = mastery && mastery.acc !== null
        ? (mastery.acc >= 75 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : mastery.acc >= 50 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-700 border-red-200')
        : '';
      const clsBadge = String(ch.classLevel) === '12'
        ? 'bg-purple-50 text-purple-700 border-purple-200'
        : 'bg-sky-50 text-sky-700 border-sky-200';
      const idxInAll = chapters.findIndex(x => x.id === ch.id);

      return `
        <div class="group bg-white border border-slate-200 hover:border-indigo-300 rounded-2xl px-3.5 py-3 transition card-hover flex items-center justify-between gap-2">
          <button onclick="AppLibrary.openChapter('${ch.id}')" class="flex items-center gap-3 min-w-0 flex-1 text-left">
            <span class="w-8 h-8 rounded-xl bg-slate-100 group-hover:bg-indigo-50 text-slate-700 group-hover:text-indigo-700 font-extrabold text-xs flex items-center justify-center flex-none">${ch.chapterNo || '•'}</span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-bold text-xs sm:text-sm text-slate-900 truncate">${window.escapeHtml(ch.name)}</span>
                <span class="px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${clsBadge}">Cls ${ch.classLevel || 11}</span>
                ${mastery && mastery.acc !== null ? `<span class="px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${accCls}">${mastery.acc}% acc</span>` : ''}
                ${chDraftCount > 0 ? `<span class="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">⏯ ${chDraftCount} resume</span>` : ''}
              </div>
              <div class="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                <span><strong class="text-slate-700">${chTests.length}</strong> ${chTests.length === 1 ? 'test' : 'tests'}</span>
                ${mastery && mastery.total > 0 ? `<span>• ${mastery.correct + mastery.wrong}/${mastery.total} solved</span>` : ''}
                ${taggedCount > 0 ? `<span class="text-indigo-600 font-semibold">• 🏷 ${taggedCount}</span>` : ''}
              </div>
              ${mastery && mastery.total > 0 && window.AppAnalytics ? `<div class="mt-1.5 max-w-[220px]">${AppAnalytics.renderMasteryBarHtml(mastery, true)}</div>` : ''}
            </div>
          </button>
          <div class="flex items-center gap-1 flex-none">
            <button onclick="AppLibrary.moveChapter('${ch.id}', -1)" ${idxInAll <= 0 ? 'disabled' : ''} title="Move up" class="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-25 text-xs font-bold">↑</button>
            <button onclick="AppLibrary.moveChapter('${ch.id}', 1)" ${idxInAll >= chapters.length - 1 ? 'disabled' : ''} title="Move down" class="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-25 text-xs font-bold">↓</button>
            <button onclick="AppLibrary.openEditChapter('${ch.id}')" title="Edit chapter" class="w-7 h-7 rounded-lg text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 text-xs font-bold">✎</button>
            <button onclick="AppLibrary.openChapter('${ch.id}')" class="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-[11px] font-bold hidden sm:inline-block">Open &rarr;</button>
          </div>
        </div>
      `;
    }).join('') : (classFilter !== 'other' ? `<div class="text-center py-8 text-xs text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl">No chapters match your filter.</div>` : '');

    const legacySectionHtml = filteredLegacy.length > 0 ? `
      <div class="space-y-2 pt-3 border-t border-slate-200">
        <div class="text-xs font-extrabold text-slate-600 flex items-center gap-2">
          <span>📂 Other / Unmapped ${getSubjectMeta(subjectId).name} Tests</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px]">${filteredLegacy.length}</span>
        </div>
        <div class="space-y-2.5">
          ${filteredLegacy.map(t => renderTestCardHtml(t, folders, attempts, true, drafts)).join('')}
        </div>
      </div>
    ` : '';

    return `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          ${clsPill('all', 'All')}
          ${clsPill('11', 'Class 11')}
          ${clsPill('12', 'Class 12')}
          ${legacyTests.length > 0 ? clsPill('other', `Other (${legacyTests.length})`) : ''}
        </div>
        <input id="lib-search-input" value="${window.escapeHtml(searchQuery)}" oninput="AppLibrary.setSearch(this.value)" type="text" placeholder="Search chapter or test..." class="w-full sm:w-56 px-3.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none">
      </div>
      <div class="space-y-2">${chapterRowsHtml}</div>
      ${legacySectionHtml}
    `;
  }

  function renderOtherLegacySection(folders, tests, attempts, drafts = []) {
    const legacyTests = tests.filter(t => !AppDB.getRootSubjectId(t.folderId, folders));
    const q = searchQuery.toLowerCase().trim();
    const filtered = legacyTests.filter(t => !q || `${t.title} ${t.subject}`.toLowerCase().includes(q));

    return `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <input value="${window.escapeHtml(searchQuery)}" oninput="AppLibrary.setSearch(this.value)" type="text" placeholder="Search full mocks / other tests..." class="flex-1 min-w-[200px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none">
        <button onclick="AppLibrary.openChapterImport('fld_fullmocks')" class="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs">+ Import Full Mock</button>
      </div>
      <div class="space-y-2.5">
        ${filtered.length > 0
          ? filtered.map(t => renderTestCardHtml(t, folders, attempts, true, drafts)).join('')
          : `<div class="text-center py-10 text-xs text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl">No Full Mocks or unmapped tests yet. You can import one here or move any test into a chapter.</div>`}
      </div>
    `;
  }

  function renderChapterDetail(root, ch, folders, tests, attempts, drafts = []) {
    const subj = getSubjectMeta(ch.parentId);
    const chTests = tests.filter(t => t.folderId === ch.id);
    const taggedRecords = AppTags.getChapterTaggedRecords(ch.id);

    const clsBadge = String(ch.classLevel) === '12'
      ? 'bg-purple-100 text-purple-800 border-purple-200'
      : 'bg-sky-100 text-sky-800 border-sky-200';

    const testsBody = chTests.length > 0
      ? `<div class="space-y-3">${chTests.map(t => renderTestCardHtml(t, folders, attempts, false, drafts)).join('')}</div>`
      : `<div class="text-center py-10 bg-white border border-dashed border-slate-300 rounded-2xl space-y-2">
          <div class="text-sm font-bold text-slate-700">No test sheets in this chapter yet</div>
          <div class="text-xs text-slate-500">Add a Distinct PYQ Sheet, Gap Sheet, or Variation Sheet directly into this chapter.</div>
          <button onclick="AppLibrary.openChapterImport('${ch.id}')" class="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs">+ Import Test Sheet</button>
        </div>`;

    const tagsBody = renderChapterTagsPanel(ch, taggedRecords, folders);

    root.innerHTML = `
      <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <button onclick="AppLibrary.closeChapter()" class="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1">&larr; Back to ${window.escapeHtml(subj.name)} Chapters</button>
            <div class="flex items-center gap-2 mt-1 flex-wrap">
              <span class="w-7 h-7 rounded-lg bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center flex-none">${ch.chapterNo || '•'}</span>
              <h2 class="font-extrabold text-base text-slate-900 truncate">${window.escapeHtml(ch.name)}</h2>
              <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${clsBadge}">Class ${ch.classLevel || 11}</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button onclick="AppLibrary.openEditChapter('${ch.id}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold">✎ Edit</button>
            <button onclick="AppLibrary.deleteChapter('${ch.id}')" class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl text-xs font-bold">Trash</button>
            <button onclick="AppLibrary.openChapterImport('${ch.id}')" class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs">+ Import Test</button>
          </div>
        </div>

        <div class="inline-flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
          <button onclick="AppLibrary.setChapterTab('tests')" class="px-3.5 py-1.5 rounded-lg transition ${chapterTab === 'tests' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">📄 Tests (${chTests.length})</button>
          <button onclick="AppLibrary.setChapterTab('tags')" class="px-3.5 py-1.5 rounded-lg transition ${chapterTab === 'tags' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">🏷 Chapter Tags (${taggedRecords.length})</button>
        </div>
      </div>

      ${chapterTab === 'tags' ? tagsBody : testsBody}
    `;
  }

  function renderTestCardHtml(t, folders, attempts, showLocation = false, drafts = []) {
    const testAttempts = getAttemptsForTest(t.id, attempts);
    const testDrafts = getDraftsForTest(t.id, drafts);
    const latestDraft = testDrafts[0] || null;
    const isExpanded = expandedTestIds.has(t.id);
    const qCount = t.questionCount || (t.questions && t.questions.length) || 0;
    const pathStr = AppDB.getFolderPath(t.folderId, folders);

    const chaptersForMove = folders
      .filter(f => f.isChapter || f.id === 'fld_fullmocks' || !f.parentId)
      .sort((a, b) => AppDB.getFolderPath(a.id, folders).localeCompare(AppDB.getFolderPath(b.id, folders)));
    const moveOpts = chaptersForMove.map(f =>
      `<option value="${f.id}" ${f.id === t.folderId ? 'selected' : ''}>${window.escapeHtml(AppDB.getFolderPath(f.id, folders))}</option>`
    ).join('');

    const bestScore = testAttempts.length
      ? testAttempts.reduce((best, a) => (!best || a.score > best.score ? a : best), null)
      : null;
    const testMastery = window.AppAnalytics ? AppAnalytics.computeTestMastery(t, attempts) : null;

    const draftStripHtml = latestDraft ? (() => {
      const ds = getDraftProgressSummary(latestDraft);
      const isPractice = AppExam.normalizeMode(latestDraft.mode) === 'practice';
      const modePill = isPractice
        ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
        : '<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
      const filtStr = latestDraft.filterLabel && latestDraft.filterLabel !== 'All Questions'
        ? ` • ${window.escapeHtml(latestDraft.filterLabel)}`
        : '';
      const timeStr = latestDraft.updatedAt ? new Date(latestDraft.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      return `
        <div class="border-t border-amber-200 bg-amber-50/90 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap font-bold text-amber-950">
              <span>⏯ Incomplete</span>
              ${modePill}
              <span>Q${ds.curQ}/${ds.total}</span>
              <span class="text-amber-800 font-semibold">• ${ds.answered} answered${filtStr}</span>
            </div>
            ${timeStr ? `<div class="text-[10px] text-amber-800/90 mt-0.5">Saved ${new Date(latestDraft.updatedAt).toLocaleDateString()} at ${timeStr}</div>` : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-none">
            <button onclick="AppExam.resumeDraft('${latestDraft.id}')" class="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-extrabold shadow-xs">▶ Resume</button>
            <button onclick="AppExam.discardDraft('${latestDraft.id}')" class="px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-amber-300 rounded-xl text-[11px] font-bold">Discard</button>
          </div>
        </div>
      `;
    })() : '';

    const draftRowsInAttempts = testDrafts.map(d => {
      const ds = getDraftProgressSummary(d);
      const isPractice = AppExam.normalizeMode(d.mode) === 'practice';
      const modeBadge = isPractice
        ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
        : '<span class="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
      return `
        <div class="bg-amber-50 border border-amber-300 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-bold text-xs text-amber-950">⏯ In Progress — Q${ds.curQ}/${ds.total}</span>
              ${modeBadge}
              ${d.filterLabel && d.filterLabel !== 'All Questions' ? `<span class="px-1.5 py-0.5 rounded-md bg-white text-amber-900 border border-amber-200 text-[10px] font-semibold">${window.escapeHtml(d.filterLabel)}</span>` : ''}
            </div>
            <div class="text-[11px] text-amber-800 mt-0.5">${ds.answered} answered &bull; Saved ${d.updatedAt ? new Date(d.updatedAt).toLocaleString() : 'recently'}</div>
          </div>
          <div class="flex items-center gap-1.5 flex-none">
            <button onclick="AppExam.resumeDraft('${d.id}')" class="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold">▶ Resume</button>
            <button onclick="AppExam.discardDraft('${d.id}')" class="px-2 py-1 bg-white hover:bg-red-50 text-red-700 border border-amber-300 rounded-lg text-[11px] font-bold">Discard</button>
          </div>
        </div>
      `;
    }).join('');

    const attemptsHtml = isExpanded ? `
      <div class="border-t border-slate-100 bg-slate-50/70 p-3 space-y-2">
        <div class="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase px-1">
          <span>Attempts History (${testAttempts.length}${testDrafts.length ? ` + ${testDrafts.length} saved` : ''})</span>
          <button onclick="AppLibrary.openLaunchModal('${t.id}')" class="text-indigo-600 hover:underline normal-case">+ New Attempt</button>
        </div>
        ${draftRowsInAttempts}
        ${testAttempts.length === 0 && testDrafts.length === 0 ? `
          <div class="text-center py-4 px-3 bg-white rounded-xl border border-dashed border-slate-200 space-y-2">
            <div class="text-xs text-slate-500">No attempts yet — jump straight in:</div>
            <div class="flex items-center justify-center gap-2">
              <button onclick="AppLibrary.quickLaunchTestMode('${t.id}', 'practice')" class="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs">⚡ Practice Now</button>
              <button onclick="AppLibrary.quickLaunchTestMode('${t.id}', 'test')" class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs">🎯 Start Test</button>
            </div>
          </div>
        ` : testAttempts.map((a, idx) => {
          const isPractice = AppExam.normalizeMode(a.mode) === 'practice';
          const modeBadge = isPractice
            ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">Practice</span>'
            : '<span class="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">Test</span>';
          const nameLabel = a.attemptName || `${isPractice ? 'Practice' : 'Attempt'} #${testAttempts.length - idx}`;
          const filterTag = a.filterLabel && a.filterLabel !== 'All Questions'
            ? `<span class="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">${window.escapeHtml(a.filterLabel)}</span>`
            : '';
          return `
            <div class="bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition">
              <button onclick="AppUI.openAttemptScorecard('${a.id}')" class="min-w-0 flex-1 text-left">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-bold text-xs text-slate-900 truncate">${window.escapeHtml(nameLabel)}</span>
                  ${modeBadge}
                  ${filterTag}
                </div>
                <div class="text-[11px] text-slate-500 mt-0.5">
                  ${new Date(a.completedAt).toLocaleDateString()} &bull; Score <strong class="text-slate-800">${a.score}/${a.maxScore}</strong> &bull; Acc <strong class="text-emerald-700">${a.accuracy}%</strong>
                </div>
              </button>
              <div class="flex items-center gap-1.5 flex-none">
                <button onclick="AppLibrary.renameAttempt('${a.id}')" title="Rename attempt" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold">✎ Rename</button>
                <button onclick="AppUI.openAttemptScorecard('${a.id}')" class="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold">Analysis</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    return `
      <div class="bg-white border ${latestDraft ? 'border-amber-300' : 'border-slate-200'} rounded-2xl shadow-xs overflow-hidden card-hover hover:border-indigo-300 transition">
        <div class="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <button onclick="AppLibrary.openLaunchModal('${t.id}')" class="text-left block w-full group">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-extrabold text-sm text-slate-900 group-hover:text-indigo-700 transition">${window.escapeHtml(t.title)}</span>
                ${t.driveFileId ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">☁ Drive</span>' : ''}
                ${showLocation ? `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">📁 ${window.escapeHtml(pathStr)}</span>` : ''}
              </div>
              <div class="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                <strong class="text-slate-700">${qCount} Qs</strong>
                <span>&bull;</span>
                <span>${t.duration || 45} mins</span>
                ${bestScore ? `<span>&bull;</span><span class="text-emerald-700 font-semibold">Best: ${bestScore.score}/${bestScore.maxScore} (${bestScore.accuracy}%)</span>` : ''}
              </div>
              ${testMastery && testMastery.total > 0 && window.AppAnalytics ? `
                <div class="mt-2 max-w-xs space-y-0.5">
                  ${AppAnalytics.renderMasteryBarHtml(testMastery, true)}
                  <div class="text-[10px] text-slate-500 font-semibold flex gap-2">
                    <span class="text-emerald-700">${testMastery.correct}✓</span>
                    <span class="text-red-600">${testMastery.wrong}✗</span>
                    <span>${testMastery.unattempted} left</span>
                  </div>
                </div>
              ` : ''}
            </button>
            <div class="mt-2 flex items-center gap-2 flex-wrap">
              <button onclick="AppLibrary.toggleTestAttempts('${t.id}')" class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${isExpanded ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">
                ${isExpanded ? '▾' : '▸'} Attempts (${testAttempts.length}${testDrafts.length ? ` + ${testDrafts.length}` : ''})
              </button>
              <select onchange="AppUI.moveTestToFolder('${t.id}', this.value)" title="Move to chapter" class="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-600 max-w-[190px]">
                ${moveOpts}
              </select>
            </div>
          </div>
          <div class="flex items-center gap-1.5 flex-none">
            <button onclick="AppLibrary.openLaunchModal('${t.id}')" class="px-4 py-2 ${latestDraft ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-emerald-600 hover:bg-emerald-700'} text-white rounded-xl text-xs font-extrabold shadow-xs">${latestDraft ? 'Start New' : 'Launch &rarr;'}</button>
            <button onclick="AppSync.uploadSingleTestToDrive('${t.id}')" title="Upload to Google Drive" class="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold">☁</button>
            <button onclick="AppUI.trashItem('tests', '${t.id}')" title="Move to Trash" class="px-2.5 py-2 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl text-xs font-bold">🗑</button>
          </div>
        </div>
        ${draftStripHtml}
        ${attemptsHtml}
      </div>
    `;
  }

  // ---------------- CHAPTER-ISOLATED TAGS PANEL ----------------
  function renderChapterTagsPanel(ch, allChapterRecords, folders) {
    const tags = AppTags.getCachedTags();
    const counts = AppTags.buildTagCountsMap(allChapterRecords);
    const filtered = chapterTagFilter.size > 0
      ? allChapterRecords.filter(r => r.activeTagIds.some(id => chapterTagFilter.has(id)))
      : allChapterRecords;

    const chipsHtml = `
      <button onclick="AppLibrary.clearChapterTagFilter()" class="px-3 py-1 rounded-full text-xs font-bold border transition ${chapterTagFilter.size === 0 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">
        All Tagged (${allChapterRecords.length})
      </button>
      ${tags.map(t => {
        const active = chapterTagFilter.has(t.id);
        return `
          <button onclick="AppLibrary.toggleChapterTagFilter('${t.id}')" style="${active ? `background:${t.color};border-color:${t.color};color:#fff` : `border-color:${t.color}55;color:${t.color}`}" class="px-3 py-1 rounded-full text-xs font-bold border transition bg-white">
            ${window.escapeHtml(t.name)} (${counts[t.id] || 0})
          </button>
        `;
      }).join('')}
    `;

    const cardsHtml = filtered.length > 0
      ? filtered.map((rec, i) => renderTaggedQuestionCard(rec, i, folders, 'chapter')).join('')
      : `<div class="text-center py-10 text-xs text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl">
          ${allChapterRecords.length === 0
            ? 'No tagged questions in this chapter yet. Open any test in this chapter and tap <strong>🏷 Tags</strong> during Practice, Test, or Review!'
            : 'No questions match the selected tag filter.'}
        </div>`;

    return `
      <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-xs font-extrabold text-slate-900">Strictly ${window.escapeHtml(ch.name)}</div>
            <div class="text-[11px] text-slate-500">Isolated to this chapter — never mixes questions from other chapters.</div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button onclick="AppLibrary.printChapterTaggedBooklet()" ${filtered.length === 0 ? 'disabled' : ''} class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-xl text-xs font-bold">🖨 Booklet</button>
            <button onclick="AppTags.openTagManager()" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold">Tags</button>
            <button onclick="AppLibrary.launchChapterTagged('practice')" ${filtered.length === 0 ? 'disabled' : ''} class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold">⚡ Practice (${filtered.length})</button>
            <button onclick="AppLibrary.launchChapterTagged('test')" ${filtered.length === 0 ? 'disabled' : ''} class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold">🎯 Test (${filtered.length})</button>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5">${chipsHtml}</div>
      </div>
      <div class="space-y-2.5">${cardsHtml}</div>
    `;
  }

  // ---------------- SUBJECT-WIDE TAGS ROLL-UP VIEW ----------------
  function renderSubjectTagsView(subjectId, folders) {
    const subj = getSubjectMeta(subjectId);
    const chapters = AppDB.getChaptersForSubject(subjectId, folders);
    const tags = AppTags.getCachedTags();

    const scopedRecords = AppTags.getSubjectTaggedRecords(subjectId, {
      classFilter: subjectTagClass,
      chapterFilterIds: subjectTagChapters,
      folders
    });
    const counts = AppTags.buildTagCountsMap(scopedRecords);
    const filtered = subjectTagFilter.size > 0
      ? scopedRecords.filter(r => r.activeTagIds.some(id => subjectTagFilter.has(id)))
      : scopedRecords;

    const clsPill = (val, label) => `
      <button onclick="AppLibrary.setSubjectTagClass('${val}')" class="px-3 py-1 rounded-full text-xs font-bold border transition ${subjectTagClass === val ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">${label}</button>
    `;

    const chapterChips = chapters
      .filter(ch => subjectTagClass === 'all' || String(ch.classLevel) === subjectTagClass)
      .map(ch => {
        const active = subjectTagChapters.has(ch.id);
        return `<button onclick="AppLibrary.toggleSubjectTagChapter('${ch.id}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}">${ch.chapterNo}. ${window.escapeHtml(ch.name)}</button>`;
      }).join('');

    const tagChips = `
      <button onclick="AppLibrary.clearSubjectTagFilter()" class="px-3 py-1 rounded-full text-xs font-bold border transition ${subjectTagFilter.size === 0 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">
        All Tags (${scopedRecords.length})
      </button>
      ${tags.map(t => {
        const active = subjectTagFilter.has(t.id);
        return `
          <button onclick="AppLibrary.toggleSubjectTagFilter('${t.id}')" style="${active ? `background:${t.color};border-color:${t.color};color:#fff` : `border-color:${t.color}55;color:${t.color}`}" class="px-3 py-1 rounded-full text-xs font-bold border transition bg-white">
            ${window.escapeHtml(t.name)} (${counts[t.id] || 0})
          </button>
        `;
      }).join('')}
    `;

    const cardsHtml = filtered.length > 0
      ? filtered.map((rec, i) => renderTaggedQuestionCard(rec, i, folders, 'subject')).join('')
      : `<div class="text-center py-10 text-xs text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl">
          No tagged questions across ${subj.name} match your current filters yet.
        </div>`;

    return `
      <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-extrabold text-sm text-slate-900">🏷 All ${subj.name} Tags Roll-Up (Class 11 &amp; 12)</h3>
            <p class="text-[11px] text-slate-500">Aggregated across all ${subj.name} chapters while keeping every question unique by sheet.</p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button onclick="AppLibrary.printSubjectTaggedBooklet()" ${filtered.length === 0 ? 'disabled' : ''} class="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-xl text-xs font-bold">🖨 Booklet</button>
            <button onclick="AppLibrary.launchSubjectTagged('practice')" ${filtered.length === 0 ? 'disabled' : ''} class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-extrabold shadow-xs">⚡ Practice (${filtered.length})</button>
            <button onclick="AppLibrary.launchSubjectTagged('test')" ${filtered.length === 0 ? 'disabled' : ''} class="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-extrabold shadow-xs">🎯 Test Mode (${filtered.length})</button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          ${clsPill('all', 'All Classes')}
          ${clsPill('11', 'Class 11')}
          ${clsPill('12', 'Class 12')}
          ${subjectTagChapters.size > 0 ? `<button onclick="AppLibrary.clearSubjectTagChapters()" class="px-2.5 py-1 rounded-full text-[11px] font-bold text-red-600 bg-red-50 border border-red-200">Clear Chapters (${subjectTagChapters.size})</button>` : ''}
        </div>

        <details class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <summary class="text-[11px] font-bold text-slate-700 cursor-pointer">Filter by specific chapter(s) ${subjectTagChapters.size > 0 ? `(${subjectTagChapters.size} selected)` : ''}</summary>
          <div class="flex flex-wrap gap-1.5 pt-2">${chapterChips}</div>
        </details>

        <div class="flex flex-wrap gap-1.5 pt-1">${tagChips}</div>
      </div>

      <div class="space-y-2.5">${cardsHtml}</div>
    `;
  }

  function renderTaggedQuestionCard(rec, idx, folders, scope) {
    const folderMap = Object.fromEntries((folders || []).map(f => [f.id, f]));
    const ch = rec.chapterId ? folderMap[rec.chapterId] : null;
    const chLabel = ch ? `${ch.chapterNo ? ch.chapterNo + '. ' : ''}${ch.name}` : 'General';
    const preview = ((rec.questionSnapshot && rec.questionSnapshot.text) || 'Tagged question').replace(/<[^>]+>/g, '');
    const pills = AppTags.renderTagPillsHtml(rec.qKey, true);

    return `
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${scope === 'subject' ? `<span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 text-[10px] font-bold">${window.escapeHtml(chLabel)}</span>` : ''}
            <span class="text-[11px] text-slate-500 font-semibold">${window.escapeHtml(rec.sourceTitle || 'Sheet')} &bull; Q${(rec.sourceQIndex || 0) + 1}</span>
            ${rec.classLevel ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">Cls ${rec.classLevel}</span>` : ''}
          </div>
          <button onclick="AppLibrary.editTaggedCard('${window.escapeHtml(rec.qKey).replace(/'/g, "\\'")}')" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 text-[11px] font-bold">🏷 Edit Tags</button>
        </div>
        <div class="text-xs sm:text-sm text-slate-800 leading-relaxed">${window.escapeHtml(preview.slice(0, 260))}${preview.length > 260 ? '…' : ''}</div>
        <div class="flex flex-wrap gap-1">${pills}</div>
      </div>
    `;
  }

  async function editTaggedCard(qKey) {
    await AppTags.refreshCache();
    const rec = (await AppDB.getQuestionTagRecord(qKey));
    if (!rec) return;
    AppTags.openQuickTagModal({
      qKey: rec.qKey,
      testId: rec.testId,
      sourceQIndex: rec.sourceQIndex,
      sourceTitle: rec.sourceTitle,
      subjectId: rec.subjectId,
      chapterId: rec.chapterId,
      classLevel: rec.classLevel,
      questionSnapshot: rec.questionSnapshot
    }, () => render());
  }

  // ---------------- LAUNCH SHEET MODAL ----------------
  async function openLaunchModal(testId) {
    const test = await AppDB.get('tests', testId);
    if (!test || !Array.isArray(test.questions) || test.questions.length === 0) {
      return window.showToast('Test has no questions.', 'warn');
    }
    await AppTags.refreshCache();
    const folders = await AppDB.getAll('folders');
    const attempts = await AppDB.getAll('attempts');
    const drafts = (window.AppDB && typeof AppDB.getActiveDrafts === 'function')
      ? await AppDB.getActiveDrafts()
      : [];
    const latestDraft = getDraftsForTest(test.id, drafts)[0] || null;
    const folderMap = Object.fromEntries(folders.map(f => [f.id, f]));
    const ch = folderMap[test.folderId] || null;
    const subjectId = AppDB.getRootSubjectId(test.folderId, folders) || AppDB.resolveSubjectIdFromName(test.subject);
    const subj = getSubjectMeta(subjectId);
    const qSets = buildTestQuestionSets(test, attempts);

    launchState = {
      test,
      chapter: ch,
      subjectId,
      subjectName: subj.id !== 'other' ? subj.name : (test.subject || 'General'),
      mode: 'test',
      categories: new Set(),
      tagIds: new Set(),
      askedPreset: 'all',
      askedMin: '',
      askedMax: '',
      includeUntaggedAsked: false,
      latestDraft,
      qSets
    };

    document.getElementById('launch-breadcrumb').innerText = ch
      ? `${subj.name} → ${ch.chapterNo ? ch.chapterNo + '. ' : ''}${ch.name}`
      : (test.subject || 'Mock Test');
    document.getElementById('launch-test-title').innerText = test.title;
    document.getElementById('launch-test-meta').innerText = `${test.questions.length} Questions • ${test.duration || 45} mins default`;
    document.getElementById('launch-attempt-name').value = '';
    document.getElementById('launch-duration-input').value = test.duration || Math.max(15, Math.ceil(test.questions.length * 1.5));
    document.getElementById('launch-shuffle-chk').checked = false;
    const minEl = document.getElementById('launch-asked-min');
    const maxEl = document.getElementById('launch-asked-max');
    const untEl = document.getElementById('launch-asked-include-untagged');
    if (minEl) minEl.value = '';
    if (maxEl) maxEl.value = '';
    if (untEl) untEl.checked = false;

    renderLaunchModalUI();
    document.getElementById('launch-test-modal').classList.remove('hidden');
  }

  function closeLaunchModal() {
    document.getElementById('launch-test-modal').classList.add('hidden');
    launchState = null;
  }

  function setLaunchMode(mode) {
    if (!launchState) return;
    launchState.mode = mode === 'practice' ? 'practice' : 'test';
    renderLaunchModalUI();
  }

  function toggleLaunchCategory(cat) {
    if (!launchState) return;
    if (cat === 'all') {
      launchState.categories.clear();
      launchState.tagIds.clear();
    } else if (launchState.categories.has(cat)) {
      launchState.categories.delete(cat);
    } else {
      launchState.categories.add(cat);
    }
    renderLaunchModalUI();
  }

  function toggleLaunchTag(tagId) {
    if (!launchState) return;
    if (launchState.tagIds.has(tagId)) launchState.tagIds.delete(tagId);
    else launchState.tagIds.add(tagId);
    renderLaunchModalUI();
  }

  function setLaunchAskedPreset(preset) {
    if (!launchState) return;
    launchState.askedPreset = preset || 'all';
    const minEl = document.getElementById('launch-asked-min');
    const maxEl = document.getElementById('launch-asked-max');
    if (preset === 'all') {
      launchState.askedMin = '';
      launchState.askedMax = '';
      if (minEl) minEl.value = '';
      if (maxEl) maxEl.value = '';
    } else if (preset === '1') {
      launchState.askedMin = '1';
      launchState.askedMax = '1';
      if (minEl) minEl.value = '1';
      if (maxEl) maxEl.value = '1';
    } else if (preset === 'gt2') {
      launchState.askedMin = '3';
      launchState.askedMax = '';
      if (minEl) minEl.value = '3';
      if (maxEl) maxEl.value = '';
    } else if (preset === 'gt5') {
      launchState.askedMin = '6';
      launchState.askedMax = '';
      if (minEl) minEl.value = '6';
      if (maxEl) maxEl.value = '';
    } else if (preset === 'gt10') {
      launchState.askedMin = '11';
      launchState.askedMax = '';
      if (minEl) minEl.value = '11';
      if (maxEl) maxEl.value = '';
    }
    renderLaunchModalUI();
  }

  function setLaunchAskedRange() {
    if (!launchState) return;
    const minVal = (document.getElementById('launch-asked-min')?.value || '').trim();
    const maxVal = (document.getElementById('launch-asked-max')?.value || '').trim();
    launchState.askedMin = minVal;
    launchState.askedMax = maxVal;
    launchState.askedPreset = (minVal !== '' || maxVal !== '') ? 'custom' : 'all';
    renderLaunchModalUI();
  }

  function toggleLaunchIncludeUntagged() {
    if (!launchState) return;
    launchState.includeUntaggedAsked = !!document.getElementById('launch-asked-include-untagged')?.checked;
    renderLaunchModalUI();
  }

  async function resumeLaunchDraft() {
    if (!launchState || !launchState.latestDraft) return;
    const draftId = launchState.latestDraft.id;
    closeLaunchModal();
    await AppExam.resumeDraft(draftId);
  }

  async function discardLaunchDraft() {
    if (!launchState || !launchState.latestDraft) return;
    const draftId = launchState.latestDraft.id;
    await AppExam.discardDraft(draftId, {
      onConfirmed: () => {
        if (launchState && launchState.latestDraft && launchState.latestDraft.id === draftId) {
          launchState.latestDraft = null;
        }
        renderLaunchModalUI();
      }
    });
  }

  function renderLaunchModalUI() {
    if (!launchState) return;
    const isPractice = launchState.mode === 'practice';

    // Resume Draft Banner inside Launch Modal
    const draftBanner = document.getElementById('launch-draft-banner');
    const draftMeta = document.getElementById('launch-draft-meta');
    if (draftBanner) {
      if (launchState.latestDraft) {
        const ds = getDraftProgressSummary(launchState.latestDraft);
        const modeTxt = AppExam.normalizeMode(launchState.latestDraft.mode) === 'practice' ? 'Practice' : 'Test';
        draftMeta.innerText = `${modeTxt} • Q${ds.curQ}/${ds.total} • ${ds.answered} answered${launchState.latestDraft.filterLabel && launchState.latestDraft.filterLabel !== 'All Questions' ? ` • ${launchState.latestDraft.filterLabel}` : ''}`;
        draftBanner.classList.remove('hidden');
      } else {
        draftBanner.classList.add('hidden');
      }
    }

    const pBtn = document.getElementById('launch-mode-practice');
    const tBtn = document.getElementById('launch-mode-test');
    pBtn.className = isPractice
      ? 'p-3 rounded-2xl border-2 border-emerald-600 bg-emerald-50 text-emerald-950 text-left shadow-xs transition'
      : 'p-3 rounded-2xl border-2 border-slate-200 bg-white text-slate-600 hover:border-slate-300 text-left transition';
    tBtn.className = !isPractice
      ? 'p-3 rounded-2xl border-2 border-indigo-600 bg-indigo-50 text-indigo-950 text-left shadow-xs transition'
      : 'p-3 rounded-2xl border-2 border-slate-200 bg-white text-slate-600 hover:border-slate-300 text-left transition';

    document.getElementById('launch-duration-wrap').classList.toggle('opacity-50', isPractice);

    const { qSets, categories, tagIds } = launchState;
    const allActive = categories.size === 0 && tagIds.size === 0;
    const chipCls = (active) => active
      ? 'px-3 py-1.5 rounded-xl text-xs font-bold border-2 bg-slate-900 text-white border-slate-900 transition'
      : 'px-3 py-1.5 rounded-xl text-xs font-bold border bg-white text-slate-700 border-slate-200 hover:bg-slate-50 transition';

    document.getElementById('launch-category-chips').innerHTML = `
      <button type="button" onclick="AppLibrary.toggleLaunchCategory('all')" class="${chipCls(allActive)}">All Questions (${qSets.total})</button>
      <button type="button" onclick="AppLibrary.toggleLaunchCategory('unattempted')" class="${chipCls(categories.has('unattempted'))}">Unattempted (${qSets.unattempted.size})</button>
      <button type="button" onclick="AppLibrary.toggleLaunchCategory('wrong')" class="${chipCls(categories.has('wrong'))}">Wrong / Mistakes (${qSets.wrong.size})</button>
      <button type="button" onclick="AppLibrary.toggleLaunchCategory('marked')" class="${chipCls(categories.has('marked'))}">Marked / Bookmarked (${qSets.marked.size})</button>
    `;

    const tags = AppTags.getCachedTags();
    const tagBox = document.getElementById('launch-tag-chips');
    if (tags.length === 0) {
      tagBox.innerHTML = `<span class="text-[11px] text-slate-400">No custom tags created yet.</span>`;
    } else {
      tagBox.innerHTML = tags.map(t => {
        const cnt = qSets.tagSets[t.id] ? qSets.tagSets[t.id].size : 0;
        const active = tagIds.has(t.id);
        return `
          <button type="button" onclick="AppLibrary.toggleLaunchTag('${t.id}')" style="${active ? `background:${t.color};border-color:${t.color};color:#fff` : `border-color:${t.color}55;color:${t.color}`}" class="px-2.5 py-1 rounded-full text-xs font-bold border bg-white transition">
            ${window.escapeHtml(t.name)} (${cnt})
          </button>
        `;
      }).join('');
    }

    // Repeat Frequency [Asked N×] UI
    const askedSummary = document.getElementById('launch-asked-summary');
    if (askedSummary) {
      askedSummary.innerText = `${qSets.askedTaggedCount} tagged • ${qSets.askedUntaggedCount} untagged`;
      askedSummary.className = qSets.askedTaggedCount > 0
        ? 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200'
        : 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500';
    }
    const askedPresetsEl = document.getElementById('launch-asked-presets');
    if (askedPresetsEl) {
      const pc = qSets.askedPresetCounts;
      const pCls = (id) => (launchState.askedPreset || 'all') === id
        ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold border-2 bg-indigo-600 text-white border-indigo-600 transition'
        : 'px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 transition';
      askedPresetsEl.innerHTML = `
        <button type="button" onclick="AppLibrary.setLaunchAskedPreset('all')" class="${pCls('all')}">All (${qSets.total})</button>
        <button type="button" onclick="AppLibrary.setLaunchAskedPreset('1')" class="${pCls('1')}">Asked 1× (${pc.eq1})</button>
        <button type="button" onclick="AppLibrary.setLaunchAskedPreset('gt2')" class="${pCls('gt2')}">&gt; 2× (${pc.gt2})</button>
        <button type="button" onclick="AppLibrary.setLaunchAskedPreset('gt5')" class="${pCls('gt5')}">&gt; 5× (${pc.gt5})</button>
        <button type="button" onclick="AppLibrary.setLaunchAskedPreset('gt10')" class="${pCls('gt10')}">&gt; 10× (${pc.gt10})</button>
      `;
    }
    const untWrap = document.getElementById('launch-asked-untagged-wrap');
    const untLabel = document.getElementById('launch-asked-untagged-label');
    if (untWrap && untLabel) {
      untLabel.innerText = `Include untagged questions (${qSets.askedUntaggedCount} without [Asked N×])`;
      untWrap.classList.toggle('opacity-50', (launchState.askedPreset || 'all') === 'all');
    }

    const indices = getFilteredTestIndices(launchState);
    const label = describeLaunchFilter(launchState);
    document.getElementById('launch-filter-summary').innerText = label;

    const startBtn = document.getElementById('launch-start-btn');
    startBtn.disabled = indices.length === 0;
    startBtn.innerText = indices.length === 0
      ? 'No Matching Questions'
      : `Start ${isPractice ? 'Practice' : 'Test'} — ${indices.length} ${indices.length === 1 ? 'Question' : 'Questions'}`;
    startBtn.className = `flex-1 py-2.5 ${isPractice ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'} disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold rounded-xl shadow-md text-xs sm:text-sm transition`;
  }

  function confirmLaunchTest() {
    if (!launchState) return;
    const indices = getFilteredTestIndices(launchState);
    if (indices.length === 0) return window.showToast('No questions match your filter.', 'warn');

    const { test, chapter, subjectId, subjectName, mode, qSets } = launchState;
    const filterLabel = describeLaunchFilter(launchState);
    const attemptName = document.getElementById('launch-attempt-name').value.trim();
    const duration = Math.max(1, parseInt(document.getElementById('launch-duration-input').value, 10) || test.duration || 45);
    const shuffle = !!document.getElementById('launch-shuffle-chk').checked;

    const selectedQs = indices.map(i => {
      const srcQ = test.questions[i];
      return {
        ...srcQ,
        _meta: {
          qKey: qSets.qKeys[i],
          sourceTestId: test.id,
          sourceQIndex: i,
          sourceTitle: test.title,
          subjectId,
          chapterId: chapter ? chapter.id : test.folderId,
          classLevel: chapter ? chapter.classLevel : null,
          askedCount: qSets.askedCounts[i]
        }
      };
    });

    closeLaunchModal();
    AppExam.startTest({
      questions: selectedQs,
      shuffle,
      mode,
      meta: {
        id: test.id,
        sourceTestId: test.id,
        folderId: test.folderId,
        subjectId,
        chapterId: chapter ? chapter.id : test.folderId,
        classLevel: chapter ? chapter.classLevel : null,
        title: test.title,
        subject: subjectName,
        duration,
        mode,
        attemptName,
        filterLabel
      }
    });
  }

  // ---------------- LAUNCH TAGGED COLLECTIONS ----------------
  async function launchChapterTagged(mode) {
    if (!activeChapterId) return;
    const folders = await AppDB.getAll('folders');
    const ch = folders.find(f => f.id === activeChapterId);
    if (!ch) return;
    const subj = getSubjectMeta(ch.parentId);
    const allRecs = AppTags.getChapterTaggedRecords(ch.id);
    const recs = chapterTagFilter.size > 0
      ? allRecs.filter(r => r.activeTagIds.some(id => chapterTagFilter.has(id)))
      : allRecs;
    const qs = await AppTags.hydrateQuestionRecords(recs);
    if (qs.length === 0) return window.showToast('No tagged questions found in this chapter.', 'warn');

    const filterLabel = chapterTagFilter.size > 0
      ? Array.from(chapterTagFilter).map(id => AppTags.getTagById(id)?.name).filter(Boolean).map(n => `Tag: ${n}`).join(' + ')
      : 'All Chapter Tags';

    AppExam.startTest({
      questions: qs,
      mode,
      meta: {
        id: `chtags_${ch.id}`,
        sourceTestId: `chtags_${ch.id}`,
        folderId: ch.id,
        subjectId: ch.parentId,
        chapterId: ch.id,
        classLevel: ch.classLevel,
        title: `${ch.chapterNo ? ch.chapterNo + '. ' : ''}${ch.name} (${filterLabel})`,
        subject: subj.name,
        duration: Math.max(5, Math.ceil(qs.length * 1.5)),
        mode,
        filterLabel
      }
    });
  }

  async function launchSubjectTagged(mode) {
    const folders = await AppDB.getAll('folders');
    const subj = getSubjectMeta(activeSubjectId);
    const allRecs = AppTags.getSubjectTaggedRecords(activeSubjectId, {
      classFilter: subjectTagClass,
      chapterFilterIds: subjectTagChapters,
      folders
    });
    const recs = subjectTagFilter.size > 0
      ? allRecs.filter(r => r.activeTagIds.some(id => subjectTagFilter.has(id)))
      : allRecs;
    const qs = await AppTags.hydrateQuestionRecords(recs);
    if (qs.length === 0) return window.showToast('No tagged questions match the current filter.', 'warn');

    const parts = [];
    if (subjectTagClass !== 'all') parts.push(`Class ${subjectTagClass}`);
    if (subjectTagFilter.size > 0) {
      parts.push(...Array.from(subjectTagFilter).map(id => AppTags.getTagById(id)?.name).filter(Boolean).map(n => `Tag: ${n}`));
    }
    const filterLabel = parts.length > 0 ? parts.join(' + ') : `All ${subj.name} Tags`;

    AppExam.startTest({
      questions: qs,
      mode,
      meta: {
        id: `subjtags_${activeSubjectId}`,
        sourceTestId: `subjtags_${activeSubjectId}`,
        folderId: activeSubjectId,
        subjectId: activeSubjectId,
        chapterId: null,
        classLevel: subjectTagClass === 'all' ? null : Number(subjectTagClass),
        title: `${subj.name} Tags — ${filterLabel}`,
        subject: subj.name,
        duration: Math.max(5, Math.ceil(qs.length * 1.5)),
        mode,
        filterLabel
      }
    });
  }

  // ---------------- RENAME ATTEMPT INLINE ----------------
  async function renameAttempt(attId) {
    const att = await AppDB.get('attempts', attId);
    if (!att) return;
    AppUI.openInputModal({
      title: 'Rename Attempt',
      label: 'Custom Attempt Name',
      placeholder: 'e.g. Rev 1 – Before Mock 4',
      defaultValue: att.attemptName || '',
      confirmText: 'Save Name',
      onConfirm: async (newName) => {
        att.attemptName = newName;
        att.updatedAt = new Date().toISOString();
        await AppDB.put('attempts', att);
        if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
        window.showToast(`Renamed attempt to "${newName}"`, 'success');
      }
    });
  }

  // ---------------- CHAPTER CRUD & REORDER ----------------
  async function openAddChapter() {
    editChapterId = null;
    const folders = await AppDB.getAll('folders');
    const existing = AppDB.getChaptersForSubject(activeSubjectId, folders);
    const maxNo = existing.reduce((m, c) => Math.max(m, Number(c.chapterNo) || 0), 0);
    document.getElementById('ch-edit-title').innerText = `Add ${getSubjectMeta(activeSubjectId).name} Chapter`;
    document.getElementById('ch-edit-name').value = '';
    document.getElementById('ch-edit-class').value = classFilter === '12' ? '12' : '11';
    document.getElementById('ch-edit-no').value = maxNo + 1;
    document.getElementById('chapter-edit-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('ch-edit-name').focus(), 40);
  }

  async function openEditChapter(chapterId) {
    const ch = await AppDB.get('folders', chapterId);
    if (!ch) return;
    editChapterId = ch.id;
    document.getElementById('ch-edit-title').innerText = 'Edit Chapter';
    document.getElementById('ch-edit-name').value = ch.name;
    document.getElementById('ch-edit-class').value = String(ch.classLevel || 11);
    document.getElementById('ch-edit-no').value = ch.chapterNo || 1;
    document.getElementById('chapter-edit-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('ch-edit-name').focus(), 40);
  }

  function closeChapterEditModal() {
    document.getElementById('chapter-edit-modal').classList.add('hidden');
    editChapterId = null;
  }

  async function submitChapterEdit() {
    const name = document.getElementById('ch-edit-name').value.trim();
    if (!name) return window.showToast('Enter a chapter name.', 'warn');
    const classLevel = parseInt(document.getElementById('ch-edit-class').value, 10) || 11;
    const chapterNo = Math.max(1, parseInt(document.getElementById('ch-edit-no').value, 10) || 1);

    if (editChapterId) {
      const ch = await AppDB.get('folders', editChapterId);
      if (ch) {
        ch.name = name;
        ch.classLevel = classLevel;
        ch.chapterNo = chapterNo;
        ch.isChapter = true;
        ch.updatedAt = new Date().toISOString();
        await AppDB.put('folders', ch);
      }
    } else {
      const id = 'ch_' + Date.now();
      await AppDB.put('folders', {
        id,
        name,
        parentId: activeSubjectId,
        classLevel,
        chapterNo,
        isChapter: true,
        updatedAt: new Date().toISOString()
      });
    }
    closeChapterEditModal();
    if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    window.showToast(editChapterId ? 'Chapter updated!' : `Added "${name}"`, 'success');
  }

  async function moveChapter(chapterId, dir) {
    const folders = await AppDB.getAll('folders');
    const ch = folders.find(f => f.id === chapterId);
    if (!ch) return;
    const siblings = AppDB.getChaptersForSubject(ch.parentId, folders);
    const idx = siblings.findIndex(x => x.id === chapterId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;

    const ordered = [...siblings];
    const tmp = ordered[idx];
    ordered[idx] = ordered[swapIdx];
    ordered[swapIdx] = tmp;

    for (let i = 0; i < ordered.length; i++) {
      ordered[i].chapterNo = i + 1;
      ordered[i].updatedAt = new Date().toISOString();
      await AppDB.put('folders', ordered[i]);
    }
    render();
  }

  function deleteChapter(chapterId) {
    AppUI.openConfirmModal({
      title: 'Move Chapter to Trash?',
      message: 'This chapter moves to Trash (recoverable anytime). Any tests inside stay safe under Other / Unmapped.',
      confirmText: 'Move to Trash',
      danger: true,
      onConfirm: async () => {
        await AppDB.softDelete('folders', chapterId);
        if (activeChapterId === chapterId) activeChapterId = null;
        if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
        window.showToast('Chapter moved to Trash.', 'info');
      }
    });
  }

  // ---------------- IMPORT TEST DIRECTLY INTO CHAPTER ----------------
  async function openChapterImport(folderId) {
    const folders = await AppDB.getAll('folders');
    const target = folders.find(f => f.id === folderId);
    const subjId = AppDB.getRootSubjectId(folderId, folders) || activeSubjectId;
    const subj = getSubjectMeta(subjId);
    const label = target
      ? `${subj.name} → ${target.chapterNo ? target.chapterNo + '. ' : ''}${target.name}`
      : 'Full Mocks / Other';
    importChapterCtx = {
      chapterId: folderId,
      subjectId: subjId === 'other' ? null : subjId,
      subjectName: subj.id !== 'other' ? subj.name : 'General',
      classLevel: target ? (target.classLevel || null) : null
    };
    document.getElementById('ch-imp-target-label').innerText = label;
    document.getElementById('ch-imp-title').value = '';
    document.getElementById('ch-imp-duration').value = 45;
    document.getElementById('ch-imp-json').value = '';
    document.getElementById('chapter-import-modal').classList.remove('hidden');
  }

  function closeChapterImportModal() {
    document.getElementById('chapter-import-modal').classList.add('hidden');
    importChapterCtx = null;
  }

  async function saveImportedPaperToChapter(parsed, inferredTitle = '') {
    if (!importChapterCtx) return;
    let rawQs = null;
    let meta = {};
    if (Array.isArray(parsed)) rawQs = parsed;
    else if (parsed && Array.isArray(parsed.questions)) {
      rawQs = parsed.questions;
      meta = parsed;
    }
    if (!rawQs || rawQs.length === 0) {
      return window.showToast('Invalid JSON: expected an array of questions.', 'error');
    }

    const title = document.getElementById('ch-imp-title').value.trim() || meta.title || inferredTitle || `Sheet (${rawQs.length} Qs)`;
    const duration = Math.max(1, parseInt(document.getElementById('ch-imp-duration').value, 10) || meta.duration || 45);
    const testId = meta.id || ('test_' + Date.now());

    const normalized = AppExam.normalizeQuestions(rawQs, {
      id: testId,
      sourceTestId: testId,
      title,
      subjectId: importChapterCtx.subjectId,
      chapterId: importChapterCtx.chapterId,
      classLevel: importChapterCtx.classLevel
    });

    await AppDB.put('tests', {
      id: testId,
      folderId: importChapterCtx.chapterId,
      title,
      subject: importChapterCtx.subjectName,
      duration,
      questionCount: normalized.length,
      questions: normalized,
      updatedAt: new Date().toISOString()
    });

    closeChapterImportModal();
    if (window.refreshAllDashboardViews) await window.refreshAllDashboardViews();
    window.showToast(`Saved "${title}" (${normalized.length} Qs)!`, 'success');
  }

  function handleChapterImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const inferred = file.name.replace(/\.(json|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        await saveImportedPaperToChapter(JSON.parse(e.target.result.trim()), inferred);
      } catch (err) {
        window.showToast('Invalid JSON inside file!', 'error');
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  async function submitChapterImportJson() {
    const raw = document.getElementById('ch-imp-json').value.trim();
    if (!raw) return window.showToast('Choose a file or paste JSON first.', 'warn');
    try {
      await saveImportedPaperToChapter(JSON.parse(raw));
    } catch (e) {
      window.showToast('Invalid JSON format!', 'error');
    }
  }

  async function loadDemoIntoChapter() {
    await saveImportedPaperToChapter({
      title: 'Distinct PYQ Sheet (Demo)',
      duration: 15,
      questions: [
        {
          q: 'A particle moves under a force $\\vec{F} = (3\\hat{i} + 4\\hat{j})\\text{ N}$ from origin to $\\vec{r} = (2\\hat{i} + 3\\hat{j})\\text{ m}$. The work done is:',
          options: ['$12\\text{ J}$', '$18\\text{ J}$', '$24\\text{ J}$', '$6\\text{ J}$'],
          correct: 1,
          explanation: '$$W = \\vec{F} \\cdot \\vec{r} = (3)(2) + (4)(3) = 18\\text{ J}$$'
        },
        {
          q: 'A solid sphere rolls without slipping down an incline of angle $\\theta$. Its linear acceleration is:',
          options: ['$\\frac{5}{7}g\\sin\\theta$', '$\\frac{2}{3}g\\sin\\theta$', '$\\frac{1}{2}g\\sin\\theta$', '$\\frac{3}{5}g\\sin\\theta$'],
          correct: 0,
          explanation: 'For a solid sphere $I = \\frac{2}{5}mR^2$, so $$a = \\frac{g\\sin\\theta}{1 + \\frac{I}{mR^2}} = \\frac{5}{7}g\\sin\\theta$$'
        },
        {
          q: 'If kinetic energy increases by $300\\%$, momentum increases by:',
          options: ['$50\\%$', '$100\\%$', '$150\\%$', '$200\\%$'],
          correct: 1,
          explanation: '$$p = \\sqrt{2mK} \\Rightarrow p_2 = \\sqrt{4}p_1 = 2p_1 \\Rightarrow \\Delta p = 100\\%$$'
        }
      ]
    });
  }

  async function quickLaunchTestMode(testId, mode = 'test') {
    const test = await AppDB.get('tests', testId);
    if (!test || !Array.isArray(test.questions) || test.questions.length === 0) {
      return window.showToast('Test has no questions.', 'warn');
    }
    const folders = await AppDB.getAll('folders');
    const ch = folders.find(f => f.id === test.folderId) || null;
    const subjectId = AppDB.getRootSubjectId(test.folderId, folders) || AppDB.resolveSubjectIdFromName(test.subject);
    const subj = getSubjectMeta(subjectId);
    AppExam.startTest({
      questions: test.questions,
      mode: mode === 'practice' ? 'practice' : 'test',
      meta: {
        id: test.id,
        sourceTestId: test.id,
        folderId: test.folderId,
        subjectId,
        chapterId: ch ? ch.id : test.folderId,
        classLevel: ch ? ch.classLevel : null,
        title: test.title,
        subject: subj.id !== 'other' ? subj.name : (test.subject || 'General'),
        duration: test.duration || 45,
        mode: mode === 'practice' ? 'practice' : 'test',
        filterLabel: 'All Questions'
      }
    });
  }

  async function printChapterTaggedBooklet() {
    if (!activeChapterId || !window.AppTools) return;
    const folders = await AppDB.getAll('folders');
    const ch = folders.find(f => f.id === activeChapterId);
    if (!ch) return;
    const allRecs = AppTags.getChapterTaggedRecords(ch.id);
    const recs = chapterTagFilter.size > 0
      ? allRecs.filter(r => r.activeTagIds.some(id => chapterTagFilter.has(id)))
      : allRecs;
    const qs = await AppTags.hydrateQuestionRecords(recs);
    const items = qs.map((q, idx) => ({
      question: q,
      sourceTitle: recs[idx]?.sourceTitle || '',
      metaLabel: (recs[idx]?.activeTagIds || []).map(id => AppTags.getTagById(id)?.name).filter(Boolean).join(', ')
    }));
    AppTools.printBooklet(`${ch.chapterNo ? ch.chapterNo + '. ' : ''}${ch.name} — Tagged Booklet`, items);
  }

  async function printSubjectTaggedBooklet() {
    if (!window.AppTools) return;
    const folders = await AppDB.getAll('folders');
    const subj = getSubjectMeta(activeSubjectId);
    const allRecs = AppTags.getSubjectTaggedRecords(activeSubjectId, {
      classFilter: subjectTagClass,
      chapterFilterIds: subjectTagChapters,
      folders
    });
    const recs = subjectTagFilter.size > 0
      ? allRecs.filter(r => r.activeTagIds.some(id => subjectTagFilter.has(id)))
      : allRecs;
    const qs = await AppTags.hydrateQuestionRecords(recs);
    const items = qs.map((q, idx) => ({
      question: q,
      sourceTitle: recs[idx]?.sourceTitle || '',
      metaLabel: (recs[idx]?.activeTagIds || []).map(id => AppTags.getTagById(id)?.name).filter(Boolean).join(', ')
    }));
    AppTools.printBooklet(`${subj.name} — Tagged Revision Booklet`, items);
  }

  // ---------------- STATE SETTERS ----------------
  function selectSubject(id) { activeSubjectId = id; activeChapterId = null; subjectView = 'chapters'; render(); }
  function setSubjectView(v) { subjectView = v; render(); }
  function setClassFilter(f) { classFilter = f; render(); }
  function setSearch(q) { searchQuery = q; render(); }
  function openChapter(id) { activeChapterId = id; chapterTab = 'tests'; chapterTagFilter.clear(); render(); }
  function closeChapter() { activeChapterId = null; render(); }
  function setChapterTab(tab) { chapterTab = tab; render(); }
  function toggleTestAttempts(id) { if (expandedTestIds.has(id)) expandedTestIds.delete(id); else expandedTestIds.add(id); render(); }
  function toggleChapterTagFilter(tid) { if (chapterTagFilter.has(tid)) chapterTagFilter.delete(tid); else chapterTagFilter.add(tid); render(); }
  function clearChapterTagFilter() { chapterTagFilter.clear(); render(); }
  function toggleSubjectTagFilter(tid) { if (subjectTagFilter.has(tid)) subjectTagFilter.delete(tid); else subjectTagFilter.add(tid); render(); }
  function clearSubjectTagFilter() { subjectTagFilter.clear(); render(); }
  function setSubjectTagClass(c) { subjectTagClass = c; subjectTagChapters.clear(); render(); }
  function toggleSubjectTagChapter(cid) { if (subjectTagChapters.has(cid)) subjectTagChapters.delete(cid); else subjectTagChapters.add(cid); render(); }
  function clearSubjectTagChapters() { subjectTagChapters.clear(); render(); }

  return {
    render,
    selectSubject,
    setSubjectView,
    setClassFilter,
    setSearch,
    openChapter,
    closeChapter,
    setChapterTab,
    toggleTestAttempts,
    toggleChapterTagFilter,
    clearChapterTagFilter,
    toggleSubjectTagFilter,
    clearSubjectTagFilter,
    setSubjectTagClass,
    toggleSubjectTagChapter,
    clearSubjectTagChapters,
    editTaggedCard,
    openLaunchModal,
    closeLaunchModal,
    setLaunchMode,
    toggleLaunchCategory,
    toggleLaunchTag,
    setLaunchAskedPreset,
    setLaunchAskedRange,
    toggleLaunchIncludeUntagged,
    resumeLaunchDraft,
    discardLaunchDraft,
    confirmLaunchTest,
    quickLaunchTestMode,
    launchChapterTagged,
    launchSubjectTagged,
    printChapterTaggedBooklet,
    printSubjectTaggedBooklet,
    renameAttempt,
    openAddChapter,
    openEditChapter,
    closeChapterEditModal,
    submitChapterEdit,
    moveChapter,
    deleteChapter,
    openChapterImport,
    closeChapterImportModal,
    handleChapterImportFile,
    submitChapterImportJson,
    loadDemoIntoChapter
  };
})();
