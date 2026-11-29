// The ghat roads' look: low parapet walls on the valley side, painted in black-and-yellow
// bands (TODO-VERIFY colours; many stretches are black-and-white), with reflector posts.
// The walls also stop the car (and the pilgrim) from going over the edge.

import * as THREE from 'three';
import type { HeightField } from './heightfield';
import type { RoadNetwork } from './roads';
import type { Collision } from './collision';

const H = 0.75, T = 0.35, GROUP = 300;

export class Ghat {
  readonly group = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  length = 0;

  constructor(hf: HeightField, roads: RoadNetwork, col: Collision) {
    this.group.name = 'ghat';
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: false });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float along;\nvarying float vAlong;\nvarying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = along; vH = position.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong;').replace('#include <color_fragment>', `#include <color_fragment>
        float band = step(0.5, fract(vAlong / 1.6));
        diffuseColor.rgb = mix(vec3(0.07, 0.07, 0.07), vec3(0.93, 0.74, 0.08), band);`);
    };
    mat.customProgramCacheKey = () => 'ghat-parapet';
    for (const r of roads.roads) {
      if (r.kind !== 'road' || !/Ghat Road|Papavinas|Mettu Road/i.test(r.name ?? '')) continue;
      let P: number[] = [], N: number[] = [], A: number[] = [];
      let groupStart = 0;
      const flush = (i: number) => {
        if (P.length) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
          g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
          g.setAttribute('along', new THREE.Float32BufferAttribute(A, 1));
          g.computeBoundingSphere();
          const m = new THREE.Mesh(g, mat);
          m.castShadow = m.receiveShadow = true;
          this.group.add(m); this.parts.push(m);
        }
        P = []; N = []; A = []; groupStart = i;
      };
      for (let i = 0; i < r.sx.length - 1; i++) {
        const ax = r.sx[i], az = r.sz[i], bx = r.sx[i + 1], bz = r.sz[i + 1];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.01) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
        const off = r.width / 2 + 0.55;
        // Wall on whichever side drops away (valley side), only where it really drops.
        const hl = hf.demHeight(ax + nx * (off + 6), az + nz * (off + 6)), hr = hf.demHeight(ax - nx * (off + 6), az - nz * (off + 6));
        const side = hl < hr ? 1 : -1;
        if (Math.abs(hl - hr) < 3 || r.sy[i] < 240) continue; // only where the hillside really drops away
        const x0 = ax + nx * off * side, z0 = az + nz * off * side, x1 = bx + nx * off * side, z1 = bz + nz * off * side;
        // Never across another carriageway (hairpins bring the next bend right alongside).
        const onRoad = (px: number, pz: number) => { const q = roads.nearest(px, pz, (rr) => rr.kind === 'road'); return !!q && q.dist < q.road.width / 2 + 0.25; };
        if (onRoad((x0 + x1) / 2, (z0 + z1) / 2) || onRoad(x0, z0) || onRoad(x1, z1)) continue;
        const y0 = r.sy[i] + 0.1, y1 = r.sy[i + 1] + 0.1;
        const ox = nx * side * T, oz = nz * side * T;
        // inner face, top, outer face
        const q = (a: number[], b: number[], c: number[], d: number[], n: number[], s0: number, s1: number) => {
          P.push(...a, ...b, ...c, ...a, ...c, ...d);
          for (let k = 0; k < 6; k++) N.push(...n);
          A.push(s0, s1, s1, s0, s1, s0);
        };
        q([x0, y0 - 0.3, z0], [x1, y1 - 0.3, z1], [x1, y1 + H, z1], [x0, y0 + H, z0], [-nx * side, 0, -nz * side], r.sd[i], r.sd[i + 1]);
        q([x0, y0 + H, z0], [x1, y1 + H, z1], [x1 + ox, y1 + H, z1 + oz], [x0 + ox, y0 + H, z0 + oz], [0, 1, 0], r.sd[i], r.sd[i + 1]);
        q([x0 + ox, y0 - 1.2, z0 + oz], [x0 + ox, y0 + H, z0 + oz], [x1 + ox, y1 + H, z1 + oz], [x1 + ox, y1 - 1.2, z1 + oz], [nx * side, 0, nz * side], r.sd[i], r.sd[i + 1]);
        col.addSegment({ ax: x0 + ox / 2, az: z0 + oz / 2, bx: x1 + ox / 2, bz: z1 + oz / 2, tag: 'parapet' });
        this.length += L;
        if (r.sd[i] - r.sd[groupStart] > GROUP) flush(i);
      }
      flush(r.sx.length - 1);
    }
  }

  update(cam: THREE.Vector3) {
    for (const m of this.parts) {
      const s = m.geometry.boundingSphere!;
      m.visible = Math.hypot(s.center.x - cam.x, s.center.z - cam.z) < 2200 + s.radius;
    }
  }
}
