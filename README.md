# Tirumala 2026

A peaceful, open-world, third-person exploration game set in present-day Tirumala–Tirupati (Andhra Pradesh, India), built in the browser with TypeScript, Vite and three.js. Think "GTA-style freedom, but devotional": you can drive the ghat roads, walk the footpaths, bathe in the Swami Pushkarini, join the darshan queue and fly over the Seven Hills. There is no combat, crime or weapons.

The world is built from **real data**: Copernicus GLO-30 elevation for the terrain and OpenStreetMap for the roads, buildings, water and land use. See [PROGRESS.md](PROGRESS.md) for what works today and what comes next.

> **Status: Phase 1 (terrain + map).** You can fly freely over the real terrain and the OSM-derived town, ghat roads and plateau, with the Seven Hills and landmarks labelled. Walking, vehicles, landmarks in full detail, rituals and crowds come in later phases.

## Run it

```bash
npm install
npm run dev            # → http://localhost:5173
```

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check and build a static site into `dist/` (`npm run preview` serves it) |
| `npm test` | Unit tests (Vitest) |
| `npm run test:smoke` | Browser smoke test (Playwright): loads the game, flies ~10 s, opens the map, fails on console errors |
| `npm run data` | Rebuild the map data from the DEM and OSM (see below) |
| `node tools/report-landmarks.mjs` | Show how each landmark resolves against OSM (and which are still `TODO-VERIFY`) |

## Controls (Phase 1)

| Key | Action |
| --- | --- |
| Click | Capture the mouse to look around (drag to look if pointer lock is refused) |
| W A S D / arrows | Fly |
| Space or E / C or Q | Up / down |
| Shift | 4× speed; the mouse wheel changes the base speed |
| M | Full map (click to fly there, wheel to zoom, drag to pan) |
| 1–9 | Jump to: temple, Pushkarini, Vaikuntam Queue Complex I, Alipiri, Gali Gopuram, Kapila Theertham, Govindaraja Swamy temple, Papavinasanam, Silathoranam |
| T | Advance the time of day by 1.5 h |
| G | Cycle graphics presets (Low / Medium / High / Ultra) |
| L | Toggle labels · F3 debug panel · H help |

See [docs/CONTROLS.md](docs/CONTROLS.md) for the planned full control scheme.

## Map data pipeline

```
data/world.json  ──►  tools/fetch-dem.mjs  ──►  public/data/world/height.bin + height.json  (30 m grid)
                                              data/derived/height16.png               (16-bit heightmap)
                 ──►  tools/fetch-osm.mjs  ──►  public/data/world/roads|buildings|water|landuse|pois.json
```

* `data/world.json` holds the play-area bounding box and the local origin (the temple). 1 unit = 1 metre, +X = east, −Z = north.
* The DEM tile is downloaded from the Copernicus DEM on AWS Open Data and cached in `data/raw/` (git-ignored, 45 MB).
* OSM data comes from the main OpenStreetMap API in 72 tiles (or from Overpass with `OSM_SOURCE=overpass`). A dated snapshot of the raw tiles is committed as `data/raw/osm-api-snapshot.tgz`, so `npm run data` works offline. To download fresh data, delete `data/raw/osm-api/` and run `OSM_REFRESH=1 npm run data`.
* **Editable data** lives in `data/`: `landmarks.json` (names, Telugu names, info cards, OSM name patterns, fallback positions) and `hills.json` (the Seven Hills). Edit them and reload; no code changes needed.

## Project layout

```
src/core      input, graphics presets
src/world     geo projection, height field, roads, buildings, water, land cover, terrain, vegetation, sky, streaming
src/camera    free-fly camera (follow cam, drone cam and recording come in later phases)
src/ui        HUD, labels, minimap + full map
data/         editable game data (landmarks, hills, world bounds)
tools/        DEM + OSM import scripts, landmark report
tests/unit    Vitest · tests/smoke  Playwright
docs/         REFERENCES.md, DESIGN.md, CONTROLS.md
```

Empty folders for later phases (`src/player`, `src/vehicles`, `src/npc`, `src/rituals`, `src/audio`) are filled in as those phases land.

## Respect

The game never renders the main deity or the sanctum interior, has no violence or crime mechanics, and treats rituals respectfully. Uncertain facts about the real temple are marked `TODO-VERIFY` instead of being invented; see the list in [PROGRESS.md](PROGRESS.md).

## Data credits

* Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA.
* Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0).

Full list: [docs/REFERENCES.md](docs/REFERENCES.md).
