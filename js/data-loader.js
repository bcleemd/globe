const CACHE_PREFIX = 'pj-globe-';
const FALLBACK_CACHE_VERSION = '2026-05-05-drag-settle-v23';

const DATA_FILES = [
  {
    key: 'countries',
    url: 'data/countries.geojson',
    size: 14_643_643,
    downloadLabel: 'Downloading world map data (14 MB)…',
    cacheLabel: 'Loading map data from local cache…',
  },
  {
    key: 'usStates',
    url: 'data/us-states.geojson',
    size: 89_263,
    downloadLabel: 'Downloading US state borders…',
    cacheLabel: 'Loading US state borders from local cache…',
  },
  {
    key: 'worldCities',
    url: 'data/world-cities.json',
    size: 22_831,
    downloadLabel: 'Downloading city data…',
    cacheLabel: 'Loading city data from local cache…',
  },
  {
    key: 'usData',
    url: 'data/us-states-data.json',
    size: 14_943,
    downloadLabel: 'Downloading US city data…',
    cacheLabel: 'Loading US city data from local cache…',
  },
];

const TOTAL_BYTES = DATA_FILES.reduce((sum, file) => sum + file.size, 0);
let cacheNamePromise = null;

/**
 * Load all map data files with streaming progress.
 *
 * @param {(label: string) => void} onStep    - called at each loading stage
 * @param {(pct: number)   => void} onProgress - called with cumulative % (0–100)
 */
export async function loadAll(onStep, onProgress) {
  let bytesReceived = 0;
  const tick = (n) => {
    bytesReceived += n;
    onProgress?.(Math.min((bytesReceived / TOTAL_BYTES) * 100, 100));
  };

  const loaded = {};
  let usedNetwork = false;

  for (const file of DATA_FILES) {
    const result = await loadDataFile(file, tick, onStep);
    loaded[file.key] = result.data;
    usedNetwork = usedNetwork || !result.fromCache;
  }

  if (usedNetwork && hasCacheStorage()) {
    onStep?.('Saving map data for faster next launch…');
  }

  onProgress?.(100);

  const filteredWorldCities = (loaded.worldCities || [])
    .filter(c => c.country !== 'United States');
  return {
    countries: loaded.countries,
    usStates: loaded.usStates,
    worldCities: filteredWorldCities,
    usData: loaded.usData || [],
  };
}

async function loadDataFile(file, onBytes, onStep) {
  const cached = await readCachedResponse(file.url);
  if (cached) {
    onStep?.(navigator.onLine === false ? 'Offline mode: using saved map data…' : file.cacheLabel);
    const data = await parseCachedJSON(cached, file, onBytes);
    return { data, fromCache: true };
  }

  onStep?.(file.downloadLabel);
  const data = await fetchJSON(file, onBytes);
  return { data, fromCache: false };
}

async function fetchJSON(file, onBytes) {
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`HTTP ${response.status} — ${file.url}`);

  const cachePromise = writeCachedResponse(file.url, response.clone());
  const data = await parseJSONResponse(response, file, onBytes);
  await cachePromise;

  return data;
}

async function parseCachedJSON(response, file, onBytes) {
  const text = await response.text();
  onBytes(file.size);
  return JSON.parse(text);
}

async function parseJSONResponse(response, file, onBytes) {
  if (!response.body || !response.body.getReader) {
    const text = await response.text();
    onBytes(file.size);
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onBytes(value.length);
  }

  const buffer = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }

  return JSON.parse(new TextDecoder().decode(buffer));
}

async function readCachedResponse(url) {
  if (!hasCacheStorage()) return null;

  try {
    const cache = await caches.open(await getCacheName());
    return await cache.match(url);
  } catch (err) {
    console.warn(`Cache read failed for ${url}:`, err);
    return null;
  }
}

async function writeCachedResponse(url, response) {
  if (!hasCacheStorage() || !response.ok || response.type !== 'basic') return;

  try {
    const cache = await caches.open(await getCacheName());
    await cache.put(url, response);
  } catch (err) {
    console.warn(`Cache write failed for ${url}:`, err);
  }
}

async function getCacheName() {
  if (!cacheNamePromise) {
    cacheNamePromise = fetch('cache-manifest.json', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(manifest => `${CACHE_PREFIX}${manifest.version || FALLBACK_CACHE_VERSION}`)
      .catch(() => `${CACHE_PREFIX}${FALLBACK_CACHE_VERSION}`);
  }

  return cacheNamePromise;
}

function hasCacheStorage() {
  return 'caches' in window && window.isSecureContext;
}
