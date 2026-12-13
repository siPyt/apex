import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { BuildingCollider, DestructibleProp, DestructiblePropKind } from '../viceCityWorld';
import { isCityParkBlock, isReservedCorridorBlock } from './worldLayout';
import { isTripoReservedBuildingBlock } from './tripoBuildings';
import {
  createArtDecoStuccoMaterial,
  createGroundContactShadowMaterial,
  createSuburbanHouseMaterial,
  createUltraHDGlassTowerMaterial,
  createWeatheredConcreteMaterial,
  getSharedDetailMaps,
} from './worldMaterials';
import {
  createLandmarkAndInteriorBuilder,
  type AerialDroneActor,
  type EnterableShellOptions,
  type SkywayTrainActor,
} from './uniqueLandmarksAndInteriors';

/**
 * Deterministic spatial hash in [0, 1) for `(bx, bz)` so `getCustomNeighborhoodBlockInfo`
 * and `buildDiverseBuildingsAndNeighborhoods` agree 100% on sporadic block selection!
 */
export function blockSporadicHash(bx: number, bz: number, salt = 0): number {
  let h = Math.imul(bx * 374761393 + salt * 1013904223, 668265263) ^ Math.imul(bz, 2147483647);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export type CustomBlockKind =
  | 'none'
  | 'signature_landmark'
  | 'tripo_building'
  | 'twisted_condo'
  | 'cyl_condo'
  | 'brick_alley'
  | 'parking_garage'
  | 'gas_station'
  | 'motel'
  | 'strip_mall'
  | 'rundown_hood_alley'
  | 'blighted_tenement_alley'
  | 'industrial_plant'
  | 'industrial_warehouse_alley'
  | 'gated_estate'
  | 'fenced_suburb';

const SIGNATURE_LANDMARK_COORDS = new Set<string>([
  '40:40',     // Leonida Central Bank & Gold Vault
  '40:-40',    // Solaris Helical Twisted Sky-Condo
  '120:-40',   // Atlantis Sky-Court Cutout Tower
  '-120:-40',  // Leonida Metro Police Precinct & Locked Motor Pool
  '200:40',    // Club Babylon Art-Deco Cinema & Nightclub Palace
  '-280:-120', // Vice Hyperbolic Cooling-Tower Power & Refinery Megaplant
  '-200:200',  // Santa Maria Old Little Havana Mission Church
  '40:-200',   // Leonida Trauma & Emergency Medical Center
  '120:120',   // Vice Exotic & Heavy Motors Showroom
  '120:40',    // Leonida City Hall & Civic Rotunda
]);

/**
 * Single source of truth deciding which sporadic archetype occupies `(bx, bz)`.
 * Ensures organic block-by-block variety (no rigid uniform cookie-cutter grids!)
 * while anchoring recognizable GTA 6 neighborhoods close to spawn `(0, 0, 16)`:
 * - Southwest (`bx = -680..-120, bz = +120..+760`): Bad Part of Town (run-down shotgun houses, crooked/open gates & walkable alleys)
 * - Northwest (`bx = -920..-200, bz = -680..-40`): Walkable Industrial Plants, Smokestacks, Tank Farms & Factory Alleys
 * - Downtown / Midtown / North / Star Island / West Mainland: Sporadic mix of skyscrapers, cylindrical condos, brick lofts, garages, motels, gas stations, gated estates & fenced homes!
 */
export function getCustomNeighborhoodBlockInfo(
  bx: number,
  bz: number,
): { occupied: boolean; needsLawnPad: boolean; needsDirtYard: boolean; kind: CustomBlockKind } {
  const none = { occupied: false, needsLawnPad: false, needsDirtYard: false, kind: 'none' as const };
  if (isReservedCorridorBlock(bx, bz) || isCityParkBlock(bx, bz)) return none;
  if (SIGNATURE_LANDMARK_COORDS.has(`${bx}:${bz}`)) {
    return {
      occupied: true,
      needsLawnPad: bx === -200 && bz === 200,
      needsDirtYard: false,
      kind: 'signature_landmark',
    };
  }
  if (isTripoReservedBuildingBlock(bx, bz)) {
    return {
      occupied: true,
      needsLawnPad: false,
      needsDirtYard: false,
      kind: 'tripo_building',
    };
  }
  // Keep Vice Port container terminal clear on East Peninsula south-east
  if (bx >= -920 && bx <= 280 && bz >= 840) return none;
  // Keep Ocean Drive beachfront row predominantly Art-Deco with sporadic motels/garages
  if (bx === 280 && bz >= -2360 && bz <= 760) {
    const rOcean = blockSporadicHash(bx, bz, 11);
    if (rOcean < 0.14) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    if (rOcean < 0.22) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
    return none;
  }

  const r = blockSporadicHash(bx, bz, 1);
  const r2 = blockSporadicHash(bx, bz, 2);

  // 1. Immediate Spawn Showcase Ring (`|bx| <= 120, |bz| <= 120`) — Monumental urban density right around `(0, 0, 16)`!
  if (bx === 40 && bz === -40) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
  if (bx === -40 && bz === -40) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
  if (bx === -40 && bz === 40) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'parking_garage' };
  if (bx === -40 && bz === -120) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
  if (bx === -120 && bz === -120) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
  if (bx === -120 && bz === 40) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
  if (bx === -120 && bz === 120) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'blighted_tenement_alley' };
  if (bx === -200 && bz === -120) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'industrial_plant' };

  // 2. BAD PART OF TOWN: South-West / Little Haiti Blighted Hood & Walkable Alleys (`bx = -680..-120, bz = 120..760`)
  if (bx >= -680 && bx <= -120 && bz >= 120 && bz <= 760) {
    if (bx === -120) {
      // Transition edge bordering Downtown: mid-rise 6-8 story tenements, brick lofts & commercial blocks instead of 1-story shacks
      if (r < 0.52) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'blighted_tenement_alley' };
      if (r < 0.80) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
      return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    }
    if (r < 0.46) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'rundown_hood_alley' };
    if (r < 0.72) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'blighted_tenement_alley' };
    if (r < 0.83) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    if (r < 0.91) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    if (r < 0.96) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'industrial_warehouse_alley' };
  }

  // 3. INDUSTRIAL PART OF TOWN: Walkable Chemical/Refinery Plants & Factory Alleys (`bx = -1000..-200, bz = -760..-40`)
  if (bx >= -1000 && bx <= -200 && bz >= -760 && bz <= -40) {
    if (r < 0.46) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'industrial_plant' };
    if (r < 0.74) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'industrial_warehouse_alley' };
    if (r < 0.83) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    if (r < 0.91) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'blighted_tenement_alley' };
    return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
  }

  // 4. Transition Corridor (`bx = -1000..-200, bz = 40`) — Gritty Calle Ocho / Industrial-to-Hood Strip!
  if (bx >= -1000 && bx <= -200 && bz === 40) {
    if (r < 0.28) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'blighted_tenement_alley' };
    if (r < 0.52) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    if (r < 0.72) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    if (r < 0.88) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'rundown_hood_alley' };
  }

  // 5. Downtown, Midtown & Coral Gables Sporadic Mix (`bx = -120..200, bz = -1400..760`)
  // Mixes skyscrapers (`none` -> handled by 5-silhouette glassTowers) sporadically with brick lofts, cylindrical condos,
  // parking garages, gas stations, motels, gated estates & fenced homes!
  if (bx >= -120 && bx <= 200 && bz >= -1400 && bz <= 760) {
    // North Midtown / Coral Gables (`bz = -760..-280`): sporadic mix of Gated Mansions, Condos, Brick Apartments &Fenced Homes!
    if (bz <= -280 && bz >= -760) {
      if (r < 0.36) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'gated_estate' };
      if (r < 0.54) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'fenced_suburb' };
      if (r < 0.68) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
      if (r < 0.78) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
      if (r < 0.85) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
      if (r < 0.90) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
      return none; // ~10% high-rise tower accent!
    }

    // Core Downtown & South Midtown (`bz = -200..760`): keep inner Downtown high-rise & substantial urban structures!
    const inInnerDowntown = Math.abs(bx) <= 120 && Math.abs(bz) <= 200;
    if (r < 0.12) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'twisted_condo' };
    if (r < 0.24) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
    if (r < 0.36) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
    if (r < 0.44) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'parking_garage' };
    if (!inInnerDowntown && r < 0.49) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    if (!inInnerDowntown && r < 0.55) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    if (!inInnerDowntown && r < 0.59 && Math.abs(bz) > 200) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    return none;
  }

  // 6. Outer North Peninsula (`bx = -1000..200, bz = -2440..-760`) — Sporadic Fenced Suburbs, Gated Estates, Condos, Malls & Lofts
  if (bx >= -1000 && bx <= 200 && bz < -760 && bz >= -2440) {
    if (r < 0.34) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'fenced_suburb' };
    if (r < 0.50) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'gated_estate' };
    if (r < 0.64) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
    if (r < 0.74) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
    if (r < 0.82) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    if (r < 0.89) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    if (r < 0.94) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    return none;
  }

  // 7. Star Island & North Bay Harbor Island — Sporadic Waterfront Gated Estates & Cylindrical Towers
  if (bx >= 840 && bx <= 1480 && bz >= -2280 && bz <= 840) {
    if (bz <= -1480) {
      if (bx === 840 || bx === 1480 || bz <= -2200) {
        if (r2 < 0.55) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'gated_estate' };
      }
      if (r < 0.32) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
      if (r < 0.46) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
      return none;
    }
    if (Math.abs(bz) <= 760 && Math.abs(bz) >= 100 && Math.abs(bz - -640) >= 38) {
      if (bx === 840 || bx === 1480) {
        if (r2 < 0.68) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'gated_estate' };
        return none;
      }
      if (r < 0.28) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
      return none;
    }
  }

  // 8. West Mainland Port Gellhorn (`bx = -2520..-1160, bz = -2440..840`) — Sporadic Fenced Homes, Run-Down Pockets, Plants, Strip Malls & Motels
  if (bx >= -2520 && bx <= -1160 && bz >= -2440 && bz <= 840) {
    if (r < 0.26) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'fenced_suburb' };
    if (r < 0.38) return { occupied: true, needsLawnPad: false, needsDirtYard: true, kind: 'rundown_hood_alley' };
    if (r < 0.46) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'industrial_plant' };
    if (r < 0.54) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'strip_mall' };
    if (r < 0.61) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    if (r < 0.66) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'gas_station' };
    if (r < 0.72) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'brick_alley' };
    return none;
  }

  // 9. East Atlantic Barrier Island (`bx = 1800..2280, bz = -2360..1240`) — Urban Resort Mix
  if (bx >= 1800 && bx <= 2280 && bz >= -2360 && bz <= 1240 && Math.abs(bz) >= 90 && Math.abs(bz - -640) >= 45 && Math.abs(bz - -1280) >= 45 && Math.abs(bz - -1920) >= 45) {
    if (r < 0.24) return { occupied: true, needsLawnPad: true, needsDirtYard: false, kind: 'gated_estate' };
    if (r < 0.38) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'cyl_condo' };
    if (r < 0.48) return { occupied: true, needsLawnPad: false, needsDirtYard: false, kind: 'motel' };
    return none;
  }

  return none;
}

/**
 * Photorealistic World-Space Red/Brown Clay Brick Masonry & Recessed Window PBR Material.
 */
export function createRedBrickMasonryMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const detail = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
    clearcoat: 0.08,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.88,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneDiff = { value: detail.diff };
    shader.uniforms.uStoneNor = { value: detail.nor };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBrickWorld;\nvarying vec3 vBrickNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpB = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpB = instanceMatrix * wpB;
         #endif
         wpB = modelMatrix * wpB;
         vBrickWorld = wpB.xyz;
         mat3 nMB = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMB = nMB * mat3(instanceMatrix);
         #endif
         vBrickNorm = normalize(nMB * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uStoneDiff;
         uniform sampler2D uStoneNor;
         varying vec3 vBrickWorld;
         varying vec3 vBrickNorm;
         float hashBrick(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.23);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 baseTint = diffuseColor.rgb;
         float isRoofB = step(0.7, abs(vBrickNorm.y));
         float hCoordB = abs(vBrickNorm.x) > 0.5 ? vBrickWorld.z : vBrickWorld.x;
         vec3 grainB = texture2D(uStoneDiff, vec2(hCoordB, vBrickWorld.y) / 3.2).rgb;
         vec3 fineGrainB = texture2D(uStoneDiff, vec2(hCoordB, vBrickWorld.y) / 0.85).rgb;

         if (isRoofB > 0.5) {
           vec3 tarGrain = texture2D(uStoneDiff, vBrickWorld.xz / 4.2).rgb;
           diffuseColor.rgb = vec3(0.18, 0.18, 0.19) * (0.76 + 0.48 * tarGrain.r);
         } else {
           float row = floor(vBrickWorld.y / 0.088);
           float brickX = (hCoordB + mod(row, 2.0) * 0.135) / 0.27;
           vec2 bCell = vec2(floor(brickX), row);
           vec2 bFrac = fract(vec2(brickX, vBrickWorld.y / 0.088));
           float mortarX = 1.0 - smoothstep(0.045, 0.09, min(bFrac.x, 1.0 - bFrac.x));
           float mortarY = 1.0 - smoothstep(0.08, 0.16, min(bFrac.y, 1.0 - bFrac.y));
           float mortar = clamp(max(mortarX, mortarY), 0.0, 1.0);
           float bVar = 0.80 + 0.38 * hashBrick(bCell);
           float kilnShade = mix(0.88, 1.12, hashBrick(bCell + vec2(19.3, 7.1)));
           vec3 brickCol = baseTint * bVar * kilnShade * (0.76 + 0.34 * grainB.r + 0.14 * fineGrainB.g);
           // Recessed mortar shadow groove
           vec3 mortarCol = vec3(0.56, 0.53, 0.48) * (0.76 + 0.34 * fineGrainB.r);
           vec3 wallCol = mix(brickCol, mortarCol, mortar);

           float storyY = mod(vBrickWorld.y, 3.6);
           // Carved limestone belt course & ground rusticated granite plinth
           float stoneBand = step(3.36, storyY) + step(vBrickWorld.y, 1.15);
           vec3 limestoneCol = vec3(0.77, 0.73, 0.66) * (0.84 + 0.30 * grainB.r);
           wallCol = mix(wallCol, limestoneCol, clamp(stoneBand, 0.0, 1.0));

           float winBay = fract(hCoordB / 3.1);
           float inWinX = step(0.22, winBay) * step(winBay, 0.78);
           float inWinY = vBrickWorld.y > 3.7 ? step(0.76, storyY) * step(storyY, 2.68) : step(0.32, vBrickWorld.y) * step(vBrickWorld.y, 2.86);
           float winMask = inWinX * inWinY;

           // 3D brick reveal shadow around recessed window opening
           float revealTopShadow = smoothstep(2.34, 2.68, storyY) * 0.44;
           float revealSideShadow = (1.0 - smoothstep(0.22, 0.28, winBay) + smoothstep(0.72, 0.78, winBay)) * 0.32;
           float revealAO = clamp(1.0 - revealTopShadow - revealSideShadow, 0.42, 1.0);

           // Multi-pane double-hung architectural window mullions, meeting rail & outer casing
           float outerFrame = step(abs(winBay - 0.235), 0.018) + step(abs(winBay - 0.765), 0.018);
           float centerMullion = step(abs(winBay - 0.5), 0.016);
           float meetingRail = step(abs(storyY - 1.74), 0.036) + step(abs(storyY - 2.24), 0.018);
           float sash = winMask * clamp(outerFrame + centerMullion + meetingRail, 0.0, 1.0);

           vec2 roomCell = vec2(floor(hCoordB / 3.1), floor(vBrickWorld.y / 3.6));
           float litSeed = hashBrick(roomCell);
           float roomTone = hashBrick(roomCell + vec2(41.7, 13.9));
           float paneV = clamp((storyY - 0.76) / 1.92, 0.0, 1.0);
           // Realistic 3D interior room parallax gradient + sky-horizon low-E glass reflection (never flat solid blue!)
           vec3 skyReflect = mix(vec3(0.46, 0.56, 0.66), vec3(0.18, 0.27, 0.38), paneV);
           vec3 warmInterior = mix(vec3(0.94, 0.77, 0.52), vec3(0.36, 0.25, 0.16), paneV) * (0.84 + 0.32 * roomTone);
           vec3 dayInterior = mix(vec3(0.26, 0.28, 0.30), vec3(0.11, 0.14, 0.18), paneV);
           float shadeBlind = step(1.0 - 0.35 * roomTone, paneV) * step(0.45, roomTone);
           vec3 unlitGlass = mix(dayInterior, skyReflect, 0.54);
           vec3 winCol = litSeed > 0.56 ? mix(warmInterior, skyReflect, 0.22) : unlitGlass;
           winCol = mix(winCol, vec3(0.74, 0.70, 0.63), shadeBlind * 0.55);
           winCol *= revealAO;

           // Carved limestone header lintel + center keystone + projecting stone sill
           float isUpper = step(3.7, vBrickWorld.y);
           float headerLintel = step(0.17, winBay) * step(winBay, 0.83) * step(2.68, storyY) * step(storyY, 2.94) * isUpper;
           float keystone = step(0.44, winBay) * step(winBay, 0.56) * step(2.68, storyY) * step(storyY, 3.04) * isUpper;
           float stoneSill = step(0.18, winBay) * step(winBay, 0.82) * step(0.56, storyY) * step(storyY, 0.76) * isUpper;
           float sillUnderShadow = step(0.19, winBay) * step(winBay, 0.81) * step(0.46, storyY) * step(storyY, 0.56) * isUpper;
           wallCol *= mix(1.0, 0.62, sillUnderShadow);
           wallCol = mix(wallCol, limestoneCol * 1.05, clamp(headerLintel + stoneSill, 0.0, 1.0));
           wallCol = mix(wallCol, limestoneCol * 1.14, clamp(keystone, 0.0, 1.0));

           vec3 sashCol = vec3(0.82, 0.80, 0.76);
           vec3 finalWin = mix(winCol, sashCol, sash);
           diffuseColor.rgb = mix(wallCol, finalWin, winMask);
           diffuseColor.rgb *= mix(0.56, 1.0, smoothstep(0.0, 3.2, vBrickWorld.y));
         }
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         if (abs(vBrickNorm.y) < 0.7) {
           float hNB = abs(vBrickNorm.x) > 0.5 ? vBrickWorld.z : vBrickWorld.x;
           float sNB = mod(vBrickWorld.y, 3.6);
           float wNB = fract(hNB / 3.1);
           float inWN = step(0.22, wNB) * step(wNB, 0.78) * (vBrickWorld.y > 3.7 ? step(0.76, sNB) * step(sNB, 2.68) : step(0.32, vBrickWorld.y) * step(vBrickWorld.y, 2.86));
           vec3 stoneN = texture2D(uStoneNor, vec2(hNB, vBrickWorld.y) / 1.8).xyz * 2.0 - 1.0;
           float rowN = floor(vBrickWorld.y / 0.088);
           vec2 bFN = fract(vec2((hNB + mod(rowN, 2.0) * 0.135) / 0.27, vBrickWorld.y / 0.088));
           float bevelX = (smoothstep(0.0, 0.12, bFN.x) - smoothstep(0.88, 1.0, bFN.x) - 0.0) * 0.35;
           float bevelY = (smoothstep(0.0, 0.18, bFN.y) - smoothstep(0.82, 1.0, bFN.y)) * 0.42;
           vec3 tangentU = abs(vBrickNorm.x) > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
           vec3 brickPerturb = tangentU * (stoneN.x * 0.32 + bevelX) + vec3(0.0, 1.0, 0.0) * (stoneN.y * 0.32 + bevelY);
           normal = normalize(normal + brickPerturb * (1.0 - inWN));
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (abs(vBrickNorm.y) < 0.7) {
           float hCB = abs(vBrickNorm.x) > 0.5 ? vBrickWorld.z : vBrickWorld.x;
           float sYB = mod(vBrickWorld.y, 3.6);
           float wBX = fract(hCB / 3.1);
           float wM = step(0.22, wBX) * step(wBX, 0.78) * (vBrickWorld.y > 3.7 ? step(0.76, sYB) * step(sYB, 2.68) : step(0.32, vBrickWorld.y) * step(vBrickWorld.y, 2.86));
           roughnessFactor = mix(0.86, 0.06, wM);
         }
        `,
      );
  };

  return mat;
}

/**
 * Gritty Weathered Cinderblock, Peeling Stucco, Water-Stain & Boarded-Plywood Window Material
 * for the "Bad Part of Town" (run-down shotgun houses, blighted tenements & back alleys).
 */
export function createRunDownBlightMaterial(texLoader?: THREE.TextureLoader): THREE.MeshStandardMaterial {
  const detail = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneDiff = { value: detail.diff };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlightWorld;\nvarying vec3 vBlightNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpR = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpR = instanceMatrix * wpR;
         #endif
         wpR = modelMatrix * wpR;
         vBlightWorld = wpR.xyz;
         mat3 nMR = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMR = nMR * mat3(instanceMatrix);
         #endif
         vBlightNorm = normalize(nMR * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uStoneDiff;
         varying vec3 vBlightWorld;
         varying vec3 vBlightNorm;
         float hashBlight(vec2 p) {
           p = fract(p * vec2(233.34, 851.73));
           p += dot(p, p + 23.45);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 basePaint = diffuseColor.rgb;
         float hC = abs(vBlightNorm.x) > 0.5 ? vBlightWorld.z : vBlightWorld.x;
         vec3 stoneG = texture2D(uStoneDiff, vec2(hC, vBlightWorld.y) / 2.8).rgb;

         if (abs(vBlightNorm.y) > 0.7) {
           // Stained tar-paper & rusted patching roof
           diffuseColor.rgb = vec3(0.18, 0.16, 0.15) * (0.7 + 0.55 * stoneG.r);
         } else {
           // Underlying 0.40m x 0.20m raw concrete cinderblock courses showing through peeling paint!
           float cRow = floor(vBlightWorld.y / 0.20);
           float cCol = (hC + mod(cRow, 2.0) * 0.20) / 0.40;
           vec2 cFrac = fract(vec2(cCol, vBlightWorld.y / 0.20));
           float blockJoint = step(cFrac.x, 0.06) + step(cFrac.y, 0.10);
           vec3 rawCinder = vec3(0.42, 0.41, 0.39) * (0.78 + 0.45 * stoneG.r) * (1.0 - 0.25 * clamp(blockJoint, 0.0, 1.0));

           // Peeling paint blotches + vertical rust/mold water-damage streaks
           float peelPatch = smoothstep(0.44, 0.66, stoneG.r * 0.7 + 0.3 * sin(hC * 1.9 + vBlightWorld.y * 1.3));
           vec3 wall = mix(basePaint * (0.76 + 0.38 * stoneG.g), rawCinder, peelPatch * 0.68);
           float leakB = clamp(0.5 + 0.5 * sin(hC * 5.3 + sin(hC * 1.7) * 2.0), 0.0, 1.0);
           float leak2 = leakB * leakB;
           float leakStreak = leak2 * leak2 * leak2 * smoothstep(0.5, 3.2, vBlightWorld.y);
           wall *= 1.0 - leakStreak * 0.36;

           // Windows every 3.4m: ~38% boarded up with weathered OSB plywood, ~24% dim yellow bulb, ~38% dark burglar-bar glass!
           float storyY = mod(vBlightWorld.y, 3.2);
           float wBay = fract(hC / 3.4);
           float winMask = step(0.26, wBay) * step(wBay, 0.74) * step(0.85, storyY) * step(storyY, 2.35);
           float cellSeed = hashBlight(vec2(floor(hC / 3.4), floor(vBlightWorld.y / 3.2)));

           vec3 winVisual;
           if (cellSeed < 0.38) {
             // Nailed plywood / OSB boards over broken window!
             float plank = step(0.86, fract(storyY * 4.5));
             winVisual = vec3(0.54, 0.41, 0.26) * (0.75 + 0.4 * stoneG.r) * (1.0 - 0.35 * plank);
           } else if (cellSeed < 0.62) {
             // Grimy bare-bulb lit tenement room with iron security bars
             float bars = step(abs(fract(wBay * 14.0) - 0.5), 0.12);
             winVisual = mix(vec3(0.76, 0.58, 0.30), vec3(0.10, 0.10, 0.11), bars);
           } else {
             // Dark broken/dusty glass with iron security bars
             float bars = step(abs(fract(wBay * 14.0) - 0.5), 0.12);
             winVisual = mix(vec3(0.05, 0.07, 0.09), vec3(0.16, 0.16, 0.17), bars);
           }

           diffuseColor.rgb = mix(wall, winVisual, winMask);
           // Heavy alley mud, splash & soot grime along lower 2.2m
           diffuseColor.rgb *= mix(0.34, 1.0, smoothstep(0.0, 2.2, vBlightWorld.y));
         }
        `,
      );
  };

  return mat;
}

/**
 * Industrial Corrugated Galvanized / Rust-Stained Steel Material
 * for chemical plant boiler halls, refineries, storage tanks, silos & factory sheds.
 */
export function createIndustrialCorrugatedMaterial(texLoader?: THREE.TextureLoader): THREE.MeshStandardMaterial {
  const detail = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.54,
    metalness: 0.68,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneDiff = { value: detail.diff };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIndWorld;\nvarying vec3 vIndNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpI = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpI = instanceMatrix * wpI;
         #endif
         wpI = modelMatrix * wpI;
         vIndWorld = wpI.xyz;
         mat3 nMI = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMI = nMI * mat3(instanceMatrix);
         #endif
         vIndNorm = normalize(nMI * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uStoneDiff;
         varying vec3 vIndWorld;
         varying vec3 vIndNorm;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float hCI = abs(vIndNorm.x) > 0.5 ? vIndWorld.z : vIndWorld.x;
         vec3 grimeI = texture2D(uStoneDiff, vec2(hCI, vIndWorld.y) / 4.2).rgb;
         // Vertical corrugated steel ribs + horizontal bolted panel seams every 2.6m
         float rib = 0.84 + 0.16 * sin(hCI * 38.0);
         float seamY = fract(vIndWorld.y / 2.6);
         float seamMask = step(seamY, 0.045);
         vec3 steel = diffuseColor.rgb * rib * (0.80 + 0.36 * grimeI.r);
         // Rust oxidation bleeding down from horizontal panel seams & base!
         float rust = clamp(seamMask * 0.75 + exp(-seamY * 7.0) * 0.42 * grimeI.r + (1.0 - smoothstep(0.0, 2.4, vIndWorld.y)) * 0.55, 0.0, 0.85);
         diffuseColor.rgb = mix(steel, vec3(0.38, 0.19, 0.11) * (0.7 + 0.5 * grimeI.g), rust);
        `,
      );
  };

  return mat;
}

/**
 * Alpha-tested Ornamental / Rusted Black Wrought-Iron Picket Fence & Gate Grille Material.
 */
export function createWroughtIronGateMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 14, w, 12);
  ctx.fillRect(0, 42, w, 8);
  ctx.fillRect(0, h - 22, w, 14);
  ctx.fillRect(0, Math.floor(h * 0.54), w, 8);

  for (let x = 8; x < w; x += 16) {
    ctx.fillRect(x - 3, 16, 6, h - 24);
    ctx.beginPath();
    ctx.moveTo(x - 5, 16);
    ctx.lineTo(x, 2);
    ctx.lineTo(x + 5, 16);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#1f2228';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x + 8, 30, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillRect(0, 8, 9, h - 14);
  ctx.fillRect(w - 9, 8, 9, h - 14);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;

  return new THREE.MeshStandardMaterial({
    color: 0x1a1d22,
    alphaMap: tex,
    map: tex,
    alphaTest: 0.42,
    roughness: 0.42,
    metalness: 0.82,
    side: THREE.DoubleSide,
  });
}

/**
 * Alpha-tested Galvanized Diamond-Mesh Chain-Link Security Fence & Gate Material.
 */
export function createChainLinkFenceMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  ctx.fillStyle = '#8f98a2';
  ctx.fillRect(0, 4, s, 9);
  ctx.fillRect(0, s - 10, s, 9);
  ctx.fillRect(0, 0, 7, s);
  ctx.fillRect(s - 7, 0, 7, s);

  ctx.strokeStyle = 'rgba(168, 177, 186, 0.90)';
  ctx.lineWidth = 3.2;
  const step = 22;
  for (let d = -s; d < s * 2; d += step) {
    ctx.beginPath();
    ctx.moveTo(d, 10);
    ctx.lineTo(d + s, s - 8);
    ctx.moveTo(d + s, 10);
    ctx.lineTo(d, s - 8);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);

  return new THREE.MeshStandardMaterial({
    color: 0x9da7b2,
    map: tex,
    alphaMap: tex,
    alphaTest: 0.35,
    roughness: 0.48,
    metalness: 0.74,
    side: THREE.DoubleSide,
  });
}

function createWoodPrivacyFenceMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8b8a2';
  ctx.fillRect(0, 0, s, s);

  for (let x = 0; x < s; x += 16) {
    const shade = 170 + ((x * 37) % 42);
    ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.90)}, ${Math.round(shade * 0.77)})`;
    ctx.fillRect(x + 1, 0, 14, s);
    ctx.fillStyle = '#332b23';
    ctx.fillRect(x, 0, 1.5, s);
  }
  ctx.fillStyle = 'rgba(68, 54, 40, 0.48)';
  ctx.fillRect(0, 36, s, 9);
  ctx.fillRect(0, s - 48, s, 9);
  const aoGrad = ctx.createLinearGradient(0, s - 46, 0, s);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(18,16,12,0.62)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, s - 46, s, 46);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);

  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    roughness: 0.89,
    metalness: 0.02,
  });
}

function createSectionalGarageDoorMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dbd7cf';
  ctx.fillRect(0, 0, s, s);

  for (let row = 0; row < 4; row++) {
    const y = row * 62 + 6;
    ctx.strokeStyle = '#8f8a82';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, y, s - 16, 52);
    for (let col = 0; col < 4; col++) {
      const px = 16 + col * 58;
      if (row === 0) {
        ctx.fillStyle = '#18222d';
        ctx.fillRect(px, y + 10, 48, 30);
      } else {
        ctx.strokeStyle = '#aca79e';
        ctx.lineWidth = 3;
        ctx.strokeRect(px, y + 9, 48, 34);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.58,
    metalness: 0.22,
  });
}

interface BoxItem {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY?: number;
  rotZ?: number;
  color?: THREE.Color;
}

interface PlaneItem {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  rotY: number;
  rotZ?: number;
}

interface CylItem {
  x: number;
  y: number;
  z: number;
  rTop: number;
  rBot: number;
  h: number;
  color: THREE.Color;
}

export interface DiverseWorldAdditions {
  extraDriveways: Array<{ x: number; z: number; rotY: number }>;
  skywayTrains: SkywayTrainActor[];
  cityDrones: AerialDroneActor[];
}

export function buildDiverseBuildingsAndNeighborhoods(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
  destructibles: DestructibleProp[],
  rand: () => number,
  extraEnterables: EnterableShellOptions[] = [],
  registerInterior?: (zone: import('../viceCityWorld').InteriorZone) => void,
): DiverseWorldAdditions {
  const dummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const extraDriveways: Array<{ x: number; z: number; rotY: number }> = [];

  const landmarkBuilder = createLandmarkAndInteriorBuilder(
    scene,
    physicsWorld,
    texLoader,
    registerCollider,
    destructibles,
    rand,
    registerInterior,
  );
  landmarkBuilder.buildSignatureLandmarksAndStreetDetails();
  for (const opt of extraEnterables) {
    landmarkBuilder.addEnterableBuilding(opt);
  }

  const brickBoxes: BoxItem[] = [];
  const blightBoxes: BoxItem[] = [];
  const industrialBoxes: BoxItem[] = [];
  const concreteBoxes: BoxItem[] = [];
  const destructibleWallBoxes: BoxItem[] = [];
  const stuccoBoxes: BoxItem[] = [];
  const houseWings: BoxItem[] = [];
  const roofPyramids: BoxItem[] = [];
  const woodFenceBoxes: BoxItem[] = [];
  const hedgeBoxes: BoxItem[] = [];
  const poolBoxes: BoxItem[] = [];
  const hvacBoxes: BoxItem[] = [];
  const dumpsterBoxes: BoxItem[] = [];
  const lanternGlowBoxes: BoxItem[] = [];
  const garageDoorPlanes: PlaneItem[] = [];
  const wroughtIronPlanes: PlaneItem[] = [];
  const chainLinkPlanes: PlaneItem[] = [];
  const aoFootprints: Array<[number, number, number, number]> = [];

  const wallInstHolder: { inst: THREE.InstancedMesh | null } = { inst: null };
  const woodFenceHolder: { inst: THREE.InstancedMesh | null } = { inst: null };
  const ironPlaneHolder: { inst: THREE.InstancedMesh | null } = { inst: null };
  const chainPlaneHolder: { inst: THREE.InstancedMesh | null } = { inst: null };

  const cylTowers: Array<{ x: number; z: number; r: number; h: number; tint: THREE.Color }> = [];
  const balconyRings: Array<{ x: number; y: number; z: number; r: number }> = [];
  const cylGlassRings: Array<{ x: number; y: number; z: number; r: number }> = [];
  const rectBalconies: BoxItem[] = [];
  const industrialCylinders: CylItem[] = [];

  // Solid walk-blocking & lightning-destructible barrier registration helpers!
  const registerBarrierDestructible = (
    kind: DestructiblePropKind,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotY: number,
    colorHex: number,
    holder: { inst: THREE.InstancedMesh | null },
    idx: number,
    skipCam = true,
  ) => {
    const cos = Math.abs(Math.cos(rotY));
    const sin = Math.abs(Math.sin(rotY));
    const halfX = Math.max(0.36, (w * cos + d * sin) * 0.5);
    const halfZ = Math.max(0.36, (w * sin + d * cos) * 0.5);
    const collider: BuildingCollider = {
      minX: x - halfX,
      maxX: x + halfX,
      minZ: z - halfZ,
      maxZ: z + halfZ,
      roofY: y + h * 0.5,
      disabled: false,
      skipCameraCollide: skipCam,
    };
    registerCollider(collider);
    destructibles.push({
      id: destructibles.length + 1,
      kind,
      x,
      y,
      z,
      w,
      h,
      d,
      rotY,
      colorHex,
      broken: false,
      collider,
      hideInstance: () => {
        if (holder.inst) {
          holder.inst.setMatrixAt(idx, zeroMat);
          holder.inst.instanceMatrix.needsUpdate = true;
        }
      },
    });
  };

  const addDestructibleIronFence = (x: number, y: number, z: number, w: number, h: number, rotY: number) => {
    const segs = Math.max(1, Math.round(w / 8.5));
    const segW = w / segs;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let i = 0; i < segs; i++) {
      const off = (i + 0.5 - segs * 0.5) * segW;
      const sx = x + off * cos;
      const sz = z - off * sin;
      const idx = wroughtIronPlanes.length;
      wroughtIronPlanes.push({ x: sx, y, z: sz, w: segW, h, rotY });
      registerBarrierDestructible('iron_gate', sx, y, sz, segW, h, 0.14, rotY, 0x1a1d22, ironPlaneHolder, idx, true);
    }
  };

  const addDestructibleChainFence = (x: number, y: number, z: number, w: number, h: number, rotY: number, rotZ = 0) => {
    const segs = Math.max(1, Math.round(w / 8.5));
    const segW = w / segs;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let i = 0; i < segs; i++) {
      const off = (i + 0.5 - segs * 0.5) * segW;
      const sx = x + off * cos;
      const sz = z - off * sin;
      const idx = chainLinkPlanes.length;
      chainLinkPlanes.push({ x: sx, y, z: sz, w: segW, h, rotY, rotZ });
      registerBarrierDestructible('chain_gate', sx, y, sz, segW, h, 0.14, rotY, 0x9da7b2, chainPlaneHolder, idx, true);
    }
  };

  const addDestructibleWoodFence = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: THREE.Color,
    rotZ = 0,
  ) => {
    const alongX = w >= d;
    const span = alongX ? w : d;
    const segs = Math.max(1, Math.round(span / 7.8));
    const segSpan = span / segs;
    for (let i = 0; i < segs; i++) {
      const off = (i + 0.5 - segs * 0.5) * segSpan;
      const sx = alongX ? x + off : x;
      const sz = alongX ? z : z + off;
      const sw = alongX ? segSpan - 0.04 : w;
      const sd = alongX ? d : segSpan - 0.04;
      const idx = woodFenceBoxes.length;
      woodFenceBoxes.push({ x: sx, y, z: sz, w: sw, h, d: sd, rotZ, color });
      registerBarrierDestructible('wood_fence', sx, y, sz, sw, h, sd, 0, color.getHex(), woodFenceHolder, idx, true);
    }
  };

  const addDestructibleStoneWall = (x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color) => {
    const alongX = w >= d;
    const span = alongX ? w : d;
    const segs = Math.max(1, Math.round(span / 8.5));
    const segSpan = span / segs;
    for (let i = 0; i < segs; i++) {
      const off = (i + 0.5 - segs * 0.5) * segSpan;
      const sx = alongX ? x + off : x;
      const sz = alongX ? z : z + off;
      const sw = alongX ? segSpan - 0.04 : w;
      const sd = alongX ? d : segSpan - 0.04;
      const idx = destructibleWallBoxes.length;
      destructibleWallBoxes.push({ x: sx, y, z: sz, w: sw, h, d: sd, color });
      registerBarrierDestructible('stone_wall', sx, y, sz, sw, h, sd, 0, color.getHex(), wallInstHolder, idx, false);
    }
  };

  // Classic NYC/Miami Rooftop Timber Water Tower on Steel Legs!
  const addRoofWaterTower = (rx: number, roofY: number, rz: number) => {
    for (const lx of [-1.0, 1.0]) {
      for (const lz of [-1.0, 1.0]) {
        hvacBoxes.push({ x: rx + lx, y: roofY + 1.4, z: rz + lz, w: 0.18, h: 2.8, d: 0.18 });
      }
    }
    industrialCylinders.push({
      x: rx,
      y: roofY + 4.3,
      z: rz,
      rTop: 1.65,
      rBot: 1.65,
      h: 3.4,
      color: new THREE.Color(0x7c5c43),
    });
    roofPyramids.push({ x: rx, y: roofY + 6.5, z: rz, w: 3.8, h: 1.2, d: 3.8, color: new THREE.Color(0x475569) });
  };

  const brickPalette = [
    new THREE.Color(0x8f4334),
    new THREE.Color(0x784438),
    new THREE.Color(0x9e5842),
    new THREE.Color(0x66483e),
    new THREE.Color(0xa67a5d),
  ];

  const blightPalette = [
    new THREE.Color(0x8e8c84), // Dingy peeling grey stucco
    new THREE.Color(0x8b8372), // Water-stained nicotine tan
    new THREE.Color(0x758074), // Faded mildew olive-grey
    new THREE.Color(0x8f7a6e), // Sun-bleached dirty ochre-pink
    new THREE.Color(0x747980), // Weathered raw cinderblock slate
  ];

  const industrialPalette = [
    new THREE.Color(0x7d858d), // Galvanized mill steel
    new THREE.Color(0x646e78), // Slate refinery cladding
    new THREE.Color(0x8a7f73), // Dusty beige warehouse tin
    new THREE.Color(0x5b676d), // Industrial teal-slate
  ];

  const estateWallPalette = [
    new THREE.Color(0xe6dfd3),
    new THREE.Color(0xdccbb8),
    new THREE.Color(0xd5c7ba),
    new THREE.Color(0xe2ddd5),
  ];

  const houseWallPalette = [
    new THREE.Color(0xe4ded4),
    new THREE.Color(0xd8c6b4),
    new THREE.Color(0xc5d1c8),
    new THREE.Color(0xdfd2be),
    new THREE.Color(0xd4c2bd),
    new THREE.Color(0xcad3d8),
  ];

  const houseRoofPalette = [
    new THREE.Color(0x964834),
    new THREE.Color(0x783a2e),
    new THREE.Color(0x424852),
    new THREE.Color(0x5e5146),
  ];

  const rustedRoofPalette = [
    new THREE.Color(0x5c3a28), // Rusted corrugated tin
    new THREE.Color(0x3b3936), // Patched tar-paper shingle
    new THREE.Color(0x4d433b), // Weathered brown shingle
  ];

  const woodTints = [
    new THREE.Color(0xb89b78),
    new THREE.Color(0x8f785d),
    new THREE.Color(0xdcd8cf),
    new THREE.Color(0x6e5d4a), // Dark weathered alley wood
  ];

  const dumpsterColors = [
    new THREE.Color(0x1f472a), // Grimy municipal green dumpster
    new THREE.Color(0x283b52), // Industrial blue dumpster
    new THREE.Color(0x4a3525), // Rusted brown steel bin
  ];

  const addStaticPhysBox = (x: number, y: number, z: number, w: number, h: number, d: number, enabled: boolean) => {
    if (!enabled) return;
    physicsWorld.addBody(
      new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)),
        position: new CANNON.Vec3(x, y, z),
      }),
    );
  };

  // 1. Cylindrical Luxury Marina / Brickell Condo Tower with 3D Wraparound Glass Balcony Rings, Structural Fins, Crown Penthouse & Enterable Concierge Podium!
  const addCylindricalCondoTower = (x: number, z: number, radius: number, height: number, addPhys: boolean) => {
    const podW = Math.min(44.8, radius * 2.42);
    const podH = 11.4;
    const facingDir = x > 0 ? '-x' : '+x';
    const faceSignX = x > 0 ? -1 : 1;
    if (Math.hypot(x, z) < 900) {
      landmarkBuilder.addEnterableBuilding({
        x,
        z,
        w: podW,
        d: podW,
        totalH: podH,
        facing: facingDir,
        doorW: 3.8,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xdcd6ca),
        awningColor: new THREE.Color(0x0f172a),
        theme: 'lobby',
      });
    } else {
      concreteBoxes.push({ x, y: podH * 0.5, z, w: podW, h: podH, d: podW, color: new THREE.Color(0xdcd6ca) });
    }
    // Podium crown cornice overhang + cantilevered dark-bronze porte-cochere lobby canopy
    concreteBoxes.push({ x, y: podH + 0.38, z, w: podW + 1.5, h: 0.76, d: podW + 1.5, color: new THREE.Color(0xe7e2d8) });
    rectBalconies.push({
      x: x + faceSignX * (podW * 0.5 + 1.35),
      y: 4.55,
      z,
      w: 2.9,
      h: 0.36,
      d: 11.6,
    });
    lanternGlowBoxes.push({
      x: x + faceSignX * (podW * 0.5 + 1.3),
      y: 4.33,
      z,
      w: 2.3,
      h: 0.08,
      d: 10.4,
      color: new THREE.Color(0xfff1d0),
    });

    const towerTint = new THREE.Color(rand() > 0.5 ? 0xb4cbd4 : 0xc2d4e2);
    cylTowers.push({
      x,
      z,
      r: radius,
      h: height,
      tint: towerTint,
    });
    // Stepped upper architectural glass crown penthouse drum + concrete roof ring
    const crownH = height + 7.2;
    cylTowers.push({
      x,
      z,
      r: radius * 0.66,
      h: crownH,
      tint: towerTint.clone().multiplyScalar(0.94),
    });
    balconyRings.push({ x, y: height + 0.25, z, r: radius + 1.45 });
    balconyRings.push({ x, y: crownH + 0.18, z, r: radius * 0.66 + 0.85 });

    // Full-height 3D vertical architectural concrete/aluminum spine fins along cardinal & diagonal axes
    const finH = height - podH;
    const finR = radius + 0.38;
    for (let fi = 0; fi < 4; fi++) {
      const ang = (fi * Math.PI) / 2;
      const fx = x + Math.cos(ang) * finR;
      const fz = z + Math.sin(ang) * finR;
      const isX = fi % 2 === 0;
      concreteBoxes.push({
        x: fx,
        y: podH + finH * 0.5,
        z: fz,
        w: isX ? 0.95 : 0.72,
        h: finH,
        d: isX ? 0.72 : 0.95,
        color: new THREE.Color(0xe4e2dc),
      });
    }

    for (let by = podH + 3.4; by < height - 2.4; by += 3.8) {
      balconyRings.push({ x, y: by, z, r: radius + 1.28 });
      cylGlassRings.push({ x, y: by + 0.62, z, r: radius + 1.22 });
    }
    hvacBoxes.push({ x: x - 2.6, y: crownH + 1.7, z: z + 1.6, w: 5.0, h: 3.4, d: 5.0 });
    hvacBoxes.push({ x: x + 3.0, y: crownH + 1.2, z: z - 2.2, w: 3.6, h: 2.4, d: 3.2 });
    lanternGlowBoxes.push({ x, y: crownH + 4.8, z, w: 0.42, h: 0.42, d: 0.42, color: new THREE.Color(0xff2424) });
    aoFootprints.push([x, z, podW + 4.6, podW + 4.6]);
    registerCollider({ minX: x - podW * 0.5, maxX: x + podW * 0.5, minZ: z - podW * 0.5, maxZ: z + podW * 0.5, minY: podH, roofY: crownH });
    addStaticPhysBox(x, 4.65 + (height - 4.65) * 0.5, z, podW, Math.max(2, height - 4.65), podW, addPhys);
  };

  // 2. Historic Red/Brown Brick Twin Loft / Apartment Buildings (8-13 Stories) with Pilasters, Corbelled Cornices, Fire-Escape Stairs, Rooftop Water Tower & Enterable Bodega!
  const addBrickLoftsWithWalkableAlley = (x: number, z: number, addPhys: boolean) => {
    const hL = 29 + rand() * 19;
    const hR = 25 + rand() * 17;
    const wL = 18.0;
    const wR = 18.0;
    const d = 43.2;
    const xL = x - 12.7; // spans [x - 21.7, x - 3.7]
    const xR = x + 12.7; // spans [x + 3.7, x + 21.7] -> 7.4m WIDE WALKABLE BRICK ALLEY in center!
    const hasEnterableShop = Math.hypot(x, z) < 760;
    const stoneTrimCol = new THREE.Color(0xd5cec2);

    for (const [bxC, bh, bw, isLeft] of [
      [xL, hL, wL, true],
      [xR, hR, wR, false],
    ] as const) {
      const col = brickPalette[Math.floor(rand() * brickPalette.length)];
      const pilasterCol = col.clone().multiplyScalar(0.88);
      if (isLeft && hasEnterableShop) {
        // Hollow enterable ground-floor Corner Bodega (`y = 0..4.55`) + upper brick loft stories (`y = 4.55..bh`)!
        landmarkBuilder.addEnterableBuilding({
          x: bxC,
          z,
          w: bw,
          d,
          totalH: bh + 0.95,
          facing: '+z',
          doorW: 3.4,
          doorKind: 'glass_door',
          wallColor: col,
          trimColor: stoneTrimCol,
          awningColor: new THREE.Color(0x7f1d1d),
          theme: 'bodega',
          skipOuterRoofVisual: true,
        });
        const upperH = bh - 4.55;
        brickBoxes.push({ x: bxC, y: 4.55 + upperH * 0.5, z, w: bw, h: upperH, d, color: col });
      } else {
        brickBoxes.push({ x: bxC, y: bh * 0.5, z, w: bw, h: bh, d, color: col });
        registerCollider({ minX: bxC - bw * 0.5, maxX: bxC + bw * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: bh + 0.95 });
      }

      // Ground-floor storefront limestone belt cornice above `y = 4.55`
      concreteBoxes.push({ x: bxC, y: 4.58, z, w: bw + 0.55, h: 0.42, d: d + 0.55, color: stoneTrimCol });

      // 3D projecting vertical brick corner piers & facade bay pilasters (upper stories `4.75..bh`)
      const pilH = Math.max(4, bh - 4.75);
      const pilY = 4.75 + pilH * 0.5;
      for (const pxSign of [-1, 1]) {
        for (const pzOff of [-d * 0.48, -d * 0.16, d * 0.16, d * 0.48]) {
          brickBoxes.push({
            x: bxC + pxSign * (bw * 0.5 + 0.16),
            y: pilY,
            z: z + pzOff,
            w: 0.42,
            h: pilH,
            d: 0.95,
            color: pilasterCol,
          });
        }
      }
      for (const pzSign of [-1, 1]) {
        for (const pxOff of [-bw * 0.32, 0, bw * 0.32]) {
          brickBoxes.push({
            x: bxC + pxOff,
            y: pilY,
            z: z + pzSign * (d * 0.5 + 0.16),
            w: 0.88,
            h: pilH,
            d: 0.42,
            color: pilasterCol,
          });
        }
      }

      // Stepped 2-tier corbelled limestone crown cornice + brick parapet coping wall
      concreteBoxes.push({ x: bxC, y: bh + 0.24, z, w: bw + 0.85, h: 0.44, d: d + 0.85, color: stoneTrimCol });
      concreteBoxes.push({ x: bxC, y: bh + 0.68, z, w: bw + 1.45, h: 0.52, d: d + 1.45, color: new THREE.Color(0xe0d9cd) });
      brickBoxes.push({ x: bxC, y: bh + 1.22, z, w: bw + 0.35, h: 0.58, d: d + 0.35, color: pilasterCol });

      // Rooftop brick elevator/stairwell bulkhead penthouse + twin HVAC chillers
      brickBoxes.push({ x: bxC + (isLeft ? 2.8 : -2.8), y: bh + 2.9, z: z - 2.5, w: 5.2, h: 3.4, d: 6.2, color: pilasterCol });
      concreteBoxes.push({ x: bxC + (isLeft ? 2.8 : -2.8), y: bh + 4.72, z: z - 2.5, w: 5.6, h: 0.28, d: 6.6, color: stoneTrimCol });

      // Exterior 3D window sills, wrought-iron fire-escape balconies & angled diagonal stair stringers!
      const alleySign = bxC < x ? 1 : -1;
      const outerSign = -alleySign;
      let tierIdx = 0;
      for (let fy = 5.4; fy < bh - 2.4; fy += 3.6) {
        const balX = bxC + alleySign * (bw * 0.5 + 0.72);
        rectBalconies.push({ x: balX, y: fy, z: z - 6.5, w: 1.45, h: 0.22, d: 5.6 });
        wroughtIronPlanes.push({ x: balX + alleySign * 0.68, y: fy + 0.56, z: z - 6.5, w: 5.6, h: 1.02, rotY: Math.PI / 2 });
        if (fy + 3.6 < bh - 2.4) {
          // Angled steel fire-escape stair flight connecting this balcony to the next story up
          rectBalconies.push({
            x: balX + alleySign * 0.12,
            y: fy + 1.8,
            z: z - 6.5 + (tierIdx % 2 === 0 ? 0.45 : -0.45),
            w: 0.62,
            h: 0.14,
            d: 4.9,
            rotY: Math.PI / 2,
            rotZ: tierIdx % 2 === 0 ? 0.64 : -0.64,
          });
        }
        // Second fire-escape stack on outer street facade every other floor
        if (tierIdx % 2 === 0) {
          const stBalX = bxC + outerSign * (bw * 0.5 + 0.68);
          rectBalconies.push({ x: stBalX, y: fy, z: z + 7.5, w: 1.35, h: 0.2, d: 5.0 });
          wroughtIronPlanes.push({ x: stBalX + outerSign * 0.64, y: fy + 0.55, z: z + 7.5, w: 5.0, h: 1.0, rotY: Math.PI / 2 });
        }
        if (tierIdx % 2 === 1) {
          concreteBoxes.push({ x: bxC, y: fy - 0.85, z, w: bw + 0.36, h: 0.24, d: d + 0.36, color: new THREE.Color(0xcbc4b8) });
        }
        tierIdx++;
      }
      if (isLeft) addRoofWaterTower(bxC - 3.2, bh + 1.4, z - 11.5);
      hvacBoxes.push({ x: bxC - 1.4, y: bh + 2.6, z: z + 8.5, w: 4.2, h: 2.6, d: 3.8 });
      hvacBoxes.push({ x: bxC + 2.6, y: bh + 2.1, z: z + 13.0, w: 2.8, h: 1.8, d: 2.6 });
      aoFootprints.push([bxC, z, bw + 3.0, d + 3.4]);
      addStaticPhysBox(bxC, bh * 0.5, z, bw, bh, d, addPhys);
    }

    // Walkable dark-asphalt alley + dumpsters + SOLID LOCKED WROUGHT-IRON ALLEY GATE (blast open with lightning!)
    concreteBoxes.push({ x, y: 0.062, z, w: 7.4, h: 0.03, d: 48, color: new THREE.Color(0x27282b) });
    dumpsterBoxes.push({ x: x - 2.75, y: 0.68, z: z + 8.5, w: 1.5, h: 1.35, d: 2.4, color: dumpsterColors[0] });
    dumpsterBoxes.push({ x: x + 2.75, y: 0.68, z: z - 11.0, w: 1.5, h: 1.35, d: 2.4, color: dumpsterColors[1] });
    addDestructibleIronFence(x, 1.18, z + 20.6, 7.4, 2.35, 0);
    lanternGlowBoxes.push({ x: x - 3.55, y: 4.1, z: z - 2, w: 0.24, h: 0.34, d: 0.48, color: new THREE.Color(0xffc978) });
    lanternGlowBoxes.push({ x: x + 3.55, y: 4.1, z: z + 9, w: 0.24, h: 0.34, d: 0.48, color: new THREE.Color(0xffc978) });
  };

  // 3. BAD PART OF TOWN: 4 Run-Down Shotgun Houses with Solid Destructible Gates/Fences & Enterable Houses!
  const addRunDownHoodAlleyBlock = (x: number, z: number, addPhys: boolean) => {
    concreteBoxes.push({ x, y: 0.062, z, w: 7.2, h: 0.03, d: 49, color: new THREE.Color(0x363430) });
    concreteBoxes.push({ x, y: 0.064, z, w: 49, h: 0.03, d: 6.6, color: new THREE.Color(0x3a3732) });

    concreteBoxes.push({ x: x - 3.3, y: 4.1, z: z - 3.6, w: 0.28, h: 8.2, d: 0.28, color: new THREE.Color(0x4a3b2c) });
    lanternGlowBoxes.push({ x: x - 2.9, y: 7.6, z: z - 3.6, w: 0.65, h: 0.18, d: 0.32, color: new THREE.Color(0xffb35c) });
    dumpsterBoxes.push({ x: x + 2.85, y: 0.65, z: z - 9.5, w: 1.4, h: 1.3, d: 2.2, color: dumpsterColors[2] });

    const nearHood = Math.hypot(x, z) < 860;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const qx = x + sx * 13.6;
        const qz = z + sz * 13.4;
        const hw = 12.6 + rand() * 1.8;
        const hd = 10.8 + rand() * 1.6;
        const hh = rand() > 0.32 ? 4.55 : 6.4;
        const wallCol = blightPalette[Math.floor(rand() * blightPalette.length)];
        const roofCol = rustedRoofPalette[Math.floor(rand() * rustedRoofPalette.length)];

        if (nearHood && sz === 1) {
          // Enterable Run-Down Shotgun House with blow-open wood front door & CRT-lit interior!
          landmarkBuilder.addEnterableBuilding({
            x: qx,
            z: qz,
            w: hw,
            d: hd,
            totalH: hh,
            facing: '+z',
            doorW: 2.9,
            doorH: 2.95,
            doorKind: 'door',
            doorColorHex: 0x5c4632,
            wallColor: wallCol,
            trimColor: new THREE.Color(0x6c6963),
            awningColor: new THREE.Color(0x4d433b),
            theme: 'hood_house',
          });
        } else {
          blightBoxes.push({ x: qx, y: hh * 0.5, z: qz, w: hw, h: hh, d: hd, color: wallCol });
          registerCollider({
            minX: qx - hw * 0.5,
            maxX: qx + hw * 0.5,
            minZ: qz - hd * 0.5,
            maxZ: qz + hd * 0.5,
            roofY: hh + 1.2,
          });
        }
        roofPyramids.push({ x: qx, y: hh + 0.95, z: qz, w: hw + 1.2, h: 1.8, d: hd + 1.2, color: roofCol });
        hvacBoxes.push({ x: qx + sx * (hw * 0.5 + 0.28), y: 1.85, z: qz, w: 0.62, h: 0.48, d: 0.68 });

        // Solid walk-blocking & lightning-destructible yard fences and closed rusted iron yard gates!
        const streetZ = qz + sz * 9.8;
        const alleyX = x + sx * 3.85;
        const tilt = (rand() - 0.5) * 0.08;
        addDestructibleChainFence(qx - sx * 3.4, 0.88, streetZ, 9.6, 1.75, 0, tilt);
        addDestructibleIronFence(qx + sx * 3.8, 0.88, streetZ, 4.8, 1.75, 0);
        addDestructibleWoodFence(alleyX, 0.92, qz, 0.16, 1.84, 14.5, woodTints[3], tilt * 0.7);

        aoFootprints.push([qx, qz, hw + 2.4, hd + 2.4]);
        addStaticPhysBox(qx, hh * 0.5, qz, hw, hh, hd, addPhys);
      }
    }
  };

  // 4. BAD PART OF TOWN: Mid-Rise Blighted Tenement Projects (5-8 Stories) + Rooftop Water Tower + Solid Destructible Chain-Link Alley Gates!
  const addBlightedTenementAlleyBlock = (x: number, z: number, addPhys: boolean) => {
    const hWest = 18.4 + rand() * 8.6;
    const hEast = 17.2 + rand() * 8.2;
    const bw = 17.6;
    const dW = 42.4;
    const dE = 40.8;
    const xW = x - 12.8;
    const xE = x + 12.8;

    blightBoxes.push({ x: xW, y: hWest * 0.5, z: z - 1.5, w: bw, h: hWest, d: dW, color: blightPalette[Math.floor(rand() * blightPalette.length)] });
    brickBoxes.push({ x: xE, y: hEast * 0.5, z: z + 1.5, w: bw, h: hEast, d: dE, color: brickPalette[3] });
    // Concrete parapet caps & rooftop elevator bulkheads
    concreteBoxes.push({ x: xW, y: hWest + 0.32, z: z - 1.5, w: bw + 0.65, h: 0.62, d: dW + 0.65, color: new THREE.Color(0x9a978f) });
    concreteBoxes.push({ x: xE, y: hEast + 0.32, z: z + 1.5, w: bw + 0.65, h: 0.62, d: dE + 0.65, color: new THREE.Color(0xb2aba0) });
    blightBoxes.push({ x: xW + 2.2, y: hWest + 2.0, z: z + 4.5, w: 4.6, h: 3.1, d: 5.2, color: blightPalette[0] });
    brickBoxes.push({ x: xE - 2.2, y: hEast + 2.0, z: z - 5.5, w: 4.6, h: 3.1, d: 5.2, color: brickPalette[3] });
    addRoofWaterTower(xW - 2.4, hWest + 0.62, z - 10);

    for (let by = 4.2; by < Math.min(hWest, hEast) - 1.8; by += 3.4) {
      rectBalconies.push({ x: x - 3.3, y: by, z: z - 5.5, w: 1.4, h: 0.2, d: 5.6 });
      wroughtIronPlanes.push({ x: x - 2.62, y: by + 0.52, z: z - 5.5, w: 5.6, h: 1.0, rotY: Math.PI / 2 });
      rectBalconies.push({ x: x + 3.3, y: by + 1.7, z: z + 6.5, w: 1.4, h: 0.2, d: 5.4 });
      wroughtIronPlanes.push({ x: x + 2.62, y: by + 2.22, z: z + 6.5, w: 5.4, h: 1.0, rotY: Math.PI / 2 });
      hvacBoxes.push({ x: x + 3.65, y: by + 0.85, z: z - 3.5, w: 0.72, h: 0.56, d: 0.78 });
      hvacBoxes.push({ x: x - 3.65, y: by + 0.85, z: z + 7.5, w: 0.72, h: 0.56, d: 0.78 });
    }

    hvacBoxes.push({ x, y: 6.4, z: z - 2, w: 8.2, h: 0.62, d: 2.0 });
    registerCollider({ minX: x - 4.0, maxX: x + 4.0, minZ: z - 3.0, maxZ: z - 1.0, minY: 6.0, roofY: 6.72 });

    concreteBoxes.push({ x, y: 0.062, z, w: 8.0, h: 0.03, d: 48, color: new THREE.Color(0x262729) });
    dumpsterBoxes.push({ x: x - 3.1, y: 0.68, z: z + 9.5, w: 1.5, h: 1.35, d: 2.5, color: dumpsterColors[0] });
    dumpsterBoxes.push({ x: x + 3.1, y: 0.68, z: z - 11.5, w: 1.5, h: 1.35, d: 2.5, color: dumpsterColors[1] });
    // Solid locked chain-link security gate across the tenement alley — blast it with lightning to enter!
    addDestructibleChainFence(x, 1.25, z - 20.5, 8.0, 2.5, 0);

    aoFootprints.push([xW, z - 1.5, bw + 2.8, dW + 2.8], [xE, z + 1.5, bw + 2.8, dE + 2.8]);
    registerCollider({ minX: xW - bw * 0.5, maxX: xW + bw * 0.5, minZ: z - 1.5 - dW * 0.5, maxZ: z - 1.5 + dW * 0.5, roofY: hWest + 0.62 });
    registerCollider({ minX: xE - bw * 0.5, maxX: xE + bw * 0.5, minZ: z + 1.5 - dE * 0.5, maxZ: z + 1.5 + dE * 0.5, roofY: hEast + 0.62 });
    addStaticPhysBox(xW, hWest * 0.5, z - 1.5, bw, hWest, dW, addPhys);
    addStaticPhysBox(xE, hEast * 0.5, z + 1.5, bw, hEast, dE, addPhys);
  };

  // 5. INDUSTRIAL PLANT COMPOUND (Enterable Boiler/SCADA Hall + Smokestack + Tank Farm + Solid Destructible Chain-Link Perimeter & Gates!)
  const addWalkableIndustrialPlant = (x: number, z: number, addPhys: boolean) => {
    concreteBoxes.push({ x, y: 0.032, z, w: 48, h: 0.036, d: 48, color: new THREE.Color(0x525458) });

    // Solid 2.6m Galvanized Chain-Link Security Fence + Closed Sliding Truck Gates (blast any gate or fence panel with lightning!)
    for (const s of [-1, 1]) {
      addDestructibleChainFence(x + s * 14.2, 1.3, z + 23.5, 19.0, 2.6, 0);
      addDestructibleChainFence(x + s * 14.2, 1.3, z - 23.5, 19.0, 2.6, 0);
      addDestructibleChainFence(x + 23.5, 1.3, z + s * 14.2, 19.0, 2.6, Math.PI / 2);
      addDestructibleChainFence(x - 23.5, 1.3, z + s * 14.2, 19.0, 2.6, Math.PI / 2);
    }
    // Closed sliding chain-link truck gates on North & South plant entrances (`9.4m` wide)
    addDestructibleChainFence(x, 1.3, z + 23.5, 9.4, 2.6, 0);
    addDestructibleChainFence(x, 1.3, z - 23.5, 9.4, 2.6, 0);
    lanternGlowBoxes.push({ x: x - 4.6, y: 2.75, z: z + 23.5, w: 0.32, h: 0.36, d: 0.32, color: new THREE.Color(0xf59e0b) });
    lanternGlowBoxes.push({ x: x + 4.6, y: 2.75, z: z + 23.5, w: 0.32, h: 0.36, d: 0.32, color: new THREE.Color(0xf59e0b) });

    // A) NW Quadrant (`x - 12.5, z - 12.5`): Enterable Steel Boiler / SCADA Control Hall with Blow-Open Steel Roll-Up Door!
    const hallH = 10.5 + rand() * 3.5;
    landmarkBuilder.addEnterableBuilding({
      x: x - 12.5,
      z: z - 12.5,
      w: 16,
      d: 15,
      totalH: hallH,
      facing: '+z',
      doorW: 3.8,
      doorH: 3.4,
      doorKind: 'rollup_door',
      wallColor: industrialPalette[Math.floor(rand() * industrialPalette.length)],
      trimColor: new THREE.Color(0xf59e0b),
      awningColor: new THREE.Color(0x334155),
      theme: 'plant_control',
    });
    hvacBoxes.push({ x: x - 12.5, y: hallH + 1.4, z: z - 12.5, w: 5.2, h: 2.4, d: 4.6 });
    addStaticPhysBox(x - 12.5, hallH * 0.5, z - 12.5, 16, hallH, 15, addPhys);

    // B) NE Quadrant: Towering Refinery Smokestack (42m-54m)
    const stackH = 42 + rand() * 13;
    industrialCylinders.push({
      x: x + 14.5,
      y: stackH * 0.5,
      z: z - 14.5,
      rTop: 1.75,
      rBot: 2.85,
      h: stackH,
      color: new THREE.Color(0x9a958d),
    });
    industrialCylinders.push({
      x: x + 14.5,
      y: stackH - 2.4,
      z: z - 14.5,
      rTop: 1.82,
      rBot: 1.92,
      h: 3.2,
      color: new THREE.Color(0xc82828),
    });
    lanternGlowBoxes.push({ x: x + 14.5, y: stackH + 0.4, z: z - 14.5, w: 0.45, h: 0.45, d: 0.45, color: new THREE.Color(0xff1e1e) });
    registerCollider({ minX: x + 11.5, maxX: x + 17.5, minZ: z - 17.5, maxZ: z - 11.5, roofY: stackH });

    hvacBoxes.push({ x: x + 12.5, y: 1.6, z: z - 5.5, w: 4.2, h: 3.2, d: 3.4 });
    registerCollider({ minX: x + 10.4, maxX: x + 14.6, minZ: z - 7.2, maxZ: z - 3.8, roofY: 3.2 });

    // C) SW Quadrant: Walkable 3-Tank Chemical Silo Farm
    const tankOffsets: Array<[number, number, number, number]> = [
      [-15.5, 9.5, 3.4, 11.5],
      [-15.5, 18.2, 3.4, 11.5],
      [-6.8, 14.0, 3.8, 13.8],
    ];
    for (const [txOff, tzOff, tr, th] of tankOffsets) {
      industrialCylinders.push({
        x: x + txOff,
        y: th * 0.5,
        z: z + tzOff,
        rTop: tr,
        rBot: tr,
        h: th,
        color: new THREE.Color(0xc8cfd6),
      });
      registerCollider({
        minX: x + txOff - tr,
        maxX: x + txOff + tr,
        minZ: z + tzOff - tr,
        maxZ: z + tzOff + tr,
        roofY: th,
      });
    }

    // D) SE Quadrant: Smoked-Brick Pump Control House + Dumpster
    brickBoxes.push({ x: x + 13, y: 3.1, z: z + 13, w: 12, h: 6.2, d: 11, color: brickPalette[3] });
    garageDoorPlanes.push({ x: x + 13, y: 1.5, z: z + 7.42, w: 4.0, h: 2.8, rotY: Math.PI });
    dumpsterBoxes.push({ x: x + 5.8, y: 0.68, z: z + 15.5, w: 1.5, h: 1.35, d: 2.4, color: dumpsterColors[1] });
    aoFootprints.push([x + 13, z + 13, 14.5, 13.5]);
    registerCollider({ minX: x + 7, maxX: x + 19, minZ: z + 7.5, maxZ: z + 18.5, roofY: 6.2 });

    // E) Overhead Steel Refinery Pipe-Rack & Walkable Catwalk Bridges (`minY: 4.3, roofY: 5.0`)
    hvacBoxes.push({ x: x - 11.5, y: 4.65, z, w: 2.2, h: 0.65, d: 14.5 });
    hvacBoxes.push({ x: x + 0.5, y: 4.65, z: z + 13, w: 15.0, h: 0.65, d: 2.2 });
    registerCollider({ minX: x - 12.6, maxX: x - 10.4, minZ: z - 7, maxZ: z + 7, minY: 4.3, roofY: 5.0 });
    registerCollider({ minX: x - 7, maxX: x + 8, minZ: z + 11.9, maxZ: z + 14.1, minY: 4.3, roofY: 5.0 });
  };

  // 6. INDUSTRIAL TWIN WAREHOUSES WITH ENTERABLE CHOP-SHOP WAREHOUSE, CLERESTORY WINDOWS & SOLID CHAIN-LINK GATE!
  const addTwinWarehouseAlley = (x: number, z: number, addPhys: boolean) => {
    const w = 17.4;
    const d = 42.6;
    const hL = 11.8;
    const hR = 12.8;
    const xL = x - 12.8;
    const xR = x + 12.8;

    if (Math.hypot(x, z) < 860) {
      landmarkBuilder.addEnterableBuilding({
        x: xL,
        z,
        w,
        d,
        totalH: hL,
        facing: '+x',
        doorW: 4.0,
        doorH: 3.6,
        doorKind: 'rollup_door',
        wallColor: brickPalette[3],
        trimColor: new THREE.Color(0x94a3b8),
        awningColor: new THREE.Color(0x334155),
        theme: 'chop_shop',
      });
    } else {
      brickBoxes.push({ x: xL, y: hL * 0.5, z, w, h: hL, d, color: brickPalette[3] });
      registerCollider({ minX: xL - w * 0.5, maxX: xL + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: hL });
    }
    industrialBoxes.push({ x: xR, y: hR * 0.5, z, w, h: hR, d, color: industrialPalette[0] });
    // Structural steel roof fascias, clerestory translucent window bands & rooftop HVAC/ventilators
    concreteBoxes.push({ x: xL, y: hL + 0.25, z, w: w + 0.6, h: 0.5, d: d + 0.6, color: new THREE.Color(0x949ba3) });
    concreteBoxes.push({ x: xR, y: hR + 0.25, z, w: w + 0.6, h: 0.5, d: d + 0.6, color: new THREE.Color(0x88919a) });
    lanternGlowBoxes.push({ x: xR - w * 0.5 - 0.04, y: hR - 2.1, z, w: 0.1, h: 1.15, d: d * 0.82, color: new THREE.Color(0xdbeafe) });
    lanternGlowBoxes.push({ x: xR + w * 0.5 + 0.04, y: hR - 2.1, z, w: 0.1, h: 1.15, d: d * 0.82, color: new THREE.Color(0xdbeafe) });
    for (const rzOff of [-12, 0, 12]) {
      hvacBoxes.push({ x: xR, y: hR + 1.25, z: z + rzOff, w: 3.4, h: 1.8, d: 3.0 });
      hvacBoxes.push({ x: xL, y: hL + 1.1, z: z + rzOff * 0.85, w: 2.8, h: 1.5, d: 2.6 });
    }
    for (const bzOff of [-11, 11]) {
      garageDoorPlanes.push({ x: xR - w * 0.5 - 0.08, y: 1.95, z: z - bzOff, w: 4.6, h: 3.8, rotY: -Math.PI / 2 });
      rectBalconies.push({ x: xR - w * 0.5 - 0.85, y: 4.15, z: z - bzOff, w: 1.7, h: 0.24, d: 5.4 });
    }

    concreteBoxes.push({ x, y: 0.062, z, w: 8.2, h: 0.03, d: 48, color: new THREE.Color(0x2d2f33) });
    dumpsterBoxes.push({ x: x - 3.2, y: 0.68, z: z - 4, w: 1.5, h: 1.35, d: 2.5, color: dumpsterColors[2] });
    addDestructibleChainFence(x, 1.25, z + 21, 8.2, 2.5, 0);

    aoFootprints.push([xL, z, w + 2.8, d + 2.8], [xR, z, w + 2.8, d + 2.8]);
    registerCollider({ minX: xR - w * 0.5, maxX: xR + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: hR });
    addStaticPhysBox(xL, hL * 0.5, z, w, hL, d, addPhys);
    addStaticPhysBox(xR, hR * 0.5, z, w, hR, d, addPhys);
  };

  // 7. Monumental Multi-Story Open-Deck Concrete & Architectural Louver Parking Structure (7-10 Stories)
  const addParkingGarage = (x: number, z: number, levels: number, addPhys: boolean) => {
    const w = 44.2;
    const d = 40.8;
    const levelH = 3.6;
    const totalH = levels * levelH;
    const concCol = new THREE.Color(0xcfcac0);
    const spandrelCol = new THREE.Color(0xdcd7cd);
    for (let lv = 1; lv <= levels; lv++) {
      const y = lv * levelH;
      concreteBoxes.push({ x, y: y - 0.24, z, w, h: 0.48, d, color: concCol });
      concreteBoxes.push({ x, y: y + 0.62, z: z + d * 0.5 - 0.28, w: w + 0.3, h: 1.24, d: 0.56, color: spandrelCol });
      concreteBoxes.push({ x, y: y + 0.62, z: z - d * 0.5 + 0.28, w: w + 0.3, h: 1.24, d: 0.56, color: spandrelCol });
      concreteBoxes.push({ x: x + w * 0.5 - 0.28, y: y + 0.62, z, w: 0.56, h: 1.24, d: d + 0.3, color: spandrelCol });
      concreteBoxes.push({ x: x - w * 0.5 + 0.28, y: y + 0.62, z, w: 0.56, h: 1.24, d: d + 0.3, color: spandrelCol });
      // Horizontal steel vehicle barrier cable rail above concrete spandrel + warm ceiling strip lights inside deck
      if (lv < levels) {
        hvacBoxes.push({ x, y: y + 1.55, z: z + d * 0.5 - 0.26, w: w - 2.0, h: 0.1, d: 0.1 });
        hvacBoxes.push({ x, y: y + 1.55, z: z - d * 0.5 + 0.26, w: w - 2.0, h: 0.1, d: 0.1 });
        lanternGlowBoxes.push({ x, y: y - 0.52, z, w: w * 0.72, h: 0.08, d: 0.45, color: new THREE.Color(0xfef3c7) });
      }
    }
    // Structural perimeter concrete columns
    for (const cx of [-w * 0.46, -w * 0.23, 0, w * 0.23, w * 0.46]) {
      for (const cz of [-d * 0.46, d * 0.46]) {
        concreteBoxes.push({ x: x + cx, y: totalH * 0.5, z: z + cz, w: 1.25, h: totalH, d: 1.25, color: concCol });
      }
    }
    for (const cz of [-d * 0.23, 0, d * 0.23]) {
      for (const cx of [-w * 0.46, w * 0.46]) {
        concreteBoxes.push({ x: x + cx, y: totalH * 0.5, z: z + cz, w: 1.25, h: totalH, d: 1.25, color: concCol });
      }
    }
    // Architectural dark-gunmetal vertical louver screen fins spanning upper stories
    const screenH = Math.max(8, totalH - 4.4);
    const screenY = 4.2 + screenH * 0.5;
    for (const lx of [-13.5, -10.5, -7.5, 4.5, 7.5, 10.5]) {
      rectBalconies.push({ x: x + lx, y: screenY, z: z + d * 0.5 + 0.18, w: 0.34, h: screenH, d: 0.48 });
      rectBalconies.push({ x: x + lx, y: screenY, z: z - d * 0.5 - 0.18, w: 0.34, h: screenH, d: 0.48 });
    }
    for (const lz of [-11.5, -8.5, -5.5, 5.5, 8.5, 11.5]) {
      rectBalconies.push({ x: x + w * 0.5 + 0.18, y: screenY, z: z + lz, w: 0.48, h: screenH, d: 0.34 });
      rectBalconies.push({ x: x - w * 0.5 - 0.18, y: screenY, z: z + lz, w: 0.48, h: screenH, d: 0.34 });
    }
    // Twin Corner Brick & Illuminated Glass Stairwell / Elevator Core Towers (`totalH + 4.4m`)
    const coreH = totalH + 4.4;
    brickBoxes.push({
      x: x + w * 0.41,
      y: coreH * 0.5,
      z: z + d * 0.39,
      w: 7.4,
      h: coreH,
      d: 7.4,
      color: new THREE.Color(0x884739),
    });
    concreteBoxes.push({ x: x + w * 0.41, y: coreH + 0.3, z: z + d * 0.39, w: 8.0, h: 0.6, d: 8.0, color: spandrelCol });
    lanternGlowBoxes.push({ x: x + w * 0.41, y: coreH * 0.52, z: z + d * 0.39 + 3.74, w: 2.6, h: coreH * 0.82, d: 0.12, color: new THREE.Color(0xe0f2fe) });

    brickBoxes.push({
      x: x - w * 0.41,
      y: (totalH + 3.2) * 0.5,
      z: z - d * 0.39,
      w: 6.6,
      h: totalH + 3.2,
      d: 6.6,
      color: new THREE.Color(0x784236),
    });
    concreteBoxes.push({ x: x - w * 0.41, y: totalH + 3.5, z: z - d * 0.39, w: 7.2, h: 0.55, d: 7.2, color: spandrelCol });

    // Street-level entrance portal canopy + illuminated toll gate arm + rooftop light poles
    rectBalconies.push({ x: x - 6.5, y: 4.15, z: z + d * 0.5 + 1.1, w: 11.2, h: 0.46, d: 2.4 });
    lanternGlowBoxes.push({ x: x - 6.5, y: 4.2, z: z + d * 0.5 + 2.34, w: 9.6, h: 0.28, d: 0.1, color: new THREE.Color(0x38bdf8) });
    lanternGlowBoxes.push({ x: x - 6.5, y: 2.35, z: z + d * 0.5 + 1.2, w: 4.4, h: 0.14, d: 0.14, rotZ: 0.65, color: new THREE.Color(0xef4444) });
    for (const rlx of [-14, 0]) {
      hvacBoxes.push({ x: x + rlx, y: totalH + 2.6, z: z - 2, w: 0.24, h: 5.2, d: 0.24 });
      lanternGlowBoxes.push({ x: x + rlx, y: totalH + 5.2, z: z - 2, w: 1.4, h: 0.18, d: 0.55, color: new THREE.Color(0xfef9c3) });
    }
    aoFootprints.push([x, z, w + 3.8, d + 3.8]);
    registerCollider({ minX: x - w * 0.5, maxX: x + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: totalH });
    addStaticPhysBox(x, totalH * 0.5, z, w, totalH, d, addPhys);
  };

  // 8. Flagship Corner Travel Plaza Gas Station & Enterable 24/7 Convenience Center (`minY: 5.4` on high-clearance canopy!)
  const addCornerGasStation = (x: number, z: number) => {
    landmarkBuilder.addEnterableBuilding({
      x,
      z: z - 13.4,
      w: 25.6,
      d: 12.2,
      totalH: 6.4,
      facing: '+z',
      doorW: 3.6,
      doorKind: 'glass_door',
      wallColor: new THREE.Color(0xe8e3d8),
      trimColor: new THREE.Color(0xdc2626),
      awningColor: new THREE.Color(0xb91c1c),
      theme: 'bodega',
    });
    // Stepped architectural retail parapet fascia + twin rooftop HVAC chillers
    concreteBoxes.push({ x, y: 6.85, z: z - 13.4, w: 26.4, h: 0.9, d: 13.0, color: new THREE.Color(0x1e293b) });
    lanternGlowBoxes.push({ x, y: 6.9, z: z - 6.84, w: 23.5, h: 0.46, d: 0.12, color: new THREE.Color(0xe11d48) });
    hvacBoxes.push({ x: x + 6.2, y: 7.85, z: z - 13.4, w: 3.4, h: 1.25, d: 2.8 });
    hvacBoxes.push({ x: x - 6.5, y: 7.75, z: z - 14.0, w: 2.6, h: 1.05, d: 2.4 });

    // High-clearance 6.2m modern steel fuel canopy with glowing fascia & recessed LED soffit deck
    concreteBoxes.push({ x, y: 6.2, z: z + 5.6, w: 27.6, h: 0.92, d: 15.8, color: new THREE.Color(0xf4f4f0) });
    lanternGlowBoxes.push({ x, y: 6.25, z: z + 13.56, w: 27.8, h: 0.5, d: 0.18, color: new THREE.Color(0xe11d48) });
    lanternGlowBoxes.push({ x, y: 6.25, z: z - 2.36, w: 27.8, h: 0.42, d: 0.14, color: new THREE.Color(0xe11d48) });
    lanternGlowBoxes.push({ x, y: 5.7, z: z + 5.6, w: 24.4, h: 0.08, d: 12.8, color: new THREE.Color(0xfffbeb) });
    for (const px of [-10.2, 0, 10.2]) {
      for (const pz of [z + 0.2, z + 11.0]) {
        if (px === 0 && pz > z + 5) continue;
        concreteBoxes.push({ x: x + px, y: 3.1, z: pz, w: 0.78, h: 6.2, d: 0.78, color: new THREE.Color(0xd4d4d8) });
      }
    }
    for (const px of [-6.4, 0, 6.4]) {
      for (const pz of [z + 2.8, z + 8.6]) {
        concreteBoxes.push({ x: x + px, y: 0.13, z: pz, w: 3.8, h: 0.26, d: 1.35, color: new THREE.Color(0xa8a29e) });
        hvacBoxes.push({ x: x + px, y: 1.28, z: pz, w: 1.18, h: 2.15, d: 0.76 });
        lanternGlowBoxes.push({ x: x + px, y: 1.85, z: pz + 0.4, w: 0.85, h: 0.42, d: 0.06, color: new THREE.Color(0x38bdf8) });
      }
    }
    // Tall 10.6m digital fuel-price pylon monument sign
    concreteBoxes.push({ x: x + 17.2, y: 5.3, z: z + 16.0, w: 2.9, h: 10.6, d: 0.68, color: new THREE.Color(0x1e293b) });
    lanternGlowBoxes.push({ x: x + 17.2, y: 7.8, z: z + 16.38, w: 2.5, h: 3.6, d: 0.1, color: new THREE.Color(0xef4444) });
    lanternGlowBoxes.push({ x: x + 17.2, y: 7.8, z: z + 15.62, w: 2.5, h: 3.6, d: 0.1, color: new THREE.Color(0xef4444) });
    dumpsterBoxes.push({ x: x - 15.0, y: 0.68, z: z - 15.2, w: 1.5, h: 1.35, d: 2.2, color: dumpsterColors[0] });
    // Overhead canopy collider has `minY: 5.4` so APEX and tall vehicles pass freely underneath!
    registerCollider({ minX: x - 13.8, maxX: x + 13.8, minZ: z - 2.3, maxZ: z + 13.5, minY: 5.4, roofY: 6.7 });
  };

  // 9. 3-Story U-Shaped Florida Resort Motel with Exterior Walkways, Enterable Ground Suite & Solid Destructible Pool Fences!
  const addRoadsideMotel = (x: number, z: number) => {
    const col = houseWallPalette[Math.floor(rand() * houseWallPalette.length)];
    const wingH = 10.2;
    if (Math.hypot(x, z) < 920) {
      landmarkBuilder.addEnterableBuilding({
        x,
        z: z - 13.4,
        w: 22.4,
        d: 10.4,
        totalH: wingH,
        facing: '+z',
        doorW: 3.2,
        doorKind: 'door',
        wallColor: col,
        awningColor: new THREE.Color(0x0d9488),
        theme: 'motel_room',
      });
    } else {
      stuccoBoxes.push({ x, y: wingH * 0.5, z: z - 13.4, w: 42.8, h: wingH, d: 10.4, color: col });
      registerCollider({ minX: x - 21.4, maxX: x + 21.4, minZ: z - 18.6, maxZ: z - 8.2, roofY: wingH });
    }
    stuccoBoxes.push({ x: x - 16.2, y: wingH * 0.5, z: z + 3.2, w: 10.4, h: wingH, d: 23.6, color: col });
    stuccoBoxes.push({ x: x + 16.2, y: wingH * 0.5, z: z + 3.2, w: 10.4, h: wingH, d: 23.6, color: col });
    // Roof parapet trim + 2nd & 3rd floor exterior concrete walkways & railings
    concreteBoxes.push({ x: x - 16.2, y: wingH + 0.25, z: z + 3.2, w: 11.0, h: 0.5, d: 24.2, color: new THREE.Color(0xe5e0d5) });
    concreteBoxes.push({ x: x + 16.2, y: wingH + 0.25, z: z + 3.2, w: 11.0, h: 0.5, d: 24.2, color: new THREE.Color(0xe5e0d5) });
    for (const wy of [3.45, 6.85]) {
      concreteBoxes.push({ x, y: wy, z: z - 7.1, w: 22.8, h: 0.3, d: 2.1, color: new THREE.Color(0xd6d3cd) });
      wroughtIronPlanes.push({ x, y: wy + 0.65, z: z - 6.1, w: 22.2, h: 1.05, rotY: 0 });
      concreteBoxes.push({ x: x - 10.1, y: wy, z: z + 3.2, w: 1.9, h: 0.3, d: 21.6, color: new THREE.Color(0xd6d3cd) });
      concreteBoxes.push({ x: x + 10.1, y: wy, z: z + 3.2, w: 1.9, h: 0.3, d: 21.6, color: new THREE.Color(0xd6d3cd) });
    }
    for (const px of [-8.5, 0, 8.5]) {
      concreteBoxes.push({ x: x + px, y: wingH * 0.5, z: z - 6.2, w: 0.45, h: wingH, d: 0.45, color: new THREE.Color(0xe5e0d5) });
    }
    // Neon roadside motel pylon sign
    concreteBoxes.push({ x: x + 17.5, y: 5.4, z: z + 17.2, w: 2.2, h: 10.8, d: 0.55, color: new THREE.Color(0x0f172a) });
    lanternGlowBoxes.push({ x: x + 17.5, y: 8.4, z: z + 17.52, w: 2.6, h: 3.4, d: 0.12, color: new THREE.Color(0x2dd4bf) });
    poolBoxes.push({ x, y: 0.11, z: z + 4.5, w: 11.2, h: 0.14, d: 15.2 });
    addDestructibleIronFence(x - 6.2, 0.72, z + 4.5, 16, 1.44, Math.PI / 2);
    addDestructibleIronFence(x + 6.2, 0.72, z + 4.5, 16, 1.44, Math.PI / 2);
    aoFootprints.push([x, z - 13.4, 44.6, 12.8], [x - 16.2, z + 3.2, 12.8, 25.6], [x + 16.2, z + 3.2, 12.8, 25.6]);
    registerCollider({ minX: x - 21.4, maxX: x - 11.0, minZ: z - 8.6, maxZ: z + 15.0, roofY: wingH });
    registerCollider({ minX: x + 11.0, maxX: x + 21.4, minZ: z - 8.6, maxZ: z + 15.0, roofY: wingH });
  };

  // 10. Enlarged Commercial Strip Plaza / Pawn Bodega & Auto Chop-Shop with Tall Sign Parapet & Rooftop HVAC!
  const addStripMallOrAutoShop = (x: number, z: number) => {
    // Left Bay: Enterable Pawn & Liquor Bodega (blow-open glass storefront doors!)
    landmarkBuilder.addEnterableBuilding({
      x: x - 9.8,
      z: z - 5.5,
      w: 19.2,
      d: 16.8,
      totalH: 6.8,
      facing: '+z',
      doorW: 3.5,
      doorKind: 'glass_door',
      wallColor: new THREE.Color(0xdad3c6),
      trimColor: new THREE.Color(0x334155),
      awningColor: new THREE.Color(0xb45309),
      theme: 'bodega',
    });
    // Right Bay: Enterable Auto Chop-Shop Garage (blow-open steel roll-up bay door!)
    landmarkBuilder.addEnterableBuilding({
      x: x + 9.8,
      z: z - 5.5,
      w: 19.2,
      d: 16.8,
      totalH: 6.8,
      facing: '+z',
      doorW: 4.0,
      doorH: 3.6,
      doorKind: 'rollup_door',
      wallColor: new THREE.Color(0xcbd2da),
      trimColor: new THREE.Color(0x1e293b),
      awningColor: new THREE.Color(0x1d4ed8),
      theme: 'chop_shop',
    });
    // Tall stepped commercial sign parapet + glowing retail fascia signs + rooftop HVAC chillers
    concreteBoxes.push({ x, y: 7.55, z: z + 2.3, w: 39.4, h: 1.5, d: 1.4, color: new THREE.Color(0xe5e0d4) });
    lanternGlowBoxes.push({ x: x - 9.8, y: 7.55, z: z + 3.05, w: 14.5, h: 0.68, d: 0.1, color: new THREE.Color(0xf59e0b) });
    lanternGlowBoxes.push({ x: x + 9.8, y: 7.55, z: z + 3.05, w: 14.5, h: 0.68, d: 0.1, color: new THREE.Color(0x38bdf8) });
    hvacBoxes.push({ x: x - 10.5, y: 7.55, z: z - 7.0, w: 3.4, h: 1.5, d: 2.8 });
    hvacBoxes.push({ x: x + 10.5, y: 7.55, z: z - 7.0, w: 3.4, h: 1.5, d: 2.8 });
    concreteBoxes.push({ x, y: 0.062, z: z - 18.0, w: 44.5, h: 0.03, d: 7.4, color: new THREE.Color(0x2b2c2f) });
    dumpsterBoxes.push({ x: x + 12.5, y: 0.68, z: z - 15.8, w: 1.5, h: 1.35, d: 2.4, color: dumpsterColors[0] });
    addDestructibleChainFence(x - 12.5, 1.2, z + 17.5, 13, 2.4, 0);
    addDestructibleChainFence(x + 12.5, 1.2, z + 17.5, 13, 2.4, 0);
  };

  // 11. Grand Gated Luxury Estate / Mansion (Solid Destructible Perimeter Walls + Columned Portico + Enterable 2.5-Story Villa!)
  const addGatedLuxuryEstate = (x: number, z: number, facingSignZ = 1) => {
    const lotW = 46.6;
    const lotD = 46.6;
    const wallCol = estateWallPalette[Math.floor(rand() * estateWallPalette.length)];
    const roofCol = houseRoofPalette[Math.floor(rand() * 2)];
    const wallH = 2.25;
    const gateZ = z + facingSignZ * (lotD * 0.5);
    const backZ = z - facingSignZ * (lotD * 0.5);

    // Solid walk-blocking perimeter masonry walls — blast any section with lightning to breach!
    addDestructibleStoneWall(x, wallH * 0.5, backZ, lotW, wallH, 0.46, wallCol);
    addDestructibleStoneWall(x - lotW * 0.5, wallH * 0.5, z, 0.46, wallH, lotD, wallCol);
    addDestructibleStoneWall(x + lotW * 0.5, wallH * 0.5, z, 0.46, wallH, lotD, wallCol);

    const flankW = (lotW - 8.2) * 0.5;
    for (const s of [-1, 1]) {
      const fx = x + s * (4.1 + flankW * 0.5);
      addDestructibleStoneWall(fx, wallH * 0.5, gateZ, flankW, wallH, 0.46, wallCol);
      wroughtIronPlanes.push({ x: fx, y: wallH + 0.34, z: gateZ, w: flankW - 0.8, h: 0.68, rotY: 0 });
      const pilX = x + s * 4.15;
      brickBoxes.push({ x: pilX, y: 1.45, z: gateZ, w: 1.02, h: 2.9, d: 1.02, color: brickPalette[0] });
      concreteBoxes.push({ x: pilX, y: 2.98, z: gateZ, w: 1.24, h: 0.2, d: 1.24, color: wallCol });
      lanternGlowBoxes.push({ x: pilX, y: 3.26, z: gateZ, w: 0.36, h: 0.44, d: 0.36, color: new THREE.Color(0xffd28a) });
    }

    // Solid Locked Double Wrought-Iron Driveway Gates (blocks walking until blasted open with lightning!)
    addDestructibleIronFence(x - 2.0, 1.24, gateZ, 3.9, 2.46, 0);
    addDestructibleIronFence(x + 2.0, 1.24, gateZ, 3.9, 2.46, 0);

    concreteBoxes.push({ x, y: 0.068, z: z + facingSignZ * 14.5, w: 6.8, h: 0.032, d: 24, color: new THREE.Color(0xb8b2a6) });
    extraDriveways.push({ x, z: z + facingSignZ * 12, rotY: facingSignZ > 0 ? 0 : Math.PI });

    const mainZ = z - facingSignZ * 3.2;
    const villaH = 9.2;
    landmarkBuilder.addEnterableBuilding({
      x: x - 3.2,
      z: mainZ,
      w: 22.4,
      d: 16.8,
      totalH: villaH,
      facing: facingSignZ > 0 ? '+z' : '-z',
      doorW: 3.5,
      doorKind: 'door',
      doorColorHex: 0x5c3a21,
      wallColor: wallCol,
      trimColor: new THREE.Color(0xf5f2eb),
      awningColor: new THREE.Color(0x783a2e),
      theme: 'mansion',
    });
    roofPyramids.push({ x: x - 3.2, y: villaH + 1.65, z: mainZ, w: 24.4, h: 3.1, d: 18.8, color: roofCol });
    // Grand 2-story entrance portico balcony + columns + masonry chimney
    const portZ = mainZ + facingSignZ * 9.5;
    concreteBoxes.push({ x: x - 3.2, y: 4.85, z: portZ, w: 7.6, h: 0.38, d: 2.4, color: new THREE.Color(0xf3efe6) });
    concreteBoxes.push({ x: x - 3.2, y: 8.85, z: portZ, w: 7.8, h: 0.42, d: 2.5, color: new THREE.Color(0xf3efe6) });
    for (const pcx of [-6.4, 0.0]) {
      concreteBoxes.push({ x: x + pcx, y: 4.4, z: portZ + facingSignZ * 0.9, w: 0.56, h: 8.8, d: 0.56, color: new THREE.Color(0xf5f2eb) });
    }
    brickBoxes.push({ x: x - 12.8, y: (villaH + 3.4) * 0.5, z: mainZ - 2.0, w: 1.45, h: villaH + 3.4, d: 1.45, color: brickPalette[0] });

    const garX = x + 12.2;
    const garZ = z + facingSignZ * 1.6;
    houseWings.push({ x: garX, y: 2.55, z: garZ, w: 10.6, h: 5.1, d: 12.4, color: wallCol });
    roofPyramids.push({ x: garX, y: 5.1 + 1.1, z: garZ, w: 11.8, h: 2.2, d: 13.6, color: roofCol });
    garageDoorPlanes.push({ x: garX, y: 1.6, z: garZ + facingSignZ * 6.26, w: 6.4, h: 2.9, rotY: facingSignZ > 0 ? 0 : Math.PI });
    registerCollider({ minX: garX - 5.3, maxX: garX + 5.3, minZ: garZ - 6.2, maxZ: garZ + 6.2, roofY: 5.9 });

    poolBoxes.push({ x: x - 2, y: 0.11, z: z - facingSignZ * 16.8, w: 13.4, h: 0.14, d: 7.4 });
    hedgeBoxes.push({ x: x - lotW * 0.5 + 1.15, y: 0.95, z, w: 1.5, h: 1.9, d: lotD - 4 });
    hedgeBoxes.push({ x: x + lotW * 0.5 - 1.15, y: 0.95, z, w: 1.5, h: 1.9, d: lotD - 4 });
  };

  // 12. Fenced Single-Family Suburban Block (Larger 2-Story Suburban Homes + Covered Porch + Solid Destructible Fences!)
  const addFencedSuburbanHome = (x: number, z: number, facingSignZ: number) => {
    const wallCol = houseWallPalette[Math.floor(rand() * houseWallPalette.length)];
    const roofCol = houseRoofPalette[Math.floor(rand() * houseRoofPalette.length)];
    const fenceCol = woodTints[Math.floor(rand() * 3)];
    const h = rand() > 0.32 ? 7.2 : 5.6;

    if (Math.hypot(x, z) < 880) {
      landmarkBuilder.addEnterableBuilding({
        x: x - 2.6,
        z,
        w: 15.0,
        d: 11.4,
        totalH: h,
        facing: facingSignZ > 0 ? '+z' : '-z',
        doorW: 3.0,
        doorKind: 'door',
        wallColor: wallCol,
        awningColor: roofCol,
        theme: 'mansion',
      });
    } else {
      houseWings.push({ x: x - 2.6, y: h * 0.5, z, w: 15.0, h, d: 11.4, color: wallCol });
      registerCollider({ minX: x - 10.1, maxX: x + 4.9, minZ: z - 5.7, maxZ: z + 5.7, roofY: h + 1.6 });
    }
    roofPyramids.push({ x: x - 2.6, y: h + 1.3, z, w: 16.4, h: 2.4, d: 12.8, color: roofCol });
    // Covered front porch overhang & columns + brick chimney
    const porchZ = z + facingSignZ * 6.5;
    concreteBoxes.push({ x: x - 2.6, y: 3.35, z: porchZ, w: 6.2, h: 0.24, d: 1.9, color: new THREE.Color(0xf0ece2) });
    concreteBoxes.push({ x: x - 5.3, y: 1.68, z: porchZ + facingSignZ * 0.72, w: 0.28, h: 3.35, d: 0.28, color: new THREE.Color(0xf5f2eb) });
    concreteBoxes.push({ x: x + 0.1, y: 1.68, z: porchZ + facingSignZ * 0.72, w: 0.28, h: 3.35, d: 0.28, color: new THREE.Color(0xf5f2eb) });
    brickBoxes.push({ x: x - 9.4, y: (h + 2.4) * 0.5, z: z - 1.5, w: 1.1, h: h + 2.4, d: 1.1, color: brickPalette[0] });

    const gx = x + 6.9;
    const gz = z + facingSignZ * 2.0;
    houseWings.push({ x: gx, y: 2.25, z: gz, w: 7.6, h: 4.5, d: 9.4, color: wallCol });
    roofPyramids.push({ x: gx, y: 4.5 + 0.9, z: gz, w: 8.6, h: 1.8, d: 10.4, color: roofCol });
    garageDoorPlanes.push({ x: gx, y: 1.45, z: gz + facingSignZ * 4.75, w: 5.0, h: 2.65, rotY: facingSignZ > 0 ? 0 : Math.PI });
    concreteBoxes.push({ x: gx, y: 0.068, z: gz + facingSignZ * 8.6, w: 5.2, h: 0.032, d: 8.2, color: new THREE.Color(0xa8a49c) });
    registerCollider({ minX: gx - 3.8, maxX: gx + 3.8, minZ: gz - 4.7, maxZ: gz + 4.7, roofY: 5.2 });

    hvacBoxes.push({ x: gx - 3.2, y: 0.62, z: gz + facingSignZ * 11.6, w: 0.36, h: 1.15, d: 0.52 });

    // Solid walk-blocking & lightning-destructible wood privacy fences & front iron fence!
    const backZ = z - facingSignZ * 10.2;
    addDestructibleWoodFence(x + 0.8, 0.92, backZ, 23.0, 1.84, 0.16, fenceCol);
    addDestructibleWoodFence(x - 10.7, 0.92, z - facingSignZ * 2.4, 0.16, 1.84, 15.4, fenceCol);
    addDestructibleWoodFence(x + 12.3, 0.92, z - facingSignZ * 2.4, 0.16, 1.84, 15.4, fenceCol);
    addDestructibleIronFence(x - 4.2, 0.68, z + facingSignZ * 11.4, 11.8, 1.35, 0);
    hedgeBoxes.push({ x: x - 2.6, y: 0.55, z: z + facingSignZ * 5.3, w: 7.0, h: 1.05, d: 0.95 });

    if (rand() > 0.58) {
      poolBoxes.push({ x: x - 2.0, y: 0.11, z: z - facingSignZ * 7.2, w: 6.8, h: 0.14, d: 3.6 });
    }
    aoFootprints.push([x + 1.2, z, 22.8, 13.8]);
  };

  const addNeighborhoodGuardhouse = (x: number, z: number, alongEastWest = false) => {
    const bw = alongEastWest ? 4.6 : 2.5;
    const bd = alongEastWest ? 2.5 : 4.6;
    stuccoBoxes.push({ x, y: 1.65, z, w: bw, h: 3.3, d: bd, color: estateWallPalette[0] });
    roofPyramids.push({ x, y: 3.3 + 0.65, z, w: bw + 0.8, h: 1.3, d: bd + 0.8, color: houseRoofPalette[0] });
    lanternGlowBoxes.push({ x, y: 2.1, z, w: bw * 0.78, h: 0.9, d: bd * 0.78, color: new THREE.Color(0xffe4b5) });
    if (!alongEastWest) {
      lanternGlowBoxes.push({ x: x - 3.1, y: 2.85, z: z + 1.2, w: 4.8, h: 0.14, d: 0.14, rotZ: -0.74, color: new THREE.Color(0xef4444) });
      lanternGlowBoxes.push({ x: x + 3.1, y: 2.85, z: z - 1.2, w: 4.8, h: 0.14, d: 0.14, rotZ: 0.74, color: new THREE.Color(0xef4444) });
    } else {
      lanternGlowBoxes.push({ x: x + 1.2, y: 2.85, z: z - 3.1, w: 4.8, h: 0.14, d: 0.14, rotY: Math.PI / 2, rotZ: -0.74, color: new THREE.Color(0xef4444) });
      lanternGlowBoxes.push({ x: x - 1.2, y: 2.85, z: z + 3.1, w: 4.8, h: 0.14, d: 0.14, rotY: Math.PI / 2, rotZ: 0.74, color: new THREE.Color(0xef4444) });
    }
  };

  // ============================================================================
  // POPULATE ALL SPORADIC BLOCKS USING THE SINGLE-SOURCE-OF-TRUTH CLASSIFIER!
  // ============================================================================
  const dispatchBlock = (bx: number, bz: number) => {
    const info = getCustomNeighborhoodBlockInfo(bx, bz);
    if (!info.occupied) return;
    const nearCore = Math.abs(bx) <= 360 && Math.abs(bz) <= 360;

    switch (info.kind) {
      case 'signature_landmark':
        // Built once in `landmarkBuilder.buildSignatureLandmarksAndStreetDetails()`
        break;
      case 'twisted_condo':
      case 'cyl_condo':
        addCylindricalCondoTower(bx, bz, 16.0 + rand() * 2.4, 148 + rand() * 124, nearCore);
        break;
      case 'brick_alley':
        addBrickLoftsWithWalkableAlley(bx, bz, nearCore);
        break;
      case 'parking_garage':
        addParkingGarage(bx, bz, 7 + Math.floor(rand() * 4), nearCore);
        break;
      case 'gas_station':
        addCornerGasStation(bx, bz);
        break;
      case 'motel':
        addRoadsideMotel(bx, bz);
        break;
      case 'strip_mall':
        addStripMallOrAutoShop(bx, bz);
        break;
      case 'rundown_hood_alley':
        addRunDownHoodAlleyBlock(bx, bz, nearCore);
        break;
      case 'blighted_tenement_alley':
        addBlightedTenementAlleyBlock(bx, bz, nearCore);
        break;
      case 'industrial_plant':
        addWalkableIndustrialPlant(bx, bz, nearCore);
        break;
      case 'industrial_warehouse_alley':
        addTwinWarehouseAlley(bx, bz, nearCore);
        break;
      case 'gated_estate':
        addGatedLuxuryEstate(bx, bz, bz > 0 ? -1 : 1);
        break;
      case 'fenced_suburb':
        addFencedSuburbanHome(bx, bz - 15.0, -1);
        addFencedSuburbanHome(bx, bz + 15.0, 1);
        break;
    }
  };

  // East Peninsula
  for (let bx = -1000; bx <= 280; bx += 80) {
    for (let bz = -2440; bz <= 1960; bz += 80) {
      dispatchBlock(bx, bz);
    }
  }
  // West Mainland Port Gellhorn (extended all the way north to z = -2440 foothills!)
  for (let bx = -2520; bx <= -1160; bx += 80) {
    for (let bz = -2440; bz <= 1720; bz += 80) {
      dispatchBlock(bx, bz);
    }
  }
  // Star Island & North Bay Harbor Island
  addNeighborhoodGuardhouse(806, 0, true);
  for (let sx = 840; sx <= 1480; sx += 80) {
    for (let sz = -2280; sz <= 840; sz += 80) {
      if (sz > -1480 && sz < -840) continue;
      dispatchBlock(sx, sz);
    }
  }
  // East Atlantic Barrier Island
  for (let ex = 1800; ex <= 2280; ex += 80) {
    for (let ez = -2360; ez <= 1240; ez += 80) {
      dispatchBlock(ex, ez);
    }
  }

  // ============================================================================
  // BATCH ALL GEOMETRY INTO FRUSTUM-SAFE LOW-DRAW-CALL INSTANCED MESHES!
  // ============================================================================
  const addBoxBatch = (items: BoxItem[], mat: THREE.Material, castShadow = true): THREE.InstancedMesh | null => {
    if (items.length === 0) return null;
    const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
    inst.frustumCulled = false;
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    const defaultWhite = new THREE.Color(0xffffff);
    items.forEach((it, idx) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY ?? 0, it.rotZ ?? 0);
      dummy.scale.set(it.w, it.h, it.d);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, it.color ?? defaultWhite);
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
    return inst;
  };

  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const addPlaneBatch = (items: PlaneItem[], mat: THREE.Material, castShadow = false): THREE.InstancedMesh | null => {
    if (items.length === 0) return null;
    const inst = new THREE.InstancedMesh(unitPlane, mat, items.length);
    inst.frustumCulled = false;
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    items.forEach((it, idx) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, it.rotZ ?? 0);
      dummy.scale.set(it.w, it.h, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(inst);
    return inst;
  };

  addBoxBatch(brickBoxes, createRedBrickMasonryMaterial(texLoader), true);
  addBoxBatch(blightBoxes, createRunDownBlightMaterial(texLoader), true);
  addBoxBatch(industrialBoxes, createIndustrialCorrugatedMaterial(texLoader), true);
  addBoxBatch(concreteBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
  wallInstHolder.inst = addBoxBatch(destructibleWallBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
  addBoxBatch(stuccoBoxes, createArtDecoStuccoMaterial(texLoader), true);
  addBoxBatch(houseWings, createSuburbanHouseMaterial(texLoader), true);
  addBoxBatch(
    dumpsterBoxes,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.45 }),
    true,
  );

  // Industrial Smokestacks & Chemical Refinery Silos/Tanks
  if (industrialCylinders.length > 0) {
    const indCylGeo = new THREE.CylinderGeometry(0.85, 1.0, 1, 20);
    const indCylInst = new THREE.InstancedMesh(
      indCylGeo,
      createIndustrialCorrugatedMaterial(texLoader),
      industrialCylinders.length,
    );
    indCylInst.frustumCulled = false;
    indCylInst.castShadow = true;
    indCylInst.receiveShadow = true;
    industrialCylinders.forEach((ic, idx) => {
      dummy.position.set(ic.x, ic.y, ic.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(ic.rBot, ic.h, ic.rBot);
      dummy.updateMatrix();
      indCylInst.setMatrixAt(idx, dummy.matrix);
      indCylInst.setColorAt(idx, ic.color);
    });
    if (indCylInst.instanceColor) indCylInst.instanceColor.needsUpdate = true;
    scene.add(indCylInst);
  }

  if (roofPyramids.length > 0) {
    const pyrGeo = new THREE.ConeGeometry(0.75, 1, 4);
    pyrGeo.rotateY(Math.PI / 4);
    const roofMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
    roofMat.roughness = 0.85;
    const rInst = new THREE.InstancedMesh(pyrGeo, roofMat, roofPyramids.length);
    rInst.frustumCulled = false;
    rInst.castShadow = true;
    roofPyramids.forEach((rp, idx) => {
      dummy.position.set(rp.x, rp.y, rp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(rp.w, rp.h, rp.d);
      dummy.updateMatrix();
      rInst.setMatrixAt(idx, dummy.matrix);
      if (rp.color) rInst.setColorAt(idx, rp.color);
    });
    if (rInst.instanceColor) rInst.instanceColor.needsUpdate = true;
    scene.add(rInst);
  }

  if (cylTowers.length > 0) {
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28);
    const cylInst = new THREE.InstancedMesh(cylGeo, createUltraHDGlassTowerMaterial(texLoader), cylTowers.length);
    cylInst.frustumCulled = false;
    cylInst.castShadow = true;
    cylInst.receiveShadow = true;
    cylTowers.forEach((ct, idx) => {
      dummy.position.set(ct.x, ct.h * 0.5, ct.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(ct.r, ct.h, ct.r);
      dummy.updateMatrix();
      cylInst.setMatrixAt(idx, dummy.matrix);
      cylInst.setColorAt(idx, ct.tint);
    });
    if (cylInst.instanceColor) cylInst.instanceColor.needsUpdate = true;
    scene.add(cylInst);
  }

  if (balconyRings.length > 0) {
    const ringGeo = new THREE.CylinderGeometry(1, 1, 0.28, 32);
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0xe8e5df,
      roughness: 0.3,
      metalness: 0.18,
      clearcoat: 0.5,
    });
    const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, balconyRings.length);
    ringInst.frustumCulled = false;
    ringInst.castShadow = true;
    ringInst.receiveShadow = true;
    balconyRings.forEach((br, idx) => {
      dummy.position.set(br.x, br.y, br.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(br.r, 1, br.r);
      dummy.updateMatrix();
      ringInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(ringInst);
  }

  if (cylGlassRings.length > 0) {
    const glassRingGeo = new THREE.CylinderGeometry(1, 1, 0.98, 32, 1, true);
    const glassRingMat = new THREE.MeshPhysicalMaterial({
      color: 0x8cc2dc,
      roughness: 0.08,
      metalness: 0.16,
      transmission: 0.42,
      transparent: true,
      opacity: 0.68,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
    });
    const glassRingInst = new THREE.InstancedMesh(glassRingGeo, glassRingMat, cylGlassRings.length);
    glassRingInst.frustumCulled = false;
    cylGlassRings.forEach((gr, idx) => {
      dummy.position.set(gr.x, gr.y, gr.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(gr.r, 1, gr.r);
      dummy.updateMatrix();
      glassRingInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(glassRingInst);
  }

  addBoxBatch(rectBalconies, new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.62, metalness: 0.65 }), true);
  woodFenceHolder.inst = addBoxBatch(woodFenceBoxes, createWoodPrivacyFenceMaterial(), true);
  addBoxBatch(hedgeBoxes, new THREE.MeshStandardMaterial({ color: 0x2d4c2b, roughness: 0.92, metalness: 0.0 }), true);
  addBoxBatch(poolBoxes, new THREE.MeshPhysicalMaterial({ color: 0x12788a, roughness: 0.04, metalness: 0.08, clearcoat: 1.0 }), false);
  addBoxBatch(hvacBoxes, new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.62, metalness: 0.55 }), true);
  addBoxBatch(
    lanternGlowBoxes,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffb86b),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    }),
    false,
  );

  addPlaneBatch(garageDoorPlanes, createSectionalGarageDoorMaterial(), false);
  ironPlaneHolder.inst = addPlaneBatch(wroughtIronPlanes, createWroughtIronGateMaterial(), true);
  chainPlaneHolder.inst = addPlaneBatch(chainLinkPlanes, createChainLinkFenceMaterial(), false);
  const { skywayTrains, cityDrones } = landmarkBuilder.flushBatches();

  if (aoFootprints.length > 0) {
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = createGroundContactShadowMaterial('building');
    aoMat.polygonOffset = true;
    aoMat.polygonOffsetFactor = -3;
    aoMat.polygonOffsetUnits = -3;
    const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, aoFootprints.length);
    aoInst.frustumCulled = false;
    aoFootprints.forEach(([ax, az, aw, ad], idx) => {
      dummy.position.set(ax, 0.086, az);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(aw, 1, ad);
      dummy.updateMatrix();
      aoInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(aoInst);
  }

  return { extraDriveways, skywayTrains, cityDrones };
}
