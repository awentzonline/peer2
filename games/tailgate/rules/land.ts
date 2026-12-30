import { LEVEL } from './tuning.ts';

/** Mounds of dirt to jump off: where they begin. Up to the right, steep behind. */
export const RAMPS = [165, 262, 350, 468, 575] as const;
const RAMP = { up: 9, down: 4, height: 1.5 };

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The height of the road. It is the same at any distance from the camera. */
export function groundHeight(x: number): number {
  let height =
    1.5 * Math.sin(x * 0.043) + 0.8 * Math.sin(x * 0.107 + 1) + 0.22 * Math.sin(x * 0.31);
  for (const start of RAMPS) {
    const on = x - start;
    if (on <= 0 || on >= RAMP.up + RAMP.down) continue;
    height +=
      RAMP.height * (on < RAMP.up ? (on / RAMP.up) ** 1.6 : smooth(1 - (on - RAMP.up) / RAMP.down));
  }
  // Both ends rise, so that nobody misses that the road is over.
  const past = Math.max(0, LEVEL.min + 6 - x, x - LEVEL.max + 6);
  return height + 0.05 * past * past;
}

/** How much the ground rises per metre to the right. */
export const slopeAt = (x: number): number =>
  (groundHeight(x + 0.15) - groundHeight(x - 0.15)) / 0.3;
