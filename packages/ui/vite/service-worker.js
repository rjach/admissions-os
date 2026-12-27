/* Admissions OS service worker. The build replaces __VERSION__ with a hash of its file names.
 *
 * It keeps only the app itself: the page shell, the hashed files under /assets/, the icons
 * and the boot script. It never stores an answer from /api/ or from another origin, so no
 * student's data is ever kept on the device by it (.claude/rules/personal-data.md).
 * Pages always come from the network first, so a release reaches people on their next visit;
 * the stored shell is used only when there is no connection. */

const VERSION = '__VERSION__';
const CACHE_PREFIX = 'aos-app-';
const CACHE = `${CACHE_PREFIX}${VERSION}`;
const SHELL = '/';
const STATIC_FILES = new Set(['/appearance-boot.js', '/favicon.svg', '/manifest.webmanifest']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(SHELL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** A file named by its content never changes, so a stored copy is always right. */
async function storedFirst(request) {
  const stored = await caches.match(request);
  if (stored) return stored;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

/** The network's answer when there is one; the stored copy only when offline. */
async function networkFirst(request, key) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(key, response.clone());
    }
    return response;
  } catch (error) {
    const stored = await caches.match(key);
    if (stored) return stored;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    // Every page is the same index.html, so one stored copy serves them all.
    event.respondWith(networkFirst(request, SHELL));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(storedFirst(request));
    return;
  }
  if (url.pathname.startsWith('/icons/') || STATIC_FILES.has(url.pathname)) {
    event.respondWith(networkFirst(request, request));
  }
});
