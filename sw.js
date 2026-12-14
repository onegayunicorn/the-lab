const CACHE_NAME = 'nova-spire-shell-v12';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './state-transition.css',
  './oscillator.css',
  './sim-brain.css',
  './sim-workbench.css',
  './nova-spire.css',
  './settings.css',
  './main.js',
  './ledger.js',
  './ledger-ui.js',
  './settings.js',
  './state-transition.js',
  './oscillator.js',
  './sim-brain.js',
  './sim-workbench.js',
  './nova-spire.js',
  './github-publisher.js',
  './github-publisher.css',
  './locales/en.json',
  './_miniapp/i18n/manifest.json',
  './_miniapp/i18n/en.json',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(APP_SHELL.map(path => cache.add(path))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => event.request.mode === 'navigate' ? caches.match('./index.html') : new Response('', { status: 503, statusText: 'Offline' })))
  );
});
