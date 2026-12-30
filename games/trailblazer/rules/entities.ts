import {
  angle,
  array,
  bool,
  type Entities,
  type Infer,
  oneOf,
  quantized,
  string,
  struct,
  uint,
  union,
  varuint,
} from '@peer/net';
import { LENGTH, TRAIN } from './tuning.ts';

/*
 * Everything that travels, and how precisely. `step` may only depend on what is in here: a
 * client that predicts, or that takes over as the host, knows nothing else.
 */

const sides = <T extends string>(...names: T[]) =>
  names.flatMap((name) => [`${name}_L`, `${name}_R`] as const);
const legs = <T extends string>(...names: T[]) =>
  names.flatMap((name) => [`${name}_FL`, `${name}_FR`, `${name}_BL`, `${name}_BR`] as const);

/** The bones of everybody who can be shot, as the models name them. */
export const PARTS = [
  ...(['none', 'head', 'jaw', 'eyes', 'lids', 'tongue', 'neck', 'chest', 'spine', 'hips'] as const),
  ...(['body', 'bend', 'rattle', 'tail', 'tip'] as const),
  ...sides('arm', 'fore', 'hand', 'leg', 'shin', 'foot', 'lid', 'ear'),
  ...legs('leg', 'shin', 'foot', 'toe'),
] as const;
const partName = oneOf(...PARTS);
const offset = quantized({ min: -2.5, max: 2.5, step: 0.01 });
/** Where a bullet went in, as the bone sees it, so that everybody sees the wound in the same place. */
const wound = struct({ part: partName, x: offset, y: offset, z: offset });

const axis = quantized({ min: -1, max: 1, step: 0.05 });
const pitch = quantized({ min: -1.4, max: 1.4, step: 0.002 });
/** Buttons are sent as held or not; the game itself detects the moment they go down. */
const buttons = {
  ...{ fire: bool, use: bool, strike: bool, flag: bool, unflag: bool, halt: bool, jump: bool },
};
export const input = struct({
  /** Where to walk, in the directions of the world. */
  ...{ x: axis, z: axis, sprint: bool, aim: bool, reload: bool },
  /** From the shooter to whatever is in the cross hairs. */
  ...{ yaw: angle(12), pitch },
  /** What the cross hairs are on, 0 for nothing, and where on its body: see `shoot`. */
  ...{ target: varuint, wound },
  ...buttons,
});

/** x: west, along the trail. z: north. In metres. */
const place = {
  x: quantized({ min: -60, max: LENGTH + 60, step: 0.01 }),
  z: quantized({ min: -110, max: 110, step: 0.01 }),
};
const heading = angle(8);
const percent = uint(7);
const speed = quantized({ min: -20, max: 20, step: 0.05 });

/** What a player can do with the E key, depending on what is close. */
export const taskName = oneOf(
  ...(['none', 'rescue', 'revive', 'feed', 'cure', 'butcher', 'store'] as const),
  ...(['repair', 'open', 'taste'] as const),
);

const player = struct({
  ...place,
  y: quantized({ min: -10, max: 90, step: 0.01 }),
  ...{ vx: speed, vy: speed, vz: speed },
  yaw: angle(10),
  /** Where the rifle points, for others to see. */
  pitch: quantized({ min: -1.4, max: 1.4, step: 0.05 }),
  aiming: bool,
  health: percent,
  /** Ticks since going down; 0 while standing. */
  down: uint(9),
  ammo: uint(3),
  /** Ticks left to reload, until the next shot, and of a blow with the butt. */
  ...{ reload: uint(6), cooldown: uint(5), strike: uint(5) },
  /** What the player is busy with, on what, and for how long already. */
  ...{ task: taskName, taskTarget: varuint, work: uint(7) },
  /** Pounds of meat on the back, and brought to the wagons so far. */
  ...{ carry: percent, hauled: varuint },
  held: struct(buttons),
});

export const causeName = oneOf(
  ...(['none', 'wolves', 'bear', 'snakebite', 'stampede', 'bandits', 'bullet'] as const),
  ...(['dysentery', 'cholera', 'thirst', 'hunger', 'river', 'cold', 'neighbour'] as const),
);

const pioneer = struct({
  ...place,
  yaw: heading,
  /** Who it is: decides name and looks. */
  slot: uint(5),
  action: oneOf(
    ...(['free', 'drink', 'stab', 'eat', 'swept', 'towed', 'stunned', 'dead'] as const),
    ...(['vomit', 'cough', 'squat'] as const),
  ),
  actionTicks: uint(11),
  health: percent,
  hunger: percent,
  thirst: percent,
  /** 0 is healthy. */
  sick: percent,
  ailment: oneOf('dysentery', 'cholera', 'venom'),
  /** Hunger has won: looks for somebody to eat. */
  feral: bool,
  /** Has eaten somebody before. */
  tasted: bool,
  /** Seconds before hunger can win again. */
  calm: uint(6),
  /** Whom it hunts, eats, or is pulled out of the water by; 0 for nobody. */
  target: varuint,
  cause: causeName,
  /** Not much of the body is left. */
  eaten: bool,
  /** The last one from a bullet. */
  wound,
});

const wagon = struct({
  ...place,
  yaw: angle(10),
  slot: uint(2),
  health: percent,
  /** Needs repair before anybody goes on. */
  broken: bool,
});

const animal = struct({
  ...place,
  yaw: heading,
  species: oneOf('rabbit', 'deer', 'bison', 'wolf', 'bear', 'snake'),
  mood: oneOf('calm', 'hunt', 'flee', 'dead'),
  moodTicks: uint(11),
  health: uint(8),
  target: varuint,
  /** Ticks until the next bite. */
  bite: uint(6),
  meat: uint(8),
  wound,
});

const bandit = struct({
  ...place,
  yaw: heading,
  action: oneOf('approach', 'aim', 'loot', 'flee', 'dead'),
  actionTicks: uint(10),
  health: percent,
  target: varuint,
  /** Goes for the wagons instead of the people. */
  thief: bool,
  loot: uint(6),
  /** Seconds until it gives up. */
  patience: uint(6),
  wound,
});

const crate = struct({ ...place, goods: oneOf('food', 'medicine'), amount: uint(6) });

/** The state of the whole undertaking. There is exactly one, with the id JOURNEY. */
const journey = struct({
  /** muster: in Missouri, until somebody plants the first flag. */
  phase: oneOf('muster', 'travel', 'arrived', 'lost'),
  /** Ticks since the phase started, up to 1023. */
  ticks: uint(10),
  /** Decides everything about the land that varies. */
  seed: uint(16),
  /** Ticks since this day began. */
  clock: uint(13),
  day: uint(6),
  food: uint(10),
  water: uint(8),
  medicine: uint(5),
  /** Where the wagons go next, in this order. */
  flags: array(struct(place), TRAIN.maxFlags),
  /** Ticks for which the wagons have been standing, up to 1023. */
  halted: uint(10),
  /** The fire, once the halt is a camp. */
  fire: struct(place),
  /** One bit per water hole that somebody has tasted, and per fort that was visited. */
  ...{ tasted: uint(16), visited: uint(4) },
  /** Ticks until the next trouble. */
  quiet: uint(12),
  nextId: varuint,
});

export const entity = union('kind', { player, pioneer, wagon, animal, bandit, crate, journey });
export const chatText = string(200);

export type Wound = Infer<typeof wound>;
export type Part = Infer<typeof partName>;
export const NO_WOUND: Wound = { part: 'none', x: 0, y: 0, z: 0 };
export type Input = Infer<typeof input>;
export type Entity = Infer<typeof entity>;
type Kind<K extends Entity['kind']> = Extract<Entity, { kind: K }>;
export type Player = Kind<'player'>;
export type Pioneer = Kind<'pioneer'>;
export type Wagon = Kind<'wagon'>;
export type Animal = Kind<'animal'>;
export type Bandit = Kind<'bandit'>;
export type Crate = Kind<'crate'>;
export type Journey = Kind<'journey'>;
export type Species = Animal['species'];
export type Cause = Infer<typeof causeName>;
export type Task = Infer<typeof taskName>;
export type World = Entities<Entity>;
export interface Place {
  x: number;
  z: number;
}
