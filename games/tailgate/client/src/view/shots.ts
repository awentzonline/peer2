import * as THREE from 'three';
import type { Bolt } from '../../../rules/index.ts';

const TRACERS = 48;
const TRACER_LIFE = 0.09;

interface Tracer {
  mesh: THREE.Mesh;
  left: number;
  thick: number;
}

/** Bullets, of which one only sees the way they took, and the bolts of the aliens. */
export class Shots {
  readonly object = new THREE.Group();
  readonly #tracers: Tracer[] = [];
  readonly #bolts = new Map<number, { mesh: THREE.Mesh; last: Bolt }>();
  readonly #boltShape = new THREE.SphereGeometry(0.13, 10, 8);
  readonly #green = new THREE.MeshBasicMaterial({ color: '#a8ff6a' });
  readonly #violet = new THREE.MeshBasicMaterial({ color: '#e08aff' });
  #next = 0;

  constructor() {
    const shape = new THREE.CylinderGeometry(1, 0.35, 1, 5, 1, true).translate(0, 0.5, 0);
    const light = new THREE.MeshBasicMaterial({
      ...{ color: '#ffe9a8', transparent: true, opacity: 0.75 },
      ...{ blending: THREE.AdditiveBlending, depthWrite: false },
    });
    for (let i = 0; i < TRACERS; i++) {
      const mesh = new THREE.Mesh(shape, light);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.#tracers.push({ mesh, left: 0, thick: 0 });
      this.object.add(mesh);
    }
  }

  trace(from: THREE.Vector3, to: THREE.Vector3, thick: number): void {
    const tracer = this.#tracers[this.#next++ % TRACERS];
    if (!tracer) return;
    const way = to.clone().sub(from);
    const long = Math.max(0.01, way.length());
    tracer.mesh.position.copy(from);
    tracer.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.divideScalar(long));
    tracer.mesh.scale.set(thick, long, thick);
    tracer.mesh.visible = true;
    Object.assign(tracer, { left: TRACER_LIFE, thick });
  }

  /** Whether this one is new. */
  showBolt(id: number, bolt: Bolt): boolean {
    let known = this.#bolts.get(id);
    const isNew = !known;
    if (!known) {
      known = {
        mesh: new THREE.Mesh(this.#boltShape, bolt.venomous ? this.#violet : this.#green),
        last: bolt,
      };
      this.#bolts.set(id, known);
      this.object.add(known.mesh);
    }
    known.last = bolt;
    const { mesh } = known;
    mesh.position.set(bolt.x, bolt.y, bolt.z);
    const way = new THREE.Vector3(bolt.vx, bolt.vy, bolt.vz).normalize();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), way);
    if (bolt.venomous) mesh.scale.setScalar(1.5 + 0.3 * Math.sin(bolt.age * 1.3));
    else mesh.scale.set(0.5, 0.5, 3.4);
    return isNew;
  }

  /** Forgets bolts that are not there any more, and returns them. */
  spent(isThere: (id: number) => boolean): Bolt[] {
    const gone: Bolt[] = [];
    for (const [id, { mesh, last }] of this.#bolts) {
      if (isThere(id)) continue;
      mesh.removeFromParent();
      this.#bolts.delete(id);
      gone.push(last);
    }
    return gone;
  }

  update(delta: number): void {
    for (const tracer of this.#tracers) {
      if (tracer.left <= 0) continue;
      tracer.left -= delta;
      const thin = tracer.thick * Math.max(0, tracer.left / TRACER_LIFE);
      tracer.mesh.scale.x = tracer.mesh.scale.z = thin;
      tracer.mesh.visible = tracer.left > 0;
    }
  }
}
