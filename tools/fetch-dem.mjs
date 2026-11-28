#!/usr/bin/env node
// Downloads the Copernicus GLO-30 DEM tile covering Tirumala–Tirupati, crops it to the play area
// (data/world.json), resamples it onto the game's local metric grid and writes:
//   public/data/world/height.bin   uint16 little-endian, elevation in decimetres (h = v / 10 m)
//   public/data/world/height.json  grid metadata (size, spacing, origin, min/max)
//   data/derived/height16.png      16-bit grayscale PNG (for inspection / other engines)
// The raw GeoTIFF is cached in data/raw/ so the script is re-runnable offline.
//
// Source: Copernicus DEM GLO-30 (ESA / Airbus), distributed via the AWS Open Data registry.
// Licence: "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under
// COPERNICUS by the European Union and ESA; all rights reserved" — free to use, see docs/REFERENCES.md.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fromArrayBuffer } from 'geotiff';
import { project, unproject } from '../src/world/geo.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const { bbox, origin, demSpacingMetres: SP } = world;

const tileLat = Math.floor(bbox.south), tileLon = Math.floor(bbox.west);
if (Math.floor(bbox.north) !== tileLat || Math.floor(bbox.east) !== tileLon) {
  throw new Error('Play area crosses a 1° tile boundary; extend this script to mosaic tiles.');
}
const ns = (tileLat >= 0 ? 'N' : 'S') + String(Math.abs(tileLat)).padStart(2, '0');
const ew = (tileLon >= 0 ? 'E' : 'W') + String(Math.abs(tileLon)).padStart(3, '0');
const name = `Copernicus_DSM_COG_10_${ns}_00_${ew}_00_DEM`;
const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;
const rawPath = path.join(ROOT, 'data/raw', `${name}.tif`);

fs.mkdirSync(path.dirname(rawPath), { recursive: true });
if (!fs.existsSync(rawPath)) {
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DEM download failed: HTTP ${res.status}`);
  fs.writeFileSync(rawPath, Buffer.from(await res.arrayBuffer()));
}
console.log('Reading', path.relative(ROOT, rawPath));
const buf = fs.readFileSync(rawPath);
const tiff = await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const img = await tiff.getImage();
const [x0, yTop] = img.getOrigin();
const [rx, ry] = img.getResolution(); // ry is negative (north-up)
const W = img.getWidth(), H = img.getHeight();

// Read only the window we need (+2 px margin for interpolation).
const c0 = Math.max(0, Math.floor((bbox.west - x0) / rx) - 2);
const c1 = Math.min(W, Math.ceil((bbox.east - x0) / rx) + 2);
const r0 = Math.max(0, Math.floor((bbox.north - yTop) / ry) - 2);
const r1 = Math.min(H, Math.ceil((bbox.south - yTop) / ry) + 2);
const [band] = await img.readRasters({ window: [c0, r0, c1, r1] });
const ww = c1 - c0, wh = r1 - r0;
// Copernicus is pixel-is-area: pixel (c,r) centre = origin + (c+0.5)*res.
function sampleGeo(lat, lon) {
  const fc = (lon - x0) / rx - 0.5 - c0;
  const fr = (lat - yTop) / ry - 0.5 - r0;
  const ci = Math.max(0, Math.min(ww - 2, Math.floor(fc)));
  const ri = Math.max(0, Math.min(wh - 2, Math.floor(fr)));
  const tx = Math.min(1, Math.max(0, fc - ci)), ty = Math.min(1, Math.max(0, fr - ri));
  const a = band[ri * ww + ci], b = band[ri * ww + ci + 1];
  const c = band[(ri + 1) * ww + ci], d = band[(ri + 1) * ww + ci + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

// Local metric grid covering the bbox.
const nw = project(origin, bbox.north, bbox.west);
const se = project(origin, bbox.south, bbox.east);
const minX = Math.floor(nw.x / SP) * SP, minZ = Math.floor(nw.z / SP) * SP;
const maxX = Math.ceil(se.x / SP) * SP, maxZ = Math.ceil(se.z / SP) * SP;
const nx = Math.round((maxX - minX) / SP) + 1, nz = Math.round((maxZ - minZ) / SP) + 1;
const out = new Uint16Array(nx * nz);
let hmin = Infinity, hmax = -Infinity;
for (let j = 0; j < nz; j++) {
  for (let i = 0; i < nx; i++) {
    const g = unproject(origin, minX + i * SP, minZ + j * SP);
    let h = sampleGeo(g.lat, g.lon);
    if (!Number.isFinite(h) || h < -100) h = 0;
    hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
    out[j * nx + i] = Math.max(0, Math.min(65535, Math.round(h * 10)));
  }
}
const outDir = path.join(ROOT, 'public/data/world');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'height.bin'), Buffer.from(out.buffer));
const meta = {
  source: 'Copernicus DEM GLO-30 (DSM: includes canopy and buildings)', tile: name,
  units: 'uint16 decimetres above EGM2008 geoid', nx, nz, spacing: SP, minX, minZ, maxX, maxZ,
  hmin: Math.round(hmin * 10) / 10, hmax: Math.round(hmax * 10) / 10, origin, bbox,
};
fs.writeFileSync(path.join(outDir, 'height.json'), JSON.stringify(meta, null, 2));

// 16-bit grayscale PNG (big-endian samples), minimal encoder.
function crc32(b) { let c, crc = ~0; for (let n = 0; n < b.length; n++) { c = (crc ^ b[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(nx, 0); ihdr.writeUInt32BE(nz, 4); ihdr[8] = 16; ihdr[9] = 0;
const rows = Buffer.alloc((nx * 2 + 1) * nz);
for (let j = 0; j < nz; j++) { rows[j * (nx * 2 + 1)] = 0; for (let i = 0; i < nx; i++) rows.writeUInt16BE(out[j * nx + i], j * (nx * 2 + 1) + 1 + i * 2); }
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
fs.mkdirSync(path.join(ROOT, 'data/derived'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data/derived/height16.png'), png);

console.log(`Heightmap ${nx}×${nz} @ ${SP} m, ${(maxX - minX) / 1000}×${(maxZ - minZ) / 1000} km, elevation ${meta.hmin}–${meta.hmax} m`);
console.log('Temple origin elevation:', (sampleGeo(origin.lat, origin.lon)).toFixed(1), 'm');
