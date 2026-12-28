import { describe, expect, test } from 'vitest';
import { type ClientStatus, NetClient } from './client.ts';
import { oneOf, quantized, string, struct } from './codec.ts';
import type { Game } from './game.ts';
import { NetHost } from './host.ts';
import {
  createLoopback,
  type NetworkConditions,
  type Transport,
  withConditions,
} from './transport.ts';

interface Input {
  x: number;
}
interface Body {
  x: number;
  speed: number;
}
type TestGame = Game<Input, Body, string, string>;

/** Players speed up and slow down along a line. */
const game: TestGame = {
  tickRate: 30,
  snapshotInterval: 1,
  input: struct({ x: quantized({ min: -1, max: 1, step: 0.1 }) }),
  neutralInput: { x: 0 },
  entity: struct({
    x: quantized({ min: -1000, max: 1000, step: 0.001 }),
    speed: quantized({ min: -10, max: 10, step: 0.01 }),
  }),
  clientMessage: string(50),
  hostMessage: string(50),
  join: (entities, id) => new Map(entities).set(id, { x: 0, speed: 0 }),
  leave: (entities, id) => new Map([...entities].filter(([other]) => other !== id)),
  step(entities, inputs) {
    const next = new Map<number, Body>();
    for (const [id, { x, speed }] of entities) {
      const faster = speed + ((inputs.get(id)?.x ?? 0) * 6 - speed) * 0.3;
      next.set(id, { x: x + faster / 30, speed: faster });
    }
    return next;
  },
  interpolate: (a, b, t) => ({ x: a.x + (b.x - a.x) * t, speed: b.speed }),
};

/** A host and clients on a virtual clock: a minute of play takes a moment, always the same. */
class World {
  now = 0;
  #tasks: { at: number; order: number; task: () => void }[] = [];
  #order = 0;
  #seed = 7;
  readonly #updates: (() => void)[] = [];
  readonly clients: ReturnType<World['join']>[] = [];
  readonly received: [number, string][] = [];
  /** While true, nothing arrives and nobody notices. */
  blackout = false;
  /** While false, new connections fail. */
  reachable = true;
  readonly host: NetHost<Input, Body, string, string>;

  constructor(hostGame = game, options: { maxPlayers?: number } = {}) {
    let tokens = 0;
    this.host = new NetHost(hostGame, {
      now: () => this.now,
      createToken: () => `token-${++tokens}`,
      onMessage: (id, message) => this.received.push([id, message]),
      ...options,
    });
    this.#updates.push(() => this.host.update());
  }

  random = () => {
    this.#seed = (Math.imul(this.#seed, 1103515245) + 12345) & 0x7fffffff;
    return this.#seed / 0x80000000;
  };

  schedule = (task: () => void, delayMs: number) => {
    this.#tasks.push({ at: this.now + delayMs, order: this.#order++, task });
  };

  /** A raw connection to the host, without a client. */
  connect(conditions: Partial<NetworkConditions> = {}, ordered = false): Transport {
    const [near, far] = createLoopback((task, delay) => {
      this.schedule(() => !this.blackout && task(), delay);
    }, ordered);
    this.host.accept(far);
    const full = { latencyMs: 0, jitterMs: 0, loss: 0, duplicates: 0, ...conditions };
    return withConditions(near, full, {
      now: () => this.now,
      schedule: this.schedule,
      random: this.random,
    });
  }

  join(
    options: {
      conditions?: Partial<NetworkConditions>;
      ordered?: boolean;
      game?: TestGame;
      clockSpeed?: number;
    } = {},
  ) {
    const statuses: ClientStatus[] = [];
    const messages: string[] = [];
    let transport: Transport | undefined;
    const client = new NetClient(
      options.game ?? game,
      async () => {
        if (!this.reachable) throw new Error('unreachable');
        transport = this.connect(options.conditions, options.ordered);
        return transport;
      },
      {
        now: () => this.now * (options.clockSpeed ?? 1) + 12345,
        random: this.random,
        onStatus: (status) => statuses.push(status),
        onMessage: (message) => messages.push(message),
      },
    );
    this.#updates.push(() => client.update());
    return { client, statuses, messages, cut: () => transport?.onClose?.(false) };
  }

  async run(ms: number, eachFrame?: () => void): Promise<void> {
    for (const end = this.now + ms; this.now < end; ) {
      this.now += 4;
      const due = this.#tasks.filter(({ at }) => at <= this.now);
      this.#tasks = this.#tasks.filter(({ at }) => at > this.now);
      for (const { task } of due.sort((a, b) => a.at - b.at || a.order - b.order)) task();
      for (const update of this.#updates) update();
      if (this.now % 16 === 0) eachFrame?.();
      // Lets pending `connect` calls finish.
      for (let i = 0; i < 4; i++) await Promise.resolve();
    }
  }
}

const networks: [string, Partial<NetworkConditions>, boolean][] = [
  ['perfect', {}, false],
  ['typical', { latencyMs: 30, jitterMs: 10, loss: 0.01 }, false],
  ['bad', { latencyMs: 100, jitterMs: 40, loss: 0.05, duplicates: 0.05 }, false],
  ['bad, over WebSocket', { latencyMs: 60, jitterMs: 20, loss: 0.01 }, true],
];

describe.each(networks)('on a %s network', (_name, conditions, ordered) => {
  test('own moves show at once, are predicted correctly, and others move smoothly', async () => {
    const world = new World();
    const one = world.join({ conditions, ordered });
    const two = world.join({ conditions, ordered });
    await world.run(5000);
    expect([one.client.status.state, two.client.status.state]).toEqual(['connected', 'connected']);

    // The answer to a key press takes one or two ticks, not a round trip.
    const own = () => one.client.view().get(one.client.playerId)?.x ?? Number.NaN;
    const start = own();
    one.client.input = { x: 1 };
    await world.run(80);
    expect(own()).toBeGreaterThan(start);
    await world.run(1000);

    // At a constant speed, every frame should move by the same distance on both screens.
    const seen = () => two.client.view().get(one.client.playerId)?.x ?? Number.NaN;
    const steps: { own: number[]; seen: number[] } = { own: [], seen: [] };
    let last = { own: own(), seen: seen() };
    await world.run(20_000, () => {
      const next = { own: own(), seen: seen() };
      steps.own.push(next.own - last.own);
      steps.seen.push(next.seen - last.seen);
      last = next;
    });
    const expected = 6 * 0.016;
    for (const values of Object.values(steps)) {
      const uneven = values.filter((step) => Math.abs(step - expected) > expected * 0.35);
      expect(uneven.length / values.length).toBeLessThan(ordered ? 0.1 : 0.03);
      expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    }

    // Changing direction all the time is the hard case for prediction.
    const before = one.client.stats.corrections;
    for (let i = 0; i < 60; i++) {
      one.client.input = { x: Math.round(world.random() * 20 - 10) / 10 };
      await world.run(200);
    }
    const corrections = one.client.stats.corrections - before;
    expect(corrections).toBeLessThanOrEqual(ordered ? 12 : 6);

    // Everybody ends up in the same place, exactly.
    one.client.input = { x: 0 };
    await world.run(3000);
    const truth = world.host.entities.get(one.client.playerId)?.x;
    expect(own()).toBe(truth);
    expect(seen()).toBe(truth);
    expect(world.host.playerIds).toHaveLength(2);
  });
});

test('lost input packets rarely matter, because the next one repeats them', async () => {
  const world = new World();
  const { client } = world.join({ conditions: { latencyMs: 50, loss: 0.2 } });
  await world.run(5000);
  const before = client.stats.corrections;
  for (let i = 0; i < 200; i++) {
    client.input = { x: i % 2 };
    await world.run(200);
  }
  expect(client.stats.corrections - before).toBeLessThan(15); // about 40 without repeats
});

test('statistics reflect the network', async () => {
  const world = new World();
  const { client } = world.join({ conditions: { latencyMs: 50, loss: 0.1 } });
  await world.run(20_000);
  const { roundTripMs, snapshotsLost, snapshotsReceived, bytesIn, bytesOut } = client.stats;
  expect(roundTripMs).toBeGreaterThan(95);
  expect(roundTripMs).toBeLessThan(115);
  expect(snapshotsLost / (snapshotsLost + snapshotsReceived)).toBeCloseTo(0.1, 1);
  // An idle player costs well under 1 kB/s each way.
  expect(bytesIn / 20).toBeLessThan(500);
  expect(bytesOut / 20).toBeLessThan(500);
});

test('clocks that run at different speeds stay in step', async () => {
  const world = new World();
  const fast = world.join({ clockSpeed: 1.002 });
  const slow = world.join({ clockSpeed: 0.998 });
  await world.run(120_000);
  for (const { client } of [fast, slow]) {
    expect(client.stats.inputLead).toBeGreaterThanOrEqual(1);
    expect(client.stats.inputLead).toBeLessThanOrEqual(4);
  }
});

test('adapts when the latency changes during the game', async () => {
  const world = new World();
  const conditions = { latencyMs: 20 };
  const full = Object.assign(conditions, { jitterMs: 0, loss: 0, duplicates: 0 });
  const [near, far] = createLoopback(world.schedule, false);
  world.host.accept(far);
  const transport = withConditions(near, full, { ...world, now: () => world.now });
  const client = new NetClient(game, async () => transport, {
    now: () => world.now,
    random: world.random,
  });
  const frame = () => client.update();
  const run = async (ms: number) => {
    for (let i = 0; i < ms / 4; i++) {
      await world.run(4);
      frame();
    }
  };
  await run(3000);
  full.latencyMs = 200;
  await run(5000);
  const before = client.stats.corrections;
  client.input = { x: 1 };
  await run(2000);
  expect(client.stats.corrections).toBe(before);
  full.latencyMs = 20;
  await run(20_000);
  expect(client.stats.inputLead).toBeLessThanOrEqual(6);
  expect(client.stats.roundTripMs).toBeLessThan(60);
});

test('messages arrive once and in order on a bad network', async () => {
  const world = new World();
  const conditions = { latencyMs: 80, jitterMs: 80, loss: 0.3, duplicates: 0.3 };
  const { client, messages } = world.join({ conditions });
  expect(client.send('too early')).toBe(false);
  await world.run(3000);
  const sent = Array.from({ length: 20 }, (_, i) => `message ${i}`);
  for (const text of sent) {
    expect(client.send(text)).toBe(true);
    world.host.broadcast(text);
  }
  await world.run(10_000);
  expect(world.received).toEqual(sent.map((text) => [client.playerId, text]));
  expect(messages).toEqual(sent);
});

describe('connection problems', () => {
  test('a cut connection resumes as the same player in the same place', async () => {
    const world = new World();
    const { client, cut, statuses } = world.join({ conditions: { latencyMs: 30 } });
    await world.run(1000);
    const id = client.playerId;
    client.input = { x: 1 };
    await world.run(2000);
    client.input = { x: 0 };
    await world.run(1000);
    const x = client.view().get(id)?.x;

    world.reachable = false;
    cut();
    await world.run(3000);
    expect(client.status.state).toBe('reconnecting');
    world.reachable = true;
    await world.run(5000);

    expect(statuses.map(({ state }) => state)).toEqual(['connected', 'reconnecting', 'connected']);
    expect(client.playerId).toBe(id);
    expect(client.view().get(id)?.x).toBe(x);
  });

  test('silence is noticed on both sides and recovered from', async () => {
    const world = new World();
    const { client } = world.join();
    await world.run(1000);
    const id = client.playerId;
    world.blackout = true;
    await world.run(6000);
    expect(client.status.state).toBe('reconnecting');
    world.blackout = false;
    await world.run(8000);
    expect(client.status.state).toBe('connected');
    expect(client.playerId).toBe(id);
  });

  test('a player who does not come back is removed, and the client gives up', async () => {
    const world = new World();
    const { client, cut } = world.join();
    await world.run(1000);
    world.reachable = false;
    cut();
    world.blackout = true;
    await world.run(20_000);
    expect(world.host.playerIds).toEqual([]);
    expect(world.host.isEmpty).toBe(true);
    await world.run(20_000);
    expect(client.status).toEqual({ state: 'ended', reason: 'Could not connect' });
  });

  test('leaving on purpose takes effect at once', async () => {
    const world = new World();
    const { client } = world.join();
    await world.run(1000);
    client.close();
    await world.run(100);
    expect(world.host.isEmpty).toBe(true);
    expect(client.status.state).toBe('ended');
  });

  test('a client that was asleep catches up without a burst of ticks', async () => {
    const world = new World();
    const { client } = world.join();
    await world.run(1000);
    world.host.update();
    world.now += 3000; // both sides stall, like a suspended process
    await world.run(3000);
    expect(client.status.state).toBe('connected');
    expect(client.stats.inputLead).toBeGreaterThanOrEqual(1);
  });
});

describe('refusals', () => {
  test('a different version of the game', async () => {
    const world = new World();
    const other = {
      ...game,
      clientMessage: oneOf('a', 'b') as unknown as TestGame['clientMessage'],
    };
    const { client } = world.join({ game: other });
    await world.run(500);
    expect(client.status).toMatchObject({ state: 'ended', reason: /different versions/ });
  });

  test('a full room', async () => {
    const world = new World(game, { maxPlayers: 1 });
    world.join();
    await world.run(500);
    const { client } = world.join();
    await world.run(500);
    expect(client.status).toMatchObject({ state: 'ended', reason: /full/ });
  });

  test('garbage, floods and silence only hurt the sender', async () => {
    const world = new World();
    const good = world.join();
    await world.run(500);

    const closed: string[] = [];
    const attack = (name: string) => {
      const transport = world.connect();
      transport.onClose = () => closed.push(name);
      return transport;
    };
    const garbage = attack('garbage');
    for (let i = 0; i < 50; i++) {
      const bytes = Uint8Array.from({ length: 1 + (i % 40) }, () => world.random() * 256);
      garbage.send(bytes, true);
    }
    attack('huge').send(new Uint8Array(100_000), true);
    const flood = attack('flood');
    for (let i = 0; i < 5000; i++) flood.send(new Uint8Array(4), false);
    attack('silent');

    await world.run(6000);
    expect(closed.sort()).toEqual(['flood', 'garbage', 'huge', 'silent']);
    expect(good.client.status.state).toBe('connected');
    expect(world.host.playerIds).toEqual([good.client.playerId]);
  });
});

test('a client that cannot keep up gets fewer snapshots, then is dropped', async () => {
  const world = new World();
  const [near, far] = createLoopback(world.schedule);
  let buffered = 0;
  let snapshots = 0;
  const slow = Object.defineProperty(far, 'bufferedBytes', { get: () => buffered });
  world.host.accept(slow);
  const client = new NetClient(game, async () => near, {
    now: () => world.now,
    random: world.random,
  });
  const run = (ms: number) => world.run(ms, () => client.update());
  await run(1000);
  snapshots = client.stats.snapshotsReceived;
  expect(snapshots).toBeGreaterThan(10);
  buffered = 100_000;
  await run(1000);
  expect(client.stats.snapshotsReceived - snapshots).toBeLessThan(3);
  buffered = 2_000_000;
  await run(100);
  expect(client.status.state).toBe('reconnecting');
});
