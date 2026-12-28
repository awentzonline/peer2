import * as THREE from 'three';

interface End {
  left: THREE.Vector3;
  right: THREE.Vector3;
  strength: number;
}

/** Marks left on the ground, such as those of tyres. The newest replace the oldest. */
export class Trails {
  readonly object: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly #capacity: number;
  readonly #ends = new Map<string, End>();
  #next = 0;

  constructor(color: THREE.ColorRepresentation, capacity = 3000) {
    this.#capacity = capacity;
    const geometry = new THREE.BufferGeometry();
    const attribute = (size: number) =>
      new THREE.BufferAttribute(new Float32Array(capacity * 4 * size), size);
    geometry.setAttribute('position', attribute(3));
    geometry.setAttribute('color', attribute(4));
    const index: number[] = [];
    for (let i = 0; i < capacity; i++) {
      const at = i * 4;
      index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
    }
    geometry.setIndex(index);
    this.object = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.object.frustumCulled = false;
  }

  /** Continues the trail `key` to here. A strength of 0 (up to 1) ends it. */
  extend(key: string, left: THREE.Vector3, right: THREE.Vector3, strength: number): void {
    const last = this.#ends.get(key);
    if (strength <= 0) {
      this.#ends.delete(key);
      return;
    }
    if (last) {
      const distance = last.left.distanceTo(left);
      if (distance < 0.25) return; // wait until the piece is long enough
      if (distance < 3) this.#add(last, { left, right, strength });
    }
    this.#ends.set(key, { left: left.clone(), right: right.clone(), strength });
  }

  clear(): void {
    this.#ends.clear();
    this.#next = 0;
    this.object.geometry.setDrawRange(0, 0);
  }

  #add(from: End, to: End): void {
    const { geometry } = this.object;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;
    const slot = this.#next % this.#capacity;
    const corners = [
      [from.left, from.strength],
      [from.right, from.strength],
      [to.left, to.strength],
      [to.right, to.strength],
    ] as const;
    corners.forEach(([{ x, y, z }, strength], i) => {
      position.setXYZ(slot * 4 + i, x, y, z);
      color.setXYZW(slot * 4 + i, 1, 1, 1, strength);
    });
    // Upload only what changed.
    position.addUpdateRange(slot * 12, 12);
    color.addUpdateRange(slot * 16, 16);
    position.needsUpdate = color.needsUpdate = true;
    this.#next++;
    geometry.setDrawRange(0, Math.min(this.#next, this.#capacity) * 6);
  }
}
