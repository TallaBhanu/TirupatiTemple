import { describe, expect, it } from 'vitest';
import { HeightField, type HeightMeta } from '../../src/world/heightfield';
import { RoadNetwork, type RoadData } from '../../src/world/roads';
import { pointInPoly, polyArea, Waters } from '../../src/world/water';
import { buildTerrainArrays } from '../../src/world/terrain';
import { matchLandmark } from '../../src/world/landmark-match';

/** A 2 km × 2 km plane rising 1 m per 10 m eastwards (a 10% grade), 30 m grid. */
function slope(): HeightField {
  const nx = 68, nz = 68, sp = 30;
  const meta: HeightMeta = { nx, nz, spacing: sp, minX: -1000, minZ: -1000, maxX: -1000 + (nx - 1) * sp, maxZ: -1000 + (nz - 1) * sp, hmin: 0, hmax: 0, origin: { lat: 0, lon: 0 } };
  const raw = new Uint16Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) raw[j * nx + i] = Math.round((500 + (meta.minX + i * sp) * 0.1) * 10);
  return new HeightField(meta, raw);
}

describe('HeightField', () => {
  it('interpolates a plane exactly between grid nodes', () => {
    const hf = slope();
    expect(hf.demHeight(0, 0)).toBeCloseTo(500, 1);
    expect(hf.demHeight(123.4, -77)).toBeCloseTo(512.34, 1);
  });

  it('gives an upward normal tilted against the slope', () => {
    const n = slope().normal(0, 0, { x: 0, y: 0, z: 0 });
    expect(n.y).toBeGreaterThan(0.99);
    expect(n.x).toBeLessThan(0); // terrain rises to +X, so the normal leans to -X
  });
});

describe('RoadNetwork', () => {
  const hf = slope();
  const road: RoadData = { kind: 'road', cls: 'secondary', pts: [[-500, 0], [500, 0]], width: 7 };
  const net = new RoadNetwork([road], hf);

  it('flattens terrain to the road profile on the carriageway and leaves it alone far away', () => {
    const on = net.influence(0, 1);
    expect(on).not.toBeNull();
    expect(on![1]).toBe(1);
    expect(net.influence(0, 40)).toBeNull();
  });

  it('keeps an even grade along the road', () => {
    const r = net.roads[0];
    const mid = Math.floor(r.sy.length / 2);
    const grade = (r.sy[mid + 10] - r.sy[mid - 10]) / (r.sd[mid + 10] - r.sd[mid - 10]);
    expect(grade).toBeCloseTo(0.1, 2);
  });

  it('builds ribbons that face up (not culled from above)', () => {
    const mesh = net.buildMeshes(-512, -512, 512, 512, undefined as never) as unknown as { geometry: { index: { array: ArrayLike<number> }; attributes: { position: { array: ArrayLike<number> } } } };
    const idx = mesh.geometry.index.array, p = mesh.geometry.attributes.position.array;
    const v = (i: number) => [p[idx[i] * 3], p[idx[i] * 3 + 1], p[idx[i] * 3 + 2]];
    const [a, b, c] = [v(0), v(1), v(2)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const ny = u[2] * w[0] - u[0] * w[2];
    expect(ny).toBeGreaterThan(0);
  });
});

describe('terrain chunks', () => {
  it('produce upward-facing triangles and a skirt', () => {
    const hf = slope();
    const a = buildTerrainArrays(hf, 0, 0, 512, 8);
    expect(a.pos.length / 3).toBe(81 + 32);
    const v = (i: number) => [a.pos[a.idx[i] * 3], a.pos[a.idx[i] * 3 + 1], a.pos[a.idx[i] * 3 + 2]];
    const [p0, p1, p2] = [v(0), v(1), v(2)];
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], w = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    expect(u[2] * w[0] - u[0] * w[2]).toBeGreaterThan(0);
  });
});

describe('water', () => {
  const sq: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
  it('point-in-polygon and area', () => {
    expect(pointInPoly(50, 50, sq)).toBe(true);
    expect(pointInPoly(150, 50, sq)).toBe(false);
    expect(Math.abs(polyArea(sq))).toBe(10000);
  });
  it('carves terrain below the water level inside a tank', () => {
    const hf = slope();
    const w = new Waters([{ kind: 'area', cls: 'pond', pts: sq }], hf);
    expect(w.bodies).toHaveLength(1);
    const inf = w.influence(50, 50)!;
    expect(inf[0]).toBeLessThan(w.bodies[0].level);
    expect(w.influence(300, 300)).toBeNull();
  });
});

describe('landmark matching', () => {
  const pois = [
    { name: 'Kapila Theertham', kind: 'place_of_worship', x: 100, z: 0, id: 'n/1' },
    { name: 'Kapila Theertham', kind: 'bus_stop', x: 0, z: 0, id: 'n/2' },
    { name: 'Kapila Theertham', kind: 'place_of_worship', x: 3000, z: 0, id: 'n/3' },
  ];
  it('ignores bus stops and picks the nearest real match', () => {
    expect(matchLandmark({ osm: ['kapila'] }, pois, 0, 0)!.poi.id).toBe('n/1');
  });
  it('respects osmKinds', () => {
    expect(matchLandmark({ osm: ['kapila'], osmKinds: ['bus_stop'] }, pois, 0, 0)!.poi.id).toBe('n/2');
  });
  it('rejects matches too far from the fallback', () => {
    expect(matchLandmark({ osm: ['kapila'] }, pois, 0, 9000)).toBeNull();
  });
});
