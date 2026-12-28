import { advance, type Entities, FIRST_WORLD_ENTITY, type Game } from './game.ts';
import {
  createProtocol,
  type Handover,
  INPUT_REDUNDANCY,
  MAX_BASE_AGE,
  MAX_LEAD,
  type Protocol,
} from './protocol.ts';
import { sha256 } from './sha256.ts';
import type { Transport } from './transport.ts';

export interface HostOptions<ClientMessage, Entity = never> {
  /** Milliseconds from any starting point; must never go back. */
  now: () => number;
  /** Must be unguessable: whoever has a player's token can take that player over. */
  createToken: () => string;
  onMessage?: (playerId: number, message: ClientMessage) => void;
  maxPlayers?: number;
  /** Silence after which a connection counts as lost. */
  timeoutMs?: number;
  /** How long a player who lost the connection stays in the world, able to come back. */
  resumeMs?: number;
  /** Keep clients ready to take over as the host. For p2p; at most 1023 players. */
  migratable?: boolean;
  /**
   * Continue the game of a host that is gone. `hostLeft` means that its player is gone as well;
   * the others have `resumeMs` to connect, and stay the same players.
   */
  resume?: { handover: Handover<Entity>; hostLeft: boolean };
}

interface Peer<I> {
  transport: Transport;
  local: boolean;
  player: Player<I> | null;
  lastHeard: number;
  /** Packets this peer may still send; refills over time. */
  allowance: number;
  allowanceAt: number;
  ackTick: number;
  inputSeq: number;
  inputAt: number;
  inputLead: number;
}

interface Player<I> {
  id: number;
  tokenHash: Uint8Array;
  /** Null while the connection is lost. */
  peer: Peer<I> | null;
  lostAt: number;
  /** Inputs for ticks that have not run yet. */
  inputs: Map<number, I>;
  lastInput: I;
  missedInputs: number;
}

/** Without new inputs, a player keeps doing the same thing for this many ticks. */
const MAX_REPEATED_INPUTS = 10;
/** Inputs further ahead than this are ignored, so that nobody can fill the memory. */
const MAX_INPUT_LEAD = 120;
/** Skip snapshots for a client that cannot keep up; the next one covers everything anyway. */
const CONGESTED_BYTES = 16 * 1024;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const MAX_PACKET_BYTES = 16 * 1024;

/**
 * The authority for one world. It accepts players over any mix of transports, runs the game at
 * a fixed rate and sends each client what changed since the last snapshot it confirmed.
 * Call `update()` often, at least once per tick.
 */
export class NetHost<I, E, C, H> {
  readonly #game: Game<I, E, C, H>;
  readonly #options: HostOptions<C, E> &
    Required<Pick<HostOptions<C>, 'maxPlayers' | 'timeoutMs' | 'resumeMs'>>;
  readonly #protocol: Protocol<I, E, C, H>;
  readonly #tickMs: number;
  readonly #peers = new Set<Peer<I>>();
  readonly #players = new Map<number, Player<I>>();
  /** Recent worlds by tick: the possible bases for deltas. Never mutated. */
  readonly #history = new Map<number, Entities<E>>();
  #entities: Entities<E> = new Map();
  #tick = 0;
  #nextTickAt: number;
  #nextPlayerId = 1;
  #hostPlayerId = 0;
  #closed = false;

  constructor(game: Game<I, E, C, H>, options: HostOptions<C, E>) {
    this.#game = game;
    this.#options = { maxPlayers: 16, timeoutMs: 5000, resumeMs: 10_000, ...options };
    this.#protocol = createProtocol(game);
    this.#tickMs = 1000 / game.tickRate;
    this.#nextTickAt = options.now() + this.#tickMs;
    if (options.resume) this.#resume(options.resume.handover, options.resume.hostLeft);
  }

  get tick(): number {
    return this.#tick;
  }

  get entities(): Entities<E> {
    return this.#entities;
  }

  /** Players in the world, including those that may still reconnect. */
  get playerIds(): number[] {
    return [...this.#players.keys()];
  }

  /** Players with a working connection. */
  get connectedCount(): number {
    let count = 0;
    for (const player of this.#players.values()) if (player.peer) count++;
    return count;
  }

  /** True if nobody is connected, connecting or able to reconnect. */
  get isEmpty(): boolean {
    return this.#peers.size === 0 && this.#players.size === 0;
  }

  /** Changes the world from outside `step`, for example to start a new round. */
  setEntities(entities: Entities<E>): void {
    this.#entities = entities;
  }

  /** `local` marks the player who runs this host, and disappears together with it. */
  accept(transport: Transport, { local = false } = {}): void {
    if (this.#closed) return transport.close(true);
    const now = this.#options.now();
    const peer: Peer<I> = {
      transport,
      local,
      player: null,
      lastHeard: now,
      allowance: this.#maxAllowance,
      allowanceAt: now,
      ackTick: 0,
      inputSeq: 0,
      inputAt: 0,
      inputLead: 0,
    };
    this.#peers.add(peer);
    transport.onPacket = (packet) => this.#receive(peer, packet);
    transport.onClose = (left) => this.#disconnected(peer, left);
  }

  /** Returns false if the player is not connected right now. */
  send(playerId: number, message: H): boolean {
    const peer = this.#players.get(playerId)?.peer;
    if (!peer) return false;
    this.#sendReliable(peer, { t: 'message', body: message });
    return true;
  }

  broadcast(message: H): void {
    for (const id of this.#players.keys()) this.send(id, message);
  }

  kick(playerId: number, reason: string): void {
    const player = this.#players.get(playerId);
    if (!player) return;
    if (player.peer) this.#reject(player.peer, reason);
    this.#remove(player);
  }

  /** Stops, but lets the others go on: to them it is a lost connection, not the end. */
  release(): void {
    this.#closed = true;
    for (const peer of this.#peers) peer.transport.close(false);
    this.#peers.clear();
    this.#players.clear();
  }

  /** Ends the game for everybody. */
  close(): void {
    this.#closed = true;
    for (const peer of [...this.#peers]) this.#reject(peer, 'The host closed the game');
    this.#players.clear();
  }

  update(): void {
    if (this.#closed) return;
    const now = this.#options.now();
    this.#dropSilent(now);
    // After a long stall, skip the lost time instead of running a burst of ticks.
    if (now - this.#nextTickAt > 5 * this.#tickMs) this.#nextTickAt = now;
    while (now >= this.#nextTickAt) {
      this.#nextTickAt += this.#tickMs;
      this.#runTick(now);
    }
  }

  // ---- Simulation ----

  #runTick(now: number): void {
    this.#tick++;
    const inputs = new Map<number, I>();
    for (const player of this.#players.values()) inputs.set(player.id, this.#takeInput(player));
    this.#entities = advance(this.#game, this.#entities, inputs, this.#tick);

    if (this.#tick % this.#game.snapshotInterval !== 0) return;
    this.#history.set(this.#tick, this.#entities);
    for (const tick of this.#history.keys()) {
      if (tick < this.#tick - MAX_BASE_AGE) this.#history.delete(tick);
    }
    this.#sendSnapshots(now);
  }

  #takeInput(player: Player<I>): I {
    const input = player.inputs.get(this.#tick);
    player.inputs.delete(this.#tick);
    if (input !== undefined) {
      player.lastInput = input;
      player.missedInputs = 0;
    } else if (++player.missedInputs > MAX_REPEATED_INPUTS) {
      player.lastInput = this.#game.neutralInput;
    }
    return player.lastInput;
  }

  #sendSnapshots(now: number): void {
    const bodies = new Map<number, Uint8Array>();
    for (const peer of [...this.#peers]) {
      if (!peer.player) continue;
      const { bufferedBytes } = peer.transport;
      if (bufferedBytes > MAX_BUFFERED_BYTES) {
        this.#drop(peer);
        continue;
      }
      if (bufferedBytes > CONGESTED_BYTES) continue;

      const base = this.#history.get(peer.ackTick);
      const baseTick = base ? peer.ackTick : 0;
      let body = bodies.get(baseTick);
      if (!body) {
        body = this.#protocol.encodeEntities(base, this.#entities);
        bodies.set(baseTick, body);
      }
      const header = {
        tick: this.#tick,
        baseAge: base ? this.#tick - baseTick : 0,
        inputSeq: peer.inputSeq,
        inputAgeMs: Math.max(0, Math.round(now - peer.inputAt)),
        inputLead: peer.inputLead,
      };
      peer.transport.send(this.#protocol.toClient.encodeSnapshot(header, body), false);
    }
  }

  // ---- Connections ----

  #receive(peer: Peer<I>, bytes: Uint8Array): void {
    if (!this.#peers.has(peer)) return;
    const now = this.#options.now();
    peer.lastHeard = now;
    if (bytes.length > MAX_PACKET_BYTES || !this.#withinRate(peer, now)) {
      return this.#kickPeer(peer, 'Too much traffic');
    }

    let packet: ReturnType<Protocol<I, E, C, H>['toHost']['decode']>;
    try {
      packet = this.#protocol.toHost.decode(bytes);
      packet.reader?.end();
    } catch {
      // The version was checked in `hello`, so this is an attack or a bug, never bad luck.
      return this.#kickPeer(peer, 'Invalid data');
    }

    if (packet.unreliable) {
      if (peer.player) this.#receiveInputs(peer, peer.player, packet.unreliable, now);
    } else if (packet.reliable.t === 'hello') {
      if (!peer.player) this.#welcome(peer, packet.reliable);
    } else if (peer.player) {
      this.#options.onMessage?.(peer.player.id, packet.reliable.body as C);
    }
  }

  #receiveInputs(
    peer: Peer<I>,
    player: Player<I>,
    packet: { seq: number; ackTick: number; tick: number; inputs: readonly I[] },
    now: number,
  ): void {
    if (packet.seq <= peer.inputSeq) return; // late or repeated: a newer one had it all
    peer.inputSeq = packet.seq;
    peer.inputAt = now;
    peer.ackTick = Math.max(peer.ackTick, packet.ackTick);
    peer.inputLead = Math.max(-MAX_LEAD, Math.min(MAX_LEAD, packet.tick - this.#tick));

    packet.inputs.forEach((input, i) => {
      const tick = packet.tick - (packet.inputs.length - 1 - i);
      if (tick > this.#tick && tick <= this.#tick + MAX_INPUT_LEAD) player.inputs.set(tick, input);
    });
    // Too late for its tick, but still the best guess of what the player is doing now.
    const newest = packet.inputs.at(-1);
    if (packet.tick <= this.#tick && newest !== undefined) {
      player.lastInput = newest;
      player.missedInputs = 0;
    }
  }

  #resume(handover: Handover<E>, hostLeft: boolean): void {
    this.#tick = handover.tick;
    this.#nextPlayerId = handover.nextPlayerId;
    for (const { id, tokenHash } of handover.players) {
      if (!hostLeft || id !== handover.hostPlayerId) this.#addPlayer(id, tokenHash);
    }
    // The roster and the snapshot travelled separately, so they can be slightly out of step.
    let entities = handover.entities;
    for (const id of entities.keys()) {
      if (id < FIRST_WORLD_ENTITY && !this.#players.has(id)) {
        entities = this.#game.leave(entities, id);
      }
    }
    for (const id of this.#players.keys()) {
      if (!entities.has(id)) entities = this.#game.join(entities, id);
    }
    this.#entities = entities;
  }

  #addPlayer(id: number, tokenHash: Uint8Array): Player<I> {
    const player: Player<I> = {
      id,
      tokenHash,
      peer: null,
      lostAt: this.#options.now(),
      inputs: new Map(),
      lastInput: this.#game.neutralInput,
      missedInputs: 0,
    };
    this.#players.set(id, player);
    return player;
  }

  #shareRoster(): void {
    if (!this.#options.migratable || this.#closed) return;
    const players = Array.from(this.#players.values(), ({ id, tokenHash }) => ({ id, tokenHash }));
    const roster = {
      t: 'roster' as const,
      players,
      nextPlayerId: this.#nextPlayerId,
      hostPlayerId: this.#hostPlayerId,
    };
    for (const peer of this.#peers) if (peer.player) this.#sendReliable(peer, roster);
  }

  #welcome(peer: Peer<I>, hello: { version: number; token: string }): void {
    if (hello.version !== this.#protocol.version) {
      return this.#kickPeer(peer, 'This client and the host run different versions');
    }
    let { token } = hello;
    const tokenHash = sha256(token);
    let player = [...this.#players.values()].find((other) =>
      other.tokenHash.every((byte, i) => byte === tokenHash[i]),
    );
    if (player) {
      const old = player.peer;
      player.peer = null;
      if (old) this.#drop(old);
      player.inputs.clear();
    } else {
      if (this.#players.size >= this.#options.maxPlayers) {
        return this.#kickPeer(peer, 'This room is full');
      }
      const id = this.#nextPlayerId++;
      token = this.#options.createToken();
      player = this.#addPlayer(id, sha256(token));
      this.#entities = this.#game.join(this.#entities, id);
    }
    player.peer = peer;
    peer.player = player;
    if (peer.local) this.#hostPlayerId = player.id;
    this.#sendReliable(peer, {
      t: 'welcome',
      playerId: player.id,
      token,
      tick: this.#tick,
    });
    this.#shareRoster();
  }

  #disconnected(peer: Peer<I>, left: boolean): void {
    this.#peers.delete(peer);
    const { player } = peer;
    if (player?.peer !== peer && player?.peer !== null) return; // resumed elsewhere already
    if (left) {
      this.#remove(player);
    } else if (player.peer) {
      player.peer = null;
      player.lostAt = this.#options.now();
    }
  }

  #dropSilent(now: number): void {
    const { timeoutMs, resumeMs } = this.#options;
    for (const peer of [...this.#peers]) if (now - peer.lastHeard > timeoutMs) this.#drop(peer);
    for (const player of [...this.#players.values()]) {
      if (!player.peer && now - player.lostAt > resumeMs) this.#remove(player);
    }
  }

  /** Gives up on a connection; the player may come back on another one. */
  #drop(peer: Peer<I>): void {
    peer.transport.close(false);
    this.#disconnected(peer, false);
  }

  /** Ends a connection and its player for good. */
  #kickPeer(peer: Peer<I>, reason: string): void {
    this.#reject(peer, reason);
    if (peer.player) this.#remove(peer.player);
  }

  #reject(peer: Peer<I>, reason: string): void {
    this.#sendReliable(peer, { t: 'rejected', reason });
    this.#peers.delete(peer);
    peer.transport.close(true);
  }

  #remove(player: Player<I>): void {
    if (!this.#players.delete(player.id)) return;
    this.#entities = this.#game.leave(this.#entities, player.id);
    this.#shareRoster();
  }

  #sendReliable(
    peer: Peer<I>,
    packet: Parameters<Protocol<I, E, C, H>['toClient']['encodeReliable']>[0],
  ): void {
    peer.transport.send(this.#protocol.toClient.encodeReliable(packet), true);
  }

  // A stalled connection may deliver seconds of packets at once, so allow bursts.
  get #maxAllowance(): number {
    return this.#game.tickRate * 10 + INPUT_REDUNDANCY;
  }

  #withinRate(peer: Peer<I>, now: number): boolean {
    const refill = ((now - peer.allowanceAt) / 1000) * this.#game.tickRate * 2;
    peer.allowance = Math.min(this.#maxAllowance, peer.allowance + refill) - 1;
    peer.allowanceAt = now;
    return peer.allowance >= 0;
  }
}

/** A game together with how to run a room of it: all that a server or a hosting browser needs. */
export interface HostedGame<Input, Entity, ClientMessage, HostMessage> {
  game: Game<Input, Entity, ClientMessage, HostMessage>;
  /** Adds what the game does with messages, and limits such as the number of players. */
  createHost(
    options: Omit<HostOptions<ClientMessage, Entity>, 'onMessage'>,
  ): NetHost<Input, Entity, ClientMessage, HostMessage>;
}
