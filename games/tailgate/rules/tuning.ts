/* The numbers to play with. Distances in metres, speeds per second, times in ticks. */

export const TICK_RATE = 30;
export const seconds = (count: number): number => Math.round(count * TICK_RATE);

/** Where trucks can go. Behind both ends the road is closed. */
export const LEVEL = { min: 0, max: 700, start: 90, laneWidth: 3.6 };
export const TRUCKS = 4;
export const GRAVITY = 18;

/**
 * As the truck sees it: x ahead, y up. The origin is in the middle between the axles. The model in
 * assets/truck.py is drawn around the same numbers.
 */
export const TRUCK = {
  front: 2.75,
  rear: -2.95,
  bottom: -0.35,
  /** Top of the hood and of the sides of the bed. */
  waist: 0.5,
  roof: 1.22,
  cab: { front: 0.95, rear: -0.62 },
  bedFloor: 0.05,
  health: 100,
  /** How much of it a truck gets back when a wave is over. */
  repair: 45,
  inertia: 2.4,
} as const;
export const WHEEL = {
  radius: 0.46,
  /** Where the axles are, ahead of the origin, when the springs are neither pressed nor let out. */
  axles: { front: 1.72, rear: -1.72 },
  /** The height of an axle that hangs in the air. */
  low: -0.56,
  spring: 69,
  damping: 5,
  /** From this far on, the axle hits the frame. */
  travel: 0.36,
} as const;
export const ENGINE = { ahead: 11, back: 8, topSpeed: 20, topReverse: 12, brakes: 19, coast: 6 };

/** Where the crew stands in the bed; z is towards the camera. */
export const PLACES = [
  { x: -1.15, z: 0.3 },
  { x: -1.8, z: -0.35 },
  { x: -2.45, z: 0.32 },
] as const;
/** From the floor to where a gun is held, and from there to its muzzle. */
export const SHOULDER = 1.32;
export const MUZZLE = 0.95;

/** Different people in assets/cast.json who can stand on a truck. */
export const LOOKS = 8;
export const CREW = {
  health: 60,
  /** Until a cousin takes the place of somebody who died in a fight. */
  replacedAfter: seconds(12),
  /** Nobody shoots into the bed or through the floor. */
  aim: { min: -0.75, max: Math.PI + 0.75 },
  /** How badly they follow the mouse, in radians. */
  sloppy: 0.035,
  /** A gun goes off when it points this close to where it should. */
  close: 0.14,
};

export const WEAPONS = {
  rifle: { damage: 48, pellets: 1, spread: 0.012, range: 70, cooldown: 25, turn: 5 },
  shotgun: { damage: 15, pellets: 6, spread: 0.1, range: 26, cooldown: 33, turn: 7 },
  /** Sprays the whole county. */
  ak: { damage: 12, pellets: 1, spread: 0.08, range: 40, cooldown: 4, turn: 4 },
  /** Goes through a grey, if it hits one. */
  revolver: { damage: 90, pellets: 1, spread: 0.05, range: 36, cooldown: 40, turn: 8 },
  /** Fires `ROCKET`s. */
  launcher: { damage: 0, pellets: 0, spread: 0.04, range: 0, cooldown: 80, turn: 3.2 },
} as const;
export const ROCKET = { speed: 27, gravity: 5, damage: 95, radius: 4.2, truckDamage: 0 };
/** What a hit on a grey is worth, by where it lands. */
export const ZONES = { head: 1.8, body: 1, limb: 0.7 };

export const SICKNESS = {
  vomit: { ticks: 75, chance: 0.006 },
  cough: { ticks: 48, chance: 0.01 },
  squat: { ticks: 90, chance: 0.004 },
  /** Per second as well: on a road that throws the truck about, with venom, and next to somebody at it. */
  ...{ queasy: 0.06, venom: 0.05, disgust: 0.09 },
} as const;
/** The bolts of saucers are venomous: heads swell until they burst, unless the wave ends before that. */
export const VENOM = { dose: 34, rises: 9, deadly: 100 };

export const SPECIES = {
  grey: { health: 60, halfWidth: 0.42, low: 0, high: 1.42, speed: 5, points: 1 },
  saucer: { health: 150, halfWidth: 1.5, low: -0.5, high: 0.75, speed: 9, points: 3 },
  mothership: { health: 950, halfWidth: 3.8, low: -1.2, high: 1.9, speed: 5, points: 15 },
} as const;
export const GREY = {
  /** How close they like to come, and how far they can shoot. */
  near: 8,
  far: 14,
  aimTicks: 22,
  cooldown: 65,
  leap: 8,
  /** Fast enough to flatten somebody. */
  crushSpeed: 4.5,
  mealTicks: 105,
  smells: 14,
};
/** Whoever is left this far behind knows a short cut, and turns up again this close, out of sight. */
export const SHORT_CUT = { from: 46, to: 27 };
export const SAUCER = { height: 7.5, cooldown: 62, crash: { damage: 60, radius: 4, truck: 12 } };
export const BOLT = { speed: 13, crewDamage: 26, truckDamage: 5, lives: 110 };

export const WAVE = { lull: seconds(5), first: seconds(3), lost: seconds(6), spawnEvery: 22 };
/** A wreck is replaced after this, if anybody else is still driving. */
export const NEW_TRUCK_AFTER = seconds(9);
/** How long the dead lie around. */
export const LIES_FOR = { alien: 240, body: 500 };
