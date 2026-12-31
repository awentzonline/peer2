import type { EntityId } from '@peer/net';
import { type Draft, directionOf, start } from './draft.ts';
import type { Cause, Fighter, Monster, Villager } from './entities.ts';
import { DISGUST, FIRE, moveOf, SLAM, VILLAGER_DAMAGE, WEAPONS } from './tuning.ts';

interface Blow {
  damage: number;
  /** What it was, in case it is the last one. */
  cause: Cause;
  /** Speed given to the target, along x. */
  push: number;
  /** Knocks the target down, thrown upwards this fast. */
  lift?: number;
  ignites?: boolean;
  /** The monster to credit. */
  by?: EntityId;
}

/** Lets every attack that connects in this tick hit whoever is in reach. */
export function resolveStrikes(draft: Draft): void {
  for (const [id, monster] of draft.monsters()) {
    const move = moveOf(monster);
    if (monster.actionTicks !== move?.strikeAt) continue;
    if (['throw', 'tear', 'rip'].includes(monster.action)) continue; // see monster.ts
    const weapon = monster.weapon === 'none' ? undefined : WEAPONS[monster.weapon];
    const armed = monster.action === 'swing' || monster.action === 'stab' ? weapon : undefined;
    const { damage = 0, reach = 0, push = 0 } = armed ?? move;
    const lift = armed ? 5 : move.lift;
    const cause = armed?.cause ?? (monster.action === 'smash' ? 'smash' : 'punch');
    let hits = 0;
    for (const [, villager] of draft.villagers()) {
      if (!isInReach(monster, villager, reach, armed ? 1 : 0.75)) continue;
      const blow: Blow = {
        damage,
        cause,
        push: push * directionOf(monster),
        ignites: armed !== undefined && monster.weapon === 'torch',
        by: id,
      };
      if (hurtVillager(draft, villager, lift === undefined ? blow : { ...blow, lift })) hits++;
    }
    if (armed && hits > 0 && --monster.weaponUses <= 0) monster.weapon = 'none'; // it broke
  }

  for (const [, villager] of draft.villagers()) {
    const move = moveOf(villager);
    if (villager.actionTicks !== move?.strikeAt) continue;
    for (const [, monster] of draft.monsters()) {
      if (!isInReach(villager, monster, move.reach ?? 0, 0.8)) continue;
      hurtMonster(draft, monster, villager);
      break;
    }
  }
}

function isInReach(from: Fighter, to: Fighter, reach: number, depth: number): boolean {
  const ahead = (to.x - from.x) * directionOf(from);
  return (
    ahead > -0.4 &&
    ahead < reach &&
    Math.abs(to.z - from.z) < depth &&
    Math.abs(to.y - from.y) < 1.6
  );
}

/** The ground shakes: everybody around a landing monster falls over. */
export function slam(draft: Draft, id: EntityId, monster: Monster): void {
  for (const [, villager] of draft.villagers()) {
    const dx = villager.x - monster.x - SLAM.ahead * directionOf(monster);
    if (Math.hypot(dx, villager.z - monster.z) > SLAM.radius || villager.y > 1) continue;
    const { damage, push, lift } = SLAM;
    hurtVillager(draft, villager, {
      ...{ damage, lift, by: id, cause: 'slam', push: push * (dx < 0 ? -1 : 1) },
    });
  }
}

/** Returns false if the villager cannot be hit right now. */
export function hurtVillager(draft: Draft, villager: Villager, blow: Blow): boolean {
  if (villager.immune > 0 || ['ko', 'down', 'held'].includes(villager.action)) return false;
  const flying = villager.action === 'thrown';
  takeDamage(villager, blow.damage);
  if (blow.ignites) villager.burning = FIRE.ticks;
  villager.vx = flying ? villager.vx * 0.5 : blow.push;
  if (blow.push !== 0) villager.right = blow.push < 0; // face where it came from

  if (villager.health === 0) {
    defeat(draft, villager, blow.cause, blow.by);
    villager.vy = Math.max(villager.vy, blow.lift ?? 3);
  } else if (blow.lift !== undefined) {
    dropWeapon(draft, villager);
    villager.holder = 0;
    villager.vy = blow.lift;
    start(villager, 'down');
  } else if (!flying) {
    start(villager, 'hit');
  }
  return true;
}

export function defeat(draft: Draft, villager: Villager, cause: Cause, by?: EntityId): void {
  dropWeapon(draft, villager);
  villager.holder = 0;
  villager.health = 0;
  villager.cause = cause;
  start(villager, 'ko');
  const monster = by === undefined ? undefined : draft.monster(by);
  if (monster) monster.score++;
  disgust(draft, villager);
}

/** Not everybody in the village has the stomach for this. */
function disgust(draft: Draft, { x, z }: Villager): void {
  for (const [id, witness] of draft.villagers()) {
    if (witness.action !== 'free' || witness.burning > 0 || witness.y > 0) continue;
    if (Math.hypot(witness.x - x, witness.z - z) > DISGUST.radius) continue;
    if (draft.random(id, 2) < DISGUST.chance) start(witness, 'vomit');
  }
}

function hurtMonster(draft: Draft, monster: Monster, villager: Villager): void {
  if (monster.immune > 0 || monster.action === 'ko') return;
  takeDamage(monster, VILLAGER_DAMAGE[villager.weapon]);
  monster.immune = 6;
  if (villager.weapon === 'torch') monster.burning = FIRE.ticks;
  if (monster.health === 0) return knockOut(draft, monster);
  // Fists and clubs hardly bother it. Pitchforks and fire do.
  if (villager.weapon === 'none' || villager.weapon === 'club' || monster.y > 0) return;
  release(draft, monster);
  monster.immune = 24;
  monster.vx = 3 * directionOf(villager);
  start(monster, 'hit');
}

function knockOut(draft: Draft, monster: Monster): void {
  release(draft, monster);
  dropWeapon(draft, monster);
  monster.burning = 0;
  start(monster, 'ko');
}

/** Lets go of a held villager, who falls down. */
export function release(draft: Draft, monster: Monster): void {
  const villager = draft.villager(monster.holding);
  monster.holding = 0;
  if (villager?.action !== 'held') return;
  villager.holder = 0;
  start(villager, 'down');
}

export function burn(draft: Draft, fighter: Fighter): void {
  if (fighter.burning === 0) return;
  fighter.burning--;
  if (fighter.action === 'ko') fighter.burning = 0;
  if (fighter.burning % FIRE.interval !== 0 || fighter.action === 'ko') return;
  if (fighter.kind === 'villager') {
    takeDamage(fighter, FIRE.villagerDamage);
    if (fighter.health === 0) {
      const holder = draft.monster(fighter.holder);
      if (holder) holder.holding = 0;
      defeat(draft, fighter, 'burn');
    }
  } else {
    // Fire hurts, but never finishes a monster: that has to be a villager's blow.
    fighter.health = Math.max(1, fighter.health - FIRE.monsterDamage);
  }
}

function takeDamage(fighter: Fighter, damage: number): void {
  fighter.health = Math.max(0, fighter.health - damage);
}

export function dropWeapon(draft: Draft, fighter: Fighter): void {
  if (fighter.weapon === 'none') return;
  const { x, y, z, right, weapon, weaponUses, limbOf } = fighter;
  draft.add({
    ...{ kind: 'item', weapon, weaponUses, limbOf, right, thrower: 0, age: 0 },
    ...{ stuck: false, victim: 0, second: 0 },
    ...{ x, y: y + 1, z, vx: -directionOf(fighter), vy: 4, vz: 0 },
  });
  fighter.weapon = 'none';
  fighter.weaponUses = 0;
}
