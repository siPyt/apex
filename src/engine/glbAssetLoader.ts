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
  glassBuildings: Array<GLTF | null>;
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

export interface ProgressiveGLBCallbacks {
  onStreetFleetReady?: (glbs: LoadedGameGLBs) => void;
  onArchitectureReady?: (glbs: LoadedGameGLBs) => void;
  onDistrictsReady?: (glbs: LoadedGameGLBs) => void;
}

let cachedCorePromise: Promise<LoadedGameGLBs> | null = null;
let sharedLoader: GLTFLoader | null = null;
let extendedStreamPromise: Promise<void> | null = null;

function getSharedGLTFLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader;
  const draco = new DRACOLoader();
  draco.setDecoderPath('/assets/draco/');
  draco.preload();
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  sharedLoader = loader;
  return loader;
}

function loadOptionalGlb(url: string): Promise<GLTF | null> {
  const loader = getSharedGLTFLoader();
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      () => resolve(null),
    );
  });
}

async function runBoundedQueue(tasks: ReadonlyArray<() => Promise<void>>, concurrency = 4): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      await tasks[idx]();
    }
  });
  await Promise.all(workers);
}

/**
 * Stage 1 (Fast Core Boot): Loads ONLY the essential hero, core rigs, and first-wave Downtown
 * vehicles/characters so APEX, combat, zombies, and street traffic begin flowing immediately
 * without waiting on 30+ megabytes of secondary skyline/building/traffic variety GLBs!
 */
export function loadCoreGLBAssets(): Promise<LoadedGameGLBs> {
  if (cachedCorePromise) return cachedCorePromise;

  const loader = getSharedGLTFLoader();
  const loadRequired = (url: string): Promise<GLTF> =>
    new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });

  cachedCorePromise = Promise.all([
    loadRequired('/assets/models/readyplayer.me.glb'),
    loadRequired('/assets/models/Flamingo.glb'),
    loadRequired('/assets/models/ferrari.glb'),
    loadOptionalGlb('/assets/models/apex_tripo.glb'),
    loadOptionalGlb(ZOMBIE_TRIPO_URL),
    loadOptionalGlb('/assets/models/zombie_leaper_tripo.glb'),
    loadOptionalGlb('/assets/models/police_officer_tripo.glb'),
    loadOptionalGlb('/assets/models/swat_officer_rigged.glb'),
    loadOptionalGlb('/assets/models/swat_vehicle_tripo.glb'),
    loadOptionalGlb('/assets/models/blue_city_bus_tripo.glb'),
  ]).then(
    ([
      readyPlayer,
      flamingo,
      ferrari,
      apexTripo,
      zombieTripo,
      zombieLeaperTripo,
      policeOfficerTripo,
      swatOfficerRigged,
      swatVehicleTripo,
      blueCityBusTripo,
    ]) => ({
      readyPlayer,
      flamingo,
      ferrari,
      apexTripo,
      zombieTripo,
      zombieRiggedTripo: null,
      zombieLeaperTripo,
      zombieBruteTripo: null,
      zombieShamblerTripo: null,
      zombieStalkerTripo: null,
      policeOfficerTripo,
      swatAgentTripo: null,
      swatOfficerRigged,
      swatOfficerCarbineTripo: null,
      scifiSoldierTripo: null,
      swatVehicleTripo,
      swatPoliceVehicleTripo: null,
      blueCityBusTripo,
      rockTourBusTripo: null,
      mercedesSuvTripo: null,
      blackSuvTripo: null,
      tofasKartalTripo: null,
      hyundaiI10Tripo: null,
      glassBuildings: new Array<GLTF | null>(9).fill(null),
      pizzaRestaurantTripo: null,
      lodgeRestaurant1Tripo: null,
      lodgeRestaurant2Tripo: null,
      npcLineupTripo: null,
      michelleGltf: null,
      soldierGltf: null,
      districtCoast: null,
      districtUrban: null,
      districtNewYork: null,
      districtMelbourne: null,
      districtSkyline: null,
      districtEnergyPlant: null,
    }),
  );

  return cachedCorePromise;
}

/**
 * Stage 2 (Background World Streaming): Streams all secondary SWAT/zombie/civilian rigs,
 * 6 extra street vehicle models, 12 architectural buildings & restaurants, and 6 horizon
 * skyline districts smoothly in the background while gameplay is already running at 60 FPS!
 */
export function streamExtendedGLBAssets(
  glbs: LoadedGameGLBs,
  callbacks: ProgressiveGLBCallbacks = {},
): Promise<void> {
  if (!extendedStreamPromise) {
    extendedStreamPromise = (async () => {
      // Wave A: Immediate street characters & vehicles (enriches ongoing traffic & horde spawns within ~1s)
      const waveATasks: Array<() => Promise<void>> = [
        async () => { glbs.swatPoliceVehicleTripo = await loadOptionalGlb('/assets/models/swat_police_vehicle_tripo.glb'); },
        async () => { glbs.rockTourBusTripo = await loadOptionalGlb('/assets/models/rock_tour_bus_tripo.glb'); },
        async () => { glbs.mercedesSuvTripo = await loadOptionalGlb('/assets/models/mercedes_suv_tripo.glb'); },
        async () => { glbs.blackSuvTripo = await loadOptionalGlb('/assets/models/black_suv_tripo.glb'); },
        async () => { glbs.tofasKartalTripo = await loadOptionalGlb('/assets/models/tofas_kartal_tripo.glb'); },
        async () => { glbs.hyundaiI10Tripo = await loadOptionalGlb('/assets/models/hyundai_i10_tripo.glb'); },
        async () => { glbs.swatOfficerCarbineTripo = await loadOptionalGlb('/assets/models/swat_officer_carbine_tripo.glb'); },
        async () => { glbs.swatAgentTripo = await loadOptionalGlb('/assets/models/swat_agent_tripo.glb'); },
        async () => { glbs.scifiSoldierTripo = await loadOptionalGlb('/assets/models/scifi_soldier_tripo.glb'); },
        async () => { glbs.zombieShamblerTripo = await loadOptionalGlb('/assets/models/zombie_shambler_tripo.glb'); },
        async () => { glbs.zombieStalkerTripo = await loadOptionalGlb('/assets/models/zombie_stalker_tripo.glb'); },
        async () => { glbs.zombieRiggedTripo = await loadOptionalGlb('/assets/models/zombie_rigged_tripo.glb'); },
        async () => { glbs.zombieBruteTripo = await loadOptionalGlb('/assets/models/zombie_brute_tripo.glb'); },
        async () => { glbs.michelleGltf = await loadOptionalGlb('/assets/models/Michelle.glb'); },
        async () => { glbs.soldierGltf = await loadOptionalGlb('/assets/models/Soldier.glb'); },
      ];
      await runBoundedQueue(waveATasks, 4);

      // Wave B: 9 Modern Glass Skyscrapers + 3 Realistic Restaurants
      const waveBTasks: Array<() => Promise<void>> = [
        ...Array.from({ length: 9 }, (_, idx) => async () => {
          glbs.glassBuildings[idx] = await loadOptionalGlb(`/assets/models/glass_building_${idx}.glb`);
        }),
        async () => { glbs.pizzaRestaurantTripo = await loadOptionalGlb('/assets/models/pizza_restaurant_tripo.glb'); },
        async () => { glbs.lodgeRestaurant1Tripo = await loadOptionalGlb('/assets/models/lodge_restaurant_1_tripo.glb'); },
        async () => { glbs.lodgeRestaurant2Tripo = await loadOptionalGlb('/assets/models/lodge_restaurant_2_tripo.glb'); },
      ];
      await runBoundedQueue(waveBTasks, 4);

      // Wave C: Far horizon skyline districts
      const waveCTasks: Array<() => Promise<void>> = [
        async () => { glbs.districtCoast = await loadOptionalGlb('/assets/models/district_coast.glb'); },
        async () => { glbs.districtUrban = await loadOptionalGlb('/assets/models/district_urban.glb'); },
        async () => { glbs.districtNewYork = await loadOptionalGlb('/assets/models/district_new_york.glb'); },
        async () => { glbs.districtMelbourne = await loadOptionalGlb('/assets/models/district_melbourne.glb'); },
        async () => { glbs.districtSkyline = await loadOptionalGlb('/assets/models/district_skyline.glb'); },
        async () => { glbs.districtEnergyPlant = await loadOptionalGlb('/assets/models/district_energy_plant.glb'); },
        async () => { glbs.npcLineupTripo = await loadOptionalGlb('/assets/models/npc_lineup_tripo.glb'); },
      ];
      await runBoundedQueue(waveCTasks, 3);
    })();
  }

  return extendedStreamPromise.then(() => {
    callbacks.onStreetFleetReady?.(glbs);
    callbacks.onArchitectureReady?.(glbs);
    callbacks.onDistrictsReady?.(glbs);
  });
}
