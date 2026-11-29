// Wildlife of the Seshachalam hills along the footpath and ghat road: herds of chital (spotted
// deer) that graze, wander and bolt when you come close, and bonnet macaques sitting on the
// walls and parapets. Only animals near the camera are animated.

import * as THREE from 'three';
import { ASSETS, spawn, type Actor } from '../core/assets';
import type { HeightField } from '../world/heightfield';
import type { RoadNetwork } from '../world/roads';
import type { Waters } from '../world/water';
import type { PathChain } from '../world/shrines';
import { along } from '../world/shrines';
import { vnoise } from '../world/heightfield';

function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Paints the chital coat into vertex colours once: rufous back with white spots, white belly. */
export function paintChital() {
  const g = ASSETS.deer?.gltf.scene;
  if (!g || g.userData.painted) return;
  g.userData.painted = true;
  g.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    const geo = m.geometry, pos = geo.attributes.position;
    if (!pos) return;
    geo.computeBoundingBox();
    const b = geo.boundingBox!, size = b.getSize(new THREE.Vector3());
    const up = size.y >= size.z ? 1 : 2; // which local axis is "up" in this mesh
    const col = new Float32Array(pos.count * 3);
    const rufous = new THREE.Color('#a8622f'), dark = new THREE.Color('#6b3a1c'), white = new THREE.Color('#efe9dc'), c = new THREE.Color();
    const big = Math.max(size.x, size.y, size.z);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const h = up === 1 ? (y - b.min.y) / size.y : (z - b.min.z) / size.z;
      const s = 18 / big;
      const spot = vnoise(x * s + 3.1, (up === 1 ? z : y) * s - 7.7) * 0.6 + vnoise(x * s * 2.1, y * s * 2.1 + z * s) * 0.4;
      c.copy(rufous).lerp(dark, Math.max(0, h - 0.78) * 2.5); // darker dorsal stripe
      if (h > 0.42 && h < 0.8 && spot > 0.66) c.copy(white);   // spots on the flanks
      if (h < 0.42 && h > 0.25) c.lerp(white, 0.85);          // belly
      if (h <= 0.25) c.lerp(new THREE.Color('#8a5634'), 0.4); // legs
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    // The body's material is (confusingly) named "eye_tex"; real eyeballs are the tiny meshes.
    if (mat && pos.count > 300) { mat.vertexColors = true; mat.color.set('#ffffff'); mat.roughness = 0.9; mat.needsUpdate = true; }
  });
}

interface Deer { a: Actor; x: number; z: number; yaw: number; tx: number; tz: number; state: 'graze' | 'walk' | 'flee'; t: number; speed: number; herd: Herd }
interface Herd { cx: number; cz: number; deer: Deer[] }
interface Monkey { g: THREE.Object3D; x: number; z: number; y: number; t: number; baseYaw: number; phase: number }

export class Wildlife {
  readonly group = new THREE.Group();
  readonly herds: Herd[] = [];
  readonly monkeys: Monkey[] = [];
  /** Threat positions (player, car) deer run from. */
  threats: { x: number; z: number; r: number }[] = [];

  constructor(private hf: HeightField, private roads: RoadNetwork, private waters: Waters, chains: PathChain[], opts: { herds: number; monkeys: number }) {
    this.group.name = 'wildlife';
    const rnd = mulberry(2026);
    if (ASSETS.deer) paintChital();
    const ok = (x: number, z: number) => {
      if (!hf.inBounds(x, z) || waters.bodyAt(x, z)) return false;
      const n = roads.nearest(x, z);
      if (n && n.dist < n.road.width / 2 + 6) return false;
      const nr = { x: 0, y: 0, z: 0 };
      hf.normal(x, z, nr, 3);
      return nr.y > 0.86;
    };
    // Herds in the forest beside the Alipiri footpath (and a few near Srivari Mettu).
    const main = chains.find((c) => c.id === 'alipiri') ?? chains[0];
    for (let h = 0; h < opts.herds && ASSETS.deer && main; h++) {
      const c = h % 4 === 3 ? chains.find((k) => k.id === 'srivarimettu') ?? main : main;
      const a = along(c, 0.06 + rnd() * 0.88);
      let cx = 0, cz = 0, found = false;
      for (let tries = 0; tries < 20 && !found; tries++) {
        const side = rnd() < 0.5 ? -1 : 1, off = 22 + rnd() * 70;
        cx = a.x - a.tz * side * off; cz = a.z + a.tx * side * off;
        found = ok(cx, cz);
      }
      if (!found) continue;
      const herd: Herd = { cx, cz, deer: [] };
      const n = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const actor = spawn('deer', 0.8 + rnd() * 0.3);
        if (!actor) break;
        const x = cx + (rnd() - 0.5) * 14, z = cz + (rnd() - 0.5) * 14;
        const d: Deer = { a: actor, x, z, yaw: rnd() * Math.PI * 2, tx: x, tz: z, state: 'graze', t: rnd() * 6, speed: 0, herd };
        actor.play('idle', 0);
        if (actor.current) actor.current.time = rnd() * 3;
        this.group.add(actor.root);
        herd.deer.push(d);
      }
      this.herds.push(herd);
    }
    // Macaques on the footpath walls and the ghat-road parapets.
    if (ASSETS.monkey && main) {
      for (let i = 0; i < opts.monkeys; i++) {
        const onRoad = i % 2 === 1;
        let x: number, z: number, y: number;
        if (onRoad) {
          const ghat = roads.roads.filter((r) => /Ghat Road/i.test(r.name ?? ''));
          if (!ghat.length) continue;
          const r = ghat[Math.floor(rnd() * ghat.length)];
          const k = Math.floor(rnd() * (r.sx.length - 1));
          const tx = r.sx[k + 1] - r.sx[k], tz = r.sz[k + 1] - r.sz[k], l = Math.hypot(tx, tz) || 1;
          const side = rnd() < 0.5 ? -1 : 1, off = r.width / 2 + 0.7;
          x = r.sx[k] - (tz / l) * side * off; z = r.sz[k] + (tx / l) * side * off;
          y = r.sy[k] + 0.75; // sitting on the parapet
        } else {
          const a = along(main, rnd());
          const side = rnd() < 0.5 ? -1 : 1, off = 1.75;
          x = a.x - a.tz * side * off; z = a.z + a.tx * side * off;
          y = Math.floor(a.y / 0.16) * 0.16 + 0.16 + 0.45;
        }
        const group = 1 + Math.floor(rnd() * 3);
        for (let j = 0; j < group; j++) {
          const m = spawn('monkey', 0.85 + rnd() * 0.3);
          if (!m) break;
          const mx = x + (rnd() - 0.5) * 2.2, mz = z + (rnd() - 0.5) * 2.2;
          m.root.position.set(mx, y, mz);
          const yaw = rnd() * Math.PI * 2;
          m.root.rotation.y = yaw;
          this.group.add(m.root);
          this.monkeys.push({ g: m.root, x: mx, z: mz, y, t: rnd() * 5, baseYaw: yaw, phase: rnd() * 10 });
        }
      }
    }
  }

  get deerCount() { return this.herds.reduce((s, h) => s + h.deer.length, 0); }

  update(dt: number, cam: THREE.Vector3) {
    for (const h of this.herds) {
      const near = Math.hypot(h.cx - cam.x, h.cz - cam.z) < 420;
      for (const d of h.deer) {
        d.a.root.visible = near;
        if (!near) continue;
        this.think(d, dt);
        d.a.update(dt);
      }
    }
    for (const m of this.monkeys) {
      const near = Math.hypot(m.x - cam.x, m.z - cam.z) < 260;
      m.g.visible = near;
      if (!near) continue;
      m.t += dt;
      // Glance around now and then, with a little bob.
      m.g.rotation.y = m.baseYaw + Math.sin(m.t * 0.35 + m.phase) * 0.9 + (Math.sin(m.t * 2.3 + m.phase) > 0.97 ? 0.3 : 0);
      m.g.position.y = m.y + Math.abs(Math.sin(m.t * 1.7 + m.phase)) * 0.015;
    }
  }

  private think(d: Deer, dt: number) {
    d.t -= dt;
    // Flee from anything close.
    let fx = 0, fz = 0, threat = false;
    for (const t of this.threats) {
      const dx = d.x - t.x, dz = d.z - t.z, dist = Math.hypot(dx, dz);
      if (dist < t.r) { threat = true; fx += dx / (dist || 1); fz += dz / (dist || 1); }
    }
    if (threat) {
      if (d.state !== 'flee') { d.state = 'flee'; d.a.play('run', 0.15, 1.1); }
      d.t = 3 + Math.random() * 2;
      d.tx = d.x + fx * 40; d.tz = d.z + fz * 40;
    } else if (d.t <= 0) {
      if (d.state === 'graze' && Math.random() < 0.6) {
        d.state = 'walk'; d.a.play('walk', 0.3, 0.9);
        const ang = Math.random() * Math.PI * 2, r = Math.random() * 12;
        d.tx = d.herd.cx + Math.cos(ang) * r; d.tz = d.herd.cz + Math.sin(ang) * r;
        d.t = 6;
      } else { d.state = 'graze'; d.a.play('idle', 0.4); d.t = 4 + Math.random() * 8; }
    }
    const want = d.state === 'flee' ? 7.5 : d.state === 'walk' ? 1.1 : 0;
    d.speed += (want - d.speed) * (1 - Math.exp(-dt * 4));
    if (d.speed > 0.05) {
      const dx = d.tx - d.x, dz = d.tz - d.z, dist = Math.hypot(dx, dz);
      if (dist < 0.8 && d.state === 'walk') { d.state = 'graze'; d.a.play('idle', 0.4); d.t = 3 + Math.random() * 6; }
      const target = Math.atan2(dx, dz);
      let diff = target - d.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      d.yaw += diff * (1 - Math.exp(-dt * 5));
      const nx = d.x + Math.sin(d.yaw) * d.speed * dt, nz = d.z + Math.cos(d.yaw) * d.speed * dt;
      const n = { x: 0, y: 0, z: 0 };
      this.hf.normal(nx, nz, n, 2);
      if (n.y > 0.7 && !this.waters.bodyAt(nx, nz)) { d.x = nx; d.z = nz; }
      else { d.tx = d.herd.cx; d.tz = d.herd.cz; }
      if (d.state === 'flee' && d.t <= 0) { d.herd.cx = d.x; d.herd.cz = d.z; d.state = 'graze'; d.a.play('idle', 0.5); d.t = 5; }
    }
    d.a.root.position.set(d.x, this.hf.height(d.x, d.z), d.z);
    d.a.root.rotation.y = d.yaw;
  }
}
