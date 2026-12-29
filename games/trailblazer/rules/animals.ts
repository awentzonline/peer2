import { type EntityId, hash } from '@peer/net';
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
import type { Animal, Pioneer, Place, Player } from './entities.ts';
import { hurtPioneer, hurtPlayer, provoke, scare } from './harm.ts';
import { waterDepth } from './land.ts';
import { sicken } from './pioneer.ts';
import { SPECIES, seconds, TICK_RATE } from './tuning.ts';

/** Wolves do not come closer to a camp fire than this. */
const FIRELIGHT = 10;
const CAUSES = { wolf: 'wolves', bear: 'bear', snake: 'snakebite', bison: 'stampede' } as const;

export function controlAnimal(draft: Draft, id: EntityId, animal: Animal): void {
  animal.moodTicks =
    animal.mood === 'flee'
      ? Math.max(0, animal.moodTicks - 1)
      : Math.min(2047, animal.moodTicks + 1);
  if (animal.mood === 'dead') return;
  animal.bite = Math.max(0, animal.bite - 1);
  const { species } = animal;
  if (animal.mood === 'flee') return run(draft, animal);
  if (species === 'wolf') return prowl(draft, id, animal);
  if (species === 'snake') return strikeOut(draft, animal);
  if (species === 'bear') return defend(draft, id, animal);
  graze(draft, id, animal);
}

/** The people within reach; players who are down are left alone. */
function closestPerson(draft: Draft, from: Place, reach: number) {
  const player = nearest(from, draft.players, reach, ({ down }) => down === 0);
  const pioneer = nearest(from, draft.living(), reach, ({ action }) => action !== 'swept');
  if (!player || !pioneer) return player ?? pioneer;
  return distance(from, player[1]) < distance(from, pioneer[1]) ? player : pioneer;
}

function bite(animal: Animal, victim: Player | Pioneer): void {
  const { species } = animal;
  const { damage } = SPECIES[species];
  animal.bite = species === 'bison' ? 25 : species === 'snake' ? 60 : 32;
  if (victim.kind === 'player') return hurtPlayer(victim, damage);
  hurtPioneer(victim, damage, CAUSES[species as keyof typeof CAUSES] ?? 'wolves');
  if (species === 'snake') sicken(victim, 'venom', 55);
}

/** Prey: wanders about until somebody comes too close. */
function graze(draft: Draft, id: EntityId, animal: Animal): void {
  const { sees, walk } = SPECIES[animal.species];
  const player = nearest(animal, draft.players, sees * 1.4, ({ down }) => down === 0)?.[1];
  if (player) {
    // Those who walk slowly get closer.
    const speed = Math.hypot(player.vx, player.vz);
    const alarming = speed > 5 ? 1.4 : speed > 2.5 ? 1 : 0.6;
    if (distance(player, animal) < sees * alarming) return scare(animal, player);
  }
  const leg = Math.floor((draft.tick + id * 37) / seconds(4));
  if (hash(leg, id, 1) < 0.55) return;
  const yaw = hash(leg, id, 2) * 2 * Math.PI;
  const ahead = { x: animal.x + Math.sin(yaw) * 3, z: animal.z + Math.cos(yaw) * 3 };
  if (waterDepth(draft.land, ahead.x, ahead.z) > 0) return;
  advanceAlong(animal, yaw, walk);
}

/** Straight on, over whoever is in the way. */
function run(draft: Draft, animal: Animal): void {
  const { x, z } = animal;
  advanceAlong(animal, wayAlong(draft, animal, animal.yaw), SPECIES[animal.species].run);
  if (animal.moodTicks === 0) {
    animal.mood = 'calm';
  } else if (Math.hypot(animal.x - x, animal.z - z) < 2 / TICK_RATE) {
    animal.yaw += Math.PI * 0.6; // at the edge of the valley
  }
  if (animal.species !== 'bison' || animal.bite > 0) return;
  const victim = closestPerson(draft, animal, SPECIES.bison.radius + 0.35);
  if (victim) bite(animal, victim[1]);
}

/** Picks somebody who is far from the others, circles, then attacks. */
function prowl(draft: Draft, id: EntityId, wolf: Animal): void {
  const { fire } = draft.journey;
  const guarded = (place: Place) => draft.camping && distance(place, fire) < FIRELIGHT;
  let target: Player | Pioneer | undefined =
    draft.pioneers.get(wolf.target) ?? draft.players.get(wolf.target);
  const lost = !target || guarded(target) || ('down' in target ? target.down > 0 : isGone(target));
  if (lost || draft.everySecond(id)) {
    const people: [EntityId, Player | Pioneer][] = [
      ...draft.living().filter(([, { action }]) => action !== 'swept'),
      ...[...draft.players].filter(([, { down }]) => down === 0),
    ];
    const [best] = people
      .filter(([, person]) => !guarded(person) && distance(person, wolf) < 110)
      .map(([other, person]) => ({ other, person, risk: riskOf(draft, wolf, person) }))
      .sort((a, b) => a.risk - b.risk || a.other - b.other);
    wolf.target = best?.other ?? 0;
    target = best?.person;
  }
  if (!target) {
    wolf.mood = 'calm';
    // Waits in the dark, around the fire.
    const angle = yawTo(fire, wolf) + 0.4;
    const goal = { x: fire.x + Math.sin(angle) * 24, z: fire.z + Math.cos(angle) * 24 };
    walkTo(draft, wolf, goal, SPECIES.wolf.walk);
    if (!draft.isNight && wolf.moodTicks > seconds(25)) scare(wolf, fire, seconds(20));
    return;
  }
  const away = distance(wolf, target);
  if (wolf.mood === 'calm') {
    // Stalks first, which gives everybody a chance to notice.
    if (away > 16) return void walkTo(draft, wolf, target, SPECIES.wolf.walk * 1.35);
    provoke(wolf, wolf.target);
  }
  if (!walkTo(draft, wolf, target, SPECIES.wolf.run, 1.1) || wolf.bite > 0) return;
  bite(wolf, target);
  // One is enough for the whole pack.
  if (target.kind === 'player' || target.action !== 'dead') return;
  for (const other of draft.animals.values()) {
    if (other.species === 'wolf' && distance(other, wolf) < 50) scare(other, target, seconds(25));
  }
}

const isGone = ({ action }: Pioneer) => action === 'dead' || action === 'swept';

function riskOf(draft: Draft, wolf: Animal, person: Player | Pioneer): number {
  const guard = nearest(person, draft.players, 25)?.[1];
  const wagon = nearest(person, draft.wagons, 40)?.[1];
  return (
    distance(wolf, person) +
    (person.kind === 'player' ? 14 : person.health * 0.15) -
    (guard ? distance(guard, person) : 25) -
    (wagon ? distance(wagon, person) : 40)
  );
}

/** Leaves people alone who leave it alone. */
function defend(draft: Draft, id: EntityId, bear: Animal): void {
  if (bear.mood === 'calm') {
    const intruder = closestPerson(draft, bear, SPECIES.bear.sees);
    if (intruder) provoke(bear, intruder[0]);
    else graze(draft, id, bear);
    return;
  }
  const target = draft.players.get(bear.target) ?? draft.pioneers.get(bear.target);
  const gone = !target || ('down' in target ? target.down > 0 : isGone(target));
  if (gone || bear.moodTicks > seconds(16) || distance(bear, target) > 45) {
    return scare(bear, target ?? bear, seconds(3));
  }
  if (!walkTo(draft, bear, target, SPECIES.bear.run, 1.7) || bear.bite > 0) return;
  bite(bear, target);
  if (target.kind === 'pioneer' && isGone(target)) scare(bear, target, seconds(12));
}

function strikeOut(draft: Draft, snake: Animal): void {
  const victim = closestPerson(draft, snake, SPECIES.snake.sees);
  if (!victim) return;
  snake.yaw += turn(snake.yaw, yawTo(snake, victim[1])) * 0.3;
  if (snake.bite === 0) bite(snake, victim[1]);
}
