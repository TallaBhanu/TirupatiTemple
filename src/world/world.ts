// The streamed world: 2048 m tiles (coarse terrain) that open into 4×4 chunks of 512 m
// (terrain LOD 4/8/16 m) near the camera; chunks also carry roads, buildings, water and trees.
// Building work is spread over frames with a time budget so streaming never hitches.

import * as THREE from 'three';
import { HeightField } from './heightfield';
import { RoadNetwork, type RoadData } from './roads';
import { prepareBuildings, buildBuildingMesh, type Building, type BuildingData } from './buildings';
import { Waters, pointInPoly as pointIn, polyArea as polyAreaB, type WaterData } from './water';
import { LandCover, type LanduseData } from './landcover';
import { createTerrainMaterial, buildTerrainGeometry, terrainGeometryFromArrays, type TerrainArrays } from './terrain';
import { buildVegetation, makeTreeGeometries, type TreeGeoms } from './vegetation';
import { createFacadeMaterial, createRoadMaterial, createTreeMaterial, createWaterMaterial } from './materials';
import { resolveHills, resolveLandmarks, type Hill, type Place, type Poi } from './landmarks';
import type { Preset } from '../core/settings';

const CHUNK = 512;
const TILE = 2048;

interface Chunk {
  cx: number; cz: number; x0: number; z0: number;
  lod: number; // cells per side currently built (0 = none)
  pendingLod: number; // cells per side requested from a worker (0 = none)
  terrain: THREE.Mesh | null;
  detail: THREE.Group | null; detailWanted: boolean;
  trees: THREE.Object3D | null; treesWanted: boolean; treeDensity: number;
  buildings: Building[];
}
interface Tile { tx: number; tz: number; x0: number; z0: number; mesh: THREE.Mesh | null; open: boolean; chunks: Chunk[] }

async function json<T>(url: string, fallback: T): Promise<T> {
  try { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as T; }
  catch (e) { console.warn(`[world] ${url} unavailable (${e}); continuing without it`); return fallback; }
}

export class World {
  readonly group = new THREE.Group();
  hf!: HeightField;
  roads!: RoadNetwork;
  waters!: Waters;
  land!: LandCover;
  buildings: Building[] = [];
  landmarks: Place[] = [];
  hills: Hill[] = [];
  pois: Poi[] = [];
  roadData: RoadData[] = [];
  waterData: WaterData[] = [];
  stats = { tiles: 0, chunks: 0, chunksDetailed: 0, treeChunks: 0, queue: -1, near: -1 };

  private tiles: Tile[] = [];
  private chunkMap = new Map<string, Chunk>();
  private terrainMat!: THREE.MeshStandardMaterial;
  private roadMat = createRoadMaterial();
  private facade = createFacadeMaterial();
  private waterMat = createWaterMaterial();
  private treeMat = createTreeMaterial();
  private treeGeoms: TreeGeoms = makeTreeGeometries();
  private buildingGrid = new Map<string, Building[]>();
  private workers: Worker[] = [];
  private inflight = 0;
  private nextJob = 1;
  private pending = new Map<number, { chunk: Chunk; cells: number }>();

  constructor(public preset: Preset) {
    this.group.name = 'world';
  }

  async load(onProgress: (msg: string) => void) {
    const base = './data/world/';
    onProgress('Loading terrain (Copernicus GLO-30)…');
    // The artifact build sets window.__heightFile (static hosts that refuse .bin get a .wasm copy).
    const heightFile = (window as unknown as { __heightFile?: string }).__heightFile ?? 'height.bin';
    this.startWorkers(new URL(base, location.href).href, heightFile);
    this.hf = await HeightField.load(base, heightFile);
    onProgress('Loading OpenStreetMap data…');
    const [roads, buildings, water, landuse, pois] = await Promise.all([
      json<RoadData[]>(base + 'roads.json', []), json<BuildingData[]>(base + 'buildings.json', []),
      json<WaterData[]>(base + 'water.json', []), json<LanduseData[]>(base + 'landuse.json', []), json<Poi[]>(base + 'pois.json', []),
    ]);
    this.roadData = roads; this.waterData = water; this.pois = pois;
    onProgress(`Building road network (${roads.length} ways)…`);
    this.roads = new RoadNetwork(roads, this.hf);
    this.waters = new Waters(water, this.hf);
    this.hf.addModifier(this.roads); // roads first: ties go to roads (dam crests)
    this.hf.addModifier(this.waters);
    onProgress('Rasterising land cover…');
    this.land = new LandCover(this.hf.meta, landuse, roads, water);
    this.terrainMat = createTerrainMaterial(this.land);
    onProgress(`Placing ${buildings.length} buildings…`);
    this.buildings = prepareBuildings(buildings, this.hf);
    for (const b of this.buildings) {
      const k = `${Math.floor(b.cx / CHUNK)},${Math.floor(b.cz / CHUNK)}`;
      let l = this.buildingGrid.get(k); if (!l) this.buildingGrid.set(k, (l = [])); l.push(b);
    }
    this.landmarks = resolveLandmarks(this.hf.meta.origin, pois, this.hf);
    this.hills = resolveHills(this.hf.meta.origin, this.hf);
    this.createTiles();
  }

  private workersStarted = 0;
  private startWorkers(absBase: string, heightFile: string) {
    this.workersStarted = performance.now();
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e) => this.onWorker(e.data);
        // If a host blocks module workers (or one crashes), fall back to building on the main thread.
        w.onerror = (e) => { console.warn('[world] terrain worker failed; using the main thread', e.message); this.dropWorkers(); };
        w.postMessage({ type: 'init', base: absBase, heightFile });
        this.workers.push(w);
      } catch (e) { console.warn('[world] workers unavailable, building terrain on the main thread', e); break; }
    }
  }

  private workersReady = 0;
  private dropWorkers() {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    for (const { chunk } of this.pending.values()) chunk.pendingLod = 0;
    this.pending.clear();
    this.inflight = 0;
  }

  private onWorker(m: { type: string; id?: number; message?: string } & Partial<TerrainArrays>) {
    if (m.type === 'ready') { this.workersReady++; return; }
    if (m.type === 'error') { console.warn('[world] terrain worker error:', m.message); this.dropWorkers(); return; }
    if (m.type !== 'built' || !m.id) return;
    this.inflight--;
    const job = this.pending.get(m.id);
    this.pending.delete(m.id);
    if (!job) return;
    const c = job.chunk;
    if (c.pendingLod !== job.cells) return; // superseded or disposed
    c.pendingLod = 0;
    this.applyChunkTerrain(c, terrainGeometryFromArrays(m as TerrainArrays), job.cells);
  }

  private createTiles() {
    const m = this.hf.meta;
    const tx0 = Math.floor(m.minX / TILE), tx1 = Math.floor((m.maxX - 1) / TILE);
    const tz0 = Math.floor(m.minZ / TILE), tz1 = Math.floor((m.maxZ - 1) / TILE);
    for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
      const t: Tile = { tx, tz, x0: tx * TILE, z0: tz * TILE, mesh: null, open: false, chunks: [] };
      for (let i = 0; i < TILE / CHUNK; i++) for (let j = 0; j < TILE / CHUNK; j++) {
        const cx = tx * (TILE / CHUNK) + i, cz = tz * (TILE / CHUNK) + j;
        const x0 = cx * CHUNK, z0 = cz * CHUNK;
        if (x0 + CHUNK < m.minX || x0 > m.maxX || z0 + CHUNK < m.minZ || z0 > m.maxZ) continue;
        const c: Chunk = { cx, cz, x0, z0, lod: 0, pendingLod: 0, terrain: null, detail: null, detailWanted: false, trees: null, treesWanted: false, treeDensity: 0, buildings: this.buildingGrid.get(`${cx},${cz}`) ?? [] };
        t.chunks.push(c); this.chunkMap.set(`${cx},${cz}`, c);
      }
      this.tiles.push(t);
    }
    // Coarse tiles are cheap: build them all up-front so the whole map is visible at once.
    for (const t of this.tiles) this.buildTile(t);
  }

  private buildTile(t: Tile) {
    const g = buildTerrainGeometry(this.hf, t.x0, t.z0, TILE, 32);
    t.mesh = new THREE.Mesh(g, this.terrainMat);
    t.mesh.receiveShadow = true;
    this.group.add(t.mesh);
  }

  /** Rough building-footprint test (used by the vegetation scatterer to keep trees off roofs). */
  private occupied = (x: number, z: number) => {
    const l = this.buildingGrid.get(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`);
    if (!l) return false;
    for (const b of l) if (Math.abs(b.cx - x) < b.r + 2 && Math.abs(b.cz - z) < b.r + 2) return true;
    return false;
  };

  /** Call once per frame. Streams chunks around `focus` within a per-frame time budget. */
  update(focus: THREE.Vector3, budgetMs = 6) {
    const p = this.preset;
    const L = p.lodScale;
    const altitude = Math.max(0, focus.y - this.hf.height(focus.x, focus.z));
    // From high up, near detail matters less: push LOD rings outwards a little but skip trees.
    const lodDist = (d: number) => d * L * (1 + Math.min(1.5, altitude / 1500));
    type Job = { pri: number; run: () => void };
    const jobs: Job[] = [];
    const dist = (x0: number, z0: number, size: number) => {
      const dx = Math.max(x0 - focus.x, 0, focus.x - (x0 + size));
      const dz = Math.max(z0 - focus.z, 0, focus.z - (z0 + size));
      return Math.hypot(dx, dz);
    };
    let detailed = 0, treeChunks = 0, activeChunks = 0, near = 0;
    for (const t of this.tiles) {
      const td = dist(t.x0, t.z0, TILE);
      const wantOpen = td < lodDist(1400);
      if (wantOpen) {
        let allReady = true;
        for (const c of t.chunks) {
          const d = dist(c.x0, c.z0, CHUNK);
          const want = d < lodDist(450) ? 128 : d < lodDist(1000) ? 64 : 32;
          if (c.lod !== want) {
            if (!c.lod) allReady = false;
            if (c.pendingLod !== want) jobs.push({ pri: d - (c.lod ? 0 : 10000), run: () => this.buildChunkTerrain(c, want) });
          }
          activeChunks++;
          const wantDetail = d < p.detailRadius;
          const wantTrees = d < p.treeRadius && altitude < 1200 && p.treeDensity > 0;
          if (wantDetail && !c.detail) jobs.push({ pri: d + 50, run: () => this.buildDetail(c) });
          if (!wantDetail && c.detail && d > p.detailRadius + 300) this.disposeDetail(c);
          if (wantTrees && (!c.trees || c.treeDensity !== p.treeDensity)) jobs.push({ pri: d + 150, run: () => this.buildTrees(c) });
          if (!wantTrees && c.trees && (d > p.treeRadius + 250 || altitude >= 1300)) this.disposeTrees(c);
          // Chunks around the focus still missing their terrain or ground detail (what you'd see as holes).
          if (d < 300 && (c.lod !== want || (wantDetail && !c.detail))) near++;
          if (c.detail) detailed++;
          if (c.trees) treeChunks++;
        }
        if (allReady && !t.open) { t.open = true; if (t.mesh) t.mesh.visible = false; }
        if (!t.open && td < 300) near++; // still showing the coarse whole-tile mesh near the focus
        if (t.open) for (const c of t.chunks) if (c.terrain) c.terrain.visible = true;
      } else if (t.open || t.chunks.some((c) => c.terrain)) {
        if (t.mesh) t.mesh.visible = true;
        t.open = false;
        for (const c of t.chunks) if (c.terrain) c.terrain.visible = false;
        if (td > lodDist(1400) + 400) for (const c of t.chunks) this.disposeChunk(c);
      }
    }
    jobs.sort((a, b) => a.pri - b.pri);
    const start = performance.now();
    let done = 0;
    for (const j of jobs) {
      if (done > 0 && performance.now() - start > budgetMs) break;
      j.run(); done++;
    }
    this.stats = { tiles: this.tiles.length, chunks: activeChunks, chunksDetailed: detailed, treeChunks, queue: jobs.length - done + this.pending.size, near };
  }

  /** True when nothing is waiting to be built (used by tests and the loading screen). */
  get idle() { return this.stats.queue === 0; } // -1 until the first update
  /** True when the ground around the focus is fully built (farther chunks may still be streaming). */
  get nearReady() { return this.stats.near === 0; }

  private buildChunkTerrain(c: Chunk, cells: number) {
    // Give workers 20 s to load their data; if none is ready by then, build here instead.
    if (this.workers.length && !this.workersReady && performance.now() - this.workersStarted > 20000) this.dropWorkers();
    if (this.workers.length) {
      if (this.inflight >= this.workers.length * 3) return; // back-pressure: try again next frame
      const id = this.nextJob++;
      c.pendingLod = cells;
      this.pending.set(id, { chunk: c, cells });
      this.inflight++;
      this.workers[id % this.workers.length].postMessage({ type: 'build', id, x0: c.x0, z0: c.z0, size: CHUNK, cells });
      return;
    }
    this.applyChunkTerrain(c, buildTerrainGeometry(this.hf, c.x0, c.z0, CHUNK, cells), cells);
  }

  private applyChunkTerrain(c: Chunk, g: THREE.BufferGeometry, cells: number) {
    const tile = this.tiles.find((t) => t.chunks.includes(c));
    if (c.terrain) { c.terrain.geometry.dispose(); c.terrain.geometry = g; }
    else {
      c.terrain = new THREE.Mesh(g, this.terrainMat);
      c.terrain.receiveShadow = true;
      c.terrain.visible = !!tile?.open;
      this.group.add(c.terrain);
    }
    c.lod = cells;
  }

  private buildDetail(c: Chunk) {
    const grp = new THREE.Group();
    const x1 = c.x0 + CHUNK, z1 = c.z0 + CHUNK;
    const r = this.roads.buildMeshes(c.x0, c.z0, x1, z1, this.roadMat); if (r) grp.add(r);
    const b = buildBuildingMesh(c.buildings, this.facade); if (b) grp.add(b);
    const w = this.waters.buildMeshes(c.x0, c.z0, x1, z1, this.waterMat); if (w) grp.add(w);
    c.detail = grp; c.detailWanted = true;
    this.group.add(grp);
  }

  private buildTrees(c: Chunk) {
    this.disposeTrees(c);
    const seed = (c.cx * 73856093) ^ (c.cz * 19349663);
    c.trees = buildVegetation({ hf: this.hf, land: this.land, roads: this.roads, waters: this.waters, occupied: this.occupied }, this.treeGeoms, this.treeMat, c.x0, c.z0, CHUNK, this.preset.treeDensity, seed) ?? new THREE.Group();
    c.treeDensity = this.preset.treeDensity;
    this.group.add(c.trees);
  }

  private disposeTrees(c: Chunk) {
    if (!c.trees) return;
    c.trees.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    this.group.remove(c.trees); c.trees = null;
  }

  private disposeDetail(c: Chunk) {
    if (!c.detail) return;
    c.detail.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    this.group.remove(c.detail); c.detail = null;
  }

  private disposeChunk(c: Chunk) {
    c.pendingLod = 0;
    if (c.terrain) { c.terrain.geometry.dispose(); this.group.remove(c.terrain); c.terrain = null; c.lod = 0; }
    this.disposeDetail(c); this.disposeTrees(c);
  }

  setPreset(p: Preset) { this.preset = p; }

  /** Marks buildings whose footprint covers a motor road as canopies lifted 4.8 m above the road. */
  raiseCanopiesOverRoads() {
    let n = 0;
    for (const b of this.buildings) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const [x, z] of b.pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
      let over = false;
      for (let x = x0; x <= x1 && !over; x += 2) for (let z = z0; z <= z1 && !over; z += 2) {
        const r = this.roads.nearest(x, z, (rr) => rr.kind === 'road' && rr.width >= 5);
        if (r && r.dist < 0.8 && pointIn(x, z, b.pts)) over = true;
      }
      if (over) {
        // Long, thin shelters (covered queue lines) follow the slope in reality; a flat box can't,
        // so leave those out rather than float them.
        const len = Math.hypot(x1 - x0, z1 - z0), area = Math.abs(polyAreaB(b.pts));
        if (len > 45 && area / len < len / 6) { b.drop = true; continue; }
        b.canopy = true; b.minH = Math.max(b.minH ?? 0, 4.8); b.h = Math.max(b.h, 6.2); n++;
      }
    }
    if (this.buildings.some((b) => b.drop)) this.removeWhere((b) => !!b.drop);
    return n;
  }

  private removeWhere(f: (b: Building) => boolean) {
    this.buildings = this.buildings.filter((b) => !f(b));
    for (const [k, l] of this.buildingGrid) this.buildingGrid.set(k, l.filter((b) => !f(b)));
    for (const c of this.chunkMap.values()) c.buildings = c.buildings.filter((b) => !f(b));
  }

  /** Drops OSM building footprints that overlap hand-placed landmarks (statue bases, gopurams). */
  removeBuildingsNear(circles: { x: number; z: number; r: number }[]) {
    const hit = (b: Building) => circles.some((c) => Math.hypot(b.cx - c.x, b.cz - c.z) < c.r + b.r * 0.5);
    const removed = this.buildings.filter(hit);
    if (!removed.length) return 0;
    this.buildings = this.buildings.filter((b) => !hit(b));
    for (const [k, l] of this.buildingGrid) this.buildingGrid.set(k, l.filter((b) => !hit(b)));
    for (const c of this.chunkMap.values()) c.buildings = c.buildings.filter((b) => !hit(b));
    return removed.length;
  }
}
