// On-screen controls for touch screens (iPad, phones): a virtual joystick on the left to fly,
// drag anywhere else to look, and buttons for up/down, speed, map, places, time and quality.
// Buttons drive the same Input as the keyboard (virtual keys), so game logic stays in one place.

import type { Input } from '../core/input';

export interface PlaceButton { label: string; code: string }

export function isTouchDevice() {
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
}

export class TouchControls {
  readonly root: HTMLDivElement;
  private stickId: number | null = null;
  private lookId: number | null = null;
  private lookX = 0; private lookY = 0;
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private places: HTMLDivElement;
  private fast = false;

  constructor(ui: HTMLElement, private canvas: HTMLElement, private input: Input, placeList: PlaceButton[]) {
    const r = (this.root = el('div', 'touch'));
    ui.appendChild(r);

    // Joystick.
    this.stickBase = el('div', 'stick');
    this.stickKnob = el('div', 'stick-knob');
    this.stickBase.appendChild(this.stickKnob);
    this.stickBase.setAttribute('aria-label', 'Move');
    r.appendChild(this.stickBase);
    this.stickBase.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.stickId = t.identifier;
      this.moveStick(t.clientX, t.clientY);
    }, { passive: false });

    // Right-hand buttons.
    const pad = el('div', 'tbtns');
    r.appendChild(pad);
    const hold = (label: string, title: string, onDown: () => void, onUp: () => void) => {
      const b = button(label, title);
      b.addEventListener('touchstart', (e) => { e.preventDefault(); b.classList.add('on'); onDown(); }, { passive: false });
      const up = (e: Event) => { e.preventDefault(); b.classList.remove('on'); onUp(); };
      b.addEventListener('touchend', up, { passive: false });
      b.addEventListener('touchcancel', up, { passive: false });
      return b;
    };
    const tap = (label: string, title: string, fn: () => void) => {
      const b = button(label, title);
      b.addEventListener('touchstart', (e) => { e.preventDefault(); b.classList.add('on'); }, { passive: false });
      b.addEventListener('touchend', (e) => { e.preventDefault(); b.classList.remove('on'); fn(); }, { passive: false });
      b.addEventListener('click', fn); // mouse / stylus fallback
      return b;
    };
    const lift = el('div', 'tlift');
    lift.append(
      hold('▲', 'Fly up', () => (this.input.axisUp = 1), () => (this.input.axisUp = 0)),
      hold('▼', 'Fly down', () => (this.input.axisUp = -1), () => (this.input.axisUp = 0)),
    );
    const fastBtn = tap('Run', 'Run / fast (toggle)', () => {
      this.fast = !this.fast;
      this.input.hold('ShiftLeft', this.fast);
      fastBtn.classList.toggle('active', this.fast);
    });
    const menu = el('div', 'tmenu');
    menu.append(
      tap('Car', 'Get in or out of the car', () => this.input.press('KeyF')),
      tap('Drone', 'Drone camera on/off', () => this.input.press('KeyV')),
      tap('Map', 'Open the map', () => this.input.press('KeyM')),
      tap('Places', 'Jump to a place', () => { this.places.hidden = !this.places.hidden; }),
      tap('Time', 'Advance 1.5 hours', () => this.input.press('KeyT')),
      tap('Quality', 'Graphics preset', () => this.input.press('KeyG')),
      tap('Credits', 'Credits', () => this.input.press('KeyK')),
    );
    pad.append(menu, fastBtn, lift);

    // Places list.
    this.places = el('div', 'tplaces');
    this.places.hidden = true;
    for (const p of placeList) {
      const b = tap(p.label, p.label, () => { this.input.press(p.code); this.places.hidden = true; });
      this.places.appendChild(b);
    }
    r.appendChild(this.places);

    // Look: drag on the 3D view.
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.places.hidden = true;
      for (const t of Array.from(e.changedTouches)) {
        if (this.lookId === null) { this.lookId = t.identifier; this.lookX = t.clientX; this.lookY = t.clientY; }
      }
    }, { passive: false });

    addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) this.moveStick(t.clientX, t.clientY);
        else if (t.identifier === this.lookId) {
          this.input.mouseDX += (t.clientX - this.lookX) * 1.4;
          this.input.mouseDY += (t.clientY - this.lookY) * 1.4;
          this.lookX = t.clientX; this.lookY = t.clientY;
        }
      }
      if (this.stickId !== null || this.lookId !== null) e.preventDefault();
    }, { passive: false });

    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) { this.stickId = null; this.input.axisX = this.input.axisY = 0; this.stickKnob.style.transform = ''; }
        if (t.identifier === this.lookId) this.lookId = null;
      }
    };
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
  }

  private moveStick(x: number, y: number) {
    const b = this.stickBase.getBoundingClientRect();
    const R = b.width / 2;
    let dx = x - (b.left + R), dy = y - (b.top + R);
    const len = Math.hypot(dx, dy);
    if (len > R) { dx *= R / len; dy *= R / len; }
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    // Small dead zone, then a gentle curve for fine control near the centre.
    const curve = (v: number) => { const a = Math.abs(v); return a < 0.12 ? 0 : Math.sign(v) * ((a - 0.12) / 0.88) ** 1.4; };
    this.input.axisX = curve(dx / R);
    this.input.axisY = curve(-dy / R);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) { const e = document.createElement(tag); e.className = cls; return e; }
function button(label: string, title: string) {
  const b = el('button', 'tbtn');
  b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title);
  return b;
}
