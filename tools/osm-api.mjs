// Fetches raw OSM data for a bbox from the main OpenStreetMap API (/api/0.6/map), in tiles,
// and returns elements shaped like Overpass "out geom" output so fetch-osm.mjs can process
// either source the same way. Tiles that exceed the API's node limit are split recursively.
// Each tile's XML is cached under data/raw/osm-api/.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const API = 'https://api.openstreetmap.org/api/0.6/map';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}
const attr = (s, k) => { const m = s.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? decode(m[1]) : undefined; };

/** Minimal streaming-free parser for OSM XML 0.6 (nodes, ways, relations with tags). */
export function parseOsmXml(xml, into) {
  const re = /<(node|way|relation)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, type, attrs, , body] = m;
    const id = Number(attr(attrs, 'id'));
    const tags = {};
    if (body) for (const t of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) tags[decode(t[1])] = decode(t[2]);
    if (type === 'node') into.nodes.set(id, { lat: Number(attr(attrs, 'lat')), lon: Number(attr(attrs, 'lon')), tags });
    else if (type === 'way') into.ways.set(id, { nds: body ? [...body.matchAll(/<nd ref="(\d+)"/g)].map((x) => Number(x[1])) : [], tags });
    else into.relations.set(id, { members: body ? [...body.matchAll(/<member type="(\w+)" ref="(\d+)" role="([^"]*)"/g)].map((x) => ({ type: x[1], ref: Number(x[2]), role: decode(x[3]) })) : [], tags });
  }
}

async function fetchTile(cacheDir, s, w, n, e, depth = 0) {
  const name = `${s.toFixed(4)}_${w.toFixed(4)}_${n.toFixed(4)}_${e.toFixed(4)}.osm`;
  const file = path.join(cacheDir, name);
  if (fs.existsSync(file)) return [file];
  const url = `${API}?bbox=${w},${s},${e},${n}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'tirumala-2026-map-import/0.1 (educational game)' }, signal: AbortSignal.timeout(120_000) });
      if (res.status === 400 || res.status === 509) {
        // Too many nodes (400) or bandwidth limit (509): split / back off.
        if (res.status === 509) { await sleep(30_000); continue; }
        if (depth > 5) throw new Error('tile still too large at depth 5');
        console.log(`    split ${name}`);
        const ms = (s + n) / 2, mw = (w + e) / 2;
        const out = [];
        for (const [a, b, c, d] of [[s, w, ms, mw], [s, mw, ms, e], [ms, w, n, mw], [ms, mw, n, e]]) out.push(...(await fetchTile(cacheDir, a, b, c, d, depth + 1)));
        return out;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(file, await res.text());
      return [file];
    } catch (err) {
      console.warn(`    ${name}: ${err.message} (attempt ${attempt + 1})`);
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error(`failed to fetch ${name}`);
}

/** Returns { nodes, ways, relations } merged across tiles. */
export async function fetchOsmApi(root, bbox, step = 0.02) {
  const cacheDir = path.join(root, 'data/raw/osm-api');
  // The repository carries a dated snapshot of the raw tiles; unpack it instead of re-downloading.
  const snapshot = path.join(root, 'data/raw/osm-api-snapshot.tgz');
  if (!fs.existsSync(cacheDir) && fs.existsSync(snapshot) && !process.env.OSM_REFRESH) {
    console.log('  unpacking', path.relative(root, snapshot), '(set OSM_REFRESH=1 to download fresh data)');
    execFileSync('tar', ['xzf', snapshot, '-C', path.join(root, 'data/raw')]);
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  const files = [];
  const rows = Math.ceil((bbox.north - bbox.south) / step), cols = Math.ceil((bbox.east - bbox.west) / step);
  let k = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const s = bbox.south + j * step, w = bbox.west + i * step;
    const n = Math.min(bbox.north, s + step), e = Math.min(bbox.east, w + step);
    k++;
    process.stdout.write(`  tile ${k}/${rows * cols}\r`);
    files.push(...(await fetchTile(cacheDir, s, w, n, e)));
  }
  console.log(`  ${files.length} tiles cached in ${path.relative(root, cacheDir)}`);
  const data = { nodes: new Map(), ways: new Map(), relations: new Map() };
  for (const f of files) parseOsmXml(fs.readFileSync(f, 'utf8'), data);
  return data;
}

/** Converts parsed data to Overpass-like elements with inline geometry ("out geom" / "out center"). */
export function toOverpassElements(data) {
  const geom = (nds) => nds.map((r) => data.nodes.get(r)).filter(Boolean).map((p) => ({ lat: p.lat, lon: p.lon }));
  const els = [];
  for (const [id, n] of data.nodes) if (Object.keys(n.tags).length) els.push({ type: 'node', id, lat: n.lat, lon: n.lon, tags: n.tags });
  for (const [id, w] of data.ways) {
    const g = geom(w.nds);
    if (g.length < 2) continue;
    const c = g.reduce((a, p) => ({ lat: a.lat + p.lat / g.length, lon: a.lon + p.lon / g.length }), { lat: 0, lon: 0 });
    els.push({ type: 'way', id, tags: w.tags, geometry: g, center: c });
  }
  for (const [id, r] of data.relations) {
    const members = r.members.map((m) => (m.type === 'way' && data.ways.has(m.ref) ? { ...m, geometry: geom(data.ways.get(m.ref).nds) } : m));
    const pts = members.flatMap((m) => m.geometry || []);
    const center = pts.length ? pts.reduce((a, p) => ({ lat: a.lat + p.lat / pts.length, lon: a.lon + p.lon / pts.length }), { lat: 0, lon: 0 }) : undefined;
    els.push({ type: 'relation', id, tags: r.tags, members, center });
  }
  return els;
}
