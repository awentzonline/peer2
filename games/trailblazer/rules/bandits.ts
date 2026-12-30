import type { EntityId } from '@peer/net';
import {
  advanceAlong,
  type Draft,
  distance,
  nearest,
  turn,
  walkTo,
  wayAlong,
  yawTo,
} from './draft.ts';
import type { Bandit, Pioneer, Player } from './entities.ts';
import { hasClearShot, hurtPioneer, hurtPlayer, woundSomewhere } from './harm.ts';
import { besideWagon } from './solid.ts';
import { BANDIT, seconds } from './tuning.ts';

export function controlBandit(draft: Draft, id: EntityId, bandit: Bandit): void {
  bandit.actionTicks = Math.min(1023, bandit.actionTicks + 1);
  if (bandit.action === 'dead') return;
  if (draft.everySecond(id)) bandit.patience = Math.max(0, bandit.patience - 1);
  if (bandit.action !== 'flee' && loseHeart(draft, bandit)) return begin(bandit, 'flee');
  if (bandit.action === 'flee') {
    const danger = nearest(bandit, draft.players)?.[1] ?? draft.lead ?? bandit;
    return advanceAlong(bandit, wayAlong(draft, bandit, yawTo(danger, bandit)), BANDIT.run);
  }
  if (bandit.thief) steal(draft, bandit);
  else attack(draft, id, bandit);
}

function begin(bandit: Bandit, action: Bandit['action']): void {
  bandit.action = action;
  bandit.actionTicks = 0;
}

/** Not worth dying for: the badly wounded, the last one standing and the tired give up. */
function loseHeart(draft: Draft, { health, loot, target, patience }: Bandit): boolean {
  if (loot > 0 || health <= 25) return true;
  if (patience === 0) return true;
  const gang = [...draft.bandits.values()];
  const dead = gang.filter(({ action }) => action === 'dead').length;
  const fighting = gang.filter(({ action }) => action !== 'dead' && action !== 'flee').length;
  return fighting === 1 && dead >= 2 && target === 0;
}

function steal(draft: Draft, bandit: Bandit): void {
  const wagon = nearest(bandit, draft.wagons)?.[1];
  if (!wagon) return begin(bandit, 'flee');
  if (!walkTo(draft, bandit, besideWagon(wagon, bandit), BANDIT.run, 0.7)) {
    bandit.action = 'approach';
    return;
  }
  if (bandit.action !== 'loot') return begin(bandit, 'loot');
  if (bandit.actionTicks < BANDIT.lootTicks) return;
  bandit.loot = Math.min(BANDIT.loot, draft.journey.food);
  draft.journey.food -= bandit.loot;
  bandit.thief = false;
  begin(bandit, 'flee');
}

function targetOf(draft: Draft, bandit: Bandit): [EntityId, Player | Pioneer] | undefined {
  const player = nearest(bandit, draft.players, Infinity, ({ down }) => down === 0);
  const pioneer = nearest(bandit, draft.living());
  if (!player || !pioneer) return player ?? pioneer;
  // Whoever shoots back comes first.
  const closer = distance(bandit, player[1]) < distance(bandit, pioneer[1]) + 14;
  return closer ? player : pioneer;
}

function attack(draft: Draft, id: EntityId, bandit: Bandit): void {
  const [targetId, target] = targetOf(draft, bandit) ?? [];
  if (!target || !targetId) return begin(bandit, 'flee');
  bandit.target = targetId;
  const away = distance(bandit, target);
  if (bandit.action !== 'aim') {
    // Some come closer than others.
    // And around whatever their victim hides behind.
    const clear = hasClearShot(draft, bandit, target);
    const stop = clear ? BANDIT.range * (0.55 + 0.4 * ((id % 5) / 4)) : 1;
    if (!walkTo(draft, bandit, target, BANDIT.walk, stop) || bandit.actionTicks < seconds(1))
      return;
    return begin(bandit, 'aim');
  }
  bandit.yaw += turn(bandit.yaw, yawTo(bandit, target)) * 0.25;
  if (bandit.actionTicks < BANDIT.aimTicks) return;
  const moving = target.kind === 'player' && Math.hypot(target.vx, target.vz) > 4;
  const chance = (BANDIT.accuracy - away * BANDIT.spread) * (moving ? 0.5 : 1);
  if (draft.random(id, 3) < chance && hasClearShot(draft, bandit, target)) {
    if (target.kind === 'player') hurtPlayer(target, BANDIT.damage);
    else {
      target.wound = woundSomewhere(draft, id);
      hurtPioneer(target, BANDIT.damage, 'bandits');
    }
  }
  begin(bandit, 'approach');
}
