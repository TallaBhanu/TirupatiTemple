// Keyboard + mouse input with pointer lock (falls back to drag-to-look if lock is refused).

export class Input {
  readonly keys = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0; mouseDY = 0; wheel = 0;
  /** Analog axes from the touch joystick (-1..1): strafe right, forward, and up. */
  axisX = 0; axisY = 0; axisUp = 0;
  locked = false;
  private dragging = false;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'Tab', 'F3'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('click', () => { if (!this.locked) el.requestPointerLock?.()?.catch?.(() => {}); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    addEventListener('mousemove', (e) => {
      if (this.locked || this.dragging) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    el.addEventListener('mousedown', () => { if (!this.locked) this.dragging = true; });
    addEventListener('mouseup', () => { this.dragging = false; });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  }

  /** Simulated key tap (on-screen buttons). */
  press(code: string) { this.pressed.add(code); }
  /** Simulated held key (on-screen buttons). */
  hold(code: string, on: boolean) { if (on) this.keys.add(code); else this.keys.delete(code); }

  down(code: string) { return this.keys.has(code); }
  /** True once per key press. */
  hit(code: string) { return this.pressed.has(code); }

  endFrame() { this.pressed.clear(); this.mouseDX = this.mouseDY = 0; this.wheel = 0; }
}
