import { createInstances, getPart } from '@peer/engine';
import { hash } from '@peer/net';
import * as THREE from 'three';
import {
  FORTS,
  fortAt,
  groundHeight,
  type Land,
  LENGTH,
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
import { lifeOf, PondShape, pondMaterial, type Sample, sinkAt } from './pond-view.ts';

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

const GRASS: Record<Region['name'], [string, string]> = {
  prairie: ['#7d9448', '#97a558'],
  plains: ['#aa9c58', '#bfae6c'],
  badlands: ['#bd8658', '#cf9f70'],
  mountains: ['#dfe6ea', '#f2f5f7'],
  valley: ['#5c8445', '#739a52'],
};
const ROCKY: Record<Region['name'], string> = {
  ...{ prairie: '#8d8266', plains: '#96825e', badlands: '#8f5a3c', mountains: '#7f8288' },
  valley: '#7a7a62',
};
const DIRT = new THREE.Color('#8a6a48');
const RUT = new THREE.Color('#5f4630');
const SAND = new THREE.Color('#a8946c');

/** What grows and lies around, and how many of them per 100 m of the valley. */
const SCENERY: Record<Region['name'], Record<string, number>> = {
  prairie: { grass: 620, oak: 9, rock_grey: 5, sage: 8 },
  plains: { grass: 460, oak: 3, rock_grey: 9, sage: 26, bones: 1 },
  badlands: { sage: 60, cactus: 16, rock_red: 22, deadtree: 5, bones: 3 },
  mountains: { snowpine: 48, pine: 14, rock_grey: 24, deadtree: 4 },
  valley: { fir: 40, pine: 16, oak: 9, grass: 420, rock_grey: 6 },
};
const TREES = ['oak', 'pine', 'snowpine', 'fir', 'deadtree', 'cactus'];

/**
 * Everything that stands still. It is built again for each journey, as the land changes. That takes
 * about half a second, so `build` can do it bit by bit.
 */
export class LandView {
  readonly object = new THREE.Group();
  readonly land: Land;
  readonly #chunks: { object: THREE.Object3D; x: number }[] = [];
  readonly #waters: THREE.Texture[] = [];
  readonly #time = { value: 0 };
  readonly #ripples: THREE.Texture;
  /** Made here, and not shared with the next one. */
  readonly #own: { dispose(): void }[] = [];
  readonly #work: Iterator<void>;

  constructor(assets: GameAssets, land: Land) {
    this.land = land;
    this.#ripples = assets.ripples.clone();
    this.#ripples.wrapS = this.#ripples.wrapT = THREE.RepeatWrapping;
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
    this.#waters.forEach((water, i) => {
      water.offset.set(Math.sin(time * 0.2 + i) * 0.02, -time * 0.11);
    });
    for (const { object, x } of this.#chunks) object.visible = Math.abs(x - camera.x) < 330;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const thing of this.#own) thing.dispose();
    this.object.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) child.dispose();
    });
  }

  /** Pauses after every piece of work, each of which takes a few milliseconds at most. */
  *#buildAll(assets: GameAssets): Generator<void> {
    yield* this.#buildGround(assets.ground);
    yield* this.#buildRivers(assets.ripples);
    yield* this.#scatter(assets);
    this.#buildLandmarks(assets);
  }

  *#buildGround(texture: THREE.Texture): Generator<void> {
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

    const map = texture.clone();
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
      return new THREE.Color(dark).lerp(new THREE.Color(light), patch);
    };
    const result = grass(from).lerp(grass(to), t);
    const slope =
      Math.abs(groundHeight(this.land, x + 1, z) - y) +
      Math.abs(groundHeight(this.land, x, z + 1) - y);
    const rocky = Math.max(roughness(x, z) * 0.8, smooth((slope - 0.55) / 0.5));
    result.lerp(new THREE.Color(ROCKY[(t < 0.5 ? from : to).name]), rocky);
    // The trail: a worn strip with two ruts. It ends at the last houses.
    const off = Math.abs(z - trailZ(x));
    const worn = 1 - smooth((off - 2) / 2.2);
    result.lerp(DIRT, worn * 0.72);
    if (off > 0.6 && off < 1.3) result.lerp(RUT, 0.75);
    const river = riverAt(this.land, x, z, 5);
    if (river) {
      const across = Math.abs(x - riverX(river, z)) - river.half;
      result.lerp(SAND, 1 - smooth(across / 5));
    }
    return result;
  }

  *#buildRivers(texture: THREE.Texture): Generator<void> {
    const waterOf = (repeatX: number, repeatZ: number) => {
      const map = texture.clone();
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(repeatX, repeatZ);
      this.#waters.push(map);
      const material = new THREE.MeshLambertMaterial({
        ...{ map, vertexColors: true, transparent: true, opacity: 0.86 },
      });
      this.#own.push(map, material);
      return material;
    };
    const shallow = new THREE.Color('#9cc6bd');
    const deep = new THREE.Color('#2f5f80');
    for (const river of this.land.rivers) {
      const positions: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const index: number[] = [];
      const across = 8;
      let row = 0;
      for (let z = -190; z <= 190; z += 2.5, row++) {
        for (let i = 0; i <= across; i++) {
          const x = riverX(river, z) + (i / across - 0.5) * 2 * river.half;
          positions.push(x, river.level, z);
          uvs.push(i / across, z / 40);
          const tone = shallow.clone().lerp(deep, smooth((waterDepth(this.land, x, z) - 0.3) / 1));
          colors.push(tone.r, tone.g, tone.b);
          if (row === 0 || i === across) continue;
          const at = row * (across + 1) + i;
          index.push(at - across - 1, at, at + 1, at - across - 1, at + 1, at - across);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, waterOf(river.half / 8, 3));
      mesh.receiveShadow = true;
      this.#own.push(geometry);
      this.#addChunk(mesh, river.x);
      yield;
    }
  }

  *#buildPonds(sample: (x: number, z: number) => Sample, ground: THREE.Material): Generator<void> {
    const ripples = this.#ripples;
    const water = pondMaterial(ripples, this.#time);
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
            const wide = name === 'grass' ? 55 : 125;
            const z = trailZ(x) + (hash(id, salt, 2) - 0.5) * 2 * wide;
            const tree = TREES.includes(name);
            if (!this.#isFree(x, z, tree ? 9 : name === 'grass' ? 3 : 5)) continue;
            const scale = (tree ? 0.8 : 0.7) + hash(id, salt, 3) * 0.75;
            const y = groundHeight(this.land, x, z) - (tree ? 0.15 : 0.03);
            const at = new THREE.Matrix4().compose(
              new THREE.Vector3(x, y, z),
              new THREE.Quaternion().setFromAxisAngle(up, hash(id, salt, 4) * 6.3),
              new THREE.Vector3(scale, scale, scale),
            );
            const [dark, light] = GRASS[regionAt(x).name];
            const shade = new THREE.Color(dark).lerp(new THREE.Color(light), hash(id, salt, 5));
            const tone =
              name === 'grass'
                ? shade.multiplyScalar(1.7) // its blades stand upright and get little light
                : new THREE.Color().setScalar(0.85 + hash(id, salt, 5) * 0.3);
            const list = places.get(name) ?? [];
            list.push({ at, tone });
            places.set(name, list);
          }
          yield;
        }
      }
      this.#addStones(start, places);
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
          mesh.castShadow = name !== 'grass';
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
      const name = regionAt(x).name === 'badlands' ? 'rock_red' : 'rock_grey';
      const list = places.get(name) ?? [];
      list.push({ at, tone: new THREE.Color().setScalar(0.8 + hash(id, 60, 6) * 0.3) });
      places.set(name, list);
    }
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
