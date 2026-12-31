import type { Action, Cause, Fighter, Weapon } from './entities.ts';

/* The numbers to play with. Distances in metres, speeds per second, times in ticks. */

export const TICK_RATE = 30;

export const LEVEL = {
  start: 3,
  length: 84,
  /** How far fighters can walk towards and away from the camera. */
  halfDepth: 2.6,
};

/** Fights start when a monster gets close to `x`; nobody gets past until they are over. */
export const WAVES: readonly { x: number; villagers: readonly Weapon[] }[] = [
  { x: 15, villagers: ['none', 'club', 'none', 'pitchfork'] },
  { x: 33, villagers: ['pitchfork', 'none', 'torch', 'club', 'none', 'torch'] },
  {
    x: 52,
    villagers: ['club', 'torch', 'pitchfork', 'club', 'none', 'pitchfork', 'torch', 'none'],
  },
  {
    x: 72,
    villagers: [
      ...(['torch', 'pitchfork', 'torch', 'club', 'pitchfork', 'torch'] as const),
      ...(['club', 'pitchfork', 'torch', 'club', 'pitchfork', 'torch'] as const),
    ],
  },
];
/** Villagers per wave for each extra player, as a fraction. */
export const EXTRA_PER_PLAYER = 0.6;
export const ARENA_HALF_WIDTH = 9;

export const MONSTER = {
  health: 100,
  speed: 3.8,
  carrySpeed: 2.8,
  jump: 9.5,
  healPerWave: 40,
  reviveTicks: 120,
};
export const VILLAGER = { health: 45, speed: 2.4, chargeSpeed: 3.4, panicSpeed: 4.6 };
/** How many different villagers there are. */
export const LOOKS = 10;
/** How long a defeated villager stays on the ground. Has to be less than `actionTicks` can count. */
export const KO_TICKS = 120;
export const GRAVITY = 26;
/** How many villagers may attack the same monster at once. The others wait their turn. */
export const MAX_ATTACKERS = 2;

export const FIRE = { ticks: 90, interval: 15, monsterDamage: 2, villagerDamage: 5 };

export const WEAPONS: Record<
  Exclude<Weapon, 'none'>,
  {
    damage: number;
    reach: number;
    push: number;
    uses: number;
    /** What it says on the grave. */
    cause: Cause;
  }
> = {
  club: { damage: 45, reach: 2.4, push: 9, uses: 8, cause: 'club' },
  pitchfork: { damage: 38, reach: 3.1, push: 6, uses: 7, cause: 'pitchfork' },
  torch: { damage: 20, reach: 2.4, push: 4, uses: 10, cause: 'torch' },
  // Fresh, but not made for this.
  arm: { damage: 30, reach: 2, push: 6, uses: 4, cause: 'club' },
  leg: { damage: 40, reach: 2.2, push: 9, uses: 5, cause: 'club' },
};
/** What the same weapons do in the hands of villagers. */
export const VILLAGER_DAMAGE: Record<Weapon, number> = {
  none: 6,
  club: 10,
  pitchfork: 11,
  torch: 7,
  arm: 6,
  leg: 8,
};

interface Move {
  ticks: number;
  /** When it connects, at 40% of the animation. */
  strikeAt?: number;
  damage?: number;
  reach?: number;
  push?: number;
  /** Throws the target off its feet, this fast upwards. */
  lift?: number;
}

const strike = (ticks: number, move: Omit<Move, 'ticks' | 'strikeAt'> = {}): Move => ({
  ticks,
  strikeAt: Math.round(ticks * 0.4),
  ...move,
});

/** Fists hit where they are drawn: about 0.8 m ahead, and the body of a villager is not a point. */
const MONSTER_MOVES: Partial<Record<Action, Move>> = {
  punch1: strike(11, { damage: 16, reach: 1.35, push: 2 }),
  punch2: strike(11, { damage: 16, reach: 1.35, push: 2 }),
  smash: strike(20, { damage: 36, reach: 1.45, push: 8, lift: 6 }),
  swing: strike(15),
  stab: strike(15),
  throw: strike(14),
  tear: strike(26),
  rip: strike(20),
  grab: { ticks: 9 },
  land: { ticks: 14 },
  hit: { ticks: 9 },
};
/** Slow enough to see coming. */
const VILLAGER_MOVES: Partial<Record<Action, Move>> = {
  punch1: strike(30, { reach: 1.4 }),
  swing: strike(36, { reach: 1.9 }),
  stab: strike(38, { reach: 2.4 }),
  hit: { ticks: 12 },
  down: { ticks: 42 },
  vomit: { ticks: 75 },
};

export const moveOf = ({ kind, action }: Pick<Fighter, 'kind' | 'action'>): Move | undefined =>
  (kind === 'monster' ? MONSTER_MOVES : VILLAGER_MOVES)[action];

/** Punches go forward a little, this fast at first. */
export const STEP = 5;
/** Landing on the ground with the fists first hits everybody around the place, `ahead` of the monster. */
export const SLAM = { fallSpeed: 14, ahead: 0.6, radius: 1.5, damage: 30, push: 6, lift: 6 };
/** Being used as a projectile. */
export const THROWN = { speed: 13, lift: 4.5, landingDamage: 26, damage: 24, push: 6, lift2: 5 };
/** Ripping somebody in two is slow, but good for a monster's health. */
export const TEAR = { heal: 10, lift: 3 };
/** Whoever has to watch somebody die this close by may get sick. */
export const DISGUST = { radius: 4.5, chance: 0.3 };
export const TOSS = { speed: 15, lift: 2.5 };
/**
 * A thrown pitchfork flies like a spear. Nobody survives it, and it stays where it went in. For `carries` ticks the
 * victim is knocked back with it, and whoever is in the way ends up on the same one.
 */
export const SPEAR = {
  ...{ speed: 19, lift: 2, damage: VILLAGER.health, push: 7, lift2: 3.5, carries: 12 },
};
export const HOLD_HEIGHT = 1.75;
