import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Input, Member, Truck, Weapon } from './entities.ts';
import { fireBullet } from './shots.ts';
import { laneOf, throwOff, toWorld } from './truck.ts';
import {
  CREW,
  LOOKS,
  MUZZLE,
  PLACES,
  ROCKET,
  SHOULDER,
  SICKNESS,
  TICK_RATE,
  TRUCK,
  VENOM,
  WEAPONS,
} from './tuning.ts';

const ARMS = Object.keys(WEAPONS) as Weapon[];

/**
 * Somebody who stands on the truck from now on, with whatever gun they own. Nobody looks like the
 * others there or has the same gun. `dice` is from 0 to 1, and decides both.
 */
export function hire(crew: readonly Member[], index: number, dice: number): Member {
  const others = crew.filter((_, i) => i !== index);
  let look = Math.floor(dice * LOOKS) % LOOKS;
  while (others.some((other) => other.look === look)) look = (look + 1) % LOOKS;
  const free = ARMS.filter((arm) => others.every(({ weapon }) => weapon !== arm));
  const weapon = free[Math.floor(((dice * LOOKS) % 1) * free.length)] ?? 'rifle';
  return {
    ...{ look, weapon, aim: 0.1, cooldown: 0, health: CREW.health },
    ...{ venom: 0, action: 'fine', ticks: 0, part: 'none' },
  };
}

/** Where the gun of somebody is held. */
export function shoulderOf(truck: Pick<Truck, 'x' | 'y' | 'angle'>, index: number) {
  const place = PLACES[index] ?? PLACES[0];
  const feet = toWorld(truck, place.x, TRUCK.bedFloor);
  return { x: feet.x, y: feet.y + SHOULDER };
}

/** An angle such that the way from any other goes over the top, and never through the truck. */
export function overTheTop(angle: number): number {
  const turned = angle < -Math.PI / 2 ? angle + 2 * Math.PI : angle;
  return clamp(turned, CREW.aim.min, CREW.aim.max);
}

/** Everybody on a truck does what the driver points at, in their own way and time. */
export function controlCrew(draft: Draft, id: EntityId, truck: Truck, input: Input): void {
  if (truck.wrecked) return;
  truck.crew.forEach((member, index) => {
    member.ticks = Math.min(511, member.ticks + 1);
    member.cooldown = Math.max(0, member.cooldown - 1);
    if (member.action === 'dead') {
      if (member.ticks < CREW.replacedAfter) return;
      Object.assign(member, hire(truck.crew, index, draft.random(id, 30 + index)));
      return;
    }
    suffer(draft, id, truck, member, index);
    if (member.action === 'fine') aimAndShoot(draft, id, truck, member, index, input);
  });
}

function aimAndShoot(
  draft: Draft,
  id: EntityId,
  truck: Truck,
  member: Member,
  index: number,
  input: Input,
): void {
  const weapon = WEAPONS[member.weapon];
  const from = shoulderOf(truck, index);
  const [dx, dy] = [truck.x + input.aimX - from.x, truck.y + input.aimY - from.y];
  // A rocket falls on its way.
  const drop =
    member.weapon === 'launcher' ? (ROCKET.gravity * Math.abs(dx)) / (2 * ROCKET.speed ** 2) : 0;
  const sway =
    Math.sin(draft.tick * 0.07 + index * 2.1 + id) + Math.sin(draft.tick * 0.031 + index);
  const wanted = overTheTop(Math.atan2(dy + drop * Math.abs(dx), dx) + sway * CREW.sloppy * 0.5);
  member.aim = towards(member.aim, wanted, weapon.turn / TICK_RATE);
  if (!input.fire || member.cooldown > 0 || Math.abs(member.aim - wanted) > CREW.close) return;

  // Not all at once, and never quite as fast as the time before.
  member.cooldown =
    weapon.cooldown + Math.floor(draft.random(id, 40 + index) * Math.min(6, weapon.cooldown / 2));
  const bend = (salt: number) =>
    member.aim + (draft.random(id, 60 + index * 10 + salt) * 2 - 1) * weapon.spread;
  const muzzle = (angle: number) => ({
    x: from.x + Math.cos(angle) * MUZZLE,
    y: from.y + Math.sin(angle) * MUZZLE,
  });
  if (member.weapon === 'launcher') {
    const angle = bend(0);
    draft.add({
      ...{ kind: 'rocket', ...muzzle(angle), z: laneOf(truck), owner: id, age: 0 },
      vx: Math.cos(angle) * ROCKET.speed + truck.vx * 0.5,
      vy: Math.sin(angle) * ROCKET.speed,
    });
  }
  for (let i = 0; i < weapon.pellets; i++) {
    const angle = bend(i);
    // From the shoulder, or whoever stands right in front of it would be safe.
    fireBullet(draft, id, from, angle, weapon, i);
  }
}

/** Being on the back of a truck is not good for everybody. */
function suffer(draft: Draft, id: EntityId, truck: Truck, member: Member, index: number): void {
  const chance = (salt: number) => draft.random(id, 100 + index * 10 + salt);
  if (member.venom > 0 && draft.tick % Math.round(TICK_RATE / VENOM.rises) === 0) {
    member.venom = Math.min(VENOM.deadly, member.venom + 1);
    if (member.venom >= VENOM.deadly) return throwOff(draft, id, truck, index, 'venom', 'head');
  }
  if (member.action !== 'fine') {
    if (member.action === 'dead' || member.ticks < SICKNESS[member.action].ticks) return;
    member.action = 'fine';
    member.ticks = 0;
  }
  // Once per second, but not for all of them in the same tick.
  if ((draft.tick + index * 11 + id * 7) % TICK_RATE !== 0) return;
  const others = truck.crew.filter((other) => other !== member);
  const nausea =
    SICKNESS.vomit.chance +
    (Math.abs(truck.spin) > 0.9 || Math.abs(truck.vy) > 5 ? SICKNESS.queasy : 0) +
    (member.venom > 0 ? SICKNESS.venom : 0) +
    (others.some(({ action }) => action === 'vomit' || action === 'squat') ? SICKNESS.disgust : 0);
  const start = (action: 'vomit' | 'cough' | 'squat') =>
    Object.assign(member, { action, ticks: 0 });
  if (chance(0) < nausea) start('vomit');
  else if (chance(1) < SICKNESS.cough.chance) start('cough');
  else if (chance(2) < SICKNESS.squat.chance) start('squat');
}

/** The fight is over: the dead are replaced, the others get better. */
export function restCrew(draft: Draft, id: EntityId, truck: Truck): void {
  truck.crew.forEach((member, index) => {
    if (member.action === 'dead') {
      Object.assign(member, hire(truck.crew, index, draft.random(id, 30 + index)));
    }
    member.health = CREW.health;
    member.venom = 0;
  });
}
