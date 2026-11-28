# Design notes

## Principles

* **Real geography first.** Terrain is the Copernicus DEM; roads, buildings and water are OpenStreetMap. Hand-made content goes *on top* of that (landmark models, rituals), at positions taken from OSM where possible.
* **Data-driven.** Places, hills, and later gates, barriers, schedules and announcements live in JSON under `data/` so they can be corrected without touching code, and so the logic can move to another engine (a possible Unreal Engine 5 port) unchanged.
* **No invented facts.** Uncertain details are `TODO-VERIFY` in the data, never confident numbers.
* **Respect.** No deity or sanctum rendering (the darshan moment fades to golden light), no violence, crime or weapons, no humour about rituals. A no-fly bubble over the temple (Phase 6).
* **Always runnable.** Every commit builds, passes tests and runs.

## Coordinates

`src/world/geo.ts`: an equirectangular local tangent plane around the temple (`data/world.json` → origin). 1 unit = 1 m, +X = east, −Z = north, +Y = metres above sea level (EGM2008). The error is under 0.3 % across the 20 km play area, which a unit test checks.

## World streaming

* The DEM is resampled to a 30 m local grid (`height.bin`, uint16 decimetres). `HeightField` samples it bicubically and applies **modifiers**:
  * `RoadNetwork`: each OSM way is resampled every 5 m and its height profile smoothed (40–60 m windows for roads, 10 m for steps), so the ghat roads climb evenly. Terrain under the carriageway is flattened to the profile and blended back over 10 m.
  * `Waters`: tanks and reservoirs get a level (20th percentile of the shore) and carve the terrain beneath them.
* **Tiles and chunks:** 2048 m tiles (32×32 grid, 64 m spacing) cover the whole map and are always loaded. Near the camera a tile "opens" into 4×4 chunks of 512 m at 4, 8 or 16 m spacing depending on distance. Skirts hide cracks between LOD levels.
* Chunk terrain is built in **Web Workers** (`terrain.worker.ts`), which load the same data, so the main thread never stalls. Roads, buildings, water and trees are built per chunk on the main thread within a per-frame time budget.
* Each chunk uses at most about 8 draw calls: terrain, one road mesh (all surfaces share a material, and a per-vertex attribute picks asphalt, paving, steps, dirt or rail), one building mesh (walls and roofs merged, with procedural windows in the shader), water, and up to four instanced tree meshes.

## Look (Phase 1, placeholder)

* Terrain colour is procedural: red-brown laterite soil, dry grass, dry-deciduous canopy (OSM woodland plus all land above about 200–300 m, as in the Seshachalam hills), red-brown quartzite or sandstone rock on steep slopes, and built-up ground from OSM land use.
* Vegetation: instanced low-poly broad-crowned trees, tall teak-like trees, bamboo clumps and scrub, placed off roads, water and buildings.
* Sky: the Preetham model with a solar position for Tirumala (13.7° N) in late November; the environment map is regenerated when the sun moves. The full day/night cycle comes in Phase 7.

## Graphics presets

`src/core/settings.ts`: Low, Medium, High and Ultra scale the pixel ratio, LOD distances, shadow map, tree density and radius, and the detail radius. Medium is the 60 fps target on a mid-range laptop GPU at 1080p.

## Planned architecture for later phases

* Physics: Rapier (`@dimforge/rapier3d-compat`) for the character controller and raycast vehicles, with three-mesh-bvh for fast queries against buildings. (These dependencies will be added in Phases 2 and 4, after confirming with the project owner.)
* Crowds, traffic and monkeys: a small ECS (bitecs), with instanced, LOD-ed and impostor rendering.
* Zones (no-vehicle areas, barefoot Mada streets, the no-fly bubble) in `data/zones.json`; gates in `data/barriers.json`; the temple day in `data/schedule.json`; PA lines in `data/announcements.json`.
