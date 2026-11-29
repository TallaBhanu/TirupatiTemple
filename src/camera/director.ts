// Cinematic "director" used to record the promo videos (and for an attract mode): a timeline of
// shots, each with an autopilot for the pilgrim or the car and a scripted camera move.
// The recorder steps the game with a fixed dt, so every frame is identical run to run.

import * as THREE from 'three';
import type { HeightField } from '../world/heightfield';
import type { Player, MoveInput } from '../player/player';
import type { Car, DriveInput } from '../vehicles/car';

export interface ShotInputs { move?: MoveInput; cameraYaw?: number; drive?: DriveInput }

export interface Shot {
  duration: number;
  /** Called once when the shot starts (teleport, set mode, time of day…). */
  setup?: (ctx: Ctx) => void;
  /** Autopilot for this shot (t = seconds into the shot). */
  inputs?: (t: number, ctx: Ctx) => ShotInputs | null;
  /** Camera placement (t = seconds into the shot); return false to use the follow camera. */
  camera?: (t: number, ctx: Ctx, cam: THREE.PerspectiveCamera) => boolean | void;
}
export interface Ctx { player: Player; car: Car; hf: HeightField; [k: string]: unknown }

export class Director {
  active = false;
  camera = false;
  private shots: Shot[] = [];
  private start = 0;
  private idx = -1;
  ctx: Ctx | null = null;

  constructor(private cam: THREE.PerspectiveCamera, private hf: HeightField) {}

  play(shots: Shot[], simTime: number, ctx: Ctx) {
    this.shots = shots; this.start = simTime; this.idx = -1; this.active = true; this.ctx = ctx;
    this.advance(simTime);
  }

  stop() { this.active = false; this.camera = false; }

  get total() { return this.shots.reduce((s, x) => s + x.duration, 0); }

  private shotAt(simTime: number) {
    let t = simTime - this.start;
    for (let i = 0; i < this.shots.length; i++) {
      if (t < this.shots[i].duration) return { i, t };
      t -= this.shots[i].duration;
    }
    return null;
  }

  private advance(simTime: number) {
    const s = this.shotAt(simTime);
    if (!s) { this.stop(); return null; }
    if (s.i !== this.idx) { this.idx = s.i; this.shots[s.i].setup?.(this.ctx!); }
    return s;
  }

  inputs(simTime: number): ShotInputs | null {
    const s = this.advance(simTime);
    if (!s) return null;
    return this.shots[s.i].inputs?.(s.t, this.ctx!) ?? null;
  }

  update(_dt: number, simTime: number, _o: unknown) {
    const s = this.shotAt(simTime);
    if (!s) return;
    const shot = this.shots[s.i];
    this.camera = !!shot.camera && shot.camera(s.t, this.ctx!, this.cam) !== false;
    void this.hf;
  }
}
