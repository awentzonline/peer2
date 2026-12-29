import type { EntityId } from '@peer/net';
import { type Draft, distance, nearest, turn, yawTo } from './draft.ts';
import type { Animal, Bandit, Cause, Input, Pioneer, Place, Player } from './entities.ts';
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

interface Hit {
  along: number;
  strike(): void;
}

/**
 * One bullet. The shooter saw everybody else a moment in the past, so the target that they had in
 * their cross hairs may be a little off the line, but not more than it can have moved since.
 */
export function shoot(draft: Draft, id: EntityId, shooter: Player, input: Input): void {
  const muzzle = { x: shooter.x, y: shooter.y + EYES, z: shooter.z };
  const level = Math.cos(input.pitch);
  const ray = {
    x: Math.sin(input.yaw) * level,
    y: Math.sin(input.pitch),
    z: Math.cos(input.yaw) * level,
  };
  const reach = bulletReach(draft.land, draft.wagons.values(), muzzle, ray, RIFLE.range);
  let first: Hit | undefined;
  const test = (
    target: EntityId,
    at: Place,
    radius: number,
    height: number,
    strike: () => void,
  ) => {
    const x = at.x - muzzle.x;
    const z = at.z - muzzle.z;
    const along = x * ray.x + z * ray.z;
    // `along` is shorter than the way of the bullet when it goes up or down.
    if (along < 0.3 || along > (first?.along ?? reach * level * level)) return;
    const aside = Math.abs(x * ray.z - z * ray.x) / level;
    const wide = radius + (target === input.target ? Math.min(RIFLE.leeway, along * 0.25) : 0);
    if (aside > wide) return;
    const y = groundHeight(draft.land, at.x, at.z) + height / 2 - muzzle.y;
    if (Math.abs(y - (ray.y / level) * along) > height / 2 + wide - radius + 0.1) return;
    if (isBlocked(draft, muzzle, ray, along)) return;
    first = { along, strike };
  };

  for (const [target, animal] of draft.animals) {
    if (animal.mood === 'dead') continue;
    const { radius, height } = SPECIES[animal.species];
    test(target, animal, radius, height, () => {
      hurtAnimal(animal, RIFLE.damage);
      // Bears take it personally; the others run.
      if (animal.species === 'bear') provoke(animal, id);
      else if (animal.species !== 'wolf' || draft.random(target, 41) < 0.5) scare(animal, shooter);
    });
  }
  for (const [target, bandit] of draft.bandits) {
    if (bandit.action === 'dead') continue;
    test(target, bandit, 0.45, 1.8, () => {
      hurtBandit(draft, target, bandit, RIFLE.damage);
      if (bandit.action !== 'dead') bandit.target = id;
    });
  }
  for (const [target, pioneer] of draft.living()) {
    test(target, pioneer, 0.35, 1.7, () => hurtPioneer(pioneer, RIFLE.damage, 'bullet'));
  }
  first?.strike();

  for (const animal of draft.animals.values()) {
    if (animal.mood !== 'calm' || animal.species === 'bear') continue;
    if (distance(animal, shooter) < RIFLE.loud) scare(animal, shooter);
  }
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
