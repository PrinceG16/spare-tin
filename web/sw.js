const cacheName = 'spare-tin-1.2.0';
const assets = [
  './', 'index.html', 'app.js', 'ui.js', 'state.js', 'engine.js', 'catalogue.js', 'plan.js',
  'stock.js', 'shopping.js', 'food-guide.js', 'print.js', 'styles.css', 'manifest.webmanifest', 'icon.png',
  'icon-large.png', 'fonts/atkinson-next.woff2', 'fonts/material-symbols.woff2',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('spare-tin-') && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (event.request.mode === 'navigate') return (await cache.match('./')) ?? fetch(event.request);
    return (await cache.match(event.request)) ?? fetch(event.request);
  })());
});
