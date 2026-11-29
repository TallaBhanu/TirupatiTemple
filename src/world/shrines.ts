// Statues (Garuda at Alipiri, the giant Anjaneya at the 7th mile, shrines on the steps) and
// temple towers (gopurams, Ananda Nilayam), placed from data/statues.json and data/footpath.json.

import * as THREE from 'three';
import statueData from '../../data/statues.json';
import footpathData from '../../data/footpath.json';
import { spawn } from '../core/assets';
import { project } from './geo';
import { buildGopuram, buildVimana, buildDhwajasthambham, buildMandapam } from './gopuram';
import type { HeightField } from './heightfield';
import type { Road, RoadNetwork } from './roads';
import type { Collision } from './collision';
import type { Poi } from './landmarks';

export interface PathChain { id: string; name: string; covered: boolean; x: number[]; z: number[]; y: number[]; d: number[]; length: number; wayIds: Set<number> }

/** Joins a footpath's OSM ways (bottom → top) into one polyline. */
export function buildChains(roads: RoadNetwork): PathChain[] {
  const byId = new Map<number, Road>();
  for (const r of roads.roads) if (r.id !== undefined) byId.set(r.id, r);
  return footpathData.paths.map((p) => {
    const x: number[] = [], z: number[] = [], y: number[] = [], d: number[] = [];
    let dist = 0;
    for (const id of p.ways) {
      const r = byId.get(id);
      if (!r) continue;
      const n = r.sx.length;
      let idx = [...Array(n).keys()];
      if (x.length) {
        const lx = x[x.length - 1], lz = z[z.length - 1];
        if (Math.hypot(r.sx[n - 1] - lx, r.sz[n - 1] - lz) < Math.hypot(r.sx[0] - lx, r.sz[0] - lz)) idx = idx.reverse();
      }
      for (const i of idx) {
        if (x.length) dist += Math.hypot(r.sx[i] - x[x.length - 1], r.sz[i] - z[z.length - 1]);
        x.push(r.sx[i]); z.push(r.sz[i]); y.push(r.sy[i]); d.push(dist);
      }
    }
    // Make sure the chain runs uphill.
    if (y.length > 1 && y[0] > y[y.length - 1]) { x.reverse(); z.reverse(); y.reverse(); const L = d[d.length - 1]; d.reverse(); for (let i = 0; i < d.length; i++) d[i] = L - d[i]; }
    return { id: p.id, name: p.name, covered: p.covered, x, z, y, d, length: d[d.length - 1] ?? 0, wayIds: new Set(p.ways) };
  });
}

/** Point and direction at a fraction along a chain. */
export function along(c: PathChain, f: number) {
  const target = Math.max(0, Math.min(1, f)) * c.length;
  let i = 0;
  while (i < c.d.length - 2 && c.d[i + 1] < target) i++;
  const t = (target - c.d[i]) / Math.max(1e-6, c.d[i + 1] - c.d[i]);
  const x = c.x[i] + (c.x[i + 1] - c.x[i]) * t, z = c.z[i] + (c.z[i + 1] - c.z[i]) * t;
  const tx = c.x[i + 1] - c.x[i], tz = c.z[i + 1] - c.z[i], l = Math.hypot(tx, tz) || 1;
  return { x, z, tx: tx / l, tz: tz / l, y: c.y[i] + (c.y[i + 1] - c.y[i]) * t };
}

export interface PlacedThing { id: string; name: string; x: number; z: number; y: number; height: number; kind: string; note?: string }

export class Shrines {
  readonly group = new THREE.Group();
  readonly placed: PlacedThing[] = [];

  constructor(origin: { lat: number; lon: number }, pois: Poi[], hf: HeightField, roads: RoadNetwork, col: Collision, chains: PathChain[], waterLevel?: (x: number, z: number) => number | null) {
    this.group.name = 'shrines';
    const poiById = new Map(pois.map((p) => [p.id, p]));
    const locate = (s: { osm?: string; lat?: number; lon?: number; path?: string; along?: number; offset?: number }) => {
      if (s.path) {
        const c = chains.find((k) => k.id === s.path);
        if (c && c.length) {
          const a = along(c, s.along ?? 0);
          const off = s.offset ?? 0;
          return { x: a.x - a.tz * off, z: a.z + a.tx * off, dirX: a.tx, dirZ: a.tz, onPath: true };
        }
      }
      const p = s.osm ? poiById.get(s.osm) : undefined;
      if (p) return { x: p.x, z: p.z, dirX: 0, dirZ: 0, onPath: false };
      if (s.lat !== undefined && s.lon !== undefined) { const q = project(origin, s.lat, s.lon); return { x: q.x, z: q.z, dirX: 0, dirZ: 0, onPath: false }; }
      return null;
    };
    const faceRoad = (x: number, z: number) => {
      const n = roads.nearest(x, z, (r) => r.kind === 'road') ?? roads.nearest(x, z);
      if (!n) return 0;
      const rx = n.road.sx[n.seg] + (n.road.sx[n.seg + 1] - n.road.sx[n.seg]) * n.t, rz = n.road.sz[n.seg] + (n.road.sz[n.seg + 1] - n.road.sz[n.seg]) * n.t;
      return Math.atan2(rx - x, rz - z); // rotation.y that turns +Z towards the road
    };

    for (const s of statueData.statues) {
      const at = locate(s);
      if (!at) continue;
      let { x, z } = at;
      // Nudge statues off the carriageway / steps.
      const near = roads.nearest(x, z);
      if (near && near.dist < near.road.width / 2 + 2.5 && !s.path) {
        const rx = near.road.sx[near.seg], rz = near.road.sz[near.seg];
        const ox = x - rx, oz = z - rz, l = Math.hypot(ox, oz) || 1;
        x = rx + (ox / l) * (near.road.width / 2 + 4); z = rz + (oz / l) * (near.road.width / 2 + 4);
      }
      const ground = hf.height(x, z);
      const g = new THREE.Group();
      // Granite pedestal with a moulded top.
      const pw = Math.max(1.4, s.height * 0.42);
      const ped = new THREE.Mesh(new THREE.BoxGeometry(pw, s.pedestal, pw).translate(0, s.pedestal / 2, 0), new THREE.MeshStandardMaterial({ color: '#8e8476', roughness: 0.85 }));
      const cap = new THREE.Mesh(new THREE.BoxGeometry(pw * 1.12, 0.22, pw * 1.12).translate(0, s.pedestal + 0.11, 0), new THREE.MeshStandardMaterial({ color: '#a39887', roughness: 0.8 }));
      ped.castShadow = cap.castShadow = ped.receiveShadow = true;
      g.add(ped, cap);
      const actor = spawn(s.model, s.height);
      if (actor) {
        actor.root.position.y = s.pedestal + 0.22;
        if ((s as { paint?: string }).paint === 'painted') paintGaruda(actor.root);
        g.add(actor.root);
      }
      g.position.set(x, ground - 0.3, z);
      const sg = Math.sign((s as { offset?: number }).offset ?? 1) || 1;
      // Path statues stand beside the path and face it (path normal points away from the statue).
      g.rotation.y = s.facing === 'path' && at.onPath ? Math.atan2(at.dirZ * sg, -at.dirX * sg) : faceRoad(x, z);
      this.group.add(g);
      col.addCircle({ x, z, r: pw * 0.75, tag: s.name });
      this.placed.push({ id: s.id, name: s.name, x, z, y: ground, height: s.height + s.pedestal, kind: 'statue', note: s.note });
    }

    for (const t of statueData.towers) {
      const at = locate(t);
      if (!at) continue;
      let x = at.x + ((t as { dx?: number }).dx ?? 0), z = at.z + ((t as { dz?: number }).dz ?? 0);
      let rotY = 0;
      if (t.kind === 'gopuram') {
        // Gateways straddle their path: the doorway (local Z) runs along the path direction.
        const pathId = (t as { onPath?: string }).onPath ?? (t as { path?: string }).path;
        const c = pathId ? chains.find((k) => k.id === pathId) : undefined;
        if (c && c.length) {
          let best = 0, bd = Infinity;
          for (let i = 0; i < c.x.length; i++) { const dd = Math.hypot(c.x[i] - x, c.z[i] - z); if (dd < bd) { bd = dd; best = i; } }
          // Keep the tower clear of motor roads: move it up the path until there's room.
          const clearance = Math.max(t.width!, t.depth!) / 2 + 2;
          const blocked = (i: number) => { const n = roads.nearest(c.x[i], c.z[i], (r) => r.kind === 'road'); return !!n && n.dist < n.road.width / 2 + clearance; };
          while (best < c.x.length - 3 && blocked(best) && c.d[best] - c.d[0] < 120) best++;
          if (bd < 60 || blocked(best) === false) { x = c.x[best]; z = c.z[best]; }
          const j = Math.min(c.x.length - 1, best + 2), i0 = Math.max(0, best - 2);
          rotY = Math.atan2(c.x[j] - c.x[i0], c.z[j] - c.z[i0]);
        } else rotY = (((t as { facingDeg?: number }).facingDeg ?? 0) * Math.PI) / 180;
        const gp = buildGopuram({ width: t.width!, depth: t.depth!, tiers: t.tiers!, height: t.height! });
        gp.position.set(x, hf.height(x, z) - 0.2, z);
        gp.rotation.y = rotY;
        this.group.add(gp);
        // Collide with the two piers, not the doorway.
        const door = Math.min(t.width! * 0.32, 4.2), pierW = (t.width! - door) / 2;
        for (const side of [-1, 1]) {
          const cx = x + Math.cos(rotY) * side * (door / 2 + pierW / 2), cz = z - Math.sin(rotY) * side * (door / 2 + pierW / 2);
          col.addCircle({ x: cx, z: cz, r: Math.min(pierW, t.depth!) / 2, tag: t.name });
        }
        this.placed.push({ id: t.id, name: t.name, x, z, y: hf.height(x, z), height: gp.userData.height, kind: 'gopuram', note: t.note });
      } else if (t.kind === 'dhwaja') {
        const dj = buildDhwajasthambham((t as { height?: number }).height ?? 13);
        const y = hf.height(x, z);
        dj.position.set(x, y, z);
        dj.rotation.y = Math.PI / 2; // Bali Peetham towards the entrance (east)
        this.group.add(dj);
        col.addCircle({ x, z, r: 1.8, tag: t.name });
        this.placed.push({ id: t.id, name: t.name, x, z, y, height: dj.userData.height, kind: 'dhwaja', note: t.note });
      } else if (t.kind === 'mandapam') {
        const mw = (t as { width?: number }).width ?? 5, md = (t as { depth?: number }).depth ?? 5;
        const md2 = buildMandapam(mw, md, (t as { pillarHeight?: number }).pillarHeight ?? 4.2, 3, 3);
        // A small gold-topped vimana on the roof.
        const top = buildVimana(mw * 0.55);
        top.scale.setScalar(0.5); top.position.y = ((t as { pillarHeight?: number }).pillarHeight ?? 4.2) + 0.9 - 2.4;
        md2.add(top);
        const wb = waterLevel?.(x, z);
        const y = wb ?? hf.height(x, z);
        md2.position.set(x, y - 0.6, z);
        this.group.add(md2);
        col.addCircle({ x, z, r: mw * 0.7, tag: t.name });
        this.placed.push({ id: t.id, name: t.name, x, z, y, height: 8, kind: 'mandapam', note: t.note });
      } else {
        const v = buildVimana(t.size ?? 10);
        const y = hf.height(x, z);
        v.position.set(x, y + 3.5, z); // rises above the temple's inner walls
        this.group.add(v);
        this.placed.push({ id: t.id, name: t.name, x, z, y, height: v.userData.height + 3.5, kind: 'vimana', note: t.note });
      }
    }
  }
}

/** The Alipiri Garuda is painted; the scan is plain white, so give it a gilded finish (TODO-VERIFY colours). */
function paintGaruda(root: THREE.Object3D) {
  const mat = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.42, metalness: 0.45 });
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = mat; });
}
