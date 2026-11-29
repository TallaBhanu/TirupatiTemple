// Aggressive simplification for scanned/sculpted statues whose UV seams stop the normal
// simplifier: meshopt's "sloppy" mode collapses vertices regardless of seams, keeping the
// original vertices (and so their UVs). Then the usual prune, texture resize and quantize.
// usage: node tools/sloppy-simplify.mjs <in.glb> <out.glb> <ratio> <maxTex>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, quantize, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshopt-new';
import sharp from 'sharp';

const [inp, out, ratioS, maxTexS] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
await MeshoptSimplifier.ready;
const ratio = parseFloat(ratioS);
let before = 0, after = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  p.setAttribute('TANGENT', null);
  const pos = p.getAttribute('POSITION');
  const idxA = p.getIndices();
  const idx = idxA ? Uint32Array.from(idxA.getArray()) : Uint32Array.from({ length: pos.getCount() }, (_, i) => i);
  const P = new Float32Array(pos.getCount() * 3);
  for (let i = 0; i < pos.getCount(); i++) { const v = pos.getElement(i, []); P[i * 3] = v[0]; P[i * 3 + 1] = v[1]; P[i * 3 + 2] = v[2]; }
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
  const [res] = MeshoptSimplifier.simplifySloppy(idx, P, 3, null, target, 0.05);
  before += idx.length / 3; after += res.length / 3;
  const acc = doc.createAccessor().setType('SCALAR').setArray(res).setBuffer(pos.getBuffer());
  p.setIndices(acc);
}
const maxTex = parseInt(maxTexS, 10);
await doc.transform(dedup(), prune(), ...(maxTex > 0 ? [textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxTex, maxTex], quality: 82 })] : []), quantize());
await io.write(out, doc);
console.log(out, 'tris', Math.round(before), '→', Math.round(after));
