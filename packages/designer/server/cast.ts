import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { type Cast, type Character, ID, type Traits } from '../protocol.ts';

/** A request that cannot be done, with an answer for the person who made it. */
export class Refusal extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A game that has a cast, by its folder. */
export class Casting {
  readonly game: string;
  readonly media: string;
  readonly #file: string;
  #last: Promise<unknown> = Promise.resolve();

  constructor(game: string) {
    this.game = game;
    this.media = join(game, 'client/public/media');
    this.#file = join(game, 'assets/cast.json');
  }

  async read(): Promise<Cast> {
    return checkCast(JSON.parse(await readFile(this.#file, 'utf8')));
  }

  /** Changes the file as it is now, as somebody could have edited it since it was read. */
  change(edit: (cast: Cast) => void): Promise<void> {
    const change = this.#last.then(async () => {
      const cast = await this.read();
      edit(cast);
      // In one step, so that nobody ever finds half a file.
      await writeFile(`${this.#file}.new`, `${JSON.stringify(cast, null, 2)}\n`);
      await rename(`${this.#file}.new`, this.#file);
    });
    this.#last = change.catch(() => {});
    return change;
  }

  /** The path of a file for the game, which cannot be outside of its folder. */
  mediaFile(name: string): string {
    const root = resolve(this.media);
    const path = resolve(root, name);
    if (!path.startsWith(root + sep)) throw new Refusal('No such file', 404);
    return path;
  }
}

/** The names of all games in a folder that have a cast. */
export async function gamesWithCast(games: string): Promise<string[]> {
  const found = await Promise.all(
    (await readdir(games)).map(async (name) => {
      const files = await readdir(join(games, name, 'assets')).catch((): string[] => []);
      return files.includes('cast.json') ? [name] : [];
    }),
  );
  return found.flat().sort();
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Only the shape. What a trait can be is for the generator to say. */
export function checkTraits(value: unknown): Traits {
  if (!isRecord(value)) throw new Refusal('Traits are missing');
  for (const [name, trait] of Object.entries(value)) {
    if (trait !== null && !['number', 'string', 'boolean'].includes(typeof trait)) {
      throw new Refusal(`"${name}" is not a trait`);
    }
  }
  return value as Traits;
}

export function checkCharacter(value: unknown): Character {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name.trim()) {
    throw new Refusal('A character needs a name');
  }
  const { detail } = value;
  if (detail !== undefined && (typeof detail !== 'string' || !ID.test(detail))) {
    throw new Refusal('The detail has to be a word');
  }
  const character = { name: value.name.trim(), traits: checkTraits(value.traits) };
  return detail === undefined ? character : { ...character, detail };
}

export function checkId(id: string): string {
  if (!ID.test(id)) throw new Refusal('An id has only small letters, digits and _');
  return id;
}

export function checkCast(value: unknown): Cast {
  if (!isRecord(value) || !isRecord(value.characters)) throw new Refusal('cast.json is not a cast');
  const { generator, folder, moves, characters } = value;
  if (typeof generator !== 'string' || !ID.test(generator)) {
    throw new Refusal('cast.json needs a generator');
  }
  if (typeof folder !== 'string') throw new Refusal('cast.json needs a folder');
  if (moves != null && typeof moves !== 'string') throw new Refusal('moves has to be a file');
  for (const [id, character] of Object.entries(characters)) {
    checkId(id);
    checkCharacter(character);
  }
  return value as unknown as Cast;
}
