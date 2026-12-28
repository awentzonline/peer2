import { Controls } from '@peer/engine';
import type { Input } from '../../rules/index.ts';

type Control = 'left' | 'right' | 'forward' | 'back' | 'handbrake' | 'horn' | 'view' | 'lookBack';

const controls = new Controls<Control>({
  keys: {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    ArrowUp: 'forward',
    KeyW: 'forward',
    ArrowDown: 'back',
    KeyS: 'back',
    Space: 'handbrake',
    KeyH: 'horn',
    KeyC: 'view',
    KeyQ: 'lookBack',
  },
  padButtons: {
    0: 'handbrake',
    2: 'horn',
    3: 'view',
    4: 'lookBack',
    6: 'back',
    7: 'forward',
    14: 'left',
    15: 'right',
  },
});

/** Full lock per second: with keys, the wheel should not jump from one side to the other. */
const TURN_SPEED = 6;
let steer = 0;
let readAt = 0;
let viewHeld = false;

export interface Intent {
  input: Input;
  lookBack: boolean;
  /** The key was pressed since the last time. */
  switchView: boolean;
}

export function readIntent(): Intent {
  const { active, stick } = controls.read();
  const axis = (minus: Control, plus: Control) =>
    Number(active.has(plus)) - Number(active.has(minus));

  const now = performance.now();
  const most = (TURN_SPEED * Math.min(100, now - readAt)) / 1000;
  readAt = now;
  const wanted = axis('left', 'right') || stick.x;
  steer += Math.max(-most, Math.min(most, wanted - steer));

  const switchView = active.has('view') && !viewHeld;
  viewHeld = active.has('view');
  return {
    input: {
      steer,
      throttle: axis('back', 'forward'),
      handbrake: active.has('handbrake'),
      horn: active.has('horn'),
    },
    lookBack: active.has('lookBack'),
    switchView,
  };
}
