import * as THREE from 'three';
import type { Bolt } from '../../../rules/index.ts';

const TRACERS = 48;
const TRACER_LIFE = 0.09;

interface Tracer {
  mesh: THREE.Mesh;
  left: number;
  thick: number;
}

/** One frame of a beam: a glow around a bright core. */
interface Beam {
  glow: THREE.Mesh;
  core: THREE.Mesh;
  shown: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const BEAM_SHAPE = new THREE.CylinderGeometry(1, 0.3, 1, 10, 1, true).translate(0, 0.5, 0);
const lightOf = (color: string, opacity: number) =>
  new THREE.MeshBasicMaterial({
    ...{ color, transparent: true, opacity },
    ...{ blending: THREE.AdditiveBlending, depthWrite: false },
  });

/** Bullets, of which one only sees the way they took, and the bolts of the aliens. */
export class Shots {
  readonly object = new THREE.Group();
  readonly #tracers: Tracer[] = [];
  readonly #bolts = new Map<number, { mesh: THREE.Mesh; last: Bolt }>();
  readonly #boltShape = new THREE.SphereGeometry(0.13, 10, 8);
  readonly #glow = lightOf('#c43aff', 0.6);
  readonly #core = lightOf('#ffe0ff', 0.95);
  readonly #green = new THREE.MeshBasicMaterial({ color: '#a8ff6a' });
  readonly #beams = new Map<number, Beam>();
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

  /** Has to be called in every frame that it is on. Up to a `power` of 0.1 it only takes aim. */
  beam(id: number, from: THREE.Vector3, to: THREE.Vector3, power: number, time: number): void {
    let beam = this.#beams.get(id);
    if (!beam) {
      const glow = new THREE.Mesh(BEAM_SHAPE, this.#glow);
      const core = new THREE.Mesh(BEAM_SHAPE, this.#core);
      beam = { glow, core, shown: true };
      this.#beams.set(id, beam);
      this.object.add(glow, core);
    }
    beam.shown = true;
    const way = from.clone().sub(to);
    const long = Math.max(0.01, way.length());
    way.divideScalar(long);
    const wide = power * (0.3 + 0.05 * Math.sin(time * 47));
    for (const [mesh, thick] of [
      [beam.glow, Math.max(0.03, wide)],
      [beam.core, Math.max(0.008, wide * 0.4)],
    ] as const) {
      mesh.position.copy(to);
      mesh.quaternion.setFromUnitVectors(UP, way);
      mesh.scale.set(thick, long, thick);
    }
  }

  /** Whether this one is new. */
  showBolt(id: number, bolt: Bolt): boolean {
    let known = this.#bolts.get(id);
    const isNew = !known;
    if (!known) {
      known = {
        mesh: new THREE.Mesh(this.#boltShape, this.#green),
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
    mesh.scale.set(0.5, 0.5, 3.4);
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
    for (const [id, beam] of this.#beams) {
      if (!beam.shown) {
        beam.glow.removeFromParent();
        beam.core.removeFromParent();
        this.#beams.delete(id);
      }
      beam.shown = false;
    }
    for (const tracer of this.#tracers) {
      if (tracer.left <= 0) continue;
      tracer.left -= delta;
      const thin = tracer.thick * Math.max(0, tracer.left / TRACER_LIFE);
      tracer.mesh.scale.x = tracer.mesh.scale.z = thin;
      tracer.mesh.visible = tracer.left > 0;
    }
  }
}
