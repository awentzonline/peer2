import * as THREE from 'three';

/** A mesh that can be bent out of shape. It always starts again from its original shape. */
export class Deformable {
  readonly mesh: THREE.Mesh;
  readonly #original: Float32Array;

  /** Gives the mesh a geometry of its own, so that other copies of the model stay as they are. */
  constructor(mesh: THREE.Mesh) {
    this.mesh = mesh;
    mesh.geometry = mesh.geometry.clone();
    const position = mesh.geometry.getAttribute('position');
    this.#original = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      this.#original.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
    }
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(this.#original.slice(), 3));
  }

  /** `bend` moves a point of the original shape. Points at the same place must move alike. */
  deform(bend: (point: THREE.Vector3) => void): void {
    const position = this.mesh.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromArray(this.#original, i * 3);
      bend(point);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
