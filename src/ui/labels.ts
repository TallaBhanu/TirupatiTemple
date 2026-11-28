// World-space labels (HTML, projected each frame) for the Seven Hills and landmarks.

import * as THREE from 'three';
import type { Place } from '../world/landmarks';

interface Label { el: HTMLDivElement; place: Place; pos: THREE.Vector3; kind: 'hill' | 'landmark' }

export class Labels {
  private labels: Label[] = [];
  private v = new THREE.Vector3();
  visible = true;
  telugu = false;

  private frame = 0;
  private occluded = new Map<Label, boolean>();

  /** groundAt is used to dim labels hidden behind hills (sampled along the line of sight). */
  constructor(private root: HTMLElement, hills: Place[], landmarks: Place[], private groundAt: (x: number, z: number) => number) {
    for (const h of hills) this.add(h, 'hill', 60);
    for (const l of landmarks) this.add(l, 'landmark', l.group === 'temple' ? 25 : 18);
  }

  private add(place: Place, kind: 'hill' | 'landmark', lift: number) {
    const el = document.createElement('div');
    el.className = `wlabel ${kind} g-${place.group}`;
    el.innerHTML = kind === 'hill' ? `<b>▲ ${place.name}</b><i>${place.te ?? ''}</i>` : `<b>${place.name}</b>`;
    if (place.source === 'fallback') el.title = 'Approximate position (TODO-VERIFY)';
    this.root.appendChild(el);
    this.labels.push({ el, place, pos: new THREE.Vector3(place.x, place.y + lift, place.z), kind });
  }

  update(camera: THREE.PerspectiveCamera, w: number, h: number) {
    const cam = camera.position;
    const shown: { l: Label; x: number; y: number; d: number; pri: number }[] = [];
    for (const l of this.labels) {
      const d = cam.distanceTo(l.pos);
      const maxD = l.kind === 'hill' ? 14000 : l.place.id === 'temple' ? 9000 : 3200;
      const minD = l.kind === 'hill' ? 250 : 15;
      if (!this.visible || d > maxD || d < minD) { l.el.style.display = 'none'; continue; }
      this.v.copy(l.pos).project(camera);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) { l.el.style.display = 'none'; continue; }
      const x = (this.v.x * 0.5 + 0.5) * w, y = (-this.v.y * 0.5 + 0.5) * h;
      // Priority: hills, then the main temple, then nearer landmarks.
      const pri = (l.kind === 'hill' ? 0 : l.place.id === 'temple' ? 1 : 2) * 1e6 + d;
      shown.push({ l, x, y, d, pri });
    }
    // Declutter: higher-priority labels claim screen space first; overlapping ones are hidden.
    shown.sort((a, b) => a.pri - b.pri);
    const taken: [number, number, number, number][] = [];
    for (const s of shown) {
      const { l, x, y, d } = s;
      const bw = l.place.name.length * (l.kind === 'hill' ? 9 : 6.5) + 10, bh = l.kind === 'hill' ? 34 : 18;
      const box: [number, number, number, number] = [x - bw / 2, y - bh - (l.kind === 'hill' ? 0 : 16), x + bw / 2, y - (l.kind === 'hill' ? 0 : 16)];
      if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) { l.el.style.display = 'none'; continue; }
      taken.push(box);
      l.el.style.display = '';
      // Re-check terrain occlusion for a few labels per frame.
      const i = this.labels.indexOf(l);
      if ((this.frame + i) % 10 === 0) this.occluded.set(l, this.lineBlocked(cam, l.pos));
      l.el.classList.toggle('occluded', !!this.occluded.get(l));
      const maxD = l.kind === 'hill' ? 14000 : l.place.id === 'temple' ? 9000 : 3200;
      const minD = l.kind === 'hill' ? 250 : 15;
      const fade = Math.min(1, (maxD - d) / (maxD * 0.25)) * Math.min(1, (d - minD) / (minD + 30));
      l.el.style.opacity = String(Math.max(0, fade));
      l.el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      l.el.style.zIndex = String(Math.round(100000 - d));
    }
    this.frame++;
  }

  private lineBlocked(a: THREE.Vector3, b: THREE.Vector3) {
    const n = 24;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (this.groundAt(x, z) > y + 5) return true;
    }
    return false;
  }
}
