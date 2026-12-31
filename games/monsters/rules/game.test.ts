import { advance, createLoopback, type EntityId, NetClient } from '@peer/net';
import { describe, expect, test } from 'vitest';
import { STAGE } from './draft.ts';
import type { Entity, Input, Item, Monster, Stage, Villager, Weapon, World } from './entities.ts';
import { type ChatMessage, game } from './game.ts';
import { monsters } from './room.ts';
import { KO_TICKS, LEVEL, LOOKS, MONSTER, VILLAGER, WAVES } from './tuning.ts';

const none = game.neutralInput;

/** Runs the real game, tick by tick, with some shortcuts to set up a scene. */
class Scene {
  world: World;
  tick = 0;

  constructor(players = 1) {
    this.world = new Map();
    for (let id = 1; id <= players; id++) this.world = game.join(this.world, id);
    this.run(1);
    this.edit(1, { x: 5, z: 0, immune: 0 });
  }

  run(ticks: number, input: Partial<Input> = {}, others: Partial<Input> = {}): this {
    for (let i = 0; i < ticks; i++) {
      const inputs = new Map<number, Input>();
      for (const [id, { kind }] of this.world) {
        if (kind === 'monster') inputs.set(id, { ...none, ...(id === 1 ? input : others) });
      }
      this.world = advance(game, this.world, inputs, ++this.tick);
    }
    return this;
  }

  /** Presses and releases a button. */
  tap(button: 'attack' | 'grab' | 'jump', wait = 0): this {
    return this.run(1, { [button]: true }).run(1 + wait);
  }

  edit(id: EntityId, change: object): this {
    const entity = this.world.get(id);
    if (!entity) throw new Error(`No entity ${id}`);
    this.world = new Map(this.world).set(id, { ...entity, ...change } as Entity);
    return this;
  }

  /** Puts in a villager that stands still for a while. */
  villager(x: number, weapon: Weapon = 'none', change: Partial<Villager> = {}): EntityId {
    const id = 90_000 + this.world.size;
    const villager: Villager = {
      ...{ kind: 'villager', x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, right: false, action: 'hit' },
      ...{ actionTicks: 0, health: VILLAGER.health, weapon, weaponUses: 5, burning: 0, immune: 0 },
      limbOf: 0,
      ...{ look: 0, cause: 'none', holder: 0, patience: 200, ...change },
    };
    this.world = new Map(this.world).set(id, villager);
    return id;
  }

  get = <T extends Entity>(id: EntityId) => this.world.get(id) as T;
  get me(): Monster {
    return this.get<Monster>(1);
  }
  get stage(): Stage {
    return this.get<Stage>(STAGE);
  }
  all<T extends Entity>(kind: T['kind']): T[] {
    return [...this.world.values()].filter((entity): entity is T => entity.kind === kind);
  }
}

describe('monster', () => {
  test('walks, stops, and stays on the street', () => {
    const scene = new Scene().run(30, { x: 1 });
    expect(scene.me.x).toBeGreaterThan(8);
    scene.run(30);
    expect(scene.me).toMatchObject({ vx: 0, vz: 0, right: true });
    scene.run(200, { x: -1, z: 1 });
    expect(scene.me).toMatchObject({ x: 0, z: LEVEL.halfDepth, right: false });
  });

  test('three quick punches end in a smash that finishes a villager', () => {
    const scene = new Scene();
    const id = scene.villager(6.2);
    const actions = new Set<string>();
    for (let i = 0; i < 25; i++) {
      scene.tap('attack');
      actions.add(scene.me.action);
    }
    expect([...actions]).toEqual(['punch1', 'punch2', 'smash']);
    expect(scene.get<Villager>(id).action).toBe('ko');
    expect(scene.me.score).toBe(1);
  });

  test('holding the attack button punches only once', () => {
    const scene = new Scene().run(12, { attack: true });
    expect(scene.me.action).toBe('free');
    expect(scene.run(20, { attack: true }).me.action).toBe('free');
  });

  test('a jump attack knocks down everybody around, and makes them drop their weapons', () => {
    const scene = new Scene();
    const ids = [scene.villager(4.4, 'club'), scene.villager(6.5, 'torch')];
    const far = scene.villager(7.6);
    scene.tap('jump', 6).tap('attack');
    expect(scene.me.action).toBe('slam');
    scene.run(10);
    for (const id of ids) {
      expect(scene.get<Villager>(id)).toMatchObject({ action: 'down', weapon: 'none' });
    }
    expect(scene.get<Villager>(far).health).toBe(VILLAGER.health);
    expect(scene.all<Item>('item').map(({ weapon }) => weapon)).toEqual(['club', 'club', 'torch']);
  });

  test('grabs a villager and throws it at the others', () => {
    const scene = new Scene();
    const ammunition = scene.villager(6);
    const target = scene.villager(10);
    scene.tap('grab', 12);
    expect(scene.me.holding).toBe(ammunition);
    expect(scene.get<Villager>(ammunition)).toMatchObject({ action: 'held', holder: 1 });
    expect(scene.get<Villager>(ammunition).y).toBeGreaterThan(1.5);

    scene.edit(target, { action: 'hit', actionTicks: 0 });
    scene.tap('grab', 25);
    expect(scene.me.holding).toBe(0);
    expect(scene.get<Villager>(ammunition).health).toBeLessThan(VILLAGER.health);
    expect(scene.get<Villager>(target).health).toBeLessThan(VILLAGER.health);
  });

  test('grabs people rather than weapons, unless they are down', () => {
    const scene = new Scene().edit(1, { x: 7.5, z: 1 }); // next to the club
    const id = scene.villager(8.8, 'none', { z: 1 });
    scene.tap('grab', 12);
    expect(scene.me).toMatchObject({ holding: id, weapon: 'none' });

    const other = new Scene().edit(1, { x: 7.5, z: 1 });
    other.villager(8.8, 'none', { z: 1, action: 'down' });
    other.tap('grab', 12);
    expect(other.me).toMatchObject({ holding: 0, weapon: 'club' });
  });

  test('punches only reach as far as its arms', () => {
    const scene = new Scene();
    const [near, far] = [scene.villager(6.4), scene.villager(7.2)];
    scene.tap('attack', 10);
    expect(scene.get<Villager>(near).health).toBeLessThan(VILLAGER.health);
    expect(scene.get<Villager>(far).health).toBe(VILLAGER.health);
  });

  test('rips off a limb and uses it as a weapon, until that falls to pieces', () => {
    const weapons = [0, 1].map((more) => {
      const scene = new Scene();
      if (more) scene.villager(20);
      const id = scene.villager(6, 'none', { look: 7 });
      scene.tap('grab', 12).tap('attack', 22);
      const { weapon } = scene.me;
      expect(scene.me).toMatchObject({ action: 'free', holding: 0, score: 1, limbOf: 7 });
      expect(scene.get<Villager>(id)).toMatchObject({ action: 'ko', cause: `${weapon}less` });

      const next = scene.edit(1, { weaponUses: 1 }).villager(6.8);
      scene.tap('attack', 20);
      expect(scene.get<Villager>(next).health).toBeLessThan(VILLAGER.health);
      expect(scene.me.weapon).toBe('none');
      expect(scene.all<Item>('item').some((item) => item.weapon === weapon)).toBe(false);
      return weapon;
    });
    expect(weapons.sort()).toEqual(['arm', 'leg']);
  });

  test('rips a held villager apart, which does it good', () => {
    const scene = new Scene().edit(1, { health: 50 });
    const id = scene.villager(6);
    scene.tap('grab', 12).tap('jump', 14);
    expect(scene.me).toMatchObject({ holding: 0, score: 1, health: 60, y: 0 });
    expect(scene.get<Villager>(id)).toMatchObject({ action: 'ko', cause: 'torn', health: 0 });
    scene.run(KO_TICKS);
    expect(scene.world.has(id)).toBe(false);
    expect(scene.me.action).toBe('free');
  });

  test('has nobody to rip apart once the victim is gone', () => {
    const scene = new Scene();
    const id = scene.villager(6);
    scene.tap('grab', 12).tap('jump').edit(id, { action: 'free', holder: 0 });
    scene.run(20);
    expect(scene.me).toMatchObject({ holding: 0, score: 0 });
    expect(scene.get<Villager>(id).action).not.toBe('ko');
  });

  test('a held villager falls when the monster disappears', () => {
    const scene = new Scene(2);
    const id = scene.villager(6);
    scene.tap('grab', 12);
    scene.world = game.leave(scene.world, 1);
    scene.run(2);
    expect(scene.get<Villager>(id)).toMatchObject({ action: 'down', holder: 0 });
  });
});

describe('weapons', () => {
  test('can be picked up, used until they break, and thrown', () => {
    const scene = new Scene().edit(1, { x: 8, z: 1 }).tap('grab', 12);
    expect(scene.me.weapon).toBe('club');
    expect(scene.all('item')).toEqual([]);

    scene.edit(1, { weaponUses: 1 });
    const id = scene.villager(9.5, 'none', { z: 1 });
    scene.tap('attack', 20);
    expect(scene.get<Villager>(id).action).toBe('ko');
    expect(scene.me.weapon).toBe('none');

    scene.edit(1, { weapon: 'pitchfork', weaponUses: 5 });
    const far = scene.villager(13, 'none', { z: 1 });
    scene.tap('grab', 20);
    expect(scene.me.weapon).toBe('none');
    expect(scene.get<Villager>(far)).toMatchObject({ action: 'ko', cause: 'impaled' });
  });

  /** Without the club that lies there from the start. */
  const thingsIn = (scene: Scene) =>
    scene.all<Item>('item').filter(({ x, z }) => x !== 8 || z !== 1);

  test('a thrown pitchfork stays in whoever it hits, until somebody pulls it out', () => {
    const scene = new Scene().edit(1, { weapon: 'pitchfork', weaponUses: 5 });
    const id = scene.villager(9);
    const behind = scene.villager(13.5);
    scene.tap('grab', 40);
    const body = scene.get<Villager>(id);
    expect(body).toMatchObject({ action: 'ko', cause: 'impaled' });
    expect(scene.get<Villager>(behind).health).toBe(VILLAGER.health);
    const { x, z } = body;
    expect(thingsIn(scene)).toMatchObject([{ stuck: true, victim: id, x, y: 0, z }]);
    expect(scene.me.score).toBe(1);

    const pulled = new Scene();
    pulled.world = scene.world;
    pulled
      .edit(behind, { x: 30 })
      .edit(1, { x: x - 0.8 })
      .tap('grab', 12);
    expect(pulled.me.weapon).toBe('pitchfork');
    expect(thingsIn(pulled)).toEqual([]);

    // The body does not stay for ever.
    scene.edit(behind, { x: 30 }).run(KO_TICKS + 30);
    expect(scene.world.has(id)).toBe(false);
    expect(thingsIn(scene)).toMatchObject([{ stuck: false, victim: 0, y: 0 }]);
  });

  test('a thrown pitchfork skewers whoever stands behind the first one, but not a third', () => {
    const scene = new Scene().edit(1, { weapon: 'pitchfork', weaponUses: 5 });
    // Not in the order in which they stand.
    const [third, second, first] = [11.2, 10.2, 9].map((x) => scene.villager(x)) as [
      ...[EntityId, EntityId, EntityId],
    ];
    scene.tap('grab', 40);
    for (const id of [first, second]) {
      expect(scene.get<Villager>(id)).toMatchObject({ action: 'ko', cause: 'impaled' });
    }
    expect(scene.get<Villager>(third).health).toBe(VILLAGER.health);
    expect(scene.me.score).toBe(2);
    const { x, z, actionTicks } = scene.get<Villager>(first);
    expect(scene.get<Villager>(second)).toMatchObject({ x, z, actionTicks });
    expect(thingsIn(scene)).toMatchObject([{ victim: first, second, thrower: 0, x, z }]);

    const pulled = new Scene();
    pulled.world = scene.world;
    pulled.edit(third, { x: 30 }).edit(1, { x: x - 0.8 });
    expect(pulled.tap('grab', 25).me.weapon).toBe('pitchfork');
    const apart = pulled.get<Villager>(first).z - pulled.get<Villager>(second).z;
    expect(Math.abs(apart)).toBeGreaterThan(0.5);

    scene.edit(third, { x: 30 }).run(KO_TICKS);
    expect(scene.world.has(first) || scene.world.has(second)).toBe(false);
    expect(thingsIn(scene)).toMatchObject([{ stuck: false, victim: 0, second: 0 }]);
  });

  test('a pitchfork that hits nobody sticks in the ground; a dropped one does not', () => {
    const thrown = new Scene().edit(1, { weapon: 'pitchfork', weaponUses: 5 }).tap('grab', 40);
    expect(thingsIn(thrown)).toMatchObject([{ stuck: true, victim: 0, thrower: 0, y: 0 }]);
    const club = new Scene().edit(1, { weapon: 'club', weaponUses: 5 }).tap('grab', 40);
    expect(thingsIn(club)).toMatchObject([{ stuck: false }]);
    const dropped = new Scene();
    dropped.villager(6.2, 'pitchfork', { health: 1 });
    dropped.tap('attack', 40);
    expect(thingsIn(dropped)).toMatchObject([{ weapon: 'pitchfork', stuck: false }]);
  });

  test('a torch sets villagers on fire, who run around and may burn down', () => {
    const scene = new Scene().edit(1, { weapon: 'torch', weaponUses: 5 });
    const id = scene.villager(6.5);
    scene.tap('attack', 6);
    expect(scene.get<Villager>(id).burning).toBeGreaterThan(50);
    scene.run(110);
    expect(scene.world.has(id) ? scene.get<Villager>(id).action : 'ko').toBe('ko');
  });
});

describe('villagers', () => {
  const beaten = (weapon: Weapon) => {
    const scene = new Scene();
    scene.villager(8, weapon, { action: 'free', patience: 0 });
    for (let i = 0; i < 120 && scene.me.health === MONSTER.health; i++) scene.run(1);
    return scene;
  };

  test.each(['none', 'club'] as const)('attack; %s does not impress a monster', (weapon) => {
    const { me } = beaten(weapon);
    expect(me.health).toBeLessThan(MONSTER.health);
    expect(me.action).toBe('free');
  });

  test('pitchforks make it flinch, and torches set it on fire', () => {
    expect(beaten('pitchfork').me.action).toBe('hit');
    const scene = beaten('torch');
    expect(scene.me.burning).toBeGreaterThan(0);
    const { health } = scene.me;
    expect(scene.run(40).me.health).toBeLessThan(health);
  });

  test('take turns instead of attacking all at once', () => {
    const scene = new Scene();
    for (let i = 0; i < 8; i++) scene.villager(7 + i, 'none', { action: 'free', patience: 0 });
    for (let i = 0; i < 300; i++) {
      scene.run(1).edit(1, { health: MONSTER.health });
      const busy = scene.all<Villager>('villager').filter(({ action }) => action === 'punch1');
      expect(busy.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('the end of a villager', () => {
  /** Finishes one with little health, and tells what it died of. */
  const causeOf = (monster: Partial<Monster>, act: (scene: Scene) => void, x = 6.4) => {
    const scene = new Scene().edit(1, monster);
    const id = scene.villager(x, 'none', { health: 1 });
    act(scene);
    return scene.get<Villager>(id).cause;
  };

  test('remembers what it was', () => {
    const hit = (scene: Scene) => scene.tap('attack', 12);
    expect(causeOf({}, hit)).toBe('punch');
    expect(causeOf({}, (scene) => scene.tap('jump', 6).tap('attack', 10))).toBe('slam');
    expect(causeOf({ action: 'smash', actionTicks: 0 }, (scene) => scene.run(12))).toBe('smash');
    for (const weapon of ['club', 'pitchfork', 'torch'] as const) {
      expect(causeOf({ weapon, weaponUses: 5 }, hit)).toBe(weapon);
      const thrown = causeOf({ weapon, weaponUses: 5 }, (scene) => scene.tap('grab', 20), 10);
      expect(thrown).toBe(weapon === 'pitchfork' ? 'impaled' : weapon);
    }
    expect(causeOf({}, (scene) => scene.tap('grab', 12).tap('grab', 30))).toBe('thrown');
  });

  test('makes some of those who watch sick, for a while', () => {
    const scene = new Scene();
    const far = scene.villager(30, 'none', { action: 'free' });
    for (let i = 0; i < 20; i++) scene.villager(7 + i * 0.1, 'none', { action: 'free' });
    scene.villager(6.4, 'none', { health: 1 });
    scene.tap('attack', 6);
    const sick = () => scene.all<Villager>('villager').filter(({ action }) => action === 'vomit');
    expect(sick().length).toBeGreaterThan(1);
    expect(sick().length).toBeLessThan(15);
    expect(scene.get<Villager>(far).action).toBe('free');
    expect(scene.run(80) && sick()).toEqual([]);
  });

  test('comes to all kinds of people', () => {
    const scene = new Scene().edit(STAGE, { phase: 'fight', wave: 3, toSpawn: 20 });
    const looks = new Set<number>();
    for (let i = 0; i < 700; i++) {
      scene.run(1).edit(1, { health: MONSTER.health });
      for (const { look } of scene.all<Villager>('villager')) looks.add(look);
      if (i % 40 === 0) {
        for (const [id, { kind }] of scene.world)
          if (kind === 'villager') scene.edit(id, { action: 'ko' });
      }
    }
    expect(looks.size).toBe(LOOKS);
  });
});

describe('stage', () => {
  /** A simple player: walks to the nearest villager and keeps hitting. */
  const fight = (scene: Scene, ticks: number, until: () => boolean) => {
    for (let i = 0; i < ticks && !until(); i++) {
      const foe = scene
        .all<Villager>('villager')
        .filter(({ action }) => action !== 'ko')
        .sort((a, b) => Math.abs(a.x - scene.me.x) - Math.abs(b.x - scene.me.x))[0];
      const dx = foe ? foe.x - scene.me.x : 9;
      const dz = foe ? foe.z - scene.me.z : 0;
      scene.run(1, {
        x: Math.abs(dx) > 1.3 || dx > 0 !== scene.me.right ? Math.sign(dx) : 0,
        z: Math.abs(dz) > 0.3 ? Math.sign(dz) : 0,
        attack: foe !== undefined && Math.abs(dx) < 2 && i % 4 < 2,
      });
    }
  };

  test('can be played from start to end, and starts again', () => {
    const scene = new Scene();
    const waves = new Set<number>();
    fight(scene, 20_000, () => {
      waves.add(scene.stage.wave);
      scene.edit(1, { health: MONSTER.health }); // this test is about the level, not about skill
      return scene.stage.phase === 'won';
    });
    expect(scene.stage.phase).toBe('won');
    expect([...waves]).toEqual([0, 1, 2, 3, 4]);
    expect(scene.me.score).toBeGreaterThan(20);
    scene.run(280);
    expect(scene.stage).toMatchObject({ phase: 'go', wave: 0 });
    expect(scene.me).toMatchObject({ x: LEVEL.start, score: 0 });
  });

  test('nobody can attack from where monsters cannot go', () => {
    const edge = (WAVES[0]?.x ?? 0) + 9;
    const scene = new Scene().edit(STAGE, { phase: 'fight', wave: 0 }).edit(1, { x: edge });
    const id = scene.villager(edge + 3, 'pitchfork', { action: 'free', patience: 0 });
    scene.run(120, { x: 1 });
    expect(scene.me.health).toBeLessThan(MONSTER.health);
    expect(scene.get<Villager>(id).x).toBeLessThan(edge);
  });

  test('nobody gets past a fight', () => {
    const scene = new Scene();
    scene.run(500, { x: 1, z: 1 });
    expect(scene.stage).toMatchObject({ phase: 'fight', wave: 0 });
    expect(scene.me.x).toBeLessThanOrEqual((WAVES[0]?.x ?? 0) + 9);
  });

  test('starts the wave again once every monster is down', () => {
    const scene = new Scene().edit(STAGE, { wave: 1, phase: 'fight', toSpawn: 3 });
    scene.edit(1, { action: 'ko', health: 0 }).run(2);
    expect(scene.stage.phase).toBe('lost');
    scene.run(130);
    expect(scene.stage).toMatchObject({ phase: 'go', wave: 1 });
    expect(scene.me).toMatchObject({ action: 'free', health: MONSTER.health });
  });

  test('a fallen monster gets up while another one is still standing', () => {
    const scene = new Scene(2).edit(2, { action: 'ko', health: 0 });
    scene.run(110);
    expect(scene.get<Monster>(2).action).toBe('ko');
    scene.run(20);
    expect(scene.get<Monster>(2)).toMatchObject({ action: 'free', health: 60 });
    expect(scene.stage.phase).toBe('go');
  });
});

test('step does not change the world it is given', () => {
  const scene = new Scene();
  scene.villager(6);
  const copy = (world: World) => JSON.stringify([...world]);
  const before = copy(scene.world);
  const { world } = scene;
  scene.tap('attack', 10);
  expect(copy(world)).toBe(before);
});

test('a room passes on chat, but nothing blank', async () => {
  let now = 0;
  const host = monsters.createHost({ now: () => now, createToken: () => 'token' });
  const received: ChatMessage[] = [];
  const connect = async () => {
    const [near, far] = createLoopback((task) => Promise.resolve().then(task));
    host.accept(far);
    return near;
  };
  const client = new NetClient(game, connect, {
    now: () => now,
    random: () => 0.5,
    onMessage: (message) => received.push(message),
  });
  const run = async (ms: number) => {
    for (const end = now + ms; now < end; now += 5) {
      host.update();
      client.update();
      for (let i = 0; i < 4; i++) await Promise.resolve();
    }
  };
  await run(500);
  for (const text of ['hello', '   ', 'bye']) client.send(text);
  await run(500);
  expect(received).toEqual([
    { from: 1, text: 'hello' },
    { from: 1, text: 'bye' },
  ]);
});
