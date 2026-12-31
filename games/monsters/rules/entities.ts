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

/*
 * Everything that travels, and how precisely. `step` may only depend on what is in here: a
 * client that predicts, or that takes over as the host, knows nothing else.
 */

const axis = quantized({ min: -1, max: 1, step: 0.05 });
/** Buttons are sent as held or not; the game itself detects the moment they go down. */
const buttons = { attack: bool, grab: bool, jump: bool };
export const input = struct({ x: axis, z: axis, ...buttons });

/** x: along the street. y: up. z: towards the camera. In metres. */
const place = {
  x: quantized({ min: -20, max: 110, step: 0.01 }),
  y: quantized({ min: 0, max: 12, step: 0.01 }),
  z: quantized({ min: -4, max: 4, step: 0.01 }),
};
const speed = quantized({ min: -20, max: 20, step: 0.05 });
const motion = { vx: speed, vy: speed, vz: speed };

export const weaponName = oneOf('none', 'pitchfork', 'club', 'torch', 'arm', 'leg');
/** What a body is busy with. The names are also those of the animation clips. */
const actionName = oneOf(
  'free',
  'punch1',
  'punch2',
  'smash',
  'swing',
  'stab',
  'grab',
  'throw',
  'slam',
  'land',
  'hit',
  'down',
  'ko',
  'held',
  'thrown',
  'tear',
  'vomit',
  'rip',
);
/** What finished a villager. The rules do not care, but it decides what is left of them. */
const causeName = oneOf(
  'none',
  'punch',
  'smash',
  'slam',
  'club',
  'pitchfork',
  'impaled',
  'torch',
  'burn',
  'thrown',
  'bowled',
  'torn',
  'armless',
  'legless',
);

const body = {
  ...place,
  ...motion,
  /** Looks to the right, towards higher x. */
  right: bool,
  action: actionName,
  /** Ticks since the action started, up to 127. */
  actionTicks: uint(7),
  health: uint(7),
  weapon: weaponName,
  /** Hits until the weapon breaks. */
  weaponUses: uint(4),
  /** Whose arm or leg the weapon was: a `look`. */
  limbOf: uint(4),
  /** Ticks for which the fire keeps burning. */
  burning: uint(7),
  /** Ticks without taking damage. */
  immune: uint(6),
};

const monster = struct({
  ...body,
  /** Buttons held in the previous tick. */
  held: struct(buttons),
  /** Attack was pressed again during a punch: continue the combo. */
  queued: bool,
  /** The villager over its head; 0 for none. */
  holding: varuint,
  /** Villagers defeated. */
  score: varuint,
});

const villager = struct({
  ...body,
  /** Which of the people in the village this is, up to LOOKS. */
  look: uint(4),
  cause: causeName,
  /** The monster that holds, or has just thrown or torn, this villager; 0 for none. */
  holder: varuint,
  /** Ticks until the next attack. */
  patience: uint(8),
});

/** A weapon that lies around or flies. */
const item = struct({
  ...place,
  ...motion,
  right: bool,
  weapon: weaponName,
  weaponUses: uint(4),
  limbOf: uint(4),
  /** The monster that threw it, while it can still hit somebody; 0 after that. */
  thrower: varuint,
  /** Its points are in something: the ground, or the body of `victim`. */
  stuck: bool,
  /** The dead villager that it sticks in, and lies with; 0 for none. */
  victim: varuint,
  /** Who stood behind the victim, and is on the same pitchfork now; 0 for none. */
  second: varuint,
  age: uint(10),
});

/** The state of the level. There is exactly one, with the id STAGE. */
const stage = struct({
  /** go: walk on to the next fight. lost: everybody is down, the wave starts again. */
  phase: oneOf('go', 'fight', 'lost', 'won'),
  wave: uint(4),
  /** Ticks since the phase started, up to 1023. */
  ticks: uint(10),
  toSpawn: uint(6),
  nextId: varuint,
});

export const entity = union('kind', { monster, villager, item, stage });
export const chatText = string(200);

export type Input = Infer<typeof input>;
export type Entity = Infer<typeof entity>;
export type Monster = Extract<Entity, { kind: 'monster' }>;
export type Villager = Extract<Entity, { kind: 'villager' }>;
export type Item = Extract<Entity, { kind: 'item' }>;
export type Stage = Extract<Entity, { kind: 'stage' }>;
export type Fighter = Monster | Villager;
export type Weapon = Infer<typeof weaponName>;
export type Action = Infer<typeof actionName>;
export type Cause = Infer<typeof causeName>;
export type World = Entities<Entity>;
