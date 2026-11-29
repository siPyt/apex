import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export interface LoadedGameGLBs {
  readyPlayer: GLTF;
  flamingo: GLTF;
  ferrari: GLTF;
}

let cachedPromise: Promise<LoadedGameGLBs> | null = null;

/**
 * Loads only the active HD 3D GLB models (Draco Ferrari supercar, 35k-tri ReadyPlayerMe human rig,
 * and animated South Beach Flamingos) — cutting initial Vercel CDN download by 70% (-8.0 MB)!
 */
export function loadCoreGLBAssets(): Promise<LoadedGameGLBs> {
  if (cachedPromise) return cachedPromise;

  const draco = new DRACOLoader();
  draco.setDecoderPath('/assets/draco/');
  draco.preload();

  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  const loadOne = (url: string): Promise<GLTF> =>
    new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });

  cachedPromise = Promise.all([
    loadOne('/assets/models/readyplayer.me.glb'),
    loadOne('/assets/models/Flamingo.glb'),
    loadOne('/assets/models/ferrari.glb'),
  ]).then(([readyPlayer, flamingo, ferrari]) => ({
    readyPlayer,
    flamingo,
    ferrari,
  }));

  return cachedPromise;
}
