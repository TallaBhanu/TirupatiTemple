// Roads and footpaths from OpenStreetMap: a spatial index, smoothed longitudinal height profiles
// (so the ghat roads climb evenly instead of following 30 m DEM noise), terrain flattening
// under the carriageway, and ribbon meshes with lane markings.

import * as THREE from 'three';
import type { HeightField, HeightModifier } from './heightfield';

export interface RoadData {
  kind: 'road' | 'path' | 'rail' | 'aerialway';
  cls: string;
  pts: [number, number][];
  width: number;
  lanes?: number;
  oneway?: number;
  name?: string;
  ref?: string;
  surface?: string;
  bridge?: boolean;
  tunnel?: boolean;
  id?: number;
}

export interface Road extends RoadData {
  /** Resampled centreline (x, z) and smoothed height (y). */
  sx: Float32Array; sz: Float32Array; sy: Float32Array;
  /** Cumulative distance along the road at each sample. */
  sd: Float32Array;
  index: number;
}

const STEP = 5; // resample spacing (m)
const CELL = 24; // spatial hash cell (m): small cells keep per-query segment counts low in dense town

export class RoadNetwork implements HeightModifier {
  readonly roads: Road[] = [];
  private grid = new Map<number, number[]>(); // cell → flat list of (road index, segment index) pairs

  constructor(data: RoadData[], hf: HeightField) {
    for (const d of data) {
      if (d.kind === 'aerialway' || d.tunnel) continue;
      const r = this.build(d, hf);
      if (r) this.roads.push(r);
    }
    this.index();
  }

  private build(d: RoadData, hf: HeightField): Road | null {
    const xs: number[] = [], zs: number[] = [], ds: number[] = [];
    let dist = 0;
    for (let i = 0; i < d.pts.length - 1; i++) {
      const [ax, az] = d.pts[i], [bx, bz] = d.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const n = Math.max(1, Math.ceil(len / STEP));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        xs.push(ax + (bx - ax) * t); zs.push(az + (bz - az) * t); ds.push(dist + len * t);
      }
      dist += len;
    }
    const last = d.pts[d.pts.length - 1];
    xs.push(last[0]); zs.push(last[1]); ds.push(dist);
    if (xs.length < 2) return null;
    const n = xs.length;
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = hf.demHeight(xs[i], zs[i]);
    // Smooth the profile: wider window for motor roads, narrow for steps (keep the climb).
    const win = d.kind === 'road' ? (d.cls.startsWith('trunk') || d.cls.startsWith('primary') ? 60 : 40) : d.cls === 'steps' ? 10 : 20;
    let sy = raw;
    if (d.bridge) {
      // Bridges: straight line between the end heights.
      sy = new Float32Array(n);
      for (let i = 0; i < n; i++) sy[i] = raw[0] + (raw[n - 1] - raw[0]) * (ds[i] / Math.max(1, dist));
    } else {
      const half = Math.max(1, Math.round(win / STEP / 2));
      for (let pass = 0; pass < 3; pass++) {
        const next = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          let s = 0, c = 0;
          for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) { s += sy[k]; c++; }
          next[i] = s / c;
        }
        // Keep the end points anchored so junctions line up.
        next[0] = raw[0] * 0.5 + next[0] * 0.5; next[n - 1] = raw[n - 1] * 0.5 + next[n - 1] * 0.5;
        sy = next;
      }
    }
    return { ...d, sx: Float32Array.from(xs), sz: Float32Array.from(zs), sy, sd: Float32Array.from(ds), index: this.roads.length };
  }

  private index() {
    const tmp = new Map<number, number[]>();
    this.roads.forEach((r, ri) => {
      const reach = r.width / 2 + blendOf(r);
      for (let s = 0; s < r.sx.length - 1; s++) {
        const x0 = Math.min(r.sx[s], r.sx[s + 1]) - reach, x1 = Math.max(r.sx[s], r.sx[s + 1]) + reach;
        const z0 = Math.min(r.sz[s], r.sz[s + 1]) - reach, z1 = Math.max(r.sz[s], r.sz[s + 1]) + reach;
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
          for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
            const k = key(cx, cz);
            let l = tmp.get(k); if (!l) tmp.set(k, (l = []));
            l.push(ri, s);
          }
      }
    });
    for (const [k, l] of tmp) { this.grid.set(k, l); }
  }

  /** Nearest road segment to (x, z) within its reach. */
  nearest(x: number, z: number, filter?: (r: Road) => boolean) {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return null;
    let best: { road: Road; seg: number; t: number; dist: number; y: number } | null = null;
    for (let i = 0; i < l.length; i += 2) {
      const r = this.roads[l[i]], s = l[i + 1];
      if (filter && !filter(r)) continue;
      const ax = r.sx[s], az = r.sz[s], bx = r.sx[s + 1], bz = r.sz[s + 1];
      const dx = bx - ax, dz = bz - az;
      const L2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t - x, pz = az + dz * t - z;
      const d = Math.sqrt(px * px + pz * pz);
      // Prefer motor roads over paths when overlapping (paths often run along road edges).
      const score = d - (r.kind === 'road' ? 1.5 : 0);
      if (!best || score < best.dist - (best.road.kind === 'road' ? 1.5 : 0)) {
        best = { road: r, seg: s, t, dist: d, y: r.sy[s] + (r.sy[s + 1] - r.sy[s]) * t };
      }
    }
    return best;
  }

  influence(x: number, z: number): [number, number] | null {
    const n = this.nearest(x, z);
    if (!n) return null;
    const hw = n.road.width / 2 + 0.75;
    const blend = blendOf(n.road);
    if (n.dist > hw + blend) return null;
    if (n.road.bridge) return null;
    const w = n.dist <= hw ? 1 : 1 - smooth((n.dist - hw) / blend);
    return [n.y - 0.2, w]; // terrain sits just under the ribbon (polygonOffset is unreliable with log depth)
  }

  /** Height of the road surface (the drawn ribbon) at (x, z), or null when not on a road/path. */
  surfaceHeight(x: number, z: number): number | null {
    const n = this.nearest(x, z, (r) => r.cls !== 'steps');
    if (!n || n.dist > n.road.width / 2) return null;
    const k = surfaceKind(n.road);
    return n.y + (k === SURFACE.asphalt ? 0.16 : k === SURFACE.rail ? 0.14 : 0.1);
  }

  /** Builds one ribbon mesh for every road sample range whose midpoint lies inside the rectangle. */
  buildMeshes(x0: number, z0: number, x1: number, z1: number, mat: THREE.Material): THREE.Object3D | null {
    const rb = new Ribbon();
    for (const r of this.roads) {
      if (r.cls === 'steps') continue; // real stairs are built by footpath.ts
      // Quick reject by bounds.
      let inside = false;
      for (let i = 0; i < r.sx.length; i += 4) if (r.sx[i] >= x0 - 50 && r.sx[i] <= x1 + 50 && r.sz[i] >= z0 - 50 && r.sz[i] <= z1 + 50) { inside = true; break; }
      if (!inside) continue;
      let run: number[] = [];
      const flush = () => { if (run.length >= 2) rb.add(r, run, surfaceKind(r)); run = []; };
      for (let s = 0; s < r.sx.length - 1; s++) {
        const mx = (r.sx[s] + r.sx[s + 1]) / 2, mz = (r.sz[s] + r.sz[s + 1]) / 2;
        const inRect = mx >= x0 && mx < x1 && mz >= z0 && mz < z1;
        if (inRect) { if (!run.length) run.push(s); run.push(s + 1); }
        else flush();
      }
      flush();
    }
    const g = rb.geometry();
    if (!g) return null;
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return mesh;
  }
}

// How far the terrain is graded to meet the road. Wide pedestrian streets (the temple streets) need
// gentle shoulders too: with a footpath's 2.5 m, a street on an embankment left a wall-like bank.
function blendOf(r: RoadData) { return r.kind === 'road' ? 10 : r.kind === 'rail' ? 6 : r.cls === 'pedestrian' ? 8 : 2.5; }
function smooth(t: number) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }
function key(cx: number, cz: number) { return (cx + 4096) * 8192 + (cz + 4096); }

/** Surface kinds understood by the road shader (materials.ts). */
export const SURFACE = { asphalt: 0, paving: 1, plaza: 2, steps: 3, dirt: 4, rail: 5 } as const;

export function surfaceKind(r: RoadData): number {
  const unpaved = r.surface === 'unpaved' || r.surface === 'dirt' || r.surface === 'ground' || r.surface === 'gravel' || r.cls === 'track';
  if (r.kind === 'rail') return SURFACE.rail;
  if (r.cls === 'steps') return SURFACE.steps;
  if (r.kind === 'path') return r.cls === 'pedestrian' ? SURFACE.plaza : unpaved ? SURFACE.dirt : SURFACE.paving;
  return unpaved ? SURFACE.dirt : SURFACE.asphalt;
}

/** Accumulates road strips. uv: x = across (-1..1), y = metres along. rinfo: lanes, oneway, surface kind. */
class Ribbon {
  pos: number[] = []; uv: number[] = []; info: number[] = []; idx: number[] = [];
  add(r: Road, run: number[], kind: number) {
    const hw = r.width / 2;
    const base = this.pos.length / 3;
    const lanes = r.lanes ?? (r.kind === 'road' ? (r.width >= 9.5 ? 4 : r.width >= 6 ? 2 : 1) : 0);
    // Motor roads sit a few cm above footpaths so overlapping strips don't flicker.
    const lift = kind === SURFACE.asphalt ? 0.16 : kind === SURFACE.rail ? 0.14 : 0.1;
    for (let k = 0; k < run.length; k++) {
      const s = run[k];
      const a = Math.max(0, s - 1), b = Math.min(r.sx.length - 1, s + 1);
      let tx = r.sx[b] - r.sx[a], tz = r.sz[b] - r.sz[a];
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const y = r.sy[s] + lift;
      this.pos.push(r.sx[s] + nx * hw, y, r.sz[s] + nz * hw, r.sx[s] - nx * hw, y, r.sz[s] - nz * hw);
      this.uv.push(-1, r.sd[s], 1, r.sd[s]);
      const o = r.oneway ? 1 : 0;
      this.info.push(lanes, o, kind, lanes, o, kind);
      if (k > 0) {
        const i = base + (k - 1) * 2;
        this.idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3); // counter-clockwise seen from above
      }
    }
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('rinfo', new THREE.Float32BufferAttribute(this.info, 3));
    const n = new Float32Array(this.pos.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
