import { advanceAlong, type Draft, distance, turn, yawTo } from './draft.ts';
import type { Pioneer, Place, Wagon } from './entities.ts';
import { FORTS, fortAt, riverAt, riverX, roughness, waterDepth } from './land.ts';
import { clearOfForts, keepWagonOut, radiusOf, wayPastForts, wayTo } from './solid.ts';
import { STORES, TICK_RATE, TRAIN } from './tuning.ts';

const CAMP_ROOM = 6;

/** Drives the wagons from flag to flag, or lets them stand. */
export function moveTrain(draft: Draft): void {
  const { journey, lead } = draft;
  const wagons = [...draft.wagons.values()];
  if (!lead) return;
  while (journey.flags[0] && distance(lead, journey.flags[0]) < TRAIN.arrive) {
    journey.flags = journey.flags.slice(1);
  }
  const [flag] = journey.flags;
  // Nobody waits in the water for those who have broken down.
  const wading = waterDepth(draft.land, lead.x, lead.z) > 0;
  const moving = flag !== undefined && !lead.broken && (wading || !wagons.some((w) => w.broken));
  if (moving) {
    journey.halted = 0;
    drive(draft, lead, flag, TRAIN.speed);
  } else if (++journey.halted === TRAIN.campTicks) {
    pitchCamp(draft, lead);
  }
  journey.halted = Math.min(1023, journey.halted);

  wagons.forEach((wagon, i) => {
    const ahead = wagons[i - 1];
    if (!ahead || wagon.broken) return;
    // The last ones close up, also when the first one has stopped.
    const gap = distance(wagon, ahead) - TRAIN.gap;
    if (gap > 0) drive(draft, wagon, ahead, Math.min(TRAIN.catchUp, gap * 2));
  });
  for (const [id, wagon] of draft.wagons) if (draft.everySecond(id)) wear(draft, wagon, moving);
  visitForts(draft, lead);
}

function drive(draft: Draft, wagon: Wagon, goal: Place, speed: number): void {
  const off = turn(wagon.yaw, yawTo(wagon, wayPastForts(wagon, goal, TRAIN.berth)));
  const most = TRAIN.turn / TICK_RATE;
  wagon.yaw += Math.max(-most, Math.min(most, off));
  const wading = waterDepth(draft.land, wagon.x, wagon.z) > 0.2 ? 0.75 : 1;
  const stony = 1 - 0.45 * roughness(wagon.x, wagon.z);
  // Slow in tight turns, or it would circle around the flag forever.
  const pace = (speed * wading * stony * Math.max(0.2, Math.cos(off))) / TICK_RATE;
  wagon.x += Math.sin(wagon.yaw) * pace;
  wagon.z += Math.cos(wagon.yaw) * pace;
  keepWagonOut(wagon);
}

/** What bad ground and deep water do to a wagon in a second. */
function wear(draft: Draft, wagon: Wagon, moving: boolean): void {
  const depth = waterDepth(draft.land, wagon.x, wagon.z);
  const flooded = depth > TRAIN.fordDepth;
  if (flooded) {
    // Supplies float away, whether it moves or not.
    draft.journey.food = Math.floor(draft.journey.food * 0.965);
    wagon.health = Math.max(0, wagon.health - TRAIN.floodDamage);
  } else if (moving) {
    const damage = Math.round(roughness(wagon.x, wagon.z) * TRAIN.roughDamage);
    wagon.health = Math.max(0, wagon.health - damage);
  }
  // A wagon does not break down in a river, where it would keep the others in the water.
  if (wagon.health === 0 && depth === 0) wagon.broken = true;
}

function pitchCamp(draft: Draft, { x, z, yaw }: Wagon): void {
  const spot = (side: number) => ({
    x: x + Math.sin(yaw + side) * 8,
    z: z + Math.cos(yaw + side) * 8,
  });
  // Everybody sits around the fire, so there has to be room for them on dry land.
  const riverNear = (place: Place) => riverAt(draft.land, place.x, place.z, CAMP_ROOM);
  const [left, right] = [spot(Math.PI / 2), spot(-Math.PI / 2)];
  const river = riverNear(left);
  if (!river || !riverNear(right)) {
    const walled = distance(left, clearOfForts(left, CAMP_ROOM)) > 0;
    draft.journey.fire = river || (walled && !riverNear(right)) ? right : left;
    return;
  }
  // Stuck in the ford: back to the closer bank, the way that is shallow.
  const middle = riverX(river, river.ford);
  const bank = (river.half + CAMP_ROOM + 2) * (x < middle ? -1 : 1);
  draft.journey.fire = { x: middle + bank, z: river.ford };
}

function visitForts({ journey }: Draft, lead: Wagon): void {
  FORTS.forEach(({ x }, i) => {
    if ((journey.visited >> i) & 1 || distance(lead, fortAt(x)) > 34) return;
    journey.visited |= 1 << i;
    journey.medicine = Math.min(STORES.medicine.most, journey.medicine + 4);
    journey.food = Math.min(STORES.food.most, journey.food + 80);
    journey.water = STORES.water.most;
  });
}

/** Everybody has a place next to a wagon; at a ford they keep close to it. */
export function walkWith(
  draft: Draft,
  person: Pioneer,
  wagon: Wagon,
  slot: number,
  narrow: boolean,
  speed: number,
): void {
  const side = slot % 2 === 0 ? 1 : -1;
  const row = Math.floor(slot / 6);
  const out = side * (narrow ? 1.9 + row * 0.35 : 2.4 + row * 1.1);
  const back = 3 - row * 1.5 - (slot % 3) * 0.7;
  const { sin, cos } = Math;
  const goal = {
    x: wagon.x + sin(wagon.yaw) * back + cos(wagon.yaw) * out,
    z: wagon.z + cos(wagon.yaw) * back - sin(wagon.yaw) * out,
  };
  const left = distance(person, goal);
  if (left < 0.3) {
    person.yaw += turn(person.yaw, wagon.yaw) * 0.1;
    return;
  }
  // The further behind, the faster: so everybody ends up as fast as the wagon, and does not stop and go.
  const next = wayTo(draft.wagons.values(), person, goal, radiusOf(person));
  advanceAlong(person, yawTo(person, next), Math.min(speed, 0.5 + (left - 0.3) * 2));
}
