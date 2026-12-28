import {
  angle,
  type EntityId,
  type Game,
  type Infer,
  quantized,
  string,
  struct,
  uint,
} from '@peer/net';

export const PLAYER_SPEED = 6; // units per second
export const ARENA_HALF_SIZE = 10;
/** Fraction of the gap to the wanted speed that is closed each tick. */
const ACCELERATION = 0.3;

const axis = quantized({ min: -1, max: 1, step: 0.05 });
const input = struct({ x: axis, z: axis });

const position = quantized({ min: -ARENA_HALF_SIZE, max: ARENA_HALF_SIZE, step: 0.001 });
const velocity = quantized({ min: -PLAYER_SPEED, max: PLAYER_SPEED, step: 0.01 });
const player = struct({
  x: position,
  z: position,
  vx: velocity,
  vz: velocity,
  facing: angle(8),
  hue: uint(9),
});

const chatText = string(200);

export type PlayerInput = Infer<typeof input>;
export type PlayerState = Infer<typeof player>;
export type ChatMessage = { from: number; text: string };

/**
 * Moves a speed towards the wanted one. The end is exact on purpose: with rounded values, ever
 * smaller changes would round back to where they started, and never arrive.
 */
function approach(speed: number, wanted: number): number {
  const gap = wanted - speed;
  return Math.abs(gap) < 0.05 ? wanted : speed + gap * ACCELERATION;
}

const clampToArena = (value: number) =>
  Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, value));

/** The rules, and how precisely each value travels. Pure: no I/O, timers or randomness. */
export const game: Game<PlayerInput, PlayerState, string, ChatMessage> = {
  tickRate: 30,
  snapshotInterval: 1,
  input,
  neutralInput: { x: 0, z: 0 },
  entity: player,
  clientMessage: chatText,
  hostMessage: struct({ from: uint(16), text: chatText }),

  join(entities, id) {
    const x = (((id - 1) % 5) - 2) * 2;
    const hue = ((id - 1) * 137) % 360;
    return new Map(entities).set(id, { x, z: 0, vx: 0, vz: 0, facing: 0, hue });
  },

  leave: (entities, id) => new Map([...entities].filter(([other]) => other !== id)),

  step(entities, inputs) {
    const next = new Map<EntityId, PlayerState>();
    for (const [id, body] of entities) {
      const { x, z } = inputs.get(id) ?? this.neutralInput;
      // Normalise so that diagonal movement is not faster.
      const speed = PLAYER_SPEED / Math.max(1, Math.hypot(x, z));
      const vx = approach(body.vx, x * speed);
      const vz = approach(body.vz, z * speed);
      next.set(id, {
        x: clampToArena(body.x + vx / this.tickRate),
        z: clampToArena(body.z + vz / this.tickRate),
        vx,
        vz,
        facing: x === 0 && z === 0 ? body.facing : Math.atan2(x, z),
        hue: body.hue,
      });
    }
    return next;
  },

  interpolate(from, to, t) {
    const mix = (a: number, b: number) => a + (b - a) * t;
    // Turn the short way round.
    const turn = Math.atan2(Math.sin(to.facing - from.facing), Math.cos(to.facing - from.facing));
    return {
      ...to,
      x: mix(from.x, to.x),
      z: mix(from.z, to.z),
      facing: from.facing + turn * t,
    };
  },
};
