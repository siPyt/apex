import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from '../imageCharacterForge';
import type { WorldVehicle } from '../viceCityWorld';
import { getGroundHeightAt } from './worldLayout';
import {
  createGroundContactShadowMaterial,
  isMobileTouchGpu,
  PREFERRED_TEXTURE_ANISOTROPY,
} from './worldMaterials';

export type ParkedVehicleKind =
  | 'sedan'
  | 'muscle'
  | 'suv'
  | 'van'
  | 'pickup'
  | 'boxtruck'
  | 'police'
  | 'bus';

export interface VehicleMetricSpec {
  width: number;
  length: number;
  height: number;
  wheelR: number;
  wheelW: number;
  wheelBaseFrac: number;
  groundClear: number;
  beltY: number;
  frontBumperZ: number;
  hoodStartZ: number;
  cowlZ: number;
  roofFrontZ: number;
  roofRearZ: number;
  deckZ: number;
  tumblehome: number;
  fenderFlare: number;
}

export const AUTOMOTIVE_PAINT_PALETTE = [
  0x242a34, // Anthracite Slate Metallic
  0x464e5a, // Grigio Gunmetal Metallic
  0xa4acb6, // Liquid Iridium Silver
  0xeef1f5, // Pearl Bianco White
  0x1d4078, // Miami Sapphire Metallic
  0x991b28, // Corsa Crimson Metallic
  0x90887d, // Champagne Pewter Metallic
  0x1f5240, // Coastal Emerald Metallic
  0x4b6378, // Ocean Slate Metallic
  0xe59624, // Sunburst Muscle Amber
  0x149188, // Tropical Biscayne Teal
] as const;

export const VEHICLE_KIND_DISPLAY_NAMES: Record<ParkedVehicleKind, string> = {
  sedan: 'Executive Sport Sedan',
  muscle: 'Widebody Fastback Muscle',
  suv: 'Luxury Full-Size SUV',
  van: 'Commercial Sprinter Van',
  pickup: '4x4 Crew-Cab Pickup Truck',
  boxtruck: 'Commercial Box Freight Truck',
  police: 'Leonida PD Interceptor',
  bus: 'Metro Transit City Bus',
};

export function getVehicleMetricSpec(kind: ParkedVehicleKind): VehicleMetricSpec {
  switch (kind) {
    case 'muscle':
      return {
        width: 2.16,
        length: 5.34,
        height: 1.50,
        wheelR: 0.41,
        wheelW: 0.32,
        wheelBaseFrac: 0.282,
        groundClear: 0.20,
        beltY: 0.96,
        frontBumperZ: 0.482,
        hoodStartZ: 0.432,
        cowlZ: 0.145,
        roofFrontZ: -0.035,
        roofRearZ: -0.24,
        deckZ: -0.44,
        tumblehome: 0.78,
        fenderFlare: 0.076,
      };
    case 'suv':
      return {
        width: 2.24,
        length: 5.62,
        height: 2.00,
        wheelR: 0.47,
        wheelW: 0.33,
        wheelBaseFrac: 0.31,
        groundClear: 0.28,
        beltY: 1.25,
        frontBumperZ: 0.482,
        hoodStartZ: 0.44,
        cowlZ: 0.19,
        roofFrontZ: 0.04,
        roofRearZ: -0.42,
        deckZ: -0.48,
        tumblehome: 0.84,
        fenderFlare: 0.065,
      };
    case 'van':
      return {
        width: 2.26,
        length: 6.08,
        height: 2.46,
        wheelR: 0.44,
        wheelW: 0.30,
        wheelBaseFrac: 0.33,
        groundClear: 0.26,
        beltY: 1.32,
        frontBumperZ: 0.485,
        hoodStartZ: 0.44,
        cowlZ: 0.31,
        roofFrontZ: 0.16,
        roofRearZ: -0.46,
        deckZ: -0.49,
        tumblehome: 0.89,
        fenderFlare: 0.04,
      };
    case 'pickup':
      return {
        width: 2.32,
        length: 6.36,
        height: 2.12,
        wheelR: 0.50,
        wheelW: 0.35,
        wheelBaseFrac: 0.33,
        groundClear: 0.31,
        beltY: 1.34,
        frontBumperZ: 0.482,
        hoodStartZ: 0.44,
        cowlZ: 0.18,
        roofFrontZ: 0.04,
        roofRearZ: -0.06,
        deckZ: -0.10,
        tumblehome: 0.85,
        fenderFlare: 0.08,
      };
    case 'boxtruck':
      return {
        width: 2.58,
        length: 9.08,
        height: 2.70,
        wheelR: 0.52,
        wheelW: 0.36,
        wheelBaseFrac: 0.33,
        groundClear: 0.32,
        beltY: 1.48,
        frontBumperZ: 0.49,
        hoodStartZ: 0.46,
        cowlZ: 0.35,
        roofFrontZ: 0.27,
        roofRearZ: 0.14,
        deckZ: 0.11,
        tumblehome: 0.90,
        fenderFlare: 0.04,
      };
    case 'police':
      return {
        width: 2.12,
        length: 5.42,
        height: 1.60,
        wheelR: 0.41,
        wheelW: 0.30,
        wheelBaseFrac: 0.31,
        groundClear: 0.21,
        beltY: 1.01,
        frontBumperZ: 0.482,
        hoodStartZ: 0.43,
        cowlZ: 0.17,
        roofFrontZ: -0.01,
        roofRearZ: -0.24,
        deckZ: -0.38,
        tumblehome: 0.81,
        fenderFlare: 0.056,
      };
    case 'bus':
      return {
        width: 2.68,
        length: 12.25,
        height: 3.36,
        wheelR: 0.56,
        wheelW: 0.36,
        wheelBaseFrac: 0.32,
        groundClear: 0.31,
        beltY: 1.58,
        frontBumperZ: 0.49,
        hoodStartZ: 0.485,
        cowlZ: 0.47,
        roofFrontZ: 0.43,
        roofRearZ: -0.46,
        deckZ: -0.49,
        tumblehome: 0.93,
        fenderFlare: 0.024,
      };
    case 'sedan':
    default:
      return {
        width: 2.08,
        length: 5.28,
        height: 1.56,
        wheelR: 0.40,
        wheelW: 0.29,
        wheelBaseFrac: 0.31,
        groundClear: 0.20,
        beltY: 0.98,
        frontBumperZ: 0.482,
        hoodStartZ: 0.43,
        cowlZ: 0.17,
        roofFrontZ: -0.01,
        roofRearZ: -0.24,
        deckZ: -0.38,
        tumblehome: 0.80,
        fenderFlare: 0.056,
      };
  }
}

function smoothStep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0 || 1e-5), 0, 1);
  return t * t * (3 - 2 * t);
}

function sampleVehicleProfile(spec: VehicleMetricSpec, zn: number, kind: ParkedVehicleKind) {
  const halfW = spec.width * 0.5;
  const wheelZ = spec.wheelBaseFrac;
  const archHalfSpan = (spec.wheelR * 1.32) / spec.length;

  let archLift = 0;
  let archFlare = 0;
  for (const axleZ of [-wheelZ, wheelZ]) {
    const u = (zn - axleZ) / archHalfSpan;
    if (Math.abs(u) < 1) {
      const dome = Math.sqrt(Math.max(0, 1 - u * u));
      archLift = Math.max(archLift, dome * (spec.wheelR * 1.12 - spec.groundClear * 0.65));
    }
    const flareDome = Math.exp(-Math.pow((zn - axleZ) / (archHalfSpan * 1.35), 2));
    archFlare = Math.max(archFlare, flareDome * spec.fenderFlare);
  }

  let planTaper = 1.0;
  if (zn > 0.34) {
    const t = (zn - 0.34) / 0.16;
    planTaper = 1.0 - t * t * (kind === 'bus' ? 0.08 : 0.22);
  } else if (zn < -0.36) {
    const t = (-0.36 - zn) / 0.14;
    planTaper = 1.0 - t * t * (kind === 'bus' ? 0.06 : 0.16);
  }

  let yBot = spec.groundClear;
  if (zn > 0.38) {
    yBot += Math.pow((zn - 0.38) / 0.12, 1.8) * 0.11;
  } else if (zn < -0.38) {
    yBot += Math.pow((-0.38 - zn) / 0.12, 1.8) * 0.12;
  }

  const beltSweep = (0.5 - zn) * (kind === 'bus' ? 0.02 : 0.09);
  let yBelt = spec.beltY + beltSweep;
  if (zn > spec.hoodStartZ) {
    const nt = (zn - spec.hoodStartZ) / (0.5 - spec.hoodStartZ);
    yBelt = THREE.MathUtils.lerp(yBelt, spec.groundClear + 0.42, nt * nt * (kind === 'bus' ? 0.2 : 0.82));
  } else if (zn < -0.43) {
    const rt = (-0.43 - zn) / 0.07;
    yBelt = THREE.MathUtils.lerp(
      yBelt,
      spec.groundClear + 0.48,
      rt * rt * (kind === 'bus' || kind === 'van' ? 0.15 : 0.65),
    );
  }

  let yTop: number;
  if (kind === 'bus') {
    if (zn > 0.45) {
      const t = (zn - 0.45) / 0.05;
      yTop = THREE.MathUtils.lerp(spec.height * 0.96, spec.beltY * 0.85, t * t);
    } else if (zn < -0.46) {
      const t = (-0.46 - zn) / 0.04;
      yTop = THREE.MathUtils.lerp(spec.height * 0.97, spec.beltY * 0.95, t * t);
    } else {
      const crown = Math.cos((zn / 0.46) * Math.PI * 0.42) * 0.06;
      yTop = spec.height - 0.05 + crown;
    }
  } else if (zn >= spec.hoodStartZ) {
    const t = (zn - spec.hoodStartZ) / (0.5 - spec.hoodStartZ);
    const hoodFrontY = spec.beltY - (kind === 'suv' || kind === 'van' ? 0.04 : 0.11);
    yTop = THREE.MathUtils.lerp(hoodFrontY, spec.groundClear + 0.36, Math.pow(t, 1.65));
  } else if (zn >= spec.cowlZ) {
    const t = (zn - spec.cowlZ) / Math.max(0.01, spec.hoodStartZ - spec.cowlZ);
    const hoodFrontY = spec.beltY - (kind === 'suv' || kind === 'van' ? 0.04 : 0.11);
    const cowlY = spec.beltY + 0.02;
    yTop = THREE.MathUtils.lerp(cowlY, hoodFrontY, Math.pow(t, 0.88)) + Math.sin(t * Math.PI) * 0.025;
  } else if (zn >= spec.roofFrontZ) {
    const t = smoothStep(spec.cowlZ, spec.roofFrontZ, zn);
    yTop = THREE.MathUtils.lerp(spec.beltY + 0.02, spec.height - 0.02, t);
  } else if (zn >= spec.roofRearZ) {
    const mid = (spec.roofFrontZ + spec.roofRearZ) * 0.5;
    const span = Math.max(0.05, (spec.roofFrontZ - spec.roofRearZ) * 0.5);
    const u = (zn - mid) / span;
    yTop = spec.height - u * u * 0.025;
  } else if (zn >= spec.deckZ) {
    const t = smoothStep(spec.roofRearZ, spec.deckZ, zn);
    const deckEndH = kind === 'suv' || kind === 'van' ? spec.beltY + 0.08 : spec.beltY + 0.06;
    yTop = THREE.MathUtils.lerp(spec.height - 0.025, deckEndH, t);
  } else {
    const t = (spec.deckZ - zn) / Math.max(0.02, 0.5 + spec.deckZ);
    const deckStartH = kind === 'suv' || kind === 'van' ? spec.beltY + 0.08 : spec.beltY + 0.06;
    const lipBoost =
      kind === 'muscle' || kind === 'sedan' ? Math.exp(-Math.pow((t - 0.62) * 5.5, 2)) * 0.035 : 0;
    if (t < 0.72) {
      yTop = THREE.MathUtils.lerp(deckStartH, deckStartH - 0.03, t / 0.72) + lipBoost;
    } else {
      const bt = (t - 0.72) / 0.28;
      yTop = THREE.MathUtils.lerp(deckStartH - 0.03, spec.groundClear + 0.44, bt * bt);
    }
  }

  yTop = Math.max(yTop, yBelt + 0.015);
  return { halfW: halfW * planTaper, archLift, archFlare, yBot, yBelt, yTop };
}

export function buildSculptedVehicleGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
  const spec = getVehicleMetricSpec(kind);
  const zFracs = [
    -0.50, -0.485, -0.46, -0.42, -0.38, -0.345, -0.31, -0.282, -0.255, -0.23,
    -0.18, -0.11, -0.04, 0.02, 0.08, 0.14, 0.18, 0.22,
    0.255, 0.282, 0.31, 0.345, 0.38, 0.42, 0.455, 0.48, 0.494, 0.50,
  ];
  const RING = 18;
  const stationRings: Array<Array<[number, number, number]>> = [];

  for (const zn of zFracs) {
    const z = zn * spec.length;
    const p = sampleVehicleProfile(spec, zn, kind);
    const wBase = p.halfW;
    const archCut = THREE.MathUtils.clamp((p.archLift - 0.015) / 0.16, 0, 1);
    const doorScallop = zn > -0.20 && zn < 0.18 && kind !== 'bus' ? 0.016 : 0;
    const wSill = wBase * (0.90 - 0.17 * archCut);
    const wMidDoor = wBase * (0.972 - doorScallop + p.archFlare * 0.78);
    const wShoulder = wBase * (1.006 + p.archFlare * 1.24);
    const wBelt = wBase * 0.946;
    const cabinRise = Math.max(0, p.yTop - p.yBelt);
    const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
    const wUpper = THREE.MathUtils.lerp(wBelt * 0.91, wBase * spec.tumblehome, cabinBlend);
    const wRoofEdge = wUpper * 0.92;
    const wRoofMid = wRoofEdge * 0.52;

    // Sculpted center hood power-dome bulge on muscle cars, pickups, interceptors & SUVs
    const inHoodSpan = zn > spec.cowlZ + 0.02 && zn < spec.hoodStartZ + 0.02;
    const hoodDome =
      inHoodSpan && (kind === 'muscle' || kind === 'pickup' || kind === 'suv' || kind === 'police')
        ? Math.sin(((zn - spec.cowlZ) / Math.max(0.05, spec.hoodStartZ - spec.cowlZ)) * Math.PI) *
          (kind === 'muscle' ? 0.048 : 0.032)
        : 0;

    const ySill = Math.max(p.yBot + 0.03, p.yBot + p.archLift);
    const yMidDoor = THREE.MathUtils.lerp(ySill, p.yBelt, 0.46);
    const yShoulder = p.yBelt - 0.048;
    const yUpper = THREE.MathUtils.lerp(p.yBelt, p.yTop, 0.68);
    const yRoofEdge = p.yTop - 0.028 * cabinBlend - 0.01;
    const yCrown = p.yTop + 0.02 + hoodDome;

    stationRings.push([
      [0, p.yBot, z],
      [wSill * 0.72, p.yBot, z],
      [wSill, ySill, z],
      [wMidDoor, yMidDoor, z],
      [wShoulder, yShoulder, z],
      [wBelt, p.yBelt, z],
      [wUpper, yUpper, z],
      [wRoofEdge, yRoofEdge, z],
      [wRoofMid, yCrown - 0.005 - hoodDome * 0.35, z],
      [0, yCrown, z],
      [-wRoofMid, yCrown - 0.005 - hoodDome * 0.35, z],
      [-wRoofEdge, yRoofEdge, z],
      [-wUpper, yUpper, z],
      [-wBelt, p.yBelt, z],
      [-wShoulder, yShoulder, z],
      [-wMidDoor, yMidDoor, z],
      [-wSill, ySill, z],
      [-wSill * 0.72, p.yBot, z],
    ]);
  }

  const numZ = zFracs.length;
  const cols = RING + 1; // Extra seam column u = 1.0 avoids UV wrap distortion across underside
  const vertCount = numZ * cols + 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  let vPtr = 0;
  let uPtr = 0;
  let cPtr = 0;

  for (let i = 0; i < numZ; i++) {
    const zn = zFracs[i];
    const vCoord = zn + 0.5;
    const p = sampleVehicleProfile(spec, zn, kind);
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const k = cIdx % RING;
      const [vx, vy, vz] = stationRings[i][k];
      positions[vPtr++] = vx;
      positions[vPtr++] = vy;
      positions[vPtr++] = vz;

      uvs[uPtr++] = cIdx / RING;
      uvs[uPtr++] = vCoord;

      // Subtle automotive cavity AO on underbody sill & wheel-arch underside, neutral 1.0 across outer body
      let shade = 1.0;
      if (k === 0 || k === 1 || k === 17) shade = 0.56;
      else if (k === 2 || k === 16) shade = p.archLift > 0.025 ? 0.78 : 0.88;
      else if (k === 3 || k === 15) shade = 0.97;
      colors[cPtr++] = shade;
      colors[cPtr++] = shade;
      colors[cPtr++] = shade;
    }
  }

  const rearCenterIdx = numZ * cols;
  positions[vPtr++] = 0;
  positions[vPtr++] = (stationRings[0][0][1] + stationRings[0][9][1]) * 0.5;
  positions[vPtr++] = stationRings[0][0][2] - 0.02;
  uvs[uPtr++] = 0.5;
  uvs[uPtr++] = 0.0;
  colors[cPtr++] = 0.72;
  colors[cPtr++] = 0.72;
  colors[cPtr++] = 0.72;

  const frontCenterIdx = numZ * cols + 1;
  positions[vPtr++] = 0;
  positions[vPtr++] = (stationRings[numZ - 1][0][1] + stationRings[numZ - 1][9][1]) * 0.5;
  positions[vPtr++] = stationRings[numZ - 1][0][2] + 0.02;
  uvs[uPtr++] = 0.5;
  uvs[uPtr++] = 1.0;
  colors[cPtr++] = 0.76;
  colors[cPtr++] = 0.76;
  colors[cPtr++] = 0.76;

  const indices: number[] = [];
  for (let i = 0; i < numZ - 1; i++) {
    const rowA = i * cols;
    const rowB = (i + 1) * cols;
    for (let k = 0; k < RING; k++) {
      const kNext = k + 1;
      const a = rowA + k;
      const b = rowB + k;
      const c = rowB + kNext;
      const d = rowA + kNext;
      indices.push(a, d, b, b, d, c);
    }
  }
  for (let k = 0; k < RING; k++) {
    const kNext = k + 1;
    indices.push(rearCenterIdx, kNext, k);
    const fBase = (numZ - 1) * cols;
    indices.push(frontCenterIdx, fBase + k, fBase + kNext);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildSculptedCabinGlassGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
  const spec = getVehicleMetricSpec(kind);
  const zStart = kind === 'bus' ? -0.45 : spec.deckZ + 0.012;
  const zEnd = kind === 'bus' ? 0.475 : spec.cowlZ - 0.008;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushGlassVertex = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    tintR = 0.92,
    tintG = 0.96,
    tintB = 1.0,
  ) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(tintR, tintG, tintB);
  };

  // Side greenhouses (UV u in [0..0.58] maps to A/B/C mullions; front windshield in [0.60..0.82]; rear [0.84..1.0])
  const sideSteps = 12;
  for (const side of [-1, 1]) {
    const baseV = positions.length / 3;
    const sideZ0 = kind === 'bus' ? -0.43 : spec.deckZ + 0.045;
    const sideZ1 = kind === 'bus' ? 0.42 : spec.cowlZ - 0.045;
    for (let i = 0; i <= sideSteps; i++) {
      const t = i / sideSteps;
      const zn = THREE.MathUtils.lerp(sideZ0, sideZ1, t);
      const z = zn * spec.length;
      const p = sampleVehicleProfile(spec, zn, kind);
      const cabinRise = Math.max(0.02, p.yTop - p.yBelt);
      const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
      const wBelt = p.halfW * 0.94 + 0.009;
      const wUpper = THREE.MathUtils.lerp(wBelt * 0.92, p.halfW * spec.tumblehome, cabinBlend) + 0.009;

      const yBotG = p.yBelt + 0.026;
      const yTopG = Math.max(yBotG + 0.04, THREE.MathUtils.lerp(p.yBelt, p.yTop, 0.85) - 0.022);
      const uVal = t * (kind === 'bus' ? 0.56 : 0.52);
      pushGlassVertex(side * THREE.MathUtils.lerp(wBelt, wUpper, 0.08), yBotG, z, uVal, 0.05, 0.72, 0.76, 0.80);
      pushGlassVertex(side * THREE.MathUtils.lerp(wBelt, wUpper, 0.88), yTopG, z, uVal, 0.95, 0.86, 0.92, 0.98);
    }
    for (let i = 0; i < sideSteps; i++) {
      const a = baseV + i * 2;
      const b = baseV + (i + 1) * 2;
      const c = b + 1;
      const d = a + 1;
      if (side > 0) indices.push(a, d, b, b, d, c);
      else indices.push(a, b, d, b, c, d);
    }
  }

  const wsCols = 8;
  const wsRows = 4;
  const wsBase = positions.length / 3;
  const wsZ0 = kind === 'bus' ? 0.435 : spec.roofFrontZ + 0.015;
  for (let r = 0; r <= wsRows; r++) {
    const vr = r / wsRows;
    const zn = THREE.MathUtils.lerp(wsZ0, zEnd, vr);
    const z = zn * spec.length + 0.013;
    const p = sampleVehicleProfile(spec, zn, kind);
    const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
    const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
    const wSpan = THREE.MathUtils.lerp(p.halfW * 0.82, p.halfW * spec.tumblehome * 0.82, cabinBlend);
    const yRow = p.yTop + 0.013;
    for (let c = 0; c <= wsCols; c++) {
      const uNorm = c / wsCols;
      const u = uNorm * 2 - 1;
      pushGlassVertex(
        u * wSpan,
        yRow - u * u * 0.018,
        z + (1 - u * u) * 0.035,
        0.58 + uNorm * 0.20,
        1 - vr,
        0.90,
        0.96,
        1.0,
      );
    }
  }
  for (let r = 0; r < wsRows; r++) {
    for (let c = 0; c < wsCols; c++) {
      const a = wsBase + r * (wsCols + 1) + c;
      const b = a + 1;
      const d = a + (wsCols + 1);
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  if (kind !== 'van' && kind !== 'boxtruck') {
    const rwBase = positions.length / 3;
    const rwZ1 = kind === 'bus' ? -0.43 : spec.roofRearZ - 0.015;
    for (let r = 0; r <= wsRows; r++) {
      const vr = r / wsRows;
      const zn = THREE.MathUtils.lerp(zStart, rwZ1, vr);
      const z = zn * spec.length - 0.013;
      const p = sampleVehicleProfile(spec, zn, kind);
      const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
      const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
      const wSpan = THREE.MathUtils.lerp(p.halfW * 0.78, p.halfW * spec.tumblehome * 0.80, cabinBlend);
      const yRow = p.yTop + 0.013;
      for (let c = 0; c <= wsCols; c++) {
        const uNorm = c / wsCols;
        const u = uNorm * 2 - 1;
        pushGlassVertex(
          u * wSpan,
          yRow - u * u * 0.016,
          z - (1 - u * u) * 0.03,
          0.80 + uNorm * 0.20,
          vr,
          0.82,
          0.88,
          0.95,
        );
      }
    }
    for (let r = 0; r < wsRows; r++) {
      for (let c = 0; c < wsCols; c++) {
        const a = rwBase + r * (wsCols + 1) + c;
        const b = a + 1;
        const d = a + (wsCols + 1);
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildSculptedWheelGeometry(caliperStyle: 'performance' | 'standard' = 'performance'): THREE.BufferGeometry {
  const segs = 24;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushVert = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(x, y, z);
    colors.push(r, g, b);
    return positions.length / 3 - 1;
  };

  // Multi-profile radial tire sidewall, circumferential rain-groove tread channels, bead rim flange & barrel
  const profile: Array<[number, number, [number, number, number]]> = [
    [-0.24, 0.59, [0.30, 0.32, 0.36]],
    [-0.36, 0.64, [0.88, 0.91, 0.96]],
    [-0.45, 0.68, [0.33, 0.35, 0.39]],
    [-0.44, 0.72, [0.25, 0.27, 0.30]],
    [-0.50, 0.87, [0.21, 0.22, 0.25]],
    [-0.41, 0.995, [0.18, 0.19, 0.21]],
    [-0.24, 0.992, [0.20, 0.21, 0.23]],
    [-0.21, 0.955, [0.10, 0.11, 0.125]],
    [-0.17, 0.998, [0.20, 0.21, 0.23]],
    [0.0, 1.00, [0.19, 0.20, 0.22]],
    [0.17, 0.998, [0.20, 0.21, 0.23]],
    [0.21, 0.955, [0.10, 0.11, 0.125]],
    [0.24, 0.992, [0.20, 0.21, 0.23]],
    [0.41, 0.995, [0.18, 0.19, 0.21]],
    [0.50, 0.87, [0.21, 0.22, 0.25]],
    [0.44, 0.72, [0.25, 0.27, 0.30]],
    [0.45, 0.68, [0.33, 0.35, 0.39]],
    [0.36, 0.64, [0.88, 0.91, 0.96]],
    [0.24, 0.59, [0.30, 0.32, 0.36]],
  ];

  const pCount = profile.length;
  for (let p = 0; p < pCount; p++) {
    const [px, rad, [cr, cg, cb]] = profile[p];
    const isTreadBand = rad >= 0.96;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      // Vertex colours are linear. Tyre rubber reflects much less than alloy.
      const treadMod = rad >= 0.72 ? (isTreadBand && s % 2 === 0 ? 0.085 : 0.064) : 0.68;
      pushVert(px, Math.cos(ang) * rad, Math.sin(ang) * rad, cr * treadMod, cg * treadMod, cb * treadMod);
    }
  }

  for (let p = 0; p < pCount - 1; p++) {
    const rowA = p * segs;
    const rowB = (p + 1) * segs;
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      const a = rowA + s;
      const b = rowB + s;
      const c = rowB + sNext;
      const d = rowA + sNext;
      indices.push(a, d, b, b, d, c);
    }
  }

  const calR = caliperStyle === 'performance' ? 0.88 : 0.44;
  const calG = caliperStyle === 'performance' ? 0.14 : 0.46;
  const calB = caliperStyle === 'performance' ? 0.18 : 0.52;

  for (const side of [-1, 1]) {
    // Brushed metallic cross-drilled ventilated brake rotor disc recessed behind alloy spokes
    const discX = side * 0.22;
    const centerIdx = pushVert(discX, 0, 0, 0.38, 0.41, 0.46);
    const ringStart = positions.length / 3;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const slotTint = s % 3 === 0 ? 0.075 : 0.14;
      pushVert(discX, Math.cos(ang) * 0.54, Math.sin(ang) * 0.54, slotTint, slotTint + 0.02, slotTint + 0.05);
    }
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      if (side > 0) indices.push(centerIdx, ringStart + s, ringStart + sNext);
      else indices.push(centerIdx, ringStart + sNext, ringStart + s);
    }

    // Painted Brembo-style brake caliper arc tucked on forward upper rotor quadrant
    for (const calSeg of [0, 1, 2]) {
      const a0 = 0.25 + calSeg * 0.24;
      const a1 = a0 + 0.22;
      const calXOuter = side * 0.29;
      const c0 = pushVert(calXOuter, Math.cos(a0) * 0.34, Math.sin(a0) * 0.34, calR, calG, calB);
      const c1 = pushVert(calXOuter, Math.cos(a1) * 0.34, Math.sin(a1) * 0.34, calR, calG, calB);
      const c2 = pushVert(calXOuter, Math.cos(a1) * 0.56, Math.sin(a1) * 0.56, calR * 0.9, calG * 0.9, calB * 0.9);
      const c3 = pushVert(calXOuter, Math.cos(a0) * 0.56, Math.sin(a0) * 0.56, calR * 0.9, calG * 0.9, calB * 0.9);
      if (side > 0) indices.push(c0, c2, c1, c0, c3, c2);
      else indices.push(c0, c1, c2, c0, c2, c3);
    }

    // Center brushed alloy hub cap + 5 recessed lug-bolt accents
    const capX = side * 0.44;
    const capCenter = pushVert(capX, 0, 0, 0.14, 0.16, 0.20);
    const capRing = positions.length / 3;
    for (let s = 0; s < 10; s++) {
      const ang = (s / 10) * Math.PI * 2;
      const col = s % 2 === 0 ? 0.85 : 0.52;
      pushVert(capX, Math.cos(ang) * 0.16, Math.sin(ang) * 0.16, col, col, col + 0.04);
    }
    for (let s = 0; s < 10; s++) {
      const sNext = (s + 1) % 10;
      if (side > 0) indices.push(capCenter, capRing + s, capRing + sNext);
      else indices.push(capCenter, capRing + sNext, capRing + s);
    }

    // Machined split 5-twin-spoke (10 crisp chamfered Y-spokes!)
    const hubX = side * 0.43;
    const rimX = side * 0.37;
    for (let sp = 0; sp < 5; sp++) {
      const baseAng = (sp / 5) * Math.PI * 2;
      for (const fork of [-0.14, 0.14]) {
        const angHub = baseAng;
        const angRim = baseAng + fork;
        const ch = Math.cos(angHub);
        const sh = Math.sin(angHub);
        const cr = Math.cos(angRim);
        const sr = Math.sin(angRim);
        const wH = 0.044;
        const wR = 0.032;
        const i0 = pushVert(hubX, ch * 0.15 - sh * wH, sh * 0.15 + ch * wH, 0.92, 0.95, 0.99);
        const i1 = pushVert(hubX, ch * 0.15 + sh * wH, sh * 0.15 - ch * wH, 0.80, 0.83, 0.88);
        const i2 = pushVert(rimX, cr * 0.63 + sr * wR, sr * 0.63 - cr * wR, 0.78, 0.81, 0.86);
        const i3 = pushVert(rimX, cr * 0.63 - sr * wR, sr * 0.63 + cr * wR, 0.90, 0.93, 0.97);
        if (side > 0) indices.push(i0, i1, i2, i0, i2, i3);
        else indices.push(i0, i2, i1, i0, i3, i2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds two individual 24-segment sculpted wheels separated by track width (zero solid pole axle)
 * so highway & ambient instanced fleets display crisp left & right wheels with 1 draw call per axle.
 */
export function buildPairedAxleWheelGeometry(halfTrackX = 0.88, wheelW = 0.27, wheelR = 0.36): THREE.BufferGeometry {
  const single = buildSculptedWheelGeometry('standard');
  const pAttr = single.attributes.position as THREE.BufferAttribute;
  const cAttr = single.attributes.color as THREE.BufferAttribute;
  const idx = single.getIndex()!;
  const vPer = pAttr.count;
  const iPer = idx.count;

  const pos = new Float32Array(vPer * 2 * 3);
  const col = new Float32Array(vPer * 2 * 3);
  const indices = new Uint16Array(iPer * 2);

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const ox = sideIdx === 0 ? -halfTrackX : halfTrackX;
    const vBase = sideIdx * vPer;
    for (let v = 0; v < vPer; v++) {
      const dst = (vBase + v) * 3;
      pos[dst] = pAttr.getX(v) * wheelW + ox;
      pos[dst + 1] = pAttr.getY(v) * wheelR;
      pos[dst + 2] = pAttr.getZ(v) * wheelR;
      col[dst] = cAttr.getX(v);
      col[dst + 1] = cAttr.getY(v);
      col[dst + 2] = cAttr.getZ(v);
    }
    const iBase = sideIdx * iPer;
    for (let k = 0; k < iPer; k++) {
      indices[iBase + k] = idx.getX(k) + vBase;
    }
  }
  single.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeVertexNormals();
  return merged;
}

interface VehicleDetailMaps {
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
}

let cachedBodyDetailMaps: VehicleDetailMaps | null = null;
let cachedGlassDetailTex: THREE.CanvasTexture | null = null;
let cachedPoliceLiveryTex: THREE.CanvasTexture | null = null;
let cachedCargoBoxTex: THREE.CanvasTexture | null = null;
let cachedBusHeaderTex: THREE.CanvasTexture | null = null;
let cachedLicensePlateTex: THREE.CanvasTexture | null = null;

function createCanvasTextureSafe(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  srgb = false,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext?.('2d');
  if (!ctx) return null;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function getVehicleBodyDetailMaps(): VehicleDetailMaps {
  if (cachedBodyDetailMaps) return cachedBodyDetailMaps;

  const normalMap = createCanvasTextureSafe(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = 'rgb(128,128,255)';
    ctx.fillRect(0, 0, w, h);

    // Helper draws recessed crisp panel shutline groove (shadow wall + highlight wall)
    const drawSeamV = (xPx: number, y0Px: number, y1Px: number, lw = 2.5) => {
      ctx.strokeStyle = 'rgb(74,128,240)';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(xPx - lw * 0.5, y0Px);
      ctx.lineTo(xPx - lw * 0.5, y1Px);
      ctx.stroke();
      ctx.strokeStyle = 'rgb(182,128,240)';
      ctx.beginPath();
      ctx.moveTo(xPx + lw * 0.5, y0Px);
      ctx.lineTo(xPx + lw * 0.5, y1Px);
      ctx.stroke();
    };
    const drawSeamH = (yPx: number, x0Px: number, x1Px: number, lw = 2.5) => {
      ctx.strokeStyle = 'rgb(128,74,240)';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x0Px, yPx - lw * 0.5);
      ctx.lineTo(x1Px, yPx - lw * 0.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgb(128,182,240)';
      ctx.beginPath();
      ctx.moveTo(x0Px, yPx + lw * 0.5);
      ctx.lineTo(x1Px, yPx + lw * 0.5);
      ctx.stroke();
    };

    // UV layout: u = 0..0.5 is +X side bottom->roof, u = 0.5..1.0 is roof->bottom on -X side;
    // v = 0 (canvas y = 1024) rear -> v = 1 (canvas y = 0) front.
    for (const [uMin, uMax] of [
      [0.10, 0.34],
      [0.66, 0.90],
    ]) {
      const x0 = uMin * w;
      const x1 = uMax * w;
      // Front door shutline (cowl ~ y=330 -> rocker y=520), B-pillar mid door seam (y=520), Rear door seam (y=720)
      drawSeamH(335, x0, x1, 2.2);
      drawSeamH(525, x0, x1, 2.2);
      drawSeamH(715, x0, x1, 2.2);
      // Lower side rocker crease line & crisp upper beltline body crease along doors
      drawSeamV(x0 + 28, 280, 740, 2.4);
      drawSeamV(x1 - 24, 240, 760, 2.4);
      // Flush door handle pocket recesses & front fender aerodynamic extraction gills
      const hx = (x0 + x1) * 0.54;
      ctx.fillStyle = 'rgb(110,128,220)';
      ctx.fillRect(hx - 6, 480, 12, 26);
      ctx.fillRect(hx - 6, 668, 12, 26);
      drawSeamV(x0 + 44, 240, 295, 1.8);
      drawSeamV(x0 + 54, 244, 291, 1.6);
    }

    // Circular fuel filler flap on rear driver quarter panel
    ctx.strokeStyle = 'rgb(74,128,240)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0.76 * w, 775, 16, 0, Math.PI * 2);
    ctx.stroke();

    // Hood shutlines, power-dome crease ribs, front brake air intakes, trunk seam & rear diffuser strakes
    drawSeamV(0.32 * w, 65, 315, 2.4);
    drawSeamV(0.68 * w, 65, 315, 2.4);
    drawSeamH(92, 0.30 * w, 0.70 * w, 2.6);
    drawSeamV(0.43 * w, 96, 300, 1.8);
    drawSeamV(0.57 * w, 96, 300, 1.8);
    drawSeamH(38, 0.26 * w, 0.38 * w, 2.2);
    drawSeamH(38, 0.62 * w, 0.74 * w, 2.2);
    drawSeamH(915, 0.28 * w, 0.72 * w, 2.6);
    drawSeamV(0.33 * w, 760, 915, 2.2);
    drawSeamV(0.67 * w, 760, 915, 2.2);
    for (const df of [0.39, 0.45, 0.55, 0.61]) {
      drawSeamV(df * w, 955, 1005, 1.8);
    }
  });

  const roughnessMap = createCanvasTextureSafe(1024, 1024, (ctx, w, h) => {
    // Low base roughness (#242424 ~ 0.14) for glossy automotive clearcoat metallic paint,
    // higher matte roughness inside shutlines, under sills & grilles (#999 ~ 0.60)
    ctx.fillStyle = '#242424';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#909090';
    ctx.lineWidth = 4;
    for (const [uMin, uMax] of [
      [0.10, 0.34],
      [0.66, 0.90],
    ]) {
      const x0 = uMin * w;
      const x1 = uMax * w;
      for (const y of [335, 525, 715]) {
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.stroke();
      }
    }
    ctx.strokeRect(0.32 * w, 92, 0.36 * w, 223);
    ctx.strokeRect(0.33 * w, 760, 0.34 * w, 155);
    // Matte lower rocker & bumper valences
    ctx.fillStyle = '#5c5c5c';
    ctx.fillRect(0, 0, 0.09 * w, h);
    ctx.fillRect(0.91 * w, 0, 0.09 * w, h);
  });

  cachedBodyDetailMaps = { normalMap, roughnessMap };
  return cachedBodyDetailMaps;
}

function getVehicleGlassDetailTexture(): THREE.CanvasTexture | null {
  if (cachedGlassDetailTex) return cachedGlassDetailTex;
  cachedGlassDetailTex = createCanvasTextureSafe(
    512,
    256,
    (ctx, w, h) => {
      // Deep solar-tinted blue-black automotive glass base
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#7093aa');
      g.addColorStop(0.32, '#455d74');
      g.addColorStop(0.56, '#273c53');
      g.addColorStop(0.61, '#1a2736');
      g.addColorStop(1, '#243643');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // 1) Side greenhouse UV span u in [0..0.56]: Black window gasket top/bottom + crisp A, B, C pillars
      const sideW = Math.round(0.56 * w);
      ctx.fillStyle = '#030406';
      ctx.fillRect(0, 0, sideW, 20);
      ctx.fillRect(0, h - 18, sideW, 18);
      for (const pxFrac of [0.02, 0.16, 0.30, 0.43, 0.54]) {
        const px = Math.round(pxFrac * w);
        ctx.fillRect(px - 6, 0, 12, h);
      }

      // 2) Front windshield UV span u in [0.58..0.78]: Black perimeter ceramic frit + wipers at cowl
      const wsX = Math.round(0.58 * w);
      const wsW = Math.round(0.20 * w);
      ctx.strokeStyle = '#030406';
      ctx.lineWidth = 14;
      ctx.strokeRect(wsX, 2, wsW, h - 4);
      // Cowl wiper blades along bottom edge
      ctx.fillStyle = '#050608';
      ctx.fillRect(wsX + 10, h - 16, wsW * 0.42, 4);
      ctx.fillRect(wsX + wsW * 0.52, h - 16, wsW * 0.40, 4);

      // 3) Rear glass UV span u in [0.80..1.00]: Black frit frame + fine warm heater defroster lines
      const rwX = Math.round(0.80 * w);
      const rwW = w - rwX;
      ctx.strokeStyle = '#030406';
      ctx.lineWidth = 14;
      ctx.strokeRect(rwX, 2, rwW, h - 4);
      ctx.strokeStyle = 'rgba(130, 92, 62, 0.35)';
      ctx.lineWidth = 1.5;
      for (let dy = 38; dy < h - 32; dy += 22) {
        ctx.beginPath();
        ctx.moveTo(rwX + 12, dy);
        ctx.lineTo(w - 10, dy);
        ctx.stroke();
      }
    },
    true,
  );
  return cachedGlassDetailTex;
}

function getPoliceLiveryTexture(): THREE.CanvasTexture | null {
  if (cachedPoliceLiveryTex) return cachedPoliceLiveryTex;
  cachedPoliceLiveryTex = createCanvasTextureSafe(
    512,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#ebedf2';
      ctx.fillRect(0, 0, w, h);
      // Thin dark navy & gold tactical interceptor door accent stripe
      ctx.fillStyle = '#0f2342';
      ctx.fillRect(0, h - 22, w, 14);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(0, h - 26, w, 4);
      // Gold badge shield silhouette + LCPD text cleanly mirrored symmetrically along door wraps
      ctx.fillStyle = '#0f2342';
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LEONIDA POLICE', w * 0.5, h * 0.44);
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.arc(82, h * 0.45, 22, 0, Math.PI * 2);
      ctx.arc(w - 82, h * 0.45, 22, 0, Math.PI * 2);
      ctx.fill();
    },
    true,
  );
  return cachedPoliceLiveryTex;
}

function getCargoBoxTexture(): THREE.CanvasTexture | null {
  if (cachedCargoBoxTex) return cachedCargoBoxTex;
  cachedCargoBoxTex = createCanvasTextureSafe(
    512,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(0, 0, w, h);
      // Vertical brushed aluminum panel seams + rivets every 32px
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
        ctx.fillRect(x, 0, 2, h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(x + 2, 0, 1.5, h);
      }
      // Top & bottom stainless frame extrusion rails + red/white DOT conspicuity tape strip
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 24, w, 24);
      for (let x = 0; x < w; x += 48) {
        ctx.fillStyle = (x / 48) % 2 === 0 ? '#dc2626' : '#f8fafc';
        ctx.fillRect(x, h - 22, 48, 8);
      }
      ctx.fillStyle = '#1e3a5f';
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LEONIDA FREIGHT', w * 0.5, h * 0.5);
    },
    true,
  );
  return cachedCargoBoxTex;
}

function getBusHeaderTexture(): THREE.CanvasTexture | null {
  if (cachedBusHeaderTex) return cachedBusHeaderTex;
  cachedBusHeaderTex = createCanvasTextureSafe(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#070a0f';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('101 DOWNTOWN EXP', w * 0.5, h * 0.52);
    },
    true,
  );
  return cachedBusHeaderTex;
}

function getLicensePlateTexture(): THREE.CanvasTexture | null {
  if (cachedLicensePlateTex) return cachedLicensePlateTex;
  cachedLicensePlateTex = createCanvasTextureSafe(
    128,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#f4f7f9';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(w * 0.38, h * 0.36, w * 0.24, h * 0.28);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VCE 604', w * 0.5, h * 0.62);
    },
    true,
  );
  return cachedLicensePlateTex;
}

const cachedBodyGeos = new Map<ParkedVehicleKind, THREE.BufferGeometry>();
const cachedGlassGeos = new Map<ParkedVehicleKind, THREE.BufferGeometry>();
let cachedWheelGeo: THREE.BufferGeometry | null = null;
let cachedWheelMat: THREE.MeshStandardMaterial | null = null;
let cachedGlassMat: THREE.MeshPhysicalMaterial | null = null;
let cachedTrimMat: THREE.MeshStandardMaterial | null = null;
let cachedChromeMat: THREE.MeshStandardMaterial | null = null;
let cachedPoliceWhiteMat: THREE.MeshStandardMaterial | null = null;
let cachedCargoBoxMat: THREE.MeshStandardMaterial | null = null;
let cachedPlateMat: THREE.MeshStandardMaterial | null = null;
let cachedHeadlightMat: THREE.MeshBasicMaterial | null = null;
let cachedDrlMat: THREE.MeshBasicMaterial | null = null;
let cachedReverseMat: THREE.MeshBasicMaterial | null = null;
let cachedBusAmberMat: THREE.MeshBasicMaterial | null = null;
let cachedHeadlightBeamGeo: THREE.PlaneGeometry | null = null;
let cachedHeadlightBeamMat: THREE.MeshBasicMaterial | null = null;
let cachedTrafficAOMat: THREE.MeshBasicMaterial | null = null;
const cachedTrafficAOGeoMap = new Map<ParkedVehicleKind, THREE.PlaneGeometry>();
let cachedTurnAmberMat: THREE.MeshBasicMaterial | null = null;
let cachedUnitBox: THREE.BoxGeometry | null = null;

export interface SharedAutomotiveMaterials {
  paintMat: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  wheelMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  policeDoorMat: THREE.MeshStandardMaterial;
  cargoBoxMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
}

let cachedSharedFleetPaintMat: THREE.MeshPhysicalMaterial | null = null;

export function getSharedVehicleGeometries(kind: ParkedVehicleKind): {
  bodyGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  wheelGeo: THREE.BufferGeometry;
} {
  let bodyGeo = cachedBodyGeos.get(kind);
  if (!bodyGeo) {
    bodyGeo = buildSculptedVehicleGeometry(kind);
    cachedBodyGeos.set(kind, bodyGeo);
  }
  let glassGeo = cachedGlassGeos.get(kind);
  if (!glassGeo) {
    glassGeo = buildSculptedCabinGlassGeometry(kind);
    cachedGlassGeos.set(kind, glassGeo);
  }
  if (!cachedWheelGeo) {
    cachedWheelGeo = buildSculptedWheelGeometry('performance');
  }
  return { bodyGeo, glassGeo, wheelGeo: cachedWheelGeo };
}

export function ensureSharedDrivingMaterials(): void {
  const bodyMaps = getVehicleBodyDetailMaps();
  const glassTex = getVehicleGlassDetailTexture();
  if (!cachedUnitBox) cachedUnitBox = new THREE.BoxGeometry(1, 1, 1);
  if (!cachedWheelMat) {
    cachedWheelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.50,
      metalness: 0.16,
    });
  }
  if (!cachedGlassMat) {
    cachedGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: glassTex,
      vertexColors: true,
      metalness: 0.26,
      roughness: 0.135,
      ior: 1.52,
      reflectivity: 0.95,
      clearcoat: isMobileTouchGpu() ? 0 : 1.0,
      clearcoatRoughness: 0.015,
      envMapIntensity: 1.62,
    });
  }
  if (!cachedTrimMat) cachedTrimMat = new THREE.MeshStandardMaterial({ color: 0x0e1014, roughness: 0.52, metalness: 0.32 });
  if (!cachedChromeMat) {
    cachedChromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.08,
      metalness: 0.96,
      envMapIntensity: 1.68,
    });
  }
  if (!cachedPoliceWhiteMat) {
    cachedPoliceWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f6f9,
      map: getPoliceLiveryTexture(),
      roughness: 0.22,
      metalness: 0.22,
      clearcoat: isMobileTouchGpu() ? 0 : 0.92,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.42,
    });
  }
  if (!cachedCargoBoxMat) {
    cachedCargoBoxMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getCargoBoxTexture(),
      roughness: 0.42,
      metalness: 0.38,
    });
  }
  if (!cachedPlateMat) {
    cachedPlateMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      map: getLicensePlateTexture(),
      roughness: 0.34,
      metalness: 0.22,
    });
  }
  if (!cachedHeadlightMat) cachedHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xeef6ff });
  if (!cachedDrlMat) cachedDrlMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff });
  if (!cachedReverseMat) cachedReverseMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  if (!cachedBusAmberMat) {
    const busTex = getBusHeaderTexture();
    cachedBusAmberMat = new THREE.MeshBasicMaterial({
      color: busTex ? 0xffffff : 0xf5a623,
      map: busTex,
    });
  }
  if (!cachedTurnAmberMat) cachedTurnAmberMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
  if (!cachedSharedFleetPaintMat) {
    const mobileGpu = isMobileTouchGpu();
    cachedSharedFleetPaintMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      normalMap: bodyMaps.normalMap,
      normalScale: new THREE.Vector2(1.18, 1.18),
      roughnessMap: bodyMaps.roughnessMap,
      metalness: 0.42,
      roughness: mobileGpu ? 0.14 : 0.18,
      clearcoat: mobileGpu ? 0 : 1.0,
      clearcoatRoughness: 0.025,
      iridescence: mobileGpu ? 0 : 0.14,
      iridescenceIOR: 1.34,
      sheen: mobileGpu ? 0 : 0.20,
      sheenRoughness: 0.34,
      envMapIntensity: 1.52,
    });
    cachedSharedFleetPaintMat.customProgramCacheKey = () =>
      mobileGpu ? 'apex-fleet-metallic-mobile-v3' : 'apex-fleet-metallic-clearcoat-v2';
    cachedSharedFleetPaintMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCarPaintPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPaintPos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vCarPaintPos;
           float flakeHash(vec3 p) {
             p = fract(p * vec3(443.897, 441.423, 437.195));
             p += dot(p, p.yzx + 19.19);
             return fract((p.x + p.y) * p.z);
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Lower rocker-panel & wheel-arch road-bounce grounding + anti-aliased micro metallic flake
           float rockerAO = mix(0.76, 1.0, smoothstep(0.08, 0.46, vCarPaintPos.y));
           float flakeScale = length(fwidth(vCarPaintPos));
           float flakeFade = 1.0 - smoothstep(0.002, 0.010, flakeScale);
           float flake = (flakeHash(floor(vCarPaintPos * 520.0)) - 0.5) * 0.14 * flakeFade;
           diffuseColor.rgb *= rockerAO * (1.0 + flake);
          `,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           // Grazing pearlescent two-tone clearcoat sheen (polynomial multiply avoids mobile pow(0,y) NaNs)
           float carFresF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
           float carFres3 = carFresF * carFresF * carFresF;
           reflectedLight.indirectSpecular += (diffuseColor.rgb * 0.16 + vec3(0.04, 0.055, 0.075)) * carFres3;
          `,
        );
    };
  }
  if (!cachedHeadlightBeamGeo) {
    cachedHeadlightBeamGeo = new THREE.PlaneGeometry(3.2, 8.8);
    cachedHeadlightBeamGeo.rotateX(-Math.PI / 2);
  }
  if (!cachedHeadlightBeamMat) {
    let beamTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 128;
      const ctx = c.getContext?.('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(32, 118, 2, 32, 38, 66);
        g.addColorStop(0, 'rgba(255, 246, 214, 0.55)');
        g.addColorStop(0.45, 'rgba(255, 240, 200, 0.20)');
        g.addColorStop(1, 'rgba(255, 240, 200, 0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 128);
        beamTex = new THREE.CanvasTexture(c);
      }
    }
    cachedHeadlightBeamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xfff2cc,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }
}

export function getSharedAutomotiveMaterials(): SharedAutomotiveMaterials {
  ensureSharedDrivingMaterials();
  return {
    paintMat: cachedSharedFleetPaintMat!,
    glassMat: cachedGlassMat!,
    wheelMat: cachedWheelMat!,
    chromeMat: cachedChromeMat!,
    trimMat: cachedTrimMat!,
    policeDoorMat: cachedPoliceWhiteMat!,
    cargoBoxMat: cachedCargoBoxMat!,
    plateMat: cachedPlateMat!,
  };
}

export type VehicleDetailRole =
  | 'dark_trim'
  | 'chrome'
  | 'body_paint'
  | 'police_door'
  | 'cargo_box'
  | 'bus_stripe'
  | 'plate'
  | 'headlight'
  | 'drl'
  | 'taillight'
  | 'marker_red'
  | 'reverse'
  | 'amber'
  | 'strobe_red'
  | 'strobe_blue'
  | 'bus_route';

export interface VehicleDetailPartBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  role: VehicleDetailRole;
}

/**
 * Computes consistent multi-element trim, splitters, mirrors, door handles, exhaust tips,
 * LED projector headlights, crimson light-blades, and fleet equipment for ANY vehicle class.
 */
export function buildVehicleDetailLayout(kind: ParkedVehicleKind): {
  trim: VehicleDetailPartBox[];
  lights: VehicleDetailPartBox[];
} {
  const spec = getVehicleMetricSpec(kind);
  const w = spec.width;
  const len = spec.length;
  const trim: VehicleDetailPartBox[] = [];
  const lights: VehicleDetailPartBox[] = [];

  // 1. Recessed underbody wheel-well shadow liner + aerodynamic lower front splitter & rear straked diffuser
  trim.push({ x: 0, y: spec.wheelR * 0.92, z: 0, w: w * 0.78, h: spec.wheelR * 1.05, d: len * 0.80, role: 'dark_trim' });
  trim.push({ x: 0, y: spec.groundClear + 0.03, z: len * 0.468, w: w * 0.88, h: 0.06, d: 0.26, role: 'dark_trim' });
  trim.push({ x: 0, y: spec.groundClear + 0.065, z: -len * 0.474, w: w * 0.82, h: 0.12, d: 0.20, role: 'dark_trim' });
  // Vertical aerodynamic rear diffuser strake fins
  for (const sx of [-w * 0.20, 0, w * 0.20]) {
    trim.push({ x: sx, y: spec.groundClear + 0.055, z: -len * 0.486, w: 0.026, h: 0.10, d: 0.16, role: 'dark_trim' });
  }

  // Matte sculpted rocker skirts between front/rear wheel wells + mudflap guards
  for (const side of [-1, 1]) {
    trim.push({ x: side * (w * 0.466), y: spec.groundClear + 0.045, z: 0, w: 0.07, h: 0.085, d: len * 0.45, role: 'dark_trim' });
    // Lower front bumper corner brake-cooling air-intake ducts + LED fog-lamp chrome bezels
    if (kind !== 'bus') {
      trim.push({ x: side * (w * 0.34), y: spec.groundClear + 0.14, z: len * 0.476, w: 0.24, h: 0.11, d: 0.06, role: 'dark_trim' });
      trim.push({ x: side * (w * 0.34), y: spec.groundClear + 0.15, z: len * 0.481, w: 0.16, h: 0.032, d: 0.04, role: 'chrome' });
    }
  }

  // 2. Sculpted Multi-Slat Honeycomb Front Grille + Chrome Surround & Louver Bars + Front/Rear Plates
  const grilleY = spec.groundClear + (kind === 'suv' || kind === 'pickup' ? 0.42 : 0.33);
  const grilleH = kind === 'suv' || kind === 'pickup' || kind === 'boxtruck' ? 0.44 : 0.26;
  trim.push({ x: 0, y: grilleY, z: len * 0.491, w: w * 0.56, h: grilleH, d: 0.07, role: 'dark_trim' });
  trim.push({ x: 0, y: grilleY + grilleH * 0.48, z: len * 0.497, w: w * 0.57, h: 0.026, d: 0.035, role: 'chrome' });
  trim.push({ x: 0, y: grilleY + 0.025, z: len * 0.499, w: w * 0.53, h: 0.034, d: 0.035, role: 'chrome' });
  trim.push({ x: 0, y: grilleY - grilleH * 0.32, z: len * 0.498, w: w * 0.51, h: 0.024, d: 0.03, role: 'chrome' });
  if (kind === 'suv' || kind === 'pickup' || kind === 'boxtruck') {
    trim.push({ x: 0, y: grilleY + grilleH * 0.24, z: len * 0.499, w: w * 0.52, h: 0.028, d: 0.032, role: 'chrome' });
  }
  // Chrome nose & trunk emblem badges + stamped Leonida license plates recessed inside nose & rear fascia
  trim.push({ x: 0, y: grilleY + grilleH * 0.38, z: len * 0.499, w: 0.12, h: 0.06, d: 0.03, role: 'chrome' });
  trim.push({ x: 0, y: spec.groundClear + 0.135, z: len * 0.493, w: 0.34, h: 0.145, d: 0.028, role: 'plate' });
  trim.push({ x: 0, y: spec.beltY * 0.66, z: -len * 0.491, w: 0.34, h: 0.15, d: 0.03, role: 'plate' });
  trim.push({ x: 0, y: spec.beltY * 0.86, z: -len * 0.489, w: w * 0.38, h: 0.034, d: 0.032, role: 'chrome' });

  // 3. Dual / Quad Chrome Exhaust Tips tucked neatly beneath rear diffuser
  const exhaustOffsets =
    kind === 'muscle'
      ? [-w * 0.31, -w * 0.24, w * 0.24, w * 0.31]
      : kind === 'bus'
        ? [-w * 0.36]
        : [-w * 0.28, w * 0.28];
  for (const exX of exhaustOffsets) {
    trim.push({
      x: exX,
      y: spec.groundClear + 0.06,
      z: -len * 0.495,
      w: 0.095,
      h: 0.082,
      d: 0.15,
      role: 'chrome',
    });
  }

  // 4. Sculpted Two-Piece Wing Mirrors, Cowl Wipers, B-Pillar Posts, 3D Cabin Dashboard/Headrests, Beltline Chrome & Sunroof
  if (kind !== 'bus') {
    const mirrorZ = spec.cowlZ * len - 0.13;
    // 3D Interior Cabin Dashboard Cowl + Twin Front Seat Headrests visible behind glass
    trim.push({ x: 0, y: spec.beltY - 0.02, z: spec.cowlZ * len - 0.24, w: w * 0.72, h: 0.18, d: 0.36, role: 'dark_trim' });
    for (const seatX of [-w * 0.20, w * 0.20]) {
      trim.push({ x: seatX, y: spec.beltY + 0.14, z: -len * 0.04, w: 0.24, h: 0.21, d: 0.11, role: 'dark_trim' });
    }
    // Matte cowl wiper plenum strip + twin 3D wiper arms
    trim.push({ x: 0, y: spec.beltY + 0.026, z: spec.cowlZ * len + 0.02, w: w * 0.74, h: 0.035, d: 0.12, role: 'dark_trim' });
    for (const wx of [-w * 0.18, w * 0.14]) {
      trim.push({ x: wx, y: spec.beltY + 0.052, z: spec.cowlZ * len - 0.04, w: w * 0.27, h: 0.026, d: 0.038, role: 'dark_trim' });
    }
    const pillarH = Math.max(0.18, (spec.height - spec.beltY) * 0.76);
    for (const side of [-1, 1]) {
      // Gloss-black 3D B-pillar window divider post
      trim.push({
        x: side * (w * 0.435),
        y: spec.beltY + pillarH * 0.52,
        z: -len * 0.03,
        w: 0.035,
        h: pillarH,
        d: 0.11,
        role: 'dark_trim',
      });
      // Two-piece aerodynamic wing mirror stalk + painted cap + mirror glass face
      trim.push({ x: side * (w * 0.455), y: spec.beltY + 0.042, z: mirrorZ, w: 0.12, h: 0.045, d: 0.065, role: 'dark_trim' });
      trim.push({ x: side * (w * 0.518), y: spec.beltY + 0.072, z: mirrorZ - 0.015, w: 0.17, h: 0.108, d: 0.19, role: 'body_paint' });
      trim.push({ x: side * (w * 0.518), y: spec.beltY + 0.072, z: mirrorZ - 0.108, w: 0.14, h: 0.084, d: 0.018, role: 'chrome' });
      // Bright chrome window beltline trim strip + front/rear flush chrome handles
      trim.push({ x: side * (w * 0.475), y: spec.beltY + 0.015, z: -len * 0.04, w: 0.026, h: 0.024, d: len * 0.43, role: 'chrome' });
      trim.push({ x: side * (w * 0.484), y: spec.beltY - 0.095, z: len * 0.03, w: 0.038, h: 0.035, d: 0.18, role: 'chrome' });
      if (kind !== 'muscle' && kind !== 'pickup') {
        trim.push({ x: side * (w * 0.484), y: spec.beltY - 0.095, z: -len * 0.15, w: 0.038, h: 0.035, d: 0.17, role: 'chrome' });
      }
      // FMVSS Amber front & crimson rear bumper side-marker reflectors flush inside fenders
      lights.push({ x: side * (w * 0.468), y: spec.groundClear + 0.30, z: len * 0.39, w: 0.038, h: 0.048, d: 0.13, role: 'amber' });
      lights.push({ x: side * (w * 0.472), y: spec.groundClear + 0.34, z: -len * 0.40, w: 0.038, h: 0.048, d: 0.13, role: 'marker_red' });
    }
    if (kind === 'sedan' || kind === 'suv' || kind === 'muscle') {
      // Glossy panoramic sunroof recess & roof-mounted aerodynamic shark-fin antenna
      const roofMidZ = (spec.roofFrontZ + spec.roofRearZ) * 0.5 * len;
      trim.push({ x: 0, y: spec.height + 0.008, z: roofMidZ + 0.12, w: w * 0.54, h: 0.028, d: 0.78, role: 'dark_trim' });
      trim.push({ x: 0, y: spec.height + 0.04, z: spec.roofRearZ * len + 0.14, w: 0.06, h: 0.092, d: 0.20, role: 'body_paint' });
    }
    if (kind === 'suv') {
      // Brushed-chrome longitudinal roof luggage rails + rear roof spoiler lip
      for (const side of [-1, 1]) {
        trim.push({ x: side * (w * 0.34), y: spec.height + 0.038, z: -len * 0.17, w: 0.05, h: 0.055, d: len * 0.42, role: 'chrome' });
      }
      trim.push({ x: 0, y: spec.height - 0.03, z: -len * 0.435, w: w * 0.74, h: 0.055, d: 0.18, role: 'body_paint' });
    }
  } else {
    // Transit bus long side mirror booms, double folding transit door frames & amber DOT side clearance lamps
    for (const side of [-1, 1]) {
      trim.push({ x: side * (w * 0.535), y: 2.18, z: len * 0.472, w: 0.14, h: 0.32, d: 0.16, role: 'dark_trim' });
      for (const lz of [-len * 0.36, 0, len * 0.36]) {
        lights.push({ x: side * (w * 0.498), y: 0.68, z: lz, w: 0.042, h: 0.065, d: 0.15, role: 'amber' });
      }
    }
    // Passenger curb-side folding transit doors & rear engine cooling louver grille
    trim.push({ x: w * 0.498, y: 1.38, z: len * 0.34, w: 0.035, h: 2.15, d: 1.24, role: 'dark_trim' });
    trim.push({ x: w * 0.498, y: 1.38, z: -len * 0.08, w: 0.035, h: 2.15, d: 1.28, role: 'dark_trim' });
    trim.push({ x: 0, y: 1.36, z: -len * 0.498, w: w * 0.68, h: 0.62, d: 0.05, role: 'dark_trim' });
  }

  // 5. Vehicle-Class Specialized Exterior Details
  if (kind === 'muscle') {
    // Black hood heat extractors + aggressive rear decklid ducktail spoiler + front chin splitter rods
    for (const vx of [-0.34, 0.34]) {
      trim.push({ x: vx, y: spec.beltY - 0.008, z: len * 0.27, w: 0.28, h: 0.034, d: 0.38, role: 'dark_trim' });
    }
    trim.push({ x: 0, y: spec.beltY + 0.105, z: -len * 0.458, w: w * 0.82, h: 0.088, d: 0.16, role: 'dark_trim' });
  } else if (kind === 'police') {
    // Heavy-duty black push-bar PIT bumper + A-pillar spotlight + contrasting LCPD door wrap + roof antenna + spoiler
    for (const ux of [-0.36, 0.36]) {
      trim.push({ x: ux, y: spec.groundClear + 0.34, z: len * 0.515, w: 0.07, h: 0.52, d: 0.12, role: 'dark_trim' });
      lights.push({ x: ux * 0.62, y: spec.groundClear + 0.38, z: len * 0.522, w: 0.13, h: 0.06, d: 0.045, role: ux < 0 ? 'strobe_red' : 'strobe_blue' });
    }
    trim.push({ x: 0, y: spec.groundClear + 0.49, z: len * 0.518, w: 0.84, h: 0.055, d: 0.075, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.groundClear + 0.28, z: len * 0.518, w: 0.82, h: 0.05, d: 0.075, role: 'dark_trim' });
    trim.push({ x: w * 0.46, y: spec.beltY + 0.16, z: spec.cowlZ * len - 0.04, w: 0.12, h: 0.12, d: 0.14, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.beltY * 0.68, z: -0.06, w: w * 0.992, h: 0.48, d: 2.08, role: 'police_door' });
    trim.push({ x: 0, y: spec.height + 0.045, z: -len * 0.22, w: 0.065, h: 0.11, d: 0.22, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.beltY + 0.075, z: -len * 0.455, w: w * 0.78, h: 0.06, d: 0.12, role: 'dark_trim' });
  } else if (kind === 'pickup') {
    // Open recessed pickup bedliner floor + side rails + cab headache rack + tailgate trim + chrome running boards
    trim.push({ x: 0, y: spec.beltY - 0.11, z: -len * 0.29, w: w * 0.84, h: 0.09, d: len * 0.36, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.beltY + 0.30, z: -len * 0.115, w: w * 0.83, h: 0.56, d: 0.11, role: 'dark_trim' });
    for (const side of [-1, 1]) {
      trim.push({ x: side * (w * 0.44), y: spec.beltY + 0.025, z: -len * 0.29, w: 0.12, h: 0.068, d: len * 0.38, role: 'dark_trim' });
      trim.push({ x: side * (w * 0.50), y: spec.groundClear + 0.055, z: len * 0.03, w: 0.15, h: 0.05, d: len * 0.35, role: 'chrome' });
    }
    trim.push({ x: 0, y: spec.beltY + 0.015, z: -len * 0.486, w: w * 0.86, h: 0.055, d: 0.075, role: 'dark_trim' });
  } else if (kind === 'boxtruck') {
    // Sloped aero cab roof deflector + large 2.64m tall corrugated aluminum cargo box + side underride guards + rear roll-up door
    trim.push({ x: 0, y: spec.height + 0.22, z: len * 0.19, w: w * 0.78, h: 0.44, d: 0.72, role: 'body_paint' });
    trim.push({ x: 0, y: 2.34, z: -len * 0.18, w: w * 1.03, h: 2.64, d: len * 0.625, role: 'cargo_box' });
    trim.push({ x: 0, y: 2.34, z: -len * 0.494, w: w * 0.89, h: 2.32, d: 0.07, role: 'chrome' });
    trim.push({ x: 0, y: 0.98, z: -len * 0.50, w: w * 0.94, h: 0.16, d: 0.10, role: 'dark_trim' });
    for (const side of [-1, 1]) {
      trim.push({ x: side * (w * 0.48), y: 0.68, z: -len * 0.06, w: 0.05, h: 0.22, d: len * 0.24, role: 'chrome' });
    }
    for (const bx of [-0.62, 0, 0.62]) {
      lights.push({ x: bx, y: 3.60, z: len * 0.132, w: 0.15, h: 0.085, d: 0.075, role: 'amber' });
    }
  } else if (kind === 'van') {
    for (const rx of [-w * 0.34, w * 0.34]) {
      trim.push({ x: rx, y: spec.height + 0.035, z: -len * 0.06, w: 0.065, h: 0.065, d: len * 0.58, role: 'dark_trim' });
    }
    trim.push({ x: w * 0.492, y: spec.beltY - 0.18, z: -len * 0.06, w: 0.025, h: 0.032, d: len * 0.36, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.beltY * 0.74, z: -len * 0.495, w: 0.045, h: 0.98, d: 0.035, role: 'dark_trim' });
  } else if (kind === 'bus') {
    trim.push({ x: 0, y: 1.26, z: 0, w: w * 0.996, h: 0.46, d: len * 0.94, role: 'bus_stripe' });
    // Rooftop HVAC chiller pods & heavy black rubber transit bumpers
    for (const hz of [-len * 0.25, 0.2, len * 0.22]) {
      trim.push({ x: 0, y: spec.height + 0.16, z: hz, w: w * 0.70, h: 0.28, d: 1.60, role: 'dark_trim' });
    }
    trim.push({ x: 0, y: spec.groundClear + 0.13, z: len * 0.498, w: w * 0.93, h: 0.22, d: 0.11, role: 'dark_trim' });
    trim.push({ x: 0, y: spec.groundClear + 0.13, z: -len * 0.498, w: w * 0.93, h: 0.22, d: 0.11, role: 'dark_trim' });
  }

  // 6. Multi-Element Projector Headlights (Black Housing Bezel + Bright Lamp + White DRL Brow)
  //    & Smoked Crimson LED Taillights (Black Bezel + Red LED Bar + Inner White Reverse + Corner Amber)
  const headY =
    kind === 'suv' || kind === 'van' || kind === 'pickup' || kind === 'boxtruck'
      ? 0.96
      : kind === 'bus'
        ? 0.98
        : 0.72;
  const tailY =
    kind === 'suv' || kind === 'van' || kind === 'pickup' || kind === 'boxtruck'
      ? 1.08
      : kind === 'bus'
        ? 1.12
        : 0.86;

  for (const side of [-1, 1]) {
    // Keep sedan lamp outer edge strictly inside < 0.864m while proportional on wider trucks/SUVs
    const hx = side * (kind === 'sedan' ? 0.56 : w * 0.275);
    // Front black lamp housing bezel + crisp projector optic + sleek white DRL LED brow (recessed flush inside fender curve!)
    trim.push({ x: hx, y: headY, z: len * 0.470, w: 0.34, h: 0.145, d: 0.065, role: 'dark_trim' });
    lights.push({ x: hx, y: headY + 0.01, z: len * 0.477, w: 0.26, h: 0.082, d: 0.065, role: 'headlight' });
    lights.push({ x: hx, y: headY - 0.048, z: len * 0.479, w: 0.30, h: 0.03, d: 0.055, role: 'drl' });

    // Rear smoked tail housing bezel + LED light blade + white reverse lens (flush inside tapered trunk corners!)
    trim.push({ x: hx, y: tailY, z: -len * 0.472, w: 0.38, h: 0.145, d: 0.065, role: 'dark_trim' });
    lights.push({ x: hx, y: tailY, z: -len * 0.478, w: 0.30, h: 0.10, d: 0.065, role: 'taillight' });
    lights.push({ x: side * (w * 0.19), y: tailY - 0.016, z: -len * 0.481, w: 0.10, h: 0.055, d: 0.045, role: 'reverse' });
  }

  // Police low-profile dual-deck LED lightbar (black center chassis + red/blue pods + center takedown)
  if (kind === 'police') {
    const barZ = (spec.roofFrontZ + spec.roofRearZ) * 0.5 * len;
    trim.push({ x: 0, y: spec.height + 0.028, z: barZ, w: 1.16, h: 0.05, d: 0.28, role: 'dark_trim' });
    lights.push({ x: -0.34, y: spec.height + 0.074, z: barZ, w: 0.45, h: 0.08, d: 0.22, role: 'strobe_red' });
    lights.push({ x: 0.34, y: spec.height + 0.074, z: barZ, w: 0.45, h: 0.08, d: 0.22, role: 'strobe_blue' });
    lights.push({ x: 0, y: spec.height + 0.074, z: barZ, w: 0.17, h: 0.072, d: 0.22, role: 'drl' });
  } else if (kind === 'bus') {
    lights.push({ x: 0, y: spec.height - 0.30, z: len * 0.493, w: 1.68, h: 0.26, d: 0.065, role: 'bus_route' });
  }

  // The end caps curve 20 mm beyond half-length. Layer the lamps, grilles
  // and plates on the actual fascia instead of burying them inside the car.
  const nose = len * 0.5;
  for (const part of trim) {
    const end = Math.sign(part.z);
    if (part.role === 'plate') {
      part.z = end * (nose + 0.045);
    } else if (part.role === 'dark_trim' && Math.abs(part.z) >= len * 0.469 && part.d <= 0.08) {
      part.z = end * (nose - 0.004);
    } else if (part.role === 'chrome' && Math.abs(part.z) >= len * 0.48 && part.d <= 0.045) {
      part.z = end * (nose + 0.024);
    }
  }
  for (const light of lights) {
    if (Math.abs(light.z) > len * 0.46) light.z = Math.sign(light.z) * (nose + 0.015);
  }
  return { trim, lights };
}

const cachedMergedDetailGeos = new Map<ParkedVehicleKind, THREE.BufferGeometry>();
const drivingTrim = new Map<ParkedVehicleKind, THREE.BufferGeometry>();

function isFixedTrim(part: VehicleDetailPartBox): boolean {
  return part.role === 'dark_trim' || part.role === 'chrome' || part.role === 'bus_stripe';
}
let cachedMergedDetailMat: THREE.MeshStandardMaterial | null = null;

function getDetailRoleVertexColor(role: VehicleDetailRole): [number, number, number] {
  switch (role) {
    case 'chrome':
      return [0.86, 0.89, 0.93];
    case 'police_door':
      return [0.94, 0.95, 0.97];
    case 'cargo_box':
      return [0.91, 0.93, 0.95];
    case 'bus_stripe':
      return [0.09, 0.31, 0.48];
    case 'plate':
      return [0.95, 0.96, 0.98];
    case 'body_paint':
      return [0.16, 0.18, 0.22];
    case 'headlight':
    case 'drl':
    case 'reverse':
      return [1.0, 0.98, 0.94];
    case 'taillight':
    case 'marker_red':
    case 'strobe_red':
      return [0.92, 0.10, 0.18];
    case 'strobe_blue':
      return [0.06, 0.58, 1.0];
    case 'amber':
    case 'bus_route':
      return [0.98, 0.66, 0.08];
    case 'dark_trim':
    default:
      return [0.014, 0.018, 0.026];
  }
}

/**
 * Merges every 3D grille, chrome bar, bumper splitter, diffuser fin, wing mirror, wiper,
 * door handle, exhaust pipe, cargo box, push-bar, lightbar, and lamp bezel from
 * `buildVehicleDetailLayout(kind)` into ONE cached vertex-colored BufferGeometry so
 * instanced street & highway fleets render 100% of automotive detail in 1 draw call per class!
 */
export function getSharedMergedVehicleDetailGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
  let geo = cachedMergedDetailGeos.get(kind);
  if (geo) return geo;

  const layout = buildVehicleDetailLayout(kind);
  geo = mergeVehicleBoxes([...layout.trim, ...layout.lights]);
  cachedMergedDetailGeos.set(kind, geo);
  return geo;
}

function mergeVehicleBoxes(allParts: VehicleDetailPartBox[]) {
  const boxTemplate = new THREE.BoxGeometry(1, 1, 1);
  const srcPos = boxTemplate.attributes.position as THREE.BufferAttribute;
  const srcNorm = boxTemplate.attributes.normal as THREE.BufferAttribute;
  const srcIdx = boxTemplate.getIndex()!;
  const vPer = srcPos.count;
  const iPer = srcIdx.count;

  const totalVerts = allParts.length * vPer;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(allParts.length * iPer);

  for (let p = 0; p < allParts.length; p++) {
    const part = allParts[p];
    const [cr, cg, cb] = getDetailRoleVertexColor(part.role);
    const vBase = p * vPer;
    for (let v = 0; v < vPer; v++) {
      const dst = (vBase + v) * 3;
      positions[dst] = srcPos.getX(v) * part.w + part.x;
      positions[dst + 1] = srcPos.getY(v) * part.h + part.y;
      positions[dst + 2] = srcPos.getZ(v) * part.d + part.z;
      normals[dst] = srcNorm.getX(v);
      normals[dst + 1] = srcNorm.getY(v);
      normals[dst + 2] = srcNorm.getZ(v);
      colors[dst] = cr;
      colors[dst + 1] = cg;
      colors[dst + 2] = cb;
    }
    const iBase = p * iPer;
    for (let k = 0; k < iPer; k++) {
      indices[iBase + k] = srcIdx.getX(k) + vBase;
    }
  }
  boxTemplate.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

export function getSharedMergedVehicleDetailMaterial(): THREE.MeshStandardMaterial {
  if (!cachedMergedDetailMat) {
    cachedMergedDetailMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.42,
      envMapIntensity: 1.35,
    });
  }
  return cachedMergedDetailMat;
}

export function pickTrafficVehicleKind(id: number): ParkedVehicleKind {
  const slot = Math.abs(id) % 20;
  if (slot < 5) return 'sedan';
  if (slot < 9) return 'muscle';
  if (slot < 13) return 'suv';
  if (slot < 16) return 'pickup';
  if (slot === 16) return 'van';
  if (slot === 17) return 'boxtruck';
  if (slot === 18) return 'police';
  return 'bus';
}

function getBaseCruiseSpeedForKind(kind: ParkedVehicleKind, id: number): number {
  const jitter = (id % 5) * 1.1;
  switch (kind) {
    case 'muscle':
      return 23 + jitter;
    case 'police':
      return 22 + jitter;
    case 'sedan':
      return 19 + jitter;
    case 'suv':
      return 18.5 + jitter;
    case 'pickup':
      return 18 + jitter;
    case 'van':
      return 16.5 + jitter * 0.8;
    case 'boxtruck':
      return 14.5 + jitter * 0.6;
    case 'bus':
      return 14 + jitter * 0.5;
  }
}

/**
 * Spawns a live, physics-enabled sculpted street vehicle (Muscle, Sedan, SUV, Pickup, Van, Box Truck,
 * VCPD Police Cruiser with active strobe bar & steel push-bar, or Metro City Bus) ready to cruise,
 * turn corners, drive across bridges/highways, and be one-hand lifted and thrown!
 */
export function spawnSculptedDrivingVehicle(
  id: number,
  kind: ParkedVehicleKind,
  readyPlayerGltf: GLTF,
  x: number,
  z: number,
  driveAxis: 'x' | 'z',
  roadCoord: number,
  laneCoord: number,
  laneIndex: 0 | 1,
  driveDir: number,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  skipDriver = false,
): WorldVehicle {
  ensureSharedDrivingMaterials();
  const bodyMaps = getVehicleBodyDetailMaps();
  const { bodyGeo, glassGeo, wheelGeo } = getSharedVehicleGeometries(kind);
  const spec = getVehicleMetricSpec(kind);
  const totalH = kind === 'boxtruck' ? 3.68 : spec.height;
  const colorHex =
    kind === 'police'
      ? 0x222834
      : kind === 'bus'
        ? 0xe2e8f0
        : AUTOMOTIVE_PAINT_PALETTE[id % AUTOMOTIVE_PAINT_PALETTE.length];

  const mobileGpu = isMobileTouchGpu();
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    vertexColors: true,
    normalMap: bodyMaps.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: bodyMaps.roughnessMap,
    metalness: 0.34,
    roughness: mobileGpu ? 0.16 : 0.21,
    clearcoat: mobileGpu ? 0 : 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.25,
  });
  paintMat.userData.baseClearcoat = paintMat.clearcoat;
  paintMat.userData.baseRoughness = paintMat.roughness;
  paintMat.userData.baseMetalness = paintMat.metalness;

  const mesh = new THREE.Group();
  let aoGeo = cachedTrafficAOGeoMap.get(kind);
  if (!aoGeo) {
    aoGeo = new THREE.PlaneGeometry(spec.width * 1.48, spec.length * 1.24);
    aoGeo.rotateX(-Math.PI / 2);
    cachedTrafficAOGeoMap.set(kind, aoGeo);
  }
  cachedTrafficAOMat ??= createGroundContactShadowMaterial('vehicle');
  const aoMesh = new THREE.Mesh(aoGeo, cachedTrafficAOMat);
  aoMesh.position.y = 0.032;
  mesh.add(aoMesh);

  const chassisGroup = new THREE.Group();
  mesh.add(chassisGroup);

  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const glassMesh = new THREE.Mesh(glassGeo, cachedGlassMat!);
  chassisGroup.add(bodyMesh, glassMesh);

  const detailLayout = buildVehicleDetailLayout(kind);
  const taillightMat = new THREE.MeshBasicMaterial({ color: 0x7a0d1b });
  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;

  // Static trim shares one buffer per vehicle type. Plates, paint, liveries
  // and moving lamps keep their own textures and independent animation.
  let trim = drivingTrim.get(kind);
  if (!trim) {
    trim = mergeVehicleBoxes(detailLayout.trim.filter(isFixedTrim));
    drivingTrim.set(kind, trim);
  }
  const fascia = new THREE.Mesh(trim, getSharedMergedVehicleDetailMaterial());
  fascia.receiveShadow = true;
  chassisGroup.add(fascia);
  for (const part of detailLayout.trim) {
    if (isFixedTrim(part)) continue;
    const mat = part.role === 'body_paint' ? paintMat
      : part.role === 'police_door' ? cachedPoliceWhiteMat!
      : part.role === 'cargo_box' ? cachedCargoBoxMat! : cachedPlateMat!;
    const pm = new THREE.Mesh(cachedUnitBox!, mat);
    pm.position.set(part.x, part.y, part.z);
    pm.scale.set(part.w, part.h, part.d);
    if (part.role === 'cargo_box') pm.castShadow = true;
    chassisGroup.add(pm);
  }

  for (const lPart of detailLayout.lights) {
    if (lPart.role === 'strobe_red' || lPart.role === 'strobe_blue') {
      const lm = new THREE.Mesh(
        new THREE.BoxGeometry(lPart.w, lPart.h, lPart.d),
        new THREE.MeshBasicMaterial({
          color: lPart.role === 'strobe_red' ? 0xff1744 : 0x00b0ff,
        }),
      );
      lm.position.set(lPart.x, lPart.y, lPart.z);
      chassisGroup.add(lm);
      if (kind === 'police' && lPart.y > spec.height) {
        if (!policeStrobe) policeStrobe = { left: lm, right: lm };
        if (lPart.role === 'strobe_red') policeStrobe.left = lm;
        else policeStrobe.right = lm;
      }
      continue;
    }

    const lMat =
      lPart.role === 'headlight'
        ? cachedHeadlightMat!
        : lPart.role === 'drl'
          ? cachedDrlMat!
          : lPart.role === 'taillight' || lPart.role === 'marker_red'
            ? taillightMat
            : lPart.role === 'reverse'
              ? cachedReverseMat!
              : lPart.role === 'bus_route'
                ? cachedBusAmberMat!
                : cachedTurnAmberMat!;
    const lm = new THREE.Mesh(cachedUnitBox!, lMat);
    lm.position.set(lPart.x, lPart.y, lPart.z);
    lm.scale.set(lPart.w, lPart.h, lPart.d);
    chassisGroup.add(lm);
  }

  const tailY =
    kind === 'suv' || kind === 'van' || kind === 'pickup' || kind === 'boxtruck'
      ? 1.02
      : kind === 'bus'
        ? 1.05
        : 0.82;
  const leftSignalMesh = new THREE.Mesh(cachedUnitBox!, cachedTurnAmberMat!);
  leftSignalMesh.position.set(spec.width * 0.35, tailY, -spec.length * 0.5 - 0.046);
  leftSignalMesh.scale.set(0.11, 0.09, 0.07);
  leftSignalMesh.visible = false;
  const rightSignalMesh = new THREE.Mesh(cachedUnitBox!, cachedTurnAmberMat!);
  rightSignalMesh.position.set(-spec.width * 0.35, tailY, -spec.length * 0.5 - 0.046);
  rightSignalMesh.scale.set(0.11, 0.09, 0.07);
  rightSignalMesh.visible = false;
  chassisGroup.add(leftSignalMesh, rightSignalMesh);

  const headlightBeam = new THREE.Mesh(cachedHeadlightBeamGeo!, cachedHeadlightBeamMat!);
  headlightBeam.position.set(0, 0.055, spec.length * 0.5 + 4.35);
  headlightBeam.visible = false;
  mesh.add(headlightBeam);

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  const wheelBaseZ = spec.length * spec.wheelBaseFrac;
  const trackX = spec.width * 0.468;
  for (const sx of [-trackX, trackX]) {
    for (const sz of [-wheelBaseZ, wheelBaseZ]) {
      const wm = new THREE.Mesh(wheelGeo, cachedWheelMat!);
      wm.scale.set(spec.wheelW, spec.wheelR, spec.wheelR);
      wm.castShadow = !mobileGpu;
      if (sz > 0) {
        const pivot = new THREE.Group();
        pivot.position.set(sx, spec.wheelR, sz);
        pivot.add(wm);
        mesh.add(pivot);
        frontWheelPivots.push(pivot);
      } else {
        wm.position.set(sx, spec.wheelR, sz);
        mesh.add(wm);
      }
      wheels.push(wm);
    }
  }

  const driverMesh = skipDriver ? new THREE.Group() : buildSeatedCarDriver(readyPlayerGltf, id);
  if (!skipDriver) {
    const driverX = kind === 'bus' ? spec.width * 0.28 : spec.width * 0.195;
    const driverY = Math.max(spec.groundClear + 0.14, spec.beltY - 0.62);
    const driverZ =
      kind === 'bus'
        ? spec.length * 0.39
        : kind === 'boxtruck'
          ? spec.length * 0.23
          : kind === 'van'
            ? spec.length * 0.19
            : spec.cowlZ * spec.length * 0.42;
    driverMesh.position.set(driverX, driverY, driverZ);
    chassisGroup.add(driverMesh);
  }

  scene.add(mesh);

  const halfW = spec.width * 0.5;
  const halfH = totalH * 0.5;
  const halfL = spec.length * 0.5;
  const groundY = Math.max(0, getGroundHeightAt(x, z, 20));
  const initYaw =
    driveAxis === 'z' ? (driveDir > 0 ? 0 : Math.PI) : driveDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  const baseSpeed = getBaseCruiseSpeedForKind(kind, id);

  const body = new CANNON.Body({
    mass: kind === 'bus' ? 4200 : kind === 'boxtruck' ? 2800 : kind === 'pickup' || kind === 'suv' ? 1800 : 1350,
    shape: new CANNON.Box(new CANNON.Vec3(halfW, halfH, halfL)),
    position: new CANNON.Vec3(x, groundY + halfH, z),
    linearDamping: 0.14,
    angularDamping: 0.35,
    collisionFilterGroup: 2,
    collisionFilterMask: 1,
  });
  body.quaternion.setFromEuler(0, initYaw, 0);
  // Start vehicles already moving at cruising speed so streets feel alive on frame 1
  if (driveAxis === 'z') body.velocity.set(0, 0, driveDir * baseSpeed);
  else body.velocity.set(driveDir * baseSpeed, 0, 0);
  physicsWorld.addBody(body);

  mesh.position.set(x, groundY, z);
  mesh.rotation.y = initYaw;

  return {
    id,
    name: VEHICLE_KIND_DISPLAY_NAMES[kind],
    mesh,
    driverMesh,
    hasDriver: true,
    wheels,
    body,
    paintMat,
    originalColor: colorHex,
    isHeld: false,
    isThrown: false,
    exploded: false,
    respawnTimer: 0,
    driveAxis,
    roadCoord,
    laneCoord,
    laneIndex,
    driveDir,
    baseSpeed,
    policeStrobe,
    chassisGroup,
    frontWheelPivots,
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
    sillOffsetY: spec.groundClear * 0.72,
    halfHeight: halfH,
    vehicleKind: kind,
    turnGraceTimer: 0,
  };
}
