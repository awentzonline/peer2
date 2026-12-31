import * as THREE from 'three';

/** Both sides of a leaf get the light of the whole plant, or their backs would be black at night. */
function lightBothSides(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
  );
}

/** For plants from tools/blender/nature.py, whose leaves are thin. */
export function leafy(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = lightBothSides;
  return material;
}

/**
 * For tufts of grass, drawn with instances: they wave in the wind, and take the colour of each instance.
 * `time` is in seconds. With `fade`, they get smaller from the first to the second distance to the camera.
 */
export function waving(
  time: { value: number },
  fade?: readonly [from: number, to: number],
): THREE.MeshLambertMaterial {
  const share = fade
    ? `1.0 - smoothstep( ${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, distance( root, cameraPosition.xz ) )`
    : '1.0';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 root = instanceMatrix[ 3 ].xz;
        float share = ${share};
        transformed *= share;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = instanceMatrix * vec4( transformed, 1.0 );
        // Gusts travel over the land.
        float gust = sin( time * 1.7 + root.x * 0.21 + root.y * 0.13 ) * 0.6 + sin( time * 3.9 + root.x * 0.9 - root.y * 0.7 ) * 0.25 + 0.4;
        mvPosition.xz += vec2( 0.55, 0.3 ) * gust * transformed.y * transformed.y;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    lightBothSides(shader);
  };
  // three.js only compares the source of the function above, which is the same for every fade.
  material.customProgramCacheKey = () => `waving ${share}`;
  return material;
}
