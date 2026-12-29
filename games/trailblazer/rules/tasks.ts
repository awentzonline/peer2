import type { EntityId } from '@peer/net';
import { type Draft, distance, hasTasted, nearest } from './draft.ts';
import type { Pioneer, Player, Task } from './entities.ts';
import { begin } from './pioneer.ts';
import { ILLNESS, PIONEER, PLAYER, SPECIES, STORES, TASK_TICKS } from './tuning.ts';

export interface Job {
  task: Exclude<Task, 'none'>;
  /** The entity it is about, or the index of a water hole. */
  target: EntityId;
}

const HELPING = 5;
const REPAIR_BELOW = 60;

/** The most urgent thing within reach. The HUD asks as well, to tell the player. */
export function jobFor(draft: Draft, id: EntityId, player: Player): Job | undefined {
  const { pioneers, journey } = draft;
  const person = (reach: number, accept: (pioneer: Pioneer) => boolean) =>
    nearest(player, pioneers, reach, (one) => one.action !== 'dead' && accept(one))?.[0];
  const jobs: [Job['task'], () => EntityId | undefined][] = [
    ['rescue', () => person(4.5, ({ action }) => action === 'swept')],
    [
      'revive',
      () => nearest(player, draft.players, 2.6, (p, other) => other !== id && p.down > 0)?.[0],
    ],
    [
      'feed',
      () =>
        player.carry < HELPING
          ? undefined
          : person(2.6, ({ feral, hunger }) => feral || hunger >= PIONEER.desperate - 10),
    ],
    [
      'cure',
      () =>
        journey.medicine > 0
          ? person(2.4, ({ sick, feral }) => sick >= ILLNESS.shows && !feral)
          : undefined,
    ],
    ['store', () => (player.carry > 0 ? nearest(player, draft.wagons, 4.5)?.[0] : undefined)],
    [
      'butcher',
      () =>
        player.carry >= PLAYER.carry
          ? undefined
          : nearest(player, draft.animals, 3.2, ({ mood, meat, species }) => {
              return mood === 'dead' && meat > 0 && SPECIES[species].meat > 0;
            })?.[0],
    ],
    ['open', () => nearest(player, draft.crates, 2.4)?.[0]],
    [
      'repair',
      () => nearest(player, draft.wagons, 4.5, (w) => w.broken || w.health < REPAIR_BELOW)?.[0],
    ],
    [
      'taste',
      () => {
        const at = draft.land.ponds.findIndex((pond, i) => {
          return distance(player, pond) < pond.radius + 2 && !hasTasted(journey, i);
        });
        return at < 0 ? undefined : at;
      },
    ],
  ];
  for (const [task, find] of jobs) {
    const target = find();
    if (target !== undefined) return { task, target };
  }
  return undefined;
}

/** Holding the key gets the job done after a while; moving on to another one starts again. */
export function work(draft: Draft, id: EntityId, player: Player, held: boolean): void {
  const job = held ? jobFor(draft, id, player) : undefined;
  if (!job || job.task !== player.task || job.target !== player.taskTarget) {
    player.task = job?.task ?? 'none';
    player.taskTarget = job?.target ?? 0;
    player.work = 0;
  }
  if (!job || ++player.work < TASK_TICKS[job.task]) return;
  player.work = 0;
  player.task = 'none';
  finish(draft, id, player, job);
}

function finish(draft: Draft, id: EntityId, player: Player, { task, target }: Job): void {
  const { journey } = draft;
  const pioneer = draft.pioneers.get(target);
  const wagon = draft.wagons.get(target);
  if (task === 'rescue' && pioneer) {
    Object.assign(pioneer, { action: 'towed', actionTicks: 0, target: id });
  } else if (task === 'revive') {
    const friend = draft.players.get(target);
    if (friend) Object.assign(friend, { down: 0, health: 50 });
  } else if (task === 'feed' && pioneer) {
    player.carry -= HELPING;
    Object.assign(pioneer, { hunger: 10, feral: false, target: 0, calm: PIONEER.calm });
    if (pioneer.action === 'stab') pioneer.action = 'free';
  } else if (task === 'cure' && pioneer) {
    journey.medicine--;
    pioneer.sick = 0;
    // It helps at once, also those who are in the middle of something.
    if (['vomit', 'squat', 'cough'].includes(pioneer.action)) begin(pioneer, 'free');
  } else if (task === 'store') {
    journey.food = Math.min(STORES.food.most, journey.food + player.carry);
    player.hauled += player.carry;
    player.carry = 0;
  } else if (task === 'butcher') {
    const animal = draft.animals.get(target);
    if (!animal) return;
    const pounds = Math.min(animal.meat, PLAYER.carry - player.carry);
    animal.meat -= pounds;
    player.carry += pounds;
  } else if (task === 'open') {
    const crate = draft.crates.get(target);
    if (!crate) return;
    const { goods, amount } = crate;
    journey[goods] = Math.min(STORES[goods].most, journey[goods] + amount);
    draft.crates.delete(target);
  } else if (task === 'repair' && wagon) {
    wagon.broken = false;
    wagon.health = 100;
  } else if (task === 'taste') {
    journey.tasted |= 1 << target;
    // Somebody has to find out.
    if (draft.land.ponds[target]?.bad) player.health = Math.max(5, player.health - 25);
  }
}
