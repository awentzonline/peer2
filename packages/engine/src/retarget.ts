import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Lets a model play clips that were made for another one with the same bones, but of another size.
 * Turns are taken over as they are. What moves (`root`, the bone that carries all others, or an eye
 * that pops out) moves in proportion; everything else stays where the model has its joints.
 */
export function retarget(
  model: GLTF,
  source: GLTF,
  root: string,
): { scene: GLTF['scene']; animations: THREE.AnimationClip[] } {
  const bone = (from: GLTF, name: string) => {
    const found = from.scene.getObjectByName(name);
    if (!found) throw new Error(`No bone "${name}"`);
    return found;
  };
  const scale = bone(model, root).position.length() / bone(source, root).position.length();
  const animations = source.animations.map((clip) => {
    const tracks = clip.tracks.flatMap((track) => {
      const [name = '', property] = track.name.split('.');
      if (property === 'quaternion') return [track];
      if (property !== 'position') return [];
      const rest = bone(source, name).position.toArray();
      const own = bone(model, name).position.toArray();
      const moves = track.values.some((value, i) => Math.abs(value - (rest[i % 3] ?? 0)) > 1e-4);
      if (!moves) return [];
      const fitted = track.clone();
      fitted.values = track.values.map((value, i) => {
        return (own[i % 3] ?? 0) + (value - (rest[i % 3] ?? 0)) * scale;
      });
      return [fitted];
    });
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
  return { scene: model.scene, animations };
}
