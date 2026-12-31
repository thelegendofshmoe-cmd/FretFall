// FretFall offline helper.
// Online: gets the newest version first and keeps a copy. Offline or on a very slow connection: uses the copy.
// Songs are kept in the browser's own storage, not here, so updates never touch them.
// It only clears FretFall's own old copies: Tab Buddy and Keyfall keep theirs at this same address.
const CACHE = 'fretfall-v1';
const FILES = [
  './', 'index.html', 'home.css', 'home.js', 'manifest.webmanifest',
  'shared/theme.css', 'shared/app.js', 'shared/library.js', 'shared/mic.js', 'shared/old-songs.js',
  'guitar/index.html', 'guitar/guitar.css', 'guitar/app.js', 'guitar/tabcore.js', 'guitar/songs.js',
  'piano/index.html', 'piano/piano.css', 'piano/core.js', 'piano/app.js',
  'piano/game.html', 'piano/game.css', 'piano/game-core.js', 'piano/game.js',
  'shared/side.css', 'ear/index.html', 'ear/ear.css', 'ear/core.js', 'ear/app.js', 'drums/index.html', 'drums/core.js', 'drums/app.js', 'mbira/index.html', 'mbira/core.js', 'mbira/app.js', 'shared/sound.js',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/sonivox/sonivox.sf3', 'vendor/archivo/archivo.woff2',
  'icons/favicon.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];
// These never change without a new CACHE name, so the copy is used straight away.
const FIXED = /\/vendor\//;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('fretfall-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (FIXED.test(url.pathname)) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
    }
    try {
      const res = await Promise.race([
        fetch(req, FIXED.test(url.pathname) ? {} : { cache: 'no-cache' }),
        new Promise((_, no) => setTimeout(() => no(new Error('slow')), FIXED.test(url.pathname) ? 60000 : 4000))
      ]);
      if (res.ok && res.status === 200) e.waitUntil(cache.put(req, res.clone()));
      return res;
    } catch (err) {
      const page = url.pathname.endsWith('/') ? url.pathname + 'index.html' : null;
      const hit = await cache.match(req, { ignoreSearch: true }) || (page && await cache.match(page)) || (req.mode === 'navigate' && await cache.match('index.html'));
      if (hit) return hit;
      return fetch(req); // slow, and never saved: keep waiting for the network
    }
  })());
});
