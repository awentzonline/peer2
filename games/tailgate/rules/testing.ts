import { advance, decode, encode } from '@peer/net';
import { expect } from 'vitest';
import type {
  Alien,
  Bolt,
  Crowd,
  Entity,
  Hideout,
  Input,
  Person,
  Stage,
  Truck,
  World,
} from './entities.ts';
import { entity, input } from './entities.ts';
import { game } from './game.ts';
import { STAGE } from './index.ts';
import { atOffset, groundHeight, heightAt } from './land.ts';
import { createPerson } from './people.ts';
import { createTruck, laneOf, toWorld } from './truck.ts';
import { PLACES, SPECIES, WHEEL } from './tuning.ts';

/* What the tests of these rules share. */

export const none = game.neutralInput;
/** The truck of a scene. Its people have the ids after `CREW`, starting with who drives. */
export const RIDE = 4001;
export const CREW_ID = 4100;

/**
 * One player and whoever the test adds, in the middle of a fight that sends nobody else: with a truck
 * and four in it, or on foot when `truck` is a number of people.
 */
export class Scene {
  world: World;
  tick = 0;

  constructor(
    truck: (Partial<Truck> & { score?: number; slot?: number }) | number = {},
    ...others: Entity[]
  ) {
    const joined = new Map(game.join(new Map(), 1));
    for (const [id, { kind }] of joined) if (kind === 'person') joined.delete(id);
    const own = joined.get(1) as Crowd;
    const onFoot = typeof truck === 'number';
    const { score = 0, slot = 0, ...parts } = onFoot ? {} : truck;
    const x = parts.x ?? own.x;
    if (!onFoot) {
      const fresh = createTruck({ slot, paint: 0, x });
      const y = groundHeight(x) + WHEEL.radius - WHEEL.low;
      joined.set(RIDE, { ...fresh, y, owner: 1, ...parts });
      Object.assign(own, { truck: RIDE, slot, score });
    }
    const place = { x, z: atOffset(x, laneOf(own)) };
    joined.set(1, { ...own, ...place });
    const guns = ['rifle', 'shotgun', 'revolver', 'ak'] as const;
    for (let i = 0; i < (onFoot ? truck : 4); i++) {
      const person = createPerson({ look: i % 9, weapon: guns[i % 4] ?? 'rifle' }, 1, place);
      const seat = onFoot ? {} : { truck: RIDE, seat: i };
      joined.set(CREW_ID + i, { ...person, ...seat });
    }
    // An empty one, or the game would think that it has not begun yet.
    joined.set(4000, { kind: 'hideout', x: 880, y: 0, people: 0, called: 0, found: true });
    const stage = joined.get(STAGE) as Stage;
    joined.set(STAGE, { ...stage, phase: 'fight', toSpawn: 0, nextId: 70_000 });
    others.forEach((other, i) => {
      joined.set(4002 + i, other);
    });
    this.world = joined;
  }

  run(ticks: number, wish: Partial<Input> = {}): this {
    for (let i = 0; i < ticks; i++) {
      // Somebody is always about to come, but never does, or the fight would be over.
      if (this.stage.phase === 'fight') put(this, STAGE, { ...this.stage, toSpawn: 1, ticks: 1 });
      this.world = advance(game, this.world, new Map([[1, { ...none, ...wish }]]), ++this.tick);
    }
    return this;
  }

  /** Until something is true, or for so long that it will not be. */
  until(done: () => boolean, most: number, wish: Partial<Input> = {}): this {
    for (let i = 0; i < most && !done(); i++) this.run(1, wish);
    expect(done()).toBe(true);
    return this;
  }

  get truck() {
    return this.world.get(RIDE) as Truck;
  }
  get crowd() {
    return this.world.get(1) as Crowd;
  }
  get stage() {
    return this.world.get(STAGE) as Stage;
  }
  get people() {
    return this.all('person').filter(({ owner }) => owner === 1);
  }
  person = (index: number) => this.world.get(CREW_ID + index) as Person | undefined;
  alien = (id = 4002) => this.world.get(id) as Alien | undefined;
  all = <K extends Entity['kind']>(kind: K) =>
    [...this.world.values()].filter((e): e is Extract<Entity, { kind: K }> => e.kind === kind);
}

export const put = (scene: Scene, id: number, thing: Entity) => {
  scene.world = new Map(scene.world).set(id, thing);
};

export function alien(own: Partial<Alien> = {}): Alien {
  const species = own.species ?? 'grey';
  const x = own.x ?? 100;
  return {
    ...{ kind: 'alien', species, x, y: groundHeight(x), z: 0, vx: 0, vy: 0, vz: 0, right: false },
    ...{ action: 'free', ticks: 0, health: SPECIES[species].health, cooldown: 255 },
    ...{ part: 'none', cause: 'none', meal: 0, ...own },
  };
}

export const bodyAt = (x: number): Entity => ({
  ...{ kind: 'body', look: 1, x, y: groundHeight(x), z: 0, vx: 0, vy: 0, vz: 0, cause: 'bolt' },
  ...{ part: 'chest', sick: false, ticks: 40, eaten: 0 },
});

export const hideoutAt = (x: number, people: number): Hideout => ({
  ...{ kind: 'hideout', x, y: heightAt(x, 0), people, called: 0, found: true },
});

/** Straight down on somebody in the truck. */
export function boltAt({ truck }: Scene, seat: number, venomous: boolean): Bolt {
  const { x, y } = PLACES[seat] ?? PLACES[1];
  const at = toWorld(truck, x, y + 1.75);
  return { kind: 'bolt', ...at, vx: 0, vy: -13, vz: 0, venomous, age: 0 };
}

/** A whole fight for two that begins at x. Everything has to fit its codec, in any order. */
export function fight(x: number): void {
  let world: World = game.join(game.join(new Map(), 1), 2);
  world = new Map(
    [...world].map(
      ([id, each]) =>
        ['x' in each ? { ...each, x, z: atOffset(x, 0) } : each].map((moved): [number, Entity] => [
          id,
          moved,
        ])[0] as [number, Entity],
    ),
  );
  let shuffled: World = world;
  const kinds = new Set<string>();
  for (let tick = 1; tick < 2400; tick++) {
    const wish = (id: number): Input => ({
      ...{ drive: Math.sin(tick / 70 + id) > 0 ? 1 : -1, fire: tick % 200 < 150 },
      ...{ steer: Math.sin(tick / 23 + id), aimZ: 9 * Math.sin(tick / 41) },
      ...{ aimX: 18 * Math.sin(tick / 50 + id), aimY: 3 + 4 * Math.sin(tick / 31) },
      board: tick % 90 === 0,
    });
    const inputs = new Map([1, 2].map((id) => [id, decode(input, encode(input, wish(id)))]));
    world = advance(game, world, inputs, tick);
    shuffled = advance(game, new Map([...shuffled].reverse()), inputs, tick);
    for (const each of world.values()) {
      const sent = decode(entity, encode(entity, each));
      expect(sent.kind).toBe(each.kind);
      kinds.add(each.kind);
      // Nothing may be outside of what its codec can carry.
      if ('x' in each && 'x' in sent) expect(Math.abs(sent.x - each.x)).toBeLessThan(0.02);
      if ('y' in each && 'y' in sent) expect(Math.abs(sent.y - each.y)).toBeLessThan(0.02);
      if ('z' in each && 'z' in sent) expect(Math.abs(sent.z - each.z)).toBeLessThan(0.04);
    }
  }
  const sorted = (from: World) => [...from].sort(([a], [b]) => a - b);
  expect(sorted(shuffled)).toEqual(sorted(world));
  for (const kind of ['crowd', 'truck', 'alien', 'hideout']) expect(kinds).toContain(kind);
}
