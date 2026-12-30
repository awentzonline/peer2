import { type Game, struct, uint } from '@peer/net';
import { controlAnimal } from './animals.ts';
import { controlBandit } from './bandits.ts';
import { Draft, JOURNEY, turn } from './draft.ts';
import { chatText, type Entity, entity, type Input, input, NO_WOUND } from './entities.ts';
import { runJourney, setOut } from './journey.ts';
import { controlPioneer, keepApart } from './pioneer.ts';
import { controlPlayer, createPlayer } from './player.ts';
import { keepOut, radiusOf } from './solid.ts';
import { moveTrain } from './train.ts';
import { TICK_RATE } from './tuning.ts';

export type ChatMessage = { from: number; text: string };

const neutralInput: Input = {
  ...{ x: 0, z: 0, sprint: false, aim: false, reload: false, yaw: 0, pitch: 0 },
  ...{ target: 0, wound: NO_WOUND },
  ...{
    fire: false,
    use: false,
    strike: false,
    flag: false,
    unflag: false,
    halt: false,
    jump: false,
  },
};

/** Whatever moved everybody, in the end nobody stands inside of a wagon or a wall. */
function keepOutOfThings({ wagons, pioneers, animals, bandits }: Draft): void {
  for (const thing of [...pioneers.values(), ...bandits.values(), ...animals.values()]) {
    const isDead = thing.kind === 'animal' ? thing.mood === 'dead' : thing.action === 'dead';
    if (!isDead) keepOut(wagons.values(), thing, radiusOf(thing));
  }
}

/** Players bring a party of pioneers from Missouri to Oregon, or as many of them as they can. */
export const game: Game<Input, Entity, string, ChatMessage> = {
  tickRate: TICK_RATE,
  // Nearly a hundred entities, most of them on foot.
  snapshotInterval: 2,
  input,
  neutralInput,
  entity,
  clientMessage: chatText,
  hostMessage: struct({ from: uint(16), text: chatText }),

  join(world, id) {
    const draft = new Draft(world, 0);
    // Only the host lets players in, and just once, so this may be truly random. It has to be: the
    // ticks of every new room start at 0.
    if (!world.has(JOURNEY)) setOut(draft, Math.random());
    draft.players.set(id, createPlayer(draft, id));
    return draft.finish();
  },

  leave: (world, id) => new Map([...world].filter(([other]) => other !== id)),

  step(world, inputs, tick) {
    if (!world.has(JOURNEY)) return world;
    const draft = new Draft(world, tick);
    runJourney(draft);
    for (const [id, player] of draft.players) {
      controlPlayer(draft, id, player, inputs.get(id) ?? neutralInput);
    }
    const { phase } = draft.journey;
    if (phase === 'travel') {
      moveTrain(draft);
      for (const [id, pioneer] of draft.pioneers) controlPioneer(draft, id, pioneer);
      keepApart(draft);
      for (const [id, animal] of draft.animals) controlAnimal(draft, id, animal);
      for (const [id, bandit] of draft.bandits) controlBandit(draft, id, bandit);
      keepOutOfThings(draft);
    }
    return draft.finish();
  },

  interpolate(from, to, t) {
    const nearest = t < 0.5 ? from : to;
    if (from.kind === 'journey' || to.kind === 'journey' || from.kind !== to.kind) return nearest;
    if (Math.abs(to.x - from.x) + Math.abs(to.z - from.z) > 4) return nearest; // woke up elsewhere
    const mix = (a: number, b: number) => a + (b - a) * t;
    const mixed = { ...nearest, x: mix(from.x, to.x), z: mix(from.z, to.z) } as Entity;
    if ('yaw' in from && 'yaw' in to && 'yaw' in mixed) {
      mixed.yaw = from.yaw + turn(from.yaw, to.yaw) * t;
    }
    if (from.kind === 'player' && to.kind === 'player' && mixed.kind === 'player') {
      mixed.y = mix(from.y, to.y);
    }
    return mixed;
  },
};
