import { createInstances, getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import { ARENA, groundHeight } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

const RINGS = 90;
const SEGMENTS = 168;
const STANDS = 16;
const CROWD_COLORS = ['#c8483a', '#d9b44a', '#4a7ab8', '#e4ddd0', '#5b9a62', '#7a4f8f', '#3b3f4a'];

export interface Arena {
  object: THREE.Group;
  /** 0 is bored, 1 is on its feet. */
  excitement: number;
  update(delta: number, time: number): void;
}

/** Everything around the cars. The rules only know the shape of the ground and the wall. */
export function buildArena(assets: GameAssets): Arena {
  const object = new THREE.Group();
  const top = groundHeight(ARENA.radius, 0);

  object.add(buildGround(assets.dirt), buildSky(assets.sky));
  const around = new THREE.Mesh(
    new THREE.RingGeometry(ARENA.radius, 190, 96, 1).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#7c7148' }),
  );
  around.position.y = top - 0.05;
  object.add(around);

  /** Places around the bowl, facing its middle. */
  const place = (angle: number, radius: number, y = top, turn = 0) =>
    new THREE.Matrix4()
      .makeRotationY(angle + Math.PI + turn)
      .setPosition(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
  const add = (name: string, places: THREE.Matrix4[], shadows = false) => {
    const copies = createInstances(getPart(assets.stadium, name), places);
    for (const mesh of copies.children) mesh.castShadow = mesh.receiveShadow = shadows;
    object.add(copies);
  };
  const ring = (count: number, make: (angle: number, i: number) => THREE.Matrix4) =>
    Array.from({ length: count }, (_, i) => make((i / count) * 2 * Math.PI, i));

  add(
    'barrier',
    ring(64, (angle) => place(angle, ARENA.radius + 0.35)),
    true,
  );
  add(
    'tires',
    ring(40, (angle, i) => place(angle + hash(i, 1, 1) * 0.1, ARENA.radius + 1.5)),
  );
  // Gates where two stands would be.
  const isGate = (i: number) => i % (STANDS / 2) === 0;
  const stands = ring(STANDS, (angle) => place(angle, ARENA.radius + 5.5)).filter(
    (_, i) => !isGate(i),
  );
  add('stand', stands);
  add('gate', [place(0, ARENA.radius + 3), place(Math.PI, ARENA.radius + 3)]);
  add(
    'floodlight',
    ring(STANDS / 2, (angle) => place(angle + Math.PI / STANDS, ARENA.radius + 6)),
  );
  add('container', [
    place(0.12, ARENA.radius + 16, top, 0.4),
    place(-0.1, ARENA.radius + 21, top, -0.7),
    place(Math.PI + 0.1, ARENA.radius + 18, top, 0.2),
  ]);

  const { crowd, uniforms } = buildCrowd(assets, stands);
  object.add(crowd);

  return {
    object,
    excitement: 0.2,
    update(delta, time) {
      this.excitement += (0.12 - this.excitement) * Math.min(1, delta * 0.6);
      uniforms.excitement.value = this.excitement;
      uniforms.time.value = time;
    },
  };
}

function buildGround(dirt: THREE.Texture): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const color = new THREE.Color();
  for (let ring = 0; ring <= RINGS; ring++) {
    const r = (ring / RINGS) * (ARENA.radius + 0.6);
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * 2 * Math.PI;
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;
      const y = groundHeight(x, z);
      positions.push(x, y, z);
      uvs.push(x / 7, z / 7);
      // Damp and dark where everybody drives, and pale on the jumps.
      const flat = Math.exp(-(((r - 16) / 13) ** 2));
      const raised = r > ARENA.moundRadius && r < ARENA.bankStart ? Math.min(1, y / 1.2) : 0;
      color.setScalar(1.05 - flat * 0.28 + raised * 0.45);
      colors.push(color.r, color.g * (1 - raised * 0.06), color.b * (1 - raised * 0.2));
    }
  }
  const row = SEGMENTS + 1;
  for (let ring = 0; ring < RINGS; ring++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const at = ring * row + i;
      index.push(at, at + row, at + row + 1, at, at + row + 1, at + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const map = dirt.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const ground = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({ map, vertexColors: true }),
  );
  ground.receiveShadow = true;
  return ground;
}

function buildSky(texture: THREE.Texture): THREE.Mesh {
  const map = texture.clone();
  map.wrapS = THREE.MirroredRepeatWrapping;
  map.repeat.set(2, 1);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(200, 32, 12, 0, 2 * Math.PI, 0, Math.PI / 2 + 0.05),
    new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -1;
  return sky;
}

function buildCrowd(assets: GameAssets, stands: readonly THREE.Matrix4[]) {
  const places: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];
  stands.forEach((stand, s) => {
    for (let row = 0; row < 6; row++) {
      for (let seat = 0; seat < 17; seat++) {
        const id = s * 1000 + row * 100 + seat;
        if (hash(id, 1, 0) < 0.22) continue;
        const x = -6.5 + seat * 0.8 + (hash(id, 2, 0) - 0.5) * 0.3;
        // The rows of the stand, see stadium.py.
        const seatPlace = new THREE.Matrix4().makeTranslation(x, 0.94 + row * 0.62, -row * 0.95);
        places.push(seatPlace.premultiply(stand));
        const color = CROWD_COLORS[Math.floor(hash(id, 3, 0) * CROWD_COLORS.length)];
        colors.push(new THREE.Color(color));
      }
    }
  });
  const crowd = createInstances(getPart(assets.stadium, 'person'), places, colors);
  const uniforms = { excitement: { value: 0 }, time: { value: 0 } };
  for (const child of crowd.children) {
    const mesh = child as THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;
    mesh.material = mesh.material.clone();
    // Each person jumps at their own pace, on the GPU.
    mesh.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float excitement, time;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float who = instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7;
          transformed.y += excitement * 0.5 * abs(sin(time * (5.0 + fract(who) * 2.0) + who));`,
        );
    };
  }
  return { crowd, uniforms };
}
