import type { EntityId } from '@peer/net';
import { clamp, type Draft } from './draft.ts';
import type { Alien, Part, Weapon, World } from './entities.ts';
import { groundHeight, heightAt, isFlat } from './land.ts';
import { hurtPerson, isExposed } from './people.ts';
import { hurtTruck, isBodywork, isDriving, toTruck } from './truck.ts';
import {
  BEAM,
  BOLT,
  GRAVITY,
  LEVEL,
  ROCKET,
  SAUCER,
  SPECIES,
  TICK_RATE,
  type WEAPONS,
  ZONES,
} from './tuning.ts';

interface Point {
  x: number;
  y: number;
  z: number;
}

/** A direction, one metre long, from an angle in an upright plane and the way that plane goes. */
export const wayOf = (angle: number, turn: number): Point => ({
  x: Math.cos(angle) * Math.cos(turn),
  y: Math.sin(angle),
  z: Math.cos(angle) * Math.sin(turn),
});

export interface Reach {
  distance: number;
  /** Whom it hits; 0 for the ground or nobody. */
  id: EntityId;
}

/** How far a bullet gets. Fired in a part that is seen from the side, it ignores how far away things are. */
export function reachOf(world: World, from: Point, way: Point, range: number): Reach {
  let best: Reach = { distance: toGround(from, way, range), id: 0 };
  for (const [id, alien] of world) {
    if (alien.kind !== 'alien' || alien.action === 'dead') continue;
    const distance = distanceTo(alien, from, way);
    if (distance === undefined || distance > best.distance) continue;
    if (distance === best.distance && best.id !== 0 && best.id < id) continue;
    best = { distance, id };
  }
  return best;
}

function toGround(from: Point, way: Point, range: number): number {
  const flat = isFlat(from.x);
  const above = (t: number) => {
    const x = from.x + way.x * t;
    return from.y + way.y * t - (flat ? groundHeight(x) : heightAt(x, from.z + way.z * t));
  };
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
function distanceTo(alien: Alien, from: Point, way: Point): number | undefined {
  const { halfWidth, low, high } = SPECIES[alien.species];
  let [near, far] = [0, Infinity];
  const sides = [
    [from.x, way.x, alien.x - halfWidth, alien.x + halfWidth],
    [from.y, way.y, alien.y + low, alien.y + high],
  ] as [number, number, number, number][];
  if (!isFlat(from.x)) sides.push([from.z, way.z, alien.z - halfWidth, alien.z + halfWidth]);
  for (const [start, step, a, b] of sides) {
    if (Math.abs(step) < 1e-9) {
      if (start < a || start > b) return undefined;
      continue;
    }
    const [t1, t2] = [(a - start) / step, (b - start) / step];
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
  way: Point,
  { range, damage }: (typeof WEAPONS)[Weapon],
  salt: number,
): void {
  const { id, distance } = reachOf(draft.entities, from, way, range);
  const alien = draft.entities.get(id);
  if (alien?.kind !== 'alien') return;
  if (alien.species === 'grey') {
    const height = from.y + way.y * distance - alien.y;
    alien.part = partOf(height / SPECIES.grey.high, draft.random(id, 70 + salt));
    hurtAlien(draft, alien, damage * ZONES[zoneOf(alien.part)], 'bullet', shooter);
    alien.vx += way.x * damage * 0.03;
    alien.vz += way.z * damage * 0.03;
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
  const before = Math.ceil(alien.health / BEAM.flinch);
  alien.health = Math.max(0, alien.health - Math.round(damage));
  if (alien.prey !== 0 && Math.ceil(alien.health / BEAM.flinch) < before) {
    Object.assign(alien, { action: 'free', ticks: 0, prey: 0, cooldown: BEAM.cooldown / 2 });
  }
  if (alien.health > 0) return;
  Object.assign(alien, { action: 'dead', ticks: 0, cause, meal: 0, prey: 0 });
  if (cause === 'blast') alien.vy = Math.max(alien.vy, 6);
  const crowd = draft.entities.get(by);
  if (crowd?.kind === 'crowd') crowd.score += SPECIES[alien.species].points;
}

interface Blast {
  radius: number;
  damage: number;
  /** What it does to trucks, and to people. */
  truck?: number;
  people?: number;
}

/** Hurts whoever is near, less so further away. `by` gets the points. */
export function explode(
  draft: Draft,
  at: Point,
  { radius, damage, truck: truckDamage = 0, people = 0 }: Blast,
  by: EntityId,
): void {
  const flat = isFlat(at.x);
  const share = (distance: number) => Math.max(0, 1 - (distance / radius) ** 2);
  for (const [id, alien] of draft.all('alien')) {
    const { low, high, halfWidth } = SPECIES[alien.species];
    const [dx, dy] = [alien.x - at.x, alien.y + (low + high) / 2 - at.y];
    const dz = flat ? 0 : alien.z - at.z;
    const near = share(Math.max(0, Math.hypot(dx, dy, dz) - halfWidth));
    if (near === 0) continue;
    if (alien.species === 'grey') {
      alien.vx += Math.sign(dx || 1) * 9 * near;
      alien.vz += Math.sign(dz) * 7 * near;
      alien.part = partOf(draft.random(id, 80), draft.random(id, 81));
    }
    hurtAlien(draft, alien, damage * (0.3 + 0.7 * near), 'blast', by);
  }
  if (people > 0) {
    for (const [id, person] of draft.all('person')) {
      if (!isExposed(person)) continue;
      const near = share(Math.hypot(person.x - at.x, person.y + 0.9 - at.y, person.z - at.z));
      // Whoever is on a truck can duck.
      const damage = people * near * (person.truck === 0 ? 1 : 0.3);
      if (near > 0) hurtPerson(draft, id, person, damage, 'blast', 'none');
    }
  }
  if (truckDamage === 0) return;
  for (const [id, truck] of draft.all('truck')) {
    const near = share(Math.max(0, Math.hypot(truck.x - at.x, truck.y - at.y, truck.z - at.z) - 2));
    if (near > 0) hurtTruck(draft, id, toTruck(truck, at.x, at.y, at.z).x, truckDamage * near);
  }
}

/** Moves everything that flies, and finds out what it hits. */
export function moveShots(draft: Draft): void {
  const dt = 1 / TICK_RATE;
  for (const [id, rocket] of draft.all('rocket')) {
    rocket.age++;
    rocket.vy -= ROCKET.gravity * dt;
    const speed = Math.hypot(rocket.vx, rocket.vy, rocket.vz);
    const step = speed * dt;
    const way = { x: rocket.vx / speed, y: rocket.vy / speed, z: rocket.vz / speed };
    const { distance } = reachOf(draft.entities, rocket, way, step + 0.3);
    rocket.x += rocket.vx * dt;
    rocket.y += rocket.vy * dt;
    rocket.z += rocket.vz * dt;
    const done = distance <= step || rocket.y <= heightAt(rocket.x, rocket.z) || rocket.age > 110;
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
    const gone = bolt.age > BOLT.lives || bolt.y < heightAt(bolt.x, bolt.z) || isOutside(bolt);
    if (hit || gone) draft.entities.delete(id);
  }
}

const isOutside = ({ x, y, z }: Point) =>
  x < LEVEL.min - 35 || x > LEVEL.max + 35 || y > 55 || y < -65 || Math.abs(z) > 115;

function strike(draft: Draft, bolt: Point): boolean {
  for (const [id, truck] of draft.all('truck')) {
    if (!isDriving(truck) || !isBodywork(truck, bolt)) continue;
    // Nobody shoots at a truck that just stands there, so it does not get in the way either.
    if (truck.owner === 0) continue;
    hurtTruck(draft, id, toTruck(truck, bolt.x, bolt.y, bolt.z).x, BOLT.truckDamage);
    return true;
  }
  const flat = isFlat(bolt.x);
  for (const [id, person] of draft.all('person')) {
    const up = bolt.y - person.y;
    if (!isExposed(person) || Math.abs(person.x - bolt.x) > 0.34 || up < 0 || up > 1.85) continue;
    if (Math.abs(person.z - bolt.z) > (flat ? 0.85 : 0.5)) continue;
    const part = partOf(up / 1.85, draft.random(id, 90));
    hurtPerson(draft, id, person, BOLT.crewDamage, 'bolt', part);
    return true;
  }
  return false;
}

/** The dead fly, land and slide. */
export function tumble(thing: Point & { vx: number; vy: number; vz: number }): void {
  const dt = 1 / TICK_RATE;
  thing.vy = Math.max(-39, thing.vy - GRAVITY * dt);
  thing.x += thing.vx * dt;
  thing.y += thing.vy * dt;
  thing.z = clamp(thing.z + thing.vz * dt, -110, 110);
  const ground = heightAt(thing.x, thing.z);
  if (thing.y > ground) return;
  thing.y = ground;
  thing.vy = 0;
  const slide = (speed: number) => (Math.abs(speed) < 0.4 ? 0 : speed * 0.84);
  thing.vx = slide(thing.vx);
  thing.vz = slide(thing.vz);
}

export const crash = (draft: Draft, at: Point, size: number): void =>
  explode(
    draft,
    at,
    {
      radius: SAUCER.crash.radius * size,
      damage: SAUCER.crash.damage * size,
      truck: SAUCER.crash.truck * size,
      people: SAUCER.crash.people * size,
    },
    0,
  );
