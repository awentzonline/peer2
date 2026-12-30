import { createInstances, getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import { groundHeight, LEVEL, RAMPS, TRUCKS } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

/** The road goes from in front of the first lane to behind the last one. */
const NEAR = LEVEL.laneWidth / 2 + 0.5;
const FAR = -(TRUCKS - 1) * LEVEL.laneWidth - LEVEL.laneWidth / 2 - 0.5;
const ENDS = { from: LEVEL.min - 60, to: LEVEL.max + 60 };
const CHUNK = 82;
export const HAZE = '#f2b57c';

/** The rules only know the road. Beside it, the country does what it wants. */
export function heightAt(x: number, z: number): number {
  const road = groundHeight(x);
  if (z > NEAR) {
    // A ditch, so that nothing hides the trucks.
    return road - 0.9 * Math.min(1, (z - NEAR) / 3) ** 1.5 - 0.05 * (z - NEAR);
  }
  if (z >= FAR) return road;
  const away = FAR - z;
  const hills =
    2.6 * Math.sin(x * 0.021 + z * 0.03) + 1.6 * Math.sin(x * 0.047 - z * 0.05 + 2) + away * 0.05;
  const t = Math.min(1, away / 26);
  const smooth = t * t * (3 - 2 * t);
  return road * (1 - smooth) + hills * smooth;
}

const SIGNS = [
  ['MEEMAW’S', 'JERKY', 'don’t ask'],
  ['REPENT', 'they are already here', ''],
  ['UNCLE MERLE’S', 'TIRES & TEETH', 'next exit'],
  ['MISSING', '40 cows', 'and a Kevin'],
  ['BAIT · BEER', 'BAZOOKAS', 'open late'],
  ['HAVE YOU BEEN', 'PROBED?', 'call Big Randy'],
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
  const place = (x: number, z: number, turn = 0, size = 1, sink = 0) =>
    new THREE.Matrix4()
      .makeRotationY(turn)
      .scale(new THREE.Vector3(size, size, size))
      .setPosition(x, heightAt(x, z) - sink, z);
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
        return place(
          x,
          FAR - near - dice(1) ** 1.4 * (far - near),
          dice(2) * 6.3,
          size * (0.75 + dice(3) * 0.5),
          0.05,
        );
      }),
      near < 12,
    );
  const every = (step: number, from = ENDS.from) =>
    Array.from({ length: Math.ceil((ENDS.to - from) / step) }, (_, i) => from + i * step);

  scatter('oak', 1, 75, 9, 65);
  scatter('pine', 2, 190, 30, 80, 1.1);
  scatter('bush', 3, 170, 1.5, 34);
  scatter('deadtree', 4, 22, 5, 30);
  scatter('rock', 5, 60, 1.5, 30, 0.8);
  scatter('grass', 6, 1500, 0.3, 14, 1.5);
  scatter('flowers', 7, 260, 0.4, 14, 1.5);
  scatter('hay', 8, 34, 6, 30);
  // In front of the road, low enough not to hide anything.
  const front = (name: string, seed: number, count: number, size: number) =>
    add(
      name,
      Array.from({ length: count }, (_, i) => {
        const x = ENDS.from + hash(seed, i, 0) * (ENDS.to - ENDS.from);
        const z = NEAR + 0.3 + hash(seed, i, 1) * 5;
        return place(x, z, hash(seed, i, 2) * 6.3, size * (0.7 + hash(seed, i, 3) * 0.6), 0.05);
      }),
    );
  front('grass', 9, 900, 1.5);
  front('flowers', 10, 120, 1.4);
  front('rock', 11, 40, 0.35);

  add(
    'pole',
    every(38).map((x) => place(x, FAR - 2.2, 0)),
    true,
  );
  land.add(buildWires());
  const fenced = (x: number) => Math.sin(x * 0.017) > -0.2;
  add(
    'fence',
    every(4)
      .filter(fenced)
      .map((x) => {
        const rise = Math.atan((heightAt(x + 2, FAR - 3.4) - heightAt(x - 2, FAR - 3.4)) / 4);
        return place(x, FAR - 3.4).multiply(new THREE.Matrix4().makeRotationZ(rise));
      }),
    true,
  );
  // A farm, and then another one.
  const farms = [42, 205, 318, 432, 540, 655];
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
  const homes = [112, 250, 378, 498, 610];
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
    [150, 400, 590].map((x) => place(x, FAR - 34, 0.4, 1.25, 0.3)),
  );
  const corn = (from: number, to: number) =>
    every(2, from)
      .filter((x) => x < to)
      .flatMap((x) =>
        [0, 1, 2].map((row) =>
          place(x + hash(x, row, 1), FAR - 5.5 - row * 1.3, hash(x, row, 2) - 0.5),
        ),
      );
  add('corn', [...corn(60, 98), ...corn(270, 306), ...corn(445, 486)]);
  const boards = [78, 185, 292, 398, 520, 632];
  add(
    'billboard',
    boards.map((x) => place(x, FAR - 6.5)),
    true,
  );
  boards.forEach((x, i) => {
    land.add(buildSign(i, place(x, FAR - 6.5)));
  });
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
  const before = [0, 0.8, 1.7, 3, 5, 8, 13, 20].map((near) => NEAR + near).reverse();
  for (let from = ENDS.from; from < ENDS.to; from += CHUNK) {
    group.add(
      strip(from, across, 0.5, road, (x, z) => [
        x / 9,
        (z + LEVEL.laneWidth / 2) / LEVEL.laneWidth,
      ]),
      strip(from, behind, 1, field, (x, z) => [x / 7, z / 7]),
      strip(from, before, 1, field, (x, z) => [x / 7, z / 7]),
    );
  }
  return group;
}

function strip(
  from: number,
  rows: readonly number[],
  step: number,
  material: THREE.Material,
  spot: (x: number, z: number) => [number, number],
): THREE.Mesh {
  const columns = Math.round(CHUNK / step);
  const [places, spots, colors, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const isRoad = step < 1;
  rows.forEach((z, row) => {
    for (let i = 0; i <= columns; i++) {
      const x = from + i * step;
      places.push(x, heightAt(x, z), z);
      spots.push(...spot(x, z));
      const worn = 0.86 + 0.1 * Math.sin(x * 0.13 + z * 0.4) + 0.07 * Math.sin(x * 0.37 - z);
      const ramp = isRoad && RAMPS.some((start) => x > start && x < start + 13) ? 0.88 : 1;
      colors.push(worn * ramp, worn * ramp, worn * ramp);
      if (row === 0 || i === 0) continue;
      const here = row * (columns + 1) + i;
      const [left, up] = [here - 1, here - columns - 1];
      index.push(up - 1, left, here, up - 1, here, up);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(spots, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(rows[0] !== undefined && (rows[1] ?? 0) < rows[0] ? index.reverse() : index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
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

function buildWires(): THREE.LineSegments {
  const points: number[] = [];
  for (let x = ENDS.from; x + 38 < ENDS.to; x += 38) {
    for (const side of [-1, 1]) {
      const z = FAR - 2.2 + side;
      const [a, b] = [heightAt(x, FAR - 2.2) + 7.9, heightAt(x + 38, FAR - 2.2) + 7.9];
      const at = (t: number) => [x + t * 38, a + (b - a) * t - 4.4 * t * (1 - t), z];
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
  sign.applyMatrix4(place);
  sign.position.add({ x: 0, y: 4, z: 0.09 });
  return sign;
}
