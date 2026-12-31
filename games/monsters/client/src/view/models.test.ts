import { readFile } from 'node:fs/promises';
import {
  AnimatedModel,
  type AssetTypes,
  asset,
  GUTS,
  getPart,
  HEAD,
  loadAssets,
  retarget,
  TRAMPLED,
} from '@peer/engine';
import { Texture } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import cast from '../../../assets/cast.json' with { type: 'json' };
import { type Cause, LOOKS } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { MONSTERS, VILLAGERS } from '../names.ts';
import { comeApart, endOf } from './deaths.ts';
import { buildVillage } from './village.ts';

// The scripts in /assets and the game have to agree on these names.
const PEOPLE = [
  ...MONSTERS.map((_, i) => `people/monster_${i}`),
  ...VILLAGERS.map((_, i) => `people/villager_${i}`),
];
const THINGS = ['village', 'gore', 'ichor', 'people/moves'];
let models: Record<string, AssetTypes['model']>;

beforeAll(async () => {
  vi.stubGlobal('self', globalThis); // which the glTF loader expects
  const folder = new URL('../../public/media/', import.meta.url);
  vi.stubGlobal('fetch', async (url: string) => new Response(await readFile(new URL(url, folder))));
  models = await loadAssets(
    Object.fromEntries([...PEOPLE, ...THINGS].map((name) => [name, asset.model(`${name}.glb`)])),
  );
});
afterAll(() => vi.unstubAllGlobals());

const model = (name: string) => {
  const found = models[name];
  if (!found) throw new Error(`No model "${name}"`);
  return found;
};
const figureOf = (name: string) =>
  new AnimatedModel(retarget(model(name), model('people/moves'), 'hips'), { waist: 'spine' });

test('the cast of the designer is who can turn up', () => {
  expect(VILLAGERS).toHaveLength(LOOKS);
  const { folder, characters } = cast;
  expect(Object.keys(characters).map((id) => `${folder}/${id}`)).toEqual(PEOPLE);
  const names = Object.values(characters).map(({ name }) => name);
  expect(names).toEqual([...MONSTERS, ...VILLAGERS]);
});

test('all clips fit everybody', () => {
  expect(model('people/moves').animations.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      ...['walk', 'run', 'panic', 'dead', 'vomit', 'fists', 'fork', 'torch', 'club', 'jump'],
      ...['loom', 'lumber', 'carry_loom', 'carry_lumber', 'smash', 'throw', 'grab', 'tear', 'rip'],
      'hurl',
      ...['slam', 'land', 'punch1', 'punch2', 'swing', 'stab', 'hit', 'down', 'held', 'thrown'],
    ]),
  );
  for (const name of PEOPLE) {
    const figure = figureOf(name);
    figure.pose('dead', 1);
    figure.update(1);
    for (const part of ['hand_L', 'hand_R', 'head', 'spine']) figure.part(part);
    expect(figure.part('hips').position.y).toBeLessThan(0.5);
  }
});

test('monsters are much taller than the mob', () => {
  const hips = (name: string) => figureOf(name).part('hips').position.y;
  const [monsters, villagers] = [PEOPLE.slice(0, 4).map(hips), PEOPLE.slice(4).map(hips)];
  expect(Math.min(...monsters)).toBeGreaterThan(Math.max(...villagers));
});

test('all weapons exist', () => {
  for (const name of ['pitchfork', 'club', 'torch']) getPart(model('village'), name);
});

test('the street has everything that belongs there', () => {
  const [grass, cobbles] = [new Texture(), new Texture()];
  const { object, chimneys } = buildVillage({
    village: model('village'),
    ...{ grass, cobbles },
  } as unknown as GameAssets);
  expect(object.children.length).toBeGreaterThan(50);
  // Smoke comes from above the roofs.
  expect(Math.min(...chimneys.map(({ y }) => y))).toBeGreaterThan(5);
});

test('everybody is full of what comes out, whatever they die of', () => {
  const causes: Cause[] = [
    ...([
      'none',
      'punch',
      'smash',
      'slam',
      'club',
      'pitchfork',
      'impaled',
      'torch',
      'burn',
    ] as const),
    ...(['thrown', 'bowled', 'torn', 'armless', 'legless'] as const),
  ];
  const figure = figureOf('people/villager_0');
  const inside = new Set([...HEAD, ...GUTS, ...(TRAMPLED.spills ?? []), 'stump', 'carrot']);
  for (let id = 0; id < 12; id++) {
    for (const wounds of [comeApart(id), ...causes.map((cause) => endOf(cause, id))]) {
      for (const bone of wounds.off) figure.part(bone);
      for (const bit of wounds.spills ?? []) inside.add(bit);
    }
  }
  // The engine makes the ropes: they are soft.
  inside.delete('gut_rope');
  for (const name of inside) for (const kind of ['gore', 'ichor']) getPart(model(kind), name);
});
