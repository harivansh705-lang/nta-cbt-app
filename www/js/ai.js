// =====================================================================
// MODULE 2: ai.js — 1-Tap Copy for Gemini + Optional Embedded Gemini AI
// =====================================================================
window.AppAI = (() => {
  function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html || '';
    return (tmp.textContent || tmp.innerText || '').trim();
  }

  function buildQuestionPrompt(q, myAns, timeSec, note, mode = 'explain') {
    const opts = (q.options || []).map((o, i) => `(${i + 1}) ${stripHtml(o)}`).join('\n');
    const myStr = (myAns !== undefined && myAns !== null) ? `Option (${myAns + 1})` : 'Skipped / Unattempted';
    const corStr = `Option (${(q.correct || 0) + 1})`;
    const header = mode === 'shortcut'
      ? 'Give me a crisp 1-line NEET AIR 1 reflex shortcut and trick to solve this question in under 30 seconds:'
      : mode === 'similar'
      ? 'Create 2 similar NEET-level practice MCQs (with 4 options, correct answer, and 1-line solution) testing the exact same concept/trap as this question:'
      : 'Analyze why I got this NEET question wrong, identify the exact NCERT/concept trap, and give a 1-line memory hook so I never repeat it:';

    return [
      header,
      '',
      `Question: ${stripHtml(q.text || q.q)}`,
      opts,
      `My Answer: ${myStr} | Correct Answer: ${corStr} | Time Spent: ${timeSec || 0}s`,
      note ? `My In-Test Note: ${note}` : '',
      q.solution ? `Reference Solution: ${stripHtml(q.solution)}` : ''
    ].filter(Boolean).join('\n');
  }

  function copyQuestionForGemini(q, myAns, timeSec, note) {
    const text = buildQuestionPrompt(q, myAns, timeSec, note, 'explain');
    window.copyTextSafe(text, 'Copied question prompt! Paste directly into Gemini.');
  }

  function copyScorecardForGemini(attempt) {
    if (!attempt) return;
    const wrongList = (attempt.questions || []).map((q, i) => {
      const my = attempt.ans ? attempt.ans[i] : undefined;
      if (my !== undefined && my !== q.correct) {
        const note = attempt.notes && attempt.notes[i] ? ` | Note: ${attempt.notes[i]}` : '';
        return `Q${i + 1} (${attempt.timeSpent?.[i] || 0}s): ${stripHtml(q.text).slice(0, 140)}... [My: (${my + 1}), Ans: (${q.correct + 1})${note}]`;
      }
      return null;
    }).filter(Boolean);

    const summary = [
      `Analyze my NEET Mock Test performance and give me a targeted fix plan:`,
      `Test: ${attempt.testTitle} (${attempt.subject})`,
      `Score: ${attempt.score}/${attempt.maxScore} | Correct: ${attempt.correct} | Wrong: ${attempt.wrong} | Skipped: ${attempt.unattempted} | Accuracy: ${attempt.accuracy}%`,
      `Negative Marks Lost: -${attempt.wrong} (Score if wrong guesses skipped: ${attempt.score + attempt.wrong})`,
      '',
      'Wrong Questions:',
      ...(wrongList.length ? wrongList.slice(0, 25) : ['None!'])
    ].join('\n');

    window.copyTextSafe(summary, 'Scorecard analysis prompt copied for Gemini!');
  }

  async function askEmbeddedGemini(q, myAns, timeSec, note, mode = 'explain', outputEl = null) {
    const cfg = AppDB.getSettings();
    if (!cfg.geminiApiKey) {
      copyQuestionForGemini(q, myAns, timeSec, note);
      window.showToast('No API key set — prompt copied for Gemini instead! (Add free key in Sync/Settings to run inside app)', 'info');
      return;
    }

    const prompt = buildQuestionPrompt(q, myAns, timeSec, note, mode);
    if (outputEl) {
      outputEl.classList.remove('hidden');
      outputEl.innerHTML = '<div class="text-xs text-indigo-700 animate-pulse font-semibold">Asking Gemini AI...</div>';
    }

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });
      const json = await resp.json();
      if (!resp.ok || json.error) {
        throw new Error(json.error?.message || 'Gemini API request failed');
      }
      const reply = json.candidates?.[0]?.content?.parts?.[0]?.text || 'No response returned.';
      if (outputEl) {
        outputEl.innerHTML = `<div class="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed text-slate-800">${window.escapeHtml(reply)}</div>`;
        if (window.triggerMathRender) setTimeout(window.triggerMathRender, 30);
      }
    } catch (err) {
      if (outputEl) {
        outputEl.innerHTML = `<div class="text-xs text-red-700 font-semibold">AI Error: ${window.escapeHtml(err.message)}</div>`;
      }
      window.showToast('Gemini AI Error: ' + err.message, 'error');
    }
  }

  return {
    copyQuestionForGemini,
    copyScorecardForGemini,
    askEmbeddedGemini
  };
})();
