import {
  bool,
  type Entities,
  type Infer,
  int,
  oneOf,
  quantized,
  rotation,
  string,
  struct,
  uint,
  union,
  varuint,
} from '@peer/net';

/*
 * Everything that travels, and how precisely. The physics depends on nothing else, so that any
 * client can predict all cars, and take over as the host.
 */

export const input = struct({
  /** -1 (left) to 1 (right). */
  steer: quantized({ min: -1, max: 1, step: 0.05 }),
  /** 1 forwards; -1 brakes, then reverses. */
  throttle: quantized({ min: -1, max: 1, step: 0.05 }),
  handbrake: bool,
  horn: bool,
});

const across = quantized({ min: -50, max: 50, step: 0.005 });
const speed = quantized({ min: -50, max: 50, step: 0.02 });
const spin = quantized({ min: -20, max: 20, step: 0.01 });
/** 0 is as new, 100 is crushed flat. */
const damage = uint(7);

const car = struct({
  /** Position of the centre of mass, in metres. y is up. */
  x: across,
  y: quantized({ min: -5, max: 35, step: 0.005 }),
  z: across,
  /** Without rotation, a car looks towards +z, and its left side is +x. */
  rotation: rotation(12),
  vx: speed,
  vy: speed,
  vz: speed,
  /** Radians per second around the axes of the world. */
  spinX: spin,
  spinY: spin,
  spinZ: spin,

  /** The number on its doors, which also decides its colour. */
  slot: uint(3),
  /** Dents, by side. Which parts are bent or missing follows from these: see damage.ts. */
  dents: struct({
    frontLeft: damage,
    frontRight: damage,
    left: damage,
    right: damage,
    rearLeft: damage,
    rearRight: damage,
  }),
  /** 100 is healthy. At 0 it never starts again. */
  engine: uint(7),
  /** Bent steering pulls to one side, positive to the left. */
  bend: int(4),
  /** What its driver does. Others predict that they keep doing it. */
  controls: input,
  /** Ticks on its roof or side. */
  rolled: uint(7),
  /** For computer drivers: ticks without getting anywhere, then ticks of backing off. */
  stuck: uint(6),
  /** Who hit it last: slot + 1, or 0 for nobody. They get the credit if it dies. */
  hitBy: uint(4),
  points: varuint,
  /** Cars it has finished off this round. */
  wrecks: uint(4),
  wins: varuint,
});

/** The state of the contest. There is exactly one, with the id ROUND. */
const round = struct({
  phase: oneOf('ready', 'fight', 'over'),
  /** Ticks since the phase started. */
  ticks: uint(13),
  number: varuint,
  /** Slot of the winner, once it is over. */
  winner: uint(3),
  nextId: varuint,
});

export const entity = union('kind', { car, round });
export const chatText = string(200);

export type Input = Infer<typeof input>;
export type Entity = Infer<typeof entity>;
export type Car = Extract<Entity, { kind: 'car' }>;
export type Round = Extract<Entity, { kind: 'round' }>;
export type Dents = Car['dents'];
export type Zone = keyof Dents;
export type World = Entities<Entity>;
