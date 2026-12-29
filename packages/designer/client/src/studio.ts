import { AnimatedModel, type AssetTypes, makeMatte, retarget, type View } from '@peer/engine';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Generator } from '../../protocol.ts';

type Model = AssetTypes['model'];
type Bones = Pick<Generator, 'root' | 'face'>;
export type Shot = 'body' | 'face';

/** What the panels cover, in CSS pixels. */
const LEFT = 200;
const RIGHT = 320;

/** Shows one character on a turntable, doing whatever the clips let it do. */
export class Studio implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  readonly #controls: OrbitControls;
  readonly #moves: Model | undefined;
  readonly #bones: Bones;
  #shown: { figure: AnimatedModel; model: Model } | undefined;
  #clip = '';
  #time = 0;
  paused = false;

  /** `moves` has the clips. */
  constructor(canvas: HTMLCanvasElement, moves: Model | undefined, bones: Bones) {
    this.#moves = moves;
    this.#bones = bones;
    this.#controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.#controls, { enableDamping: true, minDistance: 0.4, maxDistance: 12 });
    this.scene.background = new THREE.Color('#b9b4a4');

    const sun = new THREE.DirectionalLight('#fff0d4', 3);
    sun.position.set(2, 4, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.01;
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 3, bottom: -2, far: 12 });
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.2, 64).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#8f8468' }),
    );
    floor.receiveShadow = true;
    this.scene.add(sun, new THREE.HemisphereLight('#ffffff', '#8a7a58', 1.4), floor);
  }

  get clips(): string[] {
    return (this.#moves?.animations ?? []).map(({ name }) => name);
  }

  /** Takes the place of whoever was there, in the same moment of the same clip. */
  show(model: Model): void {
    makeMatte(model);
    const figure = new AnimatedModel(
      this.#moves ? retarget(model, this.#moves, this.#bones.root) : model,
    );
    this.#clear();
    this.#shown = { figure, model };
    this.scene.add(figure.object);
  }

  play(clip: string): void {
    this.#clip = clip;
    this.#time = 0;
  }

  /** Moves the camera to see all of the character, or only the face. */
  frame(shot: Shot): void {
    if (!this.#shown) return;
    const { target } = this.#controls;
    const top = this.#height();
    if (shot === 'face') this.#shown.figure.part(this.#bones.face).getWorldPosition(target);
    else target.set(0, top / 2, 0);
    const way = new THREE.Vector3(0.35, 0.08, 1).normalize();
    this.camera.position.copy(target).addScaledVector(way, top * (shot === 'face' ? 0.85 : 2.6));
  }

  update(delta: number): void {
    this.#controls.update();
    // The middle of the picture is between the panels.
    const { innerWidth: width, innerHeight: height } = window;
    this.camera.setViewOffset(width, height, (RIGHT - LEFT) / 2, 0, width, height);
    const clip = this.#moves?.animations.find(({ name }) => name === this.#clip);
    if (!clip || !this.#shown) return;
    if (!this.paused) this.#time = (this.#time + delta) % clip.duration;
    // By the time and not by itself, so that it goes on when the model changes.
    this.#shown.figure.pose(clip.name, this.#time / clip.duration, 0);
    this.#shown.figure.update(delta);
  }

  dispose(): void {
    this.#clear();
    this.#controls.dispose();
  }

  /** At rest, whatever the clip does. */
  #height(): number {
    let top = 0;
    this.#shown?.model.scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.computeBoundingBox();
      top = Math.max(top, child.geometry.boundingBox?.max.y ?? 0);
    });
    return top || 1.75;
  }

  #clear(): void {
    this.#shown?.figure.dispose();
    this.#shown?.model.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    this.#shown = undefined;
  }
}
