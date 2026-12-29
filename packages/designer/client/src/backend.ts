import { type AssetTypes, asset, loadAssets } from '@peer/engine';
import type { Cast, Character, Generator, Traits } from '../../protocol.ts';

type Model = AssetTypes['model'];

async function request(path: string, method = 'GET', body?: unknown): Promise<Response> {
  const response = await fetch(`/api/${path}`, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

const json = async <T>(path: string, method?: string, body?: unknown): Promise<T> =>
  (await request(path, method, body)).json();

async function load(url: string): Promise<Model> {
  return (await loadAssets({ model: asset.model(url) })).model;
}

export const listGames = (): Promise<string[]> => json('');

/** What the server does for one game. */
export class Backend {
  readonly #game: string;

  constructor(game: string) {
    this.#game = encodeURIComponent(game);
  }

  cast(): Promise<Cast> {
    return json(`${this.#game}/cast`);
  }

  generator(): Promise<Generator> {
    return json(`${this.#game}/generator`);
  }

  random(seed: number, leanings: Record<string, boolean>): Promise<Traits> {
    return json(`${this.#game}/random`, 'POST', { seed, leanings });
  }

  /** A model as the game has it. */
  media(file: string): Promise<Model> {
    return load(`/api/${this.#game}/media/${file}`);
  }

  /** A model that is not in the game yet. */
  async make(traits: Traits): Promise<Model> {
    const response = await request(`${this.#game}/make`, 'POST', traits);
    const url = URL.createObjectURL(await response.blob());
    try {
      return await load(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async save(id: string, character: Character): Promise<void> {
    await request(`${this.#game}/characters/${id}`, 'PUT', character);
  }

  async remove(id: string): Promise<void> {
    await request(`${this.#game}/characters/${id}`, 'DELETE');
  }
}
