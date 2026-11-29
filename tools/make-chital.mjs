// Turns the rigged, animated deer (CC BY, see assets/manifest.json) into a chital doe:
// removes the antlers (a separate material skinned to the skull tip) so the
// herd reads as does and fawns, the most common sight on the Seshachalam hills.
// The spotted coat is painted at runtime by a shader (src/npc/animals.ts).
// usage: node tools/make-chital.mjs <deer.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { prune } from '@gltf-transform/functions';

const [inp, out] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
const root = doc.getRoot();
// The antlers are their own material ("jiao" = horn) skinned to the skull tip.
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  if (/jiao/i.test(p.getMaterial()?.getName() || '')) { mesh.removePrimitive(p); p.dispose(); console.log('removed antlers from', mesh.getName()); }
}
await doc.transform(prune());
await io.write(out, doc);
