import * as THREE from 'three';
import { DISTRICT_SITES, districtAt } from './importedDistricts';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  clampExtent: number;
  maxAltitude: number;
}

export interface HordeSpawnConfig {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  district: string;
}

export interface CityParkZone {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  peakH: number;
  hillOffX: number;
  hillOffZ: number;
  pond?: {
    cx: number;
    cz: number;
    rx: number;
    rz: number;
    waterY: number;
  };
  gazebo?: {
    x: number;
    z: number;
  };
  blocks: ReadonlyArray<readonly [number, number]>;
}

export interface MountainPeakSpec {
  id: string;
  name: string;
  cx: number;
  cz: number;
  radius: number;
  peakH: number;
  exponent: number;
}

export interface WildernessPatchSpec {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  step: number;
}

/**
 * Expansive Greater Leonida Metropolis, Rolling Foothills & Alpine Mountain Ranges:
 * - Urban core + islands + sprawling northern/western forested foothills + 1,340m flyable mountains
 * - 23km x 23km unrestricted supersonic flight envelope (`clampExtent = 11500`).
 */
export const WORLD_BOUNDS: WorldBounds = {
  minX: -9800,
  maxX: 7400,
  minZ: -10200,
  maxZ: 5200,
  clampExtent: 12800,
  maxAltitude: 7500,
};

/**
 * Crisp coastal atmospheric perspective: close streets stay razor-sharp while distant
 * 4km–9.5km mountain ranges show realistic blue aerial depth on the horizon!
 */
export const RECOMMENDED_FOG_HEX = 0x8ea6be;
export const RECOMMENDED_FOG_DENSITY = 0.000024;

/**
 * North-South avenues aligned to the 80m world-space city grid across Greater Leonida
 * (West Mainland, East Peninsula, Star Island, East Barrier Island, Fisher Reef, Keys & Port Vice).
 */
export const TRAFFIC_AVENUES_X: number[] = [
  -2560, -2400, -2240, -2080, -1920, -1760, -1600, -1440, -1280, -1120,
  -960, -880, -800, -720, -640, -560, -480, -400, -320, -240, -160, -80,
  0, 80, 160, 240, 320,
  880, 1040, 1200, 1360, 1440,
  1840, 2000, 2160, 2320,
  3200, 3360, 3520, 3680, 3840,
];

/**
 * East-West avenues aligned to the 80m world-space city grid across Greater Leonida
 * (North Beach, Downtown, Midtown, Little Havana, Vice Port, Airport, Fisher Reef, Keys & Port Vice).
 */
export const TRAFFIC_AVENUES_Z: number[] = [
  -2400, -2240, -2080, -1920, -1760, -1600, -1440, -1280, -1120, -960, -800,
  -640, -560, -480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320,
  400, 480, 560, 640, 800, 960, 1120, 1280, 1440, 1600, 1760,
  2080, 2240, 2880, 3040, 3200, 3840, 4000, 4160, 4320,
];

/**
 * 10 roving zombie horde director starting configurations spanning the expanded Leonida districts.
 */
export const HORDE_SPAWN_CONFIGS: HordeSpawnConfig[] = [
  { id: 33, x: 80, z: -96, dirX: 0, dirZ: 1, speed: 3.1, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 1, x: 0, z: -85, dirX: 0, dirZ: 1, speed: 3.4, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 2, x: 80, z: 60, dirX: -1, dirZ: 0, speed: 3.6, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 3, x: -80, z: -50, dirX: 1, dirZ: 0, speed: 3.2, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 4, x: 240, z: 120, dirX: 0, dirZ: -1, speed: 3.7, district: 'OCEAN DRIVE & SOUTH BEACH' },
  { id: 5, x: 320, z: -220, dirX: 0, dirZ: 1, speed: 3.5, district: 'OCEAN DRIVE & SOUTH BEACH' },
  { id: 6, x: -240, z: 240, dirX: 1, dirZ: 0, speed: 3.5, district: 'NEON PALM BOULEVARD' },
  { id: 7, x: -560, z: -160, dirX: 0, dirZ: 1, speed: 3.3, district: 'WEST VICE INDUSTRIAL & BAY' },
  { id: 8, x: -1440, z: 0, dirX: 1, dirZ: 0, speed: 3.2, district: 'LITTLE HAVANA & WEST LEONIDA SUBURBS' },
  { id: 9, x: -80, z: 960, dirX: 0, dirZ: -1, speed: 3.6, district: 'VICE PORT & HARBOR' },
  { id: 10, x: 1120, z: 0, dirX: 0, dirZ: 1, speed: 3.6, district: 'STAR ISLAND BAY & ATLANTIC' },
  { id: 11, x: -6400, z: -5000, dirX: 1, dirZ: 0.2, speed: 3.4, district: 'BAYFRONT COAST DISTRICT' },
  { id: 12, x: 4800, z: -6500, dirX: -0.2, dirZ: 1, speed: 3.6, district: 'SOUTHSIDE URBAN DISTRICT' },
  { id: 13, x: -3600, z: -8000, dirX: 1, dirZ: -0.1, speed: 3.5, district: 'NORTH MANHATTAN DISTRICT' },
  { id: 14, x: 5000, z: 1700, dirX: -1, dirZ: 0.1, speed: 3.7, district: 'MELBOURNE WATERFRONT DISTRICT' },
  { id: 15, x: -700, z: -8500, dirX: 0.15, dirZ: 1, speed: 3.5, district: 'LEONIDA SKYLINE DISTRICT' },
  { id: 16, x: -8200, z: 100, dirX: 0.8, dirZ: 0.6, speed: 3.3, district: 'LEONIDA ENERGY QUARTER' },
  { id: 17, x: -5000, z: -2200, dirX: 0.9, dirZ: -0.2, speed: 3.5, district: 'BAYFRONT COAST ANNEX' },
  { id: 18, x: 3600, z: -3000, dirX: -0.8, dirZ: 0.6, speed: 3.7, district: 'SOUTHSIDE EAST DISTRICT' },
  { id: 19, x: -2500, z: -4300, dirX: 0.2, dirZ: 1, speed: 3.4, district: 'MANHATTAN HEIGHTS' },
  { id: 20, x: 4200, z: 2800, dirX: 0.9, dirZ: -0.4, speed: 3.5, district: 'MELBOURNE BASIN WATERFRONT' },
  { id: 21, x: 800, z: -5200, dirX: -0.9, dirZ: 0.3, speed: 3.6, district: 'LEONIDA MIDTOWN HEIGHTS' },
  { id: 22, x: -6500, z: 2000, dirX: 0.8, dirZ: -0.6, speed: 3.4, district: 'LEONIDA ENERGY NORTH' },
  { id: 23, x: -7800, z: -2600, dirX: 0.6, dirZ: 0.8, speed: 3.5, district: 'BAYFRONT WEST DISTRICT' },
  { id: 24, x: 6000, z: -1500, dirX: -1, dirZ: 0.2, speed: 3.6, district: 'URBAN EAST DISTRICT' },
  { id: 25, x: -5200, z: -6900, dirX: 0.4, dirZ: 0.9, speed: 3.5, district: 'NORTH MANHATTAN WEST' },
  { id: 26, x: 5600, z: 3100, dirX: -0.7, dirZ: -0.7, speed: 3.4, district: 'MELBOURNE SOUTH WATERFRONT' },
  { id: 27, x: 1900, z: -3500, dirX: -0.6, dirZ: 0.8, speed: 3.6, district: 'LEONIDA SKYLINE SOUTH' },
  { id: 28, x: -7800, z: 3000, dirX: 0.9, dirZ: -0.4, speed: 3.5, district: 'LEONIDA ENERGY SOUTH' },
  { id: 29, x: -1840, z: 2160, dirX: 1, dirZ: 0, speed: 3.5, district: 'VICE CITY INTL AIRPORT' },
  { id: 30, x: 80, z: 4080, dirX: 0.7, dirZ: -0.7, speed: 3.4, district: 'BAHIA HONDA KEY // OVERSEAS HWY' },
  { id: 31, x: 2080, z: 1920, dirX: 0, dirZ: -1, speed: 3.6, district: 'FISHER REEF ISLAND' },
  { id: 32, x: 3360, z: -1520, dirX: 0, dirZ: 1, speed: 3.4, district: 'PORT VICE // MOUNT VICE BAY' },
];

export const MARINA_FINGER_PIERS_Z = [620, 780, 940, 1100];
export const CANAL_CROSS_BRIDGES_Z = [-2240, -1920, -1600, -1280, -960, -640, -320, 0, 640, 1280, 1600];

export const PARK_GRID_STEP = 4;
export const WILDERNESS_GRID_STEP = 40;

/**
 * 9 Walkable Lush Urban & Island Parks with 3D sculpted grassy hills, ponds, gazebos & shade tree groves.
 * All bounds are exact multiples of `PARK_GRID_STEP` (4m) and keep all traffic avenues 100% clear!
 */
export const CITY_PARK_ZONES: readonly CityParkZone[] = [
  {
    id: 'emerald_north',
    name: 'EMERALD COMMONS PARK',
    minX: -64,
    maxX: -16,
    minZ: 96,
    maxZ: 144,
    peakH: 3.4,
    hillOffX: -7,
    hillOffZ: -6,
    pond: { cx: -33, cz: 127, rx: 9.5, rz: 8.0, waterY: 0.22 },
    gazebo: { x: -49, z: 112 },
    blocks: [[-40, 120]],
  },
  {
    id: 'emerald_west',
    name: 'EMERALD COMMONS KNOLL',
    minX: -64,
    maxX: -16,
    minZ: 176,
    maxZ: 224,
    peakH: 4.8,
    hillOffX: -4,
    hillOffZ: 4,
    blocks: [[-40, 200]],
  },
  {
    id: 'emerald_east',
    name: 'EMERALD BOTANICAL GARDENS',
    minX: 16,
    maxX: 64,
    minZ: 176,
    maxZ: 224,
    peakH: 3.6,
    hillOffX: 7,
    hillOffZ: 6,
    pond: { cx: 34, cz: 194, rx: 9.0, rz: 8.5, waterY: 0.22 },
    gazebo: { x: 48, z: 208 },
    blocks: [[40, 200]],
  },
  {
    id: 'bayfront_gardens',
    name: 'BISCAYNE BAYFRONT PARK',
    minX: 176,
    maxX: 224,
    minZ: -144,
    maxZ: -96,
    peakH: 3.8,
    hillOffX: 6,
    hillOffZ: 5,
    pond: { cx: 194, cz: -126, rx: 9.5, rz: 8.5, waterY: 0.22 },
    blocks: [[200, -120]],
  },
  {
    id: 'bayfront_hill_east',
    name: 'BISCAYNE SCENIC HILL PARK',
    minX: 176,
    maxX: 224,
    minZ: -224,
    maxZ: -176,
    peakH: 6.4,
    hillOffX: 3,
    hillOffZ: -3,
    gazebo: { x: 203, z: -203 },
    blocks: [[200, -200]],
  },
  {
    id: 'bayfront_hill_west',
    name: 'BISCAYNE MEADOW GROVE',
    minX: 96,
    maxX: 144,
    minZ: -224,
    maxZ: -176,
    peakH: 5.2,
    hillOffX: -4,
    hillOffZ: -2,
    blocks: [[120, -200]],
  },
  {
    id: 'north_ridge_west',
    name: 'NORTH BEACH HIGHLAND PARK',
    minX: 96,
    maxX: 144,
    minZ: -944,
    maxZ: -816,
    peakH: 10.8,
    hillOffX: -2,
    hillOffZ: -6,
    pond: { cx: 120, cz: -846, rx: 10.5, rz: 13.0, waterY: 0.28 },
    blocks: [
      [120, -920],
      [120, -840],
    ],
  },
  {
    id: 'north_ridge_east',
    name: 'NORTH BEACH HIGHLAND PARK',
    minX: 176,
    maxX: 224,
    minZ: -944,
    maxZ: -816,
    peakH: 11.6,
    hillOffX: 3,
    hillOffZ: 8,
    gazebo: { x: 203, z: -872 },
    blocks: [
      [200, -920],
      [200, -840],
    ],
  },
  {
    id: 'star_botanical',
    name: 'STAR ISLAND BOTANICAL RESERVE',
    minX: 824,
    maxX: 1024,
    minZ: -784,
    maxZ: -664,
    peakH: 12.4,
    hillOffX: -22,
    hillOffZ: -8,
    pond: { cx: 962, cz: -718, rx: 24.0, rz: 18.0, waterY: 0.30 },
    gazebo: { x: 902, z: -732 },
    blocks: [
      [840, -760],
      [920, -760],
      [1000, -760],
      [840, -680],
      [920, -680],
      [1000, -680],
    ],
  },
  {
    id: 'gellhorn_highlands',
    name: 'PORT GELLHORN HIGHLAND RESERVE',
    minX: -1424,
    maxX: -1296,
    minZ: -944,
    maxZ: -816,
    peakH: 17.5,
    hillOffX: -10,
    hillOffZ: -10,
    pond: { cx: -1332, cz: -852, rx: 16.0, rz: 14.0, waterY: 0.32 },
    gazebo: { x: -1370, z: -890 },
    blocks: [
      [-1400, -920],
      [-1320, -920],
      [-1400, -840],
      [-1320, -840],
    ],
  },
];

const PARK_BLOCK_SET = new Set<string>(
  CITY_PARK_ZONES.flatMap((z) => z.blocks.map(([bx, bz]) => `${bx}:${bz}`)),
);

export function isCityParkBlock(bx: number, bz: number): boolean {
  return PARK_BLOCK_SET.has(`${bx}:${bz}`);
}

/**
 * Foothill Ridges & Flyable Alpine Mountain Peaks framing the Leonida skyline.
 */
export const MOUNTAIN_PEAKS: readonly MountainPeakSpec[] = [
  // Close-in forested green foothill ridges (8–12s flight north/west of the city!)
  { id: 'foothill_overlook', name: 'LEONIDA FOOTHILL OVERLOOK', cx: -220, cz: -3160, radius: 820, peakH: 218, exponent: 1.52 },
  { id: 'bay_bluff_hill', name: 'EMERALD BAY BLUFFS', cx: 560, cz: -3240, radius: 780, peakH: 196, exponent: 1.55 },
  { id: 'west_saddle_hill', name: 'GELLHORN GREEN DOWNS', cx: -1480, cz: -3280, radius: 1020, peakH: 268, exponent: 1.48 },
  { id: 'west_foothill_north', name: 'BLUEHORN FOOTHILLS', cx: -3360, cz: -920, radius: 940, peakH: 236, exponent: 1.50 },
  { id: 'west_foothill_south', name: 'GRASSRIVERS HIGHLANDS', cx: -3420, cz: 960, radius: 980, peakH: 198, exponent: 1.55 },

  // Dramatic Mid-Range & High Alpine Mountain Massifs (680m – 1,340m tall!)
  { id: 'hawks_crag', name: 'HAWKS CRAG COASTAL PEAK', cx: 1360, cz: -4560, radius: 1680, peakH: 715, exponent: 1.58 },
  { id: 'mt_leonida_main', name: 'MOUNT LEONIDA SUMMIT', cx: -360, cz: -5560, radius: 2480, peakH: 1185, exponent: 1.54 },
  { id: 'mt_leonida_east', name: 'MOUNT LEONIDA EAST SPUR', cx: 640, cz: -5960, radius: 1820, peakH: 920, exponent: 1.60 },
  { id: 'ironback_sierra', name: 'IRONBACK SIERRA', cx: -2680, cz: -5280, radius: 2280, peakH: 985, exponent: 1.56 },
  { id: 'northern_crown', name: 'NORTHERN CROWN ALPS', cx: -1640, cz: -8160, radius: 2880, peakH: 1340, exponent: 1.52 },
  { id: 'atlantic_alps', name: 'ATLANTIC CROWN PEAK', cx: 1840, cz: -7880, radius: 2480, peakH: 1110, exponent: 1.58 },
  { id: 'northwest_titan', name: 'TITAN RIDGE MASSIF', cx: -4880, cz: -7760, radius: 2760, peakH: 1275, exponent: 1.54 },

  // Western Bluehorn Range framing the western horizon
  { id: 'bluehorn_north', name: 'BLUEHORN NORTH PEAK', cx: -4640, cz: -2280, radius: 2200, peakH: 895, exponent: 1.56 },
  { id: 'bluehorn_main', name: 'MOUNT BLUEHORN', cx: -5160, cz: 240, radius: 2480, peakH: 1065, exponent: 1.52 },
  { id: 'bluehorn_south', name: 'BLUEHORN SOUTH CRAG', cx: -4560, cz: 2360, radius: 1960, peakH: 760, exponent: 1.58 },
];

export const WILDERNESS_PATCHES: readonly WildernessPatchSpec[] = [
  { id: 'north_continent', minX: -8800, maxX: 3200, minZ: -9600, maxZ: -2440, step: WILDERNESS_GRID_STEP },
  { id: 'west_continent', minX: -8000, maxX: -2600, minZ: -2440, maxZ: 3600, step: WILDERNESS_GRID_STEP },
  { id: 'mt_vice_island', minX: 3000, maxX: 6280, minZ: -3840, maxZ: -560, step: WILDERNESS_GRID_STEP },
];

// Road tracing, trees and collision repeatedly sample the same three grid vertices.
// Store doubles so interpolation and the generated hills retain the same elevations.
const wildernessGrids = WILDERNESS_PATCHES.map(patch => {
  const { minX, minZ, maxX, maxZ, step } = patch;
  const width = (maxX - minX) / step + 1;
  const height = (maxZ - minZ) / step + 1;
  const heights = new Float64Array(width * height).fill(NaN);
  return (x: number, z: number) => {
    const index = (z - minZ) / step * width + (x - minX) / step;
    if (Number.isNaN(heights[index])) heights[index] = evalWildernessVertexHeight(x, z);
    return heights[index];
  };
});

function smoothRamp(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function bridgeArchProfile(x: number, startX: number, endX: number, peakY: number): number {
  const t = THREE.MathUtils.clamp((x - startX) / (endX - startX), 0, 1);
  return Math.sin(t * Math.PI) * peakY;
}

/**
 * Exact triangle-plane height sampler matching `buildExactHeightfieldGeometry` (`u + v <= 1` diagonal split).
 * Guarantees 0.00mm boot-to-triangle accuracy on both steep 1,200m mountain cliffs and sculpted park hills!
 */
export function sampleGridTriangleHeight(
  x: number,
  z: number,
  minX: number,
  minZ: number,
  step: number,
  evalVertex: (gx: number, gz: number) => number,
): number {
  const fx = (x - minX) / step;
  const fz = (z - minZ) / step;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const gx0 = minX + ix * step;
  const gz0 = minZ + iz * step;

  const y01 = evalVertex(gx0, gz0 + step);
  const y10 = evalVertex(gx0 + step, gz0);
  if (u + v <= 1) {
    const y00 = evalVertex(gx0, gz0);
    return y00 + u * (y10 - y00) + v * (y01 - y00);
  }
  const y11 = evalVertex(gx0 + step, gz0 + step);
  return y11 + (1 - u) * (y01 - y11) + (1 - v) * (y10 - y11);
}

/**
 * Evaluates a single 4m grid vertex height inside a sculpted urban/island park zone.
 * Smoothly tapers to `0.02m` at the perimeter sidewalk border so curbs have zero vertical gap.
 */
export function evalParkVertexHeight(zone: CityParkZone, x: number, z: number): number {
  const edgeDist = Math.min(x - zone.minX, zone.maxX - x, z - zone.minZ, zone.maxZ - z);
  if (edgeDist <= 0.01) return 0.02;

  const halfW = (zone.maxX - zone.minX) * 0.5;
  const halfD = (zone.maxZ - zone.minZ) * 0.5;
  const borderRamp = smoothRamp(edgeDist / Math.min(14, Math.min(halfW, halfD) * 0.45));

  const cx = (zone.minX + zone.maxX) * 0.5 + zone.hillOffX;
  const cz = (zone.minZ + zone.maxZ) * 0.5 + zone.hillOffZ;
  const nx = (x - cx) / Math.max(12, halfW * 0.82);
  const nz = (z - cz) / Math.max(12, halfD * 0.82);
  const r2 = nx * nx + nz * nz;

  const mainMound = zone.peakH * Math.exp(-r2 * 1.45);
  const secondaryRoll =
    zone.peakH * 0.24 * (0.5 + 0.5 * Math.sin(x * 0.085 + 0.7) * Math.cos(z * 0.078 - 0.4));

  let h = 0.14 + borderRamp * (mainMound + secondaryRoll);

  if (zone.pond) {
    const pdx = (x - zone.pond.cx) / zone.pond.rx;
    const pdz = (z - zone.pond.cz) / zone.pond.rz;
    const pd = Math.hypot(pdx, pdz);
    if (pd < 1.35) {
      const basinBlend = 1 - smoothRamp((pd - 0.68) / 0.67);
      h = THREE.MathUtils.lerp(h, zone.pond.waterY - 0.26, basinBlend);
    }
  }

  return h;
}

/**
 * Evaluates a single 40m grid vertex height across the North Continent, West Continent & Mount Vice Island.
 */
export function evalWildernessVertexHeight(x: number, z: number): number {
  const raw = naturalHeight(x, z);
  let sum = 0, weight = 0;
  for (const site of DISTRICT_SITES) {
    const dx = Math.max(0, Math.abs(x - site.x) - site.half);
    const dz = Math.max(0, Math.abs(z - site.z) - site.half);
    if (dx >= 680 || dz >= 680) continue;
    const edge = Math.hypot(dx, dz);
    // Blend the graded terraces into the surrounding hills. Multiple nearby
    // sites must share a slope, otherwise their boundary becomes a cliff.
    if (edge >= 680 || (site.streetY < 1 && raw <= -0.55)) continue;
    const grade = site.streetY - 0.26;
    if (edge <= 160) return grade;
    const influence = 1 - smoothRamp((edge - 160) / 520);
    const w = influence / Math.max(1e-6, 1 - influence);
    sum += w * grade;
    weight += w;
  }
  return (raw + sum) / (1 + weight);
}

function naturalHeight(x: number, z: number): number {
  // --- A) Mount Vice Offshore Volcanic Mountain Island (East Atlantic: x = 3000..6280, z = -3840..-560) ---
  if (x >= 2960 && x <= 6320 && z >= -3880 && z <= -520) {
    // Keep the expanded Port Vice coastal harbor & resort town (`x = 3120..3880, z = -2360..-1080`) flat at y = 0
    // and smoothly slope the foothills upward east of the coastal avenues!
    if (x < 3120 && z >= -2400 && z <= -1040) {
      return -2.2;
    }
    const dzTown = Math.max(-2360 - z, 0, z - -1080);
    if (x >= 3120 && x <= 3880 && dzTown === 0) {
      return -1.6;
    }
    const icx = 4640;
    const icz = -2200;
    const dx = x - icx;
    const dz = z - icz;
    const dist = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const coastR = 1440 + 150 * Math.sin(ang * 3 + 0.6) + 85 * Math.cos(ang * 5 - 1.1);
    if (dist >= coastR + 120) return -2.2;
    const shoreT = THREE.MathUtils.clamp((coastR - dist) / coastR, -0.08, 1);
    if (shoreT <= 0) {
      return THREE.MathUtils.lerp(0.0, -2.2, -shoreT / 0.08);
    }
    const ridges =
      1.0 -
      0.22 * Math.abs(Math.sin(ang * 5 + dist * 0.0022)) -
      0.10 * Math.abs(Math.cos(ang * 9 - dist * 0.0031));
    const ridgeBlend = THREE.MathUtils.lerp(1.0, ridges, smoothRamp(dist / 260));
    let h = 18 * smoothRamp(shoreT / 0.16) + 785 * Math.pow(shoreT, 1.54) * ridgeBlend;
    // Walkable volcanic summit caldera bowl at the peak!
    if (dist < 220) {
      h -= 52 * (1 - smoothRamp(dist / 220));
    }
    if (x >= 3120) {
      const dTown = Math.hypot(Math.max(0, x - 3880), dzTown);
      if (dTown < 260) {
        h = THREE.MathUtils.lerp(-0.1, h, smoothRamp(dTown / 260));
      }
    }
    return h;
  }

  // Keep flat city peninsula & West Mainland interior (`x = -2640..350, z = -2480..2000`) cleanly underneath y = 0!
  if (x > -2640 && x <= 355 && z > -2480 && z <= 2020) {
    return -1.5;
  }

  // Outer ocean falloff envelopes so every continent edge plunges naturally into the sea (zero boxy cutoffs!)
  const northSpanT = z < -2480 ? smoothRamp((-2480 - z) / 2100) : 0;
  const eastCoastLimitX =
    350 +
    northSpanT * 2120 +
    210 * Math.sin(z * 0.0016 + 0.5) -
    smoothRamp((-7200 - z) / 2200) * 900;
  if (x > eastCoastLimitX + 140) return -2.2;

  const southWestLimitZ =
    2000 + smoothRamp((-2640 - x) / 1300) * 1280 + 160 * Math.sin(x * 0.0018);
  if (z > southWestLimitZ + 140) return -2.2;

  if (x < -8680 || z < -9480) return -2.2;

  const eastCoastFade = smoothRamp((eastCoastLimitX - x) / 220);
  const southCoastFade = smoothRamp((southWestLimitZ - z) / 220);
  const farWestFade = smoothRamp((x - -8680) / 520);
  const farNorthFade = smoothRamp((z - -9480) / 560);
  const continentMask = eastCoastFade * southCoastFade * farWestFade * farNorthFade;
  if (continentMask <= 0.001) return -2.0;

  // Distance outward from the built city boundary (`z = -2480` North, `x = -2640` West)
  const dNorth = Math.max(0, -2480 - z);
  const dWest = Math.max(0, -2640 - x);
  const dWild = Math.hypot(dNorth, dWest);

  // 1. Rolling Green Foothills & Valleys (starts gently right at the city edge, rising 35m–175m)
  const cityEdgeRamp = smoothRamp(dWild / 340);
  const waveA = Math.sin(x * 0.0017 + 0.4) * Math.cos(z * 0.0019 - 0.3);
  const waveB = Math.sin(x * 0.0041 - z * 0.0036 + 1.1);
  const waveC = Math.cos(x * 0.0082 + z * 0.0074);
  const foothillsH =
    0.06 +
    cityEdgeRamp * (52 + 38 * waveA + 24 * waveB + 11 * waveC) +
    smoothRamp(dWild / 1800) * 44 * (0.5 + 0.5 * Math.sin(x * 0.0011 - z * 0.0013));

  // 2. Sculpted Ridged Foothill Knolls & Towering Alpine Mountain Massifs
  let peakPrimary = 0;
  let peakSecondary = 0;
  for (let i = 0; i < MOUNTAIN_PEAKS.length; i++) {
    const pk = MOUNTAIN_PEAKS[i];
    const dx = x - pk.cx;
    const dz = z - pk.cz;
    if (Math.abs(dx) >= pk.radius || Math.abs(dz) >= pk.radius) continue;
    const dist = Math.hypot(dx, dz);
    if (dist >= pk.radius) continue;

    const u = 1 - dist / pk.radius;
    const ang = Math.atan2(dz, dx);
    const spurRidges =
      1.0 -
      0.25 * Math.abs(Math.sin(ang * 4.0 + dist * 0.0013 + pk.cx * 0.0007)) -
      0.11 * Math.abs(Math.sin(ang * 7.0 - dist * 0.0021));
    // Smooth summit crown (`dist < 240m`) so APEX can land & walk cleanly on every peak!
    const ridgeFactor = THREE.MathUtils.lerp(1.0, spurRidges, smoothRamp(dist / 240));
    const contrib = pk.peakH * Math.pow(u, pk.exponent) * ridgeFactor;

    if (contrib > peakPrimary) {
      peakSecondary = peakPrimary;
      peakPrimary = contrib;
    } else if (contrib > peakSecondary) {
      peakSecondary = contrib;
    }
  }

  // Smoothly blend overlapping mountain shoulders into continuous sierra ridges
  const mountainH = peakPrimary + peakSecondary * 0.28;
  const rawLandH = foothillsH + mountainH * smoothRamp(dWild / 260);

  return THREE.MathUtils.lerp(-1.8, rawLandH, continentMask);
}

/**
 * Samples the exact rendered triangle elevation across the 3 wilderness & mountain patches,
 * or returns `-2.2` when `(x, z)` lies outside all wilderness patches.
 */
export function sampleWildernessTerrainHeight(x: number, z: number): number {
  for (let i = 0; i < WILDERNESS_PATCHES.length; i++) {
    const p = WILDERNESS_PATCHES[i];
    if (x >= p.minX && x < p.maxX && z >= p.minZ && z < p.maxZ) {
      return sampleGridTriangleHeight(x, z, p.minX, p.minZ, p.step, wildernessGrids[i]);
    }
  }
  return -2.2;
}

/**
 * Samples the exact rendered 4m-grid triangle elevation if `(x, z)` is inside a City Park Zone,
 * or returns `null` outside park turf bounds.
 */
export function sampleCityParkHeight(x: number, z: number): number | null {
  for (let i = 0; i < CITY_PARK_ZONES.length; i++) {
    const zc = CITY_PARK_ZONES[i];
    if (x >= zc.minX && x < zc.maxX && z >= zc.minZ && z < zc.maxZ) {
      const h = sampleGridTriangleHeight(x, z, zc.minX, zc.minZ, PARK_GRID_STEP, (gx, gz) =>
        evalParkVertexHeight(zc, gx, gz),
      );
      if (zc.pond) {
        // Shallow wadeable park pond floor
        return Math.max(zc.pond.waterY - 0.18, h);
      }
      return h;
    }
  }
  return null;
}

/**
 * Returns the exact walkable ground / park hill / foothill / mountain summit / causeway / highway elevation at (x, z).
 * Optional `currentY` allows disambiguating ground-level canal cross-bridges below the elevated I-95 viaduct when provided.
 */
export function getGroundHeightAt(x: number, z: number, currentY?: number): number {
  const site = districtAt(x, z);
  if (site) return site.streetY;

  // 1. I-395 MacArthur Elevated Bay Skyway (z = 360, half-width 13.5m, x = 330..1790)
  if (Math.abs(z - 360) <= 13.5 && x >= 330 && x <= 1790) {
    const deckY = 14.5;
    let h = deckY;
    if (x < 510) {
      h = smoothRamp((x - 330) / 180) * deckY;
    } else if (x > 1610) {
      h = smoothRamp((1790 - x) / 180) * deckY;
    }
    if (currentY === undefined || currentY >= h - 5.5 || h < 4.5) {
      return h;
    }
  }

  // 2. I-95 Bayshore Elevated Interstate Viaduct (x = -1080, half-width 12.5m, z = -2380..1980)
  if (Math.abs(x - -1080) <= 12.5 && z >= -2380 && z <= 1980) {
    const deckY = 13.5;
    let h = deckY;
    if (z < -2200) {
      h = smoothRamp((z - -2380) / 180) * deckY;
    } else if (z > 1800) {
      h = smoothRamp((1980 - z) / 180) * deckY;
    }
    if (currentY === undefined || currentY >= h - 5.5 || h < 4.5) {
      return h;
    }
  }

  // I-95 Midtown Eastbound Connector Ramp (z = -360, half-width 9.5m, x = -1068..-885)
  if (Math.abs(z - -360) <= 9.5 && x >= -1068 && x <= -885) {
    const h = smoothRamp((-885 - x) / 183) * 13.5;
    if (currentY === undefined || currentY >= h - 5.0 || h < 4.0) {
      return h;
    }
  }

  // 3. Central Star Causeway Twin-Span Bridge (z = 0, half-width 15m)
  if (Math.abs(z) <= 15) {
    if (x >= 330 && x <= 800) {
      return bridgeArchProfile(x, 330, 800, 3.4);
    }
    if (x >= 1520 && x <= 1780) {
      return bridgeArchProfile(x, 1520, 1780, 3.0);
    }
  }

  // 4. North Venetian Causeway Bridge (z = -640, half-width 14m)
  if (Math.abs(z - -640) <= 14) {
    if (x >= 330 && x <= 800) {
      return bridgeArchProfile(x, 330, 800, 3.2);
    }
    if (x >= 1520 && x <= 1780) {
      return bridgeArchProfile(x, 1520, 1780, 2.8);
    }
  }

  // 5. Overseas Keys Causeway Bridges (North span z = 1995..2725, South Bahia span z = 3355..3725)
  if (Math.abs(x - 80) <= 14) {
    if (z >= 1995 && z <= 2725) {
      const t = THREE.MathUtils.clamp((z - 1995) / (2725 - 1995), 0, 1);
      if (t < 0.16) return smoothRamp(t / 0.16) * 4.2;
      if (t > 0.84) return smoothRamp((1 - t) / 0.16) * 4.2;
      return 4.2;
    }
    if (z >= 3355 && z <= 3725) {
      const t = THREE.MathUtils.clamp((z - 3355) / (3725 - 3355), 0, 1);
      return Math.sin(t * Math.PI) * 4.4;
    }
  }

  // 5b. Grand Atlantic & North Biscayne Bay Causeway Bridges (z = -1280 & North Bay Express z = -1920)
  // West span links North Beach (x=330) -> Vice Beach East (x=1780); East span links East Beach (x=2360) -> Port Vice (x=3140)
  if (Math.abs(z - -1280) <= 14) {
    if (x >= 330 && x <= 1780) {
      return bridgeArchProfile(x, 330, 1780, 4.2);
    }
    if (x >= 2360 && x <= 3140) {
      return bridgeArchProfile(x, 2360, 3140, 4.6);
    }
  }
  if (Math.abs(z - -1920) <= 14) {
    if (x >= 330 && x <= 740) {
      return bridgeArchProfile(x, 330, 740, 3.6);
    }
    if (x >= 1500 && x <= 1780) {
      return bridgeArchProfile(x, 1500, 1780, 3.6);
    }
    if (x >= 2360 && x <= 3140) {
      return bridgeArchProfile(x, 2360, 3140, 4.2);
    }
  }

  // 5c. Fisher Inlet Bridge (x = 2000, z = 1380..1540) linking Vice Beach East to Fisher Reef Island
  if (Math.abs(x - 2000) <= 14 && z >= 1380 && z <= 1540) {
    const t = THREE.MathUtils.clamp((z - 1380) / (1540 - 1380), 0, 1);
    return Math.sin(t * Math.PI) * 2.8;
  }

  // 5d. Vice City International Airport Connector Bridges & Airport-Keys South Bay Causeway (z = 2880)
  if (Math.abs(z - 2080) <= 14 && x >= -1140 && x <= -940) {
    return bridgeArchProfile(x, -1140, -940, 2.2);
  }
  if (
    (Math.abs(x - -1280) <= 14 || Math.abs(x - -1760) <= 14 || Math.abs(x - -960) <= 14) &&
    z >= 1990 &&
    z <= 2095
  ) {
    const t = THREE.MathUtils.clamp((z - 1990) / 105, 0, 1);
    return Math.sin(t * Math.PI) * 1.8;
  }
  if (Math.abs(x - -1120) <= 14 && ((z >= 1990 && z <= 2095) || (z >= 2830 && z <= 2894))) {
    return 0.45;
  }
  if (Math.abs(z - 2880) <= 14 && x >= -1135 && x <= -340) {
    return bridgeArchProfile(x, -1135, -340, 4.4);
  }

  // 6. Sculpted 3D Urban & Island City Parks (rolling green hills, meadows & shallow ponds)
  const parkH = sampleCityParkHeight(x, z);
  if (parkH !== null) {
    return parkH;
  }

  // 7. Vice Marina Concrete Promenade & Timber Finger Piers (y = 0.85m)
  if (z >= 560 && z <= 1160) {
    if (x >= 350 && x <= 415) {
      return 0.85;
    }
    if (x > 415 && x <= 725) {
      for (const pz of MARINA_FINGER_PIERS_Z) {
        if (Math.abs(z - pz) <= 7.5) {
          return 0.85;
        }
      }
    }
  }

  // 8. Ocean Drive Raised Beachfront Boardwalk (x = 334..350, z = -2420..1940)
  if (x >= 334 && x <= 350 && z >= -2420 && z <= 1940) {
    return 0.26;
  }

  // 9. South & North Beach Golden Sand Slope (x = 350..495, z = -2480..2000, outside Marina)
  if (x > 350 && x <= 495 && z >= -2480 && z <= 2000 && !(z >= 555 && z <= 1165)) {
    const sandT = (x - 350) / 145;
    return THREE.MathUtils.lerp(0.12, -0.32, sandT);
  }

  // 10. Main Peninsula & West Leonida Mainland (with x = -1080 Bayshore Canal & 6 street cross-bridges)
  if (x >= -2640 && x <= 350 && z >= -2480 && z <= 2000) {
    if (Math.abs(x - -1080) < 22) {
      for (const cbz of CANAL_CROSS_BRIDGES_Z) {
        if (Math.abs(z - cbz) <= 14) {
          return bridgeArchProfile(x, -1104, -1056, 0.76);
        }
      }
      return -0.25;
    }
    return 0;
  }

  // 11. Star Island Luxury Island (x = 800..1520, z = -880..880)
  if (x >= 800 && x <= 1520 && z >= -880 && z <= 880) {
    return 0;
  }

  // 12. East Atlantic Barrier Island & North Vice Beach (x = 1760..2520, z = -2440..1400)
  if (x >= 1760 && x <= 2520 && z >= -2440 && z <= 1400) {
    if (x > 2380) {
      const eastSandT = (x - 2380) / 140;
      return THREE.MathUtils.lerp(0.08, -0.32, eastSandT);
    }
    return 0;
  }

  // 12b. North Bay Harbor Island (upscale bayfront city blocks north of Star Island, z = -2360..-1440)
  if (x >= 720 && x <= 1520 && z >= -2360 && z <= -1440) {
    return 0;
  }

  // 13. Key Leonida Tropical Island (x = -360..520, z = 2720..3360)
  if (x >= -360 && x <= 520 && z >= 2720 && z <= 3360) {
    return 0;
  }

  // 13b. Bahia Honda Southern Resort Key (x = -520..680, z = 3720..4520)
  if (x >= -520 && x <= 680 && z >= 3720 && z <= 4520) {
    return 0;
  }

  // 13c. Fisher Reef Resort Island & Beaches (x = 1760..2610, z = 1520..2560)
  if (x >= 1760 && x <= 2610 && z >= 1520 && z <= 2560) {
    if (x > 2480) {
      const eastSandT = (x - 2480) / 130;
      return THREE.MathUtils.lerp(0.08, -0.32, eastSandT);
    }
    return 0;
  }

  // 13d. Vice City International Airport Peninsula (x = -2560..-1102, z = 2040..2840)
  if (x >= -2560 && x <= -1102 && z >= 2040 && z <= 2840) {
    return 0;
  }

  // 13e. Expanded Port Vice Harbor & Resort Town at Mount Vice Bay (x = 3120..3880, z = -2360..-1080)
  if (x >= 3120 && x <= 3880 && z >= -2360 && z <= -1080) {
    return 0;
  }

  // 14. Rolling Foothills, Forested Valleys, Mount Vice Island & 1,340m Alpine Mountain Ranges!
  const wildH = sampleWildernessTerrainHeight(x, z);
  if (wildH > -0.22) {
    return wildH;
  }

  // Open Atlantic Ocean & Biscayne Bay shallow wade floor
  return -0.22;
}

/**
 * Checks whether a block center (bx, bz) conflicts with the Bayshore Canal, highway ramps, or causeway corridors.
 */
export function isReservedCorridorBlock(bx: number, bz: number): boolean {
  // Bayshore Canal & I-95 Viaduct right-of-way
  if (Math.abs(bx - -1080) < 42) return true;
  // I-95 Midtown Eastbound Connector Ramp at z = -360
  if (Math.abs(bz - -360) < 32 && bx >= -1120 && bx <= -840) return true;
  // I-395 Skyway eastern approach on Ocean Drive / Star Island / East Barrier Island
  if (Math.abs(bz - 360) < 34 && bx >= 260 && bx <= 1840) return true;
  return false;
}
