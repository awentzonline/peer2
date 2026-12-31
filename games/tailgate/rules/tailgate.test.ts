import { advance, decode, encode } from '@peer/net';
import { describe, expect, test } from 'vitest';
import { hire, overTheTop } from './crew.ts';
import type {
  Alien,
  Bolt,
  Entity,
  Input,
  Member,
  Stage,
  Truck,
  Weapon,
  World,
} from './entities.ts';
import { entity, input } from './entities.ts';
import { game } from './game.ts';
import { STAGE } from './index.ts';
import { atOffset, chaseAt, groundHeight, heightAt, offsetOf, RAMPS, roadYaw } from './land.ts';
import { reachOf, wayOf } from './shots.ts';
import { createTruck } from './stage.ts';
import { isOver, laneOf, toTruck, toWorld } from './truck.ts';
import {
  CHASE,
  CLIFF,
  FALL,
  GREY,
  LEVEL,
  PLACES,
  SPECIES,
  TRUCK,
  VENOM,
  WAVE,
  WEAPONS,
  WHEEL,
} from './tuning.ts';

const none = game.neutralInput;

/** One truck and whoever the test adds, in the middle of a fight that sends nobody else. */
class Scene {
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

function alien(own: Partial<Alien> = {}): Alien {
  const species = own.species ?? 'grey';
  const x = own.x ?? 100;
  return {
    ...{ kind: 'alien', species, x, y: groundHeight(x), z: 0, vx: 0, vy: 0, vz: 0, right: false },
    ...{ action: 'free', ticks: 0, health: SPECIES[species].health, cooldown: 255 },
    ...{ part: 'none', cause: 'none', meal: 0, ...own },
  };
}

const bodyAt = (x: number): Entity => ({
  ...{ kind: 'body', look: 1, x, y: groundHeight(x), z: 0, vx: 0, vy: 0, vz: 0, cause: 'bolt' },
  ...{ part: 'chest', sick: false, ticks: 40, eaten: 0 },
});

/** Straight down on one of the crew. */
function boltAt({ truck }: Scene, index: number, venomous: boolean): Bolt {
  const at = toWorld(truck, PLACES[index]?.x ?? 0, TRUCK.bedFloor + 1.8);
  return { kind: 'bolt', ...at, vx: 0, vy: -13, vz: 0, venomous, age: 0 };
}
const put = (scene: Scene, id: number, thing: Entity) => {
  scene.world = new Map(scene.world).set(id, thing);
};

describe('driving', () => {
  test('stands still, drives forward, brakes and reverses', () => {
    const scene = new Scene({ x: 90 }).run(60);
    expect(Math.abs(scene.truck.vx)).toBeLessThan(0.3);
    scene.run(60, { drive: 1 });
    expect(scene.truck.vx).toBeGreaterThan(11);
    scene.run(110, { drive: -1 });
    expect(scene.truck.vx).toBeLessThan(-6);
  });

  test('jumps off a ramp and lands on its wheels', () => {
    const scene = new Scene({ x: RAMPS[0] - 45 });
    let highest = 0;
    let steepest = 0;
    for (let i = 0; i < 180; i++) {
      const { x, y, angle } = scene.run(1, { drive: 1 }).truck;
      highest = Math.max(highest, y - groundHeight(x));
      steepest = Math.max(steepest, Math.abs(angle));
    }
    expect(highest).toBeGreaterThan(2);
    expect(steepest).toBeLessThan(1.1);
    expect(Math.abs(scene.run(60).truck.angle)).toBeLessThan(0.4);
  });

  test('both ends of the road are closed', () => {
    expect(new Scene({ x: 860 }).run(200, { drive: 1 }).truck.x).toBeLessThanOrEqual(LEVEL.max);
    expect(new Scene({ x: 30 }).run(200, { drive: -1 }).truck.x).toBeGreaterThanOrEqual(LEVEL.min);
  });
});

describe('the crew', () => {
  test('brings all kinds of guns, but never two of a kind', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const crew: Member[] = [];
      for (let place = 0; place < 3; place++)
        crew.push(hire(crew, place, ((i * 7 + place) % 97) / 97));
      expect(new Set(crew.map(({ weapon }) => weapon)).size).toBe(3);
      for (const { weapon } of crew) seen.add(weapon);
    }
    expect([...seen].sort()).toEqual(Object.keys(WEAPONS).sort());
  });

  test.each(Object.keys(WEAPONS) as Weapon[])('kills a grey with only a %s', (weapon) => {
    const scene = new Scene({ x: 90 }, alien({ x: 99, health: 60 }));
    const crew = scene.truck.crew.map((member) => ({ ...member, weapon }));
    put(scene, 1, { ...scene.truck, crew });
    const aimAt = () => ({
      aimX: (scene.alien()?.x ?? 0) - scene.truck.x,
      aimY: (scene.alien()?.y ?? 0) + 0.8 - scene.truck.y,
    });
    let ticks = 0;
    while (scene.alien()?.action !== 'dead' && ticks++ < 300)
      scene.run(1, { fire: true, ...aimAt() });
    expect(scene.alien()?.action).toBe('dead');
  });

  test('turns over the top, and never aims through the truck', () => {
    for (let i = -20; i <= 20; i++) {
      const aim = overTheTop((i * Math.PI) / 20);
      expect(aim).toBeGreaterThan(-0.8);
      expect(aim).toBeLessThan(Math.PI + 0.8);
    }
    expect(overTheTop(-3)).toBeGreaterThan(3);
  });

  test('kills a grey that the driver points at', () => {
    const scene = new Scene({ x: 90 }, alien({ x: 104 }));
    scene.until(() => scene.alien()?.action === 'dead', 200, { aimX: 14, aimY: 0, fire: true });
    expect(scene.alien()?.part).not.toBe('none');
    expect(scene.truck.score).toBe(1);
  });

  test('holds its fire until told', () => {
    const scene = new Scene({ x: 90 }, alien({ x: 104 })).run(90, { aimX: 14, aimY: 0 });
    expect(scene.alien()?.health).toBe(SPECIES.grey.health);
  });

  test('brings a saucer down, which burns up on the ground', () => {
    const saucer = alien({ species: 'saucer', x: 100, y: groundHeight(100) + 8 });
    const scene = new Scene({ x: 90 }, saucer);
    for (let i = 0; i < 600 && scene.alien(); i++) {
      const target = scene.alien() as Alien;
      const { x, y } = scene.truck;
      scene.run(1, { aimX: target.x - x, aimY: target.y - y, fire: true });
    }
    expect(scene.alien()).toBeUndefined();
    expect(scene.truck.score).toBe(3);
  });

  test('gets sick sooner or later, and better again', () => {
    const scene = new Scene();
    const seen = new Set<string>();
    for (let i = 0; i < 9000; i++) {
      for (const { action } of scene.run(1).truck.crew) seen.add(action);
    }
    for (const action of ['cough', 'fine', 'squat', 'vomit']) expect(seen).toContain(action);
  });
});

describe('getting hurt', () => {
  test('bolts bend the truck where they hit', () => {
    const scene = new Scene();
    const at = toWorld(scene.truck, 2, 1.2);
    put(scene, 4002, { ...boltAt(scene, 0, false), ...at });
    scene.run(15);
    expect(scene.truck.health).toBeLessThan(TRUCK.health);
    expect(scene.truck.dents.front).toBeGreaterThan(0);
    expect(scene.truck.dents.rear).toBe(0);
  });

  test('bolts kill somebody, who leaves a body and is replaced', () => {
    const scene = new Scene();
    for (let i = 0; i < 3; i++) {
      put(scene, 4002, boltAt(scene, 1, false));
      scene.run(10);
    }
    expect(scene.truck.crew[1]?.action).toBe('dead');
    expect(scene.all('body')).toHaveLength(1);
    expect(scene.all('body')[0]?.cause).toBe('bolt');
    scene.until(() => scene.truck.crew[1]?.action !== 'dead', 500);
  });

  test('venom swells a head until it bursts', () => {
    const scene = new Scene();
    put(scene, 4002, boltAt(scene, 0, true));
    scene.run(10);
    expect(scene.truck.crew[0]?.venom).toBeGreaterThanOrEqual(VENOM.dose);
    scene.until(() => scene.truck.crew[0]?.action === 'dead', 400);
    expect(scene.all('body')[0]).toMatchObject({ cause: 'venom', part: 'head' });
  });

  test('a wreck throws everybody off, and then it all starts again', () => {
    const scene = new Scene({ health: 1 });
    const at = toWorld(scene.truck, 2, 1.2);
    put(scene, 4002, { ...boltAt(scene, 0, false), ...at });
    scene.run(15);
    expect(scene.truck.wrecked).toBeGreaterThan(0);
    expect(scene.all('body')).toHaveLength(3);
    expect(scene.stage.phase).toBe('lost');
    scene.run(WAVE.lost + 5);
    expect(scene.stage).toMatchObject({ phase: 'lull', wave: 0 });
    expect(scene.truck).toMatchObject({ wrecked: 0, health: TRUCK.health });
  });
});

describe('aliens', () => {
  test('get run over by whoever is fast enough', () => {
    const scene = new Scene({ x: 90, vx: 12 }, alien({ x: 101 }));
    scene.until(() => scene.alien()?.action === 'dead', 60, { drive: 1 });
    expect(scene.alien()?.cause).toBe('truck');
  });

  test('shoot at the truck', () => {
    const scene = new Scene({ x: 90 }, alien({ x: 101, cooldown: 0 }));
    scene.until(() => scene.all('bolt').length > 0, 200);
  });

  test('eat the dead, all of them', () => {
    // Only those with an even id are hungry, as this one is.
    const scene = new Scene({ x: 90 }, alien({ x: 125, health: 5 }), bodyAt(129));
    scene.until(() => scene.alien()?.action === 'eat', 90);
    scene.until(() => scene.all('body').length === 0, GREY.mealTicks + 5);
    expect(scene.alien()?.health).toBe(SPECIES.grey.health);
  });

  test('do not stay behind for ever', () => {
    const scene = new Scene({ x: 220 }, alien({ x: 160 })).run(2);
    const { x } = scene.truck;
    expect(x - (scene.alien()?.x ?? 0)).toBeGreaterThan(20);
    expect(x - (scene.alien()?.x ?? 0)).toBeLessThan(30);
    // In a chase nobody would see them behind the truck.
    const chase = new Scene({ x: 400 }, alien({ x: 340 })).run(2);
    expect((chase.alien()?.x ?? 0) - chase.truck.x).toBeGreaterThan(40);
  });

  test('come in waves', () => {
    let world: World = game.join(new Map(), 1);
    let tick = 0;
    let most = 0;
    for (; tick < WAVE.first + 300; ) {
      world = advance(game, world, new Map([[1, none]]), ++tick);
      most = Math.max(most, [...world.values()].filter(({ kind }) => kind === 'alien').length);
    }
    expect(most).toBeGreaterThan(3);
  });
});

test('a bullet stops at the ground and at whoever is first', () => {
  const from = { x: 90, y: groundHeight(90) + 1, z: 0 };
  const [ahead, down] = [wayOf(0, 0), wayOf(-Math.PI / 2, 0)];
  const world: World = new Map([
    [7, alien({ x: 100, y: from.y - 1 })],
    [8, alien({ x: 96, y: from.y - 1 })],
  ]);
  expect(reachOf(world, from, ahead, 50)).toMatchObject({ id: 8 });
  expect(reachOf(world, from, down, 50)).toMatchObject({ id: 0 });
  expect(reachOf(world, from, down, 50).distance).toBeCloseTo(1, 0);
});

describe('a chase', () => {
  const at = (x: number) => ({ x, z: atOffset(x, 0), yaw: roadYaw(x) });
  /** Somebody who looks where the road goes, and slows down when it bends. */
  const follow = ({ truck }: Scene, offset = -5): Partial<Input> => {
    const x = truck.x + 9;
    const way = toTruck(truck, x, truck.y, atOffset(x, offset));
    const sharp = Math.abs(Math.atan2(way.z, way.x));
    return { drive: truck.vx > 15 - 12 * sharp ? 0 : 1, steer: Math.atan2(way.z, way.x) * 2.5 };
  };
  const sent = (wish: Partial<Input>) => decode(input, encode(input, { ...none, ...wish }));

  test('can be driven, and ends in the lane it began in', () => {
    for (const slot of [0, 3]) {
      const scene = new Scene({ ...at(CHASE.from), z: laneOf({ slot }), slot });
      let widest = 0;
      for (let i = 0; i < 1800 && scene.truck.x < CHASE.to + 40; i++) {
        scene.run(1, sent(follow(scene)));
        expect(isOver(scene.truck)).toBe(false);
        widest = Math.max(widest, Math.abs(scene.truck.yaw));
      }
      expect(scene.truck.x).toBeGreaterThan(CHASE.to);
      expect(widest).toBeGreaterThan(0.4);
      expect(scene.truck.wrecked).toBe(0);
      expect(scene.truck.z).toBeCloseTo(laneOf({ slot }), 0);
      expect(Math.abs(scene.truck.yaw)).toBeLessThan(0.1);
    }
  });

  test('nobody can steer where it is seen from the side', () => {
    const { truck } = new Scene({ x: 90 }).run(60, { drive: 1, steer: 1, aimZ: 30 });
    expect(truck).toMatchObject({ z: 0, yaw: 0, vz: 0 });
    expect(truck.crew.every(({ turn }) => turn === 0)).toBe(true);
  });

  test('the road is straight wherever the camera is at the side', () => {
    for (let x = LEVEL.min; x <= LEVEL.max; x++) {
      if (chaseAt(x) < 1) expect(Math.abs(atOffset(x, 0))).toBeLessThan(0.01);
    }
    expect(heightAt(520, atOffset(520, CLIFF.edge + 8))).toBeLessThan(groundHeight(520) - 40);
    expect(heightAt(520, atOffset(520, CLIFF.edge - 0.1))).toBeGreaterThan(groundHeight(520) - 1);
  });

  test('a cliff kills, but the fight goes on after a few seconds', () => {
    const scene = new Scene({ ...at(500), score: 7 });
    scene.until(() => isOver(scene.truck), 150, { drive: 1, steer: 1 });
    scene.until(() => scene.truck.wrecked > 0, 120);
    expect(scene.all('body').map(({ cause }) => cause)).toEqual(['fall', 'fall', 'fall']);
    expect(scene.truck.y).toBeLessThan(groundHeight(scene.truck.x) - 35);
    scene.until(() => scene.truck.wrecked === 0, FALL.respawn + 5);
    const { x, z, health, score } = scene.truck;
    expect(scene.stage.phase).toBe('fight');
    expect(offsetOf(x, z)).toBeCloseTo(0, 1);
    expect({ health, score }).toEqual({ health: TRUCK.health, score: 7 });
  });

  test('a wall and a fence only cost some paint', () => {
    for (const x of [360, 500]) {
      const scene = new Scene(at(x)).run(120, { drive: 1, steer: -1 });
      expect(scene.truck.wrecked).toBe(0);
      expect(heightAt(scene.truck.x, scene.truck.z)).toBeCloseTo(groundHeight(scene.truck.x), 0);
    }
  });

  test('distance to the side counts for bullets', () => {
    const aside = alien({ x: 535, z: atOffset(535, 0) - 5, cooldown: 255 });
    const scene = new Scene(at(520), { ...aside, health: 60 });
    const aim = () => ({
      aimX: (scene.alien()?.x ?? 0) - scene.truck.x,
      aimY: (scene.alien()?.y ?? 0) + 0.8 - scene.truck.y,
      aimZ: (scene.alien()?.z ?? 0) - scene.truck.z,
    });
    const { x, y, z } = scene.truck;
    expect(reachOf(scene.world, { x, y: y + 1, z }, wayOf(0, 0), 14).id).toBe(0);
    for (let i = 0; i < 300 && scene.alien()?.action !== 'dead'; i++)
      scene.run(1, { fire: true, ...aim() });
    expect(scene.alien()?.cause).toBe('bullet');
  });

  test('trucks do not drive through each other', () => {
    const scene = new Scene(at(500));
    const other = createTruck(1, 500, () => 0.5);
    put(scene, 2, { ...other, z: atOffset(500, -1) });
    scene.run(30);
    const [a, b] = scene.all('truck');
    expect(Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.z ?? 0) - (b?.z ?? 0))).toBeGreaterThan(1.9);
  });
});

test.each([LEVEL.start, CLIFF.from])(
  'a whole fight from %i on fits its codecs, and does not depend on the order',
  (x) => {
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
  },
);
