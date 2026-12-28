import * as THREE from 'three';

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
  #view: View | undefined;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    addEventListener('resize', this.#resize);

    let last = 0;
    this.renderer.setAnimationLoop((now) => {
      const view = this.#view;
      const time = now / 1000;
      // After a pause (a hidden page), go on as if nothing had happened.
      const delta = Math.min(0.1, time - last);
      last = time;
      if (!view) return;
      view.update(delta, time);
      this.renderer.render(view.scene, view.camera);
    });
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
