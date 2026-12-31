import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Input, Part, Truck, Zone } from './entities.ts';
import {
  atOffset,
  boundsAt,
  chaseAt,
  cliffAt,
  groundHeight,
  heightAt,
  isFlat,
  offsetOf,
  roadYaw,
} from './land.ts';
import {
  CLIFF,
  ENGINE,
  FALL,
  GRAVITY,
  LEVEL,
  PLACES,
  ROAD,
  STEERING,
  TICK_RATE,
  TRUCK,
  WHEEL,
} from './tuning.ts';

const SUBSTEPS = 4;

/** How far the lane of a truck is from the first one, square to the road. */
export const laneOf = ({ slot }: Pick<Truck, 'slot'>): number => -slot * LEVEL.laneWidth;
export const isDriving = ({ wrecked }: Truck): boolean => wrecked === 0;
/** How fast it goes ahead, whichever way that is. */
export const speedOf = ({ vx, vz, yaw }: Pick<Truck, 'vx' | 'vz' | 'yaw'>): number =>
  vx * Math.cos(yaw) + vz * Math.sin(yaw);

type Pose = Pick<Truck, 'x' | 'y' | 'z' | 'yaw' | 'angle'>;
interface Point {
  x: number;
  y: number;
  z: number;
}

/** From how the truck sees a place, `side` being to its right, to where that is. */
export function toWorld({ x, y, z, yaw, angle }: Pose, ahead: number, up: number, side = 0): Point {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const level = ahead * c - up * s;
  return {
    x: x + level * cy - side * sy,
    y: y + ahead * s + up * c,
    z: z + level * sy + side * cy,
  };
}

/** The opposite: x is ahead, y up and z to the right. */
export function toTruck(truck: Pose, x: number, y: number, z: number): Point {
  const [c, s] = [Math.cos(truck.angle), Math.sin(truck.angle)];
  const [cy, sy] = [Math.cos(truck.yaw), Math.sin(truck.yaw)];
  const [dx, dy, dz] = [x - truck.x, y - truck.y, z - truck.z];
  const level = dx * cy + dz * sy;
  return { x: level * c + dy * s, y: dy * c - level * s, z: dz * cy - dx * sy };
}

/** Whether it has gone over the edge. Nobody comes back from there. */
export const isOver = ({ x, z }: Pick<Truck, 'x' | 'z'>): boolean =>
  cliffAt(x) >= 0.5 && offsetOf(x, z) > CLIFF.edge + 0.7;

/** The rock face is no road, so whoever has gone over the edge only meets the bottom. */
const groundUnder = (truck: Pose, x: number, z: number): number =>
  isOver(truck) ? groundHeight(x) - CLIFF.drop : heightAt(x, z);

/** How far the spring of an axle is pressed together, in metres; negative in the air. */
export function pressOf(truck: Pose, axle: number): number {
  const { x, y, z } = toWorld(truck, axle, WHEEL.low);
  return groundUnder(truck, x, z) + WHEEL.radius - y;
}

/** How much the ground rises per metre ahead. */
function slopeUnder(truck: Pose, x: number, z: number): number {
  const [dx, dz] = [0.15 * Math.cos(truck.yaw), 0.15 * Math.sin(truck.yaw)];
  return (groundUnder(truck, x + dx, z + dz) - groundUnder(truck, x - dx, z - dz)) / 0.3;
}

/** An engine that has been hit a lot has less to give. */
const powerOf = ({ health, dents }: Truck): number =>
  0.65 + 0.35 * Math.min(1, health / 45) * (1 - dents.front / 250);

/** Springs, tyres and gravity. Returns how hard it hit whatever is beside the road. */
export function drive(truck: Truck, input: Input): number {
  const dt = 1 / TICK_RATE / SUBSTEPS;
  truck.drive = isDriving(truck) ? input.drive : 0;
  const free = chaseAt(truck.x);
  const wheel = isDriving(truck) ? input.steer * free + keepLane(truck) * (1 - free) : 0;
  truck.steer = towards(truck.steer, wheel, STEERING.hands / TICK_RATE);
  for (let i = 0; i < SUBSTEPS; i++) roll(truck, dt);
  const [low, high] = [LEVEL.min + 3, LEVEL.max - 3];
  if (truck.x < low || truck.x > high) {
    truck.x = clamp(truck.x, low, high);
    truck.vx *= -0.3;
  }
  return stayBeside(truck);
}

/** What somebody would do who wants back to their lane. */
function keepLane(truck: Truck): number {
  const away = offsetOf(truck.x, truck.z) - laneOf(truck);
  const back = speedOf(truck) < 0 ? -1 : 1;
  const wanted = roadYaw(truck.x) - back * clamp(away / 9, -0.6, 0.6);
  return clamp((wanted - truck.yaw) * back * 5, -1, 1);
}

/** Fences, rocks and the wall. */
function stayBeside(truck: Truck): number {
  if (isOver(truck)) {
    // The way down is a cliff everywhere.
    const margin = CLIFF.over / 2 + 1;
    truck.x = clamp(truck.x, CLIFF.from + margin, CLIFF.to - margin);
    return 0;
  }
  const { left, right } = boundsAt(truck.x);
  const offset = offsetOf(truck.x, truck.z);
  if (offset >= left && offset <= right) return 0;
  truck.z = atOffset(truck.x, clamp(offset, left, right));
  const road = roadYaw(truck.x);
  const [c, s] = [Math.cos(road), Math.sin(road)];
  const [along, across] = [truck.vx * c + truck.vz * s, truck.vz * c - truck.vx * s];
  const out = offset > right ? 1 : -1;
  if (across * out <= 0) return 0;
  const [kept, back] = [along * 0.985, -across * 0.25];
  truck.vx = kept * c - back * s;
  truck.vz = kept * s + back * c;
  // It scrapes along, and comes off again.
  truck.yaw = towards(truck.yaw, road, 0.05);
  return Math.abs(across);
}

function roll(truck: Truck, dt: number): void {
  const over = isOver(truck);
  const [c, s] = [Math.cos(truck.yaw), Math.sin(truck.yaw)];
  const speed = speedOf(truck);
  const sliding = truck.vz * c - truck.vx * s;
  const offset = offsetOf(truck.x, truck.z);
  const muddy = chaseAt(truck.x) > 0 && (offset > ROAD.right || offset < ROAD.left);
  // Ahead, up, to the right, and the nose.
  let [ahead, ay, side, turn] = [0, -GRAVITY, 0, 0];
  let wheels = 0;
  for (const axle of [WHEEL.axles.front, WHEEL.axles.rear]) {
    const press = pressOf(truck, axle);
    if (press <= 0) continue;
    wheels++;
    const at = toWorld(truck, axle, WHEEL.low - WHEEL.radius);
    const [rx, ry] = [(at.x - truck.x) * c + (at.z - truck.z) * s, at.y - truck.y];
    const slope = slopeUnder(truck, at.x, at.z);
    const long = Math.hypot(1, slope);
    const [tx, ty] = [1 / long, slope / long];
    const [vx, vy] = [speed - truck.spin * ry, truck.vy + truck.spin * rx];
    const sinking = vx * ty - vy * tx;
    const stop = Math.max(0, press - WHEEL.travel) * 900;
    const push = Math.max(0, WHEEL.spring * press + stop + WHEEL.damping * sinking);
    const along = vx * tx + vy * ty;
    const pull = traction(truck, along, dt) / 2;
    const [fx, fy] = [tx * pull - ty * push, ty * pull + tx * push];
    ahead += fx;
    ay += fy;
    // The tyres hold the truck at the height of its axles, or it would do nothing but wheelies.
    turn += (rx * fy - ry * fx * 0.35) / TRUCK.inertia;
  }
  if (wheels === 0) {
    // It comes down on its wheels, mostly.
    const [x, z] = [truck.x + truck.vx * 0.35, truck.z + truck.vz * 0.35];
    const wanted = over ? -0.7 : Math.atan(slopeUnder(truck, x, z));
    turn += (wanted - truck.angle) * 7 - truck.spin * 2.4;
  } else if (!over) {
    const grip = STEERING.grip * (muddy ? STEERING.mud.grip : 1) * (wheels / 2);
    side += clamp(-sliding / dt, -grip, grip);
    if (muddy) ahead -= speed * STEERING.mud.drag;
    const fast = Math.max(0.1, Math.abs(speed));
    const rate = Math.min(STEERING.lock * fast, STEERING.turn / fast) * Math.sign(speed);
    const road = roadYaw(truck.x);
    const yaw = truck.yaw + truck.steer * rate * dt;
    truck.yaw = clamp(yaw, road - STEERING.most, road + STEERING.most);
  }
  if (over && wheels === 0 && truck.vz < 14) truck.vz += FALL.push * dt;
  if (over && wheels > 0) {
    // Nothing rolls at the bottom.
    truck.vx *= 1 - 4 * dt;
    truck.vz *= 1 - 4 * dt;
  }
  truck.vx += (ahead * c - side * s) * dt;
  truck.vz += (ahead * s + side * c) * dt;
  truck.vy += ay * dt;
  truck.spin = clamp(truck.spin + turn * dt, -6, 6);
  truck.x += truck.vx * dt;
  truck.y += truck.vy * dt;
  truck.z += truck.vz * dt;
  truck.angle += truck.spin * dt;
  if (Math.abs(truck.angle) > 1.2) {
    truck.angle = clamp(truck.angle, -1.2, 1.2);
    truck.spin = 0;
  }
  // The frame never goes into the ground, however hard the landing.
  const deepest = Math.max(pressOf(truck, WHEEL.axles.front), pressOf(truck, WHEEL.axles.rear));
  if (deepest > WHEEL.travel + 0.12) {
    truck.y += deepest - WHEEL.travel - 0.12;
    truck.vy = Math.max(truck.vy, slopeUnder(truck, truck.x, truck.z) * speedOf(truck) * 0.8);
  }
}

/** Over the edge: the crew lets go one by one, and the truck does not survive the bottom. */
export function plunge(draft: Draft, id: EntityId, truck: Truck): void {
  if (!isDriving(truck) || !isOver(truck)) return;
  const depth = groundHeight(truck.x) - truck.y;
  FALL.letsGo.forEach((deep, i) => {
    if (depth > deep) throwOff(draft, id, truck, i, 'fall', 'none');
  });
  if (depth > CLIFF.drop - 2.5) wreck(draft, id, truck);
}

const RADIUS = 1.05;
const CIRCLES = [-1.9, 0, 1.9];

/** Trucks that share the road push each other away, softly. */
export function keepApart(trucks: readonly [EntityId, Truck][]): void {
  trucks.forEach(([, a], i) => {
    for (const [, b] of trucks.slice(i + 1)) {
      if (Math.hypot(a.x - b.x, a.z - b.z) > 7 || Math.abs(a.y - b.y) > 1.6) continue;
      let deepest = 0;
      let [nx, nz] = [0, 0];
      for (const mine of CIRCLES) {
        for (const yours of CIRCLES) {
          const [from, to] = [toWorld(a, mine, 0), toWorld(b, yours, 0)];
          const [dx, dz] = [to.x - from.x, to.z - from.z];
          const away = Math.hypot(dx, dz);
          if (away < 1e-6 || 2 * RADIUS - away <= deepest) continue;
          deepest = 2 * RADIUS - away;
          [nx, nz] = [dx / away, dz / away];
        }
      }
      if (deepest === 0) continue;
      const closing = Math.max(0, (a.vx - b.vx) * nx + (a.vz - b.vz) * nz) * 0.6;
      const move = Math.min(0.15, deepest / 2);
      a.x -= nx * move;
      a.z -= nz * move;
      b.x += nx * move;
      b.z += nz * move;
      a.vx -= nx * closing;
      a.vz -= nz * closing;
      b.vx += nx * closing;
      b.vz += nz * closing;
    }
  });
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
  if (truck.health === 0) wreck(draft, id, truck);
}

function wreck(draft: Draft, id: EntityId, truck: Truck): void {
  truck.health = 0;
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
  cause: 'bolt' | 'venom' | 'wreck' | 'fall',
  part: Part,
): void {
  const member = truck.crew[index];
  const place = PLACES[index];
  if (!member || !place || member.action === 'dead') return;
  const at = toWorld(truck, place.x, TRUCK.bedFloor, place.z);
  const chance = (salt: number) => draft.random(id, 50 + index * 8 + salt);
  const force = cause === 'wreck' ? 2.2 : 1;
  draft.add({
    ...{ kind: 'body', look: member.look, cause, part, ticks: 0, eaten: 0 },
    ...{ ...at, y: Math.max(at.y, groundUnder(truck, at.x, at.z)) },
    vx: truck.vx * 0.7 + (chance(0) - 0.5) * 5 * force,
    // Seen from the side, they stay near the road.
    vz: isFlat(truck.x) ? 0 : truck.vz * 0.7 + (chance(2) - 0.5) * 5 * force,
    vy: 3.5 + (2 + chance(1) * 2.5) * force,
    sick: member.action !== 'fine',
  });
  Object.assign(member, { action: 'dead', ticks: 0, health: 0, part });
}

/** Where on the truck something would be, seen from the side, or nothing if it is not there. */
export function partAt(truck: Truck, { x, y, z }: Point): 'truck' | number | undefined {
  const at = toTruck(truck, x, y, z);
  if (Math.abs(at.z) > (isFlat(truck.x) ? 1.7 : 1.15)) return undefined;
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
