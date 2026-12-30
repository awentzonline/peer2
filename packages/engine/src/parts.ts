import * as THREE from 'three';

/** A copy of a part at its place in the world, with its origin in its middle. */
export function detach(part: THREE.Mesh): THREE.Object3D {
  const copy = part.clone();
  copy.visible = true;
  part.updateWorldMatrix(true, false);
  copy.geometry = part.geometry.clone();
  copy.geometry.computeBoundingBox();
  const middle = copy.geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
  copy.geometry.translate(-middle.x, -middle.y, -middle.z);
  for (const child of copy.children) {
    child.position.sub(middle);
    if (child instanceof THREE.Mesh) child.geometry = child.geometry.clone();
  }
  part.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
  copy.position.copy(part.localToWorld(middle.clone()));
  return copy;
}

/** Replaces the magenta that a model uses for "the colour of this one". */
export function repaint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const painted = geometry.clone();
  const colors = painted.getAttribute('color');
  const result = new Float32Array(colors.count * 3);
  const { r, g, b } = new THREE.Color(color);
  for (let i = 0; i < colors.count; i++) {
    const own = [colors.getX(i), colors.getY(i), colors.getZ(i)] as const;
    const isPaint = own[0] > 0.9 && own[1] < 0.1 && own[2] > 0.9;
    result.set(isPaint ? [r, g, b] : own, i * 3);
  }
  painted.setAttribute('color', new THREE.BufferAttribute(result, 3));
  return painted;
}
