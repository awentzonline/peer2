import type { Quat, Vec3 } from '@peer/net';
import type { Car } from './entities.ts';
import { BODY } from './tuning.ts';

export const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3, scale = 1): Vec3 =>
  vec(a.x + b.x * scale, a.y + b.y * scale, a.z + b.z * scale);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const normalize = (a: Vec3): Vec3 => {
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return vec(a.x / length, a.y / length, a.z / length);
};

/** Turns a direction from the car's view into the world's. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const t = cross(q, v);
  const tx = 2 * t.x;
  const ty = 2 * t.y;
  const tz = 2 * t.z;
  return vec(
    v.x + q.w * tx + q.y * tz - q.z * ty,
    v.y + q.w * ty + q.z * tx - q.x * tz,
    v.z + q.w * tz + q.x * ty - q.y * tx,
  );
}
const unrotate = ({ x, y, z, w }: Quat, v: Vec3) => rotate({ x: -x, y: -y, z: -z, w }, v);

/** How easily a car turns around its own axes, for a mass of 1. Rolls less than a real one. */
const TURNABILITY = vec(1 / 1.9, 1 / 1.9, 1 / 0.75);

/** A car while the physics works on it. All cars have a mass of 1, so impulses are speeds. */
export class Body {
  readonly car: Car;
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  spin: Vec3;
  /** Damage taken in this tick. */
  suffered = 0;

  constructor(car: Car) {
    this.car = car;
    this.position = vec(car.x, car.y, car.z);
    this.rotation = { ...car.rotation };
    this.velocity = vec(car.vx, car.vy, car.vz);
    this.spin = vec(car.spinX, car.spinY, car.spinZ);
  }

  /** The car in its new place. */
  save(): Car {
    const { position, velocity, spin, rotation } = this;
    return {
      ...this.car,
      ...position,
      rotation,
      ...{ vx: velocity.x, vy: velocity.y, vz: velocity.z },
      ...{ spinX: spin.x, spinY: spin.y, spinZ: spin.z },
    };
  }

  direction = (local: Vec3): Vec3 => rotate(this.rotation, local);
  /** From the centre of mass to this point of the car, in directions of the world. */
  toLocal = (point: Vec3): Vec3 => unrotate(this.rotation, add(point, this.position, -1));
  velocityAt = (arm: Vec3): Vec3 => add(this.velocity, cross(this.spin, arm));

  /** How much speed an impulse along `n` causes at the point that it acts on. */
  response(arm: Vec3, n: Vec3): number {
    return 1 + dot(cross(this.#turn(cross(arm, n)), arm), n);
  }

  push(impulse: Vec3, arm: Vec3): void {
    this.velocity = add(this.velocity, impulse);
    this.spin = add(this.spin, this.#turn(cross(arm, impulse)));
  }

  move(dt: number): void {
    this.position = add(this.position, this.velocity, dt);
    const { rotation: q, spin } = this;
    const h = dt / 2;
    const next = {
      x: q.x + h * (spin.x * q.w + spin.y * q.z - spin.z * q.y),
      y: q.y + h * (spin.y * q.w + spin.z * q.x - spin.x * q.z),
      z: q.z + h * (spin.z * q.w + spin.x * q.y - spin.y * q.x),
      w: q.w - h * (spin.x * q.x + spin.y * q.y + spin.z * q.z),
    };
    const length = Math.hypot(next.x, next.y, next.z, next.w);
    this.rotation = {
      ...{ x: next.x / length, y: next.y / length, z: next.z / length, w: next.w / length },
    };
  }

  #turn(torque: Vec3): Vec3 {
    const local = unrotate(this.rotation, torque);
    return rotate(
      this.rotation,
      vec(local.x * TURNABILITY.x, local.y * TURNABILITY.y, local.z * TURNABILITY.z),
    );
  }
}

const { halfWidth: w, halfLength: l, bottom, waist, roof } = BODY;
/** Points around the car that touch the ground, the wall and other cars. */
export const HULL: readonly Vec3[] = [
  ...[-1, 1].flatMap((x) => [-1, -0.5, 0, 0.5, 1].map((z) => vec(x * w, 0.05, z * l))),
  ...[-1, 1].map((z) => vec(0, 0.05, z * l)),
  ...[-1, 1].flatMap((x) => [-1, 1].map((z) => vec(x * w, bottom, z * l * 0.95))),
  ...[-1, 1].flatMap((x) => [-1, 1].map((z) => vec(x * w, waist, z * l))),
  ...[-1, 1].flatMap((x) => [-1.35, 0.55].map((z) => vec(x * w * 0.72, roof, z))),
];
