import type { Codec } from './codec.ts';

/**
 * Identifies an entity. A player's own entity uses the player's id, which counts up from 1.
 * Give everything else ids from FIRST_WORLD_ENTITY upwards.
 */
export type EntityId = number;
export const FIRST_WORLD_ENTITY = 2 ** 16;

export type Entities<Entity> = ReadonlyMap<EntityId, Entity>;

/** Everything the network layer needs to know about a game. Must be the same on all sides. */
export interface Game<Input, Entity, ClientMessage, HostMessage> {
  /** Simulation steps per second. */
  tickRate: number;
  /** Send a snapshot every this many ticks. Higher saves bandwidth but adds latency. */
  snapshotInterval: number;

  /** What a player does in one tick. */
  input: Codec<Input>;
  /** Used until a player's first input arrives, and when it stops arriving. */
  neutralInput: Input;
  /** What everyone sees of an entity. Its codecs decide the precision. */
  entity: Codec<Entity>;
  /** Reliable, ordered messages for things that are not state: chat, votes, scores. */
  clientMessage: Codec<ClientMessage>;
  hostMessage: Codec<HostMessage>;

  /** Adds a player to the world. */
  join(entities: Entities<Entity>, playerId: number): Entities<Entity>;
  leave(entities: Entities<Entity>, playerId: number): Entities<Entity>;
  /**
   * Advances the world by one tick. Must be pure: clients run it too, to predict, and run it
   * again when a prediction was wrong. While predicting, a client only knows its own input;
   * other players are missing from `inputs`.
   */
  step(
    entities: Entities<Entity>,
    inputs: ReadonlyMap<number, Input>,
    tick: number,
  ): Entities<Entity>;
  /** A state between two others for drawing; `t` is from 0 to 1. */
  interpolate(from: Entity, to: Entity, t: number): Entity;
  /**
   * Which entities a client simulates ahead instead of showing slightly in the past.
   * By default only the player's own.
   */
  isPredicted?(id: EntityId, entity: Entity, playerId: number): boolean;
}

/** One tick, rounded to what the codecs can carry, so that host and clients compute the same. */
export function advance<I, E, C, H>(
  game: Game<I, E, C, H>,
  entities: Entities<E>,
  inputs: ReadonlyMap<number, I>,
  tick: number,
): Entities<E> {
  const next = new Map<EntityId, E>();
  for (const [id, entity] of game.step(entities, inputs, tick)) {
    next.set(id, game.entity.round(entity));
  }
  return next;
}
