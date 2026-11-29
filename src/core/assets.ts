// Loads the glTF models (see assets/manifest.json) and hands out animated or static clones.
// Mixamo-rigged people share one set of clips (anims.*.glb) retargeted onto each body.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Some static hosts refuse .glb; the hosted build also publishes the same bytes as .wasm. */
const preferWasm = () => (window as unknown as { __modelExt?: string }).__modelExt === 'wasm';
export async function loadGltf(path: string): Promise<GLTF | null> {
  const order = preferWasm() ? ['wasm', 'glb'] : ['glb', 'wasm'];
  for (const ext of order) {
    try { return await loader.loadAsync(`./${path}.${ext}`); } catch (e) { if (ext === order[1]) console.warn('[assets] failed', path, e); }
  }
  return null;
}

interface Spec { height: number; yaw?: number; anims?: boolean; armFix?: boolean }
/** Real-world sizes (m) and the yaw that makes each model face +Z. */
export const SPEC: Record<string, Spec> = {
  pilgrim: { height: 1.7, anims: true, armFix: true }, // skinned in an A-pose: arms pulled in after each update
  man: { height: 1.72, anims: true, armFix: true },
  woman: { height: 1.58, anims: true },
  deer: { height: 1.25, yaw: 0 },          // chital doe: ~0.9 m at the shoulder, head up ~1.25 m
  monkey: { height: 0.62 },                // bonnet macaque sitting/standing
  car: { height: 1.66, yaw: Math.PI },     // WagonR is tall for its size; model faces -Z
  hanuman: { height: 1 },                  // statues are scaled per placement (data/statues.json)
  garuda: { height: 1 },
  ganesha: { height: 1 },
};

type Rest = Record<string, { r: THREE.Quaternion; pw: THREE.Quaternion }>;
interface Loaded { gltf: GLTF; box: THREE.Box3; size: THREE.Vector3; scale: number; yaw: number; rest?: Rest }
export const ASSETS: Record<string, Loaded> = {};
const CLIPS: Record<string, THREE.AnimationClip & { userData: { rest: Rest } }> = {};

export async function loadAssets(names: string[], onProgress?: (f: number) => void) {
  const all = [...names, 'anims.0'];
  let done = 0;
  await Promise.all(all.map(async (n) => {
    const g = await loadGltf(`models/${n}`);
    onProgress?.(++done / all.length);
    if (!g) return;
    g.scene.updateMatrixWorld(true);
    if (n.startsWith('anims')) {
      const rest = restPose(g.scene);
      for (const c of g.animations) {
        c.tracks = c.tracks.filter((t) => !t.name.endsWith('.position') && !t.name.endsWith('.scale'));
        (c as THREE.AnimationClip & { userData: { rest: Rest } }).userData = { rest };
        CLIPS[c.name] = c as THREE.AnimationClip & { userData: { rest: Rest } };
      }
      return;
    }
    const box = new THREE.Box3().setFromObject(g.scene, true);
    const size = box.getSize(new THREE.Vector3());
    const spec = SPEC[n] ?? { height: size.y };
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false; // skinned bounds are unreliable once animated
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat?.isMeshStandardMaterial && mat.metalness > 0.5 && n !== 'car') mat.metalness = 0.15;
    });
    for (const c of g.animations) c.tracks = c.tracks.filter((t) => !/(Hips|root|Root|rootJoint|pelvis)[^.]*\.position$/.test(t.name));
    ASSETS[n] = { gltf: g, box, size, scale: spec.height / size.y, yaw: spec.yaw ?? 0 };
  }));
}

function restPose(scene: THREE.Object3D): Rest {
  const out: Rest = {};
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.name) return;
    const pw = new THREE.Quaternion();
    if (o.parent) o.parent.getWorldQuaternion(pw);
    out[o.name] = { r: o.quaternion.clone(), pw };
  });
  return out;
}

/** Rest pose from the skin's bind matrices (Sketchfab exports often leave bones posed). */
function bindPose(scene: THREE.Object3D): Rest {
  scene.updateMatrixWorld(true);
  let skinned: THREE.SkinnedMesh | null = null;
  scene.traverse((o) => { if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh; });
  if (!skinned) return restPose(scene);
  const sk = skinned as THREE.SkinnedMesh;
  const out = restPose(scene);
  const meshQ = new THREE.Quaternion();
  sk.getWorldQuaternion(meshQ);
  const bindQ = new Map<THREE.Object3D, THREE.Quaternion>();
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  sk.skeleton.bones.forEach((b, i) => {
    const q = new THREE.Quaternion();
    m.copy(sk.skeleton.boneInverses[i]).invert().decompose(pos, q, sc);
    bindQ.set(b, meshQ.clone().multiply(q));
  });
  for (const b of sk.skeleton.bones) {
    const W = bindQ.get(b)!;
    let pw: THREE.Quaternion;
    if (b.parent && bindQ.has(b.parent)) pw = bindQ.get(b.parent)!.clone();
    else { pw = new THREE.Quaternion(); b.parent?.getWorldQuaternion(pw); }
    out[b.name] = { r: pw.clone().invert().multiply(W), pw };
  }
  return out;
}

const RETARGET = new Map<string, THREE.AnimationClip>();
/** Re-applies each key of a clip authored on one Mixamo body as a world-space delta on another. */
function retarget(clip: THREE.AnimationClip & { userData: { rest: Rest } }, dst: Rest, key: string) {
  const ck = clip.uuid + key;
  const hit = RETARGET.get(ck);
  if (hit) return hit;
  const src = clip.userData.rest;
  const tracks: THREE.KeyframeTrack[] = [];
  const a = new THREE.Quaternion(), qs = new THREE.Quaternion();
  for (const t of clip.tracks) {
    if (!t.name.endsWith('.quaternion')) continue;
    const bone = t.name.slice(0, -'.quaternion'.length);
    const S = src[bone], D = dst[bone];
    if (!S || !D) continue;
    const PsInv = S.pw.clone().invert(), PdInv = D.pw.clone().invert(), rsInv = S.r.clone().invert();
    const v = (t.values as Float32Array).slice();
    for (let i = 0; i < v.length; i += 4) {
      qs.fromArray(v, i);
      a.copy(PdInv).multiply(S.pw).multiply(qs).multiply(rsInv).multiply(PsInv).multiply(D.pw).multiply(D.r);
      a.toArray(v, i);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(t.name, t.times as unknown as number[], v as unknown as number[]));
  }
  const out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  RETARGET.set(ck, out);
  return out;
}

export interface Actor {
  root: THREE.Group; model: THREE.Object3D; mixer: THREE.AnimationMixer | null; name: string;
  play(clip: string, fade?: number, timeScale?: number): THREE.AnimationAction | null;
  current: THREE.AnimationAction | null;
  /** Advance the animation (and apply per-body pose fixes). */
  update(dt: number): void;
}

const AZ = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Quaternion(), _p = new THREE.Quaternion(), _r = new THREE.Quaternion(), _ri = new THREE.Quaternion();
/** Rotates a bone by angle about an axis in the character's own frame. */
function turn(root: THREE.Object3D, bone: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number) {
  if (!bone || !bone.parent || !angle) return;
  root.getWorldQuaternion(_r);
  bone.parent.getWorldQuaternion(_p);
  _d.setFromAxisAngle(axis, angle).premultiply(_r).multiply(_ri.copy(_r).invert());
  bone.quaternion.premultiply(_p).premultiply(_d).premultiply(_p.invert());
}

/** A clone standing on its feet at root (y = 0), facing +Z, scaled to real size (× scale). */
export function spawn(name: string, scale = 1): Actor | null {
  const g = ASSETS[name];
  if (!g) return null;
  const skinned = g.gltf.animations.length > 0 || SPEC[name]?.anims;
  const model = skinned ? SkeletonUtils.clone(g.gltf.scene) : g.gltf.scene.clone(true);
  const s = g.scale * scale;
  model.scale.setScalar(s);
  const c = g.box.getCenter(new THREE.Vector3());
  model.position.set(-c.x * s, -g.box.min.y * s, -c.z * s);
  const holder = new THREE.Group();
  holder.rotation.y = g.yaw;
  holder.add(model);
  const root = new THREE.Group();
  root.add(holder);
  if (!skinned) return { root, model, mixer: null, name, play: () => null, current: null, update: () => {} };
  const bones: Record<string, THREE.Object3D> = {};
  model.traverse((o) => { if ((o as THREE.Bone).isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o; });
  const armFix = !!SPEC[name]?.armFix;
  const mixer = new THREE.AnimationMixer(model);
  const own = Object.fromEntries(g.gltf.animations.map((a) => [a.name, a]));
  if (!g.rest) g.rest = bindPose(g.gltf.scene);
  const actions: Record<string, THREE.AnimationAction> = {};
  const actor: Actor = {
    root, model, mixer, name, current: null,
    play(clipName, fade = 0.25, timeScale = 1) {
      let clip: THREE.AnimationClip | undefined = own[clipName];
      if (!clip && CLIPS[clipName]) clip = retarget(CLIPS[clipName], g.rest!, name);
      if (!clip) return null;
      const a = (actions[clipName] ??= mixer.clipAction(clip));
      a.timeScale = timeScale;
      if (actor.current === a) return a;
      a.reset().fadeIn(fade).play();
      actor.current?.fadeOut(fade);
      actor.current = a;
      return a;
    },
    update(dt) {
      mixer.update(dt);
      if (armFix) {
        root.updateMatrixWorld(true);
        const clip = actor.current?.getClip().name ?? 'idle';
        const f = clip === 'run' ? 0.5 : clip === 'walk' ? 0.55 : 0.78;
        turn(root, bones.LeftArm, AZ, f); turn(root, bones.RightArm, AZ, -f);
      }
    },
  };
  return actor;
}

export const hasAsset = (n: string) => !!ASSETS[n];
