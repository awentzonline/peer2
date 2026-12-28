import { type ClientStatus, type Connect, NetClient } from './client.ts';
import { quantized, string, struct } from './codec.ts';
import type { Game } from './game.ts';
import { NetHost } from './host.ts';
import {
  createLoopback,
  type NetworkConditions,
  type Transport,
  withConditions,
} from './transport.ts';

// Test support: a small game, and a network that only exists on a virtual clock.

export interface Input {
  x: number;
}
export interface Body {
  x: number;
  speed: number;
}
export type TestGame = Game<Input, Body, string, string>;

/** Players speed up and slow down along a line. */
export const game: TestGame = {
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
export class World {
  now = 0;
  #tasks: { at: number; order: number; task: () => void }[] = [];
  #order = 0;
  #seed = 7;
  readonly #updates: (() => void)[] = [];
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
      connect?: Connect<Body>;
    } = {},
  ) {
    const statuses: ClientStatus[] = [];
    const messages: string[] = [];
    let transport: Transport | undefined;
    const client = new NetClient(
      options.game ?? game,
      options.connect ??
        (async () => {
          if (!this.reachable) throw new Error('unreachable');
          transport = this.connect(options.conditions, options.ordered);
          return transport;
        }),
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
