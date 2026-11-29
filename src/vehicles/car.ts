// An arcade-realistic car for the ghat roads: weight on four wheel contacts (pitch and roll
// from the terrain), engine, brakes, engine braking downhill, gravity on slopes, a handbrake,
// lower grip off the asphalt, and collisions with buildings, barriers and no-vehicle zones.

import * as THREE from 'three';
import { spawn, type Actor } from '../core/assets';
import type { HeightField } from '../world/heightfield';
import type { Collision } from '../world/collision';
import type { RoadNetwork } from '../world/roads';

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean }

const WHEELBASE = 2.4, TRACK = 1.3, MAX_STEER = 0.55;
const MAX_SPEED = 19.5;   // m/s (~70 km/h)
const MAX_REVERSE = 5;

export class Car {
  readonly pos = new THREE.Vector3();
  yaw = 0;       // heading: 0 = -Z
  speed = 0;     // m/s along heading (negative = reverse)
  steer = 0;
  pitch = 0; roll = 0;
  readonly group = new THREE.Group();
  private actor: Actor | null;
  private wheels: THREE.Object3D[] = [];
  private wheelSpin = 0;
  occupied = false;
  lastHit: string | null = null;
  blockedMessage: string | null = null;
  odometer = 0;
  headlights: THREE.SpotLight;

  constructor(private hf: HeightField, private col: Collision, private roads: RoadNetwork, private blocked: (x: number, z: number) => string | null) {
    this.actor = spawn('car');
    if (this.actor) {
      this.group.add(this.actor.root);
      this.actor.root.traverse((o) => { if (/^wheel(\.\d+)?$/.test(o.name)) this.wheels.push(o); });
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.5, 3.6).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ color: '#d8c9a6' }));
      body.castShadow = true;
      this.group.add(body);
    }
    this.headlights = new THREE.SpotLight(0xfff1d0, 0, 60, 0.5, 0.5, 1.2);
    this.headlights.position.set(0, 0.8, 2.0);
    this.headlights.target.position.set(0, 0, 12);
    this.group.add(this.headlights, this.headlights.target);
    this.group.name = 'car';
  }

  place(x: number, z: number, yaw: number) {
    this.pos.set(x, this.hf.height(x, z), z);
    this.yaw = yaw; this.speed = 0;
    this.sync(0);
  }

  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  get kmh() { return Math.abs(this.speed) * 3.6; }

  onRoad(): boolean {
    const n = this.roads.nearest(this.pos.x, this.pos.z, (r) => r.kind === 'road');
    return !!n && n.dist < n.road.width / 2 + 0.8;
  }

  update(dt: number, inp: DriveInput) {
    const road = this.onRoad();
    // Slope along the heading (positive = uphill).
    const f = this.forward;
    const hF = this.hf.height(this.pos.x + f.x * WHEELBASE / 2, this.pos.z + f.z * WHEELBASE / 2);
    const hR = this.hf.height(this.pos.x - f.x * WHEELBASE / 2, this.pos.z - f.z * WHEELBASE / 2);
    const slope = Math.atan2(hF - hR, WHEELBASE);
    // Longitudinal forces.
    let acc = 0;
    if (inp.throttle > 0) acc += (this.speed < 0 ? 9 : 3.6 * (1 - Math.max(0, this.speed) / MAX_SPEED)) * inp.throttle;
    if (inp.brake > 0) acc -= this.speed > 0.3 ? 8.5 * inp.brake : (this.speed > -MAX_REVERSE ? 2.5 * inp.brake : 0);
    if (!inp.throttle && !inp.brake) acc -= Math.sign(this.speed) * Math.min(Math.abs(this.speed) / dt, 1.1); // engine braking
    if (inp.handbrake) acc -= Math.sign(this.speed) * Math.min(Math.abs(this.speed) / dt, 6.5);
    acc -= 9.81 * Math.sin(slope) * 0.9;                           // gravity on the incline
    acc -= this.speed * Math.abs(this.speed) * 0.0028 + this.speed * (road ? 0.02 : 0.45); // air drag, rolling (much more off-road)
    this.speed += acc * dt;
    if (!road) this.speed = THREE.MathUtils.clamp(this.speed, -3, 7); // rough ground: slow
    if (Math.abs(this.speed) < 0.05 && !inp.throttle && Math.abs(slope) < 0.12) this.speed = 0;
    // Steering (less lock at speed); handbrake lets the rear step out a little.
    const lock = MAX_STEER * (1 - Math.min(0.6, Math.abs(this.speed) / 30));
    this.steer += (inp.steer * lock - this.steer) * (1 - Math.exp(-dt * 6));
    const yawRate = (this.speed / WHEELBASE) * Math.tan(this.steer) * (inp.handbrake ? 1.35 : 1);
    this.yaw -= yawRate * dt;
    // Move and collide (two circles: front and rear axle).
    const nf = this.forward;
    let nx = this.pos.x + nf.x * this.speed * dt, nz = this.pos.z + nf.z * this.speed * dt;
    this.blockedMessage = null;
    const probeX = nx + nf.x * Math.sign(this.speed) * 2.2, probeZ = nz + nf.z * Math.sign(this.speed) * 2.2;
    const msg = this.speed !== 0 ? this.blocked(probeX, probeZ) : null;
    if (msg) { nx = this.pos.x; nz = this.pos.z; this.speed = 0; this.blockedMessage = msg; }
    let hit: string | null = null;
    for (const off of [1.25, -1.25]) {
      const cx = nx + nf.x * off, cz = nz + nf.z * off;
      const r = this.col.resolve(cx, cz, 0.95, true, this.pos.y);
      if (r.hit) { hit = r.hit; nx += r.x - cx; nz += r.z - cz; }
    }
    if (hit) { this.speed *= Math.abs(this.speed) > 4 ? -0.25 : 0.2; }
    this.lastHit = hit;
    this.odometer += Math.hypot(nx - this.pos.x, nz - this.pos.z);
    this.pos.x = nx; this.pos.z = nz;
    this.sync(dt);
  }

  private sync(dt: number) {
    const f = this.forward, r = new THREE.Vector3(-f.z, 0, f.x);
    const h = (dx: number, dz: number) => { const x = this.pos.x + dx, z = this.pos.z + dz; return this.roads.surfaceHeight(x, z) ?? this.hf.height(x, z); };
    const fl = h(f.x * 1.2 - r.x * TRACK / 2, f.z * 1.2 - r.z * TRACK / 2), fr = h(f.x * 1.2 + r.x * TRACK / 2, f.z * 1.2 + r.z * TRACK / 2);
    const rl = h(-f.x * 1.2 - r.x * TRACK / 2, -f.z * 1.2 - r.z * TRACK / 2), rr = h(-f.x * 1.2 + r.x * TRACK / 2, -f.z * 1.2 + r.z * TRACK / 2);
    const targetY = (fl + fr + rl + rr) / 4;
    this.pos.y = dt ? this.pos.y + (targetY - this.pos.y) * (1 - Math.exp(-dt * 15)) : targetY;
    const tp = Math.atan2((fl + fr) / 2 - (rl + rr) / 2, 2.4), tr = Math.atan2((fr + rr) / 2 - (fl + fr) / 2 + ((fl + rl) / 2 - (fl + fr) / 2), TRACK);
    this.pitch += (tp - this.pitch) * (dt ? 1 - Math.exp(-dt * 10) : 1);
    this.roll += (Math.atan2((fl + rl) / 2 - (fr + rr) / 2, TRACK) - this.roll) * (dt ? 1 - Math.exp(-dt * 10) : 1);
    void tr;
    this.group.position.copy(this.pos);
    // Model faces +Z; heading 0 means facing -Z.
    this.group.rotation.set(0, 0, 0);
    this.group.rotateY(this.yaw + Math.PI);
    this.group.rotateX(-this.pitch);
    this.group.rotateZ(this.roll);
    this.wheelSpin += (this.speed * dt) / 0.29;
    for (const w of this.wheels) w.rotation.x = -this.wheelSpin;
  }

  setHeadlights(on: boolean) { this.headlights.intensity = on ? 40 : 0; }

  /** Where the driver gets out (left side, India: right-hand drive, so the driver exits right). */
  exitPoint() {
    const f = this.forward;
    return { x: this.pos.x - f.z * 1.6, z: this.pos.z + f.x * 1.6 };
  }
}
