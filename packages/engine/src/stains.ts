import * as THREE from 'three';

const SPOKES = 11;
/** The middle, a ring, and the edge. */
const POINTS = 1 + SPOKES * 2;
const TRIANGLES = SPOKES * 3;
const LIFT = 0.025;
/** Spreads in steps of this many metres: finding the height of the ground takes long. */
const STEP = 0.015;

export interface Stain {
  x: number;
  z: number;
  /** Metres. */
  radius: number;
  color: THREE.ColorRepresentation;
  /** Seconds until it has spread to its full size. */
  spreads?: number;
}

interface Growing extends Stain {
  slot: number;
  age: number;
  spreads: number;
  shape: number[];
  /** The radius that is drawn now. */
  grown: number;
}

/** Puddles and splats that lie on uneven ground. The newest replace the oldest. */
export class Stains {
  readonly object: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  readonly #capacity: number;
  readonly #groundHeight: (x: number, z: number) => number;
  readonly #position: THREE.BufferAttribute;
  readonly #color: THREE.BufferAttribute;
  #growing: Growing[] = [];
  #next = 0;

  constructor(groundHeight: (x: number, z: number) => number, capacity = 400) {
    this.#groundHeight = groundHeight;
    this.#capacity = capacity;
    const geometry = new THREE.BufferGeometry();
    this.#position = new THREE.BufferAttribute(new Float32Array(capacity * POINTS * 3), 3);
    this.#color = new THREE.BufferAttribute(new Float32Array(capacity * POINTS * 4), 4);
    const normal = new Float32Array(capacity * POINTS * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
    geometry.setAttribute('position', this.#position);
    geometry.setAttribute('color', this.#color);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    const index: number[] = [];
    for (let slot = 0; slot < capacity; slot++) {
      const middle = slot * POINTS;
      for (let i = 0; i < SPOKES; i++) {
        const [a, b] = [middle + 1 + i, middle + 1 + ((i + 1) % SPOKES)];
        const [far, farther] = [a + SPOKES, b + SPOKES];
        index.push(middle, a, b, a, far, b, b, far, farther);
      }
    }
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    this.object = new THREE.Mesh(
      geometry,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
  }

  add(stain: Stain): void {
    const slot = this.#next++ % this.#capacity;
    this.#growing = this.#growing.filter((other) => other.slot !== slot);
    // Some spokes reach much further, as in a splat.
    const shape = Array.from({ length: SPOKES }, () => 0.65 + Math.random() ** 3 * 0.8);
    const { spreads = 0.12 } = stain;
    const color = new THREE.Color(stain.color);
    for (let i = 0; i < POINTS; i++) {
      const shade = i === 0 ? 0.8 : 1;
      const opacity = i <= SPOKES ? 0.92 : 0.75;
      this.#color.setXYZW(
        slot * POINTS + i,
        color.r * shade,
        color.g * shade,
        color.b * shade,
        opacity,
      );
    }
    this.#color.addUpdateRange(slot * POINTS * 4, POINTS * 4);
    this.#color.needsUpdate = true;
    const growing = { ...stain, spreads, slot, shape, age: 0, grown: 0 };
    this.#growing.push(growing);
    this.#place(growing, sizeOf(growing));
    const drawn = Math.min(this.#next, this.#capacity) * TRIANGLES * 3;
    this.object.geometry.setDrawRange(0, drawn);
  }

  update(delta: number): void {
    this.#growing = this.#growing.filter((stain) => {
      stain.age += delta;
      const done = stain.age >= stain.spreads;
      const size = sizeOf(stain);
      if (done || size > stain.grown + STEP) this.#place(stain, size);
      return !done;
    });
  }

  clear(): void {
    this.#growing = [];
    this.#next = 0;
    this.object.geometry.setDrawRange(0, 0);
  }

  #place(stain: Growing, grown: number): void {
    const { slot, x, z, shape } = stain;
    stain.grown = grown;
    const set = (i: number, px: number, pz: number) => {
      const y = this.#groundHeight(px, pz) + LIFT;
      this.#position.setXYZ(slot * POINTS + i, px, y, pz);
    };
    set(0, x, z);
    shape.forEach((reach, i) => {
      const angle = (i / SPOKES) * 2 * Math.PI;
      const [dx, dz] = [Math.sin(angle) * grown, Math.cos(angle) * grown];
      set(1 + i, x + dx * 0.6, z + dz * 0.6);
      set(1 + SPOKES + i, x + dx * reach, z + dz * reach);
    });
    this.#position.addUpdateRange(slot * POINTS * 3, POINTS * 3);
    this.#position.needsUpdate = true;
  }
}

const sizeOf = ({ radius, age, spreads }: Growing) =>
  radius * (0.25 + 0.75 * Math.min(1, age / spreads) ** 0.6);
