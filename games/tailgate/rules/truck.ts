import type { EntityId } from '@peer/net';
import { clamp, type Draft, towards } from './draft.ts';
import type { Input, Truck, Zone } from './entities.ts';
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
  ROAD,
  STEERING,
  TICK_RATE,
  TRUCK,
  WHEEL,
} from './tuning.ts';

const SUBSTEPS = 4;

/** Where a player begins: how far that lane is from the first one, square to the road. */
export const laneOf = ({ slot }: { slot: number }): number => -slot * LEVEL.laneWidth;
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

/** An engine that has been hit a lot has less to give, and people are heavy. */
const powerOf = ({ health, dents }: Truck, load: number): number =>
  (0.65 + 0.35 * Math.min(1, health / 45) * (1 - dents.front / 250)) * (1 - 0.025 * load);

/**
 * Springs, tyres and gravity. `load` is how many are on it. Returns how hard it hit whatever is beside
 * the road.
 */
export function drive(truck: Truck, input: Pick<Input, 'drive' | 'steer'>, load: number): number {
  const dt = 1 / TICK_RATE / SUBSTEPS;
  truck.drive = isDriving(truck) ? input.drive : 0;
  const free = chaseAt(truck.x);
  const offset = offsetOf(truck.x, truck.z);
  // Where the player steers, it goes on from wherever that led.
  const lane = free > 0 ? offset : truck.lane + (input.steer * STEERING.aside) / TICK_RATE;
  const { reach } = STEERING;
  truck.lane = clamp(
    clamp(lane, offset - reach, offset + reach),
    ROAD.left + 1.3,
    ROAD.right - 1.3,
  );
  const wheel = isDriving(truck) ? input.steer * free + keepLane(truck) * (1 - free) : 0;
  truck.steer = towards(truck.steer, wheel, STEERING.hands / TICK_RATE);
  for (let i = 0; i < SUBSTEPS; i++) roll(truck, dt, load);
  const [low, high] = [LEVEL.min + 3, LEVEL.max - 3];
  if (truck.x < low || truck.x > high) {
    truck.x = clamp(truck.x, low, high);
    truck.vx *= -0.3;
  }
  return stayBeside(truck);
}

/** What somebody would do who wants to get to another place on the road. */
function keepLane(truck: Truck): number {
  const away = offsetOf(truck.x, truck.z) - truck.lane;
  const back = speedOf(truck) < 0 ? -1 : 1;
  const wanted = roadYaw(truck.x) - back * clamp(away / 7, -0.6, 0.6);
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

function roll(truck: Truck, dt: number, load: number): void {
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
    const pull = traction(truck, along, dt, load) / 2;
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

/** How far below the road it is, after going over the edge. */
export const depthOf = (truck: Truck): number =>
  isOver(truck) ? groundHeight(truck.x) - truck.y : 0;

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
function traction(truck: Truck, speed: number, dt: number, load: number): number {
  const { drive } = truck;
  const stopping = -speed / dt;
  if (drive === 0) return clamp(stopping, -ENGINE.coast, ENGINE.coast);
  if (Math.sign(drive) !== Math.sign(speed) && Math.abs(speed) > 0.5) {
    return Math.sign(drive) * ENGINE.brakes * Math.abs(drive);
  }
  const top = drive > 0 ? ENGINE.topSpeed : ENGINE.topReverse;
  const force = drive > 0 ? ENGINE.ahead : ENGINE.back;
  return drive * force * powerOf(truck, load) * Math.max(0, 1 - (Math.abs(speed) / top) ** 3);
}

const zoneAt = (ahead: number): Zone =>
  ahead > TRUCK.cab.front ? 'front' : ahead < TRUCK.cab.rear ? 'rear' : 'middle';

/** Something hits the truck, `ahead` of its middle. What becomes of a wreck is up to `leaveWreck`. */
export function hurtTruck(draft: Draft, id: EntityId, ahead: number, damage: number): void {
  const truck = draft.entities.get(id);
  if (truck?.kind !== 'truck' || !isDriving(truck) || truck.immune > 0) return;
  const zone = zoneAt(ahead);
  truck.health = Math.max(0, truck.health - Math.round(damage));
  truck.dents[zone] = Math.min(100, truck.dents[zone] + Math.round(damage * 2.4));
  if (truck.health === 0) wreck(draft, id, truck);
}

export function wreck(draft: Draft, id: EntityId, truck: Truck): void {
  truck.health = 0;
  truck.wrecked = 1;
  truck.vy += 7;
  truck.spin += 2 * (draft.random(id, 5) - 0.5);
}

/** Whether something would hit the bodywork there, seen from the side. */
export function isBodywork(truck: Truck, { x, y, z }: Point): boolean {
  const at = toTruck(truck, x, y, z);
  if (Math.abs(at.z) > (isFlat(truck.x) ? 1.35 : 1.15)) return false;
  const top = at.x < TRUCK.cab.front && at.x > TRUCK.cab.rear ? TRUCK.roof : TRUCK.waist;
  return at.x < TRUCK.front && at.x > TRUCK.rear && at.y > TRUCK.bottom - 0.4 && at.y < top;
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

export function createTruck(at: { slot: number; paint: number; x: number }): Truck {
  const { x, paint } = at;
  const lane = laneOf(at);
  return {
    ...{ kind: 'truck', owner: 0, x, lane, paint, y: groundHeight(x) + WHEEL.radius - WHEEL.low },
    ...{ z: atOffset(x, lane), yaw: roadYaw(x), vx: 0, vy: 0, vz: 0 },
    ...{ angle: 0, spin: 0, drive: 0, steer: 0, health: TRUCK.health, wrecked: 0, immune: 0 },
    dents: { front: 0, middle: 0, rear: 0 },
  };
}
