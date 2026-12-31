import { hash } from '@peer/net';
import * as THREE from 'three';
import { groundHeight, type Land, type Pond, regionAt, smooth } from '../../../rules/index.ts';

/** The ground as it is drawn at some place, which is coarser than the one of the rules. */
export interface Sample {
  height: number;
  color: THREE.Color;
  normal: THREE.Vector3;
}

/** How far from the water the coarse ground makes way for a finer piece of its own. */
const MARGIN = 6.5;
/** The finer ground lies on the coarse one, by this much. */
const LAYER = 0.045;
/** The surface of the water, above the level of the pond. */
const SURFACE = 0.06;
const AROUND = 72;
/** Rings of the ground, in metres from the edge. The middle comes on top. */
const BANK = [
  ...[
    -3, -2.2, -1.6, -1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.5, 2.1, 2.7, 3.3, 3.9, 4.5, 5, 5.5, 6,
  ],
  MARGIN,
];
const WATER = BANK.filter((away) => away < 2);

const MUD = new THREE.Color('#4a3a28');
const BED = new THREE.Color('#3c3a2a');
const CRUST = new THREE.Color('#d9d3bd');
const LUSH = new THREE.Color('#4d7a2c');
const ICE = new THREE.Color('#cfe2ea');

/** The coarse ground dips below the finer piece here, by this much. */
export function sinkAt(land: Land, x: number, z: number): number {
  return land.ponds.some((pond) => awayFrom(pond, x, z) < 1) ? 0.6 : 0;
}

const awayFrom = (pond: Pond, x: number, z: number) =>
  Math.hypot(x - pond.x, z - pond.z) - pond.radius;

/** Between 0 and 1, and the same after a whole turn. */
function wobble(seed: number, i: number, angle: number, bumps: number): number {
  const at = ((angle / (2 * Math.PI)) % 1) * bumps;
  const [from, to] = [Math.floor(at), (Math.floor(at) + 1) % bumps];
  const t = smooth(at - from);
  return hash(seed + i, from, 40 + bumps) * (1 - t) + hash(seed + i, to, 40 + bumps) * t;
}

/** The ground of a water hole, with a shore that is not quite round. */
export class PondShape {
  readonly pond: Pond;
  readonly #land: Land;
  readonly #index: number;

  constructor(land: Land, index: number, pond: Pond) {
    this.pond = pond;
    this.#land = land;
    this.#index = index;
  }

  get surface(): number {
    return this.pond.level + SURFACE;
  }

  /** People stand on what the rules say, so this stays within a hand's breadth of it. */
  height(angle: number, away: number): number {
    const { x, z } = this.at(angle, away);
    const uneven =
      wobble(this.#land.seed, this.#index, angle, 7) * 0.6 +
      wobble(this.#land.seed, this.#index, angle, 17) * 0.4;
    const near = smooth(1 - Math.abs(away + 0.2) / 2.4);
    return groundHeight(this.#land, x, z) + (uneven - 0.5) * 0.2 * near;
  }

  at(angle: number, away: number): { x: number; z: number } {
    const reach = this.pond.radius + away;
    return { x: this.pond.x + Math.sin(angle) * reach, z: this.pond.z + Math.cos(angle) * reach };
  }

  /** The finer piece of ground. It joins the coarse one, which `sample` knows, along its rim. */
  buildBank(sample: (x: number, z: number) => Sample): THREE.BufferGeometry {
    const { pond } = this;
    const region = regionAt(pond.x).name;
    const snowy = region === 'mountains';
    const green = pond.bad || snowy ? 0 : region === 'badlands' ? 0.3 : 0.7;
    const rim: { at: number; sample: Sample; share: number }[] = [];
    const color = new THREE.Color();
    const geometry = rings(BANK, (angle, away, index) => {
      const { x, z } = this.at(angle, away);
      const coarse = sample(x, z);
      const share = smooth((away - (MARGIN - 1.6)) / 1.6);
      const fine = Math.max(this.height(angle, away), coarse.height + LAYER);
      const y = fine + (coarse.height + LAYER - fine) * share;
      if (share > 0) rim.push({ at: index, sample: coarse, share });

      // The land may fall away behind the bank, but stays dry there.
      const near = 1 - smooth((away - 0.8) / 0.8);
      const depth = this.surface - y;
      const ragged = wobble(this.#land.seed, this.#index, angle, 23) - 0.5;
      const shore = away + ragged * 1.4;
      color.copy(coarse.color);
      if (green) color.lerp(LUSH, green * (1 - smooth((shore - 1.6) / 3)));
      if (pond.bad) color.lerp(CRUST, 0.85 * (1 - smooth((shore - 0.9) / 2.2)));
      if (snowy) color.lerp(ICE, 0.7 * (1 - smooth((shore - 0.8) / 1.4)));
      // Wet, just above the water, and below it darker and darker.
      const wet = 1 - smooth((-depth - 0.01) / 0.09);
      color.lerp(MUD, near * wet * (snowy ? 0.45 : 0.8));
      color.lerp(BED, near * smooth(depth / 0.25));
      return { x, y, z, color, alpha: 1 };
    });
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal');
    const own = new THREE.Vector3();
    for (const { at, sample: coarse, share } of rim) {
      own.fromBufferAttribute(normals, at).lerp(coarse.normal, share).normalize();
      normals.setXYZ(at, own.x, own.y, own.z);
    }
    return geometry;
  }

  /** The water, whose colour and transparency tell how deep it is. */
  buildWater(): THREE.BufferGeometry {
    const { pond } = this;
    const murk = (pond.bad ? 0.55 : 0) + hash(this.#land.seed, this.#index, 30) * 0.45;
    const shallow = new THREE.Color('#7fb3a6').lerp(new THREE.Color('#a3a05a'), murk);
    const deep = new THREE.Color('#1f5566').lerp(new THREE.Color('#4e5a22'), murk);
    const color = new THREE.Color();
    const foul: number[] = [];
    const geometry = rings(WATER, (angle, away) => {
      const depth = this.surface - this.height(angle, away);
      foul.push(pond.bad ? 1 : 0);
      color.copy(shallow).lerp(deep, smooth(depth / 0.32));
      return {
        ...{ ...this.at(angle, away), y: this.surface, color },
        alpha: 0.93 * smooth((depth + 0.005) / 0.16) * (1 - smooth((away - 0.8) / 0.6)),
      };
    });
    geometry.setAttribute('foul', new THREE.Float32BufferAttribute(foul, 1));
    geometry.computeVertexNormals();
    return geometry;
  }
}

interface Point {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  alpha: number;
}

/** A round sheet: a point in the middle and rings around it. */
function rings(
  aways: readonly number[],
  pointAt: (angle: number, away: number, index: number) => Point,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const add = (angle: number, away: number) => {
    const { x, y, z, color, alpha } = pointAt(angle, away, positions.length / 3);
    positions.push(x, y, z);
    uvs.push(x / 9, z / 9);
    colors.push(color.r, color.g, color.b, alpha);
  };
  aways.forEach((away, ring) => {
    for (let i = 0; i < AROUND; i++) {
      add((i / AROUND) * 2 * Math.PI, away);
      if (ring === 0) continue;
      const next = (i + 1) % AROUND;
      const [a, b] = [(ring - 1) * AROUND + i, (ring - 1) * AROUND + next];
      const [c, d] = [ring * AROUND + i, ring * AROUND + next];
      index.push(a, c, d, a, d, b);
    }
  });
  // The innermost ring is small and as good as flat: a fan closes it.
  for (let i = 1; i < AROUND - 1; i++) index.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Water: ripples, the sky at a flat angle, and bubbles where it is foul. Ponds are still; rivers
 * `flow` along z, in metres per second, as the rules let them carry swimmers away.
 */
export function waterMaterial(
  ripples: THREE.Texture,
  time: { value: number },
  flow = 0,
): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.uniforms.ripples = { value: ripples };
    shader.uniforms.flow = { value: flow };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float foul;\nvarying vec3 vPlace;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvPlace = vec3( transformed.xz, foul );',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float time;
        uniform float flow;
        uniform sampler2D ripples;
        varying vec3 vPlace;
        // Rings that grow and burst, each in its own cell and at its own time.
        float bubbles( vec2 place ) {
          vec2 cell = floor( place );
          vec3 dice = fract( sin( vec3( dot( cell, vec2( 12.99, 78.23 ) ), dot( cell, vec2( 39.35, 11.14 ) ), dot( cell, vec2( 73.16, 52.24 ) ) ) ) * 4375.55 );
          float age = fract( time * ( 0.18 + 0.2 * dice.z ) + dice.x );
          float size = 0.05 + 0.16 * age;
          float away = length( place - cell - 0.3 - 0.4 * dice.xy );
          float ring = smoothstep( 0.035, 0.0, abs( away - size ) );
          return ring * step( 0.45, dice.y ) * smoothstep( 1.0, 0.85, age );
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Running water has smaller waves, which glitter less.
        float runs = step( 0.01, flow );
        vec2 drift = ( vPlace.xy - vec2( 0.0, time * flow ) ) * ( 1.25 + 0.65 * runs );
        vec2 slower = ( vPlace.xy - vec2( 0.0, time * flow * 0.6 ) ) * ( 1.25 + 0.65 * runs );
        // Two webs of light that slide over each other at an odd angle, and bend all the time.
        vec2 swell = texture2D( ripples, slower * 0.071 + time * vec2( 0.008, -0.006 ) ).gb - 0.5;
        vec2 bend = 0.09 * swell;
        float web = 0.62 * texture2D( ripples, mat2( 0.82, 0.57, -0.57, 0.82 ) * drift * 0.12 + bend + time * vec2( 0.006, 0.009 ) ).r
          + 0.38 * texture2D( ripples, mat2( -0.36, 0.93, -0.93, -0.36 ) * slower * 0.17 - bend.yx - time * vec2( 0.008, 0.003 ) ).r;
        float wave = 1.3 * ( web - 0.33 ) + 0.4 * swell.x;
        // Scum drifts together in patches.
        vec2 foam = texture2D( ripples, vPlace.yx * 0.085 + bend + time * 0.0015 ).gb;
        float scum = vPlace.z * smoothstep( 0.56, 0.68, foam.x + 0.25 * ( foam.y - 0.5 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 + 0.35 * wave ), vec3( 0.32, 0.36, 0.1 ), scum * 0.65 );
        float bubble = vPlace.z * bubbles( vPlace.xy * 1.3 );
        diffuseColor.rgb += bubble * vec3( 0.3, 0.32, 0.16 );`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#ifdef USE_FOG
          // Higher up, the sky is bluer than at the horizon.
          vec3 sky = fogColor * vec3( 0.62, 0.82, 1.05 );
          vec3 up = normalize( ( viewMatrix * vec4( wave * 0.12, 1.0, wave * 0.08, 0.0 ) ).xyz );
          float flat_ = pow( 1.0 - max( dot( normalize( vViewPosition ), up ), 0.0 ), 4.0 );
          float mirror = flat_ * ( 0.75 - 0.4 * vPlace.z ) * ( 1.0 - 0.7 * scum );
          outgoingLight = mix( outgoingLight, sky, mirror );
          outgoingLight += sky * ( 0.22 - 0.14 * runs ) * smoothstep( 0.12, 0.75, wave ) * ( 1.0 - scum );
        #endif
        #include <opaque_fragment>`,
      );
  };
  return material;
}

/** Belly up, on its side, and what others have left of one. */
export const FISH = ['deadfish', 'deadfish_2', 'deadfish_3'] as const;

export interface Growth {
  name: 'cattail' | 'lily' | (typeof FISH)[number] | 'stone_grey';
  at: THREE.Matrix4;
  tone: THREE.Color;
}

/** What grows in the water and on its shore, or floats there with its belly up. */
export function lifeOf(land: Land, index: number, pond: Pond): Growth[] {
  const shape = new PondShape(land, index, pond);
  const region = regionAt(pond.x).name;
  const dice = (i: number, salt: number) => hash(land.seed * 31 + index, i, 300 + salt);
  const life: Growth[] = [];
  const add = (name: Growth['name'], angle: number, away: number, scale: number, i: number) => {
    const { x, z } = shape.at(angle, away);
    const floats = name === 'lily' || name.startsWith('deadfish');
    const y = floats ? shape.surface + 0.005 : shape.height(angle, away) - 0.04;
    const at = new THREE.Matrix4()
      .makeRotationY(dice(i, 1) * 6.3)
      .scale(new THREE.Vector3(scale, scale, scale))
      .setPosition(x, y, z);
    const tone = new THREE.Color().setScalar(0.8 + dice(i, 2) * 0.4);
    // Whatever stands in foul water has withered.
    if (name === 'cattail' && (pond.bad || region === 'badlands')) {
      tone.multiply(new THREE.Color(1.7, 1.15, 0.8));
    }
    life.push({ name, at, tone });
  };
  const wet = region !== 'mountains';
  const clumps = !wet ? 0 : pond.bad || region === 'badlands' ? 2 : 4;
  for (let clump = 0; clump < clumps; clump++) {
    // Leaves the side open where the sign goes.
    const middle = -Math.PI / 2 + 0.7 + ((clump + dice(clump, 3)) / clumps) * (2 * Math.PI - 1.4);
    for (let i = 0; i < 7; i++) {
      const id = 20 + clump * 10 + i;
      add(
        'cattail',
        middle + (dice(id, 4) - 0.5) * 0.8,
        dice(id, 5) * 1.5 - 1.3,
        0.7 + dice(id, 6) * 0.5,
        id,
      );
    }
  }
  if (wet && !pond.bad && region !== 'badlands') {
    for (let i = 0; i < 7; i++) {
      const id = 100 + i;
      add(
        'lily',
        1 + dice(id, 4) * 2.4 + (i % 2) * 2.6,
        -1.6 - dice(id, 5) * 1.8,
        0.8 + dice(id, 6) * 0.6,
        id,
      );
    }
  }
  if (pond.bad) {
    const fish = Math.floor(1 + dice(0, 7) * 4);
    for (let i = 0; i < fish; i++) {
      const id = 120 + i;
      const name = FISH[(i + Math.floor(dice(0, 8) * 3)) % 3] ?? 'deadfish';
      add(name, dice(id, 4) * 6.3, -1.4 - dice(id, 5) * 2, 0.9 + dice(id, 6) * 0.7, id);
    }
  }
  for (let i = 0; i < 9; i++) {
    const id = 140 + i;
    add(
      'stone_grey',
      dice(id, 4) * 6.3,
      dice(id, 5) * 1.6 - 0.9,
      0.15 + dice(id, 6) ** 2 * 0.3,
      id,
    );
  }
  return life;
}
