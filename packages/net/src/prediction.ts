import { advance, type Entities, type EntityId, type Game } from './game.ts';

/** How long a wrong prediction takes to blend into the right one. */
const BLEND_MS = 150;
/** Never re-run more than this many ticks at once. */
export const MAX_REPLAY = 120;

/**
 * Runs the game ahead of the host, so that the player's own actions show at once. When a
 * snapshot proves a prediction wrong, it starts again from the snapshot, repeats the inputs
 * since then, and blends the picture over instead of jumping.
 */
export class Prediction<I, E, C, H> {
  readonly #game: Game<I, E, C, H>;
  readonly #playerId: number;
  readonly #inputs = new Map<number, I>();
  /** What was predicted for each tick since the last snapshot. */
  readonly #history = new Map<number, Entities<E>>();
  #tick = 0;
  #confirmedInput: I;
  #entities: Entities<E> | undefined;
  /** What to draw at the current and the previous tick. */
  #shown: Entities<E> = new Map();
  #shownBefore: Entities<E> = new Map();
  /** The old, wrong timeline continues while the picture blends over; weight 1 to 0. */
  #old: { entities: Entities<E>; weight: number } | undefined;
  corrections = 0;

  constructor(game: Game<I, E, C, H>, playerId: number) {
    this.#game = game;
    this.#playerId = playerId;
    this.#confirmedInput = game.neutralInput;
  }

  /** Moves on to `tick` with this input. */
  advance(tick: number, input: I): void {
    this.#tick = tick;
    this.#inputs.set(tick, input);
    if (!this.#entities) return;
    this.#entities = this.#step(this.#entities, input, tick);
    this.#history.set(tick, this.#entities);
    if (this.#old) {
      this.#old.entities = this.#step(this.#old.entities, input, tick);
      this.#old.weight -= 1000 / this.#game.tickRate / BLEND_MS;
      if (this.#old.weight <= 0) this.#old = undefined;
    }
    this.#shownBefore = this.#shown;
    this.#shown = this.#blend();
  }

  /** Takes in the host's state at `tick`, while the client itself is at `currentTick`. */
  reconcile(tick: number, truth: Entities<E>, currentTick: number): void {
    const first = this.#entities === undefined;
    const wrong = !first && this.#differs(this.#history.get(tick), truth);
    const jumped = !first && currentTick !== this.#tick; // the client's clock was adjusted
    this.#tick = currentTick;
    for (const inputTick of this.#inputs.keys()) {
      if (inputTick > currentTick) this.#inputs.delete(inputTick);
    }

    for (const [inputTick, input] of [...this.#inputs].sort(([a], [b]) => a - b)) {
      if (inputTick > tick) break;
      this.#confirmedInput = input;
      this.#inputs.delete(inputTick);
    }

    // Always start again from the truth, even if it matches: the replay also brings in what
    // this client could not predict, such as the other players.
    this.#history.clear();
    let entities = truth;
    let input = this.#confirmedInput;
    const start = Math.max(tick, this.#tick - MAX_REPLAY);
    for (let next = start + 1; next <= this.#tick; next++) {
      input = this.#inputs.get(next) ?? input; // the host repeats missing inputs as well
      entities = this.#step(entities, input, next);
      this.#history.set(next, entities);
    }
    this.#entities = entities;

    if (wrong) this.corrections++;
    if (wrong || jumped) {
      this.#old = { entities: this.#shown, weight: 1 };
    }
    this.#shown = this.#blend();
    if (first) this.#shownBefore = this.#shown;
  }

  /** Replaces predicted entities in `entities`; `t` is the progress into the current tick. */
  applyTo(entities: Entities<E>, t: number): Entities<E> {
    const result = new Map(entities);
    for (const [id, entity] of entities) if (this.#isPredicted(id, entity)) result.delete(id);
    for (const [id, entity] of this.#shown) {
      if (!this.#isPredicted(id, entity)) continue;
      const before = this.#shownBefore.get(id);
      result.set(id, before === undefined ? entity : this.#game.interpolate(before, entity, t));
    }
    return result;
  }

  #step(entities: Entities<E>, input: I, tick: number): Entities<E> {
    return advance(this.#game, entities, new Map([[this.#playerId, input]]), tick);
  }

  #isPredicted(id: EntityId, entity: E): boolean {
    return this.#game.isPredicted?.(id, entity, this.#playerId) ?? id === this.#playerId;
  }

  #differs(predicted: Entities<E> | undefined, truth: Entities<E>): boolean {
    if (!predicted) return false;
    for (const [id, entity] of truth) {
      if (!this.#isPredicted(id, entity)) continue;
      const guess = predicted.get(id);
      if (guess === undefined || !this.#game.entity.equals(guess, entity)) return true;
    }
    return false;
  }

  #blend(): Entities<E> {
    const entities = this.#entities ?? new Map<EntityId, E>();
    if (!this.#old) return entities;
    const result = new Map(entities);
    for (const [id, entity] of entities) {
      const old = this.#old.entities.get(id);
      if (old === undefined || !this.#isPredicted(id, entity)) continue;
      result.set(id, this.#game.interpolate(entity, old, this.#old.weight));
    }
    return result;
  }
}
