// Physically based sky (Preetham model from three/examples), sun light with a camera-following
// shadow frustum, hemisphere fill, and an environment map regenerated when the sun moves.
// Phase 7 will extend this into the full day/night cycle; for now the time of day is settable.

import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export class SkySystem {
  readonly sky = new Sky();
  readonly sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
  readonly hemi = new THREE.HemisphereLight(0xbfd6ff, 0x6b4a32, 0.45);
  readonly sunDir = new THREE.Vector3();
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyScene = new THREE.Scene();
  /** Hours, 0–24 (local solar time, approximate). */
  hours = 8.5;
  private lastEnvHours = -1;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.sky.scale.setScalar(80000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.5; // light dry-season haze
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.82;
    scene.add(this.sky, this.sun, this.sun.target, this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.fog = new THREE.FogExp2(0xc9d3dc, 0.000055);
  }

  setShadows(size: number, extent: number) {
    this.sun.castShadow = size > 0;
    if (!size) return;
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
    cam.near = 10; cam.far = 4000;
    cam.updateProjectionMatrix();
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
  }

  /** Sun direction for Tirumala (13.7° N). Simple solar model: good enough for lighting. */
  private computeSun() {
    const lat = 13.68 * THREE.MathUtils.DEG2RAD;
    const decl = -10 * THREE.MathUtils.DEG2RAD; // late November
    const ha = ((this.hours - 12) / 24) * Math.PI * 2;
    const alt = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha));
    // Azimuth from north, clockwise (morning → east).
    const az = Math.atan2(-Math.sin(ha) * Math.cos(decl), Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.sin(lat) * Math.cos(ha));
    // World: +X east, -Z north.
    this.sunDir.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
    return alt;
  }

  update(focus: THREE.Vector3) {
    const alt = this.computeSun();
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    const day = THREE.MathUtils.smoothstep(alt, -0.1, 0.25);
    const warm = 1 - THREE.MathUtils.smoothstep(alt, 0.05, 0.5);
    this.sun.color.setRGB(1, 0.93 - warm * 0.3, 0.84 - warm * 0.5);
    this.sun.intensity = 4.2 * day;
    this.hemi.intensity = 0.12 + 0.38 * day;
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 2000);
    this.sun.target.position.copy(focus);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.setRGB(0.78 * day + 0.04, 0.82 * day + 0.05, 0.86 * day + 0.08).lerp(new THREE.Color(0.95, 0.75, 0.55), warm * day * 0.4);
    if (Math.abs(this.hours - this.lastEnvHours) > 0.25) this.refreshEnv();
  }

  private refreshEnv() {
    this.lastEnvHours = this.hours;
    const clone = new Sky();
    clone.scale.setScalar(1000);
    Object.entries(this.sky.material.uniforms).forEach(([k, v]) => (clone.material.uniforms[k].value = (v.value as { clone?: () => unknown }).clone ? (v.value as THREE.Vector3).clone() : v.value));
    this.skyScene.clear();
    this.skyScene.add(clone);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(this.skyScene, 0, 1, 2000);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.3;
    clone.material.dispose(); clone.geometry.dispose();
  }
}
