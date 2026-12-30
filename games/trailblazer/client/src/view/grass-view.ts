import { hash } from '@peer/net';
import * as THREE from 'three';
import { FORTS, fortAt, type Land, LENGTH, noise, riverAt, trailZ } from '../../../rules/index.ts';
import type { Sample } from './pond-view.ts';

/** Side of a square of grass, in metres. */
const CELL = 25;
/** From here on it gets shorter, and there is none at the end. The ground looks the same without. */
const FADE = [48, 78] as const;
/** Squares further away than this are forgotten. */
const KEEP = 125;
/** Tufts for each square metre, where nothing is in their way. */
const DENSITY = 1.15;
/** Only so far from the trail does anybody walk. */
const WIDE = 90;

/**
 * Grass around the camera, which waves in the wind. It has the colour of the ground that it grows on.
 * There is far too much of it for the whole country, so squares of it are made on the way.
 */
export class GrassView {
  readonly object = new THREE.Group();
  readonly #land: Land;
  readonly #sample: (x: number, z: number) => Sample;
  /** How much of it grows somewhere, from 0 to 1. */
  readonly #share: (x: number) => number;
  readonly #tuft: THREE.BufferGeometry;
  readonly #material: THREE.Material;
  readonly #cells = new Map<
    string,
    { mesh: THREE.InstancedMesh | undefined; x: number; z: number }
  >();

  constructor(
    land: Land,
    tuft: THREE.BufferGeometry,
    time: { value: number },
    sample: (x: number, z: number) => Sample,
    share: (x: number) => number,
  ) {
    this.#land = land;
    this.#tuft = tuft;
    this.#sample = sample;
    this.#share = share;
    this.#material = grassMaterial(time);
  }

  /** Makes the closest square that is missing, if there is one: each takes a few milliseconds. */
  grow(x: number, z: number): boolean {
    for (const [key, cell] of this.#cells) {
      const away = Math.hypot(cell.x - x, cell.z - z);
      if (cell.mesh) cell.mesh.visible = away < FADE[1] + CELL * 0.71;
      if (away < KEEP) continue;
      this.#remove(cell.mesh);
      this.#cells.delete(key);
    }
    let best: { key: string; x: number; z: number } | undefined;
    let closest = FADE[1] + CELL * 0.71;
    const reach = Math.ceil(closest / CELL);
    const [column, row] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    for (let i = column - reach; i <= column + reach; i++) {
      for (let j = row - reach; j <= row + reach; j++) {
        const middle = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL };
        const away = Math.hypot(middle.x - x, middle.z - z);
        const key = `${i} ${j}`;
        if (away >= closest || this.#cells.has(key)) continue;
        closest = away;
        best = { key, ...middle };
      }
    }
    if (!best) return false;
    const mesh = this.#plant(best.x, best.z);
    if (mesh) this.object.add(mesh);
    this.#cells.set(best.key, { mesh, x: best.x, z: best.z });
    return true;
  }

  dispose(): void {
    for (const { mesh } of this.#cells.values()) this.#remove(mesh);
    this.#cells.clear();
    this.#material.dispose();
  }

  #remove(mesh: THREE.InstancedMesh | undefined): void {
    mesh?.removeFromParent();
    mesh?.dispose();
  }

  #plant(middleX: number, middleZ: number): THREE.InstancedMesh | undefined {
    const places: { at: THREE.Matrix4; color: THREE.Color }[] = [];
    const id = Math.round(middleX * 7919 + middleZ * 104.729);
    const count = CELL * CELL * DENSITY;
    const share = this.#share(middleX);
    for (let i = 0; i < count; i++) {
      const x = middleX + (hash(id, i, 1) - 0.5) * CELL;
      const z = middleZ + (hash(id, i, 2) - 0.5) * CELL;
      // It grows in patches, and the trail and stony ground have less of it.
      const lush = noise(x / 7, z / 7, 31);
      if (hash(id, i, 3) > share * (0.45 + 0.9 * lush) || !this.#isFree(x, z, hash(id, i, 4))) {
        continue;
      }
      const { height, color, normal } = this.#sample(x, z);
      if (normal.y < 0.75) continue;
      const wide = 0.9 + hash(id, i, 5) * 0.7;
      const high = 0.55 + lush * 0.6 + hash(id, i, 6) * 0.35;
      const at = new THREE.Matrix4()
        .makeRotationY(hash(id, i, 7) * 6.3)
        .scale(new THREE.Vector3(wide, high, wide))
        .setPosition(x, height, z);
      places.push({ at, color: color.multiplyScalar(0.85 + hash(id, i, 8) * 0.35) });
    }
    if (places.length === 0) return undefined;
    const mesh = new THREE.InstancedMesh(this.#tuft, this.#material, places.length);
    places.forEach(({ at, color }, i) => {
      mesh.setMatrixAt(i, at);
      mesh.setColorAt(i, color);
    });
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  #isFree(x: number, z: number, dice: number): boolean {
    const off = Math.abs(z - trailZ(x));
    if (off < 2.3 + dice * 2.2 || Math.abs(z) > WIDE) return false;
    if (riverAt(this.#land, x, z, 2 + dice * 4)) return false;
    // The streets of the towns are bare.
    if ((x < 34 || x > LENGTH - 22) && off < 6 + dice * 4) return false;
    if (x > LENGTH + 34 || x < -80) return false;
    return (
      this.#land.ponds.every((pond) => Math.hypot(x - pond.x, z - pond.z) > pond.radius + 3) &&
      FORTS.every((fort) => {
        const { z: middle } = fortAt(fort.x);
        return Math.max(Math.abs(x - fort.x), Math.abs(z - middle)) > 11 + dice;
      })
    );
  }
}

function grassMaterial(time: { value: number }): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 root = instanceMatrix[ 3 ].xz;
        float share = 1.0 - smoothstep( ${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, distance( root, cameraPosition.xz ) );
        transformed *= share;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = instanceMatrix * vec4( transformed, 1.0 );
        // Gusts travel over the land.
        float gust = sin( time * 1.7 + root.x * 0.21 + root.y * 0.13 ) * 0.6 + sin( time * 3.9 + root.x * 0.9 - root.y * 0.7 ) * 0.25 + 0.4;
        mvPosition.xz += vec2( 0.55, 0.3 ) * gust * transformed.y * transformed.y;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    // Both sides of a blade get the light of the ground.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
    );
  };
  return material;
}
