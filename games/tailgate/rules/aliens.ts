import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Alien, Person, Truck } from './entities.ts';
import { atOffset, chaseAt, groundHeight, heightAt, isFlat, moveAlong, offsetOf } from './land.ts';
import { aboard, die, hurtPerson, isExposed } from './people.ts';
import { crash, hurtAlien, tumble } from './shots.ts';
import { hurtTruck, isDriving, speedOf, toTruck, toWorld } from './truck.ts';
import {
  AHEAD,
  BEAM,
  BOLT,
  GRAVITY,
  GREY,
  LEVEL,
  LIES_FOR,
  ROAD,
  SAUCER,
  SPECIES,
  TICK_RATE,
  TRUCK,
} from './tuning.ts';

const DT = 1 / TICK_RATE;

/** Whom they are after: a truck with people, or somebody on foot. */
interface Target {
  id: EntityId;
  who: Truck | Person;
}

/** What the visitors do. */
export function moveAliens(draft: Draft): void {
  const targets = targetsOf(draft);
  for (const [id, alien] of draft.all('alien')) {
    alien.ticks = Math.min(255, alien.ticks + 1);
    alien.cooldown = Math.max(0, alien.cooldown - 1);
    if (alien.action === 'dead') {
      fall(draft, id, alien);
      continue;
    }
    const target = nearest(draft, targets, alien);
    if (alien.species === 'grey') walk(draft, id, alien, target);
    else fly(draft, id, alien, target);
    alien.x = clamp(alien.x, LEVEL.min - 30, LEVEL.max + 30);
    alien.z = clamp(alien.z, -110, 110);
  }
  // Whoever got away recovers.
  for (const [, person] of draft.all('person')) {
    person.pressure = Math.max(0, person.pressure - BEAM.eases);
  }
  for (const [id, truck] of draft.all('truck')) if (isDriving(truck)) runOver(draft, id, truck);
}

function targetsOf(draft: Draft): Target[] {
  const people = draft.all('person');
  const full = new Set(people.map(([, { truck }]) => truck));
  return [
    ...draft
      .all('truck')
      .filter(([id, truck]) => full.has(id) && isDriving(truck))
      .map(([id, who]) => ({ id, who })),
    ...people.filter(([, { truck }]) => truck === 0).map(([id, who]) => ({ id, who })),
  ];
}

/** Without those who have died since. */
function nearest(draft: Draft, targets: readonly Target[], { x }: Alien): Target | undefined {
  let best: Target | undefined;
  for (const target of targets) {
    if (!draft.entities.has(target.id)) continue;
    if (!best || Math.abs(target.who.x - x) < Math.abs(best.who.x - x)) best = target;
  }
  return best;
}

function fall(draft: Draft, id: EntityId, alien: Alien): void {
  if (alien.species === 'grey') {
    tumble(alien);
    if (alien.ticks >= LIES_FOR.alien) draft.entities.delete(id);
    return;
  }
  alien.vy -= GRAVITY * 0.55 * DT;
  alien.x += alien.vx * DT;
  alien.y += alien.vy * DT;
  alien.z += alien.vz * DT;
  if (alien.y + SPECIES[alien.species].low > heightAt(alien.x, alien.z)) return;
  crash(draft, alien, alien.species === 'mothership' ? 2 : 1);
  draft.entities.delete(id);
}

function walk(draft: Draft, id: EntityId, alien: Alien, target: Target | undefined): void {
  const ground = heightAt(alien.x, alien.z);
  const flying = alien.y > ground + 0.02 || alien.vy > 0;
  if (flying) {
    alien.vy -= GRAVITY * DT;
  } else {
    alien.y = ground;
    alien.vy = 0;
    if (alien.action === 'leap') start(alien, 'free');
    think(draft, id, alien, target);
  }
  moveAlong(alien, alien.x + alien.vx * DT);
  alien.vz = 0;
  // Not while there is something to eat.
  if (target && alien.meal === 0) spreadOut(id, alien, target.who);
  const under = heightAt(alien.x, alien.z);
  alien.y = flying ? Math.max(under, alien.y + alien.vy * DT) : under;
  if (alien.vy > 0 && !flying) alien.y += alien.vy * DT;
}

/** They come to whoever they are after from across the road, too, but not all to one spot. */
function spreadOut(id: EntityId, alien: Alien, target: Truck | Person): void {
  const offset = offsetOf(alien.x, alien.z);
  const wanted = offsetOf(target.x, target.z) + (bites(id, target) ? 0 : ((id % 5) - 2) * 1.7);
  const goal = clamp(wanted, ROAD.left + 1, ROAD.right - 0.5);
  alien.z = atOffset(alien.x, towards(offset, goal, 2.2 * DT));
}

/** Half of them want to feel something between their teeth. */
const bites = (id: EntityId, who: Truck | Person): who is Person =>
  who.kind === 'person' && id % 2 === 0;
const inReach = (alien: Alien, who: Person, more = 0): boolean =>
  Math.abs(who.x - alien.x) < GREY.bite.reach + more &&
  Math.abs(who.z - alien.z) < GREY.bite.reach + more;

function start(alien: Alien, action: Alien['action']): void {
  alien.action = action;
  alien.ticks = 0;
}

function think(draft: Draft, id: EntityId, alien: Alien, target: Target | undefined): void {
  if (eats(draft, id, alien)) return;
  const pace = SPECIES.grey.speed * (0.8 + 0.4 * ((id * 7) % 5) * 0.2);
  if (!target) {
    alien.vx = towards(alien.vx, 0, 1);
    if (alien.action !== 'free') start(alien, 'free');
    return;
  }
  const { who } = target;
  const away = who.x - alien.x;
  const distance = Math.abs(away);
  alien.right = away > 0;
  if (alien.action === 'bite') return bite(draft, id, alien, target);
  if (alien.action === 'aim') {
    alien.vx = towards(alien.vx, 0, 1.2);
    if (alien.ticks < GREY.aimTicks) return;
    const muzzle = { x: alien.x + Math.sign(away) * 0.6, y: alien.y + 1 };
    shoot(draft, id, alien, target, muzzle);
    alien.cooldown = GREY.cooldown + Math.floor(draft.random(id) * 50);
    return start(alien, 'free');
  }
  // Some of them see it coming.
  const closing = -Math.sign(away) * (who.vx - alien.vx);
  const jumps = id % 3 !== 0;
  if (closing > 6 && distance < 3 + closing * 0.32 && jumps && draft.random(id, 3) < 0.11) {
    alien.vy = GREY.leap;
    alien.vx = Math.sign(away) * 2;
    return start(alien, 'leap');
  }
  if (bites(id, who)) {
    alien.vx = towards(alien.vx, distance > 0.6 ? Math.sign(away) * pace * 1.1 : 0, 0.8);
    if (inReach(alien, who) && alien.cooldown < 255 && who.y - alien.y < 1) {
      if (alien.cooldown === 0) start(alien, 'bite');
      return;
    }
    if (distance < GREY.near) return;
  }
  const near = GREY.near + (id % 4) * 1.3;
  if (
    distance < GREY.far * (1 + chaseAt(alien.x)) &&
    alien.cooldown === 0 &&
    draft.random(id, 4) < 0.12
  ) {
    return start(alien, 'aim');
  }
  const wanted =
    distance > near ? Math.sign(away) * pace : distance < 4 ? -Math.sign(away) * pace : 0;
  alien.vx = towards(alien.vx, wanted, 0.7);
}

function bite(draft: Draft, id: EntityId, alien: Alien, { id: whom, who }: Target): void {
  alien.vx = towards(alien.vx, who.vx, 1);
  if (alien.ticks < GREY.bite.ticks) return;
  start(alien, 'free');
  alien.cooldown = GREY.bite.cooldown;
  if (who.kind !== 'person' || !inReach(alien, who, 0.4)) return;
  const part = (['neck', 'arm_L', 'arm_R', 'head', 'chest'] as const)[id % 5] ?? 'neck';
  hurtPerson(draft, whom, who, GREY.bite.damage, 'bite', part);
}

/** Half of them would rather eat than fight. */
function eats(draft: Draft, id: EntityId, alien: Alien): boolean {
  if (id % 2 !== 0) return false;
  const known = draft.entities.get(alien.meal);
  let body = known?.kind === 'body' ? known : undefined;
  if (!body) {
    alien.meal = 0;
    const found = draft
      .all('body')
      .filter(
        ([, { x, y, ticks }]) =>
          ticks > 30 && Math.abs(x - alien.x) < GREY.smells && Math.abs(y - alien.y) < 4,
      )
      .sort(([, a], [, b]) => Math.abs(a.x - alien.x) - Math.abs(b.x - alien.x))[0];
    if (found) [alien.meal, body] = found;
  }
  if (!body) {
    if (alien.action === 'eat') start(alien, 'free');
    return false;
  }
  const away = body.x - alien.x;
  if (Math.abs(away) > 0.9) {
    if (alien.action !== 'free') start(alien, 'free');
    alien.right = away > 0;
    alien.vx = towards(alien.vx, Math.sign(away) * SPECIES.grey.speed, 0.7);
    alien.z += (body.z - 0.3 - alien.z) * 0.1;
    return true;
  }
  alien.vx = 0;
  if (alien.action !== 'eat') start(alien, 'eat');
  body.eaten = Math.min(127, body.eaten + 1);
  if (body.eaten >= GREY.mealTicks) {
    draft.entities.delete(alien.meal);
    alien.meal = 0;
    alien.health = SPECIES.grey.health;
    start(alien, 'free');
  }
  return true;
}

function fly(draft: Draft, id: EntityId, alien: Alien, target: Target | undefined): void {
  const big = alien.species === 'mothership';
  const { speed } = SPECIES[alien.species];
  const sway = Math.sin(draft.tick * (big ? 0.012 : 0.024) + id * 1.7);
  // In a chase they fly in front of the truck, where they can be seen.
  const who = target?.who;
  const chase = who ? chaseAt(who.x) : 0;
  const lead = who ? who.vx * 0.5 * (1 - chase) + AHEAD.saucer * chase : 0;
  const over = who ? who.x + lead + sway * (big ? 6 : 11) * (1 - 0.6 * chase) : alien.x;
  const bob = Math.sin(draft.tick * 0.05 + id);
  const height = groundHeight(alien.x) + SAUCER.height + (big ? 5.5 : (id % 3) * 1.6) + bob * 0.6;
  const steer = (value: number, gap: number) =>
    towards(value, Math.max(-1, Math.min(1, gap / 5)) * speed * 1.4, big ? 0.3 : 0.7);
  const pace = who ? who.vx * chase : 0;
  alien.vx = steer(alien.vx - pace, over - alien.x) + pace;
  alien.vy = steer(alien.vy, height - alien.y);
  moveAlong(alien, alien.x + alien.vx * DT);
  alien.y += alien.vy * DT;
  if (who) {
    const wide = 2.5 + 3.5 * chase;
    const side = offsetOf(who.x, who.z) + wide * Math.sin(draft.tick * 0.031 + id * 2.3);
    const offset = towards(offsetOf(alien.x, alien.z), side, (1.6 + 3.4 * chase) * DT);
    alien.z = atOffset(alien.x, offset);
  }
  alien.right = alien.vx > 0;
  if (alien.prey !== 0 && (!beam(draft, alien) || alien.action === 'beam')) return;
  if (!target || alien.cooldown > 0) return;
  if (Math.abs(target.who.x - alien.x) > 17 + 9 * chase) return;
  const from = { x: alien.x, y: alien.y + SPECIES[alien.species].low };
  if (alien.action !== 'aim') {
    // Whoever sits in a cab is safe from the beam. Then there are only bolts.
    if (!big || draft.random(id, 5) < BEAM.mothership) alien.prey = choosePrey(draft, id, target);
    return start(alien, 'aim');
  }
  if (alien.ticks < BEAM.aimTicks * (alien.prey === 0 ? 0.7 : 1)) return;
  if (alien.prey !== 0) return start(alien, 'beam');
  start(alien, 'free');
  shoot(draft, id, alien, target, from);
  alien.cooldown = big ? 14 : SAUCER.cooldown + Math.floor(draft.random(id) * 40);
}

function choosePrey(draft: Draft, id: EntityId, { id: whom, who }: Target): EntityId {
  if (who.kind === 'person') return whom;
  const people = aboard(draft, whom).filter(([, person]) => isExposed(person));
  return people[Math.floor(draft.random(id, 6) * people.length)]?.[0] ?? 0;
}

/** Keeps the beam on somebody's head until it bursts. Returns whether there is still somebody. */
function beam(draft: Draft, alien: Alien): boolean {
  const person = draft.entities.get(alien.prey);
  const lost =
    person?.kind !== 'person' ||
    !isExposed(person) ||
    Math.hypot(person.x - alien.x, person.z - alien.z) > BEAM.reach * (1 + 0.5 * chaseAt(alien.x));
  if (!lost && alien.action === 'aim') return true;
  if (!lost) {
    person.pressure = Math.min(BEAM.bursts, person.pressure + BEAM.rises + BEAM.eases);
    if (person.pressure < BEAM.bursts) return true;
    die(draft, alien.prey, person, 'beam', 'head');
  }
  alien.prey = 0;
  alien.cooldown = BEAM.cooldown;
  start(alien, 'free');
  return false;
}

function shoot(
  draft: Draft,
  id: EntityId,
  alien: Alien,
  { id: whom, who }: Target,
  from: { x: number; y: number },
): void {
  const dice = draft.random(id, 10);
  let goal = { x: who.x, y: who.y + 1.1, z: who.z };
  if (who.kind === 'truck') {
    // At somebody on it, or at the truck itself.
    const people = aboard(draft, whom).filter(([, person]) => isExposed(person));
    const one = people[Math.floor(dice * 2 * people.length)]?.[1];
    goal = one ? { x: one.x, y: one.y + 1.1, z: one.z } : toWorld(who, (dice - 0.5) * 4, 0.2);
  }
  const flight = Math.hypot(goal.x - from.x, goal.y - from.y, goal.z - alien.z) / BOLT.speed;
  // They know where it is going, but not quite.
  const lead = flight * (0.45 + 0.6 * draft.random(id, 11));
  const flat = isFlat(who.x);
  const [dx, dy] = [goal.x + who.vx * lead - from.x, goal.y - from.y];
  const dz = goal.z + (flat ? 0 : who.vz * lead) - alien.z;
  const long = (flat ? Math.hypot(dx, dy) : Math.hypot(dx, dy, dz)) || 1;
  draft.add({
    ...{ kind: 'bolt', ...from, z: alien.z, age: 0 },
    ...{ vx: (dx / long) * BOLT.speed, vy: (dy / long) * BOLT.speed },
    vz: flat ? dz / Math.max(0.2, long / BOLT.speed) : (dz / long) * BOLT.speed,
  });
}

/** Greys are soft. */
function runOver(draft: Draft, id: EntityId, truck: Truck): void {
  const flat = isFlat(truck.x);
  for (const [, alien] of draft.all('alien')) {
    if (alien.species !== 'grey' || alien.action === 'dead') continue;
    const at = toTruck(truck, alien.x, alien.y + 0.5, alien.z);
    // From the side it is hard to see how close they are.
    if (Math.abs(at.z) > (flat ? 1.7 : 1.35)) continue;
    if (at.x > TRUCK.front + 0.2 || at.x < TRUCK.rear - 0.2) continue;
    if (at.y > TRUCK.waist || at.y < TRUCK.bottom - 1) continue;
    const speed = Math.abs(speedOf(truck));
    if ((flat ? Math.abs(truck.vx - alien.vx) : speed) > GREY.crushSpeed) {
      hurtAlien(draft, alien, 999, 'truck', truck.owner);
      alien.vx = truck.vx * 0.8;
      alien.vy = 3 + speed * 0.2;
      // Off to the side it was hit at.
      if (!flat) alien.vz = truck.vz * 0.8 + Math.sign(at.z) * 3;
      truck.vx *= 0.97;
      truck.vz *= 0.97;
      hurtTruck(draft, id, at.x, 1);
    } else {
      alien.vx = (at.x > 0 ? 1 : -1) * 6 + truck.vx;
    }
  }
}
