import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/** What each kind of asset becomes once it is loaded. */
export interface AssetTypes {
  /** .glb or .gltf: meshes, materials, skeletons and animations. */
  model: GLTF;
  /** .jpg, .png, .webp: colours, for materials and backgrounds. */
  texture: THREE.Texture;
  /** .jpg, .png, .webp with numbers instead of colours: normal, roughness and other maps. */
  dataTexture: THREE.Texture;
  /** .hdr: a panorama for `scene.environment` or `scene.background`. */
  environment: THREE.DataTexture;
  /** .wav, .mp3, .m4a, .ogg. */
  sound: AudioBuffer;
  /** .json: levels, tables, translations. */
  json: unknown;
}

export type AssetKind = keyof AssetTypes;
export interface Asset<K extends AssetKind = AssetKind> {
  kind: K;
  url: string;
}

const describe =
  <K extends AssetKind>(kind: K) =>
  (url: string): Asset<K> => ({ kind, url });

/** Describes one file: `asset.model('/media/hero.glb')`. */
export const asset = {
  model: describe('model'),
  texture: describe('texture'),
  dataTexture: describe('dataTexture'),
  environment: describe('environment'),
  sound: describe('sound'),
  json: describe('json'),
};

export type Manifest = Record<string, Asset>;
export type Loaded<M extends Manifest> = { [K in keyof M]: AssetTypes[M[K]['kind']] };

export interface Progress {
  /** From 0 to 1; never goes back. */
  fraction: number;
  loaded: number;
  total: number;
}

/** Tells which files could not be loaded, after trying each of them several times. */
export class AssetError extends Error {
  override name = 'AssetError';
  readonly failures: { url: string; error: Error }[];

  constructor(failures: { url: string; error: Error }[]) {
    super(`Could not load ${failures.map(({ url }) => url).join(', ')}`);
    this.failures = failures;
  }
}

export interface LoadOptions {
  onProgress?: (progress: Progress) => void;
  /** How often to try each file. */
  attempts?: number;
  /** Wait before the second attempt; doubles for each one after that. */
  retryMs?: number;
}

/**
 * Downloads and prepares everything in a manifest, in parallel. The result has the same names,
 * with the right type for each: `(await loadAssets({ hero: asset.model(url) })).hero.scene`.
 */
export async function loadAssets<M extends Manifest>(
  manifest: M,
  { onProgress, attempts = 3, retryMs = 500 }: LoadOptions = {},
): Promise<Loaded<M>> {
  const entries = Object.entries(manifest);
  const fractions = new Map<string, number>(entries.map(([name]) => [name, 0]));
  let highest = 0;
  const report = (name: string, fraction: number) => {
    fractions.set(name, fraction);
    const all = [...fractions.values()];
    // A retry starts its file again, but the bar should not jump back for that.
    highest = Math.max(highest, all.reduce((sum, value) => sum + value, 0) / all.length);
    const loaded = all.filter((value) => value === 1).length;
    onProgress?.({ fraction: highest, loaded, total: all.length });
  };

  const failures: { url: string; error: Error }[] = [];
  const results = await Promise.all(
    entries.map(async ([name, { kind, url }]) => {
      for (let attempt = 1; ; attempt++) {
        try {
          // Preparing takes time as well, so a finished download is not quite 100%.
          const data = await download(url, (fraction) => report(name, fraction * 0.95));
          const result = await prepare[kind](data, url);
          report(name, 1);
          return [name, result] as const;
        } catch (cause) {
          const error = cause instanceof Error ? cause : new Error(String(cause));
          if (attempt >= attempts || error instanceof MissingError) {
            failures.push({ url, error });
            return [name, undefined] as const;
          }
          await new Promise((resolve) => setTimeout(resolve, retryMs * 2 ** (attempt - 1)));
        }
      }
    }),
  );
  if (failures.length > 0) throw new AssetError(failures);
  return Object.fromEntries(results) as Loaded<M>;
}

/** Trying again will not make the file appear. */
class MissingError extends Error {}

async function download(url: string, onFraction: (fraction: number) => void): Promise<Blob> {
  const response = await fetch(url);
  const type = response.headers.get('content-type') ?? '';
  // Many servers answer with the start page instead of an error when a file does not exist.
  if (response.status === 404 || type.startsWith('text/html')) throw new MissingError('Not found');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.body) return response.blob();

  // With compression, the length is that of the compressed data, which is of no use here.
  const encoded = response.headers.has('content-encoding');
  const length = encoded ? 0 : Number(response.headers.get('content-length'));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (length > 0) onFraction(Math.min(1, received / length));
  }
  return new Blob(chunks, { type });
}

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

async function toTexture(data: Blob, colorSpace: THREE.ColorSpace): Promise<THREE.Texture> {
  const image = await createImageBitmap(data, { imageOrientation: 'flipY' });
  const texture = new THREE.Texture(image);
  texture.flipY = false; // done above; bitmaps ignore this setting
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

const prepare: { [K in AssetKind]: (data: Blob, url: string) => Promise<AssetTypes[K]> } = {
  async model(data, url) {
    // Files that a .gltf refers to are looked up next to it.
    const folder = url.slice(0, url.lastIndexOf('/') + 1);
    const gltf = await gltfLoader.parseAsync(await data.arrayBuffer(), folder);
    for (const [i, clip] of gltf.animations.entries()) clip.name ||= `clip${i}`;
    return gltf;
  },
  texture: (data) => toTexture(data, THREE.SRGBColorSpace),
  dataTexture: (data) => toTexture(data, THREE.NoColorSpace),
  async environment(data) {
    const { width, height, data: pixels, type } = new HDRLoader().parse(await data.arrayBuffer());
    const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, type);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.flipY = true;
    texture.needsUpdate = true;
    return texture;
  },
  // An offline context can decode before the player has interacted with the page.
  async sound(data) {
    return new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await data.arrayBuffer());
  },
  async json(data) {
    return JSON.parse(await data.text());
  },
};

/**
 * Replaces the physically based materials of a model by simple matte ones, which take the GPU far
 * less time per light. The difference only shows on things that are shiny or have detailed maps.
 */
export function makeMatte(model: GLTF): void {
  const copies = new Map<THREE.Material, THREE.Material>();
  const toMatte = (material: THREE.Material) => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return material;
    const { name, color, map, emissive, emissiveMap, emissiveIntensity } = material;
    const { vertexColors, side, transparent, opacity, alphaTest } = material;
    const copy =
      copies.get(material) ??
      new THREE.MeshLambertMaterial({
        ...{ name, color, map, emissive, emissiveMap, emissiveIntensity },
        ...{ vertexColors, side, transparent, opacity, alphaTest },
      });
    copies.set(material, copy);
    return copy;
  };
  model.scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const { material } = child;
    child.material = Array.isArray(material) ? material.map(toMatte) : toMatte(material);
  });
}

/** Finds a part of a model by its name, and fails loudly if it does not exist. */
export function getPart(model: GLTF, name: string): THREE.Object3D {
  const part = model.scene.getObjectByName(name);
  if (part) return part;
  const names = model.scene.children.map((child) => child.name).join(', ');
  throw new Error(`The model has no part "${name}", only: ${names}`);
}
