import { createStorefrontGlass, towerSign } from './storefront';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LoadedGameGLBs } from '../glbAssetLoader';
import type { BuildingCollider } from '../viceCityWorld';
import { sharedCityNightGlowUniform } from './worldMaterials';

export type TripoBuildingAssetKind =
  | { type: 'glass'; index: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 }
  | { type: 'pizza' }
  | { type: 'lodge1' }
  | { type: 'lodge2' };

export interface TripoBuildingPlotSpec {
  id: string;
  bx: number;
  bz: number;
  asset: TripoBuildingAssetKind;
  /** Max horizontal footprint span (metres) inside the 42m x 42m block pad. */
  targetSpanM: number;
  /** Optional explicit human-scale target height (metres) for 1–2 story restaurants & pavilions. */
  targetHeightM?: number;
  /** Optional vertical stretch multiplier for tall glass skyscrapers. */
  heightScale?: number;
  /** Yaw (radians) turning the model's highest-detail front entrance toward the primary avenue. */
  yawRad: number;
  /** Local forecourt direction (`[-1|0|1, -1|0|1]`) where outdoor café patio / plaza tables face the street. */
  forecourtDir?: [number, number];
}

/**
 * 15 curated Downtown, Brickell, Bayfront & Ocean-side city block centers (`40 + 80*k`),
 * oriented so every building's sculpted front entrance faces the nearest main avenue,
 * and verified 100% free of signature landmarks, parks, highway corridors, and walk-in test doors.
 */
export const TRIPO_BUILDING_PLOTS: readonly TripoBuildingPlotSpec[] = [
  // Colossal Downtown, Brickell & Bayfront Glass Skyscrapers (174m–264m atop 9.2m granite/bronze colonnade podiums) + Full-Scale Flagship Restaurants (19.6m–22.4m)
  { id: 'downtown-glass-supertall-se', bx: 40, bz: 120, asset: { type: 'glass', index: 4 }, targetSpanM: 40.6, targetHeightM: 256, heightScale: 1.52, yawRad: Math.PI },
  { id: 'bayfront-glass-tower-ne', bx: 120, bz: -120, asset: { type: 'glass', index: 6 }, targetSpanM: 39.6, targetHeightM: 218, heightScale: 1.48, yawRad: 0 },
  { id: 'midtown-glass-tower-nnw', bx: -40, bz: -200, asset: { type: 'glass', index: 8 }, targetSpanM: 40.4, targetHeightM: 196, heightScale: 1.46, yawRad: Math.PI },
  { id: 'brickell-glass-center', bx: 120, bz: 200, asset: { type: 'glass', index: 1 }, targetSpanM: 40.8, targetHeightM: 242, heightScale: 1.54, yawRad: Math.PI },
  { id: 'oceanside-pizza-restaurant', bx: 200, bz: 120, asset: { type: 'pizza' }, targetSpanM: 36.8, targetHeightM: 19.6, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'southbeach-lodge-restaurant', bx: 200, bz: 200, asset: { type: 'lodge1' }, targetSpanM: 37.6, targetHeightM: 22.4, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'bayfront-lodge-bistro', bx: 200, bz: -40, asset: { type: 'lodge2' }, targetSpanM: 37.2, targetHeightM: 21.2, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'south-downtown-glass-hq', bx: 40, bz: 280, asset: { type: 'glass', index: 7 }, targetSpanM: 40.6, targetHeightM: 212, heightScale: 1.5, yawRad: 0 },
  { id: 'south-atrium-glass-tower', bx: -40, bz: 280, asset: { type: 'glass', index: 2 }, targetSpanM: 40.4, targetHeightM: 188, heightScale: 1.48, yawRad: 0 },
  { id: 'brickell-glass-plaza', bx: 120, bz: 280, asset: { type: 'glass', index: 5 }, targetSpanM: 40.6, targetHeightM: 198, heightScale: 1.52, yawRad: Math.PI / 2 },
  { id: 'north-curtainwall-tower', bx: 120, bz: -280, asset: { type: 'glass', index: 3 }, targetSpanM: 40.4, targetHeightM: 264, heightScale: 1.78, yawRad: -Math.PI / 2 },
  { id: 'north-glass-pavilion', bx: 40, bz: -280, asset: { type: 'glass', index: 0 }, targetSpanM: 40.6, targetHeightM: 174, heightScale: 1.45, yawRad: Math.PI },
  { id: 'north-midtown-glass-spire', bx: -40, bz: -280, asset: { type: 'glass', index: 4 }, targetSpanM: 40.4, targetHeightM: 228, heightScale: 1.56, yawRad: 0 },
  { id: 'south-ocean-pizzeria', bx: 200, bz: 280, asset: { type: 'pizza' }, targetSpanM: 36.8, targetHeightM: 19.6, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'north-bayfront-glass-spire', bx: 200, bz: -280, asset: { type: 'glass', index: 6 }, targetSpanM: 39.6, targetHeightM: 206, heightScale: 1.52, yawRad: 0 },
];

const RESERVED_TRIPO_BLOCKS = new Set<string>(
  TRIPO_BUILDING_PLOTS.map((p) => `${p.bx}:${p.bz}`),
);

export function isTripoReservedBuildingBlock(bx: number, bz: number): boolean {
  return RESERVED_TRIPO_BLOCKS.has(`${bx}:${bz}`);
}

let sharedUntexturedCurtainGlassMat: THREE.MeshStandardMaterial | null = null;
let sharedPlazaGeos: {
  unitBox: THREE.BoxGeometry;
  graniteApron: THREE.BoxGeometry;
  terraceApron: THREE.BoxGeometry;
  bollard: THREE.CylinderGeometry;
  bollardCap: THREE.CylinderGeometry;
  tableTop: THREE.CylinderGeometry;
  tablePedestal: THREE.CylinderGeometry;
  chairSeat: THREE.BoxGeometry;
  chairBack: THREE.BoxGeometry;
  umbrellaPole: THREE.CylinderGeometry;
  umbrellaCanopy: THREE.ConeGeometry;
  planterBox: THREE.BoxGeometry;
  planterHedge: THREE.BoxGeometry;
  bistroPost: THREE.CylinderGeometry;
  bistroBulb: THREE.SphereGeometry;
  lobbyCanopy: THREE.BoxGeometry;
  lobbyCanopyGlow: THREE.BoxGeometry;
  lobbyColumn: THREE.CylinderGeometry;
  podiumGlassBay: THREE.BoxGeometry;
  spireMast: THREE.CylinderGeometry;
  beaconBulb: THREE.SphereGeometry;
  hostPodium: THREE.BoxGeometry;
  hostMenuGlow: THREE.BoxGeometry;
} | null = null;

let sharedPlazaMats: {
  granite: THREE.MeshStandardMaterial;
  bronzeMetal: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  tableWhite: THREE.MeshStandardMaterial;
  umbrellaRed: THREE.MeshStandardMaterial;
  umbrellaCream: THREE.MeshStandardMaterial;
  umbrellaNavy: THREE.MeshStandardMaterial;
  planterStone: THREE.MeshStandardMaterial;
  hedgeGreen: THREE.MeshStandardMaterial;
  warmLantern: THREE.MeshBasicMaterial;
  displayGlass: THREE.MeshStandardMaterial;
  lobbyGlass: THREE.MeshStandardMaterial;
  beaconRed: THREE.MeshBasicMaterial;
} | null = null;

function ensurePlazaAssets(): void {
  if (sharedPlazaGeos && sharedPlazaMats) return;
  sharedPlazaGeos = {
    unitBox: new THREE.BoxGeometry(1, 1, 1),
    graniteApron: new THREE.BoxGeometry(41.6, 0.22, 41.6),
    terraceApron: new THREE.BoxGeometry(41.2, 0.16, 41.2),
    bollard: new THREE.CylinderGeometry(0.12, 0.13, 0.96, 10),
    bollardCap: new THREE.CylinderGeometry(0.125, 0.125, 0.12, 10),
    tableTop: new THREE.CylinderGeometry(0.76, 0.76, 0.05, 14),
    tablePedestal: new THREE.CylinderGeometry(0.09, 0.24, 0.78, 8),
    chairSeat: new THREE.BoxGeometry(0.44, 0.44, 0.44),
    chairBack: new THREE.BoxGeometry(0.44, 0.42, 0.07),
    umbrellaPole: new THREE.CylinderGeometry(0.04, 0.04, 2.48, 6),
    umbrellaCanopy: new THREE.ConeGeometry(1.72, 0.56, 10),
    planterBox: new THREE.BoxGeometry(5.6, 0.62, 0.86),
    planterHedge: new THREE.BoxGeometry(5.3, 0.56, 0.68),
    bistroPost: new THREE.CylinderGeometry(0.055, 0.075, 3.5, 8),
    bistroBulb: new THREE.SphereGeometry(0.17, 8, 6),
    lobbyCanopy: new THREE.BoxGeometry(15.2, 0.54, 3.2),
    lobbyCanopyGlow: new THREE.BoxGeometry(13.8, 0.1, 2.5),
    lobbyColumn: new THREE.CylinderGeometry(0.32, 0.36, 7.1, 12),
    podiumGlassBay: new THREE.BoxGeometry(5.4, 6.8, 0.16),
    spireMast: new THREE.CylinderGeometry(0.12, 0.34, 18.5, 10),
    beaconBulb: new THREE.SphereGeometry(0.34, 8, 6),
    hostPodium: new THREE.BoxGeometry(0.78, 1.22, 0.6),
    hostMenuGlow: new THREE.BoxGeometry(0.58, 0.44, 0.06),
  };
  sharedPlazaMats = {
    granite: new THREE.MeshStandardMaterial({ color: 0xaba399, roughness: 0.62, metalness: 0.06 }),
    bronzeMetal: new THREE.MeshStandardMaterial({ color: 0x544e44, roughness: 0.38, metalness: 0.48 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0x9b7e67, roughness: 0.72, metalness: 0.05 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa4b4, roughness: 0.24, metalness: 0.86 }),
    tableWhite: new THREE.MeshStandardMaterial({ color: 0xf3f1eb, roughness: 0.42 }),
    umbrellaRed: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.7 }),
    umbrellaCream: new THREE.MeshStandardMaterial({ color: 0xe7dec8, roughness: 0.72 }),
    umbrellaNavy: new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.7 }),
    planterStone: new THREE.MeshStandardMaterial({ color: 0x736f67, roughness: 0.8 }),
    hedgeGreen: new THREE.MeshStandardMaterial({ color: 0x2d5e35, roughness: 0.84 }),
    warmLantern: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }),
    lobbyGlass: createStorefrontGlass(true),
    displayGlass: createStorefrontGlass(false),
    beaconRed: new THREE.MeshBasicMaterial({ color: 0xff2626 }),
  };
}

/** Project mullions in meters so vertically scaled towers keep a consistent floor height. */
function getCurtainWallGlassMaterial(): THREE.MeshStandardMaterial {
  if (sharedUntexturedCurtainGlassMat) return sharedUntexturedCurtainGlassMat;
  const mat = new THREE.MeshStandardMaterial({
    color: 0x467498,
    roughness: 0.11,
    metalness: 0.38,
    envMapIntensity: 1.1,
  });
  mat.customProgramCacheKey = () => 'apex-curtainwall-glass-v4';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwWorld;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 cwWp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           cwWp = instanceMatrix * cwWp;
         #endif
         vCwWorld = (modelMatrix * cwWp).xyz;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vCwWorld;\nuniform float uNightGlow;\nvec3 gCwWinEmissive;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 grid = vec2((vCwWorld.x + vCwWorld.z) / 2.85, (vCwWorld.y - 9.2) / 3.8);
         vec2 uv = fract(grid);
         vec2 filterWidth = max(vec2(.002), 0.55 * fwidth(grid));
         vec2 edge = abs(uv - .5);
         vec2 frames = smoothstep(vec2(.474,.456) - filterWidth, vec2(.474,.456) + filterWidth, edge);
         float frame = max(frames.x, frames.y);
         float shade = smoothstep(.77 - filterWidth.y, .77 + filterWidth.y, uv.y);
         float seed = fract(sin(dot(floor(grid), vec2(17.17, 43.11))) * 43758.54);
         float facing = abs(normalize(vViewPosition).x);
         float reflectSky = smoothstep(12., 140., vCwWorld.y);
         vec3 glassTint = mix(vec3(.046,.115,.168), vec3(.22,.42,.55), reflectSky);
         glassTint *= (.72 + seed * .3 + .18 * facing) * (1. - shade * .58);
         float metal = .5 + .22 * step(.5, uv.x);
         diffuseColor.rgb = mix(glassTint, vec3(.44,.52,.57) * metal, frame);
         float occupied = smoothstep(.58,.64,seed) * (1. - shade) * (1. - frame);
         vec3 office = mix(vec3(.93,.64,.35), vec3(.56,.74,.88), step(.84, seed));
         gCwWinEmissive = office * occupied * (.64 + .36 * uv.y);
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance += gCwWinEmissive * mix(0.01, 0.84, clamp(uNightGlow, 0.0, 1.0));
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float cwFres = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float cwFres3 = cwFres * cwFres * cwFres;
         reflectedLight.indirectSpecular += vec3(0.10, 0.16, 0.23) * cwFres3;
        `,
      );
  };
  sharedUntexturedCurtainGlassMat = mat;
  return mat;
}

function resolvePlotGltf(glbs: LoadedGameGLBs, asset: TripoBuildingAssetKind): GLTF | null {
  if (asset.type === 'glass') {
    const exact = glbs.glassBuildings[asset.index];
    if (exact) return exact;
    const loadedGlass = glbs.glassBuildings.filter((g): g is GLTF => g !== null);
    return loadedGlass.length > 0 ? loadedGlass[asset.index % loadedGlass.length] : null;
  }
  if (asset.type === 'pizza') {
    return glbs.pizzaRestaurantTripo ?? glbs.lodgeRestaurant1Tripo ?? glbs.lodgeRestaurant2Tripo;
  }
  if (asset.type === 'lodge1') {
    return glbs.lodgeRestaurant1Tripo ?? glbs.pizzaRestaurantTripo ?? glbs.lodgeRestaurant2Tripo;
  }
  return glbs.lodgeRestaurant2Tripo ?? glbs.pizzaRestaurantTripo ?? glbs.lodgeRestaurant1Tripo;
}

const enhancedMatCache = new WeakMap<THREE.Material, THREE.Material>();
const rawGltfBoxCache = new WeakMap<THREE.Object3D, THREE.Box3>();

function getCachedRawSceneBox(sceneRoot: THREE.Object3D): THREE.Box3 {
  let box = rawGltfBoxCache.get(sceneRoot);
  if (!box) {
    sceneRoot.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(sceneRoot);
    rawGltfBoxCache.set(sceneRoot, box);
  }
  return box;
}

/** Batch repeated static fixtures within one block, keeping culling local to the block. */
function batchPlazaFixtures(root: THREE.Group): void {
  const batches = new Map<string, THREE.Mesh[]>();
  for (const mesh of root.children) {
    if (!(mesh instanceof THREE.Mesh) || mesh.children.length || mesh.material.transparent) continue;
    const key = [mesh.geometry.id, mesh.material.id, mesh.castShadow, mesh.receiveShadow].join('/');
    const parts = batches.get(key);
    if (parts) parts.push(mesh);
    else batches.set(key, [mesh]);
  }
  for (const parts of batches.values()) {
    if (parts.length < 3) continue;
    const [first] = parts;
    const batch = new THREE.InstancedMesh(first.geometry, first.material, parts.length);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    parts.forEach((part, index) => {
      part.updateMatrix();
      batch.setMatrixAt(index, part.matrix);
    });
    root.remove(...parts);
    root.add(batch);
  }
}

/** Use stepped glass volumes on lightweight builds. The footprint and height
 * come from the same model as the physics body, lift and roof landing. */
function buildSteppedTower(root: THREE.Group, variant: number, w: number, d: number, base: number, h: number) {
  const glass = getCurtainWallGlassMaterial();
  const trim = sharedPlazaMats!.bronzeMetal;
  const stone = sharedPlazaMats!.granite;
  const cross = variant % 2 === 1;
  const span = cross ? d : w, depth = cross ? w : d;
  function volume(mat: THREE.Material, x: number, y: number, z: number, width: number, height: number, length: number) {
    const part = new THREE.Mesh(sharedPlazaGeos!.unitBox, mat);
    part.position.set(cross ? z : x, base + y, cross ? x : z);
    part.scale.set(cross ? length : width, height, cross ? width : length);
    part.receiveShadow = true;
    root.add(part);
  }
  // A recessed core, two street wings and recessed mechanical bands.
  const core = span * (0.57 + 0.055 * (variant % 4));
  const wing = (span - core) / 2;
  volume(glass, 0, h / 2, 0, core, h, depth);
  for (const side of [-1, 1]) {
    const x = side * (core + wing) / 2;
    const height = Math.floor((0.63 + 0.07 * ((variant + side + 2) % 5)) * h / 3.8) * 3.8;
    const length = depth * (variant % 3 === 0 ? 0.86 : 0.72);
    volume(glass, x, height / 2, 0, wing, height, length);
    volume(stone, x, height, 0, wing + 0.3, 0.65, length + 0.65);
    for (const face of [-1, 1]) {
      volume(stone, side * (core / 2 - 0.16), h / 2, face * depth / 2, 0.38, h, 0.4);
      volume(trim, x, height * 0.5, face * length / 2, wing, 0.64, 0.25);
    }
  }
  for (let level = 11 + variant % 6; level * 3.8 < h; level += 12) {
    volume(trim, 0, level * 3.8, 0, core + 0.24, 0.76, depth + 0.32);
  }
}

/**
 * Spawns one reserved Tripo3D skyscraper or human-scale restaurant block with a seamless plaza/patio
 * apron, outdoor café seating (on restaurants), perimeter bollards/planters, and solid colliders.
 * Can be called one plot per frame from `pendingSpawnQueue` for zero-hitch streaming!
 */
export function spawnSingleTripoBuildingPlot(
  plot: TripoBuildingPlotSpec,
  glbs: LoadedGameGLBs,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  getGroundHeightAt: (x: number, z: number, currentY?: number) => number,
  registerCollider: (b: BuildingCollider) => void,
  lightweight = false,
): THREE.Group | null {
  const gltf = resolvePlotGltf(glbs, plot.asset);
  if (!gltf) return null;
  ensurePlazaAssets();

  const srcBox = getCachedRawSceneBox(gltf.scene);
  const srcW = srcBox.max.x - srcBox.min.x;
  const srcH = srcBox.max.y - srcBox.min.y;
  const srcD = srcBox.max.z - srcBox.min.z;
  if (srcW <= 1e-4 || srcH <= 1e-4 || srcD <= 1e-4) return null;

  const stepped = lightweight && plot.asset.type === 'glass';
  const clone = stepped ? null : gltf.scene.clone(true);
  if (clone) clone.rotation.y = plot.yawRad;
  const absCos = Math.abs(Math.cos(plot.yawRad));
  const absSin = Math.abs(Math.sin(plot.yawRad));
  const rawW = srcW * absCos + srcD * absSin;
  const rawH = srcH;
  const rawD = srcW * absSin + srcD * absCos;

  const isRestaurant = plot.asset.type !== 'glass';
  const podiumH = isRestaurant ? 0 : 9.2;
  const podiumSeatY = isRestaurant ? 0 : 8.8;
  let horizScale = plot.targetSpanM / Math.max(rawW, rawD);
  let vertScale = horizScale * (plot.heightScale ?? 1.0);
  if (plot.targetHeightM !== undefined) {
    if (isRestaurant) {
      const hScale = plot.targetHeightM / rawH;
      // Full-scale 2–3 story flagship restaurant span with soaring ~3.6m–4.0m entrance portals!
      horizScale = Math.min(horizScale, hScale * 1.48);
      vertScale = hScale;
    } else {
      // Mount colossal 174m–264m Tripo3D glass tower atop a monumental 9.2m granite/bronze street colonnade podium!
      vertScale = Math.max(120, plot.targetHeightM - podiumSeatY) / rawH;
    }
  }

  clone?.scale.set(horizScale, vertScale, horizScale);

  const srcMidX = (srcBox.min.x + srcBox.max.x) * 0.5 * horizScale;
  const srcMidZ = (srcBox.min.z + srcBox.max.z) * 0.5 * horizScale;
  const cosYaw = Math.cos(plot.yawRad);
  const sinYaw = Math.sin(plot.yawRad);
  const cx = srcMidX * cosYaw + srcMidZ * sinYaw;
  const cz = -srcMidX * sinYaw + srcMidZ * cosYaw;
  const scaledMinY = srcBox.min.y * vertScale;
  const finalW = Math.min(40.8, rawW * horizScale);
  const finalD = Math.min(40.8, rawD * horizScale);
  const finalH = rawH * vertScale;
  const podiumSpanW = isRestaurant ? finalW : Math.min(39.4, Math.max(33.5, finalW + 1.4));
  const podiumSpanD = isRestaurant ? finalD : Math.min(39.4, Math.max(33.5, finalD + 1.4));
  const effectiveW = Math.max(finalW, podiumSpanW);
  const effectiveD = Math.max(finalD, podiumSpanD);
  const halfW = Math.min(19.2, Math.max(2.6, effectiveW * 0.46));
  const halfD = Math.min(19.2, Math.max(2.6, effectiveD * 0.46));

  // Offset human-scale restaurants slightly back from the avenue side while strictly staying inside `±19.2m` so 360-deg outer sidewalks remain clear!
  const fcX = plot.forecourtDir ? plot.forecourtDir[0] : 0;
  const fcZ = plot.forecourtDir ? plot.forecourtDir[1] : 0;
  const maxSafeOffX = Math.max(0, 19.2 - halfW);
  const maxSafeOffZ = Math.max(0, 19.2 - halfD);
  const bldgOffX = isRestaurant ? -fcX * Math.min(maxSafeOffX, Math.min(3.4, Math.max(0, (38.2 - finalW) * 0.35))) : 0;
  const bldgOffZ = isRestaurant ? -fcZ * Math.min(maxSafeOffZ, Math.min(3.4, Math.max(0, (38.2 - finalD) * 0.35))) : 0;
  const apronTopY = isRestaurant ? 0.14 : 0.20;
  const totalStructH = isRestaurant ? finalH : podiumSeatY + finalH;

  // Seat bottom slightly inside the stone plaza slab or atop the 9.2m granite lobby podium so raw Tripo base fringe blends invisibly!
  clone?.position.set(-cx + bldgOffX, -scaledMinY + apronTopY + podiumSeatY - 0.04, -cz + bldgOffZ);

  clone?.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = finalH < 72;
    obj.receiveShadow = true;
    const base = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const std = base instanceof THREE.MeshStandardMaterial ? base : null;
    if (!isRestaurant || !std || !std.map) {
      obj.material = getCurtainWallGlassMaterial();
      return;
    }
    let enhanced = enhancedMatCache.get(std);
    if (!enhanced) {
      const m = std.clone();
      for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
        if (tex) tex.anisotropy = 4;
      }
      m.envMapIntensity = 1.36;
      m.roughness = Math.max(0.42, std.roughness * 0.92);
      if (m.normalMap) {
        m.normalScale = new THREE.Vector2(1.45, 1.45);
      }
      m.customProgramCacheKey = () => 'apex-tripo-arch-nightglow-v1';
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uNightGlow = sharedCityNightGlowUniform;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uNightGlow;')
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             float bLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             float winMask = smoothstep(0.46, 0.78, bLuma);
             totalEmissiveRadiance += mix(vec3(0.95, 0.76, 0.48), diffuseColor.rgb * 1.25, 0.45) * winMask * uNightGlow * 0.65;
            `,
          );
      };
      enhancedMatCache.set(std, m);
      enhanced = m;
    }
    obj.material = enhanced;
  });

  const groundY = Math.max(0, getGroundHeightAt(plot.bx, plot.bz, 0));
  const root = new THREE.Group();
  root.name = `TripoBuilding_${plot.id}`;
  root.position.set(plot.bx, groundY, plot.bz);

  // 1. Flush Architectural Plaza / Outdoor Dining Terrace Slab bridging building base cleanly to city sidewalks
  const apronMesh = new THREE.Mesh(
    isRestaurant ? sharedPlazaGeos!.terraceApron : sharedPlazaGeos!.graniteApron,
    isRestaurant ? sharedPlazaMats!.terracotta : sharedPlazaMats!.granite,
  );
  apronMesh.position.y = apronTopY * 0.5;
  apronMesh.receiveShadow = true;
  root.add(apronMesh);

  if (isRestaurant) {
    // 2A. Lively Outdoor Café Forecourt: Umbrella Dining Tables with 4 Chairs, Host Menu Stand, Hedge Planters & Warm Bistro Lanterns!
    const umbrellaMat =
      plot.asset.type === 'pizza'
        ? sharedPlazaMats!.umbrellaRed
        : plot.asset.type === 'lodge1'
          ? sharedPlazaMats!.umbrellaCream
          : sharedPlazaMats!.umbrellaNavy;
    const patioSideX = fcX !== 0 ? fcX : -1;
    const patioSideZ = fcZ !== 0 ? fcZ : 1;
    const patioLineX = bldgOffX + patioSideX * (finalW * 0.5 + 3.2);
    if (Math.abs(patioLineX) < 18.8) {
      const tableOffsets: ReadonlyArray<[number, number]> = [
        [-11.2, 0.28],
        [-5.8, -0.42],
        [-0.4, 0.52],
        [5.0, -0.35],
        [10.4, 0.3],
      ];
      for (const [tz, stagger] of tableOffsets) {
        if (Math.abs(tz) > 17.5) continue;
        const tbl = new THREE.Group();
        tbl.position.set(patioLineX + stagger * 0.5, apronTopY, tz);
        tbl.rotation.y = stagger * 0.8;
        const ped = new THREE.Mesh(sharedPlazaGeos!.tablePedestal, sharedPlazaMats!.steel);
        ped.position.y = 0.39;
        const top = new THREE.Mesh(sharedPlazaGeos!.tableTop, sharedPlazaMats!.tableWhite);
        top.position.y = 0.78;
        const pole = new THREE.Mesh(sharedPlazaGeos!.umbrellaPole, sharedPlazaMats!.steel);
        pole.position.y = 1.24;
        const canopy = new THREE.Mesh(sharedPlazaGeos!.umbrellaCanopy, umbrellaMat);
        canopy.position.y = 2.52;
        canopy.castShadow = true;
        tbl.add(ped, top, pole, canopy);
        for (const [cxOff, czOff, cRot] of [
          [0.88, 0, -Math.PI / 2],
          [-0.88, 0, Math.PI / 2],
          [0, 0.88, Math.PI],
          [0, -0.88, 0],
        ] as const) {
          const seat = new THREE.Mesh(sharedPlazaGeos!.chairSeat, sharedPlazaMats!.bronzeMetal);
          seat.position.set(cxOff, 0.22, czOff);
          const back = new THREE.Mesh(sharedPlazaGeos!.chairBack, sharedPlazaMats!.bronzeMetal);
          back.position.set(cxOff * 1.18, 0.64, czOff * 1.18);
          back.rotation.y = cRot;
          tbl.add(seat, back);
        }
        root.add(tbl);
      }

      // Illuminated outdoor host & menu podium tucked inside ±19.05m so outer sidewalks stay wide open
      const podium = new THREE.Mesh(sharedPlazaGeos!.hostPodium, sharedPlazaMats!.bronzeMetal);
      podium.position.set(patioSideX * 18.75, apronTopY + 0.59, 0);
      const menuGlow = new THREE.Mesh(sharedPlazaGeos!.hostMenuGlow, sharedPlazaMats!.warmLantern);
      menuGlow.position.set(patioSideX * 19.05, apronTopY + 0.96, 0);
      menuGlow.rotation.y = patioSideX > 0 ? Math.PI / 2 : -Math.PI / 2;
      root.add(podium, menuGlow);
    }

    // Perimeter hedge planters & warm bistro string-post lanterns kept inside ±19.0m so outer 360-deg sidewalks stay wide open
    for (const cSign of [-1, 1]) {
      const planter = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
      planter.position.set(patioSideX * 18.8, apronTopY + 0.31, cSign * 10.5);
      planter.rotation.y = Math.PI / 2;
      const hedge = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
      hedge.position.set(patioSideX * 18.8, apronTopY + 0.72, cSign * 10.5);
      hedge.rotation.y = Math.PI / 2;
      root.add(planter, hedge);

      const planterZ = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
      planterZ.position.set(cSign * 10.5, apronTopY + 0.31, patioSideZ * 18.8);
      const hedgeZ = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
      hedgeZ.position.set(cSign * 10.5, apronTopY + 0.72, patioSideZ * 18.8);
      root.add(planterZ, hedgeZ);

      for (const lZ of [-16.2, 0, 16.2]) {
        if (cSign === 1 && lZ === 0) continue;
        const post = new THREE.Mesh(sharedPlazaGeos!.bistroPost, sharedPlazaMats!.steel);
        post.position.set(patioSideX * 18.6, apronTopY + 1.75, lZ * cSign);
        const bulb = new THREE.Mesh(sharedPlazaGeos!.bistroBulb, sharedPlazaMats!.warmLantern);
        bulb.position.set(patioSideX * 18.6, apronTopY + 3.56, lZ * cSign);
        root.add(post, bulb);
      }
    }
  } else {
    // 2B. Colossal Corporate Glass Skyscraper 360-Degree Street-Level Architecture:
    // Monumental 9.2m-tall double-height granite & dark-bronze colonnade podium (`5x` human height!) + 4-sided corner/bay piers + 4-sided entrances + 7.15m porte-cochere!
    const podiumBody = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.granite);
    podiumBody.scale.set(podiumSpanW, podiumH, podiumSpanD);
    podiumBody.position.set(0, apronTopY + podiumH * 0.5, 0);
    podiumBody.castShadow = true;
    podiumBody.receiveShadow = true;
    const podiumPlinth = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
    podiumPlinth.scale.set(podiumSpanW + 0.44, 0.22, podiumSpanD + 0.44);
    podiumPlinth.position.set(0, apronTopY + 0.11, 0);
    const podiumCornice = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
    podiumCornice.scale.set(podiumSpanW + 1.05, 0.78, podiumSpanD + 1.05);
    podiumCornice.position.set(0, apronTopY + podiumH + 0.18, 0);
    root.add(podiumBody, podiumPlinth, podiumCornice);
    const name = plot.id.replace(/-glass/g, '').replace(/-(se|ne|nnw)$/, '').replaceAll('-', ' ');
    const sign = towerSign(name);
    if (sign) {
      for (const side of [-1, 1]) {
        const front = new THREE.Mesh(sharedPlazaGeos!.unitBox, sign);
        front.scale.set(9.8, 1.23, 0.1);
        front.position.set(0, apronTopY + 7.93, side * (podiumSpanD / 2 + 0.12));
        const flank = new THREE.Mesh(sharedPlazaGeos!.unitBox, sign);
        flank.scale.copy(front.scale);
        flank.rotation.y = Math.PI / 2;
        flank.position.set(side * (podiumSpanW / 2 + 0.12), apronTopY + 7.93, 0);
        root.add(front, flank);
      }
    }

    // 3D Corner Granite Piers & Intermediate Colonnade Pilasters + 6.8m Illuminated Glass Bays + 4-Sided Bronze Double-Door Vestibules!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cornerPier = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.granite);
        cornerPier.scale.set(1.55, podiumH + 0.25, 1.55);
        cornerPier.position.set(sx * (podiumSpanW * 0.5 + 0.16), apronTopY + podiumH * 0.5, sz * (podiumSpanD * 0.5 + 0.16));
        root.add(cornerPier);
      }
    }

    for (const side of [-1, 1]) {
      // Projecting intermediate granite colonnade pilasters between glass bays on all 4 facades
      for (const divider of [-1, 1]) {
        const pilZ = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.granite);
        pilZ.scale.set(0.92, podiumH, 0.52);
        pilZ.position.set(divider * podiumSpanW / 6, apronTopY + podiumH * 0.5, side * (podiumSpanD * 0.5 + 0.18));
        const pilX = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.granite);
        pilX.scale.set(0.52, podiumH, 0.92);
        pilX.position.set(side * (podiumSpanW * 0.5 + 0.18), apronTopY + podiumH * 0.5, divider * podiumSpanD / 6);
        root.add(pilZ, pilX);
      }

      // 6.8m recessed illuminated lobby curtain-wall bays + center bronze double-door mullions & secondary street canopies on all 4 sides!
      for (const bay of [-1, 0, 1]) {
        const glass = bay === 0 ? sharedPlazaMats!.lobbyGlass : sharedPlazaMats!.displayGlass;
        const glassZ = new THREE.Mesh(sharedPlazaGeos!.podiumGlassBay, glass);
        glassZ.scale.x = (podiumSpanW / 3 - 1.55) / 5.4;
        glassZ.position.set(bay * podiumSpanW / 3, apronTopY + 3.62, side * (podiumSpanD * 0.5 + 0.04));
        const glassX = new THREE.Mesh(sharedPlazaGeos!.podiumGlassBay, glass);
        glassX.scale.x = (podiumSpanD / 3 - 1.55) / 5.4;
        glassX.position.set(side * (podiumSpanW * 0.5 + 0.04), apronTopY + 3.62, bay * podiumSpanD / 3);
        glassX.rotation.y = Math.PI / 2;
        root.add(glassZ, glassX);
      }

      // Bronze entrance door stiles & high-clearance 6.2m secondary entrance marquees on all 4 sides
      const stileZ = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
      stileZ.scale.set(0.22, 4.4, 0.26);
      stileZ.position.set(0, apronTopY + 2.2, side * (podiumSpanD * 0.5 + 0.14));
      const marqueeZ = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
      marqueeZ.scale.set(7.2, 0.34, 1.55);
      marqueeZ.position.set(0, apronTopY + 6.35, side * (podiumSpanD * 0.5 + 0.78));

      const stileX = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
      stileX.scale.set(0.26, 4.4, 0.22);
      stileX.position.set(side * (podiumSpanW * 0.5 + 0.14), apronTopY + 2.2, 0);
      const marqueeX = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
      marqueeX.scale.set(1.55, 0.34, 7.2);
      marqueeX.position.set(side * (podiumSpanW * 0.5 + 0.78), apronTopY + 6.35, 0);

      // Warm architectural LED uplight bar washing the tower base above the 9.2m podium cornice
      const upZ = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.warmLantern);
      upZ.scale.set(podiumSpanW * 0.72, 0.08, 0.18);
      upZ.position.set(0, apronTopY + podiumH + 0.58, side * (podiumSpanD * 0.5 - 0.35));
      const upX = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.warmLantern);
      upX.scale.set(0.18, 0.08, podiumSpanD * 0.72);
      upX.position.set(side * (podiumSpanW * 0.5 - 0.35), apronTopY + podiumH + 0.58, 0);

      root.add(stileZ, marqueeZ, stileX, marqueeX, upZ, upX);
    }

    const frontDirX = Math.sin(plot.yawRad);
    const frontDirZ = Math.cos(plot.yawRad);
    const canopyDist = Math.min(19.6, Math.max(podiumSpanW, podiumSpanD) * 0.5 + 1.15);
    const lobbyGroup = new THREE.Group();
    lobbyGroup.position.set(frontDirX * canopyDist, apronTopY, frontDirZ * canopyDist);
    lobbyGroup.rotation.y = plot.yawRad;
    const canopySlab = new THREE.Mesh(sharedPlazaGeos!.lobbyCanopy, sharedPlazaMats!.bronzeMetal);
    canopySlab.position.set(0, 7.15, 0);
    canopySlab.castShadow = true;
    const canopyLight = new THREE.Mesh(sharedPlazaGeos!.lobbyCanopyGlow, sharedPlazaMats!.warmLantern);
    canopyLight.position.set(0, 6.85, 0);
    for (const colX of [-5.8, 5.8]) {
      const col = new THREE.Mesh(sharedPlazaGeos!.lobbyColumn, sharedPlazaMats!.steel);
      col.position.set(colX, 3.55, 0.95);
      lobbyGroup.add(col);
    }
    lobbyGroup.add(canopySlab, canopyLight);
    root.add(lobbyGroup);

    // Rooftop crown parapet deck, low-profile spire plinth, mast & FAA aviation beacons atop colossal glass towers
    if (totalStructH > 80) {
      const roofTopY = apronTopY + totalStructH;
      const crownTrim = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.bronzeMetal);
      crownTrim.scale.set(finalW * 0.94, 0.68, finalD * 0.94);
      crownTrim.position.set(0, roofTopY + 0.24, 0);
      const mechPenthouse = new THREE.Mesh(sharedPlazaGeos!.unitBox, sharedPlazaMats!.granite);
      mechPenthouse.scale.set(2.4, 0.34, 2.4);
      mechPenthouse.position.set(0, roofTopY + 0.58, 0);
      const spire = new THREE.Mesh(sharedPlazaGeos!.spireMast, sharedPlazaMats!.steel);
      spire.position.set(0, roofTopY + 10.1, 0);
      const beacon = new THREE.Mesh(sharedPlazaGeos!.beaconBulb, sharedPlazaMats!.beaconRed);
      beacon.position.set(0, roofTopY + 19.5, 0);
      root.add(crownTrim, mechPenthouse, spire, beacon);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cornerLight = new THREE.Mesh(sharedPlazaGeos!.bollardCap, sharedPlazaMats!.beaconRed);
          cornerLight.position.set(sx * finalW * 0.42, roofTopY + 0.65, sz * finalD * 0.42);
          root.add(cornerLight);
        }
      }
    }

    // Corner stone hedge planters & illuminated stainless-steel plaza bollards kept inside ±20.1m so outer 360-deg sidewalks stay unobstructed
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const planter = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
        planter.position.set(sx * 16.4, apronTopY + 0.31, sz * 19.6);
        const hedge = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
        hedge.position.set(sx * 16.4, apronTopY + 0.72, sz * 19.6);
        root.add(planter, hedge);
      }
    }
    for (const side of [-1, 1]) {
      for (const offset of [-13.5, -4.8, 4.8, 13.5]) {
        const b1 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b1.position.set(side * 20.1, apronTopY + 0.48, offset);
        const c1 = new THREE.Mesh(sharedPlazaGeos!.bollardCap, sharedPlazaMats!.warmLantern);
        c1.position.set(side * 20.1, apronTopY + 0.98, offset);
        const b2 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b2.position.set(offset, apronTopY + 0.48, side * 20.1);
        const c2 = new THREE.Mesh(sharedPlazaGeos!.bollardCap, sharedPlazaMats!.warmLantern);
        c2.position.set(offset, apronTopY + 0.98, side * 20.1);
        root.add(b1, c1, b2, c2);
      }
    }
  }

  if (stepped && plot.asset.type === 'glass') {
    buildSteppedTower(root, plot.asset.index, finalW, finalD, apronTopY + podiumSeatY, finalH);
  }
  batchPlazaFixtures(root);
  if (clone) root.add(clone);
  scene.add(root);

  const worldCenterX = plot.bx + bldgOffX;
  const worldCenterZ = plot.bz + bldgOffZ;
  const crownOffset = !isRestaurant && totalStructH > 80 ? 0.58 : 0;
  const roofY = groundY + apronTopY + totalStructH + crownOffset;
  registerCollider({
    minX: worldCenterX - halfW,
    maxX: worldCenterX + halfW,
    minZ: worldCenterZ - halfD,
    maxZ: worldCenterZ + halfD,
    access: { use: isRestaurant ? 'Cafe' : 'Offices', streetY: groundY },
    roofY,
  });

  const body = new CANNON.Body({
    mass: 0,
    shape: new CANNON.Box(new CANNON.Vec3(halfW, totalStructH * 0.5, halfD)),
    position: new CANNON.Vec3(worldCenterX, groundY + apronTopY + totalStructH * 0.5, worldCenterZ),
  });
  physicsWorld.addBody(body);

  return root;
}

/**
 * Spawns all 15 Tripo3D Modern Glass Skyscrapers & Human-Scale Restaurants synchronously
 * (used by unit tests and immediate builds; `openWorldEngine` can also stream plots incrementally).
 */
export function spawnTripoArchitecturalBuildings(
  glbs: LoadedGameGLBs,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  getGroundHeightAt: (x: number, z: number, currentY?: number) => number,
  registerCollider: (b: BuildingCollider) => void,
): THREE.Group[] {
  const roots: THREE.Group[] = [];
  for (const plot of TRIPO_BUILDING_PLOTS) {
    const r = spawnSingleTripoBuildingPlot(
      plot,
      glbs,
      scene,
      physicsWorld,
      getGroundHeightAt,
      registerCollider,
    );
    if (r) roots.push(r);
  }
  return roots;
}
