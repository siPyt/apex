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
  // Strict 1:1:1 isotropic architectural proportions (no vertical taffy-stretching of baked windows, doors, or bricks!)
  { id: 'downtown-glass-supertall-se', bx: 40, bz: 120, asset: { type: 'glass', index: 4 }, targetSpanM: 35.5, yawRad: Math.PI },
  { id: 'bayfront-glass-tower-ne', bx: 120, bz: -120, asset: { type: 'glass', index: 6 }, targetSpanM: 31.0, yawRad: 0 },
  { id: 'midtown-glass-tower-nnw', bx: -40, bz: -200, asset: { type: 'glass', index: 8 }, targetSpanM: 35.0, yawRad: Math.PI },
  { id: 'brickell-glass-center', bx: 120, bz: 200, asset: { type: 'glass', index: 1 }, targetSpanM: 36.0, yawRad: Math.PI },
  { id: 'oceanside-pizza-restaurant', bx: 200, bz: 120, asset: { type: 'pizza' }, targetSpanM: 21.5, targetHeightM: 8.6, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'southbeach-lodge-restaurant', bx: 200, bz: 200, asset: { type: 'lodge1' }, targetSpanM: 22.0, targetHeightM: 10.2, yawRad: 0, forecourtDir: [-1, 1] },
  { id: 'bayfront-lodge-bistro', bx: 200, bz: -40, asset: { type: 'lodge2' }, targetSpanM: 22.0, targetHeightM: 9.2, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'south-downtown-glass-hq', bx: 40, bz: 280, asset: { type: 'glass', index: 7 }, targetSpanM: 36.0, yawRad: 0 },
  { id: 'south-atrium-glass-tower', bx: -40, bz: 280, asset: { type: 'glass', index: 2 }, targetSpanM: 36.0, yawRad: 0 },
  { id: 'brickell-glass-plaza', bx: 120, bz: 280, asset: { type: 'glass', index: 5 }, targetSpanM: 36.0, yawRad: Math.PI / 2 },
  { id: 'north-curtainwall-tower', bx: 120, bz: -280, asset: { type: 'glass', index: 3 }, targetSpanM: 35.0, heightScale: 1.55, yawRad: -Math.PI / 2 },
  { id: 'north-glass-pavilion', bx: 40, bz: -280, asset: { type: 'glass', index: 0 }, targetSpanM: 35.5, yawRad: Math.PI },
  { id: 'north-midtown-glass-spire', bx: -40, bz: -280, asset: { type: 'glass', index: 4 }, targetSpanM: 35.0, yawRad: 0 },
  { id: 'south-ocean-pizzeria', bx: 200, bz: 280, asset: { type: 'pizza' }, targetSpanM: 21.5, targetHeightM: 8.6, yawRad: 0, forecourtDir: [-1, -1] },
  { id: 'north-bayfront-glass-spire', bx: 200, bz: -280, asset: { type: 'glass', index: 6 }, targetSpanM: 31.0, yawRad: 0 },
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
  tableTop: THREE.CylinderGeometry;
  tablePedestal: THREE.CylinderGeometry;
  umbrellaPole: THREE.CylinderGeometry;
  umbrellaCanopy: THREE.ConeGeometry;
  planterBox: THREE.BoxGeometry;
  planterHedge: THREE.BoxGeometry;
  bistroPost: THREE.CylinderGeometry;
  bistroBulb: THREE.SphereGeometry;
} | null = null;

let sharedPlazaMats: {
  granite: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  tableWhite: THREE.MeshStandardMaterial;
  umbrellaRed: THREE.MeshStandardMaterial;
  umbrellaCream: THREE.MeshStandardMaterial;
  umbrellaNavy: THREE.MeshStandardMaterial;
  planterStone: THREE.MeshStandardMaterial;
  hedgeGreen: THREE.MeshStandardMaterial;
  warmLantern: THREE.MeshBasicMaterial;
} | null = null;

function ensurePlazaAssets(): void {
  if (sharedPlazaGeos && sharedPlazaMats) return;
  sharedPlazaGeos = {
    graniteApron: new THREE.BoxGeometry(38.6, 0.18, 38.6),
    terraceApron: new THREE.BoxGeometry(38.6, 0.14, 38.6),
    bollard: new THREE.CylinderGeometry(0.11, 0.12, 0.86, 8),
    tableTop: new THREE.CylinderGeometry(0.68, 0.68, 0.05, 12),
    tablePedestal: new THREE.CylinderGeometry(0.08, 0.22, 0.76, 8),
    umbrellaPole: new THREE.CylinderGeometry(0.035, 0.035, 2.35, 6),
    umbrellaCanopy: new THREE.ConeGeometry(1.55, 0.52, 8),
    planterBox: new THREE.BoxGeometry(4.6, 0.55, 0.72),
    planterHedge: new THREE.BoxGeometry(4.3, 0.48, 0.56),
    bistroPost: new THREE.CylinderGeometry(0.05, 0.07, 3.1, 8),
    bistroBulb: new THREE.SphereGeometry(0.16, 8, 6),
  };
  sharedPlazaMats = {
    granite: new THREE.MeshStandardMaterial({ color: 0x3b414b, roughness: 0.42, metalness: 0.18 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0x9b7e67, roughness: 0.76, metalness: 0.04 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8b95a5, roughness: 0.28, metalness: 0.82 }),
    tableWhite: new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.46 }),
    umbrellaRed: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.72 }),
    umbrellaCream: new THREE.MeshStandardMaterial({ color: 0xe7dec8, roughness: 0.74 }),
    umbrellaNavy: new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.72 }),
    planterStone: new THREE.MeshStandardMaterial({ color: 0x6e6a63, roughness: 0.82 }),
    hedgeGreen: new THREE.MeshStandardMaterial({ color: 0x2d5a34, roughness: 0.86 }),
    warmLantern: new THREE.MeshBasicMaterial({ color: 0xffdfa0 }),
  };
}

/**
 * Architectural reflective curtain-wall glass & aluminum mullion shader for untextured 3D building geometry
 * (`glass_building_3.glb`), 100% GLSL ES 3.00 NaN-safe across Android/iOS GPUs.
 */
function getCurtainWallGlassMaterial(): THREE.MeshPhysicalMaterial {
  if (sharedUntexturedCurtainGlassMat) return sharedUntexturedCurtainGlassMat;
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x3b6384,
    roughness: 0.14,
    metalness: 0.62,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.65,
  });
  mat.customProgramCacheKey = () => 'apex-curtainwall-glass-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCwPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCwPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float floorBand = abs(fract(vCwPos.y * 28.0) - 0.5);
         float colBand = abs(fract((vCwPos.x + vCwPos.z) * 34.0) - 0.5);
         float isMullion = step(0.43, max(floorBand, colBand));
         vec3 glassTint = mix(vec3(0.14, 0.27, 0.38), vec3(0.24, 0.42, 0.54), fract(floor(vCwPos.y * 28.0) * 0.37));
         vec3 steelMullion = vec3(0.46, 0.50, 0.56);
         diffuseColor.rgb = mix(glassTint, steelMullion, isMullion);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float cwFres = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float cwFres3 = cwFres * cwFres * cwFres;
         reflectedLight.indirectSpecular += vec3(0.08, 0.13, 0.19) * cwFres3;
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
    // Keep uniform aspect when targetHeightM fits inside targetSpanM so doors & windows stay 1:1 human scale!
    horizScale = Math.min(horizScale, hScale * 1.12);
    vertScale = hScale;
  }

  clone.scale.set(horizScale, vertScale, horizScale);
  clone.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(clone);
  const cx = (scaledBox.min.x + scaledBox.max.x) * 0.5;
  const cz = (scaledBox.min.z + scaledBox.max.z) * 0.5;
  const finalW = Math.min(38.5, scaledBox.max.x - scaledBox.min.x);
  const finalD = Math.min(38.5, scaledBox.max.z - scaledBox.min.z);
  const finalH = scaledBox.max.y - scaledBox.min.y;

  // Offset human-scale restaurants slightly back from the avenue side to open a lively outdoor dining forecourt!
  const fcX = plot.forecourtDir ? plot.forecourtDir[0] : 0;
  const fcZ = plot.forecourtDir ? plot.forecourtDir[1] : 0;
  const bldgOffX = isRestaurant ? -fcX * Math.min(4.8, Math.max(0, (34 - finalW) * 0.35)) : 0;
  const bldgOffZ = isRestaurant ? -fcZ * Math.min(4.8, Math.max(0, (34 - finalD) * 0.35)) : 0;
  const apronTopY = isRestaurant ? 0.11 : 0.15;

  // Seat bottom slightly inside the stone plaza slab (-0.04m) so any raw Tripo base fringe blends invisibly!
  clone.position.set(-cx + bldgOffX, -scaledBox.min.y + apronTopY - 0.04, -cz + bldgOffZ);

  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = finalH < 48;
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
      m.envMapIntensity = !isRestaurant ? 1.52 : 1.28;
      m.roughness = !isRestaurant
        ? Math.min(0.42, Math.max(0.14, std.roughness * 0.72))
        : Math.max(0.46, std.roughness);
      m.metalness = !isRestaurant ? Math.max(0.35, std.metalness) : std.metalness;
      if (m.normalMap) {
        m.normalScale = new THREE.Vector2(1.3, 1.3);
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
    // 2A. Lively Outdoor Café Forecourt: Umbrella Dining Tables, Hedge Planters & Warm Bistro Lanterns!
    const umbrellaMat =
      plot.asset.type === 'pizza'
        ? sharedPlazaMats!.umbrellaRed
        : plot.asset.type === 'lodge1'
          ? sharedPlazaMats!.umbrellaCream
          : sharedPlazaMats!.umbrellaNavy;
    const patioSideX = fcX !== 0 ? fcX : -1;
    const patioSideZ = fcZ !== 0 ? fcZ : 1;
    const patioLineX = bldgOffX + patioSideX * (finalW * 0.5 + 3.4);
    if (Math.abs(patioLineX) < 17.0) {
      const tableOffsets: ReadonlyArray<[number, number]> = [
        [-6.2, 0.35],
        [-1.1, -0.55],
        [3.8, 0.62],
        [8.4, -0.25],
      ];
      for (const [tz, stagger] of tableOffsets) {
        if (Math.abs(tz) > 16.2) continue;
        const tbl = new THREE.Group();
        tbl.position.set(patioLineX + stagger * 0.6, apronTopY, tz);
        tbl.rotation.y = stagger * 0.8;
        const ped = new THREE.Mesh(sharedPlazaGeos!.tablePedestal, sharedPlazaMats!.steel);
        ped.position.y = 0.38;
        const top = new THREE.Mesh(sharedPlazaGeos!.tableTop, sharedPlazaMats!.tableWhite);
        top.position.y = 0.76;
        const pole = new THREE.Mesh(sharedPlazaGeos!.umbrellaPole, sharedPlazaMats!.steel);
        pole.position.y = 1.18;
        const canopy = new THREE.Mesh(sharedPlazaGeos!.umbrellaCanopy, umbrellaMat);
        canopy.position.y = 2.42;
        canopy.castShadow = true;
        tbl.add(ped, top, pole, canopy);
        root.add(tbl);
      }
    }

    // Perimeter hedge planters & warm bistro string-post lanterns along avenue corners
    for (const cSign of [-1, 1]) {
      const planter = new THREE.Mesh(sharedPlazaGeos!.planterBox, sharedPlazaMats!.planterStone);
      planter.position.set(patioSideX * 17.6, apronTopY + 0.27, cSign * 9.5);
      planter.rotation.y = Math.PI / 2;
      const hedge = new THREE.Mesh(sharedPlazaGeos!.planterHedge, sharedPlazaMats!.hedgeGreen);
      hedge.position.set(patioSideX * 17.6, apronTopY + 0.64, cSign * 9.5);
      hedge.rotation.y = Math.PI / 2;
      root.add(planter, hedge);

      const post = new THREE.Mesh(sharedPlazaGeos!.bistroPost, sharedPlazaMats!.steel);
      post.position.set(patioSideX * 17.4, apronTopY + 1.55, cSign * 15.2);
      const bulb = new THREE.Mesh(sharedPlazaGeos!.bistroBulb, sharedPlazaMats!.warmLantern);
      bulb.position.set(patioSideX * 17.4, apronTopY + 3.16, cSign * 15.2);
      root.add(post, bulb);
    }
    void patioSideZ;
  } else {
    // 2B. Corporate Glass Tower Plaza Bollards along sidewalk perimeter
    for (const side of [-1, 1]) {
      for (const offset of [-13, -4.5, 4.5, 13]) {
        const b1 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b1.position.set(side * 18.2, apronTopY + 0.43, offset);
        const b2 = new THREE.Mesh(sharedPlazaGeos!.bollard, sharedPlazaMats!.steel);
        b2.position.set(offset, apronTopY + 0.43, side * 18.2);
        root.add(b1, b2);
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
