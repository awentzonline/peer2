import { advance, createLoopback, type EntityId, NetClient } from '@peer/net';
import { describe, expect, test } from 'vitest';
import { Draft, distance, JOURNEY } from './draft.ts';
import {
  type Animal,
  type Bandit,
  type Entity,
  type Input,
  type Journey,
  NO_WOUND,
  type Pioneer,
  type Place,
  type Player,
  type Species,
  type Wagon,
  type World,
  type Wound,
} from './entities.ts';
import { game } from './game.ts';
import { bringTrouble } from './journey.ts';
import {
  FORTS,
  fortAt,
  groundHeight,
  landOf,
  riverX,
  roughness,
  trailZ,
  waterDepth,
} from './land.ts';
import { trailblazer } from './room.ts';
import { scout } from './scout.ts';
import {
  DAY_TICKS,
  ILLNESS,
  LENGTH,
  PIONEERS,
  PLAYER,
  SPECIES,
  STORES,
  TICK_RATE,
} from './tuning.ts';

const none = game.neutralInput;

/** Runs the real game, tick by tick, with some shortcuts to set up a scene. */
class Scene {
  world: World = new Map();
  tick = 0;

  constructor(players = 1) {
    for (let id = 1; id <= players; id++) this.world = game.join(this.world, id);
    this.edit(JOURNEY, { phase: 'travel', seed: 0, quiet: 4000 });
  }

  run(ticks: number, input: Partial<Input> = {}): this {
    for (let i = 0; i < ticks; i++) {
      const inputs = new Map<number, Input>([[1, { ...none, ...input }]]);
      this.world = advance(game, this.world, inputs, ++this.tick);
    }
    return this;
  }

  edit(id: EntityId, change: object): this {
    const entity = this.world.get(id);
    if (!entity) throw new Error(`No entity ${id}`);
    this.world = new Map(this.world).set(id, { ...entity, ...change } as Entity);
    return this;
  }

  editAll(kind: Entity['kind'], change: object): this {
    for (const [id, entity] of this.world) if (entity.kind === kind) this.edit(id, change);
    return this;
  }

  add(entity: Entity): EntityId {
    const id = 90_000 + this.world.size;
    this.world = new Map(this.world).set(id, entity);
    return id;
  }

  animal(species: Species, x: number, z: number, change: Partial<Animal> = {}): EntityId {
    return this.add({
      ...{ kind: 'animal', species, x, z, yaw: 0, mood: 'calm', moodTicks: 0, target: 0, bite: 0 },
      ...{ meat: 0, health: SPECIES[species].health, wound: NO_WOUND, ...change },
    });
  }

  bandit(x: number, z: number, change: Partial<Bandit> = {}): EntityId {
    return this.add({
      ...{ kind: 'bandit', x, z, yaw: 0, action: 'approach', actionTicks: 0, health: 70 },
      ...{ target: 0, thief: false, loot: 0, patience: 45, wound: NO_WOUND, ...change },
    });
  }

  /** The player alone, far from everybody else, so that nothing gets in the way. */
  alone(): this {
    return this.edit(1, { x: 60, z: 60, y: groundHeight(this.land, 60, 60) });
  }

  /** Points the rifle at something, the way the client does. */
  aimAt(id: EntityId): Partial<Input> {
    const at = this.get<Animal>(id);
    const { x, y, z } = this.me;
    const height = at.kind === 'animal' ? SPECIES[at.species].height : 1.7;
    const up = groundHeight(this.land, at.x, at.z) + height / 2 - y - 1.5;
    const away = Math.hypot(at.x - x, at.z - z);
    const yaw = Math.atan2(at.x - x, at.z - z);
    return { yaw, pitch: Math.atan2(up, away), target: id };
  }

  get = <T extends Entity>(id: EntityId) => this.world.get(id) as T;
  get me() {
    return this.get<Player>(1);
  }
  get journey() {
    return this.get<Journey>(JOURNEY);
  }
  get land() {
    return landOf(this.journey.seed);
  }
  all<T extends Entity>(kind: T['kind']): [EntityId, T][] {
    return [...this.world].filter((entry): entry is [EntityId, T] => entry[1].kind === kind);
  }
  get pioneers() {
    return this.all<Pioneer>('pioneer');
  }
  get living() {
    return this.pioneers.filter(([, { action }]) => action !== 'dead');
  }
  /** One of the pioneers; the others are far away and well. */
  one(change: Partial<Pioneer>): EntityId {
    const [first, ...others] = this.pioneers;
    if (!first) throw new Error('No pioneers');
    others.forEach(([id], i) => void this.edit(id, { x: 20 + i, z: -70 }));
    this.edit(first[0], change);
    return first[0];
  }
}

describe('land', () => {
  test.each([0, 1, 77, 4242])(
    'seed %i: every river has one ford, and the ground has no steps',
    (seed) => {
      const land = landOf(seed);
      for (const river of land.rivers) {
        const depthAt = (z: number) => waterDepth(land, riverX(river, z), z);
        expect(depthAt(river.ford)).toBeLessThan(0.7);
        const other = river.ford > 0 ? river.ford - 40 : river.ford + 40;
        expect(depthAt(other)).toBeGreaterThan(1.3);
      }
      for (let x = -20; x < LENGTH; x += 0.5) {
        for (const z of [trailZ(x), 35, -60]) {
          const step = groundHeight(land, x + 0.5, z) - groundHeight(land, x, z);
          expect(Math.abs(step), `at ${x}, ${z}`).toBeLessThan(0.75);
        }
      }
    },
  );

  test('different seeds make different countries', () => {
    expect(landOf(1).ponds).not.toEqual(landOf(2).ponds);
    expect(landOf(1)).toEqual(landOf(1));
  });
});

describe('wagons', () => {
  test('get to every ford without breaking down on the way', () => {
    for (const seed of [1, 2, 6, 8]) {
      for (const river of landOf(seed).rivers) {
        for (let x = river.x - 45; x <= river.x + 45; x += 3) {
          expect(roughness(x, river.ford)).toBeLessThan(0.1);
        }
      }
    }
  });

  test('do not break down in a river, and the first one does not wait in it', () => {
    const scene = new Scene();
    const [river] = scene.land.rivers;
    if (!river) throw new Error('No river');
    const [first, second] = scene.all<Wagon>('wagon').map(([id]) => id);
    if (!first || !second) throw new Error('No wagons');
    const middle = riverX(river, river.ford);
    scene.edit(first, { x: middle, z: river.ford, yaw: Math.PI / 2, health: 0 });
    scene.edit(second, { x: middle - 25, z: river.ford, broken: true });
    scene.edit(JOURNEY, { flags: [{ x: river.x + 40, z: river.ford }] }).run(3 * TICK_RATE);
    expect(scene.get<Wagon>(first)).toMatchObject({ broken: false });
    expect(scene.get<Wagon>(first).x).toBeGreaterThan(middle + 3);
    // On the other side it does, and stands on dry land.
    scene.run(8 * TICK_RATE);
    const { broken, x, z } = scene.get<Wagon>(first);
    expect(broken).toBe(true);
    expect(waterDepth(scene.land, x, z)).toBe(0);
  });

  test('forget single flags: the closest, the one looked at, or the last', () => {
    const flags = [
      { x: 60, z: 20 },
      { x: 90, z: 60 },
      { x: 60, z: 90 },
    ];
    const after = (at: { x: number; z: number }, yaw: number) => {
      const scene = new Scene().alone().edit(1, at).edit(JOURNEY, { flags });
      const left = scene.run(3, { unflag: true, yaw }).journey.flags;
      return flags.findIndex((flag) => !left.some(({ x, z }) => x === flag.x && z === flag.z));
    };
    expect(after({ x: 61, z: 21 }, 0)).toBe(0);
    expect(after({ x: 60, z: 60 }, Math.PI / 2)).toBe(1);
    expect(after({ x: 60, z: 60 }, -Math.PI / 2)).toBe(2);
    const none = new Scene().run(2, { unflag: true });
    expect(none.journey.flags).toEqual([]);
  });

  test('wait in Missouri until somebody plants a flag, then follow it', () => {
    const scene = new Scene().edit(JOURNEY, { phase: 'muster', seed: 7 }).run(60);
    expect(scene.journey).toMatchObject({ phase: 'muster', clock: 0 });
    scene.edit(1, { x: 45, z: 4 }).run(2, { flag: true });
    expect(scene.journey.flags).toHaveLength(1);
    scene.run(1);
    expect(scene.journey.phase).toBe('travel');
    // The country is still the one that they have seen.
    expect(scene.journey.seed).toBe(7);
    scene.edit(JOURNEY, { quiet: 4000 }).run(18 * TICK_RATE);
    const [lead] = scene.all<Wagon>('wagon');
    expect(lead && distance(lead[1], { x: 45, z: 4 })).toBeLessThan(5);
    expect(scene.journey.flags).toHaveLength(0);
    // Everybody came along.
    for (const [, one] of scene.living) expect(one.x).toBeGreaterThan(8);
  });

  test('a halt becomes a camp around a fire', () => {
    const scene = new Scene().edit(JOURNEY, { flags: [{ x: 60, z: 0 }] }).run(5 * TICK_RATE);
    scene.run(1, { halt: true });
    expect(scene.journey.flags).toHaveLength(0);
    scene.edit(JOURNEY, { water: STORES.water.most }).run(14 * TICK_RATE);
    const { fire } = scene.journey;
    for (const [, one] of scene.living) expect(distance(one, fire)).toBeLessThan(7);
  });

  test('deep water costs supplies, and people who are swept away need help', () => {
    const scene = new Scene();
    const river = scene.land.rivers[0];
    if (!river) throw new Error('No river');
    const z = river.ford + 45;
    const x = riverX(river, z);
    const [[wagon]] = scene.all<Wagon>('wagon') as [[EntityId, Wagon]];
    scene.edit(wagon, { x, z }).edit(JOURNEY, { food: 500 });
    const id = scene.one({ x, z, health: 100 });
    scene.edit(1, { x: x + 2, z: z + 1 }).run(4 * TICK_RATE);
    expect(scene.journey.food).toBeLessThan(450);
    expect(scene.get<Pioneer>(id)).toMatchObject({ action: 'swept' });
    expect(scene.get<Pioneer>(id).health).toBeLessThan(90);

    const { x: px, z: pz } = scene.get<Pioneer>(id);
    scene.edit(1, { x: px, z: pz }).run(10, { use: true });
    expect(scene.get<Pioneer>(id).action).toBe('towed');
    for (let i = 0; i < 6 * TICK_RATE && scene.get<Pioneer>(id).action === 'towed'; i++) {
      scene.run(1, { x: 1, sprint: true });
    }
    expect(['swept', 'towed']).not.toContain(scene.get<Pioneer>(id).action);
    expect(waterDepth(scene.land, scene.get<Pioneer>(id).x, scene.get<Pioneer>(id).z)).toBe(0);
  });

  test('a breakdown in a ford does not make people camp in the river', () => {
    const scene = new Scene();
    const river = scene.land.rivers[2];
    if (!river) throw new Error('No river');
    const ford = { x: riverX(river, river.ford) - 2, z: river.ford + 2 };
    scene.editAll('pioneer', ford).editAll('wagon', { ...ford, yaw: Math.PI / 2, broken: true });
    scene.edit(JOURNEY, { water: 150 }).run(40 * TICK_RATE);
    expect(waterDepth(scene.land, scene.journey.fire.x, scene.journey.fire.z)).toBe(0);
    for (const one of scene.world.values()) {
      if (one.kind === 'pioneer') expect(one.action).not.toMatch(/swept|dead/);
    }
  });

  test('nobody moves on while a wagon is broken', () => {
    const scene = new Scene().edit(JOURNEY, { flags: [{ x: 80, z: 0 }] });
    const [, [id, wagon]] = scene.all<Wagon>('wagon') as [[EntityId, Wagon], [EntityId, Wagon]];
    scene.edit(id, { broken: true, health: 0 }).run(TICK_RATE);
    expect(scene.all<Wagon>('wagon')[0]?.[1].x).toBeCloseTo(10, 1);
    scene.edit(1, { x: wagon.x, z: wagon.z + 2.5 }).run(110, { use: true });
    expect(scene.get<Wagon>(id)).toMatchObject({ broken: false, health: 100 });
    scene.run(2 * TICK_RATE);
    expect(scene.all<Wagon>('wagon')[0]?.[1].x).toBeGreaterThan(12);
  });
});

describe('hunting', () => {
  test('a deer is shot, cut up, carried to the wagons and eaten', () => {
    const scene = new Scene().alone();
    const deer = scene.animal('deer', 60, 85);
    scene.run(1, { fire: true, ...scene.aimAt(deer) });
    expect(scene.get<Animal>(deer)).toMatchObject({ mood: 'dead', meat: 60 });
    expect(scene.me.ammo).toBe(5);

    scene.edit(1, { x: 60, z: 84 }).run(45, { use: true });
    expect(scene.me.carry).toBe(60);
    const before = scene.journey.food;
    scene.edit(1, { x: 11, z: 3 }).run(20, { use: true });
    expect(scene.me).toMatchObject({ carry: 0, hauled: 60 });
    expect(scene.journey.food).toBeGreaterThan(before + 40);
  });

  test('nobody can carry more than a hundred pounds', () => {
    const scene = new Scene().alone();
    scene.animal('bison', 61, 61, { mood: 'dead', meat: 240 });
    scene.run(200, { use: true });
    expect(scene.me.carry).toBe(PLAYER.carry);
  });

  test('a moving target counts as hit where the shooter saw it, but not anywhere', () => {
    const shot = (aside: number) => {
      const scene = new Scene().alone();
      const seen = scene.animal('deer', 60, 90);
      const aim = scene.aimAt(seen);
      scene.edit(seen, { x: 60 + aside }).run(1, { fire: true, ...aim, target: seen });
      return scene.get<Animal>(seen).health;
    };
    expect(shot(2)).toBe(0);
    expect(shot(8)).toBe(SPECIES.deer.health);
  });

  test('a shot hits whom the shooter saw in the cross hairs, not a friend next to the line', () => {
    const scene = new Scene().alone();
    const friend = scene.one({ x: 60.4, z: 75 });
    const deer = scene.animal('deer', 60, 90);
    scene.run(1, { fire: true, ...scene.aimAt(deer) });
    expect(scene.get<Animal>(deer).mood).toBe('dead');
    expect(scene.get<Pioneer>(friend).health).toBe(100);
    scene.run(30).run(1, { fire: true, ...scene.aimAt(friend), target: 0 });
    expect(scene.get<Pioneer>(friend).health).toBe(100);
  });

  test('one shot in the head kills a bandit, and wounds show where they are', () => {
    const shot = (part: Wound['part']) => {
      const scene = new Scene().alone();
      const id = scene.bandit(60, 80);
      const wound = { ...NO_WOUND, part, y: 0.1 };
      scene.run(1, { fire: true, ...scene.aimAt(id), wound });
      expect(scene.get<Bandit>(id).wound).toEqual(wound);
      return scene.get<Bandit>(id);
    };
    expect(shot('head').action).toBe('dead');
    expect(shot('chest').health).toBe(25);
    expect(shot('shin_L').health).toBe(45);
  });

  test('walls and wagons stop bullets, but not above them', () => {
    const fort = fortAt(FORTS[0]?.x ?? 0);
    const shot = (from: Place, to: Place) => {
      const scene = new Scene()
        .alone()
        .edit(1, { ...from, y: groundHeight(landOf(0), from.x, from.z) });
      const deer = scene.animal('deer', to.x, to.z);
      const wagon = scene.all<Wagon>('wagon')[0]?.[0] ?? 0;
      scene.edit(wagon, { x: 60, z: 60, yaw: Math.PI / 2 });
      scene.run(1, { fire: true, ...scene.aimAt(deer), target: deer });
      return scene.get<Animal>(deer).health < SPECIES.deer.health;
    };
    // The canvas, over the oxen, and past the tail.
    expect(shot({ x: 60, z: 55 }, { x: 60, z: 65 })).toBe(false);
    expect(shot({ x: 56, z: 55 }, { x: 56, z: 65 })).toBe(true);
    const { x, z } = fort;
    expect(shot({ x: x - 14, z }, { x: x - 4, z })).toBe(false);
    expect(shot({ x, z: z + 14 }, { x, z: z + 4 })).toBe(true);
  });

  test('bandits come around a wagon to whoever hides behind it', () => {
    const scene = new Scene().alone();
    const wagon = scene.all<Wagon>('wagon')[0]?.[0] ?? 0;
    scene.edit(wagon, { x: 60, z: 60, yaw: Math.PI / 2 }).edit(1, { x: 60, z: 61.4 });
    const id = scene.bandit(60, 45, { patience: 45 });
    scene.run(3 * TICK_RATE);
    expect(scene.me.health).toBe(100);
    scene.run(14 * TICK_RATE);
    expect(scene.get<Bandit>(id).z).toBeGreaterThan(55);
    expect(scene.me.health).toBeLessThan(100);
  });

  test('a shot scares the herd, which tramples whoever is in the way', () => {
    const scene = new Scene().alone();
    const id = scene.one({ x: 60, z: 81 });
    for (let i = 0; i < 5; i++) scene.animal('bison', 59 + i * 0.5, 78 - i);
    scene.run(1, { fire: true, pitch: 1 }).run(4 * TICK_RATE);
    expect(scene.get<Pioneer>(id).health).toBeLessThan(100);
  });
});

describe('dangers', () => {
  test('wolves take the one who has fallen behind, and leave', () => {
    const scene = new Scene();
    const id = scene.one({ x: 80, z: 60 });
    const wolves = [0, 1, 2].map((i) => scene.animal('wolf', 98 + i, 68));
    scene.run(25 * TICK_RATE);
    expect(scene.get<Pioneer>(id)).toMatchObject({ action: 'dead', cause: 'wolves' });
    expect(scene.living).toHaveLength(PIONEERS - 1);
    expect(wolves.map((wolf) => scene.get<Animal>(wolf)?.mood ?? 'gone')).not.toContain('hunt');
  });

  test('the camp fire keeps wolves away', () => {
    const scene = new Scene().edit(JOURNEY, { water: 150, halted: 500, clock: DAY_TICKS * 0.7 });
    scene.edit(1, { x: scene.journey.fire.x, z: scene.journey.fire.z + 1 });
    scene.animal('wolf', 30, 30);
    scene.run(20 * TICK_RATE).edit(JOURNEY, { water: 150 });
    expect(scene.living.every(([, { health }]) => health === 100)).toBe(true);
  });

  test('bandits shoot, and drop what they have stolen', () => {
    const scene = new Scene();
    const thief = scene.bandit(13, 4, { thief: true });
    const before = scene.journey.food;
    scene.run(4 * TICK_RATE);
    expect(scene.get<Bandit>(thief)).toMatchObject({ action: 'flee', loot: 45 });
    expect(scene.journey.food).toBeLessThan(before - 40);
    // From the side where no wagon is in the way.
    const { x, z } = scene.get<Bandit>(thief);
    scene.edit(thief, { health: 5 }).edit(1, { x: x + 2, z: z + 8 });
    scene.run(1, { fire: true, target: thief, ...scene.aimAt(thief) });
    expect(scene.get<Bandit>(thief).action).toBe('dead');
    expect(scene.all('crate')).toHaveLength(1);
  });

  test('bad water makes people ill, unless a player has tasted it before', () => {
    const seed = Array.from({ length: 50 }, (_, i) => i).find((i) => landOf(i).ponds[0]?.bad) ?? 0;
    const pond = landOf(seed).ponds[0];
    if (!pond) throw new Error('No pond');
    const drinkers = (warned: boolean) => {
      const scene = new Scene().edit(JOURNEY, { seed, water: 0, halted: 1 });
      scene.edit(1, { x: pond.x + pond.radius, z: pond.z });
      if (warned) scene.run(35, { use: true });
      expect(scene.me.health < 90).toBe(warned);
      expect(scene.journey.tasted).toBe(warned ? 1 : 0);
      scene.editAll('pioneer', { x: pond.x + 9, z: pond.z, thirst: 70 });
      scene.run(12 * TICK_RATE);
      return scene.living.filter(([, { sick }]) => sick > 0).length;
    };
    expect(drinkers(false)).toBeGreaterThan(8);
    expect(drinkers(true)).toBe(0);
  });

  test('whoever is left fetches water for the camp', () => {
    const scene = new Scene();
    for (const [id, one] of scene.world) {
      if (one.kind === 'pioneer' && one.slot % 2 === 0) {
        scene.edit(id, { action: 'dead', health: 0, cause: 'dysentery' });
      }
    }
    const [river] = scene.land.rivers;
    if (!river) throw new Error('No river');
    const fire = { x: river.x - 30, z: river.ford };
    scene.editAll('pioneer', fire).editAll('wagon', fire);
    scene.edit(JOURNEY, { water: 40, halted: 500, fire, tasted: 2 ** 13 - 1 }).run(30 * TICK_RATE);
    expect(scene.journey.water).toBeGreaterThan(60);
  });

  test('medicine cures, and without it the ill die', () => {
    const scene = new Scene().alone();
    const id = scene.one({ x: 61, z: 60, sick: 50, ailment: 'cholera' });
    scene.edit(JOURNEY, { medicine: 1 }).run(35, { use: true });
    expect(scene.get<Pioneer>(id).sick).toBe(0);
    expect(scene.journey.medicine).toBe(0);
    scene.edit(id, { sick: 90, health: 10 }).run(12 * TICK_RATE);
    expect(scene.get<Pioneer>(id)).toMatchObject({ action: 'dead', cause: 'cholera' });
  });

  test('dysentery goes both ways, a snakebite does not', () => {
    const seen = (ailment: Pioneer['ailment']) => {
      const scene = new Scene().alone();
      const id = scene.one({ x: 61, z: 60, ailment });
      let squats = 0;
      for (let i = 0; i < 90 * TICK_RATE; i++) {
        const { action, actionTicks } = scene
          .edit(id, { sick: 40, health: 100, thirst: 0 })
          .run(1)
          .get<Pioneer>(id);
        if (action === 'squat' && actionTicks === 1) squats++;
      }
      return squats;
    };
    expect(seen('dysentery')).toBeGreaterThan(0);
    expect(seen('venom')).toBe(0);
  });

  test('the ill stop to throw up, which helps a little', () => {
    const scene = new Scene().alone();
    const id = scene.one({ x: 61, z: 60, sick: 45, ailment: 'dysentery', action: 'vomit' });
    const { x, z } = scene.get<Pioneer>(id);
    scene.run(ILLNESS.vomit.ticks - 2);
    expect(scene.get<Pioneer>(id)).toMatchObject({ action: 'vomit', x, z });
    scene.run(3);
    const { action, sick } = scene.get<Pioneer>(id);
    expect(action).toBe('free');
    expect(sick).toBeLessThan(40);
  });

  test('only the ill cough and throw up by themselves', () => {
    const seen = (sick: number) => {
      const scene = new Scene().alone();
      const id = scene.one({ x: 61, z: 60, ailment: 'cholera' });
      const actions = new Set<string>();
      for (let i = 0; i < 60 * TICK_RATE; i++) {
        actions.add(scene.edit(id, { sick, health: 100 }).run(1).get<Pioneer>(id).action);
      }
      return actions;
    };
    expect([...seen(50)]).toEqual(expect.arrayContaining(['cough', 'vomit']));
    expect([...seen(0)]).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/cough|vomit/)]),
    );
  });

  test('whoever is well again stops at once', () => {
    const scene = new Scene().alone();
    const id = scene.one({ x: 61, z: 60, sick: 50, ailment: 'dysentery', action: 'free' });
    scene.edit(JOURNEY, { medicine: 1 }).run(24, { use: true });
    scene.edit(id, { action: 'squat', actionTicks: 0 }).run(11, { use: true });
    expect(scene.get<Pioneer>(id)).toMatchObject({ sick: 0, action: 'free' });
  });

  test('the ill look ill for as long as they have symptoms', () => {
    const scene = new Scene().alone();
    const id = scene.one({ x: 61, z: 60, sick: 20, ailment: 'dysentery' });
    let episodes = 0;
    for (let i = 0; i < 90 * TICK_RATE; i++) {
      // Once more whenever rest has cured them.
      const { sick: before } = scene.get<Pioneer>(id);
      scene.edit(id, { health: 100, thirst: 0, hunger: 0, sick: before || 20 }).run(1);
      const { sick, action, actionTicks } = scene.get<Pioneer>(id);
      if (!/vomit|squat|cough/.test(action)) continue;
      expect(sick).toBeGreaterThanOrEqual(ILLNESS.shows);
      if (actionTicks === 1) episodes++;
    }
    expect(episodes).toBeGreaterThan(1);
  });

  test('watching somebody throw up can turn the stomach of the healthy, but no more than that', () => {
    const scene = new Scene();
    const [ill = 0] = scene.pioneers.map(([id]) => id);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      scene.editAll('pioneer', { sick: 0 });
      scene.edit(ill, { sick: 50, health: 100, action: 'vomit', actionTicks: 30 }).run(20);
      for (const [id, { action, sick }] of scene.pioneers) {
        if (id !== ill && sick === 0) seen.add(action);
      }
    }
    expect(seen).toContain('vomit');
    expect(seen).not.toContain('squat');
    expect(seen).not.toContain('cough');
  });

  test('nobody walks through a wagon, but around it', () => {
    const scene = new Scene().edit(1, { x: 11, z: 6 });
    const [, wagon] = scene.all<Wagon>('wagon')[0] ?? [];
    if (!wagon) throw new Error('No wagon');
    const isIn = ({ x, z }: Place) =>
      Math.abs(z - wagon.z) < 0.94 && Math.abs(x - wagon.x - 1.6) < 3.4;
    for (let i = 0; i < 5 * TICK_RATE; i++) {
      scene.run(1, { z: -1, x: i > 45 ? 0.5 : 0, sprint: true });
      expect(isIn(scene.me)).toBe(false);
      for (const [, pioneer] of scene.pioneers) expect(isIn(pioneer)).toBe(false);
    }
    // First stopped by it, then along it and past the oxen.
    expect(scene.me.z).toBeLessThan(wagon.z - 1);
  });

  test('people find the way around a wagon to their place', () => {
    const scene = new Scene().edit(JOURNEY, { phase: 'travel', halted: 0, quiet: 900 });
    const [id] = scene.pioneers.find(([, { slot }]) => slot === 0) ?? [];
    const wagon = scene.all<Wagon>('wagon')[0]?.[1];
    if (!id || !wagon) throw new Error('Nobody');
    const before = scene.get<Pioneer>(id);
    const side = Math.sign(scene.run(8 * TICK_RATE).get<Pioneer>(id).z - wagon.z);
    scene.edit(id, { ...before, x: wagon.x + 1.5, z: wagon.z - side * 1.6, action: 'free' });
    scene.run(6 * TICK_RATE);
    expect(Math.sign(scene.get<Pioneer>(id).z - wagon.z)).toBe(side);
  });

  test('a fort can only be entered through its gate', () => {
    for (const fort of FORTS.map(({ x }) => fortAt(x))) {
      const inside = () =>
        Math.abs(scene.me.x - fort.x) < 8.6 && Math.abs(scene.me.z - fort.z) < 8.6;
      const scene = new Scene().alone();
      for (const [dx, dz] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0.5, 1],
      ] as const) {
        scene.edit(1, { x: fort.x + dx * 13, z: fort.z + dz * 13, vx: 0, vz: 0 });
        scene.run(2 * TICK_RATE, { x: dx === 0.5 ? 0 : -dx, z: -dz, sprint: true });
        expect(inside(), `${dx} ${dz}`).toBe(false);
      }
      scene.edit(1, { x: fort.x, z: fort.z + 13, vx: 0, vz: 0 }).run(20, { z: -1, sprint: true });
      expect(inside()).toBe(true);
    }
  });

  test('wagons go around a fort, and wait at the gate for a flag in its yard', () => {
    const fort = fortAt(FORTS[0]?.x ?? 0);
    const scene = new Scene().edit(JOURNEY, { phase: 'travel', quiet: 4000 });
    scene.all<Wagon>('wagon').forEach(([id], i) => {
      scene.edit(id, { x: fort.x - 22 - i * 10, z: fort.z, yaw: Math.PI / 2 });
    });
    scene.editAll('pioneer', { x: fort.x - 30, z: fort.z + 3 });
    scene.edit(1, { x: fort.x + 25, z: fort.z }).run(2, { flag: true });
    const isIn = ({ x, z }: Place) => Math.max(Math.abs(x - fort.x), Math.abs(z - fort.z)) < 9.6;
    for (let i = 0; i < 40 * TICK_RATE && scene.journey.flags.length > 0; i++) {
      scene.run(1);
      for (const [, wagon] of scene.all<Wagon>('wagon')) expect(isIn(wagon)).toBe(false);
    }
    expect(scene.journey.flags).toHaveLength(0);
    scene.edit(1, { x: fort.x + 2, z: fort.z }).run(2, { flag: true });
    expect(scene.journey.flags[0]?.z).toBeGreaterThan(fort.z + 12);
  });

  test('people keep up with their wagon at an even pace', () => {
    const scene = new Scene().edit(1, { x: 60, z: 4 }).run(2, { flag: true });
    scene.edit(1, { x: 20, z: -30 }).run(14 * TICK_RATE);
    const speeds = new Map<EntityId, number[]>();
    for (let i = 0; i < 60; i++) {
      const last = scene.world;
      scene.run(1);
      for (const [id, now] of scene.pioneers) {
        if (now.action !== 'free') continue;
        const speed = distance(now, last.get(id) as Pioneer) * TICK_RATE;
        speeds.set(id, [...(speeds.get(id) ?? []), speed]);
      }
    }
    for (const list of speeds.values()) {
      expect(Math.min(...list)).toBeGreaterThan(2);
      expect(Math.max(...list) - Math.min(...list)).toBeLessThan(0.7);
    }
  });

  test('a player who is down wakes up at the wagons', () => {
    const scene = new Scene().alone();
    const bear = scene.animal('bear', 62, 60);
    scene.run(6 * TICK_RATE);
    expect(scene.me.down).toBeGreaterThan(0);
    scene.world = new Map([...scene.world].filter(([id]) => id !== bear));
    scene.run(PLAYER.downTicks);
    expect(scene.me).toMatchObject({ down: 0 });
    expect(scene.me.health).toBeGreaterThanOrEqual(50);
    expect(scene.me.x).toBeLessThan(20);
  });
});

describe('hunger', () => {
  const starving = () =>
    new Scene().edit(JOURNEY, { food: 0, water: 150 }).editAll('pioneer', { hunger: 88 });

  test('without food, the pioneers end up eating each other', () => {
    const scene = starving().run(60 * TICK_RATE);
    const eaten = scene.pioneers.filter(([, { eaten }]) => eaten);
    expect(eaten.length).toBeGreaterThan(0);
    expect(scene.pioneers.some(([, { cause }]) => cause === 'neighbour')).toBe(true);
    expect(scene.pioneers.some(([, { tasted }]) => tasted)).toBe(true);
  });

  test('with food, they do not', () => {
    const scene = starving()
      .edit(JOURNEY, { food: 900 })
      .run(40 * TICK_RATE);
    expect(scene.living).toHaveLength(PIONEERS);
    expect(scene.living.some(([, { feral }]) => feral)).toBe(false);
  });

  test('a blow stuns the desperate, and a piece of meat brings them back', () => {
    const scene = new Scene().alone().edit(JOURNEY, { food: 0 });
    const id = scene.one({ x: 60, z: 61.2, hunger: 95, feral: true });
    scene.edit(1, { yaw: 0 }).run(8, { strike: true });
    expect(scene.get<Pioneer>(id)).toMatchObject({ action: 'stunned', feral: false });
    scene.edit(id, { action: 'free', feral: true, calm: 0, x: 60, z: 61.2 });
    scene.edit(1, { carry: 20 }).run(20, { use: true });
    expect(scene.get<Pioneer>(id)).toMatchObject({ feral: false, hunger: 10 });
    expect(scene.me.carry).toBe(15);
  });
});

describe('journey', () => {
  test('every new room gets a country of its own, which later players share', () => {
    const seedOf = (world: World) => (world.get(JOURNEY) as Journey).seed;
    const rooms = Array.from({ length: 20 }, () => game.join(new Map(), 1));
    expect(new Set(rooms.map(seedOf)).size).toBeGreaterThan(10);
    for (const room of rooms) expect(seedOf(game.join(room, 2))).toBe(seedOf(room));
  });

  test('ends in Oregon, or when nobody is left, and another party sets out', () => {
    const scene = new Scene();
    const [[lead]] = scene.all<Wagon>('wagon') as [[EntityId, Wagon]];
    scene.edit(lead, { x: LENGTH - 5 }).run(1);
    expect(scene.journey.phase).toBe('arrived');
    scene.run(30 * TICK_RATE);
    expect(scene.journey).toMatchObject({ phase: 'muster', day: 1 });
    expect(scene.journey.seed).toBeGreaterThan(0);
    expect(scene.living).toHaveLength(PIONEERS);

    scene.edit(JOURNEY, { phase: 'travel' }).editAll('pioneer', { action: 'dead', cause: 'cold' });
    expect(scene.run(1).journey.phase).toBe('lost');
  });

  test('every kind of trouble arrives, and no order of the entities changes what happens', () => {
    for (const trouble of [
      'wolves',
      'bandits',
      'bears',
      'snakes',
      'sickness',
      'stampede',
    ] as const) {
      const draft = new Draft(new Scene(2).edit(JOURNEY, { quiet: 4000 }).world, 7);
      const before = JSON.stringify([...draft.finish()]);
      bringTrouble(draft, trouble);
      expect(JSON.stringify([...draft.finish()]), trouble).not.toBe(before);
      let [one, two]: World[] = [draft.finish(), new Map([...draft.finish()].reverse())];
      for (let tick = 8; tick < 250; tick++) {
        one = advance(game, one as World, new Map(), tick);
        two = advance(game, two as World, new Map(), tick);
      }
      const sorted = (world: World) => [...world].sort(([a], [b]) => a - b);
      expect(sorted(two as World)).toEqual(sorted(one as World));
    }
  });

  test('somebody who plays through nothing but inputs gets a long way', () => {
    const scene = new Scene().edit(JOURNEY, { phase: 'muster' });
    for (let i = 0; i < 100 * TICK_RATE; i++) {
      scene.run(1, scout(new Draft(scene.world, scene.tick), 1));
    }
    expect(scene.all<Wagon>('wagon')[0]?.[1].x).toBeGreaterThan(140);
    expect(scene.living.length).toBeGreaterThan(PIONEERS / 2);
  });
});

test('a client predicts its own walk without corrections', async () => {
  let now = 0;
  let token = 0;
  const clock = { now: () => now };
  const host = trailblazer.createHost({ ...clock, createToken: () => `token${++token}` });
  const connect = async () => {
    const [ours, theirs] = createLoopback((task) => Promise.resolve().then(task));
    host.accept(theirs);
    return ours;
  };
  const client = new NetClient(game, connect, { ...clock, random: () => 0.5 });
  for (let i = 0; i < 500; i++) {
    now += 10;
    client.input = { ...none, x: i % 200 < 120 ? 1 : -0.4, z: 0.3, sprint: i % 90 < 40 };
    host.update();
    client.update();
    await Promise.resolve();
  }
  const own = client.view().get(client.playerId);
  expect(own?.kind).toBe('player');
  expect(client.view().size).toBeGreaterThan(PIONEERS);
  expect(client.stats.corrections).toBeLessThan(3);
  // Cheap enough for a phone's connection.
  expect(client.stats.bytesIn / (now / 1000)).toBeLessThan(15_000);
});
