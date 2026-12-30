import type { EntityId } from '@peer/net';
import type { Draft } from './draft.ts';
import type { Alien, Part, World } from './entities.ts';
import { groundHeight } from './land.ts';
import { hurtTruck, isDriving, laneOf, partAt, throwOff, toTruck } from './truck.ts';
import {
  BOLT,
  GRAVITY,
  LEVEL,
  ROCKET,
  SAUCER,
  SPECIES,
  TICK_RATE,
  VENOM,
  type WEAPONS,
  ZONES,
} from './tuning.ts';

interface Point {
  x: number;
  y: number;
}

export interface Reach {
  distance: number;
  /** Whom it hits; 0 for the ground or nobody. */
  id: EntityId;
}

/** How far a bullet gets. */
export function reachOf(world: World, from: Point, angle: number, range: number): Reach {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  let best: Reach = { distance: toGround(from, dx, dy, range), id: 0 };
  for (const [id, alien] of world) {
    if (alien.kind !== 'alien' || alien.action === 'dead') continue;
    const distance = distanceTo(alien, from, dx, dy);
    if (distance === undefined || distance > best.distance) continue;
    if (distance === best.distance && best.id !== 0 && best.id < id) continue;
    best = { distance, id };
  }
  return best;
}

function toGround(from: Point, dx: number, dy: number, range: number): number {
  const above = (t: number) => from.y + dy * t - groundHeight(from.x + dx * t);
  for (let t = 1; t < range; t += 1) {
    if (above(t) > 0) continue;
    let [low, high] = [t - 1, t];
    for (let i = 0; i < 5; i++) {
      const middle = (low + high) / 2;
      if (above(middle) > 0) low = middle;
      else high = middle;
    }
    return low;
  }
  return range;
}

/** Everybody is a box. */
function distanceTo(alien: Alien, from: Point, dx: number, dy: number): number | undefined {
  const { halfWidth, low, high } = SPECIES[alien.species];
  let [near, far] = [0, Infinity];
  for (const [start, way, a, b] of [
    [from.x, dx, alien.x - halfWidth, alien.x + halfWidth],
    [from.y, dy, alien.y + low, alien.y + high],
  ] as const) {
    if (Math.abs(way) < 1e-9) {
      if (start < a || start > b) return undefined;
      continue;
    }
    const [t1, t2] = [(a - start) / way, (b - start) / way];
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far ? near : undefined;
}

/** What of a grey is at this part of its height, from 0 to 1. `dice` picks the side. */
export function partOf(height: number, dice: number): Part {
  const pick = (...parts: Part[]) => parts[Math.floor(dice * parts.length)] ?? 'chest';
  if (height > 0.7) return 'head';
  if (height > 0.65) return 'neck';
  if (height > 0.37) return pick('chest', 'spine', 'chest', 'arm_L', 'arm_R', 'fore_L', 'fore_R');
  return pick('leg_L', 'leg_R', 'shin_L', 'shin_R');
}

const zoneOf = (part: Part): keyof typeof ZONES =>
  part === 'head' || part === 'neck' ? 'head' : part.includes('_') ? 'limb' : 'body';

export function fireBullet(
  draft: Draft,
  shooter: EntityId,
  from: Point,
  angle: number,
  { range, damage }: (typeof WEAPONS)['rifle' | 'shotgun' | 'launcher'],
  salt: number,
): void {
  const { id, distance } = reachOf(draft.entities, from, angle, range);
  const alien = draft.entities.get(id);
  if (alien?.kind !== 'alien') return;
  if (alien.species === 'grey') {
    const height = from.y + Math.sin(angle) * distance - alien.y;
    alien.part = partOf(height / SPECIES.grey.high, draft.random(id, 70 + salt));
    hurtAlien(draft, alien, damage * ZONES[zoneOf(alien.part)], 'bullet', shooter);
    alien.vx += Math.cos(angle) * damage * 0.03;
  } else {
    hurtAlien(draft, alien, damage, 'bullet', shooter);
  }
}

export function hurtAlien(
  draft: Draft,
  alien: Alien,
  damage: number,
  cause: Alien['cause'],
  by: EntityId,
): void {
  if (alien.action === 'dead') return;
  alien.health = Math.max(0, alien.health - Math.round(damage));
  if (alien.health > 0) return;
  Object.assign(alien, { action: 'dead', ticks: 0, cause, meal: 0 });
  if (cause === 'blast') alien.vy = Math.max(alien.vy, 6);
  const truck = draft.entities.get(by);
  if (truck?.kind === 'truck') truck.score += SPECIES[alien.species].points;
}

/** Hurts whoever is near, less so further away. `by` gets the points. */
export function explode(
  draft: Draft,
  at: Point,
  { radius, damage, truck: truckDamage = 0 }: { radius: number; damage: number; truck?: number },
  by: EntityId,
): void {
  const share = (distance: number) => Math.max(0, 1 - (distance / radius) ** 2);
  for (const [id, alien] of draft.all('alien')) {
    const { low, high, halfWidth } = SPECIES[alien.species];
    const [dx, dy] = [alien.x - at.x, alien.y + (low + high) / 2 - at.y];
    const near = share(Math.max(0, Math.hypot(dx, dy) - halfWidth));
    if (near === 0) continue;
    if (alien.species === 'grey') {
      alien.vx += Math.sign(dx || 1) * 9 * near;
      alien.part = partOf(draft.random(id, 80), draft.random(id, 81));
    }
    hurtAlien(draft, alien, damage * (0.3 + 0.7 * near), 'blast', by);
  }
  if (truckDamage === 0) return;
  for (const [id, truck] of draft.all('truck')) {
    const near = share(Math.max(0, Math.hypot(truck.x - at.x, truck.y - at.y) - 2));
    if (near > 0) hurtTruck(draft, id, toTruck(truck, at.x, at.y).x, truckDamage * near);
  }
}

/** Moves everything that flies, and finds out what it hits. */
export function moveShots(draft: Draft): void {
  const dt = 1 / TICK_RATE;
  for (const [id, rocket] of draft.all('rocket')) {
    rocket.age++;
    rocket.vy -= ROCKET.gravity * dt;
    const way = Math.hypot(rocket.vx, rocket.vy) * dt;
    const { distance } = reachOf(
      draft.entities,
      rocket,
      Math.atan2(rocket.vy, rocket.vx),
      way + 0.3,
    );
    rocket.x += rocket.vx * dt;
    rocket.y += rocket.vy * dt;
    const done = distance <= way || rocket.y <= groundHeight(rocket.x) || rocket.age > 110;
    if (done) explode(draft, rocket, ROCKET, rocket.owner);
    if (done || isOutside(rocket)) draft.entities.delete(id);
  }
  for (const [id, bolt] of draft.all('bolt')) {
    bolt.age++;
    // In small steps, or a fast truck would drive through between two of them.
    let hit = false;
    for (let i = 0; i < 3 && !hit; i++) {
      bolt.x += (bolt.vx * dt) / 3;
      bolt.y += (bolt.vy * dt) / 3;
      bolt.z += (bolt.vz * dt) / 3;
      hit = strike(draft, bolt);
    }
    const gone = bolt.age > BOLT.lives || bolt.y < groundHeight(bolt.x) || isOutside(bolt);
    if (hit || gone) draft.entities.delete(id);
  }
}

const isOutside = ({ x, y }: Point) => x < LEVEL.min - 35 || x > LEVEL.max + 35 || y > 55;

function strike(draft: Draft, bolt: Point & { z: number; venomous: boolean }): boolean {
  for (const [id, truck] of draft.all('truck')) {
    if (!isDriving(truck) || Math.abs(laneOf(truck) - bolt.z) > 1.7) continue;
    const hit = partAt(truck, bolt.x, bolt.y);
    if (hit === undefined) continue;
    if (hit === 'truck') {
      hurtTruck(draft, id, toTruck(truck, bolt.x, bolt.y).x, BOLT.truckDamage);
      return true;
    }
    const member = truck.crew[hit];
    if (!member || truck.immune > 0) return true;
    const up = toTruck(truck, bolt.x, bolt.y).y;
    member.part = partOf(up / 1.85, draft.random(id, 90 + hit));
    member.health = Math.max(0, member.health - BOLT.crewDamage);
    if (bolt.venomous) member.venom = Math.min(VENOM.deadly - 1, member.venom + VENOM.dose);
    if (member.health === 0) throwOff(draft, id, truck, hit, 'bolt', member.part);
    return true;
  }
  return false;
}

/** The dead fly, land and slide. */
export function tumble(thing: { x: number; y: number; vx: number; vy: number }): void {
  const dt = 1 / TICK_RATE;
  thing.vy -= GRAVITY * dt;
  thing.x += thing.vx * dt;
  thing.y += thing.vy * dt;
  const ground = groundHeight(thing.x);
  if (thing.y > ground) return;
  thing.y = ground;
  thing.vy = 0;
  thing.vx = Math.abs(thing.vx) < 0.4 ? 0 : thing.vx * 0.84;
}

export const crash = (draft: Draft, at: Point, size: number): void =>
  explode(
    draft,
    at,
    {
      radius: SAUCER.crash.radius * size,
      damage: SAUCER.crash.damage * size,
      truck: SAUCER.crash.truck * size,
    },
    0,
  );
