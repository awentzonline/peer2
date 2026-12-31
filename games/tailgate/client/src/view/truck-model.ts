import { type AnimatedModel, Deformable, detach, getPart, repaint } from '@peer/engine';
import * as THREE from 'three';
import {
  ENGINE,
  isDriving,
  isOver,
  pressOf,
  speedOf,
  type Truck,
  WHEEL,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { paintOf } from '../names.ts';
import { crumple } from './crumple.ts';
import { createPerson } from './figures.ts';

type Zone = keyof Truck['dents'];
/** What comes off when its zone is bent this much, and how it opens before: around x, y or z. */
const PANELS: Record<
  string,
  { zone: Zone; off: number; hinge?: [number, number, number]; opens?: THREE.Vector3Like }
> = {
  bumperFront: { zone: 'front', off: 36 },
  hood: { zone: 'front', off: 72, hinge: [0, 0.5, 0.97], opens: { x: -0.9, y: 0, z: 0 } },
  doorNear: { zone: 'middle', off: 48, hinge: [-0.92, 0, 0.94], opens: { x: 0, y: 0.8, z: 0 } },
  lightbar: { zone: 'middle', off: 78 },
  doorFar: { zone: 'middle', off: 90 },
  tailgate: { zone: 'rear', off: 46, hinge: [0, 0.05, -2.92], opens: { x: 1.4, y: 0, z: 0 } },
  bumperRear: { zone: 'rear', off: 70 },
};
/** Parts have to be off for this long: a wrong prediction should not scatter doors around. */
const CERTAIN_AFTER = 0.1;
const TRACK = 0.79;
const MUD = new THREE.Color('#6b5238');
const RUST = new THREE.Color('#6e3d22');

interface Panel {
  name: string;
  body: Deformable;
  offFor: number;
  attached: boolean;
}

/** One truck: its bodywork bends with its dents, and it loses the parts that are bent too much. */
export class TruckModel {
  /** At the origin of the rules, x is ahead. The crew stands in here. */
  readonly object = new THREE.Group();
  /** Parts that came off in the last update, already placed in the world. */
  shed: THREE.Object3D[] = [];
  /** Whether both axles are in the air. */
  flying = false;

  readonly #body = new THREE.Group();
  readonly #slot: number;
  readonly #material: THREE.MeshLambertMaterial;
  readonly #fixed: Deformable[] = [];
  readonly #panels: Panel[] = [];
  readonly #axles: { ahead: number; hanger: THREE.Group; wheels: THREE.Object3D[] }[] = [];
  readonly #driver: AnimatedModel;
  readonly #tail: THREE.Object3D;
  readonly #steering: THREE.Object3D;
  #shape = '';
  #swing = 0;
  #roll = 0;
  #swinging = 0;

  constructor(assets: GameAssets, slot: number) {
    this.#slot = slot;
    // The model looks along z, the rules along x.
    this.#body.rotation.y = Math.PI / 2;
    this.object.rotation.order = 'YZX';
    this.object.add(this.#body);
    const original = (getPart(assets.truck, 'shell') as THREE.Mesh).material;
    this.#material = (original as THREE.MeshLambertMaterial).clone();
    this.#material.side = THREE.DoubleSide;
    const part = (name: string, dirty = true) => {
      const mesh = getPart(assets.truck, name).clone() as THREE.Mesh;
      mesh.position.set(0, 0, 0);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.geometry = repaint(mesh.geometry, paintOf(slot));
      if (dirty) soil(mesh.geometry, slot);
      mesh.material = this.#material;
      return mesh;
    };
    const shell = part('shell');
    const glass = part('glass', false);
    glass.material = new THREE.MeshLambertMaterial({
      color: '#bfe0e4',
      transparent: true,
      opacity: 0.32,
    });
    glass.castShadow = false;
    this.#body.add(shell, glass);
    this.#fixed.push(new Deformable(shell), new Deformable(glass));
    for (const name of Object.keys(PANELS)) {
      const mesh = part(name);
      this.#body.add(mesh);
      this.#panels.push({ name, body: new Deformable(mesh), offFor: 0, attached: true });
    }
    const wheel = part('wheel', false);
    const axle = part('axle', false);
    for (const ahead of [WHEEL.axles.front, WHEEL.axles.rear]) {
      const hanger = new THREE.Group();
      const wheels = [1, -1].map((side) => {
        const copy = wheel.clone();
        copy.position.x = side * TRACK;
        copy.rotation.order = 'YXZ';
        return copy;
      });
      hanger.add(axle.clone(), ...wheels);
      hanger.position.z = ahead;
      this.#body.add(hanger);
      this.#axles.push({ ahead, hanger, wheels });
    }
    this.#steering = part('steering', false);
    this.#steering.position.set(0.3, 0.42, 0.42);
    this.#steering.rotation.x = -1.1;
    this.#driver = createPerson(assets, 'driver');
    this.#driver.object.position.set(0.3, -0.36, -0.12);
    this.#tail = part('coontail', false);
    this.#tail.position.set(-0.86, 1.6, 0.73);
    this.#body.add(this.#steering, this.#driver.object, this.#tail);
  }

  update(truck: Truck, delta: number, time: number): void {
    const { object } = this;
    const speed = speedOf(truck);
    object.position.set(truck.x, truck.y, truck.z);
    object.rotation.y = -truck.yaw;
    object.rotation.z = truck.angle;
    if (!isOver(truck)) {
      // A new one has not been over the edge.
      if (Math.abs(this.#roll) > 0.5) this.#roll = 0;
      // It leans out of bends.
      const lean = -truck.steer * Math.min(1, Math.abs(speed) / 14) * 0.09;
      this.#roll += (lean - this.#roll) * Math.min(1, delta * 7);
    } else if (isDriving(truck)) this.#roll += delta * 2.6;
    object.rotation.x = this.#roll;
    const drives = isDriving(truck);
    // The whole thing shakes with the engine.
    this.#body.position.y = drives
      ? Math.sin(time * 71 + this.#slot) * (0.004 + 0.004 * Math.abs(truck.drive))
      : 0;
    this.#material.color.setScalar(drives ? 1 : 0.28);
    this.shed = [];

    const { front, middle, rear } = truck.dents;
    const shape = `${front},${middle},${rear}`;
    if (shape !== this.#shape) {
      this.#shape = shape;
      const bend = (point: THREE.Vector3) => crumple(point, truck.dents, this.#slot * 1.9);
      for (const body of this.#fixed) body.deform(bend);
      for (const { body } of this.#panels) body.deform(bend);
    }
    object.updateMatrixWorld();
    for (const panel of this.#panels) this.#updatePanel(panel, truck, delta, time);
    this.#updateWheels(truck, delta);

    this.#driver.object.visible = drives;
    this.#driver.play(this.flying ? 'holler' : 'drive');
    this.#driver.update(delta);
    // The tail trails behind.
    const wanted = Math.max(-1.3, Math.min(1.3, speed * 0.075)) + truck.angle * 0.5;
    this.#swinging += ((wanted - this.#swing) * 60 - this.#swinging * 5) * Math.min(delta, 0.04);
    this.#swing += this.#swinging * Math.min(delta, 0.04);
    this.#tail.rotation.x = this.#swing + Math.sin(time * 9) * 0.02 * Math.min(4, Math.abs(speed));
  }

  /** Where something on the truck is in the world. */
  place(ahead: number, up: number, side = 0): THREE.Vector3 {
    return this.object.localToWorld(new THREE.Vector3(ahead, up, side));
  }

  dispose(): void {
    for (const body of this.#fixed) body.dispose();
    for (const { body } of this.#panels) body.dispose();
    this.#driver.dispose();
    this.#material.dispose();
    this.object.removeFromParent();
  }

  #updatePanel(panel: Panel, truck: Truck, delta: number, time: number): void {
    const { zone, off, hinge, opens } = PANELS[panel.name] as (typeof PANELS)[string];
    const dent = truck.dents[zone];
    const holds = dent < off && isDriving(truck);
    panel.offFor = holds ? 0 : panel.offFor + delta;
    const wasAttached = panel.attached;
    panel.attached = holds || (wasAttached && panel.offFor < CERTAIN_AFTER);
    const { mesh } = panel.body;
    mesh.visible = panel.attached;
    if (wasAttached && !panel.attached) this.shed.push(detach(mesh));
    if (!hinge || !opens) return;
    // Bent locks do not hold: it flaps more and more before it goes.
    const loose = Math.max(0, dent / off - 0.45) * 1.1;
    const flap =
      loose * (0.35 + 0.3 * Math.sin(time * 11) * Math.min(1, Math.abs(speedOf(truck)) / 8));
    mesh.rotation.set(opens.x * flap, opens.y * flap, opens.z * flap);
    const pivot = new THREE.Vector3(...hinge);
    mesh.position.copy(pivot).sub(pivot.clone().applyEuler(mesh.rotation));
  }

  #updateWheels(truck: Truck, delta: number): void {
    this.flying = true;
    for (const { ahead, hanger, wheels } of this.#axles) {
      const press = pressOf(truck, ahead);
      if (press > 0) this.flying = false;
      hanger.position.y = WHEEL.low + Math.max(0, Math.min(WHEEL.travel + 0.1, press));
      // In the air they spin as the driver likes.
      const speed = press > 0 ? speedOf(truck) : truck.drive * ENGINE.topSpeed;
      for (const wheel of wheels) {
        wheel.rotation.x += ((speed * delta) / WHEEL.radius) % (2 * Math.PI);
        if (ahead > 0) wheel.rotation.y = -truck.steer * 0.5;
      }
    }
    this.#steering.rotation.y = Math.sin(truck.x * 0.4) * 0.2 - truck.steer * 1.4;
  }
}

/** Mud from below, rust where it likes. */
function soil(geometry: THREE.BufferGeometry, seed: number): void {
  const place = geometry.getAttribute('position');
  const colors = geometry.getAttribute('color');
  const color = new THREE.Color();
  for (let i = 0; i < place.count; i++) {
    const [x, y, z] = [place.getX(i), place.getY(i), place.getZ(i)];
    const spots = Math.sin(x * 9 + z * 7.3 + seed * 3) * Math.sin(z * 5.1 - y * 8 + seed);
    const mud = Math.max(0, Math.min(0.85, (0.12 - y) * 1.25 + spots * 0.25));
    const rust = spots > 0.72 ? 0.65 : 0;
    color.fromBufferAttribute(colors, i).lerp(RUST, rust).lerp(MUD, mud);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
}
