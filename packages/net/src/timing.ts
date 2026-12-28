/** Keeps the latest samples and answers "what is a typical bad case?". */
export class RecentSamples {
  readonly #size: number;
  #samples: number[] = [];

  constructor(size: number) {
    this.#size = size;
  }

  get count(): number {
    return this.#samples.length;
  }

  add(sample: number): void {
    this.#samples.push(sample);
    if (this.#samples.length > this.#size) this.#samples.shift();
  }

  /** The value that a `fraction` (0 to 1) of the samples lie below. Ignores rare outliers. */
  percentile(fraction: number): number {
    const sorted = this.#samples.toSorted((a, b) => a - b);
    return sorted[Math.floor(fraction * (sorted.length - 1))] ?? 0;
  }

  clear(): void {
    this.#samples = [];
  }
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));
