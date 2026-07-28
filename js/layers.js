import { tts } from './tts.js';
import { Tooltip } from './tooltip.js';

const tooltip = new Tooltip();
const BOUNDARY_EPSILON = 1e-7;
const HIT_TEST_CELL_SIZE = 5;
const MIN_POLYGON_AREA = 1e-9;
const COUNTRY_BASE_FILL = 'rgba(100,160,220,0.12)';
const COUNTRY_HOVER_FILL = 'rgba(100,190,255,0.35)';
const COUNTRY_BORDER_COLOR = 'rgba(255,255,255,1)';
const COUNTRY_BORDER_HALO_COLOR = 'rgba(0,0,0,0.70)';
const US_STATE_BASE_FILL = 'rgba(0,0,0,0)';
const US_STATE_HOVER_FILL = 'rgba(255,210,80,0.55)';
const US_STATE_BORDER_COLOR = 'rgba(255,220,80,0.85)';
const POLYGON_RENDER_ALTITUDE = 0.006;
const POLYGON_CAP_CURVATURE_RESOLUTION = 1;
const COUNTRY_BORDER_ALTITUDE = 0.024;
const COUNTRY_BORDER_HALO_ALTITUDE = 0.023;
const COUNTRY_BORDER_STROKE = 2.2;
const COUNTRY_BORDER_HALO_STROKE = 4.2;
const COUNTRY_BORDER_PATH_RESOLUTION = 1;
const COUNTRY_BORDER_PATHS_ENABLED = false; // Disabled: duplicates the built-in polygon border stroke.
const CITY_POINT_ALTITUDE = 0.032;
const CAPITAL_POINT_RADIUS = 0.024;
const MAJOR_CITY_POINT_RADIUS = 0.026;
const CAPITAL_DOT_SIZE_PX = 6;
const MAJOR_CITY_DOT_SIZE_PX = 7;
const CAPITAL_POINT_COLOR = '#ff3344';
const MAJOR_CITY_POINT_COLOR = '#1e90ff';
const CAPITAL_HIT_RADIUS_PX = 13;
const MAJOR_CITY_HIT_RADIUS_PX = 12;
const TAP_MAX_DISTANCE_PX = 10;
const TAP_MAX_DURATION_MS = 650;
const CLICK_MAX_DISTANCE_PX = 8;
const DRAG_START_DISTANCE_PX = 8;
const HOVER_RESUME_AFTER_DRAG_MS = 90;

export function detectInputEnvironment() {
  const canHoverFine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchPoints = Number(navigator.maxTouchPoints || 0);
  const mobile = !canHoverFine && (coarsePointer || touchPoints > 0);
  return {
    mode: mobile ? 'mobile' : 'desktop',
    canHoverFine,
    coarsePointer,
    touchPoints,
  };
}

let mouseX = 0, mouseY = 0;
let mouseMoved = false;   // 실제 마우스 이동 전까지 툴팁 차단 (초기 false-hover 방지)
let pointHitTargets = [];
let pointHitTestingEnabled = false;

// 모듈 레벨 하이라이트 상태 및 설정
let highlightedPolygon = null;
export let searchHighlightedCountry = null;
export let searchHighlightedPoint = null;
let htmlMarkersEnabled = true;
// HTML 마커 DOM 은 데이터 바인딩 시 "신규 항목"에만 다시 생성되므로,
// 이미 존재하는 엘리먼트에 강조 클래스를 직접 토글하기 위한 레지스트리.
const cityDotElements = new WeakMap();
// 현재 htmlElementsData 에 바인딩된 형태: 'all' | 'single' | 'none'
let htmlElementsMode = 'none';

const capColor = f => {
  if (f === searchHighlightedCountry) return 'rgba(255, 235, 59, 0.70)'; // 검색 강조 노란색
  if (f === highlightedPolygon) return f._usState ? US_STATE_HOVER_FILL : COUNTRY_HOVER_FILL;
  return f._usState ? US_STATE_BASE_FILL : COUNTRY_BASE_FILL;
};

const getPointRadius = d => {
  return d === searchHighlightedPoint ? d.radius * 1.6 : d.radius;
};

function updatePointerPosition(e) {
  if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
  mouseX = e.clientX;
  mouseY = e.clientY;
  mouseMoved = true;
}
document.addEventListener('pointermove', updatePointerPosition, { passive: true });
document.addEventListener('pointerdown', updatePointerPosition, { passive: true });
document.addEventListener('click', updatePointerPosition, true);

// ── Polygon layer (countries + US states merged) ─────────────────────────────
export function setupPolygonLayer(globe, polygonFeatures) {
  const inputEnvironment = detectInputEnvironment();
  const mobileInput = inputEnvironment.mode === 'mobile';
  let activeFeatures = sanitizePolygonFeatures(polygonFeatures);
  let hitTester = createFeatureHitTester(activeFeatures);
  let borderPaths = COUNTRY_BORDER_PATHS_ENABLED ? createCountryBorderPaths(activeFeatures) : [];
  let tapStart = null;
  let lastDesktopPointerUpWasClick = false;
  let hoverFrame = 0;
  let dragHoverResumeTimer = 0;
  let isDraggingGlobe = false;

  const polygonAltitude = () => POLYGON_RENDER_ALTITUDE;

  globe
    .polygonsData(activeFeatures)
    .polygonLabel(() => '')
    .polygonsTransitionDuration(0)
    .polygonCapCurvatureResolution(POLYGON_CAP_CURVATURE_RESOLUTION)
    .polygonCapColor(capColor)
    .polygonSideColor(() => 'rgba(0,0,0,0)')
    .polygonStrokeColor(f => f._usState ? US_STATE_BORDER_COLOR : COUNTRY_BORDER_COLOR)
    .polygonAltitude(polygonAltitude);

  // Thick country border path layer is intentionally disabled because it
  // duplicates the always-on polygon stroke and makes borders appear doubled.
  if (COUNTRY_BORDER_PATHS_ENABLED) {
    globe
      .pathsData(borderPaths)
      .pathPoints(d => d.points)
      .pathPointLat(p => p.lat)
      .pathPointLng(p => p.lng)
      .pathPointAlt(p => p.alt)
      .pathResolution(COUNTRY_BORDER_PATH_RESOLUTION)
      .pathColor(d => d.color)
      .pathStroke(d => d.stroke)
      .pathDashLength(1)
      .pathDashGap(0)
      .pathTransitionDuration(0);
  } else {
    globe.pathsData([]);
  }

  const pointerTarget = getPolygonPointerTarget(globe);
  pointerTarget.addEventListener('pointermove', handlePointerMove, { passive: true });
  pointerTarget.addEventListener('pointerdown', handlePointerDown, { passive: true });
  pointerTarget.addEventListener('pointerup', handlePointerUp, { passive: true });
  pointerTarget.addEventListener('pointercancel', clearTapStart, { passive: true });
  pointerTarget.addEventListener('pointerleave', clearHover, { passive: true });
  pointerTarget.addEventListener('click', handleClick);

  function handlePointerMove(event) {
    updatePointerPosition(event);
    if (mobileInput) return;
    updateDragState(event);
    if (isDraggingGlobe) {
      cancelHoverFrame();
      setHighlighted(null);
      tooltip.hide();
      return;
    }

    scheduleHoverUpdate();
  }

  function scheduleHoverUpdate() {
    if (hoverFrame) return;
    hoverFrame = window.requestAnimationFrame(() => {
      hoverFrame = 0;
      runHoverUpdate();
    });
  }

  function cancelHoverFrame() {
    if (!hoverFrame) return;
    window.cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
  }

  function runHoverUpdate() {
    if (mobileInput || isDraggingGlobe) return;
    const point = getPointAtPointer(globe);
    if (point) {
      showPointTooltip(point);
      setHighlighted(null);
      return;
    }

    const feature = getFeatureAtPointer(globe, hitTester, highlightedPolygon);
    setHighlighted(feature);

    if (feature && mouseMoved) {
      tooltip.show(mouseX, mouseY, renderPolygonTooltip(feature));
    } else {
      tooltip.hide();
    }
  }

  function updateDragState(event) {
    if (!tapStart || tapStart.pointerId !== event.pointerId || isDraggingGlobe) return;
    const distance = Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y);
    if (distance <= DRAG_START_DISTANCE_PX) return;
    isDraggingGlobe = true;
    lastDesktopPointerUpWasClick = false;
  }

  function handlePointerDown(event) {
    updatePointerPosition(event);
    if (event.button > 0) return;

    // 사용자 인터랙션 시 검색 하이라이트 해제
    if (searchHighlightedCountry || searchHighlightedPoint) {
      highlightSearchPlace(globe, null);
    }

    window.clearTimeout(dragHoverResumeTimer);
    isDraggingGlobe = false;
    lastDesktopPointerUpWasClick = false;
    tapStart = {
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp || performance.now(),
      pointerId: event.pointerId,
    };
  }

  function handlePointerUp(event) {
    updatePointerPosition(event);
    const tapGesture = isTapGesture(event);
    if (!mobileInput) {
      lastDesktopPointerUpWasClick = tapGesture && !isDraggingGlobe;
      tapStart = null;
      if (isDraggingGlobe) {
        dragHoverResumeTimer = window.setTimeout(() => {
          isDraggingGlobe = false;
          scheduleHoverUpdate();
        }, HOVER_RESUME_AFTER_DRAG_MS);
      } else {
        isDraggingGlobe = false;
      }
      return;
    }

    if (!tapGesture) {
      tapStart = null;
      return;
    }

    tapStart = null;
    handleTapSelection();
  }

  function clearTapStart() {
    tapStart = null;
    if (!mobileInput) {
      isDraggingGlobe = false;
      lastDesktopPointerUpWasClick = false;
    }
  }

  function isTapGesture(event) {
    if (!tapStart) return false;
    if (tapStart.pointerId !== event.pointerId) return false;

    const distance = Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y);
    const duration = (event.timeStamp || performance.now()) - tapStart.at;
    const maxDistance = mobileInput ? TAP_MAX_DISTANCE_PX : CLICK_MAX_DISTANCE_PX;
    const durationOk = mobileInput ? duration <= TAP_MAX_DURATION_MS : true;
    return distance <= maxDistance && durationOk;
  }

  function handleTapSelection() {
    const point = getPointAtPointer(globe);
    if (point) {
      setHighlighted(null);
      showPointTooltip(point, { fixed: true });
      tts.speak(point.speech);
      return;
    }

    const feature = getFeatureAtPointer(globe, hitTester, highlightedPolygon);
    setHighlighted(feature);

    if (!feature) {
      tooltip.hide();
      return;
    }

    tooltip.showPanel(renderPolygonTooltip(feature));
    tts.speak(getFeatureName(feature));
  }

  function handleClick(event) {
    if (mobileInput) return;
    updatePointerPosition(event);
    if (!lastDesktopPointerUpWasClick) return;
    lastDesktopPointerUpWasClick = false;

    const point = getPointAtPointer(globe);
    if (point) {
      tts.speak(point.speech);
      return;
    }

    const feature = getFeatureAtPointer(globe, hitTester);
    if (!feature) return;
    tts.speak(getFeatureName(feature));
  }

  function clearHover() {
    if (!mobileInput) {
      cancelHoverFrame();
      window.clearTimeout(dragHoverResumeTimer);
      isDraggingGlobe = false;
      setHighlighted(null);
      tooltip.hide();
    }
  }

  function setHighlighted(feature) {
    if (feature === highlightedPolygon) return;
    highlightedPolygon = feature;
    globe
      .polygonCapColor(capColor)
      .polygonAltitude(polygonAltitude);
  }

  return {
    setFeatures(nextFeatures) {
      activeFeatures = sanitizePolygonFeatures(nextFeatures);
      hitTester = createFeatureHitTester(activeFeatures);
      borderPaths = COUNTRY_BORDER_PATHS_ENABLED ? createCountryBorderPaths(activeFeatures) : [];
      globe.polygonsData(activeFeatures);
      globe.pathsData(borderPaths);
      if (highlightedPolygon && !activeFeatures.includes(highlightedPolygon)) {
        setHighlighted(null);
        tooltip.hide();
      }
    },
  };
}

export function sanitizePolygonFeatures(features) {
  return features
    .map(feature => {
      const geometry = sanitizeGeometry(feature.geometry);
      if (!geometry) return null;
      return geometry === feature.geometry ? feature : { ...feature, geometry };
    })
    .filter(Boolean);
}

function sanitizeGeometry(geometry) {
  if (!geometry) return null;

  if (geometry.type === 'Polygon') {
    const coordinates = sanitizePolygonCoordinates(geometry.coordinates);
    return coordinates ? geometryWithCoordinates(geometry, coordinates) : null;
  }

  if (geometry.type === 'MultiPolygon') {
    const coordinates = [];
    let changed = false;

    geometry.coordinates.forEach(polygon => {
      const cleanPolygon = sanitizePolygonCoordinates(polygon);
      if (cleanPolygon) {
        coordinates.push(cleanPolygon);
        if (cleanPolygon !== polygon) changed = true;
      } else {
        changed = true;
      }
    });

    if (!coordinates.length) return null;
    return changed ? { ...geometry, coordinates } : geometry;
  }

  return geometry;
}

function sanitizePolygonCoordinates(polygon) {
  if (!Array.isArray(polygon) || !polygon.length) return null;

  const [outerRing, ...holes] = polygon;
  if (!isValidAreaRing(outerRing)) return null;

  const cleanHoles = holes.filter(isValidAreaRing);
  return cleanHoles.length === holes.length ? polygon : [outerRing, ...cleanHoles];
}

function geometryWithCoordinates(geometry, coordinates) {
  return coordinates === geometry.coordinates ? geometry : { ...geometry, coordinates };
}

function isValidAreaRing(ring) {
  return Boolean(indexRing(ring));
}

function createCountryBorderPaths(features) {
  const paths = [];

  features
    .filter(feature => !feature._usState)
    .forEach(feature => {
      getFeatureRings(feature).forEach((ring, ringIndex) => {
        const points = ring
          .map(coord => {
            if (!Array.isArray(coord) || coord.length < 2) return null;
            const lng = Number(coord[0]);
            const lat = Number(coord[1]);
            return Number.isFinite(lng) && Number.isFinite(lat) ? { lat, lng } : null;
          })
          .filter(Boolean);

        if (points.length >= 2) {
          const id = `${feature.__id || getFeatureName(feature)}:${ringIndex}`;
          paths.push({
            id: `${id}:halo`,
            color: COUNTRY_BORDER_HALO_COLOR,
            stroke: COUNTRY_BORDER_HALO_STROKE,
            points: points.map(point => ({ ...point, alt: COUNTRY_BORDER_HALO_ALTITUDE })),
          });
          paths.push({
            id: `${id}:line`,
            color: COUNTRY_BORDER_COLOR,
            stroke: COUNTRY_BORDER_STROKE,
            points: points.map(point => ({ ...point, alt: COUNTRY_BORDER_ALTITUDE })),
          });
        }
      });
    });

  return paths;
}

function getFeatureRings(feature) {
  const { geometry } = feature;
  if (!geometry) return [];

  if (geometry.type === 'Polygon') return geometry.coordinates;
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat();
  return [];
}

function getPolygonPointerTarget(globe) {
  try {
    const renderer = typeof globe.renderer === 'function' ? globe.renderer() : null;
    if (renderer?.domElement) return renderer.domElement;
  } catch {
    // Fall through to the container.
  }

  return document.getElementById('globe-container') || document;
}

export function setPointHitTestingEnabled(enabled) {
  pointHitTestingEnabled = Boolean(enabled);
}

function getPointAtPointer(globe) {
  if (!pointHitTestingEnabled || !pointHitTargets.length) return null;
  if (typeof globe.getScreenCoords !== 'function') return null;

  const rect = getRendererRect(globe);

  for (let i = pointHitTargets.length - 1; i >= 0; i--) {
    const point = pointHitTargets[i];
    if (!isPointFacingCamera(globe, point)) continue;

    try {
      const screen = globe.getScreenCoords(point.lat, point.lng, CITY_POINT_ALTITUDE);
      if (!Number.isFinite(screen?.x) || !Number.isFinite(screen?.y)) continue;

      const x = screen.x + rect.left;
      const y = screen.y + rect.top;
      if (Math.hypot(mouseX - x, mouseY - y) <= point.hitRadiusPx) return point;
    } catch {
      // Ignore projection failures and allow polygon hover below.
    }
  }

  return null;
}

function getRendererRect(globe) {
  try {
    const renderer = typeof globe.renderer === 'function' ? globe.renderer() : null;
    const rect = renderer?.domElement?.getBoundingClientRect();
    if (rect) return rect;
  } catch {
    // Fall through to a zero offset.
  }

  return { left: 0, top: 0 };
}

function isPointFacingCamera(globe, point) {
  try {
    const camera = typeof globe.camera === 'function' ? globe.camera() : null;
    const coords = typeof globe.getCoords === 'function'
      ? globe.getCoords(point.lat, point.lng, CITY_POINT_ALTITUDE)
      : null;
    if (!camera?.position || !coords) return true;

    const cameraDistance = vectorLength(camera.position);
    const pointDistance = vectorLength(coords);
    const globeRadius = typeof globe.getGlobeRadius === 'function' ? globe.getGlobeRadius() : 100;
    if (!Number.isFinite(cameraDistance) || !Number.isFinite(pointDistance) || cameraDistance <= 0 || pointDistance <= 0) {
      return true;
    }

    const facingCos = vectorDot(coords, camera.position) / (pointDistance * cameraDistance);
    const horizonCos = Math.max(0, Math.min(0.98, (globeRadius / cameraDistance) - 0.04));
    return facingCos > horizonCos;
  } catch {
    return true;
  }
}

function vectorDot(a, b) {
  return (Number(a?.x) * Number(b?.x)) +
    (Number(a?.y) * Number(b?.y)) +
    (Number(a?.z) * Number(b?.z));
}

function vectorLength(v) {
  return Math.hypot(Number(v?.x), Number(v?.y), Number(v?.z));
}

function getMouseGlobeCoords(globe) {
  const fastCoords = getMouseGlobeCoordsFromCamera(globe);
  if (fastCoords) return fastCoords;

  if (typeof globe.toGlobeCoords !== 'function') return null;

  try {
    const coords = globe.toGlobeCoords(mouseX, mouseY);
    return Number.isFinite(coords?.lng) && Number.isFinite(coords?.lat) ? coords : null;
  } catch {
    return null;
  }
}

function getMouseGlobeCoordsFromCamera(globe) {
  try {
    const camera = typeof globe.camera === 'function' ? globe.camera() : null;
    const renderer = typeof globe.renderer === 'function' ? globe.renderer() : null;
    const radius = typeof globe.getGlobeRadius === 'function' ? globe.getGlobeRadius() : null;
    if (!camera?.position || !renderer?.domElement || !Number.isFinite(radius)) return null;

    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    if (mouseX < rect.left || mouseX > rect.right || mouseY < rect.top || mouseY > rect.bottom) {
      return null;
    }

    const ndcX = ((mouseX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((mouseY - rect.top) / rect.height) * 2 - 1);
    const Vector3 = camera.position.constructor;
    const rayPoint = new Vector3(ndcX, ndcY, 0.5);
    if (typeof rayPoint.unproject !== 'function') return null;

    rayPoint.unproject(camera);
    const origin = camera.position.clone();
    const direction = rayPoint.sub(origin).normalize();
    const b = origin.dot(direction);
    const c = origin.dot(origin) - radius * radius;
    const discriminant = b * b - c;
    if (discriminant < 0) return null;

    const sqrtDiscriminant = Math.sqrt(discriminant);
    let distance = -b - sqrtDiscriminant;
    if (distance < 0) distance = -b + sqrtDiscriminant;
    if (distance < 0) return null;

    const point = origin.clone().add(direction.multiplyScalar(distance));
    const coords = globe.toGeoCoords(point);
    return Number.isFinite(coords?.lng) && Number.isFinite(coords?.lat) ? coords : null;
  } catch {
    return null;
  }
}

function getFeatureAtPointer(globe, hitTester, preferredFeature = null) {
  const coords = getMouseGlobeCoords(globe);
  if (!coords) return null;
  return hitTester(coords.lng, coords.lat, preferredFeature);
}

function getFeatureName(feature) {
  return feature._usState
    ? feature.properties.name
    : (feature.properties.name || feature.properties.ADMIN || '');
}

function renderPolygonTooltip(feature) {
  const icon = feature._usState ? '🗽 ' : '🌍 ';
  const sub = feature._usState ? 'US State' : 'Country';
  return `<div class="tt-title">${icon}${getFeatureName(feature)}</div>
          <div class="tt-sub">${sub}</div>`;
}

function createFeatureHitTester(features) {
  const indexedFeatures = features
    .map(indexFeature)
    .filter(Boolean)
    .sort((a, b) => {
      if (a.feature._usState !== b.feature._usState) return a.feature._usState ? -1 : 1;
      return a.area - b.area;
    });
  const indexedByFeature = new Map(indexedFeatures.map(feature => [feature.feature, feature]));
  const grid = buildFeatureGrid(indexedFeatures);

  return (lng, lat, preferredFeature) => {
    const preferred = indexedByFeature.get(preferredFeature);
    if (preferred && featureContainsLngLat(preferred, lng, lat)) return preferred.feature;

    const candidates = grid.get(cellKey(lng, lat)) || indexedFeatures;
    for (const feature of candidates) {
      if (featureContainsLngLat(feature, lng, lat)) return feature.feature;
    }
    return null;
  };
}

function buildFeatureGrid(indexedFeatures) {
  const grid = new Map();

  indexedFeatures.forEach(feature => {
    const touchedCells = new Set();
    feature.polygons.forEach(polygon => {
      const latStart = coordinateToCell(polygon.outer.minLat, -90, 180);
      const latEnd = coordinateToCell(polygon.outer.maxLat, -90, 180);

      ringLngIntervals(polygon.outer).forEach(([minLng, maxLng]) => {
        const lngStart = coordinateToCell(minLng, -180, 360);
        const lngEnd = coordinateToCell(maxLng, -180, 360);

        for (let latCell = latStart; latCell <= latEnd; latCell++) {
          for (let lngCell = lngStart; lngCell <= lngEnd; lngCell++) {
            touchedCells.add(`${lngCell}:${latCell}`);
          }
        }
      });
    });

    touchedCells.forEach(key => {
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(feature);
    });
  });

  return grid;
}

function cellKey(lng, lat) {
  return `${coordinateToCell(normalizeLongitude(lng), -180, 360)}:${coordinateToCell(lat, -90, 180)}`;
}

function coordinateToCell(value, min, span) {
  const max = min + span;
  const clamped = Math.max(min, Math.min(max - BOUNDARY_EPSILON, value));
  return Math.floor((clamped - min) / HIT_TEST_CELL_SIZE);
}

function ringLngIntervals(ring) {
  const width = ring.maxLng - ring.minLng;
  if (width >= 360) return [[-180, 180]];

  const start = normalizeLongitude(ring.minLng);
  const end = start + width;
  if (end <= 180) return [[start, end]];

  return [
    [start, 180],
    [-180, end - 360],
  ];
}

function normalizeLongitude(lng) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

function indexFeature(feature) {
  const { geometry } = feature;
  if (!geometry) return null;

  if (geometry.type === 'Polygon') {
    const polygon = indexPolygon(geometry.coordinates);
    return polygon ? {
      feature,
      polygons: [polygon],
      area: polygon.area,
    } : null;
  }

  if (geometry.type === 'MultiPolygon') {
    const polygons = geometry.coordinates.map(indexPolygon).filter(Boolean);
    if (!polygons.length) return null;
    return {
      feature,
      polygons,
      area: polygons.reduce((sum, polygon) => sum + polygon.area, 0),
    };
  }

  return null;
}

function indexPolygon(polygon) {
  const [outerRing, ...holes] = polygon;
  const outer = indexRing(outerRing);
  if (!outer) return null;

  return {
    outer,
    holes: holes.map(indexRing).filter(Boolean),
    area: Math.abs(outer.area),
  };
}

function indexRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4) {
    return null;
  }

  const points = unwrapRing(ring);
  if (points.length < 4) return null;

  const area = ringArea(points);
  if (Math.abs(area) < MIN_POLYGON_AREA) {
    return null;
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  points.forEach(([lng, lat]) => {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  });

  return {
    points,
    area,
    minLng,
    maxLng,
    minLat,
    maxLat,
    centerLng: (minLng + maxLng) / 2,
  };
}

function unwrapRing(ring) {
  const points = [];
  let offset = 0;
  let previousLng = null;

  for (const coord of ring) {
    if (!Array.isArray(coord) || coord.length < 2) continue;
    const rawLng = Number(coord[0]);
    const lat = Number(coord[1]);
    if (!Number.isFinite(rawLng) || !Number.isFinite(lat)) continue;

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

    points.push([lng, lat]);
    previousLng = lng;
  }

  if (points.length && !samePoint(points[0], points[points.length - 1])) {
    points.push([...points[0]]);
  }

  return points;
}

function samePoint(a, b) {
  return Math.abs(a[0] - b[0]) <= BOUNDARY_EPSILON &&
    Math.abs(a[1] - b[1]) <= BOUNDARY_EPSILON;
}

function featureContainsLngLat(indexedFeature, lng, lat) {
  return indexedFeature.polygons.some(polygon => polygonContainsLngLat(polygon, lng, lat));
}

function polygonContainsLngLat(polygon, lng, lat) {
  if (!ringContainsLngLat(polygon.outer, lng, lat)) return false;
  return !polygon.holes.some(hole => ringContainsLngLat(hole, lng, lat));
}

function ringContainsLngLat(ring, lng, lat) {
  if (lat < ring.minLat - BOUNDARY_EPSILON || lat > ring.maxLat + BOUNDARY_EPSILON) {
    return false;
  }

  const testLng = lng + (Math.round((ring.centerLng - lng) / 360) * 360);
  if (testLng < ring.minLng - BOUNDARY_EPSILON || testLng > ring.maxLng + BOUNDARY_EPSILON) {
    return false;
  }

  const { points } = ring;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [lngI, latI] = points[i];
    const [lngJ, latJ] = points[j];

    if (pointOnSegment(testLng, lat, lngI, latI, lngJ, latJ)) {
      return true;
    }

    const crossesLat = (latI > lat) !== (latJ > lat);
    if (!crossesLat) continue;

    const intersectLng = ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI;
    if (testLng < intersectLng) inside = !inside;
  }
  return inside;
}

function pointOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length <= BOUNDARY_EPSILON) return false;

  const cross = ((px - ax) * dy) - ((py - ay) * dx);
  if (Math.abs(cross) > BOUNDARY_EPSILON * Math.max(1, length)) return false;

  const dot = ((px - ax) * dx) + ((py - ay) * dy);
  return dot >= -BOUNDARY_EPSILON && dot <= (length * length) + BOUNDARY_EPSILON;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [lngI, latI] = ring[i];
    const [lngJ, latJ] = ring[j];
    area += lngJ * latI - lngI * latJ;
  }
  return area / 2;
}

// ── City/Capital point layer ─────────────────────────────────────────────────
export function setupPointLayer(globe, worldCities, usData, options = {}) {
  const worldCitySource = options.cityDetail === 'capitals'
    ? worldCities.filter(c => c.type === 'Capital')
    : worldCities;
  const usCitySource = options.cityDetail === 'capitals'
    ? usData.filter(d => d.type === 'State Capital')
    : usData;
  htmlMarkersEnabled = options.htmlMarkers !== false; // 모듈 레벨 변수 업데이트
  const pointResolution = Number.isFinite(options.pointResolution)
    ? Math.max(4, Math.min(12, options.pointResolution))
    : 12;

  const points = [
    ...worldCitySource.map(c => ({
      lat   : c.lat,
      lng   : c.lon,
      color : c.type === 'Capital' ? CAPITAL_POINT_COLOR : MAJOR_CITY_POINT_COLOR,
      radius: c.type === 'Capital' ? CAPITAL_POINT_RADIUS : MAJOR_CITY_POINT_RADIUS,
      dotSizePx: c.type === 'Capital' ? CAPITAL_DOT_SIZE_PX : MAJOR_CITY_DOT_SIZE_PX,
      hitRadiusPx: c.type === 'Capital' ? CAPITAL_HIT_RADIUS_PX : MAJOR_CITY_HIT_RADIUS_PX,
      label : c.name,
      sub   : c.type === 'Capital' ? `Capital of ${c.country}` : `Major city · ${c.country}`,
      speech: `${c.name} in ${c.country}`,
      ref   : c, // 검색 매칭을 위해 원본 데이터 레퍼런스 유지
    })),
    ...usCitySource.map(d => ({
      lat   : d.lat,
      lng   : d.lon,
      color : d.type === 'State Capital' ? CAPITAL_POINT_COLOR : MAJOR_CITY_POINT_COLOR,
      radius: d.type === 'State Capital' ? CAPITAL_POINT_RADIUS : MAJOR_CITY_POINT_RADIUS,
      dotSizePx: d.type === 'State Capital' ? CAPITAL_DOT_SIZE_PX : MAJOR_CITY_DOT_SIZE_PX,
      hitRadiusPx: d.type === 'State Capital' ? CAPITAL_HIT_RADIUS_PX : MAJOR_CITY_HIT_RADIUS_PX,
      label : d.name,
      sub   : d.type === 'State Capital' ? `Capital of ${d.state}` : `Major city · ${d.state}`,
      speech: `${d.name} in ${d.state}`,
      ref   : d, // 검색 매칭을 위해 원본 데이터 레퍼런스 유지
    })),
  ];

  pointHitTargets = points;
  htmlElementsMode = htmlMarkersEnabled ? 'all' : 'none';
  setPointHitTestingEnabled(true);

  globe
    .htmlLat(d => d.lat)
    .htmlLng(d => d.lng)
    .htmlAltitude(CITY_POINT_ALTITUDE)
    .htmlElement(createCityDotElement)
    .htmlElementVisibilityModifier((el, isVisible) => {
      el.style.visibility = isVisible && isPointFacingCamera(globe, el.__cityPoint) ? 'visible' : 'hidden';
    })
    .htmlElementsData(htmlMarkersEnabled ? points : [])
    .pointsData(points)
    .pointLat(d => d.lat)
    .pointLng(d => d.lng)
    .pointColor(d => d.color)
    .pointAltitude(CITY_POINT_ALTITUDE)
    .pointRadius(getPointRadius) // 동적으로 조절되는 함수 적용
    .pointResolution(pointResolution);

  return points;
}

function markerIcon(color) {
  if (color === CAPITAL_POINT_COLOR) return '🔴';
  return '🔵';
}

function showPointTooltip(point, options = {}) {
  if (!point || !mouseMoved) {
    tooltip.hide();
    return;
  }

  const html = `<div class="tt-title">${markerIcon(point.color)} ${point.label}</div>
     <div class="tt-sub">${point.sub}</div>`;

  if (options.fixed) {
    tooltip.showPanel(html);
  } else {
    tooltip.show(mouseX, mouseY, html);
  }
}

function createCityDotElement(point) {
  const dot = document.createElement('span');
  dot.className = `city-dot ${point.color === CAPITAL_POINT_COLOR ? 'capital' : 'major'}`;
  if (point === searchHighlightedPoint) {
    dot.classList.add('searched');
  }
  dot.style.setProperty('--city-dot-color', point.color);
  dot.style.setProperty('--city-dot-size', `${point.dotSizePx}px`);
  dot.setAttribute('aria-hidden', 'true');
  dot.__cityPoint = point;
  cityDotElements.set(point, dot);
  return dot;
}

// htmlElementsData 바인딩을 필요한 경우에만 교체한다.
// 'all' 이 이미 떠 있는데 다시 바인딩하면 기존 엘리먼트가 재사용되어 클래스가 갱신되지 않으므로,
// 강조 표시는 applySearchDotHighlight() 로 따로 처리한다.
function setHtmlElementsMode(globe, mode, singlePoint = null) {
  if (mode === 'single') {
    globe.htmlElementsData(singlePoint ? [singlePoint] : []);
    htmlElementsMode = 'single';
    return;
  }

  if (htmlElementsMode === mode) return;
  globe.htmlElementsData(mode === 'all' ? pointHitTargets : []);
  htmlElementsMode = mode;
}

// 도시 마커 토글 시에도 바인딩 상태(htmlElementsMode)를 함께 갱신한다.
export function setCityMarkersVisible(globe, visible) {
  setHtmlElementsMode(globe, visible && htmlMarkersEnabled ? 'all' : 'none');
  applySearchDotHighlight();
}

// 이미 만들어진 마커 DOM 에 검색 강조 클래스를 직접 반영한다.
// (htmlElementsData 재바인딩만으로는 기존 엘리먼트가 재생성되지 않아 클래스가 붙지 않음)
function applySearchDotHighlight() {
  document.querySelectorAll('.city-dot.searched')
    .forEach(el => el.classList.remove('searched'));

  if (!searchHighlightedPoint) return;
  const dot = cityDotElements.get(searchHighlightedPoint);
  if (dot) dot.classList.add('searched');
}

// ── Label layer ──────────────────────────────────────────────────────────────
export function setupLabelLayer(globe, worldCities, usData) {
  const labels = [
    ...worldCities
      .filter(c => c.type === 'Capital')
      .map(c => ({ lat: c.lat, lng: c.lon, text: c.name, size: 0.38 })),
    ...usData
      .filter(d => d.type === 'State Capital')
      .map(d => ({ lat: d.lat, lng: d.lon, text: d.name, size: 0.28 })),
  ];

  globe
    .labelsData(labels)
    .labelLat(d => d.lat)
    .labelLng(d => d.lng)
    .labelText(d => d.text)
    .labelSize(d => d.size)
    .labelDotRadius(0.22)
    .labelColor(() => 'rgba(255,255,255,0.88)')
    .labelResolution(2)
    .labelAltitude(0.016);
}

export function highlightSearchPlace(globe, item) {
  // 1. 기존 강조 상태 초기화
  searchHighlightedCountry = null;
  searchHighlightedPoint = null;

  if (!item) {
    // 강조 해제 시 리렌더링 및 복원
    globe.polygonCapColor(capColor);
    globe.pointRadius(getPointRadius);
    setHtmlElementsMode(globe, htmlMarkersEnabled ? 'all' : 'none');
    applySearchDotHighlight();
    tooltip.hide();
    return;
  }

  const { type, ref } = item;

  if (type === 'Country' || type === 'US State' || (type === 'Region' && ref && ref.geometry)) {
    // 나라/주 강조
    searchHighlightedCountry = ref;
    
    // polygonCapColor 강제 갱신
    globe.polygonCapColor(capColor);
    
    // 이전 WebGL 포인트 강조 롤백
    globe.pointRadius(getPointRadius);
    
    // 가상의 나라 마커 포인트를 생성하여 searchHighlightedPoint에 할당하고 HTML 마커 렌더링!
    const countryMarkerPoint = {
      lat: item.target.lat,
      lng: item.target.lng,
      color: '#ffcc00', // 노란색 펄스 링
      dotSizePx: 0, // 실제 점은 보이지 않게 함
      label: getFeatureName(ref),
      sub: ref._usState ? 'US State' : 'Country',
      speech: getFeatureName(ref),
      ref: ref
    };
    searchHighlightedPoint = countryMarkerPoint;

    // 가상의 나라 마커 1개만 임시 활성화하여 노란색 화살표와 펄스 링 표시
    setHtmlElementsMode(globe, 'single', searchHighlightedPoint);
    applySearchDotHighlight();

    // 툴팁 고정 표시
    const name = getFeatureName(ref);
    const sub = ref._usState ? 'US State' : 'Country';
    const html = `<div class="tt-title">🌍 ${name}</div><div class="tt-sub">${sub}</div>`;
    tooltip.showPanel(html);
  } else if (type === 'Capital' || type === 'State Capital' || type === 'Major City') {
    // 도시 강조
    const point = pointHitTargets.find(p => p.ref === ref);
    if (point) {
      searchHighlightedPoint = point;
      
      // WebGL Point Radius 갱신
      globe.pointRadius(getPointRadius);
      
      // HTML 마커 갱신 (성능 설정에 맞춰 유연하게 렌더링)
      if (htmlMarkersEnabled) {
        // 전체 도시 마커가 이미 떠 있으면 그대로 두고, 클래스만 직접 토글한다
        setHtmlElementsMode(globe, 'all');
      } else {
        // 꺼져있는 상태면 강조할 단 하나의 도시 마커만 임시 활성화하여 펄스 링과 화살표 표시
        setHtmlElementsMode(globe, 'single', searchHighlightedPoint);
      }
      applySearchDotHighlight();

      // 툴팁 고정 표시
      const icon = point.color === CAPITAL_POINT_COLOR ? '🔴' : '🔵';
      const html = `<div class="tt-title">${icon} ${point.label}</div><div class="tt-sub">${point.sub}</div>`;
      tooltip.showPanel(html);
      return;
    }
  }

  // 강조 대상이 없는 항목(예: Europe 리전)이면 이전 강조 표시만 해제한다
  if (!searchHighlightedPoint) {
    globe.polygonCapColor(capColor);
    globe.pointRadius(getPointRadius);
    setHtmlElementsMode(globe, htmlMarkersEnabled ? 'all' : 'none');
    applySearchDotHighlight();
    tooltip.hide();
  }
}
