import type { EntityId } from '@peer/net';
import { type Draft, towards } from './draft.ts';
import type { Alien, Truck } from './entities.ts';
import { groundHeight } from './land.ts';
import { crash, hurtAlien, tumble } from './shots.ts';
import { hurtTruck, isDriving, laneOf, toTruck, toWorld } from './truck.ts';
import {
  BOLT,
  GRAVITY,
  GREY,
  LEVEL,
  LIES_FOR,
  PLACES,
  SAUCER,
  SPECIES,
  TICK_RATE,
  TRUCK,
} from './tuning.ts';

const DT = 1 / TICK_RATE;

/** What the visitors do. */
export function moveAliens(draft: Draft): void {
  const trucks = draft.all('truck').filter(([, truck]) => isDriving(truck));
  for (const [id, alien] of draft.all('alien')) {
    alien.ticks = Math.min(255, alien.ticks + 1);
    alien.cooldown = Math.max(0, alien.cooldown - 1);
    if (alien.action === 'dead') {
      fall(draft, id, alien);
      continue;
    }
    const target = nearest(trucks, alien);
    if (alien.species === 'grey') walk(draft, id, alien, target);
    else fly(draft, id, alien, target);
    alien.x = Math.max(LEVEL.min - 30, Math.min(LEVEL.max + 30, alien.x));
  }
  for (const [id, truck] of trucks) runOver(draft, id, truck);
}

function nearest(trucks: readonly [EntityId, Truck][], { x }: { x: number }): Truck | undefined {
  let best: Truck | undefined;
  for (const [, truck] of trucks) {
    if (!best || Math.abs(truck.x - x) < Math.abs(best.x - x)) best = truck;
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
  if (alien.y + SPECIES[alien.species].low > groundHeight(alien.x)) return;
  crash(draft, alien, alien.species === 'mothership' ? 2 : 1);
  draft.entities.delete(id);
}

function walk(draft: Draft, id: EntityId, alien: Alien, target: Truck | undefined): void {
  const ground = groundHeight(alien.x);
  const flying = alien.y > ground + 0.02 || alien.vy > 0;
  if (flying) {
    alien.vy -= GRAVITY * DT;
  } else {
    alien.y = ground;
    alien.vy = 0;
    if (alien.action === 'leap') start(alien, 'free');
    think(draft, id, alien, target);
  }
  alien.x += alien.vx * DT;
  alien.y = flying
    ? Math.max(groundHeight(alien.x), alien.y + alien.vy * DT)
    : groundHeight(alien.x);
  if (alien.vy > 0 && !flying) alien.y += alien.vy * DT;
}

function start(alien: Alien, action: Alien['action']): void {
  alien.action = action;
  alien.ticks = 0;
}

function think(draft: Draft, id: EntityId, alien: Alien, target: Truck | undefined): void {
  if (eats(draft, id, alien)) return;
  const pace = SPECIES.grey.speed * (0.8 + 0.4 * ((id * 7) % 5) * 0.2);
  if (!target) {
    alien.vx = towards(alien.vx, 0, 1);
    if (alien.action !== 'free') start(alien, 'free');
    return;
  }
  const away = target.x - alien.x;
  const distance = Math.abs(away);
  alien.right = away > 0;
  if (alien.action === 'aim') {
    alien.vx = towards(alien.vx, 0, 1.2);
    if (alien.ticks < GREY.aimTicks) return;
    shoot(draft, id, alien, target, { x: alien.x + Math.sign(away) * 0.6, y: alien.y + 1 }, false);
    alien.cooldown = GREY.cooldown + Math.floor(draft.random(id) * 50);
    return start(alien, 'free');
  }
  // Some of them see it coming.
  const closing = -Math.sign(away) * (target.vx - alien.vx);
  const jumps = id % 3 !== 0;
  if (closing > 6 && distance < 3 + closing * 0.32 && jumps && draft.random(id, 3) < 0.11) {
    alien.vy = GREY.leap;
    alien.vx = Math.sign(away) * 2;
    return start(alien, 'leap');
  }
  const near = GREY.near + (id % 4) * 1.3;
  if (distance < GREY.far && alien.cooldown === 0 && draft.random(id, 4) < 0.12) {
    return start(alien, 'aim');
  }
  const wanted =
    distance > near ? Math.sign(away) * pace : distance < 4 ? -Math.sign(away) * pace : 0;
  alien.vx = towards(alien.vx, wanted, 0.7);
}

/** Half of them would rather have a bite than fight. */
function eats(draft: Draft, id: EntityId, alien: Alien): boolean {
  if (id % 2 !== 0) return false;
  const known = draft.entities.get(alien.meal);
  let body = known?.kind === 'body' ? known : undefined;
  if (!body) {
    alien.meal = 0;
    const found = draft
      .all('body')
      .filter(([, { x, ticks }]) => ticks > 30 && Math.abs(x - alien.x) < GREY.smells)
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

function fly(draft: Draft, id: EntityId, alien: Alien, target: Truck | undefined): void {
  const big = alien.species === 'mothership';
  const { speed } = SPECIES[alien.species];
  const sway = Math.sin(draft.tick * (big ? 0.012 : 0.024) + id * 1.7);
  const over = target ? target.x + target.vx * 0.5 + sway * (big ? 6 : 11) : alien.x;
  const bob = Math.sin(draft.tick * 0.05 + id);
  const height = groundHeight(alien.x) + SAUCER.height + (big ? 5.5 : (id % 3) * 1.6) + bob * 0.6;
  const steer = (value: number, gap: number) =>
    towards(value, Math.max(-1, Math.min(1, gap / 5)) * speed * 1.4, big ? 0.3 : 0.7);
  alien.vx = steer(alien.vx, over - alien.x);
  alien.vy = steer(alien.vy, height - alien.y);
  alien.x += alien.vx * DT;
  alien.y += alien.vy * DT;
  alien.right = alien.vx > 0;
  if (!target || alien.cooldown > 0 || Math.abs(target.x - alien.x) > 17) return;
  const from = { x: alien.x, y: alien.y + SPECIES[alien.species].low };
  if (alien.action !== 'aim') return start(alien, 'aim');
  if (alien.ticks < 18) return;
  start(alien, 'free');
  shoot(draft, id, alien, target, from, true);
  alien.cooldown = big ? 14 : SAUCER.cooldown + Math.floor(draft.random(id) * 40);
}

function shoot(
  draft: Draft,
  id: EntityId,
  alien: Alien,
  target: Truck,
  from: { x: number; y: number },
  venomous: boolean,
): void {
  // At somebody on the back, or at the truck itself.
  const dice = draft.random(id, 10);
  const place = PLACES[Math.floor(dice * 6)];
  const goal = place
    ? toWorld(target, place.x, TRUCK.bedFloor + 1.1)
    : toWorld(target, (dice - 0.5) * 4, 0.2);
  const flight = Math.hypot(goal.x - from.x, goal.y - from.y) / BOLT.speed;
  // They know where it is going, but not quite.
  const lead = target.vx * flight * (0.45 + 0.6 * draft.random(id, 11));
  const [dx, dy] = [goal.x + lead - from.x, goal.y - from.y];
  const long = Math.hypot(dx, dy) || 1;
  draft.add({
    ...{ kind: 'bolt', ...from, z: alien.z, venomous, age: 0 },
    ...{ vx: (dx / long) * BOLT.speed, vy: (dy / long) * BOLT.speed },
    vz: (laneOf(target) - alien.z) / Math.max(0.2, long / BOLT.speed),
  });
}

/** Greys are soft. */
function runOver(draft: Draft, id: EntityId, truck: Truck): void {
  for (const [, alien] of draft.all('alien')) {
    if (alien.species !== 'grey' || alien.action === 'dead') continue;
    const at = toTruck(truck, alien.x, alien.y + 0.5);
    if (at.x > TRUCK.front + 0.2 || at.x < TRUCK.rear - 0.2) continue;
    if (at.y > TRUCK.waist || at.y < TRUCK.bottom - 1) continue;
    if (Math.abs(truck.vx - alien.vx) > GREY.crushSpeed) {
      hurtAlien(draft, alien, 999, 'truck', id);
      alien.vx = truck.vx * 0.8;
      alien.vy = 3 + Math.abs(truck.vx) * 0.2;
      truck.vx *= 0.97;
      hurtTruck(draft, id, at.x, 1);
    } else {
      alien.vx = (at.x > 0 ? 1 : -1) * 6 + truck.vx;
    }
  }
}
