import type { ProgressView } from '@peer/shell';
import * as THREE from 'three';

const STARS = 260;
const LAMPS = 12;

/** A saucer lands, one lamp after another, as the assets arrive. Needs no assets itself. */
export class LoadingView implements ProgressView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
  progress = 0;
  failed = false;

  #shown = 0;
  readonly #saucer = new THREE.Group();
  readonly #lamps: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  readonly #beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    this.scene.background = new THREE.Color('#0b0d1a');
    this.camera.position.set(0, 0, 9);
    const places = Array.from({ length: STARS }, () => [
      ...[(Math.random() - 0.5) * 40, (Math.random() - 0.35) * 22, -14],
    ]).flat();
    const stars = new THREE.BufferGeometry();
    stars.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
    this.scene.add(
      new THREE.Points(stars, new THREE.PointsMaterial({ color: '#cdd3ff', size: 0.07 })),
    );

    const part = (geometry: THREE.BufferGeometry, color: string, opacity = 1) =>
      new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity === 1,
        }),
      );
    const hull = part(new THREE.SphereGeometry(1.6, 40, 16).scale(1, 0.24, 1), '#59627a');
    const dome = part(new THREE.SphereGeometry(0.66, 24, 12).scale(1, 0.85, 1), '#7fc4b4');
    dome.position.y = 0.3;
    this.#beam = part(new THREE.ConeGeometry(1.7, 5, 32, 1, true), '#8dff7a', 0.16);
    this.#beam.position.y = -2.7;
    this.#saucer.add(this.#beam, dome, hull);
    for (let i = 0; i < LAMPS; i++) {
      const lamp = part(new THREE.SphereGeometry(0.09, 10, 8), '#ffffff');
      const angle = Math.PI * (0.06 + (0.88 * i) / (LAMPS - 1));
      lamp.position.set(-Math.cos(angle) * 1.52, -0.05, Math.sin(angle) * 1.52);
      this.#lamps.push(lamp);
      this.#saucer.add(lamp);
    }
    this.scene.add(this.#saucer);
  }

  update(delta: number, time: number): void {
    const target = this.failed ? 0 : this.progress;
    this.#shown += (target - this.#shown) * Math.min(1, delta * 7);
    this.#saucer.position.set(
      Math.sin(time * 0.8) * 0.3,
      1.5 - this.#shown + Math.sin(time * 2) * 0.08,
      0,
    );
    this.#saucer.rotation.set(0.24, 0, Math.sin(time * 1.3) * (this.failed ? 0.5 : 0.07));
    this.#beam.visible = !this.failed;
    this.#lamps.forEach(({ material }, i) => {
      const lit = i / LAMPS < this.#shown;
      material.color.set(lit ? '#a6ff8a' : this.failed ? '#7a2a22' : '#2b3145');
    });
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
  }
}
