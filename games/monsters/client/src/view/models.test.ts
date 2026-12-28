import { readFile } from 'node:fs/promises';
import { AnimatedModel, type AssetTypes, asset, getPart, loadAssets } from '@peer/engine';
import { afterAll, beforeAll, test, vi } from 'vitest';

// The scripts in /assets and the game have to agree on these names.
const file = (name: string) => asset.model(`${name}.glb`);
let models: Record<'monster' | 'farmer' | 'smith' | 'widow' | 'weapons', AssetTypes['model']>;

beforeAll(async () => {
  vi.stubGlobal('self', globalThis); // which the glTF loader expects
  const folder = new URL('../../public/media/', import.meta.url);
  vi.stubGlobal('fetch', async (url: string) => new Response(await readFile(new URL(url, folder))));
  models = await loadAssets({
    monster: file('monster'),
    farmer: file('farmer'),
    smith: file('smith'),
    widow: file('widow'),
    weapons: file('weapons'),
  });
});
afterAll(() => vi.unstubAllGlobals());

const common = ['idle', 'walk', 'punch1', 'swing', 'stab', 'hit', 'down', 'ko'];
test.each([
  [
    'monster',
    ['carry_idle', 'carry_walk', 'punch2', 'smash', 'grab', 'throw', 'jump', 'slam', 'land'],
  ],
  ['farmer', ['panic', 'held', 'thrown']],
  ['smith', ['panic', 'held', 'thrown']],
  ['widow', ['panic', 'held', 'thrown']],
] as const)('%s has every clip and a hand for weapons', (name, clips) => {
  const model = new AnimatedModel(models[name]);
  for (const clip of [...common, ...clips]) model.pose(clip, 0.4);
  model.part('hand_R');
});

test('all weapons exist', () => {
  for (const name of ['pitchfork', 'club', 'torch']) getPart(models.weapons, name);
});
