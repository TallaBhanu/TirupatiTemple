import { describe, expect, it } from 'vitest';
import { project, unproject, metresPerDegree } from '../../src/world/geo';

const origin = { lat: 13.6833, lon: 79.3472 };

function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

describe('geo projection', () => {
  it('maps the origin to (0, 0)', () => {
    const p = project(origin, origin.lat, origin.lon);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(0, 6);
  });

  it('puts east at +X and north at -Z', () => {
    expect(project(origin, origin.lat, origin.lon + 0.01).x).toBeGreaterThan(0);
    expect(project(origin, origin.lat + 0.01, origin.lon).z).toBeLessThan(0);
  });

  it('round-trips', () => {
    const ll = unproject(origin, 7767.3, 6228.8);
    const p = project(origin, ll.lat, ll.lon);
    expect(p.x).toBeCloseTo(7767.3, 4);
    expect(p.z).toBeCloseTo(6228.8, 4);
  });

  it('matches great-circle distance to within 0.3% across the play area', () => {
    const railway = { lat: 13.628, lon: 79.419 };
    const p = project(origin, railway.lat, railway.lon);
    const d = Math.hypot(p.x, p.z);
    const truth = haversine(origin, railway);
    expect(Math.abs(d - truth) / truth).toBeLessThan(0.003);
  });

  it('uses about 111 km per degree of latitude and 108 km per degree of longitude at 13.7° N', () => {
    const { mLat, mLon } = metresPerDegree(13.68);
    expect(mLat).toBeGreaterThan(110500); expect(mLat).toBeLessThan(110700);
    expect(mLon).toBeGreaterThan(108000); expect(mLon).toBeLessThan(108300);
  });
});
