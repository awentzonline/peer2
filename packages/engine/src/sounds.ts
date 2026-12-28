export interface PlayOptions {
  /** 0 to 1. */
  volume?: number;
  /** -1 (left) to 1 (right). */
  pan?: number;
  /** Varies the pitch by up to this fraction, so that repeated sounds differ. */
  vary?: number;
}

export interface LoopOptions {
  /** 0 to 1. */
  volume: number;
  /** Speed and pitch; 1 is as recorded. */
  rate?: number;
  pan?: number;
}

interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

/** Plays loaded sounds. Browsers stay silent until the player first clicks or presses a key. */
export class Sounds<Name extends string> {
  readonly #buffers: Record<Name, AudioBuffer>;
  readonly #context = new AudioContext();
  readonly #output = this.#context.createGain();
  readonly #loops = new Map<string, Loop>();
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

  /**
   * Keeps a sound running, and changes it smoothly. The same sound can run several times under
   * different keys, such as one engine per car.
   */
  loop(name: Name, { volume, rate = 1, pan = 0 }: LoopOptions, key: string | number = ''): void {
    const id = `${name}/${key}`;
    let loop = this.#loops.get(id);
    if (!loop) {
      if (volume === 0) return;
      loop = this.#startLoop(name, rate);
      this.#loops.set(id, loop);
    }
    const now = this.#context.currentTime;
    loop.gain.gain.setTargetAtTime(volume, now, 0.1);
    loop.source.playbackRate.setTargetAtTime(rate, now, 0.06);
    loop.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.1);
  }

  #startLoop(name: Name, rate: number): Loop {
    const gain = this.#context.createGain();
    gain.gain.value = 0;
    const panner = this.#context.createStereoPanner();
    const source = this.#context.createBufferSource();
    source.buffer = this.#buffers[name];
    source.loop = true;
    source.playbackRate.value = rate;
    source.connect(gain).connect(panner).connect(this.#output);
    source.start();
    return { source, gain, panner };
  }
}
