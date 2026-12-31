import * as THREE from 'three';

export interface Burst {
  at: THREE.Vector3Like;
  color: THREE.ColorRepresentation;
  count?: number;
  /** Metres. */
  size?: number;
  /** Seconds. */
  life?: number;
  /** Metres per second, in random directions. */
  speed?: number;
  /** Added to every particle's speed. */
  drift?: THREE.Vector3Like;
  /** Metres per second squared, downwards; negative rises, like smoke. */
  gravity?: number;
  /** How far from `at` they may start. */
  spread?: number;
}

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
  size: number;
  life: number;
  age: number;
  gravity: number;
  /** The age before which it cannot reach the ground. */
  landsAfter: number;
}

export type ParticleLook =
  /** Adds light: sparks and flames. They shrink. */
  | 'glow'
  /** Covers what is behind it: smoke and dust. It grows and thins out. */
  | 'smoke'
  /** Hard, wet and opaque: liquids. They stretch along their way, and most of them are small. */
  | 'drops';

export interface Ground {
  heightAt(x: number, z: number): number;
  /** Called when a particle reaches the ground, which ends it. */
  land(at: THREE.Vector3, size: number, color: THREE.Color, velocity: THREE.Vector3): void;
}

/** A drop is as long as its way in this many seconds, up to a number of times its width. */
const STREAK = { seconds: 0.026, most: 3 };

const DOTS = {
  vertex: `
          attribute vec4 color;
          attribute float size;
          uniform float height;
          varying vec4 tint;
          void main() {
            tint = color;
            vec4 seen = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * seen;
            gl_PointSize = size * height * projectionMatrix[1][1] / -seen.z;
          }`,
  fragment: `
          varying vec4 tint;
          uniform float brightness;
          void main() {
            float away = length(gl_PointCoord - 0.5);
            float edge = 1.0 - smoothstep(0.1, 0.5, away);
            gl_FragColor = vec4(tint.rgb * brightness, tint.a * edge);
            #include <colorspace_fragment>
          }`,
};
/** `tail` goes from the middle of the head to the thin end, as parts of the whole square. */
const DROPS = {
  vertex: `
          attribute vec4 color;
          attribute float size;
          attribute vec3 velocity;
          uniform float height;
          varying vec4 tint;
          varying vec2 tail;
          varying float thick;
          void main() {
            tint = color;
            vec4 seen = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * seen;
            vec2 way = -(modelViewMatrix * vec4(velocity, 0.0)).xy * ${STREAK.seconds.toFixed(3)};
            float longest = size * ${STREAK.most.toFixed(1)};
            way *= min(1.0, longest / max(length(way), 0.0001));
            float whole = size + length(way);
            tail = way * vec2(1.0, -1.0) / whole;
            // Drops that are pulled out get thinner.
            thick = 0.5 * size / whole * mix(1.0, 0.62, length(way) / longest);
            gl_PointSize = whole * height * projectionMatrix[1][1] / -seen.z;
          }`,
  fragment: `
          varying vec4 tint;
          varying vec2 tail;
          varying float thick;
          uniform float brightness;
          void main() {
            vec2 at = gl_PointCoord - 0.5 + tail * 0.5;
            float along = clamp(dot(at, tail) / max(dot(tail, tail), 0.0001), 0.0, 1.0);
            vec2 out_ = (at - tail * along) / (thick * (1.0 - 0.72 * along * along));
            float away = dot(out_, out_);
            if (away > 1.0) discard;
            // As if it were round, with the sky above.
            vec3 normal = vec3(out_.x, -out_.y, sqrt(1.0 - away));
            float light = 0.62 + 0.42 * normal.y + 0.12 * normal.z;
            float shine = pow(max(0.0, dot(normal, vec3(-0.35, 0.62, 0.7))), 28.0);
            gl_FragColor = vec4((tint.rgb * light + 0.55 * shine) * brightness, 1.0);
            #include <colorspace_fragment>
          }`,
};

/** Many soft dots, or drops, in a single draw call. */
export class Particles {
  readonly object: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #capacity: number;
  readonly #look: ParticleLook;
  readonly #ground: Ground | undefined;
  #particles: Particle[] = [];

  constructor(capacity = 600, look: ParticleLook = 'glow', ground?: Ground) {
    this.#capacity = capacity;
    this.#look = look;
    this.#ground = ground;
    const geometry = new THREE.BufferGeometry();
    const attribute = (size: number) =>
      new THREE.BufferAttribute(new Float32Array(capacity * size), size);
    geometry.setAttribute('position', attribute(3));
    geometry.setAttribute('color', attribute(4));
    geometry.setAttribute('size', attribute(1));
    if (look === 'drops') geometry.setAttribute('velocity', attribute(3));
    this.object = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: look === 'drops',
        blending: look === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { height: { value: 1 }, brightness: { value: 1 } },
        vertexShader: look === 'drops' ? DROPS.vertex : DOTS.vertex,
        fragmentShader: look === 'drops' ? DROPS.fragment : DOTS.fragment,
      }),
    );
    this.object.frustumCulled = false;
    const drawingSize = new THREE.Vector2();
    this.object.onBeforeRender = (renderer) => {
      const height = this.object.material.uniforms.height;
      if (height) height.value = renderer.getDrawingBufferSize(drawingSize).y / 2;
    };
  }

  /** These dots are not lit: 1 is daylight. */
  set brightness(value: number) {
    const { brightness } = this.object.material.uniforms;
    if (brightness) brightness.value = value;
  }

  burst(options: Burst): void {
    const { at, color, count = 12, size = 0.15, life = 0.4, speed = 3 } = options;
    const { gravity = 6, spread = 0.1, drift = { x: 0, y: 0, z: 0 } } = options;
    for (let i = 0; i < count && this.#particles.length < this.#capacity; i++) {
      const vary = () => 0.6 + Math.random() * 0.8;
      this.#particles.push({
        position: new THREE.Vector3().randomDirection().multiplyScalar(spread).add(at),
        velocity: new THREE.Vector3()
          .randomDirection()
          .multiplyScalar(speed * vary())
          .add(drift),
        color: new THREE.Color(color),
        size: size * (this.#look === 'drops' ? 0.25 + 1.25 * Math.random() ** 3 : vary()),
        life: life * vary(),
        age: 0,
        landsAfter: 0,
        gravity,
      });
    }
  }

  update(delta: number): void {
    const { geometry } = this.object;
    const positions = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    const sizes = geometry.getAttribute('size');
    const drops = this.#look === 'drops';
    const velocities = drops ? geometry.getAttribute('velocity') : undefined;
    this.#particles = this.#particles.filter((particle) => {
      particle.age += delta;
      const { position, velocity, size, color } = particle;
      if (this.#ground && particle.age >= particle.landsAfter) {
        const above = position.y - this.#ground.heightAt(position.x, position.z);
        if (above < 0) {
          this.#ground.land(position, size, color, velocity);
          return false;
        }
        // Finding the height takes long, so not in every frame. It falls faster meanwhile.
        particle.landsAfter = particle.age + above / (velocity.length() * 1.3 + 5);
      }
      return particle.age < particle.life;
    });
    this.#particles.forEach(({ position, velocity, color, size, life, age, gravity }, i) => {
      velocity.y -= gravity * delta;
      position.addScaledVector(velocity, delta);
      if (!this.#ground && position.y < 0.02) position.y = 0.02;
      const left = 1 - age / life;
      positions.setXYZ(i, position.x, position.y, position.z);
      const smoke = this.#look === 'smoke';
      velocities?.setXYZ(i, velocity.x, velocity.y, velocity.z);
      colors.setXYZW(i, color.r, color.g, color.b, smoke ? left * 0.5 : left);
      sizes.setX(i, drops ? size : size * (smoke ? 1.8 - left : 0.4 + 0.6 * left));
    });
    geometry.setDrawRange(0, this.#particles.length);
    for (const attribute of [positions, colors, sizes]) attribute.needsUpdate = true;
    if (velocities) velocities.needsUpdate = true;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
