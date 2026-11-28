import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import landmarks from '../../data/landmarks.json';
import hills from '../../data/hills.json';
import { HeightField } from '../../src/world/heightfield';
import { project } from '../../src/world/geo';

describe('data files', () => {
  it('name all Seven Hills exactly once', () => {
    const names = hills.hills.map((h) => h.name).sort();
    expect(names).toEqual(['Anjanadri', 'Garudadri', 'Narayanadri', 'Neeladri', 'Seshadri', 'Venkatadri', 'Vrushabhadri']);
  });
  it('mark every unverified hill TODO-VERIFY', () => {
    for (const h of hills.hills) if (!h.verified) expect(h.note).toMatch(/TODO-VERIFY/);
  });
  it('have unique landmark ids and OSM patterns that compile', () => {
    const ids = landmarks.landmarks.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of landmarks.landmarks) for (const p of l.osm) expect(() => new RegExp(p, 'i')).not.toThrow();
  });
});

const D = path.resolve(import.meta.dirname, '../../public/data/world');
describe.runIf(fs.existsSync(path.join(D, 'height.bin')))('imported DEM', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(D, 'height.json'), 'utf8'));
  const b = fs.readFileSync(path.join(D, 'height.bin'));
  const hf = new HeightField(meta, new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  const at = (lat: number, lon: number) => { const p = project(meta.origin, lat, lon); return hf.demHeight(p.x, p.z); };
  it('puts the temple on the plateau (850–900 m)', () => {
    const h = at(13.6833, 79.3472);
    expect(h).toBeGreaterThan(840); expect(h).toBeLessThan(910);
  });
  it('puts Tirupati town on the plains (~100–200 m)', () => {
    const h = at(13.628, 79.419);
    expect(h).toBeGreaterThan(100); expect(h).toBeLessThan(220);
  });
});
