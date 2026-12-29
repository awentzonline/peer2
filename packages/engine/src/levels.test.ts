import * as THREE from 'three';
import { expect, test } from 'vitest';
import { AnimatedModel, cutOut } from './animated-model.ts';
import { addLevels, finest, levelFor } from './levels.ts';

/** A ball on one bone, 2 m high, with a dark half. */
function ball() {
  const geometry = new THREE.SphereGeometry(1, 48, 32);
  const { count } = geometry.getAttribute('position');
  const fill = (size: number, value: (i: number) => number[]) =>
    new THREE.Float32BufferAttribute(
      Array.from({ length: count }, (_, i) => value(i)).flat(),
      size,
    );
  const dark = (i: number) => (geometry.getAttribute('position').getY(i) > 0 ? 0 : 1);
  geometry.setAttribute(
    'color',
    fill(3, (i) => [dark(i), dark(i), dark(i)]),
  );
  geometry.setAttribute(
    'skinIndex',
    fill(4, () => [0, 0, 0, 0]),
  );
  geometry.setAttribute(
    'skinWeight',
    fill(4, () => [1, 0, 0, 0]),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshLambertMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const scene = new THREE.Group();
  scene.add(mesh);
  return { scene, animations: [], geometry, bone, mesh };
}

/** Draws it for a camera at this distance, as the renderer does, and returns how many corners it had. */
function drawn(figure: AnimatedModel, distance: number, fov = 60): number {
  const camera = new THREE.PerspectiveCamera(fov, 1);
  camera.position.z = distance;
  camera.updateMatrixWorld();
  figure.object.updateMatrixWorld(true);
  let count = 0;
  figure.object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    // biome-ignore lint/suspicious/noExplicitAny: only the camera is looked at
    const none = undefined as any;
    child.onBeforeRender(none, none, camera, child.geometry, child.material, none);
    count = child.geometry.drawRange.count;
  });
  return count;
}

test('what is further away has fewer triangles, and a zoom brings them back', async () => {
  const model = ball();
  const { count: full } = finest(model.geometry);
  await addLevels([model]);
  expect(finest(model.geometry)).toEqual({ start: 0, count: full });
  const figure = new AnimatedModel(model);
  const counts = [2, 6, 15, 60].map((distance) => drawn(figure, distance));
  expect(counts[0]).toBe(full);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  expect(new Set(counts).size).toBe(4);
  expect(drawn(figure, 6, 15)).toBe(full);
});

test('a figure from before there were levels gets them too', async () => {
  const model = ball();
  const figure = new AnimatedModel(model);
  drawn(figure, 60);
  const { count: full } = finest(model.geometry);
  await addLevels([model]);
  expect(drawn(figure, 2)).toBe(full);
  expect(drawn(figure, 60)).toBeLessThan(full / 4);
});

test('two of the same model each have their own level', async () => {
  const model = ball();
  await addLevels([model]);
  const [near, far] = [new AnimatedModel(model), new AnimatedModel(model)];
  const count = drawn(near, 2);
  expect(drawn(far, 60)).toBeLessThan(count);
  expect(drawn(near, 2)).toBe(count);
});

test('somebody right at a limit does not flicker', () => {
  expect([levelFor(0.41, 0), levelFor(0.39, 0), levelFor(0.41, 1)]).toEqual([0, 0, 1]);
  expect([levelFor(0.3, 0), levelFor(0.5, 1), levelFor(0.01, 0)]).toEqual([1, 0, 3]);
});

test('what is cut off is as fine as the model, and there only once', async () => {
  const model = ball();
  const before = cutOut(model.mesh, model.bone).geometry.getAttribute('position').count;
  await addLevels([model]);
  drawn(new AnimatedModel(model), 60);
  expect(cutOut(model.mesh, model.bone).geometry.getAttribute('position').count).toBe(before);
});
