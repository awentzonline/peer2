import { createInstances, getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import {
  atOffset,
  CHASE,
  CHASE_ON,
  CLIFF,
  chaseAt,
  cliffAt,
  groundHeight,
  HIDEOUTS,
  heightBeside,
  LEVEL,
  RAMPS,
  ROAD,
  roadYaw,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

/*
 * Everything here is placed by its offset from the first lane, as the rules do, and bends with the road.
 */

/** The road goes from in front of the first lane to behind the last one. */
const NEAR = ROAD.right;
const FAR = ROAD.left;
const ENDS = { from: LEVEL.min - 60, to: LEVEL.max + 60 };
const CHUNK = 85;
export const HAZE = '#f2b57c';

const SIGNS = [
  ['MEEMAW’S', 'JERKY', 'don’t ask'],
  ['REPENT', 'they are already here', ''],
  ['UNCLE MERLE’S', 'TIRES & TEETH', 'next exit'],
  ['MISSING', '40 cows', 'and a Kevin'],
  ['BAIT · BEER', 'BAZOOKAS', 'open late'],
  ['HAVE YOU BEEN', 'PROBED?', 'call Big Randy'],
  ['DEAD COUSIN’S', 'CURVE', 'brakes are for quitters'],
] as const;

export function buildLand(assets: GameAssets): THREE.Group {
  const land = new THREE.Group();
  land.add(buildGround(assets), buildHills());

  const add = (name: string, places: THREE.Matrix4[], shadows = false) => {
    // In stretches, so that only those in sight are drawn.
    for (let from = ENDS.from; from < ENDS.to; from += CHUNK * 2) {
      const here = places.filter(({ elements }) => {
        const x = elements[12] ?? 0;
        return x >= from && x < from + CHUNK * 2;
      });
      if (here.length === 0) continue;
      // Grass is made almost white, to become like the ground.
      const colors =
        name === 'grass' ? here.map(({ elements }) => grassColor(elements[12] ?? 0)) : undefined;
      const copies = createInstances(getPart(assets.scenery, name), here, colors);
      for (const mesh of copies.children) mesh.castShadow = mesh.receiveShadow = shadows;
      land.add(copies);
    }
  };
  const place = (x: number, offset: number, turn = 0, size = 1, sink = 0) =>
    new THREE.Matrix4()
      .makeRotationY(turn - roadYaw(x))
      .scale(new THREE.Vector3(size, size, size))
      .setPosition(x, heightBeside(x, offset) - sink, atOffset(x, offset));
  /** Where nothing is but rock. */
  const bare = (x: number) => cliffAt(x) > 0.02;
  const nearCliff = (x: number) => CHASE_ON && x > CLIFF.from - 20 && x < CLIFF.to + 20;
  /** `count` of them somewhere between two distances behind the road. */
  const scatter = (
    name: string,
    seed: number,
    count: number,
    near: number,
    far: number,
    size = 1,
  ) =>
    add(
      name,
      Array.from({ length: count }, (_, i) => {
        const dice = (salt: number) => hash(seed, i, salt);
        const x = ENDS.from + dice(0) * (ENDS.to - ENDS.from);
        const away = near + dice(1) ** 1.4 * (far - near);
        // Only on top of the wall.
        if (bare(x) && away < 7) return [];
        return place(x, FAR - away, dice(2) * 6.3, size * (0.75 + dice(3) * 0.5), 0.05);
      }).flat(),
      near < 12,
    );
  const every = (step: number, from = ENDS.from) =>
    Array.from({ length: Math.ceil((ENDS.to - from) / step) }, (_, i) => from + i * step);

  scatter('oak', 1, 95, 9, 65);
  scatter('pine', 2, 240, 30, 80, 1.1);
  scatter('bush', 3, 210, 1.5, 34);
  scatter('deadtree', 4, 28, 5, 30);
  scatter('rock', 5, 75, 1.5, 30, 0.8);
  scatter('grass', 6, 1900, 0.3, 14, 1.5);
  scatter('flowers', 7, 320, 0.4, 14, 1.5);
  scatter('hay', 8, 42, 6, 30);
  // In front of the road, low enough not to hide anything.
  const front = (name: string, seed: number, count: number, size: number) =>
    add(
      name,
      Array.from({ length: count }, (_, i) => {
        const x = ENDS.from + hash(seed, i, 0) * (ENDS.to - ENDS.from);
        const offset = NEAR + 0.3 + hash(seed, i, 1) * 5;
        if (bare(x)) return [];
        return place(
          x,
          offset,
          hash(seed, i, 2) * 6.3,
          size * (0.7 + hash(seed, i, 3) * 0.6),
          0.05,
        );
      }).flat(),
    );
  front('grass', 9, 1130, 1.5);
  front('flowers', 10, 150, 1.4);
  front('rock', 11, 40, 0.35);

  // Where the camera is behind the truck, there has to be something on its right.
  const right = (
    name: string,
    seed: number,
    count: number,
    near: number,
    far: number,
    size: number,
  ) =>
    add(
      name,
      Array.from({ length: count }, (_, i) => {
        const dice = (salt: number) => hash(seed, i, salt);
        const x = CHASE.from + 45 + dice(0) * (CHASE.to - CHASE.from - 60);
        const across =
          cliffAt(x) > 0 ? CLIFF.edge + 135 + dice(1) * 60 : NEAR + near + dice(1) * far;
        return place(x, across, dice(2) * 6.3, size * (0.75 + dice(3) * 0.5), 0.05);
      }),
    );
  if (CHASE_ON) {
    right('oak', 21, 26, 14, 70, 1);
    right('pine', 22, 90, 20, 90, 1.1);
    right('bush', 23, 60, 9, 60, 1);
    right('hay', 24, 14, 12, 40, 1);
  }

  add(
    'pole',
    every(38)
      .filter((x) => !bare(x))
      .map((x) => place(x, FAR - 2.2, 0)),
    true,
  );
  land.add(buildWires());
  const fenced = (x: number) =>
    !nearCliff(x) && (Math.sin(x * 0.017) > -0.2 || (CHASE_ON && x > CHASE.from && x < CHASE.to));
  // Each piece goes from one post to the next, however far that is in a bend.
  const fence = (offset: number) => (x: number) => {
    const post = (at: number) =>
      new THREE.Vector3(at, heightBeside(at, offset), atOffset(at, offset));
    const [from, to] = [post(x - 2), post(x + 2)];
    const way = to.clone().sub(from);
    return new THREE.Matrix4()
      .makeRotationY(-Math.atan2(way.z, way.x))
      .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(way.y, Math.hypot(way.x, way.z))))
      .scale(new THREE.Vector3(way.length() / 4, 1, 1))
      .setPosition(from.add(to).divideScalar(2));
  };
  add(
    'fence',
    every(4)
      .filter(fenced)
      .map(fence(FAR - 3.4)),
    true,
  );
  const drivable = (x: number) => fenced(x) && chaseAt(x) > 0.9;
  add(
    'fence',
    every(4)
      .filter(drivable)
      .map(fence(NEAR + 7.6)),
    true,
  );
  /** What stands where the cliff would be. */
  const without = (...places: number[]) => (CHASE_ON ? [] : places);
  // A farm, and then another one.
  const farms = [42, 205, 318, 412, ...without(535), 655, 742, 850];
  add(
    'barn',
    farms.map((x, i) => place(x, FAR - 17, (i % 2 ? -1 : 1) * 0.3, 1, 0.3)),
    true,
  );
  add(
    'silo',
    farms.map((x) => place(x + 8.5, FAR - 20, 0, 1, 0.3)),
    true,
  );
  add(
    'junk',
    farms.map((x, i) => place(x - 8, FAR - 7, 0.7 + i, 1)),
    true,
  );
  const homes = HIDEOUTS.filter((x) => !CHASE_ON || (x !== 470 && x !== 590));
  add(
    'trailer',
    homes.map((x, i) => place(x, FAR - 9, i % 2 ? 0.16 : -0.12, 1, 0.1)),
    true,
  );
  add(
    'outhouse',
    homes.map((x) => place(x + 9, FAR - 8, 0.3)),
    true,
  );
  add(
    'mailbox',
    homes.map((x) => place(x + 4, FAR - 1.2)),
    true,
  );
  add(
    'watertower',
    [150, 385, 670, 830].map((x) => place(x, FAR - 34, 0.4, 1.25, 0.3)),
  );
  const corn = (from: number, to: number) =>
    every(2, from)
      .filter((x) => x < to)
      .flatMap((x) =>
        [0, 1, 2].map((row) =>
          place(x + hash(x, row, 1), FAR - 5.5 - row * 1.3, hash(x, row, 2) - 0.5),
        ),
      );
  add('corn', [...corn(60, 98), ...corn(270, 306), ...corn(340, 362), ...corn(700, 736)]);
  const boards = [78, 185, 292, ...without(445, 562), 640, 765, 870];
  add(
    'billboard',
    boards.map((x) => place(x, FAR - 6.5)),
    true,
  );
  boards.forEach((x, i) => {
    land.add(buildSign(i, place(x, FAR - 6.5)));
  });
  // The last thing that some people read: it looks at whoever drives towards it.
  if (CHASE_ON) {
    const warning = place(CLIFF.from - 12, FAR - 4.5, -Math.PI / 2 + 0.35);
    add('billboard', [warning], true);
    land.add(buildSign(6, warning));
  }
  const ends = [LEVEL.min - 1.5, LEVEL.max + 1.5];
  const closed = ends.flatMap((x, i) =>
    [0, 1, 2, 3].map((lane) => place(x, -lane * LEVEL.laneWidth, i ? 0 : Math.PI)),
  );
  add('barricade', closed, true);
  return land;
}

const grassColor = (x: number) =>
  new THREE.Color('#7d8a35').lerp(new THREE.Color('#c0a558'), hash(Math.round(x * 100), 5, 0));

/** A strip of land, in chunks. `color` changes that of the texture. */
function buildGround(assets: GameAssets): THREE.Group {
  const group = new THREE.Group();
  for (const texture of [assets.dirt, assets.field]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  const road = new THREE.MeshLambertMaterial({ map: assets.dirt, vertexColors: true });
  const field = new THREE.MeshLambertMaterial({ map: assets.field, vertexColors: true });
  const across = Array.from({ length: 9 }, (_, i) => NEAR + ((FAR - NEAR) * i) / 8);
  const behind = [0, 1, 2.5, 4.5, 7, 10, 14, 19, 25, 33, 43, 56, 72, 92].map((far) => FAR - far);
  const before = [0, 0.8, 1.7, 3, 5, 8, 13, 20, 45, 90, 180].map((near) => NEAR + near).reverse();
  // Rock needs more of them where it is steep.
  const edge = CLIFF.edge - NEAR;
  const canyon = [0, edge / 2, edge, edge + 0.5, edge + 1.2, edge + 2, edge + 2.8, edge + 3.6]
    .concat([8, 13, 22, 38, 60, 84, 92, 100, 108, 116, 124, 135, 160, 220])
    .map((near) => NEAR + near)
    .reverse();
  const wall = [0, 0.8, 1.4, 2, 2.8, 3.6, 4.2, 4.8, 7, 10, 15, 23, 35, 52, 72, 92].map(
    (far) => FAR - far,
  );
  for (let from = ENDS.from; from < ENDS.to; from += CHUNK) {
    const steep = CHASE_ON && from + CHUNK > CLIFF.from && from < CLIFF.to;
    group.add(
      strip(from, across, 0.5, road, (x, offset) => [
        x / 9,
        (offset + LEVEL.laneWidth / 2) / LEVEL.laneWidth,
      ]),
      strip(from, steep ? wall : behind, 1, field, spotOf, road),
      strip(from, steep ? canyon : before, 1, field, spotOf, road),
    );
  }
  return group;
}

/** Also up and down, or the texture would be stretched all over the rock. */
const spotOf = (x: number, offset: number): [number, number] => [
  x / 7,
  (offset + (cliffAt(x) > 0 ? heightBeside(x, offset) - groundHeight(x) : 0)) / 7,
];

const ROCK = [new THREE.Color('#f0bf98'), new THREE.Color('#b98468'), new THREE.Color('#ffe2bd')];

/** From 0 for grass to 1 for rock: where it is steep, at the bottom of the canyon, and at its edge. */
function rockiness(x: number, offset: number): number {
  const cliff = cliffAt(x);
  if (cliff === 0) return 0;
  const steep = Math.abs(heightBeside(x, offset + 0.4) - heightBeside(x, offset - 0.4)) / 0.8;
  const canyon = offset > NEAR + 0.3 && offset < CLIFF.edge + 126 ? 1 : 0;
  return Math.min(1, cliff * 8) * Math.max(canyon, Math.min(1, steep / 1.2));
}

/** Layers of red and yellow. */
function rockColor(x: number, height: number): THREE.Color {
  const layer = Math.sin(height * 0.9 + Math.sin(x * 0.09) * 1.5);
  const [plain, dark, light] = ROCK as [THREE.Color, THREE.Color, THREE.Color];
  return plain.clone().lerp(layer > 0 ? light : dark, Math.abs(layer));
}

/** What is rocky enough is drawn with `rock` instead. */
function strip(
  from: number,
  rows: readonly number[],
  step: number,
  material: THREE.Material,
  spot: (x: number, offset: number) => [number, number],
  rock: THREE.Material = material,
): THREE.Mesh {
  const columns = Math.round(CHUNK / step);
  const [places, spots, colors, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const isRoad = step < 1;
  const hardness: number[] = [];
  /** The same as `index`, for what is made of rock. */
  const hard: number[] = [];
  const downwards = (rows[1] ?? 0) < (rows[0] ?? 0);
  rows.forEach((offset, row) => {
    for (let i = 0; i <= columns; i++) {
      const x = from + i * step;
      const height = heightBeside(x, offset);
      places.push(x, height, atOffset(x, offset));
      spots.push(...spot(x, offset));
      const worn =
        0.86 + 0.1 * Math.sin(x * 0.13 + offset * 0.4) + 0.07 * Math.sin(x * 0.37 - offset);
      const ramp = isRoad && RAMPS.some((start) => x > start && x < start + 13) ? 0.88 : 1;
      const color = new THREE.Color().setScalar(worn * ramp);
      const rocky = isRoad ? 0 : rockiness(x, offset);
      hardness.push(rocky);
      if (rocky > 0) color.lerp(rockColor(x, height), rocky);
      colors.push(color.r, color.g, color.b);
      if (row === 0 || i === 0) continue;
      const here = row * (columns + 1) + i;
      const [left, up] = [here - 1, here - columns - 1];
      const corners = [here, left, up, up - 1].map((corner) => hardness[corner] ?? 0);
      const into = corners.reduce((sum, each) => sum + each) > 2 ? hard : index;
      into.push(
        ...(downwards
          ? [here, left, up - 1, up, here, up - 1]
          : [up - 1, left, here, up - 1, here, up]),
      );
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(spots, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex([...index, ...hard]);
  geometry.computeVertexNormals();
  if (hard.length > 0) {
    geometry.addGroup(0, index.length, 0);
    geometry.addGroup(index.length, hard.length, 1);
  }
  const mesh = new THREE.Mesh(geometry, hard.length > 0 ? [material, rock] : material);
  mesh.receiveShadow = true;
  return mesh;
}

/** Ridges in the haze. They follow the camera a bit, as what is far away seems to. */
function buildHills(): THREE.Group {
  const group = new THREE.Group();
  [
    { z: -112, color: '#8f7f6d', high: 5, seed: 1 },
    { z: -165, color: '#b8957c', high: 9, seed: 2 },
    { z: -230, color: '#d9a582', high: 15, seed: 3 },
  ].forEach(({ z, color, high, seed }) => {
    const shape = new THREE.Shape();
    shape.moveTo(-500, -40);
    for (let x = -500; x <= 1200; x += 8) {
      const wave =
        Math.sin(x * 0.011 + seed * 9) +
        0.5 * Math.sin(x * 0.027 + seed) +
        0.2 * Math.sin(x * 0.09);
      shape.lineTo(x, high * (0.62 + 0.24 * wave));
    }
    shape.lineTo(1200, -40);
    const ridge = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color, fog: false }),
    );
    ridge.position.z = z;
    group.add(ridge);
  });
  return group;
}

/** The same around whoever looks along the road. They stay as far from the camera. */
export function buildHorizon(): THREE.Group {
  const group = new THREE.Group();
  const steps = 120;
  [
    { radius: 205, color: '#a58a72', high: 8, seed: 4 },
    { radius: 240, color: '#c09a7e', high: 17, seed: 5 },
    { radius: 275, color: '#dca585', high: 29, seed: 6 },
  ].forEach(({ radius, color, high, seed }) => {
    const places: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps - 0.5) * 3.4;
      const on = angle * radius;
      const wave = Math.sin(on * 0.013 + seed * 9) + 0.5 * Math.sin(on * 0.031 + seed);
      const [x, z] = [radius * Math.cos(angle), radius * Math.sin(angle)];
      places.push(x, -90, z, x, high * (0.6 + 0.25 * wave), z);
      const at = i * 2;
      if (i < steps) index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
    shape.setIndex(index);
    const paint = { color, fog: false, side: THREE.DoubleSide };
    group.add(new THREE.Mesh(shape, new THREE.MeshBasicMaterial(paint)));
  });
  return group;
}

function buildWires(): THREE.LineSegments {
  const points: number[] = [];
  for (let x = ENDS.from; x + 38 < ENDS.to; x += 38) {
    for (const side of [-1, 1]) {
      if (cliffAt(x) > 0.02 || cliffAt(x + 38) > 0.02) continue;
      const end = (from: number) => heightBeside(from, FAR - 2.2) + 7.9;
      const [a, b] = [end(x), end(x + 38)];
      const [z, to] = [atOffset(x, FAR - 2.2 + side), atOffset(x + 38, FAR - 2.2 + side)];
      const at = (t: number) => [x + t * 38, a + (b - a) * t - 4.4 * t * (1 - t), z + (to - z) * t];
      for (let i = 0; i < 8; i++) points.push(...at(i / 8), ...at((i + 1) / 8));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#2b2622' }));
}

function buildSign(index: number, place: THREE.Matrix4): THREE.Mesh {
  const [small, big, note] = SIGNS[index % SIGNS.length] ?? SIGNS[0];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 236];
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  const [paper, ink] = index % 2 ? ['#e9dcb8', '#8a2a1e'] : ['#2f5a4a', '#f4e6bd'];
  context.fillStyle = paper;
  context.fillRect(0, 0, 512, 236);
  context.strokeStyle = context.fillStyle = ink;
  context.lineWidth = 6;
  context.strokeRect(12, 12, 488, 212);
  context.textAlign = 'center';
  const write = (text: string, y: number, size: number) => {
    context.font = `${size}px Impact, "Arial Narrow Bold", sans-serif`;
    context.fillText(text, 256, y, 460);
  };
  write(small, 74, 46);
  write(big, 154, 78);
  write(note, 206, 34);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 2.95),
    new THREE.MeshLambertMaterial({ map }),
  );
  sign.applyMatrix4(place.clone().multiply(new THREE.Matrix4().makeTranslation(0, 4, 0.09)));
  return sign;
}
