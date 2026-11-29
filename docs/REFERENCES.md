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

## 3D models, animations and textures

Every asset, with author, source link and licence, is listed in `assets/manifest.json` and shown in the game (press K or tap Credits). Summary:

* CC BY 4.0 (Sketchfab): Indian Man with Red Clothes (pankhkhan): the pilgrim and other men; Sareewoman (dk8026854); Deer Animations (j_mali); Giant orange Hanuman statue (pksa-don); Garuda 3D Model (aakash Chetty); Ganesh British Museum (Francesco Coldesina); 2013 Suzuki WagonR (BHP3D); Low poly monkey (iRahulRajput); Basic Human Male: Mixamo motion-capture clips (enzinogenie); Orang Sultan BERJALAN (p155421).
* MIT: three.js example animations (Xbot clips, Mixamo-sourced).
* CC0 (Poly Haven): trees, shrubs, boulders, rocks, diya lantern; textures asphalt_02, forest_leaves_02, granite_tile, terrain_red_01, rock_wall_08, red_sandstone_wall, dry_ground_rocks, red_laterite_soil_stones, rock_boulder_dry, brown_mud_dry.

## Audio

The promo-video soundtracks are synthesised in code (`tools/make-video.py`: tanpura drone, temple bells, birdsong, forest air, engine, soft percussion). No recorded audio is used.
