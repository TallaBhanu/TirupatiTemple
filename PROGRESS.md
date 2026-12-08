# Progress

## Phase status

| # | Phase | Status |
| --- | --- | --- |
| 1 | Terrain + map (real DEM + OSM, streaming, free-fly camera, Seven Hills labels) | **Done (28 Nov 2026)** |
| 2 | On foot: character controller, third-person camera, collisions, minimap | **Done (29 Nov 2026)** |
| 3 | Landmarks: temple complex, Mada streets, Pushkarini, queue complexes, Alipiri, footpaths | **Mostly done**: gopurams, vimana, Dhwajasthambham, granite walls, stepped Pushkarini, footpaths. Queue complexes are still OSM blocks |
| 4 | Vehicles + barriers (one-way ghat roads, boom barriers, no-vehicle zones) | **Done** (one car; traffic comes with Phase 8) |
| 5 | Drone view + recording | Partly: free drone camera (V); scripted promo-video recorder (tools/record-video.mjs) |
| 6 | Helicopter + eVTOL, temple no-fly bubble | — |
| 7 | Day/night, weather, lighting polish | — |
| 8 | Crowds, traffic, police, pujaris, monkeys, queues, temple schedule | — |
| 9 | Rituals: Pushkarini bath, darshan queue, laddu, coconut, Annaprasadam | — |
| 10 | Audio + announcements | — |
| 11 | UI polish, settings, performance pass | — |
| 12 | Festival mode, pilgrim's-journey quest | — |

## Update 29 Nov 2026: playable pilgrim, footpath, car, temple, videos

* **Map cropped** to the pilgrimage area: the Alipiri gate, both ghat roads, the Alipiri and Srivari Mettu footpaths, the Seven Hills and the Tirumala plateau up to Papavinasanam (13.628–13.724° N, 79.318–79.414° E; 10.4 × 10.7 km). Tirupati town is no longer in the play area.
* **A real person to play.** A rigged pilgrim in an off-white kurta (CC BY model, recoloured) walks and runs GTA-style relative to the camera, with motion-captured Mixamo clips. A rest-pose-aligned retargeter fixes the crossed-arms bug that the Golconda project also had: A-posed bodies no longer get their arms lowered twice. The follow camera orbits, zooms, never dips into terrain and stays under the footpath roof.
* **Alipiri footpath.** Every OSM "steps" way is real stairs (16 cm risers, 8,400+ steps) with granite treads, low sandstone side walls, a pillared roof (TODO-VERIFY which stretches are covered) and lamps. A step counter runs while you climb. Fellow pilgrims walk up and down; men rest sitting by the wall.
* **Statues** (CC BY models, positions from OSM where mapped): Garuda at the Alipiri circle, the giant Prasanna Anjaneya at the 7th mile (Anjanadri) by the footpath, and a Ganesha and two Anjaneya shrines on the steps (representative, TODO-VERIFY).
* **Temple architecture**, procedural in the Dravidian vocabulary: gopurams with a granite base (mouldings, pilasters, carved jambs) and stucco storeys lined with kutas, shalas, panjaras and figures in niches, topped by a barrel-vault crown with kudu gables and gold kalasams (Alipiri footpath gate, Gali Gopuram, Mahadwara Gopuram); the gilded three-tier Ananda Nilayam (exterior only); the Dhwajasthambham and Bali Peetham; granite temple walls with moulded bands and kuta parapets; the stepped Swami Pushkarini with its central mandapam; granite paving of the Mada streets.
* **Wildlife.** Herds of chital (spotted deer; antlers removed for does, coat painted in code) graze, wander and bolt from you; bonnet macaques sit on the footpath walls and the ghat-road parapets.
* **Car.** A Maruti WagonR with arcade physics (engine, brakes, engine braking, gravity on slopes, handbrake, rough ground off the road). **F** gets in and out. At the **Alipiri security checkpoint** you stop, a 2.5 s check runs and the boom lifts. Cars are stopped at the **temple zone** (boom barriers where roads enter it, with the message "Vehicles not allowed beyond this point") and kept off the footpaths. The ghat roads have black-and-yellow parapets on the valley side.
* **Realism.** Photo-scanned Poly Haven trees, shrubs and boulders near the camera with wind; grass; photographic ground textures near the camera (laterite soil, leaf litter, rock); procedural clouds; bloom on High/Ultra; light granite for stone architecture; terrain micro-relief below the 30 m DEM.
* **Places menu (1–9 or the Places button):** Alipiri footpath start, Gali Gopuram, giant Anjaneya, forest steps, drive from Alipiri, drive the hairpins, Mahadwara Gopuram, Swami Pushkarini, Akasa Ganga.
* **Tests:** 21 unit tests and 10 Playwright end-to-end tests: desktop load; iPad touch (joystick walks, map, places, car); walking and running with the right clips; climbing 20+ steps under the roof; deer bolting; the checkpoint (the closed boom stops the car, the check completes, the boom lifts, the car drives on); the temple no-vehicle zone; footpath closed to cars; drone, map and time; every place loads with no errors. The game is stepped with a fixed timestep (`window.__game.run`), so results don't depend on machine speed.
* **Promo videos:** `tools/record-video.mjs` renders scripted shots (`src/camera/shots.ts`) frame by frame; `tools/make-video.py` upscales them to 1080×1920, adds captions and a code-generated soundtrack, and encodes MP4.

### Known issues (this update)
* The Seven Hills label positions, the covered sections of the footpath, the statues' heights and the Ganesha/Anjaneya shrine positions on the steps are TODO-VERIFY.
* Queue complexes and most Tirumala buildings are still plain OSM blocks; the temple's inner courtyard is open from the air (no roofs over inner corridors).
* The software renderer here can't measure frame rate; please check on the iPad (Quality button). Defaults: Medium on laptops, pixel ratio capped on tablets.
* No traffic, audio in the game, or darshan queue yet (later phases).

## Phase 1: what's done

* **Real terrain.** `tools/fetch-dem.mjs` downloads the Copernicus GLO-30 tile, crops it to the play area (13.590–13.735° N, 79.290–79.470° E: 19.5 × 16.1 km, from Tirupati town and Tiruchanur up both ghat roads to the whole Tirumala plateau and the ridges around it), resamples it onto a 30 m local metric grid and writes `height.bin` plus a 16-bit PNG. Elevations run from 122 to 1145 m. The temple sits at **852 m** and Tirupati railway station at about 150 m, matching the real values.
* **Real map.** `tools/fetch-osm.mjs` pulls OSM through the OSM API (with an Overpass fallback) and writes 7,826 roads, paths and railway ways (with lanes, one-way flags and surfaces), 2,478 buildings (heights from tags where present, otherwise typed defaults, recorded as `hSrc`), 101 water features, 326 land-use areas and 991 named places.
* **Streaming.** 2048 m tiles are always loaded; near the camera they open into 512 m chunks with 4, 8 or 16 m terrain LOD and skirts. Terrain is built in Web Workers. Roads, buildings, water and trees are built per chunk within a frame budget and released when far away.
* **Roads** follow smoothed height profiles, so the ghat roads climb evenly; terrain is flattened under them. One merged mesh per chunk shows asphalt with white edge and centre lines, paving, granite plaza, stone steps, dirt and rail.
* **Buildings** are extruded OSM footprints, whitewashed or pastel, with procedural windows and shop fronts. **Water** (Swami Pushkarini, Gogarbham, Papavinasanam, Kumaradhara, Govindaraja Koneru and more) has a computed level, a carved bed and animated ripples.
* **Forest.** Instanced dry-deciduous trees, teak-like trees, bamboo clumps and scrub on the Seshachalam hills and in OSM woodland, kept off roads, water and buildings.
* **Sky.** A physically based daylight sky with the sun positioned for Tirumala in late November, sun shadows and an image-based environment. T advances the time.
* **Seven Hills.** All seven are named (English and Telugu) as 3D labels, on the minimap and on the full map, with a "which hill are you on" readout in the HUD.
* **Landmarks.** 29 places are defined in `data/landmarks.json`, and **26 resolve to real OSM features**. The rest use flagged fallbacks.
* **UI.** Free-fly camera, location HUD (place, hill, altitude, ground and AGL, lat/lon, heading, time), place-name banners, rotating minimap, full map with click-to-fly, label declutter and terrain-occlusion dimming, number-key bookmarks, F3 debug panel, and Low/Medium/High/Ultra presets.
* **Tests.** 21 Vitest unit tests (projection accuracy, height field, road flattening and grade, ribbon and terrain winding, water carving, landmark matching, data-file checks, real-DEM elevation sanity) and a Playwright smoke test (load, fly 10 s, open and close the map, jump to places, no console errors). All pass.

## How to try it

**Online (iPad, phone or desktop):** https://claude.ai/artifact/SXsqzx147XxcFrz57dD8eb (private to the owner until shared). On touch screens: left stick to walk (push far to run) or drive, drag the view to look, and buttons for Run, Car, Drone, Map, Places, Time, Quality and Credits. Rebuild the hosted copy with `npm run build:artifact` (writes `dist/artifact.html` and `dist/artifact-files.json`).

**Locally:**

```bash
npm install
npm run dev          # open http://localhost:5173
```

Click the view to capture the mouse, then fly with **W A S D**, go up and down with **Space** and **C**, and hold **Shift** for speed. Press **M** for the map (click anywhere to fly there), **1–9** to jump to places, **T** to change the time, **G** for graphics presets and **F3** for stats.

## Measured

* Medium preset, temple area at 80 m above ground: about 120 draw calls and 1.3 M triangles; full streaming completes with an empty queue.
* fps could not be measured meaningfully here: the container has no GPU, so Chromium uses software rendering (about 10 fps). **Please check fps on your laptop with F3.** The performance pass is Phase 11.

## Known issues / limitations

* **Sparse buildings in Tirupati town.** OSM maps only about 2,500 buildings in the area. The plateau is well covered, but most town blocks are empty ground. Options for later: procedural infill along residential streets (flagged as procedural), or newer data if OSM improves.
* The DEM is a surface model at 30 m, so cliffs and narrow gorges (Chakra Theertham, the Akasa Ganga falls) are softened, and some forest canopy shows as gentle bumps.
* The temple complex is still a plain OSM block: gopurams, vimana and mandapams are Phase 3.
* Labels show through terrain (dimmed when occluded) rather than being hidden.
* Shadows cover only about 220 m around the camera on Medium (cascaded shadows come in Phase 7).
* The vendored `Sky` regenerates the environment map when the time changes by more than 15 minutes, which causes a short hitch.
* Overpass mirrors were unreliable from the build environment, so the importer uses the OSM API by default.

## TODO-VERIFY (please check)

**Seven Hills positions.** The hills have traditional rather than surveyed extents. Only Venkatadri (the temple hill) is placed with confidence. The game snaps each label to the highest DEM point near a placeholder coordinate in `data/hills.json`:

* Narayanadri: placed north of the temple, near what the game's notes link to Narayanagiri / Srivari Padalu.
* Anjanadri: placed near Akasa Ganga and Japali. OSM also has a land-use area named "Anjanadri".
* Seshadri, Garudadri, Neeladri, Vrushabhadri: placeholder positions only.

**Landmarks with no OSM match** (fallback coordinates in `data/landmarks.json`):

* Akhilandam: placed between the Mahadwara Gopuram and the Bedi Anjaneya temple.
* Kalyana Katta (main tonsure complex).
* Chakra Theertham.

**Landmarks matched in OSM but worth a second look:**

* Srivari Museum ↔ OSM "Sri Venkateswara Museum".
* Srivari Padalu: OSM has two features with this name, about 4 km apart; the one nearer the temple is used.
* Srivari Mettu: matched to an OSM "Foot Path" attraction 2.5 km from the guessed fallback.
* Papavinasanam ↔ "Papavinasanam dam"; Akasa Ganga ↔ "Akasaganga" (dam). Confirm that these mark the theerthams.

**Other:**

* The info-card texts in `data/landmarks.json` need review against TTD sources.
* Building heights are defaults for roughly 98 % of buildings (OSM has no height tags). Real heights are needed for landmarks in Phase 3.
* The number of hairpin bends on each ghat road is not hard-coded anywhere; the geometry comes from OSM as mapped.

## Next (Phase 2: on foot)

1. **Decision needed:** add Rapier (`@dimforge/rapier3d-compat`, about 2 MB WASM) for the character controller, and later the raycast vehicles, as the spec plans. A lighter option is a custom capsule-vs-heightfield controller plus three-mesh-bvh against building meshes; it is smaller but needs more hand-written physics for Phase 4.
2. A third-person character (placeholder capsule-person) with walk, jog and run, stairs and slopes, collision with terrain and OSM buildings, and an orbit/follow camera.
3. The free-fly camera stays as a debug mode (a key toggle).
4. Extend the smoke test with "walk 10 s".

## Installable app (PWA) and full re-test — 2026-12-08
- Installable on iPhone/Android from the browser (Add to Home Screen): web manifest, icons, iOS tags,
  service worker that caches the whole game (~20 MB) so it plays offline after the first visit.
  Hosted by GitHub Pages via `.github/workflows/pages.yml` (needs Settings → Pages → Source: GitHub Actions once).
- Phone layouts: compact landscape controls; portrait shows a "turn sideways" hint with a tidy 2-column menu.
- Fixes found by testing: camera popped above the footpath roof on steep steps (Gali Gopuram);
  6 m pedestrian temple streets left wall-like banks (now graded over 8 m); a short fade after jumping
  to a place hides ground that is still streaming in.
- Tests: `npm test` (21 unit), `npm run test:smoke` (10 e2e, dev server), `npm run test:app`
  (11 e2e on the production build: install files, offline, iPhone layout, every touch button,
  every place, car by joystick, portrait, all 4 promo videos). All pass.
