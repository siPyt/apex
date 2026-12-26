import * as THREE from 'three';
import { VisibleChildrenGroup } from './cityInstanceVisibility';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getGroundHeightAt } from './worldLayout';
import { isMobileTouchGpu, PREFERRED_TEXTURE_ANISOTROPY } from './worldMaterials';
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

const trafficShapes = new Map<TripoVehiclePresetKey, THREE.BufferGeometry>();
const trafficPaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });

/** One shared, single-draw silhouette for each distant fleet model. */
function trafficShape(spec: TripoVehicleSpec): THREE.Group {
  const { key, targetHeightM: h } = spec;
  // Leave room for both hubs and bumpers inside the full model's footprint.
  const w = spec.targetWidthM - 0.14;
  const d = spec.targetLengthM - 0.12;
  let geometry = trafficShapes.get(key);
  if (!geometry) {
    const parts: THREE.BufferGeometry[] = [];
    const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
      const tint = new THREE.Color(color);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(geo.translate(x, y, z));
    };
    const bus = key.endsWith('bus');
    const paint = key === 'blue_city_bus' ? 0x216da7 : key === 'hyundai_i10' ? 0xb33e33 :
      key === 'mercedes_suv' || key === 'tofas_kartal' ? 0xbfc1bd : 0x202630;
    const radius = bus ? 0.52 : 0.34;
    const belt = h * (bus ? 0.49 : 0.61);
    const cabD = d * (bus ? 0.97 : 0.62);
    const cabZ = bus ? 0 : -d * 0.075;
    const roofD = cabD * (bus ? 1 : 0.71);
    const roofY = h - 0.09;
    const glassH = roofY - belt;
    const upper = new THREE.BoxGeometry(w * 0.96, glassH, cabD);
    const vertices = upper.attributes.position;
    // Sloped windscreens and a narrower roofline keep the outline at street distance.
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > 0) {
        vertices.setX(i, vertices.getX(i) * (bus ? 1 : 0.86));
        vertices.setZ(i, vertices.getZ(i) * roofD / cabD);
      }
    }
    upper.computeVertexNormals();
    add(new THREE.BoxGeometry(w, belt - 0.23, d), paint, 0, (belt + 0.23) / 2, 0);
    add(upper, 0x385665, 0, belt + glassH / 2, cabZ);
    add(new THREE.BoxGeometry(w * (bus ? 1 : 0.85), 0.12, roofD), paint, 0, h - 0.06, cabZ);
    const trim = bus ? 0xcfd8dd : 0x191e26;
    const pillars = bus ? 8 : 2;
    for (let i = 0; i < pillars; i++) {
      const z = cabZ + (i / (pillars - 1) - 0.5) * roofD * (bus ? 0.98 : 0.57);
      add(new THREE.BoxGeometry(w * 0.965, glassH, 0.105), trim, 0, belt + glassH / 2, z);
    }
    add(new THREE.BoxGeometry(w + 0.025, bus ? 0.26 : 0.052, d + 0.025),
      bus ? 0xebe4d8 : 0xb3bfcb, 0, belt * 0.86, 0);
    add(new THREE.BoxGeometry(w * 0.52, 0.24, 0.055), 0x10171e, 0, belt * 0.61, d / 2);
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(w * 0.19, 0.17, 0.06), 0xfff3ca, side * w * 0.37, belt * 0.6, d / 2);
      add(new THREE.BoxGeometry(w * 0.17, 0.22, 0.06), 0xe52523, side * w * 0.39, belt * 0.66, -d / 2);
      add(new THREE.BoxGeometry(w, 0.16, 0.12), 0x343e46, 0, 0.33, side * d / 2);
      for (const axle of [-1, 1]) {
        // Stand the tires proud of the body so they remain visible from the side.
        const z = axle * d * 0.32;
        add(new THREE.CylinderGeometry(radius, radius, 0.24, 10).rotateZ(Math.PI / 2),
          0x111418, side * (w / 2 - 0.071), radius, z);
        add(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, 0.04, 8).rotateZ(Math.PI / 2),
          0xb2bdc7, side * (w / 2 + 0.05), radius, z);
      }
    }
    geometry = mergeGeometries(parts);
    trafficShapes.set(key, geometry);
  }
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, trafficPaint));
  group.visible = false;
  return group;
}

export function distantArmoredVehicle(roofHeight: number): THREE.Group {
  const cruiser = TRIPO_VEHICLE_SPECS.swat_cruiser;
  const distant = trafficShape(cruiser);
  distant.scale.set(2.45 / cruiser.targetWidthM, roofHeight / cruiser.targetHeightM,
    6.55 / cruiser.targetLengthM);
  return distant;
}

export const TRIPO_VEHICLE_SPECS: Record<TripoVehiclePresetKey, TripoVehicleSpec> = {
  swat_cruiser: {
    key: 'swat_cruiser',
    name: 'VCPD SWAT Tactical Interceptor',
    vehicleKind: 'swat_cruiser',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.528 -> 2.86m / 5.42m) keeps tires & wheel arches 100% circular!
    targetWidthM: 2.42,
    targetHeightM: 2.86,
    targetLengthM: 5.42,
    modelYawRad: THREE.MathUtils.degToRad(36),
    massKg: 2450,
    baseSpeed: 21.5,
    sillOffsetY: 0.21,
    tailLightY: 1.16,
    hasPoliceStrobe: true,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
  },
  blue_city_bus: {
    key: 'blue_city_bus',
    name: 'Leonida Metro Transit Bus',
    vehicleKind: 'bus',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.393 -> 3.79m / 9.65m) keeps transit bus wheels 100% circular while fitting 3.5m lanes!
    targetWidthM: 2.58,
    targetHeightM: 3.79,
    targetLengthM: 9.65,
    modelYawRad: 0,
    massKg: 4350,
    baseSpeed: 16.8,
    sillOffsetY: 0.25,
    tailLightY: 1.24,
    hasPoliceStrobe: false,
    clearcoat: 0.76,
    clearcoatRoughness: 0.16,
  },
  rock_tour_bus: {
    key: 'rock_tour_bus',
    name: 'Vice Rock Band Tour Bus',
    vehicleKind: 'bus',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.408 -> 4.16m / 10.20m) keeps tour coach wheels 100% circular!
    targetWidthM: 2.60,
    targetHeightM: 4.16,
    targetLengthM: 10.20,
    modelYawRad: 0,
    massKg: 4650,
    baseSpeed: 17.8,
    sillOffsetY: 0.26,
    tailLightY: 1.28,
    hasPoliceStrobe: false,
    clearcoat: 0.86,
    clearcoatRoughness: 0.12,
  },
  mercedes_suv: {
    key: 'mercedes_suv',
    name: 'Mercedes GLE Luxury SUV',
    vehicleKind: 'suv',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.397 -> 2.19m / 5.52m)
    targetWidthM: 2.26,
    targetHeightM: 2.19,
    targetLengthM: 5.52,
    modelYawRad: 0,
    massKg: 1950,
    baseSpeed: 21.0,
    sillOffsetY: 0.20,
    tailLightY: 1.12,
    hasPoliceStrobe: false,
    clearcoat: 0.94,
    clearcoatRoughness: 0.07,
  },
  black_suv: {
    key: 'black_suv',
    name: 'Executive Tactical Black SUV',
    vehicleKind: 'suv',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.460 -> 2.52m / 5.48m)
    targetWidthM: 2.28,
    targetHeightM: 2.52,
    targetLengthM: 5.48,
    modelYawRad: 0,
    massKg: 2100,
    baseSpeed: 21.2,
    sillOffsetY: 0.21,
    tailLightY: 1.18,
    hasPoliceStrobe: false,
    clearcoat: 0.96,
    clearcoatRoughness: 0.06,
  },
  tofas_kartal: {
    key: 'tofas_kartal',
    name: 'Tofas Kartal Station Wagon',
    vehicleKind: 'sedan',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.391 -> 1.97m / 5.04m including roof rails)
    targetWidthM: 2.02,
    targetHeightM: 1.97,
    targetLengthM: 5.04,
    modelYawRad: 0,
    massKg: 1360,
    baseSpeed: 19.2,
    sillOffsetY: 0.16,
    tailLightY: 0.88,
    hasPoliceStrobe: false,
    clearcoat: 0.74,
    clearcoatRoughness: 0.16,
  },
  hyundai_i10: {
    key: 'hyundai_i10',
    name: 'Hyundai i10 City Hatchback',
    vehicleKind: 'compact',
    // True 1:1 Y-to-Z aspect (rawH/rawL = 0.4225 -> 1.88m / 4.45m)
    targetWidthM: 1.96,
    targetHeightM: 1.88,
    targetLengthM: 4.45,
    modelYawRad: -Math.PI / 2,
    massKg: 1120,
    baseSpeed: 19.8,
    sillOffsetY: 0.15,
    tailLightY: 0.88,
    hasPoliceStrobe: false,
    clearcoat: 0.88,
    clearcoatRoughness: 0.10,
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
let sharedTripoChromeMat: THREE.MeshStandardMaterial | null = null;
let sharedTripoPlateMat: THREE.MeshStandardMaterial | null = null;
let sharedTripoExhaustGeo: THREE.CylinderGeometry | null = null;

function ensureSharedLightAssets(): void {
  if (sharedLightUnitBox) return;
  sharedLightUnitBox = new THREE.BoxGeometry(1, 1, 1);
  sharedTurnAmberMat = new THREE.MeshBasicMaterial({ color: 0xffa800 });
  sharedHeadlightLensMat = new THREE.MeshBasicMaterial({ color: 0xf4f9ff });
  sharedHeadlightBeamGeo = new THREE.PlaneGeometry(3.6, 9.6);
  sharedHeadlightBeamGeo.rotateX(-Math.PI / 2);
  sharedTripoChromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.1,
    metalness: 0.95,
    envMapIntensity: 1.65,
  });
  sharedTripoPlateMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.34,
    metalness: 0.18,
  });
  sharedTripoExhaustGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.16, 12);
  sharedTripoExhaustGeo.rotateX(Math.PI / 2);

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
  rawMinY: number,
  rawMaxY: number,
): THREE.MeshPhysicalMaterial {
  const std = src instanceof THREE.MeshStandardMaterial ? src : null;
  const mobileGpu = isMobileTouchGpu();
  const boundsY = new THREE.Vector2(rawMinY, Math.max(rawMinY + 0.05, rawMaxY));
  const mat = new THREE.MeshPhysicalMaterial({
    color: std ? std.color.clone() : new THREE.Color(0xd8dde6),
    map: std?.map ?? null,
    normalMap: std?.normalMap ?? null,
    roughnessMap: std?.roughnessMap ?? null,
    metalnessMap: std?.metalnessMap ?? null,
    roughness: std
      ? Math.min(0.56, Math.max(mobileGpu ? 0.14 : 0.16, std.roughness * 0.85))
      : mobileGpu
        ? 0.22
        : 0.26,
    metalness: std ? Math.max(0.32, std.metalness) : 0.44,
    clearcoat: mobileGpu ? 0 : spec.clearcoat,
    clearcoatRoughness: spec.clearcoatRoughness,
    envMapIntensity: 1.66,
  });
  for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
    if (tex) tex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  }
  if (mat.normalMap) {
    mat.normalScale = new THREE.Vector2(1.4, 1.4);
  }
  mat.userData.baseRoughness = mat.roughness;
  mat.userData.baseMetalness = mat.metalness;
  mat.userData.baseClearcoat = mat.clearcoat;
  mat.customProgramCacheKey = () =>
    mobileGpu ? 'apex-tripo-vehicle-pbr-mobile-v3' : 'apex-tripo-vehicle-pbr-v3';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTvBoundsY = { value: boundsY };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTvLocalPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTvLocalPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec2 uTvBoundsY;
         varying vec3 vTvLocalPos;
         float gTvRubber = 0.0;
         float gTvGlass = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float tvH = clamp((vTvLocalPos.y - uTvBoundsY.x) / max(0.05, uTvBoundsY.y - uTvBoundsY.x), 0.0, 1.0);
         float tvLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
         float tvMaxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
         float tvMinC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
         float tvSat = tvMaxC - tvMinC;
         // Separate matte vulcanized rubber tires (lower dark neutral band) from glossy cabin glass (upper dark neutral band)
         gTvRubber = (1.0 - smoothstep(0.30, 0.40, tvH)) * (1.0 - smoothstep(0.14, 0.24, tvLuma)) * (1.0 - smoothstep(0.10, 0.18, tvSat));
         gTvGlass = smoothstep(0.46, 0.55, tvH) * (1.0 - smoothstep(0.86, 0.94, tvH))
           * (1.0 - smoothstep(0.18, 0.30, tvLuma)) * (1.0 - smoothstep(0.12, 0.22, tvSat));
         // Subtle lower-rocker road-bounce AO + crisp tinted glass depth
         float tvRockerAO = mix(0.84, 1.0, smoothstep(0.04, 0.26, tvH));
         diffuseColor.rgb *= mix(tvRockerAO, 1.0, gTvRubber);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.84, 0.98) + vec3(0.012, 0.022, 0.036), gTvGlass * 0.65);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(roughnessFactor, 0.86, gTvRubber);
         roughnessFactor = mix(roughnessFactor, 0.045, gTvGlass);
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         metalnessFactor = mix(metalnessFactor, 0.04, gTvRubber);
         metalnessFactor = mix(metalnessFactor, 0.18, gTvGlass);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         // Polynomial skylight rim glint & crisp cabin window sky reflection (GLSL ES 3.00 NaN-safe)
         float tvFres = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float tvFres3 = tvFres * tvFres * tvFres;
         reflectedLight.indirectSpecular += vec3(0.048, 0.064, 0.088) * tvFres3 * (1.0 - gTvRubber) * (1.0 + gTvGlass * 1.45);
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
  const mesh = new VisibleChildrenGroup();
  mesh.userData.isTripoVehicle = true;
  const chassisGroup = new VisibleChildrenGroup();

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

  const mobileGpu = isMobileTouchGpu();
  let primaryPaintMat: THREE.MeshPhysicalMaterial | null = null;
  let primaryShadowSet = false;
  modelClone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      // On mobile/tablet GPUs, cast sun shadows from the primary hull mesh (+ ground contact AO) while skipping secondary sub-meshes
      obj.castShadow = !mobileGpu || !primaryShadowSet;
      primaryShadowSet = true;
      obj.receiveShadow = !mobileGpu;
      const baseMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const enhanced = enhanceBakedVehicleMaterial(baseMat, spec, rawBox.min.y, rawBox.max.y);
      obj.material = enhanced;
      if (!primaryPaintMat) primaryPaintMat = enhanced;
    }
  });
  primaryPaintMat ??= new THREE.MeshPhysicalMaterial({
    color: 0x202630,
    roughness: 0.36,
    metalness: 0.42,
    clearcoat: mobileGpu ? 0 : spec.clearcoat,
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
  const distant = trafficShape(spec);
  chassisGroup.add(distant);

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
    tailGlow.scale.set(widthM * 0.14, 0.06, 0.02);
    chassisGroup.add(tailGlow);

    // Flush xenon DRL headlight lenses tucked strictly inside front bumper contour
    const headY = spec.tailLightY * 0.86;
    const headLens = new THREE.Mesh(sharedLightUnitBox!, sharedHeadlightLensMat!);
    headLens.position.set(side * (widthM * 0.31), headY, lengthM * 0.478);
    headLens.scale.set(widthM * 0.12, 0.048, 0.018);
    chassisGroup.add(headLens);

    // Dual brushed-chrome exhaust tailpipes tucked beneath rear valence (strictly inside ±lengthM * 0.48)
    if (spec.vehicleKind !== 'bus' || side === -1) {
      const exhaust = new THREE.Mesh(sharedTripoExhaustGeo!, sharedTripoChromeMat!);
      exhaust.position.set(side * (widthM * 0.27), spec.sillOffsetY + 0.08, -lengthM * 0.472);
      chassisGroup.add(exhaust);
    }
  }

  // Recessed front & rear Leonida stamped license plates + chrome trim bar (strictly flush within ±lengthM * 0.484)
  const frontPlate = new THREE.Mesh(sharedLightUnitBox!, sharedTripoPlateMat!);
  frontPlate.position.set(0, spec.sillOffsetY + 0.20, lengthM * 0.482);
  frontPlate.scale.set(0.34, 0.14, 0.016);
  const rearPlate = new THREE.Mesh(sharedLightUnitBox!, sharedTripoPlateMat!);
  rearPlate.position.set(0, spec.tailLightY * 0.72, -lengthM * 0.482);
  rearPlate.scale.set(0.34, 0.14, 0.016);
  chassisGroup.add(frontPlate, rearPlate);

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
    bracket.position.set(0, heightM + 0.018, 0.14);
    const leftStrobe = new THREE.Mesh(sharedStrobeLampGeo!, sharedRedStrobeMat!);
    leftStrobe.position.set(-0.32, heightM + 0.075, 0.14);
    const rightStrobe = new THREE.Mesh(sharedStrobeLampGeo!, sharedBlueStrobeMat!);
    rightStrobe.position.set(0.32, heightM + 0.075, 0.14);
    // Tactical grille red/blue flashers & twin roof radio whip antennas (kept strictly inside ±lengthM * 0.482)
    const grilleRed = new THREE.Mesh(sharedLightUnitBox!, sharedRedStrobeMat!);
    grilleRed.position.set(-0.24, spec.sillOffsetY + 0.56, lengthM * 0.481);
    grilleRed.scale.set(0.14, 0.055, 0.02);
    const grilleBlue = new THREE.Mesh(sharedLightUnitBox!, sharedBlueStrobeMat!);
    grilleBlue.position.set(0.24, spec.sillOffsetY + 0.56, lengthM * 0.481);
    grilleBlue.scale.set(0.14, 0.055, 0.02);
    for (const antX of [-0.42, 0.42]) {
      const ant = new THREE.Mesh(sharedLightUnitBox!, sharedStrobeBracketMat!);
      ant.position.set(antX, heightM + 0.22, -lengthM * 0.22);
      ant.scale.set(0.025, 0.42, 0.025);
      chassisGroup.add(ant);
    }
    chassisGroup.add(bracket, leftStrobe, rightStrobe, grilleRed, grilleBlue);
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
    trafficLod: { full: modelClone, distant },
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
