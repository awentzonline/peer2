import * as THREE from 'three';

/** Draws many copies of a part of a model, each with its own place, in one draw call per material. */
export function createInstances(
  part: THREE.Object3D,
  places: readonly THREE.Matrix4[],
  colors?: readonly THREE.Color[],
): THREE.Group {
  const group = new THREE.Group();
  part.updateWorldMatrix(true, true);
  part.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const copies = new THREE.InstancedMesh(child.geometry, child.material, places.length);
    places.forEach((place, i) => {
      copies.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(place, child.matrixWorld));
      const color = colors?.[i];
      if (color) copies.setColorAt(i, color);
    });
    group.add(copies);
  });
  return group;
}
