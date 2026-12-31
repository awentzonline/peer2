import { createInstances, getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import {
  FORTS,
  fortAt,
  groundHeight,
  type Land,
  LENGTH,
  noise,
  type Region,
  regionAt,
  regionMix,
  riverAt,
  riverX,
  roughness,
  smooth,
  trailZ,
  waterDepth,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { GrassView } from './grass-view.ts';
import { lifeOf, PondShape, type Sample, sinkAt, waterMaterial } from './pond-view.ts';

const COLUMN = 2.5;
const FROM = -90;
const TO = LENGTH + 110;
const CHUNK = 40; // columns
/** Rows of the ground run along the trail, close together where its ruts are. */
const ROWS = (() => {
  const half = [0, 0.5, 0.75, 1.15, 1.45, 2.2, 3.5, 5.5, 8];
  for (let z = 11; z <= 50; z += 3) half.push(z);
  for (let z = 56; z <= 170; z += 6) half.push(z);
  return [
    ...half
      .slice(1)
      .reverse()
      .map((z) => -z),
    ...half,
  ];
})();

const tones = (...hexes: [string, string]) =>
  hexes.map((hex) => new THREE.Color(hex)) as [THREE.Color, THREE.Color];
const GRASS: Record<Region['name'], [THREE.Color, THREE.Color]> = {
  prairie: tones('#7d9448', '#97a558'),
  plains: tones('#aa9c58', '#bfae6c'),
  badlands: tones('#bd8658', '#cf9f70'),
  mountains: tones('#dfe6ea', '#f2f5f7'),
  valley: tones('#5c8445', '#739a52'),
};
const ROCKY: Record<Region['name'], THREE.Color> = {
  prairie: new THREE.Color('#8d8266'),
  plains: new THREE.Color('#96825e'),
  badlands: new THREE.Color('#8f5a3c'),
  mountains: new THREE.Color('#7f8288'),
  valley: new THREE.Color('#7a7a62'),
};
const DIRT = new THREE.Color('#8a6a48');
const RUT = new THREE.Color('#5f4630');
const SAND = new THREE.Color('#a8946c');

/** What grows and lies around, and how many of them per 100 m of the valley. */
const SCENERY: Record<Region['name'], Record<string, number>> = {
  prairie: { oak: 15, bush: 26, flowers: 130, rock_grey: 5, stone_grey: 10, sage: 8 },
  plains: { oak: 5, bush: 14, flowers: 30, rock_grey: 7, stone_grey: 18, sage: 40, bones: 1 },
  badlands: { sage: 80, cactus: 16, rock_red: 16, stone_red: 40, deadtree: 5, bones: 3 },
  mountains: { snowpine: 80, pine: 22, rock_grey: 20, stone_grey: 22, deadtree: 5 },
  valley: { fir: 72, pine: 26, oak: 14, bush: 34, flowers: 90, rock_grey: 6, stone_grey: 8 },
};
/** How much of the ground has grass on it. */
const GRASSY: Record<Region['name'], number> = {
  ...{ prairie: 1, plains: 0.8, badlands: 0.05, mountains: 0, valley: 0.9 },
};
const TREES = ['oak', 'pine', 'snowpine', 'fir', 'deadtree', 'cactus'];
/** These stand together in groves, so some of the number above are left out in between. */
const GROVES = ['oak', 'pine', 'snowpine', 'fir'];
/** Too small for a shadow that anybody would miss. */
const FLAT = ['flowers', 'lily'];

/**
 * Everything that stands still. It is built again for each journey, as the land changes. That takes
 * about half a second, so `build` can do it bit by bit.
 */
export class LandView {
  readonly object = new THREE.Group();
  readonly land: Land;
  readonly #chunks: { object: THREE.Object3D; x: number }[] = [];
  readonly #time = { value: 0 };
  readonly #ripples: THREE.Texture;
  /** Made here, and not shared with the next one. */
  readonly #own: { dispose(): void }[] = [];
  readonly #work: Iterator<void>;
  #grass: GrassView | undefined;

  constructor(assets: GameAssets, land: Land) {
    this.land = land;
    this.#ripples = assets.ripples.clone();
    this.#ripples.wrapS = this.#ripples.wrapT = THREE.RepeatWrapping;
    // It has numbers for the shader, and no colours.
    this.#ripples.colorSpace = THREE.NoColorSpace;
    this.#own.push(this.#ripples);
    this.#work = this.#buildAll(assets);
  }

  /** Goes on building for about `ms`, or to the end. Returns whether everything is there. */
  build(ms = Number.POSITIVE_INFINITY): boolean {
    const end = performance.now() + ms;
    do {
      if (this.#work.next().done) return true;
    } while (performance.now() < end);
    return false;
  }

  update(time: number, camera: THREE.Vector3): void {
    this.#time.value = time;
    this.#grass?.grow(camera.x, camera.z);
    for (const { object, x } of this.#chunks) object.visible = Math.abs(x - camera.x) < 330;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.#grass?.dispose();
    for (const thing of this.#own) thing.dispose();
    this.object.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) child.dispose();
    });
  }

  /** Pauses after every piece of work, each of which takes a few milliseconds at most. */
  *#buildAll(assets: GameAssets): Generator<void> {
    yield* this.#buildGround(assets);
    yield* this.#buildRivers();
    yield* this.#scatter(assets);
    this.#buildLandmarks(assets);
  }

  *#buildGround(assets: GameAssets): Generator<void> {
    const columns = Math.round((TO - FROM) / COLUMN);
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i <= columns; i++) {
      const x = FROM + i * COLUMN;
      const middle = trailZ(x);
      for (const row of ROWS) {
        const z = middle + row;
        const y = groundHeight(this.land, x, z);
        positions.push(x, y, z);
        uvs.push(x / 9, z / 9);
        const { r, g, b } = this.#colorAt(x, z, y);
        colors.push(r, g, b);
      }
      yield;
    }
    const attributes = new THREE.BufferGeometry();
    attributes.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    attributes.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    attributes.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const indexOf = (first: number, last: number) => {
      const index: number[] = [];
      const width = ROWS.length;
      for (let i = first; i < last; i++) {
        for (let j = 0; j < width - 1; j++) {
          const at = i * width + j;
          index.push(at, at + 1, at + width + 1, at, at + width + 1, at + width);
        }
      }
      return index;
    };
    attributes.setIndex(indexOf(0, columns));
    yield;
    attributes.computeVertexNormals();
    yield;
    // Water holes have finer ground of their own, and this must not stick out of it.
    const sunk = new THREE.Float32BufferAttribute(positions, 3);
    for (let i = 0; i < sunk.count; i++) {
      sunk.setY(i, sunk.getY(i) - sinkAt(this.land, sunk.getX(i), sunk.getZ(i)));
    }
    attributes.setAttribute('position', sunk);
    yield;
    const sample = this.#sampler(attributes);

    const map = assets.ground.clone();
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    const material = new THREE.MeshLambertMaterial({ map, vertexColors: true });
    this.#own.push(map, material);
    yield* this.#buildPonds(sample, material);
    for (let first = 0; first < columns; first += CHUNK) {
      const last = Math.min(columns, first + CHUNK);
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'uv', 'color', 'normal']) {
        geometry.setAttribute(name, attributes.getAttribute(name));
      }
      geometry.setIndex(indexOf(first, last));
      const x = FROM + ((first + last) / 2) * COLUMN;
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 20, trailZ(x)), 200);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.#own.push(geometry);
      this.#addChunk(mesh, x);
      yield;
    }
    yield* this.#growGrass(assets, sample);
  }

  /** The first squares, and so its shader, are there from the beginning: where every journey starts. */
  *#growGrass(assets: GameAssets, sample: (x: number, z: number) => Sample): Generator<void> {
    const tuft = getPart(assets.scenery, 'grass');
    if (!(tuft instanceof THREE.Mesh)) throw new Error('The grass has to be a single mesh');
    this.#grass = new GrassView(this.land, tuft.geometry, this.#time, sample, (x) => {
      const { from, to, t } = regionMix(x);
      return GRASSY[from.name] * (1 - t) + GRASSY[to.name] * t;
    });
    this.object.add(this.#grass.object);
    for (let i = 0; i < 6; i++) {
      this.#grass.grow(4, 3);
      yield;
    }
  }

  /** Finds height, colour and normal between the corners of the coarse ground. */
  #sampler(ground: THREE.BufferGeometry): (x: number, z: number) => Sample {
    const [position, normal, color] = ['position', 'normal', 'color'].map((name) =>
      ground.getAttribute(name),
    ) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
    return (x, z) => {
      const column = Math.floor((x - FROM) / COLUMN);
      const u = (x - FROM) / COLUMN - column;
      const [here, next] = [FROM + column * COLUMN, FROM + (column + 1) * COLUMN];
      const off = z - (trailZ(here) * (1 - u) + trailZ(next) * u);
      const row = Math.max(0, ROWS.findIndex((edge) => edge > off) - 1);
      const [low = 0, high = 1] = [ROWS[row], ROWS[row + 1]];
      const v = (off - low) / (high - low);
      const a = column * ROWS.length + row;
      const c = a + ROWS.length + 1;
      // The same two triangles that are drawn.
      const [b, wa, wb, wc] = v >= u ? [a + 1, 1 - v, v - u, u] : [c - 1, 1 - u, u - v, v];
      const mix = (from: THREE.BufferAttribute, part: 0 | 1 | 2) =>
        from.getComponent(a, part) * wa +
        from.getComponent(b, part) * wb +
        from.getComponent(c, part) * wc;
      return {
        height: mix(position, 1),
        color: new THREE.Color(mix(color, 0), mix(color, 1), mix(color, 2)),
        normal: new THREE.Vector3(mix(normal, 0), mix(normal, 1), mix(normal, 2)),
      };
    };
  }

  #colorAt(x: number, z: number, y: number): THREE.Color {
    const { from, to, t } = regionMix(x);
    const patch = hash(Math.floor(x / 5), Math.floor(z / 5), 21);
    const grass = (region: Region) => {
      const [dark, light] = GRASS[region.name];
      return dark.clone().lerp(light, patch);
    };
    const result = grass(from);
    if (t > 0) result.lerp(grass(to), t);
    const slope =
      Math.abs(groundHeight(this.land, x + 1, z) - y) +
      Math.abs(groundHeight(this.land, x, z + 1) - y);
    const rocky = Math.max(roughness(x, z) * 0.8, smooth((slope - 0.55) / 0.5));
    result.lerp(ROCKY[(t < 0.5 ? from : to).name], rocky);
    // The trail: a worn strip with two ruts. It ends at the last houses.
    const off = Math.abs(z - trailZ(x));
    const worn = 1 - smooth((off - 2) / 2.2);
    result.lerp(DIRT, worn * 0.72);
    if (off > 0.6 && off < 1.3)
      result.lerp(RUT, 0.4 + 0.4 * noise(x / 6, z < trailZ(x) ? 0 : 9, 34));
    const river = riverAt(this.land, x, z, 5);
    if (river) {
      const across = Math.abs(x - riverX(river, z)) - river.half;
      result.lerp(SAND, 1 - smooth(across / 5));
    }
    return result;
  }

  *#buildRivers(): Generator<void> {
    const water = waterMaterial(this.#ripples, this.#time, 1.1);
    this.#own.push(water);
    const shallow = new THREE.Color('#8fbdb0');
    const deep = new THREE.Color('#1f5270');
    // From bank to bank, close together where it gets deep.
    const across = [-1, -0.94, -0.86, -0.74, -0.5, 0, 0.5, 0.74, 0.86, 0.94, 1];
    for (const river of this.land.rivers) {
      const positions: number[] = [];
      const colors: number[] = [];
      const index: number[] = [];
      let row = 0;
      for (let z = -190; z <= 190; z += 2.5, row++) {
        across.forEach((share, i) => {
          const x = riverX(river, z) + share * river.half;
          positions.push(x, river.level, z);
          const depth = waterDepth(this.land, x, z);
          const tone = shallow.clone().lerp(deep, smooth((depth - 0.3) / 1));
          colors.push(tone.r, tone.g, tone.b, 0.25 + 0.68 * smooth(depth / 0.35));
          if (row === 0 || i === across.length - 1) return;
          const at = row * across.length + i;
          const before = at - across.length;
          index.push(before, at, at + 1, before, at + 1, before + 1);
        });
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
      const clean = new Float32Array(positions.length / 3);
      geometry.setAttribute('foul', new THREE.BufferAttribute(clean, 1));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, water);
      mesh.receiveShadow = true;
      this.#own.push(geometry);
      this.#addChunk(mesh, river.x);
      yield;
    }
  }

  *#buildPonds(sample: (x: number, z: number) => Sample, ground: THREE.Material): Generator<void> {
    const water = waterMaterial(this.#ripples, this.#time);
    this.#own.push(water);
    for (const [i, pond] of this.land.ponds.entries()) {
      const shape = new PondShape(this.land, i, pond);
      for (const [geometry, material] of [
        [shape.buildBank(sample), ground],
        [shape.buildWater(), water],
      ] as const) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.receiveShadow = true;
        this.#own.push(geometry);
        this.#addChunk(mesh, pond.x);
        yield;
      }
    }
  }

  *#scatter(assets: GameAssets): Generator<void> {
    const up = new THREE.Vector3(0, 1, 0);
    for (let start = FROM; start < TO; start += 100) {
      const places = new Map<string, { at: THREE.Matrix4; tone: THREE.Color }[]>();
      const { from, to, t } = regionMix(start + 50);
      for (const [region, share] of [
        [from, 1 - t],
        [to, t],
      ] as const) {
        for (const [name, count] of Object.entries(SCENERY[region.name])) {
          const salt = 100 + Object.keys(SCENERY[region.name]).indexOf(name);
          for (let i = 0; i < count * share; i++) {
            const id = start * 1000 + i;
            const x = start + hash(id, salt, 1) * 100;
            const wide = name === 'flowers' ? 45 : 125;
            const z = trailZ(x) + (hash(id, salt, 2) - 0.5) * 2 * wide;
            const tree = TREES.includes(name);
            if (!this.#isFree(x, z, tree ? 9 : 5)) continue;
            if (GROVES.includes(name)) {
              const grove = smooth((noise(x / 32, z / 32, 33) - 0.25) / 0.4);
              if (hash(id, salt, 6) > 0.12 + 0.88 * grove) continue;
            }
            const scale = (tree ? 0.8 : 0.7) + hash(id, salt, 3) * 0.75;
            const y = groundHeight(this.land, x, z) - (tree ? 0.15 : 0.03);
            const at = new THREE.Matrix4().compose(
              new THREE.Vector3(x, y, z),
              new THREE.Quaternion().setFromAxisAngle(up, hash(id, salt, 4) * 6.3),
              new THREE.Vector3(scale, scale, scale),
            );
            // Some are yellower than others.
            const [bright, warm] = [0.85 + hash(id, salt, 5) * 0.3, hash(id, salt, 7) * 0.16];
            const tone = new THREE.Color(bright * (1 + warm), bright, bright * (1 - warm));
            const list = places.get(name) ?? [];
            list.push({ at, tone });
            places.set(name, list);
          }
          yield;
        }
      }
      this.#addStones(start, places);
      this.#addReeds(start, places);
      yield;
      this.land.ponds.forEach((pond, i) => {
        if (pond.x < start || pond.x >= start + 100) return;
        for (const { name, at, tone } of lifeOf(this.land, i, pond)) {
          const list = places.get(name) ?? [];
          list.push({ at, tone });
          places.set(name, list);
        }
      });
      for (const [name, list] of places) {
        const copies = createInstances(
          getPart(assets.scenery, name),
          list.map(({ at }) => at),
          list.map(({ tone }) => tone),
        );
        for (const mesh of copies.children) {
          mesh.castShadow = !FLAT.includes(name);
          mesh.receiveShadow = true;
        }
        this.#addChunk(copies, start + 50);
        yield;
      }
    }
  }

  /** Where the ground is hard on wagons, everybody can see why. */
  #addStones(start: number, places: Map<string, { at: THREE.Matrix4; tone: THREE.Color }[]>): void {
    for (let i = 0; i < 260; i++) {
      const id = start * 1000 + i;
      const x = start + hash(id, 60, 1) * 100;
      const z = trailZ(x) + (hash(id, 60, 2) - 0.5) * 150;
      if (roughness(x, z) < 0.3 + hash(id, 60, 3) * 0.4 || !this.#isFree(x, z, 8)) continue;
      const scale = 0.25 + hash(id, 60, 4) * 0.5;
      const at = new THREE.Matrix4()
        .makeRotationY(hash(id, 60, 5) * 6)
        .scale(new THREE.Vector3(scale, scale, scale))
        .setPosition(x, groundHeight(this.land, x, z) - 0.05, z);
      const name = regionAt(x).name === 'badlands' ? 'stone_red' : 'stone_grey';
      const list = places.get(name) ?? [];
      list.push({ at, tone: new THREE.Color().setScalar(0.8 + hash(id, 60, 6) * 0.3) });
      places.set(name, list);
    }
  }

  /** Along the rivers, but not where they can be crossed: that has to be easy to see. */
  #addReeds(start: number, places: Map<string, { at: THREE.Matrix4; tone: THREE.Color }[]>): void {
    const list = places.get('cattail') ?? [];
    for (const river of this.land.rivers) {
      if (river.x < start || river.x >= start + 100 || regionAt(river.x).name === 'mountains') {
        continue;
      }
      for (let i = 0; i < 420; i++) {
        const dice = (salt: number) => hash(river.x * 1000 + i, salt, 61);
        const z = (dice(1) - 0.5) * 240;
        const side = dice(2) < 0.5 ? -1 : 1;
        if (Math.abs(z - river.ford) < 14 || Math.abs(z - trailZ(river.x)) < 10) continue;
        if (noise(z / 9, side * 5, river.x) < 0.52) continue;
        const x = riverX(river, z) + side * (river.half + 0.5 - dice(3) * 1.5);
        const scale = 0.75 + dice(4) * 0.55;
        const at = new THREE.Matrix4()
          .makeRotationY(dice(5) * 6.3)
          .scale(new THREE.Vector3(scale, scale, scale))
          .setPosition(x, groundHeight(this.land, x, z) - 0.06, z);
        list.push({ at, tone: new THREE.Color().setScalar(0.8 + dice(6) * 0.4) });
      }
    }
    if (list.length > 0) places.set('cattail', list);
  }

  #isFree(x: number, z: number, fromTrail: number): boolean {
    if (Math.abs(z - trailZ(x)) < fromTrail || riverAt(this.land, x, z, 1.5)) return false;
    if (x < 40 && Math.abs(z) < 34) return false; // Independence
    if (x > LENGTH - 25 && Math.abs(z) < 34) return false; // Oregon City
    const clear = (at: { x: number; z: number }, reach: number) =>
      Math.hypot(x - at.x, z - at.z) > reach;
    return (
      this.land.ponds.every((pond) => clear(pond, pond.radius + 1)) &&
      FORTS.every((fort) => clear(fortAt(fort.x), 16))
    );
  }

  #buildLandmarks(assets: GameAssets): void {
    const place = (name: string, x: number, z: number, turn = 0, scale = 1, sink = 0) => {
      const copy = getPart(assets.scenery, name).clone();
      copy.position.set(x, groundHeight(this.land, x, z) - sink, z);
      copy.rotation.y = turn;
      copy.scale.setScalar(scale);
      copy.traverse((child) => {
        child.castShadow = child.receiveShadow = child instanceof THREE.Mesh;
      });
      this.#addChunk(copy, x);
    };
    const west = Math.PI / 2;
    // Doors look at the street, which runs from east to west.
    for (const [x, z] of [
      [-34, 13],
      [-24, 14],
      [-13, 15],
      [-30, -13],
      [-19, -14],
      [-8, -14],
      [14, -17],
      [26, -18],
    ] as const) {
      place('house', x, z, z > 0 ? Math.PI : 0, 0.95 + hash(x, z, 1) * 0.2, 0.1);
    }
    for (const [x, z] of [
      [6, 14],
      [17, 15],
      [28, 14],
      [6, -14],
      [18, -15],
      [30, -14],
      [42, 6],
      [42, -7],
    ] as const) {
      place('house', LENGTH + x, z, x > 40 ? -west : z > 0 ? Math.PI : 0, 1.05, 0.1);
    }
    place('arch', LENGTH - 6, 0, west);
    for (const { x } of FORTS) {
      const at = fortAt(x);
      place('fort', at.x, at.z, Math.PI, 0.9, 0.2);
    }
    place('chimney_rock', 572, 102, 0, 0.95, 5);
    for (const [x, z] of [
      [690, 128],
      [745, -132],
      [800, 138],
      [850, -124],
      [905, 140],
      [655, -140],
    ] as const) {
      place('mesa', x, z, x, 1 + hash(x, 1, 1), 12);
    }
    for (let i = 0; i < 9; i++) {
      place(
        'peak',
        955 + i * 38,
        (i % 2 ? 1 : -1) * (175 + hash(i, 1, 2) * 25),
        i,
        0.8 + hash(i, 2, 2) * 0.5,
        22,
      );
    }
    this.land.ponds.forEach((pond, i) => {
      if (pond.bad && hash(this.land.seed, i, 31) < 0.7) {
        place('bones', pond.x + pond.radius + 1.6, pond.z + 1, i);
      }
    });
  }

  #addChunk(object: THREE.Object3D, x: number): void {
    this.#chunks.push({ object, x });
    this.object.add(object);
  }
}
