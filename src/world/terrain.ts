// Terrain chunks (LOD grids with skirts) and the terrain material.
// Colour is procedural: red-brown Seshachalam soil, dry-deciduous forest canopy, quartzite/sandstone
// rock on steep faces, built-up ground and far-away roads from the land-cover raster.

import * as THREE from 'three';
import type { HeightField } from './heightfield';
import type { LandCover } from './landcover';

export const NOISE_GLSL = /* glsl */ `
float tHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float tNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(tHash(i),tHash(i+vec2(1,0)),u.x), mix(tHash(i+vec2(0,1)),tHash(i+vec2(1,1)),u.x), u.y); }
float tFbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*tNoise(p); p*=2.03; a*=.5; } return s; }
`;

export function createTerrainMaterial(land: LandCover): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, color: 0xffffff });
  const uniforms = {
    uLand: { value: land.texture },
    uLandXf: { value: land.uvTransform() },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position,1.)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nuniform sampler2D uLand;\nuniform vec4 uLandXf;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        vec2 luv = (vWPos.xz - uLandXf.xy) * uLandXf.zw;
        vec3 lc = texture2D(uLand, luv).rgb;
        float slope = 1.0 - clamp(vWNrm.y, 0.0, 1.0);
        float h = vWPos.y;
        float n1 = tFbm(vWPos.xz * 0.045);
        float n2 = tFbm(vWPos.xz * 0.6);
        float n3 = tNoise(vWPos.xz * 0.008);
        // Base: red-brown laterite soil with dry grass patches.
        vec3 soil = mix(vec3(0.42,0.25,0.15), vec3(0.55,0.36,0.22), n1);
        vec3 dryGrass = mix(vec3(0.47,0.43,0.24), vec3(0.58,0.52,0.30), n2);
        vec3 col = mix(soil, dryGrass, smoothstep(0.35, 0.75, n1 * 0.7 + n3 * 0.6));
        // Natural forest cover on the Seshachalam hills (above the plains), plus OSM woodland.
        float hillForest = smoothstep(190.0, 320.0, h) * 0.75 * (0.75 + 0.5 * n3);
        float wood = max(lc.r, hillForest) * (1.0 - lc.g);
        vec3 canopy = mix(vec3(0.20,0.25,0.11), vec3(0.33,0.36,0.17), n1);
        canopy = mix(canopy, vec3(0.40,0.36,0.20), smoothstep(0.55, 0.9, n2) * 0.5); // dry-season browns
        col = mix(col, canopy, smoothstep(0.2, 0.7, wood * (0.65 + 0.7 * n2)));
        // Bare rock on steep faces and ridge outcrops (quartzite / sandstone: red-brown to grey).
        vec3 rock = mix(vec3(0.43,0.33,0.27), vec3(0.58,0.50,0.44), n2);
        rock = mix(rock, vec3(0.52,0.30,0.20), n3 * 0.5);
        col = mix(col, rock, smoothstep(0.30, 0.48, slope + (n1 - 0.5) * 0.25));
        // Built-up ground.
        vec3 urban = mix(vec3(0.40,0.36,0.31), vec3(0.50,0.45,0.39), n2);
        col = mix(col, urban, lc.g * 0.7);
        // Roads, seen from afar (near roads are real meshes on top of this).
        col = mix(col, vec3(0.30,0.29,0.28), lc.b * 0.85);
        diffuseColor.rgb *= col;
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.97, 0.85, slope);');
  };
  mat.customProgramCacheKey = () => 'terrain-v1';
  return mat;
}

export interface TerrainArrays { pos: Float32Array; nrm: Float32Array; idx: Uint32Array }

export function terrainGeometryFromArrays(a: TerrainArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.nrm, 3));
  g.setIndex(new THREE.BufferAttribute(a.idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function buildTerrainGeometry(hf: HeightField, x0: number, z0: number, size: number, cells: number): THREE.BufferGeometry {
  return terrainGeometryFromArrays(buildTerrainArrays(hf, x0, z0, size, cells));
}

/** Grid of (cells+1)² vertices over a square chunk, plus a skirt hanging down to hide LOD cracks. */
export function buildTerrainArrays(hf: HeightField, x0: number, z0: number, size: number, cells: number): TerrainArrays {
  const n = cells + 1;
  const step = size / cells;
  const ring = cells * 4;
  const vcount = n * n + ring; // grid + one skirt vertex per perimeter vertex
  const pos = new Float32Array(vcount * 3);
  const nrm = new Float32Array(vcount * 3);
  // Heights on an (n+2)² grid (one extra ring) so normals come from neighbours, not extra samples.
  const m = n + 2;
  const hs = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) hs[j * m + i] = hf.height(x0 + (i - 1) * step, z0 + (j - 1) * step);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 3;
      const c = (j + 1) * m + (i + 1);
      pos[o] = x0 + i * step; pos[o + 1] = hs[c]; pos[o + 2] = z0 + j * step;
      const hx = hs[c + 1] - hs[c - 1], hz = hs[c + m] - hs[c - m];
      const len = Math.hypot(hx, 2 * step, hz);
      nrm[o] = -hx / len; nrm[o + 1] = (2 * step) / len; nrm[o + 2] = -hz / len;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    // Alternate the diagonal for a less directional look.
    if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  // Perimeter loop (clockwise index order), then skirt vertices below each.
  const perim: number[] = [];
  for (let i = 0; i < cells; i++) perim.push(i); // top edge (j=0)
  for (let j = 0; j < cells; j++) perim.push(j * n + cells); // right
  for (let i = cells; i > 0; i--) perim.push(cells * n + i); // bottom
  for (let j = cells; j > 0; j--) perim.push(j * n); // left
  const skirtDepth = Math.max(4, step * 1.5);
  const base = n * n;
  perim.forEach((vi, k) => {
    const o = (base + k) * 3, s = vi * 3;
    pos[o] = pos[s]; pos[o + 1] = pos[s + 1] - skirtDepth; pos[o + 2] = pos[s + 2];
    nrm[o] = nrm[s]; nrm[o + 1] = nrm[s + 1]; nrm[o + 2] = nrm[s + 2];
  });
  for (let k = 0; k < perim.length; k++) {
    const a = perim[k], b = perim[(k + 1) % perim.length];
    const a2 = base + k, b2 = base + ((k + 1) % perim.length);
    idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2); // both windings: cheap and crack-proof
  }
  return { pos, nrm, idx: Uint32Array.from(idx) };
}
