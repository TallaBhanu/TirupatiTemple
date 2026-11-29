// HUD: place banner, location panel (place, hill, altitude, coordinates), debug panel (F3), help.

import * as THREE from 'three';
import { unproject } from '../world/geo';
import { hillAt } from '../world/landmarks';
import type { World } from '../world/world';

export class Hud {
  private loc: HTMLDivElement;
  private debug: HTMLDivElement;
  private banner: HTMLDivElement;
  private help: HTMLDivElement;
  private promptEl: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private lastPlace = '';
  private bannerTimer = 0;
  private fpsFrames = 0; private fpsTime = 0; fps = 0;
  showDebug = false;

  constructor(root: HTMLElement, private world: World) {
    this.loc = div(root, 'hud-loc');
    this.debug = div(root, 'hud-debug hidden');
    this.banner = div(root, 'hud-banner');
    this.help = div(root, 'hud-help');
    this.promptEl = div(root, 'hud-prompt');
    this.statusEl = div(root, 'hud-status');
    this.help.innerHTML = `<b>Free-fly camera (Phase 1)</b><br>Click to look · <kbd>W A S D</kbd> move · <kbd>Space</kbd>/<kbd>E</kbd> up · <kbd>C</kbd>/<kbd>Q</kbd> down<br><kbd>Shift</kbd> fast · scroll = speed · <kbd>M</kbd> map · <kbd>1</kbd>–<kbd>9</kbd> jump to places<br><kbd>T</kbd> time of day · <kbd>G</kbd> graphics · <kbd>L</kbd> labels · <kbd>F3</kbd> debug · <kbd>H</kbd> hide help`;
  }

  /** Context prompt at the bottom centre ("Press F to drive", barrier messages…). */
  prompt(msg: string | null) {
    if ((this.promptEl.textContent || null) === msg) return;
    this.promptEl.textContent = msg ?? '';
    this.promptEl.classList.toggle('show', !!msg);
  }

  /** Mode panel: on foot (steps climbed), driving (speed), drone. */
  status(html: string) { if (this.statusEl.innerHTML !== html) this.statusEl.innerHTML = html; }

  setHelp(html: string) { this.help.innerHTML = html; }

  setTouchHelp() {
    this.help.innerHTML = `<b>Free-fly camera (Phase 1)</b><br>Left stick: fly · drag the view: look · ▲ ▼ up and down<br>Fast: 4× speed · Map: tap a spot to fly there · Places: jump<br><span class="dismiss">Tap here to hide</span>`;
    this.help.classList.add('touchable');
    this.help.addEventListener('click', () => this.help.classList.add('hidden'));
  }

  toggleHelp() { this.help.classList.toggle('hidden'); }

  nearestPlace(x: number, z: number) {
    let best = null as null | { name: string; d: number; source: string };
    for (const l of this.world.landmarks) {
      const d = Math.hypot(l.x - x, l.z - z);
      if (!best || d < best.d) best = { name: l.name, d, source: l.source };
    }
    return best;
  }

  update(dt: number, cam: THREE.PerspectiveCamera, speed: number, hours: number, preset: string, renderer: THREE.WebGLRenderer) {
    this.fpsFrames++; this.fpsTime += dt;
    if (this.fpsTime > 0.5) { this.fps = this.fpsFrames / this.fpsTime; this.fpsFrames = 0; this.fpsTime = 0; }
    const p = cam.position;
    const w = this.world;
    const ground = w.hf.height(p.x, p.z);
    const ll = unproject(w.hf.meta.origin, p.x, p.z);
    const hill = hillAt(w.hills, p.x, p.z);
    const near = this.nearestPlace(p.x, p.z);
    const placeName = near && near.d < 350 ? near.name : hill ? `${hill.name} (Seven Hills)` : p.y < 300 ? 'Tirupati' : 'Seshachalam hills';
    if (placeName !== this.lastPlace) {
      this.lastPlace = placeName;
      this.banner.textContent = placeName;
      this.banner.classList.add('show');
      this.bannerTimer = 3;
    }
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.banner.classList.remove('show');
    const hh = Math.floor(hours), mm = Math.floor((hours - hh) * 60);
    const heading = ((Math.atan2(-cam.getWorldDirection(new THREE.Vector3()).x, -cam.getWorldDirection(new THREE.Vector3()).z) * -180) / Math.PI + 360) % 360;
    this.loc.innerHTML = `
      <div class="place">${placeName}</div>
      <div>${hill ? `On <b>${hill.name}</b>${hill.verified ? '' : ' <span class="tv" title="Approximate hill position: TODO-VERIFY">≈</span>'}` : 'Off the Seven Hills'}</div>
      <div>Altitude <b>${p.y.toFixed(0)} m</b> · ground ${ground.toFixed(0)} m · ${Math.max(0, p.y - ground).toFixed(0)} m AGL</div>
      <div>${ll.lat.toFixed(5)}° N, ${ll.lon.toFixed(5)}° E · heading ${heading.toFixed(0)}°</div>
      <div>${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · speed ${speed.toFixed(0)} m/s</div>`;
    if (this.showDebug) {
      const s = w.stats, info = renderer.info;
      const resolved = w.landmarks.filter((l) => l.source !== 'fallback').length;
      this.debug.innerHTML = `${this.fps.toFixed(0)} fps · ${preset}<br>draw calls ${info.render.calls} · tris ${(info.render.triangles / 1e6).toFixed(2)} M<br>chunks ${s.chunks} (detail ${s.chunksDetailed}, trees ${s.treeChunks}) · queue ${s.queue}<br>roads ${w.roads.roads.length} · buildings ${w.buildings.length} · water ${w.waters.bodies.length}<br>landmarks from OSM ${resolved}/${w.landmarks.length}<br>x ${p.x.toFixed(0)} z ${p.z.toFixed(0)}${near ? `<br>nearest: ${near.name} (${near.d.toFixed(0)} m, ${near.source})` : ''}`;
    }
  }

  setDebug(on: boolean) { this.showDebug = on; this.debug.classList.toggle('hidden', !on); }

  flash(msg: string) {
    this.banner.textContent = msg; this.banner.classList.add('show'); this.bannerTimer = 2;
  }
}

function div(root: HTMLElement, cls: string) { const d = document.createElement('div'); d.className = cls; root.appendChild(d); return d; }
