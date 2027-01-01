// =====================================================================
// MODULE 3: srs.js — Anki-Style Custom Spaced Repetition Speed-Builder
// =====================================================================
window.AppSRS = (() => {
  let drillQueue = [];
  let drillIdx = 0;
  let drillTimer = null;
  let drillElapsed = 0;
  let drillAnswered = false;
  let drillSelected = null;

  function makeCardId(testId, qIndex, qText) {
    const hash = Array.from(String(qText || '')).reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0);
    return `srs_${testId || 'custom'}_${qIndex}_${Math.abs(hash)}`;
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

  async function enrollQuestion({ testId, testTitle, subject, folderId, qIndex, question, lastTimeSec = 0, note = '' }) {
    const id = makeCardId(testId, qIndex, question.text || question.q);
    const existing = await AppDB.get('srs', id);
    const now = new Date().toISOString();
    const cfg = AppDB.getSettings();
    const record = existing ? {
      ...existing,
      deletedAt: undefined,
      question,
      note: note || existing.note || '',
      lastTimeSec: lastTimeSec || existing.lastTimeSec || 0,
      dueAt: now,
      updatedAt: now
    } : {
      id,
      testId: testId || 'custom',
      testTitle: testTitle || 'Mock Test',
      subject: subject || 'General',
      folderId: folderId || 'fld_physics',
      qIndex,
      question,
      note: note || '',
      intervalDays: 0,
      ease: parseFloat(cfg.srsEaseMult) || 2.3,
      reps: 0,
      lastTimeSec,
      bestTimeSec: lastTimeSec || null,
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
      const myAns = attempt.ans ? attempt.ans[i] : undefined;
      const t = attempt.timeSpent ? (attempt.timeSpent[i] || 0) : 0;
      const isWrong = myAns !== undefined && myAns !== qs[i].correct;
      const isSlow = cfg.autoEnrollSlowSrs && t > (cfg.paceTargetSec || 60);
      const isManualSrs = attempt.srsFlags && attempt.srsFlags[i];

      if ((cfg.autoEnrollWrongSrs && isWrong) || isSlow || isManualSrs) {
        await enrollQuestion({
          testId: attempt.testId,
          testTitle: attempt.testTitle,
          subject: attempt.subject,
          folderId: attempt.folderId,
          qIndex: i,
          question: qs[i],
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
    return all.filter(c => new Date(c.dueAt || 0).getTime() <= now)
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

  async function refreshSrsDashboard() {
    const all = await AppDB.getAll('srs');
    const due = await getDueCards();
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

    const listEl = document.getElementById('srs-cards-list');
    if (!listEl) return;
    if (all.length === 0) {
      listEl.innerHTML = `<div class="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl bg-white">No questions in your SRS deck yet. Wrong answers are auto-added after tests, or tap <strong>Add to SRS</strong> on any question in Review.</div>`;
      return;
    }

    listEl.innerHTML = all.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt)).map(c => {
      const isDue = new Date(c.dueAt).getTime() <= Date.now();
      const dueLabel = isDue
        ? `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[10px]">DUE NOW</span>`
        : `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold text-[10px]">Due ${new Date(c.dueAt).toLocaleDateString()}</span>`;
      const qPreview = (c.question?.text || '').replace(/<[^>]+>/g, '').slice(0, 120);
      return `
        <div class="p-3.5 border border-slate-200 rounded-2xl bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${dueLabel}
              <span class="text-xs font-bold text-indigo-900">${window.escapeHtml(c.subject || 'General')}</span>
              <span class="text-[11px] text-slate-500">&bull; ${window.escapeHtml(c.testTitle)}</span>
              ${c.bestTimeSec ? `<span class="text-[10px] font-mono bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded">Best: ${c.bestTimeSec}s</span>` : ''}
            </div>
            <div class="text-xs text-slate-800 mt-1 line-clamp-2">${window.escapeHtml(qPreview)}...</div>
          </div>
          <div class="flex gap-1.5 flex-none">
            <button onclick="AppSRS.startSingleCard('${c.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold">Drill</button>
            <button onclick="AppSRS.removeCard('${c.id}')" class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-xs font-semibold">Remove</button>
          </div>
        </div>
      `;
    }).join('');
    if (window.renderMath) window.renderMath(listEl);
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
    if (drillQueue.length === 0) {
      return window.showToast(includeAll ? 'Your SRS deck is empty!' : 'All caught up! No cards due right now.', 'info');
    }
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

    document.getElementById('srs-drill-progress').innerText = `Card ${drillIdx + 1} / ${drillQueue.length}`;
    document.getElementById('srs-drill-meta').innerText = `${card.subject || 'General'} • ${card.testTitle || ''}`;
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
    card.updatedAt = new Date().toISOString();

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
    removeCard,
    startDueDrill,
    startCramDrill,
    startSingleCard,
    closeDrill,
    rateCard,
    askAiCurrentCard
  };
})();
