// Globe global is injected by the local vendor script in index.html
import { loadAll, loadDetailedCountries } from './data-loader.js';
import {
  detectInputEnvironment,
  sanitizePolygonFeatures,
  setPointHitTestingEnabled,
  setupPolygonLayer,
  setupPointLayer,
  highlightSearchPlace,
  setCityMarkersVisible,
} from './layers.js';
import { tts } from './tts.js';

const APP_VERSION = '1.1';

// UI에 버전 표시 주입
const titleEl = document.querySelector('#header h1');
if (titleEl) {
  const versionSpan = document.createElement('span');
  versionSpan.className = 'app-version';
  versionSpan.style.cssText = 'font-size: 0.65rem; color: var(--text-dim); margin-left: 6px; font-weight: normal; vertical-align: bottom;';
  versionSpan.textContent = `v${APP_VERSION}`;
  titleEl.appendChild(versionSpan);
}

const CITY_LAYERS_ENABLED = true;
const CONTROL_DAMPING_FACTOR = 0.08;
const CONTROL_DRAG_END_DAMPING_FACTOR = 0.22;
const CONTROL_DRAG_SETTLE_MAX_MS = 2000;
const DRAG_PIXEL_RATIO = 1;
const DRAG_PIXEL_RATIO_RESTORE_MS = 450;
const USER_INTERACTION_IDLE_MIN_MS = 1500;
const HIGH_QUALITY_TEXTURE_IDLE_TIMEOUT_MS = 20000;
const DETAILED_COUNTRY_IDLE_TIMEOUT_MS = 10000;
const AUTO_DETAILED_COUNTRY_UPGRADE = false;
const GLOBE_RENDERER_MAX_ATTEMPTS = 3;
const GLOBE_RENDERER_RETRY_DELAYS_MS = [0, 250, 1000];
const PERFORMANCE_PIXEL_RATIO = {
  high: 2,
  medium: 1.5,
  low: 1,
};
const TEXTURES = {
  startup: 'assets/earth-blue-marble-low.jpg',
  high: 'assets/earth-blue-marble.jpg',
  bump: 'assets/earth-topology.png',
  background: 'assets/night-sky.png',
};
const CAMERA = {
  animationMs: 1000,
  minSurfaceClearance: 20,
  maxDistance: 700,
  initialView: { lat: 20, lng: 10, altitude: 2.5 },
  searchAltitude: {
    country: 1.65,
    usState: 1.25,
    city: 1.0,
  },
  targets: {
    southKorea: { lat: 36.5, lng: 127.8, altitude: 1.0 },
    usa       : { lat: 39.5, lng: -98.35, altitude: 1.0 },
    europe    : { lat: 50.5, lng: 10.0, altitude: 1.0 },
  },
};

// ── Globe init ────────────────────────────────────────────────────────────────
const container = document.getElementById('globe-container');
const inputEnvironment = detectInputEnvironment();
const performanceProfile = detectPerformanceProfile(inputEnvironment);
const rendererQualityProfile = getRendererQualityProfile(performanceProfile, inputEnvironment);
const cityLayerConfig = getCityLayerConfig(performanceProfile, inputEnvironment);
document.body.classList.toggle('mobile-input', inputEnvironment.mode === 'mobile');
document.body.dataset.performanceProfile = performanceProfile;
document.body.dataset.rendererQualityProfile = rendererQualityProfile;
document.body.dataset.inputMode = inputEnvironment.mode;
const footer = document.getElementById('footer');
if (footer && inputEnvironment.mode === 'mobile') {
  footer.textContent = 'Drag to rotate · Pinch to zoom · Tap to select and hear';
}

showLoader(true, 'Preparing 3D renderer…', 0);

let globe;
try {
  globe = await createGlobeWithRetry(container);
} catch (err) {
  showStartupError(
    err,
    '3D renderer failed to start.',
    'Chrome WebGL is disabled. Open chrome://settings/system, enable "Use graphics acceleration when available", restart Chrome, then reload this page.'
  );
  throw err;
}

globe
  .globeImageUrl(TEXTURES.startup)
  .showAtmosphere(performanceProfile !== 'low')
  .atmosphereColor('#4488ff')
  .atmosphereAltitude(0.14)
  .width(window.innerWidth)
  .height(window.innerHeight)
  .pointOfView(CAMERA.initialView);  // 초기 카메라: 아프리카/유럽

// Expose for debugging / external camera control
window.__globe = globe;
applyRendererPixelRatio(globe, rendererQualityProfile);

// ── Controls ──────────────────────────────────────────────────────────────────
const ctrl = globe.controls();
const globeRadius = typeof globe.getGlobeRadius === 'function' ? globe.getGlobeRadius() : 100;
ctrl.autoRotate    = false;   // 자동 회전 비활성화
ctrl.enableDamping = true;
ctrl.dampingFactor = CONTROL_DAMPING_FACTOR;
ctrl.minDistance   = globeRadius + CAMERA.minSurfaceClearance;
ctrl.maxDistance   = CAMERA.maxDistance;
installDragSettleGuard(ctrl, {
  onDragStart: applyDragPixelRatio,
  onDragEnd: schedulePixelRatioRestore,
});

// ── Responsive ────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  globe.width(window.innerWidth).height(window.innerHeight);
  applyRendererPixelRatio(globe, rendererQualityProfile);
});

let lastUserInteractionAt = performance.now();
['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(eventName => {
  window.addEventListener(eventName, markUserInteraction, { passive: true, capture: true });
});

function markUserInteraction() {
  lastUserInteractionAt = performance.now();
}

async function createGlobeWithRetry(container) {
  let lastError = null;

  for (let attempt = 1; attempt <= GLOBE_RENDERER_MAX_ATTEMPTS; attempt++) {
    const delay = GLOBE_RENDERER_RETRY_DELAYS_MS[attempt - 1] || 0;
    if (delay) {
      updateLoaderStep(`Preparing 3D renderer… retry ${attempt}/${GLOBE_RENDERER_MAX_ATTEMPTS}`);
      await wait(delay);
    } else {
      await nextPaint();
    }

    try {
      container.replaceChildren();
      // eslint-disable-next-line no-undef
      return Globe({ animateIn: false })(container);
    } catch (err) {
      lastError = err;
      console.warn(`[PJ_Globe] 3D renderer attempt ${attempt} failed:`, err);
    }
  }

  throw lastError || new Error('3D renderer failed to start.');
}

function nextPaint() {
  return new Promise(resolve => {
    window.requestAnimationFrame(() => resolve());
  });
}

function wait(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

function detectPerformanceProfile(inputEnvironment) {
  const memory = Number(navigator.deviceMemory || 0);
  const cores = Number(navigator.hardwareConcurrency || 0);
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (connection?.saveData) return 'low';
  if (inputEnvironment.mode === 'mobile') return 'low';
  if ((memory && memory < 4) || (cores && cores <= 4)) return 'medium';
  return 'high';
}

function getRendererQualityProfile(profile, inputEnvironment) {
  return inputEnvironment.mode === 'mobile' ? 'high' : profile;
}

function getCityLayerConfig(profile, inputEnvironment) {
  const fullCityMarkers = profile === 'high' || inputEnvironment.mode === 'mobile';
  return {
    cityDetail: fullCityMarkers ? 'all' : 'capitals',
    htmlMarkers: fullCityMarkers,
    pointResolution: fullCityMarkers ? 12 : 7,
  };
}

function applyRendererPixelRatio(globe, profile, overrideRatio = null) {
  try {
    const renderer = typeof globe.renderer === 'function' ? globe.renderer() : null;
    if (!renderer?.setPixelRatio) return;
    const limit = PERFORMANCE_PIXEL_RATIO[profile] || PERFORMANCE_PIXEL_RATIO.medium;
    const nativeRatio = window.devicePixelRatio || 1;
    const nextRatio = overrideRatio === null
      ? Math.min(nativeRatio, limit)
      : Math.min(nativeRatio, overrideRatio);
    renderer.setPixelRatio(nextRatio);
  } catch {
    // Pixel ratio control is an optional performance optimization.
  }
}

let pixelRatioRestoreTimer = 0;
function applyDragPixelRatio() {
  window.clearTimeout(pixelRatioRestoreTimer);
  applyRendererPixelRatio(globe, performanceProfile, DRAG_PIXEL_RATIO);
}

function schedulePixelRatioRestore() {
  window.clearTimeout(pixelRatioRestoreTimer);
  pixelRatioRestoreTimer = window.setTimeout(() => {
    applyRendererPixelRatio(globe, rendererQualityProfile);
  }, DRAG_PIXEL_RATIO_RESTORE_MS);
}

function installDragSettleGuard(ctrl, hooks = {}) {
  if (!ctrl || typeof ctrl.addEventListener !== 'function') return;

  let settleTimer = 0;
  const restoreNormalDamping = () => {
    ctrl.enableDamping = true;
    ctrl.dampingFactor = CONTROL_DAMPING_FACTOR;
  };

  ctrl.addEventListener('start', () => {
    window.clearTimeout(settleTimer);
    hooks.onDragStart?.();
    restoreNormalDamping();
  });

  ctrl.addEventListener('end', () => {
    window.clearTimeout(settleTimer);
    hooks.onDragEnd?.();
    ctrl.enableDamping = true;
    ctrl.dampingFactor = CONTROL_DRAG_END_DAMPING_FACTOR;

    settleTimer = window.setTimeout(() => {
      ctrl.enableDamping = false;
      if (typeof ctrl.update === 'function') ctrl.update();
      restoreNormalDamping();
    }, CONTROL_DRAG_SETTLE_MAX_MS);
  });
}

function scheduleHighQualityTextureUpgrade() {
  if (!shouldUseHighQualityTextures()) return;

  const run = () => runWhenInteractionIdle(() => {
    globe
      .globeImageUrl(TEXTURES.high)
      .bumpImageUrl(TEXTURES.bump)
      .backgroundImageUrl(TEXTURES.background);
  });

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: HIGH_QUALITY_TEXTURE_IDLE_TIMEOUT_MS });
  } else {
    window.setTimeout(run, 2400);
  }
}

function shouldUseHighQualityTextures() {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return performanceProfile === 'high' && navigator.onLine !== false && !connection?.saveData;
}

function runWhenInteractionIdle(callback) {
  const elapsed = performance.now() - lastUserInteractionAt;
  if (elapsed >= USER_INTERACTION_IDLE_MIN_MS) {
    callback();
    return;
  }

  window.setTimeout(() => runWhenInteractionIdle(callback), USER_INTERACTION_IDLE_MIN_MS - elapsed);
}

// ── Boot ──────────────────────────────────────────────────────────────────────
async function init() {
  showLoader(true, 'Preparing local map cache…', 0);

  try {
    const { countries, usStates, worldCities, usData } = await loadAll(
      (label) => updateLoaderStep(label),
      (pct)   => updateLoaderPct(pct * 0.85)   // data load = 0–85%
    );

    updateLoaderStep('Building country borders…');
    updateLoaderPct(87);
    usStates.features.forEach(f => { f._usState = true; });
    const countryFeats = sanitizePolygonFeatures(countries.features.filter(
      f => f.properties['ISO3166-1-Alpha-2'] !== 'US'
    ));
    const usStateFeats = sanitizePolygonFeatures(usStates.features);
    const allPolygons = [...countryFeats, ...usStateFeats];
    const polygonLayer = setupPolygonLayer(globe, allPolygons);

    let allPoints = [];
    if (CITY_LAYERS_ENABLED) {
      updateLoaderStep('Placing city markers…');
      updateLoaderPct(93);
      allPoints = setupPointLayer(globe, worldCities, usData, {
        ...cityLayerConfig,
      });

      updateLoaderStep('Preparing city tooltips…');
      updateLoaderPct(98);
      globe.labelsData([]);
    } else {
      updateLoaderStep('Skipping city layers for polygon hover debugging…');
      updateLoaderPct(98);
      globe.pointsData([]);
      globe.htmlElementsData([]);
      globe.labelsData([]);
      setPointHitTestingEnabled(false);
    }

    updateLoaderPct(100);
    const searchItems = buildSearchIndex({ countryFeats, usStateFeats, worldCities, usData });
    const controls = wireToggles({
      globe,
      polygonLayer,
      countryFeats,
      usStateFeats,
      allPoints,
      searchItems,
      worldCities,
      usData,
      cityLayerConfig,
    });
    scheduleDetailedCountryUpgrade({ controls, usStateFeats, worldCities, usData });
    scheduleHighQualityTextureUpgrade();

    // Short pause so user sees 100% before hiding
    await new Promise(r => setTimeout(r, 400));

  } catch (err) {
    console.error(err);
    showStartupError(
      err,
      'Failed to load map data.',
      'Please reload this page. If the problem persists, clear the local site cache for 127.0.0.1:8090.'
    );
  } finally {
    showLoader(false);
  }
}

function scheduleDetailedCountryUpgrade({ controls, usStateFeats, worldCities, usData }) {
  if (!shouldUpgradeDetailedCountries()) return;

  const run = () => runWhenInteractionIdle(() => {
    loadDetailedCountries(
      label => console.info(`[PJ_Globe] ${label}`),
      pct => {
        if (pct === 100) console.info('[PJ_Globe] Detailed world map ready.');
      }
    )
      .then(({ countries }) => {
        const countryFeats = sanitizePolygonFeatures(countries.features.filter(
          f => f.properties['ISO3166-1-Alpha-2'] !== 'US'
        ));
        controls.updateCountries(countryFeats, buildSearchIndex({ countryFeats, usStateFeats, worldCities, usData }));
      })
      .catch(err => console.warn('[PJ_Globe] Detailed country map upgrade skipped:', err));
  });

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: DETAILED_COUNTRY_IDLE_TIMEOUT_MS });
  } else {
    window.setTimeout(run, 6000);
  }
}

function shouldUpgradeDetailedCountries() {
  if (!AUTO_DETAILED_COUNTRY_UPGRADE) return false;
  if (performanceProfile !== 'high') return false;

  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (navigator.onLine === false) return false;
  if (connection?.saveData) return false;

  const memory = Number(navigator.deviceMemory || 0);
  const cores = Number(navigator.hardwareConcurrency || 0);
  if (memory && memory < 8) return false;
  if (cores && cores < 6) return false;

  return true;
}

// ── Toggle buttons ────────────────────────────────────────────────────────────
function wireToggles({ globe, polygonLayer, countryFeats, usStateFeats, allPoints, searchItems, cityLayerConfig }) {
  const get = id => document.getElementById(id);
  let activeCountryFeats = countryFeats;
  let activeSearchItems = searchItems;
  const cityHtmlPoints = cityLayerConfig.htmlMarkers ? allPoints : [];

  if (!CITY_LAYERS_ENABLED) {
    get('toggle-cities').style.display = 'none';
    const legend = document.getElementById('legend');
    if (legend) legend.style.display = 'none';
  }
  get('toggle-labels').style.display = 'none';

  // Country borders
  let countriesOn = true;
  let usStatesOn = true;
  const applyPolygons = () => {
    const polys = [
      ...(countriesOn ? activeCountryFeats : []),
      ...(usStatesOn  ? usStateFeats : []),
    ];
    globe.polygonsData(polys);
    polygonLayer.setFeatures(polys);
  };

  get('toggle-countries').addEventListener('click', () => {
    countriesOn = !countriesOn;
    applyPolygons();
    get('toggle-countries').classList.toggle('off', !countriesOn);
  });

  // US state borders
  get('toggle-us-states').addEventListener('click', () => {
    usStatesOn = !usStatesOn;
    applyPolygons();
    get('toggle-us-states').classList.toggle('off', !usStatesOn);
  });

  // City markers (capitals + cities)
  let citiesOn = true;
  if (CITY_LAYERS_ENABLED) {
    if (cityLayerConfig.cityDetail === 'capitals') {
      get('toggle-cities').textContent = '📍 Capitals';
    }
    get('toggle-cities').addEventListener('click', () => {
      citiesOn = !citiesOn;
      globe.pointsData(citiesOn ? allPoints : []);
      setCityMarkersVisible(globe, citiesOn && cityHtmlPoints.length > 0);
      setPointHitTestingEnabled(citiesOn);
      get('toggle-cities').classList.toggle('off', !citiesOn);
    });
  }

  // TTS
  get('toggle-tts').addEventListener('click', () => {
    const on = tts.toggle();
    get('toggle-tts').classList.toggle('off', !on);
    get('toggle-tts').textContent = on ? '🔊 TTS' : '🔇 TTS';
  });

  // Reset view
  get('btn-reset').addEventListener('click', () => {
    moveToView(globe, CAMERA.targets.southKorea);
  });

  get('btn-usa').addEventListener('click', () => {
    moveToView(globe, CAMERA.targets.usa);
  });

  get('btn-europe').addEventListener('click', () => {
    moveToView(globe, CAMERA.targets.europe);
  });

  const searchControl = wireSearch({ globe, searchItems: activeSearchItems });

  return {
    updateCountries(nextCountryFeats, nextSearchItems) {
      activeCountryFeats = nextCountryFeats;
      activeSearchItems = nextSearchItems;
      applyPolygons();
      searchControl.setSearchItems(activeSearchItems);
    },
  };
}

function moveToView(globe, target) {
  if (!target) return;
  globe.pointOfView({
    lat: target.lat,
    lng: target.lng,
    altitude: target.altitude,
  }, CAMERA.animationMs);
}

function wireSearch({ globe, searchItems }) {
  const form = document.getElementById('search-form');
  const input = document.getElementById('place-search');
  const options = document.getElementById('place-search-options');
  if (!form || !input || !options) return;

  let activeSearchItems = searchItems;
  let lastAutoRunKey = '';
  let autoRunResetTimer = 0;
  populateSearchOptions(options, activeSearchItems);

  function runSearch(query, { silent = false } = {}) {
    const item = findSearchItem(activeSearchItems, query);
    if (!item) {
      if (silent) return;
      input.classList.add('invalid');
      input.setCustomValidity('No matching place');
      input.reportValidity();
      return;
    }

    input.classList.remove('invalid');
    input.setCustomValidity('');
    input.value = item.label;
    input.blur();   // 드롭다운을 닫아 지구본이 가려지지 않도록 함
    moveToView(globe, item.target);
    highlightSearchPlace(globe, item);

    // 직후에 따라오는 change/input 이벤트로 같은 검색이 다시 실행되지 않도록 잠시 막는다
    lastAutoRunKey = normalizeSearchText(item.label);
    window.clearTimeout(autoRunResetTimer);
    autoRunResetTimer = window.setTimeout(() => { lastAutoRunKey = ''; }, 400);
  }

  // 드롭다운(datalist) 항목을 고르면 Search 버튼 없이 바로 검색한다.
  // 브라우저별로 datalist 선택은 input(inputType 없는 이벤트) 또는 change 로 도착하므로 둘 다 처리한다.
  function autoRunFromOption(value) {
    if (!isExactOptionLabel(activeSearchItems, value)) return;
    const key = normalizeSearchText(value);
    if (!key || key === lastAutoRunKey) return;
    runSearch(value, { silent: true });
  }

  input.addEventListener('input', () => {
    input.classList.remove('invalid');
    input.setCustomValidity('');
    autoRunFromOption(input.value);
  });

  input.addEventListener('change', () => {
    autoRunFromOption(input.value);
  });

  // Search 버튼이 없으므로 Enter 로 직접 검색을 실행한다 (form 암묵적 submit 에 의존하지 않음)
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    runSearch(input.value);
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    runSearch(input.value);
  });

  return {
    setSearchItems(nextSearchItems) {
      activeSearchItems = nextSearchItems;
      populateSearchOptions(options, activeSearchItems);
    },
  };
}

function populateSearchOptions(options, searchItems) {
  const fragment = document.createDocumentFragment();
  searchItems.forEach(item => {
    const option = document.createElement('option');
    option.value = item.label;
    option.label = item.type;
    fragment.appendChild(option);
  });
  options.replaceChildren(fragment);
}

function isExactOptionLabel(searchItems, value) {
  const needle = String(value || '').trim().toLowerCase();
  if (!needle) return false;
  return searchItems.some(item => item.label.toLowerCase() === needle);
}

function findSearchItem(searchItems, query) {
  const needle = normalizeSearchText(query);
  if (!needle) return null;

  return searchItems.find(item => item.keys.includes(needle)) ||
    searchItems.find(item => item.keys.some(key => key.startsWith(needle))) ||
    searchItems.find(item => item.keys.some(key => key.includes(needle))) ||
    null;
}

function buildSearchIndex({ countryFeats, usStateFeats, worldCities, usData }) {
  const korFeat = countryFeats.find(f => f.properties?.['ISO3166-1-Alpha-3'] === 'KOR');
  const usaFeat = countryFeats.find(f => f.properties?.['ISO3166-1-Alpha-3'] === 'USA');

  const items = [
    searchItem('South Korea', 'Region', CAMERA.targets.southKorea, ['Korea', 'Republic of Korea', '대한민국', '한국'], korFeat),
    searchItem('USA', 'Region', CAMERA.targets.usa, ['United States', 'United States of America', 'America', '미국'], usaFeat),
    searchItem('Europe', 'Region', CAMERA.targets.europe, ['EU', 'European Union', '유럽'], null),
  ];

  countryFeats.forEach(feature => {
    const name = getFeaturePlaceName(feature);
    if (!name) return;
    const alpha2 = feature.properties?.['ISO3166-1-Alpha-2'];
    const alpha3 = feature.properties?.['ISO3166-1-Alpha-3'];
    items.push(searchItem(
      `${name} — Country`,
      'Country',
      { ...getFeatureCenter(feature), altitude: CAMERA.searchAltitude.country },
      [name, alpha2, alpha3],
      feature
    ));
  });

  usStateFeats.forEach(feature => {
    const name = getFeaturePlaceName(feature);
    if (!name) return;
    items.push(searchItem(
      `${name} — US State`,
      'US State',
      { ...getFeatureCenter(feature), altitude: CAMERA.searchAltitude.usState },
      [name, `${name} state`],
      feature
    ));
  });

  worldCities.forEach(city => {
    const type = city.type === 'Capital' ? 'Capital' : 'Major City';
    items.push(searchItem(
      `${city.name} in ${city.country} — ${type}`,
      type,
      { lat: city.lat, lng: city.lon, altitude: CAMERA.searchAltitude.city },
      [city.name, `${city.name} ${city.country}`, city.country],
      city
    ));
  });

  usData.forEach(city => {
    const type = city.type === 'State Capital' ? 'State Capital' : 'Major City';
    items.push(searchItem(
      `${city.name} in ${city.state} — ${type}`,
      type,
      { lat: city.lat, lng: city.lon, altitude: CAMERA.searchAltitude.city },
      [city.name, `${city.name} ${city.state}`, city.state, city.abbr],
      city
    ));
  });

  return items.map(item => ({
    ...item,
    keys: uniqueSearchKeys([item.label, item.name, ...item.aliases]),
  }));
}

function searchItem(label, type, target, aliases = [], ref = null) {
  const name = label.split(' — ')[0].split(' in ')[0];
  return { label, name, type, target, aliases: aliases.filter(Boolean), ref };
}

function uniqueSearchKeys(values) {
  return [...new Set(values.map(normalizeSearchText).filter(Boolean))];
}

function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, ' ')
    .trim();
}

function getFeaturePlaceName(feature) {
  return feature?._usState
    ? feature.properties?.name
    : (feature.properties?.name || feature.properties?.ADMIN || '');
}

function getFeatureCenter(feature) {
  const ring = largestOuterRing(feature?.geometry);
  if (!ring) return { lat: 0, lng: 0 };

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let offset = 0;
  let previousLng = null;

  ring.forEach(coord => {
    if (!Array.isArray(coord) || coord.length < 2) return;
    const rawLng = Number(coord[0]);
    const lat = Number(coord[1]);
    if (!Number.isFinite(rawLng) || !Number.isFinite(lat)) return;

    let lng = rawLng + offset;
    if (previousLng !== null) {
      while (lng - previousLng > 180) {
        offset -= 360;
        lng -= 360;
      }
      while (lng - previousLng < -180) {
        offset += 360;
        lng += 360;
      }
    }

    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    previousLng = lng;
  });

  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return { lat: 0, lng: 0 };
  return {
    lat: (minLat + maxLat) / 2,
    lng: normalizeLongitude((minLng + maxLng) / 2),
  };
}

function largestOuterRing(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Polygon') return geometry.coordinates?.[0] || null;
  if (geometry.type !== 'MultiPolygon') return null;

  return (geometry.coordinates || [])
    .map(polygon => polygon?.[0])
    .filter(Boolean)
    .sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0] || null;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [lngI, latI] = ring[i];
    const [lngJ, latJ] = ring[j];
    area += Number(lngJ) * Number(latI) - Number(lngI) * Number(latJ);
  }
  return area / 2;
}

function normalizeLongitude(lng) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

// ── Loading overlay ───────────────────────────────────────────────────────────
function showLoader(show, step, pct) {
  const el = document.getElementById('loader');
  if (!el) return;
  el.style.display = show ? 'flex' : 'none';
  if (show && step !== undefined) updateLoaderStep(step);
  if (show && pct  !== undefined) updateLoaderPct(pct);
}

function updateLoaderStep(label) {
  const el = document.getElementById('loader-step');
  if (el) el.textContent = label;
}

function updateLoaderPct(pct) {
  const clamped = Math.min(Math.max(Math.round(pct), 0), 100);
  const bar  = document.getElementById('loader-bar-fill');
  const text = document.getElementById('loader-pct');
  if (bar)  bar.style.width = clamped + '%';
  if (text) text.textContent = clamped + '%';
}

function showStartupError(err, title, detail) {
  console.error(err);
  updateLoaderStep(title);
  updateLoaderPct(0);

  const el = document.getElementById('error-msg');
  if (!el) return;

  el.innerHTML = `⚠️ ${title}<br>${detail}`;
  el.style.display = 'block';
}

init();
