import {
  type EntityId,
  FIRST_WORLD_ENTITY,
  type Game,
  hash,
  type Quat,
  struct,
  uint,
  type Vec3,
} from '@peer/net';
import { groundHeight } from './arena.ts';
import { add, Body, rotate, vec } from './body.ts';
import { isBurning, isOut, zonesAt } from './damage.ts';
import { driveByComputer } from './driver.ts';
import {
  type Car,
  chatText,
  type Entity,
  entity,
  type Input,
  input,
  type Round,
  type World,
} from './entities.ts';
import { type Crash, collideCars, collideWithArena, drive } from './physics.ts';
import {
  ARENA,
  CARS,
  CRASH,
  ENGINE,
  OVER_TICKS,
  READY_TICKS,
  ROUND_TICKS,
  SUBSTEPS,
  TICK_RATE,
} from './tuning.ts';

export type ChatMessage = { from: number; text: string };
export const ROUND: EntityId = FIRST_WORLD_ENTITY;
/** Players use ids below this, computer drivers above. */
export const isPlayer = (id: EntityId): boolean => id < FIRST_WORLD_ENTITY;

const neutralInput: Input = { steer: 0, throttle: 0, handbrake: false, horn: false };

/** Last car moving wins. Computer drivers take every seat without a player. */
export const game: Game<Input, Entity, string, ChatMessage> = {
  tickRate: TICK_RATE,
  snapshotInterval: 1,
  input,
  neutralInput,
  entity,
  clientMessage: chatText,
  hostMessage: struct({ from: uint(16), text: chatText }),

  join(world, id) {
    const next = new Map(world.has(ROUND) ? world : createWorld());
    // Take over from a computer driver, preferably one with a good car.
    const free = carsOf(next)
      .filter(([other]) => !isPlayer(other))
      .sort(([, a], [, b]) => Number(isOut(a)) - Number(isOut(b)) || b.engine - a.engine)[0];
    if (!free) throw new Error('All cars are taken');
    next.delete(free[0]);
    next.set(id, { ...free[1], controls: neutralInput, points: 0, wrecks: 0, wins: 0 });
    return next;
  },

  leave(world, id) {
    const next = new Map(world);
    const car = next.get(id);
    const round = next.get(ROUND);
    next.delete(id);
    if (car?.kind !== 'car' || round?.kind !== 'round') return next;
    next.set(round.nextId, { ...car, points: 0, wrecks: 0, wins: 0 });
    next.set(ROUND, { ...round, nextId: round.nextId + 1 });
    return next;
  },

  step(world, inputs, tick) {
    const before = world.get(ROUND);
    if (before?.kind !== 'round') return world;
    const round = { ...before, ticks: Math.min(8191, before.ticks + 1) };
    if (round.phase === 'over' && round.ticks > OVER_TICKS) return nextRound(world, round);

    // Always in the same order: who bumps whom first matters, and the host and its clients do not
    // keep their entities in the same order.
    const cars = carsOf(world).sort(([, a], [, b]) => a.slot - b.slot);
    const bodies = new Map<EntityId, Body>();
    for (const [id, car] of cars) {
      bodies.set(id, new Body({ ...car, ...decide(id, car, cars, round, inputs, tick) }));
    }
    const all = [...bodies.values()];
    for (let i = 0; i < SUBSTEPS; i++) simulate(all, tick);
    const players = cars.filter(([id]) => isPlayer(id));
    const hurry = players.length > 0 && players.every(([, car]) => isOut(car));
    const late = hurry || round.ticks > ENGINE.overheatAfter;
    const overheating = round.phase === 'fight' && late;
    const interval = hurry ? ENGINE.hurryInterval : ENGINE.overheatInterval;
    for (const body of all) wearDown(body, tick, overheating && tick % interval === 0);
    creditWrecks(cars, all);

    const next = new Map<EntityId, Entity>([[ROUND, round]]);
    for (const [id, body] of bodies) next.set(id, body.save());
    updateRound(round, next);
    return next;
  },

  interpolate(from, to, t) {
    const nearest = t < 0.5 ? from : to;
    if (from.kind !== 'car' || to.kind !== 'car' || nearest.kind !== 'car') return nearest;
    if (Math.hypot(to.x - from.x, to.z - from.z) > 6) return nearest; // a new round
    const mix = (a: number, b: number) => a + (b - a) * t;
    return {
      ...nearest,
      ...{ x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z) },
      ...{ vx: mix(from.vx, to.vx), vy: mix(from.vy, to.vy), vz: mix(from.vz, to.vz) },
      rotation: mixRotation(from.rotation, to.rotation, t),
    };
  },

  /**
   * Everything. If the others were shown a moment in the past, as is usual, you would crash into
   * cars that seem to be somewhere else.
   */
  isPredicted: () => true,
};

export const carsOf = (world: World): [EntityId, Car][] =>
  [...world].filter((entry): entry is [EntityId, Car] => entry[1].kind === 'car');

function mixRotation(a: Quat, b: Quat, t: number): Quat {
  // q and -q are the same rotation: take the short way.
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const mix = (from: number, to: number) => from + (to * sign - from) * t;
  const [x, y, z, w] = [mix(a.x, b.x), mix(a.y, b.y), mix(a.z, b.z), mix(a.w, b.w)];
  const length = Math.hypot(x, y, z, w) || 1;
  return { x: x / length, y: y / length, z: z / length, w: w / length };
}

// ---- One tick ----

function decide(
  id: EntityId,
  car: Car,
  cars: readonly [EntityId, Car][],
  round: Round,
  inputs: ReadonlyMap<number, Input>,
  tick: number,
): Pick<Car, 'controls' | 'stuck'> {
  // Another player's input is unknown while predicting: assume that nothing changes.
  const wanted = inputs.get(id) ?? car.controls;
  if (round.phase === 'ready') {
    return { controls: { ...wanted, throttle: 0, handbrake: true }, stuck: 0 };
  }
  if (isPlayer(id)) return { controls: wanted, stuck: 0 };
  if (isOut(car) || round.phase === 'over') return { controls: neutralInput, stuck: 0 };
  return driveByComputer(id, car, cars, tick);
}

function simulate(bodies: readonly Body[], tick: number): void {
  const dt = 1 / TICK_RATE / SUBSTEPS;
  for (const body of bodies) drive(body, tick, dt);
  bodies.forEach((a, i) => {
    for (const b of bodies.slice(i + 1)) {
      const crash = collideCars(a, b);
      if (crash && crash.speed > CRASH.harmless) applyCrash(a, b, crash);
    }
  });
  for (const body of bodies) {
    const wall = collideWithArena(body);
    if (wall && wall.speed > 6) hurt(body.car, (wall.speed - 6) * CRASH.wallDamage, wall.at);
    body.move(dt);
  }
}

function applyCrash(a: Body, b: Body, { speed, atA, atB, blameA }: Crash): void {
  const damage = (speed - CRASH.harmless) * CRASH.damage;
  const share = (blame: number) => damage * (CRASH.shared + (1 - CRASH.shared) * blame);
  for (const [body, other, at, otherBlame] of [
    [a, b, atA, 1 - blameA],
    [b, a, atB, blameA],
  ] as const) {
    const suffered = Math.min(share(otherBlame), CRASH.mostDamage - body.suffered);
    body.suffered += suffered;
    if (otherBlame > 0.25 && !isOut(body.car)) {
      body.car.hitBy = other.car.slot + 1;
      other.car.points += Math.round(suffered);
    }
    hurt(body.car, suffered, at);
    if (speed > 7) body.velocity = add(body.velocity, vec(0, 1, 0), (speed - 7) * CRASH.hop);
  }
}

/** Dents the car where it was hit. The car must be a copy that may change. */
export function hurt(car: Car, damage: number, at: Vec3): void {
  const dents = { ...car.dents };
  for (const [zone, share] of zonesAt(at.x, at.z)) {
    dents[zone] = Math.min(100, Math.round(dents[zone] + damage * share));
  }
  car.dents = dents;
  const front = at.z > 0.75;
  const reaches = front ? CRASH.engineFront : CRASH.engineElsewhere;
  car.engine = Math.max(0, Math.round(car.engine - damage * reaches));
  if (front && damage > 12) {
    // The wheel on the side that was hit gets pushed inwards.
    const direction = at.x > 0 ? -1 : 1;
    car.bend = Math.max(-7, Math.min(7, car.bend + direction * Math.round(damage / 14)));
  }
}

function creditWrecks(before: readonly [EntityId, Car][], bodies: readonly Body[]): void {
  bodies.forEach(({ car }, i) => {
    const old = before[i]?.[1];
    if (!old || isOut(old) || !isOut(car)) return;
    const winner = bodies.find((other) => other.car.slot + 1 === car.hitBy)?.car;
    if (!winner) return;
    winner.points += 50;
    winner.wrecks = Math.min(15, winner.wrecks + 1);
  });
}

function wearDown(body: Body, tick: number, overheats: boolean): void {
  const { car } = body;
  if (isBurning(car) && tick % ENGINE.burnInterval === 0) car.engine--;
  if (overheats) car.engine = Math.max(0, car.engine - 1);
  // Nobody enjoys lying on the roof: after a moment, the crew rolls it back.
  const upright = rotate(body.rotation, vec(0, 1, 0)).y;
  car.rolled = upright < 0.35 && Math.abs(body.velocity.y) < 2 ? Math.min(127, car.rolled + 1) : 0;
  if (car.rolled < 1.5 * TICK_RATE) return;
  const { x, z } = rotate(body.rotation, vec(0, 0, 1));
  const heading = Math.atan2(x, z);
  body.rotation = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
  body.position = vec(
    body.position.x,
    groundHeight(body.position.x, body.position.z) + 1.4,
    body.position.z,
  );
  body.spin = vec(0, 0, 0);
  car.rolled = 0;
}

// ---- Rounds ----

function updateRound(round: Round, world: Map<EntityId, Entity>): void {
  if (round.phase === 'ready' && round.ticks >= READY_TICKS) {
    round.phase = 'fight';
    round.ticks = 0;
  }
  if (round.phase !== 'fight') return;
  const running = carsOf(world).filter(([, car]) => !isOut(car));
  if (running.length > 1 && round.ticks < ROUND_TICKS) return;
  // Usually one is left. If the time is up, or the last two killed each other, points decide.
  const rivals = running.length > 0 ? running : carsOf(world);
  const best = [...rivals].sort(([, a], [, b]) => b.points - a.points)[0];
  if (!best) return;
  const [id, winner] = best;
  world.set(id, { ...winner, wins: winner.wins + 1 });
  Object.assign(round, { phase: 'over', ticks: 0, winner: winner.slot });
}

function nextRound(world: World, { nextId, number }: Round): World {
  const next = new Map<EntityId, Entity>();
  next.set(ROUND, { ...newRound(), nextId, number: number + 1 });
  for (const [id, { slot, wins }] of carsOf(world)) next.set(id, { ...createCar(slot), wins });
  return next;
}

const newRound = (): Round => ({
  ...{ kind: 'round', phase: 'ready', ticks: 0, number: 1, winner: 0, nextId: ROUND + 1 + CARS },
});

function createWorld(): World {
  const world = new Map<EntityId, Entity>([[ROUND, newRound()]]);
  for (let slot = 0; slot < CARS; slot++) world.set(ROUND + 1 + slot, createCar(slot));
  return world;
}

/** A new car at the edge of the arena, facing the middle. */
export function createCar(slot: number): Car {
  const angle = (slot / CARS) * 2 * Math.PI + 0.2;
  const x = Math.sin(angle) * ARENA.startRadius;
  const z = Math.cos(angle) * ARENA.startRadius;
  const heading = angle + Math.PI + (hash(slot, 1, 1) - 0.5) * 0.3;
  return {
    ...{ kind: 'car', slot, x, y: groundHeight(x, z) + 0.75, z },
    rotation: { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) },
    ...{ vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, spinZ: 0 },
    dents: { frontLeft: 0, frontRight: 0, left: 0, right: 0, rearLeft: 0, rearRight: 0 },
    ...{ engine: 100, bend: 0, controls: neutralInput, rolled: 0, stuck: 0 },
    ...{ hitBy: 0, points: 0, wrecks: 0, wins: 0 },
  };
}
