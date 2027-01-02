// =====================================================================
// MODULE 1: db.js — IndexedDB v2, Subjects/Chapters, Tags, Trash & Sync
// =====================================================================
window.AppDB = (() => {
  const DB_NAME = 'NTA_CBT_AIR1_DB';
  const DB_VERSION = 3;
  const SETTINGS_KEY = 'NTA_CBT_AIR1_SETTINGS';
  const SEED_CHAPTERS_FLAG = 'NTA_CBT_AIR1_CHAPTERS_SEEDED_V1';
  const SEED_TAGS_FLAG = 'NTA_CBT_AIR1_TAGS_SEEDED_V1';
  let dbPromise = null;

  const SUBJECTS = [
    { id: 'fld_physics', name: 'Physics', short: 'PHY', color: 'blue', icon: '⚛' },
    { id: 'fld_chemistry', name: 'Chemistry', short: 'CHE', color: 'amber', icon: '🧪' },
    { id: 'fld_biology', name: 'Biology', short: 'BIO', color: 'emerald', icon: '🧬' }
  ];
  const SUBJECT_IDS = new Set(SUBJECTS.map(s => s.id));

  const DEFAULT_CHAPTERS = [
    // Physics — Class 11 (1-15)
    { id: 'ch_phy_11_01', parentId: 'fld_physics', classLevel: 11, chapterNo: 1, name: 'Units and Measurements' },
    { id: 'ch_phy_11_02', parentId: 'fld_physics', classLevel: 11, chapterNo: 2, name: 'Motion in a Straight Line' },
    { id: 'ch_phy_11_03', parentId: 'fld_physics', classLevel: 11, chapterNo: 3, name: 'Motion in a Plane' },
    { id: 'ch_phy_11_04', parentId: 'fld_physics', classLevel: 11, chapterNo: 4, name: 'Laws of Motion' },
    { id: 'ch_phy_11_05', parentId: 'fld_physics', classLevel: 11, chapterNo: 5, name: 'Work, Energy and Power' },
    { id: 'ch_phy_11_06', parentId: 'fld_physics', classLevel: 11, chapterNo: 6, name: 'Centre of Mass & Collisions' },
    { id: 'ch_phy_11_07', parentId: 'fld_physics', classLevel: 11, chapterNo: 7, name: 'Rotational Motion' },
    { id: 'ch_phy_11_08', parentId: 'fld_physics', classLevel: 11, chapterNo: 8, name: 'Gravitation' },
    { id: 'ch_phy_11_09', parentId: 'fld_physics', classLevel: 11, chapterNo: 9, name: 'Mechanical Properties of Solids' },
    { id: 'ch_phy_11_10', parentId: 'fld_physics', classLevel: 11, chapterNo: 10, name: 'Mechanical Properties of Fluids' },
    { id: 'ch_phy_11_11', parentId: 'fld_physics', classLevel: 11, chapterNo: 11, name: 'Thermal Properties of Matter' },
    { id: 'ch_phy_11_12', parentId: 'fld_physics', classLevel: 11, chapterNo: 12, name: 'Thermodynamics' },
    { id: 'ch_phy_11_13', parentId: 'fld_physics', classLevel: 11, chapterNo: 13, name: 'Kinetic Theory' },
    { id: 'ch_phy_11_14', parentId: 'fld_physics', classLevel: 11, chapterNo: 14, name: 'Oscillations' },
    { id: 'ch_phy_11_15', parentId: 'fld_physics', classLevel: 11, chapterNo: 15, name: 'Waves' },
    // Physics — Class 12 (16-29)
    { id: 'ch_phy_12_16', parentId: 'fld_physics', classLevel: 12, chapterNo: 16, name: 'Electric Charges and Fields' },
    { id: 'ch_phy_12_17', parentId: 'fld_physics', classLevel: 12, chapterNo: 17, name: 'Electrostatic Potential & Capacitance' },
    { id: 'ch_phy_12_18', parentId: 'fld_physics', classLevel: 12, chapterNo: 18, name: 'Current Electricity' },
    { id: 'ch_phy_12_19', parentId: 'fld_physics', classLevel: 12, chapterNo: 19, name: 'Moving Charges and Magnetism' },
    { id: 'ch_phy_12_20', parentId: 'fld_physics', classLevel: 12, chapterNo: 20, name: 'Magnetism and Matter' },
    { id: 'ch_phy_12_21', parentId: 'fld_physics', classLevel: 12, chapterNo: 21, name: 'Electromagnetic Induction' },
    { id: 'ch_phy_12_22', parentId: 'fld_physics', classLevel: 12, chapterNo: 22, name: 'Alternating Current' },
    { id: 'ch_phy_12_23', parentId: 'fld_physics', classLevel: 12, chapterNo: 23, name: 'Electromagnetic Waves' },
    { id: 'ch_phy_12_24', parentId: 'fld_physics', classLevel: 12, chapterNo: 24, name: 'Ray Optics & Optical Instruments' },
    { id: 'ch_phy_12_25', parentId: 'fld_physics', classLevel: 12, chapterNo: 25, name: 'Wave Optics' },
    { id: 'ch_phy_12_26', parentId: 'fld_physics', classLevel: 12, chapterNo: 26, name: 'Dual Nature of Radiation & Matter' },
    { id: 'ch_phy_12_27', parentId: 'fld_physics', classLevel: 12, chapterNo: 27, name: 'Atoms' },
    { id: 'ch_phy_12_28', parentId: 'fld_physics', classLevel: 12, chapterNo: 28, name: 'Nuclei' },
    { id: 'ch_phy_12_29', parentId: 'fld_physics', classLevel: 12, chapterNo: 29, name: 'Semiconductor Electronics' },

    // Chemistry — Class 11 (1-9)
    { id: 'ch_che_11_01', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 1, name: 'Some Basic Concepts of Chemistry' },
    { id: 'ch_che_11_02', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 2, name: 'Structure of Atom' },
    { id: 'ch_che_11_03', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 3, name: 'Classification of Elements & Periodicity' },
    { id: 'ch_che_11_04', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 4, name: 'Chemical Bonding & Molecular Structure' },
    { id: 'ch_che_11_05', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 5, name: 'Thermodynamics' },
    { id: 'ch_che_11_06', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 6, name: 'Equilibrium' },
    { id: 'ch_che_11_07', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 7, name: 'Redox Reactions' },
    { id: 'ch_che_11_08', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 8, name: 'Organic Chemistry: Basic Principles' },
    { id: 'ch_che_11_09', parentId: 'fld_chemistry', classLevel: 11, chapterNo: 9, name: 'Hydrocarbons' },
    // Chemistry — Class 12 (10-19)
    { id: 'ch_che_12_10', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 10, name: 'Solutions' },
    { id: 'ch_che_12_11', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 11, name: 'Electrochemistry' },
    { id: 'ch_che_12_12', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 12, name: 'Chemical Kinetics' },
    { id: 'ch_che_12_13', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 13, name: 'd- and f-Block Elements' },
    { id: 'ch_che_12_14', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 14, name: 'Coordination Compounds' },
    { id: 'ch_che_12_15', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 15, name: 'Haloalkanes and Haloarenes' },
    { id: 'ch_che_12_16', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 16, name: 'Alcohols, Phenols and Ethers' },
    { id: 'ch_che_12_17', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 17, name: 'Aldehydes, Ketones & Carboxylic Acids' },
    { id: 'ch_che_12_18', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 18, name: 'Amines' },
    { id: 'ch_che_12_19', parentId: 'fld_chemistry', classLevel: 12, chapterNo: 19, name: 'Biomolecules' },

    // Biology — Class 11 (1-19)
    { id: 'ch_bio_11_01', parentId: 'fld_biology', classLevel: 11, chapterNo: 1, name: 'The Living World' },
    { id: 'ch_bio_11_02', parentId: 'fld_biology', classLevel: 11, chapterNo: 2, name: 'Biological Classification' },
    { id: 'ch_bio_11_03', parentId: 'fld_biology', classLevel: 11, chapterNo: 3, name: 'Plant Kingdom' },
    { id: 'ch_bio_11_04', parentId: 'fld_biology', classLevel: 11, chapterNo: 4, name: 'Animal Kingdom' },
    { id: 'ch_bio_11_05', parentId: 'fld_biology', classLevel: 11, chapterNo: 5, name: 'Morphology of Flowering Plants' },
    { id: 'ch_bio_11_06', parentId: 'fld_biology', classLevel: 11, chapterNo: 6, name: 'Anatomy of Flowering Plants' },
    { id: 'ch_bio_11_07', parentId: 'fld_biology', classLevel: 11, chapterNo: 7, name: 'Structural Organisation in Animals' },
    { id: 'ch_bio_11_08', parentId: 'fld_biology', classLevel: 11, chapterNo: 8, name: 'Cell: The Unit of Life' },
    { id: 'ch_bio_11_09', parentId: 'fld_biology', classLevel: 11, chapterNo: 9, name: 'Biomolecules' },
    { id: 'ch_bio_11_10', parentId: 'fld_biology', classLevel: 11, chapterNo: 10, name: 'Cell Cycle and Cell Division' },
    { id: 'ch_bio_11_11', parentId: 'fld_biology', classLevel: 11, chapterNo: 11, name: 'Photosynthesis in Higher Plants' },
    { id: 'ch_bio_11_12', parentId: 'fld_biology', classLevel: 11, chapterNo: 12, name: 'Respiration in Plants' },
    { id: 'ch_bio_11_13', parentId: 'fld_biology', classLevel: 11, chapterNo: 13, name: 'Plant Growth and Development' },
    { id: 'ch_bio_11_14', parentId: 'fld_biology', classLevel: 11, chapterNo: 14, name: 'Breathing and Exchange of Gases' },
    { id: 'ch_bio_11_15', parentId: 'fld_biology', classLevel: 11, chapterNo: 15, name: 'Body Fluids and Circulation' },
    { id: 'ch_bio_11_16', parentId: 'fld_biology', classLevel: 11, chapterNo: 16, name: 'Excretory Products & Elimination' },
    { id: 'ch_bio_11_17', parentId: 'fld_biology', classLevel: 11, chapterNo: 17, name: 'Locomotion and Movement' },
    { id: 'ch_bio_11_18', parentId: 'fld_biology', classLevel: 11, chapterNo: 18, name: 'Neural Control & Coordination' },
    { id: 'ch_bio_11_19', parentId: 'fld_biology', classLevel: 11, chapterNo: 19, name: 'Chemical Coordination & Integration' },
    // Biology — Class 12 (20-32)
    { id: 'ch_bio_12_20', parentId: 'fld_biology', classLevel: 12, chapterNo: 20, name: 'Sexual Reproduction in Flowering Plants' },
    { id: 'ch_bio_12_21', parentId: 'fld_biology', classLevel: 12, chapterNo: 21, name: 'Human Reproduction' },
    { id: 'ch_bio_12_22', parentId: 'fld_biology', classLevel: 12, chapterNo: 22, name: 'Reproductive Health' },
    { id: 'ch_bio_12_23', parentId: 'fld_biology', classLevel: 12, chapterNo: 23, name: 'Principles of Inheritance & Variation' },
    { id: 'ch_bio_12_24', parentId: 'fld_biology', classLevel: 12, chapterNo: 24, name: 'Molecular Basis of Inheritance' },
    { id: 'ch_bio_12_25', parentId: 'fld_biology', classLevel: 12, chapterNo: 25, name: 'Evolution' },
    { id: 'ch_bio_12_26', parentId: 'fld_biology', classLevel: 12, chapterNo: 26, name: 'Human Health and Disease' },
    { id: 'ch_bio_12_27', parentId: 'fld_biology', classLevel: 12, chapterNo: 27, name: 'Microbes in Human Welfare' },
    { id: 'ch_bio_12_28', parentId: 'fld_biology', classLevel: 12, chapterNo: 28, name: 'Biotechnology: Principles & Processes' },
    { id: 'ch_bio_12_29', parentId: 'fld_biology', classLevel: 12, chapterNo: 29, name: 'Biotechnology and its Applications' },
    { id: 'ch_bio_12_30', parentId: 'fld_biology', classLevel: 12, chapterNo: 30, name: 'Organisms and Populations' },
    { id: 'ch_bio_12_31', parentId: 'fld_biology', classLevel: 12, chapterNo: 31, name: 'Ecosystem' },
    { id: 'ch_bio_12_32', parentId: 'fld_biology', classLevel: 12, chapterNo: 32, name: 'Biodiversity and Conservation' }
  ];

  const DEFAULT_TAGS = [
    { id: 'tag_revision', name: 'Revision', color: '#2563eb' },
    { id: 'tag_resolve', name: 'Re-solve', color: '#ea580c' },
    { id: 'tag_review', name: 'Review', color: '#7c3aed' },
    { id: 'tag_silly', name: 'Silly Trap', color: '#dc2626' }
  ];

  const DEFAULT_SETTINGS = {
    candidateName: 'CANDIDATE 101',
    paceTargetSec: 60,
    autoEnrollWrongSrs: true,
    autoEnrollSlowSrs: false,
    // Anki-Style Custom SRS Intervals
    srsAgainMins: 10,
    srsHardDays: 3,
    srsGoodDays: 7,
    srsEasyDays: 15,
    srsEaseMult: 2.3,
    srsMaxDays: 60,
    srsAlgorithm: 'classic', // 'classic' | 'fsrs'
    srsDailyCap: 0, // 0 = unlimited
    neetExamDate: '2027-05-02',
    neetExamDateUpdatedAt: '',
    dailyGoalQs: 60,
    theme: 'light',
    keepLightExam: true,
    lastSyncedAt: '',
    lastLocalEditAt: '',
    autoBackupDrive: true,
    geminiApiKey: '',
    driveUrl: '',
    driveFolderName: 'NTA_CBT_Tests',
    drivePin: '',
    driveFolderUrl: '',
    lanHostUrl: '',
    lanPin: ''
  };

  function getSettings() {
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}) };
    } catch (e) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(partial) {
    const merged = { ...getSettings(), ...partial };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        ['folders', 'tests', 'attempts', 'srs', 'tags', 'qtags', 'drafts'].forEach(store => {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function put(storeName, item) {
    const db = await openDB();
    const record = { ...item, updatedAt: item.updatedAt || new Date().toISOString() };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => {
        try {
          if (storeName !== 'drafts') {
            saveSettings({ lastLocalEditAt: new Date().toISOString() });
            if (window.AppTheme && window.AppTheme.updateSyncIndicator) window.AppTheme.updateSyncIndicator();
          }
        } catch (e) {}
        resolve(record);
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  async function get(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllRaw(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAll(storeName) {
    const all = await getAllRaw(storeName);
    return all.filter(x => !x.deletedAt);
  }

  async function getTrashed(storeName) {
    const all = await getAllRaw(storeName);
    return all.filter(x => !!x.deletedAt);
  }

  async function softDelete(storeName, id) {
    const rec = await get(storeName, id);
    if (!rec) return null;
    rec.deletedAt = new Date().toISOString();
    rec.updatedAt = new Date().toISOString();
    return put(storeName, rec);
  }

  async function restore(storeName, id) {
    const rec = await get(storeName, id);
    if (!rec) return null;
    delete rec.deletedAt;
    rec.updatedAt = new Date().toISOString();
    return put(storeName, rec);
  }

  async function hardDelete(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function ensureDefaultFolders() {
    const existing = await getAllRaw('folders');
    const existingIds = new Set(existing.map(f => f.id));

    const rootDefaults = [
      { id: 'fld_physics', name: 'Physics', parentId: null, color: 'blue', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_chemistry', name: 'Chemistry', parentId: null, color: 'amber', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_biology', name: 'Biology', parentId: null, color: 'emerald', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'fld_fullmocks', name: 'Full Mocks', parentId: null, color: 'purple', updatedAt: '2026-01-01T00:00:00.000Z' }
    ];
    for (const f of rootDefaults) {
      if (!existingIds.has(f.id)) {
        await put('folders', f);
        existingIds.add(f.id);
      }
    }

    // Seed numbered NCERT chapters only once so existing user data is never wiped or resurrected.
    let chaptersSeeded = false;
    try { chaptersSeeded = localStorage.getItem(SEED_CHAPTERS_FLAG) === '1'; } catch (e) {}
    if (!chaptersSeeded) {
      const hasAnyChapter = existing.some(f => f.isChapter && !f.deletedAt);
      if (!hasAnyChapter) {
        for (const ch of DEFAULT_CHAPTERS) {
          if (!existingIds.has(ch.id)) {
            await put('folders', {
              ...ch,
              isChapter: true,
              updatedAt: '2026-01-01T00:00:00.000Z'
            });
          }
        }
      }
      try { localStorage.setItem(SEED_CHAPTERS_FLAG, '1'); } catch (e) {}
    }

    // Seed default custom tags only once.
    let tagsSeeded = false;
    try { tagsSeeded = localStorage.getItem(SEED_TAGS_FLAG) === '1'; } catch (e) {}
    if (!tagsSeeded) {
      const existingTags = await getAllRaw('tags');
      if (existingTags.length === 0) {
        for (const t of DEFAULT_TAGS) {
          await put('tags', { ...t, updatedAt: '2026-01-01T00:00:00.000Z' });
        }
      }
      try { localStorage.setItem(SEED_TAGS_FLAG, '1'); } catch (e) {}
    }
  }

  function makeQuestionKey(testId, qIndex, qText) {
    const norm = String(qText || '').replace(/\s+/g, ' ').trim();
    let h1 = 2166136261 >>> 0;
    let h2 = 0x9e3779b9 >>> 0;
    for (let i = 0; i < norm.length; i++) {
      const c = norm.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 2246822507) >>> 0;
    }
    return `qk_${testId || 'custom'}_${qIndex}_${h1.toString(36)}_${h2.toString(36)}`;
  }

  function getRootSubjectId(folderId, foldersList) {
    if (!folderId) return null;
    if (SUBJECT_IDS.has(folderId)) return folderId;
    const map = Object.fromEntries((foldersList || []).map(f => [f.id, f]));
    let cur = map[folderId];
    let guard = 0;
    while (cur && guard < 12) {
      if (SUBJECT_IDS.has(cur.id)) return cur.id;
      if (SUBJECT_IDS.has(cur.parentId)) return cur.parentId;
      cur = cur.parentId ? map[cur.parentId] : null;
      guard++;
    }
    return null;
  }

  function resolveSubjectIdFromName(subjectName) {
    const s = String(subjectName || '').toLowerCase();
    if (s.includes('phys')) return 'fld_physics';
    if (s.includes('chem')) return 'fld_chemistry';
    if (s.includes('bio') || s.includes('botany') || s.includes('zoology')) return 'fld_biology';
    return null;
  }

  function getFolderPath(folderId, foldersList) {
    const map = Object.fromEntries((foldersList || []).map(f => [f.id, f]));
    const parts = [];
    let cur = map[folderId];
    let guard = 0;
    while (cur && guard < 12) {
      const label = (cur.isChapter && cur.chapterNo) ? `${cur.chapterNo}. ${cur.name}` : cur.name;
      parts.unshift(label);
      cur = cur.parentId ? map[cur.parentId] : null;
      guard++;
    }
    return parts.join(' / ') || 'General';
  }

  function getDescendantFolderIds(rootId, foldersList) {
    const ids = new Set([rootId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of (foldersList || [])) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          added = true;
        }
      }
    }
    return ids;
  }

  function getChaptersForSubject(subjectId, foldersList) {
    return (foldersList || [])
      .filter(f => f.parentId === subjectId && f.isChapter && !f.deletedAt)
      .sort((a, b) => (a.chapterNo || 999) - (b.chapterNo || 999) || String(a.name).localeCompare(String(b.name)));
  }

  // ---------------- CUSTOM TAGS & QUESTION TAGS ----------------
  async function getTags() {
    const list = await getAll('tags');
    return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }

  async function saveTag(tag) {
    const id = tag.id || ('tag_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
    return put('tags', {
      id,
      name: String(tag.name || 'Tag').trim(),
      color: tag.color || '#2563eb',
      updatedAt: new Date().toISOString()
    });
  }

  async function deleteTag(tagId) {
    return softDelete('tags', tagId);
  }

  async function getQuestionTagRecord(qKey) {
    if (!qKey) return null;
    const rec = await get('qtags', qKey);
    return (rec && !rec.deletedAt) ? rec : null;
  }

  async function getAllQuestionTags() {
    return getAll('qtags');
  }

  async function setQuestionTags({
    qKey,
    testId = null,
    sourceQIndex = 0,
    sourceTitle = '',
    subjectId = null,
    chapterId = null,
    classLevel = null,
    tagIds = [],
    questionSnapshot = null
  }) {
    if (!qKey) return null;
    const existing = await get('qtags', qKey);
    const cleanIds = Array.from(new Set((tagIds || []).filter(Boolean)));
    const record = {
      id: qKey,
      qKey,
      testId: testId || (existing && existing.testId) || 'custom',
      sourceQIndex: sourceQIndex !== undefined ? sourceQIndex : ((existing && existing.sourceQIndex) || 0),
      sourceTitle: sourceTitle || (existing && existing.sourceTitle) || '',
      subjectId: subjectId || (existing && existing.subjectId) || null,
      chapterId: chapterId || (existing && existing.chapterId) || null,
      classLevel: classLevel !== null && classLevel !== undefined ? classLevel : ((existing && existing.classLevel) ?? null),
      tagIds: cleanIds,
      questionSnapshot: questionSnapshot || (existing && existing.questionSnapshot) || null,
      updatedAt: new Date().toISOString()
    };
    return put('qtags', record);
  }

  async function toggleQuestionTag(payload, tagId) {
    const existing = await getQuestionTagRecord(payload.qKey);
    const set = new Set((existing && existing.tagIds) || []);
    if (set.has(tagId)) set.delete(tagId);
    else set.add(tagId);
    return setQuestionTags({
      ...payload,
      tagIds: Array.from(set)
    });
  }

  // ---------------- INCOMPLETE SESSION DRAFTS (SYNCED) ----------------
  async function saveDraft(draft, { keepTimestamp = false } = {}) {
    if (!draft || !draft.id) return null;
    const record = {
      ...draft,
      status: draft.status || 'in_progress',
      updatedAt: (keepTimestamp && draft.updatedAt) ? draft.updatedAt : new Date().toISOString()
    };
    return put('drafts', record);
  }

  async function getDraft(id) {
    if (!id) return null;
    return get('drafts', id);
  }

  async function getActiveDrafts() {
    const all = await getAll('drafts');
    return all
      .filter(d => d && d.status === 'in_progress' && Array.isArray(d.questions) && d.questions.length > 0)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  async function markDraftStatus(id, status) {
    if (!id) return null;
    const existing = await get('drafts', id);
    if (!existing) return null;
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
    return put('drafts', existing);
  }

  async function completeDraft(id) {
    return markDraftStatus(id, 'completed');
  }

  async function discardDraft(id) {
    return markDraftStatus(id, 'discarded');
  }

  // ---------------- [Asked N×] REPEAT FREQUENCY PARSER ----------------
  const ASKED_PATTERNS = [
    /\[\s*asked\s*:?\s*(?:[×xX*]\s*(\d+)|(\d+)\s*(?:[×xX*]|times?))\s*\]/i,
    /\(\s*asked\s*:?\s*(?:[×xX*]\s*(\d+)|(\d+)\s*(?:[×xX*]|times?))\s*\)/i,
    /\basked\s*:?\s*(?:[×xX*]\s*(\d+)|(\d+)\s*(?:[×xX*]|times?))\b/i
  ];

  function parseAskedCountFromString(str) {
    const s = String(str || '');
    if (!s) return null;
    for (const re of ASKED_PATTERNS) {
      const m = s.match(re);
      if (m) {
        const val = parseInt(m[1] || m[2], 10);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
    return null;
  }

  function parseAskedCount(q) {
    if (!q || typeof q !== 'object') return null;
    const metaCandidates = [
      q.askedCount,
      q.repeatCount,
      q.asked,
      q.frequency,
      q.meta && q.meta.askedCount,
      q._meta && q._meta.askedCount
    ];
    for (const c of metaCandidates) {
      if (typeof c === 'number' && Number.isFinite(c) && c > 0) return Math.floor(c);
      if (typeof c === 'string') {
        const parsed = parseAskedCountFromString(c);
        if (parsed !== null) return parsed;
        if (/^\s*\d+\s*$/.test(c)) {
          const n = parseInt(c.trim(), 10);
          if (Number.isFinite(n) && n > 0) return n;
        }
      }
    }
    const textSources = [
      q.text || '',
      q.q || '',
      q.source || '',
      q.pyq || '',
      q.label || '',
      q.badge || ''
    ];
    for (const src of textSources) {
      const n = parseAskedCountFromString(src);
      if (n !== null) return n;
    }
    return null;
  }

  window.parseAskedCount = parseAskedCount;

  async function exportFullState() {
    const cfg = getSettings();
    return {
      schemaVersion: 7,
      exportedAt: new Date().toISOString(),
      folders: await getAll('folders'),
      tests: await getAll('tests'),
      attempts: await getAll('attempts'),
      srs: await getAll('srs'),
      tags: await getAll('tags'),
      qtags: await getAll('qtags'),
      drafts: await getAll('drafts'),
      preferences: {
        neetExamDate: cfg.neetExamDate || '2027-05-02',
        updatedAt: cfg.neetExamDateUpdatedAt || ''
      }
    };
  }

  async function mergeFullState(incoming) {
    if (!incoming || typeof incoming !== 'object') return exportFullState();
    const stores = ['folders', 'tests', 'attempts', 'srs', 'tags', 'qtags', 'drafts'];

    // Merge safe synced preferences (editable exam date)
    if (incoming.preferences && typeof incoming.preferences === 'object') {
      const incPref = incoming.preferences;
      const cfg = getSettings();
      const incTs = String(incPref.updatedAt || '');
      const locTs = String(cfg.neetExamDateUpdatedAt || '');
      if (incPref.neetExamDate && /^\d{4}-\d{2}-\d{2}$/.test(String(incPref.neetExamDate))) {
        if (!locTs || (incTs && incTs > locTs)) {
          saveSettings({
            neetExamDate: String(incPref.neetExamDate),
            neetExamDateUpdatedAt: incTs || new Date().toISOString()
          });
        }
      }
    }

    // Merge non-draft stores first so completed attempt draftIds are available when merging drafts.
    for (const storeName of stores) {
      if (storeName === 'drafts') continue;
      const incomingList = Array.isArray(incoming[storeName]) ? incoming[storeName] : [];
      for (const item of incomingList) {
        if (!item || !item.id || item.deletedAt) continue;
        const local = await get(storeName, item.id);
        if (!local) {
          await put(storeName, item);
        } else if (local.deletedAt) {
          await put(storeName, { ...item, deletedAt: undefined });
        } else if (String(item.updatedAt || '') > String(local.updatedAt || '')) {
          await put(storeName, item);
        }
      }
    }

    // Collect every draftId that is already completed on either device (prevents resurrection even with clock skew).
    const completedDraftIds = new Set();
    const allAttempts = await getAllRaw('attempts');
    for (const att of allAttempts) {
      if (att && !att.deletedAt && att.draftId) completedDraftIds.add(att.draftId);
    }
    const localDrafts = await getAllRaw('drafts');
    for (const d of localDrafts) {
      if (d && !d.deletedAt && d.status === 'completed') completedDraftIds.add(d.id);
    }
    const incomingDrafts = Array.isArray(incoming.drafts) ? incoming.drafts : [];
    for (const d of incomingDrafts) {
      if (d && !d.deletedAt && d.status === 'completed') completedDraftIds.add(d.id);
    }

    for (const item of incomingDrafts) {
      if (!item || !item.id || item.deletedAt) continue;
      const local = await get('drafts', item.id);
      const isCompleted = completedDraftIds.has(item.id) || item.status === 'completed' || (local && local.status === 'completed');

      if (isCompleted) {
        if (!local) {
          await put('drafts', { ...item, status: 'completed' });
        } else if (local.deletedAt) {
          await put('drafts', { ...item, status: 'completed', deletedAt: undefined });
        } else if (local.status !== 'completed') {
          const newerTs = String(item.updatedAt || '') >= String(local.updatedAt || '')
            ? (item.updatedAt || new Date().toISOString())
            : (local.updatedAt || new Date().toISOString());
          await put('drafts', { ...local, ...item, status: 'completed', updatedAt: newerTs });
        } else if (item.status === 'completed' && String(item.updatedAt || '') > String(local.updatedAt || '')) {
          await put('drafts', item);
        }
        continue;
      }

      if (!local) {
        await put('drafts', item);
      } else if (local.deletedAt) {
        await put('drafts', { ...item, deletedAt: undefined });
      } else if (String(item.updatedAt || '') > String(local.updatedAt || '')) {
        const mergedDraft = {
          ...item,
          questions: (Array.isArray(item.questions) && item.questions.length > 0) ? item.questions : local.questions
        };
        await put('drafts', mergedDraft);
      }
    }

    // Sweep any local draft whose attempt was completed on the other device (even if draft row wasn't in payload).
    for (const d of localDrafts) {
      if (d && !d.deletedAt && d.status !== 'completed' && completedDraftIds.has(d.id)) {
        await put('drafts', { ...d, status: 'completed', updatedAt: new Date().toISOString() });
      }
    }

    return exportFullState();
  }

  return {
    SUBJECTS,
    SUBJECT_IDS,
    getSettings,
    saveSettings,
    put,
    get,
    getAll,
    getAllRaw,
    getTrashed,
    softDelete,
    restore,
    hardDelete,
    ensureDefaultFolders,
    makeQuestionKey,
    getRootSubjectId,
    resolveSubjectIdFromName,
    getFolderPath,
    getDescendantFolderIds,
    getChaptersForSubject,
    getTags,
    saveTag,
    deleteTag,
    getQuestionTagRecord,
    getAllQuestionTags,
    setQuestionTags,
    toggleQuestionTag,
    saveDraft,
    getDraft,
    getActiveDrafts,
    completeDraft,
    discardDraft,
    parseAskedCount,
    exportFullState,
    mergeFullState
  };
})();
