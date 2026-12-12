import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from './imageCharacterForge';
import { sharedWorldTimeUniform } from './world/worldMaterials';
import { getLeonidaSunDirection } from './hdriEnvironment';
import {
  HORDE_SPAWN_CONFIGS,
  HordeSpawnConfig,
  RECOMMENDED_FOG_DENSITY,
  RECOMMENDED_FOG_HEX,
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  WORLD_BOUNDS,
  WorldBounds,
  getGroundHeightAt,
} from './world/worldLayout';
import { buildLandmarksAndDistricts } from './world/landmarksAndDistricts';
import { buildParksHillsAndMountains } from './world/parksHillsAndMountains';
import { buildStreetPropsAndAtmosphere } from './world/streetPropsAndVehicles';
import type { TrafficSignalNetwork } from './world/streetPropsAndVehicles';
import type { AerialDroneActor, SkywayTrainActor } from './world/uniqueLandmarksAndInteriors';
import type { DeviceTier } from './world/importedDistricts';
import {
  buildTransitNetwork,
  TransitNetwork,
} from './world/transitNetwork';
import {
  buildAmbientCityTraffic,
  type AmbientTrafficSystem,
} from './world/ambientTraffic';
import {
  buildAmbientCityCrowds,
  type AmbientCrowdSystem,
} from './world/ambientCrowds';

export {
  WORLD_BOUNDS,
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  HORDE_SPAWN_CONFIGS,
  RECOMMENDED_FOG_HEX,
  RECOMMENDED_FOG_DENSITY,
  getGroundHeightAt,
};
export type { WorldBounds, HordeSpawnConfig };

import type { InteriorTheme } from './world/uniqueLandmarksAndInteriors';

export interface InteriorZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  ceilY: number;
  roofY: number;
  cx: number;
  cz: number;
  rotY: number;
  theme: InteriorTheme;
}

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roofY: number;
  /** Optional underside clearance (e.g. gas canopies, upper building stories & overhead pipe bridges you walk under). */
  minY?: number;
  /** Disabled dynamically when a destructible gate/wall/door is blasted open or a parked vehicle is lifted. */
  disabled?: boolean;
  /** Skip camera spring-arm pull-in for see-through iron/chain-link gates and low curbside vehicles. */
  skipCameraCollide?: boolean;
}

export type DestructiblePropKind =
  | 'iron_gate'
  | 'chain_gate'
  | 'stone_wall'
  | 'cinder_wall'
  | 'wood_fence'
  | 'door'
  | 'rollup_door'
  | 'glass_door';

export interface DestructibleProp {
  id: number;
  kind: DestructiblePropKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  colorHex: number;
  broken: boolean;
  collider: BuildingCollider;
  hideInstance: () => void;
}

export interface LiftableWorldAsset {
  id: number;
  name: string;
  category: 'car' | 'truck' | 'bus' | 'boat' | 'aircraft' | 'prop';
  x: number;
  y: number;
  z: number;
  rotY: number;
  halfW: number;
  halfH: number;
  halfL: number;
  sillOffsetY: number;
  colorHex: number;
  claimed: boolean;
  collider?: BuildingCollider;
  materializeMesh: () => {
    group: THREE.Group;
    paintMat: THREE.MeshPhysicalMaterial;
    wheels: THREE.Object3D[];
  };
}

export interface VehicleTurnState {
  active: boolean;
  progress: number;
  arcLen: number;
  startX: number;
  startZ: number;
  ctrlX: number;
  ctrlZ: number;
  endX: number;
  endZ: number;
}

export interface WorldVehicle {
  id: number;
  name: string;
  mesh: THREE.Group;
  driverMesh: THREE.Group;
  hasDriver: boolean;
  wheels: THREE.Object3D[];
  body: CANNON.Body;
  paintMat: THREE.MeshPhysicalMaterial;
  originalColor: number;
  isHeld: boolean;
  isThrown: boolean;
  exploded: boolean;
  respawnTimer: number;
  driveAxis: 'x' | 'z';
  laneCoord: number;
  driveDir: number;
  baseSpeed: number;
  roadCoord?: number;
  laneIndex?: 0 | 1;
  vehicleKind?: string;
  turnGraceTimer?: number;
  turnState?: VehicleTurnState | null;
  brakeHoldTimer?: number;
  policeStrobe?: { left: THREE.Mesh; right: THREE.Mesh };
  chassisGroup?: THREE.Group;
  frontWheelPivots?: THREE.Group[];
  taillightMat?: THREE.MeshBasicMaterial;
  headlightBeam?: THREE.Mesh;
  leftSignalMesh?: THREE.Mesh;
  rightSignalMesh?: THREE.Mesh;
  suspPitch?: number;
  suspRoll?: number;
  steerAngle?: number;
  lastSpeed?: number;
  hp?: number;
  smokeCooldown?: number;
  playerDriven?: boolean;
  sillOffsetY?: number;
  halfHeight?: number;
  hitRadius?: number;
  isPromotedAsset?: boolean;
}

export interface AnimatedFlamingo {
  mesh: THREE.Group;
  mixer: THREE.AnimationMixer;
  angle: number;
  radius: number;
  alt: number;
  speed: number;
}

export interface ViceCityEnvironment {
  waterNormals: THREE.Texture;
  cloudGroup: THREE.Group;
  yachts: THREE.Group[];
  skywayTrains: SkywayTrainActor[];
  cityDrones: AerialDroneActor[];
  trafficSignals: TrafficSignalNetwork;
  transitNetwork: TransitNetwork;
  ambientTraffic: AmbientTrafficSystem;
  ambientCrowds: AmbientCrowdSystem;
  destructibles: DestructibleProp[];
  liftableAssets: LiftableWorldAsset[];
  interiorZones: InteriorZone[];
  roadAvenuesX: number[];
  roadAvenuesZ: number[];
  queryBuildingAt: (x: number, z: number, pad?: number, actorFootY?: number) => BuildingCollider | null;
  querySupportFloorAt: (x: number, z: number, pad?: number, actorFootY?: number) => number | null;
  queryInteriorAt: (x: number, y: number, z: number) => InteriorZone | null;
  queryCameraSafeFraction: (
    ax: number,
    ay: number,
    az: number,
    cx: number,
    cy: number,
    cz: number,
  ) => number;
  getGroundHeightAt: (x: number, z: number, currentY?: number) => number;
  worldBounds: WorldBounds;
}

/**
 * Builds the Expanded GTA6-Style Greater Leonida / Vice Metropolis (~6x playable area):
 * - 5 Islands & Mainland Districts (Downtown Supertalls, Vice Beach Art-Deco Row, Star Island Villas,
 *   Vice Marina, Vice Port Container Terminal, Stockyard, Port Gellhorn Suburbs, Grassrivers Wetlands & Leonida Keys)
 * - Elevated I-95 & I-395 Interstate Highways, Cable-Stayed Bay Causeways & FDOT Green Overhead Guide Signs
 * - 380+ Human-Scale Parked Street Vehicles (1.42m-3.15m SUVs, Vans, Buses, Muscle Cars, Cruisers & Sedans)
 * - Sidewalk Bus Shelters, Lifeguard Towers, Café Umbrellas, Palms & Towering Cumulonimbus Sunset Clouds
 * - Glare-free dielectric asphalt & Turquoise South Florida Shallow Lagoon / Gulf Stream Water
 */
export function buildViceCityWorld(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  deviceTier: DeviceTier = 'desktop',
): ViceCityEnvironment {
  const cellSize = 80;
  const spatialCells = new Map<string, BuildingCollider[]>();
  const destructibles: DestructibleProp[] = [];
  const liftableAssets: LiftableWorldAsset[] = [];
  const interiorZones: InteriorZone[] = [];

  const registerInterior = (z: InteriorZone) => {
    interiorZones.push(z);
  };

  const queryInteriorAt = (x: number, y: number, z: number): InteriorZone | null => {
    for (let i = 0; i < interiorZones.length; i++) {
      const zone = interiorZones[i];
      if (
        y >= zone.floorY - 0.5 &&
        y < zone.ceilY - 0.1 &&
        x > zone.minX &&
        x < zone.maxX &&
        z > zone.minZ &&
        z < zone.maxZ
      ) {
        return zone;
      }
    }
    return null;
  };

  const registerCollider = (b: BuildingCollider) => {
    const minCX = Math.floor((b.minX - 4) / cellSize);
    const maxCX = Math.floor((b.maxX + 4) / cellSize);
    const minCZ = Math.floor((b.minZ - 4) / cellSize);
    const maxCZ = Math.floor((b.maxZ + 4) / cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const key = `${cx}:${cz}`;
        let arr = spatialCells.get(key);
        if (!arr) {
          arr = [];
          spatialCells.set(key, arr);
        }
        arr.push(b);
      }
    }
  };

  const queryBuildingAt = (
    x: number,
    z: number,
    pad = 0.45,
    actorFootY?: number,
  ): BuildingCollider | null => {
    const list = spatialCells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`);
    if (!list) return null;

    let bestWallBlocker: BuildingCollider | null = null;
    let bestRoofSupport: BuildingCollider | null = null;

    for (const b of list) {
      if (b.disabled) continue;
      if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
        if (actorFootY !== undefined) {
          // Walk cleanly underneath elevated canopies, catwalks & industrial pipe racks!
          if (b.minY !== undefined && actorFootY + 1.72 < b.minY) {
            continue;
          }
          if (actorFootY < b.roofY - 1.1) {
            if (!bestWallBlocker || b.roofY > bestWallBlocker.roofY) {
              bestWallBlocker = b;
            }
          } else {
            if (!bestRoofSupport || b.roofY > bestRoofSupport.roofY) {
              bestRoofSupport = b;
            }
          }
        } else {
          if (!bestWallBlocker || b.roofY > bestWallBlocker.roofY) {
            bestWallBlocker = b;
          }
        }
      }
    }
    return bestWallBlocker ?? bestRoofSupport;
  };

  const querySupportFloorAt = (
    x: number,
    z: number,
    pad = 0.42,
    actorFootY = 0,
  ): number | null => {
    const list = spatialCells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`);
    if (!list) return null;
    let bestY: number | null = null;
    for (const b of list) {
      if (b.disabled) continue;
      if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
        if (b.minY !== undefined && actorFootY + 1.72 < b.minY) continue;
        if (actorFootY >= b.roofY - 1.1) {
          if (bestY === null || b.roofY > bestY) {
            bestY = b.roofY;
          }
        }
      }
    }
    return bestY;
  };

  /**
   *Sweeps from the player shoulder anchor `(ax, ay, az)` to desired camera `(cx, cy, cz)`
   * so the 3rd-person camera never clips inside buildings when walking narrow alleys or industrial plants!
   */
  const queryCameraSafeFraction = (
    ax: number,
    ay: number,
    az: number,
    cx: number,
    cy: number,
    cz: number,
  ): number => {
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = ax + (cx - ax) * t;
      const sy = ay + (cy - ay) * t;
      const sz = az + (cz - az) * t;
      const list = spatialCells.get(`${Math.floor(sx / cellSize)}:${Math.floor(sz / cellSize)}`);
      if (!list) continue;
      for (const b of list) {
        if (b.disabled || b.skipCameraCollide) continue;
        const minY = b.minY ?? -1;
        if (
          sy > minY - 0.25 &&
          sy < b.roofY + 0.25 &&
          sx > b.minX - 0.32 &&
          sx < b.maxX + 0.32 &&
          sz > b.minZ - 0.32 &&
          sz < b.maxZ + 0.32
        ) {
          return Math.max(0.22, (i - 1) / steps);
        }
      }
    }
    return 1.0;
  };

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const texLoader = new THREE.TextureLoader();

  // 1. Soft Golden-Hour Solar Corona aligned with `LEONIDA_SUN_ELEVATION_DEG` (toned to 0.34 opacity — natural atmospheric glow)
  const sunDir = getLeonidaSunDirection();
  const flare0 = texLoader.load('/assets/textures/lensflare0.png');
  const sunCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flare0,
      color: 0xffe2be,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sunCorona.position.copy(sunDir).multiplyScalar(15500);
  sunCorona.scale.set(1950, 1950, 1);
  scene.add(sunCorona);

  // 2. Infinite Ground Physics Plane
  const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physicsWorld.addBody(groundBody);

  // 3. Photorealistic South Florida Biscayne Bay & Atlantic Ocean Water
  const waterNormals = texLoader.load('/assets/textures/waternormals.jpg', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(512, 512);
    tex.anisotropy = 16;
  });

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a5d6e,
    normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughness: 0.11,
    metalness: 0.04,
    ior: 1.333,
    reflectivity: 0.88,
    clearcoat: 0.82,
    clearcoatRoughness: 0.10,
    envMapIntensity: 0.92,
  });

  // World-space coastal bathymetry tint + animated shoreline surf foam & shimmering wave crests
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = sharedWorldTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOceanXZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vOceanXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uOceanTime;\nvarying vec2 vOceanXZ;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float bayMask = 1.0 - smoothstep(420.0, 2850.0, length(vOceanXZ - vec2(750.0, 200.0)));
         float keysMask = 1.0 - smoothstep(220.0, 1250.0, length(vOceanXZ - vec2(80.0, 2650.0)));
         float shoal = clamp(max(bayMask, keysMask), 0.0, 1.0);
         vec3 deepGulf = vec3(0.016, 0.17, 0.27);
         vec3 turquoiseLagoon = vec3(0.042, 0.41, 0.46);
         vec3 baseWater = mix(deepGulf, turquoiseLagoon, shoal);
         float waveCrest = sin(vOceanXZ.x * 0.22 + uOceanTime * 1.85 + cos(vOceanXZ.y * 0.14) * 1.5);
         float surfRibbon = smoothstep(0.68, 0.96, waveCrest) * shoal;
         // Breaking shoreline whitewater surge along South Beach (x ~ 470..520) & East Island beaches
         float eastShoreD = (vOceanXZ.x - (492.0 + sin(vOceanXZ.y * 0.012) * 10.0 + sin(uOceanTime * 1.15) * 4.5)) * 0.095;
         float eastShore = exp(-eastShoreD * eastShoreD);
         float foamLace = smoothstep(0.2, 0.85, sin(vOceanXZ.x * 0.7 - uOceanTime * 2.2) * cos(vOceanXZ.y * 0.5 + uOceanTime * 1.4) * 0.5 + 0.5);
         float foam = clamp(eastShore * (0.35 + 0.65 * foamLace) + surfRibbon * 0.16, 0.0, 0.88);
         diffuseColor.rgb = mix(baseWater, vec3(0.84, 0.94, 0.96), foam);
        `,
      );
  };

  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(48000, 48000), oceanMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -0.55;
  scene.add(waterMesh);

  // 4. Build Lush Walkable City Parks, 4,000+ Multi-Species 3D Trees, Rolling Foothills & 1,340m Mountains!
  buildParksHillsAndMountains(scene, texLoader, waterNormals, registerCollider);

  // 5. Build All Landmasses, Bridges, Highways, Supertalls, Art-Deco Hotels, Suburbs, Port & Marina
  const districtOut = buildLandmarksAndDistricts(
    scene,
    physicsWorld,
    texLoader,
    registerCollider,
    destructibles,
    liftableAssets,
    rand,
    registerInterior,
  );

  // 5. Build Human-Scale Street Vehicles, Trucks, Bus Stops, Lifeguard Towers, Palms, Lights & Cumulonimbus Clouds
  const streetAtmosphere = buildStreetPropsAndAtmosphere(
    scene,
    texLoader,
    districtOut,
    registerCollider,
    liftableAssets,
    rand,
  );
  const transitNetwork = buildTransitNetwork(
    scene,
    (x, z) => getGroundHeightAt(x, z, 0),
    deviceTier,
    registerCollider,
  );
  const ambientTraffic = buildAmbientCityTraffic(
    scene,
    deviceTier,
    streetAtmosphere.trafficSignals,
  );
  const ambientCrowds = buildAmbientCityCrowds(scene, deviceTier);
  const integratedGroundHeight = (x: number, z: number, currentY?: number): number => {
    const terrainY = getGroundHeightAt(x, z, currentY);
    const subwayY = transitNetwork.getSubwayHeightAt(x, z, currentY);
    if (subwayY !== null) return subwayY;
    const highwayY = transitNetwork.getHighwayHeightAt(x, z, currentY);
    return highwayY === null ? terrainY : Math.max(terrainY, highwayY);
  };

  // CRITICAL ANTI-GLITCH FIX: Three.js InstancedMesh defaults its frustum-culling sphere to unit geometry
  // at (0,0,0), causing whole city batches to blink out when looking away from origin unless disabled/computed!
  scene.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.frustumCulled = false;
    }
  });

  return {
    waterNormals,
    cloudGroup: streetAtmosphere.cloudGroup,
    yachts: districtOut.yachts,
    skywayTrains: districtOut.skywayTrains,
    cityDrones: districtOut.cityDrones,
    trafficSignals: streetAtmosphere.trafficSignals,
    transitNetwork,
    ambientTraffic,
    ambientCrowds,
    destructibles,
    liftableAssets,
    interiorZones,
    roadAvenuesX: TRAFFIC_AVENUES_X,
    roadAvenuesZ: TRAFFIC_AVENUES_Z,
    queryBuildingAt,
    querySupportFloorAt,
    queryInteriorAt,
    queryCameraSafeFraction,
    getGroundHeightAt: integratedGroundHeight,
    worldBounds: WORLD_BOUNDS,
  };
}

const EXOTIC_CAR_PRESETS = [
  { name: 'Rosso Corsa Metallic Spider', color: 0x9e1420, police: false },
  { name: 'Grigio Silverstone GT', color: 0x454b54, police: false },
  { name: 'Leonida PD Interceptor', color: 0x11151d, police: true },
  { name: 'Champagne Pewter Spider', color: 0x8a8275, police: false },
  { name: 'Nero Daytona Spider', color: 0x121418, police: false },
  { name: 'Bianco Fuji Pearl GT', color: 0xebedf0, police: false },
  { name: 'Midnight Sapphire Spider', color: 0x132747, police: false },
];

let sharedFerrariAOMat: THREE.MeshBasicMaterial | null = null;
const ferrariAOGeo = new THREE.PlaneGeometry(0.655 * 4.2, 1.3 * 4.2);
ferrariAOGeo.rotateX(-Math.PI / 2);

/**
 * Spawns a Draco-decoded 3D Ferrari Spider with official `ferrari_ao.png` contact shadow,
 * metallic clearcoat reflections, and a seated 3D Civilian Driver!
 */
export function spawnFerrariVehicle(
  id: number,
  ferrariGltf: GLTF,
  readyPlayerGltf: GLTF,
  x: number,
  z: number,
  driveAxis: 'x' | 'z',
  laneCoord: number,
  driveDir: number,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  skipDriver = false,
  roadCoord?: number,
  laneIndex: 0 | 1 = 0,
): WorldVehicle {
  if (!sharedFerrariAOMat) {
    const aoTex = new THREE.TextureLoader().load('/assets/textures/ferrari_ao.png');
    sharedFerrariAOMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  const preset = EXOTIC_CAR_PRESETS[id % EXOTIC_CAR_PRESETS.length];
  const mesh = new THREE.Group();

  const aoMesh = new THREE.Mesh(ferrariAOGeo, sharedFerrariAOMat);
  aoMesh.position.y = 0.03;
  mesh.add(aoMesh);

  const carClone = ferrariGltf.scene.clone(true);
  carClone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(carClone);
  const rawLen = Math.max(0.1, box.max.z - box.min.z);
  const scale = 4.65 / rawLen;
  carClone.scale.multiplyScalar(scale);
  carClone.rotation.y = Math.PI;
  carClone.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(carClone);
  carClone.position.y -= postBox.min.y;
  mesh.add(carClone);

  const driverMesh = skipDriver ? new THREE.Group() : buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(0.38, 0.12, -0.12);
  if (!skipDriver) {
    mesh.add(driverMesh);
  }

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: preset.color,
    metalness: 0.32,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.25,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091018,
    metalness: 0.14,
    roughness: 0.035,
    transparent: true,
    opacity: 0.68,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.35,
  });

  const taillightGlow = new THREE.MeshBasicMaterial({ color: 0xff1a38 });
  const headlightGlow = new THREE.MeshBasicMaterial({ color: 0xeef6ff });

  const wheels: THREE.Object3D[] = [];
  carClone.traverse((obj) => {
    if (
      obj.name === 'wheel_fl' ||
      obj.name === 'wheel_fr' ||
      obj.name === 'wheel_rl' ||
      obj.name === 'wheel_rr'
    ) {
      wheels.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const matName = Array.isArray(obj.material)
        ? ''
        : (obj.material?.name || '').toLowerCase();
      if (obj.name === 'body' || matName.includes('body_color') || matName.includes('yellow')) {
        obj.material = paintMat;
      } else if (obj.name === 'glass' || matName.includes('glass_gray')) {
        obj.material = glassMat;
      } else if (obj.name === 'lights_red' || matName.includes('taillight')) {
        obj.material = taillightGlow;
      } else if (obj.name === 'lights' || matName.includes('projector')) {
        obj.material = headlightGlow;
      }
    }
  });

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (preset.police) {
    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(1.08, 0.045, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.45, metalness: 0.5 }),
    );
    bracket.position.set(0, 1.26, -0.1);
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.09, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff1744 }),
    );
    left.position.set(-0.30, 1.32, -0.1);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.09, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x00b0ff }),
    );
    right.position.set(0.30, 1.32, -0.1);
    mesh.add(bracket, left, right);
    policeStrobe = { left, right };
  }

  scene.add(mesh);

  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const baseSpeed = 20 + (id % 5) * 2.2;
  const body = new CANNON.Body({
    mass: 1250,
    shape: new CANNON.Box(new CANNON.Vec3(1.02, 0.58, 2.25)),
    position: new CANNON.Vec3(x, groundY + 0.65, z),
    linearDamping: 0.14,
    angularDamping: 0.35,
    collisionFilterGroup: 2,
    // Traffic cars collide with the world but not each other; the AI spacing controller owns queues.
    collisionFilterMask: 1,
  });
  const initYaw =
    driveAxis === 'z' ? (driveDir > 0 ? 0 : Math.PI) : driveDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  body.quaternion.setFromEuler(0, initYaw, 0);
  if (driveAxis === 'z') body.velocity.set(0, 0, driveDir * baseSpeed);
  else body.velocity.set(driveDir * baseSpeed, 0, 0);
  physicsWorld.addBody(body);

  mesh.position.set(x, groundY, z);
  mesh.rotation.y = initYaw;

  return {
    id,
    name: preset.name,
    mesh,
    driverMesh,
    hasDriver: true,
    wheels,
    body,
    paintMat,
    originalColor: preset.color,
    isHeld: false,
    isThrown: false,
    exploded: false,
    respawnTimer: 0,
    driveAxis,
    roadCoord: roadCoord ?? (driveAxis === 'z' ? Math.round(laneCoord / 80) * 80 : Math.round(laneCoord / 80) * 80),
    laneCoord,
    laneIndex,
    driveDir,
    baseSpeed,
    halfHeight: 0.58,
    vehicleKind: 'ferrari',
    turnGraceTimer: 0,
    policeStrobe,
    taillightMat: taillightGlow,
  };
}

/**
 * Spawns animated 3D Miami Pink Flamingos (`Flamingo.glb`) soaring over South Beach & Biscayne Bay!
 */
export function spawnSouthBeachFlamingos(
  flamingoGltf: GLTF,
  scene: THREE.Scene,
): AnimatedFlamingo[] {
  const flock: AnimatedFlamingo[] = [];
  for (let i = 0; i < 18; i++) {
    const g = new THREE.Group();
    const m = flamingoGltf.scene.clone(true);
    m.scale.setScalar(0.044);
    g.add(m);
    scene.add(g);

    const mixer = new THREE.AnimationMixer(m);
    if (flamingoGltf.animations[0]) {
      const act = mixer.clipAction(flamingoGltf.animations[0]);
      act.timeScale = 0.88 + (i % 4) * 0.1;
      act.startAt(i * 0.18);
      act.play();
    }

    flock.push({
      mesh: g,
      mixer,
      angle: (i / 18) * Math.PI * 2,
      radius: 95 + (i % 4) * 48,
      alt: 36 + (i % 5) * 11,
      speed: 0.17 + (i % 3) * 0.03,
    });
  }
  return flock;
}
