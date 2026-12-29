import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Casting, checkCharacter, checkId, checkTraits, gamesWithCast, Refusal } from './cast.ts';
import { Workshop } from './workshop.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;
type Maker = Pick<Workshop, 'describe' | 'random' | 'make' | 'close'>;

export interface ApiOptions {
  /** The folder with the games. */
  games: string;
  /** Another way to make characters, for tests. */
  openWorkshop?: (casting: Casting, generator: string) => Maker;
  /** The folder with the scripts for Blender. */
  tools: string;
}

/** Answers everything below `/api/`. */
export function createApi({ games, tools, openWorkshop }: ApiOptions): {
  handle: Handler;
  close(): void;
} {
  const open =
    openWorkshop ??
    ((casting: Casting, generator: string) =>
      new Workshop(tools, join(casting.game, 'assets/lib'), generator));
  const castings = new Map<string, Casting>();
  const workshops = new Map<string, Maker>();

  const castingOf = async (game: string) => {
    if (!(await gamesWithCast(games)).includes(game)) throw new Refusal('No such game', 404);
    const casting = castings.get(game) ?? new Casting(join(games, game));
    castings.set(game, casting);
    return casting;
  };
  const workshopOf = async (casting: Casting) => {
    const { generator } = await casting.read();
    const key = `${casting.game} ${generator}`;
    const workshop = workshops.get(key) ?? open(casting, generator);
    workshops.set(key, workshop);
    return workshop;
  };
  /** Makes a character in a file that is gone again after `use`. */
  const making = async <T>(
    casting: Casting,
    { traits, detail }: { traits: unknown; detail?: string | undefined },
    use: (path: string) => Promise<T>,
  ) => {
    const folder = await mkdtemp(join(tmpdir(), 'designer-'));
    try {
      const path = join(folder, 'character.glb');
      await (await workshopOf(casting)).make(checkTraits(traits), path, detail);
      return await use(path);
    } finally {
      await rm(folder, { recursive: true });
    }
  };
  const modelOf = async (casting: Casting, id: string) =>
    casting.mediaFile(join((await casting.read()).folder, `${checkId(id)}.glb`));

  async function route(request: IncomingMessage): Promise<unknown> {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const [game, what, ...rest] = path.slice('/api/'.length).split('/').map(decodeURIComponent);
    const does = `${request.method} ${what ?? ''}`;
    if (!game) return gamesWithCast(games);
    const casting = await castingOf(game);
    if (does === 'GET cast') return casting.read();
    if (does === 'GET generator') return (await workshopOf(casting)).describe();
    if (does === 'GET media') {
      return readFile(casting.mediaFile(rest.join('/'))).catch(() => {
        throw new Refusal('No such file', 404);
      });
    }
    if (does === 'DELETE characters') {
      const model = await modelOf(casting, rest[0] ?? '');
      await casting.change(({ characters }) => {
        delete characters[rest[0] ?? ''];
      });
      await rm(model, { force: true });
      return null;
    }

    const body = await readJson(request);
    if (does === 'POST random') {
      const { seed, leanings } = body as { seed: unknown; leanings: unknown };
      if (!Number.isInteger(seed)) throw new Refusal('The seed has to be a whole number');
      const wishes = checkTraits(leanings) as Record<string, boolean>;
      return (await workshopOf(casting)).random(seed as number, wishes);
    }
    if (does === 'POST make') return making(casting, { traits: body }, (file) => readFile(file));
    if (does === 'PUT characters') {
      const id = checkId(rest[0] ?? '');
      const { detail } = (await casting.read()).characters[id] ?? {};
      // The page does not know about the detail, which is set in the file.
      const character = checkCharacter({ ...(detail ? { detail } : {}), ...(body as object) });
      const model = await modelOf(casting, id);
      // The model first: what cannot be made does not get into the cast.
      await making(casting, character, async (file) => {
        await mkdir(dirname(model), { recursive: true });
        await copyFile(file, model);
        await casting.change(({ characters }) => {
          characters[id] = character;
        });
      });
      return null;
    }
    throw new Refusal('There is nothing here', 404);
  }

  return {
    async handle(request, response) {
      try {
        const result = await route(request);
        const isFile = Buffer.isBuffer(result);
        response.setHeader('content-type', isFile ? 'model/gltf-binary' : 'application/json');
        response.setHeader('cache-control', 'no-store');
        response.end(isFile ? result : JSON.stringify(result));
      } catch (cause) {
        const refusal = cause instanceof Refusal ? cause : undefined;
        if (!refusal) console.error(cause);
        response.statusCode = refusal?.status ?? 500;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ error: refusal?.message ?? String(cause) }));
      }
    },
    close: () => {
      for (const workshop of workshops.values()) workshop.close();
    },
  };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  // Pages of other sites can send forms and plain text here, but not this.
  if (request.headers['content-type'] !== 'application/json') throw new Refusal('Send JSON', 415);
  let text = '';
  for await (const chunk of request.setEncoding('utf8')) {
    text += chunk;
    if (text.length > 100_000) throw new Refusal('Too long', 413);
  }
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null) return value;
  } catch {}
  throw new Refusal('This is not JSON');
}
