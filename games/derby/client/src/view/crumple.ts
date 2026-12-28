import type * as THREE from 'three';
import { BODY, type Dents } from '../../../rules/index.ts';

/** How far a completely crushed side is pushed in, in metres. */
const CRUSH = { front: 0.75, rear: 0.7, side: 0.34 };
const FIREWALL = 0.85;

/**
 * Moves a point of the bodywork to where it ends up on a car with these dents. Depends on nothing
 * but the point, so parts that touch stay together, on every player's screen.
 */
export function crumple(point: THREE.Vector3, dents: Dents, seed: number): void {
  const { x, y, z } = point;
  const share = Math.max(0, Math.min(1, 0.5 + (x / BODY.halfWidth) * 0.6)); // 1 is far left
  const creases = Math.sin(x * 7.3 + seed) * Math.sin(z * 8.1 + seed * 2.3 + y * 5);
  const ripples = Math.sin(z * 13 + x * 5 + seed * 1.7) * Math.cos(y * 11 + seed);

  const front = z > 0;
  const end = front
    ? dents.frontLeft * share + dents.frontRight * (1 - share)
    : dents.rearLeft * share + dents.rearRight * (1 - share);
  const crushed = end / 100;
  const depth = Math.max(0, (Math.abs(z) - FIREWALL) / (BODY.halfLength - FIREWALL));
  if (crushed > 0 && depth > 0) {
    const push = crushed * depth ** 1.2 * ((front ? CRUSH.front : CRUSH.rear) + creases * 0.16);
    point.z -= Math.sign(z) * push;
    // Sheet metal has to go somewhere: the lid folds up, the sides bulge.
    const lid = Math.max(0, (y - 0.1) / 0.32);
    point.y += crushed * lid * Math.sin(Math.min(1, depth) * Math.PI) * 0.26;
    point.y += crushed * depth * (creases * 0.13 - 0.05);
    point.x += crushed * depth * ripples * 0.1;
  }

  const side = (x > 0 ? dents.left : dents.right) / 100;
  if (side > 0) {
    const outer = Math.min(1, Math.abs(x) / BODY.halfWidth) ** 3;
    const near = Math.exp(-((z / 0.95) ** 2));
    point.x -= Math.sign(x) * side * outer * near * (CRUSH.side + creases * 0.14);
    point.y += side * outer * near * ripples * 0.06;
  }

  if (y > 0.5) {
    const all = Object.values(dents).reduce((sum, dent) => sum + dent, 0) / 600;
    point.y -= all * (0.16 + creases * 0.1);
  }
}
