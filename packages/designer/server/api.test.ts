import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Cast, Traits } from '../protocol.ts';
import { createApi } from './api.ts';
import { Refusal } from './cast.ts';

const CAST: Cast = {
  generator: 'human',
  folder: 'people',
  characters: { hero_0: { name: 'Ann', traits: { fat: 0.1234567890123 } } },
};
let games: string;
let server: Server;
let base: string;

/** Stands in for Blender: the model is its traits, and nobody can be fatter than 1. */
const workshop = {
  describe: async () => ({ traits: [], leanings: [], root: 'hips', face: 'eyes' }),
  random: async (seed: number): Promise<Traits> => ({ seed }),
  async make(traits: Traits, path: string) {
    if (Number(traits.fat) > 1) throw new Refusal('Too fat');
    await writeFile(path, JSON.stringify(traits));
  },
  close() {},
};

beforeEach(async () => {
  games = await mkdtemp(join(tmpdir(), 'designer-test-'));
  await mkdir(join(games, 'quest/assets'), { recursive: true });
  await mkdir(join(games, 'castless/assets'), { recursive: true });
  await writeFile(join(games, 'quest/assets/cast.json'), JSON.stringify(CAST));
  const api = createApi({ games, tools: '', openWorkshop: () => workshop });
  server = createServer((request, response) => void api.handle(request, response));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
});
afterEach(async () => {
  server.close();
  await rm(games, { recursive: true });
});

const send = (path: string, method = 'GET', body?: unknown, type = 'application/json') =>
  fetch(base + path, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': type } }),
  });
const castNow = async (): Promise<Cast> =>
  JSON.parse(await readFile(join(games, 'quest/assets/cast.json'), 'utf8'));
const media = () => join(games, 'quest/client/public/media/people');

test('only games with a cast are listed', async () => {
  expect(await (await send('')).json()).toEqual(['quest']);
  expect((await send('castless/cast')).status).toBe(404);
});

test('a saved character is in the cast and in the media, and others stay as they are', async () => {
  const bob = { name: 'Bob', traits: { fat: 1, vest: null } };
  expect((await send('quest/characters/hero_1', 'PUT', bob)).status).toBe(200);
  expect((await castNow()).characters).toEqual({ ...CAST.characters, hero_1: bob });
  expect(await (await send('quest/media/people/hero_1.glb')).json()).toEqual(bob.traits);
});

test('a character that is saved again keeps its detail', async () => {
  const fine = { name: 'Ann', traits: {}, detail: 'full' };
  await writeFile(
    join(games, 'quest/assets/cast.json'),
    JSON.stringify({ ...CAST, characters: { hero_0: fine } }),
  );
  await send('quest/characters/hero_0', 'PUT', { name: 'Anna', traits: {} });
  expect((await castNow()).characters.hero_0).toEqual({ ...fine, name: 'Anna' });
});

test('characters saved at the same moment do not overwrite each other', async () => {
  const ids = Array.from({ length: 8 }, (_, i) => `hero_${i}`);
  await Promise.all(
    ids.map((id) => send(`quest/characters/${id}`, 'PUT', { name: id, traits: {} })),
  );
  expect(Object.keys((await castNow()).characters).sort()).toEqual(ids);
});

test('who cannot be made changes nothing', async () => {
  const answer = await send('quest/characters/hero_0', 'PUT', { name: 'Ann', traits: { fat: 2 } });
  expect(answer.status).toBe(400);
  expect(await answer.json()).toEqual({ error: 'Too fat' });
  expect(await castNow()).toEqual(CAST);
});

test('a removed character is gone from both', async () => {
  await send('quest/characters/hero_1', 'PUT', { name: 'Bob', traits: {} });
  expect(await readdir(media())).toEqual(['hero_1.glb']);
  expect((await send('quest/characters/hero_1', 'DELETE')).status).toBe(200);
  expect(await readdir(media())).toEqual([]);
  expect(await castNow()).toEqual(CAST);
});

test('nothing outside of the media can be read or written', async () => {
  for (const path of ['..%2f..%2f..%2fassets%2fcast.json', '%2fetc%2fpasswd']) {
    expect((await send(`quest/media/${path}`)).status, path).toBe(404);
  }
  for (const id of ['..%2fhero', 'Hero', '', '__proto__']) {
    const answer = await send(`quest/characters/${id}`, 'PUT', { name: 'Eve', traits: {} });
    expect(answer.status, id).toBe(400);
  }
});

test('pages of other sites cannot change anything', async () => {
  const eve = { name: 'Eve', traits: {} };
  expect((await send('quest/characters/hero_0', 'PUT', eve, 'text/plain')).status).toBe(415);
});
