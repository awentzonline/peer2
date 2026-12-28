import type { View } from '@peer/engine';
import * as THREE from 'three';

const SEGMENTS = 24;
const ARC_POINTS = 14;

/**
 * A laboratory that charges up while the assets arrive: lightning jumps between two coils, and
 * a row of cells fills with the progress. Needs no assets itself, so it can appear at once.
 */
export class LoadingView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  /** From 0 to 1. */
  progress = 0;
  /** Loading has failed: the lights go out. */
  failed = false;

  #shown = 0;
  readonly #cells: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>[] = [];
  readonly #arcs: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>[] = [];
  readonly #flash = new THREE.PointLight('#9fd0ff', 0, 12);
  #nextArc = 0;

  constructor() {
    this.scene.background = new THREE.Color('#07080d');
    this.scene.add(new THREE.HemisphereLight('#53638c', '#0a0a10', 0.8), this.#flash);
    this.camera.position.set(0, 1.2, 8);
    this.camera.lookAt(0, 0.6, 0);
    this.#flash.position.set(0, 1.9, 1);

    const metal = new THREE.MeshStandardMaterial({
      color: '#8a93a5',
      metalness: 0.7,
      roughness: 0.35,
    });
    const copper = new THREE.MeshStandardMaterial({
      color: '#a5613a',
      metalness: 0.6,
      roughness: 0.4,
    });
    for (const x of [-1.8, 1.8]) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16), metal);
      ball.position.set(x, 1.9, 0);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.7, 12), metal);
      pole.position.set(x, 0.9, 0);
      this.scene.add(ball, pole);
      for (let i = 0; i < 7; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.06, 8, 24), copper);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, 0.25 + i * 0.17, 0);
        this.scene.add(ring);
      }
    }
    const cell = new THREE.BoxGeometry(0.14, 0.34, 0.14);
    for (let i = 0; i < SEGMENTS; i++) {
      const material = new THREE.MeshStandardMaterial({ color: '#26302a', emissive: '#7dff6a' });
      const mesh = new THREE.Mesh(cell, material);
      mesh.position.set((i - (SEGMENTS - 1) / 2) * 0.19, -0.5, 0.6);
      this.#cells.push(mesh);
      this.scene.add(mesh);
    }
    for (let i = 0; i < 3; i++) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3),
      );
      const material = new THREE.LineBasicMaterial({ color: '#cfe6ff', transparent: true });
      const arc = new THREE.Line(geometry, material);
      arc.frustumCulled = false;
      this.#arcs.push(arc);
      this.scene.add(arc);
    }
  }

  update(delta: number, time: number): void {
    this.#shown += (this.progress - this.#shown) * Math.min(1, delta * 10);
    this.#cells.forEach((cell, i) => {
      const lit = THREE.MathUtils.clamp(this.#shown * SEGMENTS - i, 0, 1);
      const flicker = 0.85 + 0.15 * Math.sin(time * 9 + i);
      cell.material.emissive.set(this.failed ? '#ff4a3a' : '#7dff6a');
      cell.material.emissiveIntensity = lit * flicker * (this.failed ? 0.4 : 1);
    });

    if (time > this.#nextArc && !this.failed) {
      // The further it gets, the wilder it becomes.
      this.#nextArc = time + 0.05 + Math.random() * (0.5 - 0.4 * this.#shown);
      this.#flash.intensity = 18 + 30 * this.#shown;
      for (const arc of this.#arcs) {
        this.#strike(arc);
        arc.material.opacity = Math.random() < 0.4 + 0.6 * this.#shown ? 1 : 0;
      }
    }
    const fade = Math.exp(-delta * 14);
    this.#flash.intensity *= fade;
    for (const arc of this.#arcs) arc.material.opacity *= fade;
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
  }

  #strike(arc: THREE.Line): void {
    const positions = arc.geometry.getAttribute('position');
    for (let i = 0; i < ARC_POINTS; i++) {
      const t = i / (ARC_POINTS - 1);
      const wild = Math.sin(t * Math.PI) * 0.45;
      const jitter = () => (Math.random() - 0.5) * wild;
      positions.setXYZ(i, -1.5 + 3 * t, 1.9 + jitter() + wild * 0.4, jitter());
    }
    positions.needsUpdate = true;
  }
}
