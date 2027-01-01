// =====================================================================
// MODULE: tags.js — Custom Multi-Tag Manager, Quick Tagger & Roll-Up
// =====================================================================
window.AppTags = (() => {
  const COLOR_PALETTE = [
    { hex: '#2563eb', label: 'Blue' },
    { hex: '#ea580c', label: 'Orange' },
    { hex: '#7c3aed', label: 'Purple' },
    { hex: '#dc2626', label: 'Red' },
    { hex: '#059669', label: 'Emerald' },
    { hex: '#0891b2', label: 'Cyan' },
    { hex: '#d97706', label: 'Amber' },
    { hex: '#db2777', label: 'Pink' }
  ];

  let tagsCache = [];
  let qtagsCache = [];
  let qtagsMap = new Map();
  let selectedNewColor = COLOR_PALETTE[0].hex;
  let editingTagId = null;
  let quickCtx = null; // { payload, onChanged }

  async function refreshCache() {
    tagsCache = await AppDB.getTags();
    qtagsCache = await AppDB.getAllQuestionTags();
    qtagsMap = new Map();
    for (const rec of qtagsCache) {
      if (rec && rec.qKey) qtagsMap.set(rec.qKey, rec);
    }
    return { tags: tagsCache, qtags: qtagsCache };
  }

  function getCachedTags() { return tagsCache; }
  function getTagById(id) { return tagsCache.find(t => t.id === id) || null; }
  function getValidTagIdSet() { return new Set(tagsCache.map(t => t.id)); }

  function getQuestionTagIds(qKey) {
    if (!qKey) return [];
    const rec = qtagsMap.get(qKey);
    if (!rec || !Array.isArray(rec.tagIds)) return [];
    const valid = getValidTagIdSet();
    return rec.tagIds.filter(id => valid.has(id));
  }

  function getQuestionTags(qKey) {
    return getQuestionTagIds(qKey).map(id => getTagById(id)).filter(Boolean);
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#2563eb').replace('#', '');
    if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function renderTagPill(tag, compact = false) {
    const bg = hexToRgba(tag.color, 0.12);
    const bd = hexToRgba(tag.color, 0.35);
    const sz = compact ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-2 py-0.5';
    return `<span style="background:${bg};color:${tag.color};border-color:${bd}" class="inline-flex items-center gap-1 ${sz} rounded-full border font-bold whitespace-nowrap"><span style="background:${tag.color}" class="w-1.5 h-1.5 rounded-full"></span>${window.escapeHtml(tag.name)}</span>`;
  }

  function renderTagPillsHtml(qKey, compact = true) {
    const list = getQuestionTags(qKey);
    if (list.length === 0) return '';
    return list.map(t => renderTagPill(t, compact)).join('');
  }

  // Strictly scoped to ONE chapter (never leaks questions from other chapters).
  function getChapterTaggedRecords(chapterId) {
    if (!chapterId) return [];
    const valid = getValidTagIdSet();
    return qtagsCache.filter(rec =>
      rec && rec.chapterId === chapterId &&
      Array.isArray(rec.tagIds) && rec.tagIds.some(id => valid.has(id))
    ).map(rec => ({
      ...rec,
      activeTagIds: rec.tagIds.filter(id => valid.has(id))
    }));
  }

  // Aggregated across ALL chapters of a Subject (Class 11 & 12 together),
  // optionally narrowed by classFilter ('all' | '11' | '12') and chapterFilterIds (Set).
  function getSubjectTaggedRecords(subjectId, { classFilter = 'all', chapterFilterIds = null, folders = [] } = {}) {
    if (!subjectId) return [];
    const valid = getValidTagIdSet();
    const subjectFolderIds = AppDB.getDescendantFolderIds(subjectId, folders || []);
    const folderMap = Object.fromEntries((folders || []).map(f => [f.id, f]));

    return qtagsCache.filter(rec => {
      if (!rec || !Array.isArray(rec.tagIds)) return false;
      const activeIds = rec.tagIds.filter(id => valid.has(id));
      if (activeIds.length === 0) return false;

      const belongsToSubject = rec.subjectId === subjectId || (rec.chapterId && subjectFolderIds.has(rec.chapterId));
      if (!belongsToSubject) return false;

      if (classFilter && classFilter !== 'all') {
        const ch = rec.chapterId ? folderMap[rec.chapterId] : null;
        const cls = String(rec.classLevel ?? (ch && ch.classLevel) ?? '');
        if (cls !== String(classFilter)) return false;
      }

      if (chapterFilterIds && chapterFilterIds.size > 0) {
        if (!rec.chapterId || !chapterFilterIds.has(rec.chapterId)) return false;
      }
      return true;
    }).map(rec => ({
      ...rec,
      activeTagIds: rec.tagIds.filter(id => valid.has(id))
    }));
  }

  function buildTagCountsMap(records) {
    const counts = {};
    for (const t of tagsCache) counts[t.id] = 0;
    for (const rec of records) {
      for (const tid of rec.activeTagIds) {
        counts[tid] = (counts[tid] || 0) + 1;
      }
    }
    return counts;
  }

  // ---------------- TAG MANAGER MODAL ----------------
  async function openTagManager() {
    await refreshCache();
    editingTagId = null;
    selectedNewColor = COLOR_PALETTE[0].hex;
    const nameEl = document.getElementById('tag-mgr-name-input');
    if (nameEl) nameEl.value = '';
    const saveBtn = document.getElementById('tag-mgr-save-btn');
    if (saveBtn) saveBtn.innerText = '+ Add Tag';
    const cancelBtn = document.getElementById('tag-mgr-cancel-edit');
    if (cancelBtn) cancelBtn.classList.add('hidden');
    renderColorSwatches();
    renderTagManagerList();
    document.getElementById('tag-manager-modal').classList.remove('hidden');
  }

  function closeTagManager() {
    document.getElementById('tag-manager-modal').classList.add('hidden');
    editingTagId = null;
    if (window.AppUI && window.AppUI.refreshLibraryViews) {
      window.AppUI.refreshLibraryViews();
    }
  }

  function renderColorSwatches() {
    const box = document.getElementById('tag-mgr-colors');
    if (!box) return;
    box.innerHTML = COLOR_PALETTE.map(c => {
      const active = c.hex === selectedNewColor;
      return `<button type="button" title="${c.label}" onclick="AppTags.pickColor('${c.hex}')" style="background:${c.hex}" class="w-7 h-7 rounded-full transition ${active ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : 'opacity-80 hover:opacity-100'}"></button>`;
    }).join('');
  }

  function pickColor(hex) {
    selectedNewColor = hex;
    renderColorSwatches();
  }

  function renderTagManagerList() {
    const listEl = document.getElementById('tag-mgr-list');
    if (!listEl) return;
    if (tagsCache.length === 0) {
      listEl.innerHTML = `<div class="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">No custom tags yet. Add one above (e.g. Revision, Re-solve, Silly Trap).</div>`;
      return;
    }

    const counts = {};
    for (const rec of qtagsCache) {
      for (const tid of (rec.tagIds || [])) counts[tid] = (counts[tid] || 0) + 1;
    }

    listEl.innerHTML = tagsCache.map(t => `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-white">
        <div class="flex items-center gap-2 min-w-0">
          ${renderTagPill(t, false)}
          <span class="text-[11px] text-slate-400 font-semibold">${counts[t.id] || 0} Qs</span>
        </div>
        <div class="flex items-center gap-1 flex-none">
          <button onclick="AppTags.startEditTag('${t.id}')" class="px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 rounded-lg">✎ Rename</button>
          <button onclick="AppTags.removeTag('${t.id}')" class="px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 rounded-lg">Delete</button>
        </div>
      </div>
    `).join('');
  }

  function startEditTag(tagId) {
    const t = getTagById(tagId);
    if (!t) return;
    editingTagId = t.id;
    selectedNewColor = t.color || COLOR_PALETTE[0].hex;
    document.getElementById('tag-mgr-name-input').value = t.name;
    document.getElementById('tag-mgr-save-btn').innerText = 'Save Changes';
    document.getElementById('tag-mgr-cancel-edit').classList.remove('hidden');
    renderColorSwatches();
    document.getElementById('tag-mgr-name-input').focus();
  }

  function cancelEditTag() {
    editingTagId = null;
    document.getElementById('tag-mgr-name-input').value = '';
    document.getElementById('tag-mgr-save-btn').innerText = '+ Add Tag';
    document.getElementById('tag-mgr-cancel-edit').classList.add('hidden');
  }

  async function saveTagFromManager() {
    const input = document.getElementById('tag-mgr-name-input');
    const name = (input && input.value || '').trim();
    if (!name) return window.showToast('Enter a tag name first.', 'warn');

    const dup = tagsCache.find(t => t.name.toLowerCase() === name.toLowerCase() && t.id !== editingTagId);
    if (dup) return window.showToast(`Tag "${name}" already exists.`, 'warn');

    await AppDB.saveTag({ id: editingTagId || undefined, name, color: selectedNewColor });
    await refreshCache();
    cancelEditTag();
    renderTagManagerList();
    window.showToast(editingTagId ? 'Tag updated!' : `Created tag "${name}"!`, 'success');
  }

  async function removeTag(tagId) {
    const t = getTagById(tagId);
    if (!t) return;
    AppUI.openConfirmModal({
      title: `Delete Tag "${t.name}"?`,
      message: 'This tag will move to Trash (recoverable). Your questions, tests, and attempts remain untouched.',
      confirmText: 'Delete Tag',
      danger: true,
      onConfirm: async () => {
        await AppDB.deleteTag(tagId);
        await refreshCache();
        renderTagManagerList();
        window.showToast(`Tag "${t.name}" moved to Trash.`, 'info');
      }
    });
  }

  // ---------------- QUICK MULTI-TAG POPOVER ----------------
  async function openQuickTagModal(payload, onChanged = null) {
    await refreshCache();
    quickCtx = { payload, onChanged };
    const subtitle = document.getElementById('quick-tag-subtitle');
    if (subtitle) {
      subtitle.innerText = payload.sourceTitle
        ? `${payload.sourceTitle} • Q${(payload.sourceQIndex || 0) + 1}`
        : 'Toggle one or more tags for this question';
    }
    renderQuickTagOptions();
    document.getElementById('quick-tag-modal').classList.remove('hidden');
  }

  function closeQuickTagModal() {
    document.getElementById('quick-tag-modal').classList.add('hidden');
    const cb = quickCtx && quickCtx.onChanged;
    quickCtx = null;
    if (typeof cb === 'function') cb();
  }

  function renderQuickTagOptions() {
    const box = document.getElementById('quick-tag-options');
    if (!box || !quickCtx) return;
    const activeSet = new Set(getQuestionTagIds(quickCtx.payload.qKey));

    if (tagsCache.length === 0) {
      box.innerHTML = `<div class="text-xs text-slate-500 text-center py-4">No custom tags yet. Tap <strong>+ New Tag</strong> below.</div>`;
      return;
    }

    box.innerHTML = tagsCache.map(t => {
      const checked = activeSet.has(t.id);
      const bg = checked ? hexToRgba(t.color, 0.14) : '#ffffff';
      const bd = checked ? t.color : '#e2e8f0';
      return `
        <button type="button" onclick="AppTags.toggleInQuickModal('${t.id}')" style="background:${bg};border-color:${bd}" class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border-2 text-left transition">
          <span class="flex items-center gap-2 text-xs font-bold" style="color:${checked ? t.color : '#334155'}">
            <span style="background:${t.color}" class="w-2.5 h-2.5 rounded-full"></span>
            ${window.escapeHtml(t.name)}
          </span>
          <span class="text-xs font-extrabold" style="color:${checked ? t.color : '#cbd5e1'}">${checked ? '✓ Added' : '+ Add'}</span>
        </button>
      `;
    }).join('');
  }

  async function toggleInQuickModal(tagId) {
    if (!quickCtx) return;
    await AppDB.toggleQuestionTag(quickCtx.payload, tagId);
    await refreshCache();
    renderQuickTagOptions();
    if (typeof quickCtx.onChanged === 'function') quickCtx.onChanged();
  }

  async function quickAddNewTag() {
    const input = document.getElementById('quick-tag-new-name');
    const name = (input && input.value || '').trim();
    if (!name) return window.showToast('Enter a tag name.', 'warn');
    const color = COLOR_PALETTE[tagsCache.length % COLOR_PALETTE.length].hex;
    const saved = await AppDB.saveTag({ name, color });
    input.value = '';
    await refreshCache();
    if (quickCtx && saved && saved.id) {
      await AppDB.toggleQuestionTag(quickCtx.payload, saved.id);
      await refreshCache();
      if (typeof quickCtx.onChanged === 'function') quickCtx.onChanged();
    }
    renderQuickTagOptions();
  }

  // Build launchable question array from qtag records (falls back to saved tests if snapshot missing).
  async function hydrateQuestionRecords(records) {
    const testsMap = Object.fromEntries((await AppDB.getAll('tests')).map(t => [t.id, t]));
    const out = [];
    for (const rec of records) {
      let q = rec.questionSnapshot ? { ...rec.questionSnapshot } : null;
      if (!q && rec.testId && testsMap[rec.testId]) {
        const srcQ = (testsMap[rec.testId].questions || [])[rec.sourceQIndex || 0];
        if (srcQ) q = { ...srcQ };
      }
      if (!q) continue;
      q._meta = {
        qKey: rec.qKey,
        sourceTestId: rec.testId || 'custom',
        sourceQIndex: rec.sourceQIndex || 0,
        sourceTitle: rec.sourceTitle || (testsMap[rec.testId] && testsMap[rec.testId].title) || 'Sheet',
        subjectId: rec.subjectId || null,
        chapterId: rec.chapterId || null,
        classLevel: rec.classLevel ?? null
      };
      out.push(q);
    }
    return out;
  }

  return {
    COLOR_PALETTE,
    refreshCache,
    getCachedTags,
    getTagById,
    getQuestionTagIds,
    getQuestionTags,
    renderTagPill,
    renderTagPillsHtml,
    getChapterTaggedRecords,
    getSubjectTaggedRecords,
    buildTagCountsMap,
    openTagManager,
    closeTagManager,
    pickColor,
    startEditTag,
    cancelEditTag,
    saveTagFromManager,
    removeTag,
    openQuickTagModal,
    closeQuickTagModal,
    toggleInQuickModal,
    quickAddNewTag,
    hydrateQuestionRecords
  };
})();
