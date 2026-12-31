import type { EntityId } from '@peer/net';
import { defeat, release } from './combat.ts';
import { approach, type Draft, directionOf, isGrounded, start } from './draft.ts';
import type { Action, Input, Monster } from './entities.ts';
import {
  HOLD_HEIGHT,
  MONSTER,
  moveOf,
  SLAM,
  SPEAR,
  STEP,
  TEAR,
  THROWN,
  TICK_RATE,
  TOSS,
  WEAPONS,
} from './tuning.ts';

const COMBO = { punch1: 'punch2', punch2: 'smash' } as const;
const REACH_TO_GRAB = 1.7;
const ROLL_OFF = { speed: 3, lift: 2.5 };

/** Turns a player's input into actions. */
export function controlMonster(draft: Draft, id: EntityId, monster: Monster, input: Input): void {
  const pressed = {
    attack: input.attack && !monster.held.attack,
    grab: input.grab && !monster.held.grab,
    jump: input.jump && !monster.held.jump,
  };
  monster.held = { attack: input.attack, grab: input.grab, jump: input.jump };

  finishAction(monster, pressed.attack);
  if (monster.actionTicks === moveOf(monster)?.strikeAt) {
    if (monster.action === 'throw') letFly(draft, id, monster);
    if (monster.action === 'tear') tearApart(draft, id, monster);
    if (monster.action === 'rip') ripLimb(draft, id, monster);
  }

  const canMove = monster.action === 'free';
  const speed = canMove ? (monster.holding ? MONSTER.carrySpeed : MONSTER.speed) : 0;
  const scale = speed / Math.max(1, Math.hypot(input.x, input.z));
  if (monster.y === 0 || canMove) {
    monster.vx = approach(monster.vx, input.x * scale, 0.35);
    monster.vz = approach(monster.vz, input.z * scale * 0.8, 0.35);
  }
  if (!canMove) return;
  if (input.x !== 0) monster.right = input.x > 0;

  const grounded = isGrounded(monster);
  if (pressed.attack) attack(monster, grounded);
  else if (pressed.grab && grounded) grabOrThrow(draft, id, monster);
  else if (pressed.jump && grounded) {
    if (monster.holding) start(monster, 'tear');
    else monster.vy = MONSTER.jump;
  }
}

function finishAction(monster: Monster, attackPressed: boolean): void {
  const { action } = monster;
  const next = action === 'punch1' || action === 'punch2' ? COMBO[action] : undefined;
  if (next && attackPressed) monster.queued = true;
  const move = moveOf(monster);
  if (!move || monster.actionTicks < move.ticks) return;
  if (next && monster.queued) punch(monster, next);
  else start(monster, 'free');
  monster.queued = false;
}

function punch(monster: Monster, action: Action): void {
  start(monster, action);
  monster.vx = STEP * directionOf(monster);
}

function attack(monster: Monster, grounded: boolean): void {
  if (monster.holding) {
    start(monster, 'rip');
  } else if (!grounded) {
    monster.vy = -SLAM.fallSpeed;
    start(monster, 'slam');
  } else if (monster.weapon === 'none') {
    punch(monster, 'punch1');
  } else {
    start(monster, monster.weapon === 'pitchfork' ? 'stab' : 'swing');
  }
}

/** One button for everything about hands: pick up, grab, throw. */
function grabOrThrow(draft: Draft, id: EntityId, monster: Monster): void {
  if (monster.holding || monster.weapon !== 'none') return start(monster, 'throw');

  const distance = (target: { x: number; z: number }) =>
    Math.hypot(target.x - monster.x - directionOf(monster) * 0.5, target.z - monster.z);
  const nearest = <T extends { x: number; y: number; z: number }>(all: [EntityId, T][]) =>
    all
      .filter(([, target]) => target.y < 0.6 && distance(target) < REACH_TO_GRAB)
      .sort(([, a], [, b]) => distance(a) - distance(b))[0];

  // People first: weapons do not run away.
  const [victimId, victim] =
    nearest(
      draft
        .villagers()
        .filter(([, { action, holder }]) => !holder && !['ko', 'down'].includes(action)),
    ) ?? [];
  const item = victim ? undefined : nearest(draft.items());
  if (item) {
    monster.weapon = item[1].weapon;
    monster.weaponUses = item[1].weaponUses;
    monster.limbOf = item[1].limbOf;
    const onTop = item[1].second ? draft.villager(item[1].victim) : undefined;
    // Rolls off the other one, to where there is more space.
    if (onTop)
      Object.assign(onTop, { vy: ROLL_OFF.lift, vz: ROLL_OFF.speed * (onTop.z > 0 ? -1 : 1) });
    draft.entities.delete(item[0]);
    return start(monster, 'grab');
  }
  start(monster, 'grab');
  if (!victimId || !victim) return;
  victim.holder = id;
  monster.holding = victimId;
  start(victim, 'held');
}

function letFly(draft: Draft, id: EntityId, monster: Monster): void {
  const direction = directionOf(monster);
  const victim = draft.villager(monster.holding);
  monster.holding = 0;
  if (victim) {
    victim.vx = direction * THROWN.speed;
    victim.vy = THROWN.lift;
    victim.vz = 0;
    victim.right = monster.right;
    start(victim, 'thrown'); // keeps `holder`, so that the thrower sees it leave without delay
  } else if (monster.weapon !== 'none') {
    const { x, z, right, weapon, weaponUses, limbOf } = monster;
    const { speed, lift } = weapon === 'pitchfork' ? SPEAR : TOSS;
    draft.add({
      ...{ kind: 'item', weapon, weaponUses, limbOf, right, thrower: id, age: 0 },
      ...{ x: x + direction, y: 1.5, z, vx: direction * speed, vy: lift, vz: 0 },
      ...{ stuck: false, victim: 0, second: 0 },
    });
    monster.weapon = 'none';
    monster.weaponUses = 0;
  }
}

/** Rips the villager over its head in two. */
function tearApart(draft: Draft, id: EntityId, monster: Monster): void {
  const victim = draft.villager(monster.holding);
  monster.holding = 0;
  if (victim?.action !== 'held') return;
  defeat(draft, victim, 'torn', id);
  victim.holder = id; // so that whoever did it sees it without delay
  victim.vy = TEAR.lift;
  monster.health = Math.min(MONSTER.health, monster.health + TEAR.heal);
}

/** Whoever is over its head has something that makes a fine club. */
function ripLimb(draft: Draft, id: EntityId, monster: Monster): void {
  const victim = draft.villager(monster.holding);
  const limb = monster.holding % 2 ? 'arm' : 'leg';
  monster.holding = 0;
  if (victim?.action !== 'held') return;
  defeat(draft, victim, limb === 'arm' ? 'armless' : 'legless', id);
  victim.holder = id;
  victim.vy = TEAR.lift;
  monster.weapon = limb;
  monster.weaponUses = WEAPONS[limb].uses;
  monster.limbOf = victim.look;
}

/** Keeps a held villager over the monster's head. */
export function carry(draft: Draft, id: EntityId, monster: Monster): void {
  if (!monster.holding) return;
  const victim = draft.villager(monster.holding);
  if (victim?.action !== 'held' || victim.holder !== id) {
    monster.holding = 0;
    return;
  }
  victim.x = monster.x;
  victim.y = monster.y + HOLD_HEIGHT;
  victim.z = monster.z;
  victim.vx = victim.vy = victim.vz = 0;
  victim.right = monster.right;
  if (victim.actionTicks > 4 * TICK_RATE) release(draft, monster); // wriggles free
}
