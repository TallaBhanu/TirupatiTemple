// Terrain chunks (LOD grids with skirts) and the terrain material.
// Colour is procedural: red-brown Seshachalam soil, dry-deciduous forest canopy, quartzite/sandstone
// rock on steep faces, built-up ground and far-away roads from the land-cover raster.

import * as THREE from 'three';
import type { HeightField } from './heightfield';
import type { LandCover } from './landcover';
import { tex } from './textures';

export const NOISE_GLSL = /* glsl */ `
float tHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float tNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(tHash(i),tHash(i+vec2(1,0)),u.x), mix(tHash(i+vec2(0,1)),tHash(i+vec2(1,1)),u.x), u.y); }
float tFbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*tNoise(p); p*=2.03; a*=.5; } return s; }
`;

/** Centre (x, z) and radius of the paved temple precinct; set once the temple is located. */
export const templeZone = { value: new THREE.Vector3(0, 0, 0) };

export function createTerrainMaterial(land: LandCover): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, color: 0xffffff });
  const uniforms = {
    uLand: { value: land.texture },
    uLandXf: { value: land.uvTransform() },
    uTemple: templeZone,
    uSoil: { value: tex('terrain_red_01', 'diffuse') },
    uLeaf: { value: tex('forest_leaves_02', 'diffuse') },
    uRock: { value: tex('rock_wall_08', 'diffuse') },
    uGround: { value: tex('dry_ground_rocks', 'diffuse') },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position,1.)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nuniform sampler2D uLand;\nuniform vec4 uLandXf;\nuniform vec3 uTemple;\nuniform sampler2D uSoil;\nuniform sampler2D uLeaf;\nuniform sampler2D uRock;\nuniform sampler2D uGround;\n${NOISE_GLSL}`)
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
        // Close to the camera: photographic ground (Poly Haven CC0), fading out with distance.
        float camD = distance(cameraPosition.xz, vWPos.xz);
        float nearF = 1.0 - smoothstep(70.0, 240.0, camD);
        if (nearF > 0.0) {
          vec2 tuv = vWPos.xz / 3.2;
          // Two scales, rotated, to hide tiling.
          vec2 tuv2 = mat2(0.8, -0.6, 0.6, 0.8) * vWPos.xz / 7.7;
          vec3 soilT = mix(texture2D(uSoil, tuv).rgb, texture2D(uSoil, tuv2).rgb, 0.4) * vec3(1.75, 1.6, 1.5);
          vec3 groundT = texture2D(uGround, tuv * 0.9).rgb * 1.05;
          vec3 leafT = mix(texture2D(uLeaf, tuv * 0.8).rgb, texture2D(uLeaf, tuv2).rgb, 0.35) * 0.95;
          vec3 rockT = texture2D(uRock, vec2(vWPos.x + vWPos.z, vWPos.y) / 5.0).rgb * 1.35;
          vec3 nearCol = mix(soilT, groundT, smoothstep(0.4, 0.7, n1));
          nearCol = mix(nearCol, leafT, smoothstep(0.25, 0.6, wood * (0.7 + 0.5 * n2)));
          nearCol = mix(nearCol, rockT, smoothstep(0.30, 0.48, slope + (n1 - 0.5) * 0.25));
          col = mix(col, nearCol, nearF * 0.9);
        }
        // Built-up ground.
        vec3 urban = mix(vec3(0.40,0.36,0.31), vec3(0.50,0.45,0.39), n2);
        col = mix(col, urban, lc.g * 0.7);
        // Granite paving of the Mada streets around the temple.
        float tz = 1.0 - smoothstep(uTemple.z - 8.0, uTemple.z, distance(vWPos.xz, uTemple.xy));
        vec2 slab = fract(vWPos.xz / vec2(1.2, 0.9));
        vec3 pave = vec3(0.62, 0.59, 0.54) * (0.88 + 0.12 * n2) * (0.92 + 0.08 * step(0.04, min(slab.x, slab.y)));
        col = mix(col, pave, tz);
        // Roads, seen from afar (near roads are real meshes on top of this).
        col = mix(col, vec3(0.30,0.29,0.28), lc.b * 0.85);
        diffuseColor.rgb *= col;
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.97, 0.85, slope);');
  };
  mat.customProgramCacheKey = () => 'terrain-v3';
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
