// =====================================================================
// MODULE: math.js — 100% Offline KaTeX Renderer (Inline & Display Math)
// =====================================================================
(function() {
  const SKIP_TAGS = new Set([
    'SCRIPT', 'NOSCRIPT', 'STYLE', 'TEXTAREA', 'PRE', 'CODE',
    'INPUT', 'OPTION', 'SELECT', 'KBD', 'BUTTON'
  ]);
  // Note: BUTTON is NOT skipped if it contains math (like SRS option buttons)!
  SKIP_TAGS.delete('BUTTON');

  const MATH_TOKEN_RE = /(\\\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\\])+?(?<!\s)\$)/g;

  function looksLikeCurrencySpan(inner) {
    const s = inner.trim();
    if (!s) return true;
    // Any LaTeX command or math operator means it's definitely math.
    if (/[\\^_{}=+\-*/<>()[\]|]/.test(s)) return false;
    // Guard against currency prose like "$50 and $100" or "$10 for a book"
    if (/^\d[\d,.]*\s+(?:and|or|to|for|per|each|only|off|usd|inr|dollars?|rupees?|more|less|worth|total|left|spent|costs?|paid|price|is|was|are|were|in|on|at|of|the|a|an)\b/i.test(s)) {
      return true;
    }
    // Trailing English conjunction before another price: "$50 and "
    if (/^\d[\d,.]*\s+[A-Za-z]+\s+$/.test(inner)) return true;
    return false;
  }

  function hasMathDelimiter(str) {
    return str && (str.includes('$') || str.includes('\\(') || str.includes('\\['));
  }

  function renderTextNode(node) {
    const text = node.nodeValue;
    if (!hasMathDelimiter(text)) return;

    MATH_TOKEN_RE.lastIndex = 0;
    let match;
    let lastIdx = 0;
    let changed = false;
    const frag = document.createDocumentFragment();

    while ((match = MATH_TOKEN_RE.exec(text)) !== null) {
      const token = match[0];
      const start = match.index;

      if (start > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, start)));
      }

      if (token === '\\$') {
        frag.appendChild(document.createTextNode('$'));
        changed = true;
        lastIdx = start + token.length;
        continue;
      }

      let expr = null;
      let displayMode = false;

      if (token.startsWith('$$') && token.endsWith('$$') && token.length > 4) {
        expr = token.slice(2, -2);
        displayMode = true;
      } else if (token.startsWith('\\[') && token.endsWith('\\]') && token.length > 4) {
        expr = token.slice(2, -2);
        displayMode = true;
      } else if (token.startsWith('\\(') && token.endsWith('\\)') && token.length > 4) {
        expr = token.slice(2, -2);
        displayMode = false;
      } else if (token.startsWith('$') && token.endsWith('$') && token.length > 2) {
        const inner = token.slice(1, -1);
        // Guard against standalone currency signs like "$50 and $100"
        if (looksLikeCurrencySpan(inner)) {
          frag.appendChild(document.createTextNode(token));
          lastIdx = start + token.length;
          continue;
        }
        expr = inner;
        displayMode = false;
      }

      if (expr !== null && window.katex && typeof window.katex.renderToString === 'function') {
        try {
          const rendered = window.katex.renderToString(expr.trim(), {
            displayMode,
            throwOnError: false,
            strict: false,
            trust: false
          });
          const wrapper = document.createElement(displayMode ? 'div' : 'span');
          wrapper.className = displayMode ? 'math-display-wrap' : 'math-inline-wrap';
          wrapper.innerHTML = rendered;
          frag.appendChild(wrapper);
          changed = true;
        } catch (e) {
          frag.appendChild(document.createTextNode(token));
        }
      } else {
        frag.appendChild(document.createTextNode(token));
      }

      lastIdx = start + token.length;
    }

    if (!changed) return;
    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    if (node.parentNode) {
      node.parentNode.replaceChild(frag, node);
    }
  }

  function walkElement(root) {
    if (!root || !window.katex) return;
    const textNodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!hasMathDelimiter(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        let cur = node.parentElement;
        while (cur && cur !== root.parentElement) {
          if (SKIP_TAGS.has(cur.tagName)) return NodeFilter.FILTER_REJECT;
          if (cur.classList && (
            cur.classList.contains('katex') ||
            cur.classList.contains('katex-display') ||
            cur.classList.contains('math-inline-wrap') ||
            cur.classList.contains('math-display-wrap') ||
            cur.classList.contains('no-math')
          )) {
            return NodeFilter.FILTER_REJECT;
          }
          cur = cur.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let n;
    while ((n = walker.nextNode())) {
      textNodes.push(n);
    }
    for (let i = 0; i < textNodes.length; i++) {
      renderTextNode(textNodes[i]);
    }
  }

  window.renderMath = function(target) {
    try {
      if (!window.katex) return;
      let el = target || document.body;
      if (typeof el === 'string') el = document.querySelector(el);
      if (!el) return;
      walkElement(el);
    } catch (e) {}
  };

  window.triggerMathRender = function(target) {
    window.renderMath(target);
  };
})();
