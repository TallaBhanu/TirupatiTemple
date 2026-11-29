// The temple's surroundings: the stepped Swami Pushkarini (granite ghats on all sides going
// down into the water) and the paving of the Mada streets. The temple's own walls, gopuram,
// Dhwajasthambham and vimana come from buildings.ts (granite style) and shrines.ts.

import * as THREE from 'three';
import type { Waters, WaterBody } from './water';
import type { HeightField } from './heightfield';
import { granite } from './gopuram';

export class TempleSurroundings {
  readonly group = new THREE.Group();
  tank: WaterBody | null = null;
  steps = 0;

  constructor(hf: HeightField, waters: Waters) {
    this.group.name = 'temple-surroundings';
    this.tank = waters.bodies.find((b) => /pushkarini/i.test(b.name ?? '')) ?? null;
    if (this.tank) this.buildGhats(hf, this.tank);
  }

  /** Concentric granite steps from the shore down below the water line. */
  private buildGhats(hf: HeightField, b: WaterBody) {
    const pts = b.pts;
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x; cz += z; }
    cx /= pts.length; cz /= pts.length;
    const shore = Math.max(...pts.map(([x, z]) => hf.demHeight(x, z)));
    const top = Math.max(shore, b.level + 2.2);
    const N = 12, rise = (top - (b.level - 0.6)) / N, run = 0.55;
    // Inward offset of the shore polygon by distance d (vertex-normal offset; fine for a tank).
    const offset = (d: number) => pts.map(([x, z], i) => {
      const [px, pz] = pts[(i - 1 + pts.length) % pts.length], [nx, nz] = pts[(i + 1) % pts.length];
      let ax = z - pz, az = -(x - px), bx = nz - z, bz = -(nx - x);
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      ax /= la; az /= la; bx /= lb; bz /= lb;
      let mx = ax + bx, mz = az + bz; const lm = Math.hypot(mx, mz) || 1; mx /= lm; mz /= lm;
      // make sure we move towards the centre
      if ((cx - x) * mx + (cz - z) * mz < 0) { mx = -mx; mz = -mz; }
      const k = d / Math.max(0.35, mx * ax + mz * az);
      return [x + mx * k, z + mz * k] as [number, number];
    });
    const P: number[] = [], Nn: number[] = [], U: number[] = [];
    const quad = (a: number[], bq: number[], c: number[], d: number[], n: number[]) => {
      P.push(...a, ...bq, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) Nn.push(...n);
      for (const v of [a, bq, c, a, c, d]) U.push((v[0] + v[1] * 0.3) / 2, (v[2] + v[1] * 0.3) / 2);
    };
    let outer = offset(-1.5); // a walkway ring around the tank
    for (let s = 0; s <= N; s++) {
      const y = top - s * rise;
      const inner = offset(s * run);
      for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        // tread (up)
        quad([outer[i][0], y, outer[i][1]], [inner[i][0], y, inner[i][1]], [inner[j][0], y, inner[j][1]], [outer[j][0], y, outer[j][1]], [0, 1, 0]);
        // riser down to the next tread
        const ex = inner[j][0] - inner[i][0], ez = inner[j][1] - inner[i][1];
        quad([inner[i][0], y, inner[i][1]], [inner[i][0], y - rise, inner[i][1]], [inner[j][0], y - rise, inner[j][1]], [inner[j][0], y, inner[j][1]], [ez, 0, -ex]);
      }
      outer = inner;
      this.steps++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const c = new Float32Array(P.length).fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, granite());
    m.receiveShadow = true; m.castShadow = true;
    this.group.add(m);
  }
}
