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
  zombieShamblerTripo: GLTF | null;
  zombieStalkerTripo: GLTF | null;
  policeOfficerTripo: GLTF | null;
  swatAgentTripo: GLTF | null;
  swatOfficerRigged: GLTF | null;
  swatOfficerCarbineTripo: GLTF | null;
  scifiSoldierTripo: GLTF | null;
  swatVehicleTripo: GLTF | null;
  swatPoliceVehicleTripo: GLTF | null;
  blueCityBusTripo: GLTF | null;
  rockTourBusTripo: GLTF | null;
  mercedesSuvTripo: GLTF | null;
  blackSuvTripo: GLTF | null;
  tofasKartalTripo: GLTF | null;
  hyundaiI10Tripo: GLTF | null;
  glassBuildings: ReadonlyArray<GLTF | null>;
  pizzaRestaurantTripo: GLTF | null;
  lodgeRestaurant1Tripo: GLTF | null;
  lodgeRestaurant2Tripo: GLTF | null;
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
 * Loads core HD 3D GLB models plus optional Tripo3D exports with bounded concurrency
 * so phones, tablets, and desktops stream smoothly without memory spikes.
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

  const loadOptionalBatch = async (
    urls: readonly string[],
    concurrency = 6,
  ): Promise<Array<GLTF | null>> => {
    const results: Array<GLTF | null> = new Array(urls.length).fill(null);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
      while (cursor < urls.length) {
        const idx = cursor++;
        try {
          results[idx] = await loadOne(urls[idx]);
        } catch {
          results[idx] = null;
        }
      }
    });
    await Promise.all(workers);
    return results;
  };

  const optionalUrls = [
    '/assets/models/apex_tripo.glb',
    ZOMBIE_TRIPO_URL,
    '/assets/models/zombie_rigged_tripo.glb',
    '/assets/models/zombie_leaper_tripo.glb',
    '/assets/models/zombie_brute_tripo.glb',
    '/assets/models/zombie_shambler_tripo.glb',
    '/assets/models/zombie_stalker_tripo.glb',
    '/assets/models/police_officer_tripo.glb',
    '/assets/models/swat_agent_tripo.glb',
    '/assets/models/swat_officer_rigged.glb',
    '/assets/models/swat_officer_carbine_tripo.glb',
    '/assets/models/scifi_soldier_tripo.glb',
    '/assets/models/swat_vehicle_tripo.glb',
    '/assets/models/swat_police_vehicle_tripo.glb',
    '/assets/models/blue_city_bus_tripo.glb',
    '/assets/models/rock_tour_bus_tripo.glb',
    '/assets/models/mercedes_suv_tripo.glb',
    '/assets/models/black_suv_tripo.glb',
    '/assets/models/tofas_kartal_tripo.glb',
    '/assets/models/hyundai_i10_tripo.glb',
    '/assets/models/glass_building_0.glb',
    '/assets/models/glass_building_1.glb',
    '/assets/models/glass_building_2.glb',
    '/assets/models/glass_building_3.glb',
    '/assets/models/glass_building_4.glb',
    '/assets/models/glass_building_5.glb',
    '/assets/models/glass_building_6.glb',
    '/assets/models/glass_building_7.glb',
    '/assets/models/glass_building_8.glb',
    '/assets/models/pizza_restaurant_tripo.glb',
    '/assets/models/lodge_restaurant_1_tripo.glb',
    '/assets/models/lodge_restaurant_2_tripo.glb',
    '/assets/models/npc_lineup_tripo.glb',
    '/assets/models/Michelle.glb',
    '/assets/models/Soldier.glb',
    '/assets/models/district_coast.glb',
    '/assets/models/district_urban.glb',
    '/assets/models/district_new_york.glb',
    '/assets/models/district_melbourne.glb',
    '/assets/models/district_skyline.glb',
    '/assets/models/district_energy_plant.glb',
  ] as const;

  cachedPromise = Promise.all([
    loadOne('/assets/models/readyplayer.me.glb'),
    loadOne('/assets/models/Flamingo.glb'),
    loadOne('/assets/models/ferrari.glb'),
    loadOptionalBatch(optionalUrls, 6),
  ]).then(([readyPlayer, flamingo, ferrari, opt]) => ({
    readyPlayer,
    flamingo,
    ferrari,
    apexTripo: opt[0],
    zombieTripo: opt[1],
    zombieRiggedTripo: opt[2],
    zombieLeaperTripo: opt[3],
    zombieBruteTripo: opt[4],
    zombieShamblerTripo: opt[5],
    zombieStalkerTripo: opt[6],
    policeOfficerTripo: opt[7],
    swatAgentTripo: opt[8],
    swatOfficerRigged: opt[9],
    swatOfficerCarbineTripo: opt[10],
    scifiSoldierTripo: opt[11],
    swatVehicleTripo: opt[12],
    swatPoliceVehicleTripo: opt[13],
    blueCityBusTripo: opt[14],
    rockTourBusTripo: opt[15],
    mercedesSuvTripo: opt[16],
    blackSuvTripo: opt[17],
    tofasKartalTripo: opt[18],
    hyundaiI10Tripo: opt[19],
    glassBuildings: opt.slice(20, 29),
    pizzaRestaurantTripo: opt[29],
    lodgeRestaurant1Tripo: opt[30],
    lodgeRestaurant2Tripo: opt[31],
    npcLineupTripo: opt[32],
    michelleGltf: opt[33],
    soldierGltf: opt[34],
    districtCoast: opt[35],
    districtUrban: opt[36],
    districtNewYork: opt[37],
    districtMelbourne: opt[38],
    districtSkyline: opt[39],
    districtEnergyPlant: opt[40],
  }));

  return cachedPromise;
}
