import { type EntityId, FIRST_WORLD_ENTITY, hash } from '@peer/net';
import type {
  Animal,
  Bandit,
  Crate,
  Entity,
  Journey,
  Pioneer,
  Place,
  Player,
  Wagon,
  World,
} from './entities.ts';
import { type Land, landOf } from './land.ts';
import { radiusOf, wayTo } from './solid.ts';
import { DAY_TICKS, HALF_WIDTH, LENGTH, NIGHT, TICK_RATE, TRAIN } from './tuning.ts';

export const JOURNEY: EntityId = FIRST_WORLD_ENTITY;

/** A copy of the world that one tick may change freely. All lists are in the order of the ids. */
export class Draft {
  readonly tick: number;
  readonly journey: Journey;
  readonly players = new Map<EntityId, Player>();
  readonly pioneers = new Map<EntityId, Pioneer>();
  readonly wagons = new Map<EntityId, Wagon>();
  readonly animals = new Map<EntityId, Animal>();
  readonly bandits = new Map<EntityId, Bandit>();
  readonly crates = new Map<EntityId, Crate>();

  constructor(world: World, tick: number) {
    this.tick = tick;
    const journey = world.get(JOURNEY);
    this.journey = journey?.kind === 'journey' ? { ...journey } : newJourney(JOURNEY + 1);
    // Hosts and clients store entities in different orders.
    for (const id of [...world.keys()].sort((a, b) => a - b)) {
      const entity = world.get(id);
      if (entity && entity.kind !== 'journey') this.set(id, { ...entity });
    }
  }

  get land(): Land {
    return landOf(this.journey.seed);
  }

  get isNight(): boolean {
    return isNight(this.journey);
  }

  /** The halt has become a camp, with a fire. */
  get camping(): boolean {
    return isCamp(this.journey);
  }

  /** The wagon in front. */
  get lead(): Wagon | undefined {
    return this.wagons.values().next().value;
  }

  set(id: EntityId, entity: Entity): void {
    if (entity.kind === 'player') this.players.set(id, entity);
    else if (entity.kind === 'pioneer') this.pioneers.set(id, entity);
    else if (entity.kind === 'wagon') this.wagons.set(id, entity);
    else if (entity.kind === 'animal') this.animals.set(id, entity);
    else if (entity.kind === 'bandit') this.bandits.set(id, entity);
    else if (entity.kind === 'crate') this.crates.set(id, entity);
  }

  add(entity: Entity): EntityId {
    const id = this.journey.nextId++;
    this.set(id, entity);
    return id;
  }

  living(): [EntityId, Pioneer][] {
    return [...this.pioneers].filter(([, { action }]) => action !== 'dead');
  }

  /**
   * A number from 0 to 1 that looks random, but is the same for everybody who computes this
   * tick. `salt` tells apart several draws for the same entity.
   */
  random(id: EntityId, salt = 0): number {
    return hash(this.tick, id, salt);
  }

  /** True once per second, at a different moment for each entity. */
  everySecond(id: EntityId): boolean {
    return (this.tick + id) % TICK_RATE === 0;
  }

  finish(): World {
    const { players, pioneers, wagons, animals, bandits, crates } = this;
    const all: [EntityId, Entity][] = [[JOURNEY, this.journey]];
    return new Map(
      all.concat(...[players, pioneers, wagons, animals, bandits, crates].map((m) => [...m])),
    );
  }
}

export const newJourney = (nextId: number): Journey => ({
  ...{ kind: 'journey', phase: 'muster', ticks: 0, seed: 0, clock: 0, day: 1, nextId },
  ...{ food: 0, water: 0, medicine: 0, flags: [], halted: 0, fire: { x: 0, z: 0 } },
  ...{ tasted: 0, visited: 0, quiet: 0 },
});

export const isNight = ({ clock }: Journey): boolean =>
  clock >= DAY_TICKS * NIGHT.from && clock < DAY_TICKS * NIGHT.to;
export const isCamp = ({ halted }: Journey): boolean => halted >= TRAIN.campTicks;
export const hasTasted = ({ tasted }: Journey, pond: number): boolean =>
  ((tasted >> pond) & 1) === 1;

export const distance = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (from: Place, to: Place): number => Math.atan2(to.x - from.x, to.z - from.z);
/** The short way from one angle to another. */
export const turn = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Moves a speed towards the wanted one, ending exactly on it (see the @peer/net README). */
export function approach(value: number, wanted: number, fraction: number): number {
  const gap = wanted - value;
  return Math.abs(gap) < 0.3 ? wanted : value + gap * fraction;
}

export function nearest<T extends Place>(
  from: Place,
  all: Iterable<[EntityId, T]>,
  reach = Infinity,
  accept: (thing: T, id: EntityId) => boolean = () => true,
): [EntityId, T] | undefined {
  let best: [EntityId, T] | undefined;
  let bestDistance = reach;
  for (const [id, thing] of all) {
    const away = distance(from, thing);
    if (away >= bestDistance || !accept(thing, id)) continue;
    best = [id, thing];
    bestDistance = away;
  }
  return best;
}

export function keepInside(place: Place): void {
  place.x = Math.max(-25, Math.min(LENGTH + 30, place.x));
  place.z = Math.max(-HALF_WIDTH, Math.min(HALF_WIDTH, place.z));
}

/** Walks in a direction for one tick, turning towards it. */
export function advanceAlong(thing: Place & { yaw: number }, yaw: number, speed: number): void {
  thing.yaw += turn(thing.yaw, yaw) * 0.3;
  thing.x += (Math.sin(yaw) * speed) / TICK_RATE;
  thing.z += (Math.cos(yaw) * speed) / TICK_RATE;
  keepInside(thing);
}

/** Walks to a place for one tick, around wagons and walls; true once it is there. */
export function walkTo(
  draft: Draft,
  thing: Pioneer | Bandit | Animal,
  goal: Place,
  speed: number,
  close = 0.35,
): boolean {
  const left = distance(thing, goal);
  if (left <= close) return true;
  const next = wayTo(draft.wagons.values(), thing, goal, radiusOf(thing));
  advanceAlong(thing, yawTo(thing, next), Math.min(speed, left * TICK_RATE));
  return false;
}

/** For those who just want to get away: a direction close to `yaw` in which nothing is in the way. */
export function wayAlong(draft: Draft, thing: Pioneer | Bandit | Animal, yaw: number): number {
  const goal = { x: thing.x + Math.sin(yaw) * 8, z: thing.z + Math.cos(yaw) * 8 };
  const next = wayTo(draft.wagons.values(), thing, goal, radiusOf(thing));
  return next === goal ? yaw : yawTo(thing, next);
}
