import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Input, Part, Truck, Zone } from './entities.ts';
import { groundHeight, slopeAt } from './land.ts';
import { ENGINE, GRAVITY, LEVEL, PLACES, TICK_RATE, TRUCK, WHEEL } from './tuning.ts';

const SUBSTEPS = 4;

export const laneOf = ({ slot }: Pick<Truck, 'slot'>): number => -slot * LEVEL.laneWidth;
export const isDriving = ({ wrecked }: Truck): boolean => wrecked === 0;

type Pose = Pick<Truck, 'x' | 'y' | 'angle'>;

/** From how the truck sees a place to where that is. */
export function toWorld(
  { x, y, angle }: Pose,
  ahead: number,
  up: number,
): { x: number; y: number } {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return { x: x + ahead * c - up * s, y: y + ahead * s + up * c };
}

export function toTruck(truck: Pose, x: number, y: number): { x: number; y: number } {
  const [c, s] = [Math.cos(truck.angle), Math.sin(truck.angle)];
  const [dx, dy] = [x - truck.x, y - truck.y];
  return { x: dx * c + dy * s, y: dy * c - dx * s };
}

/** How far the spring of an axle is pressed together, in metres; negative in the air. */
export function pressOf(truck: Pose, axle: number): number {
  const { x, y } = toWorld(truck, axle, WHEEL.low);
  return groundHeight(x) + WHEEL.radius - y;
}

/** An engine that has been hit a lot has less to give. */
const powerOf = ({ health, dents }: Truck): number =>
  0.65 + 0.35 * Math.min(1, health / 45) * (1 - dents.front / 250);

/** Springs, tyres and gravity. */
export function drive(truck: Truck, input: Input): void {
  const dt = 1 / TICK_RATE / SUBSTEPS;
  truck.drive = isDriving(truck) ? input.drive : 0;
  for (let i = 0; i < SUBSTEPS; i++) roll(truck, dt);
  const [low, high] = [LEVEL.min + 3, LEVEL.max - 3];
  if (truck.x < low || truck.x > high) {
    truck.x = clamp(truck.x, low, high);
    truck.vx *= -0.3;
  }
}

function roll(truck: Truck, dt: number): void {
  let [ax, ay, turn] = [0, -GRAVITY, 0];
  let wheels = 0;
  for (const axle of [WHEEL.axles.front, WHEEL.axles.rear]) {
    const press = pressOf(truck, axle);
    if (press <= 0) continue;
    wheels++;
    const at = toWorld(truck, axle, WHEEL.low - WHEEL.radius);
    const [rx, ry] = [at.x - truck.x, at.y - truck.y];
    const slope = slopeAt(at.x);
    const long = Math.hypot(1, slope);
    const [tx, ty] = [1 / long, slope / long];
    const [vx, vy] = [truck.vx - truck.spin * ry, truck.vy + truck.spin * rx];
    const sinking = vx * ty - vy * tx;
    const stop = Math.max(0, press - WHEEL.travel) * 900;
    const push = Math.max(0, WHEEL.spring * press + stop + WHEEL.damping * sinking);
    const along = vx * tx + vy * ty;
    const pull = traction(truck, along, dt) / 2;
    const [fx, fy] = [tx * pull - ty * push, ty * pull + tx * push];
    ax += fx;
    ay += fy;
    // The tyres hold the truck at the height of its axles, or it would do nothing but wheelies.
    turn += (rx * fy - ry * fx * 0.35) / TRUCK.inertia;
  }
  if (wheels === 0) {
    // It comes down on its wheels, mostly.
    const wanted = Math.atan(slopeAt(truck.x + truck.vx * 0.35));
    turn += (wanted - truck.angle) * 7 - truck.spin * 2.4;
  }
  truck.vx += ax * dt;
  truck.vy += ay * dt;
  truck.spin = clamp(truck.spin + turn * dt, -6, 6);
  truck.x += truck.vx * dt;
  truck.y += truck.vy * dt;
  truck.angle += truck.spin * dt;
  if (Math.abs(truck.angle) > 1.2) {
    truck.angle = clamp(truck.angle, -1.2, 1.2);
    truck.spin = 0;
  }
  // The frame never goes into the ground, however hard the landing.
  const deepest = Math.max(pressOf(truck, WHEEL.axles.front), pressOf(truck, WHEEL.axles.rear));
  if (deepest > WHEEL.travel + 0.12) {
    truck.y += deepest - WHEEL.travel - 0.12;
    truck.vy = Math.max(truck.vy, slopeAt(truck.x) * truck.vx * 0.8);
  }
}

/** What engine and brakes do to the speed, per second. */
function traction(truck: Truck, speed: number, dt: number): number {
  const { drive } = truck;
  const stopping = -speed / dt;
  if (drive === 0) return clamp(stopping, -ENGINE.coast, ENGINE.coast);
  if (Math.sign(drive) !== Math.sign(speed) && Math.abs(speed) > 0.5) {
    return Math.sign(drive) * ENGINE.brakes * Math.abs(drive);
  }
  const top = drive > 0 ? ENGINE.topSpeed : ENGINE.topReverse;
  const force = drive > 0 ? ENGINE.ahead : ENGINE.back;
  return drive * force * powerOf(truck) * Math.max(0, 1 - (Math.abs(speed) / top) ** 3);
}

const zoneAt = (ahead: number): Zone =>
  ahead > TRUCK.cab.front ? 'front' : ahead < TRUCK.cab.rear ? 'rear' : 'middle';

/** Something hits the truck, `ahead` of its middle. */
export function hurtTruck(draft: Draft, id: EntityId, ahead: number, damage: number): void {
  const truck = draft.entities.get(id);
  if (truck?.kind !== 'truck' || !isDriving(truck) || truck.immune > 0) return;
  const zone = zoneAt(ahead);
  truck.health = Math.max(0, truck.health - Math.round(damage));
  truck.dents[zone] = Math.min(100, truck.dents[zone] + Math.round(damage * 2.4));
  if (truck.health > 0) return;
  truck.wrecked = 1;
  truck.vy += 7;
  truck.spin += 2 * (draft.random(id, 5) - 0.5);
  truck.crew.forEach((_, i) => {
    throwOff(draft, id, truck, i, 'wreck', 'none');
  });
}

/** One of the crew is dead, and leaves the truck. */
export function throwOff(
  draft: Draft,
  id: EntityId,
  truck: Truck,
  index: number,
  cause: 'bolt' | 'venom' | 'wreck',
  part: Part,
): void {
  const member = truck.crew[index];
  const place = PLACES[index];
  if (!member || !place || member.action === 'dead') return;
  const at = toWorld(truck, place.x, TRUCK.bedFloor);
  const chance = (salt: number) => draft.random(id, 50 + index * 8 + salt);
  const force = cause === 'wreck' ? 2.2 : 1;
  draft.add({
    ...{ kind: 'body', look: member.look, cause, part, ticks: 0, eaten: 0 },
    ...{ x: at.x, y: Math.max(at.y, groundHeight(at.x)), z: laneOf(truck) + place.z },
    vx: truck.vx * 0.7 + (chance(0) - 0.5) * 5 * force,
    vy: 3.5 + (2 + chance(1) * 2.5) * force,
    sick: member.action !== 'fine',
  });
  Object.assign(member, { action: 'dead', ticks: 0, health: 0, part });
}

/** Where on the truck something would be, or nothing if it is not there. */
export function partAt(truck: Truck, x: number, y: number): 'truck' | number | undefined {
  const at = toTruck(truck, x, y);
  const waist = at.x < TRUCK.cab.front && at.x > TRUCK.cab.rear ? TRUCK.roof : TRUCK.waist;
  if (at.x < TRUCK.front && at.x > TRUCK.rear && at.y > TRUCK.bottom - 0.4 && at.y < waist) {
    return 'truck';
  }
  if (at.y < waist || at.y > TRUCK.bedFloor + 1.85) return undefined;
  const index = PLACES.findIndex((place) => Math.abs(place.x - at.x) < 0.34);
  return truck.crew[index] && truck.crew[index].action !== 'dead' ? index : undefined;
}

/** Slowly, so that it can be seen, back to somewhere near its old shape. */
export function repair(truck: Truck): void {
  truck.health = Math.min(TRUCK.health, truck.health + TRUCK.repair);
  for (const zone of ['front', 'middle', 'rear'] as const) {
    truck.dents[zone] = Math.round(truck.dents[zone] * 0.45);
  }
}

export const calmDown = (truck: Truck): void => {
  truck.immune = towards(truck.immune, 0, 1);
};
