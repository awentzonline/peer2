import { describe, expect, test } from 'vitest';
import { BitWriter, DecodeError } from './bits.ts';
import * as c from './codec.ts';
import * as c3 from './codec-3d.ts';

/** Small seeded generator (mulberry32), so failures can be repeated. */
function randomSource(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const random = randomSource(1);
const between = (min: number, max: number) => min + random() * (max - min);
const whole = (min: number, max: number) => Math.floor(between(min, max + 1));
const list = <T>(make: () => T, max = 5) => Array.from({ length: whole(0, max) }, make);
const direction = () => {
  const v = { x: between(-1, 1), y: between(-1, 1), z: between(-1, 1) };
  const length = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / length, y: v.y / length, z: v.z / length };
};
const rotation = () => {
  const q = { x: between(-1, 1), y: between(-1, 1), z: between(-1, 1), w: between(-1, 1) };
  const length = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
};

const position = c.quantized({ min: -50, max: 50, step: 0.01 });
const entity = c.union('kind', {
  ship: c.struct({ at: c3.vec3(position), facing: c3.rotation(9), name: c.nullable(c.string(20)) }),
  shot: c.struct({ at: c3.vec3(position), heading: c3.direction(10) }),
});
const at = () => ({ x: between(-60, 60), y: between(-60, 60), z: between(-60, 60) });

// biome-ignore lint/suspicious/noExplicitAny: a table of codecs of different types
const cases: [string, c.Codec<any>, () => unknown][] = [
  ['bool', c.bool, () => random() < 0.5],
  ['uint5', c.uint(5), () => whole(0, 31)],
  ['uint32', c.uint(32), () => whole(0, 2 ** 32 - 1)],
  ['int7', c.int(7), () => whole(-64, 63)],
  ['int32', c.int(32), () => whole(-(2 ** 31), 2 ** 31 - 1)],
  ['varuint', c.varuint, () => Math.floor(2 ** between(0, 53)) - 1],
  ['varint', c.varint, () => Math.trunc(between(-1, 1) * 2 ** between(0, 51))],
  ['uint64', c.uint64, () => BigInt(whole(0, 2 ** 53)) * 2047n],
  ['oneOf', c.oneOf('a', 'b', 'c'), () => ['a', 'b', 'c'][whole(0, 2)]],
  ['float16', c.float16, () => between(-60000, 60000)],
  ['float32', c.float32, () => between(-1e30, 1e30)],
  ['float64', c.float64, () => between(-1e300, 1e300)],
  ['quantized', position, () => between(-60, 60)],
  ['string', c.string(40), () => ['', 'héllo', '日本語', '👾', '\ud800'][whole(0, 4)]],
  ['bytes', c.bytes(9), () => Uint8Array.from(list(() => whole(0, 255)))],
  ['nullable', c.nullable(c.uint(3)), () => (random() < 0.5 ? null : whole(0, 7))],
  ['array', c.array(position, 5), () => list(() => between(-50, 50))],
  ['series', c.series(position, 5), () => list(() => between(-1, 1))],
  ['map', c.map(c.varuint, position, 5), () => new Map(list(() => [whole(0, 99), random()]))],
  ['angle', c3.angle(10), () => between(-20, 20)],
  ['direction', c3.direction(8), direction],
  ['rotation', c3.rotation(9), rotation],
  [
    'union of structs',
    entity,
    () =>
      random() < 0.5
        ? { kind: 'ship', at: at(), facing: rotation(), name: random() < 0.5 ? null : 'x' }
        : { kind: 'shot', at: at(), heading: direction() },
  ],
];

describe.each(cases)('%s', (_name, codec, make) => {
  const delta = c.createCodec({
    signature: '',
    write: (writer, [base, value]: [unknown, unknown]) => {
      codec.write(writer, base);
      codec.writeDelta(writer, base, value);
    },
    read: (reader) => {
      const base = codec.read(reader);
      return [base, codec.readDelta(reader, base)];
    },
  });

  test('receivers decode exactly the rounded value, whole or as a delta', () => {
    for (let i = 0; i < 2000; i++) {
      const value = make();
      const rounded = codec.round(value);
      expect(c.decode(codec, c.encode(codec, value))).toEqual(rounded);
      // Rounding twice must change nothing, or host and client would drift apart.
      expect(codec.round(rounded)).toEqual(rounded);
      expect(codec.equals(value, rounded)).toBe(true);

      const base = codec.round(make());
      expect(c.decode(delta, c.encode(delta, [base, value]))).toEqual([base, rounded]);
      expect(c.bitCost(codec, rounded, rounded)).toBe(1);
    }
  });

  test('random bytes either decode or throw DecodeError', () => {
    for (let i = 0; i < 2000; i++) {
      const bytes = Uint8Array.from({ length: whole(0, 24) }, () => whole(0, 255));
      try {
        c.decode(codec, bytes);
      } catch (error) {
        expect(error).toBeInstanceOf(DecodeError);
      }
    }
  });
});

test('precision matches the documentation', () => {
  const degrees = (cosine: number) => (Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
  const worst = { quantized: 0, angle: 0, direction8: 0, direction12: 0, rotation: 0 };
  for (let i = 0; i < 20_000; i++) {
    const value = between(-50, 50);
    worst.quantized = Math.max(worst.quantized, Math.abs(position.round(value) - value));
    const turn = between(-Math.PI, Math.PI);
    const error = Math.abs(c3.angle(10).round(turn) - turn);
    worst.angle = Math.max(worst.angle, Math.min(error, 2 * Math.PI - error));
    const d = direction();
    for (const bits of [8, 12] as const) {
      const r = c3.direction(bits).round(d);
      const off = degrees(d.x * r.x + d.y * r.y + d.z * r.z);
      worst[`direction${bits}`] = Math.max(worst[`direction${bits}`], off);
    }
    const q = rotation();
    const r = c3.rotation(9).round(q);
    const dot = Math.abs(q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w);
    worst.rotation = Math.max(worst.rotation, 2 * degrees(dot));
  }
  expect(worst.quantized).toBeLessThanOrEqual(0.005 + 1e-9);
  expect(worst.angle).toBeLessThanOrEqual(Math.PI / 1024 + 1e-9);
  expect(worst.direction8).toBeLessThan(1);
  expect(worst.direction12).toBeLessThan(0.06);
  expect(worst.rotation).toBeLessThan(0.6);
});

test('sizes match the documentation', () => {
  expect(c.bitCost(position, 1.23)).toBe(14);
  expect(c.bitCost(position, 1.23, 1.2)).toBe(9);
  expect(c.bitCost(c3.vec3(position), { x: 1, y: 2, z: 3 })).toBe(42);
  expect(c.bitCost(c3.rotation(9), { x: 0, y: 0, z: 0, w: 1 })).toBe(29);
  expect(c.bitCost(c3.direction(8), { x: 0, y: 1, z: 0 })).toBe(16);
  expect(c.bitCost(c.varuint, 127)).toBe(8);
  expect(c.bitCost(c.varuint, 128)).toBe(16);
});

test('zero and the axes are exact', () => {
  expect(position.round(0.001)).toBe(0);
  expect(c3.direction(8).round({ x: 0, y: -1, z: 0 })).toEqual({ x: 0, y: -1, z: 0 });
});

test('senders cannot write values that the type does not hold', () => {
  // biome-ignore lint/suspicious/noExplicitAny: a table of codecs of different types
  const invalid: [c.Codec<any>, unknown][] = [
    [c.uint(4), 16],
    [c.uint(4), -1],
    [c.int(4), 8],
    [c.uint(4), 1.5],
    [c.varuint, 2 ** 53],
    [c.float32, Number.NaN],
    [c.float16, 1e9],
    [position, Number.NaN],
    [c.string(3), 'four'],
    [c.array(c.bool, 1), [true, true]],
    [c.oneOf('a'), 'b'],
    [c3.direction(8), { x: 0, y: 0, z: 0 }],
  ];
  for (const [codec, value] of invalid) {
    expect(() => c.encode(codec, value)).toThrow(RangeError);
  }
});

test('trailing bytes are rejected', () => {
  const writer = new BitWriter();
  writer.bits(1, 8);
  writer.bits(1, 8);
  expect(() => c.decode(c.bool, writer.finish())).toThrow(DecodeError);
});
