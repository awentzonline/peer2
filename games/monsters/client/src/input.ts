import { Controls } from '@peer/engine';
import type { Input } from '../../rules/index.ts';

type Control = 'left' | 'right' | 'up' | 'down' | 'attack' | 'grab' | 'jump';

const controls = new Controls<Control>({
  keys: {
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
  },
  padButtons: {
    0: 'jump',
    1: 'grab',
    2: 'attack',
    3: 'grab',
    12: 'up',
    13: 'down',
    14: 'left',
    15: 'right',
  },
});

export function readInput(): Input {
  const { active, stick } = controls.read();
  const axis = (value: number, minus: Control, plus: Control) =>
    Number(active.has(plus)) - Number(active.has(minus)) || value;
  return {
    x: axis(stick.x, 'left', 'right'),
    z: axis(stick.y, 'up', 'down'),
    attack: active.has('attack'),
    grab: active.has('grab'),
    jump: active.has('jump'),
  };
}
