// =====================================================================
// MODULE: tools.js — Global Search, Custom Multi-Chapter Mock Builder,
//                    Rough Scratchpad Canvas, Print Booklet & Shortcuts
// =====================================================================
window.AppTools = (() => {
  // ---------------- GLOBAL QUESTION SEARCH ----------------
  let searchResultsCache = [];

  async function openSearch() {
    document.getElementById('global-search-modal').classList.remove('hidden');
    const inp = document.getElementById('global-search-input');
    if (inp) {
      inp.focus();
      inp.select();
    }
    if (inp && inp.value.trim()) await runSearch(inp.value);
    else renderSearchEmpty();
  }

  function closeSearch() {
    document.getElementById('global-search-modal').classList.add('hidden');
  }

  function renderSearchEmpty() {
    const out = document.getElementById('global-search-results');
    if (out) {
      out.innerHTML = `<div class="text-center py-10 text-xs text-slate-500">Type any keyword, formula, chapter, or test title to search across every sheet offline.</div>`;
    }
  }

  async function runSearch(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    const out = document.getElementById('global-search-results');
    if (!out) return;
    if (!q || q.length < 2) {
      renderSearchEmpty();
      return;
    }

    const folders = await AppDB.getAll('folders');
    const tests = await AppDB.getAll('tests');
    const folderMap = Object.fromEntries(folders.map(f => [f.id, f]));
    const matches = [];

    for (const test of tests) {
      const ch = folderMap[test.folderId];
      const chLabel = AppDB.getFolderPath(test.folderId, folders);
      const testHit = `${test.title || ''} ${test.subject || ''} ${chLabel}`.toLowerCase().includes(q);
      const qs = test.questions || [];
      for (let i = 0; i < qs.length; i++) {
        const item = qs[i];
        const hay = `${item.text || item.q || ''} ${(item.options || []).join(' ')} ${item.solution || item.explanation || ''}`.toLowerCase();
        if (hay.includes(q) || (testHit && i === 0)) {
          const qKey = (item._meta && item._meta.qKey) || AppDB.makeQuestionKey(test.id, i, item.text || item.q);
          matches.push({
            testId: test.id,
            testTitle: test.title || 'Mock Test',
            subjectId: AppDB.getRootSubjectId(test.folderId, folders),
            subjectName: test.subject || 'General',
            chapterId: test.folderId,
            chapterLabel: chLabel,
            classLevel: ch ? ch.classLevel : null,
            qIndex: i,
            qKey,
            question: item
          });
          if (matches.length >= 40) break;
        }
      }
      if (matches.length >= 40) break;
    }

    searchResultsCache = matches;
    const countEl = document.getElementById('global-search-count');
    if (countEl) countEl.innerText = matches.length === 40 ? '40+ matches' : `${matches.length} match${matches.length === 1 ? '' : 'es'}`;

    if (matches.length === 0) {
      out.innerHTML = `<div class="text-center py-10 text-xs text-slate-500">No matching questions found for "<strong>${window.escapeHtml(rawQuery)}</strong>".</div>`;
      return;
    }

    out.innerHTML = matches.map((m, idx) => {
      const preview = String(m.question.text || m.question.q || '').replace(/<[^>]+>/g, '');
      const asked = AppDB.parseAskedCount ? AppDB.parseAskedCount(m.question) : null;
      return `
        <div class="p-3 border border-slate-200 rounded-xl bg-white hover:border-indigo-300 transition space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <div class="flex items-center gap-1.5 flex-wrap min-w-0">
              <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold truncate max-w-[180px]">${window.escapeHtml(m.chapterLabel)}</span>
              <span class="text-[11px] font-semibold text-slate-500 truncate">${window.escapeHtml(m.testTitle)} • Q${m.qIndex + 1}</span>
              ${asked ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Asked ${asked}×</span>` : ''}
            </div>
            <div class="flex items-center gap-1 flex-none">
              <button onclick="AppTools.tagSearchResult(${idx})" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 text-[10px] font-bold">🏷 Tag</button>
              <button onclick="AppTools.practiceSearchResult(${idx})" class="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold">⚡ Practice</button>
              <button onclick="AppTools.openSearchResultTest(${idx})" class="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold">Open Test</button>
            </div>
          </div>
          <div class="text-xs text-slate-800 leading-relaxed">${window.escapeHtml(preview.slice(0, 260))}${preview.length > 260 ? '…' : ''}</div>
        </div>
      `;
    }).join('');
    if (window.renderMath) window.renderMath(out);
  }

  function tagSearchResult(idx) {
    const m = searchResultsCache[idx];
    if (!m || !window.AppTags) return;
    AppTags.openQuickTagModal({
      qKey: m.qKey,
      testId: m.testId,
      sourceQIndex: m.qIndex,
      sourceTitle: m.testTitle,
      subjectId: m.subjectId,
      chapterId: m.chapterId,
      classLevel: m.classLevel,
      questionSnapshot: {
        text: m.question.text || m.question.q,
        options: m.question.options || [],
        correct: m.question.correct || 0,
        solution: m.question.solution || m.question.explanation || ''
      }
    });
  }

  function practiceSearchResult(idx) {
    const m = searchResultsCache[idx];
    if (!m) return;
    closeSearch();
    AppExam.startTest({
      questions: [{ ...m.question, _meta: { ...(m.question._meta || {}), qKey: m.qKey, sourceTestId: m.testId, sourceQIndex: m.qIndex, sourceTitle: m.testTitle, subjectId: m.subjectId, chapterId: m.chapterId, classLevel: m.classLevel } }],
      mode: 'practice',
      meta: {
        id: m.testId,
        sourceTestId: m.testId,
        folderId: m.chapterId,
        subjectId: m.subjectId,
        chapterId: m.chapterId,
        title: `${m.testTitle} (Q${m.qIndex + 1})`,
        subject: m.subjectName,
        duration: 5,
        mode: 'practice',
        filterLabel: 'Search Result'
      }
    });
  }

  function openSearchResultTest(idx) {
    const m = searchResultsCache[idx];
    if (!m) return;
    closeSearch();
    AppLibrary.openLaunchModal(m.testId);
  }

  // ---------------- CUSTOM MULTI-CHAPTER MOCK BUILDER ----------------
  let builderState = null;

  async function openBuilder(preselectSubjectId = 'all') {
    await AppTags.refreshCache();
    const folders = await AppDB.getAll('folders');
    const tests = await AppDB.getAll('tests');
    const attempts = await AppDB.getAll('attempts');

    builderState = {
      folders,
      tests,
      attempts,
      subjectFilter: preselectSubjectId || 'all',
      classFilter: 'all',
      selectedChapters: new Set(),
      categories: new Set(),
      tagIds: new Set(),
      askedMin: '',
      askedMax: '',
      limit: 30,
      duration: 45,
      mode: 'test',
      shuffle: true
    };

    document.getElementById('builder-limit-input').value = 30;
    document.getElementById('builder-duration-input').value = 45;
    document.getElementById('builder-asked-min').value = '';
    document.getElementById('builder-asked-max').value = '';
    document.getElementById('builder-shuffle-chk').checked = true;
    document.getElementById('builder-title-input').value = '';

    renderBuilderUI();
    document.getElementById('custom-builder-modal').classList.remove('hidden');
  }

  function closeBuilder() {
    document.getElementById('custom-builder-modal').classList.add('hidden');
    builderState = null;
  }

  function setBuilderSubject(subjId) {
    if (!builderState) return;
    builderState.subjectFilter = subjId;
    renderBuilderUI();
  }

  function setBuilderClass(cls) {
    if (!builderState) return;
    builderState.classFilter = cls;
    renderBuilderUI();
  }

  function setBuilderMode(mode) {
    if (!builderState) return;
    builderState.mode = mode === 'practice' ? 'practice' : 'test';
    renderBuilderUI();
  }

  function toggleBuilderChapter(chId) {
    if (!builderState) return;
    if (builderState.selectedChapters.has(chId)) builderState.selectedChapters.delete(chId);
    else builderState.selectedChapters.add(chId);
    renderBuilderUI();
  }

  function selectAllVisibleBuilderChapters() {
    if (!builderState) return;
    const vis = getVisibleBuilderChapters();
    const allSelected = vis.length > 0 && vis.every(c => builderState.selectedChapters.has(c.id));
    vis.forEach(c => {
      if (allSelected) builderState.selectedChapters.delete(c.id);
      else builderState.selectedChapters.add(c.id);
    });
    renderBuilderUI();
  }

  function toggleBuilderCategory(cat) {
    if (!builderState) return;
    if (cat === 'all') {
      builderState.categories.clear();
      builderState.tagIds.clear();
    } else if (builderState.categories.has(cat)) builderState.categories.delete(cat);
    else builderState.categories.add(cat);
    renderBuilderUI();
  }

  function toggleBuilderTag(tid) {
    if (!builderState) return;
    if (builderState.tagIds.has(tid)) builderState.tagIds.delete(tid);
    else builderState.tagIds.add(tid);
    renderBuilderUI();
  }

  function setBuilderLimit(n) {
    const el = document.getElementById('builder-limit-input');
    if (el) el.value = n;
    if (builderState) builderState.limit = Math.max(1, parseInt(n, 10) || 30);
    renderBuilderUI();
  }

  function updateBuilderInputs() {
    if (!builderState) return;
    builderState.askedMin = (document.getElementById('builder-asked-min')?.value || '').trim();
    builderState.askedMax = (document.getElementById('builder-asked-max')?.value || '').trim();
    builderState.limit = Math.max(1, parseInt(document.getElementById('builder-limit-input')?.value, 10) || 30);
    builderState.duration = Math.max(1, parseInt(document.getElementById('builder-duration-input')?.value, 10) || 45);
    builderState.shuffle = !!document.getElementById('builder-shuffle-chk')?.checked;
    renderBuilderUI();
  }

  function getVisibleBuilderChapters() {
    if (!builderState) return [];
    const { folders, tests, subjectFilter, classFilter } = builderState;
    const chIdsWithTests = new Set(tests.map(t => t.folderId));
    return folders
      .filter(f => f.isChapter || chIdsWithTests.has(f.id))
      .filter(f => {
        if (!chIdsWithTests.has(f.id)) return false;
        const root = AppDB.getRootSubjectId(f.id, folders) || 'other';
        if (subjectFilter !== 'all' && root !== subjectFilter) return false;
        if (classFilter !== 'all' && String(f.classLevel || '') !== classFilter) return false;
        return true;
      })
      .sort((a, b) => (a.chapterNo || 999) - (b.chapterNo || 999) || String(a.name).localeCompare(String(b.name)));
  }

  function collectBuilderPool() {
    if (!builderState) return [];
    const { tests, attempts, folders, selectedChapters, categories, tagIds, askedMin, askedMax } = builderState;
    const targetFolders = selectedChapters.size > 0 ? selectedChapters : new Set(getVisibleBuilderChapters().map(c => c.id));
    const pool = [];
    const seen = new Set();

    // Index latest attempt answer status per qKey
    const latestStatus = new Map();
    const markedKeys = new Set();
    const sortedAtts = [...attempts].sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));
    for (const att of sortedAtts) {
      const aQs = att.questions || [];
      const aKeys = att.questionKeys || [];
      for (let i = 0; i < aQs.length; i++) {
        const key = aKeys[i] || (aQs[i]._meta && aQs[i]._meta.qKey);
        if (!key) continue;
        const ans = att.ans ? att.ans[i] : undefined;
        if (ans !== undefined && !latestStatus.has(key)) {
          latestStatus.set(key, ans === aQs[i].correct ? 'correct' : 'wrong');
        }
        if ((att.stars && att.stars[i]) || (att.stat && (att.stat[i] === 'marked' || att.stat[i] === 'marked_answered'))) {
          markedKeys.add(key);
        }
      }
    }

    const minVal = askedMin !== '' ? parseInt(askedMin, 10) : null;
    const maxVal = askedMax !== '' ? parseInt(askedMax, 10) : null;

    for (const test of tests) {
      if (!targetFolders.has(test.folderId)) continue;
      const ch = folders.find(f => f.id === test.folderId);
      const subjectId = AppDB.getRootSubjectId(test.folderId, folders);
      const qs = test.questions || [];
      for (let i = 0; i < qs.length; i++) {
        const q = qs[i];
        const qKey = (q._meta && q._meta.qKey) || AppDB.makeQuestionKey(test.id, i, q.text || q.q);
        if (seen.has(qKey)) continue;
        seen.add(qKey);

        // Category / Tag union filter
        if (categories.size > 0 || tagIds.size > 0) {
          let ok = false;
          const st = latestStatus.get(qKey);
          if (categories.has('unattempted') && !st) ok = true;
          if (categories.has('wrong') && st === 'wrong') ok = true;
          if (categories.has('marked') && markedKeys.has(qKey)) ok = true;
          if (!ok && tagIds.size > 0) {
            const qTids = AppTags.getQuestionTagIds(qKey);
            if (qTids.some(t => tagIds.has(t))) ok = true;
          }
          if (!ok) continue;
        }

        // [Asked N×] range filter
        if (minVal !== null || maxVal !== null) {
          const asked = AppDB.parseAskedCount ? AppDB.parseAskedCount(q) : null;
          if (asked === null) continue;
          if (minVal !== null && asked < minVal) continue;
          if (maxVal !== null && asked > maxVal) continue;
        }

        pool.push({
          ...q,
          _meta: {
            ...(q._meta || {}),
            qKey,
            sourceTestId: test.id,
            sourceQIndex: i,
            sourceTitle: test.title,
            subjectId,
            chapterId: test.folderId,
            classLevel: ch ? ch.classLevel : null,
            askedCount: AppDB.parseAskedCount ? AppDB.parseAskedCount(q) : null
          }
        });
      }
    }
    return pool;
  }

  function renderBuilderUI() {
    if (!builderState) return;
    const { subjectFilter, classFilter, selectedChapters, categories, tagIds, mode, tests, limit } = builderState;

    const pillCls = active => active
      ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-900 text-white border border-slate-900'
      : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50';

    document.getElementById('builder-subject-pills').innerHTML = [
      ['all', 'All'],
      ['fld_physics', '⚛ Physics'],
      ['fld_chemistry', '🧪 Chemistry'],
      ['fld_biology', '🧬 Biology'],
      ['other', '📦 Other']
    ].map(([id, lbl]) => `<button type="button" onclick="AppTools.setBuilderSubject('${id}')" class="${pillCls(subjectFilter === id)}">${lbl}</button>`).join('');

    document.getElementById('builder-class-pills').innerHTML = [
      ['all', 'All Classes'],
      ['11', 'Class 11'],
      ['12', 'Class 12']
    ].map(([id, lbl]) => `<button type="button" onclick="AppTools.setBuilderClass('${id}')" class="${pillCls(classFilter === id)}">${lbl}</button>`).join('');

    const visChapters = getVisibleBuilderChapters();
    const chBox = document.getElementById('builder-chapter-list');
    if (visChapters.length === 0) {
      chBox.innerHTML = `<div class="text-center py-4 text-xs text-slate-500">No chapters with saved tests match this filter.</div>`;
    } else {
      chBox.innerHTML = visChapters.map(ch => {
        const qCnt = tests.filter(t => t.folderId === ch.id).reduce((s, t) => s + ((t.questions && t.questions.length) || 0), 0);
        const active = selectedChapters.has(ch.id);
        return `
          <button type="button" onclick="AppTools.toggleBuilderChapter('${ch.id}')" class="px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold text-left transition ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'}">
            ${ch.chapterNo ? `${ch.chapterNo}. ` : ''}${window.escapeHtml(ch.name)} <span class="opacity-70">(${qCnt})</span>
          </button>
        `;
      }).join('');
    }

    const catBox = document.getElementById('builder-category-pills');
    const allCat = categories.size === 0 && tagIds.size === 0;
    catBox.innerHTML = `
      <button type="button" onclick="AppTools.toggleBuilderCategory('all')" class="${pillCls(allCat)}">All</button>
      <button type="button" onclick="AppTools.toggleBuilderCategory('unattempted')" class="${pillCls(categories.has('unattempted'))}">Unattempted</button>
      <button type="button" onclick="AppTools.toggleBuilderCategory('wrong')" class="${pillCls(categories.has('wrong'))}">Wrong Only</button>
      <button type="button" onclick="AppTools.toggleBuilderCategory('marked')" class="${pillCls(categories.has('marked'))}">Marked / ★</button>
    `;

    const tags = AppTags.getCachedTags();
    document.getElementById('builder-tag-pills').innerHTML = tags.map(t => {
      const active = tagIds.has(t.id);
      return `<button type="button" onclick="AppTools.toggleBuilderTag('${t.id}')" style="${active ? `background:${t.color};border-color:${t.color};color:#fff` : `border-color:${t.color}55;color:${t.color}`}" class="px-2.5 py-1 rounded-full text-[11px] font-bold border bg-white">${window.escapeHtml(t.name)}</button>`;
    }).join('');

    const isP = mode === 'practice';
    document.getElementById('builder-mode-practice').className = isP
      ? 'flex-1 py-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 text-emerald-900 font-extrabold text-xs'
      : 'flex-1 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 font-bold text-xs';
    document.getElementById('builder-mode-test').className = !isP
      ? 'flex-1 py-2 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-indigo-900 font-extrabold text-xs'
      : 'flex-1 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 font-bold text-xs';

    const pool = collectBuilderPool();
    const finalCount = Math.min(pool.length, Math.max(1, limit || 30));
    document.getElementById('builder-match-count').innerText = `${pool.length} matching • launching ${finalCount}`;
    const btn = document.getElementById('builder-launch-btn');
    btn.disabled = pool.length === 0;
    btn.innerText = pool.length === 0 ? 'No Matching Questions' : `Launch ${isP ? 'Practice' : 'Test'} — ${finalCount} Qs`;
  }

  function launchCustomBuild() {
    if (!builderState) return;
    let pool = collectBuilderPool();
    if (pool.length === 0) return window.showToast('No questions match your selected chapters/filters.', 'warn');

    const shuffle = !!document.getElementById('builder-shuffle-chk')?.checked;
    if (shuffle) {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
    }
    const limit = Math.max(1, parseInt(document.getElementById('builder-limit-input')?.value, 10) || 30);
    const chosen = pool.slice(0, limit);
    const duration = Math.max(1, parseInt(document.getElementById('builder-duration-input')?.value, 10) || Math.ceil(chosen.length * 1.2));
    const title = (document.getElementById('builder-title-input')?.value || '').trim() || `Custom Mixed Drill (${chosen.length} Qs)`;
    const mode = builderState.mode;
    const chCount = builderState.selectedChapters.size;
    const subjLabel = builderState.subjectFilter === 'all' ? 'Mixed' : (AppDB.SUBJECTS.find(s => s.id === builderState.subjectFilter)?.name || 'Mixed');

    closeBuilder();
    AppExam.startTest({
      questions: chosen,
      mode,
      meta: {
        id: `custom_build_${Date.now()}`,
        sourceTestId: `custom_build_${Date.now()}`,
        folderId: 'fld_fullmocks',
        subjectId: builderState.subjectFilter === 'all' ? null : builderState.subjectFilter,
        chapterId: null,
        title,
        subject: subjLabel,
        duration,
        mode,
        filterLabel: chCount > 0 ? `${chCount} Chapters • Custom` : 'Multi-Chapter Custom'
      }
    });
  }

  // ---------------- ROUGH SCRATCHPAD CANVAS ----------------
  let padInited = false;
  let padDrawing = false;
  let padColor = '#0f172a';
  let padSize = 2.5;
  let padEraser = false;
  let padHistory = [];

  function initScratchpad() {
    if (padInited) return;
    const canvas = document.getElementById('scratchpad-canvas');
    if (!canvas) return;
    padInited = true;

    const getPos = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (canvas.width / r.width),
        y: (e.clientY - r.top) * (canvas.height / r.height)
      };
    };

    const startDraw = (e) => {
      padDrawing = true;
      const ctx = canvas.getContext('2d');
      padHistory.push(canvas.toDataURL());
      if (padHistory.length > 20) padHistory.shift();
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = padEraser ? '#ffffff' : padColor;
      ctx.lineWidth = padEraser ? 18 : padSize;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    };

    const moveDraw = (e) => {
      if (!padDrawing) return;
      const ctx = canvas.getContext('2d');
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };

    const endDraw = () => { padDrawing = false; };

    canvas.addEventListener('pointerdown', startDraw);
    canvas.addEventListener('pointermove', moveDraw);
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function resizeScratchpad() {
    const canvas = document.getElementById('scratchpad-canvas');
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const prev = padInited ? canvas.toDataURL() : null;
    canvas.width = Math.max(320, Math.round(rect.width * 2));
    canvas.height = Math.max(220, Math.round(rect.height * 2));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (prev) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = prev;
    }
  }

  function toggleScratchpad() {
    const drawer = document.getElementById('scratchpad-drawer');
    if (!drawer) return;
    const willOpen = drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      initScratchpad();
      setTimeout(resizeScratchpad, 30);
    }
  }

  function setScratchpadColor(color) {
    padColor = color;
    padEraser = false;
    document.getElementById('pad-eraser-btn')?.classList.remove('bg-slate-900', 'text-white');
  }

  function toggleScratchpadEraser() {
    padEraser = !padEraser;
    document.getElementById('pad-eraser-btn')?.classList.toggle('bg-slate-900', padEraser);
    document.getElementById('pad-eraser-btn')?.classList.toggle('text-white', padEraser);
  }

  function undoScratchpad() {
    const canvas = document.getElementById('scratchpad-canvas');
    if (!canvas || padHistory.length === 0) return;
    const last = padHistory.pop();
    const img = new Image();
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = last;
  }

  function clearScratchpad() {
    const canvas = document.getElementById('scratchpad-canvas');
    if (!canvas) return;
    padHistory.push(canvas.toDataURL());
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // ---------------- PRINTABLE TAG / MISTAKE BOOKLET ----------------
  function printBooklet(title, items) {
    const root = document.getElementById('print-booklet-root');
    if (!root) return;
    if (!items || items.length === 0) {
      return window.showToast('No questions to print in this booklet.', 'warn');
    }

    const bodyHtml = items.map((it, idx) => {
      const q = it.question || it;
      const opts = (q.options || []).map((o, oi) =>
        `<div style="padding:4px 8px;border:1px solid ${oi === q.correct ? '#16a34a' : '#d1d5db'};border-radius:6px;background:${oi === q.correct ? '#f0fdf4' : '#fff'};font-size:12px;"><strong>(${oi + 1})</strong> ${o} ${oi === q.correct ? '<strong>✓</strong>' : ''}</div>`
      ).join('');
      return `
        <div class="booklet-card" style="border:1px solid #cbd5e1;border-radius:10px;padding:14px;margin-bottom:14px;background:#fff;">
          <div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span>Q${idx + 1} ${it.sourceTitle ? '• ' + window.escapeHtml(it.sourceTitle) : ''}</span>
            <span>${it.metaLabel ? window.escapeHtml(it.metaLabel) : ''}</span>
          </div>
          <div style="font-size:13px;font-weight:600;color:#0f172a;margin-bottom:8px;line-height:1.5;">${q.text || q.q || ''}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">${opts}</div>
          ${it.note ? `<div style="font-size:11px;color:#1e3a8a;background:#eff6ff;padding:6px 8px;border-radius:6px;margin-bottom:6px;"><strong>Note:</strong> ${window.escapeHtml(it.note)}</div>` : ''}
          ${q.solution || q.explanation ? `<div style="font-size:12px;color:#78350f;background:#fffbeb;padding:8px;border-radius:6px;"><strong>Solution:</strong> ${q.solution || q.explanation}</div>` : ''}
        </div>
      `;
    }).join('');

    root.innerHTML = `
      <div style="max-width:800px;margin:0 auto;padding:16px;font-family:system-ui,sans-serif;">
        <div style="border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:16px;">
          <h1 style="font-size:20px;font-weight:800;margin:0;">${window.escapeHtml(title)}</h1>
          <div style="font-size:12px;color:#475569;margin-top:4px;">${items.length} Questions • Generated ${new Date().toLocaleDateString()} • NTA CBT AIR 1</div>
        </div>
        ${bodyHtml}
      </div>
    `;
    if (window.renderMath) window.renderMath(root);
    document.body.classList.add('print-booklet-mode');
    root.classList.remove('hidden');
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove('print-booklet-mode');
        root.classList.add('hidden');
      }, 400);
    }, 150);
  }

  // ---------------- KEYBOARD SHORTCUTS CHEAT-SHEET ----------------
  function openShortcuts() {
    document.getElementById('shortcuts-modal')?.classList.remove('hidden');
  }

  function closeShortcuts() {
    document.getElementById('shortcuts-modal')?.classList.add('hidden');
  }

  return {
    openSearch,
    closeSearch,
    runSearch,
    tagSearchResult,
    practiceSearchResult,
    openSearchResultTest,
    openBuilder,
    closeBuilder,
    setBuilderSubject,
    setBuilderClass,
    setBuilderMode,
    toggleBuilderChapter,
    selectAllVisibleBuilderChapters,
    toggleBuilderCategory,
    toggleBuilderTag,
    setBuilderLimit,
    updateBuilderInputs,
    launchCustomBuild,
    toggleScratchpad,
    setScratchpadColor,
    toggleScratchpadEraser,
    undoScratchpad,
    clearScratchpad,
    printBooklet,
    openShortcuts,
    closeShortcuts
  };
})();
