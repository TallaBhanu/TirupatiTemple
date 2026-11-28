// Matching rule from a landmark definition (data/landmarks.json) to an OSM point of interest.
// Shared by the game and tools/report-landmarks.mjs so both agree.

export interface PoiLike { name: string; nameEn?: string; nameTe?: string; kind: string; x: number; z: number; id: string }
export interface LandmarkDef { osm: string[]; osmKinds?: string[] }

/** Transit stops and similar features are named after places but aren't the places themselves. */
const NOT_A_PLACE = new Set(['bus_stop', 'platform', 'stop_position', 'taxi', 'fuel', 'atm', 'toilets']);
const MAX_OFFSET = 4000; // m from the fallback position

export function matchLandmark<P extends PoiLike>(def: LandmarkDef, pois: P[], fx: number, fz: number): { poi: P; offset: number } | null {
  for (const pat of def.osm) {
    const re = new RegExp(pat, 'i');
    let best: P | null = null, bd = Infinity;
    for (const p of pois) {
      if (!(re.test(p.name) || (p.nameEn && re.test(p.nameEn)) || (p.nameTe && re.test(p.nameTe)))) continue;
      if (def.osmKinds ? !def.osmKinds.includes(p.kind) : NOT_A_PLACE.has(p.kind)) continue;
      const d = Math.hypot(p.x - fx, p.z - fz);
      if (d < bd && d < MAX_OFFSET) { bd = d; best = p; }
    }
    if (best) return { poi: best, offset: bd };
  }
  return null;
}
