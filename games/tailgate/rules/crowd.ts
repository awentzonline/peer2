import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Crowd, Input, Truck } from './entities.ts';
import { atOffset, chaseAt, heightAt, moveAlong, offsetOf } from './land.ts';
import { aboard, createPerson, hopOff, hurtPerson, peopleOf, recruit } from './people.ts';
import { isDriving, laneOf } from './truck.ts';
import { CROWD, LEVEL, ROAD, TICK_RATE } from './tuning.ts';

const DT = 1 / TICK_RATE;
/** How far above the ground a crowd is, about where a truck would be. */
const MIDDLE = 0.9;

export function createCrowd(slot: number, x: number): Crowd {
  const z = atOffset(x, laneOf({ slot }));
  return {
    ...{ kind: 'crowd', slot, x, y: heightAt(x, z) + MIDDLE, z, vx: 0, vz: 0 },
    ...{ drive: 0, steer: 0, truck: 0, boarding: false, gone: 0, score: 0 },
  };
}

/** Gives a player some people. `dice` is asked for each of them. */
export function muster(
  draft: Draft,
  owner: EntityId,
  { x, z }: Crowd,
  count: number,
  dice: (index: number) => number,
): void {
  for (let i = 0; i < count; i++) {
    const others = peopleOf(draft, owner).map(([, person]) => person);
    draft.add(createPerson(recruit(others, dice(i)), owner, { x: x - i * CROWD.gap, z }));
  }
}

/** The truck that a player has, wherever everybody is by now. */
export function truckOf(draft: Draft, owner: EntityId, crowd: Crowd): Truck | undefined {
  const truck = draft.entities.get(crowd.truck);
  return truck?.kind === 'truck' && truck.owner === owner && isDriving(truck) ? truck : undefined;
}

/** Moves what the player controls. The people come after it by themselves. */
export function moveCrowd(draft: Draft, id: EntityId, crowd: Crowd, input: Input): void {
  crowd.drive = input.drive;
  crowd.steer = input.steer;
  const pressed = input.board && !crowd.boarding;
  crowd.boarding = input.board;
  borrow(draft, id, crowd);
  let truck = truckOf(draft, id, crowd);
  if (!truck) crowd.truck = 0;
  if (pressed && truck) {
    getOut(draft, crowd, truck);
    truck = undefined;
  } else if (pressed) {
    truck = getIn(draft, id, crowd);
  }
  if (!truck) return lead(draft, id, crowd);
  follow(crowd, truck);
}

/** Where the truck is, they are. */
export function follow(crowd: Crowd, { x, y, z, vx, vz }: Truck): void {
  Object.assign(crowd, { x, y, z, vx, vz });
}

function lead(draft: Draft, id: EntityId, crowd: Crowd): void {
  const people = peopleOf(draft, id);
  if (people.length === 0) {
    crowd.vx = 0;
    return;
  }
  crowd.vx = towards(crowd.vx, crowd.drive * CROWD.pace, 1.2);
  const middle = people.reduce((sum, [, { x }]) => sum + x, 0) / people.length;
  const x = clamp(crowd.x + crowd.vx * DT, middle - CROWD.leash, middle + CROWD.leash);
  moveAlong(crowd, clamp(x, LEVEL.min + 3, LEVEL.max - 3));
  const free = chaseAt(crowd.x);
  const home = towards(offsetOf(crowd.x, crowd.z), laneOf(crowd), 3 * DT * (1 - free));
  const offset = clamp(home + crowd.steer * 4 * DT * free, ROAD.left + 1, ROAD.right - 1);
  crowd.z = atOffset(crowd.x, offset);
  crowd.y = heightAt(crowd.x, crowd.z) + MIDDLE;
  crowd.vz = 0;
}

/** The nearest truck that nobody has. */
export function freeTruck(
  trucks: Iterable<readonly [EntityId, Truck]>,
  { x }: Pick<Crowd, 'x'>,
): EntityId {
  let best: { id: EntityId; away: number } = { id: 0, away: CROWD.reach };
  for (const [id, truck] of trucks) {
    const away = Math.abs(truck.x - x);
    if (truck.owner !== 0 || !isDriving(truck)) continue;
    if (away < best.away || (away === best.away && id < best.id)) best = { id, away };
  }
  return best.id;
}

function getIn(draft: Draft, id: EntityId, crowd: Crowd): Truck | undefined {
  const found = freeTruck(draft.all('truck'), crowd);
  const truck = draft.entities.get(found);
  if (truck?.kind !== 'truck') return undefined;
  truck.owner = id;
  truck.slot = crowd.slot;
  crowd.truck = found;
  return truck;
}

function getOut(draft: Draft, crowd: Crowd, truck: Truck): void {
  const speed = Math.abs(truck.vx);
  for (const [id, person] of aboard(draft, crowd.truck)) {
    hopOff(draft, id, person);
    if (speed <= CROWD.safeJump) continue;
    hurtPerson(draft, id, person, (speed - CROWD.safeJump) * CROWD.jumpDamage, 'jump', 'none');
  }
  truck.owner = 0;
  crowd.truck = 0;
}

/** Whoever has nobody left gets one of the biggest crowd, so that everybody plays until the end. */
function borrow(draft: Draft, id: EntityId, crowd: Crowd): void {
  if (peopleOf(draft, id).length > 0) {
    crowd.gone = 0;
    return;
  }
  crowd.gone = Math.min(255, crowd.gone + 1);
  if (crowd.gone < CROWD.borrow) return;
  const rich = draft
    .all('crowd')
    .map(([other]) => peopleOf(draft, other))
    .sort((a, b) => b.length - a.length || (a[0]?.[0] ?? 0) - (b[0]?.[0] ?? 0))[0];
  const last = rich && rich.length > 1 ? rich.at(-1) : undefined;
  if (!last) return;
  const [who, person] = last;
  if (person.truck !== 0) hopOff(draft, who, person);
  person.owner = id;
  crowd.x = person.x;
  crowd.z = atOffset(person.x, laneOf(crowd));
  crowd.truck = 0;
}

/** A player has left, but not the people. */
export function adopt(draft: Draft): void {
  const crowds = draft.all('crowd');
  for (const [, truck] of draft.all('truck')) {
    if (truck.owner !== 0 && !draft.entities.has(truck.owner)) truck.owner = 0;
  }
  for (const [id, person] of draft.all('person')) {
    if (draft.entities.has(person.owner)) continue;
    const away = ([, { x }]: [EntityId, Crowd]) => Math.abs(x - person.x);
    const next = crowds
      .filter(([other]) => peopleOf(draft, other).length < CROWD.most)
      .sort((a, b) => away(a) - away(b) || a[0] - b[0])[0];
    if (!next) continue;
    if (person.truck !== 0) hopOff(draft, id, person);
    person.owner = next[0];
  }
}
