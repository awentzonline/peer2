import * as THREE from 'three';
import { DAY_TICKS, smooth } from '../../../rules/index.ts';

const color = (hex: string) => new THREE.Color(hex);
const DAY = { top: color('#4f8ccc'), low: color('#cfdfe2'), sun: color('#fff0d4') };
const DUSK = { top: color('#4c4a86'), low: color('#f0a06a'), sun: color('#ff9a52') };
const NIGHT = { top: color('#0b1230'), low: color('#26335a'), sun: color('#8fa9ff') };
const SHADOWS = 42;
const RADIUS = 400;
/** When the moon takes over from the sun and the other way round, as parts of the day. */
const MOONRISE = 0.675;
const SUNRISE = 0.955;
/** One light is both of them, so it goes out for a moment before it moves. */
const HANDOVER = 0.035;

/** Sky, sun, moon and haze, for any time of the day. */
export class Sky {
  readonly object = new THREE.Group();
  readonly fog = new THREE.Fog('#ffffff', 70, 300);
  /** From 0 at noon to 1 at night. */
  darkness = 0;
  readonly #light = new THREE.DirectionalLight('#ffffff', 3);
  readonly #ambient = new THREE.HemisphereLight('#ffffff', '#8a7a58', 1.4);
  readonly #dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  /** `clouds` tells how thick they are; without, the sky is clear. */
  constructor(clouds?: THREE.Texture) {
    if (clouds) clouds.wrapS = clouds.wrapT = THREE.RepeatWrapping;
    this.#light.castShadow = true;
    this.#light.shadow.mapSize.set(2048, 2048);
    this.#light.shadow.normalBias = 0.06;
    const box = { left: -SHADOWS, right: SHADOWS, top: SHADOWS, bottom: -SHADOWS, far: 220 };
    Object.assign(this.#light.shadow.camera, box);
    this.#dome = new THREE.Mesh(
      new THREE.SphereGeometry(RADIUS, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color() },
          low: { value: new THREE.Color() },
          sun: { value: new THREE.Color() },
          sunAt: { value: new THREE.Vector3() },
          stars: { value: 0 },
          clouds: { value: clouds ?? null },
          cover: { value: clouds ? 1 : 0 },
          time: { value: 0 },
        },
        vertexShader: `
          varying vec3 way;
          void main() {
            way = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position.z = gl_Position.w; // behind everything, however far away
          }`,
        fragmentShader: `
          uniform vec3 top, low, sun, sunAt;
          uniform float stars, cover, time;
          uniform sampler2D clouds;
          varying vec3 way;
          float random(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }
          void main() {
            vec3 at = normalize(way);
            vec3 sky = mix(low, top, pow(clamp((at.y - 0.09) * 1.7, 0.0, 1.0), 0.7));
            float near = max(dot(at, sunAt), 0.0);
            sky += sun * (smoothstep(0.9992, 0.9996, near) + 0.35 * pow(near, 60.0) + 0.12 * pow(near, 6.0));
            vec3 cell = floor(at * 130.0);
            float star = step(0.9965, random(cell)) * smoothstep(0.5, 0.1, length(fract(at * 130.0) - 0.5));
            sky += star * stars * clamp(at.y * 4.0, 0.0, 1.0);
            // They lie on a plane high above, and get lost in the haze.
            vec2 over = at.xz / (max(at.y, 0.0) + 0.22);
            float thick = texture2D(clouds, over * 0.13 + time * vec2(0.0009, 0.0003)).r * 0.6
              + texture2D(clouds, over * 0.41 + time * vec2(0.0013, 0.0002)).r * 0.4;
            float cloud = smoothstep(0.56, 0.74, thick) * smoothstep(0.03, 0.2, at.y) * cover;
            // Darker where they are thick, and at night.
            vec3 lit = mix(low, sun, 0.55) * (1.1 - 0.28 * smoothstep(0.64, 0.86, thick)) * (1.0 - 0.65 * stars);
            sky = mix(sky, lit, cloud * 0.8);
            gl_FragColor = vec4(sky, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    // After all that hides it, or most of it would be painted for nothing.
    this.#dome.renderOrder = 1;
    this.#dome.frustumCulled = false;
    this.object.add(this.#light, this.#light.target, this.#ambient, this.#dome);
  }

  update(clock: number, focus: THREE.Vector3Like, camera: THREE.Vector3, time = 0): void {
    const day = clock / DAY_TICKS;
    const dark = smooth((day - 0.62) / 0.09) * (1 - smooth((day - 0.92) / 0.07));
    // Around sunset and sunrise, which is where a day begins.
    const glow = Math.exp(-(((day - 0.63) / 0.05) ** 2)) + Math.exp(-(((day - 0.99) / 0.035) ** 2));
    const warm = Math.min(1, glow + Math.exp(-((Math.min(day, 1 - day) / 0.05) ** 2)));
    this.darkness = dark;
    const blend = (key: 'top' | 'low' | 'sun') =>
      DAY[key]
        .clone()
        .lerp(NIGHT[key], dark)
        .lerp(DUSK[key], warm * 0.8);

    const { uniforms } = this.#dome.material;
    // Over the south, from behind the travellers to ahead of them; at night, the moon.
    const moon = day >= MOONRISE && day < SUNRISE;
    const morning = day >= SUNRISE ? day - 1 : day; // the sun is up before the day begins
    const angle = moon ? 1.1 + (day - MOONRISE) * 2.5 : 0.25 + (morning / MOONRISE) * 2.65;
    const change = Math.min(Math.abs(day - MOONRISE), Math.abs(day - SUNRISE));
    const shine = smooth(change / HANDOVER);
    const at = new THREE.Vector3(
      -Math.cos(angle),
      Math.sin(angle) * 0.95 + 0.12,
      -0.55,
    ).normalize();
    const set = (name: string, value: unknown) => {
      const uniform = uniforms[name];
      if (uniform) uniform.value = value;
    };
    const low = blend('low');
    set('top', blend('top'));
    set('low', low);
    set('sun', blend('sun').multiplyScalar(shine));
    set('sunAt', at);
    set('stars', dark * 0.9);
    set('time', time);
    this.#dome.position.copy(camera);
    this.fog.color.copy(low);
    this.fog.near = 70 - 30 * dark;
    this.fog.far = 300 - 90 * dark;

    this.#light.color.copy(blend('sun'));
    this.#light.intensity = (3 - 1.9 * dark) * shine;
    this.#ambient.color.copy(blend('top')).lerp(new THREE.Color('#ffffff'), 0.45);
    this.#ambient.intensity = 1.5 - 0.55 * dark;
    // In whole steps, or the edges of all shadows would crawl.
    const snap = (value: number) => Math.round(value / 2) * 2;
    this.#light.target.position.set(snap(focus.x), snap(focus.y), snap(focus.z));
    this.#light.position.copy(this.#light.target.position).addScaledVector(at, 110);
  }
}
