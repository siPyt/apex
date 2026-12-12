import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LoadedGameGLBs } from '../glbAssetLoader';
import type { BuildingCollider } from '../viceCityWorld';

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
  /** Max horizontal span (metres) inside the 42m x 42m block pad so sidewalks/roads stay 100% clear. */
  targetSpanM: number;
  /** Optional vertical stretch multiplier for tall glass skyscrapers. */
  heightScale?: number;
  /** Quarter-turn yaw (radians: 0, PI/2, PI, -PI/2) facing nearest main avenue. */
  yawRad: number;
}

/**
 * 15 curated Downtown, Brickell, Bayfront & Ocean-side city block centers (`40 + 80*k`),
 * verified 100% free of signature landmarks, parks, highway corridors, and walk-in interior test doors.
 */
export const TRIPO_BUILDING_PLOTS: readonly TripoBuildingPlotSpec[] = [
  { id: 'downtown-glass-supertall-se', bx: 40, bz: 120, asset: { type: 'glass', index: 4 }, targetSpanM: 35.5, heightScale: 1.55, yawRad: 0 },
  { id: 'bayfront-glass-tower-ne', bx: 120, bz: -120, asset: { type: 'glass', index: 6 }, targetSpanM: 34.5, heightScale: 1.15, yawRad: -Math.PI / 2 },
  { id: 'midtown-glass-tower-nnw', bx: -40, bz: -200, asset: { type: 'glass', index: 8 }, targetSpanM: 35.0, heightScale: 1.25, yawRad: 0 },
  { id: 'brickell-glass-center', bx: 120, bz: 200, asset: { type: 'glass', index: 1 }, targetSpanM: 36.5, heightScale: 1.45, yawRad: -Math.PI / 2 },
  { id: 'oceanside-pizza-restaurant', bx: 200, bz: 120, asset: { type: 'pizza' }, targetSpanM: 35.0, heightScale: 1.0, yawRad: -Math.PI / 2 },
  { id: 'southbeach-lodge-restaurant', bx: 200, bz: 200, asset: { type: 'lodge1' }, targetSpanM: 36.0, heightScale: 1.0, yawRad: -Math.PI / 2 },
  { id: 'bayfront-lodge-bistro', bx: 200, bz: -40, asset: { type: 'lodge2' }, targetSpanM: 36.0, heightScale: 1.0, yawRad: -Math.PI / 2 },
  { id: 'south-downtown-glass-hq', bx: 40, bz: 280, asset: { type: 'glass', index: 7 }, targetSpanM: 37.0, heightScale: 1.45, yawRad: 0 },
  { id: 'south-atrium-glass-tower', bx: -40, bz: 280, asset: { type: 'glass', index: 2 }, targetSpanM: 36.5, heightScale: 1.4, yawRad: Math.PI / 2 },
  { id: 'brickell-glass-plaza', bx: 120, bz: 280, asset: { type: 'glass', index: 5 }, targetSpanM: 37.0, heightScale: 1.35, yawRad: 0 },
  { id: 'north-curtainwall-tower', bx: 120, bz: -280, asset: { type: 'glass', index: 3 }, targetSpanM: 36.0, heightScale: 1.65, yawRad: -Math.PI / 2 },
  { id: 'north-glass-pavilion', bx: 40, bz: -280, asset: { type: 'glass', index: 0 }, targetSpanM: 37.0, heightScale: 1.35, yawRad: Math.PI },
  { id: 'north-midtown-glass-spire', bx: -40, bz: -280, asset: { type: 'glass', index: 4 }, targetSpanM: 35.0, heightScale: 1.45, yawRad: Math.PI / 2 },
  { id: 'south-ocean-pizzeria', bx: 200, bz: 280, asset: { type: 'pizza' }, targetSpanM: 34.5, heightScale: 1.0, yawRad: Math.PI },
  { id: 'north-bayfront-glass-spire', bx: 200, bz: -280, asset: { type: 'glass', index: 6 }, targetSpanM: 34.5, heightScale: 1.1, yawRad: Math.PI },
];

const RESERVED_TRIPO_BLOCKS = new Set<string>(
  TRIPO_BUILDING_PLOTS.map((p) => `${p.bx}:${p.bz}`),
);

export function isTripoReservedBuildingBlock(bx: number, bz: number): boolean {
  return RESERVED_TRIPO_BLOCKS.has(`${bx}:${bz}`);
}

let sharedUntexturedCurtainGlassMat: THREE.MeshPhysicalMaterial | null = null;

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

/**
 * Spawns all 12 unique Tripo3D Modern Glass Skyscrapers & Realistic Restaurants onto their reserved
 * Leonida city blocks with full rooftop/facade BuildingColliders and Cannon physics bodies.
 */
export function spawnTripoArchitecturalBuildings(
  glbs: LoadedGameGLBs,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  getGroundHeightAt: (x: number, z: number, currentY?: number) => number,
  registerCollider: (b: BuildingCollider) => void,
): THREE.Group[] {
  const roots: THREE.Group[] = [];
  const materialCache = new WeakMap<THREE.Material, THREE.Material>();

  for (const plot of TRIPO_BUILDING_PLOTS) {
    const gltf = resolvePlotGltf(glbs, plot.asset);
    if (!gltf) continue;

    const clone = gltf.scene.clone(true);
    clone.rotation.y = plot.yawRad;
    clone.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(clone);
    const rawW = rawBox.max.x - rawBox.min.x;
    const rawH = rawBox.max.y - rawBox.min.y;
    const rawD = rawBox.max.z - rawBox.min.z;
    if (rawW <= 1e-4 || rawH <= 1e-4 || rawD <= 1e-4) continue;

    const horizScale = plot.targetSpanM / Math.max(rawW, rawD);
    const vertScale = horizScale * (plot.heightScale ?? 1.0);
    clone.scale.set(horizScale, vertScale, horizScale);
    clone.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(clone);
    const cx = (scaledBox.min.x + scaledBox.max.x) * 0.5;
    const cz = (scaledBox.min.z + scaledBox.max.z) * 0.5;
    clone.position.set(-cx, -scaledBox.min.y, -cz);

    const finalW = Math.min(39.5, scaledBox.max.x - scaledBox.min.x);
    const finalD = Math.min(39.5, scaledBox.max.z - scaledBox.min.z);
    const finalH = scaledBox.max.y - scaledBox.min.y;
    const isGlassTower = plot.asset.type === 'glass';

    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = finalH < 45;
      obj.receiveShadow = true;
      const base = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const std = base instanceof THREE.MeshStandardMaterial ? base : null;
      if (!std || !std.map) {
        obj.material = getCurtainWallGlassMaterial();
        return;
      }
      let enhanced = materialCache.get(std);
      if (!enhanced) {
        const m = std.clone();
        m.envMapIntensity = isGlassTower ? 1.52 : 1.28;
        m.roughness = isGlassTower
          ? Math.min(0.42, Math.max(0.14, std.roughness * 0.72))
          : Math.max(0.45, std.roughness);
        m.metalness = isGlassTower ? Math.max(0.35, std.metalness) : std.metalness;
        if (m.normalMap) {
          m.normalScale = new THREE.Vector2(1.3, 1.3);
        }
        materialCache.set(std, m);
        enhanced = m;
      }
      obj.material = enhanced;
    });

    const groundY = Math.max(0, getGroundHeightAt(plot.bx, plot.bz, 0));
    const root = new THREE.Group();
    root.name = `TripoBuilding_${plot.id}`;
    root.position.set(plot.bx, groundY + 0.04, plot.bz);
    root.add(clone);
    scene.add(root);
    roots.push(root);

    // Register slightly inset solid core collider so rooftop landings & street collisions feel crisp
    const halfW = Math.max(3.0, finalW * 0.46);
    const halfD = Math.max(3.0, finalD * 0.46);
    const roofY = groundY + finalH;
    registerCollider({
      minX: plot.bx - halfW,
      maxX: plot.bx + halfW,
      minZ: plot.bz - halfD,
      maxZ: plot.bz + halfD,
      roofY,
    });

    const body = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(halfW, finalH * 0.5, halfD)),
      position: new CANNON.Vec3(plot.bx, groundY + finalH * 0.5, plot.bz),
    });
    physicsWorld.addBody(body);
  }

  return roots;
}
