import type { Vec3 } from '@peer/net';
import { ARENA } from './tuning.ts';

const smooth = (t: number) => {
  const s = Math.max(0, Math.min(1, t));
  return s * s * (3 - 2 * s);
};

/** Height of the ground. The picture is made from this as well, so what you see is what you hit. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const bank = Math.max(0, (r - ARENA.bankStart) / (ARENA.radius - ARENA.bankStart));
  const mound = 1 - smooth(r / ARENA.moundRadius);
  // Cars drive up the long side, clockwise, and take off at the steep one.
  const jump = jumpHeight(x, z - ARENA.jumpAt) + jumpHeight(-x, -z - ARENA.jumpAt);
  return ARENA.bankHeight * bank * bank + ARENA.moundHeight * mound + jump;
}

function jumpHeight(along: number, across: number): number {
  const { jumpLength, jumpHeight: height, jumpHalfWidth, jumpEdge } = ARENA;
  if (along < -jumpLength || along > 3 || Math.abs(across) > jumpHalfWidth + jumpEdge) return 0;
  const rise = along < 0 ? smooth((along + jumpLength) / jumpLength) : 1 - smooth(along / 3);
  return height * rise * (1 - smooth((Math.abs(across) - jumpHalfWidth) / jumpEdge));
}

export function groundNormal(x: number, z: number): Vec3 {
  const e = 0.1;
  const dx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e);
  const dz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e);
  const length = Math.hypot(dx, 1, dz);
  return { x: -dx / length, y: 1 / length, z: -dz / length };
}
