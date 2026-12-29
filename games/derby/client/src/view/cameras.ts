import * as THREE from 'three';
import { ARENA, type Car, groundHeight } from '../../../rules/index.ts';

/** Where the driver's eyes are, in the coordinates of the car. */
const EYES = new THREE.Vector3(0.38, 0.68, -0.16);
/** Leaning over to look out of the rear window, past the roll cage. */
const EYES_REAR = new THREE.Vector3(0.12, 0.68, -0.72);
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

/** Backing off for a moment is no reason to look around; reversing for this long is. In seconds. */
const REVERSE_AFTER = 0.7;
/** Metres per second. */
const REVERSE_SPEED = 2;

export type ViewMode = 'chase' | 'driver';

/** Follows a car from behind, or looks through the eyes of its driver. */
export class CarCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.08, 420);
  mode: ViewMode = 'chase';
  #yaw = 0;
  #shake = 0;
  /** The driver's head swings against changes of speed. */
  readonly #sway = new THREE.Vector3();
  readonly #velocity = new THREE.Vector3();
  #following: number | undefined;
  #reversingFor = 0;
  /** 0 looks ahead, 1 to the rear. */
  #rear = 0;

  /** 0 to 1; after a hit. */
  shake(strength: number): void {
    this.#shake = Math.min(1, Math.max(this.#shake, strength));
  }

  update(car: Car, body: THREE.Object3D, lookBack: boolean, delta: number, time: number): void {
    const velocity = new THREE.Vector3(car.vx, car.vy, car.vz);
    if (this.#following !== car.slot) {
      this.#following = car.slot;
      this.#yaw = heading(body);
      this.#velocity.copy(velocity);
      this.#sway.set(0, 0, 0);
      this.#reversingFor = this.#rear = 0;
    }
    this.#watchReversing(car, body, delta);
    // The key looks the other way, whichever that is.
    const behind = (this.#rear + Number(lookBack)) * Math.PI;
    this.#shake *= Math.exp(-delta * 5);
    const speed = Math.hypot(car.vx, car.vz);
    const driver = this.mode === 'driver';
    const fov = (driver ? 62 : 60) + Math.min(14, speed * 0.55);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, delta * 4);
    this.camera.updateProjectionMatrix();

    if (driver) this.#sit(body, velocity, behind, delta);
    else this.#chase(car, body, speed, behind, delta);

    const wobble = (rate: number) => Math.sin(time * rate) * this.#shake;
    this.camera.position.y += wobble(71) * (driver ? 0.05 : 0.22);
    this.camera.rotateZ(wobble(53) * 0.045);
    this.camera.rotateX(wobble(61) * 0.03);
  }

  /** Turns to the rear when the driver keeps reversing, until they drive forwards or let go. */
  #watchReversing(car: Car, body: THREE.Object3D, delta: number): void {
    const forward = FORWARD.clone().applyQuaternion(body.quaternion);
    const speed = forward.dot(new THREE.Vector3(car.vx, car.vy, car.vz));
    const turned = this.#reversingFor >= REVERSE_AFTER;
    // Once turned, hitting something is no reason to turn back.
    const reversing = car.controls.throttle < 0 && (turned || speed < -REVERSE_SPEED);
    this.#reversingFor = reversing ? this.#reversingFor + delta : 0;
    const target = Number(this.#reversingFor >= REVERSE_AFTER);
    this.#rear += (target - this.#rear) * (1 - Math.exp(-delta * 6));
  }

  #sit(body: THREE.Object3D, velocity: THREE.Vector3, behind: number, delta: number): void {
    const jolt = this.#velocity.clone().sub(velocity);
    this.#velocity.copy(velocity);
    jolt.applyQuaternion(body.quaternion.clone().invert());
    this.#sway.addScaledVector(jolt, 0.02).multiplyScalar(Math.exp(-delta * 9));
    this.#sway.clamp(new THREE.Vector3(-0.12, -0.07, -0.2), new THREE.Vector3(0.12, 0.06, 0.18));
    const eyes = EYES.clone().lerp(EYES_REAR, (1 - Math.cos(behind)) / 2);
    this.camera.position.copy(body.localToWorld(eyes.add(this.#sway)));
    this.camera.quaternion.copy(body.quaternion);
    // Cars look towards +z, cameras towards -z.
    this.camera.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI + behind));
  }

  #chase(car: Car, body: THREE.Object3D, speed: number, behind: number, delta: number): void {
    // Looks where the car goes more than where it points, which makes slides visible.
    const facing = heading(body);
    const going = Math.atan2(car.vx, car.vz);
    const forwards = speed > 5 && Math.abs(turn(facing, going)) < 1.7;
    const wanted = forwards ? facing + turn(facing, going) * 0.5 : facing;
    this.#yaw += turn(this.#yaw, wanted) * (1 - Math.exp(-delta * 4.5));
    const yaw = this.#yaw + behind;

    const distance = 6.6;
    const { position } = this.camera;
    position.set(car.x - Math.sin(yaw) * distance, 0, car.z - Math.cos(yaw) * distance);
    // Stay inside the wall, and look over the car instead.
    const outside = Math.hypot(position.x, position.z) - (ARENA.radius - 0.8);
    if (outside > 0) {
      const scale = (ARENA.radius - 0.8) / Math.hypot(position.x, position.z);
      position.x *= scale;
      position.z *= scale;
    }
    const height = 2.7 + Math.min(1.8, Math.max(0, outside) * 0.45);
    position.y = Math.max(car.y + height, groundHeight(position.x, position.z) + 1);
    this.camera.lookAt(car.x + Math.sin(yaw) * 2.5, car.y + 0.9, car.z + Math.cos(yaw) * 2.5);
  }
}

const heading = (body: THREE.Object3D) => {
  const forward = FORWARD.clone().applyQuaternion(body.quaternion);
  return Math.atan2(forward.x, forward.z);
};
/** The short way from one angle to another. */
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
