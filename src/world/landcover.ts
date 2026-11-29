// Land-cover raster built from OSM land use: drives terrain colour (forest / scrub / town / roads
// at distance) and tells the vegetation scatterer where trees belong.
//   R = woodland density (wood/forest 255, scrub 150, grass/meadow 50)
//   G = built-up / paved (residential, commercial, temple precincts, parking)
//   B = road surface (for far-away terrain, where road meshes aren't drawn)

import * as THREE from 'three';
import type { HeightMeta } from './heightfield';
import type { RoadData } from './roads';
import { polyArea, type WaterData } from './water';

export interface LanduseData { cls: string; pts: [number, number][]; name?: string }

const RES = 10; // metres per pixel

const WOOD = new Set(['forest', 'wood']);
const SCRUB = new Set(['scrub', 'heath', 'orchard', 'plant_nursery']);
const GRASS = new Set(['grass', 'meadow', 'grassland', 'farmland', 'village_green', 'recreation_ground', 'park', 'garden']);
const URBAN = new Set(['residential', 'commercial', 'retail', 'industrial', 'railway', 'religious', 'place_of_worship', 'parking', 'construction', 'education', 'institutional', 'garages', 'tourism', 'historic', 'brownfield']);

export class LandCover {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  readonly w: number; readonly h: number;
  readonly minX: number; readonly minZ: number;
  private pixels: Uint8ClampedArray;

  constructor(meta: HeightMeta, landuse: LanduseData[], roads: RoadData[], water: WaterData[]) {
    this.minX = meta.minX; this.minZ = meta.minZ;
    this.w = Math.ceil((meta.maxX - meta.minX) / RES);
    this.h = Math.ceil((meta.maxZ - meta.minZ) / RES);
    const c = (this.canvas = document.createElement('canvas'));
    c.width = this.w; c.height = this.h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = 'rgb(0,0,0)';
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'lighter'; // channels add up independently
    const poly = (pts: [number, number][]) => {
      g.beginPath();
      pts.forEach(([x, z], i) => { const px = (x - this.minX) / RES, pz = (z - this.minZ) / RES; i ? g.lineTo(px, pz) : g.moveTo(px, pz); });
      g.closePath();
    };
    // Big areas first so smaller ones overlay; draw only into one channel each.
    for (const l of landuse) {
      let col: string | null = null;
      if (WOOD.has(l.cls)) col = 'rgb(255,0,0)';
      else if (SCRUB.has(l.cls)) col = 'rgb(150,0,0)';
      else if (GRASS.has(l.cls)) col = 'rgb(50,0,0)';
      else if (URBAN.has(l.cls) && Math.abs(polyArea(l.pts)) < 2e6) col = 'rgb(0,220,0)'; // skip administrative-size "urban" areas covering the hills
      if (!col) continue;
      g.fillStyle = col; poly(l.pts); g.fill();
    }
    // Roads (blue), drawn at true width.
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of roads) {
      if (r.kind === 'aerialway') continue;
      g.strokeStyle = r.kind === 'road' ? 'rgb(0,0,255)' : 'rgb(0,0,140)';
      g.lineWidth = Math.max(1, r.width / RES);
      g.beginPath();
      r.pts.forEach(([x, z], i) => { const px = (x - this.minX) / RES, pz = (z - this.minZ) / RES; i ? g.lineTo(px, pz) : g.moveTo(px, pz); });
      g.stroke();
    }
    // Remove woodland where water is.
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgb(0,0,0)';
    for (const wd of water) if (wd.kind === 'area') { poly(wd.pts); g.fill(); }
    this.pixels = g.getImageData(0, 0, this.w, this.h).data;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.flipY = false;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.anisotropy = 4;
  }

  /** Returns [wood 0..1, urban 0..1, road 0..1] at (x, z). */
  sample(x: number, z: number): [number, number, number] {
    const i = Math.floor((x - this.minX) / RES), j = Math.floor((z - this.minZ) / RES);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return [0, 0, 0];
    const o = (j * this.w + i) * 4;
    return [this.pixels[o] / 255, this.pixels[o + 1] / 255, this.pixels[o + 2] / 255];
  }

  /** World → texture UV transform (u = (x - minX) * sx, v = (z - minZ) * sz). */
  uvTransform(): THREE.Vector4 { return new THREE.Vector4(this.minX, this.minZ, 1 / (this.w * RES), 1 / (this.h * RES)); }
}
