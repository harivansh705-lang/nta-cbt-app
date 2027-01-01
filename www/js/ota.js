// =====================================================================
// MODULE: ota.js — Offline-Safe Manual OTA Updater (Android Capacitor)
// =====================================================================
window.AppOTA = (() => {
  const OTA_MANIFEST_URL = 'https://harivansh705-lang.github.io/nta-cbt-app/ota/version.json';
  const OTA_VERSION_KEY = 'NTA_CBT_OTA_VERSION';
  const FETCH_TIMEOUT_MS = 6000;

  let notifyCalled = false;
  let checkInFlight = false;
  let pendingBundle = null;
  let pendingVersion = null;
  let deferredBannerTimer = null;

  function getCapacitorUpdater() {
    try {
      const cap = window.Capacitor;
      if (!cap) return null;
      const isNative = typeof cap.isNativePlatform === 'function'
        ? cap.isNativePlatform()
        : (typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web');
      if (!isNative) return null;
      return cap.Plugins && cap.Plugins.CapacitorUpdater ? cap.Plugins.CapacitorUpdater : null;
    } catch (e) {
      return null;
    }
  }

  function isTimestampVersion(v) {
    return /^\d{8}\.\d{6}$/.test(String(v || '').trim());
  }

  function isNewerVersion(remoteVer, currentVer) {
    const remote = String(remoteVer || '').trim();
    const current = String(currentVer || '').trim();
    if (!remote) return false;
    if (remote === current) return false;
    if (isTimestampVersion(remote) && isTimestampVersion(current)) {
      return remote > current;
    }
    if (!current || current === 'builtin') return true;
    return isTimestampVersion(remote);
  }

  function isBusyInExam() {
    try {
      if (window.AppExam && typeof window.AppExam.isExamActive === 'function' && window.AppExam.isExamActive()) {
        return true;
      }
      const srsModal = document.getElementById('srs-drill-modal');
      if (srsModal && !srsModal.classList.contains('hidden')) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function notifyReady() {
    if (notifyCalled) return;
    try {
      const updater = getCapacitorUpdater();
      if (!updater || typeof updater.notifyAppReady !== 'function') return;
      notifyCalled = true;
      Promise.resolve(updater.notifyAppReady()).catch(() => {});
    } catch (e) {}
  }

  function removeBanner() {
    const existing = document.getElementById('ota-update-banner');
    if (existing) existing.remove();
  }

  function showUpdateBanner() {
    try {
      if (!pendingBundle || !document.body) return;
      if (isBusyInExam()) {
        scheduleDeferredBanner();
        return;
      }
      if (deferredBannerTimer) {
        clearInterval(deferredBannerTimer);
        deferredBannerTimer = null;
      }
      removeBanner();

      const banner = document.createElement('div');
      banner.id = 'ota-update-banner';
      banner.className = 'fixed top-3 left-1/2 -translate-x-1/2 z-[150] flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-700 text-white border border-emerald-400 shadow-2xl text-xs font-bold max-w-[92vw]';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'flex items-center gap-1.5 text-left hover:underline';
      applyBtn.innerText = `Update ready — Tap to reload (${pendingVersion})`;
      applyBtn.onclick = () => applyPendingUpdate();

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Dismiss update notice');
      closeBtn.className = 'ml-1 px-1.5 py-0.5 rounded-full hover:bg-emerald-800 text-sm leading-none';
      closeBtn.innerHTML = '&times;';
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        removeBanner();
      };

      banner.appendChild(applyBtn);
      banner.appendChild(closeBtn);
      document.body.appendChild(banner);
    } catch (e) {}
  }

  function scheduleDeferredBanner() {
    if (deferredBannerTimer) return;
    deferredBannerTimer = setInterval(() => {
      if (!pendingBundle) {
        clearInterval(deferredBannerTimer);
        deferredBannerTimer = null;
        return;
      }
      if (!isBusyInExam()) {
        clearInterval(deferredBannerTimer);
        deferredBannerTimer = null;
        showUpdateBanner();
      }
    }, 15000);
  }

  async function applyPendingUpdate() {
    try {
      const updater = getCapacitorUpdater();
      if (!updater || !pendingBundle) return;
      if (isBusyInExam()) {
        if (window.showToast) {
          window.showToast('Update ready — it will apply once your exam finishes.', 'info');
        }
        return;
      }
      if (pendingVersion) {
        try { localStorage.setItem(OTA_VERSION_KEY, pendingVersion); } catch (e) {}
      }
      removeBanner();
      await updater.set({ id: pendingBundle.id });
    } catch (e) {}
  }

  async function fetchManifestWithTimeout() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const resp = await fetch(`${OTA_MANIFEST_URL}?t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller ? controller.signal : undefined
      });
      if (!resp.ok) return null;
      return await resp.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function checkForUpdate() {
    if (checkInFlight) return;
    try {
      const updater = getCapacitorUpdater();
      if (!updater) return;

      // Always ensure the active bundle is marked ready before checking updates.
      notifyReady();

      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      checkInFlight = true;
      const manifest = await fetchManifestWithTimeout();
      if (!manifest || typeof manifest.version !== 'string' || typeof manifest.url !== 'string') return;
      const remoteVersion = manifest.version.trim();
      const remoteUrl = manifest.url.trim();
      if (!remoteVersion || !remoteUrl.startsWith('https://')) return;

      let currentVersion = 'builtin';
      try {
        const cur = await updater.current();
        if (cur && cur.bundle && cur.bundle.version) {
          currentVersion = String(cur.bundle.version);
        }
      } catch (e) {}

      if (!isNewerVersion(remoteVersion, currentVersion)) return;

      const bundle = await updater.download({
        url: remoteUrl,
        version: remoteVersion
      });
      if (!bundle || !bundle.id) return;

      pendingBundle = bundle;
      pendingVersion = remoteVersion;

      // Queue for next cold launch/background without interrupting the current session.
      try {
        if (typeof updater.next === 'function') {
          await updater.next({ id: bundle.id });
        }
      } catch (e) {}

      showUpdateBanner();
    } catch (e) {
      // Silent offline/network fallback — never disrupt app startup.
    } finally {
      checkInFlight = false;
    }
  }

  // Immediately clear any stale Service Worker cache inside native Capacitor APK
  // so old cached JS/CSS can never mismatch a newly loaded OTA bundle.
  try {
    if (getCapacitorUpdater() || (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform())) {
      if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
        navigator.serviceWorker.getRegistrations()
          .then(regs => Promise.all(regs.map(r => r.unregister())))
          .catch(() => {});
      }
      if ('caches' in window && caches.keys) {
        caches.keys()
          .then(ks => Promise.all(ks.filter(k => k.startsWith('nta-cbt-')).map(k => caches.delete(k))))
          .catch(() => {});
      }
    }
  } catch (e) {}

  // Mark working bundle ready immediately on script evaluation so rollbacks never happen.
  notifyReady();

  return {
    notifyReady,
    checkForUpdate,
    applyPendingUpdate,
    OTA_MANIFEST_URL
  };
})();
