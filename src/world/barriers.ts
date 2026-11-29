// Boom barriers and no-vehicle zones (data/barriers.json):
//  - the Alipiri security checkpoint on the up ghat road: wait at the boom for a short check,
//    then it lifts;
//  - the temple zone (Mada streets): roads entering it get a closed boom; cars are stopped at the
//    boundary with a message, people walk through;
//  - the footpaths are closed to vehicles.

import * as THREE from 'three';
import data from '../../data/barriers.json';
import { project } from './geo';
import { spawn } from '../core/assets';
import type { HeightField } from './heightfield';
import type { RoadNetwork } from './roads';
import type { Collision } from './collision';
import type { Poi } from './landmarks';
import type { PathChain } from './shrines';

export interface Boom { id: string; name: string; kind: 'checkpoint' | 'noVehicle'; x: number; z: number; y: number; dirX: number; dirZ: number; halfWidth: number; open: number; target: number; arm: THREE.Object3D; checkTimer: number; openTimer: number; checkSeconds: number; openSeconds: number; message: string }
export interface Zone { id: string; name: string; x: number; z: number; r: number; message: string }

function stripes(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas'); c.width = 128; c.height = 8;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f1ea' : '#c8191e'; g.fillRect(i * 16, 0, 16, 8); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
}

export class Barriers {
  readonly group = new THREE.Group();
  readonly booms: Boom[] = [];
  readonly zones: Zone[] = [];
  private closedGrid = new Map<string, [number, number][]>();

  constructor(origin: { lat: number; lon: number }, pois: Poi[], hf: HeightField, roads: RoadNetwork, col: Collision, chains: PathChain[],
    /** Optional: snaps a checkpoint onto a route (position + direction of travel). */
    snap?: (x: number, z: number) => { x: number; z: number; dirX: number; dirZ: number; halfWidth?: number } | null) {
    this.group.name = 'barriers';
    const poi = new Map(pois.map((p) => [p.id, p]));
    const armMat = stripes();
    const postMat = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.6 });
    const boothMat = new THREE.MeshStandardMaterial({ color: '#e9e3d3', roughness: 0.8 });

    const addBoom = (b: Omit<Boom, 'arm' | 'y' | 'open' | 'target' | 'checkTimer' | 'openTimer'>) => {
      const y = hf.height(b.x, b.z);
      const g = new THREE.Group();
      g.position.set(b.x, y, b.z);
      g.rotation.y = Math.atan2(b.dirX, b.dirZ); // local +Z along the road
      const hw = b.halfWidth;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.1, 0.35).translate(0, 0.55, 0), postMat);
      post.position.x = -hw - 0.4;
      const rest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.18).translate(0, 0.47, 0), postMat);
      rest.position.x = hw + 0.4;
      const pivot = new THREE.Group();
      pivot.position.set(-hw - 0.4, 1.0, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.9, 0.12, 0.12).translate((hw * 2 + 0.9) / 2, 0, 0), armMat);
      arm.castShadow = true;
      pivot.add(arm);
      const booth = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 1.6).translate(0, 1.2, 0), boothMat);
      booth.position.set(-hw - 2.2, 0, -1.2);
      booth.castShadow = booth.receiveShadow = true;
      g.add(post, rest, pivot, booth);
      const guard = spawn('man');
      if (guard) { guard.root.position.set(-hw - 1.1, 0, 0.8); guard.root.rotation.y = Math.PI / 2; guard.play('idle', 0); (guard as unknown as { _m: boolean })._m = true; g.add(guard.root); g.userData.guard = guard; }
      this.group.add(g);
      const boom: Boom = { ...b, y, arm: pivot, open: 0, target: 0, checkTimer: 0, openTimer: 0 };
      this.booms.push(boom);
      // The arm blocks vehicles only, and only while it is down.
      const nx = -b.dirZ, nz = b.dirX;
      col.addSegment({ ax: b.x - nx * (hw + 0.4), az: b.z - nz * (hw + 0.4), bx: b.x + nx * (hw + 0.4), bz: b.z + nz * (hw + 0.4), tag: b.id, vehiclesOnly: true, enabled: () => boom.open < 0.6 });
      return boom;
    };

    for (const c of data.checkpoints) {
      const p = poi.get(c.osm);
      const at = p ? { x: p.x, z: p.z } : project(origin, c.lat, c.lon);
      const rs = roads.nearest(at.x, at.z, (r) => r.kind === 'road' && (r.name ?? '').includes(c.road)) ?? roads.nearest(at.x, at.z, (r) => r.kind === 'road');
      if (!rs) continue;
      // Search a little along the named road for the closest point to the gate.
      const r = rs.road, s = rs.seg;
      const x = r.sx[s] + (r.sx[s + 1] - r.sx[s]) * rs.t, z = r.sz[s] + (r.sz[s + 1] - r.sz[s]) * rs.t;
      const tx = r.sx[s + 1] - r.sx[s], tz = r.sz[s + 1] - r.sz[s], l = Math.hypot(tx, tz) || 1;
      const sn = snap?.(x, z);
      addBoom({ id: c.id, name: c.name, kind: 'checkpoint', x: sn?.x ?? x, z: sn?.z ?? z, dirX: sn?.dirX ?? tx / l, dirZ: sn?.dirZ ?? tz / l, halfWidth: sn?.halfWidth ?? r.width / 2 + 0.3, checkSeconds: c.checkSeconds, openSeconds: c.openSeconds, message: 'Security check' });
    }

    for (const zdef of data.noVehicleZones) {
      const p = poi.get(zdef.centreOsm);
      if (!p) continue;
      const zone: Zone = { id: zdef.id, name: zdef.name, x: p.x, z: p.z, r: zdef.radius, message: zdef.message };
      this.zones.push(zone);
      // Booms where motor roads cross the boundary (one per crossing).
      const placed: { x: number; z: number }[] = [];
      for (const r of roads.roads) {
        if (r.kind !== 'road' || r.width < 4) continue;
        for (let i = 0; i < r.sx.length - 1; i++) {
          const d0 = Math.hypot(r.sx[i] - zone.x, r.sz[i] - zone.z) - zone.r, d1 = Math.hypot(r.sx[i + 1] - zone.x, r.sz[i + 1] - zone.z) - zone.r;
          if (Math.sign(d0) === Math.sign(d1)) continue;
          const t = d0 / (d0 - d1);
          const x = r.sx[i] + (r.sx[i + 1] - r.sx[i]) * t, z = r.sz[i] + (r.sz[i + 1] - r.sz[i]) * t;
          if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 25)) continue;
          placed.push({ x, z });
          const tx = r.sx[i + 1] - r.sx[i], tz = r.sz[i + 1] - r.sz[i], l = Math.hypot(tx, tz) || 1;
          addBoom({ id: `${zone.id}-${placed.length}`, name: zone.name, kind: 'noVehicle', x, z, dirX: tx / l, dirZ: tz / l, halfWidth: r.width / 2 + 0.3, checkSeconds: 0, openSeconds: 0, message: zone.message });
        }
      }
    }
    // Footpath points, minus those right beside a motor road (where the path meets or crosses it).
    for (const c of chains.filter((k) => data.pathsClosedToVehicles.includes(k.id))) {
      for (let i = 0; i < c.x.length; i++) {
        const n = roads.nearest(c.x[i], c.z[i], (r) => r.kind === 'road');
        if (n && n.dist < n.road.width / 2 + 5) continue;
        const k = `${Math.floor(c.x[i] / 16)},${Math.floor(c.z[i] / 16)}`;
        (this.closedGrid.get(k) ?? this.closedGrid.set(k, []).get(k)!).push([c.x[i], c.z[i]]);
      }
    }
  }

  /**
   * Called each frame with the vehicle (if any). Returns a message to show, or null.
   * A vehicle waiting at a checkpoint for checkSeconds gets the boom lifted.
   */
  update(dt: number, vehicle: { x: number; z: number; speed: number } | null): string | null {
    let msg: string | null = null;
    for (const b of this.booms) {
      if (b.kind === 'checkpoint') {
        const near = vehicle && Math.hypot(vehicle.x - b.x, vehicle.z - b.z) < 14;
        if (b.openTimer > 0) {
          b.openTimer -= dt;
          b.target = 1;
          if (near && b.openTimer > b.openSeconds - 2) msg = 'Security check complete — have a safe journey. Govinda!';
        } else if (near && Math.abs(vehicle!.speed) < 1.5) {
          b.checkTimer += dt;
          msg = `Security check… ${Math.max(0, b.checkSeconds - b.checkTimer).toFixed(1)} s`;
          if (b.checkTimer >= b.checkSeconds) { b.openTimer = b.openSeconds; b.checkTimer = 0; }
          b.target = 0;
        } else {
          if (near) msg = 'Alipiri checkpoint: stop at the barrier for the security check';
          b.checkTimer = 0; b.target = 0;
        }
      } else b.target = 0;
      b.open += (b.target - b.open) * (1 - Math.exp(-dt * 3));
      b.arm.rotation.z = b.open * 1.45;
      const guard = (b.arm.parent?.userData.guard) as { update?: (dt: number) => void } | undefined;
      guard?.update?.(dt);
    }
    return msg;
  }

  /** If a vehicle at (x, z) is somewhere it may not go, the message to show (and it must stop). */
  vehicleBlocked(x: number, z: number): string | null {
    for (const zn of this.zones) if (Math.hypot(x - zn.x, z - zn.z) < zn.r) return zn.message;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const [px, pz] of this.closedGrid.get(`${Math.floor(x / 16) + dx},${Math.floor(z / 16) + dz}`) ?? []) {
        if (Math.hypot(px - x, pz - z) < 3.5) return 'This is the pilgrims’ footpath — vehicles are not allowed. Park and walk.';
      }
    }
    return null;
  }
}
