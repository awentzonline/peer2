import { type EntityId, FIRST_WORLD_ENTITY, hash } from '@peer/net';
import type { Entity, Stage, World } from './entities.ts';

export const STAGE: EntityId = FIRST_WORLD_ENTITY;

type Of<K extends Entity['kind']> = Extract<Entity, { kind: K }>;

/** A copy of the world that one tick may change freely. */
export class Draft {
  readonly entities: Map<EntityId, Entity>;
  readonly tick: number;
  readonly stage: Stage;

  constructor(world: World, tick: number) {
    this.entities = new Map();
    for (const [id, entity] of world) this.entities.set(id, copy(entity));
    const stage = this.entities.get(STAGE);
    const fresh = {
      phase: 'lull',
      wave: 0,
      ticks: 0,
      toSpawn: 0,
      short: 0,
      nextId: STAGE + 1,
    } as const;
    this.stage = stage?.kind === 'stage' ? stage : { kind: 'stage', ...fresh };
    this.entities.set(STAGE, this.stage);
    this.tick = tick;
  }

  /** By id, as host and clients store them in different orders. */
  all<K extends Entity['kind']>(kind: K): [EntityId, Of<K>][] {
    const found = [...this.entities].filter(
      (entry): entry is [EntityId, Of<K>] => entry[1].kind === kind,
    );
    return found.sort(([a], [b]) => a - b);
  }

  add(entity: Entity): EntityId {
    const id = this.stage.nextId++;
    this.entities.set(id, entity);
    return id;
  }

  /**
   * A number from 0 to 1 that looks random, but is the same for everybody who computes this tick.
   * `salt` tells apart several draws for the same entity.
   */
  random(id: EntityId, salt = 0): number {
    return hash(this.tick, id, salt);
  }
}

const copy = (entity: Entity): Entity =>
  entity.kind === 'truck' ? { ...entity, dents: { ...entity.dents } } : { ...entity };

/** Moves a value towards another by at most this much, and ends exactly on it. */
export const towards = (value: number, wanted: number, most: number): number =>
  Math.abs(wanted - value) <= most ? wanted : value + Math.sign(wanted - value) * most;

export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));
