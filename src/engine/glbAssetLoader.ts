import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { ZOMBIE_TRIPO_URL } from './zombieForge';
import { PREFERRED_TEXTURE_ANISOTROPY } from './world/worldMaterials';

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

export interface CoreGLBProgress {
  loadedCount: number;
  totalCount: number;
  /** Smooth 0..1 progress combining per-file byte progress and completed file count. */
  fraction: number;
  label: string;
}

let cachedCorePromise: Promise<LoadedGameGLBs> | null = null;
let cachedCoreResolved: LoadedGameGLBs | null = null;
const coreProgressListeners = new Set<(info: CoreGLBProgress) => void>();
let lastCoreProgress: CoreGLBProgress = {
  loadedCount: 0,
  totalCount: 10,
  fraction: 0,
  label: 'CORE RIGS',
};
let sharedLoader: GLTFLoader | null = null;
interface AssetStages {
  street: Promise<void>;
  architecture: Promise<void>;
  districts: Promise<void>;
}
const streams = new WeakMap<LoadedGameGLBs, AssetStages>();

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

function sanitizeLoadedGltfForDevice(gltf: GLTF): GLTF {
  gltf.scene?.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap, std.aoMap]) {
        if (tex && tex.anisotropy > PREFERRED_TEXTURE_ANISOTROPY) {
          tex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
        }
      }
    }
  });
  return gltf;
}

function loadOptionalGlb(
  url: string,
  onByteProgress?: (fraction: number) => void,
): Promise<GLTF | null> {
  const loader = getSharedGLTFLoader();
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => {
        onByteProgress?.(1);
        resolve(sanitizeLoadedGltfForDevice(gltf));
      },
      (evt) => {
        if (onByteProgress && evt.lengthComputable && evt.total > 0) {
          onByteProgress(Math.min(0.98, Math.max(0, evt.loaded / evt.total)));
        }
      },
      () => {
        onByteProgress?.(1);
        resolve(null);
      },
    );
  });
}

async function runBoundedQueue(
  tasks: ReadonlyArray<() => Promise<void>>,
  concurrency = 4,
  interTaskDelayMs = 0,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      await tasks[idx]();
      if (interTaskDelayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, interTaskDelayMs));
      }
    }
  });
  await Promise.all(workers);
}

/**
 * Stage 1 (Fast Core Boot): Loads ONLY the essential hero, core rigs, and first-wave Downtown
 * vehicles/characters so APEX, combat, zombies, and street traffic begin flowing immediately
 * without waiting on 30+ megabytes of secondary skyline/building/traffic variety GLBs!
 */
export function loadCoreGLBAssets(
  onProgress?: (info: CoreGLBProgress) => void,
): Promise<LoadedGameGLBs> {
  if (cachedCoreResolved) {
    onProgress?.({
      loadedCount: 10,
      totalCount: 10,
      fraction: 1,
      label: 'CORE 3D MODELS READY',
    });
    return Promise.resolve(cachedCoreResolved);
  }

  if (onProgress) {
    coreProgressListeners.add(onProgress);
    onProgress(lastCoreProgress);
  }

  if (cachedCorePromise) {
    return cachedCorePromise.finally(() => {
      if (onProgress) coreProgressListeners.delete(onProgress);
    });
  }

  const loader = getSharedGLTFLoader();
  const totalCount = 10;
  const slotFractions = new Float32Array(totalCount);
  const slotDone = new Uint8Array(totalCount);
  let loadedCount = 0;

  const emitProgress = (label: string) => {
    let sum = 0;
    for (let i = 0; i < totalCount; i++) sum += slotFractions[i];
    lastCoreProgress = {
      loadedCount,
      totalCount,
      fraction: Math.min(1, sum / totalCount),
      label,
    };
    for (const listener of coreProgressListeners) {
      listener(lastCoreProgress);
    }
  };

  const trackSlot = (slotIdx: number, label: string) => (frac: number) => {
    if (frac >= 1 && !slotDone[slotIdx]) {
      slotDone[slotIdx] = 1;
      loadedCount++;
    }
    if (frac > slotFractions[slotIdx]) {
      slotFractions[slotIdx] = frac;
      emitProgress(label);
    }
  };

  const loadRequired = (url: string, slotIdx: number, label: string): Promise<GLTF> => {
    const update = trackSlot(slotIdx, label);
    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          update(1);
          resolve(sanitizeLoadedGltfForDevice(gltf));
        },
        (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            update(Math.min(0.98, Math.max(0, evt.loaded / evt.total)));
          }
        },
        reject,
      );
    });
  };

  cachedCorePromise = Promise.all([
    loadRequired('/assets/models/readyplayer.me.glb', 0, 'HUMAN SKELETON RIG'),
    loadRequired('/assets/models/Flamingo.glb', 1, 'COASTAL WILDLIFE'),
    loadRequired('/assets/models/ferrari.glb', 2, 'EXOTIC STREET FLEET'),
    loadOptionalGlb('/assets/models/apex_tripo.glb', trackSlot(3, 'APEX HERO ARMOR')),
    loadOptionalGlb(ZOMBIE_TRIPO_URL, trackSlot(4, 'INFECTED HORDE MESH')),
    loadOptionalGlb('/assets/models/zombie_leaper_tripo.glb', trackSlot(5, 'FERAL LEAPER MESH')),
    loadOptionalGlb('/assets/models/police_officer_tripo.glb', trackSlot(6, 'LEONIDA PD PATROL')),
    loadOptionalGlb('/assets/models/swat_officer_rigged.glb', trackSlot(7, 'SWAT TACTICAL TEAM')),
    loadOptionalGlb('/assets/models/swat_vehicle_tripo.glb', trackSlot(8, 'SWAT BEARCAT APC')),
    loadOptionalGlb('/assets/models/blue_city_bus_tripo.glb', trackSlot(9, 'METRO TRANSIT BUS')),
  ])
    .then(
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
      ]) => {
        const result: LoadedGameGLBs = {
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
        };
        cachedCoreResolved = result;
        return result;
      },
    )
    .finally(() => {
      if (onProgress) coreProgressListeners.delete(onProgress);
    });

  return cachedCorePromise;
}

/** Notify each engine as soon as a stage is ready, including after a remount. */
export function streamExtendedGLBAssets(
  glbs: LoadedGameGLBs,
  callbacks: ProgressiveGLBCallbacks = {},
  deviceTier: 'phone' | 'tablet' | 'desktop' = 'desktop',
): Promise<void> {
  const isPhone = deviceTier === 'phone';
  const isTablet = deviceTier === 'tablet';
  const isMobile = isPhone || isTablet;
  const workerConcurrency = isPhone ? 1 : isTablet ? 2 : 4;
  const delayMs = isPhone ? 75 : isTablet ? 35 : 0;

  let stages = streams.get(glbs);
  if (!stages) {
    const street = (async () => {
      // Wave A: Immediate street characters & vehicles (phone & tablet skip unused heavyweight Michelle/Soldier duplicates)
      const waveATasks: Array<() => Promise<void>> = isPhone
        ? [
            async () => { glbs.swatPoliceVehicleTripo = await loadOptionalGlb('/assets/models/swat_police_vehicle_tripo.glb'); },
            async () => { glbs.rockTourBusTripo = await loadOptionalGlb('/assets/models/rock_tour_bus_tripo.glb'); },
            async () => { glbs.mercedesSuvTripo = await loadOptionalGlb('/assets/models/mercedes_suv_tripo.glb'); },
            async () => { glbs.hyundaiI10Tripo = await loadOptionalGlb('/assets/models/hyundai_i10_tripo.glb'); },
            async () => { glbs.swatAgentTripo = await loadOptionalGlb('/assets/models/swat_agent_tripo.glb'); },
            async () => { glbs.zombieShamblerTripo = await loadOptionalGlb('/assets/models/zombie_shambler_tripo.glb'); },
            async () => { glbs.zombieStalkerTripo = await loadOptionalGlb('/assets/models/zombie_stalker_tripo.glb'); },
            async () => { glbs.zombieBruteTripo = await loadOptionalGlb('/assets/models/zombie_brute_tripo.glb'); },
          ]
        : [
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
            ...(isMobile
              ? []
              : [
                  async () => { glbs.michelleGltf = await loadOptionalGlb('/assets/models/Michelle.glb'); },
                  async () => { glbs.soldierGltf = await loadOptionalGlb('/assets/models/Soldier.glb'); },
                ]),
          ];
      await runBoundedQueue(waveATasks, workerConcurrency, delayMs);
    })();
    // Start a small architecture queue during warm-up so the first city blocks
    // can join the opening shader and texture passes while the fleet streams.
    const architecture = (async () => {

      // Wave B: Modern Glass Skyscrapers + Restaurants (phone loads 3, tablet loads 5 low-VRAM variants, desktop loads all 9)
      const glassIndices = isPhone ? [0, 2, 3] : isTablet ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6, 7, 8];
      const waveBTasks: Array<() => Promise<void>> = [
        ...glassIndices.map((idx) => async () => {
          glbs.glassBuildings[idx] = await loadOptionalGlb(`/assets/models/glass_building_${idx}.glb`);
        }),
        async () => { glbs.pizzaRestaurantTripo = await loadOptionalGlb('/assets/models/pizza_restaurant_tripo.glb'); },
        ...(isPhone
          ? []
          : isTablet
            ? [
                async () => { glbs.lodgeRestaurant2Tripo = await loadOptionalGlb('/assets/models/lodge_restaurant_2_tripo.glb'); },
              ]
            : [
                async () => { glbs.lodgeRestaurant1Tripo = await loadOptionalGlb('/assets/models/lodge_restaurant_1_tripo.glb'); },
                async () => { glbs.lodgeRestaurant2Tripo = await loadOptionalGlb('/assets/models/lodge_restaurant_2_tripo.glb'); },
              ]),
      ];
      await runBoundedQueue(waveBTasks, isMobile ? 1 : 2, delayMs);
    })();
    const districts = Promise.all([street, architecture]).then(async () => {

      // Wave C: Far horizon skyline districts
      const waveCTasks: Array<() => Promise<void>> = [
        async () => { glbs.districtCoast = await loadOptionalGlb('/assets/models/district_coast.glb'); },
        async () => { glbs.districtUrban = await loadOptionalGlb('/assets/models/district_urban.glb'); },
        async () => { glbs.districtNewYork = await loadOptionalGlb('/assets/models/district_new_york.glb'); },
        async () => { glbs.districtMelbourne = await loadOptionalGlb('/assets/models/district_melbourne.glb'); },
        async () => { glbs.districtSkyline = await loadOptionalGlb('/assets/models/district_skyline.glb'); },
        async () => { glbs.districtEnergyPlant = await loadOptionalGlb('/assets/models/district_energy_plant.glb'); },
        ...(isMobile
          ? []
          : [async () => { glbs.npcLineupTripo = await loadOptionalGlb('/assets/models/npc_lineup_tripo.glb'); }]),
      ];
      await runBoundedQueue(waveCTasks, isPhone ? 1 : isTablet ? 2 : 3, delayMs);
    });
    stages = { street, architecture, districts };
    streams.set(glbs, stages);
  }

  return Promise.all([
    stages.street.then(() => callbacks.onStreetFleetReady?.(glbs)),
    stages.architecture.then(() => callbacks.onArchitectureReady?.(glbs)),
    stages.districts.then(() => callbacks.onDistrictsReady?.(glbs)),
  ]).then(() => undefined);
}
