// Resolves landmark and Seven Hills positions from data/*.json, matching against OSM points of interest.

import landmarkData from '../../data/landmarks.json';
import hillData from '../../data/hills.json';
import { project, type Origin } from './geo';
import type { HeightField } from './heightfield';
import { matchLandmark } from './landmark-match';

export interface Poi { name: string; nameEn?: string; nameTe?: string; kind: string; x: number; z: number; id: string; ele?: number }

export interface Place {
  id: string; name: string; te?: string; group: string; info?: string;
  x: number; z: number; y: number;
  source: 'verified' | 'osm' | 'fallback';
  osmName?: string; osmId?: string;
}

export interface Hill extends Place { verified: boolean; note?: string }

export function resolveLandmarks(origin: Origin, pois: Poi[], hf: HeightField): Place[] {
  return landmarkData.landmarks.map((l) => {
    const fb = project(origin, l.lat, l.lon);
    let place: Place = { id: l.id, name: l.name, te: l.te, group: l.group, info: l.info, x: fb.x, z: fb.z, y: 0, source: l.verified ? 'verified' : 'fallback' };
    if (!l.verified) {
      const m = matchLandmark(l as { osm: string[]; osmKinds?: string[] }, pois, fb.x, fb.z);
      if (m) place = { ...place, x: m.poi.x, z: m.poi.z, source: 'osm', osmName: m.poi.name, osmId: m.poi.id };
    }
    place.y = hf.height(place.x, place.z);
    return place;
  });
}

export function resolveHills(origin: Origin, hf: HeightField): Hill[] {
  return hillData.hills.map((h) => {
    let { x, z } = project(origin, h.lat, h.lon);
    if (h.snapRadius > 0) {
      let best = -Infinity, bx = x, bz = z;
      for (let dz = -h.snapRadius; dz <= h.snapRadius; dz += 30) for (let dx = -h.snapRadius; dx <= h.snapRadius; dx += 30) {
        if (dx * dx + dz * dz > h.snapRadius * h.snapRadius) continue;
        const y = hf.demHeight(x + dx, z + dz);
        if (y > best) { best = y; bx = x + dx; bz = z + dz; }
      }
      x = bx; z = bz;
    }
    return { id: h.id, name: h.name, te: h.te, group: 'hill', info: h.note, x, z, y: hf.height(x, z), source: h.verified ? 'verified' : 'fallback', verified: h.verified, note: h.note };
  });
}

/** Nearest hill to a point (the hills have no surveyed boundaries, so "on" = nearest summit within 2.5 km). */
export function hillAt(hills: Hill[], x: number, z: number): Hill | null {
  let best: Hill | null = null, bd = 2500;
  for (const h of hills) { const d = Math.hypot(h.x - x, h.z - z); if (d < bd) { bd = d; best = h; } }
  return best;
}
