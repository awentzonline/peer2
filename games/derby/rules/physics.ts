import type { Vec3 } from '@peer/net';
import { groundHeight, groundNormal } from './arena.ts';
import { add, type Body, cross, dot, HULL, normalize, vec } from './body.ts';
import { enginePower, isOut, WHEELS, type WheelName, wheelState } from './damage.ts';
import type { Car } from './entities.ts';
import { ARENA, BODY, CRASH, ENGINE, GRAVITY, GRIP, STEERING, WHEEL } from './tuning.ts';

const UP = vec(0, 1, 0);

/** Where a wheel hangs, and how far its spring reaches with the wheel in this state. */
export function wheelMount(wheel: WheelName): Vec3 {
  const left = wheel.endsWith('Left');
  const front = wheel.startsWith('front');
  return vec(left ? WHEEL.x : -WHEEL.x, WHEEL.mount, front ? WHEEL.z : -WHEEL.z);
}
export const RADIUS = { good: WHEEL.radius, flat: WHEEL.flatRadius, gone: WHEEL.hubRadius };

/** Angle of the front wheels, positive to the left. Smaller at high speed. */
export function steeringAngle(car: Car): number {
  const speed = Math.min(1, Math.hypot(car.vx, car.vz) / ENGINE.topSpeed);
  const most = STEERING.angle + (STEERING.angleAtSpeed - STEERING.angle) * speed;
  return -car.controls.steer * most + car.bend * STEERING.bend;
}

/** Gravity, engine, brakes, springs and tyres. */
export function drive(body: Body, tick: number, dt: number): void {
  const { car } = body;
  body.velocity = add(body.velocity, UP, -GRAVITY * dt);
  const up = body.direction(UP);
  const forward = body.direction(vec(0, 0, 1));
  const { throttle, handbrake } = car.controls;
  const speed = dot(body.velocity, forward);
  const power = isOut(car) ? 0 : enginePower(car, tick) * ENGINE.power;
  const angle = steeringAngle(car);

  for (const wheel of WHEELS) {
    const state = wheelState(car, wheel);
    const mount = body.direction(wheelMount(wheel));
    const top = add(body.position, mount);
    const center = add(top, up, -WHEEL.spring);
    const normal = groundNormal(center.x, center.z);
    const upright = dot(up, normal);
    if (upright < 0.3) continue; // on its side or roof
    const depth = (groundHeight(center.x, center.z) - center.y) * normal.y + RADIUS[state];
    if (depth <= 0) continue;

    const arm = add(add(mount, up, -WHEEL.spring), normal, -RADIUS[state]);
    const velocity = body.velocityAt(arm);
    const compression = Math.min(WHEEL.spring, depth / upright);
    const load = WHEEL.stiffness * compression - WHEEL.damping * dot(velocity, normal);
    if (load <= 0) continue;
    body.push(scale(normal, load * dt), arm);

    // Tyre forces act a bit above the ground, which keeps cars from tipping over in every bend.
    const gripArm = add(arm, up, 0.3);
    const front = wheel.startsWith('front');
    const turn = front ? angle : 0;
    const side = body.direction(vec(Math.cos(turn), 0, -Math.sin(turn)));
    const rolling = normalize(cross(side, normal));
    const sideways = cross(normal, rolling);
    const along = dot(velocity, rolling);
    const slip = dot(velocity, sideways);

    let pull = 0;
    let grip = state === 'gone' ? GRIP.hub : state === 'flat' ? GRIP.flat : GRIP.tyre;
    if (state === 'gone') {
      pull = -along * WHEEL.cornering; // a hub does not roll, it ploughs
    } else {
      const braking = throttle * speed < 0 && Math.abs(speed) > 1.5;
      const limit = throttle > 0 ? ENGINE.topSpeed : ENGINE.reverseSpeed;
      if (braking) pull = (throttle * ENGINE.braking) / 4;
      else pull = (throttle * power * Math.max(0, 1 - Math.abs(speed) / limit)) / 4;
      pull -= along * (state === 'flat' ? ENGINE.drag * 2.5 : ENGINE.drag) * 0.25;
      if (throttle === 0 || power === 0) pull -= Math.max(-1, Math.min(1, along)) * 0.6;
      if (handbrake && !front) {
        pull = -Math.max(-1, Math.min(1, along)) * 4;
        grip = Math.min(grip, GRIP.handbrake);
      }
    }
    const hold = -slip * WHEEL.cornering;
    const wanted = Math.hypot(pull, hold);
    const share = Math.min(1, (grip * load) / Math.max(wanted, 1e-6)) * dt;
    body.push(add(scale(rolling, pull * share), sideways, hold * share), gripArm);
  }
  body.spin = scale(body.spin, 1 - 0.35 * dt);
}

const scale = (a: Vec3, by: number): Vec3 => vec(a.x * by, a.y * by, a.z * by);

/** Keeps the car above the ground and inside the wall. Returns how hard it hit the wall, and where. */
export function collideWithArena(body: Body): { speed: number; at: Vec3 } | undefined {
  let worst: { speed: number; at: Vec3 } | undefined;
  for (const local of HULL) {
    const arm = body.direction(local);
    const point = add(body.position, arm);
    const depth = groundHeight(point.x, point.z) - point.y;
    if (depth > 0) {
      const normal = groundNormal(point.x, point.z);
      bounce(body, arm, normal, 0.1, GRIP.body);
      body.position = add(body.position, normal, depth * normal.y * 0.3);
    }
    const outside = Math.hypot(point.x, point.z) - ARENA.radius;
    if (outside > 0) {
      const normal = normalize(vec(-point.x, 0, -point.z));
      const speed = bounce(body, arm, normal, 0.35, 0.2);
      body.position = add(body.position, normal, outside * 0.5);
      if (speed > (worst?.speed ?? 0)) worst = { speed, at: local };
    }
  }
  return worst;
}

/** Stops a point from moving into something solid. Returns how fast it did. */
function bounce(body: Body, arm: Vec3, normal: Vec3, bounciness: number, friction: number): number {
  const velocity = body.velocityAt(arm);
  const closing = -dot(velocity, normal);
  if (closing <= 0) return 0;
  const strength = (closing * (1 + (closing > 1 ? bounciness : 0))) / body.response(arm, normal);
  body.push(scale(normal, strength), arm);
  const sliding = add(velocity, normal, closing);
  const pace = Math.hypot(sliding.x, sliding.y, sliding.z);
  if (pace > 0.01) {
    const along = scale(sliding, -1 / pace);
    const stop = pace / body.response(arm, along);
    body.push(scale(along, Math.min(stop, friction * strength)), arm);
  }
  return closing;
}

export interface Crash {
  /** Speed at which the two came together. */
  speed: number;
  /** Middle of where it hit each of them, seen from that car. */
  atA: Vec3;
  atB: Vec3;
  /** How much of the speed was whose, from 0 to 1. */
  blameA: number;
}

/** Pushes two cars apart. */
export function collideCars(a: Body, b: Body): Crash | undefined {
  const between = add(b.position, a.position, -1);
  const reach = 2 * Math.hypot(BODY.halfLength, BODY.halfWidth) + 0.3;
  if (Math.hypot(between.x, between.y, between.z) > reach) return undefined;

  let crash: Crash | undefined;
  let weight = 0;
  let sumA = vec(0, 0, 0);
  let sumB = vec(0, 0, 0);
  for (const [own, other, flip] of [
    [a, b, false],
    [b, a, true],
  ] as const) {
    for (const local of HULL) {
      const point = add(own.position, own.direction(local));
      const inside = other.toLocal(point);
      const exit = wayOut(inside);
      if (!exit) continue;
      const normal = other.direction(exit.normal); // from `other` towards `own`
      const ownArm = add(point, own.position, -1);
      const otherArm = add(point, other.position, -1);
      const relative = add(own.velocityAt(ownArm), other.velocityAt(otherArm), -1);
      const closing = -dot(relative, normal);
      const apart = Math.min(0.08, exit.depth * 0.25);
      own.position = add(own.position, normal, apart);
      other.position = add(other.position, normal, -apart);
      if (closing <= 0) continue;

      const ownSpeed = Math.max(0, -dot(own.velocity, normal));
      const otherSpeed = Math.max(0, dot(other.velocity, normal));
      weight += closing;
      sumA = add(sumA, flip ? inside : local, closing);
      sumB = add(sumB, flip ? local : inside, closing);
      if (closing > (crash?.speed ?? 0)) {
        const ownBlame = ownSpeed + otherSpeed > 0.1 ? ownSpeed / (ownSpeed + otherSpeed) : 0.5;
        crash = {
          speed: closing,
          atA: local,
          atB: inside,
          blameA: flip ? 1 - ownBlame : ownBlame,
        };
      }
      const give = own.response(ownArm, normal) + other.response(otherArm, normal);
      const strength = (closing * (1 + CRASH.bounce)) / give;
      const sliding = add(relative, normal, closing);
      const pace = Math.hypot(sliding.x, sliding.y, sliding.z);
      const rub = Math.min(pace / give, strength * CRASH.friction) / Math.max(pace, 0.01);
      const impulse = add(scale(normal, strength), sliding, -rub);
      own.push(impulse, ownArm);
      other.push(scale(impulse, -1), otherArm);
    }
  }
  if (!crash) return undefined;
  return { ...crash, atA: scale(sumA, 1 / weight), atB: scale(sumB, 1 / weight) };
}

/** The shortest way out of a car for a point inside it. */
function wayOut({ x, y, z }: Vec3): { normal: Vec3; depth: number } | undefined {
  const cabin = z > -1.6 && z < 0.9 && Math.abs(x) < BODY.halfWidth * 0.8;
  const top = cabin ? BODY.roof : BODY.waist;
  if (y < BODY.bottom || y > top) return undefined;
  const side = BODY.halfWidth - Math.abs(x);
  const end = BODY.halfLength - Math.abs(z);
  if (side < 0 || end < 0) return undefined;
  const above = top - y;
  if (above < side && above < end && above < 0.25) return { normal: UP, depth: above };
  return side < end
    ? { normal: vec(Math.sign(x) || 1, 0, 0), depth: side }
    : { normal: vec(0, 0, Math.sign(z) || 1), depth: end };
}
