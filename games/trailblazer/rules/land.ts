import { hash } from '@peer/net';
import { HALF_WIDTH, LENGTH } from './tuning.ts';

/*
 * The country between Missouri and Oregon. All of it follows from one number, the seed, so only
 * that travels. The picture is made from the same functions: what you see is what you walk on.
 */

export interface Region {
  name: 'prairie' | 'plains' | 'badlands' | 'mountains' | 'valley';
  title: string;
  from: number;
  /** Height of the hills, in metres. */
  hills: number;
  /** How stony it is away from the trail, from 0 to 1. */
  stones: number;
  /** The chance that a water hole is bad. */
  badWater: number;
}

export const REGIONS: readonly Region[] = [
  {
    name: 'prairie',
    title: 'Kansas prairie',
    from: -Infinity,
    hills: 2,
    stones: 0.5,
    badWater: 0.3,
  },
  { name: 'plains', title: 'High plains', from: 340, hills: 3, stones: 0.7, badWater: 0.45 },
  { name: 'badlands', title: 'Badlands', from: 650, hills: 5, stones: 1, badWater: 0.7 },
  { name: 'mountains', title: 'Rocky Mountains', from: 960, hills: 7, stones: 1, badWater: 0.2 },
  { name: 'valley', title: 'Oregon country', from: 1235, hills: 4, stones: 0.6, badWater: 0.15 },
];
/** Regions fade into each other over this distance. */
const BORDER = 60;

export const LANDMARKS = [
  { title: 'Independence', x: 0, fort: false },
  { title: 'Fort Kearny', x: 370, fort: true },
  { title: 'Chimney Rock', x: 570, fort: false },
  { title: 'Fort Laramie', x: 660, fort: true },
  { title: 'South Pass', x: 960, fort: false },
  { title: 'Fort Hall', x: 1060, fort: true },
  { title: 'Oregon City', x: LENGTH, fort: false },
] as const;
export const FORTS = LANDMARKS.filter(({ fort }) => fort);
/** Forts stand next to the trail, not on it. */
export const FORT_ASIDE = 24;
export const fortAt = (x: number): { x: number; z: number } => ({ x, z: trailZ(x) - FORT_ASIDE });

export interface River {
  title: string;
  x: number;
  half: number;
  /** Away from the ford. */
  deep: number;
  /** Where it can be crossed on foot. */
  ford: number;
  /** Height of the water. */
  level: number;
}
export interface Pond {
  x: number;
  z: number;
  radius: number;
  bad: boolean;
  level: number;
}
export interface Land {
  seed: number;
  rivers: readonly River[];
  ponds: readonly Pond[];
}

const RIVERS = [
  { title: 'Kansas River', x: 235, half: 8, deep: 1.7 },
  { title: 'Platte River', x: 485, half: 14, deep: 1.5 },
  { title: 'Green River', x: 890, half: 9, deep: 2 },
  { title: 'Snake River', x: 1190, half: 11, deep: 2.2 },
];
const FORD = { half: 9, slope: 8, depth: 0.55 };
/** Next to the water there are no stones. */
const SILT = { wide: 38, fades: 12 };
/** Between the water and the top of the bank. */
const BANK = 0.4;
const POND_XS = [110, 175, 320, 420, 545, 610, 720, 780, 830, 1010, 1110, 1290, 1400];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const smooth = (t: number): number => {
  const s = clamp(t, 0, 1);
  return s * s * (3 - 2 * s);
};

/** Smooth noise from 0 to 1, with hills about one unit wide. */
export function noise(x: number, z: number, salt: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = smooth(x - ix);
  const tz = smooth(z - iz);
  const near = hash(ix, iz, salt) * (1 - tx) + hash(ix + 1, iz, salt) * tx;
  const far = hash(ix, iz + 1, salt) * (1 - tx) + hash(ix + 1, iz + 1, salt) * tx;
  return near * (1 - tz) + far * tz;
}

export const regionAt = (x: number): Region =>
  REGIONS.findLast(({ from }) => x >= from) ?? (REGIONS[0] as Region);

/** Two neighbouring regions, and how much of the second one there is here. */
export function regionMix(x: number): { from: Region; to: Region; t: number } {
  const to = regionAt(x + BORDER / 2);
  const from = regionAt(x - BORDER / 2);
  return { from, to, t: from === to ? 0 : smooth((x - to.from) / BORDER + 0.5) };
}

/** Where wagons have gone before, as the distance from the middle of the valley. */
export function trailZ(x: number): number {
  const fade = smooth(x / 130) * smooth((LENGTH - x) / 130);
  return (28 * Math.sin(x / 88) + 12 * Math.sin(x / 37 + 2)) * fade;
}

/** How hard the ground is on wagons, from 0 on the trail to 1. */
export function roughness(x: number, z: number): number {
  const away = Math.abs(z - trailZ(x)) - 8;
  if (away <= 0 || x < 60 || x > LENGTH - 60) return 0;
  // Silt along the rivers: whoever looks for the ford has to leave the trail.
  const bank = Math.min(...RIVERS.map((river) => Math.abs(x - riverX(river, z)) - river.half));
  if (bank <= SILT.wide) return 0;
  const { from, to, t } = regionMix(x);
  const stones = from.stones + (to.stones - from.stones) * t;
  const inland = smooth((bank - SILT.wide) / SILT.fades);
  return inland * smooth(away / 10) * smooth((noise(x / 24, z / 24, 7) - 0.42) / 0.2) * stones;
}

/** Forts stand on level ground. */
function openGround(x: number, z: number): number {
  for (const fort of FORTS) {
    if (Math.abs(x - fort.x) > 34) continue;
    const middle = trailZ(fort.x) - FORT_ASIDE;
    const level = 1 - smooth((Math.hypot(x - fort.x, z - middle) - 15) / 17);
    if (level > 0) return slopes(x, z) * (1 - level) + slopes(fort.x, middle) * level;
  }
  return slopes(x, z);
}

function slopes(x: number, z: number): number {
  const climb = 34 * smooth(x / 960) * (1 - 0.85 * smooth((x - 985) / 400));
  const { from, to, t } = regionMix(x);
  const near = smooth((Math.abs(z - trailZ(x)) - 4) / 30);
  const hills = (from.hills + (to.hills - from.hills) * t) * (0.3 + 0.7 * near);
  const roll = noise(x / 44, z / 44, 1) - 0.5 + (noise(x / 15, z / 15, 2) - 0.5) * 0.3;
  const edge = Math.max(0, Math.abs(z) - HALF_WIDTH + 8);
  const wall = smooth(edge / 80) * (hills + 1.5) * (2.5 + 5 * noise(x / 38, z / 38, 3));
  return climb + roll * 2 * hills + wall;
}

const lands = new Map<number, Land>();

/** Everything about the country that differs from one journey to the next. */
export function landOf(seed: number): Land {
  const known = lands.get(seed);
  if (known) return known;
  const rivers = RIVERS.map((river, i) => {
    // The first one is where everybody says it is. After that, floods have moved some.
    const moved = i > 0 && hash(seed, i, 1) > 0.35;
    const side = hash(seed, i, 2) < 0.5 ? -1 : 1;
    const away = moved ? side * (24 + hash(seed, i, 3) * 18) : 0;
    const ford = clamp(trailZ(river.x) + away, -75, 75);
    return { ...river, ford, level: openGround(river.x, trailZ(river.x)) - 1 };
  });
  const ponds = POND_XS.map((place, i) => {
    const x = place + (hash(seed, i, 4) - 0.5) * 24;
    const side = hash(seed, i, 5) < 0.5 ? -1 : 1;
    const z = clamp(trailZ(x) + side * (17 + hash(seed, i, 6) * 16), -80, 80);
    const bad = hash(seed, i, 7) < regionAt(x).badWater;
    return { x, z, radius: 4.5 + hash(seed, i, 8) * 2, bad, level: openGround(x, z) - 0.35 };
  });
  const land = { seed, rivers, ponds };
  if (lands.size > 8) lands.clear();
  lands.set(seed, land);
  return land;
}

/** Rivers wind a little, by this much to each side. */
const WINDS = 9;
export const riverX = (river: Pick<River, 'x'>, z: number): number =>
  river.x + WINDS * Math.sin(z / 34 + river.x);

/** Depth of the water in the middle of the river. */
function channel(river: River, z: number): number {
  const deep = smooth((Math.abs(z - river.ford) - FORD.half) / FORD.slope);
  return FORD.depth + (river.deep - FORD.depth) * deep;
}

export function riverAt(land: Land, x: number, z: number, margin = 0): River | undefined {
  return land.rivers.find((river) => {
    const reach = river.half + margin;
    // Most places are far from any river, which is quicker to find out.
    return Math.abs(x - river.x) < reach + WINDS && Math.abs(x - riverX(river, z)) < reach;
  });
}

/** How deep the river is here; 0 on land. Water holes are too shallow to matter. */
export function waterDepth(land: Land, x: number, z: number): number {
  const river = riverAt(land, x, z);
  if (!river) return 0;
  const across = (x - riverX(river, z)) / river.half;
  return Math.max(0, bed(river, across, z));
}

const bed = (river: River, across: number, z: number) =>
  channel(river, z) * (1 - across ** 4) - BANK * across ** 4;

export function groundHeight(land: Land, x: number, z: number): number {
  const river = riverAt(land, x, z, 20);
  if (river) {
    const across = Math.abs(x - riverX(river, z)) - river.half;
    if (across <= 0) return river.level - bed(river, 1 + across / river.half, z);
    const away = smooth(across / 20);
    return (river.level + BANK) * (1 - away) + openGround(x, z) * away;
  }
  const open = openGround(x, z);
  for (const pond of land.ponds) {
    const away = Math.hypot(x - pond.x, z - pond.z) - pond.radius;
    if (away > 9) continue;
    if (away <= 0) return pond.level + 0.12 + 0.12 * Math.max(-4, away);
    const t = smooth(away / 9);
    return (pond.level + 0.12) * (1 - t) + open * t;
  }
  return open;
}

/** The closest place to drink: a water hole, by its index, or a river, as -1. */
export function nearestWater(
  land: Land,
  x: number,
  z: number,
  reach: number,
  skip: (pond: number) => boolean,
): { x: number; z: number; pond: number } | undefined {
  let best: { x: number; z: number; pond: number } | undefined;
  let bestDistance = reach;
  land.ponds.forEach((pond, i) => {
    const distance = Math.hypot(x - pond.x, z - pond.z);
    if (distance >= bestDistance || skip(i)) return;
    const edge = (pond.radius + 0.4) / Math.max(distance, 0.1);
    best = { x: pond.x + (x - pond.x) * edge, z: pond.z + (z - pond.z) * edge, pond: i };
    bestDistance = distance;
  });
  for (const river of land.rivers) {
    const middle = riverX(river, z);
    const distance = Math.abs(x - middle);
    if (distance >= bestDistance) continue;
    best = { x: middle + Math.sign(x - middle || 1) * (river.half - 0.2), z, pond: -1 };
    bestDistance = distance;
  }
  return best;
}
