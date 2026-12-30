import { Controls } from '@peer/engine';

type Control = 'left' | 'right' | 'fire' | 'mute';

const controls = new Controls<Control>({
  keys: {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'fire',
    KeyM: 'mute',
  },
  padButtons: { 5: 'fire', 6: 'left', 7: 'right', 14: 'left', 15: 'right' },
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
  fire: boolean;
  pointer: { x: number; y: number };
  /** The key was pressed since the last time. */
  mute: boolean;
}

export function readIntent(): Intent {
  const { active, stick } = controls.read();
  const mute = active.has('mute') && !muteHeld;
  muteHeld = active.has('mute');
  const keys = Number(active.has('right')) - Number(active.has('left'));
  return {
    drive: keys || Math.max(-1, Math.min(1, stick.x)),
    fire: pointer.pressed || active.has('fire'),
    pointer,
    mute,
  };
}
