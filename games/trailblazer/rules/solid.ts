import type { Animal, Bandit, Pioneer, Place, Wagon } from './entities.ts';
import { FORTS, fortAt, groundHeight, type Land } from './land.ts';
import { COLLISIONS, PLAYER, SPECIES } from './tuning.ts';

/*
 * What nobody can walk through: wagons with their oxen, and forts, which can only be entered
 * through their gate. `keepOut` pushes out whoever got inside, `wayTo` leads around it. Nothing of
 * this applies while `COLLISIONS` in `tuning.ts` is off.
 */

/** A rectangle on the ground, by half its width and length. `yaw` is where its length points. */
interface Box extends Place {
  yaw: number;
  side: number;
  long: number;
}

/** From the tail of the wagon to the noses of the oxen; a wagon's place is between its wheels. */
const WAGON = { side: 0.95, long: 3.45, ahead: 1.6 };
/** One can shoot over the oxen, but not over the canvas. */
const WAGON_PARTS = [
  { side: 0.9, long: 1.85, ahead: 0, height: 2.75 },
  { side: 0.85, long: 1.6, ahead: 3.45, height: 1.4 },
];
/** The palisade of a fort is a square around its place. This has to match `scenery.glb`. */
const FORT = { half: 8.82, thick: 0.2, gate: 1.8 };
/** The gate looks north, at the trail. */
const FORT_PARTS: readonly Omit<Box, 'yaw'>[] = (() => {
  const { half, thick, gate } = FORT;
  const beside = (half + gate) / 2;
  return [
    { x: -half, z: 0, side: thick, long: half + thick },
    { x: half, z: 0, side: thick, long: half + thick },
    { x: 0, z: -half, side: half + thick, long: thick },
    { x: -beside, z: half, side: (half - gate) / 2, long: thick },
    { x: beside, z: half, side: (half - gate) / 2, long: thick },
    // Two towers and the house.
    { x: -8.55, z: 8.55, side: 1.55, long: 1.55 },
    { x: 8.55, z: -8.55, side: 1.55, long: 1.55 },
    { x: 2.7, z: -4.5, side: 3.6, long: 2.25 },
  ];
})();
const HOUSE = FORT_PARTS.length - 1;

const forts = FORTS.map(({ x }) => {
  const place = fortAt(x);
  const boxAt = (part: Omit<Box, 'yaw'>): Box => ({
    ...{ ...part, yaw: 0 },
    ...{ x: place.x + part.x, z: place.z + part.z },
  });
  const outer = boxAt({ x: 0, z: 0, side: FORT.half + FORT.thick, long: FORT.half + FORT.thick });
  return { place, outer, parts: FORT_PARTS.map(boxAt) };
});
type Fort = (typeof forts)[number];

const boxOf = ({ x, z, yaw }: Wagon): Box => ({
  ...{ x: x + Math.sin(yaw) * WAGON.ahead, z: z + Math.cos(yaw) * WAGON.ahead, yaw },
  ...{ side: WAGON.side, long: WAGON.long },
});

interface Local {
  aside: number;
  along: number;
}

function toLocal(box: Box, { x, z }: Place): Local {
  const [sin, cos] = [Math.sin(box.yaw), Math.cos(box.yaw)];
  const [dx, dz] = [x - box.x, z - box.z];
  return { aside: dx * cos - dz * sin, along: dx * sin + dz * cos };
}

function toWorld(box: Box, { aside, along }: Local): Place {
  const [sin, cos] = [Math.sin(box.yaw), Math.cos(box.yaw)];
  return { x: box.x + along * sin + aside * cos, z: box.z + along * cos - aside * sin };
}

const clamp = (value: number, most: number) => Math.max(-most, Math.min(most, value));

/** Moves a round thing out of a box, the shortest way. */
function leave(box: Box, thing: Place, radius: number): void {
  const { aside, along } = toLocal(box, thing);
  const edge = { aside: clamp(aside, box.side), along: clamp(along, box.long) };
  const [da, dl] = [aside - edge.aside, along - edge.along];
  const away = Math.hypot(da, dl);
  if (away >= radius) return;
  const out = { aside, along };
  if (away > 0) {
    out.aside = edge.aside + (da / away) * radius;
    out.along = edge.along + (dl / away) * radius;
  } else if (box.side - Math.abs(aside) < box.long - Math.abs(along)) {
    out.aside = (box.side + radius) * (aside < 0 ? -1 : 1);
  } else {
    out.along = (box.long + radius) * (along < 0 ? -1 : 1);
  }
  Object.assign(thing, toWorld(box, out));
}

const isNear = (a: Place, b: Place, reach: number) =>
  Math.abs(a.x - b.x) < reach && Math.abs(a.z - b.z) < reach;

/** Pushes something round out of all wagons and walls. */
export function keepOut(wagons: Iterable<Wagon>, thing: Place, radius: number): void {
  if (!COLLISIONS.on) return;
  const boxes = [...wagons].filter((wagon) => isNear(wagon, thing, 9)).map(boxOf);
  for (const { place, parts } of forts) if (isNear(place, thing, 14)) boxes.push(...parts);
  // Twice, for those who are pushed out of one into the next.
  for (let i = 0; i < 2; i++) for (const box of boxes) leave(box, thing, radius);
}

/** Wagons do not get into forts, not even with their oxen. */
export function keepWagonOut(wagon: Wagon): void {
  if (!COLLISIONS.on) return;
  for (const ahead of [0, 3.8]) {
    const from = {
      x: wagon.x + Math.sin(wagon.yaw) * ahead,
      z: wagon.z + Math.cos(wagon.yaw) * ahead,
    };
    const to = { ...from };
    keepOut([], to, 1.2);
    wagon.x += to.x - from.x;
    wagon.z += to.z - from.z;
  }
}

export function radiusOf(thing: Pioneer | Bandit | Animal): number {
  // The heads of animals may touch, or they could not bite.
  return thing.kind === 'animal' ? SPECIES[thing.species].radius * 0.8 : PLAYER.radius;
}

const gapTo = (box: Box, place: Place) => {
  const { aside, along } = toLocal(box, place);
  return Math.max(Math.abs(aside) - box.side, Math.abs(along) - box.long);
};

/** The part of the straight way that leads through a box that is `more` larger on all sides. */
function through(box: Box, from: Place, to: Place, more = 0): [number, number] | undefined {
  const [a, b] = [toLocal(box, from), toLocal(box, to)];
  let [enter, exit] = [0, 1];
  for (const [start, end, half] of [
    [a.aside, b.aside, box.side + more],
    [a.along, b.along, box.long + more],
  ] as const) {
    const way = end - start;
    if (Math.abs(way) < 1e-9) {
      if (Math.abs(start) >= half) return undefined;
      continue;
    }
    const [one, other] = [(-half - start) / way, (half - start) / way];
    enter = Math.max(enter, Math.min(one, other));
    exit = Math.min(exit, Math.max(one, other));
  }
  return enter < exit ? [enter, exit] : undefined;
}

const crosses = (box: Box, from: Place, to: Place, more: number) =>
  through(box, from, to, more) !== undefined;

const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where to go first to get around a box: the goal itself, or a corner on the shorter way. */
function around(box: Box, from: Place, to: Place, margin: number): Place {
  const room = Math.min(gapTo(box, from), gapTo(box, to));
  if (room <= 0) return to;
  const more = Math.max(0, Math.min(margin * 0.5, room - 0.02));
  const blocked = (a: Place, b: Place) => crosses(box, a, b, more);
  if (!blocked(from, to)) return to;
  const [side, long] = [box.side + margin, box.long + margin];
  const corners = [
    { aside: side, along: long },
    { aside: side, along: -long },
    { aside: -side, along: -long },
    { aside: -side, along: long },
  ].map((corner) => toWorld(box, corner));
  let best = to;
  let least = Infinity;
  corners.forEach((corner, i) => {
    if (apart(from, corner) < margin * 0.5 || blocked(from, corner)) return;
    const rest = !blocked(corner, to)
      ? apart(corner, to)
      : Math.min(
          ...[corners[(i + 1) % 4], corners[(i + 3) % 4]].map((next) =>
            next ? apart(corner, next) + apart(next, to) : Infinity,
          ),
        );
    const cost = apart(from, corner) + rest;
    if (cost >= least) return;
    least = cost;
    best = corner;
  });
  return best;
}

const isInside = ({ place }: Fort, at: Place) => isNear(place, at, FORT.half);

/** Around a fort, or through its gate for those who have to get in or out. */
function pass(fort: Fort, from: Place, to: Place, margin: number): Place {
  const { place, outer, parts } = fort;
  const house = parts[HOUSE] ?? outer;
  const [isIn, goesIn] = [isInside(fort, from), isInside(fort, to)];
  if (!isIn && !goesIn) return around(outer, from, to, margin);
  if (isIn && goesIn) return around(house, from, to, 0.8);
  const yard = { x: place.x, z: place.z + FORT.half - 1.5 };
  const front = { x: place.x, z: place.z + outer.long + margin };
  const atGate = Math.abs(from.x - place.x) < FORT.gate - 0.6 && from.z > yard.z - 0.5;
  if (isIn) return atGate ? front : around(house, from, yard, 0.8);
  return atGate && from.z < front.z + 0.6 ? yard : around(outer, from, front, margin);
}

/** The next place to walk to on the way to `to`, without running into anything. */
export function wayTo(wagons: Iterable<Wagon>, from: Place, to: Place, radius: number): Place {
  if (!COLLISIONS.on) return to;
  let next = wayPastForts(from, to, radius + 1.3);
  for (const wagon of wagons) next = around(boxOf(wagon), from, next, radius + 0.45);
  return next;
}

export function wayPastForts(from: Place, to: Place, margin: number): Place {
  if (!COLLISIONS.on) return to;
  let next = to;
  for (const fort of forts) {
    if (isNear(fort.place, from, 80)) next = pass(fort, from, next, margin);
  }
  return next;
}

/** The closest place that is at least this far from any fort. From the yard: in front of the gate. */
export function clearOfForts(at: Place, margin: number): Place {
  const { x, z } = at;
  if (!COLLISIONS.on) return { x, z };
  for (const fort of forts) {
    const { outer, place } = fort;
    if (gapTo(outer, at) >= margin) continue;
    if (isInside(fort, at)) return { x: place.x, z: place.z + outer.long + margin };
    const out = { x, z };
    const [dx, dz] = [x - place.x, z - place.z];
    const edge = outer.side + margin;
    if (Math.abs(dx) > Math.abs(dz)) out.x = place.x + Math.sign(dx) * edge;
    else out.z = place.z + Math.sign(dz) * edge;
    return out;
  }
  return { x, z };
}

/** Next to a wagon, on the side where somebody is. */
export function besideWagon(wagon: Wagon, from: Place): Place {
  const box = boxOf(wagon);
  const { aside, along } = toLocal(box, from);
  return toWorld(box, {
    aside: (aside < 0 ? -1 : 1) * (WAGON.side + PLAYER.radius + 0.4),
    along: clamp(along + WAGON.ahead, 1.2) - WAGON.ahead,
  });
}

interface Point extends Place {
  y: number;
}

/** How far a bullet gets, in metres, before a wagon, an ox or a wall stops it. At most `reach`. */
export function bulletReach(
  land: Land,
  wagons: Iterable<Wagon>,
  from: Point,
  ray: Point,
  reach: number,
): number {
  if (!COLLISIONS.on) return reach;
  const to = { x: from.x + ray.x * reach, z: from.z + ray.z * reach };
  let least = 1;
  const test = (box: Box, top: number) => {
    let [enter, exit] = through(box, from, to) ?? [1, 0];
    // Only as long as it is lower than the top.
    const [above, climb] = [from.y - top, ray.y * reach];
    if (climb > 0) exit = Math.min(exit, -above / climb);
    else if (climb < 0) enter = Math.max(enter, -above / climb);
    else if (above > 0) return;
    if (enter < exit) least = Math.min(least, enter);
  };
  for (const wagon of wagons) {
    if (!isNear(wagon, from, reach + 5)) continue;
    const { x, z, yaw } = wagon;
    const ground = groundHeight(land, x, z);
    for (const { ahead, height, ...size } of WAGON_PARTS) {
      const place = { x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead };
      test({ ...place, yaw, ...size }, ground + height);
    }
  }
  for (const { place, parts } of forts) {
    if (!isNear(place, from, reach + 15)) continue;
    const ground = groundHeight(land, place.x, place.z);
    parts.forEach((part, i) => void test(part, ground + heightOf(i)));
  }
  return least * reach;
}

/** Of a part of a fort. */
const heightOf = (part: number) => (part < HOUSE - 2 ? 2.9 : part < HOUSE ? 6.8 : 2.8);

/** Whether something is inside a wall, or a house, that is this high above the ground. */
export function isWalled({ x, z }: Place, above: number, radius = 0): boolean {
  if (!COLLISIONS.on) return false;
  return forts.some(({ place, parts }) => {
    if (!isNear(place, { x, z }, 12)) return false;
    return parts.some((part, i) => {
      return above < heightOf(i) && gapTo(part, { x, z }) < radius;
    });
  });
}
