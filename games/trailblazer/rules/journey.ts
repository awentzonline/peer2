import type { EntityId } from '@peer/net';
import { type Draft, distance, JOURNEY, keepInside, nearest, yawTo } from './draft.ts';
import { type Animal, type Bandit, NO_WOUND, type Place, type Species } from './entities.ts';
import { scare } from './harm.ts';
import { type Region, regionAt, riverAt } from './land.ts';
import { sicken } from './pioneer.ts';
import { createPlayer } from './player.ts';
import { clearOfForts } from './solid.ts';
import {
  BANDIT,
  DAY_TICKS,
  EPILOGUE_TICKS,
  LENGTH,
  PIONEER,
  PIONEERS,
  SPECIES,
  STORES,
  seconds,
  WAGONS,
} from './tuning.ts';

/** Out of sight, in the haze. */
const FAR = 95;
const FORGET = 170;
/** How long a carcass or a dead bandit stays. */
const ROT_TICKS = seconds(55);

type Trouble = 'wolves' | 'bandits' | 'bears' | 'snakes' | 'sickness' | 'stampede';
/** How likely each kind of trouble is, by region. */
const TROUBLES: Record<Region['name'], Partial<Record<Trouble, number>>> = {
  prairie: { wolves: 3, sickness: 2, stampede: 2, snakes: 1, bandits: 1 },
  plains: { stampede: 3, bandits: 3, sickness: 3, wolves: 2, snakes: 2 },
  badlands: { snakes: 4, bandits: 4, sickness: 2, wolves: 1 },
  mountains: { wolves: 4, bears: 4, sickness: 1, bandits: 1 },
  valley: { bears: 3, wolves: 3, bandits: 3, sickness: 1 },
};
const GAME: Record<Region['name'], readonly Species[]> = {
  prairie: ['bison', 'deer', 'rabbit', 'deer'],
  plains: ['bison', 'bison', 'deer', 'rabbit'],
  badlands: ['rabbit', 'deer', 'rabbit'],
  mountains: ['deer', 'rabbit', 'deer'],
  valley: ['deer', 'deer', 'rabbit'],
};
const HERD: Partial<Record<Species, number>> = { bison: 6, deer: 3, rabbit: 2 };
const ENOUGH_GAME = 9;

/** Time, seasons of trouble, and the end of the story. */
export function runJourney(draft: Draft): void {
  const { journey, lead } = draft;
  journey.ticks = Math.min(1023, journey.ticks + 1);
  if (journey.phase === 'arrived' || journey.phase === 'lost') {
    // The moment that a journey ends is as random as it gets.
    if (journey.ticks >= EPILOGUE_TICKS) setOut(draft, draft.random(JOURNEY));
    return;
  }
  if (journey.phase === 'muster') {
    if (journey.flags.length === 0) return;
    journey.phase = 'travel';
    journey.ticks = 0;
    journey.quiet = seconds(25);
  }
  if (++journey.clock >= DAY_TICKS) {
    journey.clock = 0;
    journey.day = Math.min(63, journey.day + 1);
  }
  if (draft.living().length === 0) return end(draft, 'lost');
  if (!lead) return;
  if (lead.x >= LENGTH - 8) return end(draft, 'arrived');

  forget(draft);
  if (draft.tick % seconds(3) === 0) stockGame(draft, lead);
  if (journey.quiet > 0) {
    journey.quiet--;
  } else {
    journey.quiet = Math.min(
      4095,
      Math.round(pauseBetween(draft) * (0.7 + 0.6 * draft.random(1, 1))),
    );
    bringTrouble(draft, pickTrouble(draft, regionAt(lead.x)));
  }
}

function end({ journey }: Draft, phase: 'arrived' | 'lost'): void {
  journey.phase = phase;
  journey.ticks = 0;
  journey.flags = [];
}

/** Trouble comes more often on the way, at night, and for bigger groups. */
function pauseBetween(draft: Draft): number {
  const { lead, players } = draft;
  const progress = Math.max(0, lead?.x ?? 0) / LENGTH;
  const helpers = 1 + 0.2 * (players.size - 1);
  return (seconds(42) * (1 - 0.35 * progress) * (draft.isNight ? 0.75 : 1)) / helpers;
}

function pickTrouble(draft: Draft, { name }: Region): Trouble {
  const chances = Object.entries(TROUBLES[name]) as [Trouble, number][];
  const weight = ([kind, chance]: [Trouble, number]) =>
    kind === 'wolves' && draft.isNight ? chance * 3 : chance;
  let left = draft.random(1, 2) * chances.reduce((sum, entry) => sum + weight(entry), 0);
  for (const entry of chances) {
    left -= weight(entry);
    if (left <= 0) return entry[0];
  }
  return 'wolves';
}

export function bringTrouble(draft: Draft, trouble: Trouble): void {
  const { lead } = draft;
  if (!lead) return;
  const extra = draft.players.size - 1;
  const spot = farPlace(draft, 5);
  const each = (
    count: number,
    place: (i: number) => Place,
    make: (place: Place, i: number) => void,
  ) => {
    for (let i = 0; i < count; i++) make(place(i), i);
  };
  const near = (from: Place, spread: number) => (i: number) => {
    const angle = draft.random(i, 6) * 2 * Math.PI;
    const away = spread * (0.3 + 0.7 * draft.random(i, 7));
    const place = { x: from.x + Math.sin(angle) * away, z: from.z + Math.cos(angle) * away };
    keepInside(place);
    return clearOfForts(place, 2);
  };

  if (trouble === 'wolves') {
    each(3 + Math.min(4, extra), near(spot, 7), (place) => addAnimal(draft, 'wolf', place));
  } else if (trouble === 'bears') {
    const ahead = { x: lead.x + 60, z: lead.z + (draft.random(1, 8) - 0.5) * 50 };
    each(1 + Math.floor(extra / 2), near(ahead, 12), (place) => addAnimal(draft, 'bear', place));
  } else if (trouble === 'snakes') {
    // Right where the wagons are going.
    const [flag] = draft.journey.flags;
    const yaw = flag ? yawTo(lead, flag) : lead.yaw;
    const ahead = { x: lead.x + Math.sin(yaw) * 45, z: lead.z + Math.cos(yaw) * 45 };
    each(4 + extra, near(ahead, 13), (place) => addAnimal(draft, 'snake', place));
  } else if (trouble === 'stampede') {
    each(9, near(spot, 13), (place) => {
      const bison = addAnimal(draft, 'bison', place);
      if (!bison) return;
      scare(bison, bison, seconds(16));
      bison.yaw = yawTo(spot, lead);
    });
  } else if (trouble === 'bandits') {
    each(3 + Math.min(5, extra), near(spot, 6), (place, i) => {
      const bandit: Bandit = {
        ...{
          kind: 'bandit',
          ...place,
          yaw: yawTo(place, lead),
          action: 'approach',
          actionTicks: 0,
        },
        ...{ health: BANDIT.health, target: 0, thief: i % 3 === 2, loot: 0, patience: 45 },
        wound: NO_WOUND,
      };
      draft.add(bandit);
    });
  } else {
    const people = draft.living();
    const victim = people[Math.floor(draft.random(1, 9) * people.length)]?.[1];
    if (victim) sicken(victim, draft.random(1, 10) < 0.5 ? 'cholera' : 'dysentery', 30);
  }
}

/** A dry place around the wagons where no player would see something appear. */
function farPlace(draft: Draft, salt: number): Place {
  const lead = draft.lead ?? { x: 0, z: 0 };
  let place: Place = { x: lead.x + FAR, z: lead.z };
  for (let i = 0; i < 8; i++) {
    const angle = draft.random(i, salt) * 2 * Math.PI;
    place = { x: lead.x + Math.sin(angle) * FAR, z: lead.z + Math.cos(angle) * FAR };
    keepInside(place);
    const seen = nearest(place, draft.players, 65) !== undefined;
    if (!seen && distance(place, lead) > 60 && !riverAt(draft.land, place.x, place.z, 3)) break;
  }
  return place;
}

function addAnimal(draft: Draft, species: Species, place: Place): Animal | undefined {
  if (riverAt(draft.land, place.x, place.z, 1)) return undefined;
  const animal: Animal = {
    ...{ kind: 'animal', ...place, species, mood: 'calm', moodTicks: 0, target: 0 },
    ...{ yaw: draft.random(draft.journey.nextId, 11) * 6, bite: 0, meat: 0 },
    health: SPECIES[species].health,
    wound: NO_WOUND,
  };
  draft.add(animal);
  return animal;
}

/** Keeps something to hunt around the wagons, mostly ahead of them. */
function stockGame(draft: Draft, lead: Place): void {
  const isGame = ({ species, mood }: Animal) => mood !== 'dead' && HERD[species] !== undefined;
  const around = [...draft.animals.values()].filter(
    (animal) => isGame(animal) && distance(animal, lead) < 130,
  );
  if (around.length >= ENOUGH_GAME) return;
  const kinds = GAME[regionAt(lead.x + 40).name];
  const species = kinds[Math.floor(draft.random(1, 12) * kinds.length)] ?? 'deer';
  const at = { x: lead.x + 25 + draft.random(1, 13) * 85, z: (draft.random(1, 14) - 0.5) * 170 };
  if (nearest(at, draft.players, 60) || distance(at, lead) < 45) return;
  for (let i = 0; i < (HERD[species] ?? 1); i++) {
    const place = {
      x: at.x + (draft.random(i, 15) - 0.5) * 16,
      z: at.z + (draft.random(i, 16) - 0.5) * 16,
    };
    keepInside(place);
    addAnimal(draft, species, clearOfForts(place, 2));
  }
}

/** Removes what nobody will meet again. */
function forget(draft: Draft): void {
  const { lead } = draft;
  if (!lead || draft.tick % 15 !== 0) return;
  const isLost = (place: Place) =>
    distance(place, lead) > FORGET && !nearest(place, draft.players, FORGET * 0.6);
  for (const [id, animal] of draft.animals) {
    const gone = animal.mood === 'dead' && (animal.meat === 0 || animal.moodTicks > ROT_TICKS);
    const escaped =
      animal.mood === 'flee' && animal.species === 'wolf' && distance(animal, lead) > FAR;
    if (gone || escaped || isLost(animal)) draft.animals.delete(id);
  }
  for (const [id, bandit] of draft.bandits) {
    const { action, actionTicks } = bandit;
    const old = action === 'dead' && actionTicks >= Math.min(1023, ROT_TICKS);
    const escaped = action === 'flee' && !nearest(bandit, draft.players, FAR * 0.8);
    if (old || escaped || isLost(bandit)) draft.bandits.delete(id);
  }
  for (const [id, crate] of draft.crates) if (isLost(crate)) draft.crates.delete(id);
}

/**
 * Puts a new party on the road: at the very start, and after each journey. `chance`, from 0 to 1,
 * decides on the country right away, as scouts may look around before they plant the first flag.
 */
export function setOut(draft: Draft, chance: number): void {
  const { journey } = draft;
  const everything: Map<EntityId, unknown>[] = [
    ...[draft.pioneers, draft.wagons, draft.animals, draft.bandits, draft.crates],
  ];
  for (const kind of everything) kind.clear();
  Object.assign(journey, {
    ...{ phase: 'muster', ticks: 0, clock: 0, day: 1, flags: [], halted: 0 },
    seed: 1 + Math.floor(chance * 65_534),
    ...{ food: STORES.food.start, water: STORES.water.start, medicine: STORES.medicine.start },
    ...{ fire: { x: 2, z: 7 }, tasted: 0, visited: 0, quiet: 0 },
  });
  const west = Math.PI / 2;
  for (let slot = 0; slot < WAGONS; slot++) {
    draft.add({
      ...{ kind: 'wagon', x: 10 - slot * 10, z: 0, yaw: west, slot, health: 100, broken: false },
    });
  }
  for (let slot = 0; slot < PIONEERS; slot++) {
    const angle = (slot / PIONEERS) * 2 * Math.PI;
    draft.add({
      ...{ kind: 'pioneer', x: 2 + Math.sin(angle) * 4, z: 7 + Math.cos(angle) * 4, yaw: angle },
      ...{ slot, action: 'free', actionTicks: 0, health: PIONEER.health },
      // Not everybody gets hungry at once.
      ...{ hunger: (slot * 7) % 25, thirst: (slot * 11) % 25, sick: 0, ailment: 'dysentery' },
      ...{ feral: false, tasted: false, calm: 0, target: 0, cause: 'none', eaten: false },
      wound: NO_WOUND,
    });
  }
  for (const [id, { held }] of draft.players) {
    draft.players.set(id, { ...createPlayer(draft, id), held });
  }
}
