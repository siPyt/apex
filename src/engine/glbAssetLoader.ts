import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { ZOMBIE_TRIPO_URL } from './zombieForge';

export interface LoadedGameGLBs {
  readyPlayer: GLTF;
  flamingo: GLTF;
  ferrari: GLTF;
  /** Optional custom Tripo3D hero `.glb` dropped at `public/assets/models/apex_tripo.glb`. */
  apexTripo: GLTF | null;
  /** Tripo3D zombie (80003.png); zombies fall back to the ReadyPlayerMe rig when it is missing. */
  zombieTripo: GLTF | null;
  zombieRiggedTripo: GLTF | null;
  zombieLeaperTripo: GLTF | null;
  zombieBruteTripo: GLTF | null;
  policeOfficerTripo: GLTF | null;
  swatAgentTripo: GLTF | null;
  scifiSoldierTripo: GLTF | null;
  swatVehicleTripo: GLTF | null;
  npcLineupTripo: GLTF | null;
  michelleGltf: GLTF | null;
  soldierGltf: GLTF | null;
  districtCoast: GLTF | null;
  districtUrban: GLTF | null;
  districtNewYork: GLTF | null;
  districtMelbourne: GLTF | null;
  districtSkyline: GLTF | null;
  districtEnergyPlant: GLTF | null;
}

let cachedPromise: Promise<LoadedGameGLBs> | null = null;

/**
 * Loads core HD 3D GLB models plus optional Tripo3D exports.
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

  const loadOptionalTripoGlb = async (url: string): Promise<GLTF | null> => {
    try {
      return await loadOne(url);
    } catch {
      return null;
    }
  };

  cachedPromise = Promise.all([
    loadOne('/assets/models/readyplayer.me.glb'),
    loadOne('/assets/models/Flamingo.glb'),
    loadOne('/assets/models/ferrari.glb'),
    loadOptionalTripoGlb('/assets/models/apex_tripo.glb'),
    loadOptionalTripoGlb(ZOMBIE_TRIPO_URL),
    loadOptionalTripoGlb('/assets/models/zombie_rigged_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/zombie_leaper_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/zombie_brute_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/police_officer_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/swat_agent_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/scifi_soldier_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/swat_vehicle_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/npc_lineup_tripo.glb'),
    loadOptionalTripoGlb('/assets/models/Michelle.glb'),
    loadOptionalTripoGlb('/assets/models/Soldier.glb'),
    loadOptionalTripoGlb('/assets/models/district_coast.glb'),
    loadOptionalTripoGlb('/assets/models/district_urban.glb'),
    loadOptionalTripoGlb('/assets/models/district_new_york.glb'),
    loadOptionalTripoGlb('/assets/models/district_melbourne.glb'),
    loadOptionalTripoGlb('/assets/models/district_skyline.glb'),
    loadOptionalTripoGlb('/assets/models/district_energy_plant.glb'),
  ]).then(([
    readyPlayer,
    flamingo,
    ferrari,
    apexTripo,
    zombieTripo,
    zombieRiggedTripo,
    zombieLeaperTripo,
    zombieBruteTripo,
    policeOfficerTripo,
    swatAgentTripo,
    scifiSoldierTripo,
    swatVehicleTripo,
    npcLineupTripo,
    michelleGltf,
    soldierGltf,
    districtCoast,
    districtUrban,
    districtNewYork,
    districtMelbourne,
    districtSkyline,
    districtEnergyPlant,
  ]) => ({
    readyPlayer,
    flamingo,
    ferrari,
    apexTripo,
    zombieTripo,
    zombieRiggedTripo,
    zombieLeaperTripo,
    zombieBruteTripo,
    policeOfficerTripo,
    swatAgentTripo,
    scifiSoldierTripo,
    swatVehicleTripo,
    npcLineupTripo,
    michelleGltf,
    soldierGltf,
    districtCoast,
    districtUrban,
    districtNewYork,
    districtMelbourne,
    districtSkyline,
    districtEnergyPlant,
  }));

  return cachedPromise;
}
