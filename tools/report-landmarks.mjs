#!/usr/bin/env node
// Prints how each landmark in data/landmarks.json resolves against the imported OSM points of
// interest (the same rule the game uses), so positions can be checked and marked verified.
import fs from 'node:fs';
import path from 'node:path';
import { project } from '../src/world/geo.ts';
import { matchLandmark } from '../src/world/landmark-match.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const L = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/landmarks.json'), 'utf8')).landmarks;
const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/world/pois.json'), 'utf8'));
const origin = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/world/height.json'), 'utf8')).origin;
const q = process.argv[2];
if (q) { // search mode: node tools/report-landmarks.mjs <regex>
  const re = new RegExp(q, 'i');
  for (const p of P) if (re.test(p.name) || re.test(p.nameEn || '')) console.log(p.kind.padEnd(16), p.name, `(${p.x}, ${p.z})`, p.id);
  process.exit(0);
}
for (const l of L) {
  const fb = project(origin, l.lat, l.lon);
  const m = l.verified ? null : matchLandmark(l, P, fb.x, fb.z);
  const hit = m ? { ...m.poi, off: Math.round(m.offset) } : null;
  const src = l.verified ? 'verified' : hit ? 'osm' : 'FALLBACK (TODO-VERIFY)';
  console.log(`${l.id.padEnd(14)} ${src.padEnd(24)} ${hit ? `"${hit.name}" [${hit.kind}] ${hit.id}, ${hit.off} m from fallback` : ''}`);
}
