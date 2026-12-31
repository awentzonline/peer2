import {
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
import { CREW } from './tuning.ts';

/*
 * Everything that travels, and how precisely. `step` may only depend on what is in here: a client
 * that predicts, or that takes over as the host, knows nothing else.
 */

export const input = struct({
  /** From full reverse to full speed ahead. */
  drive: quantized({ min: -1, max: 1, step: 0.05 }),
  /** From left to right. Only counts in a chase; trucks keep to their lane elsewhere. */
  steer: quantized({ min: -1, max: 1, step: 0.05 }),
  /** Where the crew should aim: as seen from the truck, in metres to the right and up. */
  aimX: quantized({ min: -80, max: 80, step: 0.05 }),
  aimY: quantized({ min: -30, max: 60, step: 0.05 }),
  /** Only counts in a chase. */
  aimZ: quantized({ min: -80, max: 80, step: 0.05 }),
  fire: bool,
  /** Get into a truck, or out of it. */
  board: bool,
});

/**
 * x: along the road. y: up. z: to the right of the road, which is towards the camera when that is at
 * the side. There it is only for looks, except for whom a bolt can hit.
 */
const place = {
  x: quantized({ min: -40, max: 960, step: 0.01 }),
  y: quantized({ min: -70, max: 60, step: 0.01 }),
};
const depth = quantized({ min: -120, max: 120, step: 0.05 });
const speed = quantized({ min: -40, max: 40, step: 0.02 });

/** Bones that something can hit. */
const partName = oneOf(
  ...['none', 'head', 'neck', 'chest', 'spine', 'arm_L', 'arm_R'],
  ...['fore_L', 'fore_R', 'leg_L', 'leg_R', 'shin_L', 'shin_R'],
);

const WEAPON_NAMES = ['rifle', 'shotgun', 'launcher', 'ak', 'revolver'] as const;

/** Everybody who is alive. The dead are bodies. */
const person = struct({
  /** Whom they follow: the id of a player. */
  owner: varuint,
  /** Which of the people in the cast. */
  look: uint(4),
  weapon: oneOf(...WEAPON_NAMES),
  /** Their feet. */
  ...place,
  z: depth,
  ...{ vx: speed, vy: speed, vz: speed },
  /** What they are on, or 0, and which of its `PLACES` that is. */
  truck: varuint,
  seat: uint(4),
  /** Where the gun points: 0 is ahead, a quarter turn is up. */
  aim: quantized({ min: CREW.aim.min, max: CREW.aim.max, step: 0.004 }),
  /** In which upright plane that is: 0 is along x, positive is to the right. */
  turn: quantized({ min: -CREW.turn, max: CREW.turn, step: 0.004 }),
  /** Ticks until the next shot. */
  cooldown: uint(7),
  health: uint(7),
  /** What the saucers have put in there, up to 100. */
  /** In the head, from the beam of a saucer. */
  pressure: uint(7),
  /** Those who are not fine have other things to do than to shoot. The names are those of the clips. */
  action: oneOf('fine', 'vomit', 'cough', 'squat'),
  ticks: uint(9),
  /** Where the last one got hit. */
  part: partName,
});

/** What a player controls: where a bunch of people should be. Has the id of the player. */
const crowd = struct({
  /** The lane it begins in, and its colour. */
  slot: uint(2),
  ...place,
  z: depth,
  ...{ vx: speed, vz: speed },
  /** What the player does, for those who only see it. */
  drive: quantized({ min: -1, max: 1, step: 0.05 }),
  steer: quantized({ min: -1, max: 1, step: 0.05 }),
  /** The one they are in, or on their way to; 0 for none. */
  truck: varuint,
  /** Whether the button for that is still held. */
  boarding: bool,
  /** Ticks since the last of them died; 0 while there is anybody. */
  gone: uint(8),
  score: varuint,
});

/** A trailer: people come out when somebody waits for them. */
const hideout = struct({
  ...place,
  people: uint(3),
  /** How long somebody has been waiting. */
  called: uint(7),
  /** Whether greys have come for them already. */
  found: bool,
});

/** 0 is like new, 100 is as bent as it gets. */
const dent = uint(7);

const truck = struct({
  /** The player whose people drive it, or 0. */
  owner: varuint,
  /** Seen from the side, it steers there by itself: the distance to the middle of the first lane. */
  lane: depth,
  paint: uint(2),
  ...place,
  z: quantized({ min: -120, max: 120, step: 0.01 }),
  ...{ vx: speed, vy: speed, vz: speed },
  /** Where it goes: 0 is along x, positive is to the right. */
  yaw: quantized({ min: -2.4, max: 2.4, step: 0.001 }),
  /** Nose up, in radians, and how fast that changes. */
  angle: quantized({ min: -1.3, max: 1.3, step: 0.002 }),
  spin: quantized({ min: -9, max: 9, step: 0.01 }),
  /** What the driver does, for those who only see it. */
  drive: quantized({ min: -1, max: 1, step: 0.05 }),
  steer: quantized({ min: -1, max: 1, step: 0.01 }),
  health: uint(7),
  dents: struct({ front: dent, middle: dent, rear: dent }),
  /** Ticks since it blew up; 0 while it drives. */
  wrecked: uint(9),
  /** Ticks without taking damage. */
  immune: uint(7),
});

const alien = struct({
  species: oneOf('grey', 'saucer', 'mothership'),
  ...place,
  z: depth,
  ...{ vx: speed, vy: speed, vz: speed },
  right: bool,
  action: oneOf('free', 'aim', 'leap', 'bite', 'eat', 'beam', 'dead'),
  /** Since the action began. */
  ticks: uint(8),
  health: uint(10),
  cooldown: uint(8),
  /** Where the last bullet went in, and what the end was. */
  part: partName,
  cause: oneOf('none', 'bullet', 'truck', 'blast'),
  /** The body it is after; 0 for none. */
  meal: varuint,
  /** Whose head the beam of a saucer is on, or about to be; 0 for none. */
  prey: varuint,
});

/** Somebody who is dead. */
const body = struct({
  look: uint(4),
  ...place,
  z: depth,
  ...{ vx: speed, vy: speed, vz: speed },
  cause: oneOf('bolt', 'beam', 'wreck', 'fall', 'bite', 'blast', 'jump'),
  part: partName,
  /** Died in the middle of being sick. */
  sick: bool,
  ticks: uint(9),
  /** How much of it is gone, in ticks of eating. */
  eaten: uint(7),
});

/** What aliens shoot. */
const bolt = struct({
  ...place,
  z: depth,
  ...{ vx: speed, vy: speed, vz: speed },
  age: uint(7),
});

/** What the launcher shoots. */
const rocket = struct({
  ...place,
  z: depth,
  ...{ vx: speed, vy: speed, vz: speed },
  owner: varuint,
  age: uint(7),
});

/** There is exactly one, with the id STAGE. */
const stage = struct({
  /** lull: a moment to breathe. lost: nobody is left, it all starts again. */
  phase: oneOf('lull', 'fight', 'lost'),
  wave: uint(7),
  /** Since the phase began, up to 1023. */
  ticks: uint(10),
  toSpawn: uint(7),
  /** How long there have been too few trucks. */
  short: uint(10),
  nextId: varuint,
});

export const entity = union('kind', {
  ...{ crowd, person, truck, hideout },
  ...{ alien, body, bolt, rocket, stage },
});
export const chatText = string(200);

export type Input = Infer<typeof input>;
export type Entity = Infer<typeof entity>;
export type Crowd = Extract<Entity, { kind: 'crowd' }>;
export type Person = Extract<Entity, { kind: 'person' }>;
export type Hideout = Extract<Entity, { kind: 'hideout' }>;
export type Truck = Extract<Entity, { kind: 'truck' }>;
export type Alien = Extract<Entity, { kind: 'alien' }>;
export type Body = Extract<Entity, { kind: 'body' }>;
export type Bolt = Extract<Entity, { kind: 'bolt' }>;
export type Rocket = Extract<Entity, { kind: 'rocket' }>;
export type Stage = Extract<Entity, { kind: 'stage' }>;
export type Weapon = Person['weapon'];
export type Part = Infer<typeof partName>;
export type Zone = keyof Truck['dents'];
export type World = Entities<Entity>;
