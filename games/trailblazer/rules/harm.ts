import type { EntityId } from '@peer/net';
import { type Draft, distance, nearest, turn, yawTo } from './draft.ts';
import {
  type Animal,
  type Bandit,
  type Cause,
  type Input,
  NO_WOUND,
  type Part,
  type Pioneer,
  type Place,
  type Player,
  type Wound,
} from './entities.ts';
import { groundHeight } from './land.ts';
import { bulletReach } from './solid.ts';
import { RIFLE, SPECIES, seconds } from './tuning.ts';

const EYES = 1.5;

export function hurtPlayer(player: Player, damage: number): void {
  if (player.down > 0) return;
  player.health = Math.max(0, player.health - Math.round(damage));
  if (player.health > 0) return;
  player.down = 1;
  player.vx = player.vz = 0;
  player.aiming = false;
  player.task = 'none';
  player.work = 0;
}

export function hurtPioneer(pioneer: Pioneer, damage: number, cause: Cause): void {
  if (pioneer.action === 'dead') return;
  pioneer.health = Math.max(0, pioneer.health - Math.round(damage));
  if (pioneer.health > 0) return;
  Object.assign(pioneer, { action: 'dead', actionTicks: 0, cause, feral: false, target: 0 });
}

export function hurtAnimal(animal: Animal, damage: number): void {
  if (animal.mood === 'dead') return;
  animal.health = Math.max(0, animal.health - damage);
  if (animal.health > 0) return;
  Object.assign(animal, { mood: 'dead', moodTicks: 0, meat: SPECIES[animal.species].meat });
}

/** What a bandit was carrying is there for the taking. */
export function hurtBandit(draft: Draft, id: EntityId, bandit: Bandit, damage: number): void {
  if (bandit.action === 'dead') return;
  bandit.health = Math.max(0, bandit.health - damage);
  if (bandit.health > 0) return;
  bandit.action = 'dead';
  bandit.actionTicks = 0;
  const { x, z } = bandit;
  if (bandit.loot > 0) draft.add({ kind: 'crate', x, z, goods: 'food', amount: bandit.loot });
  else if (draft.random(id, 40) < 0.3)
    draft.add({ kind: 'crate', x, z, goods: 'medicine', amount: 1 });
  bandit.loot = 0;
}

/** Sends an animal off, away from whatever scared it. */
export function scare(animal: Animal, from: Place, ticks = seconds(5)): void {
  if (animal.mood === 'dead' || animal.species === 'snake') return;
  animal.yaw = yawTo(from, animal);
  animal.mood = 'flee';
  animal.moodTicks = ticks;
  animal.target = 0;
}

/** What a hit there does. */
export function zoneOf(part: Part): keyof typeof RIFLE.damage {
  if (/^(head|jaw|eyes|lids?|tongue|neck|ear)(_|$)/.test(part)) return 'head';
  if (/^(arm|fore|hand|leg|shin|foot|toe|tail|tip|rattle)(_|$)/.test(part)) return 'limb';
  return 'body';
}

const EXPOSED = ['chest', 'spine', 'arm_L', 'arm_R', 'leg_L', 'leg_R', 'head'] as const;

/** For those who shoot without cross hairs. */
export function woundSomewhere(draft: Draft, id: EntityId): Wound {
  const part = EXPOSED[Math.floor(draft.random(id, 42) * EXPOSED.length)] ?? 'chest';
  return { ...NO_WOUND, part };
}

/**
 * One bullet. It hits what the shooter saw in the cross hairs, or nothing: only the shooter's own
 * picture shows where the arms and legs of everybody were at that moment, and nobody should hit a
 * friend who was not in the way. All that is checked here is whether it can be true: the target may
 * be off the line by no more than it can have moved since, and nothing solid may be in between.
 */
export function shoot(draft: Draft, id: EntityId, shooter: Player, input: Input): void {
  strike(draft, id, shooter, input);
  for (const animal of draft.animals.values()) {
    if (animal.mood !== 'calm' || animal.species === 'bear') continue;
    if (distance(animal, shooter) < RIFLE.loud) scare(animal, shooter);
  }
}

function strike(draft: Draft, id: EntityId, shooter: Player, input: Input): void {
  const { target, wound } = input;
  const damage = RIFLE.damage[zoneOf(wound.part)];
  const animal = draft.animals.get(target);
  const bandit = draft.bandits.get(target);
  const pioneer = draft.pioneers.get(target);
  if (animal && animal.mood !== 'dead') {
    const { radius, height } = SPECIES[animal.species];
    if (!canHit(draft, shooter, input, animal, radius, height)) return;
    animal.wound = wound;
    hurtAnimal(animal, damage);
    // Bears take it personally; the others run.
    if (animal.species === 'bear') provoke(animal, id);
    else if (animal.species !== 'wolf' || draft.random(target, 41) < 0.5) scare(animal, shooter);
  } else if (bandit && bandit.action !== 'dead') {
    if (!canHit(draft, shooter, input, bandit, 0.45, 1.8)) return;
    bandit.wound = wound;
    hurtBandit(draft, target, bandit, damage);
    if (bandit.health > 0) bandit.target = id;
  } else if (pioneer && pioneer.action !== 'dead') {
    if (!canHit(draft, shooter, input, pioneer, 0.45, 1.8)) return;
    pioneer.wound = wound;
    hurtPioneer(pioneer, damage, 'bullet');
  }
}

function canHit(
  draft: Draft,
  shooter: Player,
  { yaw, pitch }: Input,
  at: Place,
  radius: number,
  height: number,
): boolean {
  const muzzle = { x: shooter.x, y: shooter.y + EYES, z: shooter.z };
  const level = Math.cos(pitch);
  const ray = { x: Math.sin(yaw) * level, y: Math.sin(pitch), z: Math.cos(yaw) * level };
  const x = at.x - muzzle.x;
  const z = at.z - muzzle.z;
  /** Over the ground, as the crow flies. */
  const along = (x * ray.x + z * ray.z) / level;
  const reach = bulletReach(draft.land, draft.wagons.values(), muzzle, ray, RIFLE.range) * level;
  if (along < -radius || along - radius > reach) return false;
  const leeway = Math.min(RIFLE.leeway, 0.6 + Math.max(0, along) * 0.25);
  const aside = Math.abs(x * ray.z - z * ray.x) / level;
  if (aside > radius + leeway) return false;
  const y = groundHeight(draft.land, at.x, at.z) + height / 2 - muzzle.y;
  if (Math.abs(y - (ray.y / level) * along) > height / 2 + leeway) return false;
  return !isBlocked(draft, muzzle, ray, along / level);
}

/** Whether wagons and walls let a shot through, to this height above the ground. */
export function hasClearShot(draft: Draft, from: Place, to: Place, height = EYES): boolean {
  const y = groundHeight(draft.land, from.x, from.z) + EYES;
  const up = groundHeight(draft.land, to.x, to.z) + height - y;
  const away = Math.hypot(distance(from, to), up);
  if (away < 0.5) return true;
  const start = { x: from.x, y, z: from.z };
  const ray = {
    x: (to.x - from.x) / away,
    y: up / away,
    z: (to.z - from.z) / away,
  };
  return bulletReach(draft.land, draft.wagons.values(), start, ray, away) > away - 0.01;
}

export function provoke(animal: Animal, target: EntityId): void {
  if (animal.mood === 'dead') return;
  animal.mood = 'hunt';
  animal.moodTicks = 0;
  animal.target = target;
}

function isBlocked(
  draft: Draft,
  from: { x: number; y: number; z: number },
  ray: { x: number; y: number; z: number },
  length: number,
): boolean {
  for (let t = 4; t < length - 2; t += 5) {
    const x = from.x + ray.x * t;
    const z = from.z + ray.z * t;
    if (groundHeight(draft.land, x, z) > from.y + ray.y * t) return true;
  }
  return false;
}

/** A blow with the butt of the rifle: knocks people out without killing them. */
export function clobber(draft: Draft, player: Player, reach: number, damage: number): void {
  const inFront = (thing: Place) =>
    distance(player, thing) < 0.8 || Math.abs(turn(player.yaw, yawTo(player, thing))) < 1.1;
  const animal = nearest(
    player,
    draft.animals,
    reach + 0.6,
    (a) => a.mood !== 'dead' && inFront(a),
  );
  const bandit = nearest(player, draft.bandits, reach, (b) => b.action !== 'dead' && inFront(b));
  const feral = nearest(player, draft.pioneers, reach, (p) => p.feral && inFront(p));
  if (feral) {
    Object.assign(feral[1], { action: 'stunned', actionTicks: 0, feral: false, target: 0 });
  } else if (bandit) {
    hurtBandit(draft, bandit[0], bandit[1], damage * 1.5);
  } else if (animal) {
    hurtAnimal(animal[1], damage);
    if (animal[1].species !== 'bear') scare(animal[1], player);
  }
}
