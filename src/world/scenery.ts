// Near-camera scenery: photo-scanned Poly Haven trees, shrubs and sandstone boulders (CC0)
// streamed in a ring around the camera, plus swaying grass tufts. Beyond the ring the cheap
// low-poly forest (vegetation.ts) takes over; inside it the low-poly trees are hidden.

import * as THREE from 'three';
import { loadGltf } from '../core/assets';
import type { World } from './world';
import type { Preset } from '../core/settings';
import { vnoise } from './heightfield';

export const wind = { value: 0 };
/** Shared with the low-poly tree material so it hides its trees inside the near ring. */
export const nearRing = { center: new THREE.Vector3(), radius: { value: 0 } };

const TREES = ['island_tree_01', 'island_tree_02', 'jacaranda_tree', 'tree_small_02'];
const SHRUBS = ['shrub_02', 'shrub_03', 'shrub_04'];
const ROCKS = ['namaqualand_boulder_02', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05', 'rock_07', 'rock_09'];
const CELL = 64;

interface Part { geo: THREE.BufferGeometry; mat: THREE.Material }
interface Model { parts: Part[]; height: number }
interface Item { m: string; x: number; y: number; z: number; ry: number; s: number }

function addWind(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec3 wp = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      #else
      vec3 wp = vec3(0.0);
      #endif
      float h = max(position.y, 0.0);
      float sw = sin(uWind * 1.3 + wp.x * 0.11 + wp.z * 0.07 + position.x * 0.8) * 0.5 + sin(uWind * 2.9 + position.z * 1.7) * 0.25;
      transformed.x += sw * 0.035 * h; transformed.z += sw * 0.025 * h;`);
  };
  mat.customProgramCacheKey = () => 'wind-leaves';
}

function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Scenery {
  readonly group = new THREE.Group();
  private models: Record<string, Model> = {};
  private meshes: Record<string, THREE.InstancedMesh[]> = {};
  private cells = new Map<string, Item[]>();
  private lastCenter = new THREE.Vector3(1e9, 0, 1e9);
  private grass: THREE.InstancedMesh | null = null;
  private grassCenter = new THREE.Vector3(1e9, 0, 1e9);
  private radius = 260;
  private grassRadius = 38;
  private grassCount = 9000;
  private occupied: (x: number, z: number) => boolean;

  constructor(private world: World, preset: Preset) {
    this.group.name = 'scenery';
    this.setPreset(preset);
    const buildings = world.buildings;
    const grid = new Map<string, typeof buildings>();
    for (const b of buildings) { const k = `${Math.floor(b.cx / 64)},${Math.floor(b.cz / 64)}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(b); }
    this.occupied = (x, z) => {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const b of grid.get(`${Math.floor(x / 64) + dx},${Math.floor(z / 64) + dz}`) ?? []) if (Math.abs(b.cx - x) < b.r + 3 && Math.abs(b.cz - z) < b.r + 3) return true;
      return false;
    };
  }

  setPreset(p: Preset) {
    this.radius = Math.min(420, Math.max(160, p.treeRadius * 0.3));
    this.grassRadius = p.treeDensity > 250 ? 55 : p.treeDensity > 150 ? 40 : 26;
    this.grassCount = p.grassCount ?? (p.treeDensity > 250 ? 22000 : p.treeDensity > 150 ? 12000 : 5000);
    if (p.sceneryRadius) this.radius = p.sceneryRadius;
    nearRing.radius.value = this.radius - 20;
    this.lastCenter.set(1e9, 0, 1e9); this.grassCenter.set(1e9, 0, 1e9);
    if (this.grass) { this.group.remove(this.grass); this.grass.dispose(); this.grass = null; }
  }

  async load() {
    await Promise.all([...TREES, ...SHRUBS, ...ROCKS].map(async (n) => {
      const g = await loadGltf(`models/env/${n}`);
      if (!g) return;
      g.scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      const box = new THREE.Box3();
      g.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // Quantised attributes can't hold baked transforms: expand to float first.
        const geo = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(mesh.geometry.attributes)) {
          const ba = a as THREE.BufferAttribute;
          const f = new Float32Array(ba.count * ba.itemSize);
          for (let i = 0; i < ba.count; i++) for (let c = 0; c < ba.itemSize; c++) f[i * ba.itemSize + c] = ba.getComponent(i, c);
          geo.setAttribute(k, new THREE.BufferAttribute(f, ba.itemSize));
        }
        if (mesh.geometry.index) geo.setIndex(mesh.geometry.index.clone());
        geo.applyMatrix4(mesh.matrixWorld);
        geo.computeBoundingBox(); box.union(geo.boundingBox!);
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        if (mat.alphaTest > 0 || mat.transparent) {
          mat.transparent = false; mat.alphaTest = Math.max(mat.alphaTest, 0.45); mat.side = THREE.DoubleSide;
          // Seshachalam dry-deciduous leaves: a little more olive than the scans.
          mat.color.multiply(new THREE.Color('#d7d2a6'));
          addWind(mat);
        }
        if (/boulder|rock_0/.test(n)) mat.color.multiply(new THREE.Color('#e4c3a6')); // red-brown quartzite / sandstone
        if (mat.metalness > 0.5) mat.metalness = 0.1;
        parts.push({ geo, mat });
      });
      this.models[n] = { parts, height: box.max.y - box.min.y };
    }));
  }

  /** Deterministic scatter for one 64 m cell. */
  private cell(cx: number, cz: number): Item[] {
    const k = `${cx},${cz}`;
    const hit = this.cells.get(k);
    if (hit) return hit;
    const w = this.world, hf = w.hf;
    const r = mulberry((cx * 73856093) ^ (cz * 19349663) ^ 0x5eed);
    const out: Item[] = [];
    const nrm = { x: 0, y: 0, z: 0 };
    const tries = 26;
    for (let i = 0; i < tries; i++) {
      const x = cx * CELL + r() * CELL, z = cz * CELL + r() * CELL;
      if (!hf.inBounds(x, z)) continue;
      const [osmWood, urban, road] = w.land.sample(x, z);
      if (road > 0.04) continue;
      const dem = hf.demHeight(x, z);
      const wood = Math.max(osmWood, Math.min(1, Math.max(0, (dem - 190) / 130)) * 0.8) * (1 - urban * 0.7);
      const patch = 0.5 + 0.5 * vnoise(x / 90, z / 90);
      hf.normal(x, z, nrm, 3);
      if (w.waters.bodyAt(x, z)) continue;
      const rn = w.roads.nearest(x, z);
      if (rn && rn.dist < rn.road.width / 2 + (rn.road.cls === 'steps' ? 3.2 : 2.5)) continue;
      if (this.occupied(x, z)) continue;
      const pick = r();
      const y = hf.height(x, z);
      if (nrm.y < 0.8 || pick < 0.12) {
        // Rocky ground and outcrops: red-brown boulders.
        if (r() < (nrm.y < 0.8 ? 0.7 : 0.35)) out.push({ m: ROCKS[Math.floor(r() * ROCKS.length)], x, y: y - 0.3, z, ry: r() * 6.28, s: 0.6 + r() * 1.6 });
        continue;
      }
      if (r() > wood * (0.45 + 0.7 * patch) + 0.08) continue;
      if (pick < 0.42) out.push({ m: SHRUBS[Math.floor(r() * SHRUBS.length)], x, y: y - 0.1, z, ry: r() * 6.28, s: 0.7 + r() * 0.8 });
      else out.push({ m: TREES[Math.floor(r() * TREES.length)], x, y: y - 0.25, z, ry: r() * 6.28, s: 0.55 + r() * 0.55 });
    }
    this.cells.set(k, out);
    return out;
  }

  update(cam: THREE.Vector3, _budget = 4) {
    wind.value += 1 / 60;
    nearRing.center.copy(cam);
    if (Math.hypot(cam.x - this.lastCenter.x, cam.z - this.lastCenter.z) > 30 || Math.abs(cam.y - this.lastCenter.y) > 200) this.rebuild(cam);
    if (Math.hypot(cam.x - this.grassCenter.x, cam.z - this.grassCenter.z) > this.grassRadius * 0.3) this.rebuildGrass(cam);
  }

  private rebuild(cam: THREE.Vector3) {
    this.lastCenter.copy(cam);
    const agl = cam.y - this.world.hf.height(cam.x, cam.z);
    const R = agl > 400 ? 0 : this.radius;
    nearRing.radius.value = R ? R - 20 : 0;
    const lists: Record<string, Item[]> = {};
    const c0x = Math.floor((cam.x - R) / CELL), c1x = Math.floor((cam.x + R) / CELL), c0z = Math.floor((cam.z - R) / CELL), c1z = Math.floor((cam.z + R) / CELL);
    if (R) for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      for (const it of this.cell(cx, cz)) {
        const d = Math.hypot(it.x - cam.x, it.z - cam.z);
        if (d > R) continue;
        if (/^shrub/.test(it.m) && d > R * 0.6) continue;
        (lists[it.m] ??= []).push(it);
      }
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const [name, model] of Object.entries(this.models)) {
      const items = lists[name] ?? [];
      let ims = this.meshes[name];
      if (!ims || ims[0].instanceMatrix.count < items.length) {
        ims?.forEach((im) => { this.group.remove(im); im.dispose(); });
        const cap = Math.max(64, Math.ceil(items.length * 1.5));
        ims = this.meshes[name] = model.parts.map((pt) => {
          const im = new THREE.InstancedMesh(pt.geo, pt.mat, cap);
          im.castShadow = !/shrub/.test(name); im.receiveShadow = true;
          im.frustumCulled = false;
          this.group.add(im);
          return im;
        });
      }
      for (const im of ims) {
        items.forEach((it, i) => { q.setFromAxisAngle(up, it.ry); m4.compose(p.set(it.x, it.y, it.z), q, s.setScalar(it.s)); im.setMatrixAt(i, m4); });
        im.count = items.length;
        im.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private rebuildGrass(cam: THREE.Vector3) {
    this.grassCenter.copy(cam);
    const w = this.world, hf = w.hf;
    if (!this.grass) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = wind;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float sway = sin(uWind * 1.6 + ip.x * 0.21 + ip.z * 0.17) * 0.6 + sin(uWind * 2.7 + ip.x * 0.5) * 0.25;
          transformed.x += sway * 0.5 * position.y * position.y; transformed.z += sway * 0.25 * position.y * position.y;`);
      };
      mat.customProgramCacheKey = () => 'grass';
      this.grass = new THREE.InstancedMesh(tuft(), mat, this.grassCount);
      this.grass.frustumCulled = false; this.grass.receiveShadow = true;
      this.group.add(this.grass);
    }
    const agl = cam.y - hf.height(cam.x, cam.z);
    const r = mulberry(Math.floor(cam.x) * 31 + Math.floor(cam.z));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    const R = agl > 60 ? 0 : this.grassRadius;
    for (let i = 0; i < this.grassCount * 2 && n < this.grassCount && R; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
      // Snap to a world grid so tufts don't swim as the ring moves.
      const x = Math.round((cam.x + Math.cos(a) * d) * 2) / 2 + (vnoise(i, 1) - 0.5) * 0.4, z = Math.round((cam.z + Math.sin(a) * d) * 2) / 2 + (vnoise(1, i) - 0.5) * 0.4;
      const [, urban, road] = w.land.sample(x, z);
      if (road > 0.02 || urban > 0.5) continue;
      if (vnoise(x / 6, z / 6) < 0.32) continue; // bare patches
      const rn = w.roads.nearest(x, z);
      if (rn && rn.dist < rn.road.width / 2 + 0.4) continue;
      if (w.waters.bodyAt(x, z)) continue;
      q.setFromAxisAngle(up, (x * 13.7 + z * 7.1) % 6.28);
      const sc = 0.6 + vnoise(x / 3, z / 3) * 0.9;
      m4.compose(p.set(x, hf.height(x, z) - 0.02, z), q, s.set(sc, sc, sc));
      this.grass!.setMatrixAt(n++, m4);
    }
    this.grass!.count = n;
    this.grass!.instanceMatrix.needsUpdate = true;
  }

  get stats() { return Object.fromEntries(Object.entries(this.meshes).map(([k, v]) => [k, v[0].count])); }
}

function tuft() {
  const pos: number[] = [], col: number[] = [];
  const r = mulberry(9);
  const base = new THREE.Color('#4f5a22'), tip = new THREE.Color('#b9b26a');
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2, lean = 0.15 + r() * 0.35, h = 0.3 + r() * 0.4, wd = 0.03 + r() * 0.02;
    const ox = (r() - 0.5) * 0.25, oz = (r() - 0.5) * 0.25;
    const cx = Math.cos(a), sz = Math.sin(a), px = -sz * wd, pz = cx * wd;
    const p0 = [ox - px, 0, oz - pz], p1 = [ox + px, 0, oz + pz];
    const p2 = [ox + cx * lean * h * 0.5 + px * 0.6, h * 0.55, oz + sz * lean * h * 0.5 + pz * 0.6];
    const p3 = [ox + cx * lean * h * 0.5 - px * 0.6, h * 0.55, oz + sz * lean * h * 0.5 - pz * 0.6];
    const p4 = [ox + cx * lean * h, h, oz + sz * lean * h];
    for (const p of [p0, p1, p2, p0, p2, p3, p3, p2, p4]) { pos.push(...p); const c = base.clone().lerp(tip, p[1] / h); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3);
  return g;
}
