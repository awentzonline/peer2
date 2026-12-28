import type { PlayerInput } from '@peer/shared';

const DIRECTIONS: Record<string, readonly [x: number, z: number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/** Calls `onChange` whenever the held movement keys change. */
export function watchKeyboard(onChange: (input: PlayerInput) => void): void {
  const held = new Set<string>();
  const emit = () => {
    let x = 0;
    let z = 0;
    for (const code of held) {
      const [dx, dz] = DIRECTIONS[code] ?? [0, 0];
      x += dx;
      z += dz;
    }
    onChange({ x: Math.sign(x), z: Math.sign(z) });
  };

  addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement) return; // typing, not playing
    if (event.repeat || !(event.code in DIRECTIONS)) return;
    held.add(event.code);
    emit();
  });
  addEventListener('keyup', (event) => {
    if (held.delete(event.code)) emit();
  });
  // A key released while the window is unfocused never sends keyup.
  addEventListener('blur', () => {
    held.clear();
    emit();
  });
}
