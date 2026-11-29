// The Alipiri and Srivari Mettu footpaths: every OSM "steps" way becomes real stairs (16 cm
// risers) with low granite side walls, a covered walkway on pillars (TODO-VERIFY: the Alipiri
// path is roofed for most of its length; Srivari Mettu treated the same until checked) and
// hanging lamps. Also answers "how high is the tread here?" so the pilgrim climbs step by step.

import * as THREE from 'three';
import type { Road, RoadNetwork } from './roads';
import { pbr } from './textures';

export const RISER = 0.16;
const ROOF_H = 2.75, PILLAR_EVERY = 4.2, LAMP_EVERY = 12.6;
const GROUP_LEN = 260; // metres of path per culled mesh group

interface Flight { road: Road; hw: number; roof: boolean }

export class Footpath {
  readonly group = new THREE.Group();
  private flights: Flight[] = [];
  private groups: THREE.Object3D[] = [];
  totalSteps = 0;
  totalLength = 0;

  constructor(private roads: RoadNetwork, opts: { roof: boolean; quality: number; coveredWays: Set<number> }) {
    this.group.name = 'footpath';
    for (const r of roads.roads) if (r.cls === 'steps') this.flights.push({ road: r, hw: Math.max(1.4, r.width / 2), roof: opts.roof && r.id !== undefined && opts.coveredWays.has(r.id) });
    const stone = pbr('granite_light', { repeat: 0.5, color: '#e6ded2', roughness: 0.85 });
    const wallMat = pbr('red_sandstone_wall', { repeat: 0.5, color: '#c9b7a5' });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#d8d0c0', roughness: 0.8, side: THREE.DoubleSide });
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#cfc4b0', roughness: 0.7 });
    const lampMat = new THREE.MeshStandardMaterial({ color: '#fff2c8', emissive: '#ffcf70', emissiveIntensity: 0.0 });
    this.lampMat = lampMat;
    for (const f of this.flights) this.build(f, stone, wallMat, roofMat, pillarMat, lampMat, { ...opts, roof: f.roof });
  }

  readonly lampMat: THREE.MeshStandardMaterial;

  private build(f: Flight, stone: THREE.Material, wallMat: THREE.Material, roofMat: THREE.Material, pillarMat: THREE.Material, lampMat: THREE.Material, opts: { roof: boolean; quality: number }) {
    const r = f.road, hw = f.hw;
    const n = r.sx.length;
    let segStart = 0;
    while (segStart < n - 1) {
      // Find the end of this group (≈ GROUP_LEN metres).
      let segEnd = segStart + 1;
      while (segEnd < n - 1 && r.sd[segEnd] - r.sd[segStart] < GROUP_LEN) segEnd++;
      this.groups.push(this.buildRange(r, hw, segStart, segEnd, stone, wallMat, roofMat, pillarMat, lampMat, opts));
      segStart = segEnd;
    }
    this.totalLength += r.sd[n - 1];
  }

  private buildRange(r: Road, hw: number, i0: number, i1: number, stone: THREE.Material, wallMat: THREE.Material, roofMat: THREE.Material, pillarMat: THREE.Material, lampMat: THREE.Material, opts: { roof: boolean; quality: number }) {
    const g = new THREE.Group();
    const P: number[] = [], N: number[] = [], U: number[] = [];
    const W: number[] = [], WN: number[] = [], WU: number[] = [];
    const quad = (pp: number[], nn: number[], uu: number[], a: number[], b: number[], c: number[], d: number[], nrm: number[], uv: number[][]) => {
      // a-b-c-d counter-clockwise seen from the normal side
      pp.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) nn.push(...nrm);
      uu.push(...uv[0], ...uv[1], ...uv[2], ...uv[0], ...uv[2], ...uv[3]);
    };
    // Walk the centreline in 10 cm steps, emitting a tread whenever the quantised level changes.
    const step = 0.1;
    type Sample = { x: number; z: number; tx: number; tz: number; level: number; d: number };
    let prev: Sample | null = null;
    let treadStart: Sample | null = null;
    const emitTread = (s: Sample, e: Sample) => {
      const y = s.level * RISER + RISER;
      const lx0 = s.x - s.tz * hw, lz0 = s.z + s.tx * hw, rx0 = s.x + s.tz * hw, rz0 = s.z - s.tx * hw;
      const lx1 = e.x - e.tz * hw, lz1 = e.z + e.tx * hw, rx1 = e.x + e.tz * hw, rz1 = e.z - e.tx * hw;
      // tread top (normal up); winding: left0, left1, right1, right0 as seen from above is CW in x/-z… keep up-facing:
      quad(P, N, U, [lx0, y, lz0], [rx0, y, rz0], [rx1, y, rz1], [lx1, y, lz1], [0, 1, 0], [[0, s.d / 2], [hw, s.d / 2], [hw, e.d / 2], [0, e.d / 2]]);
      // side walls (low parapets), both sides, 0.45 m above the tread
      for (const side of [-1, 1]) {
        const ox = -s.tz * side, oz = s.tx * side;
        const bx0 = s.x + ox * (hw + 0.15), bz0 = s.z + oz * (hw + 0.15), bx1 = e.x + ox * (hw + 0.15), bz1 = e.z + oz * (hw + 0.15);
        const top = y + 0.45, bot = y - 1.2;
        quad(W, WN, WU, [bx0, bot, bz0], [bx1, bot, bz1], [bx1, top, bz1], [bx0, top, bz0], [-ox, 0, -oz], [[s.d / 2, 0], [e.d / 2, 0], [e.d / 2, 0.8], [s.d / 2, 0.8]]);
        quad(W, WN, WU, [bx0, top, bz0], [bx1, top, bz1], [bx1 + ox * 0.3, top, bz1 + oz * 0.3], [bx0 + ox * 0.3, top, bz0 + oz * 0.3], [0, 1, 0], [[s.d / 2, 0], [e.d / 2, 0], [e.d / 2, 0.2], [s.d / 2, 0.2]]);
      }
    };
    const emitRiser = (s: Sample, fromLevel: number, toLevel: number) => {
      const y0 = Math.min(fromLevel, toLevel) * RISER + RISER, y1 = Math.max(fromLevel, toLevel) * RISER + RISER;
      const up = toLevel > fromLevel ? 1 : -1; // facing back down the stairs
      const lx = s.x - s.tz * hw, lz = s.z + s.tx * hw, rx = s.x + s.tz * hw, rz = s.z - s.tx * hw;
      quad(P, N, U, [lx, y0, lz], [rx, y0, rz], [rx, y1, rz], [lx, y1, lz], [-s.tx * up, 0, -s.tz * up], [[0, 0], [hw, 0], [hw, 0.08], [0, 0.08]]);
      this.totalSteps += Math.abs(toLevel - fromLevel);
    };
    for (let i = i0; i < i1; i++) {
      const ax = r.sx[i], az = r.sz[i], bx = r.sx[i + 1], bz = r.sz[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      const cnt = Math.max(1, Math.round(L / step));
      for (let k = 0; k <= cnt; k++) {
        const t = k / cnt;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const y = r.sy[i] + (r.sy[i + 1] - r.sy[i]) * t;
        const cur: Sample = { x, z, tx, tz, level: Math.floor(y / RISER), d: r.sd[i] + L * t };
        if (!prev) { treadStart = cur; prev = cur; continue; }
        if (cur.level !== prev.level) {
          emitTread(treadStart!, cur);
          emitRiser(cur, prev.level, cur.level);
          treadStart = cur;
        }
        prev = cur;
      }
    }
    if (treadStart && prev && prev !== treadStart) emitTread(treadStart, prev);
    const mk = (p: number[], n: number[], u: number[], m: THREE.Material) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, m);
      mesh.receiveShadow = true; mesh.castShadow = true;
      return mesh;
    };
    if (P.length) g.add(mk(P, N, U, stone));
    if (W.length) g.add(mk(W, WN, WU, wallMat));
    if (opts.roof) this.buildRoof(g, r, hw, i0, i1, roofMat, pillarMat, lampMat);
    g.userData.center = new THREE.Vector3(r.sx[(i0 + i1) >> 1], r.sy[(i0 + i1) >> 1], r.sz[(i0 + i1) >> 1]);
    this.group.add(g);
    return g;
  }

  private buildRoof(g: THREE.Group, r: Road, hw: number, i0: number, i1: number, roofMat: THREE.Material, pillarMat: THREE.Material, lampMat: THREE.Material) {
    const pillars: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
    const P: number[] = [], N: number[] = [];
    const m = new THREE.Matrix4();
    let nextPillar = r.sd[i0], nextLamp = r.sd[i0] + LAMP_EVERY / 2;
    let last: number[] | null = null;
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(0, i - 1), b = Math.min(r.sx.length - 1, i + 1);
      let tx = r.sx[b] - r.sx[a], tz = r.sz[b] - r.sz[a];
      const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const y = Math.floor(r.sy[i] / RISER) * RISER + RISER + ROOF_H;
      const ow = hw + 0.55;
      const L = [r.sx[i] - tz * ow, y + 0.12, r.sz[i] + tx * ow], R = [r.sx[i] + tz * ow, y + 0.12, r.sz[i] - tx * ow], C = [r.sx[i], y + 0.55, r.sz[i]];
      if (last) {
        // gable roof: two sloped strips (double-sided material)
        P.push(...last.slice(0, 3), ...L, ...C, ...last.slice(0, 3), ...C, ...last.slice(6, 9));
        P.push(...last.slice(6, 9), ...C, ...R, ...last.slice(6, 9), ...R, ...last.slice(3, 6));
        for (let k = 0; k < 12; k++) N.push(0, 1, 0);
      }
      last = [...L, ...R, ...C];
      while (r.sd[i] >= nextPillar) {
        for (const side of [-1, 1]) {
          m.makeTranslation(r.sx[i] - tz * side * (hw + 0.2), y - ROOF_H / 2 + 0.05, r.sz[i] + tx * side * (hw + 0.2));
          pillars.push(m.clone());
        }
        nextPillar += PILLAR_EVERY;
      }
      while (r.sd[i] >= nextLamp) {
        m.makeTranslation(r.sx[i], y - 0.25, r.sz[i]);
        lamps.push(m.clone());
        nextLamp += LAMP_EVERY;
      }
    }
    if (P.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.computeVertexNormals();
      const roof = new THREE.Mesh(geo, roofMat);
      roof.castShadow = true; roof.receiveShadow = true;
      g.add(roof);
    }
    if (pillars.length) {
      const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.16, ROOF_H, 8), pillarMat, pillars.length);
      pillars.forEach((mm, k) => im.setMatrixAt(k, mm));
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      g.add(im);
    }
    if (lamps.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.12, 0.5), lampMat, lamps.length);
      lamps.forEach((mm, k) => im.setMatrixAt(k, mm));
      im.computeBoundingSphere();
      g.add(im);
    }
  }

  /** Tread height at (x, z) if it's on a staircase, else null. */
  stairHeight(x: number, z: number): number | null {
    const n = this.roads.nearest(x, z, (r) => r.cls === 'steps');
    if (!n || n.dist > Math.max(1.4, n.road.width / 2) + 0.1) return null;
    return Math.floor(n.y / RISER) * RISER + RISER;
  }

  /** Roof height over (x, z) if it's under a covered stretch of steps, else null. */
  roofHeight(x: number, z: number): number | null {
    const n = this.roads.nearest(x, z, (r) => r.cls === 'steps');
    if (!n || n.dist > Math.max(1.4, n.road.width / 2) + 0.3) return null;
    if (!this.flights.find((f) => f.road === n.road)?.roof) return null;
    return Math.floor(n.y / RISER) * RISER + RISER + ROOF_H;
  }

  /** Show only groups near the camera (stairs are dense geometry). */
  update(cam: THREE.Vector3, far: number) {
    for (const g of this.groups) {
      const c = g.userData.center as THREE.Vector3;
      g.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < far;
    }
  }

  setNight(on: number) { this.lampMat.emissiveIntensity = 2.2 * on; }

  /** The steps ways, for placing statues, animals and the walk camera. */
  get ways() { return this.flights.map((f) => f.road); }
}
