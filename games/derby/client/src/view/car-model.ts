import { Deformable, getPart } from '@peer/engine';
import * as THREE from 'three';
import {
  type Car,
  groundHeight,
  groundNormal,
  hasPanel,
  isOut,
  PANELS,
  type Panel,
  RADIUS,
  steeringAngle,
  WHEEL,
  WHEELS,
  type WheelName,
  wheelMount,
  wheelState,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { numberOf, paintOf } from '../names.ts';
import { crumple } from './crumple.ts';

/** Parts have to be off for this long: a wrong prediction should not scatter doors around. */
const CERTAIN_AFTER = 0.1;

interface Wheel {
  name: WheelName;
  /** Position, steering and lean. */
  hanger: THREE.Group;
  tyre: THREE.Object3D;
  hub: THREE.Object3D;
  offFor: number;
  attached: boolean;
}

interface Plate {
  body: Deformable;
  offFor: number;
  attached: boolean;
}

export interface Contact {
  wheel: WheelName;
  at: THREE.Vector3;
  /** Sideways and spinning, in metres per second. */
  slip: number;
  state: 'good' | 'flat' | 'gone';
}

/** One car: its bodywork bends with its dents, and it loses the parts that the rules say are off. */
export class CarModel {
  readonly object = new THREE.Group();
  /** Wheels that touch the ground, as of the last update. */
  contacts: Contact[] = [];
  /** Parts that came off in the last update, already placed in the world. */
  shed: THREE.Object3D[] = [];

  readonly #slot: number;
  readonly #material: THREE.MeshLambertMaterial;
  readonly #fixed: Deformable[] = [];
  readonly #plates = new Map<Panel, Plate>();
  readonly #wheels: Wheel[];
  readonly #driver: THREE.Mesh;
  readonly #steering = new THREE.Group();
  #shape = '';

  constructor(assets: GameAssets, slot: number) {
    this.#slot = slot;
    const part = (name: string) => {
      const mesh = getPart(assets.car, name).clone() as THREE.Mesh;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.geometry = paint(mesh.geometry, paintOf(slot));
      mesh.material = this.#material;
      return mesh;
    };
    const original = (getPart(assets.car, 'shell') as THREE.Mesh).material;
    this.#material = (original as THREE.MeshLambertMaterial).clone();
    this.#material.side = THREE.DoubleSide;

    const shell = part('shell');
    this.#driver = part('driver');
    this.object.add(shell, this.#driver, this.#steering);
    this.#fixed.push(new Deformable(shell));
    this.#addNumber(this.object, [0, 0.985, -0.3], [-Math.PI / 2, 0, Math.PI], 0.95);

    for (const panel of PANELS) {
      const mesh = part(panel);
      this.object.add(mesh);
      this.#plates.set(panel, { body: new Deformable(mesh), offFor: 0, attached: true });
      if (panel === 'doorLeft') this.#addNumber(mesh, [0.965, 0.1, 0], [0, Math.PI / 2, 0], 0.5);
      if (panel === 'doorRight') this.#addNumber(mesh, [-0.965, 0.1, 0], [0, -Math.PI / 2, 0], 0.5);
    }

    this.#steering.position.set(0.38, 0.35, 0.5);
    this.#steering.rotation.x = 0.45;
    this.#steering.add(part('steering'));
    const wheel = part('wheel');
    const hub = part('hub');
    this.#wheels = WHEELS.map((name) => {
      const hanger = new THREE.Group();
      hanger.rotation.order = 'YZX';
      const copies = { tyre: wheel.clone(), hub: hub.clone() };
      hanger.add(copies.tyre, copies.hub);
      this.object.add(hanger);
      return { name, hanger, ...copies, offFor: 0, attached: true };
    });
  }

  update(car: Car, delta: number, driverView: boolean): void {
    const { object } = this;
    object.position.set(car.x, car.y, car.z);
    const { x, y, z, w } = car.rotation;
    object.quaternion.set(x, y, z, w);
    object.updateMatrixWorld();
    this.#driver.visible = !driverView;
    this.#material.color.setScalar(car.engine === 0 ? 0.42 : 1);
    this.shed = [];

    const shape = Object.values(car.dents).join();
    if (shape !== this.#shape) {
      this.#shape = shape;
      const bend = (point: THREE.Vector3) => crumple(point, car.dents, this.#slot * 1.9);
      for (const body of this.#fixed) body.deform(bend);
      for (const { body } of this.#plates.values()) body.deform(bend);
    }
    for (const [name, plate] of this.#plates) this.#updatePlate(plate, hasPanel(car, name), delta);
    this.#updateWheels(car, delta);
    const wheel = this.#steering.children[0];
    if (wheel) wheel.rotation.z = -steeringAngle(car) * 3.2;
  }

  dispose(): void {
    for (const body of this.#fixed) body.dispose();
    for (const { body } of this.#plates.values()) body.dispose();
    this.#material.dispose();
  }

  #updatePlate(plate: Plate, attached: boolean, delta: number): void {
    plate.offFor = attached ? 0 : plate.offFor + delta;
    const wasAttached = plate.attached;
    plate.attached = attached || (wasAttached && plate.offFor < CERTAIN_AFTER);
    plate.body.mesh.visible = plate.attached;
    if (wasAttached && !plate.attached) this.shed.push(this.#detach(plate.body.mesh));
  }

  #updateWheels(car: Car, delta: number): void {
    this.contacts = [];
    const speed = this.object.worldToLocal(
      new THREE.Vector3(car.x + car.vx, car.y + car.vy, car.z + car.vz),
    );
    const angle = steeringAngle(car);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.object.quaternion);
    for (const wheel of this.#wheels) {
      const { name, hanger, tyre, hub } = wheel;
      const state = wheelState(car, name);
      const front = name.startsWith('front');
      const left = name.endsWith('Left');
      wheel.offFor = state === 'gone' ? wheel.offFor + delta : 0;
      const wasAttached = wheel.attached;
      wheel.attached = state !== 'gone' || (wasAttached && wheel.offFor < CERTAIN_AFTER);
      if (wasAttached && !wheel.attached) this.shed.push(this.#detach(tyre as THREE.Mesh));
      tyre.visible = wheel.attached;
      hub.visible = !wheel.attached;

      // The spring pushes the wheel down until it meets the ground.
      const mount = wheelMount(name);
      const low = new THREE.Vector3(mount.x, mount.y - WHEEL.spring, mount.z);
      const center = this.object.localToWorld(low.clone());
      const depth = groundHeight(center.x, center.z) + RADIUS[state] - center.y;
      const lift = up.y > 0.3 ? Math.max(0, Math.min(0.34, depth / up.y)) : 0;
      const dent = car.dents[name] / 100;
      hanger.position.copy(low);
      hanger.position.y += lift;
      hanger.position.z -= Math.sign(mount.z) * dent * 0.16;
      // Bent axles make wheels lean, each in its own way.
      hanger.rotation.set(
        0,
        (front ? angle : 0) + dent * 0.22 * (left ? -1 : 1),
        (left ? 1 : -1) * (dent * 0.16 + (state === 'flat' ? 0.1 : 0)),
      );
      hanger.scale.y = state === 'flat' ? 0.86 : 1;
      const locked = car.controls.handbrake && !front;
      if (!locked) tyre.rotation.x += ((speed.z * delta) / RADIUS[state]) % (2 * Math.PI);

      if (depth < -0.03 || up.y < 0.3) continue;
      const spinning = isOut(car) ? 0 : Math.abs(car.controls.throttle) * 5;
      const sideways = Math.abs(speed.x + car.spinY * mount.z);
      const slip = Math.max(sideways, locked ? Math.abs(speed.z) : spinning - Math.abs(speed.z));
      center.y = groundHeight(center.x, center.z);
      center.addScaledVector(groundNormal(center.x, center.z) as THREE.Vector3, 0.03);
      this.contacts.push({ wheel: name, at: center, slip, state });
    }
  }

  /** A copy of a part at its place in the world, with its origin in its middle. */
  #detach(part: THREE.Mesh): THREE.Object3D {
    const copy = part.clone();
    copy.visible = true;
    part.updateWorldMatrix(true, false);
    copy.geometry = part.geometry.clone();
    copy.geometry.computeBoundingBox();
    const middle = copy.geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
    copy.geometry.translate(-middle.x, -middle.y, -middle.z);
    for (const child of copy.children) {
      child.position.sub(middle);
      if (child instanceof THREE.Mesh) child.geometry = child.geometry.clone();
    }
    part.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
    copy.position.copy(part.localToWorld(middle.clone()));
    return copy;
  }

  #addNumber(
    parent: THREE.Object3D,
    [x, y, z]: [number, number, number],
    [turnX, turnY, turnZ]: [number, number, number],
    size: number,
  ): void {
    const geometry = new THREE.PlaneGeometry(size, size, 4, 4);
    geometry.rotateZ(turnZ).rotateX(turnX).rotateY(turnY).translate(x, y, z);
    const sign = new THREE.Mesh(geometry, numberMaterial(this.#slot));
    sign.receiveShadow = true;
    const body = new Deformable(sign);
    this.#fixed.push(body);
    parent.add(sign);
  }
}

/** Replaces the magenta that the model uses for "the colour of the car". */
function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const painted = geometry.clone();
  const colors = painted.getAttribute('color');
  const result = new Float32Array(colors.count * 3);
  const { r, g, b } = new THREE.Color(color);
  for (let i = 0; i < colors.count; i++) {
    const own = [colors.getX(i), colors.getY(i), colors.getZ(i)] as const;
    const isPaint = own[0] > 0.9 && own[1] < 0.1 && own[2] > 0.9;
    result.set(isPaint ? [r, g, b] : own, i * 3);
  }
  painted.setAttribute('color', new THREE.BufferAttribute(result, 3));
  return painted;
}

const numberMaterials = new Map<number, THREE.MeshLambertMaterial>();
function numberMaterial(slot: number): THREE.MeshLambertMaterial {
  const known = numberMaterials.get(slot);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.fillStyle = '#f4efe2';
  context.beginPath();
  context.arc(64, 64, 62, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = '#16151a';
  context.font = '84px Impact, "Arial Narrow Bold", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(numberOf(slot)), 64, 70);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5 });
  numberMaterials.set(slot, material);
  return material;
}
