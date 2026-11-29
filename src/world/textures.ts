// CC0 PBR texture sets (Poly Haven, public/textures/<name>/{diffuse,nor_gl,rough}.jpg).

import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
let anisotropy = 4;
export function setAnisotropy(a: number) { anisotropy = a; }

export function tex(name: string, map: 'diffuse' | 'nor_gl' | 'rough'): THREE.Texture {
  const k = `${name}/${map}`;
  let t = cache.get(k);
  if (!t) {
    t = loader.load(`./textures/${name}/${map}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = map === 'diffuse' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    cache.set(k, t);
  }
  return t;
}

export function pbr(name: string, o: { repeat?: number; color?: THREE.ColorRepresentation; roughness?: number; normalScale?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: tex(name, 'diffuse'), normalMap: tex(name, 'nor_gl'), roughnessMap: tex(name, 'rough'),
    color: o.color ?? '#ffffff', roughness: o.roughness ?? 1, metalness: 0, side: o.side ?? THREE.DoubleSide,
  });
  m.normalScale.setScalar(o.normalScale ?? 1);
  if (o.repeat && o.repeat !== 1) {
    // Materials share textures, so scale UVs in the shader instead of touching texture.repeat.
    const k = o.repeat;
    m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv *= ${k.toFixed(3)};\n#endif\n#ifdef USE_NORMALMAP\nvNormalMapUv *= ${k.toFixed(3)};\n#endif\n#ifdef USE_ROUGHNESSMAP\nvRoughnessMapUv *= ${k.toFixed(3)};\n#endif`); };
    m.customProgramCacheKey = () => `pbr-${name}-${k}`;
  }
  return m;
}
