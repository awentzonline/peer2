const SAMPLE_MS = 500;
/** Fewer than 50 frames per second. */
const SLOW_MS = 20;
/** Longer than the resolution takes to adapt, and than a crowded moment lasts. */
const PATIENCE_MS = 10_000;
/** A frame this long was a pause, such as a hidden page. */
const PAUSE_MS = 1000;

/** Finds out whether a computer cannot keep up for good, rather than for a moment. */
export class Slowness {
  #frames = 0;
  #elapsed = 0;
  #slowFor = 0;

  /** Call for every frame with the time since the last one. Returns whether it stays slow. */
  frame(ms: number): boolean {
    if (ms > PAUSE_MS) return false;
    this.#frames++;
    this.#elapsed += ms;
    if (this.#elapsed < SAMPLE_MS) return false;
    const slow = this.#elapsed / this.#frames > SLOW_MS;
    // A good moment in between does not mean that it is over.
    this.#slowFor = Math.max(0, this.#slowFor + (slow ? this.#elapsed : -this.#elapsed));
    this.#frames = this.#elapsed = 0;
    return this.#slowFor >= PATIENCE_MS;
  }
}
