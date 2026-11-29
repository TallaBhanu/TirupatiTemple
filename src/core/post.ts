// Post-processing: on High/Ultra a bloom pass (gold kalasams, lamps, sun glints) and SMAA;
// on Low/Medium a plain render (tablets and laptops keep their frame rate).

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Preset } from './settings';

export class Post {
  private composer: EffectComposer | null = null;
  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera, preset: Preset) { this.setPreset(preset); }

  setPreset(p: Preset) {
    this.composer?.dispose();
    this.composer = null;
    if (p.shadowMap < 2048) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const c = new EffectComposer(this.renderer);
    c.addPass(new RenderPass(this.scene, this.camera));
    c.addPass(new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.5, 0.92));
    c.addPass(new OutputPass());
    if (!p.antialias || p.pixelRatio < 1.5) c.addPass(new SMAAPass(size.x, size.y));
    this.composer = c;
  }

  setSize(w: number, h: number) { this.composer?.setSize(w, h); }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
