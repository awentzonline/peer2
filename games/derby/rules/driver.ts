import { type EntityId, hash } from '@peer/net';
import { rotate, vec } from './body.ts';
import { isOut } from './damage.ts';
import type { Car, Input } from './entities.ts';
import { ARENA, TICK_RATE } from './tuning.ts';

const STUCK_TICKS = 20;
const BACK_OFF_TICKS = 24;

/** What a computer driver does: pick somebody, build up speed, hit them, back off, repeat. */
export function driveByComputer(
  id: EntityId,
  car: Car,
  cars: readonly [EntityId, Car][],
  tick: number,
): { controls: Input; stuck: number } {
  const forward = rotate(car.rotation, vec(0, 0, 1));
  const speed = car.vx * forward.x + car.vz * forward.z;
  const idle = { steer: 0, throttle: 0, handbrake: false, horn: false };
  const target = chooseTarget(id, car, cars, tick);
  if (!target) return { controls: idle, stuck: 0 };

  if (car.stuck > STUCK_TICKS) {
    // Swing around while backing off, so that the next attempt goes elsewhere.
    const steer = hash(Math.floor(tick / 60), car.slot, 3) < 0.5 ? -1 : 1;
    const stuck = car.stuck >= STUCK_TICKS + BACK_OFF_TICKS ? 0 : car.stuck + 1;
    const throttle = speed > -9 ? -1 : 0;
    return { controls: { ...idle, steer, throttle }, stuck };
  }

  // Aim at where it will be.
  const distance = Math.hypot(target.x - car.x, target.z - car.z);
  const lead = Math.min(1, distance / Math.max(8, Math.abs(speed) + 6));
  let dx = target.x + target.vx * lead - car.x;
  let dz = target.z + target.vz * lead - car.z;
  // Come back from the wall before attacking along it.
  const r = Math.hypot(car.x, car.z);
  if (r > ARENA.radius - 5 && distance > 8) {
    dx -= (car.x / r) * 14;
    dz -= (car.z / r) * 14;
  }
  const ahead = dx * forward.x + dz * forward.z;
  const toLeft = dx * forward.z - dz * forward.x;
  const angle = Math.atan2(toLeft, ahead);

  // With a weak engine, some protect what is left of it and hit backwards.
  const backwards = car.engine < 55 && car.slot % 2 === 0 && Math.abs(angle) > 1.9 && distance < 22;
  const off = backwards ? Math.atan2(-toLeft, -ahead) : angle;
  const wobble = (hash(Math.floor(tick / 20), car.slot, 9) - 0.5) * 0.25;
  const wanted = Math.max(-1, Math.min(1, (off + wobble) * 1.7));
  const sharp = Math.abs(off) > 1.2 && Math.abs(speed) > 9;
  const controls = {
    steer: backwards ? wanted : -wanted,
    throttle: backwards ? -1 : sharp ? 0.3 : 1,
    handbrake: sharp && Math.abs(speed) > 12,
    horn: false,
  };
  const pace = Math.hypot(car.vx, car.vz);
  return { controls, stuck: pace < 1.5 ? car.stuck + 1 : Math.max(0, car.stuck - 2) };
}

/** Everybody has their own idea of whom to chase, and changes it now and then. */
function chooseTarget(
  id: EntityId,
  car: Car,
  cars: readonly [EntityId, Car][],
  tick: number,
): Car | undefined {
  const mood = Math.floor(tick / (6 * TICK_RATE) + car.slot / 8);
  let best: Car | undefined;
  let bestCost = Infinity;
  for (const [otherId, other] of cars) {
    if (otherId === id || isOut(other)) continue;
    const taste = hash(mood, car.slot, other.slot) * 30;
    const cost = Math.hypot(other.x - car.x, other.z - car.z) + taste;
    if (cost >= bestCost) continue;
    best = other;
    bestCost = cost;
  }
  return best;
}
