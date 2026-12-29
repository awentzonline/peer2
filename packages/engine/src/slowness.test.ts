import { expect, test } from 'vitest';
import { Slowness } from './slowness.ts';

/** Returns after how many seconds it was found to be slow, if at all. */
function run(slowness: Slowness, seconds: number, ms: number): number | undefined {
  for (let t = 0; t < seconds * 1000; t += ms) if (slowness.frame(ms)) return t / 1000;
  return undefined;
}

test('a computer that keeps up is never slow', () => {
  expect(run(new Slowness(), 600, 1000 / 60)).toBeUndefined();
  expect(run(new Slowness(), 600, 1000 / 55)).toBeUndefined();
});

test('notices within seconds when it stays slow', () => {
  const slowness = new Slowness();
  run(slowness, 200, 1000 / 60);
  expect(run(slowness, 60, 1000 / 22)).toBeCloseTo(10, 0);
});

test('puts up with slow moments and pauses', () => {
  const slowness = new Slowness();
  for (let i = 0; i < 50; i++) {
    expect(run(slowness, 5, 40)).toBeUndefined();
    expect(slowness.frame(60_000)).toBe(false);
    expect(run(slowness, 10, 1000 / 60)).toBeUndefined();
  }
});

test('a good moment in between does not hide that it is slow', () => {
  const slowness = new Slowness();
  let found = false;
  for (let i = 0; i < 10; i++) {
    found ||= run(slowness, 4, 30) !== undefined;
    found ||= run(slowness, 1, 1000 / 60) !== undefined;
  }
  expect(found).toBe(true);
});
