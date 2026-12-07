const CACHE = 'duochat-shell-v43';
const SHELL = ['./', './index.html', './privacy.html', './delete-data.html', './style.css?v=4', './peerjs.min.js', './app.js?v=10', './install.js?v=3', './db.js?v=3', './crypto.js', './firebase-config.js?v=2', './firebase-sync.js?v=3', './manifest.webmanifest?v=6', './icon.svg?v=3', './saumyaa-s-192.png', './saumyaa-s-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('duochat-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('message', event => { if (event.data?.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
