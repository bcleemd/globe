const CACHE_PREFIX = 'pj-globe-';
const FALLBACK_CACHE_VERSION = '2026-05-06-mobile-city-markers-v34';
const CACHE_READ_TIMEOUT_MS = 700;

const DATA_FILES = {
  countriesLow: {
    key: 'countries',
    url: 'data/countries-low.geojson',
    size: 1_454_208,
    downloadLabel: 'Downloading fast world map data (1.4 MB)…',
    cacheLabel: 'Loading fast world map data from local cache…',
  },
  countriesHigh: {
    key: 'countries',
    url: 'data/countries.geojson',
    size: 14_643_643,
    downloadLabel: 'Downloading detailed world map data (14 MB)…',
    cacheLabel: 'Loading detailed world map data from local cache…',
  },
  usStates: {
    key: 'usStates',
    url: 'data/us-states.geojson',
    size: 89_263,
    downloadLabel: 'Downloading US state borders…',
    cacheLabel: 'Loading US state borders from local cache…',
  },
  worldCities: {
    key: 'worldCities',
    url: 'data/world-cities.json',
    size: 22_831,
    downloadLabel: 'Downloading city data…',
    cacheLabel: 'Loading city data from local cache…',
  },
  usData: {
    key: 'usData',
    url: 'data/us-states-data.json',
    size: 14_943,
    downloadLabel: 'Downloading US city data…',
    cacheLabel: 'Loading US city data from local cache…',
  },
};

const INITIAL_DATA_FILES = [
  DATA_FILES.countriesLow,
  DATA_FILES.usStates,
  DATA_FILES.worldCities,
  DATA_FILES.usData,
];

const INITIAL_TOTAL_BYTES = INITIAL_DATA_FILES.reduce((sum, file) => sum + file.size, 0);
let cacheNamePromise = null;

/**
 * Load the critical data needed for the first interactive globe.
 *
 * The initial country layer intentionally uses countries-low.geojson so the
 * first browser visit does not block on the 14 MB detailed world GeoJSON.
 *
 * @param {(label: string) => void} onStep    - called at each loading stage
 * @param {(pct: number)   => void} onProgress - called with cumulative % (0–100)
 */
export async function loadAll(onStep, onProgress) {
  const loaded = await loadFiles(INITIAL_DATA_FILES, INITIAL_TOTAL_BYTES, onStep, onProgress);
  const filteredWorldCities = (loaded.worldCities || [])
    .filter(c => c.country !== 'United States');

  return {
    countries: loaded.countries,
    countriesDetailLevel: 'low',
    usStates: loaded.usStates,
    worldCities: filteredWorldCities,
    usData: loaded.usData || [],
  };
}

export async function loadDetailedCountries(onStep, onProgress) {
  let bytesReceived = 0;
  const result = await loadDataFile(
    DATA_FILES.countriesHigh,
    n => {
      bytesReceived += n;
      onProgress?.(Math.min((bytesReceived / DATA_FILES.countriesHigh.size) * 100, 100));
    },
    onStep
  );

  onProgress?.(100);
  return {
    countries: result.data,
    fromCache: result.fromCache,
  };
}

async function loadFiles(files, totalBytes, onStep, onProgress) {
  let bytesReceived = 0;
  const loaded = {};
  const tick = (n) => {
    bytesReceived += n;
    onProgress?.(Math.min((bytesReceived / totalBytes) * 100, 100));
  };

  const results = await Promise.all(files.map(file => loadDataFile(file, tick, onStep)));
  let usedNetwork = false;

  results.forEach((result, index) => {
    loaded[files[index].key] = result.data;
    usedNetwork = usedNetwork || !result.fromCache;
  });

  if (usedNetwork && hasCacheStorage()) {
    onStep?.('Saving map data for faster next launch…');
  }

  onProgress?.(100);
  return loaded;
}

async function loadDataFile(file, onBytes, onStep) {
  const cached = await readCachedResponseWithTimeout(file.url);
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

  writeCachedResponse(file.url, response.clone());
  const data = await parseJSONResponse(response, file, onBytes);

  return data;
}

async function readCachedResponseWithTimeout(url) {
  if (!hasCacheStorage()) return null;

  let timedOut = false;
  const timeout = new Promise(resolve => {
    window.setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, CACHE_READ_TIMEOUT_MS);
  });

  const response = await Promise.race([readCachedResponse(url), timeout]);
  if (timedOut) {
    console.info(`Cache read timed out for ${url}; loading from network.`);
  }

  return response;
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
