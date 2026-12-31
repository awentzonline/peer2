import { advance } from '@peer/net';
import { describe, expect, test } from 'vitest';
import type { Alien, Person, Weapon, World } from './entities.ts';
import { game } from './game.ts';
import { boundsAt, groundHeight, heightAt, RAMPS } from './land.ts';
import { overTheTop, recruit } from './people.ts';
import { reachOf, wayOf } from './shots.ts';
import {
  alien,
  bodyAt,
  boltAt,
  CREW_ID,
  fight,
  hideoutAt,
  none,
  put,
  RIDE,
  Scene,
} from './testing.ts';
import { createTruck, laneOf, toWorld } from './truck.ts';
import {
  BEAM,
  CREW,
  CROWD,
  GREY,
  HIDEOUTS,
  LEVEL,
  LOOKS,
  PARKED,
  SPECIES,
  STEERING,
  TICK_RATE,
  TRUCK,
  WAVE,
  WEAPONS,
} from './tuning.ts';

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

describe('the people', () => {
  test('bring all kinds of guns, and nobody has a double while that is possible', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const all: ReturnType<typeof recruit>[] = [];
      for (let place = 0; place < CROWD.most; place++)
        all.push(recruit(all, ((i * 7 + place) % 97) / 97));
      expect(new Set(all.slice(0, 5).map(({ weapon }) => weapon)).size).toBe(5);
      expect(new Set(all.slice(0, LOOKS).map(({ look }) => look)).size).toBe(LOOKS);
      for (const { weapon } of all) seen.add(weapon);
    }
    expect([...seen].sort()).toEqual(Object.keys(WEAPONS).sort());
  });

  test.each(Object.keys(WEAPONS) as Weapon[])('kill a grey with only a %s', (weapon) => {
    const scene = new Scene({ x: 90 }, alien({ x: 99, health: 60 }));
    for (let i = 0; i < 4; i++) put(scene, CREW_ID + i, { ...(scene.person(i) as Person), weapon });
    const aimAt = () => ({
      aimX: (scene.alien()?.x ?? 0) - scene.truck.x,
      aimY: (scene.alien()?.y ?? 0) + 0.8 - scene.truck.y,
    });
    let ticks = 0;
    while (scene.alien()?.action !== 'dead' && ticks++ < 300)
      scene.run(1, { fire: true, ...aimAt() });
    expect(scene.alien()?.action).toBe('dead');
  });

  test('turn over the top, and never aim through the truck', () => {
    for (let i = -20; i <= 20; i++) {
      const aim = overTheTop((i * Math.PI) / 20);
      expect(aim).toBeGreaterThan(-0.8);
      expect(aim).toBeLessThan(Math.PI + 0.8);
    }
    expect(overTheTop(-3)).toBeGreaterThan(3);
  });

  test.each([{ x: 90 }, 4])('kill a grey that the player points at, in a truck or not', (where) => {
    const scene = new Scene(where, alien({ x: 104 }));
    scene.until(() => scene.alien()?.action === 'dead', 200, { aimX: 14, aimY: 0, fire: true });
    expect(scene.alien()?.part).not.toBe('none');
    expect(scene.crowd.score).toBe(1);
  });

  test('hold their fire until told', () => {
    const scene = new Scene({ x: 90 }, alien({ x: 104 })).run(90, { aimX: 14, aimY: 0 });
    expect(scene.alien()?.health).toBe(SPECIES.grey.health);
  });

  test('only shoot while driving when there is nobody else', () => {
    const scene = new Scene({ x: 90 }).run(60, { fire: true });
    expect(scene.person(0)?.cooldown).toBe(0);
    expect(scene.person(1)?.cooldown).toBeGreaterThan(0);
    const alone = new Scene({ x: 90 });
    alone.world = new Map([...alone.world].filter(([id]) => id <= CREW_ID || id > CREW_ID + 9));
    let shots = 0;
    for (let i = 0; i < 60; i++) if (alone.run(1, { fire: true }).person(0)?.cooldown) shots++;
    expect(shots).toBeGreaterThan(0);
  });

  test('bring a saucer down, which burns up on the ground', () => {
    const saucer = alien({ species: 'saucer', x: 100, y: groundHeight(100) + 8 });
    const scene = new Scene({ x: 90 }, saucer);
    for (let i = 0; i < 600 && scene.alien(); i++) {
      const target = scene.alien() as Alien;
      const { x, y } = scene.truck;
      scene.run(1, { aimX: target.x - x, aimY: target.y - y, fire: true });
    }
    expect(scene.alien()).toBeUndefined();
    expect(scene.crowd.score).toBe(3);
  });

  test('get sick sooner or later, and better again', () => {
    const scene = new Scene();
    const seen = new Set<string>();
    for (let i = 0; i < 9000; i++) {
      for (const { action } of scene.run(1).people) seen.add(action);
    }
    for (const action of ['cough', 'fine', 'vomit']) expect(seen).toContain(action);
  });
});

describe('a crowd', () => {
  test('runs where the player goes, and stays together', () => {
    const scene = new Scene(8).run(150, { drive: 1 });
    expect(scene.crowd.x).toBeGreaterThan(110);
    for (const { x, y, z } of scene.people) {
      // Somebody may have had to stop for a moment.
      expect(Math.abs(x - scene.crowd.x)).toBeLessThan(18);
      expect(y).toBeCloseTo(heightAt(x, z), 1);
    }
    const spots = scene.run(90).people.map(({ x }) => x);
    expect(Math.max(...spots) - Math.min(...spots)).toBeGreaterThan(3);
  });

  test('gets into a truck, drives it, and gets out again', () => {
    const parked = createTruck({ slot: 2, paint: 1, x: 94 });
    const scene = new Scene(5);
    put(scene, RIDE, parked);
    scene.run(1, { board: true });
    expect(scene.truck.owner).toBe(1);
    scene.until(() => scene.people.every(({ truck }) => truck === RIDE), 200);
    expect(scene.people.map(({ seat }) => seat).sort()).toEqual([0, 1, 2, 3, 4]);
    scene.run(90, { drive: 1 });
    expect(scene.truck.x).toBeGreaterThan(105);
    expect(scene.crowd.x).toBeCloseTo(scene.truck.x, 1);
    // It stays in its lane until somebody steers.
    expect(scene.run(120, { drive: 1 }).truck.z).toBeCloseTo(laneOf({ slot: 2 }), 0);
    scene.run(70, { drive: 0 }).run(1, { board: true });
    expect(scene.truck.owner).toBe(0);
    expect(scene.people.every(({ truck }) => truck === 0)).toBe(true);
    const { x } = scene.run(60).truck;
    scene.run(60, { drive: 1 });
    expect(scene.crowd.x).toBeGreaterThan(x + 3);
    expect(Math.abs(scene.truck.x - x)).toBeLessThan(1);
  });

  test('a truck without anybody in it does not go anywhere', () => {
    const scene = new Scene(3);
    put(scene, RIDE, createTruck({ slot: 0, paint: 0, x: 96 }));
    scene.run(3, { board: true, drive: 1 });
    expect(scene.people.every(({ truck }) => truck === 0)).toBe(true);
    expect(Math.abs(scene.truck.x - 96)).toBeLessThan(0.2);
  });

  test('gets hurt when it jumps off a fast truck', () => {
    const slow = new Scene({ x: 90, vx: 5 }).run(1, { board: true });
    expect(slow.people.every(({ health }) => health === CREW.health)).toBe(true);
    const fast = new Scene({ x: 90, vx: 18 }).run(1, { board: true });
    expect(fast.people.every(({ health }) => health < CREW.health)).toBe(true);
  });

  test('finds people who hide, and they join', () => {
    const scene = new Scene(3, hideoutAt(92, 2));
    scene.until(() => scene.people.length === 5, 150);
    expect(scene.all('hideout').every(({ people }) => people === 0)).toBe(true);
    scene.until(() => scene.people.every(({ x, z }) => Math.hypot(x - 90, z) < 5), 200);
  });

  test('does not find anybody while it drives past, or when it is full', () => {
    const passing = new Scene({ x: 80, vx: 15 }, hideoutAt(92, 2)).run(60, { drive: 1 });
    expect(passing.people).toHaveLength(4);
    const full = new Scene(CROWD.most, hideoutAt(90, 2)).run(150);
    expect(full.people).toHaveLength(CROWD.most);
  });

  test('gets more people from a friend when all are dead', () => {
    const scene = new Scene(4);
    const second = game.join(scene.world, 2);
    scene.world = new Map([...second].filter(([, e]) => e.kind !== 'person' || e.owner === 1));
    scene.run(CROWD.borrow + 5);
    const owners = scene.all('person').map(({ owner }) => owner);
    expect(owners.filter((owner) => owner === 2)).toHaveLength(1);
    expect(owners.filter((owner) => owner === 1)).toHaveLength(3);
    expect(scene.stage.phase).toBe('fight');
  });

  test('goes to others when its player leaves', () => {
    const scene = new Scene(2);
    scene.world = game.leave(game.join(scene.world, 2), 2);
    expect(scene.all('person').length).toBeGreaterThan(2);
    scene.run(1);
    expect(scene.people).toHaveLength(scene.all('person').length);
  });
});

const saucerOver = (x: number) =>
  alien({ species: 'saucer', x, y: groundHeight(x) + 8, cooldown: 0 });

describe('crossing the road', () => {
  test('a crowd runs to the other side, and stays on the road', () => {
    const scene = new Scene(4).run(60, { steer: -1 });
    expect(scene.crowd.z).toBeLessThan(-7);
    const { z } = scene.crowd;
    scene.run(40);
    expect(scene.crowd.z).toBe(z);
    const { left, right } = boundsAt(90);
    expect(scene.run(200, { steer: -1 }).crowd.z).toBeGreaterThan(left);
    expect(scene.run(300, { steer: 1 }).crowd.z).toBeLessThan(right);
    // Somebody may have had to stop on the way.
    const isBack = () => scene.people.every(({ z }) => Math.abs(z - scene.crowd.z) < 2);
    scene.until(isBack, 200);
  });

  test('a truck changes lanes while it drives, and is straight again after', () => {
    const scene = new Scene({ x: 60 }).run(40, { drive: 1 });
    scene.run(60, { drive: 1, steer: -1 });
    const { z } = scene.truck;
    expect(z).toBeLessThan(-4);
    scene.run(90, { drive: 1 });
    expect(Math.abs(scene.truck.yaw)).toBeLessThan(0.05);
    expect(Math.abs(scene.truck.z - z)).toBeLessThan(STEERING.reach + 0.5);
    // Not while it stands.
    const parked = new Scene({ x: 90 }).run(60, { steer: -1 });
    expect(Math.abs(parked.truck.z)).toBeLessThan(0.3);
  });

  test('gets somebody out of the way of a bolt', () => {
    const shoot = (steer: number) => {
      const scene = new Scene(1);
      const { x, y } = scene.person(0) as Person;
      const bolt = { age: 0, vx: -13, vy: 0, vz: 0 };
      put(scene, 4002, { kind: 'bolt', x: x + 9, y: y + 1.2, z: 0, ...bolt });
      return scene.run(35, { steer }).person(0)?.health;
    };
    expect(shoot(0)).toBeLessThan(CREW.health);
    expect(shoot(-1)).toBe(CREW.health);
  });

  test('a truck only runs over whom it hits', () => {
    const beside = new Scene({ x: 90, vx: 14 });
    put(beside, 4003, alien({ x: 97, z: -5 }));
    beside.run(20, { drive: 1 });
    expect(beside.truck.x).toBeGreaterThan(97);
    expect(beside.alien(4003)?.action).not.toBe('dead');
  });
});

describe('getting hurt', () => {
  test('bolts bend the truck where they hit', () => {
    const scene = new Scene();
    const at = toWorld(scene.truck, 2, 1.2);
    put(scene, 4002, { ...boltAt(scene, 1), ...at });
    scene.run(15);
    expect(scene.truck.health).toBeLessThan(TRUCK.health);
    expect(scene.truck.dents.front).toBeGreaterThan(0);
    expect(scene.truck.dents.rear).toBe(0);
  });

  test('bolts kill somebody, who leaves a body and is not replaced', () => {
    const scene = new Scene();
    for (let i = 0; i < 3; i++) {
      put(scene, 4002, boltAt(scene, 2));
      scene.run(10);
    }
    expect(scene.person(2)).toBeUndefined();
    expect(scene.all('body')).toHaveLength(1);
    expect(scene.all('body')[0]?.cause).toBe('bolt');
    expect(scene.run(600).people).toHaveLength(3);
  });

  test('the beam of a saucer bursts a head in a moment', () => {
    const scene = new Scene(1, saucerOver(90));
    scene.until(() => scene.alien()?.action === 'beam', BEAM.aimTicks + 5);
    expect(scene.person(0)?.pressure).toBeLessThan(10);
    scene.until(() => !scene.person(0), TICK_RATE);
    expect(scene.all('body')[0]).toMatchObject({ cause: 'beam', part: 'head' });
    expect(scene.alien()).toMatchObject({ action: 'free', prey: 0 });
  });

  test('whoever shoots at the saucer breaks the beam, and the head recovers', () => {
    const scene = new Scene(1, saucerOver(90));
    scene.until(() => scene.alien()?.action === 'beam', BEAM.aimTicks + 5);
    scene.run(10);
    expect(scene.person(0)?.pressure).toBeGreaterThan(20);
    const { health } = scene.alien() as Alien;
    for (let i = 0; i < 12 && scene.alien()?.prey !== 0; i++) {
      const { x, y } = scene.alien() as Alien;
      scene.run(1, { aimX: x - scene.crowd.x, aimY: y - scene.crowd.y, fire: true });
    }
    expect(scene.alien()?.prey).toBe(0);
    expect(scene.alien()?.health).toBeLessThan(health);
    scene.run(60);
    expect(scene.person(0)?.pressure).toBe(0);
  });

  test('a beam does not reach into the cab', () => {
    const scene = new Scene({ x: 90 }, saucerOver(90));
    for (const id of [1, 2, 3])
      scene.world = new Map([...scene.world].filter(([key]) => key !== CREW_ID + id));
    scene.until(() => scene.all('bolt').length > 0, 60);
    expect(scene.person(0)?.pressure).toBe(0);
  });

  test('a wreck throws everybody off, and whoever is lucky goes on by foot', () => {
    let living = 0;
    for (let i = 0; i < 12; i++) {
      const scene = new Scene({ health: 1 });
      scene.tick = i * 100;
      const at = toWorld(scene.truck, 2, 1.2);
      put(scene, 4002, { ...boltAt(scene, 1), ...at });
      scene.until(() => scene.truck.wrecked > 0, 15);
      expect(scene.people.every(({ truck }) => truck === 0)).toBe(true);
      expect(scene.people.length + scene.all('body').length).toBe(4);
      expect(scene.crowd.truck === 0 || scene.run(1).crowd.truck === 0).toBe(true);
      living += scene.people.length;
    }
    expect(living).toBeGreaterThan(15);
    expect(living).toBeLessThan(44);
  });

  test('it is over when the last one dies, and starts again', () => {
    const scene = new Scene(1);
    const { x, y, z } = scene.person(0) as Person;
    put(scene, CREW_ID, { ...(scene.person(0) as Person), health: 1 });
    const bolt = { age: 0, vx: 0, vy: -13, vz: 0 };
    put(scene, 4002, { kind: 'bolt', x, y: y + 2, z, ...bolt });
    scene.run(15);
    expect(scene.people).toHaveLength(0);
    expect(scene.stage.phase).toBe('lost');
    scene.run(WAVE.lost + 5);
    expect(scene.stage).toMatchObject({ phase: 'lull', wave: 0 });
    expect(scene.people).toHaveLength(CROWD.start);
    expect(scene.all('hideout')).toHaveLength(HIDEOUTS.length);
    expect(scene.all('truck')).toHaveLength(1);
  });

  test('there is another truck after a while', () => {
    const scene = new Scene(3);
    scene.until(() => scene.all('truck').length > 0, PARKED.after + 60);
    const [truck] = scene.all('truck');
    expect(truck?.owner).toBe(0);
    expect(Math.abs((truck?.x ?? 0) - scene.crowd.x)).toBeGreaterThan(30);
  });
});

describe('aliens', () => {
  test('get run over by whoever is fast enough', () => {
    const scene = new Scene({ x: 90, vx: 12 }, alien({ x: 101 }));
    scene.until(() => scene.alien()?.action === 'dead', 60, { drive: 1 });
    expect(scene.alien()?.cause).toBe('truck');
    expect(scene.crowd.score).toBe(1);
  });

  test.each([{ x: 90 }, 3])('shoot at a truck, and at people', (where) => {
    // Only those with an odd id prefer that to biting.
    const scene = new Scene(where);
    put(scene, 4003, alien({ x: 101, cooldown: 0 }));
    scene.until(() => scene.all('bolt').length > 0, 200);
  });

  test('bite whoever is on foot', () => {
    const scene = new Scene(1, alien({ x: 97, cooldown: 0 }));
    scene.until(() => scene.people.length === 0, 400);
    expect(scene.all('body')[0]?.cause).toBe('bite');
  });

  test('leave a truck alone that nobody is in', () => {
    const scene = new Scene(1);
    put(scene, RIDE, createTruck({ slot: 0, paint: 0, x: 160 }));
    put(scene, 4003, alien({ x: 155, cooldown: 0 }));
    expect(scene.run(100).truck.health).toBe(TRUCK.health);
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
