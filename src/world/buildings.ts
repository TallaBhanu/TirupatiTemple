// OSM building footprints extruded to their tagged (or default) heights, merged per chunk.

import * as THREE from 'three';
import type { HeightField } from './heightfield';
import { pbr } from './textures';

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

export interface Building extends BuildingData { cx: number; cz: number; base: number; r: number; canopy?: boolean; drop?: boolean }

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
const isTemple = (b: Building) => b.type === 'temple' || b.religion === 'hindu' || /temple|mandap|gopuram|swamy|swami/i.test(b.name ?? '');

/**
 * Temple buildings in granite: walls with moulded bands and pilasters (shader), a parapet of
 * miniature shrines (kutas) along the top, and no roof over large compounds (open courtyards).
 */
function buildTempleMesh(list: Building[], mat: THREE.Material): THREE.Object3D | null {
  if (!list.length) return null;
  const P: number[] = [], N: number[] = [], U: number[] = [];
  const kutas: THREE.Matrix4[] = [];
  for (const b of list) {
    let pts = b.pts;
    if (area(pts) < 0) pts = pts.slice().reverse();
    const y0 = b.base, y1 = b.base + 0.4 + Math.max(b.h, 7);
    const big = Math.abs(area(pts)) > 2500;
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const H = y1 - y0;
      // outer face: (a0, b1, b0) + (a0, a1, b1), wound outwards
      P.push(ax, y0, az, bx, y1, bz, bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz);
      for (let k = 0; k < 6; k++) N.push(nx, 0, nz);
      U.push(along, 0, along + len, H, along + len, 0, along, 0, along, H, along + len, H);
      // inner face too, for walls seen from inside the courtyard
      if (big) {
        P.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az); // wound inwards
        for (let k = 0; k < 6; k++) N.push(-nx, 0, -nz);
        U.push(along, 0, along + len, 0, along + len, H, along, 0, along + len, H, along, H);
      }
      // parapet turrets every ~4.5 m
      for (let t = 2.2; t < len; t += 4.5) {
        const m = new THREE.Matrix4().makeRotationY(Math.atan2(bx - ax, bz - az));
        m.setPosition(ax + ((bx - ax) * t) / len, y1, az + ((bz - az) * t) / len);
        kutas.push(m);
      }
      along += len;
    }
    if (!big) {
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
      for (const t of tris) {
        const [a, b2, c] = t.map((vi) => pts[vi]);
        const sgn = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]);
        for (const v of sgn > 0 ? [a, c, b2] : [a, b2, c]) { P.push(v[0], y1, v[1]); N.push(0, 1, 0); U.push(v[0] / 2, -v[1] / 2 - 100); }
      }
    }
  }
  const grp = new THREE.Group();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  grp.add(m);
  if (kutas.length) {
    const kg = new THREE.ConeGeometry(0.55, 1.1, 4).rotateY(Math.PI / 4).translate(0, 0.95, 0);
    const base = new THREE.BoxGeometry(0.9, 0.4, 0.9).translate(0, 0.2, 0);
    for (const geo of [kg, base]) {
      const im = new THREE.InstancedMesh(geo, mat, kutas.length);
      kutas.forEach((k, i) => im.setMatrixAt(i, k));
      im.castShadow = true; im.computeBoundingSphere();
      grp.add(im);
    }
  }
  return grp;
}

let templeWallMat: THREE.MeshStandardMaterial | null = null;
export function templeWallMaterial(): THREE.MeshStandardMaterial {
  if (templeWallMat) return templeWallMat;
  const m = pbr('granite_light', { color: '#f2ece2', roughness: 0.88 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTW;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvTW = uv;\n#ifdef USE_MAP\nvMapUv = uv * 0.5;\n#endif\n#ifdef USE_NORMALMAP\nvNormalMapUv = uv * 0.5;\n#endif\n#ifdef USE_ROUGHNESSMAP\nvRoughnessMapUv = uv * 0.5;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTW;').replace('#include <color_fragment>', `#include <color_fragment>
      // Mouldings: plinth bands near the ground, a cornice near the top, pilasters every 3 m.
      float y = vTW.y;
      if (y > -50.0) {
        float band = step(0.35, y) * step(y, 0.6) + step(1.1, y) * step(y, 1.25) + step(2.0, y) * step(y, 2.12);
        float pil = smoothstep(0.0, 0.05, abs(fract(vTW.x / 3.0) - 0.5) - 0.42);
        diffuseColor.rgb *= 1.0 - 0.18 * band - 0.12 * pil;
        diffuseColor.rgb *= mix(0.82, 1.0, smoothstep(0.0, 1.0, y));
      }`);
  };
  m.customProgramCacheKey = () => 'temple-wall';
  return (templeWallMat = m);
}

export function buildBuildingMesh(list: Building[], mat: THREE.Material): THREE.Object3D | null {
  if (!list.length) return null;
  const temples = list.filter(isTemple);
  if (temples.length) {
    const grp = new THREE.Group();
    const t = buildTempleMesh(temples, templeWallMaterial());
    if (t) grp.add(t);
    const rest = buildBuildingMesh(list.filter((b) => !isTemple(b)), mat);
    if (rest) grp.add(rest);
    return grp;
  }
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
