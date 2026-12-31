import * as THREE from 'three';

/** There are this many shapes in each direction: first splats, then as many puddles. */
export const TILES = 4;
/** Pixels of each. Few are enough, as the edge is drawn sharp between them. */
const SIZE = 96;

interface Blob {
  x: number;
  y: number;
  radius: number;
}

let texture: THREE.DataTexture | undefined;

/** How deep the liquid is, in many shapes. Its edge is where that is a half. Made only once. */
export function splats(): THREE.DataTexture {
  if (texture) return texture;
  const wide = TILES * SIZE;
  const depths = new Uint8Array(wide * wide);
  // Always the same shapes.
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let tile = 0; tile < TILES * TILES; tile++) {
    const blobs = tile < (TILES * TILES) / 2 ? splat(random) : puddle(random);
    const [left, top] = [(tile % TILES) * SIZE, Math.floor(tile / TILES) * SIZE];
    for (let row = 0; row < SIZE; row++) {
      for (let column = 0; column < SIZE; column++) {
        const [x, y] = [((column + 0.5) / SIZE) * 2 - 1, ((row + 0.5) / SIZE) * 2 - 1];
        depths[(top + row) * wide + left + column] = 255 * depthAt(blobs, x, y);
      }
    }
  }
  texture = new THREE.DataTexture(depths, wide, wide, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  // Rows of single bytes.
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Blobs that are close to each other flow together. */
function depthAt(blobs: readonly Blob[], x: number, y: number): number {
  let sum = 0;
  for (const blob of blobs) {
    const near = blob.radius ** 2 / ((x - blob.x) ** 2 + (y - blob.y) ** 2 + 1e-6);
    sum += near * near;
  }
  // Nothing at the edge, or it would show in the shapes next to it.
  const edge = Math.min(1, Math.max(0, (0.97 - Math.hypot(x, y)) / 0.08));
  return (sum / (1 + sum)) * edge;
}

const at = (angle: number, away: number, radius: number): Blob => ({
  ...{ x: Math.cos(angle) * away, y: Math.sin(angle) * away },
  radius,
});

/** Something fell here: fingers all around, that end in drops, and drops that got further. */
function splat(random: () => number): Blob[] {
  const blobs = [at(0, 0, 0.32)];
  for (let i = 0; i < 6; i++)
    blobs.push(at(random() * 7, 0.24 + random() * 0.16, 0.1 + random() * 0.12));
  const fingers = 5 + Math.floor(random() * 6);
  for (let i = 0; i < fingers; i++) {
    const angle = ((i + random() * 1.3) / fingers) * 2 * Math.PI;
    const reach = 0.42 + random() ** 2.4 * 0.44;
    for (let away = 0.36; away < reach; away += 0.045) {
      blobs.push(at(angle, away, 0.06 - 0.044 * ((away - 0.36) / (reach - 0.3))));
    }
    blobs.push(at(angle, reach, 0.026 + random() * 0.032));
    if (random() < 0.55) {
      const further = Math.min(0.88, reach + 0.08 + random() * 0.2);
      blobs.push(at(angle + (random() - 0.5) * 0.12, further, 0.012 + random() * 0.026));
    }
  }
  return blobs;
}

/** Something ran together here. */
function puddle(random: () => number): Blob[] {
  const blobs = [at(0, 0, 0.42)];
  const lobes = 6 + Math.floor(random() * 4);
  for (let i = 0; i < lobes; i++) {
    const angle = ((i + random() * 0.7) / lobes) * 2 * Math.PI;
    blobs.push(at(angle, 0.3 + random() * 0.2, 0.13 + random() * 0.13));
  }
  for (let i = 0; i < 6; i++) {
    blobs.push(at(random() * 7, 0.7 + random() * 0.18, 0.014 + random() * 0.03));
  }
  return blobs;
}
