// Shared materials: roads with lane markings, façades with procedural windows, water with ripples.

import * as THREE from 'three';
import { NOISE_GLSL } from './terrain';
import { nearRing } from './scenery';

export const timeUniform = { value: 0 };

/** One material for every road surface; the per-vertex surface kind (roads.ts SURFACE) picks the look. */
export function createRoadMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rinfo;\nvarying vec2 vRUv;\nvarying vec3 vRInfo;\nvarying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRUv = uv; vRInfo = rinfo; vRW = (modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vRUv;\nvarying vec3 vRInfo;\nvarying vec3 vRW;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        float across = vRUv.x; // -1..1
        float along = vRUv.y;  // metres
        int kind = int(vRInfo.z + 0.5);
        float n = tFbm(vRW.xz * 0.9);
        vec3 col;
        if (kind == 0) { // asphalt: edge lines, broken centre line on two-way roads (white, as in India)
          col = vec3(0.23, 0.225, 0.22);
          float edge = smoothstep(0.93, 0.95, abs(across)) * (1.0 - smoothstep(0.97, 0.99, abs(across)));
          float centre = 0.0;
          if (vRInfo.x >= 2.0 && vRInfo.y < 0.5) centre = (1.0 - smoothstep(0.012, 0.025, abs(across))) * step(0.5, fract(along / 6.0));
          float wear = smoothstep(0.35, 0.8, tNoise(vRW.xz * 0.35));
          col = mix(col, vec3(0.86), max(edge, centre) * (0.85 - wear * 0.5));
          col = mix(col, vec3(0.50, 0.38, 0.28), smoothstep(0.97, 1.0, abs(across)) * 0.6); // dusty shoulder
        } else if (kind == 1) { // paved footpath
          col = vec3(0.56, 0.52, 0.47);
        } else if (kind == 2) { // plaza / pedestrian street (granite slabs)
          col = vec3(0.64, 0.60, 0.54);
          vec2 slab = fract(vec2(across * 3.0, along / 1.2));
          col *= 0.9 + 0.1 * step(0.05, min(slab.x, slab.y));
        } else if (kind == 3) { // stone steps
          col = vec3(0.60, 0.55, 0.49);
          col *= 0.78 + 0.22 * smoothstep(0.0, 0.15, fract(along / 0.6));
        } else if (kind == 4) { // dirt
          col = vec3(0.50, 0.34, 0.23);
        } else { // rail: ballast, sleepers, rails
          col = vec3(0.36, 0.33, 0.30);
          float sleepers = step(fract(along / 0.65), 0.35) * step(abs(across), 0.6);
          col = mix(col, vec3(0.30, 0.22, 0.16), sleepers * 0.8);
          col = mix(col, vec3(0.7), step(abs(abs(across) - 0.33), 0.03));
        }
        diffuseColor.rgb *= col * (0.86 + 0.28 * n);
      `);
  };
  m.customProgramCacheKey = () => 'road-v2';
  return m;
}

export function createFacadeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFUv;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        // Roofs carry uv.y < 0: plain concrete with stains, no windows.
        if (vFUv.y < -0.5) {
          diffuseColor.rgb *= 0.85 + 0.15 * tNoise(vFUv.xx * 0.5);
        } else {
        // Floors every 3.2 m, window bays every 3.4 m; ground floor taller openings (shops).
        float fl = floor(vFUv.y / 3.2);
        vec2 cell = vec2(fract(vFUv.x / 3.4), fract(vFUv.y / 3.2));
        float win = step(0.28, cell.x) * step(cell.x, 0.72) * step(0.32, cell.y) * step(cell.y, 0.78);
        float shop = (fl < 0.5) ? step(0.08, cell.x) * step(cell.x, 0.92) * step(0.05, cell.y) * step(cell.y, 0.8) : 0.0;
        float bay = tHash(vec2(floor(vFUv.x / 3.4), fl));
        float open = max(win, shop * step(0.45, bay));
        vec3 glass = mix(vec3(0.10,0.11,0.12), vec3(0.22,0.24,0.26), bay);
        diffuseColor.rgb = mix(diffuseColor.rgb, glass, open * 0.85);
        // Weathering streaks and a darker plinth.
        diffuseColor.rgb *= 0.9 + 0.1 * tNoise(vec2(vFUv.x * 0.7, vFUv.y * 0.15));
        diffuseColor.rgb *= mix(0.75, 1.0, smoothstep(0.0, 0.6, vFUv.y));
        }
      `);
  };
  m.customProgramCacheKey = () => 'facade-v2';
  return m;
}

export function createWaterMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#3d6b5d', roughness: 0.06, metalness: 0.0, transparent: true, opacity: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWW = (modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWW;\nuniform float uTime;\n${NOISE_GLSL}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        vec2 p = vWW.xz * 0.35;
        float e = 0.15;
        float h0 = tNoise(p + uTime * 0.25) + 0.5 * tNoise(p * 2.3 - uTime * 0.4);
        float hx = tNoise(p + vec2(e,0.) + uTime * 0.25) + 0.5 * tNoise((p + vec2(e,0.)) * 2.3 - uTime * 0.4);
        float hz = tNoise(p + vec2(0.,e) + uTime * 0.25) + 0.5 * tNoise((p + vec2(0.,e)) * 2.3 - uTime * 0.4);
        vec3 wn = normalize(vec3(-(hx - h0) * 0.6, 1.0, -(hz - h0) * 0.6));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      `);
  };
  m.customProgramCacheKey = () => 'water-v1';
  return m;
}

export function createTreeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
  // Inside the near ring, photo-scanned trees (scenery.ts) replace these placeholders: collapse them.
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRingC = { get value() { return nearRing.center; } };
    sh.uniforms.uRingR = nearRing.radius;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uRingC;\nuniform float uRingR;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      if (distance(ip, uRingC.xz) < uRingR) transformed *= 0.0;
      #endif`);
  };
  m.customProgramCacheKey = () => 'lowpoly-tree-ring';
  return m;
}
