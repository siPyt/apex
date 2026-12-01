import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from './imageCharacterForge';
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
import { buildStreetPropsAndAtmosphere } from './world/streetPropsAndVehicles';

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

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roofY: number;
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
  policeStrobe?: { left: THREE.Mesh; right: THREE.Mesh };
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
  roadAvenuesX: number[];
  roadAvenuesZ: number[];
  queryBuildingAt: (x: number, z: number, pad?: number) => BuildingCollider | null;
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
): ViceCityEnvironment {
  const cellSize = 80;
  const spatialCells = new Map<string, BuildingCollider[]>();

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

  const queryBuildingAt = (x: number, z: number, pad = 0.6): BuildingCollider | null => {
    const list = spatialCells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`);
    if (!list) return null;
    for (const b of list) {
      if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
        return b;
      }
    }
    return null;
  };

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const texLoader = new THREE.TextureLoader();

  // 1. Soft Golden-Hour Solar Corona aligned with `LEONIDA_SUN_ELEVATION_DEG` (toned to 0.42 opacity — zero horizon wash-out!)
  const sunDir = getLeonidaSunDirection();
  const flare0 = texLoader.load('/assets/textures/lensflare0.png');
  const sunCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flare0,
      color: 0xffd2a6,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sunCorona.position.copy(sunDir).multiplyScalar(8200);
  sunCorona.scale.set(1150, 1150, 1);
  scene.add(sunCorona);

  // 2. Infinite Ground Physics Plane
  const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physicsWorld.addBody(groundBody);

  // 3. Tropical South Florida Turquoise Shallow Bay & Keys Lagoon Ocean (`#0a8ea0` -> `#005f78`)
  const waterNormals = texLoader.load('/assets/textures/waternormals.jpg', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(260, 260);
    tex.anisotropy = 16;
  });

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a8ea0,
    normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.72, 0.72),
    roughness: 0.14,
    metalness: 0.04,
    ior: 1.333,
    reflectivity: 0.85,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.78,
  });

  // World-space coastal bathymetry tint: luminous shallow turquoise lagoons around Vice Beach, Star Island & Keys!
  oceanMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOceanXZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vOceanXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOceanXZ;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float bayMask = 1.0 - smoothstep(450.0, 2900.0, length(vOceanXZ - vec2(750.0, 200.0)));
         float keysMask = 1.0 - smoothstep(250.0, 1300.0, length(vOceanXZ - vec2(80.0, 2650.0)));
         float shoal = clamp(max(bayMask, keysMask), 0.0, 1.0);
         vec3 deepGulf = vec3(0.015, 0.31, 0.44);
         vec3 turquoiseLagoon = vec3(0.055, 0.62, 0.68);
         diffuseColor.rgb = mix(deepGulf, turquoiseLagoon, shoal);
        `,
      );
  };

  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), oceanMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -0.55;
  scene.add(waterMesh);

  // 4. Build All Landmasses, Bridges, Highways, Supertalls, Art-Deco Hotels, Suburbs, Port & Marina
  const districtOut = buildLandmarksAndDistricts(
    scene,
    physicsWorld,
    texLoader,
    registerCollider,
    rand,
  );

  // 5. Build Human-Scale Street Vehicles, Bus Stops, Lifeguard Towers, Palms, Lights & Cumulonimbus Clouds
  const cloudGroup = buildStreetPropsAndAtmosphere(
    scene,
    texLoader,
    districtOut,
    rand,
  );

  return {
    waterNormals,
    cloudGroup,
    yachts: districtOut.yachts,
    roadAvenuesX: TRAFFIC_AVENUES_X,
    roadAvenuesZ: TRAFFIC_AVENUES_Z,
    queryBuildingAt,
    getGroundHeightAt,
    worldBounds: WORLD_BOUNDS,
  };
}

const EXOTIC_CAR_PRESETS = [
  { name: 'Ferrari Vice Magenta', color: 0xff1478, police: false },
  { name: 'Ferrari Miami Cyan', color: 0x00d8ff, police: false },
  { name: 'Leonida PD Interceptor', color: 0x12151f, police: true },
  { name: 'Kahndaq Solar Gold Spider', color: 0xffaa00, police: false },
  { name: 'Rosso Corsa Spider', color: 0xe6192e, police: false },
  { name: 'Star Island Pearl GT', color: 0xf8fafc, police: false },
  { name: 'Neon Lime Roadster', color: 0x84cc16, police: false },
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

  const driverMesh = buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(0.38, 0.12, -0.12);
  mesh.add(driverMesh);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: preset.color,
    metalness: 0.88,
    roughness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    metalness: 0.05,
    roughness: 0.04,
    transparent: true,
    opacity: 0.22,
    clearcoat: 1.0,
  });

  const taillightGlow = new THREE.MeshBasicMaterial({ color: 0xff1a38 });
  const headlightGlow = new THREE.MeshBasicMaterial({ color: 0xfff6d6 });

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
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.11, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff1744 }),
    );
    left.position.set(-0.32, 1.32, -0.1);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.11, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x00b0ff }),
    );
    right.position.set(0.32, 1.32, -0.1);
    mesh.add(left, right);
    policeStrobe = { left, right };
  }

  scene.add(mesh);

  const body = new CANNON.Body({
    mass: 1250,
    shape: new CANNON.Box(new CANNON.Vec3(1.02, 0.58, 2.25)),
    position: new CANNON.Vec3(x, 0.65, z),
    linearDamping: 0.18,
    angularDamping: 0.35,
  });
  const initYaw =
    driveAxis === 'z' ? (driveDir > 0 ? 0 : Math.PI) : driveDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  body.quaternion.setFromEuler(0, initYaw, 0);
  physicsWorld.addBody(body);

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
    laneCoord,
    driveDir,
    baseSpeed: 13 + (id % 5) * 2.5,
    policeStrobe,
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
