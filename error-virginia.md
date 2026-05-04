# Virginia hover yellow-globe issue analysis

## Symptom

- When the mouse is over the US state of Virginia, Virginia itself is highlighted yellow as expected.
- At the same time, the whole globe appears covered by a translucent yellow layer.
- The issue is visually specific to Virginia during hover.

## Short conclusion

Virginia is not treated specially in the application code.

The likely root cause is invalid geometry in `data/us-states.geojson`: the Virginia `MultiPolygon` contains a zero-area polygon whose points are all collinear. Our custom hit-test index filters this bad ring out, but the original unsanitized GeoJSON is still passed into `globe.polygonsData()`. When Virginia is hovered, `polygonCapColor()` applies the yellow hover fill to the whole Virginia feature, including the degenerate polygon. globe.gl/three-globe then tries to create a cap mesh from that invalid polygon and can produce an oversized/invalid translucent yellow surface.

## Evidence

### 1. There is no Virginia-specific app logic

In `js/layers.js`, hover color is only selected by object identity and `_usState`.

```js
const capColor = f => {
  if (f === hovered) return f._usState ? US_STATE_HOVER_FILL : COUNTRY_HOVER_FILL;
  return f._usState ? US_STATE_BASE_FILL : COUNTRY_BASE_FILL;
};
```

So Virginia gets the same treatment as every other US state.

### 2. Virginia has a degenerate polygon

`data/us-states.geojson` has Virginia as a `MultiPolygon` with 3 polygon entries. The second polygon is:

```json
[
  [
    [-76.016553, 37.95325],
    [-75.994645, 37.95325],
    [-76.043938, 37.95325],
    [-76.016553, 37.95325]
  ]
]
```

All points have the same latitude `37.95325`, so this is not a real area. It is a line encoded as a polygon.

Measured values:

| Feature | Polygon index | Ring index | Points | Area | BBox height |
|---------|---------------|------------|--------|------|-------------|
| Virginia | 1 | 0 | 4 | `0` | `0` |

This is invalid for polygon fill rendering.

### 3. Maryland has the same shared bad line

The same collinear zero-area polygon also exists in Maryland:

```json
[
  [
    [-75.994645, 37.95325],
    [-76.016553, 37.95325],
    [-76.043938, 37.95325],
    [-75.994645, 37.95325]
  ]
]
```

This suggests the bad geometry is a source data artifact around the Virginia/Maryland coastal boundary, not an intentional Virginia-specific app behavior.

### 4. Hit-testing already filters this out, rendering does not

The custom hit-test path calls `indexRing()` and rejects zero-area rings:

```js
const area = ringArea(points);
if (Math.abs(area) < 1e-9) {
  return null;
}
```

That protects hover detection. However, rendering still uses the original feature object:

```js
globe.polygonsData(polygonFeatures)
```

So the renderer still receives Virginia's invalid zero-area polygon.

## Why the whole globe turns yellow

US state base fill is transparent:

```js
const US_STATE_BASE_FILL = 'rgba(0,0,0,0)';
```

This means the bad Virginia cap geometry is mostly invisible until Virginia becomes the hovered feature. On hover, the entire Virginia feature switches to:

```js
const US_STATE_HOVER_FILL = 'rgba(255,210,80,0.55)';
```

If globe.gl/three-globe triangulates the degenerate polygon incorrectly, the generated cap mesh can span a much larger surface than the intended small line. Because the hover fill is translucent yellow, that invalid mesh appears like a yellow sheet over the globe.

## What is probably not the root cause

- **Not Virginia-specific application logic**: no code branches on `Virginia`.
- **Not primarily a color issue**: color only makes the invalid mesh visible.
- **Not primarily an altitude/parallax issue**: altitude can create alignment error, but it does not explain why only Virginia triggers a whole-globe translucent sheet.
- **Not the disabled thick border path layer**: `COUNTRY_BORDER_PATHS_ENABLED = false`, and the symptom is tied to US state hover fill.

## Recommended fix direction

Do not solve this by changing color, opacity, or altitude.

The safer fix is to sanitize polygon geometry before passing it to `globe.polygonsData()`:

1. Clone GeoJSON features before rendering.
2. Remove any polygon whose outer ring has near-zero area.
3. Remove any hole ring whose area is near zero.
4. If a `MultiPolygon` loses all polygons after filtering, drop that feature from rendering/hit-test.
5. Use the sanitized feature list for both rendering and hit-testing.

This keeps Virginia hover behavior normal while preventing invalid cap geometry from reaching globe.gl.

## Minimal expected code-level change

Add a render-data sanitization step near the point where `allPolygons` is built in `js/main.js` or inside `setupPolygonLayer()` before calling:

```js
globe.polygonsData(polygonFeatures)
```

The sanitization should use the same basic rule already present in `indexRing()`:

```js
Math.abs(ringArea(points)) >= 1e-9
```

but apply it to the actual GeoJSON passed to the renderer, not only to the custom hit-test index.

## Fix options

### Option A - Runtime sanitization before rendering

Add a sanitizer in `js/layers.js` or `js/main.js` and pass only sanitized polygons to `globe.polygonsData()`.

Recommended behavior:

1. For every `Polygon`, keep it only if the outer ring has non-zero area.
2. For every `MultiPolygon`, remove polygon members whose outer ring has near-zero area.
3. Remove zero-area hole rings too.
4. Preserve feature properties such as `name`, `id`, `_usState`.
5. Use the sanitized feature objects for rendering and hit-testing so `hovered` object identity still matches `polygonCapColor()`.

Pros:

- Robust against future bad source data.
- Does not require editing vendor/source GeoJSON by hand.
- Keeps the rule close to the rendering bug it prevents.

Cons:

- Slightly more code.
- Must preserve object identity carefully, because hover uses `f === hovered`.

Implementation sketch:

```js
function sanitizePolygonFeatures(features) {
  return features
    .map(feature => {
      const geometry = sanitizeGeometry(feature.geometry);
      return geometry ? { ...feature, geometry } : null;
    })
    .filter(Boolean);
}

function sanitizeGeometry(geometry) {
  if (!geometry) return null;

  if (geometry.type === 'Polygon') {
    const polygon = sanitizePolygonCoordinates(geometry.coordinates);
    return polygon ? { ...geometry, coordinates: polygon } : null;
  }

  if (geometry.type === 'MultiPolygon') {
    const coordinates = geometry.coordinates
      .map(sanitizePolygonCoordinates)
      .filter(Boolean);
    return coordinates.length ? { ...geometry, coordinates } : null;
  }

  return geometry;
}

function sanitizePolygonCoordinates(polygon) {
  const [outerRing, ...holes] = polygon;
  if (!isValidAreaRing(outerRing)) return null;

  return [
    outerRing,
    ...holes.filter(isValidAreaRing),
  ];
}

function isValidAreaRing(ring) {
  return Array.isArray(ring) &&
    ring.length >= 4 &&
    Math.abs(rawRingArea(ring)) >= 1e-9;
}
```

Important: if this sanitizer creates cloned feature objects, use those cloned objects consistently everywhere:

```js
const allPolygons = sanitizePolygonFeatures([...countryFeats, ...usStates.features]);
const polygonLayer = setupPolygonLayer(globe, allPolygons);
```

The toggles should also use the same sanitized country/state arrays, not the original arrays.

### Option B - Edit `data/us-states.geojson`

Remove the known bad polygon entries directly from the local data file.

Known bad entries:

| Feature | Geometry type | Polygon index | Coordinates |
|---------|---------------|---------------|-------------|
| Maryland | `MultiPolygon` | `0` | `[[-75.994645,37.95325],[-76.016553,37.95325],[-76.043938,37.95325],[-75.994645,37.95325]]` |
| Virginia | `MultiPolygon` | `1` | `[[-76.016553,37.95325],[-75.994645,37.95325],[-76.043938,37.95325],[-76.016553,37.95325]]` |

After editing:

- Maryland should keep its real polygon member.
- Virginia should keep its coastal island polygon and main land polygon.
- The zero-area line polygon should be removed from both features.
- `cache-manifest.json` size and cache version must be updated.

Pros:

- Very small runtime code change, possibly none.
- Fixes the source data artifact directly.

Cons:

- Manual GeoJSON edits are easy to get wrong.
- If data is replaced later, the bug can return.
- Only fixes the known Maryland/Virginia bad rings, not future degenerate polygons.

### Option C - Combine both

Best practical fix:

1. Add runtime sanitization before rendering.
2. Optionally clean the current `data/us-states.geojson` too.

This gives immediate data cleanliness and future-proof runtime safety.

## Recommended implementation

Use Option A first.

The app already has robust ring validation in the custom hit-test path, which is why hover detection does not select Virginia globally. The missing piece is applying the same class of validation to render data before it reaches globe.gl.

Implementation plan:

1. Add `sanitizePolygonFeatures()` in `js/layers.js`.
2. Call it at the start of `setupPolygonLayer()`.
3. Build `hitTester` from the sanitized list.
4. Call `globe.polygonsData(sanitizedFeatures)`.
5. In `setFeatures(nextFeatures)`, sanitize again and update both `hitTester` and `globe.polygonsData()`.
6. Update `js/main.js` toggles only if object identity becomes inconsistent.
7. Bump `cache-manifest.json`, `service-worker.js`, and `js/data-loader.js` cache version.

Expected result:

- Virginia hover highlights only Virginia.
- No full-globe translucent yellow overlay.
- Maryland remains safe if hovered.
- Future zero-area polygons in country/state data do not reach globe.gl fill triangulation.

