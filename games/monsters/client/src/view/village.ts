import { getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import { LEVEL, WAVES } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

/** Where things stand: [part, x, z, turn in degrees, scale]. */
type Placement = readonly [string, number, number, number?, number?];

const HOUSES: readonly Placement[] = [
  ['house_a', -9, -7.6, 6],
  ['house_c', -3, -7.4],
  ['house_a', 3.2, -7.8, -4],
  ['house_b', 10, -8],
  ['house_c', 16.2, -7.4, 5],
  ['house_a', 22, -7.7],
  ['house_b', 28.6, -8.1, -3],
  ['house_c', 34.6, -7.5],
  ['house_a', 40.2, -7.8, 3],
  ['chapel', 52, -11.5, -8],
  ['windmill', 77, -9.5],
];

const PROPS: readonly Placement[] = [
  ['barrel', 0.6, -3.7],
  ['barrel', 1.4, -4, 40],
  ['cart', 13.4, -3.9, 12],
  ['barrel', 25.2, -3.8],
  ['cart', 37.4, -4, -170],
  ['barrel', 31.4, -3.8, 10],
  ['barrel', 6.8, 4.2, 70],
  ['barrel', 43.6, 4.3],
  ['cart', 66, -4.2, 20],
  ['tree', 45, -5.6, 30, 1.2],
  ['tree', 59.5, -6.4, 160, 1.4],
  ['tree', 65, -9, 80, 1.1],
  ['tree', 70, -6, 210],
  ['tree', 86, -5.8, 300, 1.3],
  ['tree', 90, -8, 20, 1.5],
];
const LAMPS = [-2, 7, 19.5, 31, 42.5, 55, 67, 81];

/** Builds the street. Everything here is only decoration: the rules do not know about it. */
export function buildVillage(assets: GameAssets): {
  object: THREE.Group;
  update(time: number): void;
} {
  const object = new THREE.Group();
  const place = ([name, x, z, turn = 0, scale = 1]: Placement) => {
    const copy = getPart(assets.village, name).clone();
    copy.position.set(x, 0, z);
    copy.rotation.y = THREE.MathUtils.degToRad(turn);
    copy.scale.setScalar(scale);
    copy.traverse((child) => {
      child.castShadow = child.receiveShadow = child instanceof THREE.Mesh;
    });
    object.add(copy);
    return copy;
  };

  for (const placement of [...HOUSES, ...PROPS]) place(placement);
  for (const x of LAMPS) place(['lamp', x, -3.5]);
  for (let x = 44.5; x < 92; x += 2.1) {
    if (Math.abs(x - 52) > 2 && Math.abs(x - 77) > 2) place(['fence', x, -4.4]);
  }
  // The graveyard around the chapel, between the fence and the trees.
  for (let i = 0; i < 26; i++) {
    const x = 45 + hash(i, 1, 0) * 19;
    if (Math.abs(x - 52) < 3.4) continue;
    const z = -5.6 - (i % 3) * 1.7 - hash(i, 2, 0) * 0.6;
    place([hash(i, 3, 0) < 0.6 ? 'grave' : 'cross', x, z, (hash(i, 4, 0) - 0.5) * 30]);
  }
  // A dark row of roofs further back.
  for (let i = 0; i < 9; i++) {
    const name = ['house_b', 'house_a', 'house_c'][i % 3] ?? 'house_a';
    place([name, -12 + i * 7.3, -15 - hash(i, 5, 0) * 4, (hash(i, 6, 0) - 0.5) * 30, 1.2]);
  }

  const sails = place(['windmill_sails', 77, -9.5 + 2.35]);
  sails.position.y = 6.9;

  const ground = (texture: THREE.Texture, z: number, depth: number, y: number, repeat: number) => {
    const width = LEVEL.length + 80;
    const map = texture.clone();
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(width / repeat, depth / repeat);
    map.anisotropy = 8;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshLambertMaterial({ map }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(LEVEL.length / 2, y, z);
    plane.receiveShadow = true;
    object.add(plane);
  };
  ground(assets.grass, -10, 60, -0.02, 6);
  ground(assets.cobbles, 0, 7, 0, 3.5);

  return {
    object,
    update(time) {
      sails.rotation.z = -time * 0.5;
    },
  };
}

export const lampPositions = LAMPS.map((x) => new THREE.Vector3(x, 2.85, -3.3));
export const lastWaveX = WAVES.at(-1)?.x ?? 0;
