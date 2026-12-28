export interface PlayOptions {
  /** 0 to 1. */
  volume?: number;
  /** -1 (left) to 1 (right). */
  pan?: number;
  /** Varies the pitch by up to this fraction, so that repeated sounds differ. */
  vary?: number;
}

/** Plays loaded sounds. Browsers stay silent until the player first clicks or presses a key. */
export class Sounds<Name extends string> {
  readonly #buffers: Record<Name, AudioBuffer>;
  readonly #context = new AudioContext();
  readonly #output = this.#context.createGain();
  readonly #loops = new Map<Name, GainNode>();
  /** When each sound last started: several at once would only be louder, not better. */
  readonly #playedAt = new Map<Name, number>();

  constructor(buffers: Record<Name, AudioBuffer>) {
    this.#buffers = buffers;
    this.#output.connect(this.#context.destination);
    for (const event of ['pointerdown', 'keydown'] as const) {
      addEventListener(event, () => void this.#context.resume());
    }
  }

  get muted(): boolean {
    return this.#output.gain.value === 0;
  }

  set muted(muted: boolean) {
    this.#output.gain.value = muted ? 0 : 1;
  }

  play(name: Name, { volume = 1, pan = 0, vary = 0.1 }: PlayOptions = {}): void {
    const now = this.#context.currentTime;
    if (this.#context.state !== 'running') return; // or it would all play at once later
    if (now - (this.#playedAt.get(name) ?? -1) < 0.04) return;
    this.#playedAt.set(name, now);

    const source = this.#context.createBufferSource();
    source.buffer = this.#buffers[name];
    source.playbackRate.value = 1 + (Math.random() * 2 - 1) * vary;
    const gain = this.#context.createGain();
    gain.gain.value = volume;
    const panner = this.#context.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(gain).connect(panner).connect(this.#output);
    source.start();
  }

  /** Keeps a sound running in the background and changes its volume smoothly. */
  loop(name: Name, volume: number): void {
    let gain = this.#loops.get(name);
    if (!gain) {
      if (volume === 0) return;
      gain = this.#context.createGain();
      gain.gain.value = 0;
      const source = this.#context.createBufferSource();
      source.buffer = this.#buffers[name];
      source.loop = true;
      source.connect(gain).connect(this.#output);
      source.start();
      this.#loops.set(name, gain);
    }
    gain.gain.setTargetAtTime(volume, this.#context.currentTime, 0.2);
  }
}
