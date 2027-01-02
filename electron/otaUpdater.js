const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const OTA_MANIFEST_URL = 'https://harivansh705-lang.github.io/nta-cbt-app/ota/version.json';
const META_FILENAME = '.ota-version.json';
const MANIFEST_TIMEOUT_MS = 6000;
const DOWNLOAD_TIMEOUT_MS = 30000;
const MAX_ZIP_BYTES = 50 * 1024 * 1024;

function isTimestampVersion(v) {
  return /^\d{8}\.\d{6}$/.test(String(v || '').trim());
}

function isNewerVersion(remoteVer, currentVer) {
  const remote = String(remoteVer || '').trim();
  const current = String(currentVer || '').trim();
  if (!remote || remote === current) return false;
  if (isTimestampVersion(remote) && isTimestampVersion(current)) {
    return remote > current;
  }
  if (!current) return true;
  return isTimestampVersion(remote);
}

function safeRm(targetPath) {
  try {
    if (fs.existsSync(targetPath)) {
      fs.rmSync(targetPath, { recursive: true, force: true });
    }
  } catch (e) {}
}

function readInstalledVersion(otaDir) {
  try {
    const metaPath = path.join(otaDir, META_FILENAME);
    if (!fs.existsSync(metaPath)) return null;
    const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return raw && typeof raw.version === 'string' ? raw.version.trim() : null;
  } catch (e) {
    return null;
  }
}

function getStartPagePath(bundledIndexPath, userDataPath) {
  try {
    const otaDir = path.join(userDataPath, 'ota-web');
    const otaIndex = path.join(otaDir, 'index.html');
    if (fs.existsSync(otaIndex)) {
      const stat = fs.statSync(otaIndex);
      if (stat.isFile() && stat.size > 0) {
        return { filePath: otaIndex, isOta: true };
      }
    }
  } catch (e) {}
  return { filePath: bundledIndexPath, isOta: false };
}

function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { cache: 'no-store', signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

function extractZipSafely(zipPath, destDir) {
  const zip = new AdmZip(zipPath);
  const resolvedDest = path.resolve(destDir) + path.sep;
  const entries = zip.getEntries();
  if (!entries || entries.length === 0) {
    throw new Error('OTA archive is empty.');
  }

  for (const entry of entries) {
    const entryName = String(entry.entryName || '').replace(/\\/g, '/');
    if (!entryName || entryName.startsWith('/') || entryName.includes('..')) {
      throw new Error(`Unsafe zip entry path: ${entryName}`);
    }
    const targetPath = path.resolve(destDir, entryName);
    if (targetPath !== path.resolve(destDir) && !targetPath.startsWith(resolvedDest)) {
      throw new Error(`Zip entry escapes target directory: ${entryName}`);
    }
  }

  safeRm(destDir);
  fs.mkdirSync(destDir, { recursive: true });
  zip.extractAllTo(destDir, true);
}

async function checkAndDownloadOtaUpdate(userDataPath) {
  const otaDir = path.join(userDataPath, 'ota-web');
  const tmpZip = path.join(userDataPath, 'ota-web-download.zip');
  const tmpDir = path.join(userDataPath, 'ota-web-tmp');
  const bakDir = path.join(userDataPath, 'ota-web-bak');

  try {
    const resp = await fetchWithTimeout(`${OTA_MANIFEST_URL}?t=${Date.now()}`, MANIFEST_TIMEOUT_MS);
    if (!resp.ok) return { updated: false, reason: 'manifest_http_error' };
    const manifest = await resp.json();
    if (!manifest || typeof manifest.version !== 'string' || typeof manifest.url !== 'string') {
      return { updated: false, reason: 'invalid_manifest' };
    }

    const remoteVersion = manifest.version.trim();
    const remoteUrl = manifest.url.trim();
    if (!remoteVersion || !remoteUrl.startsWith('https://')) {
      return { updated: false, reason: 'invalid_manifest_values' };
    }

    const installedVersion = readInstalledVersion(otaDir);
    if (!isNewerVersion(remoteVersion, installedVersion)) {
      return { updated: false, reason: 'up_to_date', version: installedVersion };
    }

    const zipUrl = remoteUrl.includes('?') ? remoteUrl : `${remoteUrl}?v=${encodeURIComponent(remoteVersion)}`;
    const zipResp = await fetchWithTimeout(zipUrl, DOWNLOAD_TIMEOUT_MS);
    if (!zipResp.ok) return { updated: false, reason: 'download_http_error' };

    const contentLen = parseInt(zipResp.headers.get('content-length') || '0', 10);
    if (contentLen > MAX_ZIP_BYTES) return { updated: false, reason: 'bundle_too_large' };

    const buf = Buffer.from(await zipResp.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_ZIP_BYTES) {
      return { updated: false, reason: 'invalid_bundle_size' };
    }

    fs.mkdirSync(userDataPath, { recursive: true });
    fs.writeFileSync(tmpZip, buf);

    extractZipSafely(tmpZip, tmpDir);

    const tmpIndex = path.join(tmpDir, 'index.html');
    if (!fs.existsSync(tmpIndex) || fs.statSync(tmpIndex).size === 0) {
      throw new Error('Extracted OTA bundle missing index.html');
    }

    fs.writeFileSync(
      path.join(tmpDir, META_FILENAME),
      JSON.stringify({ version: remoteVersion, updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );

    // Swap extracted staging folder into place atomically with rollback safety.
    safeRm(bakDir);
    const hadExisting = fs.existsSync(otaDir);
    if (hadExisting) {
      fs.renameSync(otaDir, bakDir);
    }
    try {
      fs.renameSync(tmpDir, otaDir);
    } catch (swapErr) {
      if (hadExisting && fs.existsSync(bakDir) && !fs.existsSync(otaDir)) {
        fs.renameSync(bakDir, otaDir);
      }
      throw swapErr;
    }

    safeRm(bakDir);
    safeRm(tmpZip);
    return { updated: true, version: remoteVersion };
  } catch (e) {
    safeRm(tmpZip);
    safeRm(tmpDir);
    try {
      if (fs.existsSync(bakDir) && !fs.existsSync(otaDir)) {
        fs.renameSync(bakDir, otaDir);
      }
    } catch (restoreErr) {}
    return { updated: false, reason: 'offline_or_error' };
  }
}

module.exports = {
  OTA_MANIFEST_URL,
  getStartPagePath,
  checkAndDownloadOtaUpdate
};
