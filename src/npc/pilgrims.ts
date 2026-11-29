// Fellow pilgrims on the footpaths: many "virtual" walkers move up and down the steps at their
// own pace; the nearest ones to the camera get an animated body (men and women in traditional
// dress), so the path always feels alive without drawing hundreds of skinned people.

import * as THREE from 'three';
import { spawn, type Actor } from '../core/assets';
import type { HeightField } from '../world/heightfield';
import type { Collision } from '../world/collision';
import { along, type PathChain } from '../world/shrines';
import { RISER } from '../world/footpath';

interface Walker { chain: PathChain; f: number; dir: 1 | -1; speed: number; lane: number; kind: 'man' | 'woman'; rest: number }

export class Pilgrims {
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private pool: { a: Actor; kind: string; w: Walker | null }[] = [];

  constructor(private hf: HeightField, chains: PathChain[], _col: Collision, opts: { count: number }) {
    this.group.name = 'pilgrims';
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const c of chains) {
      if (!c.length) continue;
      const n = Math.round(c.length / 22); // a pilgrim every ~22 m on average
      for (let i = 0; i < n; i++) {
        const up = rnd() < 0.72; // most climb in the morning
        this.walkers.push({ chain: c, f: rnd(), dir: up ? 1 : -1, speed: up ? 0.55 + rnd() * 0.35 : 0.9 + rnd() * 0.4, lane: (rnd() - 0.5) * 1.8, kind: rnd() < 0.45 ? 'woman' : 'man', rest: rnd() < 0.12 ? 5 + rnd() * 20 : 0 });
      }
    }
    for (let i = 0; i < opts.count; i++) {
      const kind = i % 2 ? 'woman' : 'man';
      const a = spawn(kind, 0.92 + (i % 5) * 0.03);
      if (!a) continue;
      a.root.visible = false;
      this.group.add(a.root);
      this.pool.push({ a, kind, w: null });
    }
  }

  get count() { return this.walkers.length; }

  update(dt: number, cam: THREE.Vector3) {
    for (const w of this.walkers) {
      if (w.rest > 0) { w.rest -= dt; continue; }
      w.f += (w.dir * w.speed * dt) / w.chain.length;
      if (w.f > 1) { w.f = 1; w.dir = -1; w.rest = 8; }
      if (w.f < 0) { w.f = 0; w.dir = 1; w.rest = 8; }
    }
    // Pick the nearest walkers for the animated bodies.
    const near = this.walkers.map((w) => { const p = along(w.chain, w.f); return { w, p, d: Math.hypot(p.x - cam.x, p.z - cam.z) }; })
      .filter((e) => e.d < 160).sort((a, b) => a.d - b.d);
    const used = new Set<Walker>();
    for (const slot of this.pool) slot.w = null;
    for (const e of near) {
      const slot = this.pool.find((s) => !s.w && s.kind === e.w.kind);
      if (!slot) continue;
      slot.w = e.w; used.add(e.w);
      const { a } = slot, p = e.p;
      const x = p.x - p.tz * e.w.lane, z = p.z + p.tx * e.w.lane;
      a.root.position.set(x, Math.floor(p.y / RISER) * RISER + RISER, z);
      a.root.rotation.y = Math.atan2(p.tx * e.w.dir, p.tz * e.w.dir);
      a.root.visible = true;
      // Resting men sit cross-legged by the wall; women pause standing.
      if (e.w.rest > 0) a.play(e.w.kind === 'man' && e.w.lane > 0.3 ? 'sit' : 'idle_m', 0.5);
      else a.play(e.w.kind === 'man' ? 'walk_m' : 'walk', 0.3, e.w.speed / (e.w.kind === 'man' ? 1.3 : 1.1));
      a.update(dt);
    }
    for (const slot of this.pool) if (!slot.w) slot.a.root.visible = false;
    void this.hf;
  }
}
