import { type BitReader, DecodeError } from './bits.ts';
import type { Entities, Game } from './game.ts';
import { Interpolation } from './interpolation.ts';
import { MAX_REPLAY, Prediction } from './prediction.ts';
import {
  createProtocol,
  type Handover,
  INPUT_REDUNDANCY,
  MAX_BASE_AGE,
  type Protocol,
  type Roster,
  type SnapshotHeader,
} from './protocol.ts';
import { clamp, RecentSamples } from './timing.ts';
import type { Transport } from './transport.ts';

/** Throw this from `connect` when trying again cannot help. */
export class GameOverError extends Error {
  override name = 'GameOverError';
}

export type ClientStatus =
  { state: 'connecting' | 'connected' | 'reconnecting' } | { state: 'ended'; reason: string };

export interface ClientOptions<HostMessage> {
  /** Milliseconds from any starting point; must never go back. */
  now: () => number;
  /** From 0 to 1; spreads out reconnects, so that they do not all arrive at once. */
  random: () => number;
  onStatus?: (status: ClientStatus) => void;
  onMessage?: (message: HostMessage) => void;
  /** Silence after which the connection counts as lost. */
  timeoutMs?: number;
  /** How long to keep trying to reconnect. */
  giveUpMs?: number;
}

export interface ClientStats {
  roundTripMs: number;
  /** How far in the past other players are drawn. */
  interpolationMs: number;
  /** How many ticks early inputs reach the host. */
  inputLead: number;
  snapshotsReceived: number;
  snapshotsLost: number;
  /** Wrong predictions that had to be corrected. */
  corrections: number;
  bytesIn: number;
  bytesOut: number;
}

interface Connection<E> {
  transport: Transport;
  /** Received snapshots that the host may use as a base. */
  bases: Map<number, Entities<E>>;
  lastTick: number;
  lastHeard: number;
  helloAt: number;
}

/**
 * Opens a connection. `handover` is what this client knows about the game it was in, if that is
 * enough to continue it: when the host is gone, the function may start a new one from it.
 */
export type Connect<E> = (handover: Handover<E> | undefined) => Promise<Transport>;

/** Inputs should arrive this many ticks early: enough to survive the loss of one packet. */
const TARGET_LEAD = 2;

/**
 * One player's side of the game: sends inputs, predicts, interpolates and reconnects.
 * Set `input` whenever it changes, call `update()` at least once per tick (also while the page
 * is hidden, or the host will drop the player) and draw `view()` every frame.
 */
export class NetClient<I, E, C, H> {
  /** What the player is doing now. */
  input: I;
  readonly #game: Game<I, E, C, H>;
  readonly #connect: Connect<E>;
  readonly #options: Required<Omit<ClientOptions<H>, 'onStatus' | 'onMessage'>> & ClientOptions<H>;
  readonly #protocol: Protocol<I, E, C, H>;
  readonly #tickMs: number;

  #status: ClientStatus = { state: 'connecting' };
  #connection: Connection<E> | undefined;
  #attempting = false;
  #failures = 0;
  #retryAt = 0;
  #lostAt: number;

  #playerId = 0;
  #token = '';
  #prediction: Prediction<I, E, C, H> | undefined;
  #interpolation: Interpolation<I, E, C, H>;
  /** The last picture, shown from losing a connection until the next one brings a snapshot. */
  #frozen: Entities<E> | undefined;
  #latest: { tick: number; entities: Entities<E> } | undefined;
  #roster: Roster | undefined;

  /** The local tick, running ahead of the host's; #tick is the last one that was simulated. */
  #clock = 0;
  #clockRate = 1;
  #tick = 0;
  #updatedAt: number;

  #seq = 0;
  #sentAt = new Map<number, number>();
  #recentInputs: I[] = [];
  readonly #leads = new RecentSamples(30);
  /** Leads of inputs sent before this one say nothing about the current clock. */
  #clockSetAtSeq = 0;
  readonly #stats: ClientStats = {
    roundTripMs: 0,
    interpolationMs: 0,
    inputLead: 0,
    snapshotsReceived: 0,
    snapshotsLost: 0,
    corrections: 0,
    bytesIn: 0,
    bytesOut: 0,
  };

  /** `connect` opens a new connection; it is called again for every reconnect. */
  constructor(game: Game<I, E, C, H>, connect: Connect<E>, options: ClientOptions<H>) {
    this.input = game.neutralInput;
    this.#game = game;
    this.#connect = connect;
    this.#options = { timeoutMs: 5000, giveUpMs: 30_000, ...options };
    this.#protocol = createProtocol(game);
    this.#tickMs = 1000 / game.tickRate;
    this.#interpolation = new Interpolation(game);
    this.#updatedAt = this.#lostAt = options.now();
  }

  get status(): ClientStatus {
    return this.#status;
  }

  /** 0 until the first connection. */
  get playerId(): number {
    return this.#playerId;
  }

  get stats(): Readonly<ClientStats> {
    return {
      ...this.#stats,
      interpolationMs: this.#interpolation.delayMs(this.#options.now()),
      corrections: this.#stats.corrections + (this.#prediction?.corrections ?? 0),
    };
  }

  /** Reliable and in order. Returns false, and drops the message, while not connected. */
  send(message: C): boolean {
    if (this.#status.state !== 'connected') return false;
    this.#transmit(this.#protocol.toHost.encodeReliable({ t: 'message', body: message }), true);
    return true;
  }

  /** Leaves the game for good. */
  close(): void {
    this.#end('You left the game');
  }

  update(): void {
    const now = this.#options.now();
    const elapsed = (now - this.#updatedAt) / this.#tickMs;
    this.#updatedAt = now;
    if (this.#status.state === 'ended') return;

    const connection = this.#connection;
    if (!connection) return this.#reconnect(now);
    if (now - connection.lastHeard > this.#options.timeoutMs) return this.#lost(false);
    if (this.#status.state !== 'connected') return;

    this.#clock += elapsed * this.#clockRate;
    // After a long stall (a sleeping laptop, say), skip the lost ticks.
    if (this.#clock - this.#tick > INPUT_REDUNDANCY + 1) this.#setClock(this.#clock);
    while (this.#tick + 1 <= this.#clock) this.#runTick(connection, now);
  }

  /** The world as it should be drawn right now. */
  view(): Entities<E> {
    this.update();
    return this.#frozen ?? this.#draw();
  }

  #draw(): Entities<E> {
    const others = this.#interpolation.at(this.#updatedAt);
    return this.#prediction?.applyTo(others, clamp(this.#clock - this.#tick, 0, 1)) ?? others;
  }

  // ---- Ticks ----

  #runTick(connection: Connection<E>, now: number): void {
    this.#tick++;
    const input = this.#game.input.round(this.input);
    this.#prediction?.advance(this.#tick, input);

    this.#recentInputs.push(input);
    if (this.#recentInputs.length > INPUT_REDUNDANCY) this.#recentInputs.shift();
    this.#seq++;
    this.#sentAt.set(this.#seq, now);
    this.#sentAt.delete(this.#seq - 10 * this.#game.tickRate);
    const packet = this.#protocol.toHost.encodeUnreliable({
      seq: this.#seq,
      ackTick: connection.lastTick,
      tick: this.#tick,
      inputs: this.#recentInputs,
    });
    this.#transmit(packet, false);
  }

  #setClock(tick: number): void {
    this.#clock = tick;
    this.#tick = Math.floor(tick);
    this.#clockRate = 1;
    this.#clockSetAtSeq = this.#seq;
    this.#leads.clear();
    // These belonged to other ticks.
    this.#recentInputs = [];
  }

  /**
   * Keeps inputs arriving just in time. The host reports how early they were; run slightly
   * faster or slower until even the late ones make it.
   */
  #steerClock(header: SnapshotHeader): void {
    if (header.inputSeq <= this.#clockSetAtSeq) return;
    this.#leads.add(header.inputLead);
    const lead = this.#leads.percentile(0.05);
    this.#stats.inputLead = lead;
    const error = TARGET_LEAD - lead;
    if (this.#leads.count >= 5 && (error > 4 || error < -MAX_REPLAY / 4)) {
      this.#setClock(this.#clock + error);
    } else {
      this.#clockRate = 1 + clamp(error * 0.01, -0.05, 0.05);
    }
  }

  // ---- Receiving ----

  #receive(connection: Connection<E>, bytes: Uint8Array): void {
    if (connection !== this.#connection) return;
    const now = this.#options.now();
    connection.lastHeard = now;
    this.#stats.bytesIn += bytes.length;
    try {
      const packet = this.#protocol.toClient.decode(bytes);
      if (packet.unreliable) {
        this.#receiveSnapshot(connection, packet.unreliable, packet.reader, now);
      } else if (packet.reliable.t === 'welcome') {
        this.#welcomed(connection, packet.reliable, now);
      } else if (packet.reliable.t === 'message') {
        this.#options.onMessage?.(packet.reliable.body as H);
      } else if (packet.reliable.t === 'roster') {
        this.#roster = packet.reliable;
      } else {
        this.#end(packet.reliable.reason);
      }
    } catch (error) {
      if (!(error instanceof DecodeError)) throw error;
      this.#end('The host sent invalid data');
    }
  }

  #welcomed(
    connection: Connection<E>,
    welcome: { playerId: number; token: string; tick: number },
    now: number,
  ): void {
    this.#stats.corrections += this.#prediction?.corrections ?? 0;
    this.#prediction = new Prediction(this.#game, welcome.playerId);
    this.#interpolation = new Interpolation(this.#game);
    this.#playerId = welcome.playerId;
    this.#token = welcome.token;
    this.#failures = 0;
    // The host has moved on while the welcome travelled, and will again for our reply.
    const roundTrip = now - connection.helloAt;
    this.#stats.roundTripMs = roundTrip;
    this.#setClock(welcome.tick + Math.ceil(roundTrip / this.#tickMs) + TARGET_LEAD);
    this.#setStatus({ state: 'connected' });
  }

  #receiveSnapshot(
    connection: Connection<E>,
    header: SnapshotHeader,
    reader: BitReader,
    now: number,
  ): void {
    // Unreliable packets can overtake the welcome, each other, and themselves.
    if (this.#status.state !== 'connected' || header.tick <= connection.lastTick) return;
    const base = connection.bases.get(header.tick - header.baseAge);
    if (header.baseAge > 0 && !base) return;
    const entities = this.#protocol.readEntities(reader, header.baseAge > 0 ? base : undefined);

    this.#stats.snapshotsReceived++;
    if (connection.lastTick > 0) {
      const steps = (header.tick - connection.lastTick) / this.#game.snapshotInterval;
      this.#stats.snapshotsLost += Math.max(0, Math.round(steps) - 1);
    }
    connection.lastTick = header.tick;
    this.#latest = { tick: header.tick, entities };
    this.#frozen = undefined;
    connection.bases.set(header.tick, entities);
    for (const tick of connection.bases.keys()) {
      if (tick < header.tick - MAX_BASE_AGE) connection.bases.delete(tick);
    }

    const sentAt = this.#sentAt.get(header.inputSeq);
    if (sentAt !== undefined) {
      const sample = Math.max(0, now - sentAt - header.inputAgeMs);
      this.#stats.roundTripMs += (sample - this.#stats.roundTripMs) * 0.1;
    }
    this.#steerClock(header);
    if (this.#tick <= header.tick) this.#setClock(header.tick + TARGET_LEAD);
    this.#prediction?.reconcile(header.tick, entities, this.#tick);
    this.#interpolation.add({ tick: header.tick, entities }, now);
  }

  #transmit(packet: Uint8Array<ArrayBuffer>, reliable: boolean): void {
    this.#stats.bytesOut += packet.length;
    this.#connection?.transport.send(packet, reliable);
  }

  // ---- Connection ----

  #reconnect(now: number): void {
    if (this.#attempting || now < this.#retryAt) return;
    if (now - this.#lostAt > this.#options.giveUpMs) return this.#end('Could not connect');
    this.#attempting = true;
    const handover = this.#roster && this.#latest && { ...this.#roster, ...this.#latest };
    this.#connect(handover).then(
      (transport) => {
        this.#attempting = false;
        if (this.#status.state === 'ended') return transport.close(true);
        this.#connected(transport);
      },
      (error: unknown) => {
        this.#attempting = false;
        if (error instanceof GameOverError) this.#end(error.message);
        else this.#scheduleRetry();
      },
    );
  }

  #connected(transport: Transport): void {
    const now = this.#options.now();
    const connection: Connection<E> = {
      transport,
      bases: new Map(),
      lastTick: 0,
      lastHeard: now,
      helloAt: now,
    };
    this.#connection = connection;
    this.#seq = 0;
    this.#sentAt.clear();
    transport.onPacket = (packet) => this.#receive(connection, packet);
    transport.onClose = () => {
      if (connection === this.#connection) this.#lost(true);
    };
    const { version } = this.#protocol;
    this.#transmit(
      this.#protocol.toHost.encodeReliable({ t: 'hello', version, token: this.#token }),
      true,
    );
  }

  #lost(closed: boolean): void {
    if (!closed) this.#connection?.transport.close(false);
    this.#connection = undefined;
    if (this.#status.state === 'connected') {
      this.#lostAt = this.#options.now();
      this.#frozen ??= this.#draw();
      this.#setStatus({ state: 'reconnecting' });
    }
    this.#scheduleRetry();
  }

  #scheduleRetry(): void {
    // The first retry is immediate; then wait 0.5 s, 1 s, 2 s and at most 4 s, give or take.
    const wait = this.#failures === 0 ? 0 : Math.min(4000, 250 * 2 ** this.#failures);
    this.#failures++;
    this.#retryAt = this.#options.now() + wait * (0.5 + this.#options.random());
  }

  #end(reason: string): void {
    if (this.#status.state === 'ended') return;
    this.#connection?.transport.close(true);
    this.#connection = undefined;
    this.#setStatus({ state: 'ended', reason });
  }

  #setStatus(status: ClientStatus): void {
    this.#status = status;
    this.#options.onStatus?.(status);
  }
}
