// The playable pilgrim: walks and runs relative to the camera (GTA-style), follows the
// ground and the steps of the footpath, collides with buildings, statues and gates, and
// can't walk up cliffs or into deep water.

import * as THREE from 'three';
import { spawn, type Actor } from '../core/assets';
import type { HeightField } from '../world/heightfield';
import type { Collision } from '../world/collision';
import type { Waters } from '../world/water';

export const WALK = 1.45, RUN = 4.6; // m/s

export interface MoveInput { x: number; y: number; run: boolean } // x = right, y = forward (camera-relative), |v| ≤ 1

export class Player {
  readonly pos = new THREE.Vector3();
  yaw = 0; // facing (rad): 0 = -Z (north)
  speed = 0;
  actor: Actor | null;
  readonly group = new THREE.Group();
  radius = 0.32;
  /** Optional stair resolver: returns the tread height if (x, z) is on a staircase. */
  stairs: ((x: number, z: number) => number | null) | null = null;
  /** Optional road-surface resolver (road ribbons sit a little above the terrain). */
  surface: ((x: number, z: number) => number | null) | null = null;
  lastHit: string | null = null;
  distanceWalked = 0;
  stepsClimbed = 0;
  private lastY = 0;
  private fallback: THREE.Mesh | null = null;

  constructor(private hf: HeightField, private col: Collision, private waters: Waters | null) {
    this.actor = spawn('pilgrim');
    if (this.actor) {
      this.group.add(this.actor.root);
      this.actor.play('idle', 0);
    } else {
      // Asset missing: a simple capsule so the game still works.
      this.fallback = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.1, 4, 8), new THREE.MeshStandardMaterial({ color: '#eee6d6' }));
      this.fallback.position.y = 0.83;
      this.fallback.castShadow = true;
      this.group.add(this.fallback);
    }
    this.group.name = 'player';
  }

  groundAt(x: number, z: number) {
    const st = this.stairs?.(x, z);
    return st ?? this.surface?.(x, z) ?? this.hf.height(x, z);
  }

  place(x: number, z: number, yaw = this.yaw) {
    this.pos.set(x, this.groundAt(x, z), z);
    this.lastY = this.pos.y;
    this.yaw = yaw;
    this.sync();
  }

  /** cameraYaw: the follow camera's heading, so "forward" means away from the camera. */
  update(dt: number, input: MoveInput, cameraYaw: number) {
    const mag = Math.min(1, Math.hypot(input.x, input.y));
    const target = mag < 0.08 ? 0 : (input.run ? RUN : WALK) * Math.max(0.35, mag);
    this.speed += (target - this.speed) * (1 - Math.exp(-dt * 8));
    if (mag >= 0.08) {
      // Desired heading in world space from camera-relative stick.
      const want = cameraYaw + Math.atan2(-input.x, input.y);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 10));
    }
    if (this.speed > 0.01) {
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      let nx = this.pos.x + fx * this.speed * dt, nz = this.pos.z + fz * this.speed * dt;
      // Too steep (cliff faces, judged over 0.6 m of terrain) or deep water: stay put.
      // Stairs are always walkable.
      const probe = 0.6;
      const onStairs = this.stairs?.(this.pos.x + fx * probe, this.pos.z + fz * probe) != null;
      const h0 = this.hf.height(this.pos.x, this.pos.z), h1 = this.hf.height(this.pos.x + fx * probe, this.pos.z + fz * probe);
      const deep = this.waters?.bodyAt(nx, nz);
      const blocked = (!onStairs && (h1 - h0) / probe > 1.1) || (deep && deep.level - this.hf.height(nx, nz) > 1.1);
      if (blocked) { nx = this.pos.x; nz = this.pos.z; this.speed *= 0.5; }
      const r = this.col.resolve(nx, nz, this.radius, false, this.pos.y);
      this.lastHit = r.hit;
      const moved = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
      this.distanceWalked += moved;
      this.pos.x = r.x; this.pos.z = r.z;
    }
    const g = this.groundAt(this.pos.x, this.pos.z);
    // Smooth small drops (steps down) but never sink into the ground.
    this.pos.y = g > this.pos.y ? g : this.pos.y + (g - this.pos.y) * (1 - Math.exp(-dt * 18));
    if (this.stairs && this.pos.y - this.lastY > 0.1) this.stepsClimbed += Math.round((this.pos.y - this.lastY) / 0.15);
    this.lastY = this.pos.y;
    this.animate(dt);
    this.sync();
  }

  private animate(dt: number) {
    const a = this.actor;
    if (!a) return;
    // Motion-captured Mixamo clips (anims.1.glb), retargeted with rest-pose alignment.
    if (this.speed < 0.15) a.play('idle_m', 0.3);
    else if (this.speed < 2.6) a.play('walk_m', 0.25, Math.max(0.6, this.speed / 1.4));
    else a.play('run_m', 0.25, Math.max(0.8, this.speed / 4.4));
    a.update(dt);
  }

  sync() {
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw + Math.PI; // model faces +Z; yaw 0 means facing -Z
  }

  set visible(v: boolean) { this.group.visible = v; }
}
