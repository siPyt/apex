import { DistrictDamage } from './world/districtDamage';
import { CitySunMap } from './world/citySunMap';
import * as THREE from 'three';
import { VisibleChildrenGroup } from './world/cityInstanceVisibility';
import * as CANNON from 'cannon-es';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from './imageCharacterForge';
import { getSharedVehicleGeometries } from './world/vehicleModels';
import { distantArmoredVehicle } from './world/tripoVehicles';
import {
  isMobileTouchGpu,
  PREFERRED_TEXTURE_ANISOTROPY,
  sharedSunDirectionUniform,
  sharedWorldTimeUniform,
} from './world/worldMaterials';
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
import { BuildingDirectory, InteriorIndex, type BuildingAccess } from './world/buildingAccess';

export interface InteriorZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  ceilY: number;
  roofY: number;
  roofX?: number;
  roofZ?: number;
  cx: number;
  cz: number;
  rotY: number;
  theme: InteriorTheme;
  doorOffset?: number;
}

export interface BuildingCollider {
  access?: BuildingAccess;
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
  trafficLod?: { full: THREE.Object3D; distant: THREE.Group };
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
  shoveTimer?: number;
}

export const WALL_STEP_UP_CLEARANCE = 0.52;

export interface WallStepResolution {
  x: number;
  z: number;
  hitWall: boolean;
  normalX: number;
  normalZ: number;
  roofSupportY: number | null;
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
  damage?: DistrictDamage;
  waterNormals: THREE.Texture;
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
  interiors: InteriorIndex;
  buildings: BuildingDirectory;
  streetSun: CitySunMap;
  roadAvenuesX: number[];
  roadAvenuesZ: number[];
  queryBuildingAt: (x: number, z: number, pad?: number, actorFootY?: number) => BuildingCollider | null;
  querySupportFloorAt: (x: number, z: number, pad?: number, actorFootY?: number) => number | null;
  resolveCharacterWallStep: (
    startX: number,
    startZ: number,
    targetX: number,
    targetZ: number,
    radius?: number,
    actorFootY?: number,
  ) => WallStepResolution;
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
  registerCollider: (b: BuildingCollider) => void;
  worldBounds: WorldBounds;
}

/**
 * Builds the Expanded GTA6-Style Greater Leonida / Vice Metropolis (~6x playable area):
 * - 5 Islands & Mainland Districts (Downtown Supertalls, Vice Beach Art-Deco Row, Star Island Villas,
 *   Vice Marina, Vice Port Container Terminal, Stockyard, Port Gellhorn Suburbs, Grassrivers Wetlands & Leonida Keys)
 * - Elevated I-95 & I-395 Interstate Highways, Cable-Stayed Bay Causeways & FDOT Green Overhead Guide Signs
 * - 380+ Human-Scale Parked Street Vehicles (1.42m-3.15m SUVs, Vans, Buses, Muscle Cars, Cruisers & Sedans)
 * - Sidewalk Bus Shelters, Lifeguard Towers, CafÃ© Umbrellas, Palms & Towering Cumulonimbus Sunset Clouds
 * - Glare-free dielectric asphalt & Turquoise South Florida Shallow Lagoon / Gulf Stream Water
 */
export function createSpatialColliderSolver(cellSize = 80) {
  const spatialCells = new Map<string, BuildingCollider[]>();
  const buildings = new BuildingDirectory();

  const registerCollider = (b: BuildingCollider) => {
    if (b.access) buildings.add(b, b.access);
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
          if (actorFootY < b.roofY - WALL_STEP_UP_CLEARANCE) {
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
        if (actorFootY >= b.roofY - WALL_STEP_UP_CLEARANCE) {
          if (bestY === null || b.roofY > bestY) {
            bestY = b.roofY;
          }
        }
      }
    }
    return bestY;
  };

  const resolveCharacterWallStep = (
    startX: number,
    startZ: number,
    targetX: number,
    targetZ: number,
    radius = 0.42,
    actorFootY = 0,
  ): WallStepResolution => {
    const totalDx = targetX - startX;
    const totalDz = targetZ - startZ;
    const totalDist = Math.hypot(totalDx, totalDz);
    const maxStep = Math.max(0.20, radius * 0.60);
    const steps = Math.min(48, Math.max(1, Math.ceil(totalDist / maxStep)));
    const stepDx = totalDx / steps;
    const stepDz = totalDz / steps;

    let curX = startX;
    let curZ = startZ;
    let effectiveFootY = actorFootY;
    let hitWall = false;
    let accumNx = 0;
    let accumNz = 0;
    let roofSupportY: number | null = null;

    for (let s = 0; s < steps; s++) {
      curX += stepDx;
      curZ += stepDz;

      // Promote intermediate stair/terrace support first so 0.32m marble stair treads climb smoothly
      const stepSupport = querySupportFloorAt(curX, curZ, radius, effectiveFootY);
      if (stepSupport !== null) {
        effectiveFootY = Math.max(effectiveFootY, stepSupport);
        roofSupportY = roofSupportY === null ? stepSupport : Math.max(roofSupportY, stepSupport);
      }

      for (let pass = 0; pass < 2; pass++) {
        const list = spatialCells.get(`${Math.floor(curX / cellSize)}:${Math.floor(curZ / cellSize)}`);
        if (!list) break;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b.disabled) continue;
          if (
            curX <= b.minX - radius ||
            curX >= b.maxX + radius ||
            curZ <= b.minZ - radius ||
            curZ >= b.maxZ + radius
          ) {
            continue;
          }
          if (b.minY !== undefined && effectiveFootY + 1.72 < b.minY) continue;
          if (effectiveFootY >= b.roofY - WALL_STEP_UP_CLEARANCE) {
            roofSupportY = roofSupportY === null ? b.roofY : Math.max(roofSupportY, b.roofY);
            continue;
          }

          const clampedX = Math.max(b.minX, Math.min(b.maxX, curX));
          const clampedZ = Math.max(b.minZ, Math.min(b.maxZ, curZ));
          const ox = curX - clampedX;
          const oz = curZ - clampedZ;
          const distSq = ox * ox + oz * oz;

          if (distSq >= radius * radius) continue;

          hitWall = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const nx = ox / dist;
            const nz = oz / dist;
            const pen = radius - dist + 1e-4;
            curX += nx * pen;
            curZ += nz * pen;
            accumNx += nx;
            accumNz += nz;
          } else {
            const penMinX = curX - (b.minX - radius);
            const penMaxX = b.maxX + radius - curX;
            const penMinZ = curZ - (b.minZ - radius);
            const penMaxZ = b.maxZ + radius - curZ;
            const minPen = Math.min(penMinX, penMaxX, penMinZ, penMaxZ);
            if (minPen === penMinX) {
              curX = b.minX - radius - 1e-4;
              accumNx -= 1;
            } else if (minPen === penMaxX) {
              curX = b.maxX + radius + 1e-4;
              accumNx += 1;
            } else if (minPen === penMinZ) {
              curZ = b.minZ - radius - 1e-4;
              accumNz -= 1;
            } else {
              curZ = b.maxZ + radius + 1e-4;
              accumNz += 1;
            }
          }
        }
      }
    }

    const nMag = Math.hypot(accumNx, accumNz);
    return {
      x: curX,
      z: curZ,
      hitWall,
      normalX: nMag > 1e-5 ? accumNx / nMag : 0,
      normalZ: nMag > 1e-5 ? accumNz / nMag : 0,
      roofSupportY,
    };
  };

  const queryCameraSafeFraction = (
    ax: number,
    ay: number,
    az: number,
    cx: number,
    cy: number,
    cz: number,
  ): number => {
    // Intersect the whole camera arm with expanded wall boxes. A fixed number
    // of point probes snapped the camera in large steps and missed thin walls.
    const dx = cx - ax, dy = cy - ay, dz = cz - az;
    let nearest = 1;
    const maxX = Math.floor(Math.max(ax, cx) / cellSize);
    const maxZ = Math.floor(Math.max(az, cz) / cellSize);
    for (let ix = Math.floor(Math.min(ax, cx) / cellSize); ix <= maxX; ix++) {
      for (let iz = Math.floor(Math.min(az, cz) / cellSize); iz <= maxZ; iz++) {
        const list = spatialCells.get(`${ix}:${iz}`);
        if (!list) continue;
        for (const b of list) {
          if (b.disabled || b.skipCameraCollide) continue;
          const loY = (b.minY ?? -1) - 0.25;
          const hiY = b.roofY + 0.25;
          if (Math.max(ay, cy) < loY || Math.min(ay, cy) > hiY ||
              Math.max(ax, cx) < b.minX - 0.32 || Math.min(ax, cx) > b.maxX + 0.32 ||
              Math.max(az, cz) < b.minZ - 0.32 || Math.min(az, cz) > b.maxZ + 0.32) continue;
          const enter = Math.max(
            dx ? ((dx > 0 ? b.minX - 0.32 : b.maxX + 0.32) - ax) / dx : -Infinity,
            dy ? ((dy > 0 ? loY : hiY) - ay) / dy : -Infinity,
            dz ? ((dz > 0 ? b.minZ - 0.32 : b.maxZ + 0.32) - az) / dz : -Infinity,
          );
          const exit = Math.min(
            dx ? ((dx > 0 ? b.maxX + 0.32 : b.minX - 0.32) - ax) / dx : Infinity,
            dy ? ((dy > 0 ? hiY : loY) - ay) / dy : Infinity,
            dz ? ((dz > 0 ? b.maxZ + 0.32 : b.minZ - 0.32) - az) / dz : Infinity,
          );
          if (enter <= exit && exit >= 0) nearest = Math.min(nearest, enter);
        }
      }
    }
    return Math.max(0.22, nearest);
  };

  return {
    queryCameraSafeFraction,
    buildings,
    spatialCells,
    registerCollider,
    queryBuildingAt,
    querySupportFloorAt,
    resolveCharacterWallStep,
  };
}

export function buildViceCityWorld(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  deviceTier: DeviceTier = 'desktop',
): ViceCityEnvironment {
  const stages = buildViceCityWorldStages(scene, physicsWorld, deviceTier);
  let step = stages.next();
  while (!step.done) step = stages.next();
  return step.value;
}

/** The browser can repaint the loading screen between independent construction stages. */
export function* buildViceCityWorldStages(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  deviceTier: DeviceTier,
  abandoned = false,
): Generator<string, ViceCityEnvironment> {
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const texLoader = new THREE.TextureLoader();

  const cellSize = 80;
  const {
    queryCameraSafeFraction,
    buildings,
    registerCollider,
    queryBuildingAt,
    querySupportFloorAt,
    resolveCharacterWallStep,
  } = createSpatialColliderSolver(cellSize);
  const destructibles: DestructibleProp[] = [];
  const liftableAssets: LiftableWorldAsset[] = [];
  const interiorZones: InteriorZone[] = [];
  const interiors = new InteriorIndex();

  const registerInterior = (z: InteriorZone) => {
    interiorZones.push(z);
    interiors.add(z);
  };

  const queryInteriorAt = (x: number, y: number, z: number): InteriorZone | null => {
    for (const zone of interiors.nearby(x, z)) {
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

  // Infinite Ground Physics Plane
  const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physicsWorld.addBody(groundBody);

  // 3. Photorealistic South Florida Biscayne Bay & Atlantic Ocean Water
  const waterNormals = texLoader.load('/assets/textures/waternormals.jpg', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(512, 512);
    tex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  });

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a5d6e,
    normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughness: 0.08,
    metalness: 0.04,
    ior: 1.333,
    reflectivity: 0.92,
    clearcoat: isMobileTouchGpu() ? 0 : 0.92,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.18,
  });

  // World-space coastal bathymetry + dual counter-scrolling wave normals + turquoise subsurface scatter & sun glitter
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = sharedWorldTimeUniform;
    shader.uniforms.uOceanSunDir = sharedSunDirectionUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOceanXZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vOceanXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uOceanTime;
         uniform vec3 uOceanSunDir;
         varying vec2 vOceanXZ;
         varying float gOceanShoal;`,
      )
      .replace(
        '#include <common>',
        '#include <common>',
      )
      .replace('varying float gOceanShoal;', 'float gOceanShoal = 0.0;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float bayMask = 1.0 - smoothstep(420.0, 2850.0, length(vOceanXZ - vec2(750.0, 200.0)));
         float keysMask = 1.0 - smoothstep(220.0, 1250.0, length(vOceanXZ - vec2(80.0, 2650.0)));
         float shoal = clamp(max(bayMask, keysMask), 0.0, 1.0);
         gOceanShoal = shoal;
         vec3 deepGulf = vec3(0.014, 0.16, 0.27);
         vec3 turquoiseLagoon = vec3(0.038, 0.44, 0.48);
         vec3 baseWater = mix(deepGulf, turquoiseLagoon, shoal);
         float waveCrest = sin(vOceanXZ.x * 0.22 + uOceanTime * 1.85 + cos(vOceanXZ.y * 0.14) * 1.5);
         float crossChop = cos(vOceanXZ.y * 0.31 - uOceanTime * 1.42 + sin(vOceanXZ.x * 0.19) * 1.2);
         float surfRibbon = smoothstep(0.64, 0.96, waveCrest * 0.7 + crossChop * 0.3) * shoal;
         // Breaking shoreline whitewater surge along South Beach (x ~ 470..520) & East Island beaches
         float eastShoreD = (vOceanXZ.x - (492.0 + sin(vOceanXZ.y * 0.012) * 10.0 + sin(uOceanTime * 1.15) * 4.5)) * 0.095;
         float eastShore = exp(-eastShoreD * eastShoreD);
         float foamLace = smoothstep(0.2, 0.85, sin(vOceanXZ.x * 0.7 - uOceanTime * 2.2) * cos(vOceanXZ.y * 0.5 + uOceanTime * 1.4) * 0.5 + 0.5);
         float foam = clamp(eastShore * (0.35 + 0.65 * foamLace) + surfRibbon * 0.18, 0.0, 0.88);
         diffuseColor.rgb = mix(baseWater, vec3(0.86, 0.95, 0.97), foam);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 nSwell = texture2D(normalMap, vOceanXZ / 72.0 + vec2(uOceanTime * 0.020, uOceanTime * 0.013)).xyz * 2.0 - 1.0;
         vec3 nChop = texture2D(normalMap, vOceanXZ / 17.5 - vec2(uOceanTime * 0.032, -uOceanTime * 0.021)).xyz * 2.0 - 1.0;
         vec2 oceanBump = (nSwell.xy * 0.68 + nChop.xy * 0.52) * normalScale;
         vec3 worldWaterN = normalize(vec3(oceanBump.x, 1.0, oceanBump.y));
         normal = normalize(mat3(viewMatrix) * worldWaterN);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         // Grazing Fresnel sky reflection + turquoise subsurface wave-crest translucency & sun-path glitter
         float oFresBase = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float oFres3 = oFresBase * oFresBase * oFresBase;
         vec3 viewSunDir = normalize((viewMatrix * vec4(uOceanSunDir, 0.0)).xyz);
         float sssAlign = max(0.0, dot(-geometryViewDir, viewSunDir));
         float sss3 = sssAlign * sssAlign * sssAlign;
         vec3 crestSss = mix(vec3(0.02, 0.24, 0.30), vec3(0.06, 0.54, 0.52), gOceanShoal);
         reflectedLight.indirectDiffuse += crestSss * (0.20 + 0.55 * sss3) * oFresBase;
         reflectedLight.indirectSpecular += vec3(0.05, 0.08, 0.11) * oFres3;

         vec3 reflDir = reflect(-geometryViewDir, geometryNormal);
         float glit = max(0.0, dot(reflDir, viewSunDir));
         float g2 = glit * glit;
         float g4 = g2 * g2;
         float g8 = g4 * g4;
         float g16 = g8 * g8;
         reflectedLight.directSpecular += vec3(1.15, 0.98, 0.76) * (g16 * g16) * max(0.0, uOceanSunDir.y * 1.4);
        `,
      );
  };

  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(48000, 48000), oceanMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -0.55;
  scene.add(waterMesh);

  // 4. Build Lush Walkable City Parks, 4,000+ Multi-Species 3D Trees, Rolling Foothills & 1,340m Mountains!
  buildParksHillsAndMountains(scene, texLoader, waterNormals, registerCollider);
  yield 'BUILDING CITY DISTRICTS';

  // 5. Build All Landmasses, Bridges, Highways, Supertalls, Art-Deco Hotels, Suburbs, Port & Marina
  const streetSun = new CitySunMap(5600, isMobileTouchGpu() ? 1024 : 1536);
  const damage = abandoned ? undefined : new DistrictDamage();
  const districtOut = buildLandmarksAndDistricts(
    scene,
    physicsWorld,
    texLoader,
    registerCollider,
    destructibles,
    liftableAssets,
    rand,
    registerInterior,
    streetSun,
    abandoned,
    damage?.texture,
  );
  yield 'FURNISHING STREETS';

  // 5. Build Human-Scale Street Vehicles, Trucks, Bus Stops, Lifeguard Towers, Palms, Lights & Cumulonimbus Clouds
  const streetAtmosphere = buildStreetPropsAndAtmosphere(
    scene,
    texLoader,
    districtOut,
    registerCollider,
    liftableAssets,
    rand,
  );
  yield 'CONNECTING TRANSIT ROUTES';
  const transitNetwork = buildTransitNetwork(
    scene,
    (x, z) => getGroundHeightAt(x, z, 0),
    deviceTier,
    registerCollider,
    abandoned,
  );
  yield abandoned ? 'CLOSING THE TRANSIT NETWORK' : 'SETTING UP TRAFFIC AND PEDESTRIANS';
  const ambientTraffic: AmbientTrafficSystem = abandoned ? { update() {} } : buildAmbientCityTraffic(
    scene,
    deviceTier,
    streetAtmosphere.trafficSignals,
  );
  const ambientCrowds: AmbientCrowdSystem = abandoned ? { update() {} } : buildAmbientCityCrowds(scene, deviceTier);
  const integratedGroundHeight = (x: number, z: number, currentY?: number): number => {
    const terrainY = getGroundHeightAt(x, z, currentY);
    const subwayY = transitNetwork.getSubwayHeightAt(x, z, currentY);
    if (subwayY !== null) return subwayY;
    const highwayY = transitNetwork.getHighwayHeightAt(x, z, currentY);
    return highwayY === null ? terrainY : Math.max(terrainY, highwayY);
  };

  // Compute exact world bounding spheres on static InstancedMesh batches so Three.js frustum-culls
  // islands/districts behind the camera without blinking, while keeping moving DynamicDrawUsage batches unculled!
  // Skip sun shadow-map projection on huge city-wide clutter/trim/foliage InstancedMesh batches across all tiers
  // (their ground-contact AO shadow quads remain active, saving 70%+ directional shadow vertex throughput!).
  const instancedShadowCap =
    deviceTier === 'phone' ? 160 : deviceTier === 'tablet' ? 260 : 420;
  scene.traverse((obj) => {
    if (!(obj instanceof THREE.InstancedMesh)) return;
    if (obj.count > instancedShadowCap) {
      obj.castShadow = false;
    }
    if (obj.instanceMatrix.usage === THREE.DynamicDrawUsage) {
      obj.frustumCulled = false;
      return;
    }
    try {
      obj.computeBoundingSphere();
      if (obj.boundingSphere && Number.isFinite(obj.boundingSphere.radius) && obj.boundingSphere.radius > 1) {
        obj.boundingSphere.radius += 32;
        obj.frustumCulled = true;
      } else {
        obj.frustumCulled = false;
      }
    } catch {
      obj.frustumCulled = false;
    }
  });

  return {
    waterNormals,
    damage,
    streetSun,
    interiors,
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
    buildings,
    roadAvenuesX: TRAFFIC_AVENUES_X,
    roadAvenuesZ: TRAFFIC_AVENUES_Z,
    queryBuildingAt,
    querySupportFloorAt,
    resolveCharacterWallStep,
    queryInteriorAt,
    queryCameraSafeFraction,
    getGroundHeightAt: integratedGroundHeight,
    registerCollider,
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
const ferrariAOGeo = new THREE.PlaneGeometry(2.56, 5.82);
ferrariAOGeo.rotateX(-Math.PI / 2);
let sharedSpecialBeamGeo: THREE.PlaneGeometry | null = null;
let sharedSpecialBeamMat: THREE.MeshBasicMaterial | null = null;
let sharedSpecialTurnMat: THREE.MeshBasicMaterial | null = null;
let sharedSpecialLightBox: THREE.BoxGeometry | null = null;

function ensureSpecialVehicleLightingAssets(): void {
  if (sharedSpecialLightBox) return;
  sharedSpecialLightBox = new THREE.BoxGeometry(1, 1, 1);
  sharedSpecialTurnMat = new THREE.MeshBasicMaterial({ color: 0xffa800 });
  sharedSpecialBeamGeo = new THREE.PlaneGeometry(3.4, 9.2);
  sharedSpecialBeamGeo.rotateX(-Math.PI / 2);
  let beamTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext?.('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 118, 2, 32, 38, 66);
      g.addColorStop(0, 'rgba(255, 246, 214, 0.52)');
      g.addColorStop(0.45, 'rgba(255, 240, 200, 0.18)');
      g.addColorStop(1, 'rgba(255, 240, 200, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 128);
      beamTex = new THREE.CanvasTexture(c);
    }
  }
  sharedSpecialBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfff2cc,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

const distantTire = new THREE.CylinderGeometry(0.39, 0.39, 0.29, 10).rotateZ(Math.PI / 2);
const distantRubber = new THREE.MeshStandardMaterial({ color: 0x15161a });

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

  ensureSpecialVehicleLightingAssets();
  const preset = EXOTIC_CAR_PRESETS[id % EXOTIC_CAR_PRESETS.length];
  const mesh = new VisibleChildrenGroup();
  const chassisGroup = new VisibleChildrenGroup();

  const aoMesh = new THREE.Mesh(ferrariAOGeo, sharedFerrariAOMat);
  aoMesh.position.y = 0.03;
  mesh.add(aoMesh);
  mesh.add(chassisGroup);

  const carClone = ferrariGltf.scene.clone(true);
  carClone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(carClone);
  const rawLen = Math.max(0.1, box.max.z - box.min.z);
  const scale = 5.24 / rawLen;
  carClone.scale.multiplyScalar(scale);
  carClone.rotation.y = Math.PI;
  carClone.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(carClone);
  carClone.position.y -= postBox.min.y;
  chassisGroup.add(carClone);

  const driverMesh = skipDriver ? new THREE.Group() : buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(0.43, 0.24, -0.14);
  if (!skipDriver) {
    chassisGroup.add(driverMesh);
  }

  const mobileGpu = isMobileTouchGpu();
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: preset.color,
    metalness: 0.36,
    roughness: mobileGpu ? 0.12 : 0.14,
    clearcoat: mobileGpu ? 0 : 1.0,
    clearcoatRoughness: 0.025,
    iridescence: mobileGpu ? 0 : 0.12,
    envMapIntensity: 1.55,
  });
  paintMat.userData.baseClearcoat = paintMat.clearcoat;
  paintMat.userData.baseRoughness = paintMat.roughness;
  paintMat.userData.baseMetalness = paintMat.metalness;

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091018,
    metalness: 0.14,
    roughness: 0.035,
    transparent: true,
    opacity: 0.68,
    clearcoat: mobileGpu ? 0 : 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.35,
  });

  const taillightGlow = new THREE.MeshBasicMaterial({ color: 0x7a0d1b });
  const headlightGlow = new THREE.MeshBasicMaterial({ color: 0xeef6ff });

  const wheels: THREE.Object3D[] = [];
  const frontWheelNodes: THREE.Object3D[] = [];
  carClone.traverse((obj) => {
    const isFrontWheel = obj.name === 'wheel_fl' || obj.name === 'wheel_fr';
    const isWheel =
      isFrontWheel ||
      obj.name === 'wheel_rl' ||
      obj.name === 'wheel_rr';
    if (isWheel) {
      // carClone is rotated Math.PI around Y, so local +X wheel spin must be negated to roll forward!
      obj.userData.spinSign = -1;
      wheels.push(obj);
      if (isFrontWheel) frontWheelNodes.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      const isWheelMesh = isWheel || obj.name.toLowerCase().includes('wheel');
      obj.castShadow = !mobileGpu || !isWheelMesh;
      obj.receiveShadow = !mobileGpu;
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

  // The detailed convertible includes hundreds of thousands of interior triangles.
  // Share a light silhouette between traffic instances, including for distant shadows.
  const distant = new THREE.Group();
  const { bodyGeo, glassGeo } = getSharedVehicleGeometries('muscle');
  const shell = new THREE.Mesh(bodyGeo, paintMat);
  shell.castShadow = true;
  distant.add(shell, new THREE.Mesh(glassGeo, glassMat));
  for (const x of [-0.99, 0.99]) {
    for (const z of [-1.5, 1.5]) {
      const wheel = new THREE.Mesh(distantTire, distantRubber);
      wheel.position.set(x, 0.39, z);
      distant.add(wheel);
    }
  }
  distant.scale.set(1, 0.88, 0.98);
  distant.visible = false;
  chassisGroup.add(distant);

  // Insert clean Y-steering pivots around Ferrari front wheels (`wheel_fl`, `wheel_fr`)
  const frontWheelPivots: THREE.Group[] = [];
  for (const fw of frontWheelNodes) {
    if (!fw.parent) continue;
    const pivot = new THREE.Group();
    pivot.position.copy(fw.position);
    pivot.quaternion.copy(fw.quaternion);
    pivot.scale.copy(fw.scale);
    fw.parent.add(pivot);
    fw.position.set(0, 0, 0);
    fw.quaternion.identity();
    fw.scale.set(1, 1, 1);
    pivot.add(fw);
    frontWheelPivots.push(pivot);
  }

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (preset.police) {
    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.05, 0.27),
      new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.45, metalness: 0.5 }),
    );
    bracket.position.set(0, 1.42, -0.11);
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.50, 0.095, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xff1744 }),
    );
    left.position.set(-0.33, 1.48, -0.11);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.50, 0.095, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x00b0ff }),
    );
    right.position.set(0.33, 1.48, -0.11);
    chassisGroup.add(bracket, left, right);
    policeStrobe = { left, right };
  }

  const leftSignalMesh = new THREE.Mesh(sharedSpecialLightBox!, sharedSpecialTurnMat!);
  leftSignalMesh.position.set(0.76, 0.68, -2.52);
  leftSignalMesh.scale.set(0.09, 0.055, 0.04);
  leftSignalMesh.visible = false;
  const rightSignalMesh = new THREE.Mesh(sharedSpecialLightBox!, sharedSpecialTurnMat!);
  rightSignalMesh.position.set(-0.76, 0.68, -2.52);
  rightSignalMesh.scale.set(0.09, 0.055, 0.04);
  rightSignalMesh.visible = false;
  chassisGroup.add(leftSignalMesh, rightSignalMesh);

  const headlightBeam = new THREE.Mesh(sharedSpecialBeamGeo!, sharedSpecialBeamMat!);
  headlightBeam.position.set(0, 0.055, 7.05);
  headlightBeam.visible = false;
  mesh.add(headlightBeam);

  // Quad brushed-chrome exhaust tips kept on `mesh` so rear valence hardware & unit-test child count (>= 6) stay exact
  const exoChromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.09, metalness: 0.96 });
  const exoTipGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.18, 12);
  exoTipGeo.rotateX(Math.PI / 2);
  for (const exX of [-0.54, -0.42, 0.42, 0.54]) {
    const tip = new THREE.Mesh(exoTipGeo, exoChromeMat);
    tip.position.set(exX, 0.24, -2.56);
    mesh.add(tip);
  }

  scene.add(mesh);

  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const baseSpeed = 20 + (id % 5) * 2.2;
  const body = new CANNON.Body({
    mass: 1380,
    shape: new CANNON.Box(new CANNON.Vec3(1.14, 0.65, 2.54)),
    position: new CANNON.Vec3(x, groundY + 0.70, z),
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
    trafficLod: { full: carClone, distant },
    turnGraceTimer: 0,
    policeStrobe,
    chassisGroup,
    frontWheelPivots,
    taillightMat: taillightGlow,
    headlightBeam,
    leftSignalMesh,
    rightSignalMesh,
    suspPitch: 0,
    suspRoll: 0,
    steerAngle: 0,
    lastSpeed: baseSpeed,
    hp: 100,
    smokeCooldown: 0,
  };
}

let sharedSwatAOGeo: THREE.PlaneGeometry | null = null;
let sharedSwatStrobeBracketGeo: THREE.BoxGeometry | null = null;
let sharedSwatStrobeLampGeo: THREE.BoxGeometry | null = null;
let sharedSwatStrobeBracketMat: THREE.MeshStandardMaterial | null = null;
let sharedSwatRedStrobeMat: THREE.MeshBasicMaterial | null = null;
let sharedSwatBlueStrobeMat: THREE.MeshBasicMaterial | null = null;

/**
 * Procedural Tactical Ballistic-Steel PBR Material for `swat_vehicle_tripo.glb`
 * (authored with front bull-bar at `-X`, rear troop double-doors at `+X`, height `+Y` `0..0.459`, width `Â±Z`).
 * Separates matte charcoal ballistic armor, reflective solar-tinted armored windshields & gun-ports,
 * vulcanized off-road tires + gunmetal beadlock hubs, crisp white VCPD // S.W.A.T. flank striping,
 * and blazing xenon bull-bar LED headlights & crimson LED brake lamps (100% GLSL ES 3.00 NaN-safe).
 */
export function createSwatBearcatArmorMaterial(): THREE.MeshPhysicalMaterial {
  const mobileGpu = isMobileTouchGpu();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: mobileGpu ? 0.38 : 0.44,
    metalness: 0.42,
    clearcoat: mobileGpu ? 0 : 0.36,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.38,
  });
  mat.userData.baseRoughness = mat.roughness;
  mat.userData.baseMetalness = mat.metalness;
  mat.userData.baseClearcoat = mat.clearcoat;
  mat.customProgramCacheKey = () =>
    mobileGpu ? 'apex-swat-bearcat-armor-mobile-v2' : 'apex-swat-bearcat-armor-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vSwatPos;
         varying vec3 vSwatObjN;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vSwatPos = position;
         vSwatObjN = normalize(normal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vSwatPos;
         varying vec3 vSwatObjN;
         float gSwatGlass = 0.0;
         float gSwatRubber = 0.0;
         float gSwatRim = 0.0;
         float swatHash(vec3 p) {
           p = fract(p * vec3(443.897, 441.423, 437.195));
           p += dot(p, p.yzx + 19.19);
           return fract((p.x + p.y) * p.z);
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 sp = vSwatPos;
         vec3 sn = normalize(vSwatObjN);
         float az = abs(sp.z);

         // 1. Front (x ~ -0.295) & Rear (x ~ +0.245) off-road tactical tires & gunmetal beadlock rims
         float dFrontW = length(vec2(sp.x + 0.295, sp.y - 0.105));
         float dRearW = length(vec2(sp.x - 0.245, sp.y - 0.105));
         float dWheel = min(dFrontW, dRearW);
         float onOuterSide = step(0.165, az);
         float inTire = (1.0 - smoothstep(0.110, 0.122, dWheel)) * smoothstep(0.052, 0.060, dWheel) * onOuterSide;
         float inRim = (1.0 - smoothstep(0.050, 0.058, dWheel)) * onOuterSide;
         gSwatRubber = inTire;
         gSwatRim = inRim;

         // 2. Armored ballistic front windshield, cab side windows & rear troop gun-port slits
         float frontGlass = smoothstep(-0.27, -0.24, sp.x) * (1.0 - smoothstep(-0.135, -0.11, sp.x))
           * smoothstep(0.285, 0.305, sp.y) * (1.0 - smoothstep(0.415, 0.435, sp.y))
           * (1.0 - smoothstep(0.18, 0.21, az)) * step(sn.x, -0.18);
         float cabSideGlass = smoothstep(-0.18, -0.15, sp.x) * (1.0 - smoothstep(-0.02, 0.01, sp.x))
           * smoothstep(0.29, 0.31, sp.y) * (1.0 - smoothstep(0.40, 0.42, sp.y))
           * step(0.215, az) * step(0.58, abs(sn.z));
         float troopPorts = smoothstep(0.03, 0.05, sp.x) * (1.0 - smoothstep(0.36, 0.38, sp.x))
           * smoothstep(0.325, 0.34, sp.y) * (1.0 - smoothstep(0.385, 0.40, sp.y))
           * step(0.215, az) * step(0.62, abs(sn.z)) * step(0.34, fract(sp.x * 9.5));
         gSwatGlass = clamp(frontGlass + cabSideGlass + troopPorts, 0.0, 1.0) * (1.0 - max(inTire, inRim));

         // 3. Matte tactical charcoal-obsidian ballistic steel armor + plate weld seams + road dust
         float grain = swatHash(floor(sp * 380.0));
         vec3 armorCol = vec3(0.072, 0.080, 0.098) * (0.94 + 0.12 * grain);
         float seamH = 1.0 - smoothstep(0.002, 0.006, abs(sp.y - 0.235));
         float seamDoor = (1.0 - smoothstep(0.002, 0.006, abs(sp.x + 0.02))) + (1.0 - smoothstep(0.002, 0.006, abs(sp.x - 0.39)));
         armorCol *= 1.0 - clamp(seamH + seamDoor, 0.0, 1.0) * 0.38;
         float lowerDust = 1.0 - smoothstep(0.02, 0.13, sp.y);
         armorCol = mix(armorCol, vec3(0.11, 0.108, 0.102), lowerDust * 0.28);

         // Crisp white VCPD // S.W.A.T. tactical flank stripe & stenciled block bars
         float flankBand = smoothstep(-0.04, -0.02, sp.x) * (1.0 - smoothstep(0.36, 0.38, sp.x))
           * smoothstep(0.246, 0.251, sp.y) * (1.0 - smoothstep(0.274, 0.279, sp.y))
           * step(0.22, az) * step(0.62, abs(sn.z));
         float stencilBreak = step(0.16, fract(sp.x * 16.0));
         armorCol = mix(armorCol, vec3(0.84, 0.88, 0.92), flankBand * stencilBreak * 0.92);

         vec2 wheelVec = dFrontW < dRearW ? vec2(sp.x + 0.295, sp.y - 0.105) : vec2(sp.x - 0.245, sp.y - 0.105);
         float lugAng = atan(wheelVec.y, wheelVec.x);
         float tread = 0.82 + 0.18 * sin(lugAng * 22.0);
         vec3 rubberCol = vec3(0.036, 0.038, 0.042) * tread;
         vec3 rimCol = vec3(0.18, 0.20, 0.23) * (0.85 + 0.15 * sin(lugAng * 8.0));
         vec3 glassCol = vec3(0.032, 0.058, 0.086);

         vec3 finalSurf = mix(armorCol, rubberCol, gSwatRubber);
         finalSurf = mix(finalSurf, rimCol, gSwatRim);
         finalSurf = mix(finalSurf, glassCol, gSwatGlass);
         diffuseColor.rgb *= finalSurf;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(0.46, 0.88, gSwatRubber);
         roughnessFactor = mix(roughnessFactor, 0.24, gSwatRim);
         roughnessFactor = mix(roughnessFactor, 0.035, gSwatGlass);
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         metalnessFactor = mix(0.44, 0.04, gSwatRubber);
         metalnessFactor = mix(metalnessFactor, 0.86, gSwatRim);
         metalnessFactor = mix(metalnessFactor, 0.18, gSwatGlass);
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         // Blazing xenon-white bull-bar LED headlights (front -X) & crimson LED brake bars (rear +X)
         float headLamp = step(vSwatPos.x, -0.462) * smoothstep(0.135, 0.15, vSwatPos.y) * (1.0 - smoothstep(0.21, 0.225, vSwatPos.y))
           * smoothstep(0.115, 0.13, abs(vSwatPos.z)) * (1.0 - smoothstep(0.205, 0.22, abs(vSwatPos.z))) * step(vSwatObjN.x, -0.35);
         float tailLamp = step(0.462, vSwatPos.x) * smoothstep(0.15, 0.165, vSwatPos.y) * (1.0 - smoothstep(0.245, 0.26, vSwatPos.y))
           * smoothstep(0.125, 0.14, abs(vSwatPos.z)) * (1.0 - smoothstep(0.215, 0.23, abs(vSwatPos.z))) * step(0.35, vSwatObjN.x);
         totalEmissiveRadiance += vec3(1.85, 1.95, 2.15) * headLamp + vec3(1.65, 0.08, 0.12) * tailLamp;
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float swFresF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float swFres3 = swFresF * swFresF * swFresF;
         reflectedLight.indirectSpecular += vec3(0.045, 0.060, 0.082) * swFres3 * (1.0 - gSwatRubber);
        `,
      );
  };
  return mat;
}

/**
 * Spawns a heavy armored `VCPD SWAT BearCat APC` (`swat_vehicle_tripo.glb`),
 * 100% driveable (`[V]` / Touch `DRIVE`), liftable & hurlable by APEX (`[E]` / Touch `LIFT CAR`),
 * equipped with flashing red/blue roof tactical strobes and armored physics mass!
 */
export function spawnSwatBearcatVehicle(
  id: number,
  swatVehicleGltf: GLTF,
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
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 128, 256);
      const g = ctx.createRadialGradient(64, 128, 12, 64, 128, 64);
      g.addColorStop(0, 'rgba(0,0,0,0.62)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.28)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.setTransform(1, 0, 0, 2, 0, -128);
      ctx.fillStyle = g;
      ctx.fillRect(0, 64, 128, 128);
      ctx.restore();
    }
    const aoTex = new THREE.CanvasTexture(c);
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
  if (!sharedSwatAOGeo) {
    sharedSwatAOGeo = new THREE.PlaneGeometry(2.98, 6.95);
    sharedSwatAOGeo.rotateX(-Math.PI / 2);
  }
  if (!sharedSwatStrobeBracketGeo) {
    sharedSwatStrobeBracketGeo = new THREE.BoxGeometry(1.52, 0.065, 0.30);
    sharedSwatStrobeLampGeo = new THREE.BoxGeometry(0.64, 0.12, 0.24);
    sharedSwatStrobeBracketMat = new THREE.MeshStandardMaterial({
      color: 0x0e1116,
      roughness: 0.42,
      metalness: 0.62,
    });
    sharedSwatRedStrobeMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
    sharedSwatBlueStrobeMat = new THREE.MeshBasicMaterial({ color: 0x00b0ff });
  }

  ensureSpecialVehicleLightingAssets();
  const mesh = new VisibleChildrenGroup();
  const chassisGroup = new VisibleChildrenGroup();
  const aoMesh = new THREE.Mesh(sharedSwatAOGeo, sharedFerrariAOMat);
  aoMesh.position.y = 0.032;
  mesh.add(aoMesh);
  mesh.add(chassisGroup);

  const paintMat = createSwatBearcatArmorMaterial();
  const apcClone = swatVehicleGltf.scene.clone(true);
  // Raw model has front bull-bar at -X (len 1.0), roof at +Y (0.459), hull width Â±Z (0.492):
  // Rotate +PI/2 around Y so front bull-bar points to +Z forward (6.55m long x 2.82m tall x 2.45m hull wide)!
  apcClone.scale.set(6.55, 6.15, 4.98);
  apcClone.rotation.y = Math.PI / 2;
  apcClone.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(apcClone);
  if (Number.isFinite(postBox.min.y)) {
    apcClone.position.y -= postBox.min.y;
  }
  apcClone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.material = paintMat;
    }
  });
  const roofY = Number.isFinite(postBox.max.y) ? postBox.max.y - postBox.min.y : 2.82;
  const full = new THREE.Group();
  full.add(apcClone);
  const distant = distantArmoredVehicle(roofY);
  chassisGroup.add(full, distant);
  const bracket = new THREE.Mesh(sharedSwatStrobeBracketGeo, sharedSwatStrobeBracketMat!);
  bracket.position.set(0, roofY + 0.025, 0.65);
  const leftStrobe = new THREE.Mesh(sharedSwatStrobeLampGeo!, sharedSwatRedStrobeMat!);
  leftStrobe.position.set(-0.40, roofY + 0.09, 0.65);
  const rightStrobe = new THREE.Mesh(sharedSwatStrobeLampGeo!, sharedSwatBlueStrobeMat!);
  rightStrobe.position.set(0.40, roofY + 0.09, 0.65);
  chassisGroup.add(bracket, leftStrobe, rightStrobe);

  // 3D Armored Roof Gunner Turret Ring Hatch, Side Troop Grab-Rails, Bull-Bar Floodlights & Tactical Whip Antennas!
  const turretRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.60, 0.22, 16),
    sharedSwatStrobeBracketMat!,
  );
  turretRing.position.set(0, roofY + 0.11, -0.38);
  turretRing.name = 'BearCat hatch';
  const turretShield = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.34, 0.08),
    paintMat,
  );
  turretShield.position.set(0, roofY + 0.28, 0.16);
  full.add(turretRing, turretShield);

  const swatFloodMat = new THREE.MeshBasicMaterial({ color: 0xf4f9ff });
  const swatTailMat = new THREE.MeshBasicMaterial({ color: 0x680b18 });
  for (const side of [-1, 1]) {
    const grabRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.05, 2.85),
      sharedSwatStrobeBracketMat!,
    );
    grabRail.position.set(side * 1.18, roofY * 0.76, -0.45);
    const floodPod = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.12, 0.08),
      swatFloodMat,
    );
    floodPod.position.set(side * 0.56, 1.12, 3.16);
    const brakeBar = new THREE.Mesh(sharedSpecialLightBox!, swatTailMat);
    brakeBar.position.set(side * 0.86, 1.16, -3.14);
    brakeBar.scale.set(0.26, 0.14, 0.04);
    const whipAnt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.02, 0.72, 6),
      sharedSwatStrobeBracketMat!,
    );
    whipAnt.position.set(side * 0.88, roofY + 0.36, -2.15);
    full.add(grabRail, floodPod, brakeBar, whipAnt);
  }

  const leftSignalMesh = new THREE.Mesh(sharedSpecialLightBox!, sharedSpecialTurnMat!);
  leftSignalMesh.position.set(1.04, 1.16, -3.14);
  leftSignalMesh.scale.set(0.09, 0.08, 0.04);
  leftSignalMesh.visible = false;
  const rightSignalMesh = new THREE.Mesh(sharedSpecialLightBox!, sharedSpecialTurnMat!);
  rightSignalMesh.position.set(-1.04, 1.16, -3.14);
  rightSignalMesh.scale.set(0.09, 0.08, 0.04);
  rightSignalMesh.visible = false;
  chassisGroup.add(leftSignalMesh, rightSignalMesh);

  const headlightBeam = new THREE.Mesh(sharedSpecialBeamGeo!, sharedSpecialBeamMat!);
  headlightBeam.position.set(0, 0.055, 7.65);
  headlightBeam.visible = false;
  mesh.add(headlightBeam);

  const driverMesh = skipDriver ? new THREE.Group() : buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(0.52, 0.70, 0.58);
  if (!skipDriver) {
    chassisGroup.add(driverMesh);
  }

  scene.add(mesh);

  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const baseSpeed = 19.5 + (id % 4) * 1.8;
  const halfHeight = 1.34;
  const body = new CANNON.Body({
    mass: 3400,
    shape: new CANNON.Box(new CANNON.Vec3(1.25, halfHeight, 3.22)),
    position: new CANNON.Vec3(x, groundY + halfHeight + 0.06, z),
    linearDamping: 0.14,
    angularDamping: 0.38,
    collisionFilterGroup: 2,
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
    name: 'VCPD SWAT BearCat APC',
    mesh,
    driverMesh,
    hasDriver: true,
    wheels: [],
    body,
    paintMat,
    originalColor: 0xffffff,
    isHeld: false,
    isThrown: false,
    exploded: false,
    respawnTimer: 0,
    driveAxis,
    roadCoord:
      roadCoord ??
      (driveAxis === 'z' ? Math.round(laneCoord / 80) * 80 : Math.round(laneCoord / 80) * 80),
    laneCoord,
    laneIndex,
    driveDir,
    baseSpeed,
    halfHeight,
    vehicleKind: 'swat_apc',
    trafficLod: { full, distant },
    turnGraceTimer: 0,
    policeStrobe: { left: leftStrobe, right: rightStrobe },
    chassisGroup,
    taillightMat: swatTailMat,
    headlightBeam,
    leftSignalMesh,
    rightSignalMesh,
    suspPitch: 0,
    suspRoll: 0,
    steerAngle: 0,
    lastSpeed: baseSpeed,
    hp: 100,
    smokeCooldown: 0,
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
