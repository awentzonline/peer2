import * as THREE from 'three';
import { atOffset, HIDING, type Hideout } from '../../../rules/index.ts';

const WIDE = 2.6;
const HIGH = 1.3;

/** Bed sheets that hang at trailers with people in them, until everybody is out. */
export class HelpSigns {
  readonly object = new THREE.Group();
  readonly #signs = new Map<number, THREE.Mesh>();
  readonly #shape = new THREE.PlaneGeometry(WIDE, HIGH, 8, 2);
  readonly #material = new THREE.MeshLambertMaterial({ map: paint(), side: THREE.DoubleSide });

  constructor() {
    // It sags between the nails.
    const place = this.#shape.getAttribute('position');
    for (let i = 0; i < place.count; i++) {
      const along = place.getX(i) / (WIDE / 2);
      place.setY(i, place.getY(i) - 0.16 * (1 - along * along));
      place.setZ(i, 0.05 * Math.sin(along * 7));
    }
    this.#shape.computeVertexNormals();
    // One that is always there, so that nothing has to be prepared later.
    const spare = new THREE.Mesh(this.#shape, this.#material);
    spare.position.set(0, -50, 0);
    this.object.add(spare);
  }

  show(id: number, { x, y, people, called }: Hideout, time: number): void {
    let sign = this.#signs.get(id);
    if (!sign) {
      sign = new THREE.Mesh(this.#shape, this.#material);
      sign.castShadow = true;
      this.#signs.set(id, sign);
      this.object.add(sign);
    }
    sign.visible = people > 0;
    // It shakes when they hear somebody.
    const shaking = called > 0 ? 0.09 * Math.sin(time * 26) : 0;
    sign.position.set(x - 1.6, y + 3.5, atOffset(x, HIDING.door) + 0.1);
    sign.rotation.set(-0.06 + 0.05 * Math.sin(time * 1.7 + x), 0, 0.05 + shaking);
  }
}

/** Somebody had a bucket of barn paint, and was in a hurry. */
function paint(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 256];
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.fillStyle = '#e9dfc8';
  context.fillRect(0, 0, 512, 256);
  context.strokeStyle = context.fillStyle = '#a3201a';
  context.lineCap = 'round';
  context.lineWidth = 26;
  const letters = [
    [
      [60, 60, 52, 190],
      [52, 128, 128, 122],
      [130, 52, 122, 196],
    ],
    [
      [176, 58, 172, 192],
      [176, 60, 238, 54],
      [174, 124, 226, 120],
      [172, 192, 242, 186],
    ],
    [
      [286, 52, 280, 192],
      [280, 192, 346, 186],
    ],
    [
      [390, 56, 384, 204],
      [390, 58, 446, 72],
      [446, 72, 444, 120],
      [444, 120, 388, 134],
    ],
  ];
  for (const [ax = 0, ay = 0, bx = 0, by = 0] of letters.flat()) {
    context.beginPath();
    context.moveTo(ax, ay);
    context.lineTo(bx, by);
    context.stroke();
  }
  // It was still wet.
  for (const [x = 0, y = 0, long = 0] of [
    [126, 196, 34],
    [240, 186, 26],
    [340, 186, 44],
  ]) {
    context.fillRect(x - 4, y, 8, long);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
