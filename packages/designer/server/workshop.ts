import { type ChildProcess, spawn } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Generator, Traits } from '../protocol.ts';
import { Refusal } from './cast.ts';

const BLENDER = process.env.BLENDER ?? '/Applications/Blender.app/Contents/MacOS/Blender';
const MARK = 'WORKSHOP ';

interface Waiting {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

/**
 * A Blender in the background that makes characters with one generator: see workshop.py. It starts
 * with the first request, and again when a script has changed.
 */
export class Workshop {
  readonly #tools: string;
  readonly #lib: string;
  readonly #generator: string;
  readonly #waiting = new Map<number, Waiting>();
  #blender: ChildProcess | undefined;
  #startedAt = 0;
  #count = 0;
  #output: string[] = [];

  /** `tools` has workshop.py, `lib` the scripts of the game itself. */
  constructor(tools: string, lib: string, generator: string) {
    this.#tools = tools;
    this.#lib = lib;
    this.#generator = generator;
  }

  describe(): Promise<Generator> {
    return this.#ask({ do: 'describe' }) as Promise<Generator>;
  }

  random(seed: number, leanings: Record<string, boolean>): Promise<Traits> {
    return this.#ask({ do: 'random', seed, leanings }) as Promise<Traits>;
  }

  async make(traits: Traits, path: string, detail?: string): Promise<void> {
    await this.#ask({ do: 'make', traits, path, detail });
  }

  close(): void {
    this.#blender?.kill();
    this.#blender = undefined;
  }

  async #ask(request: object): Promise<unknown> {
    // Not while it works for somebody else.
    if (this.#blender && this.#waiting.size === 0 && (await this.#isOutdated())) this.close();
    this.#blender ??= this.#start();
    const { stdin } = this.#blender;
    const id = ++this.#count;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      stdin?.write(`${JSON.stringify({ id, ...request })}\n`);
    });
  }

  async #isOutdated(): Promise<boolean> {
    const times = [this.#tools, this.#lib].map(async (folder) => {
      const names = await readdir(folder).catch(() => []);
      const scripts = names.filter((name) => name.endsWith('.py'));
      const files = await Promise.all(scripts.map((name) => stat(join(folder, name))));
      return files.map(({ mtimeMs }) => mtimeMs);
    });
    return Math.max(...(await Promise.all(times)).flat()) > this.#startedAt;
  }

  #start(): ChildProcess {
    this.#startedAt = Date.now();
    this.#output = [];
    const script = join(this.#tools, 'workshop.py');
    const options = ['--background', '--factory-startup', '--python-use-system-env'];
    const blender = spawn(
      BLENDER,
      [...options, '--python-exit-code', '1', '--python', script, '--', this.#generator],
      {
        env: {
          ...process.env,
          PYTHONPATH: `${this.#tools}:${this.#lib}`,
          PYTHONDONTWRITEBYTECODE: '1',
        },
      },
    );
    const fail = (reason: string) => {
      if (this.#blender !== blender) return;
      this.#blender = undefined;
      for (const { reject } of this.#waiting.values()) reject(new Refusal(reason, 503));
      this.#waiting.clear();
    };
    blender.on('error', () => {
      fail(`Blender does not start. It should be at ${BLENDER}; set BLENDER if it is elsewhere.`);
    });
    blender.on('exit', () => fail(`Blender has stopped:\n${this.#output.join('\n')}`));
    blender.stdin.on('error', () => {}); // it is gone, which `exit` reports
    for (const stream of [blender.stdout, blender.stderr]) {
      createInterface(stream).on('line', (line) => {
        if (line.startsWith(MARK)) this.#hear(line.slice(MARK.length));
        else if (line) this.#output = [...this.#output.slice(-11), line];
      });
    }
    return blender;
  }

  #hear(line: string): void {
    const { id, result, error } = JSON.parse(line);
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (error === undefined) waiting?.resolve(result);
    else waiting?.reject(new Refusal(error));
  }
}
