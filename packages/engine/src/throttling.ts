/** About a millisecond of work. Browsers may round their clocks to one, hence so many samples. */
const ROUNDS = 1_000_000;
const EVERY_MS = 125;
const SAMPLES = 20;
/** Processors also vary by a fifth or so while all is well. */
const SLOWER = 1.6;
/** One bad stretch can be another program that was busy. */
const STRETCHES = 2;

let sink = 1;

/** Always the same work, so that only the speed of the processor changes how long it takes. */
export function timeWork(): number {
  const start = performance.now();
  let x = sink;
  for (let i = 0; i < ROUNDS; i++) x = (Math.imul(x, 1664525) + i) | 0;
  sink = x;
  return performance.now() - start;
}

/**
 * Finds out that a computer has got so hot that it slows its processor down, which browsers do
 * not tell. That is some seconds before frames take too long, and before the GPU slows down as well.
 */
export class Throttling {
  readonly #timeWork: () => number;
  #sinceSample = 0;
  #samples = 0;
  #total = 0;
  #best = Number.POSITIVE_INFINITY;
  #slowStretches = 0;

  constructor(work: () => number = timeWork) {
    this.#timeWork = work;
  }

  /** Call for every frame with the time since the last one. Returns whether it is slowed down. */
  frame(ms: number): boolean {
    this.#sinceSample += ms;
    if (this.#sinceSample < EVERY_MS) return false;
    this.#sinceSample = 0;
    this.#total += this.#timeWork();
    if (++this.#samples < SAMPLES) return false;
    const total = this.#total;
    this.#samples = this.#total = 0;
    this.#best = Math.min(this.#best, total);
    this.#slowStretches = total > this.#best * SLOWER ? this.#slowStretches + 1 : 0;
    return this.#slowStretches >= STRETCHES;
  }
}
