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
}

export type ParticleLook =
  /** Adds light: sparks and flames. They shrink. */
  | 'glow'
  /** Covers what is behind it: smoke and dust. It grows and thins out. */
  | 'smoke';

/** Many soft dots in a single draw call. */
export class Particles {
  readonly object: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #capacity: number;
  readonly #look: ParticleLook;
  #particles: Particle[] = [];

  constructor(capacity = 600, look: ParticleLook = 'glow') {
    this.#capacity = capacity;
    this.#look = look;
    const geometry = new THREE.BufferGeometry();
    const attribute = (size: number) =>
      new THREE.BufferAttribute(new Float32Array(capacity * size), size);
    geometry.setAttribute('position', attribute(3));
    geometry.setAttribute('color', attribute(4));
    geometry.setAttribute('size', attribute(1));
    this.object = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: look === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { height: { value: 1 } },
        vertexShader: `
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
        fragmentShader: `
          varying vec4 tint;
          void main() {
            float edge = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
            gl_FragColor = vec4(tint.rgb, tint.a * edge);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.object.frustumCulled = false;
    const drawingSize = new THREE.Vector2();
    this.object.onBeforeRender = (renderer) => {
      const height = this.object.material.uniforms.height;
      if (height) height.value = renderer.getDrawingBufferSize(drawingSize).y / 2;
    };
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
        size: size * vary(),
        life: life * vary(),
        age: 0,
        gravity,
      });
    }
  }

  update(delta: number): void {
    const { geometry } = this.object;
    const positions = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    const sizes = geometry.getAttribute('size');
    this.#particles = this.#particles.filter((particle) => {
      particle.age += delta;
      return particle.age < particle.life;
    });
    this.#particles.forEach(({ position, velocity, color, size, life, age, gravity }, i) => {
      velocity.y -= gravity * delta;
      position.addScaledVector(velocity, delta);
      if (position.y < 0.02) position.y = 0.02;
      const left = 1 - age / life;
      positions.setXYZ(i, position.x, position.y, position.z);
      const smoke = this.#look === 'smoke';
      colors.setXYZW(i, color.r, color.g, color.b, smoke ? left * 0.5 : left);
      sizes.setX(i, size * (smoke ? 1.8 - left : 0.4 + 0.6 * left));
    });
    geometry.setDrawRange(0, this.#particles.length);
    for (const attribute of [positions, colors, sizes]) attribute.needsUpdate = true;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
