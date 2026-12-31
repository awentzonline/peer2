import * as THREE from 'three';
import { getWet } from './wet.ts';

const NODES = 14;
/** Rings per piece between two nodes, and points per ring. */
const STEPS = 3;
const RINGS = (NODES - 1) * STEPS + 1;
const SIDES = 7;
const POINTS = RINGS * SIDES;
const GRAVITY = 14;
const ROUNDS = 8;
/** Seconds that one has to lie still until it is left alone. */
const PATIENCE = 0.5;

export interface Rope {
  at: THREE.Vector3Like;
  /** Metres. */
  length: number;
  radius: number;
  velocity: THREE.Vector3Like;
  /** One for where it is thick, and one for the folds between. */
  colors: readonly [THREE.ColorRepresentation, THREE.ColorRepresentation];
  /** What its ends are tied to: it hangs from there, and follows. */
  ends?: readonly THREE.Object3D[];
}

interface Node {
  at: THREE.Vector3;
  before: THREE.Vector3;
  /** The height of the ground, and where that was looked up. */
  ground: number;
  x: number;
  z: number;
}

/** Whether something is part of what gets drawn. */
export function isOnStage(object: THREE.Object3D): boolean {
  let top = object;
  while (top.parent) top = top.parent;
  return top instanceof THREE.Scene;
}

interface Tied {
  to: THREE.Object3D;
  /** Whether that has been on the stage: only then it can leave. */
  shown: boolean;
  node: Node;
  /** Where that was when the rope came to rest. */
  last: THREE.Vector3;
}

interface Soft {
  slot: number;
  nodes: Node[];
  /** Between two nodes. */
  gap: number;
  radius: number;
  ties: Tied[];
  still: number;
  landed: boolean;
}

/**
 * Soft things that fall over the ground and over themselves: all in one draw call. The newest
 * replace the oldest. Only decoration.
 */
export class Ropes {
  readonly object: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>;
  readonly #capacity: number;
  readonly #groundHeight: (x: number, z: number) => number;
  readonly #onLand: ((at: THREE.Vector3, radius: number) => void) | undefined;
  readonly #position: THREE.BufferAttribute;
  readonly #normal: THREE.BufferAttribute;
  readonly #color: THREE.BufferAttribute;
  #ropes: Soft[] = [];
  #next = 0;

  constructor(
    groundHeight: (x: number, z: number) => number,
    capacity = 24,
    onLand?: (at: THREE.Vector3, radius: number) => void,
  ) {
    this.#groundHeight = groundHeight;
    this.#capacity = capacity;
    this.#onLand = onLand;
    const geometry = new THREE.BufferGeometry();
    const attribute = () => new THREE.BufferAttribute(new Float32Array(capacity * POINTS * 3), 3);
    this.#position = attribute();
    this.#normal = attribute();
    this.#color = attribute();
    geometry.setAttribute('position', this.#position);
    geometry.setAttribute('normal', this.#normal);
    geometry.setAttribute('color', this.#color);
    const index: number[] = [];
    for (let slot = 0; slot < capacity; slot++) {
      for (let ring = 0; ring < RINGS - 1; ring++) {
        for (let side = 0; side < SIDES; side++) {
          const a = slot * POINTS + ring * SIDES + side;
          const b = slot * POINTS + ring * SIDES + ((side + 1) % SIDES);
          index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
        }
      }
    }
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    this.object = new THREE.Mesh(geometry, getWet({ vertexColors: true }));
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
  }

  add({ at, length, radius, velocity, colors, ends = [] }: Rope): void {
    const slot = this.#next++ % this.#capacity;
    this.#ropes = this.#ropes.filter((other) => other.slot !== slot);
    const gap = length / (NODES - 1);
    const [first, last] = ends.map((end) => end.getWorldPosition(new THREE.Vector3()));
    // Curled up to begin with, so that it lies in curves later.
    const place = new THREE.Vector3().copy(first ?? at);
    const way = new THREE.Vector3().randomDirection();
    const turn = new THREE.Vector3();
    const nodes = Array.from({ length: NODES }, (_, i): Node => {
      if (i > 0) {
        way.add(turn.randomDirection().multiplyScalar(0.95)).normalize();
        place.addScaledVector(way, gap);
      }
      const here = place.clone();
      if (first && last) here.lerp(turn.lerpVectors(first, last, i / (NODES - 1)), 0.8);
      // Each part flies its own way, a bit.
      const pull = turn.randomDirection().multiplyScalar(0.8).add(velocity).divideScalar(60);
      const before = here.clone().sub(pull);
      return { at: here, before, ground: 0, x: Infinity, z: Infinity };
    });
    const ties = [
      ends[0] && { to: ends[0], node: nodes[0] },
      ends[1] && { to: ends[1], node: nodes.at(-1) },
    ]
      .filter((tie) => tie !== undefined)
      .map(({ to, node }) => ({
        to,
        shown: false,
        node: node as Node,
        last: new THREE.Vector3(Infinity),
      }));
    const rope: Soft = { slot, nodes, gap, radius, ties, still: 0, landed: false };
    this.#ropes.push(rope);

    const [thick, thin] = colors.map((color) => new THREE.Color(color)) as [
      THREE.Color,
      THREE.Color,
    ];
    const shade = new THREE.Color();
    for (let ring = 0; ring < RINGS; ring++) {
      const fold = ring % STEPS === 0 ? 1 : 0.15 * Math.random();
      for (let side = 0; side < SIDES; side++) {
        shade.lerpColors(thick, thin, Math.min(1, fold + 0.3 * Math.random()));
        this.#color.setXYZ(slot * POINTS + ring * SIDES + side, shade.r, shade.g, shade.b);
      }
    }
    this.#changed(this.#color, slot);
    this.#draw(rope);
    const drawn = Math.min(this.#next, this.#capacity);
    this.object.geometry.setDrawRange(0, drawn * (RINGS - 1) * SIDES * 6);
  }

  update(delta: number): void {
    // Always steps of the same length, or it would stretch when frames take long.
    const steps = Math.max(1, Math.min(4, Math.round(delta * 60)));
    for (const rope of this.#ropes) {
      this.#untie(rope);
      if (rope.still > PATIENCE) continue;
      let moved = 0;
      for (let i = 0; i < steps; i++) moved = Math.max(moved, this.#step(rope));
      rope.still = moved < 0.0022 ? rope.still + delta : 0;
      if (rope.still > PATIENCE) for (const tie of rope.ties) tie.last.copy(placeOf(tie.to));
      this.#draw(rope);
    }
  }

  clear(): void {
    this.#ropes = [];
    this.#next = 0;
    this.object.geometry.setDrawRange(0, 0);
  }

  /** Where the nodes of all ropes are, for tests. */
  get lines(): readonly THREE.Vector3[][] {
    return this.#ropes.map(({ nodes }) => nodes.map(({ at }) => at));
  }

  /** Wakes up when what it is tied to moves, and lets go of what has gone. */
  #untie(rope: Soft): void {
    const whole = rope.gap * (NODES - 1);
    const held = rope.ties.length;
    rope.ties = rope.ties.filter((tie) => {
      const { to, node, last } = tie;
      const there = isOnStage(to);
      if (tie.shown && !there) return false;
      tie.shown = there;
      const now = placeOf(to);
      const away = now.distanceTo(node.at);
      if (away > whole * 1.5 || now.y < this.#groundOf(node) - 0.35) return false;
      if (rope.still > PATIENCE && now.distanceTo(last) > 0.03) rope.still = 0;
      return true;
    });
    // What is pulled too far apart lets go at one end, or it would look like a bar.
    const [first, second] = rope.ties;
    if (first && second && placeOf(first.to).distanceTo(placeOf(second.to)) > whole * 1.4) {
      rope.ties.pop();
    }
    // However long it has been hanging there.
    if (rope.ties.length < held) rope.still = 0;
  }

  /** Returns how far it has moved. */
  #step({ nodes, gap, radius, ties }: Soft): number {
    const starts = nodes.map(({ at }) => at.clone());
    const pull = new THREE.Vector3();
    for (const { at, before } of nodes) {
      pull.subVectors(at, before).multiplyScalar(0.985);
      pull.y -= GRAVITY / 3600;
      before.copy(at);
      at.add(pull);
    }
    const hold = () => {
      for (const { to, node } of ties) node.at.copy(placeOf(to));
    };
    for (let round = 0; round < ROUNDS; round++) {
      hold();
      for (let i = 1; i < nodes.length; i++) {
        const [a, b] = [nodes[i - 1] as Node, nodes[i] as Node];
        pull.subVectors(b.at, a.at);
        const long = pull.length() || 1e-6;
        pull.multiplyScalar(((long - gap) / long) * 0.5);
        a.at.add(pull);
        b.at.sub(pull);
      }
    }
    for (const node of nodes) {
      const low = this.#groundOf(node) + radius * 0.8;
      if (node.at.y >= low) continue;
      node.at.y = low;
      // It sticks where it lies.
      node.before.lerp(node.at, 0.55);
      node.before.y = low;
    }
    hold();
    return Math.max(...nodes.map(({ at }, i) => at.distanceTo(starts[i] ?? at)));
  }

  #groundOf(node: Node): number {
    const { x, z } = node.at;
    // Finding it takes long.
    if (Math.abs(x - node.x) + Math.abs(z - node.z) > 0.04) {
      Object.assign(node, { x, z, ground: this.#groundHeight(x, z) });
    }
    return node.ground;
  }

  #draw(rope: Soft): void {
    const { slot, nodes, radius } = rope;
    if (!rope.landed) {
      const low = nodes.find(({ at, ground }) => at.y < ground + radius);
      if (low) {
        rope.landed = true;
        this.#onLand?.(low.at, radius);
      }
    }
    const curve = (ring: number, to: THREE.Vector3) => {
      const i = Math.min(NODES - 2, Math.floor(ring / STEPS));
      const t = ring / STEPS - i;
      const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map(
        (k) => (nodes[Math.min(NODES - 1, Math.max(0, k))] as Node).at,
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const smooth = (p: number, q: number, r: number, s: number) =>
        0.5 *
        (2 * q +
          (r - p) * t +
          (2 * p - 5 * q + 4 * r - s) * t * t +
          (3 * q - p - 3 * r + s) * t ** 3);
      return to.set(
        smooth(a.x, b.x, c.x, d.x),
        smooth(a.y, b.y, c.y, d.y),
        smooth(a.z, b.z, c.z, d.z),
      );
    };
    const [here, next, way] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const [side, other, out] = [
      new THREE.Vector3(1, 0.3, 0.2),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ];
    for (let ring = 0; ring < RINGS; ring++) {
      curve(ring, here);
      way.subVectors(curve(Math.min(RINGS - 1, ring + 1), next), here);
      if (ring === RINGS - 1) way.subVectors(here, curve(ring - 1, next));
      way.normalize();
      // Turns as little as possible from ring to ring.
      side.addScaledVector(way, -side.dot(way)).normalize();
      if (side.lengthSq() < 0.5) side.set(way.y, way.z, way.x).cross(way).normalize();
      other.crossVectors(way, side);
      const isEnd = ring === 0 || ring === RINGS - 1;
      const thick = radius * (isEnd ? 0.1 : ring % STEPS === 0 ? 0.8 : 1.1);
      for (let i = 0; i < SIDES; i++) {
        const angle = (i / SIDES) * 2 * Math.PI;
        out.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(other, Math.sin(angle));
        const point = slot * POINTS + ring * SIDES + i;
        this.#normal.setXYZ(point, out.x, out.y, out.z);
        out.multiplyScalar(thick).add(here);
        this.#position.setXYZ(point, out.x, out.y, out.z);
      }
    }
    this.#changed(this.#position, slot);
    this.#changed(this.#normal, slot);
  }

  #changed(attribute: THREE.BufferAttribute, slot: number): void {
    attribute.addUpdateRange(slot * POINTS * 3, POINTS * 3);
    attribute.needsUpdate = true;
  }
}

/** As of the last frame, which is quicker than asking all of its parents again. */
const placeOf = ({ matrixWorld }: THREE.Object3D) =>
  new THREE.Vector3().setFromMatrixPosition(matrixWorld);
