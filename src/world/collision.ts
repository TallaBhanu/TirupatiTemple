// 2D collision for people and vehicles moving over the height field: building footprints
// (polygons), round obstacles (statues, pillars, tree trunks) and walls/gates (segments).
// Bodies are circles; resolve() pushes a circle out of everything it overlaps.

export interface Segment { ax: number; az: number; bx: number; bz: number; tag?: string; enabled?: () => boolean; vehiclesOnly?: boolean; minY?: number; maxY?: number }
export interface Circle { x: number; z: number; r: number; tag?: string; vehiclesOnly?: boolean }

const CELL = 32;
const key = (cx: number, cz: number) => (cx + 8192) * 16384 + (cz + 8192);

export class Collision {
  private segs: Segment[] = [];
  private circles: Circle[] = [];
  private grid = new Map<number, { s: number[]; c: number[] }>();

  private cell(cx: number, cz: number) {
    const k = key(cx, cz);
    let e = this.grid.get(k);
    if (!e) this.grid.set(k, (e = { s: [], c: [] }));
    return e;
  }

  addSegment(s: Segment) {
    const i = this.segs.push(s) - 1;
    const x0 = Math.min(s.ax, s.bx) - 2, x1 = Math.max(s.ax, s.bx) + 2, z0 = Math.min(s.az, s.bz) - 2, z1 = Math.max(s.az, s.bz) + 2;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) this.cell(cx, cz).s.push(i);
  }

  /** Closed polygon (building footprint) as wall segments. */
  addPolygon(pts: [number, number][], tag?: string) {
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      this.addSegment({ ax, az, bx, bz, tag });
    }
  }

  addCircle(c: Circle) {
    const i = this.circles.push(c) - 1;
    for (let cx = Math.floor((c.x - c.r) / CELL); cx <= Math.floor((c.x + c.r) / CELL); cx++)
      for (let cz = Math.floor((c.z - c.r) / CELL); cz <= Math.floor((c.z + c.r) / CELL); cz++) this.cell(cx, cz).c.push(i);
  }

  /**
   * Pushes a circle body at (x, z) with radius r out of every obstacle. Returns the corrected
   * position and the tag of the last thing hit (or null). vehicle=true also collides with
   * vehicle-only obstacles (gates, bollards).
   */
  resolve(x: number, z: number, r: number, vehicle = false, y = 0): { x: number; z: number; hit: string | null; nx: number; nz: number } {
    let hit: string | null = null, nx = 0, nz = 0;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const seenS = new Set<number>(), seenC = new Set<number>();
      for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
        for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
          const e = this.grid.get(key(cx, cz));
          if (!e) continue;
          for (const i of e.s) {
            if (seenS.has(i)) continue; seenS.add(i);
            const s = this.segs[i];
            if (s.vehiclesOnly && !vehicle) continue;
            if (s.enabled && !s.enabled()) continue;
            if (s.minY !== undefined && y < s.minY) continue;
            if (s.maxY !== undefined && y > s.maxY) continue;
            const dx = s.bx - s.ax, dz = s.bz - s.az;
            const L2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
            const px = s.ax + dx * t, pz = s.az + dz * t;
            let ox = x - px, oz = z - pz;
            const d = Math.hypot(ox, oz);
            if (d >= r) continue;
            if (d < 1e-6) { ox = -dz; oz = dx; } // on the line: push to the left side
            const l = Math.hypot(ox, oz) || 1;
            x = px + (ox / l) * r; z = pz + (oz / l) * r;
            nx = ox / l; nz = oz / l; hit = s.tag ?? 'wall'; moved = true;
          }
          for (const i of e.c) {
            if (seenC.has(i)) continue; seenC.add(i);
            const c = this.circles[i];
            if (c.vehiclesOnly && !vehicle) continue;
            const ox = x - c.x, oz = z - c.z, d = Math.hypot(ox, oz), R = r + c.r;
            if (d >= R) continue;
            const l = d || 1;
            x = c.x + (ox / l) * R; z = c.z + (oz / l) * R;
            nx = ox / l; nz = oz / l; hit = c.tag ?? 'obstacle'; moved = true;
          }
        }
      if (!moved) break;
    }
    return { x, z, hit, nx, nz };
  }

  /** True if a point is inside any building footprint added with addPolygon (ray test on its segments). */
  get counts() { return { segments: this.segs.length, circles: this.circles.length }; }
}
