/** Which keys (`KeyboardEvent.code`) and gamepad buttons stand for which control. */
export interface Bindings<Control extends string> {
  keys: Readonly<Record<string, Control>>;
  /** Button numbers of a gamepad with the standard layout. */
  padButtons?: Readonly<Record<number, Control>>;
}

const DEAD_ZONE = 0.25;
/** A quick tap must last at least one tick, or the game would never see it. */
const SHORTEST_TAP_MS = 50;

/** Reads the keyboard and any connected gamepad. Call `read` once per frame. */
export class Controls<Control extends string> {
  readonly #bindings: Bindings<Control>;
  readonly #held = new Set<string>();
  readonly #pressedAt = new Map<Control, number>();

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
  }

  /** What is held right now, and the left stick: x to the right, y down, from -1 to 1. */
  read(): { active: ReadonlySet<Control>; stick: { x: number; y: number } } {
    const { keys, padButtons = {} } = this.#bindings;
    const active = new Set<Control>();
    for (const code of this.#held) {
      const control = keys[code];
      if (control) active.add(control);
    }
    for (const [control, at] of this.#pressedAt) {
      if (performance.now() - at < SHORTEST_TAP_MS) active.add(control);
    }
    let stick = { x: 0, y: 0 };
    for (const pad of navigator.getGamepads()) {
      if (pad?.mapping !== 'standard') continue;
      const [x = 0, y = 0] = pad.axes;
      if (Math.hypot(x, y) > DEAD_ZONE) stick = { x, y };
      pad.buttons.forEach(({ pressed }, i) => {
        const control = padButtons[i];
        if (pressed && control) active.add(control);
      });
    }
    return { active, stick };
  }
}

const isTyping = ({ target }: Event) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
