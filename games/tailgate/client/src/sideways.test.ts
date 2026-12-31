import { expect, test } from 'vitest';
import { Sideways } from './sideways.ts';

test('a key keeps its meaning while the camera swings, until it is let go', () => {
  const sideways = new Sideways();
  const ahead = { drive: 1, steer: 0 };
  const steers = { drive: 0, steer: 1 };
  expect(sideways.read('right', 1, false)).toEqual(ahead);
  expect(sideways.read('right', 1, true)).toEqual(ahead);
  // Another one that is only pressed now steers at once.
  expect(sideways.read('left', -1, true)).toEqual({ drive: 0, steer: -1 });
  sideways.read('right', 0, true);
  expect(sideways.read('right', 1, true)).toEqual(steers);
  expect(sideways.read('right', 1, false)).toEqual(steers);
  sideways.read('right', 0, false);
  expect(sideways.read('right', 1, false)).toEqual(ahead);
});
