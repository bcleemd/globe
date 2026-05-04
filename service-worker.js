const CACHE_PREFIX = 'pj-globe-';
const CACHE_VERSION = '2026-05-04-search-view-v19';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const MANIFEST_URL = new URL('cache-manifest.json', self.registration.scope);

const FALLBACK_PRECACHE_URLS = [
  './',
  'index.html',
  'cache-manifest.json',
  'css/style.css',
  'js/main.js',
  'js/layers.js',
  'js/data-loader.js',
  'js/tooltip.js',
  'js/tts.js',
  'vendor/globe.gl.min.js',
  'assets/earth-blue-marble.jpg',
  'assets/earth-topology.png',
  'assets/night-sky.png',
  'data/countries.geojson',
  'data/us-states.geojson',
  'data/world-cities.json',
  'data/us-states-data.json',
];

self.addEventListener('install', event => {
  event.waitUntil(precacheApp().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names
          .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map(name => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !isSameOrigin(request.url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  const path = scopedPath(request.url);

  if (isCacheFirstPath(path)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (isStaleWhileRevalidatePath(path)) {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});

async function precacheApp() {
  const cache = await caches.open(CACHE_NAME);
  const urls = await loadManifestUrls();
  const requests = urls.map(url => new Request(toScopeUrl(url), { cache: 'reload' }));

  const results = await Promise.allSettled(
    requests.map(async request => {
      const response = await fetch(request);
      if (!isCacheable(response)) {
        throw new Error(`Cannot cache ${request.url}: ${response.status}`);
      }
      await cache.put(request, response);
    })
  );

  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length > 0) {
    console.warn(`Precache completed with ${failures.length} failed resource(s).`);
  }
}

async function loadManifestUrls() {
  try {
    const response = await fetch(MANIFEST_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
    const manifest = await response.json();
    if (manifest.version && manifest.version !== CACHE_VERSION) {
      console.warn(`Cache manifest version ${manifest.version} does not match ${CACHE_VERSION}.`);
    }
    return manifest.precache.map(item => item.url);
  } catch (err) {
    console.warn('Using fallback precache manifest:', err);
    return FALLBACK_PRECACHE_URLS;
  }
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (isCacheable(response)) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    return (await cache.match(request)) ||
      (await cache.match(toScopeUrl('index.html'))) ||
      Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(async response => {
      if (isCacheable(response)) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  event.waitUntil(network);
  if (cached) return cached;

  const response = await network;
  return response || Response.error();
}

function isCacheFirstPath(path) {
  return path.startsWith('vendor/') ||
    path.startsWith('assets/') ||
    path.startsWith('data/');
}

function isStaleWhileRevalidatePath(path) {
  return path.startsWith('css/') ||
    path.startsWith('js/') ||
    path === 'cache-manifest.json';
}

function isSameOrigin(url) {
  return new URL(url).origin === self.location.origin;
}

function scopedPath(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  const requestPath = new URL(url).pathname;
  const path = requestPath.startsWith(scopePath)
    ? requestPath.slice(scopePath.length)
    : requestPath.replace(/^\//, '');
  return path || 'index.html';
}

function toScopeUrl(path) {
  return new URL(path, self.registration.scope).toString();
}

function isCacheable(response) {
  return response && response.ok && response.type === 'basic';
}
