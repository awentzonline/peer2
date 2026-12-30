import type * as THREE from 'three';
import { TRUCK, type Truck } from '../../../rules/index.ts';

/** How far a completely crushed end is pushed in, in metres. */
const CRUSH = { front: 0.7, rear: 0.5 };
/** Where the bed ends that people stand on, which should stay where it is. */
const BED = -2.2;

/**
 * Moves a point of the bodywork to where it ends up with these dents: z is ahead, y is up. Depends on
 * nothing but the point, so parts that touch stay together, on every player's screen.
 */
export function crumple(point: THREE.Vector3, dents: Truck['dents'], seed: number): void {
  const { x, y, z } = point;
  const creases = Math.sin(x * 5.3 + seed) * Math.sin(z * 6.1 + seed * 2.3 + y * 5);
  const ripples = Math.sin(z * 11 + x * 5 + seed * 1.7) * Math.cos(y * 9 + seed);

  const [start, end, crushed, most] =
    z > 0
      ? [TRUCK.cab.front, TRUCK.front, dents.front / 100, CRUSH.front]
      : [BED, TRUCK.rear, dents.rear / 100, CRUSH.rear];
  const depth = Math.max(0, (z - start) / (end - start));
  if (crushed > 0 && depth > 0) {
    point.z -= Math.sign(z) * crushed * depth ** 1.2 * (most + creases * 0.2);
    // Sheet metal has to go somewhere: the hood folds up.
    const lid = Math.max(0, (y - 0.3) / 0.25);
    point.y += crushed * Math.min(1.4, lid) * Math.sin(Math.min(1, depth) * Math.PI) * 0.3;
    point.y += crushed * depth * (creases * 0.14 - 0.08);
    point.x += crushed * depth * ripples * 0.12;
  }

  const outer = Math.min(1, Math.abs(x) / 0.95) ** 3;
  const side =
    z > 0 ? dents.front * 0.4 + dents.middle * 0.6 : dents.middle * 0.5 + dents.rear * 0.5;
  point.x -= Math.sign(x) * (side / 100) * outer * (0.07 + creases * 0.12);
  if (y > TRUCK.waist + 0.1 && z > TRUCK.cab.rear - 0.3) {
    // The roof gives way.
    const above = (y - TRUCK.waist) / (TRUCK.roof - TRUCK.waist);
    point.y -= (dents.middle / 100) * above * (0.2 + creases * 0.14);
    point.z -= (dents.middle / 100) * above * 0.12;
  }
}
