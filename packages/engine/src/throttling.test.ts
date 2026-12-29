import { expect, test } from 'vitest';
import { Throttling } from './throttling.ts';

/** Returns after how many seconds it was found, if at all. The clock is as coarse as Firefox's. */
function run(throttling: Throttling, seconds: number): number | undefined {
  for (let t = 0; t < seconds * 1000; t += 1000 / 60) {
    if (throttling.frame(1000 / 60)) return t / 1000;
  }
  return undefined;
}
let clock = 0;
let speed = 1;
function work(): number {
  clock += 7.3; // whatever happens in between
  const start = Math.floor(clock);
  clock += 1.1 / speed;
  return Math.floor(clock) - start;
}

test('notices within seconds that the processor has slowed down', () => {
  speed = 1;
  const throttling = new Throttling(work);
  expect(run(throttling, 120)).toBeUndefined();
  speed = 0.5;
  expect(run(throttling, 60)).toBeLessThan(9);
});

test('puts up with small changes of speed, and with a short interruption', () => {
  speed = 1;
  const throttling = new Throttling(work);
  run(throttling, 30);
  speed = 0.8;
  expect(run(throttling, 120)).toBeUndefined();
  speed = 0.3;
  expect(run(throttling, 2)).toBeUndefined();
  speed = 1;
  expect(run(throttling, 120)).toBeUndefined();
});
