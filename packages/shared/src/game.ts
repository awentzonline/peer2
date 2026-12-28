import { type Game, struct, uint } from '@peer/net';
import { burn, resolveStrikes } from './combat.ts';
import { Draft, STAGE } from './draft.ts';
import { chatText, type Entity, entity, type Input, input, type World } from './entities.ts';
import { carry, controlMonster } from './monster.ts';
import { moveFighters, moveItems } from './physics.ts';
import { createMonster, layOutWeapons, runStage } from './stage.ts';
import { LEVEL, TICK_RATE } from './tuning.ts';
import { controlVillager } from './villager.ts';

export type ChatMessage = { from: number; text: string };

const neutralInput: Input = { x: 0, z: 0, attack: false, grab: false, jump: false };

/** Monsters against a village: a side-scrolling beat-'em-up for one to four players. */
export const game: Game<Input, Entity, string, ChatMessage> = {
  tickRate: TICK_RATE,
  snapshotInterval: 1,
  input,
  neutralInput,
  entity,
  clientMessage: chatText,
  hostMessage: struct({ from: uint(16), text: chatText }),

  join(world, id) {
    const draft = open(world, 0);
    if (!world.has(STAGE)) layOutWeapons(draft);
    // Latecomers start next to the others.
    const others = draft.monsters().map(([, { x }]) => x);
    draft.entities.set(
      id,
      createMonster(id, others.length > 0 ? Math.max(...others) : LEVEL.start),
    );
    return draft.entities;
  },

  leave: (world, id) => new Map([...world].filter(([other]) => other !== id)),

  step(world, inputs, tick) {
    if (!world.has(STAGE)) return world;
    const draft = open(world, tick);
    runStage(draft);
    for (const [, fighter] of [...draft.monsters(), ...draft.villagers()]) {
      fighter.actionTicks = Math.min(127, fighter.actionTicks + 1);
      fighter.immune = Math.max(0, fighter.immune - 1);
      burn(draft, fighter);
    }
    for (const [id, monster] of draft.monsters()) {
      controlMonster(draft, id, monster, inputs.get(id) ?? neutralInput);
    }
    for (const [id, villager] of draft.villagers()) controlVillager(draft, id, villager);
    resolveStrikes(draft);
    moveFighters(draft);
    moveItems(draft);
    for (const [id, monster] of draft.monsters()) carry(draft, id, monster);
    return draft.entities;
  },

  interpolate(from, to, t) {
    const nearest = t < 0.5 ? from : to;
    if (from.kind === 'stage' || to.kind === 'stage' || from.kind !== to.kind) return nearest;
    if (Math.abs(to.x - from.x) > 3) return nearest; // moved by the game, not on foot
    const mix = (a: number, b: number) => a + (b - a) * t;
    const place = { x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z) };
    if (from.kind === 'item' || to.kind === 'item' || nearest.kind === 'item') {
      return { ...nearest, ...place } as Entity;
    }
    const sameAction = from.action === to.action && to.actionTicks > from.actionTicks;
    const actionTicks = sameAction
      ? mix(from.actionTicks, to.actionTicks)
      : (nearest as typeof from).actionTicks;
    return { ...nearest, ...place, actionTicks } as Entity;
  },

  /** A player's victims move with the player, not a moment later. */
  isPredicted: (id, entity, playerId) =>
    id === playerId || (entity.kind === 'villager' && entity.holder === playerId),
};

function open(world: World, tick: number): Draft {
  const stage = world.get(STAGE);
  const fresh = { phase: 'go', wave: 0, ticks: 0, toSpawn: 0, nextId: STAGE + 1 } as const;
  return new Draft(world, stage?.kind === 'stage' ? stage : { kind: 'stage', ...fresh }, tick);
}
