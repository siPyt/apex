import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from '../imageCharacterForge';
import { getGroundHeightAt } from './worldLayout';
import type { WorldVehicle } from '../viceCityWorld';

export type TripoVehiclePresetKey =
  | 'swat_cruiser'
  | 'blue_city_bus'
  | 'rock_tour_bus'
  | 'mercedes_suv'
  | 'black_suv'
  | 'tofas_kartal'
  | 'hyundai_i10';

export interface TripoVehicleSpec {
  key: TripoVehiclePresetKey;
  name: string;
  vehicleKind: string;
  /** Target real-world length along +Z forward (metres). */
  targetLengthM: number;
  /** Y rotation (radians) turning raw GLB forward axis onto +Z. */
  modelYawRad: number;
  massKg: number;
  baseSpeed: number;
  driverPos: [number, number, number];
  hasPoliceStrobe: boolean;
  clearcoat: number;
  clearcoatRoughness: number;
}

export const TRIPO_VEHICLE_SPECS: Record<TripoVehiclePresetKey, TripoVehicleSpec> = {
  swat_cruiser: {
    key: 'swat_cruiser',
    name: 'VCPD SWAT Tactical Interceptor',
    vehicleKind: 'swat_cruiser',
    targetLengthM: 5.25,
    // Raw Tripo sculpt sits at -36 deg diagonal; +36 deg around Y aligns front sloped hood straight down +Z!
    modelYawRad: THREE.MathUtils.degToRad(36),
    massKg: 2750,
    baseSpeed: 21.5,
    driverPos: [0.42, 0.56, 0.34],
    hasPoliceStrobe: true,
    clearcoat: 0.65,
    clearcoatRoughness: 0.22,
  },
  blue_city_bus: {
    key: 'blue_city_bus',
    name: 'Leonida Metro Transit Bus',
    vehicleKind: 'city_bus',
    targetLengthM: 11.4,
    modelYawRad: 0,
    massKg: 8600,
    baseSpeed: 16.5,
    driverPos: [0.62, 0.92, 4.35],
    hasPoliceStrobe: false,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  },
  rock_tour_bus: {
    key: 'rock_tour_bus',
    name: 'Vice Rock Band Tour Bus',
    vehicleKind: 'tour_bus',
    targetLengthM: 11.8,
    modelYawRad: 0,
    massKg: 9200,
    baseSpeed: 17.8,
    driverPos: [0.58, 1.05, 4.55],
    hasPoliceStrobe: false,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  },
  mercedes_suv: {
    key: 'mercedes_suv',
    name: 'Mercedes GLE Luxury SUV',
    vehicleKind: 'suv',
    targetLengthM: 4.92,
    modelYawRad: 0,
    massKg: 2280,
    baseSpeed: 21.0,
    driverPos: [0.38, 0.48, 0.22],
    hasPoliceStrobe: false,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
  },
  black_suv: {
    key: 'black_suv',
    name: 'Executive Tactical Black SUV',
    vehicleKind: 'suv',
    targetLengthM: 5.12,
    modelYawRad: 0,
    massKg: 2480,
    baseSpeed: 21.2,
    driverPos: [0.40, 0.52, 0.24],
    hasPoliceStrobe: false,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  },
  tofas_kartal: {
    key: 'tofas_kartal',
    name: 'Tofas Kartal Station Wagon',
    vehicleKind: 'sedan',
    targetLengthM: 4.54,
    modelYawRad: 0,
    massKg: 1360,
    baseSpeed: 19.2,
    driverPos: [0.36, 0.40, 0.18],
    hasPoliceStrobe: false,
    clearcoat: 0.68,
    clearcoatRoughness: 0.20,
  },
  hyundai_i10: {
    key: 'hyundai_i10',
    name: 'Hyundai i10 City Hatchback',
    vehicleKind: 'compact',
    targetLengthM: 3.88,
    // Raw GLB hood points to +X; -PI/2 around Y rotates +X onto +Z forward!
    modelYawRad: -Math.PI / 2,
    massKg: 1120,
    baseSpeed: 19.8,
    driverPos: [0.34, 0.38, 0.16],
    hasPoliceStrobe: false,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  },
};

let sharedTripoVehicleAOMat: THREE.MeshBasicMaterial | null = null;
const aoPlaneCache = new Map<string, THREE.PlaneGeometry>();
let sharedStrobeBracketGeo: THREE.BoxGeometry | null = null;
let sharedStrobeLampGeo: THREE.BoxGeometry | null = null;
let sharedStrobeBracketMat: THREE.MeshStandardMaterial | null = null;
let sharedRedStrobeMat: THREE.MeshBasicMaterial | null = null;
let sharedBlueStrobeMat: THREE.MeshBasicMaterial | null = null;

function getVehicleAOMat(): THREE.MeshBasicMaterial {
  if (sharedTripoVehicleAOMat) return sharedTripoVehicleAOMat;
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
  sharedTripoVehicleAOMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c),
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return sharedTripoVehicleAOMat;
}

function enhanceBakedVehicleMaterial(
  src: THREE.Material,
  spec: TripoVehicleSpec,
): THREE.MeshPhysicalMaterial {
  const std = src instanceof THREE.MeshStandardMaterial ? src : null;
  const mat = new THREE.MeshPhysicalMaterial({
    color: std ? std.color.clone() : new THREE.Color(0xd8dde6),
    map: std?.map ?? null,
    normalMap: std?.normalMap ?? null,
    roughnessMap: std?.roughnessMap ?? null,
    metalnessMap: std?.metalnessMap ?? null,
    roughness: std ? Math.min(0.68, Math.max(0.24, std.roughness)) : 0.36,
    metalness: std ? Math.max(0.22, std.metalness) : 0.38,
    clearcoat: spec.clearcoat,
    clearcoatRoughness: spec.clearcoatRoughness,
    envMapIntensity: 1.48,
  });
  if (mat.normalMap) {
    mat.normalScale = new THREE.Vector2(1.25, 1.25);
  }
  mat.customProgramCacheKey = () => 'apex-tripo-vehicle-pbr-v1';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
       // Polynomial skylight rim glint (GLSL ES 3.00 NaN-safe across mobile Adreno/Mali GPUs)
       float tvFres = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
       float tvFres3 = tvFres * tvFres * tvFres;
       reflectedLight.indirectSpecular += vec3(0.042, 0.056, 0.076) * tvFres3;
      `,
    );
  };
  return mat;
}

const rotatedGeoCache = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

function getYawAlignedGeometry(
  srcGeo: THREE.BufferGeometry,
  yawRad: number,
): THREE.BufferGeometry {
  if (Math.abs(yawRad) < 1e-5) return srcGeo;
  const key = Math.round(yawRad * 10000);
  let byYaw = rotatedGeoCache.get(srcGeo);
  if (!byYaw) {
    byYaw = new Map();
    rotatedGeoCache.set(srcGeo, byYaw);
  }
  let aligned = byYaw.get(key);
  if (!aligned) {
    aligned = srcGeo.clone();
    aligned.rotateY(yawRad);
    aligned.computeBoundingBox();
    aligned.computeBoundingSphere();
    byYaw.set(key, aligned);
  }
  return aligned;
}

/**
 * Spawns any of the 7 baked-PBR Tripo3D street/tactical vehicles (SWAT Tactical Interceptor,
 * Blue City Transit Bus, Rock Band Tour Bus, Mercedes SUV, Black Tactical SUV, Tofas Kartal,
 * Hyundai i10) aligned along +Z, grounded at Y=0, driveable (`[V]` / Touch `DRIVE`),
 * and liftable/throwable overhead by APEX (`[E]` / Touch `LIFT CAR`).
 */
export function spawnTripoWorldVehicle(
  id: number,
  presetKey: TripoVehiclePresetKey,
  vehicleGltf: GLTF,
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
  const spec = TRIPO_VEHICLE_SPECS[presetKey];
  const mesh = new THREE.Group();

  const modelClone = vehicleGltf.scene.clone(true);
  if (Math.abs(spec.modelYawRad) >= 1e-5) {
    modelClone.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        obj.geometry = getYawAlignedGeometry(obj.geometry, spec.modelYawRad);
      }
    });
  }
  modelClone.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(modelClone);
  const rawLenZ = Math.max(0.1, rawBox.max.z - rawBox.min.z);
  const uniformScale = spec.targetLengthM / rawLenZ;
  modelClone.scale.setScalar(uniformScale);
  modelClone.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelClone);
  const centerX = (scaledBox.min.x + scaledBox.max.x) * 0.5;
  const centerZ = (scaledBox.min.z + scaledBox.max.z) * 0.5;
  if (Number.isFinite(scaledBox.min.y)) {
    modelClone.position.set(-centerX, -scaledBox.min.y, -centerZ);
  }

  const widthM = Number.isFinite(scaledBox.max.x)
    ? Math.max(1.6, scaledBox.max.x - scaledBox.min.x)
    : 2.1;
  const heightM = Number.isFinite(scaledBox.max.y)
    ? Math.max(1.4, scaledBox.max.y - scaledBox.min.y)
    : 1.85;
  const lengthM = Number.isFinite(scaledBox.max.z)
    ? Math.max(3.4, scaledBox.max.z - scaledBox.min.z)
    : spec.targetLengthM;

  let primaryPaintMat: THREE.MeshPhysicalMaterial | null = null;
  modelClone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const baseMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const enhanced = enhanceBakedVehicleMaterial(baseMat, spec);
      obj.material = enhanced;
      if (!primaryPaintMat) primaryPaintMat = enhanced;
    }
  });
  primaryPaintMat ??= new THREE.MeshPhysicalMaterial({
    color: 0x202630,
    roughness: 0.36,
    metalness: 0.42,
    clearcoat: spec.clearcoat,
  });

  const aoKey = `${widthM.toFixed(1)}x${lengthM.toFixed(1)}`;
  let aoGeo = aoPlaneCache.get(aoKey);
  if (!aoGeo) {
    aoGeo = new THREE.PlaneGeometry(widthM * 1.12, lengthM * 1.06);
    aoGeo.rotateX(-Math.PI / 2);
    aoPlaneCache.set(aoKey, aoGeo);
  }
  const aoMesh = new THREE.Mesh(aoGeo, getVehicleAOMat());
  aoMesh.position.y = 0.032;
  mesh.add(aoMesh);
  mesh.add(modelClone);

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (spec.hasPoliceStrobe) {
    if (!sharedStrobeBracketGeo) {
      sharedStrobeBracketGeo = new THREE.BoxGeometry(1.18, 0.055, 0.24);
      sharedStrobeLampGeo = new THREE.BoxGeometry(0.50, 0.095, 0.19);
      sharedStrobeBracketMat = new THREE.MeshStandardMaterial({
        color: 0x0e1116,
        roughness: 0.42,
        metalness: 0.62,
      });
      sharedRedStrobeMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
      sharedBlueStrobeMat = new THREE.MeshBasicMaterial({ color: 0x00b0ff });
    }
    const bracket = new THREE.Mesh(sharedStrobeBracketGeo, sharedStrobeBracketMat!);
    bracket.position.set(0, heightM + 0.015, 0.12);
    const leftStrobe = new THREE.Mesh(sharedStrobeLampGeo!, sharedRedStrobeMat!);
    leftStrobe.position.set(-0.31, heightM + 0.07, 0.12);
    const rightStrobe = new THREE.Mesh(sharedStrobeLampGeo!, sharedBlueStrobeMat!);
    rightStrobe.position.set(0.31, heightM + 0.07, 0.12);
    mesh.add(bracket, leftStrobe, rightStrobe);
    policeStrobe = { left: leftStrobe, right: rightStrobe };
  }

  const driverMesh = skipDriver ? new THREE.Group() : buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(...spec.driverPos);
  if (!skipDriver) {
    mesh.add(driverMesh);
  }

  scene.add(mesh);

  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const baseSpeed = spec.baseSpeed + (id % 4) * 1.4;
  const halfHeight = Math.max(0.72, heightM * 0.48);
  const halfWidth = Math.max(0.86, widthM * 0.47);
  const halfLength = Math.max(1.85, lengthM * 0.485);

  const body = new CANNON.Body({
    mass: spec.massKg,
    shape: new CANNON.Box(new CANNON.Vec3(halfWidth, halfHeight, halfLength)),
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
    name: spec.name,
    mesh,
    driverMesh,
    hasDriver: true,
    wheels: [],
    body,
    paintMat: primaryPaintMat,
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
    hitRadius: Math.max(2.6, halfLength * 0.92),
    vehicleKind: spec.vehicleKind,
    turnGraceTimer: 0,
    policeStrobe,
  };
}
