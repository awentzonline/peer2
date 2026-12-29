import * as THREE from 'three';

const SIGNS = {
  ill: { text: '✚', color: '#8fc93a' },
  drowning: { text: '!', color: '#4db2ff' },
  desperate: { text: '☠', color: '#ff4a38' },
  attacked: { text: '!', color: '#ff7a3c' },
  hungry: { text: '…', color: '#f0b35a' },
  broken: { text: '⚒', color: '#f0b35a' },
  down: { text: '♥', color: '#ff5a6a' },
} as const;
export type Sign = keyof typeof SIGNS;

/** Small signs over whoever needs help. They stay as big as they are, however far away. */
export class Markers {
  readonly object = new THREE.Group();
  readonly #materials = new Map<Sign, THREE.SpriteMaterial>();
  readonly #sprites: THREE.Sprite[] = [];
  #used = 0;

  /** Shows every sign, until the next frame: painting them takes long. */
  rehearse(): void {
    this.begin();
    for (const sign of Object.keys(SIGNS) as Sign[]) this.show(sign, 0, 0, 0);
  }

  begin(): void {
    this.#used = 0;
  }

  show(sign: Sign, x: number, y: number, z: number): void {
    let sprite = this.#sprites[this.#used++];
    if (!sprite) {
      sprite = new THREE.Sprite();
      sprite.renderOrder = 5;
      this.#sprites.push(sprite);
      this.object.add(sprite);
    }
    sprite.visible = true;
    sprite.material = this.#materialFor(sign);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(0.042);
  }

  end(): void {
    for (const sprite of this.#sprites.slice(this.#used)) sprite.visible = false;
  }

  #materialFor(sign: Sign): THREE.SpriteMaterial {
    const known = this.#materials.get(sign);
    if (known) return known;
    const { text, color } = SIGNS[sign];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = '#1d1712e0';
      context.strokeStyle = context.shadowColor = color;
      context.lineWidth = 5;
      context.beginPath();
      context.arc(32, 32, 27, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
      context.fillStyle = color;
      context.font = 'bold 38px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(text, 32, 35);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      ...{ map, depthTest: false, sizeAttenuation: false, fog: false, toneMapped: false },
    });
    this.#materials.set(sign, material);
    return material;
  }
}
