// =====================================================================
// MODULE: analytics.js — Offline SVG Charts, Mastery Bars, Error Reasons,
//                        Movement/Flip Tracking & Study Streak Heatmap
// =====================================================================
window.AppAnalytics = (() => {
  const ERROR_REASONS = [
    { id: 'concept', label: 'Concept Gap', color: '#dc2626', bg: 'bg-red-50 text-red-800 border-red-200' },
    { id: 'silly', label: 'Silly / Reading', color: '#d97706', bg: 'bg-amber-50 text-amber-800 border-amber-200' },
    { id: 'calculation', label: 'Calculation', color: '#7c3aed', bg: 'bg-purple-50 text-purple-800 border-purple-200' },
    { id: 'time', label: 'Time Pressure', color: '#0284c7', bg: 'bg-sky-50 text-sky-800 border-sky-200' },
    { id: 'guess', label: 'Lucky Guess', color: '#475569', bg: 'bg-slate-100 text-slate-700 border-slate-200' }
  ];

  function getErrorReasonMeta(id) {
    return ERROR_REASONS.find(r => r.id === id) || null;
  }

  // ---------------- SCORE & ACCURACY TREND SVG ----------------
  function renderTrendSvg(attempts, { width = 560, height = 165 } = {}) {
    const ordered = [...(attempts || [])]
      .sort((a, b) => String(a.completedAt || '').localeCompare(String(b.completedAt || '')))
      .slice(-14);

    if (ordered.length < 2) {
      return `<div class="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">Complete at least 2 tests to unlock your Score &amp; Accuracy trend chart.</div>`;
    }

    const padL = 34, padR = 14, padT = 18, padB = 26;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const stepX = ordered.length > 1 ? innerW / (ordered.length - 1) : 0;

    const accPts = ordered.map((a, i) => {
      const x = padL + i * stepX;
      const pct = Math.min(100, Math.max(0, Number(a.accuracy) || 0));
      const y = padT + innerH - (pct / 100) * innerH;
      return { x, y, val: pct, label: new Date(a.completedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), title: a.testTitle || 'Test' };
    });

    const scorePts = ordered.map((a, i) => {
      const x = padL + i * stepX;
      const max = Math.max(1, Number(a.maxScore) || 1);
      const pct = Math.min(100, Math.max(0, ((Number(a.score) || 0) / max) * 100));
      const y = padT + innerH - (pct / 100) * innerH;
      return { x, y, val: `${a.score}/${a.maxScore}` };
    });

    const toPath = pts => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${toPath(accPts)} L${accPts[accPts.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)} L${accPts[0].x.toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

    const gridLines = [0, 25, 50, 75, 100].map(pct => {
      const y = padT + innerH - (pct / 100) * innerH;
      return `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3,3" />
              <text x="${padL - 6}" y="${y + 3}" text-anchor="end" font-size="9" fill="currentColor" opacity="0.55">${pct}%</text>`;
    }).join('');

    const dotsAcc = accPts.map(p =>
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#4f46e5" stroke="#ffffff" stroke-width="1.5"><title>${window.escapeHtml(p.title)} (${p.label}): ${p.val}% acc</title></circle>`
    ).join('');
    const dotsScore = scorePts.map(p =>
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.8" fill="#10b981"><title>Score: ${p.val}</title></circle>`
    ).join('');

    const firstLabel = accPts[0].label;
    const lastLabel = accPts[accPts.length - 1].label;

    return `
      <div class="w-full overflow-x-auto">
        <svg viewBox="0 0 ${width} ${height}" class="w-full h-auto max-h-48 text-slate-700" role="img" aria-label="Score and Accuracy Trend">
          ${gridLines}
          <path d="${areaPath}" fill="#6366f1" fill-opacity="0.12" />
          <path d="${toPath(scorePts)}" fill="none" stroke="#10b981" stroke-width="2" stroke-dasharray="4,3" />
          <path d="${toPath(accPts)}" fill="none" stroke="#4f46e5" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          ${dotsScore}
          ${dotsAcc}
          <text x="${padL}" y="${height - 6}" font-size="9" fill="currentColor" opacity="0.6">${window.escapeHtml(firstLabel)}</text>
          <text x="${width - padR}" y="${height - 6}" text-anchor="end" font-size="9" fill="currentColor" opacity="0.6">${window.escapeHtml(lastLabel)}</text>
        </svg>
        <div class="flex items-center justify-end gap-4 text-[10px] font-bold text-slate-500 mt-1">
          <span class="flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-full bg-indigo-600"></span> Accuracy %</span>
          <span class="flex items-center gap-1"><span class="w-2.5 h-0.5 bg-emerald-500"></span> Score %</span>
        </div>
      </div>
    `;
  }

  // ---------------- TIME VS OUTCOME 4-QUADRANT MATRIX ----------------
  function computeTimeMatrix(attempt, paceSec = 60) {
    const qs = attempt.questions || [];
    const out = { fastCor: 0, slowCor: 0, fastWrg: 0, slowWrg: 0, skipped: 0 };
    qs.forEach((q, i) => {
      const my = attempt.ans ? attempt.ans[i] : undefined;
      const t = attempt.timeSpent ? (Number(attempt.timeSpent[i]) || 0) : 0;
      if (my === undefined) out.skipped++;
      else if (my === q.correct) {
        if (t <= paceSec) out.fastCor++;
        else out.slowCor++;
      } else {
        if (t <= paceSec) out.fastWrg++;
        else out.slowWrg++;
      }
    });
    return out;
  }

  function renderTimeMatrixHtml(attempt, paceSec = 60) {
    const m = computeTimeMatrix(attempt, paceSec);
    return `
      <div class="grid grid-cols-2 gap-2 text-xs">
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
          <div class="text-[10px] font-extrabold text-emerald-700 uppercase">⚡ Fast &amp; Correct (&le;${paceSec}s)</div>
          <div class="text-xl font-extrabold text-emerald-800 mt-0.5">${m.fastCor}</div>
          <div class="text-[10px] text-emerald-700/80">Exam-ready mastery</div>
        </div>
        <div class="p-3 rounded-xl bg-blue-50 border border-blue-200">
          <div class="text-[10px] font-extrabold text-blue-700 uppercase">🐢 Slow &amp; Correct (&gt;${paceSec}s)</div>
          <div class="text-xl font-extrabold text-blue-800 mt-0.5">${m.slowCor}</div>
          <div class="text-[10px] text-blue-700/80">Speed drill target</div>
        </div>
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200">
          <div class="text-[10px] font-extrabold text-amber-800 uppercase">⚠ Fast &amp; Wrong (&le;${paceSec}s)</div>
          <div class="text-xl font-extrabold text-amber-900 mt-0.5">${m.fastWrg}</div>
          <div class="text-[10px] text-amber-800/80">Impulsive / Silly traps</div>
        </div>
        <div class="p-3 rounded-xl bg-red-50 border border-red-200">
          <div class="text-[10px] font-extrabold text-red-700 uppercase">🔥 Slow &amp; Wrong (&gt;${paceSec}s)</div>
          <div class="text-xl font-extrabold text-red-800 mt-0.5">${m.slowWrg}</div>
          <div class="text-[10px] text-red-700/80">Biggest score booster</div>
        </div>
      </div>
    `;
  }

  // ---------------- ANSWER-CHANGE (MID-TEST FLIP) IMPACT ----------------
  function computeAnswerFlipImpact(attempt) {
    const changes = Array.isArray(attempt.answerChanges) ? attempt.answerChanges : [];
    const qs = attempt.questions || [];
    let wToR = 0, rToW = 0, wToW = 0;
    for (const c of changes) {
      const q = qs[c.qIdx];
      if (!q || c.from === undefined || c.to === undefined || c.from === c.to) continue;
      if (c.from !== q.correct && c.to === q.correct) wToR++;
      else if (c.from === q.correct && c.to !== q.correct) rToW++;
      else wToW++;
    }
    const netMarks = (wToR * 5) - (rToW * 5);
    return { total: changes.length, wToR, rToW, wToW, netMarks };
  }

  // ---------------- REATTEMPT MOVEMENT COMPARISON ----------------
  function computeMovementComparison(currentAttempt, allAttempts) {
    if (!currentAttempt) return null;
    const srcId = currentAttempt.sourceTestId || currentAttempt.testId;
    if (!srcId) return null;

    const prior = (allAttempts || [])
      .filter(a => a.id !== currentAttempt.id && (a.sourceTestId || a.testId) === srcId && String(a.completedAt || '') < String(currentAttempt.completedAt || ''))
      .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')))[0];
    if (!prior) return null;

    const curQs = currentAttempt.questions || [];
    const curKeys = currentAttempt.questionKeys || [];
    const priorQs = prior.questions || [];
    const priorKeys = prior.questionKeys || [];
    const priorStatus = new Map();

    priorQs.forEach((pq, i) => {
      const key = priorKeys[i] || (pq._meta && pq._meta.qKey) || String(pq.text || pq.q || '').trim().slice(0, 80);
      const ans = prior.ans ? prior.ans[i] : undefined;
      const st = ans === undefined ? 'skipped' : (ans === pq.correct ? 'right' : 'wrong');
      priorStatus.set(key, st);
    });

    let fixed = 0, regressed = 0, skipToRight = 0, skipToWrong = 0, stayedWrong = 0, stayedRight = 0;
    curQs.forEach((cq, i) => {
      const key = curKeys[i] || (cq._meta && cq._meta.qKey) || String(cq.text || cq.q || '').trim().slice(0, 80);
      if (!priorStatus.has(key)) return;
      const pSt = priorStatus.get(key);
      const ans = currentAttempt.ans ? currentAttempt.ans[i] : undefined;
      const cSt = ans === undefined ? 'skipped' : (ans === cq.correct ? 'right' : 'wrong');
      if (pSt === 'wrong' && cSt === 'right') fixed++;
      else if (pSt === 'right' && cSt === 'wrong') regressed++;
      else if (pSt === 'skipped' && cSt === 'right') skipToRight++;
      else if (pSt === 'skipped' && cSt === 'wrong') skipToWrong++;
      else if (pSt === 'wrong' && cSt === 'wrong') stayedWrong++;
      else if (pSt === 'right' && cSt === 'right') stayedRight++;
    });

    return {
      priorName: prior.attemptName || new Date(prior.completedAt).toLocaleDateString(),
      scoreDelta: (currentAttempt.score || 0) - (prior.score || 0),
      fixed,
      regressed,
      skipToRight,
      skipToWrong,
      stayedWrong,
      stayedRight
    };
  }

  // ---------------- ERROR REASON AGGREGATION ----------------
  function aggregateErrorReasons(attempts) {
    const counts = {};
    ERROR_REASONS.forEach(r => counts[r.id] = 0);
    let total = 0;
    for (const att of (attempts || [])) {
      const map = att.errorReasons || {};
      for (const k of Object.keys(map)) {
        const rid = map[k];
        if (counts[rid] !== undefined) {
          counts[rid]++;
          total++;
        }
      }
    }
    return { counts, total };
  }

  // ---------------- TEST & CHAPTER MASTERY ----------------
  function computeTestMastery(test, allAttempts) {
    const qs = (test && Array.isArray(test.questions)) ? test.questions : [];
    const total = qs.length;
    if (total === 0) return { total: 0, correct: 0, wrong: 0, unattempted: 0, acc: null, pctDone: 0 };

    const keyToIdx = new Map();
    qs.forEach((q, i) => {
      if (!q) return;
      const k = (q._meta && q._meta.qKey) || (window.AppDB ? AppDB.makeQuestionKey(test.id, i, q.text || q.q || '') : `${test.id}_${i}`);
      keyToIdx.set(k, i);
    });

    const testAtts = (allAttempts || [])
      .filter(a => a && (a.sourceTestId || a.testId) === test.id)
      .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));

    const latest = new Map();
    for (const att of testAtts) {
      const aQs = Array.isArray(att.questions) ? att.questions : [];
      const aKeys = Array.isArray(att.questionKeys) ? att.questionKeys : [];
      for (let i = 0; i < aQs.length; i++) {
        const aq = aQs[i];
        if (!aq) continue;
        let origIdx = -1;
        const ak = aKeys[i] || (aq._meta && aq._meta.qKey);
        if (ak && keyToIdx.has(ak)) origIdx = keyToIdx.get(ak);
        else if (aQs.length === total && qs[i] && (aq.text || aq.q) === (qs[i].text || qs[i].q)) origIdx = i;
        if (origIdx < 0 || !qs[origIdx] || latest.has(origIdx)) continue;
        const ans = att.ans ? att.ans[i] : undefined;
        if (ans === undefined) continue;
        latest.set(origIdx, ans === qs[origIdx].correct ? 'correct' : 'wrong');
      }
    }

    let correct = 0, wrong = 0;
    latest.forEach(st => { if (st === 'correct') correct++; else wrong++; });
    const unattempted = Math.max(0, total - correct - wrong);
    const attempted = correct + wrong;
    const acc = attempted > 0 ? Math.round((correct / attempted) * 100) : null;
    const pctDone = Math.round((attempted / total) * 100);
    return { total, correct, wrong, unattempted, acc, pctDone };
  }

  function computeChapterMastery(chapterTests, allAttempts) {
    let total = 0, correct = 0, wrong = 0;
    for (const t of (chapterTests || [])) {
      const m = computeTestMastery(t, allAttempts);
      total += m.total;
      correct += m.correct;
      wrong += m.wrong;
    }
    const unattempted = Math.max(0, total - correct - wrong);
    const attempted = correct + wrong;
    const acc = attempted > 0 ? Math.round((correct / attempted) * 100) : null;
    const pctDone = total > 0 ? Math.round((attempted / total) * 100) : 0;
    return { total, correct, wrong, unattempted, acc, pctDone };
  }

  function renderMasteryBarHtml(mastery, compact = false) {
    if (!mastery || mastery.total === 0) return '';
    const cPct = (mastery.correct / mastery.total) * 100;
    const wPct = (mastery.wrong / mastery.total) * 100;
    const h = compact ? 'h-1.5' : 'h-2';
    return `
      <div class="w-full ${h} bg-slate-200 rounded-full overflow-hidden flex" title="${mastery.correct} Correct • ${mastery.wrong} Wrong • ${mastery.unattempted} Unattempted">
        <div class="bg-emerald-500 h-full" style="width:${cPct.toFixed(1)}%"></div>
        <div class="bg-red-500 h-full" style="width:${wPct.toFixed(1)}%"></div>
      </div>
    `;
  }

  // ---------------- DAILY GOAL, STREAK & 84-DAY HEATMAP ----------------
  function toDayKey(dateInput) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function computeStudyActivity(attempts, drafts, srsCards) {
    const dayCounts = {};
    const add = (iso, n) => {
      const k = toDayKey(iso);
      if (!k) return;
      dayCounts[k] = (dayCounts[k] || 0) + Math.max(0, Number(n) || 0);
    };
    for (const a of (attempts || [])) {
      const solved = a.ans ? Object.keys(a.ans).length : ((a.correct || 0) + (a.wrong || 0));
      add(a.completedAt || a.updatedAt, solved);
    }
    for (const d of (drafts || [])) {
      if (d && d.status === 'in_progress' && d.ans) {
        add(d.updatedAt, Object.keys(d.ans).length);
      }
    }
    for (const c of (srsCards || [])) {
      if (c && (c.reps || 0) > 0 && c.updatedAt) add(c.updatedAt, 1);
    }

    const todayKey = toDayKey(new Date());
    const todayCount = dayCounts[todayKey] || 0;

    // Streak calculation (today or yesterday counts to keep streak alive)
    let streak = 0;
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    if (!dayCounts[toDayKey(cursor)]) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (dayCounts[toDayKey(cursor)] > 0) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    // 84-day grid (12 weeks x 7 days)
    const cells = [];
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    for (let i = 83; i >= 0; i--) {
      const dt = new Date(end);
      dt.setDate(end.getDate() - i);
      const k = toDayKey(dt);
      cells.push({ key: k, count: dayCounts[k] || 0, label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) });
    }

    return { todayCount, streak, cells, dayCounts };
  }

  function renderActivityHeatmapHtml(cells, dailyGoal = 60) {
    const colorFor = (cnt) => {
      if (cnt <= 0) return 'bg-slate-200/80 dark:bg-slate-800';
      if (cnt < Math.max(5, dailyGoal * 0.25)) return 'bg-emerald-200';
      if (cnt < Math.max(15, dailyGoal * 0.6)) return 'bg-emerald-400';
      if (cnt < dailyGoal) return 'bg-emerald-500';
      return 'bg-emerald-700';
    };
    return `
      <div class="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1">
        ${cells.map(c => `<div title="${c.label}: ${c.count} Qs" class="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-[3px] ${colorFor(c.count)}"></div>`).join('')}
      </div>
    `;
  }

  function getDaysToNeet(neetDateStr) {
    if (!neetDateStr) return null;
    const target = new Date(`${neetDateStr}T00:00:00`);
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.ceil((target.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  }

  return {
    ERROR_REASONS,
    getErrorReasonMeta,
    renderTrendSvg,
    computeTimeMatrix,
    renderTimeMatrixHtml,
    computeAnswerFlipImpact,
    computeMovementComparison,
    aggregateErrorReasons,
    computeTestMastery,
    computeChapterMastery,
    renderMasteryBarHtml,
    computeStudyActivity,
    renderActivityHeatmapHtml,
    getDaysToNeet
  };
})();
