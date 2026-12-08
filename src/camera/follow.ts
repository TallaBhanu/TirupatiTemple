// Third-person orbit camera (GTA-style): mouse / right-hand drag orbits around the target,
// the wheel zooms, it never dips under the terrain, and in a vehicle it swings back behind
// the car when you stop steering the view.

import * as THREE from 'three';
import type { HeightField } from '../world/heightfield';

export class FollowCamera {
  yaw = 0;          // camera heading (rad): 0 looks -Z
  pitch = -0.18;    // negative looks down
  distance = 4.2;
  minDist = 1.6; maxDist = 14;
  height = 1.55;    // look-at height above the target's feet
  readonly target = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private idleLook = 0;
  autoBehind = false; // vehicles: swing behind the heading after a pause
  private initialised = false;
  /** Optional ground under the camera (stairs, road surface) and ceiling (covered walkway roof). */
  ground: ((x: number, z: number) => number) | null = null;
  ceiling: ((x: number, z: number) => number | null) | null = null;

  constructor(readonly camera: THREE.PerspectiveCamera, private hf: HeightField) {}

  look(dx: number, dy: number, wheel: number) {
    if (dx || dy) this.idleLook = 0;
    this.yaw -= dx * 0.0032;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0026, -1.15, 0.45);
    if (wheel) this.distance = THREE.MathUtils.clamp(this.distance * (wheel > 0 ? 1.15 : 0.87), this.minDist, this.maxDist);
  }

  /** targetYaw: the followed object's heading (used by autoBehind). */
  update(dt: number, target: THREE.Vector3, targetYaw: number, moving: boolean) {
    this.idleLook += dt;
    if (this.autoBehind && moving && this.idleLook > 1.2) {
      let d = targetYaw - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 2.2));
      this.pitch += (-0.2 - this.pitch) * (1 - Math.exp(-dt * 1.5));
    }
    this.target.copy(target).add(new THREE.Vector3(0, this.height, 0));
    if (!this.initialised) { this.cur.copy(this.target); this.initialised = true; }
    this.cur.lerp(this.target, 1 - Math.exp(-dt * 14));
    const cp = Math.cos(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, -Math.sin(this.pitch), Math.cos(this.yaw) * cp); // from target to camera
    // Pull in if the terrain is between the target and the camera.
    let d = this.distance;
    for (let i = 1; i <= 8; i++) {
      const t = (d * i) / 8;
      const px = this.cur.x + dir.x * t, py = this.cur.y + dir.y * t, pz = this.cur.z + dir.z * t;
      if ((this.ground ? this.ground(px, pz) : this.hf.height(px, pz)) + 0.35 > py) { d = Math.max(this.minDist * 0.6, t - 0.4); break; }
    }
    const p = this.camera.position.copy(this.cur).addScaledVector(dir, d);
    // Stay under the roof. The roof follows the steps, so on a steep flight it can be well below the
    // roof over the pilgrim by the time it reaches the camera: check the whole way back.
    let cy: number | null = null;
    if (this.ceiling) {
      for (let i = 0; i <= 6; i++) {
        const c = this.ceiling(target.x + (p.x - target.x) * i / 6, target.z + (p.z - target.z) * i / 6);
        if (c != null) cy = cy == null ? c : Math.min(cy, c);
      }
    }
    if (cy != null) p.y = Math.min(p.y, cy - 0.35);
    const g = (this.ground ? this.ground(p.x, p.z) : this.hf.height(p.x, p.z)) + 0.4;
    if (p.y < g && cy == null) p.y = g;
    this.camera.lookAt(this.cur);
  }

  snap() { this.initialised = false; }
}
