// Free-fly inspection camera (Phase 1). WASD to move, mouse to look, Space/E up, C/Q down,
// Shift ×4, scroll changes base speed. Never goes below the ground.

import * as THREE from 'three';
import type { Input } from '../core/input';
import type { HeightField } from '../world/heightfield';

export class FreeFlyCamera {
  yaw = 0; pitch = -0.25;
  speed = 60; // m/s
  readonly velocity = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera, private input: Input, private hf: HeightField) {}

  lookAt(target: THREE.Vector3) {
    const d = target.clone().sub(this.camera.position);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  update(dt: number) {
    const i = this.input;
    this.yaw -= i.mouseDX * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - i.mouseDY * 0.0022, -1.5, 1.5);
    if (i.wheel) this.speed = THREE.MathUtils.clamp(this.speed * (i.wheel < 0 ? 1.25 : 0.8), 3, 2000);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    this.camera.quaternion.copy(q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const want = new THREE.Vector3();
    if (i.down('KeyW') || i.down('ArrowUp')) want.add(fwd);
    if (i.down('KeyS') || i.down('ArrowDown')) want.sub(fwd);
    if (i.down('KeyD') || i.down('ArrowRight')) want.add(right);
    if (i.down('KeyA') || i.down('ArrowLeft')) want.sub(right);
    if (i.down('Space') || i.down('KeyE')) want.y += 1;
    if (i.down('KeyC') || i.down('KeyQ')) want.y -= 1;
    // Touch joystick and lift buttons (analog).
    want.addScaledVector(fwd, i.axisY).addScaledVector(right, i.axisX);
    want.y += i.axisUp;
    if (want.lengthSq() > 1) want.normalize();
    if (want.lengthSq() > 0) want.multiplyScalar(this.speed * (i.down('ShiftLeft') || i.down('ShiftRight') ? 4 : 1));
    this.velocity.lerp(want, 1 - Math.exp(-dt * 6));
    const p = this.camera.position.addScaledVector(this.velocity, dt);
    const m = this.hf.meta;
    p.x = THREE.MathUtils.clamp(p.x, m.minX, m.maxX);
    p.z = THREE.MathUtils.clamp(p.z, m.minZ, m.maxZ);
    const ground = this.hf.height(p.x, p.z);
    if (p.y < ground + 1.7) p.y = ground + 1.7;
    if (p.y > 6000) p.y = 6000;
  }
}
