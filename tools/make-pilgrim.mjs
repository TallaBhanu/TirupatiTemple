// Makes the playable pilgrim from the rigged "Indian Man with Red Clothes" (CC BY, see
// assets/manifest.json): the saturated red kurta is recoloured to the off-white cotton most
// pilgrims wear, keeping the fabric's shading. Skin, hair and the white pyjama are untouched.
// usage: node tools/make-pilgrim.mjs <man.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [inp, out] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
for (const tex of doc.getRoot().listTextures()) {
  const img = sharp(Buffer.from(tex.getImage()));
  const { data, info } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let changed = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx ? (mx - mn) / mx : 0;
    // Red/pink/orange cloth: strongly saturated with red dominant (skin is far less saturated).
    if ((sat > 0.6 && r > 135 && r > g * 1.7) || (sat > 0.5 && r > 70 && r > g * 1.9 && b >= g * 0.85)) { // bright red/pink cloth only (hair and skin are browner)
      const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      const k = 0.78 + 0.5 * Math.min(0.45, lum); // keep folds and pattern as soft shading
      data[i] = Math.min(255, 236 * k); data[i + 1] = Math.min(255, 229 * k); data[i + 2] = Math.min(255, 212 * k);
      changed++;
    }
  }
  // Second pass: remaining dark red print inside the cloth (pixels near already-recoloured cloth).
  const w = info.width, h = info.height, done = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < data.length; i += 3, k++) { const r = data[i], g = data[i + 1], b = data[i + 2]; if (r > 180 && g > 170 && b > 150 && Math.abs(r - 236 * (r / 236)) < 1e-6) done[k] = 1; }
  const near = (x, y) => { let n = 0; for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && done[yy * w + xx]) n++; } return n; };
  let second = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, i = k * 3, r = data[i], g = data[i + 1], b = data[i + 2];
    if (done[k] || !(r > 45 && r > g * 1.35 && r > b * 1.1)) continue;
    if (near(x, y) < 14) continue; // must sit inside the recoloured cloth
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255, kk = 0.78 + 0.5 * Math.min(0.45, lum + 0.2);
    data[i] = Math.min(255, 236 * kk); data[i + 1] = Math.min(255, 229 * kk); data[i + 2] = Math.min(255, 212 * kk);
    second++;
  }
  console.log('second pass recoloured', second);
  const webp = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 85 }).toBuffer();
  tex.setImage(new Uint8Array(webp)).setMimeType('image/webp');
  console.log('recoloured', changed, 'of', data.length / 3, 'pixels');
}
await io.write(out, doc);
