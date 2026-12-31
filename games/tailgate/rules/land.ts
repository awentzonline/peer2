import { CHASE, CHASE_ON, CLIFF, LEVEL, ROAD } from './tuning.ts';

/** Mounds of dirt to jump off: where they begin. Up to the right, steep behind. */
export const RAMPS: readonly number[] = [
  ...[165, 250, 395],
  // There would be a cliff.
  ...(CHASE_ON ? [] : [490, 605]),
  ...[715, 815],
];
const RAMP = { up: 9, down: 4, height: 1.5 };

const share = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 1 between two places, 0 outside, and something in between for `over` metres inside of both. */
const between = (x: number, from: number, to: number, over: number) =>
  smooth(share((x - from) / over)) * smooth(share((to - x) / over));

/** 0 where the game is seen from the side and trucks keep to their lanes, 1 where they drive freely. */
export const chaseAt = (x: number): number =>
  CHASE_ON ? between(x, CHASE.from, CHASE.to, CHASE.swing) : 0;
/** Seen from the side, nobody can tell how far away something is, so it does not matter for hits. */
export const isFlat = (x: number): boolean => chaseAt(x) < 0.5;
/** How much of a cliff there is, up to 1. */
export const cliffAt = (x: number): number =>
  CHASE_ON ? between(x, CLIFF.from, CLIFF.to, CLIFF.over) : 0;

/*
 * The road goes along x everywhere, but bends to both sides in a chase. Something beside or on it has
 * an offset: its distance to the first lane, square to the road, and positive on the right.
 */

/** Where the first lane is. */
export function roadAt(x: number): number {
  const [from, to] = [CHASE.from + CHASE.swing, CHASE.to - CHASE.swing];
  if (!CHASE_ON || x <= from || x >= to) return 0;
  const on = x - from;
  return between(x, from, to, 60) * (10 * Math.sin(on * 0.057) + 4 * Math.sin(on * 0.031 + 2));
}

const bendAt = (x: number) => (roadAt(x + 0.1) - roadAt(x - 0.1)) / 0.2;
/** Which way it goes there: 0 is along x, and positive is to the right. */
export const roadYaw = (x: number): number => Math.atan(bendAt(x));
export const offsetOf = (x: number, z: number): number =>
  (z - roadAt(x)) / Math.hypot(1, bendAt(x));
export const atOffset = (x: number, offset: number): number =>
  roadAt(x) + offset * Math.hypot(1, bendAt(x));

/** Moves something along the road, so that it stays as far from its middle. */
export function moveAlong(thing: { x: number; z: number }, x: number): void {
  const offset = offsetOf(thing.x, thing.z);
  thing.x = x;
  thing.z = atOffset(x, offset);
}

/** The height of the road. It is the same in all lanes. */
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
  return height + 0.05 * Math.min(12, past) ** 2;
}

/** The height of the country, also beside the road. */
export const heightAt = (x: number, z: number): number => heightBeside(x, offsetOf(x, z));

export function heightBeside(x: number, offset: number): number {
  const road = groundHeight(x);
  if (offset <= ROAD.right && offset >= ROAD.left) return road;
  const cliff = cliffAt(x);
  if (offset > ROAD.right) {
    const away = offset - ROAD.right;
    // A ditch, so that nothing hides the trucks.
    const ditch = road - 0.9 * Math.min(1, away / 3) ** 1.5 - 0.05 * away;
    if (cliff === 0) return ditch;
    const past = offset - CLIFF.edge;
    const down = CLIFF.drop * smooth(share(past / 3.5));
    // The other side of the canyon.
    const up = (CLIFF.drop + 5) * smooth(share((past - 85) / 40));
    return mix(ditch, road - down + up, cliff);
  }
  const away = ROAD.left - offset;
  const hills =
    2.6 * Math.sin(x * 0.021 + offset * 0.03) +
    1.6 * Math.sin(x * 0.047 - offset * 0.05 + 2) +
    away * 0.05;
  const field = mix(road, hills, smooth(Math.min(1, away / 26)));
  if (cliff === 0) return field;
  const wall = road + CLIFF.wall * smooth(share((away - 0.8) / 4)) + hills * share(away / 26);
  return mix(field, wall, cliff);
}

/** Between which offsets the middle of a truck can be. There is nothing to stop it at the cliff. */
export function boundsAt(x: number): { left: number; right: number } {
  const cliff = cliffAt(x);
  const rocks = between(x, CLIFF.from - 25, CLIFF.to + 25, 25);
  return {
    left: ROAD.left - 0.9 + 1.3 * cliff,
    right: cliff >= 0.5 ? Infinity : mix(ROAD.right + 6, CLIFF.edge - 1, rocks),
  };
}
