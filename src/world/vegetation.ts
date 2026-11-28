// Instanced placeholder vegetation for the Seshachalam dry-deciduous forest: broad-crowned
// trees (sandalwood / mixed dry deciduous), tall teak-like trees and bamboo clumps.
// Placeholder low-poly meshes; swap for glTF models via assets/manifest.json later.

import * as THREE from 'three';
import type { HeightField } from './heightfield';
import type { LandCover } from './landcover';
import type { RoadNetwork } from './roads';
import type { Waters } from './water';

function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function colourise(g: THREE.BufferGeometry, c: THREE.Color, jitter = 0.08, seed = 1) {
  const r = mulberry(seed);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = 1 - jitter + r() * jitter * 2; col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]) {
  // Minimal merge (non-indexed) so we don't need BufferGeometryUtils for three tiny meshes.
  const ps: number[] = [], ns: number[] = [], cs: number[] = [];
  for (const p0 of parts) {
    const p = p0.index ? p0.toNonIndexed() : p0;
    ps.push(...(p.attributes.position.array as Float32Array));
    ns.push(...(p.attributes.normal.array as Float32Array));
    cs.push(...(p.attributes.color.array as Float32Array));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(ns, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  g.computeBoundingSphere();
  return g;
}

export function makeTreeGeometries() {
  const bark = new THREE.Color('#5a4636');
  const leafA = new THREE.Color('#4a5a26'), leafB = new THREE.Color('#5d6a2e'), leafC = new THREE.Color('#6f7a3a');
  // Broad crown (unit height ~ 7 m).
  const t1 = colourise(new THREE.CylinderGeometry(0.18, 0.3, 3, 5).translate(0, 1.5, 0), bark);
  const c1 = colourise(new THREE.IcosahedronGeometry(2.6, 0).scale(1.2, 0.75, 1.2).translate(0, 4.6, 0), leafA, 0.18, 3);
  const c1b = colourise(new THREE.IcosahedronGeometry(1.8, 0).translate(1.1, 5.4, 0.6), leafB, 0.18, 4);
  const broad = merge([t1, c1, c1b]);
  // Tall teak-like (unit height ~ 12 m), big leaves → coarse, open crown.
  const t2 = colourise(new THREE.CylinderGeometry(0.16, 0.28, 8, 5).translate(0, 4, 0), bark);
  const c2 = colourise(new THREE.IcosahedronGeometry(2.2, 0).scale(1, 1.3, 1).translate(0, 9.5, 0), leafC, 0.2, 5);
  const c2b = colourise(new THREE.IcosahedronGeometry(1.5, 0).translate(-0.8, 7.6, 0.5), leafB, 0.2, 6);
  const tall = merge([t2, c2, c2b]);
  // Bamboo clump: a fan of thin culms with feathery tops.
  const parts: THREE.BufferGeometry[] = [];
  const r = mulberry(9);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, lean = 0.18 + r() * 0.15, hgt = 7 + r() * 4;
    const culm = new THREE.CylinderGeometry(0.06, 0.08, hgt, 4).translate(0, hgt / 2, 0);
    culm.rotateZ(lean); culm.rotateY(a);
    parts.push(colourise(culm, new THREE.Color('#7f8a45'), 0.1, i));
    const top = new THREE.ConeGeometry(0.9, 3.2, 5).rotateZ(Math.PI).translate(0, hgt - 0.6, 0);
    top.rotateZ(lean); top.rotateY(a);
    parts.push(colourise(top, new THREE.Color('#748a3c'), 0.2, 20 + i));
  }
  const bamboo = merge(parts);
  // Low scrub bush.
  const bush = colourise(new THREE.IcosahedronGeometry(1.1, 0).scale(1.3, 0.7, 1.3).translate(0, 0.6, 0), new THREE.Color('#58602e'), 0.2, 11);
  return { broad, tall, bamboo, bush };
}

export type TreeGeoms = ReturnType<typeof makeTreeGeometries>;

export interface VegContext { hf: HeightField; land: LandCover; roads: RoadNetwork; waters: Waters; occupied: (x: number, z: number) => boolean }

/** Scatter instanced trees over a chunk. density = trees per hectare at full woodland. */
export function buildVegetation(ctx: VegContext, geoms: TreeGeoms, mat: THREE.Material, x0: number, z0: number, size: number, density: number, seed: number): THREE.Object3D | null {
  const rnd = mulberry(seed);
  const tries = Math.round((size * size) / 10000 * density);
  const lists: Record<keyof TreeGeoms, THREE.Matrix4[]> = { broad: [], tall: [], bamboo: [], bush: [] };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const nrm = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < tries; k++) {
    const x = x0 + rnd() * size, z = z0 + rnd() * size;
    if (!ctx.hf.inBounds(x, z)) continue;
    const [osmWood, urban, road] = ctx.land.sample(x, z);
    if (road > 0.05 || urban > 0.3) continue;
    const dem = ctx.hf.demHeight(x, z);
    const hill = smooth((dem - 190) / 130) * 0.75;
    const wood = Math.max(osmWood, hill);
    // Patchiness: dry-deciduous forest is open with clearings.
    const patch = 0.5 + 0.5 * Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2) * Math.cos(z * 0.011 - x * 0.004);
    if (rnd() > wood * (0.35 + 0.75 * patch)) continue;
    ctx.hf.normal(x, z, nrm, 3);
    if (nrm.y < 0.72) continue; // too steep: rock face
    if (ctx.waters.bodyAt(x, z)) continue;
    const rn = ctx.roads.nearest(x, z);
    if (rn && rn.dist < rn.road.width / 2 + 2.5) continue;
    if (ctx.occupied(x, z)) continue;
    const y = ctx.hf.height(x, z) - 0.3;
    const pick = rnd();
    const kind: keyof TreeGeoms = dem < 260 && pick < 0.25 ? 'bush' : pick < 0.08 ? 'bamboo' : pick < 0.33 ? 'tall' : pick < 0.45 ? 'bush' : 'broad';
    const sc = 0.65 + rnd() * 0.7;
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    s.set(sc * (0.85 + rnd() * 0.3), sc, sc * (0.85 + rnd() * 0.3));
    p.set(x, y, z);
    lists[kind].push(m.compose(p, q, s).clone());
  }
  const grp = new THREE.Group();
  for (const kind of Object.keys(lists) as (keyof TreeGeoms)[]) {
    const l = lists[kind];
    if (!l.length) continue;
    const im = new THREE.InstancedMesh(geoms[kind], mat, l.length);
    l.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = kind !== 'bush';
    im.receiveShadow = true;
    im.computeBoundingSphere();
    grp.add(im);
  }
  return grp.children.length ? grp : null;
}

function smooth(t: number) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }
