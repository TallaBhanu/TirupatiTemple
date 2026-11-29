#!/usr/bin/env node
// Downloads OpenStreetMap data (Overpass API) for the play area and converts it into game-ready,
// locally projected JSON in public/data/world/:
//   roads.json      polylines with class, width, lanes, oneway, name, surface (+ footpaths/steps)
//   buildings.json  footprints with height (and whether the height is real or a default)
//   water.json      ponds / tanks / reservoirs as polygons, streams as polylines
//   landuse.json    forest / scrub / residential / park polygons (drives terrain colour + trees)
//   pois.json       named points (temples, theerthams, peaks, stations, bus stands...)
// Raw Overpass responses are cached in data/raw/osm-*.json (delete them to re-download).
//
// Data © OpenStreetMap contributors, ODbL 1.0 — see docs/REFERENCES.md.

import fs from 'node:fs';
import path from 'node:path';
import { project } from '../src/world/geo.ts';
import { fetchOsmApi, toOverpassElements } from './osm-api.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const { bbox, origin } = world;
const B = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;

const MIRRORS = (process.env.OVERPASS_URLS || 'https://overpass.kumi.systems/api/interpreter,https://overpass-api.de/api/interpreter').split(',');

// Split into a few smaller queries: big ones time out on the public servers.
// Buildings (the dense town) are fetched per tile of the bbox and merged.
const TILES = [];
{
  const NX = 3, NY = 3;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) {
    const s = bbox.south + ((bbox.north - bbox.south) * j) / NY, n = bbox.south + ((bbox.north - bbox.south) * (j + 1)) / NY;
    const w = bbox.west + ((bbox.east - bbox.west) * i) / NX, e = bbox.west + ((bbox.east - bbox.west) * (i + 1)) / NX;
    TILES.push(`${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`);
  }
}
const QUERIES = {
  roads: `[out:json][timeout:180];(way["highway"](${B});way["railway"~"rail|platform"](${B});way["aerialway"](${B}););out tags geom;`,
  ...Object.fromEntries(TILES.map((t, i) => [`buildings-${i}`, `[out:json][timeout:180];(way["building"](${t});relation["building"](${t});way["man_made"~"tower|water_tower"](${t}););out tags geom;`])),
  water: `[out:json][timeout:180];(way["natural"="water"](${B});relation["natural"="water"](${B});way["waterway"](${B});way["landuse"~"reservoir|basin"](${B});way["leisure"="swimming_pool"](${B}););out tags geom;`,
  landuse: `[out:json][timeout:180];(way["landuse"](${B});relation["landuse"](${B});way["natural"~"wood|scrub|bare_rock|grassland|heath|cliff|ridge|arete"](${B});relation["natural"~"wood|scrub"](${B});way["leisure"~"park|garden"](${B});way["amenity"~"parking|place_of_worship"](${B});way["tourism"](${B});way["historic"](${B}););out tags geom;`,
  pois: `[out:json][timeout:180];(node["name"](${B});way["name"]["amenity"~"place_of_worship|bus_station|parking|hospital|marketplace"](${B});way["name"]["tourism"](${B});way["name"]["historic"](${B});way["name"]["building"~"temple|train_station"](${B});way["name"]["railway"="station"](${B}););out tags center;`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(key, q) {
  const cache = path.join(ROOT, 'data/raw', `osm-${key}.json`);
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  let lastErr;
  for (let attempt = 0; attempt < 8; attempt++) {
    const url = MIRRORS[attempt % MIRRORS.length];
    try {
      console.log(`  [${key}] ${url} (attempt ${attempt + 1})`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'tirumala-2026-map-import/0.1' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const json = JSON.parse(text);
      fs.mkdirSync(path.dirname(cache), { recursive: true });
      fs.writeFileSync(cache, text);
      return json;
    } catch (e) {
      lastErr = e;
      console.warn(`  [${key}] failed: ${e.message}`);
      await sleep(5000 * (attempt + 1));
    }
  }
  throw lastErr;
}

const r1 = (v) => Math.round(v * 10) / 10;
const proj = (p) => { const q = project(origin, p.lat, p.lon); return [r1(q.x), r1(q.z)]; };
const lineOf = (el) => (el.geometry || []).filter(Boolean).map(proj);

/** Outer rings of a way or multipolygon relation (closed polygons only). */
function ringsOf(el) {
  if (el.type === 'way') {
    const g = lineOf(el);
    return g.length >= 4 ? [g] : [];
  }
  if (el.type === 'relation') {
    // Stitch outer member ways into rings.
    const segs = (el.members || []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry.map(proj));
    const rings = [];
    while (segs.length) {
      let ring = segs.shift();
      let grown = true;
      while (grown && !samePt(ring[0], ring[ring.length - 1])) {
        grown = false;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const end = ring[ring.length - 1];
          if (samePt(end, s[0])) { ring = ring.concat(s.slice(1)); }
          else if (samePt(end, s[s.length - 1])) { ring = ring.concat(s.slice(0, -1).reverse()); }
          else continue;
          segs.splice(i, 1); grown = true; break;
        }
      }
      if (ring.length >= 4) rings.push(ring);
    }
    return rings;
  }
  return [];
}
const samePt = (a, b) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;

const ROAD_WIDTH = { // metres, typical Indian carriageways; used when OSM has no width/lanes
  motorway: 14, trunk: 10.5, primary: 9, secondary: 7.5, tertiary: 6.5, unclassified: 5.5, residential: 5,
  service: 4, living_street: 4.5, pedestrian: 6, track: 3.5, footway: 2.2, path: 1.8, steps: 3, cycleway: 2,
  trunk_link: 6, primary_link: 6, secondary_link: 5.5, tertiary_link: 5, road: 5,
};
const LANE_W = 3.25;

function roadOf(el) {
  const t = el.tags || {};
  const pts = lineOf(el);
  if (pts.length < 2) return null;
  if (t.railway) return { kind: 'rail', cls: t.railway, pts, name: t.name, width: t.railway === 'platform' ? 6 : 4.5 };
  if (t.aerialway) return { kind: 'aerialway', cls: t.aerialway, pts, name: t.name, width: 1 };
  const cls = t.highway;
  if (!cls || ['proposed', 'construction', 'platform', 'bus_stop', 'elevator', 'corridor', 'raceway'].includes(cls)) return null;
  const lanes = t.lanes ? parseInt(t.lanes, 10) : undefined;
  let width = t.width ? parseFloat(t.width) : undefined;
  if (!(width > 0)) width = lanes ? lanes * LANE_W + 1 : ROAD_WIDTH[cls] ?? 4;
  const pedestrian = ['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'track', 'bridleway'].includes(cls);
  return {
    kind: pedestrian ? 'path' : 'road', cls, pts, width: r1(width), lanes,
    oneway: t.oneway === 'yes' || t.oneway === '1' ? 1 : t.oneway === '-1' ? -1 : 0,
    name: t.name || t['name:en'], ref: t.ref, surface: t.surface, bridge: t.bridge === 'yes' || undefined,
    tunnel: t.tunnel === 'yes' || undefined, layer: t.layer ? parseInt(t.layer, 10) : undefined,
    motorVehicle: t.motor_vehicle || t.access, covered: t.covered, id: el.id,
  };
}

const LEVEL_H = 3.2;
function buildingOf(el) {
  const t = el.tags || {};
  const rings = ringsOf(el);
  if (!rings.length) return [];
  let height = t.height ? parseFloat(t.height) : NaN;
  let source = 'osm:height';
  if (!(height > 0) && t['building:levels']) { height = parseFloat(t['building:levels']) * LEVEL_H + 1; source = 'osm:levels'; }
  if (!(height > 0)) {
    source = 'default';
    const b = t.building;
    height = b === 'temple' || t.amenity === 'place_of_worship' ? 9 : b === 'house' || b === 'hut' ? 4.5 : b === 'shed' || b === 'roof' ? 3.5
      : b === 'apartments' || b === 'hotel' ? 13 : b === 'commercial' || b === 'retail' ? 8 : 6.5;
  }
  const minHeight = t.min_height ? parseFloat(t.min_height) : t['building:min_level'] ? parseFloat(t['building:min_level']) * LEVEL_H : 0;
  return rings.map((ring) => ({
    pts: ring.slice(0, -1), h: r1(height), minH: r1(minHeight) || undefined, hSrc: source,
    type: t.building || t.man_made, name: t.name || t['name:en'], roof: t['roof:shape'], colour: t['building:colour'],
    religion: t.religion, id: el.id,
  }));
}

function waterOf(el) {
  const t = el.tags || {};
  if (t.waterway) {
    const pts = lineOf(el);
    if (pts.length < 2 || pts.length && el.geometry && samePt(pts[0], pts[pts.length - 1]) && t.waterway === 'riverbank') return [];
    return [{ kind: 'line', cls: t.waterway, pts, name: t.name, width: t.waterway === 'river' ? 12 : t.waterway === 'canal' ? 6 : t.waterway === 'stream' ? 3 : 1.5, intermittent: t.intermittent === 'yes' || undefined }];
  }
  return ringsOf(el).map((ring) => ({ kind: 'area', cls: t.water || t.landuse || t.leisure || 'water', pts: ring.slice(0, -1), name: t.name || t['name:en'], id: el.id }));
}

function landuseOf(el) {
  const t = el.tags || {};
  const cls = t.landuse || t.natural || t.leisure || t.amenity || (t.tourism ? 'tourism' : null) || (t.historic ? 'historic' : null);
  if (!cls) return [];
  return ringsOf(el).map((ring) => ({ cls, pts: ring.slice(0, -1), name: t.name || t['name:en'], id: el.id }));
}

function poiOf(el) {
  const t = el.tags || {};
  const p = el.type === 'node' ? el : el.center;
  if (!p || !t.name) return null;
  const [x, z] = proj(p);
  const kind = t.highway === 'bus_stop' || ['platform', 'stop_position'].includes(t.public_transport) ? 'bus_stop' : t.natural || t.amenity || t.tourism || t.historic || t.railway || t.place || t.shop || t.leisure || t.building || t.highway || t.man_made || 'poi';
  if (['bus_stop', 'crossing', 'traffic_signals', 'street_lamp'].includes(kind) && !t.name) return null;
  return { name: t.name, nameEn: t['name:en'], nameTe: t['name:te'], kind, religion: t.religion, ele: t.ele ? parseFloat(t.ele) : undefined, x, z, id: `${el.type}/${el.id}` };
}

const out = path.join(ROOT, 'public/data/world');
fs.mkdirSync(out, { recursive: true });
const save = (f, v) => { fs.writeFileSync(path.join(out, f), JSON.stringify(v)); console.log(`  wrote ${f}: ${v.length} features`); };

// Source: the main OSM API (default, reliable for a small area) or Overpass (OSM_SOURCE=overpass).
const SOURCE = process.env.OSM_SOURCE || 'api';
console.log(`Fetching OSM data for bbox ${B} from ${SOURCE}`);
const raw = {};
if (SOURCE === 'overpass') {
  for (const [k, q] of Object.entries(QUERIES)) raw[k] = await overpass(k, q);
} else {
  const els = toOverpassElements(await fetchOsmApi(ROOT, bbox));
  const has = (el, k, re) => el.tags && el.tags[k] !== undefined && (!re || re.test(el.tags[k]));
  const area = (el) => el.type === 'way' || el.type === 'relation';
  raw.roads = { elements: els.filter((el) => el.type === 'way' && (has(el, 'highway') || has(el, 'railway', /^(rail|platform)$/) || has(el, 'aerialway'))) };
  raw['buildings-0'] = { elements: els.filter((el) => area(el) && (has(el, 'building') || has(el, 'man_made', /^(tower|water_tower)$/))) };
  raw.water = { elements: els.filter((el) => area(el) && (has(el, 'natural', /^water$/) || (el.type === 'way' && has(el, 'waterway')) || has(el, 'landuse', /^(reservoir|basin)$/) || has(el, 'leisure', /^swimming_pool$/))) };
  raw.landuse = { elements: els.filter((el) => area(el) && (has(el, 'landuse') || has(el, 'natural', /^(wood|scrub|bare_rock|grassland|heath|cliff|ridge|arete)$/) || has(el, 'leisure', /^(park|garden)$/) || has(el, 'amenity', /^(parking|place_of_worship)$/) || has(el, 'tourism') || has(el, 'historic'))) };
  // Every named feature (nodes, and ways/relations at their centre) is a candidate point of interest.
  raw.pois = { elements: els.filter((el) => has(el, 'name') && (el.type === 'node' || el.center) && !(el.type === 'way' && has(el, 'highway'))) };
  TILES.length = 1; // all buildings are in the single 'buildings-0' bucket
}

// Clip to the play area (+150 m): API tiles and long ways reach beyond it.
const C0 = project(origin, bbox.north, bbox.west), C1 = project(origin, bbox.south, bbox.east);
const inside = (pts) => pts.some(([x, z]) => x > C0.x - 150 && x < C1.x + 150 && z > C0.z - 150 && z < C1.z + 150);
const clip = (list, get = (f) => f.pts) => list.filter((f) => inside(get(f)));
const roads = clip(raw.roads.elements.map(roadOf).filter(Boolean));
const bseen = new Set();
const buildings = TILES.flatMap((_, i) => raw[`buildings-${i}`].elements)
  .filter((el) => !bseen.has(el.type + el.id) && bseen.add(el.type + el.id))
  .flatMap(buildingOf).filter((b) => inside(b.pts));
const water = clip(raw.water.elements.flatMap(waterOf));
const landuse = clip(raw.landuse.elements.flatMap(landuseOf));
const seen = new Set();
const pois = raw.pois.elements.map(poiOf).filter((p) => p && !seen.has(p.id) && seen.add(p.id) && inside([[p.x, p.z]]));

save('roads.json', roads);
save('buildings.json', buildings);
save('water.json', water);
save('landuse.json', landuse);
save('pois.json', pois);
const meta = { fetched: new Date().toISOString(), bbox, origin, licence: 'ODbL 1.0, © OpenStreetMap contributors', counts: { roads: roads.length, buildings: buildings.length, water: water.length, landuse: landuse.length, pois: pois.length } };
fs.writeFileSync(path.join(out, 'osm-meta.json'), JSON.stringify(meta, null, 2));
console.log('Done.', meta.counts);
