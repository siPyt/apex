import * as THREE from 'three';
import {
  CITY_PARK_ZONES,
  MARINA_FINGER_PIERS_Z,
  getGroundHeightAt,
} from './worldLayout';
import { IMPORTED_DISTRICTS } from './importedDistricts';

export type RoadAxis = 'x' | 'z';

export interface RoadCorridor {
  id: string;
  axis: RoadAxis;
  /** Fixed coordinate perpendicular to travel (X for 'z' roads, Z for 'x' roads). */
  coord: number;
  minAlong: number;
  maxAlong: number;
  speedLimit: number;
  hasSignals: boolean;
  isExpressway?: boolean;
  isHighlandDistrict?: boolean;
}

export interface RoadSpawnCandidate {
  axis: RoadAxis;
  roadCoord: number;
  laneCoord: number;
  laneIndex: 0 | 1;
  along: number;
  dir: 1 | -1;
  x: number;
  z: number;
  speedLimit: number;
}

export interface WalkSpotCandidate {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  zone: 'sidewalk' | 'boardwalk' | 'beach' | 'park' | 'marina' | 'district';
}

export interface SurfaceArterialLoop {
  id: string;
  points: ReadonlyArray<readonly [number, number]>;
  speed: number;
  lanesPerSide: number;
}

const LANE_INNER = 3.4;
const LANE_OUTER = 7.8;

/**
 * Right-hand (US / Florida) lane offset from road center.
 * Lane 0 = inner fast lane (3.4m), Lane 1 = outer cruise lane (7.8m).
 */
export function getRightHandLaneOffset(
  axis: RoadAxis,
  dir: number,
  laneIndex: 0 | 1 = 0,
): number {
  const mag = laneIndex === 0 ? LANE_INNER : LANE_OUTER;
  if (axis === 'z') {
    return dir >= 0 ? -mag : mag;
  }
  return dir >= 0 ? mag : -mag;
}

function buildCoreCorridors(): RoadCorridor[] {
  const list: RoadCorridor[] = [];

  // 1. East Vice Peninsula N-S Avenues (Downtown, Midtown, Ocean Dr, Stockyard, Vice Port)
  for (const ax of [-960, -800, -640, -480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const core = Math.abs(ax) <= 320;
    list.push({
      id: `ep-ns-${ax}`,
      axis: 'z',
      coord: ax,
      minAlong: core ? -2240 : -1840,
      maxAlong: ax === 80 ? 4440 : core ? 1840 : 1760,
      speedLimit: ax >= 240 || ax === 0 ? 22 : 19,
      hasSignals: core,
    });
  }

  // 2. East Vice Peninsula E-W Streets (North Beach, Downtown, Midtown, Vice Port)
  for (const az of [
    -2080, -1760, -1440, -1120, -800, -640, -480, -320, -240, -160, -80,
    0, 80, 160, 240, 320, 480, 640, 800, 960, 1280, 1600, 1760,
  ]) {
    const isCanalBridge =
      az === -1600 || az === -960 || az === -320 || az === 0 || az === 640 || az === 1280;
    const isCausewayEast = az === 0 || az === -640;
    const minAlong = isCanalBridge ? -2360 : -960;
    const maxAlong = isCausewayEast ? 2320 : 320;
    list.push({
      id: `ep-ew-${az}`,
      axis: 'x',
      coord: az,
      minAlong,
      maxAlong,
      speedLimit: isCausewayEast ? 25 : 19,
      hasSignals: Math.abs(az) <= 640,
    });
  }

  // 3. West Leonida Mainland (Little Havana, Port Gellhorn, Suburbs)
  for (const ax of [-2400, -2240, -2080, -1920, -1760, -1600, -1440, -1280, -1120]) {
    list.push({
      id: `wm-ns-${ax}`,
      axis: 'z',
      coord: ax,
      minAlong: -2080,
      maxAlong: ax === -1760 || ax === -1280 ? 2240 : 1760,
      speedLimit: 20,
      hasSignals: false,
    });
  }
  for (const az of [-2080, -1760, -1440, -1120, -800, -480, -160, 160, 480, 800, 1120, 1440]) {
    list.push({
      id: `wm-ew-${az}`,
      axis: 'x',
      coord: az,
      minAlong: -2400,
      maxAlong: -1120,
      speedLimit: 20,
      hasSignals: false,
    });
  }

  // 4. Star Island Luxury Archipelago
  for (const sx of [880, 1040, 1200, 1360, 1440]) {
    list.push({
      id: `star-ns-${sx}`,
      axis: 'z',
      coord: sx,
      minAlong: -720,
      maxAlong: 720,
      speedLimit: 20,
      hasSignals: false,
    });
  }
  for (const sz of [-720, -320, 320, 720]) {
    list.push({
      id: `star-ew-${sz}`,
      axis: 'x',
      coord: sz,
      minAlong: 840,
      maxAlong: 1480,
      speedLimit: 19,
      hasSignals: false,
    });
  }

  // 5. East Atlantic Barrier Island & Fisher Reef Resort Island
  for (const ex of [1840, 2000, 2160, 2320]) {
    const crossesFisherInlet = ex === 2000;
    if (crossesFisherInlet) {
      list.push({
        id: `eb-ns-${ex}`,
        axis: 'z',
        coord: ex,
        minAlong: -1440,
        maxAlong: 2440,
        speedLimit: 23,
        hasSignals: false,
      });
    } else {
      list.push({
        id: `eb-ns-${ex}-n`,
        axis: 'z',
        coord: ex,
        minAlong: -1440,
        maxAlong: 1320,
        speedLimit: 21,
        hasSignals: false,
      });
      list.push({
        id: `eb-ns-${ex}-s`,
        axis: 'z',
        coord: ex,
        minAlong: 1560,
        maxAlong: 2440,
        speedLimit: 20,
        hasSignals: false,
      });
    }
  }
  for (const ez of [-1280, -960, -320, 320, 640, 960, 1280]) {
    const isGrandAtlantic = ez === -1280;
    list.push({
      id: `eb-ew-${ez}`,
      axis: 'x',
      coord: ez,
      minAlong: 1840,
      maxAlong: isGrandAtlantic ? 3520 : 2320,
      speedLimit: isGrandAtlantic ? 26 : 19,
      hasSignals: false,
    });
  }
  for (const fz of [1600, 1920, 2240, 2400]) {
    list.push({
      id: `fr-ew-${fz}`,
      axis: 'x',
      coord: fz,
      minAlong: 1840,
      maxAlong: 2320,
      speedLimit: 19,
      hasSignals: false,
    });
  }

  // 6. Vice City International Airport Boulevards & Connector Bridge
  for (const az of [2080, 2240]) {
    list.push({
      id: `ap-ew-${az}`,
      axis: 'x',
      coord: az,
      minAlong: -2400,
      maxAlong: az === 2080 ? -960 : -1280,
      speedLimit: 22,
      hasSignals: false,
    });
  }

  // 7. Key Leonida & Bahia Honda Southern Key
  for (const kz of [2880, 3040, 3200]) {
    list.push({
      id: `key-ew-${kz}`,
      axis: 'x',
      coord: kz,
      minAlong: -280,
      maxAlong: 440,
      speedLimit: 19,
      hasSignals: false,
    });
  }
  for (const bz of [3840, 4000, 4160, 4320]) {
    list.push({
      id: `bahia-ew-${bz}`,
      axis: 'x',
      coord: bz,
      minAlong: -440,
      maxAlong: 600,
      speedLimit: 19,
      hasSignals: false,
    });
  }
  for (const bx of [-240, 320]) {
    list.push({
      id: `bahia-ns-${bx}`,
      axis: 'z',
      coord: bx,
      minAlong: 3840,
      maxAlong: 4320,
      speedLimit: 19,
      hasSignals: false,
    });
  }

  // 8. Port Vice Harbor Coastal Town (Mount Vice Island West Shore)
  for (const px of [3200, 3360, 3520]) {
    list.push({
      id: `pv-ns-${px}`,
      axis: 'z',
      coord: px,
      minAlong: -2000,
      maxAlong: -1160,
      speedLimit: 19,
      hasSignals: false,
    });
  }
  for (const pz of [-1920, -1600]) {
    list.push({
      id: `pv-ew-${pz}`,
      axis: 'x',
      coord: pz,
      minAlong: 3200,
      maxAlong: 3520,
      speedLimit: 19,
      hasSignals: false,
    });
  }

  // 9. Outer Imported District Local Boulevards & Perimeter Loops
  for (const dist of IMPORTED_DISTRICTS) {
    const half = Math.round(dist.footprint * 0.48);
    const ringOff = Math.round(dist.footprint * 0.34);
    for (const dx of [-ringOff, 0, ringOff]) {
      list.push({
        id: `imp-${dist.id}-ns-${dx}`,
        axis: 'z',
        coord: dist.x + dx,
        minAlong: dist.z - half,
        maxAlong: dist.z + half,
        speedLimit: 20,
        hasSignals: false,
        isHighlandDistrict: true,
      });
    }
    for (const dz of [-ringOff, 0, ringOff]) {
      list.push({
        id: `imp-${dist.id}-ew-${dz}`,
        axis: 'x',
        coord: dist.z + dz,
        minAlong: dist.x - half,
        maxAlong: dist.x + half,
        speedLimit: 20,
        hasSignals: false,
        isHighlandDistrict: true,
      });
    }
  }

  return list;
}

export const ROAD_CORRIDORS: readonly RoadCorridor[] = buildCoreCorridors();

const CORRIDORS_BY_AXIS: Record<RoadAxis, RoadCorridor[]> = {
  x: ROAD_CORRIDORS.filter((c) => c.axis === 'x'),
  z: ROAD_CORRIDORS.filter((c) => c.axis === 'z'),
};

export function findCorridorAt(
  axis: RoadAxis,
  roadCoord: number,
  alongCoord: number,
  tolerance = 11,
): RoadCorridor | null {
  for (const c of CORRIDORS_BY_AXIS[axis]) {
    if (
      Math.abs(c.coord - roadCoord) <= tolerance &&
      alongCoord >= c.minAlong - 6 &&
      alongCoord <= c.maxAlong + 6
    ) {
      return c;
    }
  }
  return null;
}

/**
 * Checks whether a perpendicular cross street exists at `(currentAxis, alongCoord)`
 * so turning vehicles smoothly curve onto real intersecting streets and never drive into water.
 */
export function findCrossRoadForTurn(
  currentAxis: RoadAxis,
  currentRoadCoord: number,
  alongCoord: number,
  tolerance = 4.5,
): RoadCorridor | null {
  const crossAxis: RoadAxis = currentAxis === 'z' ? 'x' : 'z';
  for (const cross of CORRIDORS_BY_AXIS[crossAxis]) {
    if (Math.abs(cross.coord - alongCoord) > tolerance) continue;
    if (currentRoadCoord >= cross.minAlong + 16 && currentRoadCoord <= cross.maxAlong - 16) {
      return cross;
    }
  }
  return null;
}

/**
 * Samples valid drivable road spawn points near `(px, pz)` across ALL Greater Leonida landmasses,
 * islands, bridges, airport, southern keys, Port Vice, and outer imported districts.
 */
export function pickNearestRoadSpawns(
  px: number,
  pz: number,
  minDist: number,
  maxDist: number,
  count: number,
  seedOffset = 0,
): RoadSpawnCandidate[] {
  const candidates: Array<{ score: number; item: RoadSpawnCandidate }> = [];

  for (const c of ROAD_CORRIDORS) {
    const perpDist = c.axis === 'z' ? Math.abs(c.coord - px) : Math.abs(c.coord - pz);
    if (perpDist > maxDist) continue;

    const playerAlong = c.axis === 'z' ? pz : px;
    const minSeg = Math.max(c.minAlong + 12, playerAlong - maxDist);
    const maxSeg = Math.min(c.maxAlong - 12, playerAlong + maxDist);
    if (maxSeg <= minSeg) continue;

    const step = 48;
    const startAlong = Math.ceil(minSeg / step) * step;
    for (let along = startAlong; along <= maxSeg; along += step) {
      // Avoid spawning right inside intersection centers
      if (Math.abs(((along % 80) + 80) % 80) < 16) continue;
      for (const dir of [1, -1] as const) {
        const laneIndex: 0 | 1 = ((Math.abs(Math.round(along + c.coord + seedOffset)) + (dir > 0 ? 0 : 1)) % 2) as 0 | 1;
        const laneCoord = c.coord + getRightHandLaneOffset(c.axis, dir, laneIndex);
        const vx = c.axis === 'z' ? laneCoord : along;
        const vz = c.axis === 'z' ? along : laneCoord;
        const d = Math.hypot(vx - px, vz - pz);
        if (d < minDist || d > maxDist) continue;

        const gh = getGroundHeightAt(vx, vz, 20);
        if (gh < -0.05) continue;

        candidates.push({
          score: d,
          item: {
            axis: c.axis,
            roadCoord: c.coord,
            laneCoord,
            laneIndex,
            along,
            dir,
            x: vx,
            z: vz,
            speedLimit: c.speedLimit,
          },
        });
      }
    }
  }

  if (candidates.length === 0) return [];
  // Spread selections evenly across distance bands instead of clustering on one street
  candidates.sort((a, b) => a.score - b.score);
  const picked: RoadSpawnCandidate[] = [];
  const stride = Math.max(1, Math.floor(candidates.length / count));
  for (let i = 0; i < candidates.length && picked.length < count; i += stride) {
    picked.push(candidates[i].item);
  }
  for (let i = 0; i < candidates.length && picked.length < count; i++) {
    if (i % stride !== 0) picked.push(candidates[i].item);
  }
  return picked;
}

/**
 * Samples lively walking spots across BOTH N-S and E-W sidewalks, Ocean Drive boardwalk,
 * South/North/East/Key beaches, Vice Marina piers, City Parks, Airport plaza, Port Vice, and Outer Districts.
 */
export function pickSidewalkWalkSpots(
  px: number,
  pz: number,
  minDist: number,
  maxDist: number,
  count: number,
  seedOffset = 0,
): WalkSpotCandidate[] {
  const spots: WalkSpotCandidate[] = [];

  // A) Sidewalks along nearby Road Corridors (both axes!)
  for (const c of ROAD_CORRIDORS) {
    const perpDist = c.axis === 'z' ? Math.abs(c.coord - px) : Math.abs(c.coord - pz);
    if (perpDist > maxDist) continue;
    const playerAlong = c.axis === 'z' ? pz : px;
    const minSeg = Math.max(c.minAlong + 18, playerAlong - maxDist);
    const maxSeg = Math.min(c.maxAlong - 18, playerAlong + maxDist);
    if (maxSeg <= minSeg) continue;

    for (let along = Math.ceil(minSeg / 26) * 26; along <= maxSeg; along += 26) {
      if (Math.abs(((along % 80) + 80) % 80) < 16) continue;
      for (const side of [-15.6, 15.6]) {
        const sx = c.axis === 'z' ? c.coord + side : along;
        const sz = c.axis === 'z' ? along : c.coord + side;
        const d = Math.hypot(sx - px, sz - pz);
        if (d < minDist || d > maxDist) continue;
        const gh = getGroundHeightAt(sx, sz, 0);
        const maxWalkH = c.isHighlandDistrict ? 1400 : 4.2;
        if (gh < -0.02 || gh > maxWalkH) continue;
        const walkDir = ((Math.round(along + side + seedOffset) % 2) === 0 ? 1 : -1);
        spots.push({
          x: sx,
          z: sz,
          dirX: c.axis === 'x' ? walkDir : 0,
          dirZ: c.axis === 'z' ? walkDir : 0,
          zone: c.isHighlandDistrict ? 'district' : 'sidewalk',
        });
      }
    }
  }

  // B) Ocean Drive Boardwalk & Beaches (Main Coast + East Beach + Fisher Reef)
  if (Math.abs(px - 390) < maxDist) {
    for (let bz = Math.max(-2200, pz - maxDist); bz <= Math.min(1880, pz + maxDist); bz += 18) {
      if (bz > 550 && bz < 1170) continue;
      const sx = 342 + (Math.abs(Math.round(bz + seedOffset)) % 3) * 30; // Boardwalk (342) or Sand (372..402)
      const d = Math.hypot(sx - px, bz - pz);
      if (d >= minDist && d <= maxDist) {
        spots.push({
          x: sx,
          z: bz,
          dirX: 0,
          dirZ: bz % 36 === 0 ? 1 : -1,
          zone: sx < 352 ? 'boardwalk' : 'beach',
        });
      }
    }
  }
  if (Math.abs(px - 2430) < maxDist) {
    for (let bz = Math.max(-1450, pz - maxDist); bz <= Math.min(2500, pz + maxDist); bz += 24) {
      const sx = 2386 + (Math.abs(Math.round(bz + seedOffset)) % 3) * 24;
      const d = Math.hypot(sx - px, bz - pz);
      if (d >= minDist && d <= maxDist && getGroundHeightAt(sx, bz, 0) >= -0.04) {
        spots.push({ x: sx, z: bz, dirX: 0, dirZ: 1, zone: 'beach' });
      }
    }
  }

  // C) Vice Marina Promenade & Timber Piers
  if (px > 320 - maxDist && px < 740 + maxDist && pz > 540 - maxDist && pz < 1180 + maxDist) {
    for (const pzPier of MARINA_FINGER_PIERS_Z) {
      for (let mx = 365; mx <= 700; mx += 36) {
        const d = Math.hypot(mx - px, pzPier - pz);
        if (d >= minDist && d <= maxDist) {
          spots.push({ x: mx, z: pzPier, dirX: 1, dirZ: 0, zone: 'marina' });
        }
      }
    }
  }

  // D) Urban & Island Parks
  for (const park of CITY_PARK_ZONES) {
    const cx = (park.minX + park.maxX) * 0.5;
    const cz = (park.minZ + park.maxZ) * 0.5;
    if (Math.hypot(cx - px, cz - pz) > maxDist + 120) continue;
    for (let gx = park.minX + 6; gx <= park.maxX - 6; gx += 14) {
      for (let gz = park.minZ + 6; gz <= park.maxZ - 6; gz += 14) {
        if (
          park.pond &&
          Math.hypot((gx - park.pond.cx) / park.pond.rx, (gz - park.pond.cz) / park.pond.rz) < 1.25
        ) {
          continue;
        }
        const d = Math.hypot(gx - px, gz - pz);
        if (d >= minDist && d <= maxDist) {
          spots.push({ x: gx, z: gz, dirX: 0.7, dirZ: 0.7, zone: 'park' });
        }
      }
    }
  }

  if (spots.length === 0) return [];
  const picked: WalkSpotCandidate[] = [];
  const stride = Math.max(1, Math.floor(spots.length / count));
  for (let i = seedOffset % stride; i < spots.length && picked.length < count; i += stride) {
    picked.push(spots[i]);
  }
  for (let i = 0; i < spots.length && picked.length < count; i++) {
    picked.push(spots[i]);
  }
  return picked;
}

/**
 * Multi-kilometer surface avenue, causeway & coastal boulevard loops for the GPU-instanced
 * ambient traffic layer so every road across the skyline streams with vehicles 24/7.
 */
export function buildSurfaceArterialRoutes(): SurfaceArterialLoop[] {
  return [
    // Downtown Central Spine (N-S x = 0) & North Beach / Vice Port loop
    {
      id: 'downtown-spine',
      speed: 21,
      lanesPerSide: 2,
      points: [
        [0, -2240],
        [0, 1760],
        [320, 1760],
        [320, -2240],
        [0, -2240],
      ],
    },
    // Ocean Drive & Star / Venetian Causeway Grand Bay Loop
    {
      id: 'bay-causeway-loop',
      speed: 24,
      lanesPerSide: 2,
      points: [
        [320, 0],
        [1840, 0],
        [2320, 0],
        [2320, -640],
        [320, -640],
        [320, 0],
      ],
    },
    // East Peninsula Midtown & Stockyard Loop
    {
      id: 'midtown-west-loop',
      speed: 20,
      lanesPerSide: 2,
      points: [
        [-320, -1760],
        [-320, 1600],
        [-960, 1600],
        [-960, -1760],
        [-320, -1760],
      ],
    },
    // Downtown East-West Cross-Town Arterials (z = -320, z = 0, z = 320)
    {
      id: 'crosstown-calle-ocho',
      speed: 22,
      lanesPerSide: 2,
      points: [
        [-2400, 0],
        [320, 0],
        [320, -320],
        [-2400, -320],
        [-2400, 0],
      ],
    },
    // Little Havana & Port Gellhorn West Mainland Loop
    {
      id: 'port-gellhorn-loop',
      speed: 21,
      lanesPerSide: 2,
      points: [
        [-2400, -2080],
        [-1120, -2080],
        [-1120, 1600],
        [-2400, 1600],
        [-2400, -2080],
      ],
    },
    // Overseas Highway US-1 -> Key Leonida -> Bahia Honda Key Loop
    {
      id: 'overseas-keys-arterial',
      speed: 26,
      lanesPerSide: 1,
      points: [
        [80, 1280],
        [80, 4320],
        [320, 4320],
        [320, 3840],
        [80, 3840],
        [80, 1280],
      ],
    },
    // Vice Beach East -> Fisher Reef -> Grand Atlantic Bridge -> Port Vice Loop
    {
      id: 'atlantic-islands-express',
      speed: 25,
      lanesPerSide: 2,
      points: [
        [2000, -1280],
        [3520, -1280],
        [3520, -1920],
        [3200, -1920],
        [3200, -1280],
        [2000, -1280],
        [2000, 2400],
        [2320, 2400],
        [2320, 1600],
        [2000, 1600],
        [2000, -1280],
      ],
    },
    // Vice City International Airport & Port Connector Loop
    {
      id: 'airport-connector-loop',
      speed: 23,
      lanesPerSide: 2,
      points: [
        [-2400, 2080],
        [-960, 2080],
        [-960, 1600],
        [-1280, 1600],
        [-1280, 2240],
        [-2400, 2240],
        [-2400, 2080],
      ],
    },
    // Star Island Inner Waterfront Ring
    {
      id: 'star-island-ring',
      speed: 20,
      lanesPerSide: 1,
      points: [
        [880, -720],
        [1440, -720],
        [1440, 720],
        [880, 720],
        [880, -720],
      ],
    },
    // Outer Imported District Ring Boulevards
    ...IMPORTED_DISTRICTS.slice(0, 12).map((dist) => {
      const r = Math.round(dist.footprint * 0.34);
      return {
        id: `imp-loop-${dist.id}`,
        speed: 21,
        lanesPerSide: 1,
        points: [
          [dist.x - r, dist.z - r],
          [dist.x + r, dist.z - r],
          [dist.x + r, dist.z + r],
          [dist.x - r, dist.z + r],
          [dist.x - r, dist.z - r],
        ] as ReadonlyArray<readonly [number, number]>,
      };
    }),
  ];
}

export function getGroundElevationForSurfacePoint(x: number, z: number): number {
  return Math.max(0, getGroundHeightAt(x, z, 25));
}
