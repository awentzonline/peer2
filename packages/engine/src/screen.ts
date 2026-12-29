import * as THREE from 'three';
import { AdaptiveResolution } from './resolution.ts';

/** Something that fills the screen: a loading scene, a level, a menu. */
export interface View {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Called before every frame. Both are in seconds. */
  update(delta: number, time: number): void;
  /** Frees what this view alone uses. */
  dispose?(): void;
}

/** Owns the canvas and the render loop, and shows one view at a time. */
export class Screen {
  readonly renderer: THREE.WebGLRenderer;
  /** Smoothed over about a second. */
  framesPerSecond = 60;
  #view: View | undefined;
  readonly #resolution: AdaptiveResolution;

  /**
   * `maxRatio` is the most pixels to draw per CSS pixel, in each direction. Drawing all that a
   * Retina screen has is hardly sharper than 1.5, but heats up a laptop until it slows down.
   */
  constructor(canvas: HTMLCanvasElement, maxRatio = 2) {
    this.#resolution = new AdaptiveResolution(Math.min(devicePixelRatio, maxRatio));
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // Expensive, and hardly visible where pixels are this small.
      antialias: devicePixelRatio < 2,
      // Computers with two GPUs would otherwise pick the slow one.
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.#resolution.ratio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    addEventListener('resize', this.#resize);

    let last = 0;
    this.renderer.setAnimationLoop((now) => {
      const view = this.#view;
      const time = now / 1000;
      // After a pause (a hidden page), go on as if nothing had happened.
      const delta = Math.min(0.1, time - last);
      if (this.#resolution.frame((time - last) * 1000)) {
        this.renderer.setPixelRatio(this.#resolution.ratio);
      }
      if (time > last) this.framesPerSecond += (1 / (time - last) - this.framesPerSecond) * 0.02;
      last = time;
      if (!view) return;
      view.update(delta, time);
      this.renderer.render(view.scene, view.camera);
    });
  }

  /** The part of the display's own resolution that is drawn, per direction, from 0 to 1. */
  get resolution(): number {
    return this.renderer.getPixelRatio() / devicePixelRatio;
  }

  show(view: View): void {
    this.#view?.dispose?.();
    this.#view = view;
    this.#resize();
  }

  /** Uploads and compiles everything in a view, so that the first frame does not stutter. */
  async warmUp(view: View): Promise<void> {
    await this.renderer.compileAsync(view.scene, view.camera);
  }

  #resize = () => {
    this.renderer.setSize(innerWidth, innerHeight, false);
    if (!this.#view) return;
    this.#view.camera.aspect = innerWidth / innerHeight;
    this.#view.camera.updateProjectionMatrix();
  };
}
