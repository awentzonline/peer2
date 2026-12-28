/* The numbers to play with. Metres, seconds, and radians, unless it says ticks. */

export const TICK_RATE = 30;
/** Physics steps per tick: crashes at 100 km/h need short ones. */
export const SUBSTEPS = 4;

export const CARS = 8;
export const READY_TICKS = 3 * TICK_RATE;
export const ROUND_TICKS = 180 * TICK_RATE;
export const OVER_TICKS = 8 * TICK_RATE;

/** Stronger than on Earth, so that big cars do not seem to float. */
export const GRAVITY = 15;

/** Sizes of the car, relative to its centre of mass. */
export const BODY = {
  halfWidth: 0.95,
  halfLength: 2.25,
  bottom: -0.32,
  /** Where doors end and windows begin. */
  waist: 0.42,
  roof: 0.92,
};

export const WHEEL = {
  radius: 0.36,
  /** What is left to roll on: a flat tyre, or only the hub. */
  flatRadius: 0.27,
  hubRadius: 0.13,
  x: 0.84,
  z: 1.38,
  /** Height of the upper end of the spring, and its length when nothing pushes. */
  mount: -0.1,
  spring: 0.38,
  stiffness: 34,
  damping: 2.6,
  /** How quickly tyres stop sliding sideways. */
  cornering: 14,
};
/** Friction. Low enough to throw the tail out on dirt. */
export const GRIP = { tyre: 0.95, handbrake: 0.4, flat: 0.55, hub: 0.45, body: 0.45 };

export const ENGINE = {
  /** Acceleration with everything intact. */
  power: 18,
  topSpeed: 28,
  reverseSpeed: 18,
  braking: 16,
  drag: 0.25,
  /** Of a car that is about to die, compared with a healthy one. */
  limp: 0.4,
  /** Below this it burns, and gets worse by itself. */
  burning: 25,
  burnInterval: 18,
  /** Late in a round all engines overheat, so that it comes to an end. In ticks. */
  overheatAfter: 90 * TICK_RATE,
  overheatInterval: 28,
  /** Once all players are out, they should not have to watch for long. */
  hurryInterval: 6,
};
export const STEERING = { angle: 0.62, angleAtSpeed: 0.25, bend: 0.03 };

export const CRASH = {
  bounce: 0.3,
  friction: 0.35,
  /** Slower than this leaves no mark. */
  harmless: 2.5,
  damage: 5.2,
  /** Per tick and car, so that a pile-up does not finish anybody off at once. */
  mostDamage: 42,
  /** Part of the damage that both get, whoever is to blame. The rest goes to the one who was hit. */
  shared: 0.3,
  /** How much of a hit reaches the engine, by where it lands. */
  engineFront: 0.38,
  engineElsewhere: 0.15,
  /** Hard hits throw cars into the air a little. Not realistic, but more fun. */
  hop: 0.16,
  wallDamage: 1.1,
};

/** The dirt bowl. */
export const ARENA = {
  radius: 40,
  bankStart: 28,
  bankHeight: 2.3,
  moundRadius: 9,
  moundHeight: 1.7,
  /** Two jumps, on opposite sides. */
  jumpAt: 19,
  jumpHeight: 1.7,
  jumpLength: 9,
  jumpHalfWidth: 3,
  /** Width of the slopes at their sides, gentle enough to drive over. */
  jumpEdge: 3.5,
  startRadius: 26,
};
