import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export interface LoadedGameGLBs {
  soldier: GLTF;
  xbot: GLTF;
  michelle: GLTF;
  readyPlayer: GLTF;
  flamingo: GLTF;
  ferrari: GLTF;
}

let cachedPromise: Promise<LoadedGameGLBs> | null = null;

/**
 * Loads all HD 3D GLB models: Ferrari supercar (Draco), ReadyPlayerMe citizen,
 * Michelle citizen, Mixamo animation rigs, and animated South Beach Flamingos.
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
    loadOne('/assets/models/readyplayer.me.glb'),
    loadOne('/assets/models/Flamingo.glb'),
    loadOne('/assets/models/ferrari.glb'),
  ]).then(([soldier, xbot, michelle, readyPlayer, flamingo, ferrari]) => ({
    soldier,
    xbot,
    michelle,
    readyPlayer,
    flamingo,
    ferrari,
  }));

  return cachedPromise;
}
