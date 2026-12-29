import type { EntityId } from '@peer/net';
import {
  advanceAlong,
  type Draft,
  distance,
  hasTasted,
  nearest,
  turn,
  walkTo,
  wayAlong,
  yawTo,
} from './draft.ts';
import type { Pioneer, Place, Wagon } from './entities.ts';
import { hurtPioneer } from './harm.ts';
import { nearestWater, regionMix, riverAt, riverX, waterDepth } from './land.ts';
import { walkWith } from './train.ts';
import {
  DRINK_TICKS,
  EAT_TICKS,
  HALF_WIDTH,
  ILLNESS,
  KNIFE,
  PIONEER,
  STORES,
  TICK_RATE,
} from './tuning.ts';

/** How far from the wagons people can still help themselves to supplies. */
const AT_WAGONS = 30;
const FIRELIGHT = 13;

/** Decides what a pioneer does in this tick. */
export function controlPioneer(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  pioneer.actionTicks = Math.min(2047, pioneer.actionTicks + 1);
  if (pioneer.action === 'dead') return;
  if (draft.everySecond(id)) suffer(draft, id, pioneer);

  const depth = waterDepth(draft.land, pioneer.x, pioneer.z);
  switch (pioneer.action) {
    case 'swept':
      return drift(draft, pioneer, depth);
    case 'towed':
      return beTowed(draft, pioneer, depth);
    case 'stunned':
      if (pioneer.actionTicks < PIONEER.stunTicks) return;
      pioneer.calm = PIONEER.calm;
      return begin(pioneer, 'free');
    case 'stab':
      return stab(draft, pioneer);
    case 'eat':
      return eat(draft, pioneer);
    case 'drink':
      return drink(draft, id, pioneer);
    case 'vomit':
      return vomit(draft, id, pioneer);
    case 'squat':
      return squat(pioneer);
    case 'cough':
      return cough(draft, id, pioneer);
    case 'free':
      break;
  }
  if (depth > PIONEER.sweptDepth) return begin(pioneer, 'swept');

  if (pioneer.feral) return hunt(draft, id, pioneer);
  if (flee(draft, id, pioneer)) return;
  if (goDrink(draft, pioneer)) return;
  if (draft.camping) return sitByFire(draft, pioneer);
  const wagon = ownWagon(draft, pioneer);
  if (!wagon) return;
  const { slot, x, z } = pioneer;
  const narrow = riverAt(draft.land, x, z, 14) !== undefined;
  walkWith(draft, pioneer, wagon, slot, narrow, paceOf(pioneer));
}

export function begin(pioneer: Pioneer, action: Pioneer['action']): void {
  pioneer.action = action;
  pioneer.actionTicks = 0;
}

/** The ill and the starving fall behind. */
function paceOf({ sick, hunger, thirst }: Pioneer): number {
  const weak = (sick >= 40 ? 0.35 : 0) + (hunger >= 85 || thirst >= 85 ? 0.15 : 0);
  return PIONEER.walk * (1 - weak);
}

function ownWagon(draft: Draft, { slot }: Pioneer): Wagon | undefined {
  const wagons = [...draft.wagons.values()];
  return wagons[slot % wagons.length];
}

const atWagons = (draft: Draft, place: Place) =>
  nearest(place, draft.wagons, AT_WAGONS) !== undefined;

// ---- Body ----

/** Everything that a second on the trail does to somebody. */
function suffer(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  const { journey } = draft;
  const resting = draft.camping && distance(pioneer, journey.fire) < FIRELIGHT;
  const second = Math.floor((draft.tick + id) / TICK_RATE);
  const even = second % 2 === 0;
  if (even) {
    pioneer.hunger = Math.min(100, pioneer.hunger + 1);
    pioneer.thirst = Math.min(100, pioneer.thirst + 1);
  }
  if (pioneer.calm > 0) pioneer.calm--;
  if (atWagons(draft, pioneer)) help(draft, pioneer);

  if (pioneer.sick > 0) {
    if (resting && !hasSymptoms(pioneer)) pioneer.sick--;
    else if (!resting && even && pioneer.sick < 100) pioneer.sick++;
    if (pioneer.sick >= PIONEER.gravelyIll) {
      hurtPioneer(pioneer, 1, pioneer.ailment === 'venom' ? 'snakebite' : pioneer.ailment);
    }
    heave(draft, id, pioneer);
    if (pioneer.ailment !== 'venom' && pioneer.sick >= 30) infect(draft, id, pioneer);
  }
  if (pioneer.hunger === 100) hurtPioneer(pioneer, 1, 'hunger');
  if (pioneer.thirst === 100) hurtPioneer(pioneer, 2, 'thirst');
  if (!resting && even && isFreezing(draft, pioneer)) hurtPioneer(pioneer, 2, 'cold');

  const content = pioneer.hunger < 60 && pioneer.thirst < 60 && pioneer.sick === 0;
  if (content && (even || resting)) pioneer.health = Math.min(100, pioneer.health + 1);
  despair(draft, id, pioneer);
}

function help({ journey }: Draft, pioneer: Pioneer): void {
  const { pounds, gallons, satisfies } = PIONEER.meal;
  if (pioneer.hunger >= PIONEER.peckish && journey.food >= pounds) {
    journey.food -= pounds;
    pioneer.hunger -= satisfies;
  }
  if (pioneer.thirst >= PIONEER.peckish && journey.water >= gallons) {
    journey.water -= gallons;
    pioneer.thirst -= satisfies;
  }
}

export function isFreezing(draft: Draft, { x }: Place): boolean {
  const { from, to, t } = regionMix(x);
  return draft.isNight && (t < 0.5 ? from : to).name === 'mountains';
}

export function sicken(pioneer: Pioneer, ailment: Pioneer['ailment'], amount: number): void {
  if (pioneer.action === 'dead') return;
  if (pioneer.sick === 0) pioneer.ailment = ailment;
  pioneer.sick = Math.min(100, pioneer.sick + amount);
}

function infect(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  for (const [other, neighbour] of draft.living()) {
    if (other === id || neighbour.sick > 0 || distance(pioneer, neighbour) > 2.2) continue;
    if (draft.random(other, id) < 0.006) sicken(neighbour, pioneer.ailment, 12);
  }
}

/** Now and then an illness demands attention, unless there is something more urgent. */
function heave(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  if (pioneer.action !== 'free' || pioneer.feral) return;
  if (waterDepth(draft.land, pioneer.x, pioneer.z) > 0.3) return;
  const { vomit, cough, squat } = ILLNESS;
  const roll = draft.random(id, 3);
  if (pioneer.sick >= vomit.from && roll < vomit.chance) return begin(pioneer, 'vomit');
  const urgent = draft.random(id, 4) < squat.chance[pioneer.ailment];
  if (pioneer.sick >= squat.from && urgent) return begin(pioneer, 'squat');
  if (pioneer.sick < cough.from || pioneer.ailment === 'venom') return;
  if (roll > 1 - cough.chance) begin(pioneer, 'cough');
}

function vomit(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  const { ticks } = ILLNESS.vomit;
  const { reach, chance } = ILLNESS.disgust;
  if (pioneer.actionTicks === Math.round(ticks / 2)) {
    for (const [other, witness] of draft.living()) {
      if (other === id || witness.action !== 'free' || witness.feral) continue;
      if (distance(witness, pioneer) > reach || draft.random(other, id + 50) > chance) continue;
      begin(witness, 'vomit');
    }
  }
  if (pioneer.actionTicks >= ticks) feelBetter(pioneer);
}

/** Is in the middle of something unpleasant. */
export const hasSymptoms = ({ action }: Pioneer): boolean =>
  action === 'vomit' || action === 'squat' || action === 'cough';

function squat(pioneer: Pioneer): void {
  if (pioneer.actionTicks >= ILLNESS.squat.ticks) feelBetter(pioneer);
}

function feelBetter(pioneer: Pioneer): void {
  // Only rest and medicine cure: until then it shows, or people would seem well and yet go on.
  const least = Math.min(pioneer.sick, ILLNESS.shows);
  pioneer.sick = Math.max(least, pioneer.sick - ILLNESS.relief);
  pioneer.thirst = Math.min(100, pioneer.thirst + ILLNESS.dries);
  begin(pioneer, 'free');
}

function cough(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  const { reach, chance } = ILLNESS.spray;
  if (pioneer.actionTicks < ILLNESS.cough.ticks) return;
  begin(pioneer, 'free');
  if (pioneer.sick === 0) return;
  for (const [other, neighbour] of draft.living()) {
    if (other === id || neighbour.sick > 0 || distance(neighbour, pioneer) > reach) continue;
    const inFront = Math.abs(turn(pioneer.yaw, yawTo(pioneer, neighbour))) < 0.8;
    if (inFront && draft.random(other, id + 50) < chance) sicken(neighbour, pioneer.ailment, 12);
  }
}

// ---- Water ----

/** Fills up at a water hole or river: from a camp, or on their own when they are parched. */
function goDrink(draft: Draft, pioneer: Pioneer): boolean {
  const { journey } = draft;
  const parched = journey.water === 0 && pioneer.thirst >= 50;
  const short = draft.camping && journey.water < STORES.water.most - 5;
  const fetching = short && isHelper(draft, pioneer);
  if (!parched && !fetching) return false;
  const knownBad = (pond: number) =>
    hasTasted(journey, pond) && draft.land.ponds[pond]?.bad === true;
  const from = parched ? pioneer : journey.fire;
  const water = nearestWater(draft.land, from.x, from.z, 45, knownBad);
  if (!water) return false;
  // From a camp they all come the same way, so each gets a place of their own.
  const spread = parched ? 0 : ((pioneer.slot % 9) - 4) * 0.8;
  const goal = water.pond < 0 ? { x: water.x, z: water.z + spread } : around(draft, water, spread);
  const speed = parched ? PIONEER.walk * 1.1 : paceOf(pioneer);
  if (walkTo(draft, pioneer, goal, speed, 0.7)) {
    pioneer.target = water.pond + 1;
    begin(pioneer, 'drink');
  }
  return true;
}

/** Every second one of those who are left and well enough. */
function isHelper(draft: Draft, { slot, sick }: Pioneer): boolean {
  if (sick >= 40) return false;
  const fit = draft.living().filter(([, one]) => one.sick < 40 && one.slot < slot);
  return fit.length % 2 === 0;
}

function around(draft: Draft, water: Place & { pond: number }, spread: number): Place {
  const pond = draft.land.ponds[water.pond];
  if (!pond) return water;
  const angle = yawTo(pond, water) + spread / pond.radius;
  const away = pond.radius + 0.3;
  return { x: pond.x + Math.sin(angle) * away, z: pond.z + Math.cos(angle) * away };
}

function drink(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  if (pioneer.actionTicks < DRINK_TICKS) return;
  const pond = draft.land.ponds[pioneer.target - 1];
  pioneer.target = 0;
  pioneer.thirst = 0;
  begin(pioneer, 'free');
  if (pond?.bad) {
    if (draft.random(id, 1) < 0.75) sicken(pioneer, 'dysentery', 35);
  } else {
    draft.journey.water = Math.min(STORES.water.most, draft.journey.water + 5);
  }
}

/** Swept away by the river, until it gets shallow or somebody helps. */
function drift(draft: Draft, pioneer: Pioneer, depth: number): void {
  if (depth < 0.7) return begin(pioneer, 'free');
  const river = riverAt(draft.land, pioneer.x, pioneer.z);
  const middle = river ? riverX(river, pioneer.z) : pioneer.x;
  pioneer.z += 2.4 / TICK_RATE;
  pioneer.x += ((middle - pioneer.x) * 0.4) / TICK_RATE;
  pioneer.yaw += 0.03;
  if (pioneer.actionTicks % TICK_RATE === 0) hurtPioneer(pioneer, PIONEER.sweptDamage, 'river');
  if (pioneer.z > HALF_WIDTH) hurtPioneer(pioneer, 100, 'river');
}

function beTowed(draft: Draft, pioneer: Pioneer, depth: number): void {
  const helper = draft.players.get(pioneer.target);
  if (!helper || helper.down > 0 || distance(helper, pioneer) > 8) {
    pioneer.target = 0;
    return begin(pioneer, depth > PIONEER.sweptDepth ? 'swept' : 'free');
  }
  walkTo(draft, pioneer, helper, 9, 1);
  if (depth === 0) {
    pioneer.target = 0;
    begin(pioneer, 'free');
  }
}

// ---- Danger, camp ----

/** Runs from whatever is about to kill it, towards the players. */
function flee(draft: Draft, id: EntityId, pioneer: Pioneer): boolean {
  // From all of them at once, or the way out would change whenever another one is the closest.
  let [x, z] = [0, 0];
  const fear = (all: Iterable<[EntityId, Place]>, reach: number, beyond = reach) => {
    for (const [, danger] of all) {
      const far = distance(danger, pioneer);
      // Those who are on the run already only stop when there is some way between them.
      const fleeing = Math.abs(turn(pioneer.yaw, yawTo(danger, pioneer))) < 1;
      if (far > (fleeing ? beyond : reach)) continue;
      const weight = 1 / Math.max(0.5, far) ** 3;
      x += (pioneer.x - danger.x) * weight;
      z += (pioneer.z - danger.z) * weight;
    }
  };
  const hunting = [...draft.animals].filter(([, { mood, species }]) => {
    return mood === 'hunt' || (mood === 'flee' && species === 'bison');
  });
  fear(hunting, 9, 12);
  fear(
    [...draft.bandits].filter(([, { action }]) => action !== 'dead'),
    12,
    16,
  );
  // Not from a neighbour, whom nobody suspects for long.
  fear(
    draft.living().filter(([who, other]) => other.feral && who !== id),
    7,
  );
  if (x === 0 && z === 0) return false;
  const away = Math.atan2(x, z);
  const savior = nearest(pioneer, draft.players, 50, ({ down }) => down === 0)?.[1];
  const towards = savior ? turn(away, yawTo(pioneer, savior)) : 0;
  // Never straight into the arms of the danger.
  const swerve = Math.max(-1, Math.min(1, towards));
  const yaw = away + swerve;
  const ahead = { x: pioneer.x + Math.sin(yaw) * 2.5, z: pioneer.z + Math.cos(yaw) * 2.5 };
  if (waterDepth(draft.land, ahead.x, ahead.z) > 0.8) return false;
  advanceAlong(
    pioneer,
    wayAlong(draft, pioneer, yaw),
    PIONEER.run * (pioneer.sick >= 40 ? 0.7 : 1),
  );
  return true;
}

function sitByFire(draft: Draft, pioneer: Pioneer): void {
  const { journey } = draft;
  const inner = pioneer.slot % 3 !== 0;
  const angle = (pioneer.slot / 24) * 2 * Math.PI;
  const away = inner ? 2.9 : 4.4;
  const goal = {
    x: journey.fire.x + Math.sin(angle) * away,
    z: journey.fire.z + Math.cos(angle) * away,
  };
  if (!walkTo(draft, pioneer, goal, paceOf(pioneer), 0.4)) return;
  pioneer.yaw += turn(pioneer.yaw, yawTo(pioneer, journey.fire)) * 0.15;
}

// ---- Hunger ----

/** Once there is nothing left to eat, some start to see their neighbours differently. */
function despair(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  if (pioneer.action !== 'free') return;
  const fed = draft.journey.food >= 20 && atWagons(draft, pioneer);
  if (pioneer.feral) {
    if (fed || pioneer.hunger < 40) pioneer.feral = false;
    return;
  }
  const limit = pioneer.tasted ? PIONEER.tasted : PIONEER.desperate;
  if (fed || pioneer.hunger < limit || pioneer.calm > 0) return;
  const others = draft.living();
  const feral = others.filter(([, other]) => other.feral).length;
  if (feral > others.length / 6 || others.length < 2) return;
  if (draft.random(id, 2) < 0.05 + (pioneer.hunger - limit) * 0.004) pioneer.feral = true;
}

const isFresh = ({ action, eaten, cause, actionTicks }: Pioneer) =>
  action === 'dead' && !eaten && cause !== 'river' && actionTicks < PIONEER.freshTicks;

/** Prefers those who are dead already; otherwise the closest and weakest of the living. */
function hunt(draft: Draft, id: EntityId, pioneer: Pioneer): void {
  let prey = draft.pioneers.get(pioneer.target);
  if (!prey || (prey.action === 'dead' && !isFresh(prey)) || draft.everySecond(id)) {
    const others = [...draft.pioneers].filter(([other]) => other !== id);
    const body = nearest(pioneer, others, 40, isFresh);
    const [victim] = others
      .filter(([, { action, feral }]) => action !== 'dead' && action !== 'swept' && !feral)
      .map(([other, one]) => ({ other, one, cost: distance(one, pioneer) + one.health * 0.12 }))
      .sort((a, b) => a.cost - b.cost || a.other - b.other);
    pioneer.target = body?.[0] ?? victim?.other ?? 0;
    prey = body?.[1] ?? victim?.one;
  }
  if (!prey) return;
  // A wagon may stand over a body.
  const close = prey.action === 'dead' ? 1.35 : KNIFE.reach * 0.8;
  if (walkTo(draft, pioneer, prey, PIONEER.run * 1.08, close)) {
    begin(pioneer, prey.action === 'dead' ? 'eat' : 'stab');
  }
}

function stab(draft: Draft, pioneer: Pioneer): void {
  const prey = draft.pioneers.get(pioneer.target);
  if (prey && pioneer.actionTicks <= KNIFE.strikeAt && distance(prey, pioneer) > 0.8) {
    // Lunges after them, or whoever runs would always be gone by the time the knife comes down.
    advanceAlong(pioneer, yawTo(pioneer, prey), KNIFE.lunge);
  } else if (prey) pioneer.yaw += turn(pioneer.yaw, yawTo(pioneer, prey)) * 0.3;
  if (pioneer.actionTicks === KNIFE.strikeAt && prey && distance(prey, pioneer) < KNIFE.reach) {
    hurtPioneer(prey, KNIFE.damage, 'neighbour');
  }
  if (pioneer.actionTicks >= KNIFE.ticks) begin(pioneer, 'free');
}

function eat(draft: Draft, pioneer: Pioneer): void {
  const body = draft.pioneers.get(pioneer.target);
  if (!body || body.eaten) {
    pioneer.target = 0;
    return begin(pioneer, 'free');
  }
  if (pioneer.actionTicks < EAT_TICKS) return;
  body.eaten = true;
  Object.assign(pioneer, { hunger: 0, feral: false, tasted: true, target: 0 });
  begin(pioneer, 'free');
}

/** Nobody stands inside of somebody else. */
export function keepApart(draft: Draft): void {
  const people = draft.living().map(([, pioneer]) => pioneer);
  people.forEach((one, i) => {
    for (let j = i + 1; j < people.length; j++) {
      const other = people[j];
      if (!other || Math.abs(other.x - one.x) > 0.7 || Math.abs(other.z - one.z) > 0.7) continue;
      const dx = other.x - one.x || 0.01;
      const dz = other.z - one.z;
      const away = Math.hypot(dx, dz);
      const push = Math.max(0, 0.7 - away) * 0.15;
      one.x -= (dx / away) * push;
      one.z -= (dz / away) * push;
      other.x += (dx / away) * push;
      other.z += (dz / away) * push;
    }
  });
}
