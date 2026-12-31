import * as THREE from 'three';

const GRAVITY = 14;
const UP = new THREE.Vector3(0, 1, 0);

interface Piece {
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  /** Its thinnest direction: it comes to rest lying flat. */
  thin: THREE.Vector3;
  halfThickness: number;
  resting: boolean;
}

type OnLand = (piece: THREE.Object3D, speed: number, velocity: THREE.Vector3) => void;

/**
 * Loose parts that fly, tumble and come to rest. Only decoration: every player sees them land in
 * slightly different places, and nothing in the game may depend on them.
 */
export class Debris {
  readonly object = new THREE.Group();
  readonly #capacity: number;
  readonly #groundHeight: (x: number, z: number) => number;
  readonly #onLand: OnLand | undefined;
  #pieces: Piece[] = [];

  /** `onLand` is told what hits the ground, and how fast (metres per second). */
  constructor(groundHeight: (x: number, z: number) => number, capacity = 60, onLand?: OnLand) {
    this.#onLand = onLand;
    this.#groundHeight = groundHeight;
    this.#capacity = capacity;
  }

  /**
   * Takes over an object, whose origin should be in its middle. The oldest one makes room, and its
   * geometry is disposed of, unless that has `userData.shared`.
   */
  add(object: THREE.Object3D, velocity: THREE.Vector3Like, spin = 6): void {
    object.updateMatrixWorld(true);
    const inside = object.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      if (!child.geometry.userData.shared || !child.geometry.boundingBox) {
        child.geometry.computeBoundingBox();
      }
      const own: THREE.Box3 = child.geometry.boundingBox.clone();
      box.union(own.applyMatrix4(inside.clone().multiply(child.matrixWorld)));
    });
    // In metres, but along the object's own axes.
    const { x, y, z } = object.getWorldScale(new THREE.Vector3());
    box.min.multiply({ x, y, z });
    box.max.multiply({ x, y, z });
    const size = box.getSize(new THREE.Vector3());
    const thinnest = Math.min(size.x, size.y, size.z);
    const thin = new THREE.Vector3(
      Number(size.x === thinnest),
      Number(size.x !== thinnest && size.y === thinnest),
      Number(size.x !== thinnest && size.y !== thinnest),
    );
    this.#pieces.push({
      object,
      velocity: new THREE.Vector3().copy(velocity),
      spin: new THREE.Vector3().randomDirection().multiplyScalar(spin),
      thin,
      halfThickness: thinnest / 2,
      resting: false,
    });
    this.object.add(object);
    if (this.#pieces.length > this.#capacity) {
      const oldest = this.#pieces.shift();
      if (oldest) this.#remove(oldest);
    }
  }

  /** Something drove through here. */
  kick(at: THREE.Vector3Like, velocity: THREE.Vector3Like, radius: number): void {
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < 3) return;
    for (const piece of this.#pieces) {
      const { x, y, z } = piece.object.position;
      if (Math.hypot(x - at.x, y - at.y, z - at.z) > radius) continue;
      if (piece.velocity.length() > speed * 0.6) continue;
      piece.velocity.set(velocity.x * 0.8, 1.5 + speed * 0.12, velocity.z * 0.8);
      piece.velocity.x += (x - at.x) * 1.5;
      piece.velocity.z += (z - at.z) * 1.5;
      piece.spin.randomDirection().multiplyScalar(speed * 0.5);
      piece.resting = false;
      hold(piece.object, false);
    }
  }

  /** Calls back for whatever is in the air, or still rolls. */
  eachFlying(see: (piece: THREE.Object3D, velocity: THREE.Vector3) => void): void {
    for (const { object, velocity, resting } of this.#pieces) if (!resting) see(object, velocity);
  }

  update(delta: number): void {
    const turn = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    for (const piece of this.#pieces) {
      if (piece.resting) continue;
      const { object, velocity, spin } = piece;
      velocity.y -= GRAVITY * delta;
      object.position.addScaledVector(velocity, delta);
      const speed = spin.length();
      if (speed > 0) {
        turn.setFromAxisAngle(axis.copy(spin).divideScalar(speed), speed * delta);
        object.quaternion.premultiply(turn);
      }
      const ground = this.#groundHeight(object.position.x, object.position.z);
      const low = ground + piece.halfThickness + Math.min(0.3, speed * 0.05);
      if (object.position.y > low) continue;

      object.position.y = low;
      if (velocity.y < -1.5) this.#onLand?.(object, -velocity.y, velocity);
      velocity.y = velocity.y < -1.5 ? velocity.y * -0.35 : 0;
      const drag = Math.exp(-delta * 4);
      velocity.x *= drag;
      velocity.z *= drag;
      spin.multiplyScalar(Math.exp(-delta * 7));
      // Fall over to the flat side.
      axis.copy(piece.thin).applyQuaternion(object.quaternion);
      if (axis.y < 0) axis.negate();
      const flat = turn.setFromUnitVectors(axis, UP).multiply(object.quaternion);
      object.quaternion.slerp(flat, 1 - Math.exp(-delta * 8));
      piece.resting = velocity.length() < 0.1 && axis.y > 0.999;
      if (piece.resting) hold(object, true);
    }
  }

  clear(): void {
    for (const piece of this.#pieces) this.#remove(piece);
    this.#pieces = [];
  }

  #remove({ object }: Piece): void {
    this.object.remove(object);
    object.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.geometry.userData.shared) child.geometry.dispose();
    });
  }
}

/** What lies still needs no new matrices in every frame. */
function hold(object: THREE.Object3D, still: boolean): void {
  object.traverse((child) => {
    if (still) child.updateMatrix();
    child.matrixAutoUpdate = !still;
  });
  object.matrixWorldNeedsUpdate = true;
}
