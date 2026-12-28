import type { EntityId } from '@peer/net';
import { approach, type Draft, hash, isStanding, start } from './draft.ts';
import type { Monster, Villager } from './entities.ts';
import { furthest } from './physics.ts';
import { MAX_ATTACKERS, moveOf, VILLAGER } from './tuning.ts';

/** Decides what a villager does in this tick. */
export function controlVillager(draft: Draft, id: EntityId, villager: Villager): void {
  if (villager.patience > 0) villager.patience--;
  if (villager.action === 'held' && draft.monster(villager.holder)?.holding !== id) {
    villager.holder = 0; // the monster is gone
    start(villager, 'down');
  }
  const move = moveOf(villager);
  if (move && villager.actionTicks >= move.ticks) start(villager, 'free');
  if (villager.action !== 'free') {
    if (villager.y === 0) walk(villager, 0, 0, 0.2);
    return;
  }

  if (villager.burning > 0) return panic(draft, id, villager);
  const target = findTarget(draft, villager);
  if (!target) return walk(villager, 0, 0);
  villager.right = target.x > villager.x;

  const attacking = villager.patience === 0 && mayAttack(draft, id, target);
  const attack = attackWith(villager);
  const reach = (moveOf({ kind: 'villager', action: attack })?.reach ?? 1) * 0.8;
  // Those who wait keep their distance, each in a place of their own.
  const habit = (salt: number) => hash(id, salt, 0);
  const away = attacking ? reach : 3 + habit(1) * 2;
  // Stay where monsters can go as well, or nobody could ever hit back.
  const side = villager.x < target.x ? -1 : 1;
  const wanted = target.x + side * away;
  const isOutside = wanted < 0 || wanted > furthest(draft);
  const goalX = isOutside ? target.x - side * away : wanted;
  let goalZ = target.z + (attacking ? 0 : (habit(2) - 0.5) * 4);
  // On the way to the other side, walk around the monster.
  if (isOutside) goalZ = target.z + (target.z > 0 ? -1.4 : 1.4);
  const dx = goalX - villager.x;
  const dz = goalZ - villager.z;

  if (attacking && Math.abs(dx) < 0.35 && Math.abs(dz) < 0.35) {
    start(villager, attack);
    villager.patience = Math.round(60 + draft.random(id) * 80);
    return walk(villager, 0, 0);
  }
  const distance = Math.hypot(dx, dz);
  if (distance < 0.25) return walk(villager, 0, 0);
  const speed = attacking ? VILLAGER.chargeSpeed : VILLAGER.speed;
  walk(villager, (dx / distance) * speed, (dz / distance) * speed);
}

function walk(villager: Villager, vx: number, vz: number, fraction = 0.3): void {
  villager.vx = approach(villager.vx, vx, fraction);
  villager.vz = approach(villager.vz, vz, fraction);
}

const attackWith = ({ weapon }: Villager) =>
  weapon === 'none' ? 'punch1' : weapon === 'pitchfork' ? 'stab' : 'swing';

function findTarget(draft: Draft, { x, z }: Villager): Monster | undefined {
  let best: Monster | undefined;
  let bestDistance = Infinity;
  for (const [, monster] of draft.monsters()) {
    const distance = Math.hypot(monster.x - x, monster.z - z);
    if (!isStanding(monster) || distance >= bestDistance) continue;
    best = monster;
    bestDistance = distance;
  }
  return best;
}

/** The closest ones go first, so that a monster faces a few at a time and not a wall. */
function mayAttack(draft: Draft, id: EntityId, target: Monster): boolean {
  const rivals = draft
    .villagers()
    .filter(([, { patience, action, burning }]) => {
      const busy = action === 'swing' || action === 'stab' || action === 'punch1';
      return busy || (action === 'free' && patience === 0 && burning === 0);
    })
    .map(([rival, { x, z, action }]) => ({
      rival,
      distance: action === 'free' ? Math.hypot(x - target.x, z - target.z) : 0,
    }))
    .sort((a, b) => a.distance - b.distance || a.rival - b.rival);
  return rivals.slice(0, MAX_ATTACKERS).some(({ rival }) => rival === id);
}

/** On fire: run around, changing direction every now and then. */
function panic(draft: Draft, id: EntityId, villager: Villager): void {
  const leg = Math.floor(draft.tick / 18);
  const angle = hash(leg, id, 1) * 2 * Math.PI;
  const vx = Math.cos(angle) * VILLAGER.panicSpeed;
  villager.right = vx > 0;
  walk(villager, vx, Math.sin(angle) * VILLAGER.panicSpeed * 0.6);
}
