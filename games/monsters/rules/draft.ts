import { type EntityId, FIRST_WORLD_ENTITY, hash } from '@peer/net';
import type { Action, Entity, Fighter, Item, Monster, Stage, Villager, World } from './entities.ts';

export const STAGE: EntityId = FIRST_WORLD_ENTITY;

/** A copy of the world that one tick may change freely. */
export class Draft {
  readonly entities: Map<EntityId, Entity>;
  readonly tick: number;
  readonly stage: Stage;

  constructor(world: World, stage: Stage, tick: number) {
    this.entities = new Map();
    for (const [id, entity] of world) this.entities.set(id, { ...entity });
    this.stage = { ...stage };
    this.entities.set(STAGE, this.stage);
    this.tick = tick;
  }

  monsters = () => this.#all<Monster>('monster');
  villagers = () => this.#all<Villager>('villager');
  items = () => this.#all<Item>('item');

  villager(id: EntityId): Villager | undefined {
    const entity = this.entities.get(id);
    return entity?.kind === 'villager' ? entity : undefined;
  }

  monster(id: EntityId): Monster | undefined {
    const entity = this.entities.get(id);
    return entity?.kind === 'monster' ? entity : undefined;
  }

  add(entity: Entity): void {
    this.entities.set(this.stage.nextId++, entity);
  }

  /**
   * A number from 0 to 1 that looks random, but is the same for everybody who computes this
   * tick. `salt` tells apart several draws for the same entity.
   */
  random(id: EntityId, salt = 0): number {
    return hash(this.tick, id, salt);
  }

  #all<T extends Entity>(kind: T['kind']): [EntityId, T][] {
    return [...this.entities].filter((entry): entry is [EntityId, T] => entry[1].kind === kind);
  }
}

export function start(fighter: Fighter, action: Action): void {
  fighter.action = action;
  fighter.actionTicks = 0;
}

/** Moves a speed towards the wanted one, ending exactly on it (see the @peer/net README). */
export function approach(value: number, wanted: number, fraction: number): number {
  const gap = wanted - value;
  return Math.abs(gap) < 0.3 ? wanted : value + gap * fraction;
}

export const directionOf = ({ right }: { right: boolean }): number => (right ? 1 : -1);
export const isGrounded = ({ y, vy }: { y: number; vy: number }): boolean => y === 0 && vy <= 0;
export const isStanding = (monster: Monster): boolean => monster.action !== 'ko';
