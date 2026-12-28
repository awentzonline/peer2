import { expect, test } from 'vitest';
import { AdaptiveResolution } from './resolution.ts';

/** Runs for some seconds on a pretend GPU, with vsync at 60 Hz. */
function run(resolution: AdaptiveResolution, seconds: number, cost: (ratio: number) => number) {
  let changes = 0;
  for (let t = 0; t < seconds * 1000; ) {
    const ms = Math.max(1000 / 60, cost(resolution.ratio));
    if (resolution.frame(ms)) changes++;
    t += ms;
  }
  return changes;
}
const gpu = (msPerPixel: number) => (ratio: number) => msPerPixel * ratio ** 2;

test('a fast GPU keeps the full resolution', () => {
  const resolution = new AdaptiveResolution(2);
  expect(run(resolution, 60, gpu(3))).toBe(0);
  expect(resolution.ratio).toBe(2);
});

test('a slow GPU gets as many pixels as it can draw in time, within seconds', () => {
  const resolution = new AdaptiveResolution(2);
  run(resolution, 3, gpu(8));
  expect(gpu(8)(resolution.ratio)).toBeLessThan(19);
  expect(resolution.ratio).toBeGreaterThan(1.2);
  // It rarely tries for more once it knows the limit.
  expect(run(resolution, 120, gpu(8))).toBeLessThan(12);
});

test('goes back up after a heavy scene', () => {
  const resolution = new AdaptiveResolution(2);
  run(resolution, 5, gpu(12));
  expect(resolution.ratio).toBeLessThan(1.3);
  run(resolution, 60, gpu(3));
  expect(resolution.ratio).toBe(2);
});

test('stays sharp when fewer pixels do not help', () => {
  const resolution = new AdaptiveResolution(2);
  run(resolution, 20, () => 33);
  expect(resolution.ratio).toBe(2);
});
