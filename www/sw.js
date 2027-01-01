const CACHE_NAME = 'nta-cbt-air1-v4';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/tailwind.min.css',
  './js/db.js',
  './js/sync.js',
  './js/srs.js',
  './js/ai.js',
  './js/exam.js',
  './js/ota.js',
  './js/app.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = e.request.url;
  if (u.includes('/api/') || u.includes('/ota/') || u.includes('script.google.com') || u.includes('generativelanguage.googleapis.com')) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).catch(() => r)));
});
