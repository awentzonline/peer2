import { readFile } from 'node:fs/promises';
import { AnimatedModel, type AssetTypes, asset, getPart, loadAssets } from '@peer/engine';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

// The scripts in /assets and the game have to agree on these names.
const PEOPLE = ['farmer', 'mother', 'smith', 'widow', 'elder', 'girl', 'boy'];
const BEASTS = ['bison', 'deer', 'rabbit', 'wolf', 'bear', 'ox'];
const RIFLE_CLIPS = ['rifle_idle', 'rifle_walk', 'rifle_run', 'aim_idle', 'work', 'dead'];
const names = [...PEOPLE, ...BEASTS, 'trailblazer', 'bandit', 'props', 'scenery'];
let models: Record<string, AssetTypes['model']>;

beforeAll(async () => {
  vi.stubGlobal('self', globalThis); // which the glTF loader expects
  const folder = new URL('../../public/media/', import.meta.url);
  vi.stubGlobal('fetch', async (url: string) => new Response(await readFile(new URL(url, folder))));
  models = await loadAssets(
    Object.fromEntries(names.map((name) => [name, asset.model(`${name}.glb`)])),
  );
});
afterAll(() => vi.unstubAllGlobals());

const model = (name: string) => {
  const found = models[name];
  if (!found) throw new Error(`No model "${name}"`);
  return found;
};
const clipsOf = (name: string) => model(name).animations.map((clip) => clip.name);

test('everybody can do what the rules let them do', () => {
  const clips = ['idle', 'walk', 'run', 'weary', 'panic', 'stab', 'sit', 'drink', 'eat', 'swept'];
  for (const name of PEOPLE) expect(clipsOf(name)).toEqual(expect.arrayContaining(clips));
  for (const name of ['trailblazer', 'bandit']) {
    expect(clipsOf(name)).toEqual(expect.arrayContaining(RIFLE_CLIPS));
    new AnimatedModel(model(name)).part('hand_R');
  }
  expect(clipsOf('trailblazer')).toEqual(
    expect.arrayContaining(['aim_walk', 'shoot', 'reload', 'strike', 'swept']),
  );
  for (const name of BEASTS) {
    expect(clipsOf(name)).toEqual(expect.arrayContaining(['idle', 'walk', 'run', 'dead']));
  }
});

test('the props and the scenery are complete', () => {
  const props = ['wagon', 'wheel_front', 'wheel_rear', 'campfire', 'flag', 'sign_good', 'sign_bad'];
  const small = ['crate', 'medicine', 'grave', 'remains', 'rifle', 'knife', 'meat'];
  for (const name of [...props, ...small]) getPart(model('props'), name);
  const plants = ['oak', 'pine', 'snowpine', 'fir', 'deadtree', 'sage', 'grass', 'cactus'];
  const stones = ['rock_grey', 'rock_red', 'bones', 'chimney_rock', 'mesa', 'peak'];
  for (const name of [...plants, ...stones, 'house', 'fort', 'arch']) {
    getPart(model('scenery'), name);
  }
});
