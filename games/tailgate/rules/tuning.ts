/* The numbers to play with. Distances in metres, speeds per second, times in ticks. */

export const TICK_RATE = 30;
export const seconds = (count: number): number => Math.round(count * TICK_RATE);

/** Where trucks can go. Behind both ends the road is closed. */
export const LEVEL = { min: 0, max: 900, start: 90, laneWidth: 3.6 };
export const TRUCKS = 4;
/** Its edges, as distances to the middle of the first lane: positive is right, or towards the camera. */
export const ROAD = {
  right: LEVEL.laneWidth / 2 + 0.5,
  left: -(TRUCKS - 0.5) * LEVEL.laneWidth - 0.5,
} as const;
/** Whether there is a chase at all. Without one, the whole road is straight and seen from the side. */
export const CHASE_ON: boolean = false;
/** Here the camera is behind the trucks, and they can be steered. It takes `swing` metres to get there. */
export const CHASE = { from: 300, to: 660, swing: 40 } as const;
/** Inside of the chase: rock on the left, nothing on the right. `over` metres at both ends lead to it. */
export const CLIFF = {
  ...{ from: 440, to: 610, over: 25 },
  /** Where the ground ends, as a distance to the middle of the first lane. */
  edge: ROAD.right + 1.2,
  drop: 45,
  wall: 20,
} as const;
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
  repair: 8,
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
export const STEERING = {
  /** Seen from the side: how fast one picks another place on the road to drive to, and how far away. */
  aside: 6,
  reach: 3,
  /** How fast the driver turns the wheel, per second. */
  hands: 5,
  /** How much a slow truck turns per metre, in radians. */
  lock: 0.16,
  /** What the front wheels can do in a bend, and what all of them can hold before the truck slides. */
  turn: 15,
  grip: 13.5,
  /** Beside the road there is less of it, and mud. */
  mud: { grip: 0.6, drag: 0.5 },
  /** Nobody turns round: this far from the direction of the road is the most. */
  most: 1.3,
} as const;
/** What happens beyond the edge: how fast it tips over, and at which depth each of the crew lets go. */
export const FALL = { push: 8, letsGo: 1.2 } as const;

/**
 * Where everybody goes: x is ahead, y up from the origin of the truck, z towards the camera. The first
 * one drives. The more there are, the less comfortable it gets.
 */
export const PLACES = [
  { x: -0.12, y: -0.36, z: -0.3 },
  ...[
    { x: -1.15, y: 0.05, z: 0.3 },
    { x: -1.8, y: 0.05, z: -0.35 },
    { x: -2.45, y: 0.05, z: 0.32 },
    { x: -1.25, y: 0.05, z: -0.42 },
    { x: -1.95, y: 0.05, z: 0.42 },
    { x: -2.55, y: 0.05, z: -0.42 },
  ],
  // On the roof and the hood. Nobody says that this is a good idea.
  { x: 0.5, y: 1.22, z: 0.25 },
  { x: -0.3, y: 1.22, z: -0.2 },
  { x: 1.7, y: 0.5, z: 0.1 },
] as const;
/** From this place on they do not stand in the bed. */
export const OUTSIDE = 7;
/** From the floor to where a gun is held, and from there to its muzzle. */
export const SHOULDER = 1.32;
export const MUZZLE = 0.95;

/** Different people in assets/cast.json. */
export const LOOKS = 9;
export const CREW = {
  health: 60,
  /** What they get back when a wave is over. */
  rest: 20,
  /** Nobody shoots into the bed or through the floor. */
  aim: { min: -0.75, max: Math.PI + 0.75 },
  /** How far to the side somebody can turn, in radians, before going over the top is shorter. */
  turn: 1.9,
  /** How badly they follow the mouse, in radians. */
  sloppy: 0.035,
  /** A gun goes off when it points this close to where it should. */
  close: 0.14,
};

/** Everybody who follows one player. When the last one of all crowds is dead, it is over. */
export const CROWD = {
  start: 5,
  /** Those who come later bring fewer. */
  later: 3,
  most: PLACES.length,
  /** How fast they run, and by how much they differ. */
  pace: 6.2,
  /** And across the road. */
  aside: 4.6,
  uneven: 0.05,
  /** Metres from one to the next. */
  gap: 0.95,
  /** How far the player can get ahead of the average of them. */
  leash: 4.5,
  /** From where they can get into a truck, and how fast that may be, compared to them. */
  reach: 7,
  hop: 7.5,
  /** Whoever jumps off a truck that is faster gets hurt, per metre per second. */
  safeJump: 9,
  jumpDamage: 3,
  /** Until a player who has lost everybody gets somebody from a friend. */
  borrow: seconds(2.5),
} as const;
/** What a landing does to those on the back, by how hard it is. Those outside have less to hold on to. */
export const BUMP = { from: 6.5, inside: 0.06, outside: 0.4, damage: 8 } as const;
/** A truck takes everybody along when it goes, but some of them live. */
export const WRECK = { least: 10, most: 72 } as const;

/** Trailers with people in them, who have to be told that it is safe. */
export const HIDEOUTS = [112, 250, 372, 470, 590, 690, 790] as const;
export const HIDING = {
  /** How close somebody has to be, for how long, and how slow. */
  near: 6,
  calls: seconds(1.6),
  next: seconds(0.7),
  slow: 2.5,
  /** The door of the trailer, behind the road. */
  door: ROAD.left - 6.5,
  most: 2,
  /** How likely there is somebody at the beginning. */
  some: 0.4,
  /** Greys at the door, and from how far away they are there. */
  guards: 2,
  notices: 34,
} as const;
/** Trucks stand around. When there are too few, another one turns up after a while. */
export const PARKED = { after: seconds(16), from: 60, to: 100 } as const;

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
  vomit: { ticks: 75, chance: 0.002 },
  cough: { ticks: 48, chance: 0.01 },
  squat: { ticks: 90, chance: 0.0003 },
  /** Per second as well: on a road that throws the truck about, and next to somebody at it. */
  ...{ queasy: 0.015, disgust: 0.02 },
} as const;
/**
 * The beam of a saucer makes a head swell until it bursts, in less than a second. It ends early when its
 * victim gets out of reach, or whenever the saucer has lost another `flinch` of its health.
 */
export const BEAM = {
  ...{ aimTicks: 24, rises: 4, bursts: 100, eases: 2 },
  ...{ reach: 19, flinch: 30, cooldown: 130 },
  /** How often a mothership uses it instead of a bolt. */
  mothership: 0.12,
};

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
  /** Half of them come close to whoever is on foot. */
  bite: { reach: 0.95, ticks: 12, damage: 20, cooldown: 34 },
};
/** Whoever is left this far behind knows a short cut, and turns up again this close, out of sight. */
export const SHORT_CUT = { from: 46, to: 27 };
export const SAUCER = {
  height: 7.5,
  cooldown: 62,
  crash: { damage: 60, radius: 4, truck: 12, people: 34 },
};
/** Where the camera is behind the truck, everybody comes from ahead, or nobody would see them. */
export const AHEAD = { spawn: 50, spread: 20, behind: 22, tooFar: 115, saucer: 17 };
export const BOLT = { speed: 13, crewDamage: 21, truckDamage: 13, lives: 110 };

export const WAVE = { lull: seconds(5), first: seconds(3), lost: seconds(6), spawnEvery: 22 };
/** How long the dead lie around. */
export const LIES_FOR = { alien: 240, body: 500, truck: 450 };
