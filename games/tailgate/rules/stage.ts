import type { EntityId } from '@peer/net';
import { hire, restCrew } from './crew.ts';
import type { Draft } from './draft.ts';
import type { Alien, Member, Stage, Truck } from './entities.ts';
import { atOffset, groundHeight, heightAt, isFlat, moveAlong, roadYaw } from './land.ts';
import { isDriving, isOver, laneOf, repair } from './truck.ts';
import {
  AHEAD,
  FALL,
  LEVEL,
  NEW_TRUCK_AFTER,
  ROAD,
  SHORT_CUT,
  SPECIES,
  TRUCK,
  WAVE,
  WHEEL,
} from './tuning.ts';

const EXTRA_PER_PLAYER = 0.6;

/** Every fifth wave brings the big one. */
const isBig = (wave: number) => wave % 5 === 4;
const sizeOf = (wave: number, players: number) =>
  Math.min(127, Math.round((5 + wave * 2.5) * (1 + EXTRA_PER_PLAYER * (players - 1))));

/** Runs the fight: sends in aliens, and decides when it is over. */
export function runStage(draft: Draft): void {
  const { stage } = draft;
  stage.ticks = Math.min(1023, stage.ticks + 1);
  const trucks = draft.all('truck');
  if (trucks.length === 0) return;

  if (stage.phase === 'lost') {
    if (stage.ticks > WAVE.lost) restart(draft);
    return;
  }
  // Whoever fell off a cliff only has to wait, also alone.
  if (!trucks.some(([, truck]) => isDriving(truck) || isOver(truck))) return enter(stage, 'lost');
  for (const [id, truck] of trucks) {
    if (truck.wrecked > FALL.respawn && isOver(truck)) {
      const crew = (i: number) => draft.random(id, 20 + i);
      draft.entities.set(id, { ...createTruck(truck.slot, truck.x, crew), score: truck.score });
      continue;
    }
    if (truck.wrecked > NEW_TRUCK_AFTER) replace(draft, id, truck, trucks);
  }
  if (stage.phase === 'lull') {
    if (stage.ticks < (stage.wave === 0 ? WAVE.first : WAVE.lull)) return;
    enter(stage, 'fight');
    stage.toSpawn = sizeOf(stage.wave, trucks.length);
    return;
  }
  bringBack(draft, trucks);
  const alive = draft.all('alien').filter(([, { action }]) => action !== 'dead').length;
  if (stage.toSpawn > 0) {
    if (stage.ticks % WAVE.spawnEvery !== 0 || alive >= 7 + 3 * trucks.length) return;
    stage.toSpawn--;
    spawn(draft, trucks);
  } else if (alive === 0) {
    stage.wave = Math.min(127, stage.wave + 1);
    enter(stage, 'lull');
    for (const [id, truck] of trucks) {
      if (!isDriving(truck)) continue;
      repair(truck);
      restCrew(draft, id, truck);
    }
  }
}

/** Nobody has to go back for the last alien of a wave. */
function bringBack(draft: Draft, trucks: readonly [EntityId, Truck][]): void {
  const running = trucks.map(([, truck]) => truck).filter(isDriving);
  for (const [, alien] of draft.all('alien')) {
    if (alien.action === 'dead') continue;
    const away = ({ x }: Truck) => Math.abs(x - alien.x);
    const [nearest] = running.sort((a, b) => away(a) - away(b) || a.x - b.x);
    if (!nearest) continue;
    const ahead = alien.x - nearest.x;
    let to = nearest.x + Math.sign(ahead) * SHORT_CUT.to;
    if (isFlat(nearest.x)) {
      if (away(nearest) < SHORT_CUT.from) continue;
    } else {
      if (ahead > -AHEAD.behind && ahead < AHEAD.tooFar) continue;
      to = nearest.x + AHEAD.spawn;
    }
    if (to > LEVEL.max) continue;
    const above = alien.y - heightAt(alien.x, alien.z);
    moveAlong(alien, to);
    alien.y = heightAt(alien.x, alien.z) + above;
    Object.assign(alien, { action: 'free', ticks: 0, meal: 0 });
  }
}

function enter(stage: Stage, phase: Stage['phase']): void {
  stage.phase = phase;
  stage.ticks = 0;
}

function spawn(draft: Draft, trucks: readonly [EntityId, Truck][]): void {
  const { stage } = draft;
  const id = stage.nextId;
  const running = trucks.filter(([, truck]) => isDriving(truck));
  const [, target] = running[Math.floor(draft.random(id) * running.length)] ?? [];
  if (!target) return;
  // The big one comes last. The rest walk, and from the second wave on, more and more of them fly.
  const flies = draft.random(id, 1) < Math.min(0.4, 0.12 + stage.wave * 0.07);
  const species: Alien['species'] =
    stage.toSpawn === 0 && isBig(stage.wave) ? 'mothership' : flies ? 'saucer' : 'grey';
  // Mostly from where the truck is going, and from out of sight.
  const ahead = target.vx < -3 ? -1 : 1;
  let side = draft.random(id, 2) < 0.68 ? ahead : -ahead;
  if (target.x + side * 30 > LEVEL.max || target.x + side * 30 < LEVEL.min) side = -side;
  const flat = isFlat(target.x);
  const x = flat
    ? target.x + side * (24 + draft.random(id, 3) * 8)
    : target.x + AHEAD.spawn + draft.random(id, 3) * AHEAD.spread;
  const grey = species === 'grey';
  const lane = laneOf(target) + (draft.random(id, 4) - 0.5) * (grey ? 2.2 : 1.5) - (grey ? 0 : 0.8);
  const anywhere = ROAD.left + 1 + draft.random(id, 4) * (ROAD.right - ROAD.left - 2);
  draft.add({
    ...{ kind: 'alien', species, x, y: groundHeight(x) + (grey ? 0 : 15), vx: 0, vy: 0, vz: 0 },
    z: atOffset(x, flat ? lane : anywhere),
    ...{ right: side < 0, action: 'free', ticks: 0, health: SPECIES[species].health },
    ...{
      cooldown: 40 + Math.floor(draft.random(id, 5) * 50),
      part: 'none',
      cause: 'none',
      meal: 0,
    },
  });
}

function restart(draft: Draft): void {
  for (const [id, { kind }] of [...draft.entities]) {
    if (kind !== 'truck' && kind !== 'stage') draft.entities.delete(id);
  }
  draft.stage.wave = 0;
  draft.stage.toSpawn = 0;
  enter(draft.stage, 'lull');
  for (const [id, { slot }] of draft.all('truck')) {
    draft.entities.set(
      id,
      createTruck(slot, LEVEL.start, (i) => draft.random(id, 20 + i)),
    );
  }
}

/** Somebody always has another truck behind the barn. */
function replace(
  draft: Draft,
  id: EntityId,
  { slot, score }: Truck,
  trucks: readonly [EntityId, Truck][],
): void {
  const other = trucks.find(([, truck]) => isDriving(truck))?.[1];
  const x = other?.x ?? LEVEL.start;
  draft.entities.set(id, { ...createTruck(slot, x, (i) => draft.random(id, 20 + i)), score });
}

export function createTruck(slot: number, x: number, dice: (index: number) => number): Truck {
  const crew: Member[] = [];
  for (let i = 0; i < 3; i++) crew.push(hire(crew, i, dice(i)));
  return {
    ...{ kind: 'truck', slot, x, y: groundHeight(x) + WHEEL.radius - WHEEL.low },
    ...{ z: atOffset(x, laneOf({ slot })), yaw: roadYaw(x), vx: 0, vy: 0, vz: 0 },
    ...{
      steer: 0,
      angle: 0,
      spin: 0,
      drive: 0,
      health: TRUCK.health,
      crew,
      wrecked: 0,
      immune: 75,
      score: 0,
    },
    dents: { front: 0, middle: 0, rear: 0 },
  };
}
