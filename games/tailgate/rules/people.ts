import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Body, Crowd, Input, Part, Person, Truck, Weapon } from './entities.ts';
import { atOffset, heightAt, isFlat, moveAlong, offsetOf } from './land.ts';
import { fireBullet, wayOf } from './shots.ts';
import { isDriving, toWorld } from './truck.ts';
import {
  BUMP,
  CREW,
  CROWD,
  GRAVITY,
  LEVEL,
  LOOKS,
  MUZZLE,
  OUTSIDE,
  PLACES,
  ROCKET,
  SHOULDER,
  SICKNESS,
  TICK_RATE,
  VENOM,
  WEAPONS,
  WRECK,
} from './tuning.ts';

const DT = 1 / TICK_RATE;
const ARMS = Object.keys(WEAPONS) as Weapon[];

/** All who follow a player, by id. */
export const peopleOf = (draft: Draft, owner: EntityId): [EntityId, Person][] =>
  draft.all('person').filter(([, person]) => person.owner === owner);

export const aboard = (draft: Draft, truck: EntityId): [EntityId, Person][] =>
  draft.all('person').filter(([, person]) => person.truck === truck);

/** Whom something can hit from outside: the driver sits behind steel. */
export const isExposed = ({ truck, seat }: Person): boolean => truck === 0 || seat !== 0;

/**
 * Somebody new, with whatever gun they own: as different from the others as possible. `dice` is from 0 to 1, and decides both.
 */
export function recruit(
  others: readonly Pick<Person, 'look' | 'weapon'>[],
  dice: number,
): Pick<Person, 'look' | 'weapon'> {
  const least = <T>(
    all: readonly T[],
    isIt: (other: (typeof others)[number], one: T) => boolean,
  ) => {
    const counts = all.map((one) => others.filter((other) => isIt(other, one)).length);
    return all.filter((_, i) => counts[i] === Math.min(...counts));
  };
  const looks = least([...Array(LOOKS).keys()], (other, look) => other.look === look);
  const arms = least(ARMS, (other, arm) => other.weapon === arm);
  const at = dice * looks.length;
  return {
    look: looks[Math.floor(at)] ?? 0,
    weapon: arms[Math.floor((at % 1) * arms.length)] ?? 'rifle',
  };
}

export function createPerson(
  who: Pick<Person, 'look' | 'weapon'>,
  owner: EntityId,
  { x, z }: { x: number; z: number },
): Person {
  return {
    ...{ kind: 'person', owner, ...who, x, y: heightAt(x, z), z, vx: 0, vy: 0, vz: 0 },
    ...{ truck: 0, seat: 0, aim: 0.1, turn: 0, cooldown: 0, health: CREW.health },
    ...{ venom: 0, action: 'fine', ticks: 0, part: 'none' },
  };
}

/** Where the gun of somebody is held. In a truck, that turns and tilts with it. */
export const shoulderOf = ({ x, y, z }: Pick<Person, 'x' | 'y' | 'z'>) => ({
  ...{ x, y: y + SHOULDER, z },
});

/** An angle such that the way from any other goes over the top, and never through the truck. */
export function overTheTop(angle: number): number {
  const turned = angle < -Math.PI / 2 ? angle + 2 * Math.PI : angle;
  return clamp(turned, CREW.aim.min, CREW.aim.max);
}

/**
 * How to point at something: an angle in an upright plane, and which way that plane goes. Whatever is
 * behind is over the top, so that nobody has to turn their plane for it.
 */
export function pointAt(dx: number, dy: number, dz: number): { angle: number; turn: number } {
  const around = Math.atan2(dz, dx);
  const behind = Math.abs(around) > CREW.turn;
  const away = Math.hypot(dx, dz);
  return {
    angle: Math.atan2(dy, behind ? -away : away),
    turn: behind ? around - Math.sign(around) * Math.PI : around,
  };
}

/** Everybody goes where they should be, and does what the player points at, in their own way and time. */
export function controlPeople(draft: Draft, owner: EntityId, crowd: Crowd, input: Input): void {
  const people = peopleOf(draft, owner);
  const found = draft.entities.get(crowd.truck);
  const truck = found?.kind === 'truck' && isDriving(found) ? found : undefined;
  let rank = 0;
  for (const [id, person] of people) {
    person.ticks = Math.min(511, person.ticks + 1);
    person.cooldown = Math.max(0, person.cooldown - 1);
    if (person.truck === 0) {
      if (truck) hopOn(draft, crowd.truck, truck, person);
      if (person.truck === 0) walk(id, person, crowd, truck, rank++);
    }
    if (person.truck !== 0) ride(draft, person);
    suffer(draft, id, person, people);
    if (!draft.entities.has(id) || person.action !== 'fine') continue;
    // Whoever drives has no hand free, unless there is nobody else.
    const drives = person.truck !== 0 && person.seat === 0;
    if (!drives || people.length === 1) aimAndShoot(draft, owner, id, person, crowd, input);
  }
}

function hopOn(draft: Draft, id: EntityId, truck: Truck, person: Person): void {
  const near = Math.abs(truck.x - person.x) < 2.6 && Math.abs(truck.z - person.z) < 1.9;
  if (!near || person.action !== 'fine' || person.vy > 0.5) return;
  if (Math.abs(truck.vx - person.vx) > CROWD.hop) return;
  const taken = new Set(aboard(draft, id).map(([, { seat }]) => seat));
  const seat = PLACES.findIndex((_, i) => !taken.has(i));
  if (seat < 0) return;
  Object.assign(person, { truck: id, seat });
}

/** Stays in its place, which moves. */
function ride(draft: Draft, person: Person): void {
  const truck = draft.entities.get(person.truck);
  if (truck?.kind !== 'truck') {
    person.truck = 0;
    return;
  }
  // Somebody has to.
  const all = aboard(draft, person.truck);
  if (person === all[0]?.[1] && all.every(([, { seat }]) => seat !== 0)) person.seat = 0;
  const { x, y, z } = PLACES[person.seat] ?? PLACES[0];
  Object.assign(person, toWorld(truck, x, y, isFlat(truck.x) ? 0 : z));
  Object.assign(person, { vx: truck.vx, vy: truck.vy, vz: truck.vz });
}

/** Runs to its place around the player, or after the truck. */
function walk(
  id: EntityId,
  person: Person,
  crowd: Crowd,
  truck: Truck | undefined,
  rank: number,
): void {
  const ground = heightAt(person.x, person.z);
  if (person.y > ground + 0.05 || person.vy > 0) {
    person.vy -= GRAVITY * DT;
    person.x += person.vx * DT;
    person.z += person.vz * DT;
    person.y = Math.max(heightAt(person.x, person.z), person.y + person.vy * DT);
    if (person.y <= ground) person.vy = 0;
    return;
  }
  // One to the left, one to the right, and so on, in three rows.
  const side = rank % 2 === 0 ? 1 : -1;
  const x = truck ? truck.x - 0.8 : crowd.x + side * Math.ceil(rank / 2) * CROWD.gap;
  const lane = offsetOf(crowd.x, crowd.z);
  const offset = truck ? offsetOf(truck.x, truck.z) + 1.4 : lane + ((rank % 3) - 1) * 0.75;
  const pace = CROWD.pace * (1.08 + ((id % 5) - 2) * CROWD.uneven);
  const gap = x - person.x;
  const well = person.action === 'fine';
  const wanted = !well || Math.abs(gap) < 0.2 ? 0 : clamp(gap * 5, -pace, pace);
  person.vx = towards(person.vx, wanted, 1.1);
  moveAlong(person, clamp(person.x + person.vx * DT, LEVEL.min, LEVEL.max));
  if (well) {
    const at = towards(offsetOf(person.x, person.z), offset, (rank === 0 ? 5.2 : 4.8) * DT);
    person.z = atOffset(person.x, at);
  }
  person.y = heightAt(person.x, person.z);
  person.vy = 0;
  person.vz = 0;
}

/** Lets go of the truck, or is told to. They fly on as fast as it was. */
export function hopOff(draft: Draft, id: EntityId, person: Person, up = 4): void {
  const truck = draft.entities.get(person.truck);
  person.truck = 0;
  person.seat = 0;
  if (truck?.kind !== 'truck') return;
  person.vx = truck.vx * 0.85 + (draft.random(id, 21) - 0.5) * 3;
  person.vz = isFlat(truck.x) ? 0 : truck.vz * 0.85;
  person.vy = Math.max(0.1, truck.vy) * 0.5 + up * (0.7 + draft.random(id, 22) * 0.6);
  person.y = Math.max(person.y, heightAt(person.x, person.z)) + 0.1;
}

/** A hard landing: not everybody holds on. */
export function shakeOff(draft: Draft, truck: EntityId, force: number): void {
  if (force < BUMP.from) return;
  for (const [id, person] of aboard(draft, truck)) {
    if (person.seat === 0) continue;
    const chance = person.seat >= OUTSIDE ? BUMP.outside : BUMP.inside;
    if (draft.random(id, 23) > chance * (force / BUMP.from)) continue;
    hopOff(draft, id, person);
    hurtPerson(draft, id, person, BUMP.damage, 'jump', 'none');
  }
}

/** The truck is gone. Whoever is lucky only flies. */
export function leaveWreck(draft: Draft, truck: EntityId): void {
  for (const [id, person] of aboard(draft, truck)) {
    hopOff(draft, id, person, 8);
    person.vx += (draft.random(id, 24) - 0.5) * 8;
    const damage = WRECK.least + draft.random(id, 25) * (WRECK.most - WRECK.least);
    hurtPerson(draft, id, person, damage, 'wreck', 'none');
  }
}

export function hurtPerson(
  draft: Draft,
  id: EntityId,
  person: Person,
  damage: number,
  cause: Body['cause'],
  part: Part,
): void {
  if (!draft.entities.has(id)) return;
  person.health = Math.max(0, person.health - Math.round(damage));
  if (part !== 'none') person.part = part;
  if (person.health === 0) die(draft, id, person, cause, part);
}

export function die(
  draft: Draft,
  id: EntityId,
  person: Person,
  cause: Body['cause'],
  part: Part,
): void {
  const chance = (salt: number) => draft.random(id, 50 + salt);
  const force = cause === 'wreck' || cause === 'blast' ? 2.2 : person.truck === 0 ? 0.3 : 1;
  const { x, y, z, look, vx, vz, action } = person;
  draft.entities.delete(id);
  draft.add({
    ...{ kind: 'body', look, cause, part, ticks: 0, eaten: 0, sick: action !== 'fine' },
    ...{ x, y: cause === 'fall' ? y : Math.max(y, heightAt(x, z)), z },
    vx: vx * 0.7 + (chance(0) - 0.5) * 5 * force,
    // Seen from the side, they stay near the road.
    vz: isFlat(x) ? 0 : vz * 0.7 + (chance(2) - 0.5) * 5 * force,
    vy: 1 + (3 + chance(1) * 2.5) * force,
  });
}

function aimAndShoot(
  draft: Draft,
  owner: EntityId,
  id: EntityId,
  person: Person,
  crowd: Crowd,
  input: Input,
): void {
  const weapon = WEAPONS[person.weapon];
  const from = shoulderOf(person);
  const flat = isFlat(crowd.x);
  const [dx, dy] = [crowd.x + input.aimX - from.x, crowd.y + input.aimY - from.y];
  const dz = flat ? 0 : crowd.z + input.aimZ - from.z;
  const away = Math.hypot(dx, dz);
  // A rocket falls on its way.
  const drop = person.weapon === 'launcher' ? (ROCKET.gravity * away) / (2 * ROCKET.speed ** 2) : 0;
  const sway = Math.sin(draft.tick * 0.07 + id * 2.1) + Math.sin(draft.tick * 0.031 + id);
  const { angle, turn } = pointAt(dx, dy + drop * away, dz);
  const wanted = overTheTop(angle + sway * CREW.sloppy * 0.5);
  person.turn = towards(person.turn, turn, weapon.turn / TICK_RATE);
  person.aim = towards(person.aim, wanted, weapon.turn / TICK_RATE);
  if (!input.fire || person.cooldown > 0) return;
  if (Math.hypot(person.aim - wanted, person.turn - turn) > CREW.close) return;

  // Not all at once, and never quite as fast as the time before.
  person.cooldown =
    weapon.cooldown + Math.floor(draft.random(id, 40) * Math.min(6, weapon.cooldown / 2));
  const spread = (salt: number) => (draft.random(id, salt) * 2 - 1) * weapon.spread;
  const bend = (i: number) => person.aim + spread(60 + i);
  const bendTurn = (i: number) => (flat ? 0 : person.turn + spread(200 + i));
  if (person.weapon === 'launcher') {
    const way = wayOf(bend(0), bendTurn(0));
    draft.add({
      ...{ kind: 'rocket', owner, age: 0 },
      ...{ x: from.x + way.x * MUZZLE, y: from.y + way.y * MUZZLE, z: from.z + way.z * MUZZLE },
      vx: way.x * ROCKET.speed + person.vx * 0.5,
      vy: way.y * ROCKET.speed,
      vz: way.z * ROCKET.speed + (flat ? 0 : person.vz * 0.5),
    });
  }
  for (let i = 0; i < weapon.pellets; i++) {
    // From the shoulder, or whoever stands right in front of it would be safe.
    fireBullet(draft, owner, from, wayOf(bend(i), bendTurn(i)), weapon, i + id * 8);
  }
}

/** Being on the back of a truck is not good for everybody. */
function suffer(
  draft: Draft,
  id: EntityId,
  person: Person,
  people: readonly [EntityId, Person][],
): void {
  const chance = (salt: number) => draft.random(id, 100 + salt);
  if (person.venom > 0 && draft.tick % Math.round(TICK_RATE / VENOM.rises) === 0) {
    person.venom = Math.min(VENOM.deadly, person.venom + 1);
    if (person.venom >= VENOM.deadly) return die(draft, id, person, 'venom', 'head');
  }
  if (person.action !== 'fine') {
    if (person.ticks < SICKNESS[person.action].ticks) return;
    person.action = 'fine';
    person.ticks = 0;
  }
  // Once per second, but not for all of them in the same tick. Drivers pull themselves together.
  if ((draft.tick + id * 11) % TICK_RATE !== 0) return;
  if (person.truck !== 0 && person.seat === 0) return;
  const truck = draft.entities.get(person.truck);
  const rough = truck?.kind === 'truck' && (Math.abs(truck.spin) > 0.9 || Math.abs(truck.vy) > 5);
  const disgusting = people.some(
    ([other, { action, x }]) =>
      other !== id && Math.abs(x - person.x) < 4 && (action === 'vomit' || action === 'squat'),
  );
  const nausea =
    SICKNESS.vomit.chance +
    (rough ? SICKNESS.queasy : 0) +
    (person.venom > 0 ? SICKNESS.venom : 0) +
    // It goes round, but not for ever.
    (disgusting ? (SICKNESS.disgust * 2) / Math.max(2, people.length - 1) : 0);
  const start = (action: 'vomit' | 'cough' | 'squat') =>
    Object.assign(person, { action, ticks: 0 });
  if (chance(0) < nausea) start('vomit');
  else if (chance(1) < SICKNESS.cough.chance) start('cough');
  else if (chance(2) < SICKNESS.squat.chance) start('squat');
}

/** The fight is over, and they get better. */
export function rest(person: Person): void {
  person.health = Math.min(CREW.health, person.health + CREW.rest);
  person.venom = 0;
}
