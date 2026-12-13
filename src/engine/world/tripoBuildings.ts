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
  // Monumental Downtown, Brickell & Bayfront Glass Skyscrapers + Expanded Flagship Outdoor-Terrace Restaurants
  { id: 'downtown-glass-supertall-se', bx: 40, bz: 120, asset: { type: 'glass', index: 4 }, targetSpanM: 41.6, heightScale: 1.52, yawRad: Math.PI },
  { id: 'bayfront-glass-tower-ne', bx: 120, bz: -120, asset: { type: 'glass', index: 6 }, targetSpanM: 39.2, heightScale: 1.48, yawRad: 0 },
  { id: 'midtown-glass-tower-nnw', bx: -40, bz: -200, asset: { type: 'glass', index: 8 }, targetSpanM: 41.2, heightScale: 1.46, yawRad: Math.PI },
  { id: 'brickell-glass-center', bx: 120, bz: 200, asset: { type: 'glass', index: 1 }, targetSpanM: 41.8, heightScale: 1.54, yawRad: Math.PI },
  { id: 'oceanside-pizza-restaurant', bx: 200, bz: 120, asset: { type: 'pizza' }, targetSpanM: 27.6, targetHeightM: 10.8, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'southbeach-lodge-restaurant', bx: 200, bz: 200, asset: { type: 'lodge1' }, targetSpanM: 28.4, targetHeightM: 11.3, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'bayfront-lodge-bistro', bx: 200, bz: -40, asset: { type: 'lodge2' }, targetSpanM: 28.0, targetHeightM: 11.0, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'south-downtown-glass-hq', bx: 40, bz: 280, asset: { type: 'glass', index: 7 }, targetSpanM: 41.6, heightScale: 1.5, yawRad: 0 },
  { id: 'south-atrium-glass-tower', bx: -40, bz: 280, asset: { type: 'glass', index: 2 }, targetSpanM: 41.6, heightScale: 1.48, yawRad: 0 },
  { id: 'brickell-glass-plaza', bx: 120, bz: 280, asset: { type: 'glass', index: 5 }, targetSpanM: 41.8, heightScale: 1.52, yawRad: Math.PI / 2 },
  { id: 'north-curtainwall-tower', bx: 120, bz: -280, asset: { type: 'glass', index: 3 }, targetSpanM: 41.2, heightScale: 1.78, yawRad: -Math.PI / 2 },
  { id: 'north-glass-pavilion', bx: 40, bz: -280, asset: { type: 'glass', index: 0 }, targetSpanM: 41.4, heightScale: 1.45, yawRad: Math.PI },
  { id: 'north-midtown-glass-spire', bx: -40, bz: -280, asset: { type: 'glass', index: 4 }, targetSpanM: 41.2, heightScale: 1.56, yawRad: 0 },
  { id: 'south-ocean-pizzeria', bx: 200, bz: 280, asset: { type: 'pizza' }, targetSpanM: 27.6, targetHeightM: 10.8, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'north-bayfront-glass-spire', bx: 200, bz: -280, asset: { type: 'glass', index: 6 }, targetSpanM: 39.4, heightScale: 1.52, yawRad: 0 },
];

const RESERVED_TRIPO_BLOCKS = new Set<string>(
  TRIPO_BUILDING_PLOTS.map((p) => `${p.bx}:${p.bz}`),
);

export function isTripoReservedBuildingBlock(bx: number, bz: number): boolean {
  return RESERVED_TRIPO_BLOCKS.has(`${bx}:${bz}`);
}

let sharedUntexturedCurtainGlassMat: THREE.MeshPhysicalMaterial | null = null;
let sharedPlazaGeos: {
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
  beaconRed: THREE.MeshBasicMaterial;
} | null = null;

function ensurePlazaAssets(): void {
  if (sharedPlazaGeos && sharedPlazaMats) return;
  sharedPlazaGeos = {
    graniteApron: new THREE.BoxGeometry(44.4, 0.22, 44.4),
    terraceApron: new THREE.BoxGeometry(43.6, 0.16, 43.6),
    bollard: new THREE.CylinderGeometry(0.12, 0.13, 0.92, 10),
    bollardCap: new THREE.CylinderGeometry(0.125, 0.125, 0.12, 10),
    tableTop: new THREE.CylinderGeometry(0.76, 0.76, 0.05, 14),
    tablePedestal: new THREE.CylinderGeometry(0.09, 0.24, 0.78, 8),
    chairSeat: new THREE.BoxGeometry(0.44, 0.44, 0.44),
    chairBack: new THREE.BoxGeometry(0.44, 0.42, 0.07),
    umbrellaPole: new THREE.CylinderGeometry(0.04, 0.04, 2.48, 6),
    umbrellaCanopy: new THREE.ConeGeometry(1.72, 0.56, 10),
    planterBox: new THREE.BoxGeometry(5.6, 0.62, 0.86),
    planterHedge: new THREE.BoxGeometry(5.3, 0.56, 0.68),
    bistroPost: new THREE.CylinderGeometry(0.055, 0.075, 3.3, 8),
    bistroBulb: new THREE.SphereGeometry(0.17, 8, 6),
    lobbyCanopy: new THREE.BoxGeometry(12.6, 0.42, 3.4),
    lobbyCanopyGlow: new THREE.BoxGeometry(11.4, 0.08, 2.7),
    lobbyColumn: new THREE.CylinderGeometry(0.24, 0.28, 4.4, 12),
    spireMast: new THREE.CylinderGeometry(0.08, 0.24, 10.5, 10),
    beaconBulb: new THREE.SphereGeometry(0.26, 8, 6),
    hostPodium: new THREE.BoxGeometry(0.76, 1.18, 0.58),
    hostMenuGlow: new THREE.BoxGeometry(0.56, 0.42, 0.06),
  };
  sharedPlazaMats = {
    granite: new THREE.MeshStandardMaterial({ color: 0x373d47, roughness: 0.36, metalness: 0.22 }),
    bronzeMetal: new THREE.MeshStandardMaterial({ color: 0x232933, roughness: 0.32, metalness: 0.78 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0x9b7e67, roughness: 0.72, metalness: 0.05 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa4b4, roughness: 0.24, metalness: 0.86 }),
    tableWhite: new THREE.MeshStandardMaterial({ color: 0xf3f1eb, roughness: 0.42 }),
    umbrellaRed: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.7 }),
    umbrellaCream: new THREE.MeshStandardMaterial({ color: 0xe7dec8, roughness: 0.72 }),
    umbrellaNavy: new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.7 }),
    planterStone: new THREE.MeshStandardMaterial({ color: 0x736f67, roughness: 0.8 }),
    hedgeGreen: new THREE.MeshStandardMaterial({ color: 0x2d5e35, roughness: 0.84 }),
    warmLantern: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }),
    beaconRed: new THREE.MeshBasicMaterial({ color: 0xff2626 }),
  };
}

/**
 * Architectural reflective curtain-wall glass & aluminum mullion shader for untextured 3D building geometry
 * (`glass_building_3.glb`), 100% GLSL ES 3.00 NaN-safe across Android/iOS GPUs.
 */
function getCurtainWallGlassMaterial(): THREE.MeshPhysicalMaterial {
  if (sharedUntexturedCurtainGlassMat) return sharedUntexturedCurtainGlassMat;
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x467498,
    roughness: 0.11,
    metalness: 0.68,
    clearcoat: 0.94,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.78,
  });
  mat.customProgramCacheKey = () => 'apex-curtainwall-glass-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCwPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwPos;\nuniform float uNightGlow;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float fy = fract(vCwPos.y * 28.0);
         float fx = fract((vCwPos.x + vCwPos.z) * 32.0);
         float floorBand = abs(fy - 0.5);
         float colBand = abs(fx - 0.5);
         float spandrel = step(0.80, fy);
         float isMullion = step(0.44, max(floorBand, colBand));
         float cellSeed = fract(sin(floor(vCwPos.y * 28.0) * 19.37 + floor((vCwPos.x + vCwPos.z) * 32.0) * 43.11) * 43758.5453);
         vec3 skyGrad = mix(vec3(0.18, 0.34, 0.48), vec3(0.32, 0.52, 0.66), fy);
         vec3 litOffice = mix(vec3(0.88, 0.74, 0.50), vec3(0.68, 0.80, 0.92), step(0.5, cellSeed));
         vec3 glassTint = mix(skyGrad, litOffice, step(0.64, cellSeed) * (0.26 + 0.55 * uNightGlow));
         glassTint = mix(glassTint, vec3(0.11, 0.16, 0.22), spandrel);
         vec3 steelMullion = vec3(0.56, 0.61, 0.67);
         diffuseColor.rgb = mix(glassTint, steelMullion, isMullion);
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
  if (asset.type === 'glass') return glbs.glassBuildings[asset.index] ?? null;
  if (asset.type === 'pizza') return glbs.pizzaRestaurantTripo;
  if (asset.type === 'lodge1') return glbs.lodgeRestaurant1Tripo;
  return glbs.lodgeRestaurant2Tripo;
}

const enhancedMatCache = new WeakMap<THREE.Material, THREE.Material>();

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
): THREE.Group | null {
  const gltf = resolvePlotGltf(glbs, plot.asset);
  if (!gltf) return null;
  ensurePlazaAssets();

  const clone = gltf.scene.clone(true);
  clone.rotation.y = plot.yawRad;
  clone.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawW = rawBox.max.x - rawBox.min.x;
  const rawH = rawBox.max.y - rawBox.min.y;
  const rawD = rawBox.max.z - rawBox.min.z;
  if (rawW <= 1e-4 || rawH <= 1e-4 || rawD <= 1e-4) return null;

  const isRestaurant = plot.asset.type !== 'glass';
  let horizScale = plot.targetSpanM / Math.max(rawW, rawD);
  let vertScale = horizScale * (plot.heightScale ?? 1.0);
  if (plot.targetHeightM !== undefined) {
    const hScale = plot.targetHeightM / rawH;
    // Allow generous flagship restaurant span while preserving natural human-scale doors & windows!
    horizScale = Math.min(horizScale, hScale * 1.28);
    vertScale = hScale;
  }

  clone.scale.set(horizScale, vertScale, horizScale);
  clone.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(clone);
  const cx = (scaledBox.min.x + scaledBox.max.x) * 0.5;
  const cz = (scaledBox.min.z + scaledBox.max.z) * 0.5;
  const finalW = Math.min(41.8, scaledBox.max.x - scaledBox.min.x);
  const finalD = Math.min(41.8, scaledBox.max.z - scaledBox.min.z);
  const finalH = scaledBox.max.y - scaledBox.min.y;

  // Offset human-scale restaurants slightly back from the avenue side to open a lively outdoor dining forecourt!
  const fcX = plot.forecourtDir ? plot.forecourtDir[0] : 0;
  const fcZ = plot.forecourtDir ? plot.forecourtDir[1] : 0;
  const bldgOffX = isRestaurant ? -fcX * Math.min(4.2, Math.max(0, (36 - finalW) * 0.35)) : 0;
  const bldgOffZ = isRestaurant ? -fcZ * Math.min(4.2, Math.max(0, (36 - finalD) * 0.35)) : 0;
  const apronTopY = isRestaurant ? 0.14 : 0.20;

  // Seat bottom slightly inside the stone plaza slab (-0.04m) so any raw Tripo base fringe blends invisibly!
  clone.position.set(-cx + bldgOffX, -scaledBox.min.y + apronTopY - 0.04, -cz + bldgOffZ);

  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = finalH < 72;
    obj.receiveShadow = true;
    const base = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const std = base instanceof THREE.MeshStandardMaterial ? base : null;
    if (!std || !std.map) {
      obj.material = getCurtainWallGlassMaterial();
      return;
    }
    let enhanced = enhancedMatCache.get(std);
    if (!enhanced) {
      const m = std.clone();
      for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
        if (tex) tex.anisotropy = 8;
      }
      m.envMapIntensity = !isRestaurant ? 1.68 : 1.36;
      m.roughness = !isRestaurant
        ? Math.min(0.38, Math.max(0.11, std.roughness * 0.68))
        : Math.max(0.42, std.roughness * 0.92);
      m.metalness = !isRestaurant ? Math.max(0.42, std.metalness) : std.metalness;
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

      // Illuminated outdoor host & menu podium at forecourt entrance
      const podium = new THREE.Mesh(sharedPlazaGeos!.hostPodium, sharedPlazaMats!.bronzeMetal);
      podium.position.set(patioSideX * 19.2, apronTopY + 0.59, 0);
      const menuGlow = new THREE.Mesh(sharedPlazaGeos!.hostMenuGlow, sharedPlazaMats!.warmLantern);
      menuGlow.position.set(patioSideX * 19.52, apronTopY + 0.96, 0);
      menuGlow.rotation.y = patioSideX > 0 ? Math.PI / 2 : -Math.PI / 2;
      root.add(podium, menuGlow);
    }

    // Perimeter hedge planters & warm bistro string-post lanterns along avenue corners
    for (const cSign of [-1, 1]) {
      const planter = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
      planter.position.set(patioSideX * 19.4, apronTopY + 0.31, cSign * 10.5);
      planter.rotation.y = Math.PI / 2;
      const hedge = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
      hedge.position.set(patioSideX * 19.4, apronTopY + 0.72, cSign * 10.5);
      hedge.rotation.y = Math.PI / 2;
      root.add(planter, hedge);

      const planterZ = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
      planterZ.position.set(cSign * 10.5, apronTopY + 0.31, patioSideZ * 19.4);
      const hedgeZ = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
      hedgeZ.position.set(cSign * 10.5, apronTopY + 0.72, patioSideZ * 19.4);
      root.add(planterZ, hedgeZ);

      for (const lZ of [-16.8, 0, 16.8]) {
        if (cSign === 1 && lZ === 0) continue;
        const post = new THREE.Mesh(sharedPlazaGeos!.bistroPost, sharedPlazaMats!.steel);
        post.position.set(patioSideX * 19.2, apronTopY + 1.65, lZ * cSign);
        const bulb = new THREE.Mesh(sharedPlazaGeos!.bistroBulb, sharedPlazaMats!.warmLantern);
        bulb.position.set(patioSideX * 19.2, apronTopY + 3.36, lZ * cSign);
        root.add(post, bulb);
      }
    }
  } else {
    // 2B. Corporate Glass Skyscraper Architectural Details:
    // Cantilevered dark-bronze lobby porte-cochere canopy facing the primary avenue + corner planters + glowing plaza bollards + rooftop crown spire!
    const frontDirX = Math.sin(plot.yawRad);
    const frontDirZ = Math.cos(plot.yawRad);
    const canopyDist = Math.min(20.2, Math.max(finalW, finalD) * 0.5 + 1.3);
    const lobbyGroup = new THREE.Group();
    lobbyGroup.position.set(frontDirX * canopyDist, apronTopY, frontDirZ * canopyDist);
    lobbyGroup.rotation.y = plot.yawRad;
    const canopySlab = new THREE.Mesh(sharedPlazaGeos!.lobbyCanopy, sharedPlazaMats!.bronzeMetal);
    canopySlab.position.set(0, 4.42, 0);
    canopySlab.castShadow = true;
    const canopyLight = new THREE.Mesh(sharedPlazaGeos!.lobbyCanopyGlow, sharedPlazaMats!.warmLantern);
    canopyLight.position.set(0, 4.18, 0);
    for (const colX of [-4.8, 4.8]) {
      const col = new THREE.Mesh(sharedPlazaGeos!.lobbyColumn, sharedPlazaMats!.steel);
      col.position.set(colX, 2.2, 1.15);
      lobbyGroup.add(col);
    }
    lobbyGroup.add(canopySlab, canopyLight);
    root.add(lobbyGroup);

    // Rooftop mechanical crown mast & red FAA aviation beacon atop tall glass towers
    if (finalH > 42) {
      const spire = new THREE.Mesh(sharedPlazaGeos!.spireMast, sharedPlazaMats!.steel);
      spire.position.set(0, apronTopY + finalH + 4.8, 0);
      const beacon = new THREE.Mesh(sharedPlazaGeos!.beaconBulb, sharedPlazaMats!.beaconRed);
      beacon.position.set(0, apronTopY + finalH + 10.15, 0);
      root.add(spire, beacon);
    }

    // Corner stone hedge planters & illuminated stainless-steel plaza bollards along sidewalk perimeter
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const planter = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
        planter.position.set(sx * 17.6, apronTopY + 0.31, sz * 20.6);
        const hedge = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
        hedge.position.set(sx * 17.6, apronTopY + 0.72, sz * 20.6);
        root.add(planter, hedge);
      }
    }
    for (const side of [-1, 1]) {
      for (const offset of [-14.5, -5.5, 5.5, 14.5]) {
        const b1 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b1.position.set(side * 21.1, apronTopY + 0.46, offset);
        const c1 = new THREE.Mesh(sharedPlazaGeos!.bollardCap, sharedPlazaMats!.warmLantern);
        c1.position.set(side * 21.1, apronTopY + 0.94, offset);
        const b2 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b2.position.set(offset, apronTopY + 0.46, side * 21.1);
        const c2 = new THREE.Mesh(sharedPlazaGeos!.bollardCap, sharedPlazaMats!.warmLantern);
        c2.position.set(offset, apronTopY + 0.94, side * 21.1);
        root.add(b1, c1, b2, c2);
      }
    }
  }

  root.add(clone);
  scene.add(root);

  const worldCenterX = plot.bx + bldgOffX;
  const worldCenterZ = plot.bz + bldgOffZ;
  const halfW = Math.max(2.6, finalW * 0.46);
  const halfD = Math.max(2.6, finalD * 0.46);
  const roofY = groundY + apronTopY + finalH;
  registerCollider({
    minX: worldCenterX - halfW,
    maxX: worldCenterX + halfW,
    minZ: worldCenterZ - halfD,
    maxZ: worldCenterZ + halfD,
    roofY,
  });

  const body = new CANNON.Body({
    mass: 0,
    shape: new CANNON.Box(new CANNON.Vec3(halfW, finalH * 0.5, halfD)),
    position: new CANNON.Vec3(worldCenterX, groundY + apronTopY + finalH * 0.5, worldCenterZ),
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
