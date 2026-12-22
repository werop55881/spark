// Spark service worker: network-first, with an offline cache of the app shell.
const CACHE = 'spark-shell-v1';
const SHELL = [
  '/',
  '/styles.css',
  '/platform.js',
  '/app.js',
  '/settings.js',
  '/providers.js',
  '/chat.js',
  '/board.js',
  '/dialogs.js',
  '/share.js',
  '/tutorial.js',
  '/init.js',
  '/icon-192.png',
  '/manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy));
        return res;
      })
      .catch(() => caches.match(request).then((m) => m || caches.match('/')))
  );
});
