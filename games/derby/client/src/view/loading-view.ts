import type { ProgressView } from '@peer/shell';
import * as THREE from 'three';

const TICKS = 25;
/** The needle's way, from 0 to 1. */
const angleAt = (t: number) => (1.25 - t * 1.5) * Math.PI;

/** A rev counter that climbs into the red as the assets arrive. Needs no assets itself. */
export class LoadingView implements ProgressView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  progress = 0;
  failed = false;

  #shown = 0;
  readonly #ticks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  readonly #needle = new THREE.Group();

  constructor() {
    this.scene.background = new THREE.Color('#0d0b0a');
    this.camera.position.set(0, -0.5, 7);
    for (let i = 0; i < TICKS; i++) {
      const major = i % 4 === 0;
      const tick = new THREE.Mesh(
        new THREE.PlaneGeometry(major ? 0.34 : 0.2, major ? 0.07 : 0.035),
        new THREE.MeshBasicMaterial(),
      );
      const angle = angleAt(i / (TICKS - 1));
      tick.position.set(Math.cos(angle) * 1.6, Math.sin(angle) * 1.6, 0);
      tick.rotation.z = angle;
      this.#ticks.push(tick);
      this.scene.add(tick);
    }
    const pointer = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.06).translate(0.55, 0, 0.02),
      new THREE.MeshBasicMaterial({ color: '#ff5a2e' }),
    );
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 24).translate(0, 0, 0.03),
      new THREE.MeshBasicMaterial({ color: '#2a2622' }),
    );
    this.#needle.add(pointer);
    this.scene.add(this.#needle, cap);
  }

  update(delta: number, time: number): void {
    const target = this.failed ? 0 : this.progress;
    this.#shown += (target - this.#shown) * Math.min(1, delta * 7);
    const flutter = this.failed ? 0 : Math.sin(time * 47) * 0.006 + Math.sin(time * 31) * 0.006;
    this.#needle.rotation.z = angleAt(this.#shown + flutter);
    this.#ticks.forEach(({ material }, i) => {
      const at = i / (TICKS - 1);
      const lit = at <= this.#shown + 0.01;
      material.color.set(at > 0.8 ? '#ff3b24' : '#ffd9a0').multiplyScalar(lit ? 1 : 0.18);
    });
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
  }
}
