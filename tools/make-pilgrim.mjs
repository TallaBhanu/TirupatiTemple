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
    if (sat > 0.6 && r > 135 && r > g * 1.7) { // bright red/pink cloth only (hair and skin are browner)
      const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      const k = 0.78 + 0.5 * Math.min(0.45, lum); // keep folds and pattern as soft shading
      data[i] = Math.min(255, 236 * k); data[i + 1] = Math.min(255, 229 * k); data[i + 2] = Math.min(255, 212 * k);
      changed++;
    }
  }
  const webp = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 85 }).toBuffer();
  tex.setImage(new Uint8Array(webp)).setMimeType('image/webp');
  console.log('recoloured', changed, 'of', data.length / 3, 'pixels');
}
await io.write(out, doc);
