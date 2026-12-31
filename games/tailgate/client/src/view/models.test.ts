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
import { Box3, Vector3 } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import cast from '../../../assets/cast.json' with { type: 'json' };
import { LOOKS, SPECIES, TRUCK, WHEEL } from '../../../rules/index.ts';
import { COUSINS } from '../names.ts';
import { crumple } from './crumple.ts';

// The scripts in /assets and the game have to agree on these names.
const PEOPLE = [...COUSINS.map((_, look) => `people/cousin_${look}`), 'people/driver'];
const THINGS = ['truck', 'grey', 'aliens', 'props', 'scenery', 'gore', 'slime', 'people/moves'];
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

test('the cast of the designer is who can stand on a truck', () => {
  expect(COUSINS).toHaveLength(LOOKS);
  const { folder, characters } = cast;
  expect(Object.keys(characters).map((id) => `${folder}/${id}`)).toEqual(PEOPLE);
  const names = Object.values(characters).map(({ name }) => name);
  expect(names.slice(0, LOOKS)).toEqual([...COUSINS]);
});

test('all clips fit everybody, greys included', () => {
  expect(model('people/moves').animations.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      ...['idle', 'walk', 'run', 'panic', 'eat', 'dead', 'vomit', 'cough', 'squat', 'aim', 'shoot'],
      ...['bazooka', 'bazooka_shoot', 'pistol', 'pistol_shoot', 'point', 'zap', 'drive', 'holler'],
    ]),
  );
  for (const name of [...PEOPLE, 'grey']) {
    const figure = new AnimatedModel(retarget(model(name), model('people/moves'), 'hips'), {
      waist: 'spine',
    });
    figure.pose('dead', 1);
    figure.update(1);
    for (const part of ['hand_R', 'head', 'spine']) figure.part(part);
    expect(figure.part('hips').position.y).toBeLessThan(0.5);
  }
});

test('truck and aliens are as big as the rules think', () => {
  const sizeOf = (file: string, part: string) =>
    new Box3().setFromObject(getPart(model(file), part));
  const shell = sizeOf('truck', 'shell');
  expect(shell.max.z).toBeLessThan(TRUCK.front + 0.1);
  expect(shell.max.z).toBeGreaterThan(TRUCK.front - 0.4);
  expect(Math.abs(shell.min.z - TRUCK.rear)).toBeLessThan(0.3);
  const wheel = sizeOf('truck', 'wheel');
  expect((wheel.max.y - wheel.min.y) / 2).toBeCloseTo(WHEEL.radius, 1);
  for (const species of ['saucer', 'mothership'] as const) {
    const { min, max } = sizeOf('aliens', species);
    expect(Math.abs((max.x - min.x) / 2 - SPECIES[species].halfWidth)).toBeLessThan(0.3);
  }
  const { min, max } = new Box3().setFromObject(model('grey').scene);
  expect(Math.abs(max.y - min.y - SPECIES.grey.high)).toBeLessThan(0.15);
});

test('dents push in the end that was hit, and never the floor below the crew', () => {
  const bent = (z: number, dents: { front?: number; middle?: number; rear?: number }) => {
    const point = new Vector3(0.5, 0.2, z);
    crumple(point, { front: 0, middle: 0, rear: 0, ...dents }, 2);
    return point.z;
  };
  expect(bent(2.7, {})).toBe(2.7);
  expect(bent(2.7, { front: 100 })).toBeLessThan(2.4);
  expect(bent(-2.9, { front: 100 })).toBe(-2.9);
  expect(bent(-2.9, { rear: 100 })).toBeGreaterThan(-2.75);
  expect(bent(-1.8, { rear: 100 })).toBe(-1.8);
});

test('people and aliens are full of everything that can come out', () => {
  const inside = [...HEAD, ...GUTS, ...(TRAMPLED.spills ?? []), 'steak', 'stump', 'rib'];
  // The engine makes the ropes: they are soft.
  for (const name of inside.filter((one) => one !== 'gut_rope')) {
    for (const kind of ['gore', 'slime']) getPart(model(kind), name);
  }
});
