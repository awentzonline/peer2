/** Which keys (`KeyboardEvent.code`) and gamepad buttons stand for which control. */
export interface Bindings<Control extends string> {
  keys: Readonly<Record<string, Control>>;
  /** Button numbers of a gamepad with the standard layout. */
  padButtons?: Readonly<Record<number, Control>>;
  /** For games that look around with the mouse: a click on `surface` captures the pointer. */
  mouse?: { surface: HTMLElement; buttons: Readonly<Record<number, Control>> };
}

const DEAD_ZONE = 0.25;
/** A quick tap must last at least one tick, or the game would never see it. */
const SHORTEST_TAP_MS = 50;
/** Radians per pixel of the mouse, and per second with the stick held to the side. */
const LOOK_SPEED = { mouse: 0.0023, stick: 2.8 };

/** Reads the keyboard, the mouse and any connected gamepad. Call `read` once per frame. */
export class Controls<Control extends string> {
  readonly #bindings: Bindings<Control>;
  readonly #held = new Set<string>();
  readonly #pressedAt = new Map<Control, number>();
  #look = { x: 0, y: 0 };
  #readAt = 0;

  constructor(bindings: Bindings<Control>) {
    this.#bindings = bindings;
    addEventListener('keydown', (event) => {
      const control = bindings.keys[event.code];
      if (!control || isTyping(event)) return;
      event.preventDefault(); // no scrolling, and no pressing a focused button with Space
      if (event.repeat) return;
      this.#held.add(event.code);
      this.#pressedAt.set(control, performance.now());
    });
    addEventListener('keyup', (event) => this.#held.delete(event.code));
    // A key released while the window is unfocused never sends keyup.
    addEventListener('blur', () => this.#held.clear());
    if (bindings.mouse) this.#captureMouse(bindings.mouse);
  }

  #captureMouse({ surface, buttons }: NonNullable<Bindings<Control>['mouse']>): void {
    const captured = () => document.pointerLockElement === surface;
    surface.addEventListener('mousedown', ({ button }) => {
      if (!captured()) {
        // Browsers refuse for a moment after Escape; the next click works.
        void Promise.resolve(surface.requestPointerLock()).catch(() => {});
        return;
      }
      const control = buttons[button];
      if (!control) return;
      this.#held.add(`Mouse${button}`);
      this.#pressedAt.set(control, performance.now());
    });
    addEventListener('mouseup', ({ button }) => this.#held.delete(`Mouse${button}`));
    addEventListener('mousemove', ({ movementX, movementY }) => {
      if (!captured()) return;
      this.#look.x += movementX * LOOK_SPEED.mouse;
      this.#look.y += movementY * LOOK_SPEED.mouse;
    });
    surface.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      if (!captured()) for (const button in buttons) this.#held.delete(`Mouse${button}`);
    });
  }

  /**
   * What is held right now, and the left stick: x to the right, y down, from -1 to 1. `look` is how
   * far mouse and right stick have turned the view since the last call, in radians.
   */
  read(): {
    active: ReadonlySet<Control>;
    stick: { x: number; y: number };
    look: { x: number; y: number };
  } {
    const { keys, padButtons = {}, mouse } = this.#bindings;
    const now = performance.now();
    const elapsed = Math.min(0.1, (now - this.#readAt) / 1000);
    this.#readAt = now;
    const look = this.#look;
    this.#look = { x: 0, y: 0 };
    const active = new Set<Control>();
    for (const code of this.#held) {
      const control = keys[code] ?? mouse?.buttons[Number(code.replace('Mouse', ''))];
      if (control) active.add(control);
    }
    for (const [control, at] of this.#pressedAt) {
      if (now - at < SHORTEST_TAP_MS) active.add(control);
    }
    let stick = { x: 0, y: 0 };
    for (const pad of navigator.getGamepads()) {
      if (pad?.mapping !== 'standard') continue;
      const [x = 0, y = 0, lookX = 0, lookY = 0] = pad.axes;
      if (Math.hypot(x, y) > DEAD_ZONE) stick = { x, y };
      if (Math.hypot(lookX, lookY) > DEAD_ZONE) {
        look.x += lookX * LOOK_SPEED.stick * elapsed;
        look.y += lookY * LOOK_SPEED.stick * elapsed;
      }
      pad.buttons.forEach(({ pressed }, i) => {
        const control = padButtons[i];
        if (pressed && control) active.add(control);
      });
    }
    return { active, stick, look };
  }
}

const isTyping = ({ target }: Event) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
