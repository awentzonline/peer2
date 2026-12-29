import { advance, FIRST_WORLD_ENTITY } from '@peer/net';
import { describe, expect, test } from 'vitest';
import { groundHeight } from './arena.ts';
import { rotate, vec } from './body.ts';
import { hasPanel, isOut, PANELS, WHEELS, wheelState } from './damage.ts';
import type { Car, Dents, Entity, Input, Round, World } from './entities.ts';
import { carsOf, createCar, game, isPlayer, ROUND } from './game.ts';
import { ARENA, CARS, ENGINE, OVER_TICKS, READY_TICKS } from './tuning.ts';

const none = game.neutralInput;
const about = (degrees: number) => {
  const half = (degrees * Math.PI) / 360;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
};

/** A few cars that only do what the test says, on open ground beside the jumps. */
class Scene {
  world: World;
  tick = 0;

  constructor(...cars: Partial<Car>[]) {
    const round = game.join(new Map(), 1).get(ROUND) as Round;
    const world = new Map<number, Entity>([[ROUND, { ...round, phase: 'fight' }]]);
    cars.forEach((car, i) => {
      const x = car.x ?? 14;
      const z = car.z ?? 0;
      const y = groundHeight(x, z) + 0.75;
      world.set(i + 1, { ...createCar(i), rotation: about(0), x, y, z, ...car });
    });
    this.world = world;
  }

  run(ticks: number, ...inputs: Partial<Input>[]): this {
    for (let i = 0; i < ticks; i++) {
      const all = carsOf(this.world).map(
        ([id]) => [id, { ...none, ...inputs[id - 1] }] as [number, Input],
      );
      this.world = advance(game, this.world, new Map(all), ++this.tick);
    }
    return this;
  }

  car = (id: number) => this.world.get(id) as Car;
  get round() {
    return this.world.get(ROUND) as Round;
  }
}

const dents = (all: Partial<Dents>): Dents => ({ ...createCar(0).dents, ...all });
const speedOf = ({ vx, vz }: Car) => Math.hypot(vx, vz);
/** A second car far away, because a round ends when only one is left. */
const spectator = { x: -30, z: 5 };

describe('driving', () => {
  test('stands still on its wheels, accelerates, brakes and reverses', () => {
    const scene = new Scene({ z: -25 }, spectator).run(60);
    expect(speedOf(scene.car(1))).toBeLessThan(0.2);
    expect(scene.car(1).y).toBeCloseTo(0.74, 1);

    scene.run(45, { throttle: 1 });
    expect(scene.car(1).vz).toBeGreaterThan(12);
    scene.run(35, { throttle: -1 });
    expect(Math.abs(scene.car(1).vz)).toBeLessThan(4);
    scene.run(40, { throttle: -1 });
    expect(scene.car(1).vz).toBeLessThan(-6);
  });

  test('steers both ways, and stays on its wheels in tight bends', () => {
    for (const steer of [-1, 1]) {
      const scene = new Scene({ x: 0, z: 0, y: 2.5 }, spectator);
      scene.run(20, { throttle: 1 }).run(25, { throttle: 1, steer });
      // Left is +x for a car that looks towards +z.
      expect(Math.sign(scene.car(1).x)).toBe(-steer);
      expect(rotate(scene.car(1).rotation, vec(0, 1, 0)).y).toBeGreaterThan(0.85);
    }
  });

  test('flies over a jump', () => {
    const scene = new Scene({ x: -20, z: ARENA.jumpAt, rotation: about(90), vx: 18 }, spectator);
    let highest = 0;
    for (let i = 0; i < 50; i++) {
      const { x, y, z } = scene.run(1, { throttle: 1 }).car(1);
      highest = Math.max(highest, y - groundHeight(x, z));
    }
    expect(highest).toBeGreaterThan(1.6);
  });

  test('the wall holds, whatever hits it', () => {
    const scene = new Scene({ x: 30, z: 0, rotation: about(90), vx: 40, vy: 5 }, spectator);
    for (let i = 0; i < 90; i++) {
      const { x, z } = scene.run(1, { throttle: 1 }).car(1);
      expect(Math.hypot(x, z)).toBeLessThan(ARENA.radius + 0.5);
    }
  });

  test('a car on its roof is put back on its wheels', () => {
    const scene = new Scene({ rotation: { x: 0, y: 0, z: 1, w: 0 }, y: 1.2 }, spectator).run(90);
    expect(rotate(scene.car(1).rotation, vec(0, 1, 0)).y).toBeGreaterThan(0.9);
  });
});

describe('crashes', () => {
  test('hurt the one who was hit more, where it was hit', () => {
    const side = new Scene({ z: -8, vz: 18 }, { z: 0, rotation: about(90) }, spectator);
    side.run(20, { throttle: 1 });
    const [rammer, victim] = [side.car(1), side.car(2)];
    const total = (car: Car) => Object.values(car.dents).reduce((sum, value) => sum + value, 0);
    expect(total(victim)).toBeGreaterThan(total(rammer) * 1.5);
    expect(victim.dents.left).toBeGreaterThan(20);
    expect(rammer.dents.frontLeft + rammer.dents.frontRight).toBeGreaterThan(5);
    expect(rammer.dents.rearLeft).toBe(0);
    expect(rammer.points).toBeGreaterThan(victim.points);
    // It was shoved along.
    expect(victim.z).toBeGreaterThan(1);
  });

  test('do not hurt at walking pace', () => {
    const scene = new Scene({ z: -5.5, vz: 1.5 }, { z: 0 }, spectator).run(40);
    expect(scene.car(2).dents).toEqual(createCar(1).dents);
  });

  test('cars do not get stuck inside each other', () => {
    const scene = new Scene({ z: -10, vz: 28 }, { z: 0, rotation: about(180), vz: -28 }, spectator);
    scene.run(60);
    const [a, b] = [scene.car(1), scene.car(2)];
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(1.2);
  });

  test('finishing a car off earns points and a wreck', () => {
    const victim = { z: 0, rotation: about(180), engine: 3 };
    const scene = new Scene({ z: -8, vz: 20 }, victim, spectator).run(15);
    expect(isOut(scene.car(2))).toBe(true);
    expect(scene.car(1)).toMatchObject({ wrecks: 1 });
    expect(scene.car(1).points).toBeGreaterThan(50);
  });
});

describe('damage', () => {
  const distance = (car: Partial<Car>) =>
    new Scene({ z: -25, ...car }, spectator).run(75, { throttle: 1 }).car(1).z + 25;

  test('cripples a car step by step, until it cannot move', () => {
    const stages = [
      distance({}),
      distance({ engine: 50 }),
      distance({ engine: 50, dents: dents({ frontLeft: 100 }) }),
      distance({ engine: 50, dents: dents({ frontLeft: 100, rearLeft: 100, rearRight: 100 }) }),
    ];
    expect(stages).toEqual(stages.toSorted((a, b) => b - a));
    expect(stages[3]).toBeLessThan((stages[0] ?? 0) / 3);
    expect(distance({ engine: 0 })).toBeLessThan(0.5);
    const all = dents({ frontLeft: 100, frontRight: 100, rearLeft: 100, rearRight: 100 });
    expect(distance({ dents: all })).toBeLessThan(0.5);
  });

  test('bent steering pulls to one side', () => {
    const scene = new Scene({ x: 14, z: -25, bend: 5 }, spectator).run(50, { throttle: 1 });
    expect(scene.car(1).x).toBeGreaterThan(15);
  });

  test('takes parts off, one after the other', () => {
    const parts = (level: number) => {
      const all = Object.fromEntries(Object.keys(dents({})).map((zone) => [zone, level])) as Dents;
      const car = { ...createCar(3), dents: all };
      const wheels = WHEELS.filter((wheel) => wheelState(car, wheel) !== 'gone').length;
      return PANELS.filter((panel) => hasPanel(car, panel)).length + wheels;
    };
    const counts = [0, 15, 30, 45, 60, 100].map(parts);
    expect(counts).toEqual(counts.toSorted((a, b) => b - a));
    expect(counts[0]).toBe(10);
    expect(counts.at(-1)).toBe(0);
    expect(new Set(counts).size).toBeGreaterThan(4);
  });

  test('a burning engine dies by itself', () => {
    const scene = new Scene({ engine: ENGINE.burning - 1 }, spectator, { x: 0 });
    scene.run(ENGINE.burning * ENGINE.burnInterval);
    expect(isOut(scene.car(1))).toBe(true);
  });
});

describe('rounds', () => {
  test('players take over from computer drivers, and hand back', () => {
    let world = game.join(new Map(), 1);
    world = game.join(world, 2);
    expect(carsOf(world)).toHaveLength(CARS);
    expect(carsOf(world).filter(([id]) => isPlayer(id))).toHaveLength(2);
    const { slot } = world.get(1) as Car;
    world = game.leave(world, 1);
    expect(carsOf(world)).toHaveLength(CARS);
    const [id] = carsOf(world).find(([, car]) => car.slot === slot) ?? [0];
    expect(id).toBeGreaterThan(FIRST_WORLD_ENTITY);
  });

  test('nobody moves before the start', () => {
    let world = game.join(new Map(), 1);
    const before = world.get(1) as Car;
    for (let tick = 0; tick < READY_TICKS - 1; tick++) {
      world = advance(game, world, new Map([[1, { ...none, throttle: 1 }]]), tick);
    }
    const after = world.get(1) as Car;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(1);
  });

  test('the order in which entities are stored makes no difference', () => {
    const start = game.join(new Map(), 1);
    let one = start;
    let other: World = new Map([...start].reverse());
    for (let tick = 0; tick < 700; tick++) {
      one = advance(game, one, new Map(), tick);
      other = new Map([...advance(game, other, new Map(), tick)].reverse());
    }
    for (const [id, entity] of one) expect(other.get(id)).toEqual(entity);
    expect(carsOf(one).some(([, car]) => car.points > 50)).toBe(true); // they did crash
  });

  // A whole round takes a while to simulate on a busy computer.
  test('computer drivers fight it out, one wins, and all get new cars', { timeout: 30_000 }, () => {
    let world = game.leave(game.join(new Map(), 1), 1);
    let tick = 0;
    const next = () => {
      world = advance(game, world, new Map(), tick++);
      return world.get(ROUND) as Round;
    };
    while (next().phase !== 'over') expect(tick).toBeLessThan(6000);
    expect(carsOf(world).filter(([, car]) => isOut(car)).length).toBeGreaterThan(3);
    expect(carsOf(world).reduce((sum, [, car]) => sum + car.wins, 0)).toBe(1);

    for (let i = 0; i <= OVER_TICKS; i++) next();
    expect(world.get(ROUND)).toMatchObject({ phase: 'ready', number: 2 });
    expect(carsOf(world).every(([, car]) => car.engine === 100)).toBe(true);
  });
});
