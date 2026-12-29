import * as THREE from 'three';
import { expect, test } from 'vitest';
import { cutOut } from './animated-model.ts';

test('a part that is cut off keeps its colours and its place in the texture', () => {
  const [body, head] = [new THREE.Bone(), new THREE.Bone()];
  body.add(head);
  const geometry = new THREE.BufferGeometry();
  // One triangle for each of the two bones.
  const numbers = (size: number) => Array.from({ length: 6 * size }, (_, i) => i / (6 * size));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(numbers(3), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(numbers(3), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(numbers(2), 2));
  const bones = [0, 0, 0, 1, 1, 1].flatMap((bone) => [bone, 0, 0, 0]);
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  const shares = Array.from({ length: 6 }, () => [1, 0, 0, 0]).flat();
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(shares, 4));
  const skin = new THREE.SkinnedMesh(geometry, new THREE.MeshLambertMaterial());
  skin.add(body);
  skin.bind(new THREE.Skeleton([body, head]));

  const cut = cutOut(skin, head).geometry;
  expect(cut.getAttribute('position').count).toBe(3);
  for (const name of ['color', 'uv']) {
    const all = [...geometry.getAttribute(name).array];
    expect([...cut.getAttribute(name).array]).toEqual(all.slice(all.length / 2));
  }
});
