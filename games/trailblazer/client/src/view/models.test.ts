import { readFile } from 'node:fs/promises';
import { AnimatedModel, type AssetTypes, asset, getPart, loadAssets, retarget } from '@peer/engine';
import { Box3 } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { PIONEERS } from '../../../rules/index.ts';
import { PARTY } from '../names.ts';

// The scripts in /assets and the game have to agree on these names.
const crowd = (kind: string, count: number) =>
  Array.from({ length: count }, (_, i) => `people/${kind}_${i}`);
const PEOPLE = [...crowd('pioneer', PARTY.length), ...crowd('scout', 6), ...crowd('bandit', 3)];
const BEASTS = ['bison', 'deer', 'rabbit', 'wolf', 'bear', 'ox'];
const names = [...PEOPLE, ...BEASTS, 'snake', 'people/moves', 'props', 'scenery', 'gore'];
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
  const clips = [
    ...['idle', 'walk', 'run', 'weary', 'panic', 'stalk', 'stab', 'sit', 'drink', 'eat', 'work'],
    ...[
      'swept',
      'dead',
      'vomit',
      'cough',
      'squat',
      'rifle_idle',
      'rifle_walk',
      'rifle_run',
      'aim_idle',
    ],
    ...['aim_walk', 'shoot', 'reload', 'strike'],
  ];
  expect(clipsOf('people/moves')).toEqual(expect.arrayContaining(clips));
  for (const name of BEASTS) {
    expect(clipsOf(name)).toEqual(expect.arrayContaining(['idle', 'walk', 'run', 'dead']));
  }
  for (const name of ['wolf', 'bear', 'snake']) expect(clipsOf(name)).toContain('attack');
  expect(clipsOf('snake')).toEqual(expect.arrayContaining(['idle', 'dead']));
});

test('there is somebody for every place in the party, whom all clips fit', () => {
  expect(PARTY).toHaveLength(PIONEERS);
  for (const name of PEOPLE) {
    const person = retarget(model(name), model('people/moves'), 'hips');
    const figure = new AnimatedModel(person);
    figure.part('hand_R');
    const own = model(name).scene.getObjectByName('hips')?.position.y ?? 0;
    figure.pose('idle', 0);
    figure.update(1);
    expect(figure.part('hips').position.y).toBeCloseTo(own);
  }
});

test('limbs come off once, whole, and with nothing else on them', () => {
  const person = retarget(model('people/pioneer_0'), model('people/moves'), 'hips');
  const figure = new AnimatedModel(person);
  const arm = figure.sever('arm_L');
  arm?.geometry.computeBoundingBox();
  const { min, max } = arm?.geometry.boundingBox ?? new Box3();
  expect(max.y - min.y).toBeGreaterThan(0.6);
  expect(max.y - min.y).toBeLessThan(0.9);
  expect(max.x - min.x).toBeLessThan(0.3);
  expect(figure.sever('arm_L')).toBeUndefined();
  expect(figure.sever('head')).toBeDefined();
});

test('animals come apart as well', () => {
  for (const name of BEASTS) {
    const beast = new AnimatedModel(model(name));
    for (const bone of ['head', 'leg_FL', 'leg_BR']) {
      const count = beast.sever(bone)?.geometry.getIndex()?.count ?? 0;
      expect(count, `${name} ${bone}`).toBeGreaterThan(300);
    }
  }
});

test('the props and the scenery are complete', () => {
  const bits = ['stump', 'guts', 'gut_rope', 'eyeball', 'bone', 'ribs', 'brain', 'chunk', 'steak'];
  for (const name of [...bits, 'heart', 'tooth', 'carrot']) getPart(model('gore'), name);
  const props = ['wagon', 'wheel_front', 'wheel_rear', 'campfire', 'flag', 'sign_good', 'sign_bad'];
  const small = ['crate', 'medicine', 'grave', 'remains', 'rifle', 'knife', 'meat'];
  for (const name of [...props, ...small]) getPart(model('props'), name);
  const plants = ['oak', 'pine', 'snowpine', 'fir', 'deadtree', 'sage', 'grass', 'cactus'];
  const stones = ['rock_grey', 'rock_red', 'bones', 'chimney_rock', 'mesa', 'peak'];
  for (const name of [...plants, ...stones, 'house', 'fort', 'arch']) {
    getPart(model('scenery'), name);
  }
});
