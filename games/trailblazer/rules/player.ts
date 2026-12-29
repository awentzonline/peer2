import type { EntityId } from '@peer/net';
import { approach, type Draft, distance, keepInside, turn, yawTo } from './draft.ts';
import type { Input, Journey, Player } from './entities.ts';
import { clobber, shoot } from './harm.ts';
import { groundHeight, waterDepth } from './land.ts';
import { clearOfForts, keepOut } from './solid.ts';
import { work } from './tasks.ts';
import { BUTT, PLAYER, RIFLE, TICK_RATE, TRAIN } from './tuning.ts';

/** Turns a player's input into actions. */
export function controlPlayer(draft: Draft, id: EntityId, player: Player, input: Input): void {
  const { held } = player;
  const { fire, use, strike, flag, unflag, halt, jump } = input;
  player.held = { fire, use, strike, flag, unflag, halt, jump };
  if (player.down > 0) return lieDown(draft, id, player);

  if (flag && !held.flag) plantFlag(draft, player);
  if (unflag && !held.unflag) {
    const removed = flagToRemove(draft.journey, player, input.yaw);
    draft.journey.flags = draft.journey.flags.filter((_, i) => i !== removed);
  }
  if (halt && !held.halt) draft.journey.flags = [];

  const depth = waterDepth(draft.land, player.x, player.z);
  const swimming = depth > PLAYER.swimDepth;
  work(draft, id, player, use && !fire);
  const working = player.task !== 'none';
  handleRifle(draft, id, player, input, held, swimming || working);
  walk(draft, player, input, jump && !held.jump, depth, working);
  if (player.health < PLAYER.health && draft.everySecond(id)) player.health++;
}

/** Wagons do not fit into forts: a flag planted there ends up in front of the gate. */
function plantFlag(draft: Draft, player: Player): void {
  const { journey } = draft;
  if (journey.flags.length >= TRAIN.maxFlags) return;
  if (journey.phase !== 'muster' && journey.phase !== 'travel') return;
  journey.flags = [...journey.flags, clearOfForts(player, TRAIN.berth)];
}

/**
 * Which flag a player means, as an index: the one next to them, or else the one that they look at,
 * or else the last one. -1 if there is none. The HUD asks as well.
 */
export function flagToRemove({ flags }: Journey, player: Player, yaw: number): number {
  const best = (costs: number[], most: number) => {
    const least = Math.min(...costs);
    return least < most ? costs.indexOf(least) : -1;
  };
  const near = best(
    flags.map((flag) => distance(player, flag)),
    TRAIN.flagReach,
  );
  if (near >= 0) return near;
  const seen = best(
    flags.map((flag) => Math.abs(turn(yaw, yawTo(player, flag)))),
    0.07,
  );
  return seen >= 0 ? seen : flags.length - 1;
}

function handleRifle(
  draft: Draft,
  id: EntityId,
  player: Player,
  input: Input,
  held: Player['held'],
  busy: boolean,
): void {
  player.cooldown = Math.max(0, player.cooldown - 1);
  player.aiming = input.aim && !busy && player.strike === 0;
  player.pitch = input.pitch;
  if (player.strike > 0) {
    if (++player.strike === BUTT.strikeAt) clobber(draft, player, BUTT.reach, BUTT.damage);
    if (player.strike > BUTT.ticks) player.strike = 0;
  }
  if (player.reload > 0 && --player.reload === 0) player.ammo = RIFLE.rounds;
  if (busy) return;

  if (input.strike && !held.strike && player.strike === 0) {
    player.strike = 1;
    player.reload = 0;
  }
  const empty = player.ammo === 0 || (input.reload && player.ammo < RIFLE.rounds);
  if (empty && player.reload === 0 && player.strike === 0) player.reload = RIFLE.reloadTicks;
  if (!input.fire || player.cooldown > 0 || player.reload > 0 || player.strike > 0) return;
  player.ammo--;
  player.cooldown = RIFLE.cooldownTicks;
  player.yaw = input.yaw;
  shoot(draft, id, player, input);
}

function walk(
  draft: Draft,
  player: Player,
  input: Input,
  jump: boolean,
  depth: number,
  working: boolean,
): void {
  const { aiming, carry } = player;
  // Whoever hurries can aim as well, only not at full speed.
  const [slow, fast] = aiming ? [PLAYER.aimWalk, PLAYER.walk] : [PLAYER.walk, PLAYER.sprint];
  const pace = input.sprint ? fast : slow;
  const load = 1 - PLAYER.loadSlows * (carry / PLAYER.carry);
  const wading = 1 - Math.min(0.6, depth * 0.45);
  const speed = working ? 0 : pace * load * wading;
  const scale = speed / Math.max(1, Math.hypot(input.x, input.z));

  const ground = groundHeight(draft.land, player.x, player.z);
  const grounded = player.y <= ground + 0.03 && player.vy <= 0;
  const grip = grounded || depth > 0 ? 0.3 : 0.05;
  player.vx = approach(player.vx, input.x * scale, grip);
  player.vz = approach(player.vz, input.z * scale, grip);
  if (jump && grounded && depth < 0.8 && !working) player.vy = PLAYER.jump;

  player.x += player.vx / TICK_RATE;
  player.z += player.vz / TICK_RATE;
  if (depth > PLAYER.swimDepth) player.z += 0.9 / TICK_RATE; // the current
  keepInside(player);
  const { x, z } = player;
  keepOut(draft.wagons.values(), player, PLAYER.radius);
  const [outX, outZ] = [player.x - x, player.z - z];
  const pushed = Math.hypot(outX, outZ);
  if (pushed > 0) {
    // Slides along whatever is in the way.
    const into = Math.min(0, (player.vx * outX + player.vz * outZ) / pushed);
    player.vx -= (into * outX) / pushed;
    player.vz -= (into * outZ) / pushed;
  }

  // Swimmers keep their heads above the water.
  const below = groundHeight(draft.land, player.x, player.z);
  const floor = below + Math.max(0, waterDepth(draft.land, player.x, player.z) - PLAYER.swimDepth);
  if (grounded && player.vy <= 0) {
    player.y = floor;
  } else {
    player.vy -= PLAYER.gravity / TICK_RATE;
    player.y += player.vy / TICK_RATE;
  }
  if (player.y <= floor || depth > PLAYER.swimDepth) {
    player.y = floor;
    player.vy = 0;
  }

  const looksAhead = aiming || player.cooldown > 0 || player.strike > 0;
  if (looksAhead) player.yaw += turn(player.yaw, input.yaw) * 0.6;
  else if (Math.hypot(player.vx, player.vz) > 0.5) {
    player.yaw += turn(player.yaw, Math.atan2(player.vx, player.vz)) * 0.3;
  }
}

/** Without help, players wake up at the wagons, where somebody has brought them. */
function lieDown(draft: Draft, id: EntityId, player: Player): void {
  if (++player.down < PLAYER.downTicks) return;
  const { ammo, hauled, held } = player;
  Object.assign(player, createPlayer(draft, id), { ammo, hauled, held, health: 50 });
}

export function createPlayer(draft: Draft, id: EntityId): Player {
  const { lead } = draft;
  const x = (lead?.x ?? 6) + 3 - (id % 3) * 1.5;
  const z = (lead?.z ?? 0) + (id % 2 === 0 ? 5 : -5);
  const place = { x, z };
  keepInside(place);
  return {
    ...{ kind: 'player', ...place, y: groundHeight(draft.land, place.x, place.z) },
    ...{ vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, pitch: 0, aiming: false },
    ...{ health: PLAYER.health, down: 0, ammo: RIFLE.rounds, reload: 0, cooldown: 0, strike: 0 },
    ...{ task: 'none', taskTarget: 0, work: 0, carry: 0, hauled: 0 },
    held: {
      ...{ fire: false, use: false, strike: false, jump: false },
      ...{ flag: false, unflag: false, halt: false },
    },
  };
}
