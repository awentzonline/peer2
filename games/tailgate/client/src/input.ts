import { Controls } from '@peer/engine';
import { Sideways } from './sideways.ts';

type Control = 'left' | 'right' | 'up' | 'down' | 'fire' | 'board' | 'mute';

const controls = new Controls<Control>({
  keys: {
    ...{ ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' },
    ...{ ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' },
    Space: 'fire',
    KeyE: 'board',
    KeyM: 'mute',
  },
  padButtons: {
    2: 'board',
    5: 'fire',
    6: 'down',
    7: 'up',
    12: 'up',
    13: 'down',
    14: 'left',
    15: 'right',
  },
});

/** The mouse, or a finger: from -1 to 1, as three.js counts, and whether it is pressed. */
const pointer = { x: 0.5, y: 0.1, pressed: false };
const follow = ({ clientX, clientY }: PointerEvent) => {
  pointer.x = (clientX / innerWidth) * 2 - 1;
  pointer.y = 1 - (clientY / innerHeight) * 2;
};
addEventListener('pointermove', follow);
addEventListener('pointerdown', (event) => {
  follow(event);
  if (event.target instanceof HTMLCanvasElement && event.button === 0) pointer.pressed = true;
});
for (const end of ['pointerup', 'pointercancel', 'blur'] as const) {
  addEventListener(end, () => {
    pointer.pressed = false;
  });
}

let muteHeld = false;

export interface Intent {
  /** From full reverse to full speed ahead. */
  drive: number;
  /** From left to right. */
  steer: number;
  fire: boolean;
  /** Get into a truck, or out of it. */
  board: boolean;
  pointer: { x: number; y: number };
  /** The key was pressed since the last time. */
  mute: boolean;
}

const sideways = new Sideways();
const within = (value: number) => Math.max(-1, Math.min(1, value));

/** `behind` is whether the camera is behind them. */
export function readIntent(behind: boolean): Intent {
  const { active, stick } = controls.read();
  const mute = active.has('mute') && !muteHeld;
  muteHeld = active.has('mute');
  const all = [
    sideways.read('left', active.has('left') ? -1 : 0, behind),
    sideways.read('right', active.has('right') ? 1 : 0, behind),
    sideways.read('stick', within(stick.x), behind),
  ];
  const pedals = Number(active.has('up')) - Number(active.has('down'));
  return {
    drive: within(all.reduce((sum, { drive }) => sum + drive, pedals)),
    steer: within(all.reduce((sum, { steer }) => sum + steer, 0)),
    fire: pointer.pressed || active.has('fire'),
    board: active.has('board'),
    pointer,
    mute,
  };
}
