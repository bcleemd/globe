// Globe global is injected by the local vendor script in index.html
import { loadAll } from './data-loader.js';
import {
  detectInputEnvironment,
  sanitizePolygonFeatures,
  setPointHitTestingEnabled,
  setupPolygonLayer,
  setupPointLayer,
} from './layers.js';
import { tts } from './tts.js';

const CITY_LAYERS_ENABLED = true;
const MIN_ZOOM_SURFACE_CLEARANCE = 20;
const VIEW_ANIMATION_MS = 1000;
const CONTROL_DAMPING_FACTOR = 0.08;
const CONTROL_DRAG_END_DAMPING_FACTOR = 0.22;
const CONTROL_DRAG_SETTLE_MAX_MS = 2000;
const VIEW_TARGETS = {
  southKorea: { lat: 36.5, lng: 127.8, altitude: 1.35 },
  usa       : { lat: 39.5, lng: -98.35, altitude: 2.05 },
  europe    : { lat: 50.5, lng: 10.0, altitude: 1.9 },
};

// ── Globe init ────────────────────────────────────────────────────────────────
const container = document.getElementById('globe-container');
const inputEnvironment = detectInputEnvironment();
document.body.classList.toggle('mobile-input', inputEnvironment.mode === 'mobile');
document.body.dataset.inputMode = inputEnvironment.mode;
const footer = document.getElementById('footer');
if (footer && inputEnvironment.mode === 'mobile') {
  footer.textContent = 'Drag to rotate · Pinch to zoom · Tap to select and hear';
}

// eslint-disable-next-line no-undef
const globe = Globe({ animateIn: false })(container)
  .globeImageUrl('assets/earth-blue-marble.jpg')
  .bumpImageUrl('assets/earth-topology.png')
  .backgroundImageUrl('assets/night-sky.png')
  .showAtmosphere(true)
  .atmosphereColor('#4488ff')
  .atmosphereAltitude(0.14)
  .width(window.innerWidth)
  .height(window.innerHeight)
  .pointOfView({ lat: 20, lng: 10, altitude: 2.5 });  // 초기 카메라: 아프리카/유럽

// Expose for debugging / external camera control
window.__globe = globe;

// ── Controls ──────────────────────────────────────────────────────────────────
const ctrl = globe.controls();
const globeRadius = typeof globe.getGlobeRadius === 'function' ? globe.getGlobeRadius() : 100;
ctrl.autoRotate    = false;   // 자동 회전 비활성화
ctrl.enableDamping = true;
ctrl.dampingFactor = CONTROL_DAMPING_FACTOR;
ctrl.minDistance   = globeRadius + MIN_ZOOM_SURFACE_CLEARANCE;
ctrl.maxDistance   = 700;
installDragSettleGuard(ctrl);

// ── Responsive ────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  globe.width(window.innerWidth).height(window.innerHeight);
});

function installDragSettleGuard(ctrl) {
  if (!ctrl || typeof ctrl.addEventListener !== 'function') return;

  let settleTimer = 0;
  const restoreNormalDamping = () => {
    ctrl.enableDamping = true;
    ctrl.dampingFactor = CONTROL_DAMPING_FACTOR;
  };

  ctrl.addEventListener('start', () => {
    window.clearTimeout(settleTimer);
    restoreNormalDamping();
  });

  ctrl.addEventListener('end', () => {
    window.clearTimeout(settleTimer);
    ctrl.enableDamping = true;
    ctrl.dampingFactor = CONTROL_DRAG_END_DAMPING_FACTOR;

    settleTimer = window.setTimeout(() => {
      ctrl.enableDamping = false;
      if (typeof ctrl.update === 'function') ctrl.update();
      restoreNormalDamping();
    }, CONTROL_DRAG_SETTLE_MAX_MS);
  });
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
      allPoints = setupPointLayer(globe, worldCities, usData);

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
    wireToggles({ globe, polygonLayer, countryFeats, usStateFeats, allPoints, searchItems });

    // Short pause so user sees 100% before hiding
    await new Promise(r => setTimeout(r, 400));

  } catch (err) {
    console.error(err);
    document.getElementById('error-msg').style.display = 'block';
  } finally {
    showLoader(false);
  }
}

// ── Toggle buttons ────────────────────────────────────────────────────────────
function wireToggles({ globe, polygonLayer, countryFeats, usStateFeats, allPoints, searchItems }) {
  const get = id => document.getElementById(id);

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
      ...(countriesOn ? countryFeats : []),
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
    get('toggle-cities').addEventListener('click', () => {
      citiesOn = !citiesOn;
      globe.pointsData(citiesOn ? allPoints : []);
      globe.htmlElementsData(citiesOn ? allPoints : []);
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
    moveToView(globe, VIEW_TARGETS.southKorea);
  });

  get('btn-usa').addEventListener('click', () => {
    moveToView(globe, VIEW_TARGETS.usa);
  });

  get('btn-europe').addEventListener('click', () => {
    moveToView(globe, VIEW_TARGETS.europe);
  });

  wireSearch({ globe, searchItems });
}

function moveToView(globe, target) {
  if (!target) return;
  globe.pointOfView({
    lat: target.lat,
    lng: target.lng,
    altitude: target.altitude,
  }, VIEW_ANIMATION_MS);
}

function wireSearch({ globe, searchItems }) {
  const form = document.getElementById('search-form');
  const input = document.getElementById('place-search');
  const options = document.getElementById('place-search-options');
  if (!form || !input || !options) return;

  populateSearchOptions(options, searchItems);

  input.addEventListener('input', () => {
    input.classList.remove('invalid');
    input.setCustomValidity('');
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const item = findSearchItem(searchItems, input.value);
    if (!item) {
      input.classList.add('invalid');
      input.setCustomValidity('No matching place');
      input.reportValidity();
      return;
    }

    input.classList.remove('invalid');
    input.setCustomValidity('');
    input.value = item.label;
    moveToView(globe, item.target);
  });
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

function findSearchItem(searchItems, query) {
  const needle = normalizeSearchText(query);
  if (!needle) return null;

  return searchItems.find(item => item.keys.includes(needle)) ||
    searchItems.find(item => item.keys.some(key => key.startsWith(needle))) ||
    searchItems.find(item => item.keys.some(key => key.includes(needle))) ||
    null;
}

function buildSearchIndex({ countryFeats, usStateFeats, worldCities, usData }) {
  const items = [
    searchItem('South Korea', 'Region', VIEW_TARGETS.southKorea, ['Korea', 'Republic of Korea', '대한민국', '한국']),
    searchItem('USA', 'Region', VIEW_TARGETS.usa, ['United States', 'United States of America', 'America', '미국']),
    searchItem('Europe', 'Region', VIEW_TARGETS.europe, ['EU', 'European Union', '유럽']),
  ];

  countryFeats.forEach(feature => {
    const name = getFeaturePlaceName(feature);
    if (!name) return;
    const alpha2 = feature.properties?.['ISO3166-1-Alpha-2'];
    const alpha3 = feature.properties?.['ISO3166-1-Alpha-3'];
    items.push(searchItem(
      `${name} — Country`,
      'Country',
      { ...getFeatureCenter(feature), altitude: 1.65 },
      [name, alpha2, alpha3]
    ));
  });

  usStateFeats.forEach(feature => {
    const name = getFeaturePlaceName(feature);
    if (!name) return;
    items.push(searchItem(
      `${name} — US State`,
      'US State',
      { ...getFeatureCenter(feature), altitude: 1.25 },
      [name, `${name} state`]
    ));
  });

  worldCities.forEach(city => {
    const type = city.type === 'Capital' ? 'Capital' : 'Major City';
    items.push(searchItem(
      `${city.name} in ${city.country} — ${type}`,
      type,
      { lat: city.lat, lng: city.lon, altitude: 1.0 },
      [city.name, `${city.name} ${city.country}`, city.country]
    ));
  });

  usData.forEach(city => {
    const type = city.type === 'State Capital' ? 'State Capital' : 'Major City';
    items.push(searchItem(
      `${city.name} in ${city.state} — ${type}`,
      type,
      { lat: city.lat, lng: city.lon, altitude: 1.0 },
      [city.name, `${city.name} ${city.state}`, city.state, city.abbr]
    ));
  });

  return items.map(item => ({
    ...item,
    keys: uniqueSearchKeys([item.label, item.name, ...item.aliases]),
  }));
}

function searchItem(label, type, target, aliases = []) {
  const name = label.split(' — ')[0].split(' in ')[0];
  return { label, name, type, target, aliases: aliases.filter(Boolean) };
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

init();
