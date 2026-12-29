import {
  FORTS,
  hasTasted,
  isNight,
  JOURNEY,
  type Journey,
  landOf,
  regionAt,
  riverX,
  type World,
} from '../../rules/index.ts';
import type { SoundName } from './manifest.ts';
import { FATES, nameOf } from './names.ts';

export interface News {
  text: string;
  tone: 'good' | 'bad' | 'plain';
  sound?: SoundName;
}

const journeyOf = (world: World): Journey | undefined => {
  const journey = world.get(JOURNEY);
  return journey?.kind === 'journey' ? journey : undefined;
};

export const leadOf = (world: World) =>
  [...world.values()].filter((one) => one.kind === 'wagon').sort((a, b) => a.slot - b.slot)[0];

/** What is worth telling about the difference between two moments. */
export function newsBetween(before: World, after: World): News[] {
  const then = journeyOf(before);
  const now = journeyOf(after);
  if (!then || !now) return [];
  if (now.phase !== then.phase) {
    if (now.phase === 'travel') return [{ text: 'Wagons ho!', tone: 'good', sound: 'departure' }];
    if (now.phase === 'arrived') return [{ text: 'Oregon!', tone: 'good', sound: 'arrival' }];
    if (now.phase === 'lost') return [{ text: 'Nobody is left.', tone: 'bad', sound: 'dirge' }];
    return [];
  }
  const news: News[] = [];
  const add = (text: string, tone: News['tone'], sound?: SoundName) =>
    news.push(sound ? { text, tone, sound } : { text, tone });

  for (const [id, one] of after) {
    const last = before.get(id);
    if (one.kind === 'pioneer' && last?.kind === 'pioneer') {
      const name = nameOf(one.slot);
      if (one.cause !== last.cause) add(`${name} ${FATES[one.cause]}.`, 'bad', 'dirge');
      if (one.feral && !last.feral) add(`Hunger has turned ${name}.`, 'bad', 'warning');
      if (one.eaten && !last.eaten) add(`They have eaten ${name}.`, 'bad');
      if (one.sick > 0 && last.sick === 0) {
        const illness = one.ailment === 'venom' ? 'was bitten by a snake' : `has ${one.ailment}`;
        add(`${name} ${illness}.`, 'bad');
      }
      if (one.sick === 0 && last.sick > 0 && one.cause === 'none')
        add(`${name} is well again.`, 'good');
      if (one.action === 'swept' && last.action !== 'swept' && last.action !== 'towed')
        add(`${name} is drowning!`, 'bad', 'warning');
    } else if (one.kind === 'wagon' && last?.kind === 'wagon') {
      if (one.broken && !last.broken) add('A wagon has broken down.', 'bad', 'warning');
      if (!one.broken && last.broken) add('The wagon rolls again.', 'good', 'chime');
    }
  }
  for (const [kind, text] of [
    ['bandit', 'Bandits!'],
    ['wolf', 'Wolves are around.'],
    ['bear', 'There is a bear ahead.'],
    ['snake', 'Something rattles in the grass ahead.'],
  ] as const) {
    const count = (world: World) =>
      [...world.values()].filter(
        (one) => one.kind === kind || (one.kind === 'animal' && one.species === kind),
      ).length;
    if (count(after) > 0 && count(before) === 0) add(text, 'bad', 'warning');
  }

  if (now.food === 0 && then.food > 0) add('The food is gone.', 'bad', 'warning');
  if (now.water === 0 && then.water > 0) add('The barrels are empty.', 'bad', 'warning');
  if (isNight(now) && !isNight(then)) add('Night falls. A fire keeps wolves away.', 'plain');
  FORTS.forEach(({ title }, i) => {
    const visited = (journey: Journey) => (journey.visited >> i) & 1;
    if (visited(now) && !visited(then)) add(`${title}: supplies!`, 'good', 'chime');
  });
  landOf(now.seed).ponds.forEach(({ bad }, i) => {
    if (!hasTasted(now, i) || hasTasted(then, i)) return;
    if (bad) add('Bad water! Nobody else will drink it.', 'bad');
    else add('Good water. Halt here to fill the barrels.', 'good', 'chime');
  });

  const [from, to] = [leadOf(before)?.x ?? 0, leadOf(after)?.x ?? 0];
  if (regionAt(from) !== regionAt(to) && to > from) add(regionAt(to).title, 'plain');
  for (const river of landOf(now.seed).rivers) {
    const near = riverX(river, 0) - 55;
    if (from < near && to >= near) add(`${river.title}: look for the pale ford.`, 'plain');
  }
  return news;
}
