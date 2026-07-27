# excavation-site-manager

A lightweight GIS-style tool for recording archaeological finds during excavation,
built around the coordinate conventions archaeologists actually use in the field.

## What it does

- Configurable excavation grid (letter+number squares, e.g. `C4`), metric cell size.
- Click anywhere on the grid to log a find: depth, stratigraphic unit, material type,
  free-text description. Coordinates are auto-converted to site-wide X/Y in meters —
  the same logic as a Total Station record.
- Site map view color-codes finds by stratigraphic unit, with per-layer visibility
  toggles.
- List view for filtering and reviewing all recorded finds.

## Data in / data out

| Input | Output |
|---|---|
| Grid click position (square + offset) | Auto-computed X/Y coordinates in meters |
| Depth, stratigraphic unit, material, description | Find record (persisted) |
| Layer visibility toggles | Filtered map view |

## Why this data model (not a generic GIS)

Off-the-shelf GIS software (QGIS, ArcGIS) is powerful but heavy for a small
excavation season or teaching dig — it requires training and setup most small teams
don't have budget for. This tool mirrors the recording convention archaeologists
already use on paper/Excel (square + coordinates + stratigraphic unit) instead of
asking them to learn a general-purpose GIS.

## Run it

```bash
npm create vite@latest excavation-site-manager -- --template react
cd excavation-site-manager && npm install lucide-react
# copy this file into src/ExcavationSiteManager.jsx, import + render it in App.jsx
```

Replace `window.storage.*` with `localStorage` or a real backend for standalone use.
For a multi-user field team, a real backend (e.g. Supabase/Firebase) is recommended
so multiple recorders can log finds concurrently.

## Stack

React, `lucide-react` icons, raw SVG grid rendering, inline CSS-in-JS.

## Companion project

Pairs with [`artifact-catalog`](../artifact-catalog) — finds recorded here can be
cross-referenced by coordinate/square in the catalog entry for a full object record.
