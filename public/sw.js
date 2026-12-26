const CACHE_NAME = 'acmepaint-painter-rewards-v4';
const APP_SHELL = [
  '/index.html',
  '/manifest.webmanifest',
  '/branding/acme-logo.jpeg',
  '/icons/favicon-32.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/splash/apple-splash-750x1334.png',
  '/icons/splash/apple-splash-1170x2532.png',
  '/icons/splash/apple-splash-1179x2556.png',
  '/icons/splash/apple-splash-1290x2796.png',
  '/icons/splash/apple-splash-2048x2732.png',
];

async function getRewardAppAssets() {
  const response = await fetch('/vite-manifest.json');
  if (!response.ok) throw new Error('Could not load the production asset manifest for offline caching.');
  const manifest = await response.json();
  const assets = new Set(APP_SHELL);
  const visited = new Set();

  function collect(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const entry = manifest[key];
    if (!entry) return;
    assets.add(`/${entry.file}`);
    for (const asset of [...(entry.css || []), ...(entry.assets || [])]) assets.add(`/${asset}`);
    for (const imported of entry.imports || []) collect(imported);
  }

  collect('index.html');
  const rewardEntry = Object.keys(manifest).find((key) => key.endsWith('/pages/painter/RewardRedeemPage.tsx'));
  if (!rewardEntry) throw new Error('The reward page entry is missing from the production asset manifest.');
  collect(rewardEntry);
  return [...assets];
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    getRewardAppAssets()
      .then((assets) => caches.open(CACHE_NAME).then((cache) => cache.addAll(assets)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('acmepaint-painter-rewards-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!response.ok) return response;
          return caches.open(CACHE_NAME)
            .then((cache) => cache.put(new URL('/index.html', self.location.origin), response.clone()))
            .then(() => response);
        })
        .catch(async () => (await caches.match(new URL('/index.html', self.location.origin))) || caches.match(new URL('/', self.location.origin)))
    );
    return;
  }

  if (!/\.(?:m?js|css|png|jpe?g|svg|webp|woff2?|ttf|webmanifest)$/i.test(url.pathname)) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response.ok || response.type !== 'basic') return response;
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(request, response.clone()))
          .then(() => response);
      });
    })
  );
});
