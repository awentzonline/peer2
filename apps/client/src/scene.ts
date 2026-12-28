import { ARENA_HALF_SIZE, type WorldState } from '@peer/shared';
import * as THREE from 'three';

/** Draws the latest world state. Returns a function that supplies new states. */
export function createScene(canvas: HTMLCanvasElement): (world: WorldState) => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#11151c');
  scene.add(new THREE.HemisphereLight('#ffffff', '#445566', 2));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(5, 10, 3);
  scene.add(sun);
  scene.add(new THREE.GridHelper(ARENA_HALF_SIZE * 2 + 1, 21, '#5a6b80', '#2c3644'));

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 18, 18);
  camera.lookAt(0, 0, 0);

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const geometry = new THREE.BoxGeometry();
  const cubes = new Map<string, THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>>();
  let world: WorldState = { tick: 0, players: {} };

  let previousTime = 0;
  renderer.setAnimationLoop((time) => {
    // Ease towards the snapshot, independent of frame rate, to hide the lower tick rate.
    const blend = 1 - Math.exp(-(time - previousTime) / 50);
    previousTime = time;

    for (const [id, cube] of cubes) {
      if (id in world.players) continue;
      scene.remove(cube);
      cube.material.dispose();
      cubes.delete(id);
    }
    for (const [id, player] of Object.entries(world.players)) {
      let cube = cubes.get(id);
      if (!cube) {
        const color = new THREE.Color().setHSL(player.hue / 360, 0.7, 0.55);
        cube = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
        cube.position.set(player.x, 0.5, player.z);
        cubes.set(id, cube);
        scene.add(cube);
      }
      cube.position.x += (player.x - cube.position.x) * blend;
      cube.position.z += (player.z - cube.position.z) * blend;
    }
    renderer.render(scene, camera);
  });

  return (next) => {
    world = next;
  };
}
