/** Pure game rules. No I/O, timers, randomness or platform APIs: same inputs, same result. */

export const TICK_RATE = 30;
export const PLAYER_SPEED = 6; // units per second
export const ARENA_HALF_SIZE = 10;

/** Desired movement direction; each axis is in [-1, 1]. */
export interface PlayerInput {
  x: number;
  z: number;
}

export interface PlayerState {
  x: number;
  z: number;
  hue: number;
}

export interface WorldState {
  tick: number;
  players: Record<string, PlayerState>;
}

const clampToArena = (value: number) =>
  Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, value));

export function step(world: WorldState, inputs: ReadonlyMap<string, PlayerInput>): WorldState {
  const players: Record<string, PlayerState> = {};
  for (const [id, player] of Object.entries(world.players)) {
    const input = inputs.get(id) ?? { x: 0, z: 0 };
    // Normalise so that diagonal movement is not faster.
    const scale = PLAYER_SPEED / TICK_RATE / Math.max(1, Math.hypot(input.x, input.z));
    players[id] = {
      ...player,
      x: clampToArena(player.x + input.x * scale),
      z: clampToArena(player.z + input.z * scale),
    };
  }
  return { tick: world.tick + 1, players };
}
