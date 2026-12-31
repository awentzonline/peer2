import type { Debris } from '@peer/engine';
import * as THREE from 'three';
import {
  atOffset,
  CLIFF,
  cliffAt,
  heightBeside,
  isDriving,
  type Truck,
} from '../../../rules/index.ts';

const EVERY = 7;
const OFFSET = CLIFF.edge - 0.5;
const BACK_AFTER = 20;

/** White posts along the edge, which show how the road goes on. They stop nobody. */
export class Posts {
  readonly object = new THREE.Group();
  readonly #posts: { mesh: THREE.Mesh; missing: number }[] = [];

  constructor() {
    const shape = paint(new THREE.CylinderGeometry(0.075, 0.09, 1.1, 6));
    shape.userData.shared = true;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (let x = CLIFF.from; x <= CLIFF.to; x += EVERY) {
      if (cliffAt(x) < 0.1) continue;
      const mesh = new THREE.Mesh(shape, material);
      mesh.position.set(x, heightBeside(x, OFFSET) + 0.5, atOffset(x, OFFSET));
      mesh.castShadow = true;
      this.object.add(mesh);
      this.#posts.push({ mesh, missing: 0 });
    }
  }

  /** Returns how many were run over. */
  update(trucks: Iterable<Truck>, debris: Debris, delta: number): THREE.Vector3[] {
    const hit: THREE.Vector3[] = [];
    const all = [...trucks].filter(isDriving);
    for (const post of this.#posts) {
      const { mesh } = post;
      const { x, y, z } = mesh.position;
      const near = (radius: number) =>
        all.find((truck) => Math.hypot(truck.x - x, truck.y - y, truck.z - z) < radius);
      if (post.missing > 0) {
        post.missing -= delta;
        // Somebody puts it back while nobody looks.
        if (post.missing <= 0 && near(60)) post.missing = 1;
        mesh.visible = post.missing <= 0;
        continue;
      }
      const truck = near(1.9);
      if (!truck) continue;
      const { vx, vz } = truck;
      debris.add(mesh.clone(), { x: vx * 0.9, y: 4, z: vz * 0.9 + 1 }, 12);
      mesh.visible = false;
      post.missing = BACK_AFTER;
      hit.push(mesh.position);
    }
    return hit;
  }
}

/** White, with a red band. */
function paint(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const shape = geometry.toNonIndexed();
  const place = shape.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < place.count; i++) {
    const top = Math.floor(i / 3) * 3;
    const middle = (place.getY(top) + place.getY(top + 1) + place.getY(top + 2)) / 3;
    colors.push(...(middle > 0.1 ? [0.75, 0.09, 0.05] : [0.85, 0.82, 0.74]));
  }
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return shape;
}
