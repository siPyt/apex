import * as THREE from 'three';
import {
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  getGroundHeightAt,
  isReservedCorridorBlock,
} from './worldLayout';
import type { DistrictBuildOutput } from './landmarksAndDistricts';
import {
  createBillboardCloudMaterial,
  createGroundContactShadowMaterial,
  createLightPoolDecalMaterial,
  createNeonSignMaterial,
  createPalmBarkMaterial,
} from './worldMaterials';

type ParkedVehicleKind = 'sedan' | 'muscle' | 'suv' | 'van' | 'police' | 'bus';

interface VehicleMetricSpec {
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

function getVehicleMetricSpec(kind: ParkedVehicleKind): VehicleMetricSpec {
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

/**
 * Evaluates longitudinal upper silhouette `yTop(zn)`, beltline `yBelt(zn)`, underbody `yBot(zn)`,
 * plan-view taper `planScale(zn)`, fender swell, and wheel-well arch cutout lift for `zn` in `[-0.5, +0.5]`.
 */
function sampleVehicleProfile(spec: VehicleMetricSpec, zn: number, kind: ParkedVehicleKind) {
  const halfW = spec.width * 0.5;
  const wheelZ = spec.wheelBaseFrac;
  const archHalfSpan = (spec.wheelR * 1.18) / spec.length;

  // Semicircular wheel-well arch cutout over front (+wheelZ) and rear (-wheelZ) axles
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

  // Plan-view aerodynamic corner rounding at front nose & rear bumper
  let planTaper = 1.0;
  if (zn > 0.34) {
    const t = (zn - 0.34) / 0.16;
    planTaper = 1.0 - t * t * (kind === 'bus' ? 0.08 : 0.22);
  } else if (zn < -0.36) {
    const t = (-0.36 - zn) / 0.14;
    planTaper = 1.0 - t * t * (kind === 'bus' ? 0.06 : 0.16);
  }

  // Lower valence approach/departure upward sweep at front & rear bumpers
  let yBot = spec.groundClear;
  if (zn > 0.38) {
    yBot += Math.pow((zn - 0.38) / 0.12, 1.8) * 0.11;
  } else if (zn < -0.38) {
    yBot += Math.pow((-0.38 - zn) / 0.12, 1.8) * 0.12;
  }

  // Swept beltline rising subtly from nose toward muscular rear haunch
  const beltSweep = (0.5 - zn) * (kind === 'bus' ? 0.02 : 0.09);
  let yBelt = spec.beltY + beltSweep;
  if (zn > spec.hoodStartZ) {
    const nt = (zn - spec.hoodStartZ) / (0.5 - spec.hoodStartZ);
    yBelt = THREE.MathUtils.lerp(yBelt, spec.groundClear + 0.42, nt * nt * (kind === 'bus' ? 0.2 : 0.82));
  } else if (zn < -0.43) {
    const rt = (-0.43 - zn) / 0.07;
    yBelt = THREE.MathUtils.lerp(yBelt, spec.groundClear + 0.48, rt * rt * (kind === 'bus' || kind === 'van' ? 0.15 : 0.65));
  }

  // Upper silhouette profile: front bumper -> grille -> sloped hood -> raked A-pillar -> arched roof -> C/D-pillar -> trunk/tailgate
  let yTop: number;
  let inCabinZone = false;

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
      inCabinZone = zn > -0.44 && zn < 0.46;
    }
  } else if (zn >= spec.hoodStartZ) {
    // Front fascia & rounded upper grille nose
    const t = (zn - spec.hoodStartZ) / (0.5 - spec.hoodStartZ);
    const hoodFrontY = spec.beltY - (kind === 'suv' || kind === 'van' ? 0.04 : 0.11);
    yTop = THREE.MathUtils.lerp(hoodFrontY, spec.groundClear + 0.36, Math.pow(t, 1.65));
  } else if (zn >= spec.cowlZ) {
    // Sloped aerodynamic hood from cowl down to grille header
    const t = (zn - spec.cowlZ) / Math.max(0.01, spec.hoodStartZ - spec.cowlZ);
    const hoodFrontY = spec.beltY - (kind === 'suv' || kind === 'van' ? 0.04 : 0.11);
    const cowlY = spec.beltY + 0.02;
    yTop = THREE.MathUtils.lerp(cowlY, hoodFrontY, Math.pow(t, 0.88)) + Math.sin(t * Math.PI) * 0.025;
  } else if (zn >= spec.roofFrontZ) {
    // Raked A-pillar windshield climb
    const t = smoothStep(spec.cowlZ, spec.roofFrontZ, zn);
    yTop = THREE.MathUtils.lerp(spec.beltY + 0.02, spec.height - 0.02, t);
    inCabinZone = true;
  } else if (zn >= spec.roofRearZ) {
    // Gently arched roof with subtle aerodynamic crown
    const mid = (spec.roofFrontZ + spec.roofRearZ) * 0.5;
    const span = Math.max(0.05, (spec.roofFrontZ - spec.roofRearZ) * 0.5);
    const u = (zn - mid) / span;
    yTop = spec.height - u * u * 0.025;
    inCabinZone = true;
  } else if (zn >= spec.deckZ) {
    // Raked C-pillar / fastback / SUV D-pillar backlight
    const t = smoothStep(spec.roofRearZ, spec.deckZ, zn);
    const deckEndH = kind === 'suv' || kind === 'van' ? spec.beltY + 0.08 : spec.beltY + 0.06;
    yTop = THREE.MathUtils.lerp(spec.height - 0.025, deckEndH, t);
    inCabinZone = true;
  } else {
    // Rear trunk decklid + subtle aero lip spoiler + rounded rear bumper wrap
    const t = (spec.deckZ - zn) / Math.max(0.02, 0.5 + spec.deckZ);
    const deckStartH = kind === 'suv' || kind === 'van' ? spec.beltY + 0.08 : spec.beltY + 0.06;
    const lipBoost = kind === 'muscle' || kind === 'sedan' ? Math.exp(-Math.pow((t - 0.62) * 5.5, 2)) * 0.035 : 0;
    if (t < 0.72) {
      yTop = THREE.MathUtils.lerp(deckStartH, deckStartH - 0.03, t / 0.72) + lipBoost;
    } else {
      const bt = (t - 0.72) / 0.28;
      yTop = THREE.MathUtils.lerp(deckStartH - 0.03, spec.groundClear + 0.44, bt * bt);
    }
  }

  yTop = Math.max(yTop, yBelt + 0.015);

  return {
    halfW: halfW * planTaper,
    archLift,
    archFlare,
    yBot,
    yBelt,
    yTop,
    inCabinZone,
  };
}

/**
 * Builds a true smooth-normal 3D lofted automotive body mesh (`28` longitudinal stations x `18` cross-section ring vertices)
 * with rounded bumpers, sloped crowned hood, flared muscular fenders, wheel-well arch cutouts, door character sculpt,
 * raked A-pillars, tumblehome-narrowed arched roof, and C/D-pillars!
 */
function buildSculptedVehicleGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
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

    const ring: Array<[number, number, number]> = [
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
    ];
    stationRings.push(ring);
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

  // Rear & Front cap center vertices
  const rearCenterIdx = numZ * RING;
  const rearY = (stationRings[0][0][1] + stationRings[0][9][1]) * 0.5;
  positions[vPtr++] = 0;
  positions[vPtr++] = rearY;
  positions[vPtr++] = stationRings[0][0][2] - 0.02;

  const frontCenterIdx = numZ * RING + 1;
  const frontY = (stationRings[numZ - 1][0][1] + stationRings[numZ - 1][9][1]) * 0.5;
  positions[vPtr++] = 0;
  positions[vPtr++] = frontY;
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
      // Verified outward-pointing winding (AD x AB)
      indices.push(a, d, b, b, d, c);
    }
  }

  // Rear cap (-Z normal) & Front cap (+Z normal)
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

/**
 * Builds the flush, raked dark-tinted sky-reflecting automotive glass cabin shell
 * (raked front windshield, side window daylight openings, and raked rear backlight)
 * seated flush onto `buildSculptedVehicleGeometry(kind)` while leaving painted A-pillars & roof cap exposed!
 */
function buildSculptedCabinGlassGeometry(kind: ParkedVehicleKind): THREE.BufferGeometry {
  const spec = getVehicleMetricSpec(kind);
  const zStart = kind === 'bus' ? -0.45 : spec.deckZ + 0.012;
  const zEnd = kind === 'bus' ? 0.475 : spec.cowlZ - 0.008;

  const positions: number[] = [];
  const indices: number[] = [];

  // 1) Side window wrap-around glass ribbons (left & right flush curved side glass between beltline and roof rail)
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

      const yBotG = p.yBelt + 0.028;
      const yTopG = Math.max(yBotG + 0.04, THREE.MathUtils.lerp(p.yBelt, p.yTop, 0.84) - 0.025);
      const xBot = side * THREE.MathUtils.lerp(wBelt, wUpper, 0.08);
      const xTop = side * THREE.MathUtils.lerp(wBelt, wUpper, 0.88);

      positions.push(xBot, yBotG, z);
      positions.push(xTop, yTopG, z);
    }
    for (let i = 0; i < sideSteps; i++) {
      const a = baseV + i * 2;
      const b = baseV + (i + 1) * 2;
      const c = b + 1;
      const d = a + 1;
      if (side > 0) {
        indices.push(a, d, b, b, d, c);
      } else {
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  // 2) Flush Raked Front Windshield (framed by painted left & right A-pillars!)
  const wsCols = 8;
  const wsRows = 6;
  const wsBase = positions.length / 3;
  const wsZ0 = kind === 'bus' ? 0.435 : spec.roofFrontZ + 0.015;
  const wsZ1 = zEnd;
  for (let r = 0; r <= wsRows; r++) {
    const vr = r / wsRows;
    const zn = THREE.MathUtils.lerp(wsZ0, wsZ1, vr);
    const z = zn * spec.length + 0.012;
    const p = sampleVehicleProfile(spec, zn, kind);
    const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
    const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
    const wSpan = THREE.MathUtils.lerp(p.halfW * 0.82, p.halfW * spec.tumblehome * 0.82, cabinBlend);
    const yRow = p.yTop + 0.012;
    for (let c = 0; c <= wsCols; c++) {
      const u = (c / wsCols) * 2 - 1;
      const archDrop = u * u * 0.018;
      const zCurve = (1 - u * u) * 0.035;
      positions.push(u * wSpan, yRow - archDrop, z + zCurve);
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

  // 3) Flush Raked Rear Backlight / Tailgate Window (framed by painted C/D-pillars!)
  if (kind !== 'van') {
    const rwBase = positions.length / 3;
    const rwZ0 = zStart;
    const rwZ1 = kind === 'bus' ? -0.43 : spec.roofRearZ - 0.015;
    for (let r = 0; r <= wsRows; r++) {
      const vr = r / wsRows;
      const zn = THREE.MathUtils.lerp(rwZ0, rwZ1, vr);
      const z = zn * spec.length - 0.012;
      const p = sampleVehicleProfile(spec, zn, kind);
      const cabinRise = Math.max(0.01, p.yTop - p.yBelt);
      const cabinBlend = smoothStep(0.03, 0.32, cabinRise);
      const wSpan = THREE.MathUtils.lerp(p.halfW * 0.78, p.halfW * spec.tumblehome * 0.80, cabinBlend);
      const yRow = p.yTop + 0.012;
      for (let c = 0; c <= wsCols; c++) {
        const u = (c / wsCols) * 2 - 1;
        const archDrop = u * u * 0.016;
        const zCurve = -(1 - u * u) * 0.03;
        positions.push(u * wSpan, yRow - archDrop, z + zCurve);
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

/**
 * Builds a unit-scale (`radius = 1`, `width = 1` along X) sculpted tire + 5-spoke metallic silver alloy rim geometry
 * using vertex colors so ALL wheels in the city render with rounded rubber shoulders & recessed alloy spokes in 1 draw call!
 */
function buildSculptedWheelGeometry(): THREE.BufferGeometry {
  const segs = 20;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushVert = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(x, y, z);
    colors.push(r, g, b);
    return positions.length / 3 - 1;
  };

  // Profile stations from inner sidewall (-0.5) -> tread -> rounded outer sidewall -> alloy rim flange -> recessed barrel -> hub
  // Symmetric on BOTH -X and +X faces so left & right wheels both display full 5-spoke alloy rims outward!
  const profile: Array<[number, number, [number, number, number]]> = [
    [-0.36, 0.62, [0.72, 0.75, 0.80]], // -X alloy rim flange
    [-0.46, 0.72, [0.10, 0.11, 0.12]], // -X sidewall mid
    [-0.50, 0.88, [0.09, 0.095, 0.11]], // -X rounded tire shoulder
    [-0.38, 1.00, [0.07, 0.075, 0.085]], // -X tread edge
    [0.38, 1.00, [0.07, 0.075, 0.085]], // +X tread edge
    [0.50, 0.88, [0.09, 0.095, 0.11]], // +X rounded tire shoulder
    [0.46, 0.72, [0.10, 0.11, 0.12]], // +X sidewall mid
    [0.36, 0.62, [0.72, 0.75, 0.80]], // +X alloy rim flange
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

  // Recessed dark brake rotor disc + 5 sculpted silver alloy spokes on BOTH wheel faces (-X and +X)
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
      if (side > 0) {
        indices.push(centerIdx, ringStart + s, ringStart + sNext);
      } else {
        indices.push(centerIdx, ringStart + sNext, ringStart + s);
      }
    }

    // 5 Raised Metallic Alloy Spokes + Center Hub Cap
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
      if (side > 0) {
        indices.push(i0, i2, i1, i0, i3, i2);
      } else {
        indices.push(i0, i1, i2, i0, i2, i3);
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

const PALM_CROWN_OFFSET_X = 0.34;
const PALM_TRUNK_HEIGHT = 8.8;

/**
 * Builds a gracefully curved, tapered tropical palm trunk with horizontal leaf-scar ring undulations
 * and swollen root base (`y = 0 -> 8.8m`, top crownshaft centered at `(PALM_CROWN_OFFSET_X, 8.8, 0)`).
 */
function buildCurvedPalmTrunkGeometry(): THREE.BufferGeometry {
  const radialSegs = 10;
  const heightSegs = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let yIdx = 0; yIdx <= heightSegs; yIdx++) {
    const v = yIdx / heightSegs;
    const y = v * PALM_TRUNK_HEIGHT;
    // Graceful coastal bow peaking mid-trunk and rising smoothly into upright crownshaft
    const centerX = Math.sin(v * Math.PI * 0.72) * 0.44;
    const centerZ = Math.sin(v * Math.PI) * 0.12;
    const rootFlare = Math.exp(-v * 11.0) * 0.12;
    const ringRipple = v < 0.85 ? 1.0 + 0.038 * Math.sin(v * 92.0) : 1.02;
    const radius = (THREE.MathUtils.lerp(0.28, 0.135, Math.pow(v, 0.75)) + rootFlare) * ringRipple;

    for (let rIdx = 0; rIdx <= radialSegs; rIdx++) {
      const u = rIdx / radialSegs;
      const ang = u * Math.PI * 2;
      positions.push(centerX + Math.cos(ang) * radius, y, centerZ + Math.sin(ang) * radius);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let yIdx = 0; yIdx < heightSegs; yIdx++) {
    for (let rIdx = 0; rIdx < radialSegs; rIdx++) {
      const a = yIdx * stride + rIdx;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lush 16-frond multi-tier botanical tropical palm canopy with V-folded rachis ribs,
 * serrated pinnate leaflet silhouettes, clustered coconuts, and vertex-colored olive-to-sunlit-emerald gradients!
 */
function buildPalmCanopyGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const tiers = [
    { count: 5, len: 3.15, lift: 1.35, droop: 0.92, width: 0.84, rotOff: 0.15, tipWarm: 0.12 },
    { count: 6, len: 4.15, lift: 0.88, droop: 1.65, width: 1.02, rotOff: 0.52, tipWarm: 0.22 },
    { count: 5, len: 3.75, lift: 0.36, droop: 2.15, width: 0.92, rotOff: 0.95, tipWarm: 0.45 },
  ];

  const stemCol = new THREE.Color(0x28401e);
  const midEmerald = new THREE.Color(0x3a6e2b);
  const sunlitTip = new THREE.Color(0x6d9138);
  const dryBronzeTip = new THREE.Color(0x7a6c32);
  const tmpCol = new THREE.Color();

  const segsAlong = 12;
  for (const tier of tiers) {
    for (let f = 0; f < tier.count; f++) {
      const angle = (f / tier.count) * Math.PI * 2 + tier.rotOff;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const baseV = positions.length / 3;

      // 3-column V-folded frond strip (left leaflet edge, central raised rachis spine, right leaflet edge)
      for (let s = 0; s <= segsAlong; s++) {
        const t = s / segsAlong;
        const outR = t * tier.len * 0.88;
        const spineY = Math.sin(t * Math.PI * 0.72) * tier.lift - t * t * tier.droop;
        // Serrated pinnate leaflet sawtooth modulation along outer edges
        const serration = s > 0 && s < segsAlong ? (s % 2 === 0 ? 1.08 : 0.74) : 0.1;
        const halfSpan = Math.sin(Math.pow(t, 0.78) * Math.PI) * tier.width * 0.5 * serration;
        const leafletDroop = halfSpan * 0.36;

        // Olive stem -> rich emerald belly -> sunlit golden-emerald / weathered bronze frond tips
        if (t < 0.45) {
          tmpCol.copy(stemCol).lerp(midEmerald, t / 0.45);
        } else {
          const tipTarget = tier.tipWarm > 0.35 ? dryBronzeTip : sunlitTip;
          tmpCol.copy(midEmerald).lerp(tipTarget, (t - 0.45) / 0.55);
        }

        for (const col of [-1, 0, 1]) {
          const lat = col * halfSpan;
          const wx = cosA * outR - sinA * lat;
          const wz = sinA * outR + cosA * lat;
          const wy = spineY - Math.abs(col) * leafletDroop;
          const shade = col === 0 ? 1.12 : 0.94;
          positions.push(wx, wy, wz);
          colors.push(
            Math.min(1, tmpCol.r * shade),
            Math.min(1, tmpCol.g * shade),
            Math.min(1, tmpCol.b * shade),
          );
        }
      }

      for (let s = 0; s < segsAlong; s++) {
        const r0 = baseV + s * 3;
        const r1 = r0 + 3;
        // Left V-wing & Right V-wing
        indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
        indices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
      }
    }
  }

  // Clustered golden-brown coconuts nestled beneath the crown fronds
  const cocoGeo = new THREE.SphereGeometry(0.14, 6, 5);
  for (let c = 0; c < 5; c++) {
    const ca = (c / 5) * Math.PI * 2;
    const cx = Math.cos(ca) * 0.22;
    const cz = Math.sin(ca) * 0.22;
    const cy = -0.14 - (c % 2) * 0.08;
    const cBase = positions.length / 3;
    const pAttr = cocoGeo.attributes.position;
    for (let k = 0; k < pAttr.count; k++) {
      positions.push(pAttr.getX(k) + cx, pAttr.getY(k) + cy, pAttr.getZ(k) + cz);
      colors.push(0.36, 0.27, 0.14);
    }
    const cIdx = cocoGeo.getIndex();
    if (cIdx) {
      for (let k = 0; k < cIdx.count; k++) {
        indices.push(cIdx.getX(k) + cBase);
      }
    }
  }
  cocoGeo.dispose();

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  out.setIndex(indices);
  out.computeVertexNormals();
  return out;
}

interface ParkedVehiclePlacement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  kind: ParkedVehicleKind;
  color: THREE.Color;
}

export function buildStreetPropsAndAtmosphere(
  scene: THREE.Scene,
  texLoader: THREE.TextureLoader,
  districtOut: DistrictBuildOutput,
  rand: () => number,
): THREE.Group {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ============================================================================
  // 1. SCULPTED 3D AUTOMOTIVE STREET VEHICLES + FLUSH SKY-REFLECTIVE GLASS + AO!
  // ============================================================================
  // Photorealistic GTA 6 metallic clearcoat automotive paint finishes (zero cartoon toy colors!)
  const carPaintPalette = [
    new THREE.Color(0x111317), // Obsidian Black Metallic
    new THREE.Color(0x2c3138), // Grigio Gunmetal Metallic
    new THREE.Color(0x9097a0), // Liquid Iridium Silver
    new THREE.Color(0xe6e8ec), // Pearl Bianco White
    new THREE.Color(0x12233d), // Midnight Sapphire Metallic
    new THREE.Color(0x5e121a), // Dark Crimson Rubino Metallic
    new THREE.Color(0x7c756b), // Champagne Pewter Metallic
    new THREE.Color(0x142c23), // Deep Forest Racing Metallic
    new THREE.Color(0x3a4754), // Coastal Slate Metallic
  ];

  const vehiclePlacements: ParkedVehiclePlacement[] = [];

  // Hero-scale sculpted showcase vehicles right around player spawn (0, 0, 16) in realistic metallic clearcoat finishes!
  const heroScaleShowcase: Array<[number, number, number, ParkedVehicleKind, number]> = [
    [11.35, 14, 0, 'suv', 0x111317],         // Obsidian Black Luxury SUV right beside 1.88m hero
    [-11.35, 18, Math.PI, 'bus', 0xdde2e8],  // Pearl-Silver & Slate Metro Transit Coach across the street
    [11.35, 25, 0, 'police', 0x12161f],      // Leonida PD Black-and-White Interceptor Cruiser
    [-11.35, -14, Math.PI, 'van', 0xe6e8ec], // Pearl White Commercial Sprinter Van
    [11.35, -12, 0, 'muscle', 0x5e121a],     // Deep Crimson Metallic Widebody Fastback Muscle Car
    [11.35, -26, 0, 'sedan', 0x9097a0],      // Liquid Silver Executive Sport Sedan
    [24, 11.35, Math.PI / 2, 'suv', 0x12233d],
    [-24, -11.35, -Math.PI / 2, 'sedan', 0x2c3138],
  ];
  for (const [vx, vz, rot, kind, hex] of heroScaleShowcase) {
    vehiclePlacements.push({ x: vx, y: 0, z: vz, rotY: rot, kind, color: new THREE.Color(hex) });
  }

  const pickKind = (r: number, isOceanDr: boolean): ParkedVehicleKind => {
    if (isOceanDr) {
      if (r < 0.30) return 'muscle';
      if (r < 0.62) return 'suv';
      if (r < 0.86) return 'sedan';
      if (r < 0.94) return 'police';
      return 'bus';
    }
    if (r < 0.34) return 'sedan';
    if (r < 0.64) return 'suv';
    if (r < 0.78) return 'muscle';
    if (r < 0.90) return 'van';
    if (r < 0.96) return 'police';
    return 'bus';
  };

  // Curbside parallel-parked vehicles along major North-South avenues
  for (const ax of [-1600, -1440, -1280, -800, -640, -480, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const isOceanDr = ax >= 240;
    const zMin = Math.abs(ax) <= 320 ? -1360 : -880;
    const zMax = Math.abs(ax) <= 320 ? 880 : 720;
    const step = Math.abs(ax) <= 320 ? 54 : 92;

    for (let z = zMin; z <= zMax; z += step) {
      if (Math.abs(z % 80) < 20) continue;
      if (ax === 0 && Math.abs(z) < 34) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      if (rand() < 0.38) continue;

      const side = rand() > 0.5 ? 1 : -1;
      const kind = pickKind(rand(), isOceanDr);
      vehiclePlacements.push({
        x: ax + side * 11.35,
        y: 0,
        z,
        rotY: side > 0 ? 0 : Math.PI,
        kind,
        color:
          kind === 'police'
            ? new THREE.Color(0x11151e)
            : kind === 'bus'
              ? new THREE.Color(0xd8dee6)
              : carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
      });
    }
  }

  // Star Island & Vice Beach East curbside SUVs / Muscle Cars / Sedans
  for (const ax of [880, 1120, 1360, 1840, 2240]) {
    for (let z = -680; z <= 680; z += 95) {
      if (Math.abs(z % 80) < 22 || Math.abs(z - 360) < 35) continue;
      const kind = pickKind(rand(), true);
      if (kind === 'bus') continue;
      vehiclePlacements.push({
        x: ax + 11.35,
        y: 0,
        z,
        rotY: 0,
        kind,
        color: carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
      });
    }
  }

  // Suburban Driveway SUVs, Sedans & Vans
  for (let i = 0; i < Math.min(95, districtOut.suburbanDriveways.length); i++) {
    const dw = districtOut.suburbanDriveways[i];
    const r = rand();
    const kind: ParkedVehicleKind = r < 0.45 ? 'suv' : r < 0.8 ? 'sedan' : 'van';
    vehiclePlacements.push({
      x: dw.x,
      y: 0.05,
      z: dw.z,
      rotY: dw.rotY,
      kind,
      color: carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
    });
  }

  interface BoxEntry {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    color?: THREE.Color;
  }

  interface ContactShadowEntry {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    rotY: number;
  }

  const allKinds: ParkedVehicleKind[] = ['sedan', 'muscle', 'suv', 'van', 'police', 'bus'];
  const byKind: Record<ParkedVehicleKind, ParkedVehiclePlacement[]> = {
    sedan: [],
    muscle: [],
    suv: [],
    van: [],
    police: [],
    bus: [],
  };
  for (const vp of vehiclePlacements) {
    byKind[vp.kind].push(vp);
  }

  // Shared automotive clearcoat paint & mirror-crisp raked dark-tinted windshield glass materials!
  const automotivePaintMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.80,
    roughness: 0.13,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.25,
  });

  const automotiveGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x090f16,
    metalness: 0.15,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.38,
  });

  // Spawn 1 sculpted body InstancedMesh + 1 flush raked glass InstancedMesh per vehicle class
  for (const kind of allKinds) {
    const list = byKind[kind];
    if (list.length === 0) continue;

    const bodyGeo = buildSculptedVehicleGeometry(kind);
    const glassGeo = buildSculptedCabinGlassGeometry(kind);

    const bodyInst = new THREE.InstancedMesh(bodyGeo, automotivePaintMat, list.length);
    bodyInst.castShadow = true;
    bodyInst.receiveShadow = true;

    const glassInst = new THREE.InstancedMesh(glassGeo, automotiveGlassMat, list.length);
    glassInst.castShadow = false;
    glassInst.receiveShadow = true;

    list.forEach((vp, idx) => {
      dummy.position.set(vp.x, vp.y, vp.z);
      dummy.rotation.set(0, vp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);
      bodyInst.setColorAt(idx, vp.color);
      glassInst.setMatrixAt(idx, dummy.matrix);
    });
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    scene.add(bodyInst, glassInst);
  }

  const wheelEntries: Array<{ x: number; y: number; z: number; r: number; w: number; rotY: number }> = [];
  const trimBoxes: BoxEntry[] = []; // Grilles, side mirrors, underbody wheel-well shadow blocks, VCPD white doors, bus stripe
  const lightBoxes: BoxEntry[] = [];
  const contactShadows: ContactShadowEntry[] = [];

  const whiteCol = new THREE.Color(0xebedf0);
  const darkGrilleCol = new THREE.Color(0x0c0d10);
  const busStripeCol = new THREE.Color(0x1d4e78);
  const headCol = new THREE.Color(0xfff5d6);
  const tailCol = new THREE.Color(0xd9142b);
  const policeBlue = new THREE.Color(0x0088ff);
  const busAmber = new THREE.Color(0xf5a623);

  const localOffset = (vx: number, vz: number, rotY: number, ox: number, oz: number): [number, number] => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    return [vx + ox * cos + oz * sin, vz - ox * sin + oz * cos];
  };

  for (const vp of vehiclePlacements) {
    const spec = getVehicleMetricSpec(vp.kind);
    const width = spec.width;
    const length = spec.length;
    const wheelR = spec.wheelR;

    // Soft radial Ground-Contact AO Shadow quad under EVERY parked vehicle!
    contactShadows.push({
      x: vp.x,
      y: vp.y + 0.025,
      z: vp.z,
      w: width * 1.26,
      d: length * 1.13,
      rotY: vp.rotY,
    });

    // Dark matte wheel-well inner liner / chassis block so zero bright gaps appear behind tires
    trimBoxes.push({
      x: vp.x,
      y: vp.y + wheelR * 0.92,
      z: vp.z,
      w: width * 0.78,
      h: wheelR * 1.05,
      d: length * 0.80,
      rotY: vp.rotY,
      color: darkGrilleCol,
    });

    // Recessed dark front radiator grille + lower rear diffuser trim
    const [gx, gz] = localOffset(vp.x, vp.z, vp.rotY, 0, length * 0.492);
    trimBoxes.push({
      x: gx,
      y: vp.y + spec.groundClear + 0.24,
      z: gz,
      w: width * 0.56,
      h: vp.kind === 'suv' ? 0.34 : 0.22,
      d: 0.06,
      rotY: vp.rotY,
      color: darkGrilleCol,
    });

    // Sculpted Left & Right Aerodynamic Side Mirrors at A-pillar base
    if (vp.kind !== 'bus') {
      const mirrorZ = spec.cowlZ * length - 0.12;
      for (const side of [-1, 1]) {
        const [mx, mz] = localOffset(vp.x, vp.z, vp.rotY, side * (width * 0.50), mirrorZ);
        trimBoxes.push({
          x: mx,
          y: vp.y + spec.beltY + 0.06,
          z: mz,
          w: 0.16,
          h: 0.10,
          d: 0.18,
          rotY: vp.rotY,
          color: vp.color,
        });
      }
    }

    // Authentic VCPD White Contrast Doors / Push-Bar or Transit Coach Slate Belt Stripe
    if (vp.kind === 'police') {
      trimBoxes.push({
        x: vp.x,
        y: vp.y + spec.beltY * 0.68,
        z: vp.z - 0.08,
        w: width * 0.985,
        h: 0.44,
        d: 1.85,
        rotY: vp.rotY,
        color: whiteCol,
      });
    } else if (vp.kind === 'bus') {
      trimBoxes.push({
        x: vp.x,
        y: vp.y + 1.18,
        z: vp.z,
        w: width * 0.995,
        h: 0.42,
        d: length * 0.94,
        rotY: vp.rotY,
        color: busStripeCol,
      });
    }

    // 4 Sculpted 5-Spoke Alloy Wheels tucked cleanly into the flared wheel-well arches
    const wheelBaseZ = length * spec.wheelBaseFrac;
    const trackX = width * 0.445;
    for (const sx of [-trackX, trackX]) {
      for (const sz of [-wheelBaseZ, wheelBaseZ]) {
        const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, sx, sz);
        wheelEntries.push({
          x: wx,
          y: vp.y + wheelR,
          z: wz,
          r: wheelR,
          w: spec.wheelW,
          rotY: vp.rotY,
        });
      }
    }

    // Wrap-Around Projector Headlights & Sleek Crimson LED Taillights
    const headY = vp.y + (vp.kind === 'suv' || vp.kind === 'van' ? 0.88 : vp.kind === 'bus' ? 0.92 : 0.68);
    const tailY = vp.y + (vp.kind === 'suv' || vp.kind === 'van' ? 1.02 : vp.kind === 'bus' ? 1.05 : 0.82);
    for (const lxOff of [-width * 0.34, width * 0.34]) {
      const [hx, hz] = localOffset(vp.x, vp.z, vp.rotY, lxOff, length * 0.488);
      lightBoxes.push({
        x: hx,
        y: headY,
        z: hz,
        w: 0.34,
        h: 0.11,
        d: 0.08,
        rotY: vp.rotY,
        color: headCol,
      });
      const [tx, tz] = localOffset(vp.x, vp.z, vp.rotY, lxOff, -length * 0.49);
      lightBoxes.push({
        x: tx,
        y: tailY,
        z: tz,
        w: 0.38,
        h: 0.11,
        d: 0.08,
        rotY: vp.rotY,
        color: tailCol,
      });
    }

    // Low-Profile Aerodynamic Police LED Lightbar or Transit Coach Route Matrix
    if (vp.kind === 'police') {
      const barZ = (spec.roofFrontZ + spec.roofRearZ) * 0.5 * length;
      const [plx, plz] = localOffset(vp.x, vp.z, vp.rotY, -0.30, barZ);
      const [prx, prz] = localOffset(vp.x, vp.z, vp.rotY, 0.30, barZ);
      lightBoxes.push({
        x: plx,
        y: vp.y + spec.height + 0.06,
        z: plz,
        w: 0.48,
        h: 0.08,
        d: 0.22,
        rotY: vp.rotY,
        color: tailCol,
      });
      lightBoxes.push({
        x: prx,
        y: vp.y + spec.height + 0.06,
        z: prz,
        w: 0.48,
        h: 0.08,
        d: 0.22,
        rotY: vp.rotY,
        color: policeBlue,
      });
    } else if (vp.kind === 'bus') {
      const [bhx, bhz] = localOffset(vp.x, vp.z, vp.rotY, 0, length * 0.49);
      lightBoxes.push({
        x: bhx,
        y: vp.y + spec.height - 0.28,
        z: bhz,
        w: 1.45,
        h: 0.22,
        d: 0.06,
        rotY: vp.rotY,
        color: busAmber,
      });
    }
  }

  const vehicleWheelInst = new THREE.InstancedMesh(
    buildSculptedWheelGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.48,
    }),
    wheelEntries.length,
  );
  vehicleWheelInst.castShadow = true;
  wheelEntries.forEach((w, idx) => {
    dummy.position.set(w.x, w.y, w.z);
    dummy.rotation.set(0, w.rotY, 0);
    dummy.scale.set(w.w, w.r, w.r);
    dummy.updateMatrix();
    vehicleWheelInst.setMatrixAt(idx, dummy.matrix);
  });

  const vehicleTrimInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.35 }),
    trimBoxes.length,
  );
  trimBoxes.forEach((tb, idx) => {
    dummy.position.set(tb.x, tb.y, tb.z);
    dummy.rotation.set(0, tb.rotY, 0);
    dummy.scale.set(tb.w, tb.h, tb.d);
    dummy.updateMatrix();
    vehicleTrimInst.setMatrixAt(idx, dummy.matrix);
    if (tb.color) vehicleTrimInst.setColorAt(idx, tb.color);
  });
  if (vehicleTrimInst.instanceColor) vehicleTrimInst.instanceColor.needsUpdate = true;

  const vehicleLightInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lightBoxes.length,
  );
  lightBoxes.forEach((lb, idx) => {
    dummy.position.set(lb.x, lb.y, lb.z);
    dummy.rotation.set(0, lb.rotY, 0);
    dummy.scale.set(lb.w, lb.h, lb.d);
    dummy.updateMatrix();
    vehicleLightInst.setMatrixAt(idx, dummy.matrix);
    if (lb.color) vehicleLightInst.setColorAt(idx, lb.color);
  });
  if (vehicleLightInst.instanceColor) vehicleLightInst.instanceColor.needsUpdate = true;

  scene.add(vehicleWheelInst, vehicleTrimInst, vehicleLightInst);

  // ============================================================================
  // 2. HUMAN-SCALE SIDEWALK FURNITURE, BUS SHELTERS, AWNINGS & LIFEGUARD TOWERS
  // ============================================================================
  const solidProps: BoxEntry[] = [];
  const shelterGlassBoxes: BoxEntry[] = [];

  // Realistic sun-weathered architectural canvas awnings (replaces neon magenta/purple)
  const awningPalette = [
    new THREE.Color(0x1d3b2c), // Architectural Hunter Green
    new THREE.Color(0x5e1f24), // Deep Bordeaux Canvas
    new THREE.Color(0x1c2d40), // Coastal Navy Canvas
    new THREE.Color(0x27292d), // Brushed Charcoal
    new THREE.Color(0x7c3b28), // Weathered Terracotta
    new THREE.Color(0xd2c9ba), // Natural Sunbrella Linen
  ];
  const benchWoodCol = new THREE.Color(0x6e4a32);
  const binTealCol = new THREE.Color(0x243b38);
  const hydrantYellowCol = new THREE.Color(0xc9971c);
  const shelterDarkCol = new THREE.Color(0x1f2328);

  for (const sb of districtOut.storefrontAnchorBlocks) {
    const awCol = awningPalette[Math.floor(rand() * awningPalette.length)];
    solidProps.push({
      x: sb.x - sb.halfW - 0.9,
      y: 3.1,
      z: sb.z,
      w: 1.85,
      h: 0.38,
      d: sb.halfD * 1.45,
      rotY: 0,
      color: awCol,
    });
    solidProps.push({
      x: sb.x + sb.halfW + 0.9,
      y: 3.1,
      z: sb.z,
      w: 1.85,
      h: 0.38,
      d: sb.halfD * 1.45,
      rotY: 0,
      color: awningPalette[Math.floor(rand() * awningPalette.length)],
    });
  }

  for (const ax of [-800, -480, -240, -160, -80, 0, 80, 160, 240, 320]) {
    for (let bz = -840; bz <= 840; bz += 80) {
      if (isReservedCorridorBlock(ax, bz)) continue;

      // Fire hydrant + ground AO
      solidProps.push({
        x: ax + 13.8,
        y: 0.41,
        z: bz + 21,
        w: 0.32,
        h: 0.82,
        d: 0.32,
        rotY: 0,
        color: hydrantYellowCol,
      });

      // Municipal trash bin + sidewalk bench + ground contact shadows
      solidProps.push({
        x: ax - 14.3,
        y: 0.54,
        z: bz - 16,
        w: 0.56,
        h: 1.08,
        d: 0.56,
        rotY: 0,
        color: binTealCol,
      });
      contactShadows.push({ x: ax - 14.3, y: 0.025, z: bz - 16, w: 0.95, d: 0.95, rotY: 0 });

      solidProps.push({
        x: ax - 16.4,
        y: 0.42,
        z: bz,
        w: 0.65,
        h: 0.84,
        d: 1.95,
        rotY: 0,
        color: benchWoodCol,
      });
      contactShadows.push({ x: ax - 16.4, y: 0.025, z: bz, w: 1.15, d: 2.35, rotY: 0 });

      // Glass Transit Bus Shelter + Ground-Contact AO Shadow Quad!
      if (Math.abs(bz % 160) === 40 || (ax === 0 && bz === 40)) {
        const sx = ax - 15.2;
        const sz = bz - 18;
        contactShadows.push({ x: sx - 0.15, y: 0.025, z: sz, w: 2.45, d: 5.05, rotY: 0 });

        solidProps.push({
          x: sx,
          y: 2.52,
          z: sz,
          w: 1.65,
          h: 0.14,
          d: 4.3,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx - 0.68,
          y: 1.26,
          z: sz - 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx - 0.68,
          y: 1.26,
          z: sz + 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx - 0.35,
          y: 0.44,
          z: sz,
          w: 0.52,
          h: 0.48,
          d: 2.6,
          rotY: 0,
          color: benchWoodCol,
        });
        shelterGlassBoxes.push({
          x: sx - 0.68,
          y: 1.32,
          z: sz,
          w: 0.06,
          h: 2.25,
          d: 3.9,
          rotY: 0,
        });
      }
    }
  }

  // Sun-bleached Miami Beach Wooden Lifeguard Towers on the Sand
  const lifeguardColors = [
    new THREE.Color(0xc96a6b), // Sun-Washed Coral Rose
    new THREE.Color(0x52969c), // Weathered Seafoam Teal
    new THREE.Color(0xd4a44c), // Coastal Ochre Yellow
    new THREE.Color(0x6b8299), // Atlantic Slate Blue
    new THREE.Color(0x6e8c69), // Key Lime Sage
    new THREE.Color(0xc97b53), // Sun-Baked Terracotta
  ];
  const timberCol = new THREE.Color(0x8c6749);

  const addLifeguardTower = (lx: number, lz: number, col: THREE.Color) => {
    solidProps.push({ x: lx, y: 0.88, z: lz, w: 2.8, h: 1.75, d: 2.8, rotY: 0.12, color: timberCol });
    solidProps.push({ x: lx, y: 1.82, z: lz, w: 3.8, h: 0.18, d: 3.8, rotY: 0.12, color: timberCol });
    solidProps.push({ x: lx, y: 2.98, z: lz, w: 2.75, h: 2.15, d: 2.75, rotY: 0.12, color: col });
    solidProps.push({ x: lx, y: 4.22, z: lz, w: 3.95, h: 0.36, d: 3.95, rotY: 0.12, color: whiteCol });
    solidProps.push({ x: lx - 2.3, y: 0.9, z: lz, w: 2.4, h: 0.2, d: 1.2, rotY: 0.12, color: timberCol });
  };

  let lgCount = 0;
  for (let lz = -1680; lz <= 480; lz += 135) {
    addLifeguardTower(398, lz, lifeguardColors[lgCount++ % lifeguardColors.length]);
  }
  for (let lz = -1200; lz <= 1080; lz += 210) {
    addLifeguardTower(2428, lz, lifeguardColors[lgCount++ % lifeguardColors.length]);
  }

  const solidPropInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.08 }),
    solidProps.length,
  );
  solidPropInst.castShadow = true;
  solidPropInst.receiveShadow = true;
  solidProps.forEach((sp, idx) => {
    dummy.position.set(sp.x, sp.y, sp.z);
    dummy.rotation.set(0, sp.rotY, 0);
    dummy.scale.set(sp.w, sp.h, sp.d);
    dummy.updateMatrix();
    solidPropInst.setMatrixAt(idx, dummy.matrix);
    if (sp.color) solidPropInst.setColorAt(idx, sp.color);
  });
  if (solidPropInst.instanceColor) solidPropInst.instanceColor.needsUpdate = true;
  scene.add(solidPropInst);

  if (shelterGlassBoxes.length > 0) {
    const shelterGlassInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshPhysicalMaterial({
        color: 0x0f1c26,
        roughness: 0.05,
        metalness: 0.15,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.55,
      }),
      shelterGlassBoxes.length,
    );
    shelterGlassBoxes.forEach((gb, idx) => {
      dummy.position.set(gb.x, gb.y, gb.z);
      dummy.rotation.set(0, gb.rotY, 0);
      dummy.scale.set(gb.w, gb.h, gb.d);
      dummy.updateMatrix();
      shelterGlassInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(shelterGlassInst);
  }

  // Render ALL Vehicle & Sidewalk Shelter Ground-Contact AO Shadow Quads in 1 Draw Call!
  const aoQuadGeo = new THREE.PlaneGeometry(1, 1);
  aoQuadGeo.rotateX(-Math.PI / 2);
  const contactAOInst = new THREE.InstancedMesh(
    aoQuadGeo,
    createGroundContactShadowMaterial('vehicle'),
    contactShadows.length,
  );
  contactShadows.forEach((cs, idx) => {
    dummy.position.set(cs.x, cs.y, cs.z);
    dummy.rotation.set(0, cs.rotY, 0);
    dummy.scale.set(cs.w, 1, cs.d);
    dummy.updateMatrix();
    contactAOInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(contactAOInst);

  // Sidewalk Café Patio Umbrellas & Resort Beach Umbrellas (Natural Sunbrella Canvas Colors)
  const umbrellaSpots: Array<[number, number, number, THREE.Color]> = [];
  const umbColors = [
    new THREE.Color(0xebe4d6), // Natural Cream Linen
    new THREE.Color(0x1f3a5c), // Resort Navy
    new THREE.Color(0xb04836), // Terracotta Coral
    new THREE.Color(0x3f6658), // Coastal Sea-Sage
    new THREE.Color(0xc49332), // Sun-Washed Ochre
    new THREE.Color(0xdad3c5), // Warm Sand Canvas
  ];

  for (let u = 0; u < 180; u++) {
    const bz = -1640 + u * 12.2;
    if (bz > 520 && bz < 1200) continue;
    umbrellaSpots.push([372 + (u % 3) * 14, 2.25, bz, umbColors[u % umbColors.length]]);
  }
  for (let u = 0; u < 80; u++) {
    umbrellaSpots.push([2408 + (u % 2) * 14, 2.25, -1200 + u * 30, umbColors[u % umbColors.length]]);
  }
  for (let cz = -960; cz <= 480; cz += 28) {
    if (Math.abs(cz % 80) < 16) continue;
    umbrellaSpots.push([299.5, 2.35, cz, umbColors[Math.abs(cz) % umbColors.length]]);
    if (Math.abs(cz) <= 360) {
      umbrellaSpots.push([18.2, 2.35, cz, umbColors[(Math.abs(cz) + 2) % umbColors.length]]);
    }
  }

  const umbInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.05, 0.72, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02 }),
    umbrellaSpots.length,
  );
  const tablePoleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.52, 0.40, 0.78, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8d3c9, roughness: 0.55 }),
    umbrellaSpots.length,
  );
  umbrellaSpots.forEach(([ux, uy, uz, uCol], idx) => {
    dummy.position.set(ux, uy, uz);
    dummy.rotation.set(0.04, idx * 0.7, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    umbInst.setMatrixAt(idx, dummy.matrix);
    umbInst.setColorAt(idx, uCol);

    dummy.position.set(ux, 0.4, uz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tablePoleInst.setMatrixAt(idx, dummy.matrix);
  });
  if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
  scene.add(umbInst, tablePoleInst);

  // ============================================================================
  // 3. BOTANICAL CURVED & RINGED TROPICAL ROYAL / COCONUT PALMS ACROSS DISTRICTS
  // ============================================================================
  const palmCoords: Array<[number, number, number, number]> = [];

  for (const ax of [-1440, -1280, -800, -640, -480, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const zSpan = Math.abs(ax) <= 320 ? 1360 : 880;
    const step = Math.abs(ax) <= 320 ? 28 : 48;
    for (let z = -zSpan; z <= zSpan; z += step) {
      if (Math.abs(z % 80) < 16) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      palmCoords.push([ax - 15.2, 0, z, 0.92 + rand() * 0.28]);
      palmCoords.push([ax + 15.2, 0, z, 0.92 + rand() * 0.28]);
    }
  }
  for (let z = -2200; z <= 1880; z += 22) {
    if (z > 540 && z < 1180) continue;
    palmCoords.push([338, 0.2, z, 1.08 + rand() * 0.3]);
    palmCoords.push([356, 0.05, z + 10, 0.98 + rand() * 0.32]);
  }
  for (let z = -800; z <= 800; z += 36) {
    palmCoords.push([812, 0, z, 1.05 + rand() * 0.25]);
    palmCoords.push([1508, 0, z, 1.05 + rand() * 0.25]);
  }
  for (let z = -1480; z <= 1280; z += 38) {
    palmCoords.push([2382, 0.15, z, 1.05 + rand() * 0.28]);
  }
  for (let kx = -320; kx <= 480; kx += 48) {
    for (let kz = 2740; kz <= 3340; kz += 52) {
      if (Math.abs(kx - 80) < 22) continue;
      palmCoords.push([kx + (rand() - 0.5) * 14, 0, kz + (rand() - 0.5) * 14, 0.95 + rand() * 0.35]);
    }
  }

  const palmTrunkInst = new THREE.InstancedMesh(
    buildCurvedPalmTrunkGeometry(),
    createPalmBarkMaterial(),
    palmCoords.length,
  );
  palmTrunkInst.castShadow = true;
  palmTrunkInst.receiveShadow = true;

  const palmCanopyInst = new THREE.InstancedMesh(
    buildPalmCanopyGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    palmCoords.length,
  );
  palmCanopyInst.castShadow = true;

  palmCoords.forEach(([px, py, pz, sc], idx) => {
    const yaw = idx * 1.37;
    dummy.position.set(px, py, pz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(idx, dummy.matrix);

    // Exact world-space crownshaft tip matching `buildCurvedPalmTrunkGeometry()` at v = 1.0!
    const tipLocalX = Math.sin(Math.PI * 0.72) * 0.44 * sc;
    const crownX = px + Math.cos(yaw) * tipLocalX;
    const crownZ = pz - Math.sin(yaw) * tipLocalX;
    dummy.position.set(crownX, py + (PALM_TRUNK_HEIGHT - 0.06) * sc, crownZ);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, yaw + 0.35, 0);
    dummy.updateMatrix();
    palmCanopyInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(palmTrunkInst, palmCanopyInst);

  // ============================================================================
  // 4. STREETLAMPS, TRAFFIC SIGNAL GANTRIES & SUBTLE GOLDEN-HOUR PAVEMENT GLINTS
  // ============================================================================
  interface LampPlacement {
    x: number;
    y: number;
    z: number;
    dir: number;
    hasTrafficSignal: boolean;
    poolColor: THREE.Color;
  }
  const lamps: LampPlacement[] = [];
  const warmSodium = new THREE.Color(0xffcfa0);
  const warmAmber = new THREE.Color(0xffdfa8);

  for (const ax of TRAFFIC_AVENUES_X) {
    if (ax < -1600) continue;
    for (const az of TRAFFIC_AVENUES_Z) {
      if (Math.abs(az) > 1280) continue;
      if (Math.abs(ax) > 480 && (Math.abs(ax % 160) > 1 || Math.abs(az % 160) > 1)) continue;
      const isOcean = ax >= 240;
      lamps.push({
        x: ax + 14.2,
        y: 0,
        z: az + 14.2,
        dir: -1,
        hasTrafficSignal: Math.abs(ax) <= 320 && Math.abs(az) <= 640,
        poolColor: isOcean ? warmAmber : warmSodium,
      });
      lamps.push({
        x: ax - 14.2,
        y: 0,
        z: az - 14.2,
        dir: 1,
        hasTrafficSignal: false,
        poolColor: warmSodium,
      });
    }
  }

  for (let hx = 380; hx <= 1740; hx += 85) {
    lamps.push({
      x: hx,
      y: getGroundHeightAt(hx, 360, 50),
      z: 360 + 12.6,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: warmSodium,
    });
    lamps.push({
      x: hx,
      y: getGroundHeightAt(hx, 0, 50),
      z: 14.0,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: warmAmber,
    });
  }
  for (let hz = -2100; hz <= 1700; hz += 110) {
    lamps.push({
      x: -1080 + 11.6,
      y: getGroundHeightAt(-1080, hz, 50),
      z: hz,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: warmSodium,
    });
  }

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x35393e,
    metalness: 0.78,
    roughness: 0.32,
  });
  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.15, 7.6, 8),
    poleMat,
    lamps.length,
  );
  const armInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(4.4, 0.14, 0.14),
    poleMat,
    lamps.length,
  );

  const sigCount = lamps.filter((l) => l.hasTrafficSignal).length;
  const emissiveBulbInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lamps.length + sigCount * 3,
  );

  const poolGeo = new THREE.PlaneGeometry(11, 11);
  poolGeo.rotateX(-Math.PI / 2);
  const lightPoolInst = new THREE.InstancedMesh(
    poolGeo,
    createLightPoolDecalMaterial(),
    lamps.length,
  );

  let bulbIdx = 0;
  const bulbWarm = new THREE.Color(0xfff0d4);
  const sigRed = new THREE.Color(0xe52535);
  const sigAmb = new THREE.Color(0xf5a623);
  const sigGrn = new THREE.Color(0x16b868);

  lamps.forEach((lp, i) => {
    dummy.position.set(lp.x, lp.y + 3.8, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + lp.dir * 2.1, lp.y + 7.45, lp.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + lp.dir * 3.8, lp.y + 7.34, lp.z);
    dummy.scale.set(0.92, 0.12, 0.34);
    dummy.updateMatrix();
    emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
    emissiveBulbInst.setColorAt(bulbIdx, bulbWarm);
    bulbIdx++;

    if (lp.hasTrafficSignal) {
      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 7.12, lp.z);
      dummy.scale.set(0.22, 0.22, 0.22);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, i % 3 === 0 ? sigRed : sigGrn);
      bulbIdx++;

      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 6.82, lp.z);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, sigAmb);
      bulbIdx++;

      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 6.52, lp.z);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, i % 3 === 0 ? sigGrn : sigRed);
      bulbIdx++;
    }

    dummy.position.set(lp.x + lp.dir * 3.2, lp.y + 0.05, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lightPoolInst.setMatrixAt(i, dummy.matrix);
    lightPoolInst.setColorAt(i, lp.poolColor);
  });
  if (emissiveBulbInst.instanceColor) emissiveBulbInst.instanceColor.needsUpdate = true;
  if (lightPoolInst.instanceColor) lightPoolInst.instanceColor.needsUpdate = true;
  scene.add(poleInst, armInst, emissiveBulbInst, lightPoolInst);

  // ============================================================================
  // 5. ARCHITECTURAL DARK-BRONZE BACKLIT CHANNEL-LETTER STOREFRONT SIGNS & BILLBOARDS
  // ============================================================================
  const signDefs = [
    createNeonSignMaterial('OCEAN VIEW HOTEL', '#8a7356', '#fff2d8'),
    createNeonSignMaterial('CLUB BABYLON', '#947858', '#ffe4b8'),
    createNeonSignMaterial('BISCAYNE SOCIAL', '#7d6b54', '#f8fafc'),
    createNeonSignMaterial('THE CARLYLE', '#8c765a', '#ffedd1'),
    createNeonSignMaterial('CASA HABANA', '#7a6850', '#fde6aa'),
    createNeonSignMaterial('MERIDIAN LOUNGE', '#82715c', '#e6f0f8'),
  ];

  const signBuckets: Array<Array<[number, number, number, number]>> = signDefs.map(() => []);
  let sCounter = 0;
  for (const sb of districtOut.storefrontAnchorBlocks) {
    signBuckets[sCounter % signDefs.length].push([
      sb.x - sb.halfW - 0.14,
      4.15,
      sb.z,
      -Math.PI / 2,
    ]);
    signBuckets[(sCounter + 1) % signDefs.length].push([
      sb.x,
      4.15,
      sb.z - sb.halfD - 0.14,
      Math.PI,
    ]);
    sCounter++;
  }

  // Architectural 3D box sign fascia (0.18m deep dark-bronze cabinet) instead of paper-thin floating planes!
  const signGeo = new THREE.BoxGeometry(9.6, 1.95, 0.18);
  signBuckets.forEach((list, sIdx) => {
    if (list.length === 0) return;
    const sInst = new THREE.InstancedMesh(signGeo, signDefs[sIdx], list.length);
    list.forEach(([sx, sy, sz, ry], k) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sInst.setMatrixAt(k, dummy.matrix);
    });
    scene.add(sInst);
  });

  // Rooftop & Highway Billboards with steel frame backing
  const bbTex = texLoader.load('/assets/characters/vice_hero_banner.jpg');
  bbTex.colorSpace = THREE.SRGBColorSpace;
  bbTex.anisotropy = 16;
  const bbMat = new THREE.MeshStandardMaterial({
    map: bbTex,
    roughness: 0.48,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const bbLocations: Array<[number, number, number, number]> = [
    [-40, 22, -21.2, Math.PI],
    [40, 22, -21.2, Math.PI],
    [40, 22, 21.2, 0],
    [-40, 22, 21.2, 0],
    [280, 24, -120, -Math.PI / 2],
    [280, 24, 120, -Math.PI / 2],
    [-1062, 24, -320, Math.PI / 2],
    [-1062, 24, 320, Math.PI / 2],
    [420, 24, 382, Math.PI],
  ];
  const bbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(18.5, 10.4, 0.35), bbMat, bbLocations.length);
  bbLocations.forEach(([bx, by, bz, ry], idx) => {
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bbInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(bbInst);

  // ============================================================================
  // 6. TOWERING SOUTH-FLORIDA CUMULONIMBUS CLOUD TOWERS + GOLDEN-HOUR DECK (1 DRAW CALL!)
  // ============================================================================
  const cloudGroup = new THREE.Group();
  interface CloudPuff {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    color: THREE.Color;
  }
  const clouds: CloudPuff[] = [];

  // Natural humid South Florida golden-hour cumulus palette matching `RECOMMENDED_FOG_HEX = 0x9e8b84`
  const cloudBaseTaupe = new THREE.Color(0x9e918c);
  const cloudMidIvory = new THREE.Color(0xeddcd0);
  const cloudTopGold = new THREE.Color(0xfff2de);

  for (let t = 0; t < 16; t++) {
    const ang = (t / 16) * Math.PI * 2 + 0.18;
    const dist = 3400 + (t % 3) * 1150;
    const baseCX = Math.cos(ang) * dist;
    const baseCZ = Math.sin(ang) * dist;

    for (let layer = 0; layer < 11; layer++) {
      const frac = layer / 10;
      const py = 430 + frac * 1920;
      const anvilSpread = frac > 0.78 ? 1.0 + (frac - 0.78) * 3.2 : 1.0 - frac * 0.18;
      const baseW = (440 + rand() * 210) * anvilSpread;
      const baseH = 260 + rand() * 130;
      const col = new THREE.Color().copy(
        frac < 0.35
          ? cloudBaseTaupe
          : frac < 0.72
            ? cloudMidIvory
            : cloudTopGold,
      );

      clouds.push({
        x: baseCX + (rand() - 0.5) * 260,
        y: py,
        z: baseCZ + (rand() - 0.5) * 260,
        sx: baseW,
        sy: baseH,
        color: col,
      });
    }
  }

  for (let c = 0; c < 280; c++) {
    const altBand = c % 3;
    const cy = altBand === 0 ? 410 + rand() * 220 : altBand === 1 ? 680 + rand() * 340 : 1120 + rand() * 520;
    const sc = 210 + rand() * 380;
    const col = altBand === 0 ? cloudBaseTaupe : altBand === 1 ? cloudMidIvory : cloudTopGold;
    clouds.push({
      x: (rand() - 0.5) * 11500,
      y: cy,
      z: (rand() - 0.5) * 11500,
      sx: sc * 1.85,
      sy: sc * 0.72,
      color: col,
    });
  }

  const cloudInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    createBillboardCloudMaterial(),
    clouds.length,
  );
  cloudInst.frustumCulled = false;
  clouds.forEach((cp, idx) => {
    dummy.position.set(cp.x, cp.y, cp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cp.sx, cp.sy, 1);
    dummy.updateMatrix();
    cloudInst.setMatrixAt(idx, dummy.matrix);
    cloudInst.setColorAt(idx, cp.color);
  });
  if (cloudInst.instanceColor) cloudInst.instanceColor.needsUpdate = true;
  cloudGroup.add(cloudInst);
  scene.add(cloudGroup);

  return cloudGroup;
}
