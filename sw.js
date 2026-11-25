/* PocketRPN service worker - app-shell offline support.
   Bump CACHE on every release so returning visitors get the new build. */
const CACHE = 'pocketrpn-v120';
/* Legacy cache-name prefixes from before the PocketRPN rename. activate()
   deletes these explicitly: an installed app only picks up a changed
   short_name when a NEW WebAPK is built, and that can take days - during
   which time it keeps serving its cached copy of the manifest. Clearing the
   old caches forces a fresh network fetch instead. */
const LEGACY_CACHE_PREFIXES = ['rpn-calc-'];
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './keypad.js',
  './md.js',
  './app.js',
  './selftest.js',
  './selftest-vectors.js',
  './selftest-cycle.js',
  './decimal.min.js',
  './docs.js',
  './palice/shim.js',
  './palice/constants.js',
  './palice/messages.js',
  './palice/stack.js',
  './palice/symtab.js',
  './palice/heap.js',
  './palice/vm.js',
  './palice/strings.js',
  './palice/exec.js',
  './palice/parser.js',
  './palice/handlers_stack.js',
  './palice/handlers_math.js',
  './palice/handlers_strings.js',
  './palice/array_utils.js',
  './palice/handlers_arrays.js',
  './palice/register.js',
  './palice/boot.js',
  './palice/host.js',
  './palice/bridge.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) =>
        k !== CACHE || LEGACY_CACHE_PREFIXES.some((p) => k.startsWith(p))
      ).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // never touch cross-origin

  /* Everything same-origin is served network-first with the cache as the
     offline fallback. One policy for all of it, because a mixed one skews:
     the page is an empty shell whose keys app.js builds from keypad.js, so
     fresh HTML over stale cached scripts renders a blank bed. Network-first
     keeps online HTML and scripts on the same deploy; offline both fall
     back to the one cache. The cost is a conditional fetch per subresource
     per load - a dozen small files, landing in the browser's HTTP cache
     anyway (the worker sits in front of it, not instead of it).

     Navigations are stored under './', the key SHELL primes and the fallback
     below asks for; anything else keeps its own URL, or a revalidated
     docs.js would overwrite the cached page with itself. */
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok || req.mode === 'navigate') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r ||
          // Only a page has './'; serving index.html for a missing script
          // would hand back HTML where JS is expected.
          (req.mode === 'navigate' ? caches.match('./') : Response.error())))
  );
});
