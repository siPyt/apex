import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export interface LoadedGameGLBs {
  soldier: GLTF;
  xbot: GLTF;
  michelle: GLTF;
  ferrari: GLTF;
}

let cachedPromise: Promise<LoadedGameGLBs> | null = null;

/**
 * Loads and caches the rigged Mixamo 3D humanoid GLBs and Draco-compressed Ferrari supercar GLB.
 */
export function loadCoreGLBAssets(): Promise<LoadedGameGLBs> {
  if (cachedPromise) return cachedPromise;

  const draco = new DRACOLoader();
  draco.setDecoderPath('/assets/draco/');

  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  const loadOne = (url: string): Promise<GLTF> =>
    new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });

  cachedPromise = Promise.all([
    loadOne('/assets/models/Soldier.glb'),
    loadOne('/assets/models/Xbot.glb'),
    loadOne('/assets/models/Michelle.glb'),
    loadOne('/assets/models/ferrari.glb'),
  ]).then(([soldier, xbot, michelle, ferrari]) => ({
    soldier,
    xbot,
    michelle,
    ferrari,
  }));

  return cachedPromise;
}
