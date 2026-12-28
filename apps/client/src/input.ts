import type { Input } from '@peer/shared';

type Control = 'left' | 'right' | 'up' | 'down' | 'attack' | 'grab' | 'jump';

const KEYS: Record<string, Control> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  KeyJ: 'attack',
  KeyZ: 'attack',
  KeyK: 'grab',
  KeyX: 'grab',
  Space: 'jump',
  KeyL: 'jump',
};
/** Buttons and directions of a gamepad with the standard layout. */
const PAD_BUTTONS: Record<number, Control> = {
  0: 'jump',
  1: 'grab',
  2: 'attack',
  3: 'grab',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};
const DEAD_ZONE = 0.25;
/** A quick tap must last at least one tick, or the game would never see it. */
const SHORTEST_TAP_MS = 50;

/** Reads the keyboard and any connected gamepad. Call `read` once per frame. */
export class Controls {
  readonly #held = new Set<string>();
  readonly #pressedAt = new Map<Control, number>();

  constructor() {
    addEventListener('keydown', (event) => {
      const control = KEYS[event.code];
      if (!control || isTyping(event)) return;
      event.preventDefault(); // no scrolling, and no pressing a focused button with Space
      if (event.repeat) return;
      this.#held.add(event.code);
      this.#pressedAt.set(control, performance.now());
    });
    addEventListener('keyup', (event) => this.#held.delete(event.code));
    // A key released while the window is unfocused never sends keyup.
    addEventListener('blur', () => this.#held.clear());
  }

  read(): Input {
    const active = new Set<Control>();
    for (const code of this.#held) {
      const control = KEYS[code];
      if (control) active.add(control);
    }
    for (const [control, at] of this.#pressedAt) {
      if (performance.now() - at < SHORTEST_TAP_MS) active.add(control);
    }
    let x = 0;
    let z = 0;
    for (const pad of navigator.getGamepads()) {
      if (pad?.mapping !== 'standard') continue;
      const [stickX = 0, stickY = 0] = pad.axes;
      if (Math.hypot(stickX, stickY) > DEAD_ZONE) [x, z] = [stickX, stickY];
      pad.buttons.forEach(({ pressed }, i) => {
        const control = PAD_BUTTONS[i];
        if (pressed && control) active.add(control);
      });
    }
    const axis = (stick: number, minus: Control, plus: Control) =>
      Number(active.has(plus)) - Number(active.has(minus)) || stick;
    return {
      x: axis(x, 'left', 'right'),
      z: axis(z, 'up', 'down'),
      attack: active.has('attack'),
      grab: active.has('grab'),
      jump: active.has('jump'),
    };
  }
}

const isTyping = ({ target }: Event) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
