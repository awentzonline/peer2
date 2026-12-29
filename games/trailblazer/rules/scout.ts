import type { EntityId } from '@peer/net';
import { type Draft, distance, hasTasted, nearest, turn, yawTo } from './draft.ts';
import type { Input, Place, Player } from './entities.ts';
import { game } from './game.ts';
import { hasClearShot } from './harm.ts';
import { groundHeight, nearestWater, trailZ, waterDepth } from './land.ts';
import { wayTo } from './solid.ts';
import { jobFor } from './tasks.ts';
import { LENGTH, PLAYER, SPECIES } from './tuning.ts';

/**
 * A player for tests: plays the whole game through nothing but inputs, decently but not well.
 * It shows whether a journey can be won, and how a change of the tuning shifts the odds.
 */
export function scout(draft: Draft, id: EntityId): Input {
  const player = draft.players.get(id);
  const { lead, journey, land } = draft;
  const input = { ...game.neutralInput };
  if (!player || !lead || player.down > 0) return input;

  const threat =
    nearest(player, draft.bandits, 60, ({ action }) => action !== 'dead' && action !== 'flee') ??
    nearest(player, draft.animals, 45, ({ mood }) => mood === 'hunt') ??
    nearest(
      player,
      draft.animals,
      25,
      ({ mood, species }) => mood === 'calm' && species === 'snake',
    );
  if (threat) {
    // A snake in the grass is easily behind a rise in the ground: get closer first.
    const hidden = 'species' in threat[1] && threat[1].species === 'snake';
    if (hidden && distance(player, threat[1]) > 9) return go(draft, player, input, threat[1]);
    return shootAt(draft, player, input, threat[0], threat[1]);
  }

  const job = jobFor(draft, id, player);
  const wantsJob = job && !(job.task === 'butcher' && journey.food > 700);
  if (wantsJob) return { ...input, use: true };

  // Keep the wagons going, towards the next ford or along the trail.
  const mountains = draft.isNight && lead.x > 930 && lead.x < 1235;
  const ill = draft.living().filter(([, { sick }]) => sick > 0).length;
  const water = nearestWater(land, lead.x, lead.z, 34, (i) => !isGood(draft, i));
  const thirsty = journey.water < 60 && water !== undefined;
  const refilling = journey.halted > 0 && journey.water < 135 && water !== undefined;
  const dry = waterDepth(land, lead.x, lead.z) === 0;
  const rest = dry && (mountains || (ill > 7 && journey.medicine === 0) || thirsty || refilling);
  if (rest && journey.flags.length > 0) return { ...input, halt: true };

  const drowning = nearest(player, draft.pioneers, 80, ({ action }) => action === 'swept')?.[1];
  if (drowning) return go(draft, player, input, drowning);
  const feral = nearest(player, draft.pioneers, 60, ({ feral }) => feral)?.[1];
  if (feral) {
    const close = distance(player, feral) < 1.8;
    return { ...go(draft, player, input, feral), strike: close && draft.tick % 20 === 0 };
  }
  const broken = nearest(player, draft.wagons, Infinity, (wagon) => wagon.broken)?.[1];
  if (broken) return go(draft, player, input, broken);

  if (!rest && journey.flags.length < 2) {
    const last = journey.flags.at(-1) ?? lead;
    const goal = nextStop(draft, last);
    if (distance(player, goal) < 1.5) return { ...input, flag: draft.tick % 2 === 0 };
    return go(draft, player, input, goal);
  }
  const patient = nearest(player, draft.pioneers, 90, ({ sick, action }) => {
    return sick >= 20 && action !== 'dead';
  })?.[1];
  if (patient && journey.medicine > 0) return go(draft, player, input, patient);
  if (player.carry > 60) return go(draft, player, input, lead);
  const pond = land.ponds.find((one, i) => {
    return !hasTasted(journey, i) && one.x > lead.x - 10 && distance(one, lead) < 70;
  });
  if (pond && player.health > 60) return go(draft, player, input, pond);

  if (journey.food < 500) {
    const meat = nearest(
      player,
      draft.animals,
      80,
      ({ mood, meat }) => mood === 'dead' && meat > 5,
    );
    if (meat) return go(draft, player, input, meat[1]);
    const prey = nearest(player, draft.animals, 130, ({ mood, species }) => {
      return mood !== 'dead' && (species === 'deer' || species === 'bison');
    });
    if (prey) {
      if (distance(player, prey[1]) < 55) return shootAt(draft, player, input, ...prey);
      return go(draft, player, input, prey[1]);
    }
  }
  if (player.carry > 0) return go(draft, player, input, lead);
  return distance(player, lead) > 14 ? go(draft, player, input, lead) : input;
}

const isGood = ({ land, journey }: Draft, pond: number) =>
  hasTasted(journey, pond) && land.ponds[pond]?.bad === false;

/** On along the trail, but across each river at its ford. */
function nextStop({ land }: Draft, from: Place): Place {
  for (const river of land.rivers) {
    const before = { x: river.x - 32, z: river.ford };
    const after = { x: river.x + 32, z: river.ford };
    if (from.x < before.x - 30 || from.x > after.x - 8) continue;
    return from.x < before.x - 6 || Math.abs(from.z - river.ford) > 5 ? before : after;
  }
  const x = Math.min(LENGTH + 5, from.x + 26);
  return { x, z: trailZ(x) };
}

function go(draft: Draft, player: Player, input: Input, to: Place): Input {
  const yaw = yawTo(player, wayTo(draft.wagons.values(), player, to, PLAYER.radius));
  return { ...input, x: Math.sin(yaw), z: Math.cos(yaw), sprint: distance(player, to) > 3, yaw };
}

function shootAt(
  draft: Draft,
  player: Player,
  input: Input,
  target: EntityId,
  at: Place & { species?: keyof typeof SPECIES },
): Input {
  const height = at.species ? SPECIES[at.species].height : 1.8;
  const up = groundHeight(draft.land, at.x, at.z) + height / 2 - player.y - 1.5;
  const pitch = Math.atan2(up, distance(player, at));
  if (!hasClearShot(draft, player, at, height / 2)) return go(draft, player, input, at);
  // Reacts like a person, not like a machine.
  const away = distance(player, at);
  const inTheWay = nearest(player, draft.living(), away, (one) => {
    return Math.abs(turn(yawTo(player, at), yawTo(player, one))) * distance(player, one) < 0.8;
  });
  const fire = !inTheWay && draft.tick % 40 < 2 && draft.random(1, 50) < 0.8;
  if (inTheWay) return { ...go(draft, player, input, at), sprint: false };
  return { ...input, yaw: yawTo(player, at), pitch, aim: true, fire, target };
}
