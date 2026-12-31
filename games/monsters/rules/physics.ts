import type { EntityId } from '@peer/net';
import { hurtVillager, slam } from './combat.ts';
import { type Draft, start } from './draft.ts';
import type { Fighter, Item } from './entities.ts';
import {
  ARENA_HALF_WIDTH,
  GRAVITY,
  LEVEL,
  SPEAR,
  THROWN,
  TICK_RATE,
  WAVES,
  WEAPONS,
} from './tuning.ts';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function moveFighters(draft: Draft): void {
  for (const [id, fighter] of [...draft.monsters(), ...draft.villagers()]) {
    if (fighter.action === 'held') continue;
    const wasInAir = fighter.y > 0;
    integrate(fighter);
    if (wasInAir && fighter.y === 0) land(draft, id, fighter);
    if (fighter.kind === 'monster') {
      fighter.x = clamp(fighter.x, 0, furthest(draft));
    } else if (fighter.action === 'thrown') {
      bowlOver(draft, id, fighter);
    }
  }
  keepApart(draft);
}

/** How far along the street the monsters may go for now. */
export function furthest({ stage }: Draft): number {
  const wave = WAVES[stage.wave];
  return wave ? wave.x + ARENA_HALF_WIDTH : LEVEL.length;
}

function integrate(thing: Fighter | Item): void {
  thing.x += thing.vx / TICK_RATE;
  thing.z = clamp(thing.z + thing.vz / TICK_RATE, -LEVEL.halfDepth, LEVEL.halfDepth);
  if (thing.y === 0 && thing.vy <= 0) {
    thing.vy = 0;
    return;
  }
  thing.y = Math.max(0, thing.y + thing.vy / TICK_RATE);
  thing.vy = thing.y === 0 ? 0 : thing.vy - GRAVITY / TICK_RATE;
}

function land(draft: Draft, id: EntityId, fighter: Fighter): void {
  if (fighter.kind === 'monster') {
    if (fighter.action !== 'slam') return;
    slam(draft, id, fighter);
    start(fighter, 'land');
  } else if (fighter.action === 'thrown') {
    const by = fighter.holder;
    fighter.holder = 0;
    fighter.action = 'free'; // no longer protected by flying
    const { landingDamage } = THROWN;
    const push = fighter.vx * 0.5;
    hurtVillager(draft, fighter, { damage: landingDamage, cause: 'thrown', push, lift: 2, by });
  }
}

/** A flying villager takes everybody along that it hits. */
function bowlOver(draft: Draft, id: EntityId, thrown: Fighter): void {
  if (thrown.kind !== 'villager') return;
  for (const [other, villager] of draft.villagers()) {
    if (other === id || villager.action === 'thrown') continue;
    if (Math.abs(villager.x - thrown.x) > 1 || Math.abs(villager.z - thrown.z) > 0.9) continue;
    if (Math.abs(villager.y - thrown.y) > 1.6) continue;
    const push = Math.sign(thrown.vx) * THROWN.push;
    const { damage, lift2: lift } = THROWN;
    hurtVillager(draft, villager, { damage, cause: 'bowled', push, lift, by: thrown.holder });
  }
}

/** Villagers do not stand inside each other, and monsters push them aside. */
function keepApart(draft: Draft): void {
  const villagers = draft
    .villagers()
    .filter(([, { action, y }]) => y === 0 && action !== 'ko' && action !== 'down');
  const monsters = draft.monsters().filter(([, { y, action }]) => y === 0 && action !== 'ko');
  villagers.forEach(([, villager], i) => {
    for (const [, other] of villagers.slice(i + 1)) {
      const away = push(villager, other, 0.8);
      villager.x -= away.x / 2;
      villager.z -= away.z / 2;
      other.x += away.x / 2;
      other.z += away.z / 2;
    }
    for (const [, monster] of monsters) {
      const away = push(monster, villager, 0.9);
      villager.x += away.x;
      villager.z += away.z;
    }
    villager.z = clamp(villager.z, -LEVEL.halfDepth, LEVEL.halfDepth);
  });
}

/** How far `to` has to move away from `from`, a bit per tick, to be `space` apart. */
function push(from: Fighter, to: Fighter, space: number): { x: number; z: number } {
  const dx = to.x - from.x || 0.01;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  const amount = Math.max(0, space - distance) * 0.3;
  return { x: (dx / distance) * amount, z: (dz / distance) * amount };
}

const MAX_ITEM_AGE = 30 * TICK_RATE;

export function moveItems(draft: Draft): void {
  for (const [id, item] of draft.items()) {
    if (item.victim !== 0 && staysIn(draft, item)) continue;
    const isSpear = item.weapon === 'pitchfork';
    if (item.y === 0) {
      if (isSpear && item.thrower !== 0) item.stuck = true;
      item.vx = item.vz = 0;
      item.thrower = 0;
    }
    integrate(item);
    if (++item.age > MAX_ITEM_AGE) draft.entities.delete(id);
    if (item.thrower === 0 || item.weapon === 'none') continue;
    for (const [victim, villager] of draft.villagers()) {
      const near = Math.abs(villager.x - item.x) < 0.8 && Math.abs(villager.z - item.z) < 0.9;
      if (!near || item.y > villager.y + 2) continue;
      const { damage, push, cause } = WEAPONS[item.weapon];
      const way = Math.sign(item.vx);
      const by = item.thrower;
      const hit = isSpear
        ? hurtVillager(draft, villager, {
            ...{ damage: SPEAR.damage, cause: 'impaled', by },
            ...{ push: way * SPEAR.push, lift: SPEAR.lift2 },
          })
        : hurtVillager(draft, villager, {
            ...{ damage, cause, by, push: way * push, lift: 4 },
            ignites: item.weapon === 'torch',
          });
      if (!hit) continue;
      item.vx *= -0.2;
      if (isSpear) {
        Object.assign(item, { stuck: true, victim });
        staysIn(draft, item);
      } else {
        item.thrower = 0;
      }
      break;
    }
  }
}

/** Goes wherever the body goes, until that is gone or somebody pulls it out. */
function staysIn(draft: Draft, item: Item): boolean {
  const body = draft.villager(item.victim);
  if (body?.action === 'ko') {
    const { x, y, z } = body;
    Object.assign(item, { x, y, z, vx: 0, vy: 0, vz: 0 });
    if (item.thrower !== 0 && item.second === 0) skewer(draft, item, body);
    if (body.actionTicks >= SPEAR.carries) item.thrower = 0;
    const second = draft.villager(item.second);
    if (second) {
      // From now on the two do everything together.
      const { vx, vy, vz, right, actionTicks } = body;
      Object.assign(second, { x, y, z, vx, vy, vz, right, actionTicks });
    }
    return true;
  }
  // Nothing holds it up any more.
  Object.assign(item, { victim: 0, second: 0, thrower: 0, stuck: false, y: 1 });
  return false;
}

/** The points stick out at the back of `body`, which flies on, into the closest one behind it. */
function skewer(draft: Draft, item: Item, body: Fighter): void {
  const way = Math.sign(body.vx);
  const ahead = (one: Fighter) => (one.x - body.x) * way;
  const [found] = draft
    .villagers()
    .filter(([id, one]) => id !== item.victim && Math.abs(one.z - body.z) < 0.9 && one.y < 2)
    .filter(([, one]) => ahead(one) > -0.2 && ahead(one) < 0.9)
    .sort(([a, one], [b, other]) => ahead(one) - ahead(other) || a - b);
  if (!found) return;
  const [id, villager] = found;
  const { damage, push, lift2: lift } = SPEAR;
  const blow = { damage, cause: 'impaled', push: way * push, lift, by: item.thrower } as const;
  if (hurtVillager(draft, villager, blow)) item.second = id;
}
