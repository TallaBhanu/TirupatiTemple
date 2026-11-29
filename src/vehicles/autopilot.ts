// Road routes and a simple driver: joins the OSM pieces of a named road (e.g. the Second Ghat
// Road) into one polyline from the bottom, and steers a car along it with a lookahead point,
// slowing for the hairpins. Used by tests, the attract mode and the promo-video recorder.

import type { RoadNetwork } from '../world/roads';
import type { Car, DriveInput } from './car';

export interface Route { x: number[]; z: number[]; y: number[]; d: number[]; length: number }

export function buildRoute(roads: RoadNetwork, name: RegExp, startX: number, startZ: number): Route | null {
  const pieces = roads.roads.filter((r) => r.kind === 'road' && name.test(r.name ?? ''));
  if (!pieces.length) return null;
  const used = new Set<number>();
  const x: number[] = [], z: number[] = [], y: number[] = [], d: number[] = [];
  // Start with the piece whose end is nearest the start point.
  let cur = pieces[0], best = Infinity, reversed = false;
  pieces.forEach((r) => {
    const n = r.sx.length - 1;
    const a = Math.hypot(r.sx[0] - startX, r.sz[0] - startZ), b = Math.hypot(r.sx[n] - startX, r.sz[n] - startZ);
    if (a < best) { best = a; cur = r; reversed = false; }
    if (b < best) { best = b; cur = r; reversed = true; }
  });
  let dist = 0;
  for (;;) {
    used.add(cur.index);
    const n = cur.sx.length;
    const idx = [...Array(n).keys()];
    if (reversed) idx.reverse();
    for (const i of idx) {
      if (x.length) {
        const step = Math.hypot(cur.sx[i] - x[x.length - 1], cur.sz[i] - z[z.length - 1]);
        if (step < 0.05) continue;
        dist += step;
      }
      x.push(cur.sx[i]); z.push(cur.sz[i]); y.push(cur.sy[i]); d.push(dist);
    }
    // Next piece: an unused one starting (or ending) where we stopped.
    const ex = x[x.length - 1], ez = z[z.length - 1];
    let next: typeof cur | null = null, nd = 25;
    for (const r of pieces) {
      if (used.has(r.index)) continue;
      const m = r.sx.length - 1;
      const a = Math.hypot(r.sx[0] - ex, r.sz[0] - ez), b = Math.hypot(r.sx[m] - ex, r.sz[m] - ez);
      if (a < nd) { nd = a; next = r; reversed = false; }
      if (b < nd && r.oneway !== 1) { nd = b; next = r; reversed = true; }
    }
    if (!next) break;
    cur = next;
  }
  return { x, z, y, d, length: dist };
}

/** Nearest route distance to a point (searching near a hint for speed). */
export function routeDistance(r: Route, px: number, pz: number, hint = -1): number {
  let best = 0, bd = Infinity;
  const i0 = hint >= 0 ? Math.max(0, hint - 60) : 0, i1 = hint >= 0 ? Math.min(r.x.length - 1, hint + 60) : r.x.length - 1;
  for (let i = i0; i < i1; i++) {
    const ax = r.x[i], az = r.z[i], bx = r.x[i + 1], bz = r.z[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2));
    const q = Math.hypot(ax + dx * t - px, az + dz * t - pz);
    if (q < bd) { bd = q; best = r.d[i] + Math.sqrt(L2) * t; }
  }
  return best;
}

export function routePoint(r: Route, d: number) {
  d = Math.max(0, Math.min(r.length, d));
  let lo = 0, hi = r.d.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.d[m] <= d) lo = m; else hi = m; }
  const t = (d - r.d[lo]) / Math.max(1e-6, r.d[hi] - r.d[lo]);
  const x = r.x[lo] + (r.x[hi] - r.x[lo]) * t, z = r.z[lo] + (r.z[hi] - r.z[lo]) * t;
  const tx = r.x[hi] - r.x[lo], tz = r.z[hi] - r.z[lo], l = Math.hypot(tx, tz) || 1;
  return { x, z, y: r.y[lo] + (r.y[hi] - r.y[lo]) * t, tx: tx / l, tz: tz / l, i: lo };
}

export class Driver {
  private hint = -1;
  /** Target cruising speed (m/s) on straights; hairpins are slower. */
  cruise = 11;
  /** Lane offset to the left of the centreline (India drives on the left). One-way roads: small. */
  lane = 0.5;
  stopAt: number | null = null; // route distance to stop at (e.g. a barrier)
  progress = 0;

  constructor(public route: Route) {}

  private stuck = 0;
  private reversing = 0;

  inputs(car: Car, dt = 1 / 30): DriveInput {
    // Wedged against a wall: back up with opposite lock for a moment.
    if (this.reversing > 0) { this.reversing -= dt; return { throttle: 0, brake: 1, steer: -Math.sign(car.steer || 1), handbrake: false }; }
    if (car.lastHit && Math.abs(car.speed) < 0.6) { this.stuck += dt; if (this.stuck > 0.8) { this.stuck = 0; this.reversing = 1.4; } } else this.stuck = 0;
    const d = routeDistance(this.route, car.pos.x, car.pos.z, this.hint);
    this.progress = d;
    this.hint = routePoint(this.route, d).i;
    const speed = Math.max(0, car.speed);
    const look = routePoint(this.route, d + 7 + speed * 0.9);
    // Keep left of the centreline.
    const tx = look.x + look.tz * this.lane, tz = look.z - look.tx * this.lane; // left of the centreline
    const want = Math.atan2(-(tx - car.pos.x), -(tz - car.pos.z));
    let diff = want - car.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // Curvature ahead → slow down for hairpins.
    const a = routePoint(this.route, d + 10), b = routePoint(this.route, d + 30);
    const turn = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz));
    let target = this.cruise * (1 - Math.min(0.7, turn * 0.9));
    if (this.stopAt !== null) target = Math.min(target, Math.max(0, (this.stopAt - d) * 0.45));
    const steer = Math.max(-1, Math.min(1, -diff * 2.4));
    return { throttle: speed < target ? Math.min(1, (target - speed) * 0.5 + 0.2) : 0, brake: speed > target + 1 ? Math.min(1, (speed - target) * 0.3) : 0, steer, handbrake: false };
  }
}
