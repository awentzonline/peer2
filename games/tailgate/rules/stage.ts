import type { EntityId } from '@peer/net';
import { createCrowd, muster } from './crowd.ts';
import { clamp, type Draft } from './draft.ts';
import type { Alien, Crowd, Stage } from './entities.ts';
import { openHideouts, refill } from './hideouts.ts';
import { atOffset, groundHeight, heightAt, isFlat, moveAlong, offsetOf } from './land.ts';
import { peopleOf, rest } from './people.ts';
import { createTruck, isDriving, repair } from './truck.ts';
import {
  AHEAD,
  CROWD,
  LEVEL,
  LIES_FOR,
  PARKED,
  ROAD,
  SHORT_CUT,
  SPECIES,
  TRUCK,
  TRUCKS,
  WAVE,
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
  const crowds = draft.all('crowd');
  if (crowds.length === 0) return;
  if (draft.all('hideout').length === 0) setUp(draft, crowds);

  if (stage.phase === 'lost') {
    if (stage.ticks > WAVE.lost) restart(draft);
    return;
  }
  const running = crowds.filter(([id]) => peopleOf(draft, id).length > 0);
  if (running.length === 0) return enter(stage, 'lost');
  parkTrucks(draft, running);
  if (stage.phase === 'lull') {
    if (stage.ticks < (stage.wave === 0 ? WAVE.first : WAVE.lull)) return;
    enter(stage, 'fight');
    stage.toSpawn = sizeOf(stage.wave, crowds.length);
    return;
  }
  bringBack(draft, running);
  const alive = draft.all('alien').filter(([, { action }]) => action !== 'dead').length;
  if (stage.toSpawn > 0) {
    if (stage.ticks % WAVE.spawnEvery !== 0 || alive >= 7 + 3 * crowds.length) return;
    stage.toSpawn--;
    spawn(draft, running);
  } else if (alive === 0) {
    stage.wave = Math.min(127, stage.wave + 1);
    enter(stage, 'lull');
    for (const [, person] of draft.all('person')) rest(person);
    for (const [, truck] of draft.all('truck')) {
      if (truck.owner !== 0 && isDriving(truck)) repair(truck);
    }
    refill(draft);
  }
}

/** The first truck stands close by. */
function setUp(draft: Draft, crowds: readonly [EntityId, Crowd][]): void {
  openHideouts(draft);
  crowds.forEach(([, { slot }], i) => {
    draft.add(createTruck({ slot, paint: slot, x: LEVEL.start + 45 + i * 9 }));
  });
}

/** Removes old wrecks, and leaves another truck somewhere when there are not enough. */
function parkTrucks(draft: Draft, crowds: readonly [EntityId, Crowd][]): void {
  const { stage } = draft;
  const trucks = draft.all('truck');
  const far = (x: number, away: number) =>
    crowds.every(([, crowd]) => Math.abs(crowd.x - x) > away);
  for (const [id, truck] of trucks) {
    if (!isDriving(truck) && truck.wrecked > LIES_FOR.truck && far(truck.x, 32)) {
      draft.entities.delete(id);
    }
  }
  const whole = trucks.filter(([, truck]) => isDriving(truck));
  if (whole.length >= crowds.length) {
    stage.short = 0;
    return;
  }
  stage.short = Math.min(1023, stage.short + 1);
  if (stage.short < PARKED.after) return;
  const dice = (salt: number) => draft.random(1, 310 + salt);
  const [, near] = crowds[Math.floor(dice(0) * crowds.length)] ?? [];
  if (!near) return;
  const side = dice(1) < 0.5 ? -1 : 1;
  const x = near.x + side * (PARKED.from + dice(2) * (PARKED.to - PARKED.from));
  if (x < LEVEL.min + 15 || x > LEVEL.max - 15 || !far(x, PARKED.from - 5)) return;
  const slot = Math.floor(dice(3) * TRUCKS);
  const truck = createTruck({ slot, paint: Math.floor(dice(4) * TRUCKS), x });
  // Nobody leaves a good one.
  truck.health = Math.round(TRUCK.health * (0.6 + 0.4 * dice(5)));
  truck.dents = { front: Math.round(dice(6) * 30), middle: 0, rear: Math.round(dice(7) * 40) };
  draft.add(truck);
  stage.short = 0;
}

/** Nobody has to go back for the last alien of a wave. */
function bringBack(draft: Draft, crowds: readonly [EntityId, Crowd][]): void {
  const all = crowds.map(([, crowd]) => crowd);
  for (const [, alien] of draft.all('alien')) {
    if (alien.action === 'dead') continue;
    const away = ({ x }: Crowd) => Math.abs(x - alien.x);
    const [nearest] = all.sort((a, b) => away(a) - away(b) || a.x - b.x);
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
    Object.assign(alien, { action: 'free', ticks: 0, meal: 0, prey: 0 });
  }
}

function enter(stage: Stage, phase: Stage['phase']): void {
  stage.phase = phase;
  stage.ticks = 0;
}

function spawn(draft: Draft, crowds: readonly [EntityId, Crowd][]): void {
  const { stage } = draft;
  const id = stage.nextId;
  const [, target] = crowds[Math.floor(draft.random(id) * crowds.length)] ?? [];
  if (!target) return;
  // The big one comes last. The rest walk, and from the second wave on, more and more of them fly.
  const flies = draft.random(id, 1) < Math.min(0.4, 0.12 + stage.wave * 0.07);
  const species: Alien['species'] =
    stage.toSpawn === 0 && isBig(stage.wave) ? 'mothership' : flies ? 'saucer' : 'grey';
  // Mostly from where they are going, and from out of sight.
  const ahead = target.vx < -3 ? -1 : 1;
  let side = draft.random(id, 2) < 0.68 ? ahead : -ahead;
  if (target.x + side * 30 > LEVEL.max || target.x + side * 30 < LEVEL.min) side = -side;
  const flat = isFlat(target.x);
  const x = flat
    ? target.x + side * (24 + draft.random(id, 3) * 8)
    : target.x + AHEAD.spawn + draft.random(id, 3) * AHEAD.spread;
  const grey = species === 'grey';
  const aside = (draft.random(id, 4) - 0.5) * (grey ? 6 : 1.5) - (grey ? 0 : 0.8);
  const lane = clamp(offsetOf(target.x, target.z) + aside, ROAD.left + 1, ROAD.right - 0.5);
  const anywhere = ROAD.left + 1 + draft.random(id, 4) * (ROAD.right - ROAD.left - 2);
  draft.add({
    ...{ kind: 'alien', species, x, y: groundHeight(x) + (grey ? 0 : 15), vx: 0, vy: 0, vz: 0 },
    z: atOffset(x, flat ? lane : anywhere),
    ...{ right: side < 0, action: 'free', ticks: 0, health: SPECIES[species].health },
    ...{ cooldown: 40 + Math.floor(draft.random(id, 5) * 50), part: 'none' },
    ...{ cause: 'none', meal: 0, prey: 0 },
  });
}

function restart(draft: Draft): void {
  for (const [id, { kind }] of [...draft.entities]) {
    if (kind !== 'crowd' && kind !== 'stage') draft.entities.delete(id);
  }
  Object.assign(draft.stage, { wave: 0, toSpawn: 0, short: 0 });
  enter(draft.stage, 'lull');
  for (const [id, { slot }] of draft.all('crowd')) {
    const crowd = createCrowd(slot, LEVEL.start);
    draft.entities.set(id, crowd);
    muster(draft, id, crowd, CROWD.start, (i) => draft.random(id, 320 + i));
  }
}
