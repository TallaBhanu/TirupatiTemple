// OSM building footprints extruded to their tagged (or default) heights, merged per chunk.

import * as THREE from 'three';
import type { HeightField } from './heightfield';

export interface BuildingData {
  pts: [number, number][];
  h: number;
  minH?: number;
  hSrc: string;
  type?: string;
  name?: string;
  roof?: string;
  colour?: string;
  religion?: string;
  id?: number;
}

export interface Building extends BuildingData { cx: number; cz: number; base: number; r: number }

// Typical present-day Tirupati/Tirumala façades: whitewash, cream, pale pastels, some exposed concrete.
const PALETTE = ['#f2efe6', '#ece4d2', '#e9dcc0', '#f1e6c9', '#e6d3b8', '#dcd7cc', '#d9e0e2', '#e8d6d0', '#efe2a8', '#c9d6c3', '#d2c4b0', '#bfb7aa'];
const TEMPLE = ['#efe3c4', '#e8d8b0', '#d8c7a4'];

export function prepareBuildings(data: BuildingData[], hf: HeightField): Building[] {
  return data.filter((b) => b.pts.length >= 3).map((b) => {
    let cx = 0, cz = 0, mn = Infinity, r = 0;
    for (const [x, z] of b.pts) { cx += x; cz += z; }
    cx /= b.pts.length; cz /= b.pts.length;
    for (const [x, z] of b.pts) { mn = Math.min(mn, hf.height(x, z)); r = Math.max(r, Math.hypot(x - cx, z - cz)); }
    return { ...b, cx, cz, base: mn - 0.4, r };
  });
}

function hash(n: number) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; }

/** Merged walls + roofs for a set of buildings. Vertex colour carries the façade colour. */
export function buildBuildingMesh(list: Building[], mat: THREE.Material): THREE.Object3D | null {
  if (!list.length) return null;
  const wp: number[] = [], wn: number[] = [], wc: number[] = [], wu: number[] = [];
  const col = new THREE.Color();
  for (const b of list) {
    const h = hash(b.id ?? Math.round(b.cx * 7 + b.cz * 13));
    const religious = b.type === 'temple' || b.religion === 'hindu';
    col.set(b.colour && /^#|^[a-z]+$/.test(b.colour) ? safeColour(b.colour) : (religious ? TEMPLE : PALETTE)[h % (religious ? TEMPLE.length : PALETTE.length)]);
    const y0 = b.base + (b.minH ?? 0), y1 = b.base + 0.4 + b.h;
    // Ensure counter-clockwise (seen from above, in x/z with -z north) for outward normals.
    let pts = b.pts;
    if (area(pts) < 0) pts = pts.slice().reverse();
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      // Two triangles per wall quad, wound so the front face points outwards (nx, nz).
      wp.push(ax, y0, az, bx, y1, bz, bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz);
      for (let k = 0; k < 6; k++) { wn.push(nx, 0, nz); wc.push(col.r, col.g, col.b); }
      // uv: metres along façade, metres above base (drives the window pattern in the shader).
      const u0 = along, u1 = along + len, v0 = 0, v1 = y1 - y0;
      wu.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
      along += len;
    }
    // Flat roof (most buildings in the town are RCC flat roofs).
    const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
    const rcol = col.clone().multiplyScalar(0.82);
    for (const t of tris) {
      const [a, b2, c] = t.map((vi) => pts[vi]);
      // Upward-facing (+Y) needs (b-a)x(c-a) to have positive y, i.e. negative signed area in x/z.
      const s = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]);
      for (const v of s > 0 ? [a, c, b2] : [a, b2, c]) { wp.push(v[0], y1, v[1]); wn.push(0, 1, 0); wc.push(rcol.r, rcol.g, rcol.b); wu.push(v[0], -1); }
    }
  }
  if (!wp.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(wn, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2)); // roofs: uv.y = -1
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function safeColour(c: string) { try { return new THREE.Color(c).getStyle(); } catch { return PALETTE[0]; } }
function area(p: [number, number][]) { let a = 0; for (let i = 0; i < p.length; i++) { const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length]; a += x0 * z1 - x1 * z0; } return a / 2; }
