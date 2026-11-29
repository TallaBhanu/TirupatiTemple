// Promo-video scripts: each video is a list of shots (setup → autopilot → camera move).
// Rendered offline by tools/record-video.mjs with a fixed timestep, so every run is identical.

import * as THREE from 'three';
import type { Shot, Ctx } from './director';
import type { PathChain, PlacedThing } from '../world/shrines';
import { along } from '../world/shrines';
import type { Route } from '../vehicles/autopilot';
import { Driver, routePoint } from '../vehicles/autopilot';

export interface VideoCtx extends Ctx {
  chains: PathChain[]; placed: PlacedThing[]; route: Route; gateD: number;
  herds: { cx: number; cz: number; deer: { x: number; z: number }[] }[];
  monkeys: { x: number; z: number; y: number }[];
  setTime(h: number): void; setMode(m: 'foot' | 'car' | 'drone'): void; toFoot(x: number, z: number, yaw: number): void;
  ground(x: number, z: number): number;
  tank: { x0: number; x1: number; z0: number; z1: number; level: number } | null;
}

const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function look(cam: THREE.PerspectiveCamera, from: THREE.Vector3, to: THREE.Vector3, fov = 55) {
  cam.position.copy(from); cam.lookAt(to);
  if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
}
const placed = (c: VideoCtx, id: string) => c.placed.find((p) => p.id === id)!;
const chain = (c: VideoCtx, id = 'alipiri') => c.chains.find((k) => k.id === id)!;

/** Autopilot: walk the pilgrim along a footpath from fraction f0 (steering at a point ahead). */
function walkPath(c: VideoCtx, ch: PathChain, run = false) {
  const p = c.player.pos;
  let bi = 0, bd = Infinity;
  for (let i = 0; i < ch.x.length; i++) { const d = (ch.x[i] - p.x) ** 2 + (ch.z[i] - p.z) ** 2; if (d < bd) { bd = d; bi = i; } }
  const k = Math.min(ch.x.length - 1, bi + 4);
  const yaw = Math.atan2(-(ch.x[k] - p.x), -(ch.z[k] - p.z));
  return { move: { x: 0, y: 1, run }, cameraYaw: yaw };
}
function startOnPath(c: VideoCtx, ch: PathChain, f: number) {
  const a = along(ch, f);
  c.setMode('foot');
  c.toFoot(a.x, a.z, Math.atan2(-a.tx, -a.tz));
}

let driver: Driver | null = null;
function drive(c: VideoCtx, stopAt: number | null = null) {
  if (!driver || driver.route !== c.route) driver = new Driver(c.route);
  driver.stopAt = stopAt;
  return { drive: driver.inputs(c.car) };
}
function placeCar(c: VideoCtx, d: number) {
  const p = routePoint(c.route, d);
  c.car.place(p.x + p.tz * 0.6, p.z - p.tx * 0.6, Math.atan2(-p.tx, -p.tz));
  c.setMode('car');
  driver = null;
}

// ------------------------------------------------------------------------------------------------
// 1. Walk the Alipiri steps
export function videoSteps(): Shot[] {
  return [
    { // Aerial: Garuda at Alipiri, the hills behind (descending drone)
      duration: 4.5,
      setup: (c) => { const k = c as VideoCtx; k.setTime(6.9); startOnPath(k, chain(k), 0); },
      camera: (t, c, cam) => {
        const k = c as VideoCtx, g = placed(k, 'garuda-alipiri'), s = placed(k, 'alipiri-gopuram');
        const e = ease(t / 4.5);
        look(cam, V(g.x + lerp(60, 26, e), g.y + lerp(55, 14, e), g.z + lerp(70, 30, e)), V(lerp(g.x, s.x, e * 0.6), g.y + lerp(4, 10, e), lerp(g.z, s.z, e * 0.6)), 60);
      },
    },
    { // Behind the pilgrim, through the footpath gopuram onto the steps
      duration: 7,
      setup: (c) => { const k = c as VideoCtx; startOnPath(k, chain(k), 0); const a = along(chain(k), 0); k.toFoot(a.x - a.tx * 14, a.z - a.tz * 14, Math.atan2(-a.tx, -a.tz)); },
      inputs: (t, c) => walkPath(c as VideoCtx, chain(c as VideoCtx)),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, p = k.player.pos, yaw = k.player.yaw;
        const back = V(Math.sin(yaw), 0, Math.cos(yaw));
        look(cam, V(p.x + back.x * 4.2, p.y + 1.9 + t * 0.05, p.z + back.z * 4.2), V(p.x - back.x * 6, p.y + 2.4, p.z - back.z * 6), 62);
      },
    },
    { // Under the roof, walking towards camera: the forest on both sides
      duration: 6,
      setup: (c) => { const k = c as VideoCtx; startOnPath(k, chain(k), 0.33); },
      inputs: (t, c) => walkPath(c as VideoCtx, chain(c as VideoCtx)),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, p = k.player.pos, yaw = k.player.yaw;
        const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw)), side = V(Math.cos(yaw), 0, -Math.sin(yaw));
        look(cam, V(p.x + fwd.x * 4.6 + side.x * 0.5, p.y + 1.75, p.z + fwd.z * 4.6 + side.z * 0.5), V(p.x - fwd.x * 2, p.y + 1.15, p.z - fwd.z * 2), 64);
      },
    },
    { // Gali Gopuram: low camera ahead, the pilgrim climbs towards the tower
      duration: 6,
      setup: (c) => {
        const k = c as VideoCtx, ch = chain(k), gg = placed(k, 'gali-gopuram');
        let best = 0, bd = Infinity; ch.x.forEach((x, i) => { const d = Math.hypot(x - gg.x, ch.z[i] - gg.z); if (d < bd) { bd = d; best = i; } });
        startOnPath(k, ch, ch.d[best] / ch.length - 0.0045);
      },
      inputs: (t, c) => walkPath(c as VideoCtx, chain(c as VideoCtx)),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, gg = placed(k, 'gali-gopuram'), p = k.player.pos;
        const dx = p.x - gg.x, dz = p.z - gg.z, l = Math.hypot(dx, dz) || 1;
        const from = V(p.x + (dx / l) * 7 + (-dz / l) * 2.5, p.y + 1.1, p.z + (dz / l) * 7 + (dx / l) * 2.5);
        look(cam, from, V(lerp(p.x, gg.x, 0.35), lerp(p.y + 1.5, gg.y + 14, ease(t / 6) * 0.8 + 0.1), lerp(p.z, gg.z, 0.35)), 64);
      },
    },
    { // The giant Prasanna Anjaneya statue beside the footpath (7th mile, Anjanadri)
      duration: 6.5,
      setup: (c) => {
        const k = c as VideoCtx, ch = chain(k), h = placed(k, 'hanuman-7th-mile');
        let best = 0, bd = Infinity; ch.x.forEach((x, i) => { const d = Math.hypot(x - h.x, ch.z[i] - h.z); if (d < bd) { bd = d; best = i; } });
        startOnPath(k, ch, ch.d[best] / ch.length - 0.003);
      },
      inputs: (t, c) => walkPath(c as VideoCtx, chain(c as VideoCtx)),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, h = placed(k, 'hanuman-7th-mile'), p = k.player.pos, e = ease(t / 6.5);
        // Start behind the pilgrim, rise and swing to frame the statue over the hills.
        const dx = h.x - p.x, dz = h.z - p.z, l = Math.hypot(dx, dz) || 1;
        const from = V(p.x - (dx / l) * lerp(6, 14, e) + (-dz / l) * 4, p.y + lerp(2.2, 16, e), p.z - (dz / l) * lerp(6, 14, e) + (dx / l) * 4);
        look(cam, from, V(lerp(p.x, h.x, 0.55 + 0.4 * e), lerp(p.y + 2, h.y + 9, 0.4 + 0.6 * e), lerp(p.z, h.z, 0.55 + 0.4 * e)), 58);
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// 2. Drive the ghat road
export function videoDrive(): Shot[] {
  return [
    { // Up to the Alipiri checkpoint: stop, security check, the boom lifts
      duration: 9,
      setup: (c) => { const k = c as VideoCtx; k.setTime(9.2); placeCar(k, Math.max(2, k.gateD - 26)); },
      inputs: (t, c) => drive(c as VideoCtx, t < 5.6 ? (c as VideoCtx).gateD - 7 : null),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, b = routePoint(k.route, k.gateD), p = k.car.pos;
        // Locked-off shot beside the barrier, then pan with the car as it goes through.
        const from = V(b.x - b.tz * 7 + b.tx * 9, b.y + 2.4, b.z + b.tx * 7 + b.tz * 9);
        look(cam, from, V(lerp(p.x, b.x, 0.3), p.y + 1.2, lerp(p.z, b.z, 0.3)), 50);
      },
    },
    { // Chase cam up the first bends
      duration: 6,
      setup: (c) => { const k = c as VideoCtx; placeCar(k, k.gateD + 900); k.car.speed = 9; },
      inputs: (t, c) => drive(c as VideoCtx),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, p = k.car.pos, yaw = k.car.yaw;
        const back = V(Math.sin(yaw), 0, Math.cos(yaw));
        look(cam, V(p.x + back.x * 7.5, p.y + 2.6, p.z + back.z * 7.5), V(p.x - back.x * 8, p.y + 1.2, p.z - back.z * 8), 60);
      },
    },
    { // Drone over the hairpins, following the car
      duration: 7,
      setup: (c) => { const k = c as VideoCtx; placeCar(k, k.route.length * 0.42); k.car.speed = 7; },
      inputs: (t, c) => drive(c as VideoCtx),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, p = k.car.pos;
        const a = 0.6 + t * 0.12;
        look(cam, V(p.x + Math.cos(a) * 55, p.y + 70 - t * 3, p.z + Math.sin(a) * 55), V(p.x, p.y, p.z), 58);
      },
    },
    { // Low by the parapet: the car sweeps past
      duration: 4,
      setup: (c) => { const k = c as VideoCtx; placeCar(k, k.route.length * 0.3); k.car.speed = 9; },
      inputs: (t, c) => drive(c as VideoCtx),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, d0 = k.route.length * 0.3 + 30, pt = routePoint(k.route, d0), p = k.car.pos;
        look(cam, V(pt.x - pt.tz * 5.2, pt.y + 0.9, pt.z + pt.tx * 5.2), V(p.x, p.y + 0.9, p.z), 48);
      },
    },
    { // Near the top: the drone rises off the car to reveal the Tirumala plateau
      duration: 6,
      setup: (c) => { const k = c as VideoCtx; placeCar(k, k.route.length - 650); k.car.speed = 9; },
      inputs: (t, c) => drive(c as VideoCtx),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, p = k.car.pos, m = placed(k, 'mahadwaram'), e = ease(t / 6);
        const yaw = k.car.yaw, back = V(Math.sin(yaw), 0, Math.cos(yaw));
        look(cam, V(p.x + back.x * lerp(8, 30, e), p.y + lerp(3, 75, e), p.z + back.z * lerp(8, 30, e)), V(lerp(p.x, m.x, e * 0.85), lerp(p.y + 1, m.y + 10, e), lerp(p.z, m.z, e * 0.85)), 58);
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// 3. Wildlife of the Seven Hills
export function videoWildlife(): Shot[] {
  const herdIdx = 6;
  return [
    { // A chital herd grazing in the morning light (long lens, low)
      duration: 8,
      setup: (c) => { const k = c as VideoCtx; k.setTime(7.4); const h = k.herds[herdIdx]; k.setMode('foot'); k.toFoot(h.cx + 60, h.cz + 50, 0); },
      camera: (t, c, cam) => {
        const k = c as VideoCtx, h = k.herds[herdIdx];
        const y = k.ground(h.cx + 11, h.cz + 7);
        look(cam, V(h.cx + 11 - t * 0.3, y + 2.4, h.cz + 7), V(h.cx, k.ground(h.cx, h.cz) + 0.7, h.cz), 40);
      },
    },
    { // A pilgrim comes down the slope; the herd bolts
      duration: 7,
      setup: (c) => { const k = c as VideoCtx; const h = k.herds[herdIdx]; k.toFoot(h.cx + 20, h.cz - 4, Math.atan2(20, -4)); },
      inputs: () => ({ move: { x: 0, y: 1, run: false }, cameraYaw: undefined as unknown as number }),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, h = k.herds[herdIdx];
        const y = k.ground(h.cx - 9, h.cz + 8);
        look(cam, V(h.cx - 9, y + 2.6, h.cz + 8), V(h.cx + 3 - t * 2, y + 0.6, h.cz - 1 - t * 1.5), 50);
      },
    },
    { // Bonnet macaques on the ghat-road parapet
      duration: 6,
      setup: (c) => { const k = c as VideoCtx; k.setTime(8.2); const m = k.monkeys[1]; k.toFoot(m.x + 30, m.z + 30, 0); },
      camera: (t, c, cam) => {
        const k = c as VideoCtx, m = k.monkeys[1];
        const a = 0.4 + t * 0.12;
        look(cam, V(m.x + Math.cos(a) * 3.4, m.y + 0.6, m.z + Math.sin(a) * 3.4), V(m.x, m.y + 0.3, m.z), 45);
      },
    },
    { // Deer seen from the covered steps
      duration: 9,
      setup: (c) => {
        const k = c as VideoCtx, ch = chain(k);
        // the herd nearest to the path
        let bh = 0, bd = Infinity;
        k.herds.forEach((h, i) => { for (let j = 0; j < ch.x.length; j += 5) { const d = Math.hypot(ch.x[j] - h.cx, ch.z[j] - h.cz); if (d < bd && d > 25) { bd = d; bh = i; } } });
        (k as unknown as { _h: number })._h = bh;
        let bj = 0, bjd = Infinity; for (let j = 0; j < ch.x.length; j++) { const d = Math.hypot(ch.x[j] - k.herds[bh].cx, ch.z[j] - k.herds[bh].cz); if (d < bjd) { bjd = d; bj = j; } }
        startOnPath(k, ch, Math.max(0, ch.d[bj] / ch.length - 0.004));
      },
      inputs: (t, c) => walkPath(c as VideoCtx, chain(c as VideoCtx)),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, h = k.herds[(k as unknown as { _h: number })._h], p = k.player.pos;
        const e = ease(t / 9);
        look(cam, V(p.x + (p.x - h.cx) * 0.08, p.y + 1.7, p.z + (p.z - h.cz) * 0.08), V(lerp(p.x, h.cx, 0.6 + e * 0.3), p.y + lerp(1.2, 0.6, e), lerp(p.z, h.cz, 0.6 + e * 0.3)), lerp(60, 34, e));
      },
    },
  ];
}

// ------------------------------------------------------------------------------------------------
// 4. Tirumala temple at golden hour
export function videoTemple(): Shot[] {
  return [
    { // Drone reveal over the plateau to the Mahadwara Gopuram and the gold vimana
      duration: 8,
      setup: (c) => { const k = c as VideoCtx; k.setTime(17.35); const m = placed(k, 'mahadwaram'); k.setMode('foot'); k.toFoot(m.x + 40, m.z + 5, Math.PI / 2); },
      camera: (t, c, cam) => {
        const k = c as VideoCtx, m = placed(k, 'mahadwaram'), v = placed(k, 'ananda-nilayam'), e = ease(t / 8);
        look(cam, V(m.x + lerp(420, 140, e), m.y + lerp(160, 55, e), m.z + lerp(260, 70, e)), V(lerp(m.x, v.x, e * 0.7), lerp(m.y + 15, v.y + 12, e), lerp(m.z, v.z, e * 0.7)), 55);
      },
    },
    { // Low and close: the carved storeys of the Mahadwara Gopuram (tilt up)
      duration: 6,
      setup: (c) => { const k = c as VideoCtx; const m = placed(k, 'mahadwaram'); k.toFoot(m.x + 30, m.z + 4, Math.PI / 2); },
      inputs: () => ({ move: { x: 0, y: 1, run: false }, cameraYaw: Math.PI / 2 }),
      camera: (t, c, cam) => {
        const k = c as VideoCtx, m = placed(k, 'mahadwaram'), e = ease(t / 6);
        look(cam, V(m.x + 34, m.y + 1.6, m.z - 6 + t * 0.6), V(m.x, m.y + lerp(8, 30, e), m.z), 62);
      },
    },
    { // Orbit of the gold Ananda Nilayam (exterior), over the temple walls
      duration: 7,
      camera: (t, c, cam) => {
        const k = c as VideoCtx, v = placed(k, 'ananda-nilayam');
        const a = 1.9 + t * 0.16;
        look(cam, V(v.x + Math.cos(a) * 40, v.y + 26, v.z + Math.sin(a) * 40), V(v.x, v.y + 11, v.z), 50);
      },
    },
    { // The Dhwajasthambham and the Swami Pushkarini
      duration: 5,
      camera: (t, c, cam) => {
        const k = c as VideoCtx, d = placed(k, 'dhwaja'), e = ease(t / 5);
        look(cam, V(d.x + 9 - e * 3, d.y + 2 + e * 5, d.z + 11), V(d.x, d.y + lerp(6, 12, e), d.z), 58);
      },
    },
    { // Pushkarini at sunset, the central mandapam
      duration: 6,
      camera: (t, c, cam) => {
        const k = c as VideoCtx, tk = k.tank;
        const mp = placed(k, 'pushkarini-mandapam');
        const cx = mp?.x ?? (tk ? (tk.x0 + tk.x1) / 2 : 0), cz = mp?.z ?? (tk ? (tk.z0 + tk.z1) / 2 : 0), y = tk?.level ?? 850;
        const a = -0.6 + t * 0.1;
        look(cam, V(cx + Math.cos(a) * 42, y + 17 - t * 0.6, cz + Math.sin(a) * 42), V(cx, y + 3, cz), 55);
      },
    },
  ];
}

export const VIDEOS: Record<string, { title: string; shots: () => Shot[] }> = {
  steps: { title: 'Walk the Alipiri steps', shots: videoSteps },
  drive: { title: 'Drive the ghat road', shots: videoDrive },
  wildlife: { title: 'Wildlife of the Seven Hills', shots: videoWildlife },
  temple: { title: 'Tirumala at golden hour', shots: videoTemple },
};
