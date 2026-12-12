import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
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
  /** Exact real-world width (X), height (Y), and length (+Z) so every vehicle fits cleanly inside a 3.5m Leonida traffic lane! */
  targetWidthM: number;
  targetHeightM: number;
  targetLengthM: number;
  /** Y rotation (radians) turning raw GLB forward axis onto +Z. */
  modelYawRad: number;
  massKg: number;
  baseSpeed: number;
  sillOffsetY: number;
  tailLightY: number;
  hasPoliceStrobe: boolean;
  clearcoat: number;
  clearcoatRoughness: number;
}

export const TRIPO_VEHICLE_SPECS: Record<TripoVehiclePresetKey, TripoVehicleSpec> = {
  swat_cruiser: {
    key: 'swat_cruiser',
    name: 'VCPD SWAT Tactical Interceptor',
    vehicleKind: 'swat_cruiser',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.528 -> 2.49m / 4.72m) keeps tires & wheel arches 100% circular!
    targetWidthM: 2.22,
    targetHeightM: 2.49,
    targetLengthM: 4.72,
    modelYawRad: THREE.MathUtils.degToRad(36),
    massKg: 2450,
    baseSpeed: 21.5,
    sillOffsetY: 0.18,
    tailLightY: 1.02,
    hasPoliceStrobe: true,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22,
  },
  blue_city_bus: {
    key: 'blue_city_bus',
    name: 'Leonida Metro Transit Bus',
    vehicleKind: 'bus',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.393 -> 3.16m / 8.05m) keeps transit bus wheels 100% circular while fitting 3.5m lanes!
    targetWidthM: 2.56,
    targetHeightM: 3.16,
    targetLengthM: 8.05,
    modelYawRad: 0,
    massKg: 4350,
    baseSpeed: 16.8,
    sillOffsetY: 0.22,
    tailLightY: 1.06,
    hasPoliceStrobe: false,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  },
  rock_tour_bus: {
    key: 'rock_tour_bus',
    name: 'Vice Rock Band Tour Bus',
    vehicleKind: 'bus',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.408 -> 3.46m / 8.48m) keeps tour coach wheels 100% circular!
    targetWidthM: 2.58,
    targetHeightM: 3.46,
    targetLengthM: 8.48,
    modelYawRad: 0,
    massKg: 4650,
    baseSpeed: 17.8,
    sillOffsetY: 0.22,
    tailLightY: 1.10,
    hasPoliceStrobe: false,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  },
  mercedes_suv: {
    key: 'mercedes_suv',
    name: 'Mercedes GLE Luxury SUV',
    vehicleKind: 'suv',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.397 -> 1.88m / 4.74m)
    targetWidthM: 2.06,
    targetHeightM: 1.88,
    targetLengthM: 4.74,
    modelYawRad: 0,
    massKg: 1950,
    baseSpeed: 21.0,
    sillOffsetY: 0.17,
    tailLightY: 0.96,
    hasPoliceStrobe: false,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
  },
  black_suv: {
    key: 'black_suv',
    name: 'Executive Tactical Black SUV',
    vehicleKind: 'suv',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.460 -> 2.12m / 4.61m)
    targetWidthM: 2.10,
    targetHeightM: 2.12,
    targetLengthM: 4.61,
    modelYawRad: 0,
    massKg: 2100,
    baseSpeed: 21.2,
    sillOffsetY: 0.18,
    tailLightY: 1.02,
    hasPoliceStrobe: false,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  },
  tofas_kartal: {
    key: 'tofas_kartal',
    name: 'Tofas Kartal Station Wagon',
    vehicleKind: 'sedan',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.391 -> 1.68m / 4.30m including roof rails)
    targetWidthM: 1.78,
    targetHeightM: 1.68,
    targetLengthM: 4.30,
    modelYawRad: 0,
    massKg: 1360,
    baseSpeed: 19.2,
    sillOffsetY: 0.14,
    tailLightY: 0.76,
    hasPoliceStrobe: false,
    clearcoat: 0.68,
    clearcoatRoughness: 0.20,
  },
  hyundai_i10: {
    key: 'hyundai_i10',
    name: 'Hyundai i10 City Hatchback',
    vehicleKind: 'compact',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.423 -> 1.58m / 3.74m)
    targetWidthM: 1.74,
    targetHeightM: 1.58,
    targetLengthM: 3.74,
    modelYawRad: -Math.PI / 2,
    massKg: 1120,
    baseSpeed: 19.8,
    sillOffsetY: 0.13,
    tailLightY: 0.76,
    hasPoliceStrobe: false,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  },
};

let sharedTripoVehicleAOMat: THREE.MeshBasicMaterial | null = null;
const aoPlaneCache = new Map<string, THREE.PlaneGeometry>();
let sharedLightUnitBox: THREE.BoxGeometry | null = null;
let sharedTurnAmberMat: THREE.MeshBasicMaterial | null = null;
let sharedHeadlightLensMat: THREE.MeshBasicMaterial | null = null;
let sharedHeadlightBeamGeo: THREE.PlaneGeometry | null = null;
let sharedHeadlightBeamMat: THREE.MeshBasicMaterial | null = null;
let sharedStrobeBracketGeo: THREE.BoxGeometry | null = null;
let sharedStrobeLampGeo: THREE.BoxGeometry | null = null;
let sharedStrobeBracketMat: THREE.MeshStandardMaterial | null = null;
let sharedRedStrobeMat: THREE.MeshBasicMaterial | null = null;
let sharedBlueStrobeMat: THREE.MeshBasicMaterial | null = null;

function ensureSharedLightAssets(): void {
  if (sharedLightUnitBox) return;
  sharedLightUnitBox = new THREE.BoxGeometry(1, 1, 1);
  sharedTurnAmberMat = new THREE.MeshBasicMaterial({ color: 0xffa800 });
  sharedHeadlightLensMat = new THREE.MeshBasicMaterial({ color: 0xfff8e7 });
  sharedHeadlightBeamGeo = new THREE.PlaneGeometry(3.2, 8.6);
  sharedHeadlightBeamGeo.rotateX(-Math.PI / 2);

  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0, 'rgba(255, 248, 225, 0.34)');
    g.addColorStop(0.55, 'rgba(255, 244, 214, 0.12)');
    g.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(42, 256);
    ctx.lineTo(86, 256);
    ctx.lineTo(124, 0);
    ctx.lineTo(4, 0);
    ctx.closePath();
    ctx.fill();
  }
  sharedHeadlightBeamMat = new THREE.MeshBasicMaterial({
    map: ctx ? new THREE.CanvasTexture(c) : null,
    transparent: true,
    opacity: ctx ? 0.85 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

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
  mat.userData.baseRoughness = mat.roughness;
  mat.userData.baseMetalness = mat.metalness;
  mat.userData.baseClearcoat = mat.clearcoat;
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
 * Spawns any of the 7 baked-PBR Tripo3D street/tactical vehicles with true human-scale lane fit,
 * `chassisGroup` braking/cornering suspension, reactive brake lights, turn signals, night headlight
 * cones, driveability (`[V]` / Touch `DRIVE`), and APEX lifting (`[E]` / Touch `LIFT CAR`).
 */
export function spawnTripoWorldVehicle(
  id: number,
  presetKey: TripoVehiclePresetKey,
  vehicleGltf: GLTF,
  _readyPlayerGltf: GLTF,
  x: number,
  z: number,
  driveAxis: 'x' | 'z',
  laneCoord: number,
  driveDir: number,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  _skipDriver = false,
  roadCoord?: number,
  laneIndex: 0 | 1 = 0,
): WorldVehicle {
  ensureSharedLightAssets();
  const spec = TRIPO_VEHICLE_SPECS[presetKey];
  const mesh = new THREE.Group();
  mesh.userData.isTripoVehicle = true;
  const chassisGroup = new THREE.Group();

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
  const rawW = Math.max(0.08, rawBox.max.x - rawBox.min.x);
  const rawH = Math.max(0.08, rawBox.max.y - rawBox.min.y);
  const rawL = Math.max(0.08, rawBox.max.z - rawBox.min.z);

  // Calibrate X/Y/Z independently to authentic automotive metric dimensions so buses & SUVs
  // never exceed a 3.5m Leonida traffic lane or tower out of human scale!
  modelClone.scale.set(
    spec.targetWidthM / rawW,
    spec.targetHeightM / rawH,
    spec.targetLengthM / rawL,
  );
  modelClone.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(modelClone);
  const centerX = (scaledBox.min.x + scaledBox.max.x) * 0.5;
  const centerZ = (scaledBox.min.z + scaledBox.max.z) * 0.5;
  if (Number.isFinite(scaledBox.min.y)) {
    modelClone.position.set(-centerX, -scaledBox.min.y, -centerZ);
  }

  const widthM = spec.targetWidthM;
  const heightM = spec.targetHeightM;
  const lengthM = spec.targetLengthM;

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

  const aoKey = `${widthM.toFixed(2)}x${lengthM.toFixed(2)}`;
  let aoGeo = aoPlaneCache.get(aoKey);
  if (!aoGeo) {
    aoGeo = new THREE.PlaneGeometry(widthM * 1.12, lengthM * 1.05);
    aoGeo.rotateX(-Math.PI / 2);
    aoPlaneCache.set(aoKey, aoGeo);
  }
  const aoMesh = new THREE.Mesh(aoGeo, getVehicleAOMat());
  aoMesh.position.y = 0.032;
  mesh.add(aoMesh);

  chassisGroup.add(modelClone);

  // Keep baked PBR headlights/taillights clean (no tacky protruding BoxGeometry blocks over curved fenders!);
  // provide thin recessed brake/turn meshes tucked slightly inside rear bumper contour for reactive traffic cues.
  const taillightMat = new THREE.MeshBasicMaterial({
    color: 0x680b18,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const tailGlow = new THREE.Mesh(sharedLightUnitBox!, taillightMat);
    tailGlow.position.set(side * (widthM * 0.30), spec.tailLightY, -lengthM * 0.482);
    tailGlow.scale.set(widthM * 0.14, 0.055, 0.02);
    chassisGroup.add(tailGlow);
  }
  void sharedHeadlightLensMat;

  const leftSignalMesh = new THREE.Mesh(sharedLightUnitBox!, sharedTurnAmberMat!);
  leftSignalMesh.position.set(widthM * 0.36, spec.tailLightY, -lengthM * 0.482);
  leftSignalMesh.scale.set(0.07, 0.055, 0.02);
  leftSignalMesh.visible = false;
  const rightSignalMesh = new THREE.Mesh(sharedLightUnitBox!, sharedTurnAmberMat!);
  rightSignalMesh.position.set(-widthM * 0.36, spec.tailLightY, -lengthM * 0.482);
  rightSignalMesh.scale.set(0.07, 0.055, 0.02);
  rightSignalMesh.visible = false;
  chassisGroup.add(leftSignalMesh, rightSignalMesh);

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (spec.hasPoliceStrobe) {
    if (!sharedStrobeBracketGeo) {
      sharedStrobeBracketGeo = new THREE.BoxGeometry(1.12, 0.055, 0.24);
      sharedStrobeLampGeo = new THREE.BoxGeometry(0.48, 0.095, 0.19);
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
    leftStrobe.position.set(-0.29, heightM + 0.07, 0.12);
    const rightStrobe = new THREE.Mesh(sharedStrobeLampGeo!, sharedBlueStrobeMat!);
    rightStrobe.position.set(0.29, heightM + 0.07, 0.12);
    chassisGroup.add(bracket, leftStrobe, rightStrobe);
    policeStrobe = { left: leftStrobe, right: rightStrobe };
  }

  mesh.add(chassisGroup);

  const headlightBeam = new THREE.Mesh(sharedHeadlightBeamGeo!, sharedHeadlightBeamMat!);
  headlightBeam.position.set(0, 0.055, lengthM * 0.5 + 4.25);
  headlightBeam.visible = false;
  mesh.add(headlightBeam);

  // Tripo vehicle meshes have solid baked opaque windows — keep driver container empty so no
  // head or shoulder ever clips through a lower sedan/hatchback roof!
  const driverMesh = new THREE.Group();

  scene.add(mesh);

  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const baseSpeed = spec.baseSpeed + (id % 4) * 1.3;
  const halfWidth = widthM * 0.5;
  const halfHeight = heightM * 0.5;
  const halfLength = lengthM * 0.5;

  const body = new CANNON.Body({
    mass: spec.massKg,
    shape: new CANNON.Box(new CANNON.Vec3(halfWidth, halfHeight, halfLength)),
    position: new CANNON.Vec3(x, groundY + halfHeight + 0.04, z),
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
    chassisGroup,
    taillightMat,
    headlightBeam,
    leftSignalMesh,
    rightSignalMesh,
    suspPitch: 0,
    suspRoll: 0,
    steerAngle: 0,
    lastSpeed: baseSpeed,
    hp: 100,
    smokeCooldown: 0,
    sillOffsetY: spec.sillOffsetY,
    halfHeight,
    hitRadius: Math.max(2.4, halfLength * 0.92),
    vehicleKind: spec.vehicleKind,
    turnGraceTimer: 0,
    policeStrobe,
  };
}
