import type { Entities } from '@peer/net';
import { ARENA_HALF_SIZE, type PlayerState } from '@peer/shared';
import * as THREE from 'three';

/** Draws what `getWorld` returns, every frame. */
export function startScene(canvas: HTMLCanvasElement, getWorld: () => Entities<PlayerState>): void {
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

  const body = new THREE.BoxGeometry();
  const nose = new THREE.BoxGeometry(0.3, 0.3, 0.4);
  const cubes = new Map<number, THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>>();

  const addCube = (id: number, hue: number) => {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setHSL(hue / 360, 0.7, 0.55),
    });
    const cube = new THREE.Mesh(body, material);
    const front = new THREE.Mesh(nose, material);
    front.position.z = 0.7;
    cube.add(front);
    cubes.set(id, cube);
    scene.add(cube);
    return cube;
  };

  // No smoothing here: the network layer already returns what should be on screen now.
  renderer.setAnimationLoop(() => {
    const world = getWorld();
    for (const [id, cube] of cubes) {
      if (world.has(id)) continue;
      scene.remove(cube);
      cube.material.dispose();
      cubes.delete(id);
    }
    for (const [id, player] of world) {
      const cube = cubes.get(id) ?? addCube(id, player.hue);
      cube.position.set(player.x, 0.5, player.z);
      cube.rotation.y = player.facing;
    }
    renderer.render(scene, camera);
  });
}
