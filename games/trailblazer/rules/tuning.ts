/** Every number worth playing with. Metres, seconds and points, unless it says ticks. */
export const TICK_RATE = 30;
export const seconds = (n: number): number => Math.round(n * TICK_RATE);

export const MAX_PLAYERS = 6;
export const PIONEERS = 24;
export const WAGONS = 3;

/** The trail runs from x = 0, Missouri, to x = LENGTH, Oregon. */
export const LENGTH = 1500;
/** Nobody gets further from the middle of the valley than this. */
export const HALF_WIDTH = 98;
export const MILES = 2000;

export const DAY_TICKS = seconds(170);
/** The part of a day that is dark, at its end. */
export const NIGHT = { from: 0.68, to: 0.97 };

export const PLAYER = {
  ...{ walk: 4.6, sprint: 8, aimWalk: 2.2, jump: 5.2, gravity: 14 },
  health: 100,
  /** Around the middle of everybody on two legs, for walls and wagons. */
  radius: 0.35,
  /** How much slower with a full load. */
  loadSlows: 0.35,
  carry: 100,
  /** Until a player who is down wakes up at the wagons, unless a friend helps first. */
  downTicks: seconds(12),
  /** Deeper water than this makes everybody swim. */
  swimDepth: 1.2,
} as const;

export const RIFLE = {
  ...{ rounds: 6, range: 170 },
  /** By what was hit. A shot in the head kills any person. */
  damage: { head: 120, body: 45, limb: 25 },
  ...{ cooldownTicks: 17, reloadTicks: seconds(1.7) },
  /** Animals and bandits this close hear a shot. */
  loud: 65,
  /** How far off the line the target may be by now: the shooter saw it a moment ago. */
  leeway: 2.4,
} as const;

export const BUTT = { ticks: 16, strikeAt: 6, reach: 2.1, damage: 25 } as const;

export const TRAIN = {
  ...{ speed: 2.6, catchUp: 3.6, turn: 1, gap: 10.5 },
  /** How close is close enough to a flag. */
  arrive: 4,
  maxFlags: 8,
  /** How much room wagons leave between themselves and a fort. */
  berth: 3.5,
  /** Whoever is this close to a flag means that one when removing one. */
  flagReach: 4,
  /** Standing still for this long makes it a camp. */
  campTicks: seconds(3),
  /** Per second on the worst ground, and in deep water. */
  ...{ roughDamage: 4, floodDamage: 7 },
  fordDepth: 0.95,
} as const;

export const STORES = {
  food: { start: 230, most: 900 },
  water: { start: 110, most: 150 },
  medicine: { start: 5, most: 20 },
} as const;

export const PIONEER = {
  ...{ walk: 3.3, run: 3.9, health: 100 },
  /** Eats and drinks from the wagons from here on. */
  peckish: 30,
  meal: { pounds: 2, gallons: 2, satisfies: 25 },
  /** With nothing left to eat, this hungry people start to look at each other. */
  desperate: 75,
  /** Those who have done it once need less of a reason. */
  tasted: 55,
  /** Sicker than this costs health. */
  gravelyIll: 60,
  /** Deeper water sweeps people away. */
  sweptDepth: 1.1,
  sweptDamage: 6,
  stunTicks: seconds(10),
  /** Seconds before somebody who was knocked out or fed can turn again. */
  calm: 45,
  /** Dead bodies are of interest to the desperate for this long. */
  freshTicks: seconds(60),
} as const;

/** What the ill do besides falling behind. Chances are per second. */
export const ILLNESS = {
  /** From here on it shows, and medicine helps. Below, nobody would know that they are not well yet. */
  shows: 15,
  vomit: { ticks: seconds(2.5), from: 30, chance: 0.025 },
  cough: { ticks: seconds(1.6), from: 15, chance: 0.045 },
  /** The other way out: mostly dysentery, which is known for it. */
  squat: { ticks: seconds(3), from: 15, chance: { dysentery: 0.035, cholera: 0.015, venom: 0 } },
  /** Better out than in, but it makes thirsty. */
  ...{ relief: 10, dries: 4 },
  /** Those who have to watch from this close, also the healthy, may lose their own meal. */
  disgust: { reach: 3, chance: 0.14 },
  /** How far a cough carries, and how often it makes somebody ill. */
  spray: { reach: 3, chance: 0.01 },
} as const;

export const KNIFE = { ticks: 30, strikeAt: 12, damage: 24, reach: 1.5, lunge: 1.2 } as const;
export const EAT_TICKS = seconds(3.5);
export const DRINK_TICKS = seconds(2.5);

export interface SpeciesTuning {
  walk: number;
  run: number;
  health: number;
  /** In pounds. */
  meat: number;
  /** Roughly, for hooves and to check shots. What is hit is what is drawn: see `aim.ts`. */
  radius: number;
  height: number;
  /** Notices people this far away. */
  sees: number;
  damage: number;
}
export const SPECIES = {
  rabbit: { walk: 1.2, run: 7, health: 5, meat: 8, radius: 0.35, height: 0.4, sees: 9, damage: 0 },
  deer: { walk: 1.1, run: 9, health: 45, meat: 60, radius: 0.6, height: 1.5, sees: 19, damage: 0 },
  bison: { walk: 0.7, run: 8, health: 135, meat: 240, radius: 1, height: 1.9, sees: 7, damage: 30 },
  wolf: { walk: 3, run: 6, health: 45, meat: 12, radius: 0.5, height: 0.9, sees: 60, damage: 13 },
  bear: {
    walk: 1,
    run: 6.4,
    health: 220,
    meat: 120,
    radius: 0.9,
    height: 1.5,
    sees: 13,
    damage: 38,
  },
  snake: { walk: 0, run: 0, health: 5, meat: 2, radius: 0.35, height: 0.3, sees: 1.8, damage: 25 },
} as const satisfies Record<string, SpeciesTuning>;

export const BANDIT = {
  ...{ walk: 3.4, run: 5.6, health: 70, range: 26, damage: 14 },
  aimTicks: seconds(1.6),
  /** Chance to hit at no distance, and how much of it is lost per metre. */
  ...{ accuracy: 0.6, spread: 0.013 },
  lootTicks: seconds(3),
  loot: 45,
} as const;

/** How long the E key has to be held, in ticks. */
export const TASK_TICKS = {
  none: 0,
  rescue: 8,
  revive: 45,
  feed: 15,
  cure: 30,
  butcher: 40,
  store: 12,
  repair: 100,
  open: 15,
  taste: 30,
} as const;

/**
 * Whether wagons and forts are in the way: of people, animals, wagons, bullets and the camera. All of
 * `solid.ts` obeys this. An object, so that tests can turn it on.
 */
export const COLLISIONS = { on: true };

/** After an arrival, or when nobody is left, before the next party sets out. */
export const EPILOGUE_TICKS = seconds(25);
