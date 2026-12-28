/** Thrown when received bytes are not a valid encoding. Always caused by the sender. */
export class DecodeError extends Error {
  override name = 'DecodeError';
}

const scratch = new DataView(new ArrayBuffer(8));

/** Packs values at bit granularity, least significant bit first. */
export class BitWriter {
  #bytes = new Uint8Array(128);
  #bits = 0;

  get bitLength(): number {
    return this.#bits;
  }

  /** Writes the low `count` bits (0 to 32) of an unsigned integer. */
  bits(value: number, count: number): void {
    this.#reserve(count);
    let rest = value >>> 0;
    let remaining = count;
    while (remaining > 0) {
      const offset = this.#bits & 7;
      const take = Math.min(8 - offset, remaining);
      const index = this.#bits >>> 3;
      const chunk = (rest & ((1 << take) - 1)) << offset;
      this.#bytes[index] = (this.#bytes[index] ?? 0) | chunk;
      rest >>>= take;
      remaining -= take;
      this.#bits += take;
    }
  }

  bool(value: boolean): void {
    this.bits(value ? 1 : 0, 1);
  }

  /** Whole number from 0 to 2^53 - 1, using one byte per 7 significant bits. */
  varuint(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`Not a varuint: ${value}`);
    let rest = value;
    while (rest >= 128) {
      this.bits((rest % 128) | 128, 8);
      rest = Math.floor(rest / 128);
    }
    this.bits(rest, 8);
  }

  float(value: number, size: 16 | 32 | 64): void {
    if (!Number.isFinite(value)) throw new RangeError(`Not a finite number: ${value}`);
    if (size === 16) scratch.setFloat16(0, value);
    else if (size === 32) scratch.setFloat32(0, value);
    else scratch.setFloat64(0, value);
    for (let i = 0; i < size / 8; i++) this.bits(scratch.getUint8(i), 8);
  }

  /** Raw bytes, starting at the next byte boundary. */
  bytes(value: Uint8Array): void {
    this.#bits = (this.#bits + 7) & ~7;
    this.#reserve(value.length * 8);
    this.#bytes.set(value, this.#bits >>> 3);
    this.#bits += value.length * 8;
  }

  finish(): Uint8Array<ArrayBuffer> {
    return this.#bytes.slice(0, (this.#bits + 7) >>> 3);
  }

  #reserve(bits: number): void {
    const needed = (this.#bits + bits + 7) >>> 3;
    if (needed <= this.#bytes.length) return;
    const grown = new Uint8Array(Math.max(needed, this.#bytes.length * 2));
    grown.set(this.#bytes);
    this.#bytes = grown;
  }
}

/** Reads what BitWriter wrote. Every method throws DecodeError instead of reading past the end. */
export class BitReader {
  readonly #bytes: Uint8Array;
  #bits = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  bits(count: number): number {
    this.#require(count);
    let value = 0;
    let done = 0;
    while (done < count) {
      const offset = this.#bits & 7;
      const take = Math.min(8 - offset, count - done);
      const chunk = ((this.#bytes[this.#bits >>> 3] ?? 0) >>> offset) & ((1 << take) - 1);
      value += chunk * 2 ** done;
      done += take;
      this.#bits += take;
    }
    return value;
  }

  bool(): boolean {
    return this.bits(1) === 1;
  }

  varuint(): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = this.bits(8);
      value += (byte & 127) * scale;
      if (!Number.isSafeInteger(value)) throw new DecodeError('varuint too large');
      if (byte < 128) return value;
      if (scale > 2 ** 49) throw new DecodeError('varuint too long');
    }
  }

  float(size: 16 | 32 | 64): number {
    for (let i = 0; i < size / 8; i++) scratch.setUint8(i, this.bits(8));
    const value =
      size === 16
        ? scratch.getFloat16(0)
        : size === 32
          ? scratch.getFloat32(0)
          : scratch.getFloat64(0);
    // NaN and Infinity spread through a simulation, so they never get in.
    if (!Number.isFinite(value)) throw new DecodeError('number is not finite');
    return value;
  }

  bytes(length: number): Uint8Array<ArrayBuffer> {
    this.#bits = (this.#bits + 7) & ~7;
    this.#require(length * 8);
    const start = this.#bits >>> 3;
    this.#bits += length * 8;
    // Copies: Node's Buffer.slice would alias the receive buffer.
    return new Uint8Array(this.#bytes.subarray(start, start + length));
  }

  /** Call after the last read: leftover bytes mean that the two sides disagree on the format. */
  end(): void {
    if (this.#bytes.length !== (this.#bits + 7) >>> 3) throw new DecodeError('trailing data');
  }

  #require(count: number): void {
    if (this.#bits + count > this.#bytes.length * 8) throw new DecodeError('unexpected end');
  }
}
