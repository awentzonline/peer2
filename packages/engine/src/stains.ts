import * as THREE from 'three';
import { splats, TILES } from './splats.ts';
import { getWet } from './wet.ts';

const SPOKES = 12;
/** The middle, a ring, and the edge. */
const POINTS = 1 + SPOKES * 2;
const TRIANGLES = SPOKES * 3;
const LIFT = 0.025;
/** Spreads in steps of this many metres: finding the height of the ground takes long. */
const STEP = 0.015;
/** Most of a picture is within this part of it; the rest is for what has splashed further. */
const BODY = 0.68;
/** Whatever takes longer than this many seconds to spread is a puddle, and has a smooth edge. */
const SLOW = 0.5;
/** Seconds until it begins to dry, and until it has dried. */
const DRYING = [25, 100] as const;

export interface Stain {
  x: number;
  z: number;
  /** Metres. */
  radius: number;
  color: THREE.ColorRepresentation;
  /** Seconds until it has spread to its full size. */
  spreads?: number;
  /** The speed that it came with, in metres per second, which draws it out. */
  way?: { x: number; z: number };
}

interface Growing {
  slot: number;
  x: number;
  z: number;
  age: number;
  spreads: number;
  /** Half of its length and width, and which way its length goes. */
  long: number;
  wide: number;
  turn: number;
  /** How much of it is drawn now, from 0 to 1. */
  grown: number;
}

/**
 * Puddles and splats that lie on uneven ground, shine while they are wet, and get dark when they
 * dry. The newest replace the oldest.
 */
export class Stains {
  readonly object: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>;
  readonly #capacity: number;
  readonly #groundHeight: (x: number, z: number) => number;
  readonly #position: THREE.BufferAttribute;
  readonly #color: THREE.BufferAttribute;
  /** Where in the picture of all shapes, and when it came. */
  readonly #shape: THREE.BufferAttribute;
  readonly #now = { value: 0 };
  #growing: Growing[] = [];
  #next = 0;

  constructor(groundHeight: (x: number, z: number) => number, capacity = 400) {
    this.#groundHeight = groundHeight;
    this.#capacity = capacity;
    const geometry = new THREE.BufferGeometry();
    const attribute = () => new THREE.BufferAttribute(new Float32Array(capacity * POINTS * 3), 3);
    this.#position = attribute();
    this.#color = attribute();
    this.#shape = attribute();
    const normal = new Float32Array(capacity * POINTS * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
    geometry.setAttribute('position', this.#position);
    geometry.setAttribute('color', this.#color);
    geometry.setAttribute('shape', this.#shape);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    const index: number[] = [];
    for (let slot = 0; slot < capacity; slot++) {
      const middle = slot * POINTS;
      for (let i = 0; i < SPOKES; i++) {
        const [a, b] = [middle + 1 + i, middle + 1 + ((i + 1) % SPOKES)];
        const [far, farther] = [a + SPOKES, b + SPOKES];
        index.push(middle, a, b, a, far, b, b, far, farther);
      }
    }
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    this.object = new THREE.Mesh(geometry, createMaterial(this.#now));
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
  }

  add({ x, z, radius, color, spreads = 0.12, way }: Stain): void {
    const slot = this.#next++ % this.#capacity;
    this.#growing = this.#growing.filter((other) => other.slot !== slot);
    const speed = way ? Math.hypot(way.x, way.z) : 0;
    const drawnOut = Math.min(1, speed * 0.16);
    const size = radius / BODY;
    const growing = {
      ...{ slot, x, z, spreads, age: 0, grown: 0 },
      long: size * (0.9 + Math.random() * 0.2 + drawnOut),
      wide: size * (0.9 + Math.random() * 0.2 - 0.35 * drawnOut),
      turn: way && speed > 0.5 ? Math.atan2(way.z, way.x) : Math.random() * 2 * Math.PI,
    };

    // The first half of the shapes are splats, the others puddles.
    const half = (TILES * TILES) / 2;
    const tile = Math.floor(Math.random() * half) + (spreads > SLOW ? half : 0);
    const [column, row] = [tile % TILES, Math.floor(tile / TILES)];
    const { r, g, b } = new THREE.Color(color);
    for (let i = 0; i < POINTS; i++) {
      const { along, across } = spokeOf(i);
      const [u, v] = [(column + 0.5 + along / 2) / TILES, (row + 0.5 + across / 2) / TILES];
      this.#shape.setXYZ(slot * POINTS + i, u, v, this.#now.value);
      this.#color.setXYZ(slot * POINTS + i, r, g, b);
    }
    this.#changed(this.#shape, slot);
    this.#changed(this.#color, slot);
    this.#growing.push(growing);
    this.#place(growing, grownAt(growing));
    const drawn = Math.min(this.#next, this.#capacity) * TRIANGLES * 3;
    this.object.geometry.setDrawRange(0, drawn);
  }

  update(delta: number): void {
    this.#now.value += delta;
    this.#growing = this.#growing.filter((stain) => {
      stain.age += delta;
      const done = stain.age >= stain.spreads;
      const grown = grownAt(stain);
      if (done || (grown - stain.grown) * stain.long > STEP) this.#place(stain, grown);
      return !done;
    });
  }

  clear(): void {
    this.#growing = [];
    this.#next = 0;
    this.object.geometry.setDrawRange(0, 0);
  }

  #place(stain: Growing, grown: number): void {
    const { slot, x, z, long, wide, turn } = stain;
    stain.grown = grown;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    for (let i = 0; i < POINTS; i++) {
      const { along, across } = spokeOf(i);
      const [dx, dz] = [along * long * grown, across * wide * grown];
      const [px, pz] = [x + dx * cos - dz * sin, z + dx * sin + dz * cos];
      this.#position.setXYZ(slot * POINTS + i, px, this.#groundHeight(px, pz) + LIFT, pz);
    }
    this.#changed(this.#position, slot);
  }

  #changed(attribute: THREE.BufferAttribute, slot: number): void {
    attribute.addUpdateRange(slot * POINTS * 3, POINTS * 3);
    attribute.needsUpdate = true;
  }
}

/** Where a point is, from -1 to 1. Clockwise from above, or it would face down. */
function spokeOf(point: number): { along: number; across: number } {
  if (point === 0) return { along: 0, across: 0 };
  const angle = (-(point - 1) / SPOKES) * 2 * Math.PI;
  const reach = point <= SPOKES ? 0.55 : 1;
  return { along: Math.cos(angle) * reach, across: Math.sin(angle) * reach };
}

const grownAt = ({ age, spreads }: Growing) => 0.25 + 0.75 * Math.min(1, age / spreads) ** 0.6;

/** The texture says how deep it is: the edge is where that reaches a half, so it is always sharp. */
function createMaterial(now: { value: number }): THREE.MeshPhongMaterial {
  const material = getWet({
    ...{ vertexColors: true, transparent: true, depthWrite: false },
    // The ground below is rough: less of a mirror than what lies on it.
    ...{ specular: '#262626', shininess: 45 },
    ...{ polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  });
  const wet = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    wet.call(material, shader, renderer);
    Object.assign(shader.uniforms, { now, splats: { value: splats() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 shape; varying vec3 vShape;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShape = shape;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D splats; uniform float now; varying vec3 vShape;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float field = texture2D(splats, vShape.xy).r;
        float blur = 0.004 + 0.8 * fwidth(field);
        float inside = smoothstep(0.5 - blur, 0.5 + blur, field);
        if (inside < 0.02) discard;
        float deep = smoothstep(0.5, 0.9, field);
        dry = smoothstep(${DRYING[0].toFixed(1)}, ${DRYING[1].toFixed(1)}, now - vShape.z);
        sheen = 0.3;
        // Dark where it is deep, and a thin dark line around it.
        diffuseColor.rgb *= mix(0.85, 0.55, deep) * mix(0.7, 1.0, smoothstep(0.5, 0.6, field));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.42, 0.4), dry);
        diffuseColor.a = inside * mix(0.82, 0.97, deep);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Its edge bulges, as that of water does.
        float bulge = 0.009 * (1.0 - dry) * smoothstep(0.48, 0.72, field);
        vec3 alongX = dFdx(-vViewPosition), alongY = dFdy(-vViewPosition);
        vec3 side = cross(alongY, normal), other = cross(normal, alongX);
        float area = dot(alongX, side);
        vec3 slope = sign(area) * (dFdx(bulge) * side + dFdy(bulge) * other);
        normal = normalize(abs(area) * normal - slope);`,
      );
  };
  return material;
}
