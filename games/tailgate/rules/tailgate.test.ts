import { advance } from '@peer/net';
import { describe, expect, test } from 'vitest';
import { hire, overTheTop } from './crew.ts';
import type { Alien, Member, Weapon, World } from './entities.ts';
import { game } from './game.ts';
import { groundHeight, RAMPS } from './land.ts';
import { reachOf, wayOf } from './shots.ts';
import { toWorld } from './truck.ts';
import { GREY, LEVEL, SPECIES, TRUCK, VENOM, WAVE, WEAPONS } from './tuning.ts';

const _none = game.neutralInput;

import { alien, bodyAt, boltAt, fight, none, put, Scene } from './testing.ts';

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
    const scene = new Scene({ x: (RAMPS[0] ?? 0) - 45 });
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

test('a whole fight fits its codecs, and does not depend on the order', () => fight(LEVEL.start));
