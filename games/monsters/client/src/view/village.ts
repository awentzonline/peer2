import { createInstances, getPart, leafy, waving } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import { LEVEL } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

/** Where things stand: [part, x, z, turn in degrees, scale]. */
type Placement = readonly [string, number, number, number?, number?];

const HOUSES: readonly Placement[] = [
  ['house_d', -10.5, -7.6, 5],
  ['house_a', -4.2, -7.3],
  ['house_b', 1.6, -7.9, -2],
  ['house_c', 7.1, -7.4, 3],
  ['house_d', 13.4, -7.7],
  ['house_b', 19.9, -8, 3],
  ['house_a', 25.6, -7.4, -3],
  ['house_c', 31.1, -7.3],
  ['house_b', 36.3, -8.1],
  ['house_a', 41.9, -7.5, 4],
  ['chapel', 52, -11.5, -6],
  ['windmill', 77, -9.5],
];

const PROPS: readonly Placement[] = [
  ['barrel', -1.3, -4.9],
  ['barrel', -0.6, -5.2, 40],
  ['crates', 4.6, -4.7, 8],
  ['cart', 16.9, -4.4, 12],
  ['well', 22.9, -4.7, 20],
  ['barrel', 28.3, -4.7],
  ['woodpile', 33.6, -5, -4],
  ['cart', 39, -4.6, -168],
  ['barrel', 44.2, -4.6, 10],
  ['barrel', 6.8, 4.3, 70],
  ['crates', 30.2, 4.6, 20, 0.8],
  ['barrel', 43.6, 4.4],
  ['cart', 66.4, -4.6, 20],
  ['woodpile', 73.5, -5.2, 30],
  ['crates', 80.6, -5.3, -20],
  ['deadtree', 46.4, -6, 30, 1.5],
  ['deadtree', 59, -6.8, 160, 1.7],
  ['deadtree', 64.5, -9, 80, 1.4],
  ['deadtree', 70.5, -6.6, 210, 1.3],
  ['oak', 86.5, -8, 300, 1.2],
  ['oak', 47.5, -16, 20, 1.4],
  ['oak', 92, -9, 120, 1.3],
];
const LAMPS = [-2.4, 7, 19.5, 31, 42.5, 55, 67, 81];
/** Tops of the chimneys, as the houses see them: compare `chimney` in assets/village.py. */
const CHIMNEYS: Record<string, readonly [number, number, number]> = {
  house_a: [1.37, 5.3, -0.5],
  house_b: [1.1, 8.1, -0.3],
  house_c: [1.18, 5.8, -0.5],
  house_d: [1.68, 7.8, -0.5],
};
/** At night nothing is as green as by day. */
const SHADES: Record<string, string> = {
  ...{ fir: '#5f6aa0', oak: '#8088a8', bush: '#7a84a4', deadtree: '#8a86a0', stone: '#b9b4bc' },
};
/** Things in the same stretch of the street are drawn, or left out, together. */
const STRETCH = 16;

export interface Village {
  object: THREE.Group;
  /** Where smoke comes out. */
  chimneys: readonly THREE.Vector3[];
  update(time: number): void;
}

/** Builds the street. Everything here is only decoration: the rules do not know about it. */
export function buildVillage(assets: GameAssets): Village {
  light(assets.village.scene);
  const object = new THREE.Group();
  const placed = new Map<string, THREE.Matrix4[]>();
  const matrixOf = ([, x, z, turn = 0, scale = 1]: Placement) =>
    new THREE.Matrix4()
      .makeRotationY(THREE.MathUtils.degToRad(turn))
      .scale(new THREE.Vector3(scale, scale, scale))
      .setPosition(x, 0, z);
  const place = (placement: Placement) => {
    // The back row is too far away for shadows.
    const row = placement[2] < -14 ? 'back' : 'front';
    const key = `${placement[0]} ${Math.floor(placement[1] / STRETCH)} ${row}`;
    const places = placed.get(key) ?? [];
    placed.set(key, places);
    places.push(matrixOf(placement));
  };
  const random = (i: number, salt: number) => hash(i, salt, 0);

  for (const placement of [...HOUSES, ...PROPS]) place(placement);
  for (const x of LAMPS) place(['lamp', x, -3.7]);
  for (let x = 45; x < 94; x += 2.1) {
    if (Math.abs(x - 52) < 2 || Math.abs(x - 77) < 3) continue;
    place([random(x * 10, 1) < 0.25 ? 'fence_broken' : 'fence', x, -4.4]);
  }
  // The graveyard around the chapel, between the fence and the trees.
  for (let i = 0; i < 30; i++) {
    const x = 45 + random(i, 1) * 19;
    if (Math.abs(x - 52) < 3.4) continue;
    const z = -5.6 - (i % 3) * 1.8 - random(i, 2) * 0.6;
    place([random(i, 3) < 0.6 ? 'grave' : 'cross', x, z, (random(i, 4) - 0.5) * 36]);
  }
  // A dark row of roofs further back, and then the woods.
  for (let i = 0; i < 9; i++) {
    const name = ['house_b', 'house_a', 'house_d', 'house_c'][i % 4] ?? 'house_a';
    place([name, -13 + i * 6.9, -15 - random(i, 5) * 4, (random(i, 6) - 0.5) * 30, 1.15]);
  }
  for (let i = 0; i < 110; i++) {
    const x = -26 + random(i, 7) * 140;
    const deep = x < 44 ? 24 : 17;
    const size = 0.65 + random(i, 9) * 0.6;
    place(['fir', x, -deep - random(i, 8) * 14, random(i, 10) * 360, size]);
  }
  // Whatever grows and lies along the edges of the street.
  for (let i = 0; i < 90; i++) {
    const x = -14 + random(i, 11) * 112;
    const front = random(i, 12) < 0.35;
    const z = front ? 4.3 + random(i, 13) * 1.2 : -4.1 - random(i, 13) * 0.9;
    const name = random(i, 14) < 0.6 ? 'stone' : front || x > 44 ? 'flowers' : 'stone';
    place([name, x, z, random(i, 15) * 360, name === 'stone' ? 0.25 + random(i, 16) * 0.4 : 1.2]);
  }
  for (let i = 0; i < 26; i++) {
    const x = 44 + random(i, 17) * 52;
    if (Math.abs(x - 52) < 3 || Math.abs(x - 77) < 3.5) continue;
    place(['bush', x, -5.3 - random(i, 18) * 6, random(i, 19) * 360, 0.7 + random(i, 20) * 0.7]);
  }
  for (const [key, places] of placed) {
    const [name = key, , row] = key.split(' ');
    const shade = SHADES[name];
    const colors = shade ? places.map(() => new THREE.Color(shade)) : undefined;
    const copies = createInstances(originOf(assets, name), places, colors);
    for (const copy of copies.children) {
      copy.castShadow = row === 'front' && !['flowers', 'stone'].includes(name);
      copy.receiveShadow = row === 'front';
    }
    object.add(copies);
  }

  const sails = originOf(assets, 'windmill_sails').clone();
  sails.position.set(77, 6.9, -9.5 + 2.35);
  sails.traverse((child) => {
    child.castShadow = child instanceof THREE.Mesh;
  });
  object.add(sails);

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

  const time = { value: 0 };
  object.add(plantGrass(assets, time));

  const chimneys = HOUSES.flatMap((placement) => {
    const top = CHIMNEYS[placement[0]];
    return top ? [new THREE.Vector3(...top).applyMatrix4(matrixOf(placement))] : [];
  });
  return {
    object,
    chimneys,
    update(now) {
      time.value = now;
      sails.rotation.z = -now * 0.5;
    },
  };
}

/** Tufts along both edges of the street, and between the graves. */
function plantGrass(assets: GameAssets, time: { value: number }): THREE.Group {
  const group = new THREE.Group();
  const tuft = originOf(assets, 'grass') as THREE.Mesh;
  const material = waving(time);
  const color = new THREE.Color();
  for (let stretch = -1; stretch < 7; stretch++) {
    const places: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    for (let i = 0; i < 620; i++) {
      const random = (salt: number) => hash(stretch * 1000 + i, salt, 7);
      const x = (stretch + random(1)) * STRETCH;
      const share = random(2);
      // Most of it where the cobbles end; more behind the fence than between the houses.
      const wide = x > 44 ? 8 : 1.6;
      const z = share < 0.24 ? 3.55 + random(3) ** 1.5 * 2.4 : -3.55 - random(3) ** 1.7 * wide;
      const high = 0.6 + random(4) * 0.9;
      places.push(
        new THREE.Matrix4()
          .makeRotationY(random(5) * 6.3)
          .scale(new THREE.Vector3(1.3, high, 1.3))
          .setPosition(x, -0.02, z),
      );
      colors.push(color.setHSL(0.24 + random(6) * 0.07, 0.34, 0.15 + random(7) * 0.09).clone());
    }
    const mesh = new THREE.InstancedMesh(tuft.geometry, material, places.length);
    places.forEach((at, i) => {
      mesh.setMatrixAt(i, at);
      mesh.setColorAt(i, colors[i] ?? color);
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** A part as if it stood in the middle. */
function originOf(assets: GameAssets, name: string): THREE.Object3D {
  const part = getPart(assets.village, name);
  part.position.set(0, 0, 0);
  return part;
}

/** What is lit from inside has its own light, whatever the moon does. */
function light(scene: THREE.Object3D): void {
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const plant = leafy();
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const { name } = child.material as THREE.Material;
    if (name === 'Window') child.material = glow;
    if (name === 'Painted') child.material = plant;
  });
}

export const lampPositions = LAMPS.map((x) => new THREE.Vector3(x, 2.85, -3.1));
