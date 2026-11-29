// Procedural Dravidian temple architecture, built from the classic vocabulary rather than boxes:
//  - gopurams: a granite base (upapitha + adhishthana mouldings, pilastered walls, a tall
//    doorway with carved jambs), then tapering brick-and-stucco storeys (talas) each lined with
//    pilasters, miniature shrines (kutas at the corners, shalas in the middle, panjaras between)
//    and sculpted figures in niches, topped by a barrel-vault crown with horseshoe (kudu) gables
//    and a row of gold kalasams;
//  - the Ananda Nilayam: a gilded three-tier vimana with rows of kalasams, lion faces and a
//    round sikhara;
//  - pillared mandapams, the Dhwajasthambham (gold flagstaff) and the Bali Peetham.
// Exteriors only: the game never shows the sanctum or the deity. Proportions are typical of
// Vijayanagara-era gopurams in the region (TODO-VERIFY against photographs of each structure).

import * as THREE from 'three';
import { NOISE_GLSL } from './terrain';
import { pbr } from './textures';

export interface GopuramSpec { width: number; depth: number; tiers: number; height: number; colour?: string; doorway?: boolean; painted?: boolean }

// ---------------------------------------------------------------------------------------------
// Geometry helpers: everything is accumulated into one coloured, non-indexed buffer per material.
class Builder {
  pos: number[] = []; nrm: number[] = []; col: number[] = [];
  private tmp = new THREE.Matrix4();
  add(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, c: THREE.Color) {
    const geo = g.index ? g.toNonIndexed() : g;
    if (m) geo.applyMatrix4(m);
    const p = geo.attributes.position.array as Float32Array, n = geo.attributes.normal.array as Float32Array;
    for (let i = 0; i < p.length; i++) { this.pos.push(p[i]); this.nrm.push(n[i]); }
    for (let i = 0; i < p.length / 3; i++) this.col.push(c.r, c.g, c.b);
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color, ry = 0) {
    this.add(new THREE.BoxGeometry(w, h, d), this.tmp.makeRotationY(ry).setPosition(x, y + h / 2, z), c);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

let stuccoMat: THREE.MeshStandardMaterial | null = null;
/** Lime-washed stucco with fine noise and darker recesses (ambient occlusion from height bands). */
function stucco(): THREE.MeshStandardMaterial {
  if (stuccoMat) return stuccoMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGP;\n${NOISE_GLSL}`).replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= 0.9 + 0.1 * tNoise(vGP.xy * 4.1 + vGP.zy * 3.3);
      diffuseColor.rgb *= 0.94 + 0.06 * tNoise(vGP.xz * 0.7 + vGP.y * 0.5);  // weathering streaks`);
  };
  m.customProgramCacheKey = () => 'gopuram-stucco-v2';
  return (stuccoMat = m);
}
let graniteMat: THREE.MeshStandardMaterial | null = null;
export function granite(): THREE.MeshStandardMaterial {
  if (graniteMat) return graniteMat;
  graniteMat = pbr('granite_light', { repeat: 0.35, color: '#ffffff', roughness: 0.9 });
  graniteMat.vertexColors = true;
  return graniteMat;
}
/** Planar UVs for textured granite (world metres / 2). */
function planarUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const u = ay > 0.7 ? p.getX(i) : ax > 0.7 ? p.getZ(i) : p.getX(i);
    const v = ay > 0.7 ? p.getZ(i) : p.getY(i);
    uv[i * 2] = u / 2; uv[i * 2 + 1] = v / 2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
export const goldMat = () => new THREE.MeshStandardMaterial({ color: '#e3b04b', metalness: 1, roughness: 0.26, emissive: '#2c1a00', emissiveIntensity: 0.2 });

/** Kalasam (finial pot) ~1.6 m tall at scale 1. */
export function kalasam() {
  const pts = [[0, 0], [0.34, 0.04], [0.47, 0.28], [0.37, 0.52], [0.2, 0.62], [0.26, 0.72], [0.16, 0.92], [0.1, 1.15], [0.05, 1.45], [0.012, 1.62], [0, 1.63]].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 12);
}

/** A seated / standing figure suggestion for niches (sculpture silhouette at gopuram distance). */
function figure(h: number) {
  const g: THREE.BufferGeometry[] = [];
  g.push(new THREE.CylinderGeometry(h * 0.16, h * 0.22, h * 0.55, 6).translate(0, h * 0.28, 0)); // body / robe
  g.push(new THREE.SphereGeometry(h * 0.12, 6, 5).translate(0, h * 0.66, 0)); // head
  g.push(new THREE.ConeGeometry(h * 0.1, h * 0.22, 6).translate(0, h * 0.85, 0)); // crown (kirita)
  g.push(new THREE.BoxGeometry(h * 0.52, h * 0.08, h * 0.1).translate(0, h * 0.45, h * 0.05)); // arms
  return g;
}

/** Horseshoe kudu gable (a flat arched panel) of width w. */
function kudu(w: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w / 2, w * 0.35);
  s.absarc(0, w * 0.35, w / 2, Math.PI, 0, true);
  s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0);
  const hole = new THREE.Path(); hole.moveTo(-w * 0.32, 0.02); hole.lineTo(-w * 0.32, w * 0.35); hole.absarc(0, w * 0.35, w * 0.32, Math.PI, 0, true); hole.lineTo(w * 0.32, 0.02); hole.lineTo(-w * 0.32, 0.02);
  s.holes.push(hole);
  return new THREE.ExtrudeGeometry(s, { depth: w * 0.12, bevelEnabled: false, curveSegments: 10 });
}

/** One storey (tala) of a gopuram: wall, pilasters, miniature shrines with niches + figures, cornice. */
function tala(b: Builder, w: number, d: number, y: number, h: number, base: THREE.Color, accent: THREE.Color, deep: THREE.Color) {
  const m = new THREE.Matrix4();
  b.box(w * 0.92, h, d * 0.92, 0, y, 0, deep); // recessed core
  // Along each of the four faces: a rhythm of pilasters and projecting shrines.
  for (const [fw, fd, ry] of [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]] as const) {
    const bays = Math.max(3, Math.round(fw / 1.9)) | 1; // odd: a central shala
    const bw = fw / bays;
    for (let i = 0; i < bays; i++) {
      const x = -fw / 2 + bw * (i + 0.5);
      const corner = i === 0 || i === bays - 1, centre = i === (bays - 1) / 2;
      const proj = corner ? 0.55 : centre ? 0.7 : 0.35;
      const sw = bw * (centre ? 0.95 : 0.78);
      const rot = (gx: number, gy: number, gz: number) => m.makeRotationY(ry).multiply(new THREE.Matrix4().makeTranslation(gx, gy, gz));
      // shrine body
      b.add(new THREE.BoxGeometry(sw, h * 0.72, proj), rot(x, y + h * 0.36, fd / 2 - proj / 2 + 0.1), base);
      // niche (dark recess) and figure
      b.add(new THREE.BoxGeometry(sw * 0.5, h * 0.42, 0.08), rot(x, y + h * 0.34, fd / 2 + 0.1 + 0.01), deep);
      for (const fg of figure(h * 0.4)) b.add(fg, rot(x, y + h * 0.13, fd / 2 + 0.12), accent);
      // pilasters flanking the shrine
      for (const sx of [-1, 1]) b.add(new THREE.BoxGeometry(0.14, h * 0.72, 0.16), rot(x + sx * sw * 0.47, y + h * 0.36, fd / 2 + 0.06), base);
      // shrine roof: kuta (square, corners), shala (barrel, centre), panjara (small, between)
      if (corner) {
        b.add(new THREE.ConeGeometry(sw * 0.62, h * 0.32, 4).rotateY(Math.PI / 4), rot(x, y + h * 0.88, fd / 2 - proj / 2 + 0.1), base);
        b.add(kalasam().scale(0.28, 0.28, 0.28), rot(x, y + h * 1.0, fd / 2 - proj / 2 + 0.1), accent);
      } else if (centre) {
        b.add(new THREE.CylinderGeometry(h * 0.2, h * 0.2, sw, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), // barrel roof along the face
           rot(x, y + h * 0.78, fd / 2 - proj / 2 + 0.1), base);
        b.add(kudu(sw * 0.62), rot(x, y + h * 0.74, fd / 2 + 0.08), base);
      } else {
        b.add(kudu(sw * 0.55), rot(x, y + h * 0.74, fd / 2 - 0.05), base);
      }
    }
  }
  // Cornice (kapota) with a drip band, and the parapet of the next storey.
  b.box(w + 0.35, h * 0.09, d + 0.35, 0, y + h * 0.72, 0, accent);
  b.box(w + 0.15, h * 0.05, d + 0.15, 0, y + h * 0.81, 0, base);
}

/** A gopuram with its doorway along local Z, standing on y = 0. */
export function buildGopuram(s: GopuramSpec): THREE.Group {
  const grp = new THREE.Group();
  const white = new THREE.Color(s.colour ?? '#f1ece0');
  const accent = s.painted ? new THREE.Color('#d9b25a') : new THREE.Color('#e6dcc8');
  const deep = new THREE.Color('#b9ae9a');
  const stoneC = new THREE.Color('#ffffff'), stoneD = new THREE.Color('#d2cabd');
  // --- Granite base (two storeys of stone with mouldings and pilasters) ---
  const g = new Builder();
  const baseH = s.height * 0.24;
  const door = s.doorway !== false ? Math.min(s.width * 0.3, 4.2) : 0;
  const pierW = (s.width - door) / 2;
  const mould = (y: number, h: number, inset: number) => {
    for (const side of [-1, 1]) g.box(pierW - inset, h, s.depth - inset, side * (door / 2 + pierW / 2), y, 0, stoneD);
  };
  // upapitha / adhishthana: stacked mouldings (plinth, kumuda round, kantha recess, pattika band)
  mould(0, 0.5, -0.4); mould(0.5, 0.35, 0); mould(0.85, 0.25, 0.25); mould(1.1, 0.3, -0.1);
  for (const side of [-1, 1]) {
    const cx = side * (door / 2 + pierW / 2);
    g.box(pierW, baseH - 1.4, s.depth, cx, 1.4, 0, stoneC); // wall
    // pilasters and niches on the outer faces
    const n = Math.max(2, Math.round(pierW / 1.3));
    for (let i = 0; i < n; i++) for (const fz of [-1, 1]) {
      const px = cx - pierW / 2 + (pierW / n) * (i + 0.5);
      g.box(0.3, baseH - 1.9, 0.22, px - pierW / n / 2 + 0.2, 1.4, fz * (s.depth / 2 + 0.05), stoneD);
      g.box(pierW / n * 0.45, (baseH - 1.4) * 0.5, 0.12, px, 1.4 + (baseH - 1.4) * 0.2, fz * (s.depth / 2 + 0.03), new THREE.Color('#8f8678'));
    }
  }
  if (door) {
    g.box(door, baseH * 0.22, s.depth, 0, baseH * 0.78, 0, stoneD); // lintel
    for (const side of [-1, 1]) g.box(0.5, baseH * 0.78, s.depth + 0.2, side * (door / 2 + 0.25), 0, 0, stoneD); // carved jambs
  }
  g.box(s.width + 0.7, 0.45, s.depth + 0.7, 0, baseH, 0, stoneD); // cornice
  const stoneGeo = planarUV(g.geometry());
  const stoneMesh = new THREE.Mesh(stoneGeo, granite());
  stoneMesh.castShadow = stoneMesh.receiveShadow = true;
  grp.add(stoneMesh);
  // --- Stucco storeys ---
  const b = new Builder();
  let y = baseH + 0.45, w = s.width * 0.97, d = s.depth * 0.92;
  const total = s.height * 0.66;
  for (let t = 0; t < s.tiers; t++) {
    const h = (total / s.tiers) * (1.12 - t * 0.05); // lower storeys a little taller
    tala(b, w, d, y, h, white, accent, deep);
    y += h * 0.86;
    w *= 0.86; d *= 0.8;
  }
  // --- Crown: barrel vault (shala sikhara) with big kudu gables at both ends ---
  const crownL = w * 1.08, crownR = Math.max(1.1, d * 0.62);
  b.box(crownL, 0.5, d * 0.9, 0, y, 0, white);
  const vault = new THREE.CylinderGeometry(crownR, crownR, crownL, 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  b.add(vault, new THREE.Matrix4().makeTranslation(0, y + 0.5, 0), white);
  for (const sx of [-1, 1]) b.add(kudu(crownR * 2.3).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(sx * (crownL / 2 + 0.02) - (sx > 0 ? 0 : -0.3), y + 0.2, 0), white);
  const body = new THREE.Mesh(b.geometry(), stucco());
  body.castShadow = body.receiveShadow = true;
  grp.add(body);
  // Gold kalasams along the ridge (odd number, as on real gopurams).
  const kal = s.width > 12 ? 7 : 5;
  const km = goldMat(), kg = kalasam();
  for (let i = 0; i < kal; i++) {
    const k = new THREE.Mesh(kg, km);
    k.position.set(-crownL / 2 + ((i + 0.5) * crownL) / kal, y + 0.5 + crownR - 0.1, 0);
    k.scale.setScalar(Math.max(0.9, crownR * 0.7));
    k.castShadow = true;
    grp.add(k);
  }
  grp.userData.height = y + crownR + 2;
  return grp;
}

/**
 * The Ananda Nilayam: square sanctum walls in granite, and above them the gilded three-tier
 * vimana with rows of kalasams and lion faces, a griva (neck) and a round sikhara with the final
 * kalasam. Exterior only (TODO-VERIFY proportions against photographs).
 */
export function buildVimana(size = 11): THREE.Group {
  const grp = new THREE.Group();
  const gm = goldMat();
  const gb = new Builder(), sb = new Builder();
  const goldC = new THREE.Color('#ffffff'), stoneC = new THREE.Color('#ffffff');
  // Granite sanctum walls with pilasters (no openings shown).
  sb.box(size, 4.8, size, 0, 0, 0, stoneC);
  for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) for (let i = 0; i < 5; i++) {
    const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeTranslation(-size / 2 + (size / 5) * (i + 0.5), 2.4, size / 2 + 0.08));
    sb.add(new THREE.BoxGeometry(0.4, 4.6, 0.18), m, new THREE.Color('#d5ccbf'));
  }
  sb.box(size + 0.6, 0.4, size + 0.6, 0, 4.8, 0, stoneC);
  const sMesh = new THREE.Mesh(planarUV(sb.geometry()), granite());
  sMesh.castShadow = sMesh.receiveShadow = true;
  grp.add(sMesh);
  // Gilded tiers.
  let y = 5.2, w = size * 0.94;
  for (let t = 0; t < 3; t++) {
    const h = 2.1 - t * 0.25;
    gb.box(w, h, w, 0, y, 0, goldC);
    // projecting mini-shrines with lion faces (kirtimukha) and kalasams on every face
    for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const n = 5 - t;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (w / n) * (i + 0.5);
        const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeTranslation(x, y + h * 0.5, w / 2 + 0.15));
        gb.add(new THREE.BoxGeometry((w / n) * 0.7, h * 0.8, 0.3), m, goldC);
        gb.add(new THREE.SphereGeometry(h * 0.16, 8, 6).scale(1, 1, 0.5), new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeTranslation(x, y + h * 0.62, w / 2 + 0.32)), goldC);
      }
    }
    gb.box(w + 0.4, 0.3, w + 0.4, 0, y + h, 0, goldC);
    // kalasams around the edge of each tier
    const n = 4 + (2 - t) * 2;
    for (let i = 0; i < n; i++) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = -w / 2 + (w / n) * (i + 0.5);
      gb.add(kalasam().scale(0.32, 0.32, 0.32), new THREE.Matrix4().makeTranslation(sx ? sx * w / 2 : a, y + h + 0.3, sz ? sz * w / 2 : a), goldC);
    }
    y += h + 0.3; w *= 0.72;
  }
  // Griva (neck) with four seated figures, then the round sikhara and the final kalasam.
  gb.add(new THREE.CylinderGeometry(w * 0.42, w * 0.46, 1.2, 16), new THREE.Matrix4().makeTranslation(0, y + 0.6, 0), goldC);
  for (let i = 0; i < 4; i++) for (const fg of figure(1.0)) gb.add(fg, new THREE.Matrix4().makeRotationY((i * Math.PI) / 2).multiply(new THREE.Matrix4().makeTranslation(0, y + 0.1, w * 0.48)), goldC);
  gb.add(new THREE.SphereGeometry(w * 0.6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1), new THREE.Matrix4().makeTranslation(0, y + 1.2, 0), goldC);
  for (let i = 0; i < 8; i++) gb.add(kudu(0.9).rotateY((i * Math.PI) / 4), new THREE.Matrix4().makeRotationY((i * Math.PI) / 4).multiply(new THREE.Matrix4().makeTranslation(0, y + 1.25, w * 0.56)), goldC);
  gb.add(kalasam().scale(1.3, 1.3, 1.3), new THREE.Matrix4().makeTranslation(0, y + 1.2 + w * 0.55, 0), goldC);
  const gMesh = new THREE.Mesh(gb.geometry(), gm);
  gm.vertexColors = true;
  gMesh.castShadow = gMesh.receiveShadow = true;
  grp.add(gMesh);
  grp.userData.height = y + 1.2 + w * 0.55 + 2.2;
  return grp;
}

/** A granite mandapam: pillared hall with brackets, a flat roof with a parapet. */
export function buildMandapam(w: number, d: number, h = 4.5, cols = 4, rows = 3): THREE.Group {
  const b = new Builder();
  const c = new THREE.Color('#ffffff'), c2 = new THREE.Color('#d8cfc2');
  b.box(w + 1, 0.9, d + 1, 0, 0, 0, c2); // adhishthana platform
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = -w / 2 + (w / (cols - 1)) * i, z = -d / 2 + (d / (rows - 1)) * j;
    b.box(0.55, 0.5, 0.55, x, 0.9, z, c2);                 // base block
    b.add(new THREE.CylinderGeometry(0.22, 0.24, h - 1.6, 8), new THREE.Matrix4().makeTranslation(x, 0.9 + 0.5 + (h - 1.6) / 2, z), c); // shaft
    b.box(0.5, 0.3, 0.5, x, h - 0.2, z, c2);              // capital
    b.box(1.1, 0.18, 0.3, x, h + 0.1, z, c2);             // corbel brackets
  }
  b.box(w + 1.4, 0.5, d + 1.4, 0, h + 0.28, 0, c);        // roof slab
  b.box(w + 1.6, 0.18, d + 1.6, 0, h + 0.78, 0, c2);      // drip moulding
  const mesh = new THREE.Mesh(planarUV(b.geometry()), granite());
  mesh.castShadow = mesh.receiveShadow = true;
  const g = new THREE.Group(); g.add(mesh);
  return g;
}

/** The Dhwajasthambham (gold-clad flagstaff) on its stepped base, with the Bali Peetham beside it. */
export function buildDhwajasthambham(h = 13): THREE.Group {
  const g = new THREE.Group();
  const sb = new Builder();
  const c = new THREE.Color('#ffffff');
  sb.box(3.2, 0.5, 3.2, 0, 0, 0, c); sb.box(2.5, 0.5, 2.5, 0, 0.5, 0, c); sb.box(1.8, 0.6, 1.8, 0, 1.0, 0, c);
  sb.box(1.6, 0.5, 1.6, 0, 0, 4.2, c); // Bali Peetham plinth
  const st = new THREE.Mesh(planarUV(sb.geometry()), granite()); st.castShadow = st.receiveShadow = true; g.add(st);
  const gm = goldMat();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, h, 12).translate(0, 1.6 + h / 2, 0), gm);
  pole.castShadow = true; g.add(pole);
  for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.33 - i * 0.02, 0.05, 6, 16).rotateX(Math.PI / 2).translate(0, 2 + i * (h / 6), 0), gm); g.add(r); }
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.5).translate(0, 1.6 + h, 0), gm); g.add(top);
  const bali = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.75, 0.2], [0.45, 0.45], [0.55, 0.9], [0.2, 1.2], [0, 1.25]].map(([x, y]) => new THREE.Vector2(x, y)), 16).translate(0, 0.5, 4.2), gm);
  bali.castShadow = true; g.add(bali);
  g.userData.height = h + 2;
  return g;
}
