import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { games } from './games.ts';

test('every game has a server and a poster', () => {
  const folders = readdirSync(new URL('../games', import.meta.url), { withFileTypes: true });
  const all = folders.filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const page = readFileSync(new URL('./client/index.html', import.meta.url), 'utf8');
  const posters = [...page.matchAll(/href="\.\/(\w+)\/"/g)].map(([, name]) => name);
  expect(posters.toSorted()).toEqual(all.toSorted());
  expect(Object.keys(games).toSorted()).toEqual(all.map((name) => `/${name}`).toSorted());
});
