import { advance, decode, encode } from '@peer/net';
import { expect } from 'vitest';
import type { Alien, Bolt, Entity, Input, Stage, Truck, World } from './entities.ts';
import { entity, input } from './entities.ts';
import { game } from './game.ts';
import { STAGE } from './index.ts';
import { groundHeight } from './land.ts';
import { createTruck } from './stage.ts';
import { toWorld } from './truck.ts';
import { PLACES, SPECIES, TRUCK, WHEEL } from './tuning.ts';

export const none = game.neutralInput;

/* What the tests of these rules share. */

/** One truck and whoever the test adds, in the middle of a fight that sends nobody else. */
export class Scene {
  world: World;
  tick = 0;

  constructor(truck: Partial<Truck> = {}, ...others: Entity[]) {
    const joined = new Map(game.join(new Map(), 1));
    const own = joined.get(1) as Truck;
    const x = truck.x ?? own.x;
    const y = groundHeight(x) + WHEEL.radius - WHEEL.low;
    joined.set(1, { ...own, y, immune: 0, ...truck });
    joined.set(STAGE, {
      ...(joined.get(STAGE) as Stage),
      phase: 'fight',
      toSpawn: 0,
      nextId: 5000,
    });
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
    return this.world.get(1) as Truck;
  }
  get stage() {
    return this.world.get(STAGE) as Stage;
  }
  alien = (id = 4002) => this.world.get(id) as Alien | undefined;
  all = <K extends Entity['kind']>(kind: K) =>
    [...this.world.values()].filter((e): e is Extract<Entity, { kind: K }> => e.kind === kind);
}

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

/** Straight down on one of the crew. */
export function boltAt({ truck }: Scene, index: number, venomous: boolean): Bolt {
  const at = toWorld(truck, PLACES[index]?.x ?? 0, TRUCK.bedFloor + 1.8);
  return { kind: 'bolt', ...at, vx: 0, vy: -13, vz: 0, venomous, age: 0 };
}
export const put = (scene: Scene, id: number, thing: Entity) => {
  scene.world = new Map(scene.world).set(id, thing);
};

/** A whole fight for two that begins at x. Everything has to fit its codec, in any order. */
export function fight(x: number): void {
  let world: World = game.join(game.join(new Map(), 1), 2);
  world = new Map(
    [...world].map(([id, each]) => [
      id,
      each.kind === 'truck' ? createTruck(each.slot, x, Math.random) : each,
    ]),
  );
  let shuffled: World = world;
  for (let tick = 1; tick < 2400; tick++) {
    const wish = (id: number): Input => ({
      ...{ drive: Math.sin(tick / 70 + id) > 0 ? 1 : -1, fire: tick % 200 < 150 },
      ...{ steer: Math.sin(tick / 23 + id), aimZ: 9 * Math.sin(tick / 41) },
      ...{ aimX: 18 * Math.sin(tick / 50 + id), aimY: 3 + 4 * Math.sin(tick / 31) },
    });
    const inputs = new Map([1, 2].map((id) => [id, decode(input, encode(input, wish(id)))]));
    world = advance(game, world, inputs, tick);
    shuffled = advance(game, new Map([...shuffled].reverse()), inputs, tick);
    for (const each of world.values()) {
      const sent = decode(entity, encode(entity, each));
      expect(sent.kind).toBe(each.kind);
      // Nothing may be outside of what its codec can carry.
      if ('x' in each && 'x' in sent) expect(Math.abs(sent.x - each.x)).toBeLessThan(0.02);
      if ('y' in each && 'y' in sent) expect(Math.abs(sent.y - each.y)).toBeLessThan(0.02);
      if ('z' in each && 'z' in sent) expect(Math.abs(sent.z - each.z)).toBeLessThan(0.04);
    }
  }
  const sorted = (from: World) => [...from].sort(([a], [b]) => a - b);
  expect(sorted(shuffled)).toEqual(sorted(world));
}
