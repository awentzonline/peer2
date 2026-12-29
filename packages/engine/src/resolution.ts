const TARGET_MS = 1000 / 60;
/** Measured frame times vary a little even when everything is fine. */
const TOLERANCE = 1.12;
const SAMPLE_MS = 500;
/** A frame this long was a hiccup, such as a hidden page, and says nothing about the GPU. */
const HICCUP_MS = 250;
const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 80_000;
const FIRST_DOUBT_MS = 10_000;
const LONGEST_DOUBT_MS = 320_000;

/**
 * Chooses how many pixels to draw so that the game stays at 60 frames per second: fewer as soon
 * as frames take too long, and more again, carefully, when there seems to be room.
 */
export class AdaptiveResolution {
  /** Pixels to draw per CSS pixel, in each direction. */
  ratio: number;
  /** How long a frame should take: longer when the frame rate is limited on purpose. */
  targetMs = TARGET_MS;
  readonly #max: number;
  readonly #min: number;
  #frames = 0;
  #elapsed = 0;
  #sinceChange = 0;
  #retryMs = FIRST_RETRY_MS;
  /** Set while trying a higher resolution: what to go back to. */
  #fallback: number | undefined;
  /** The frame time at the highest resolution, to see whether fewer pixels help at all. */
  #msAtMax: number | undefined;
  /** Set while fewer pixels do not seem to help: the frame time that there was with the fewest. */
  #msAtMin: number | undefined;
  #compared = false;
  /** How long to believe in that, or in the opposite, before trying again. */
  #doubtMs = FIRST_DOUBT_MS;
  #pixelsMatter = false;

  constructor(max: number, min = Math.min(1, max)) {
    this.#max = max;
    this.#min = min;
    this.ratio = max;
  }

  /** Call for every frame with the time since the last one. Returns whether `ratio` changed. */
  frame(ms: number): boolean {
    if (ms > HICCUP_MS) return false;
    this.#frames++;
    this.#elapsed += ms;
    if (this.#elapsed < SAMPLE_MS) return false;
    const average = this.#elapsed / this.#frames;
    this.#sinceChange += this.#elapsed;
    this.#frames = this.#elapsed = 0;

    const slow = average > this.targetMs * TOLERANCE;
    if (this.#msAtMin !== undefined) {
      if (slow && this.#isStillUseless(average, this.#msAtMin)) return false;
      if (!slow) this.#doubtMs = FIRST_DOUBT_MS;
      this.#msAtMin = undefined;
      if (this.#pixelsMatter) return this.#set(this.#min);
    }
    if (slow) return this.#lower(average);
    if (this.#sinceChange < this.#retryMs) return false;
    if (this.#fallback !== undefined) {
      this.#fallback = undefined; // the last increase has proven itself
      this.#retryMs = FIRST_RETRY_MS;
    }
    if (this.ratio >= this.#max) return false;
    this.#fallback = this.ratio;
    return this.#set(this.ratio * 1.15);
  }

  #lower(average: number): boolean {
    if (this.#fallback !== undefined) {
      // Too much after all. Wait longer before trying again.
      this.#retryMs = Math.min(LONGEST_RETRY_MS, this.#retryMs * 2);
      const { ratio } = this;
      const fallback = this.#fallback;
      this.#fallback = undefined;
      if (fallback < ratio) return this.#set(fallback);
    }
    if (this.ratio === this.#max) this.#msAtMax = average;
    if (this.ratio > this.#min) {
      // The time is roughly proportional to the number of pixels, the square of the ratio.
      const scale = Math.sqrt(this.targetMs / average);
      return this.#set(this.ratio * Math.max(0.6, Math.min(0.93, scale)));
    }
    // Something else is slow, or the browser limits the frame rate: then rather look sharp.
    if (this.#msAtMax === undefined || average < this.#msAtMax * 0.85) return false;
    if (this.#pixelsMatter && this.#sinceChange < this.#doubtMs) return false;
    this.#msAtMin = average;
    this.#compared = this.#pixelsMatter = false;
    return this.#set(this.#max);
  }

  /** Whatever was slow may have been over soon, and then all these pixels are what is slow. */
  #isStillUseless(average: number, msAtMin: number): boolean {
    if (!this.#compared) {
      this.#compared = true;
      this.#pixelsMatter = average > msAtMin * 1.15;
      if (this.#pixelsMatter) this.#doubtMs = Math.min(LONGEST_DOUBT_MS, this.#doubtMs * 2);
      return !this.#pixelsMatter;
    }
    if (average < msAtMin * 0.85) return false;
    if (this.#sinceChange < this.#doubtMs) return true;
    this.#doubtMs = Math.min(LONGEST_DOUBT_MS, this.#doubtMs * 2);
    return false;
  }

  #set(ratio: number): boolean {
    this.#sinceChange = 0;
    this.ratio = Math.max(this.#min, Math.min(this.#max, ratio));
    return true;
  }
}
