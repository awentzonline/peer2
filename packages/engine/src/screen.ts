import * as THREE from 'three';
import { Meter } from './meter.ts';
import { AdaptiveResolution } from './resolution.ts';
import { Slowness } from './slowness.ts';
import { Throttling } from './throttling.ts';

const EARLY_MS = 4;

/** Something that fills the screen: a loading scene, a level, a menu. */
export interface View {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Called before every frame. Both are in seconds. */
  update(delta: number, time: number): void;
  /** One of everything that only shows up later, so that `warmUp` can get it ready as well. */
  rehearse?(): THREE.Object3D;
  /** Frees what this view alone uses. */
  dispose?(): void;
}

/** Owns the canvas and the render loop, and shows one view at a time. */
export class Screen {
  readonly renderer: THREE.WebGLRenderer;
  /** Smoothed over about a second. */
  framesPerSecond = 60;
  #view: View | undefined;
  #meter: Meter | undefined;
  readonly #resolution: AdaptiveResolution;
  #frameLimit = Number.POSITIVE_INFINITY;
  #whenSlow: { signs: (Slowness | Throttling)[]; framesPerSecond: number } | undefined;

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
    let workMs = 0;
    this.renderer.setAnimationLoop((now) => {
      const view = this.#view;
      const time = now / 1000;
      // Displays are not quite regular, so a frame may come a little early.
      if (now - last * 1000 < 1000 / this.#frameLimit - EARLY_MS) return;
      // After a pause (a hidden page), go on as if nothing had happened.
      const delta = Math.min(0.1, time - last);
      if (this.#resolution.frame((time - last) * 1000)) {
        this.renderer.setPixelRatio(this.#resolution.ratio);
      }
      if (time > last) this.framesPerSecond += (1 / (time - last) - this.framesPerSecond) * 0.02;
      const { signs, framesPerSecond } = this.#whenSlow ?? { signs: [], framesPerSecond: 0 };
      for (const sign of signs) {
        if (!sign.frame((time - last) * 1000, workMs)) continue;
        this.frameLimit = framesPerSecond;
        const reason = sign instanceof Throttling ? 'the processor slowed down' : 'it stayed slow';
        console.info(`Drawing ${framesPerSecond} frames per second from now on, as ${reason}.`);
        break;
      }
      const sinceLast = (time - last) * 1000;
      last = time;
      workMs = 0;
      if (!view) return;
      const start = performance.now();
      const update = () => view.update(delta, time);
      const render = () => this.renderer.render(view.scene, view.camera);
      if (this.#meter) this.#meter.frame(sinceLast, update, render);
      else {
        update();
        render();
      }
      workMs = performance.now() - start;
    });
  }

  /** The most frames to draw per second, to keep a computer cool. No limit by default. */
  set frameLimit(framesPerSecond: number) {
    this.#frameLimit = framesPerSecond;
    this.#whenSlow = undefined;
    this.#resolution.targetMs = 1000 / Math.min(60, framesPerSecond);
  }

  /**
   * Sets `frameLimit` to this once the game stays slow, or a busy processor does. That is mostly a
   * laptop that got too hot, and only drawing less cools it down: the sooner the better, as the
   * GPU slows down next. It stays that way, or it would soon be too hot again.
   */
  limitWhenSlow(framesPerSecond: number): void {
    this.#whenSlow = { signs: [new Slowness(), new Throttling()], framesPerSecond };
  }

  /** Finds out from now on where the time goes. That takes some time itself. */
  measure(): Meter {
    this.#meter ??= new Meter(this.renderer);
    return this.#meter;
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

  /**
   * Uploads and compiles everything in a view, so that nothing stutters when it is first seen.
   * What `rehearse` returns must not be disposed afterwards, or its shaders go as well.
   */
  async warmUp(view: View): Promise<void> {
    const { renderer } = this;
    const { scene, camera } = view;
    const extras = view.rehearse?.();
    if (extras) scene.add(extras);
    await renderer.compileAsync(scene, camera);
    // Some of the work is only done by drawing. A single pixel of it is enough.
    const culled: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (object.frustumCulled) culled.push(object);
      object.frustumCulled = false;
    });
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    for (const object of culled) object.frustumCulled = true;
    if (extras) scene.remove(extras);
  }

  #resize = () => {
    this.renderer.setSize(innerWidth, innerHeight, false);
    if (!this.#view) return;
    this.#view.camera.aspect = innerWidth / innerHeight;
    this.#view.camera.updateProjectionMatrix();
  };
}
