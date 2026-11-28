// Water bodies from OSM: temple tanks, reservoirs/dams, ponds (flat polygons) and streams.
// Each area gets a level (low percentile of the DEM along its shore) and carves the terrain
// beneath it so the surface reads as water and not as a decal.

import * as THREE from 'three';
import type { HeightField, HeightModifier } from './heightfield';

export interface WaterData { kind: 'area' | 'line'; cls: string; pts: [number, number][]; name?: string; width?: number; intermittent?: boolean; id?: number }

export interface WaterBody { pts: [number, number][]; level: number; name?: string; cls: string; x0: number; z0: number; x1: number; z1: number; area: number }

const CELL = 128;

export class Waters implements HeightModifier {
  readonly bodies: WaterBody[] = [];
  readonly streams: WaterData[] = [];
  private grid = new Map<number, number[]>();

  constructor(data: WaterData[], hf: HeightField) {
    for (const d of data) {
      if (d.kind === 'line') { this.streams.push(d); continue; }
      if (d.pts.length < 3 || d.cls === 'swimming_pool') continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      const hs: number[] = [];
      for (const [x, z] of d.pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); hs.push(hf.demHeight(x, z)); }
      hs.sort((a, b) => a - b);
      const level = hs[Math.floor(hs.length * 0.2)] - 0.6;
      const a = Math.abs(polyArea(d.pts));
      if (a < 20) continue;
      const body: WaterBody = { pts: d.pts, level, name: d.name, cls: d.cls, x0, z0, x1, z1, area: a };
      const bi = this.bodies.push(body) - 1;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = cx * 100003 + cz; let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(bi);
        }
    }
  }

  bodyAt(x: number, z: number): WaterBody | null {
    const l = this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!l) return null;
    for (const bi of l) {
      const b = this.bodies[bi];
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (pointInPoly(x, z, b.pts)) return b;
    }
    return null;
  }

  influence(x: number, z: number): [number, number] | null {
    const b = this.bodyAt(x, z);
    if (!b) return null;
    // Depth grows with distance from shore (approximated by distance to the nearest edge).
    const d = edgeDistance(x, z, b.pts);
    const depth = Math.min(b.area > 20000 ? 6 : 2.5, 0.6 + d * 0.35);
    return [b.level - depth, 1];
  }

  buildMeshes(x0: number, z0: number, x1: number, z1: number, mat: THREE.Material): THREE.Object3D | null {
    const pos: number[] = [];
    for (const b of this.bodies) {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (cx < x0 || cx >= x1 || cz < z0 || cz >= z1) continue; // each body lives in the chunk holding its bbox centre
      const contour = b.pts.map(([x, z]) => new THREE.Vector2(x, z));
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
      for (const t of tris) {
        const [a, bb, c] = t.map((i) => b.pts[i]);
        const s = (bb[0] - a[0]) * (c[1] - a[1]) - (bb[1] - a[1]) * (c[0] - a[0]);
        for (const v of s > 0 ? [a, c, bb] : [a, bb, c]) pos.push(v[0], b.level, v[1]);
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.renderOrder = 2;
    return m;
  }
}

export function pointInPoly(x: number, z: number, p: [number, number][]) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function edgeDistance(x: number, z: number, p: [number, number][]) {
  let best = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j], [bx, bz] = p[i];
    const dx = bx - ax, dz = bz - az; const L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}
export function polyArea(p: [number, number][]) { let a = 0; for (let i = 0; i < p.length; i++) { const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length]; a += x0 * z1 - x1 * z0; } return a / 2; }
