import type { BitWriter } from './bits.ts';
import { type Codec, createCodec, struct } from './codec.ts';

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 extends Vec2 {
  z: number;
}
export interface Quat extends Vec3 {
  w: number;
}

/** Each axis uses the given number codec, for example a `quantized` one. */
export const vec2 = (axis: Codec<number>): Codec<Vec2> => struct({ x: axis, y: axis });
export const vec3 = (axis: Codec<number>): Codec<Vec3> => struct({ x: axis, y: axis, z: axis });

/** An angle in radians, wrapped to [-π, π). The error is at most π / 2^bits. */
export function angle(bits: number): Codec<number> {
  const steps = 2 ** bits;
  return packed(`angle${bits}`, [bits], {
    pack(value: number) {
      if (!Number.isFinite(value)) throw new RangeError(`Not an angle: ${value}`);
      const step = Math.round((value / (2 * Math.PI)) * steps) + steps / 2;
      return [((step % steps) + steps) % steps];
    },
    unpack: ([step = 0]) => ((step - steps / 2) / steps) * 2 * Math.PI,
  });
}

/**
 * A direction of length 1 in `2 * bits` bits (octahedral mapping): the sphere is unfolded onto
 * a square, which spreads the precision evenly. 8 bits give about 1°, 12 bits about 0.05°.
 */
export function direction(bits: number): Codec<Vec3> {
  // An even number of steps, so that the axes are exact.
  const half = 2 ** (bits - 1) - 1;
  const fold = (a: number, b: number) => (1 - Math.abs(b)) * (a < 0 ? -1 : 1);
  return packed(`direction${bits}`, [bits, bits], {
    pack({ x, y, z }: Vec3) {
      const size = Math.abs(x) + Math.abs(y) + Math.abs(z);
      if (!(size > 0 && size < Infinity)) throw new RangeError('Not a direction');
      let u = x / size;
      let v = y / size;
      if (z < 0) [u, v] = [fold(u, v), fold(v, u)];
      return [Math.round(u * half) + half, Math.round(v * half) + half];
    },
    unpack([a = 0, b = 0]) {
      let x = Math.min(1, a / half - 1);
      let y = Math.min(1, b / half - 1);
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) [x, y] = [fold(x, y), fold(y, x)];
      const length = Math.hypot(x, y, z);
      return { x: x / length, y: y / length, z: z / length };
    },
  });
}

/**
 * A rotation in `2 + 3 * bits` bits ("smallest three"): the largest component is left out and
 * rebuilt. 9 bits per component are at most about 0.5° off. May come back as -q, the same rotation.
 */
export function rotation(bits: number): Codec<Quat> {
  const axes = ['x', 'y', 'z', 'w'] as const;
  const half = 2 ** (bits - 1) - 1;
  const limit = Math.SQRT1_2; // no component but the largest can exceed this
  return packed(`rotation${bits}`, [2, bits, bits, bits], {
    pack(value: Quat) {
      const length = Math.hypot(value.x, value.y, value.z, value.w);
      if (!(length > 0 && length < Infinity)) throw new RangeError('Not a rotation');
      let largest = 0;
      axes.forEach((axis, i) => {
        if (Math.abs(value[axis]) > Math.abs(value[axes[largest] ?? 'x'])) largest = i;
      });
      const sign = value[axes[largest] ?? 'x'] < 0 ? -1 : 1;
      const rest = axes.filter((_, i) => i !== largest);
      return [
        largest,
        ...rest.map((axis) => {
          const scaled = Math.round(((value[axis] * sign) / length / limit) * half);
          return Math.max(-half, Math.min(half, scaled)) + half;
        }),
      ];
    },
    unpack([largest = 0, ...rest]) {
      const others = rest.map((step) => Math.min(1, step / half - 1) * limit);
      const sum = others.reduce((total, part) => total + part * part, 0);
      const parts = others.toSpliced(largest, 0, Math.sqrt(Math.max(0, 1 - sum)));
      const length = Math.hypot(...parts);
      const [x = 0, y = 0, z = 0, w = 0] = parts.map((part) => part / length);
      return { x, y, z, w };
    },
  });
}

/** A codec for values that are packed into a few small whole numbers. */
function packed<T>(
  signature: string,
  widths: readonly number[],
  { pack, unpack }: { pack(value: T): number[]; unpack(steps: number[]): T },
): Codec<T> {
  for (const bits of widths) {
    if (!Number.isInteger(bits) || bits < 2 || bits > 24) {
      throw new RangeError(`Bit count must be from 2 to 24, not ${bits}`);
    }
  }
  const same = (a: number[], b: number[]) => a.every((step, i) => step === b[i]);

  // Near a tie, packing an unpacked value can land on a neighbour. Repeat until it is stable,
  // so that rounding twice equals rounding once; in a cycle, always pick the same member.
  const settle = (value: T): number[] => {
    const seen: number[][] = [];
    let steps = pack(value);
    for (;;) {
      const next = pack(unpack(steps));
      if (same(next, steps)) return steps;
      seen.push(steps);
      const start = seen.findIndex((earlier) => same(earlier, next));
      if (start >= 0) {
        const byOrder = (a: number[], b: number[]) =>
          a.reduce((order, step, i) => order || step - (b[i] ?? 0), 0);
        return seen.slice(start).sort(byOrder)[0] ?? steps;
      }
      steps = next;
    }
  };

  return createCodec<T>({
    signature,
    write(writer: BitWriter, value) {
      settle(value).forEach((step, i) => {
        writer.bits(step, widths[i] ?? 0);
      });
    },
    read: (reader) => unpack(widths.map((bits) => reader.bits(bits))),
    round: (value) => unpack(settle(value)),
    equals: (a, b) => a === b || same(settle(a), settle(b)),
  });
}
