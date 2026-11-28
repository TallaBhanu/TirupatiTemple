# References and sources

Every external source used by the game is listed here. Facts about the temple that have not been checked against a reliable source are marked `TODO-VERIFY` in the data files and listed in [PROGRESS.md](../PROGRESS.md).

## Geographic data

| Data | Source | Licence | Used for |
| --- | --- | --- | --- |
| Elevation | Copernicus DEM GLO-30, tile `Copernicus_DSM_COG_10_N13_00_E079_00_DEM`, from the AWS Open Data registry: `https://copernicus-dem-30m.s3.amazonaws.com/` | © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. Free of charge for any use, worldwide (Copernicus DEM licence). | Terrain height field (`tools/fetch-dem.mjs`). It is a *surface* model (includes canopy and roofs), so the game smooths single-pixel spikes. Vertical datum: EGM2008. |
| Roads, footpaths, railway, buildings, water, land use, named places | OpenStreetMap, via the OSM API `https://api.openstreetmap.org/api/0.6/map` (snapshot of 28 Nov 2026 in `data/raw/osm-api-snapshot.tgz`). The importer can also use Overpass (`https://overpass-api.de`, `https://overpass.kumi.systems`). | © OpenStreetMap contributors, ODbL 1.0 (`https://www.openstreetmap.org/copyright`) | Everything in `public/data/world/*.json` except `height.*` |

Landmark positions are taken from the OSM feature named in the debug panel (F3) or listed by `node tools/report-landmarks.mjs`. Where OSM had no match, the fallback coordinate in `data/landmarks.json` is an approximation and is marked `TODO-VERIFY`.

## Software

| Library | Licence | Use |
| --- | --- | --- |
| three.js 0.170 (`https://threejs.org`) | MIT | Rendering; `Sky` (Preetham daylight model) from `three/examples/jsm/objects/Sky.js` |
| geotiff.js 2.1 | MIT | Reading the Copernicus Cloud-Optimised GeoTIFF in the import tool |
| Vite 5, TypeScript 5, Vitest 2, Playwright | MIT / Apache-2.0 | Build and tests |

## Textual information

The short info-card texts in `data/landmarks.json` are general descriptions written for the game. They have not yet been checked line by line against Tirumala Tirupati Devasthanams (TTD) publications and should be reviewed (`TODO-VERIFY`). Recommended references for that review:

* TTD official website: `https://www.tirumala.org` (temple, sevas, places on the hill)
* TTD publications on the history of the temple and the Seven Hills

## Audio and art assets

None yet. All geometry and materials in Phase 1 are procedural (see `assets/manifest.json`). Only CC0/CC-BY or self-made assets will be added, each listed in the manifest with its source and licence.
