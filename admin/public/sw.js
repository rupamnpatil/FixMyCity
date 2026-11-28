const CACHE_PREFIX = 'fixmycity-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const SHELL = ['/', '/manifest.webmanifest', '/app-icon.svg', '/app-icon-192.png', '/app-icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      /^\/(api|socket\.io)(\/|$)/.test(url.pathname) || request.headers.has('Authorization')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('/')) || Response.error()));
    return;
  }
  if (SHELL.includes(url.pathname) || /^\/assets\/[^/]+\.(js|css|woff2?|svg|png|webp)$/.test(url.pathname)) {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
      const existing = await cache.match(request);
      if (existing) return existing;
      const response = await fetch(request);
      if (response.ok && !response.headers.get('content-type')?.includes('text/html')) await cache.put(request, response.clone());
      return response;
    }));
  }
});
