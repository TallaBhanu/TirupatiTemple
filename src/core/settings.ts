// Graphics presets. Medium is the 60 fps target on a mid-range laptop GPU at 1080p.

export type PresetName = 'Low' | 'Medium' | 'High' | 'Ultra';

export interface Preset {
  pixelRatio: number;      // multiplied by devicePixelRatio, capped
  lodScale: number;        // scales all terrain LOD distances
  shadowMap: number;       // 0 = off
  shadowExtent: number;    // half-size of the sun shadow frustum (m)
  treeDensity: number;     // trees per hectare in full woodland
  treeRadius: number;      // m
  detailRadius: number;    // roads / buildings / water radius (m)
  antialias: boolean;
}

export const PRESETS: Record<PresetName, Preset> = {
  Low: { pixelRatio: 0.75, lodScale: 0.6, shadowMap: 0, shadowExtent: 0, treeDensity: 90, treeRadius: 550, detailRadius: 1400, antialias: false },
  Medium: { pixelRatio: 1, lodScale: 1, shadowMap: 1024, shadowExtent: 220, treeDensity: 200, treeRadius: 900, detailRadius: 2300, antialias: false },
  High: { pixelRatio: 1.5, lodScale: 1.35, shadowMap: 2048, shadowExtent: 320, treeDensity: 300, treeRadius: 1300, detailRadius: 3200, antialias: true },
  Ultra: { pixelRatio: 2, lodScale: 1.8, shadowMap: 4096, shadowExtent: 450, treeDensity: 420, treeRadius: 1800, detailRadius: 4500, antialias: true },
};

const KEY = 'tirumala2026.preset';

export function loadPresetName(): PresetName {
  try {
    const v = localStorage.getItem(KEY);
    if (v && v in PRESETS) return v as PresetName;
  } catch { /* storage unavailable */ }
  return 'Medium';
}

export function savePresetName(n: PresetName) {
  try { localStorage.setItem(KEY, n); } catch { /* ignore */ }
}
