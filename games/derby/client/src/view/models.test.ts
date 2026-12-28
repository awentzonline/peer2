import { readFile } from 'node:fs/promises';
import { type AssetTypes, asset, getPart, loadAssets } from '@peer/engine';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { PANELS } from '../../../rules/index.ts';

// The scripts in /assets and the game have to agree on these names.
let models: Record<'car' | 'stadium', AssetTypes['model']>;

beforeAll(async () => {
  vi.stubGlobal('self', globalThis); // which the glTF loader expects
  const folder = new URL('../../public/media/', import.meta.url);
  vi.stubGlobal('fetch', async (url: string) => new Response(await readFile(new URL(url, folder))));
  models = await loadAssets({ car: asset.model('car.glb'), stadium: asset.model('stadium.glb') });
});
afterAll(() => vi.unstubAllGlobals());

test('the car has every part that can come off', () => {
  for (const name of ['shell', 'driver', 'wheel', 'hub', 'steering', ...PANELS]) {
    getPart(models.car, name);
  }
});

test('the stadium is complete', () => {
  const names = ['barrier', 'tires', 'stand', 'person', 'floodlight', 'gate', 'container'];
  for (const name of names) getPart(models.stadium, name);
});
