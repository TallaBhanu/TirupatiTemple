// Builds terrain chunk geometry off the main thread. It loads the same height field, roads and
// water as the main thread (so road flattening matches exactly) and returns transferable arrays.

import { HeightField } from './heightfield';
import { RoadNetwork, type RoadData } from './roads';
import { Waters, type WaterData } from './water';
import { buildTerrainArrays } from './terrain';

type Msg =
  | { type: 'init'; base: string; heightFile?: string }
  | { type: 'build'; id: number; x0: number; z0: number; size: number; cells: number };

let hf: HeightField | null = null;
let init: Promise<void> | null = null;

function setup(base: string, heightFile = 'height.bin') {
  init ??= (async () => {
    const field = await HeightField.load(base, heightFile);
    const get = async <T>(f: string, fb: T): Promise<T> => {
      try { const r = await fetch(base + f); return r.ok ? ((await r.json()) as T) : fb; } catch { return fb; }
    };
    const [roads, water] = await Promise.all([get<RoadData[]>('roads.json', []), get<WaterData[]>('water.json', [])]);
    // Same order as World.load: roads first, then water.
    field.addModifier(new RoadNetwork(roads, field));
    field.addModifier(new Waters(water, field));
    hf = field;
  })();
  return init;
}

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<Msg>) => {
  const m = e.data;
  try {
    if (m.type === 'init') { await setup(m.base, m.heightFile); post({ type: 'ready' }); return; }
    await init;
    const a = buildTerrainArrays(hf!, m.x0, m.z0, m.size, m.cells);
    post({ type: 'built', id: m.id, ...a }, [a.pos.buffer, a.nrm.buffer, a.idx.buffer]);
  } catch (err) {
    post({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
};
