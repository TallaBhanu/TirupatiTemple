// Real-world height field (Copernicus GLO-30, resampled to a 30 m local grid by tools/fetch-dem.mjs).
// Sampling is bicubic (Catmull-Rom) so slopes are smooth at the 4 m terrain LOD, and roads
// are blended in so carriageways are drivable rather than following every DEM bump.

export interface HeightMeta {
  nx: number; nz: number; spacing: number;
  minX: number; minZ: number; maxX: number; maxZ: number;
  hmin: number; hmax: number;
  origin: { lat: number; lon: number };
}

/** Something that can override terrain height near a point (roads, building pads, water). */
export interface HeightModifier {
  /** Returns [targetHeight, weight 0..1] or null if this modifier doesn't affect (x, z). */
  influence(x: number, z: number, base: number): [number, number] | null;
}

export class HeightField {
  readonly meta: HeightMeta;
  readonly data: Float32Array; // metres
  private modifiers: HeightModifier[] = [];

  constructor(meta: HeightMeta, raw: Uint16Array) {
    this.meta = meta;
    this.data = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) this.data[i] = raw[i] / 10;
    this.denoise();
  }

  /** `file` is height.bin normally; hosted builds that can't serve .bin pass height.wasm (same bytes). */
  static async load(base = './data/world/', file = 'height.bin'): Promise<HeightField> {
    const [meta, buf] = await Promise.all([
      fetch(base + 'height.json').then((r) => r.json()),
      // Some static hosts refuse .bin; the artifact build also publishes the same bytes as .wasm.
      fetch(base + file).then((r) => (r.ok || file !== 'height.bin' ? r : fetch(base + 'height.wasm'))).then((r) => {
        if (!r.ok) throw new Error(`height data: HTTP ${r.status}`);
        return r.arrayBuffer();
      }),
    ]);
    return new HeightField(meta, new Uint16Array(buf));
  }

  /**
   * The Copernicus product is a surface model: it includes tree canopy and roofs. A light
   * 3×3 smoothing removes single-pixel spikes (isolated tall trees / buildings) without
   * flattening ridges.
   */
  private denoise() {
    const { nx, nz } = this.meta;
    const src = this.data.slice();
    for (let j = 1; j < nz - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const c = src[j * nx + i];
        let sum = 0, mx = -Infinity;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const v = src[(j + dj) * nx + i + di]; sum += v; mx = Math.max(mx, v);
        }
        const mean = sum / 8;
        // Spike: higher than every neighbour by a few metres → pull towards the neighbours' mean.
        if (c > mx + 2) this.data[j * nx + i] = mean + 0.2 * (c - mean);
        else this.data[j * nx + i] = c * 0.6 + mean * 0.4;
      }
    }
  }

  addModifier(m: HeightModifier) { this.modifiers.push(m); }

  inBounds(x: number, z: number): boolean {
    const m = this.meta;
    return x >= m.minX && x <= m.maxX && z >= m.minZ && z <= m.maxZ;
  }

  private at(i: number, j: number): number {
    const { nx, nz } = this.meta;
    i = i < 0 ? 0 : i >= nx ? nx - 1 : i;
    j = j < 0 ? 0 : j >= nz ? nz - 1 : j;
    return this.data[j * nx + i];
  }

  /** Raw DEM height (bicubic), without road/pad modifiers. */
  demHeight(x: number, z: number): number {
    const m = this.meta;
    const fx = (x - m.minX) / m.spacing, fz = (z - m.minZ) / m.spacing;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const row = (jj: number) => cubic(this.at(i - 1, jj), this.at(i, jj), this.at(i + 1, jj), this.at(i + 2, jj), tx);
    return cubic(row(j - 1), row(j), row(j + 1), row(j + 2), tz);
  }

  /** Final ground height, including roads and other modifiers. */
  /**
   * Sub-grid relief the 30 m DEM can't resolve: gullies, mounds and rocky lumps (deterministic
   * value-noise fBm, ±~2 m). Roads and water override it through the modifiers.
   */
  detail(x: number, z: number): number {
    return (vnoise(x / 70, z / 70) - 0.5) * 3.2 + (vnoise(x / 23 + 17, z / 23 - 9) - 0.5) * 1.1 + (vnoise(x / 7 - 31, z / 7 + 5) - 0.5) * 0.3;
  }

  height(x: number, z: number): number {
    const base = this.demHeight(x, z) + this.detail(x, z);
    if (!this.modifiers.length) return base;
    let best: [number, number] | null = null;
    for (const mod of this.modifiers) {
      const r = mod.influence(x, z, base);
      if (r && (!best || r[1] > best[1])) best = r;
    }
    return best ? base + (best[0] - base) * best[1] : base;
  }

  normal(x: number, z: number, out: { x: number; y: number; z: number }, e = 2) {
    const hx = this.height(x + e, z) - this.height(x - e, z);
    const hz = this.height(x, z + e) - this.height(x, z - e);
    const len = Math.hypot(hx, 2 * e, hz);
    out.x = -hx / len; out.y = (2 * e) / len; out.z = -hz / len;
    return out;
  }
}

function hash2(i: number, j: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth 2D value noise in [0, 1]. */
export function vnoise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}
