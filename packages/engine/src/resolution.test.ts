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

test('recovers after something else was slow for a while', () => {
  for (const [hiccup, seconds] of [
    [30, 1],
    [30, 3],
    [45, 20],
    [24, 8],
  ] as const) {
    const resolution = new AdaptiveResolution(2);
    const cost = (ratio: number) => 4 + 4.5 * ratio ** 2;
    run(resolution, 60, cost);
    run(resolution, seconds, (ratio) => Math.max(hiccup, cost(ratio)));
    run(resolution, 30, cost);
    expect(cost(resolution.ratio), `${hiccup} ms for ${seconds} s`).toBeLessThan(19);
  }
});

test('a GPU that is too slow for anything keeps the fewest pixels most of the time', () => {
  const resolution = new AdaptiveResolution(2);
  let sharp = 0;
  for (let i = 0; i < 300; i++) {
    run(resolution, 1, gpu(24));
    if (resolution.ratio > 1.5) sharp++;
  }
  expect(sharp).toBeLessThan(10);
});

test('looks sharp nearly always when the browser allows only 30 frames per second', () => {
  const resolution = new AdaptiveResolution(2);
  let sharp = 0;
  for (let i = 0; i < 600; i++) {
    run(resolution, 1, () => 33);
    if (resolution.ratio === 2) sharp++;
  }
  expect(sharp).toBeGreaterThan(570);
});

test('a limited frame rate is not mistaken for a slow GPU, which is still noticed', () => {
  const resolution = new AdaptiveResolution(2);
  resolution.targetMs = 1000 / 30;
  expect(run(resolution, 60, () => 1000 / 30)).toBe(0);
  run(resolution, 5, (ratio) => Math.max(1000 / 30, gpu(16)(ratio)));
  expect(gpu(16)(resolution.ratio)).toBeLessThan(38);
});
