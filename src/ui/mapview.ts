// Map rendering: a hill-shaded base map (DEM + OSM roads, water, buildings) drawn once to a canvas,
// shown as a full-screen map (M, click to teleport) and as a rotating minimap.

import type { World } from '../world/world';

const PX = 6; // metres per base-map pixel

export class MapView {
  readonly base: HTMLCanvasElement;
  private full: HTMLDivElement;
  private fullCanvas: HTMLCanvasElement;
  private mini: HTMLCanvasElement;
  open = false;
  private zoom = 1; private cx = 0; private cz = 0;
  onTeleport: ((x: number, z: number) => void) | null = null;
  onClose: (() => void) | null = null;

  constructor(private world: World, root: HTMLElement) {
    this.base = this.render();
    this.full = document.createElement('div');
    this.full.className = 'map-full hidden';
    this.full.innerHTML = '<div class="map-title">Tirumala – Tirupati <span>tap or click to fly there · pinch or scroll to zoom · drag to pan</span></div>'
      + '<div class="map-btns"><button type="button" class="tbtn" data-z="out" aria-label="Zoom out">−</button><button type="button" class="tbtn" data-z="in" aria-label="Zoom in">+</button><button type="button" class="tbtn" data-z="close" aria-label="Close map">Close</button></div>';
    this.fullCanvas = document.createElement('canvas');
    this.full.appendChild(this.fullCanvas);
    root.appendChild(this.full);
    this.mini = document.createElement('canvas');
    this.mini.className = 'minimap';
    this.mini.width = this.mini.height = 220;
    root.appendChild(this.mini);
    this.bindFull();
  }

  private toPx(x: number, z: number) { const m = this.world.hf.meta; return [(x - m.minX) / PX, (z - m.minZ) / PX]; }

  private render(): HTMLCanvasElement {
    const { hf, roadData, waters, buildings } = this.world;
    const m = hf.meta;
    const w = Math.ceil((m.maxX - m.minX) / PX), h = Math.ceil((m.maxZ - m.minZ) / PX);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w, h);
    // Hypsometric tint + hill shading (sun from the north-west, cartographic convention).
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = m.minX + i * PX, z = m.minZ + j * PX;
      const y = hf.demHeight(x, z);
      const dx = hf.demHeight(x + PX, z) - hf.demHeight(x - PX, z);
      const dz = hf.demHeight(x, z + PX) - hf.demHeight(x, z - PX);
      const shade = Math.max(0, Math.min(1, 0.72 + (dx * 0.7 + dz * 0.7) * -0.025));
      const t = Math.max(0, Math.min(1, (y - 120) / 1000));
      // plains: tan → forest green → highland olive.
      const r = lerp3(t, [205, 190, 150], [120, 140, 85], [150, 140, 100]);
      const o = (j * w + i) * 4;
      img.data[o] = r[0] * shade; img.data[o + 1] = r[1] * shade; img.data[o + 2] = r[2] * shade; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = 'rgba(70,110,170,0.9)';
    for (const b of waters.bodies) { g.beginPath(); b.pts.forEach(([x, z], k) => { const [px, pz] = this.toPx(x, z); k ? g.lineTo(px, pz) : g.moveTo(px, pz); }); g.fill(); }
    g.fillStyle = 'rgba(120,105,95,0.8)';
    for (const b of buildings) { g.beginPath(); b.pts.forEach(([x, z], k) => { const [px, pz] = this.toPx(x, z); k ? g.lineTo(px, pz) : g.moveTo(px, pz); }); g.fill(); }
    g.lineCap = 'round'; g.lineJoin = 'round';
    const order = (cls: string) => (cls.startsWith('trunk') || cls.startsWith('primary') ? 3 : cls.startsWith('secondary') || cls.startsWith('tertiary') ? 2 : 1);
    const sorted = roadData.filter((r) => r.kind !== 'aerialway').sort((a, b) => order(a.cls) - order(b.cls));
    for (const r of sorted) {
      const major = order(r.cls);
      g.strokeStyle = r.kind === 'rail' ? '#555' : r.kind === 'path' ? (r.cls === 'steps' ? '#a0522d' : 'rgba(110,80,60,0.8)') : major === 3 ? '#f5c46a' : major === 2 ? '#fff3cf' : '#fafafa';
      g.lineWidth = r.kind === 'path' ? 0.8 : major === 3 ? 2.4 : major === 2 ? 1.8 : 1.1;
      if (r.kind === 'path') g.setLineDash(r.cls === 'steps' ? [2, 1] : [3, 2]); else g.setLineDash([]);
      g.beginPath(); r.pts.forEach(([x, z], k) => { const [px, pz] = this.toPx(x, z); k ? g.lineTo(px, pz) : g.moveTo(px, pz); }); g.stroke();
    }
    g.setLineDash([]);
    return c;
  }

  private drawLabels(g: CanvasRenderingContext2D, tx: (x: number, z: number) => [number, number], scale: number) {
    g.textAlign = 'center';
    const taken: number[][] = [];
    const place = (text: string, px: number, py: number, font: string, fill: string) => {
      g.font = font;
      const w = g.measureText(text).width + 4, h = 14;
      const box = [px - w / 2, py - h, px + w / 2, py + 2];
      if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
      taken.push(box);
      g.fillStyle = fill; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3;
      g.strokeText(text, px, py); g.fillText(text, px, py);
    };
    // Priority order: hills, main temple, town landmarks, the rest.
    for (const h of this.world.hills) {
      const [px, py] = tx(h.x, h.z);
      place('▲ ' + h.name, px, py, `600 ${Math.max(11, 13 * Math.sqrt(scale))}px system-ui, sans-serif`, '#2d3b1b');
    }
    const order = [...this.world.landmarks].sort((a, b) => (a.id === 'temple' ? -1 : b.id === 'temple' ? 1 : 0) || (a.group === 'temple' ? 1 : 0) - (b.group === 'temple' ? 1 : 0));
    for (const l of order) {
      const [px, py] = tx(l.x, l.z);
      g.fillStyle = l.group === 'temple' ? '#b8860b' : '#7a2e12';
      g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill();
      place(l.name, px, py - 7, `${l.id === 'temple' ? 700 : 500} ${Math.max(10, 11 * Math.sqrt(scale))}px system-ui, sans-serif`, '#222');
    }
  }

  private bindFull() {
    const clampZoom = (z: number) => Math.max(0.6, Math.min(12, z));
    this.full.querySelectorAll<HTMLButtonElement>('.map-btns button').forEach((b) => b.addEventListener('click', () => {
      const z = b.dataset.z;
      if (z === 'in') this.zoom = clampZoom(this.zoom * 1.4);
      else if (z === 'out') this.zoom = clampZoom(this.zoom / 1.4);
      else this.onClose?.();
    }));
    const c = this.fullCanvas;
    c.style.touchAction = 'none';
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = clampZoom(this.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)); }, { passive: false });
    // Pointer events cover mouse, pen and touch: one pointer pans (or taps to fly), two pinch-zoom.
    const pts = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
    let pinch: { d: number; zoom: number } | null = null;
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false };
      else if (pts.size === 2) { pinch = { d: dist(), zoom: this.zoom }; if (drag) drag.moved = true; }
    });
    c.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) { this.zoom = clampZoom(pinch.zoom * (dist() / Math.max(1, pinch.d))); return; }
      if (!drag) return;
      const s = this.fullScale();
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 6) drag.moved = true;
      this.cx = drag.cx - (e.clientX - drag.x) / s; this.cz = drag.cz - (e.clientY - drag.y) / s;
    });
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        if (drag && !drag.moved && this.open && e.type === 'pointerup') {
          const r = c.getBoundingClientRect();
          const s = this.fullScale();
          const x = this.cx + (e.clientX - r.left - r.width / 2) / s, z = this.cz + (e.clientY - r.top - r.height / 2) / s;
          this.onTeleport?.(x, z);
        }
        drag = null;
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }

  private fullScale() { // CSS px per metre
    const m = this.world.hf.meta;
    const r = this.fullCanvas.getBoundingClientRect();
    return Math.min(r.width / (m.maxX - m.minX), r.height / (m.maxZ - m.minZ)) * this.zoom;
  }

  toggle(px: number, pz: number) {
    this.open = !this.open;
    this.full.classList.toggle('hidden', !this.open);
    if (this.open) { this.cx = px; this.cz = pz; this.zoom = 2.5; }
  }

  update(px: number, pz: number, yaw: number) {
    const m = this.world.hf.meta;
    // Minimap: 1.6 km across, north-up rotating arrow (player heading).
    {
      const g = this.mini.getContext('2d')!;
      const S = this.mini.width, span = 1600, s = S / span;
      g.save(); g.clearRect(0, 0, S, S);
      g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#ccc'; g.fillRect(0, 0, S, S);
      const [bx, bz] = this.toPx(px, pz);
      g.imageSmoothingEnabled = true;
      g.drawImage(this.base, bx - span / PX / 2, bz - span / PX / 2, span / PX, span / PX, 0, 0, S, S);
      this.drawLabels(g, (x, z) => [S / 2 + (x - px) * s, S / 2 + (z - pz) * s], 0.6);
      g.translate(S / 2, S / 2); g.rotate(-yaw);
      g.fillStyle = '#d32f2f'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
      g.restore();
      g.fillStyle = '#fff'; g.font = '700 12px system-ui'; g.textAlign = 'center'; g.fillText('N', S / 2, 14);
    }
    if (!this.open) return;
    const c = this.fullCanvas;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio);
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#20262b'; g.fillRect(0, 0, r.width, r.height);
    const s = this.fullScale();
    const tx = (x: number, z: number): [number, number] => [r.width / 2 + (x - this.cx) * s, r.height / 2 + (z - this.cz) * s];
    const [ox, oy] = tx(m.minX, m.minZ);
    g.imageSmoothingEnabled = this.zoom < 4;
    g.drawImage(this.base, ox, oy, (m.maxX - m.minX) * s, (m.maxZ - m.minZ) * s);
    this.drawLabels(g, tx, this.zoom / 2.5);
    const [ppx, ppy] = tx(px, pz);
    g.save(); g.translate(ppx, ppy); g.rotate(-yaw);
    g.fillStyle = '#d32f2f'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}

function lerp3(t: number, a: number[], b: number[], c: number[]) {
  const [p, q, u] = t < 0.5 ? [a, b, t * 2] : [b, c, (t - 0.5) * 2];
  return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
}
