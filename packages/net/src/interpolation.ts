import type { Entities, Game } from './game.ts';
import { clamp, RecentSamples } from './timing.ts';

/** Never fall further behind than this, however bad the connection is. */
const MAX_DELAY_TICKS = 30;

interface Snapshot<E> {
  tick: number;
  entities: Entities<E>;
}

/**
 * Shows other players smoothly by drawing them slightly in the past, between two snapshots
 * that have both arrived. The delay adapts to how irregularly snapshots arrive.
 */
export class Interpolation<I, E, C, H> {
  readonly #game: Game<I, E, C, H>;
  readonly #ticksPerMs: number;
  /** Per snapshot: its tick minus the local time in ticks. Late arrivals are lower. */
  readonly #offsets = new RecentSamples(60);
  #snapshots: Snapshot<E>[] = [];
  #offset: number | undefined;
  #updatedAt = 0;

  constructor(game: Game<I, E, C, H>) {
    this.#game = game;
    this.#ticksPerMs = game.tickRate / 1000;
  }

  add(snapshot: Snapshot<E>, now: number): void {
    this.#snapshots.push(snapshot);
    if (this.#snapshots.length > 2 * MAX_DELAY_TICKS) this.#snapshots.shift();
    this.#offsets.add(snapshot.tick - now * this.#ticksPerMs);
  }

  /** How far behind the newest snapshots the picture is. */
  delayMs(now: number): number {
    const newest = this.#offsets.percentile(1);
    return Math.max(0, newest - this.#update(now)) / this.#ticksPerMs;
  }

  at(now: number): Entities<E> {
    const tick = now * this.#ticksPerMs + this.#update(now);
    // Keep the last snapshot at or before `tick`, and everything after it.
    while (this.#snapshots.length > 1 && (this.#snapshots[1]?.tick ?? 0) <= tick) {
      this.#snapshots.shift();
    }
    const [from, to] = this.#snapshots;
    if (!from) return new Map();
    if (!to || tick <= from.tick) return from.entities;

    const t = (tick - from.tick) / (to.tick - from.tick);
    const result = new Map<number, E>();
    for (const [id, entity] of from.entities) {
      const next = to.entities.get(id);
      result.set(id, next === undefined ? entity : this.#game.interpolate(entity, next, t));
    }
    return result;
  }

  /** Moves the drawing clock towards its target slowly enough that nobody notices. */
  #update(now: number): number {
    const best = this.#offsets.percentile(1);
    // One interval to have a snapshot on each side, and one more to survive a lost one.
    const delay = 2 * this.#game.snapshotInterval;
    const target = Math.max(this.#offsets.percentile(0.05) - delay, best - MAX_DELAY_TICKS);
    const elapsed = (now - this.#updatedAt) * this.#ticksPerMs;
    this.#updatedAt = now;
    if (this.#offset === undefined || Math.abs(target - this.#offset) > MAX_DELAY_TICKS) {
      this.#offset = target;
    } else {
      this.#offset += clamp(target - this.#offset, -0.1 * elapsed, 0.1 * elapsed);
    }
    return this.#offset;
  }
}
