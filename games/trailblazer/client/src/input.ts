import { Controls } from '@peer/engine';
import { element } from '@peer/shell';
import type { Input } from '../../rules/index.ts';

type Control =
  | ('left' | 'right' | 'forward' | 'back' | 'sprint' | 'jump')
  | ('lookLeft' | 'lookRight' | 'lookUp' | 'lookDown')
  | ('fire' | 'aim' | 'reload' | 'strike' | 'use' | 'flag' | 'unflag' | 'halt');

const controls = new Controls<Control>({
  keys: {
    ...{ KeyA: 'left', KeyD: 'right', KeyW: 'forward', KeyS: 'back' },
    ...{ ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump' },
    // For those without a mouse.
    ...{ ArrowLeft: 'lookLeft', ArrowRight: 'lookRight', ArrowUp: 'lookUp', ArrowDown: 'lookDown' },
    ...{ KeyJ: 'fire', KeyK: 'aim', KeyR: 'reload', KeyV: 'strike' },
    ...{ KeyE: 'use', KeyF: 'flag', KeyX: 'unflag', KeyH: 'halt' },
  },
  padButtons: {
    ...{ 0: 'jump', 1: 'strike', 2: 'use', 3: 'reload', 4: 'halt', 5: 'flag', 6: 'aim', 7: 'fire' },
    ...{ 8: 'unflag', 10: 'sprint' },
  },
  mouse: { surface: element<HTMLElement>('#scene'), buttons: { 0: 'fire', 2: 'aim' } },
});

/** Radians per second with the arrow keys. */
const TURN_SPEED = 1.9;
/** Never quite straight up or down. */
const PITCH = { min: -1.1, max: 0.9 };
const AIMED = 0.55;

/** Where the player looks. West at first, along the trail. */
const gaze = { yaw: Math.PI / 2, pitch: -0.12 };
let readAt = 0;

export interface Intent {
  yaw: number;
  pitch: number;
  /** All of the input but where the bullet goes, which depends on what is in the cross hairs. */
  input: Omit<Input, 'yaw' | 'pitch' | 'target' | 'wound'>;
}

export function readIntent(): Intent {
  const { active, stick, look } = controls.read();
  const axis = (minus: Control, plus: Control) =>
    Number(active.has(plus)) - Number(active.has(minus));
  const now = performance.now();
  const elapsed = Math.min(0.1, (now - readAt) / 1000);
  readAt = now;

  const aim = active.has('aim');
  const pace = aim ? AIMED : 1;
  gaze.yaw -= (look.x + axis('lookLeft', 'lookRight') * TURN_SPEED * elapsed) * pace;
  gaze.yaw = Math.atan2(Math.sin(gaze.yaw), Math.cos(gaze.yaw));
  gaze.pitch -= (look.y + axis('lookUp', 'lookDown') * TURN_SPEED * 0.6 * elapsed) * pace;
  gaze.pitch = Math.max(PITCH.min, Math.min(PITCH.max, gaze.pitch));

  // The rules know nothing about cameras: they get directions of the world.
  const right = axis('left', 'right') || stick.x;
  const ahead = axis('back', 'forward') || -stick.y;
  const { sin, cos } = { sin: Math.sin(gaze.yaw), cos: Math.cos(gaze.yaw) };
  const length = Math.max(1, Math.hypot(right, ahead));
  return {
    ...gaze,
    input: {
      x: (ahead * sin - right * cos) / length,
      z: (ahead * cos + right * sin) / length,
      ...{ aim, sprint: active.has('sprint'), jump: active.has('jump') },
      ...{ fire: active.has('fire'), reload: active.has('reload'), strike: active.has('strike') },
      ...{ use: active.has('use'), flag: active.has('flag') },
      ...{ unflag: active.has('unflag'), halt: active.has('halt') },
    },
  };
}
