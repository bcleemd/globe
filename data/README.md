# PJ_Globe Data

This directory contains the local map and city data required by the static globe app.

## Files

| File | Source | Notes |
|------|--------|-------|
| `countries.geojson` | Natural Earth 110m Admin-0 Countries | Country borders used for globe polygons |
| `countries-low.geojson` | Derived from `countries.geojson` | Simplified startup LOD country borders used for the initial render |
| `us-states.geojson` | US Census TIGER/Line or Natural Earth Admin-1 | US state border polygons |
| `world-cities.json` | Curated project data | World capitals and major cities |
| `us-states-data.json` | `Py_Map/US_States_Data.json` | US state capitals and major cities |

When any data file changes, increment `version` in `../cache-manifest.json` and `CACHE_VERSION` in `../service-worker.js` so older browser caches are removed.
