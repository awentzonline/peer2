import { BitReader, BitWriter, DecodeError } from './bits.ts';

/** Describes how one type of value travels. Build them with the functions in this package. */
export interface Codec<T> {
  /** Identifies the wire format, so that both sides can check that they agree. */
  readonly signature: string;
  /** Throws RangeError for values the type cannot hold (a bug in the sender). */
  write(writer: BitWriter, value: T): void;
  /** Throws DecodeError for anything `write` could not have produced. */
  read(reader: BitReader): T;
  /** The value as a receiver will see it, after any loss of precision. */
  round(value: T): T;
  /** Whether both values look the same to a receiver. */
  equals(a: T, b: T): boolean;
  /** Like `write`, for a receiver that already has `base`. One bit if nothing changed. */
  writeDelta(writer: BitWriter, base: T, value: T): void;
  readDelta(reader: BitReader, base: T): T;
}

/** The TypeScript type that a codec carries. */
export type Infer<C> = C extends Codec<infer T> ? T : never;

// biome-ignore lint/suspicious/noExplicitAny: the only way to say "a codec of something"
type AnyCodec = Codec<any>;

type CodecParts<T> = Pick<Codec<T>, 'signature' | 'write' | 'read'> & Partial<Codec<T>>;

/** Fills in the defaults: lossless, compared with ===, and sent whole when changed. */
export function createCodec<T>(parts: CodecParts<T>): Codec<T> {
  const codec: Codec<T> = {
    round: (value) => value,
    equals: (a, b) => a === b,
    writeDelta(writer, base, value) {
      const changed = !codec.equals(base, value);
      writer.bool(changed);
      if (changed) codec.write(writer, value);
    },
    readDelta: (reader, base) => (reader.bool() ? codec.read(reader) : base),
    ...parts,
  };
  return codec;
}

export function encode<T>(codec: Codec<T>, value: T): Uint8Array<ArrayBuffer> {
  const writer = new BitWriter();
  codec.write(writer, value);
  return writer.finish();
}

export function decode<T>(codec: Codec<T>, bytes: Uint8Array): T {
  const reader = new BitReader(bytes);
  const value = codec.read(reader);
  reader.end();
  return value;
}

/** Size of an encoded value in bits, or of the delta when `base` is given. */
export function bitCost<T>(codec: Codec<T>, value: T, base?: T): number {
  const writer = new BitWriter();
  if (base === undefined) codec.write(writer, value);
  else codec.writeDelta(writer, base, value);
  return writer.bitLength;
}

/** Bits needed to store whole numbers from 0 to `max`. */
export const bitsFor = (max: number): number => (max === 0 ? 0 : Math.floor(Math.log2(max)) + 1);

function checkBits(bits: number, min: number, max: number): void {
  if (!Number.isInteger(bits) || bits < min || bits > max) {
    throw new RangeError(`Bit count must be from ${min} to ${max}, not ${bits}`);
  }
}

function checkInteger(value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Expected a whole number from ${min} to ${max}, not ${value}`);
  }
}

/** Turns -0 into 0: they compare as equal, so a delta could not tell them apart. */
function positiveZero(value: number): number {
  return value + 0;
}

// ---- Whole numbers and booleans ----

export const bool: Codec<boolean> = createCodec({
  signature: 'bool',
  write: (writer, value) => writer.bool(value),
  read: (reader) => reader.bool(),
});

/** 0 to 2^bits - 1. */
export function uint(bits: number): Codec<number> {
  checkBits(bits, 1, 32);
  return createCodec({
    signature: `uint${bits}`,
    write(writer, value) {
      checkInteger(value, 0, 2 ** bits - 1);
      writer.bits(value, bits);
    },
    read: (reader) => reader.bits(bits),
  });
}

/** -2^(bits-1) to 2^(bits-1) - 1. */
export function int(bits: number): Codec<number> {
  checkBits(bits, 2, 32);
  const half = 2 ** (bits - 1);
  return createCodec({
    signature: `int${bits}`,
    write(writer, value) {
      checkInteger(value, -half, half - 1);
      writer.bits(value + half, bits);
    },
    read: (reader) => reader.bits(bits) - half,
    round: positiveZero,
  });
}

/** 0 to 2^53 - 1; small values are cheap (one byte below 128). */
export const varuint: Codec<number> = createCodec({
  signature: 'varuint',
  write: (writer, value) => writer.varuint(value),
  read: (reader) => reader.varuint(),
});

/** Any sign, up to 2^52; values near zero are cheap (one byte from -64 to 63). */
export const varint: Codec<number> = createCodec({
  signature: 'varint',
  write: (writer, value) => writer.varuint(value < 0 ? -2 * value - 1 : 2 * value),
  read(reader) {
    const value = reader.varuint();
    return value % 2 === 1 ? -(value + 1) / 2 : value / 2;
  },
  round: positiveZero,
});

/** 64-bit unsigned bigint, for database ids and similar. */
export const uint64: Codec<bigint> = createCodec({
  signature: 'uint64',
  write(writer, value) {
    if (value < 0n || value >= 1n << 64n) throw new RangeError(`Not a uint64: ${value}`);
    writer.bits(Number(value & 0xffffffffn), 32);
    writer.bits(Number(value >> 32n), 32);
  },
  read(reader) {
    const low = BigInt(reader.bits(32));
    return low | (BigInt(reader.bits(32)) << 32n);
  },
});

/** One of a fixed list of strings, in as few bits as the list allows. */
export function oneOf<const T extends string>(...values: readonly T[]): Codec<T> {
  const bits = bitsFor(values.length - 1);
  return createCodec<T>({
    signature: `oneOf(${values.map((value) => JSON.stringify(value)).join()})`,
    write(writer, value) {
      const index = values.indexOf(value);
      if (index < 0) throw new RangeError(`Not one of ${values.join(', ')}: ${value}`);
      writer.bits(index, bits);
    },
    read(reader) {
      const value = values[reader.bits(bits)];
      if (value === undefined) throw new DecodeError('unknown oneOf value');
      return value;
    },
  });
}

// ---- Fractional numbers ----

function float(size: 16 | 32 | 64, nearest: (value: number) => number): Codec<number> {
  const round = (value: number) => positiveZero(nearest(value));
  return createCodec({
    signature: `float${size}`,
    write: (writer, value) => writer.float(round(value), size),
    read: (reader) => reader.float(size),
    round,
    equals: (a, b) => round(a) === round(b),
  });
}

/** About 3 significant digits, up to ±65504. */
export const float16 = float(16, Math.f16round);
/** About 7 significant digits. */
export const float32 = float(32, Math.fround);
/** A JavaScript number, exactly. */
export const float64 = float(64, (value) => value);

/**
 * Multiples of `step` from `min` to `max`, clamped to that range. The error is at most half a
 * step everywhere, unlike floats, whose precision depends on the size of the value.
 * Small changes are sent in about half the bits.
 */
export function quantized(options: { min: number; max: number; step: number }): Codec<number> {
  const { min, max, step } = options;
  // Counting in whole steps from zero makes zero itself exact. The nudge absorbs float error.
  const first = Math.ceil(min / step - 1e-6);
  const levels = Math.floor(max / step + 1e-6) - first;
  if (!(step > 0 && levels > 0 && levels < 2 ** 32)) {
    throw new RangeError(`Invalid quantized range: ${min} to ${max} by ${step}`);
  }
  const bits = bitsFor(levels);
  const nearBits = Math.max(2, bits >> 1);
  const nearHalf = 2 ** (nearBits - 1);

  const toLevel = (value: number) => {
    if (Number.isNaN(value)) throw new RangeError('Cannot quantize NaN');
    return Math.max(0, Math.min(levels, Math.round(value / step) - first));
  };
  const fromLevel = (level: number) => {
    if (level < 0 || level > levels) throw new DecodeError('quantized value out of range');
    return (level + first) * step;
  };

  return createCodec({
    signature: `quantized(${min},${max},${step})`,
    write: (writer, value) => writer.bits(toLevel(value), bits),
    read: (reader) => fromLevel(reader.bits(bits)),
    round: (value) => fromLevel(toLevel(value)),
    equals: (a, b) => toLevel(a) === toLevel(b),
    writeDelta(writer, base, value) {
      const change = toLevel(value) - toLevel(base);
      writer.bool(change !== 0);
      if (change === 0) return;
      const near = change >= -nearHalf && change < nearHalf;
      writer.bool(near);
      if (near) writer.bits(change + nearHalf, nearBits);
      else writer.bits(toLevel(value), bits);
    },
    readDelta(reader, base) {
      if (!reader.bool()) return base;
      if (!reader.bool()) return fromLevel(reader.bits(bits));
      return fromLevel(toLevel(base) + reader.bits(nearBits) - nearHalf);
    },
  });
}

// ---- Text and binary ----

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** UTF-8 text of at most `maxBytes` bytes (not characters). */
export function string(maxBytes: number): Codec<string> {
  const raw = bytes(maxBytes);
  const toText = (value: Uint8Array) => {
    try {
      return decoder.decode(value);
    } catch {
      throw new DecodeError('invalid UTF-8');
    }
  };
  const round = (value: string) => toText(encoder.encode(value)); // replaces unpaired surrogates
  return createCodec({
    signature: `string(${maxBytes})`,
    write: (writer, value) => raw.write(writer, encoder.encode(value)),
    read: (reader) => toText(raw.read(reader)),
    round,
    equals: (a, b) => a === b || round(a) === round(b),
  });
}

export function bytes(maxLength: number): Codec<Uint8Array> {
  const lengthBits = bitsFor(maxLength);
  return createCodec<Uint8Array>({
    signature: `bytes(${maxLength})`,
    write(writer, value) {
      checkInteger(value.length, 0, maxLength);
      writer.bits(value.length, lengthBits);
      writer.bytes(value);
    },
    read: (reader) => reader.bytes(readLength(reader, lengthBits, maxLength)),
    equals: (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]),
  });
}

function readLength(reader: BitReader, bits: number, max: number): number {
  const length = reader.bits(bits);
  if (length > max) throw new DecodeError('too many items');
  return length;
}

// ---- Containers ----

/** A value that may be null, at the cost of one bit. */
export function nullable<T>(inner: Codec<T>): Codec<T | null> {
  return createCodec<T | null>({
    signature: `nullable(${inner.signature})`,
    write(writer, value) {
      writer.bool(value !== null);
      if (value !== null) inner.write(writer, value);
    },
    read: (reader) => (reader.bool() ? inner.read(reader) : null),
    round: (value) => (value === null ? null : inner.round(value)),
    equals: (a, b) => (a === null || b === null ? a === b : inner.equals(a, b)),
  });
}

/** An object with fixed fields. Deltas carry only the fields that changed. */
export function struct<F extends Record<string, AnyCodec>>(
  fields: F,
): Codec<{ [K in keyof F]: Infer<F[K]> }> {
  type Value = { [K in keyof F]: Infer<F[K]> };
  const entries: [keyof F, AnyCodec][] = Object.entries(fields);
  const build = (get: (codec: AnyCodec, key: keyof F) => unknown) =>
    Object.fromEntries(entries.map(([key, codec]) => [key, get(codec, key)])) as Value;

  const equals = (a: Value, b: Value) =>
    a === b || entries.every(([key, codec]) => codec.equals(a[key], b[key]));
  return createCodec<Value>({
    signature: `{${entries.map(([key, codec]) => `${String(key)}:${codec.signature}`).join()}}`,
    write(writer, value) {
      for (const [key, codec] of entries) codec.write(writer, value[key]);
    },
    read: (reader) => build((codec) => codec.read(reader)),
    round: (value) => build((codec, key) => codec.round(value[key])),
    equals,
    writeDelta(writer, base, value) {
      const changed = !equals(base, value);
      writer.bool(changed);
      if (!changed) return;
      for (const [key, codec] of entries) codec.writeDelta(writer, base[key], value[key]);
    },
    readDelta: (reader, base) =>
      reader.bool() ? build((codec, key) => codec.readDelta(reader, base[key])) : base,
  });
}

/** One of several structs, told apart by a string field, such as `{ kind: 'ball', ... }`. */
export function union<Tag extends string, V extends Record<string, AnyCodec>>(
  tag: Tag,
  variants: V,
): Codec<{ [K in keyof V]: { [T in Tag]: K } & Infer<V[K]> }[keyof V]> {
  type Value = { [K in keyof V]: { [T in Tag]: K } & Infer<V[K]> }[keyof V];
  const names = Object.keys(variants);
  const kind = oneOf(...names);
  const kindOf = (value: Value) => value[tag] as string;
  const variant = (name: string) => variants[name] as AnyCodec;
  const make = (name: string, value: object) => ({ ...value, [tag]: name }) as Value;

  const equals = (a: Value, b: Value) =>
    a === b || (kindOf(a) === kindOf(b) && variant(kindOf(a)).equals(a, b));
  const write = (writer: BitWriter, value: Value) => {
    kind.write(writer, kindOf(value));
    variant(kindOf(value)).write(writer, value);
  };
  const read = (reader: BitReader) => {
    const name = kind.read(reader);
    return make(name, variant(name).read(reader));
  };
  return createCodec<Value>({
    signature: `union(${tag},${names.map((name) => `${name}:${variant(name).signature}`).join()})`,
    write,
    read,
    round: (value) => make(kindOf(value), variant(kindOf(value)).round(value)),
    equals,
    writeDelta(writer, base, value) {
      const changed = !equals(base, value);
      writer.bool(changed);
      if (!changed) return;
      const sameKind = kindOf(base) === kindOf(value);
      writer.bool(sameKind);
      if (sameKind) variant(kindOf(value)).writeDelta(writer, base, value);
      else write(writer, value);
    },
    readDelta(reader, base) {
      if (!reader.bool()) return base;
      if (!reader.bool()) return read(reader);
      return make(kindOf(base), variant(kindOf(base)).readDelta(reader, base));
    },
  });
}

/** Up to `max` items. Deltas are per item while the length stays the same. */
export function array<T>(item: Codec<T>, max: number): Codec<readonly T[]> {
  const lengthBits = bitsFor(max);
  const equals = (a: readonly T[], b: readonly T[]) =>
    a.length === b.length && a.every((value, i) => item.equals(value, b[i] as T));
  const write = (writer: BitWriter, value: readonly T[]) => {
    checkInteger(value.length, 0, max);
    writer.bits(value.length, lengthBits);
    for (const element of value) item.write(writer, element);
  };
  const read = (reader: BitReader) =>
    Array.from({ length: readLength(reader, lengthBits, max) }, () => item.read(reader));
  return createCodec<readonly T[]>({
    signature: `array(${item.signature},${max})`,
    write,
    read,
    round: (value) => value.map(item.round),
    equals,
    writeDelta(writer, base, value) {
      const changed = !equals(base, value);
      writer.bool(changed);
      if (!changed) return;
      const sameLength = base.length === value.length;
      writer.bool(sameLength);
      if (!sameLength) return write(writer, value);
      value.forEach((element, i) => {
        item.writeDelta(writer, base[i] as T, element);
      });
    },
    readDelta(reader, base) {
      if (!reader.bool()) return base;
      if (!reader.bool()) return read(reader);
      return base.map((element) => item.readDelta(reader, element));
    },
  });
}

/** An array whose neighbours are similar (a path, recent inputs): each item is a delta. */
export function series<T>(item: Codec<T>, max: number): Codec<readonly T[]> {
  const plain = array(item, max);
  const lengthBits = bitsFor(max);
  return createCodec<readonly T[]>({
    signature: `series(${item.signature},${max})`,
    write(writer, value) {
      checkInteger(value.length, 0, max);
      writer.bits(value.length, lengthBits);
      value.forEach((element, i) => {
        if (i === 0) item.write(writer, element);
        // The receiver only has the rounded neighbour to build on.
        else item.writeDelta(writer, item.round(value[i - 1] as T), element);
      });
    },
    read(reader) {
      const length = readLength(reader, lengthBits, max);
      const values: T[] = [];
      for (let i = 0; i < length; i++) {
        values.push(i === 0 ? item.read(reader) : item.readDelta(reader, values[i - 1] as T));
      }
      return values;
    },
    round: plain.round,
    equals: plain.equals,
  });
}

/** Up to `max` entries. Keys must be strings, numbers, booleans or bigints. */
export function map<K extends string | number | boolean | bigint, V>(
  key: Codec<K>,
  value: Codec<V>,
  max: number,
): Codec<ReadonlyMap<K, V>> {
  const entries = array(struct({ key, value }), max);
  type Entries = Infer<typeof entries>;
  const toEntries = (source: ReadonlyMap<K, V>) =>
    Array.from(source, ([key, value]) => ({ key, value })) as unknown as Entries;
  const toMap = (list: Entries) =>
    new Map(list.map((entry) => [entry.key as K, entry.value as V] as const));
  return createCodec<ReadonlyMap<K, V>>({
    signature: `map(${key.signature},${value.signature},${max})`,
    write: (writer, source) => entries.write(writer, toEntries(source)),
    read(reader) {
      const list = entries.read(reader);
      const result = toMap(list);
      if (result.size !== list.length) throw new DecodeError('duplicate map key');
      return result;
    },
    round: (source) => toMap(entries.round(toEntries(source))),
    equals: (a, b) =>
      a.size === b.size &&
      [...a].every(([id, item]) => b.has(id) && value.equals(item, b.get(id) as V)),
  });
}
