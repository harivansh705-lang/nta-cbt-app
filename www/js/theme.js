// =====================================================================
// MODULE: theme.js — Dark/Light Theme, Zen Mode & Live Sync Status Pill
// =====================================================================
window.AppTheme = (() => {
  const THEME_KEY = 'NTA_CBT_THEME';
  const ZEN_KEY = 'NTA_CBT_ZEN_MODE';

  function getTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.AppDB) {
        const cfg = AppDB.getSettings();
        if (cfg.theme === 'dark' || cfg.theme === 'light') return cfg.theme;
      }
    } catch (e) {}
    return 'light';
  }

  function applyTheme(theme = getTheme(), keepLightExam = null) {
    const isDark = theme === 'dark';
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);

    let keepLight = keepLightExam;
    if (keepLight === null) {
      try {
        keepLight = window.AppDB ? AppDB.getSettings().keepLightExam !== false : true;
      } catch (e) {
        keepLight = true;
      }
    }
    root.classList.toggle('keep-light-exam', !!keepLight);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0b1120' : '#0f172a');

    const icon = isDark ? '☀' : '🌙';
    const label = isDark ? 'Light' : 'Dark';
    ['top-theme-btn', 'mob-theme-btn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.innerText = icon;
        el.title = `Switch to ${label} Mode`;
      }
    });
    const setSel = document.getElementById('set-theme-select');
    if (setSel && setSel.value !== theme) setSel.value = theme;
  }

  function setTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    if (window.AppDB && AppDB.saveSettings) AppDB.saveSettings({ theme: next });
    applyTheme(next);
  }

  function toggleTheme() {
    setTheme(getTheme() === 'dark' ? 'light' : 'dark');
  }

  function setKeepLightExam(val) {
    if (window.AppDB && AppDB.saveSettings) AppDB.saveSettings({ keepLightExam: !!val });
    applyTheme(getTheme(), !!val);
  }

  function isZenMode() {
    try { return localStorage.getItem(ZEN_KEY) === '1'; } catch (e) { return false; }
  }

  function applyZenMode(active = isZenMode()) {
    document.body.classList.toggle('zen-mode', !!active);
    ['btn-zen-toggle', 'btn-zen-toggle-desk'].forEach(id => {
      const b = document.getElementById(id);
      if (!b) return;
      b.classList.toggle('bg-indigo-600', !!active);
      b.classList.toggle('text-white', !!active);
      b.innerText = active ? '🧘 Zen ON' : '🧘 Zen';
    });
  }

  function toggleZenMode() {
    const next = !isZenMode();
    try { localStorage.setItem(ZEN_KEY, next ? '1' : '0'); } catch (e) {}
    applyZenMode(next);
    if (window.showToast) {
      window.showToast(next ? 'Zen Mode ON (timers hidden — Pause & Save stay visible).' : 'Zen Mode OFF (timers visible).', 'info');
    }
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return 'just now';
    const mins = Math.round(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.round(hrs / 24);
    return `${days}d ago`;
  }

  function updateSyncIndicator() {
    const cfg = window.AppDB ? AppDB.getSettings() : {};
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const isElectron = !!(window.desktopBridge && window.desktopBridge.isElectron);
    const configured = !!(cfg.driveUrl || cfg.lanHostUrl || isElectron);
    const lastSync = cfg.lastSyncedAt || '';
    const lastEdit = cfg.lastLocalEditAt || '';
    const hasUnsynced = !!(configured && lastEdit && (!lastSync || lastEdit > lastSync));

    let dotCls = 'bg-slate-400';
    let text = 'Local';
    if (!online) {
      dotCls = 'bg-amber-400';
      text = 'Offline';
    } else if (!configured) {
      dotCls = 'bg-slate-400';
      text = 'Setup Sync';
    } else if (hasUnsynced) {
      dotCls = 'bg-amber-400';
      text = 'Unsynced';
    } else if (lastSync) {
      dotCls = 'bg-emerald-400';
      text = `Synced ${formatRelativeTime(lastSync)}`;
    } else {
      dotCls = 'bg-emerald-400';
      text = isElectron ? 'Wi-Fi Ready' : 'Ready';
    }

    const pillDot = document.getElementById('top-sync-dot');
    const pillTxt = document.getElementById('top-sync-text');
    const sideDot = document.getElementById('sync-status-dot');
    if (pillDot) pillDot.className = `w-2 h-2 rounded-full flex-none ${dotCls}`;
    if (pillTxt) pillTxt.innerText = text;
    if (sideDot) sideDot.className = `w-2 h-2 rounded-full flex-none ${dotCls}`;
  }

  function init() {
    applyTheme();
    applyZenMode();
    updateSyncIndicator();
    window.addEventListener('online', updateSyncIndicator);
    window.addEventListener('offline', updateSyncIndicator);
    setInterval(updateSyncIndicator, 60000);
  }

  return {
    init,
    getTheme,
    applyTheme,
    setTheme,
    toggleTheme,
    setKeepLightExam,
    isZenMode,
    applyZenMode,
    toggleZenMode,
    updateSyncIndicator
  };
})();
