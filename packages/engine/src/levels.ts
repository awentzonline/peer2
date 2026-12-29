import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { simplify, type Work } from './simplify.ts';

/**
 * Levels of detail: from which part of the height of the screen on something is drawn in full, and
 * where each of the simpler versions takes over. Somebody of 1.8 m is as high as half a screen at 3 m.
 */
const SHARES = [0.4, 0.16, 0.06];
/** How far a surface may be off, as a part of the height of the screen: about one pixel. */
const TOLERANCE = 0.001;
/** The level that casts shadows, whose edges are soft anyway. */
const SHADOW = 2;
/** By how much a size has to pass a limit, or somebody right at one would flicker. */
const SLACK = 0.08;

interface Level {
  start: number;
  count: number;
}

const levelsOf = (geometry: THREE.BufferGeometry): Level[] | undefined => geometry.userData.levels;

/** The triangles of the finest level. */
export function finest(geometry: THREE.BufferGeometry): Level {
  const count = geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
  return levelsOf(geometry)?.[0] ?? { start: 0, count };
}

/**
 * Gives the skinned meshes of models simpler versions of themselves, for when they are far away.
 * All of them share the same points, so they only take some more memory for triangles. Every
 * `AnimatedModel` made of one then picks one by itself, each time it is drawn.
 *
 * It takes a while, and nobody has to wait for it: a worker does it, and until a model has its
 * levels, it is always drawn in full.
 */
export async function addLevels(models: Iterable<Pick<GLTF, 'scene'>>): Promise<void> {
  const geometries = new Set<THREE.BufferGeometry>();
  for (const { scene } of models) {
    scene.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) geometries.add(child.geometry);
    });
  }
  const helper = startHelper();
  try {
    for (const geometry of geometries) {
      const index = geometry.getIndex();
      if (!index || levelsOf(geometry)) continue;
      const [positions] = numbers(geometry, ['position']);
      const [looks, size] = numbers(geometry, ['normal', 'color']);
      const errors = SHARES.map((share) => TOLERANCE / share);
      const full = Uint32Array.from(index.array);
      const simpler = await helper.simplify({ index: full, positions, looks, size, errors });
      setLevels(geometry, [full, ...simpler]);
    }
  } finally {
    helper.stop();
  }
}

/** A worker, or this thread where there are none, as in tests. */
function startHelper(): { simplify(work: Work): Promise<Uint32Array[]>; stop(): void } {
  if (typeof Worker === 'undefined') return { simplify, stop() {} };
  const worker = new Worker(new URL('./simplify-worker.ts', import.meta.url), { type: 'module' });
  return {
    simplify: (work) =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<Uint32Array[] | string>) => {
          if (typeof data === 'string') reject(new Error(data));
          else resolve(data);
        };
        worker.onerror = ({ message }) => reject(new Error(message || 'The worker does not start'));
        worker.postMessage(work);
      }),
    stop: () => worker.terminate(),
  };
}

function setLevels(geometry: THREE.BufferGeometry, parts: Uint32Array[]): void {
  const total = parts.reduce((sum, { length }) => sum + length, 0);
  const points = geometry.getAttribute('position').count;
  const all = points > 65_535 ? new Uint32Array(total) : new Uint16Array(total);
  const levels: Level[] = [];
  let start = 0;
  for (const part of parts) {
    all.set(part, start);
    levels.push({ start, count: part.length });
    start += part.length;
  }
  geometry.setIndex(new THREE.BufferAttribute(all, 1));
  geometry.userData.levels = levels;
  geometry.setDrawRange(0, levels[0]?.count ?? 0);
}

/** Attributes side by side, three numbers of each, and how many that is for each point. */
function numbers(geometry: THREE.BufferGeometry, names: string[]): [Float32Array, number] {
  const attributes = names.flatMap((name) => geometry.getAttribute(name) ?? []);
  const count = geometry.getAttribute('position').count;
  const size = attributes.length * 3;
  const all = new Float32Array(count * size);
  for (const [k, attribute] of attributes.entries()) {
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) all[i * size + k * 3 + c] = attribute.getComponent(i, c);
    }
  }
  return [all, size];
}

/** The level for something that takes up `share` of the height of the screen, and had `before`. */
export function levelFor(share: number, before: number): number {
  return SHARES.filter((limit, i) => share < limit * (i < before ? 1 + SLACK : 1 - SLACK)).length;
}

const at = new THREE.Vector3();
const eye = new THREE.Vector3();

/**
 * Lets a mesh pick its level right before it is drawn, from when it has any. The geometry may belong
 * to others as well.
 */
export function pickLevels(mesh: THREE.Mesh): void {
  const { geometry } = mesh;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const height = 2 * (geometry.boundingSphere?.radius ?? 1);
  let now = 0;
  const show = (level: number) => {
    const range = levelsOf(geometry)?.[level];
    if (range) geometry.setDrawRange(range.start, range.count);
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const distance = at
      .setFromMatrixPosition(mesh.matrixWorld)
      .distanceTo(eye.setFromMatrixPosition(camera.matrixWorld));
    const zoom = camera.projectionMatrix.elements[5] ?? 1;
    const size = height * mesh.matrixWorld.getMaxScaleOnAxis();
    now = levelFor((size * zoom) / (2 * Math.max(distance, 0.1)), now);
    show(now);
  };
  mesh.onBeforeShadow = () => show(SHADOW);
}
