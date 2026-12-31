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
import { Box3, type Mesh, Quaternion, Ray, SkinnedMesh, Vector3 } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import cast from '../../../assets/cast.json' with { type: 'json' };
import {
  bulletReach,
  FORTS,
  fortAt,
  groundHeight,
  isWalled,
  landOf,
  PARTS,
  PIONEERS,
} from '../../../rules/index.ts';
import { PARTY } from '../names.ts';
import { GAITS } from './figure.ts';
import { BEASTS as INSIDES } from './gore.ts';
import { FISH } from './pond-view.ts';

// The scripts in /assets and the game have to agree on these names.
const crowd = (kind: string, count: number) =>
  Array.from({ length: count }, (_, i) => `people/${kind}_${i}`);
const PEOPLE = [...crowd('pioneer', PARTY.length), ...crowd('scout', 6), ...crowd('bandit', 3)];
const BEASTS = ['bison', 'deer', 'rabbit', 'wolf', 'bear', 'ox'];
const names = [...PEOPLE, ...BEASTS, 'snake', 'people/moves', 'props', 'wagon', 'scenery', 'gore'];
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
    ...Object.keys(GAITS),
    ...['idle', 'stab', 'sit', 'drink', 'eat', 'work', 'swept', 'dead', 'vomit', 'cough', 'squat'],
    ...['rifle_idle', 'aim_idle', 'shoot', 'reload', 'strike'],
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
    // A bit lower than at rest, with the weight on one leg.
    expect(figure.part('hips').position.y).toBeGreaterThan(own * 0.95);
    expect(figure.part('hips').position.y).toBeLessThan(own);
  }
});

test('the cast of the designer is who the game asks for', () => {
  const { folder, characters } = cast;
  expect(Object.keys(characters).map((id) => `${folder}/${id}`)).toEqual(PEOPLE);
  const names = Object.values(characters).map(({ name }) => name);
  expect(names.slice(0, PARTY.length)).toEqual(PARTY);
});

test('feet stay where they are put down', () => {
  const person = retarget(model('people/scout_0'), model('people/moves'), 'hips');
  const figure = new AnimatedModel(person);
  const size =
    figure.part('hips').position.y /
    (model('people/moves').scene.getObjectByName('hips')?.position.y ?? 1);
  for (const [gait, speed] of Object.entries(GAITS)) {
    const clip = person.animations.find(({ name }) => name === gait);
    if (!clip) throw new Error(`No clip "${gait}"`);
    const ankleAt = (fraction: number) => {
      figure.pose(gait, fraction, 0);
      figure.update(1);
      figure.object.updateMatrixWorld(true);
      return figure.part('foot_L').getWorldPosition(new Vector3());
    };
    // While the whole sole is on the ground, the ground carries it backwards.
    const [from, to] = [0.09, 0.13];
    const slid = ankleAt(from).z - ankleAt(to).z;
    const passed = speed * size * (to - from) * clip.duration;
    expect(slid / passed, gait).toBeGreaterThan(0.85);
    expect(slid / passed, gait).toBeLessThan(1.15);
  }
});

test('whoever runs in terror waves both arms beside and above the head, not in the face', () => {
  for (const name of PEOPLE) {
    const figure = new AnimatedModel(retarget(model(name), model('people/moves'), 'hips'));
    const at = (part: string) => {
      const place = figure.part(part).getWorldPosition(new Vector3());
      return figure.part('chest').worldToLocal(place);
    };
    for (let i = 0; i < 17; i++) {
      figure.pose('panic', i / 17, 0);
      figure.update(1);
      figure.object.updateMatrixWorld(true);
      const [left, right, head] = [at('hand_L'), at('hand_R'), at('head')];
      expect(left.x - head.x, `${name} at ${i}`).toBeGreaterThan(0.18);
      expect(head.x - right.x, `${name} at ${i}`).toBeGreaterThan(0.18);
      expect(Math.min(left.y, right.y), `${name} at ${i}`).toBeGreaterThan(head.y);
    }
  }
});

test('the upper body can aim while the legs run, in any direction', () => {
  const person = retarget(model('people/scout_0'), model('people/moves'), 'hips');
  const [whole, layered] = [
    new AnimatedModel(person),
    new AnimatedModel(person, { waist: 'spine' }),
  ];
  const show = (figure: AnimatedModel) => {
    figure.update(1);
    figure.object.updateMatrixWorld(true);
  };
  const turnOf = (figure: AnimatedModel, bone: string) =>
    figure.part(bone).getWorldQuaternion(new Quaternion());

  // Two halves of the same clip are that clip.
  for (const fraction of [0.1, 0.45, 0.8]) {
    for (const figure of [whole, layered]) {
      figure.pose('rifle_run', fraction, 0);
      show(figure);
    }
    for (const bone of ['head', 'hand_R', 'hand_L', 'foot_L']) {
      const apart = turnOf(whole, bone).angleTo(turnOf(layered, bone));
      expect(apart, `${bone} at ${fraction}`).toBeLessThan(0.03);
    }
  }

  whole.pose('aim_idle', 0, 0);
  show(whole);
  const aim = turnOf(whole, 'hand_R');
  layered.pose('aim_idle', 0, 0, 'upper');
  for (const twist of [0, 1, -1]) {
    layered.twist = twist;
    for (const fraction of [0, 0.25, 0.5, 0.75]) {
      layered.pose('rifle_run', fraction, 0, 'lower');
      show(layered);
      expect(turnOf(layered, 'hand_R').angleTo(aim)).toBeLessThan(0.03);
    }
  }
  const shin = turnOf(layered, 'shin_L');
  layered.tilt = 0.5;
  show(layered);
  expect(turnOf(layered, 'hand_R').angleTo(aim)).toBeCloseTo(0.5);
  const barrel = (turn: Quaternion) => new Vector3(0, 0, 1).applyQuaternion(turn).y;
  expect(barrel(turnOf(layered, 'hand_R'))).toBeGreaterThan(barrel(aim) + 0.4);
  expect(turnOf(layered, 'shin_L').angleTo(shin)).toBeLessThan(0.01);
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

test('the walls of a fort are where the rules have them', () => {
  const fort = getPart(model('scenery'), 'fort').clone();
  // As `land-view.ts` places it.
  fort.rotation.y = Math.PI;
  fort.scale.setScalar(0.9);
  fort.updateMatrixWorld(true);
  const place = fortAt(FORTS[0]?.x ?? 0);
  const corner = new Vector3();
  let corners = 0;
  fort.traverse((child) => {
    if (!('geometry' in child)) return;
    const { geometry } = child as Mesh;
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      corner.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      const isPole = Math.hypot(corner.x + 3.6, corner.z - 2.7) < 0.2;
      if (corner.y > 1.8 || isPole) continue;
      corners++;
      const at = { x: place.x + corner.x, z: place.z + corner.z };
      expect(isWalled(at, 1, 0.25), `${corner.x} ${corner.z}`).toBe(true);
    }
  });
  expect(corners).toBeGreaterThan(500);
  expect(isWalled({ x: place.x, z: place.z + 8.8 }, 1, 1.5)).toBe(false);
  expect(groundHeight(landOf(1), place.x + 9, place.z + 9)).toBeCloseTo(
    groundHeight(landOf(1), place.x - 9, place.z - 9),
  );
});

test('the wagon stops the bullets that would hit it, and no others', () => {
  const box = new Box3().setFromObject(getPart(model('wagon'), 'wagon'));
  const land = landOf(1);
  const wagon = {
    kind: 'wagon',
    x: 30,
    z: 0,
    yaw: 0,
    slot: 0,
    health: 100,
    broken: false,
  } as const;
  const ground = groundHeight(land, wagon.x, wagon.z);
  // From the side, at a place and a height of the wagon.
  const isStopped = (along: number, height: number) =>
    bulletReach(
      ...([land, [wagon]] as const),
      { x: wagon.x + 5, y: ground + height, z: wagon.z + along },
      ...([{ x: -1, y: 0, z: 0 }, 10] as const),
    ) < 10;
  expect(isStopped(0, box.max.y - 0.12)).toBe(true);
  expect(isStopped(0, box.max.y + 0.12)).toBe(false);
  for (const end of [box.min.z, box.max.z]) {
    expect(isStopped(end - Math.sign(end) * 0.15, 2)).toBe(true);
  }
  expect(isStopped(box.min.z - 0.15, 2)).toBe(false);
  for (const side of [-box.min.x, box.max.x]) expect(Math.abs(side - 0.95)).toBeLessThan(0.15);
});

test('wheels stand on the ground, and turn around their middle', () => {
  for (const [name, radius] of [
    ['wheel_front', 0.52],
    ['wheel_rear', 0.68],
  ] as const) {
    const { min, max } = new Box3().setFromObject(getPart(model('wagon'), name));
    for (const reach of [-min.y, max.y, -min.z, max.z]) expect(reach).toBeCloseTo(radius, 1);
  }
});

test('the props and the scenery are complete', () => {
  const bits = [
    'stump',
    'eyeball',
    'bone',
    'rib',
    'tooth',
    'carrot',
    'steak',
    'drumstick',
    'spine',
  ];
  // The engine makes these: they are soft.
  const butchered = Object.values(INSIDES).flatMap((beast) => beast.butchered);
  for (const name of [...bits, ...HEAD, ...GUTS, ...(TRAMPLED.spills ?? []), ...butchered]) {
    if (name !== 'gut_rope') getPart(model('gore'), name);
  }
  const parts = ['wagon', 'gear', 'wheel_front', 'wheel_rear', 'wheel_broken'];
  for (const name of parts) getPart(model('wagon'), name);
  const props = ['campfire', 'flag', 'sign_good', 'sign_bad'];
  const small = ['crate', 'medicine', 'grave', 'remains', 'rifle', 'knife', 'meat'];
  for (const name of [...props, ...small]) getPart(model('props'), name);
  const plants = [
    'oak',
    'pine',
    'snowpine',
    'fir',
    'deadtree',
    'sage',
    'grass',
    'cactus',
    'cattail',
    'lily',
    'bush',
    'flowers',
  ];
  const stones = [
    'rock_grey',
    'rock_red',
    'stone_grey',
    'stone_red',
    'bones',
    'chimney_rock',
    'mesa',
    'peak',
  ];
  for (const name of [...plants, ...stones, ...FISH, 'house', 'fort', 'arch']) {
    getPart(model('scenery'), name);
  }
});

test('bullets hit the bodies as they are drawn, and leave a wound there', () => {
  const figure = new AnimatedModel(
    retarget(model('people/pioneer_0'), model('people/moves'), 'hips'),
  );
  figure.object.position.set(20, 3, -5);
  figure.pose('idle', 0);
  figure.update(1);
  figure.object.updateMatrixWorld(true);
  const from = (point: Vector3) => new Ray(point.clone().setZ(point.z + 10), new Vector3(0, 0, -1));
  const at = (part: string) => figure.part(part).getWorldPosition(new Vector3());

  const face = at('head').add(new Vector3(0, 0.08, 0));
  const hit = figure.hit(from(face));
  expect(['head', 'jaw', 'eyes', 'lids']).toContain(hit?.part);
  expect(hit?.distance).toBeGreaterThan(9.7);
  expect(hit?.distance).toBeLessThan(10);
  expect(figure.hit(from(at('shin_L')))?.part).toMatch(/^(shin|leg)_L$/);
  // Next to the neck, between the legs, and an arm's length away.
  expect(figure.hit(from(face.clone().add(new Vector3(0.25, 0, 0))))).toBeUndefined();
  expect(figure.hit(from(at('hips').setY(3.1)))).toBeUndefined();
  const beside = from(at('chest').add(new Vector3(0.45, 0, 0)));
  expect(figure.hit(beside)).toBeUndefined();
  expect(figure.hit(beside, 0.4)).toBeDefined();

  const chest = figure.hit(from(at('chest')));
  if (!chest) throw new Error('Missed');
  const opening = figure.wound(chest, { radius: 0.09, depth: 0.03, color: '#400' });
  const place = opening?.getWorldPosition(new Vector3());
  expect(place?.distanceTo(chest.point)).toBeLessThan(0.05);
  expect(figure.hit(from(chest.point))?.distance).toBeGreaterThan(chest.distance);
  // Others of the same kind stay as they are.
  const whole = new AnimatedModel(model('people/pioneer_0'));
  const geometries = [figure, whole].map(({ object }) => {
    const found = object.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    return found.geometry;
  });
  expect(geometries[0]).not.toBe(geometries[1]);
});

test('the rules know every bone that a bullet can hit', () => {
  for (const name of [...PEOPLE, ...BEASTS.filter((beast) => beast !== 'ox'), 'snake']) {
    model(name).scene.traverse((child) => {
      if (child instanceof SkinnedMesh)
        expect(PARTS).toEqual(
          expect.arrayContaining(child.skeleton.bones.map((bone) => bone.name)),
        );
    });
  }
});
