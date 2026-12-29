import type { ProgressView } from '@peer/shell';
import * as THREE from 'three';

const DASHES = 40;

/** A dashed trail across an old map, which gets longer as the assets arrive. Needs none itself. */
export class LoadingView implements ProgressView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  progress = 0;
  failed = false;

  #shown = 0;
  readonly #dashes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  readonly #end: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    this.scene.background = new THREE.Color('#d9c49a');
    this.camera.position.set(0, -0.4, 8);
    const ink = '#6b4a2b';
    const at = (t: number) => new THREE.Vector2(2.9 - t * 5.8, Math.sin(t * 7) * 0.55 + t * 0.7);
    for (let i = 0; i < DASHES; i++) {
      const t = i / DASHES;
      const [here, next] = [at(t), at(t + 1 / DASHES)];
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(0.1, 0.045),
        new THREE.MeshBasicMaterial({ color: ink, transparent: true }),
      );
      dash.position.set(here.x, here.y, 0);
      dash.rotation.z = Math.atan2(next.y - here.y, next.x - here.x);
      this.#dashes.push(dash);
      this.scene.add(dash);
    }
    // Mountains on the way.
    for (const [x, y, size] of [
      [-0.4, 1.25, 0.34],
      [-0.9, 1.4, 0.44],
      [-1.4, 1.2, 0.3],
      [0.2, -0.75, 0.26],
    ] as const) {
      const peak = new THREE.Mesh(
        new THREE.RingGeometry(size * 0.86, size, 3, 1, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#a58658' }),
      );
      peak.position.set(x, y, -0.01);
      this.scene.add(peak);
    }
    this.#end = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.15, 24),
      new THREE.MeshBasicMaterial({ color: ink }),
    );
    const goal = at(1);
    this.#end.position.set(goal.x, goal.y, 0);
    this.scene.add(this.#end);
  }

  update(delta: number, time: number): void {
    this.#shown += (this.progress - this.#shown) * Math.min(1, delta * 7);
    this.#dashes.forEach(({ material }, i) => {
      const walked = THREE.MathUtils.clamp(this.#shown * DASHES - i, 0, 1);
      material.opacity = 0.16 + 0.84 * walked;
      material.color.set(this.failed ? '#a3281e' : '#6b4a2b');
    });
    this.#end.scale.setScalar(1 + 0.12 * Math.sin(time * 4));
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
  }
}
