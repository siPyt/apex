import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from '../imageCharacterForge';
import type { WorldVehicle } from '../viceCityWorld';
import { getGroundHeightAt } from './worldLayout';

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
  0x111317, // Obsidian Black Metallic
  0x2c3138, // Grigio Gunmetal Metallic
  0x9097a0, // Liquid Iridium Silver
  0xe6e8ec, // Pearl Bianco White
  0x12233d, // Midnight Sapphire Metallic
  0x5e121a, // Dark Crimson Rubino Metallic
  0x7c756b, // Champagne Pewter Metallic
  0x142c23, // Deep Forest Racing Metallic
  0x3a4754, // Coastal Slate Metallic
  0xd98a1e, // Sunburst Muscle Amber
  0x0f766e, // Tropical Teal Metallic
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
        width: 1.98,
        length: 4.96,
        height: 1.40,
        wheelR: 0.37,
        wheelW: 0.29,
        wheelBaseFrac: 0.31,
        groundClear: 0.19,
        beltY: 0.90,
        frontBumperZ: 0.48,
        hoodStartZ: 0.43,
        cowlZ: 0.14,
        roofFrontZ: -0.04,
        roofRearZ: -0.24,
        deckZ: -0.44,
        tumblehome: 0.78,
        fenderFlare: 0.065,
      };
    case 'suv':
      return {
        width: 2.08,
        length: 5.14,
        height: 1.84,
        wheelR: 0.43,
        wheelW: 0.30,
        wheelBaseFrac: 0.31,
        groundClear: 0.27,
        beltY: 1.16,
        frontBumperZ: 0.48,
        hoodStartZ: 0.44,
        cowlZ: 0.19,
        roofFrontZ: 0.04,
        roofRearZ: -0.42,
        deckZ: -0.48,
        tumblehome: 0.84,
        fenderFlare: 0.055,
      };
    case 'van':
      return {
        width: 2.10,
        length: 5.48,
        height: 2.24,
        wheelR: 0.40,
        wheelW: 0.28,
        wheelBaseFrac: 0.33,
        groundClear: 0.25,
        beltY: 1.22,
        frontBumperZ: 0.485,
        hoodStartZ: 0.44,
        cowlZ: 0.31,
        roofFrontZ: 0.16,
        roofRearZ: -0.46,
        deckZ: -0.49,
        tumblehome: 0.89,
        fenderFlare: 0.035,
      };
    case 'pickup':
      return {
        width: 2.14,
        length: 5.86,
        height: 1.94,
        wheelR: 0.45,
        wheelW: 0.32,
        wheelBaseFrac: 0.33,
        groundClear: 0.29,
        beltY: 1.24,
        frontBumperZ: 0.48,
        hoodStartZ: 0.44,
        cowlZ: 0.18,
        roofFrontZ: 0.04,
        roofRearZ: -0.06,
        deckZ: -0.10,
        tumblehome: 0.85,
        fenderFlare: 0.072,
      };
    case 'boxtruck':
      return {
        width: 2.46,
        length: 8.35,
        height: 2.48,
        wheelR: 0.48,
        wheelW: 0.34,
        wheelBaseFrac: 0.33,
        groundClear: 0.30,
        beltY: 1.38,
        frontBumperZ: 0.49,
        hoodStartZ: 0.46,
        cowlZ: 0.35,
        roofFrontZ: 0.27,
        roofRearZ: 0.14,
        deckZ: 0.11,
        tumblehome: 0.90,
        fenderFlare: 0.035,
      };
    case 'police':
      return {
        width: 1.96,
        length: 5.02,
        height: 1.49,
        wheelR: 0.37,
        wheelW: 0.28,
        wheelBaseFrac: 0.31,
        groundClear: 0.21,
        beltY: 0.94,
        frontBumperZ: 0.48,
        hoodStartZ: 0.43,
        cowlZ: 0.17,
        roofFrontZ: -0.01,
        roofRearZ: -0.24,
        deckZ: -0.38,
        tumblehome: 0.81,
        fenderFlare: 0.048,
      };
    case 'bus':
      return {
        width: 2.58,
        length: 11.4,
        height: 3.12,
        wheelR: 0.52,
        wheelW: 0.34,
        wheelBaseFrac: 0.32,
        groundClear: 0.30,
        beltY: 1.48,
        frontBumperZ: 0.49,
        hoodStartZ: 0.485,
        cowlZ: 0.47,
        roofFrontZ: 0.43,
        roofRearZ: -0.46,
        deckZ: -0.49,
        tumblehome: 0.93,
        fenderFlare: 0.02,
      };
    case 'sedan':
    default:
      return {
        width: 1.92,
        length: 4.86,
        height: 1.46,
        wheelR: 0.36,
        wheelW: 0.27,
        wheelBaseFrac: 0.31,
        groundClear: 0.20,
        beltY: 0.92,
        frontBumperZ: 0.48,
        hoodStartZ: 0.43,
        cowlZ: 0.17,
        roofFrontZ: -0.01,
        roofRearZ: -0.24,
        deckZ: -0.38,
        tumblehome: 0.80,
        fenderFlare: 0.048,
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
  const archHalfSpan = (spec.wheelR * 1.18) / spec.length;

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
    -0.50, -0.485, -0.46, -0.42, -0.38, -0.345, -0.31, -0.275, -0.24,
    -0.18, -0.11, -0.04, 0.02, 0.08, 0.14, 0.18, 0.22,
    0.275, 0.31, 0.345, 0.38, 0.42, 0.455, 0.48, 0.494, 0.50,
  ];
  const RING = 18;
  const stationRings: Array<Array<[number, number, number]>> = [];

  for (const zn of zFracs) {
    const z = zn * spec.length;
    const p = sampleVehicleProfile(spec, zn, kind);
    const wBase = p.halfW;
    const wSill = wBase * 0.90;
    const wMidDoor = wBase * (0.97 + p.archFlare * 0.6);
    const wShoulder = wBase * (1.0 + p.archFlare);
    const wBelt = wBase * 0.94;
    const cabinRise = Math.max(0, p.yTop - p.yBelt);
    const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
    const wUpper = THREE.MathUtils.lerp(wBelt * 0.92, wBase * spec.tumblehome, cabinBlend);
    const wRoofEdge = wUpper * 0.92;
    const wRoofMid = wRoofEdge * 0.52;

    const ySill = Math.max(p.yBot + 0.03, p.yBot + p.archLift);
    const yMidDoor = THREE.MathUtils.lerp(ySill, p.yBelt, 0.46);
    const yShoulder = p.yBelt - 0.045;
    const yUpper = THREE.MathUtils.lerp(p.yBelt, p.yTop, 0.68);
    const yRoofEdge = p.yTop - 0.028 * cabinBlend - 0.01;
    const yCrown = p.yTop + 0.018;

    stationRings.push([
      [0, p.yBot, z],
      [wSill * 0.72, p.yBot, z],
      [wSill, ySill, z],
      [wMidDoor, yMidDoor, z],
      [wShoulder, yShoulder, z],
      [wBelt, p.yBelt, z],
      [wUpper, yUpper, z],
      [wRoofEdge, yRoofEdge, z],
      [wRoofMid, yCrown - 0.005, z],
      [0, yCrown, z],
      [-wRoofMid, yCrown - 0.005, z],
      [-wRoofEdge, yRoofEdge, z],
      [-wUpper, yUpper, z],
      [-wBelt, p.yBelt, z],
      [-wShoulder, yShoulder, z],
      [-wMidDoor, yMidDoor, z],
      [-wSill, ySill, z],
      [-wSill * 0.72, p.yBot, z],
    ]);
  }

  const numZ = stationRings.length;
  const vertCount = numZ * RING + 2;
  const positions = new Float32Array(vertCount * 3);
  let vPtr = 0;

  for (let i = 0; i < numZ; i++) {
    for (let k = 0; k < RING; k++) {
      const [vx, vy, vz] = stationRings[i][k];
      positions[vPtr++] = vx;
      positions[vPtr++] = vy;
      positions[vPtr++] = vz;
    }
  }

  const rearCenterIdx = numZ * RING;
  positions[vPtr++] = 0;
  positions[vPtr++] = (stationRings[0][0][1] + stationRings[0][9][1]) * 0.5;
  positions[vPtr++] = stationRings[0][0][2] - 0.02;

  const frontCenterIdx = numZ * RING + 1;
  positions[vPtr++] = 0;
  positions[vPtr++] = (stationRings[numZ - 1][0][1] + stationRings[numZ - 1][9][1]) * 0.5;
  positions[vPtr++] = stationRings[numZ - 1][0][2] + 0.02;

  const indices: number[] = [];
  for (let i = 0; i < numZ - 1; i++) {
    const rowA = i * RING;
    const rowB = (i + 1) * RING;
    for (let k = 0; k < RING; k++) {
      const kNext = (k + 1) % RING;
      const a = rowA + k;
      const b = rowB + k;
      const c = rowB + kNext;
      const d = rowA + kNext;
      indices.push(a, d, b, b, d, c);
    }
  }
  for (let k = 0; k < RING; k++) {
    const kNext = (k + 1) % RING;
    indices.push(rearCenterIdx, kNext, k);
    const fBase = (numZ - 1) * RING;
    indices.push(frontCenterIdx, fBase + k, fBase + kNext);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildSculptedCabinGlassGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
  const spec = getVehicleMetricSpec(kind);
  const zStart = kind === 'bus' ? -0.45 : spec.deckZ + 0.012;
  const zEnd = kind === 'bus' ? 0.475 : spec.cowlZ - 0.008;

  const positions: number[] = [];
  const indices: number[] = [];

  const sideSteps = 10;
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

      const yBotG = p.yBelt + 0.028;
      const yTopG = Math.max(yBotG + 0.04, THREE.MathUtils.lerp(p.yBelt, p.yTop, 0.84) - 0.025);
      positions.push(side * THREE.MathUtils.lerp(wBelt, wUpper, 0.08), yBotG, z);
      positions.push(side * THREE.MathUtils.lerp(wBelt, wUpper, 0.88), yTopG, z);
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

  const wsCols = 6;
  const wsRows = 4;
  const wsBase = positions.length / 3;
  const wsZ0 = kind === 'bus' ? 0.435 : spec.roofFrontZ + 0.015;
  for (let r = 0; r <= wsRows; r++) {
    const vr = r / wsRows;
    const zn = THREE.MathUtils.lerp(wsZ0, zEnd, vr);
    const z = zn * spec.length + 0.012;
    const p = sampleVehicleProfile(spec, zn, kind);
    const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
    const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
    const wSpan = THREE.MathUtils.lerp(p.halfW * 0.82, p.halfW * spec.tumblehome * 0.82, cabinBlend);
    const yRow = p.yTop + 0.012;
    for (let c = 0; c <= wsCols; c++) {
      const u = (c / wsCols) * 2 - 1;
      positions.push(u * wSpan, yRow - u * u * 0.018, z + (1 - u * u) * 0.035);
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
      const z = zn * spec.length - 0.012;
      const p = sampleVehicleProfile(spec, zn, kind);
      const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
      const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
      const wSpan = THREE.MathUtils.lerp(p.halfW * 0.78, p.halfW * spec.tumblehome * 0.80, cabinBlend);
      const yRow = p.yTop + 0.012;
      for (let c = 0; c <= wsCols; c++) {
        const u = (c / wsCols) * 2 - 1;
        positions.push(u * wSpan, yRow - u * u * 0.016, z - (1 - u * u) * 0.03);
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
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildSculptedWheelGeometry(): THREE.BufferGeometry {
  const segs = 16;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushVert = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(x, y, z);
    colors.push(r, g, b);
    return positions.length / 3 - 1;
  };

  const profile: Array<[number, number, [number, number, number]]> = [
    [-0.36, 0.62, [0.72, 0.75, 0.80]],
    [-0.46, 0.72, [0.10, 0.11, 0.12]],
    [-0.50, 0.88, [0.09, 0.095, 0.11]],
    [-0.38, 1.00, [0.07, 0.075, 0.085]],
    [0.38, 1.00, [0.07, 0.075, 0.085]],
    [0.50, 0.88, [0.09, 0.095, 0.11]],
    [0.46, 0.72, [0.10, 0.11, 0.12]],
    [0.36, 0.62, [0.72, 0.75, 0.80]],
  ];

  const pCount = profile.length;
  for (let p = 0; p < pCount; p++) {
    const [px, rad, [cr, cg, cb]] = profile[p];
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      pushVert(px, Math.cos(ang) * rad, Math.sin(ang) * rad, cr, cg, cb);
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

  for (const side of [-1, 1]) {
    const discX = side * 0.30;
    const centerIdx = pushVert(discX, 0, 0, 0.12, 0.13, 0.15);
    const ringStart = positions.length / 3;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      pushVert(discX, Math.cos(ang) * 0.62, Math.sin(ang) * 0.62, 0.09, 0.10, 0.12);
    }
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      if (side > 0) indices.push(centerIdx, ringStart + s, ringStart + sNext);
      else indices.push(centerIdx, ringStart + sNext, ringStart + s);
    }

    const hubX = side * 0.42;
    const rimX = side * 0.40;
    for (let sp = 0; sp < 5; sp++) {
      const ang = (sp / 5) * Math.PI * 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const px = -sin * 0.075;
      const pz = cos * 0.075;
      const i0 = pushVert(hubX, cos * 0.10 - px, sin * 0.10 - pz, 0.78, 0.81, 0.86);
      const i1 = pushVert(hubX, cos * 0.10 + px, sin * 0.10 + pz, 0.78, 0.81, 0.86);
      const i2 = pushVert(rimX, cos * 0.60 + px * 0.82, sin * 0.60 + pz * 0.82, 0.72, 0.76, 0.82);
      const i3 = pushVert(rimX, cos * 0.60 - px * 0.82, sin * 0.60 - pz * 0.82, 0.72, 0.76, 0.82);
      if (side > 0) indices.push(i0, i2, i1, i0, i3, i2);
      else indices.push(i0, i1, i2, i0, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const cachedBodyGeos = new Map<ParkedVehicleKind, THREE.BufferGeometry>();
const cachedGlassGeos = new Map<ParkedVehicleKind, THREE.BufferGeometry>();
let cachedWheelGeo: THREE.BufferGeometry | null = null;
let cachedWheelMat: THREE.MeshStandardMaterial | null = null;
let cachedGlassMat: THREE.MeshPhysicalMaterial | null = null;
let cachedTrimMat: THREE.MeshStandardMaterial | null = null;
let cachedPoliceWhiteMat: THREE.MeshStandardMaterial | null = null;
let cachedBusStripeMat: THREE.MeshStandardMaterial | null = null;
let cachedHeadlightMat: THREE.MeshBasicMaterial | null = null;
let cachedTaillightMat: THREE.MeshBasicMaterial | null = null;
let cachedBusAmberMat: THREE.MeshBasicMaterial | null = null;
let cachedHeadlightBeamGeo: THREE.PlaneGeometry | null = null;
let cachedHeadlightBeamMat: THREE.MeshBasicMaterial | null = null;
let cachedTurnAmberMat: THREE.MeshBasicMaterial | null = null;
let cachedUnitBox: THREE.BoxGeometry | null = null;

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
    cachedWheelGeo = buildSculptedWheelGeometry();
  }
  return { bodyGeo, glassGeo, wheelGeo: cachedWheelGeo };
}

function ensureSharedDrivingMaterials(): void {
  if (!cachedUnitBox) cachedUnitBox = new THREE.BoxGeometry(1, 1, 1);
  if (!cachedWheelMat) {
    cachedWheelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.48,
    });
  }
  if (!cachedGlassMat) {
    cachedGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x091018,
      metalness: 0.14,
      roughness: 0.035,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.35,
    });
  }
  if (!cachedTrimMat) cachedTrimMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.52, metalness: 0.25 });
  if (!cachedPoliceWhiteMat) cachedPoliceWhiteMat = new THREE.MeshStandardMaterial({ color: 0xebedf0, roughness: 0.35, metalness: 0.2 });
  if (!cachedBusStripeMat) cachedBusStripeMat = new THREE.MeshStandardMaterial({ color: 0x1d4e78, roughness: 0.38, metalness: 0.25 });
  if (!cachedHeadlightMat) cachedHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xfff6d6 });
  if (!cachedTaillightMat) cachedTaillightMat = new THREE.MeshBasicMaterial({ color: 0xff1a38 });
  if (!cachedBusAmberMat) cachedBusAmberMat = new THREE.MeshBasicMaterial({ color: 0xf5a623 });
  if (!cachedTurnAmberMat) cachedTurnAmberMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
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
 * VCPD Police Cruiser with active strobe bar, or Metro City Bus) ready to cruise, turn corners,
 * drive across bridges/highways, and be one-hand lifted and thrown!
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
  const { bodyGeo, glassGeo, wheelGeo } = getSharedVehicleGeometries(kind);
  const spec = getVehicleMetricSpec(kind);
  const totalH = kind === 'boxtruck' ? 3.32 : spec.height;
  const colorHex =
    kind === 'police'
      ? 0x11151e
      : kind === 'bus'
        ? 0xd8dee6
        : AUTOMOTIVE_PAINT_PALETTE[id % AUTOMOTIVE_PAINT_PALETTE.length];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 0.82,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.25,
  });

  const mesh = new THREE.Group();
  const chassisGroup = new THREE.Group();
  mesh.add(chassisGroup);

  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const glassMesh = new THREE.Mesh(glassGeo, cachedGlassMat!);
  chassisGroup.add(bodyMesh, glassMesh);

  // Underbody chassis liner & grille
  const liner = new THREE.Mesh(cachedUnitBox!, cachedTrimMat!);
  liner.position.set(0, spec.wheelR * 0.92, 0);
  liner.scale.set(spec.width * 0.78, spec.wheelR * 1.05, spec.length * 0.80);
  const grille = new THREE.Mesh(cachedUnitBox!, cachedTrimMat!);
  grille.position.set(0, spec.groundClear + 0.24, spec.length * 0.492);
  grille.scale.set(
    spec.width * 0.56,
    kind === 'suv' || kind === 'pickup' || kind === 'boxtruck' ? 0.38 : 0.22,
    0.06,
  );
  chassisGroup.add(liner, grille);

  if (kind === 'pickup') {
    const bed = new THREE.Mesh(cachedUnitBox!, cachedTrimMat!);
    bed.position.set(0, spec.beltY - 0.12, -spec.length * 0.29);
    bed.scale.set(spec.width * 0.84, 0.08, spec.length * 0.36);
    chassisGroup.add(bed);
  } else if (kind === 'boxtruck') {
    const cargo = new THREE.Mesh(cachedUnitBox!, cachedPoliceWhiteMat!);
    cargo.position.set(0, 2.12, -spec.length * 0.18);
    cargo.scale.set(spec.width * 1.02, 2.38, spec.length * 0.62);
    cargo.castShadow = true;
    chassisGroup.add(cargo);
  } else if (kind === 'police') {
    const door = new THREE.Mesh(cachedUnitBox!, cachedPoliceWhiteMat!);
    door.position.set(0, spec.beltY * 0.68, -0.08);
    door.scale.set(spec.width * 0.985, 0.44, 1.85);
    chassisGroup.add(door);
  } else if (kind === 'bus') {
    const stripe = new THREE.Mesh(cachedUnitBox!, cachedBusStripeMat!);
    stripe.position.set(0, 1.18, 0);
    stripe.scale.set(spec.width * 0.995, 0.42, spec.length * 0.94);
    chassisGroup.add(stripe);
  }

  // Expressive Headlights, Dynamic Brake Taillights, Amber Turn Blinkers & Headlight Road Pool
  const headY =
    kind === 'suv' || kind === 'van' || kind === 'pickup' || kind === 'boxtruck'
      ? 0.90
      : kind === 'bus'
        ? 0.92
        : 0.68;
  const tailY =
    kind === 'suv' || kind === 'van' || kind === 'pickup' || kind === 'boxtruck'
      ? 1.02
      : kind === 'bus'
        ? 1.05
        : 0.82;
  const taillightMat = new THREE.MeshBasicMaterial({ color: 0x7a0d1b });
  for (const lxOff of [-spec.width * 0.34, spec.width * 0.34]) {
    const hl = new THREE.Mesh(cachedUnitBox!, cachedHeadlightMat!);
    hl.position.set(lxOff, headY, spec.length * 0.488);
    hl.scale.set(0.34, 0.11, 0.08);
    const tl = new THREE.Mesh(cachedUnitBox!, taillightMat);
    tl.position.set(lxOff, tailY, -spec.length * 0.49);
    tl.scale.set(0.38, 0.11, 0.08);
    chassisGroup.add(hl, tl);
  }
  const leftSignalMesh = new THREE.Mesh(cachedUnitBox!, cachedTurnAmberMat!);
  leftSignalMesh.position.set(spec.width * 0.44, tailY, -spec.length * 0.492);
  leftSignalMesh.scale.set(0.14, 0.10, 0.08);
  leftSignalMesh.visible = false;
  const rightSignalMesh = new THREE.Mesh(cachedUnitBox!, cachedTurnAmberMat!);
  rightSignalMesh.position.set(-spec.width * 0.44, tailY, -spec.length * 0.492);
  rightSignalMesh.scale.set(0.14, 0.10, 0.08);
  rightSignalMesh.visible = false;
  chassisGroup.add(leftSignalMesh, rightSignalMesh);

  const headlightBeam = new THREE.Mesh(cachedHeadlightBeamGeo!, cachedHeadlightBeamMat!);
  headlightBeam.position.set(0, 0.055, spec.length * 0.5 + 4.35);
  headlightBeam.visible = false;
  mesh.add(headlightBeam);

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (kind === 'police') {
    const barZ = (spec.roofFrontZ + spec.roofRearZ) * 0.5 * spec.length;
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.10, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xff1744 }),
    );
    left.position.set(-0.30, spec.height + 0.07, barZ);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.10, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x00b0ff }),
    );
    right.position.set(0.30, spec.height + 0.07, barZ);
    chassisGroup.add(left, right);
    policeStrobe = { left, right };
  } else if (kind === 'bus') {
    const route = new THREE.Mesh(cachedUnitBox!, cachedBusAmberMat!);
    route.position.set(0, spec.height - 0.28, spec.length * 0.49);
    route.scale.set(1.45, 0.22, 0.06);
    chassisGroup.add(route);
  }

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  const wheelBaseZ = spec.length * spec.wheelBaseFrac;
  const trackX = spec.width * 0.445;
  for (const sx of [-trackX, trackX]) {
    for (const sz of [-wheelBaseZ, wheelBaseZ]) {
      const wm = new THREE.Mesh(wheelGeo, cachedWheelMat!);
      wm.scale.set(spec.wheelW, spec.wheelR, spec.wheelR);
      wm.castShadow = true;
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
    driverMesh.position.set(0.36, spec.groundClear + 0.08, spec.cowlZ * spec.length * 0.4);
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
