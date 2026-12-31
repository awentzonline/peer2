import * as THREE from 'three';

/**
 * A material that shines as wet things do: the sun is a small bright spot in it, and at a shallow
 * angle it reflects the sky. For small things, as it takes longer to draw than a matte one.
 * Shaders that build on it can set `dry`, from 0 to 1.
 */
export function getWet(options: THREE.MeshPhongMaterialParameters): THREE.MeshPhongMaterial {
  const material = new THREE.MeshPhongMaterial({ specular: '#8a8a8a', shininess: 60, ...options });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'void main() {\nfloat dry = 0.0;')
      .replace(
        '#include <specularmap_fragment>',
        '#include <specularmap_fragment>\nspecularStrength *= 1.0 - dry;',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float shallow = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        reflectedLight.indirectSpecular +=
          irradiance * RECIPROCAL_PI * (1.0 - dry) * (0.02 + 0.3 * shallow * shallow * shallow) *
          mix(vec3(1.0), diffuseColor.rgb * 2.5, 0.75);`,
      );
  };
  return material;
}

/** Lets a loaded model look wet. */
export function makeWet(scene: THREE.Object3D): void {
  const copies = new Map<THREE.Material, THREE.MeshPhongMaterial>();
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const { material } = child;
    if (!(material instanceof THREE.Material) || material instanceof THREE.MeshPhongMaterial)
      return;
    const { vertexColors, side } = material;
    const copy = copies.get(material) ?? getWet({ vertexColors, side });
    copies.set(material, copy);
    child.material = copy;
  });
}
