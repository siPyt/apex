import * as THREE from 'three';
import type { DeviceTier } from './importedDistricts';
import type { BuildingCollider } from '../viceCityWorld';
import { getCityDensityBudget } from '../cityDensity';
import {
  AUTOMOTIVE_PAINT_PALETTE,
  buildPairedAxleWheelGeometry,
  getSharedAutomotiveMaterials,
  getSharedMergedVehicleDetailGeometry,
  getSharedMergedVehicleDetailMaterial,
  getSharedVehicleGeometries,
  getVehicleMetricSpec,
} from './vehicleModels';
import {
  createHighwayDeckMaterial,
  createLightPoolDecalMaterial,
  createWeatheredConcreteMaterial,
} from './worldMaterials';
import { roundPolylineCorners } from './roadNetwork';

type RoutePoint = readonly [number, number];

export interface TransitRoute {
  id: string;
  name: string;
  color: number;
  points: readonly RoutePoint[];
}

export const HIGHWAY_ROUTES: readonly TransitRoute[] = [
  {
    id: 'i-apex',
    name: 'Apex Metropolitan Loop',
    color: 0x2f6fff,
    points: [
      [-8200, 100],
      [-6500, 2000],
      [-5000, -2200],
      [-2500, -4300],
      [800, -5200],
      [3600, -3000],
      [6000, -1500],
      [5600, 3100],
      [4200, 2800],
      [0, 0],
      [-8200, 100],
    ],
  },
  {
    id: 'i-coast',
    name: 'Atlantic Coast Expressway',
    color: 0x00b8d9,
    points: [
      [-7800, -2600],
      [-6400, -5000],
      [-5200, -6900],
      [-3600, -8000],
      [-700, -8500],
      [1900, -3500],
      [4800, -6500],
    ],
  },
  {
    id: 'i-dolphin',
    name: 'Dolphin Cross-State',
    color: 0x8b5cf6,
    points: [
      [-8200, 3000],
      [-6500, 2000],
      [-2640, 0],
      [0, 0],
      [2520, 360],
      [5000, 1700],
      [6000, 3100],
    ],
  },
  {
    id: 'i-international',
    name: 'Leonida International Parkway',
    color: 0x00d084,
    points: [
      [4800, -6500],
      [4200, -2800],
      [2500, -700],
      [800, -5200],
      [-2500, -4300],
      [-5000, -2200],
      [-7800, 3000],
      [-8800, 500],
    ],
  },
  {
    id: 'i-keys-bay',
    name: 'Keys & Mount Vice Bay Causeway',
    color: 0xf59e0b,
    points: [
      [-1840, 2160],
      [80, 2880],
      [80, 4120],
      [2080, 2040],
      [3360, -1600],
      [4800, -1800],
    ],
  },
];

export const SUBWAY_ROUTES: readonly TransitRoute[] = [
  {
    id: 'metro-blue',
    name: 'Blue Line',
    color: 0x00a8ff,
    points: [
      [-8200, 100],
      [-6500, 2000],
      [-5000, -2200],
      [-2640, 0],
      [0, 0],
      [1900, 0],
      [4200, 2800],
      [5600, 3100],
    ],
  },
  {
    id: 'metro-red',
    name: 'Red Line',
    color: 0xff3b5c,
    points: [
      [4800, -6500],
      [3600, -3000],
      [800, -5200],
      [0, 0],
      [-700, -8500],
    ],
  },
  {
    id: 'metro-cyan',
    name: 'Coastal Cyan Line',
    color: 0x00e5d4,
    points: [
      [-7800, -2600],
      [-6400, -5000],
      [-3600, -8000],
      [-700, -8500],
      [1900, -3500],
      [5000, 1700],
    ],
  },
  {
    id: 'metro-orange',
    name: 'Industrial Orange Line',
    color: 0xff9d2e,
    points: [
      [-7800, 3000],
      [-8200, 100],
      [-6500, 2000],
      [-5000, -2200],
      [-2500, -4300],
      [800, -5200],
    ],
  },
];

interface TransitSample {
  x: number;
  y: number;
  z: number;
  distance: number;
}

interface SampledRoute {
  route: TransitRoute;
  samples: TransitSample[];
  totalLength: number;
}

interface MovingTransitVehicle {
  routeIndex: number;
  distance: number;
  speed: number;
  lane: number;
  direction: 1 | -1;
}

export interface MetroEntrance {
  stationX: number;
  stationZ: number;
  startX: number;
  startZ: number;
  directionX: number;
  directionZ: number;
  length: number;
  streetY: number;
  subwayY: number;
}

interface MatrixBatch {
  matrix: THREE.Matrix4;
}

export interface TransitNetwork {
  update(dt: number, playerX?: number, playerZ?: number): void;
  getHighwayHeightAt(x: number, z: number, currentY?: number): number | null;
  getSubwayHeightAt(x: number, z: number, currentY?: number): number | null;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitX = new THREE.Vector3(1, 0, 0);
const dummy = new THREE.Object3D();
const sampledPosition = new THREE.Vector3();
const sampledDirection = new THREE.Vector3();
const transitSide = new THREE.Vector3();
const SUBWAY_DEPTH = 13.5;
const SUBWAY_RAMP_LENGTH = 44;

let cachedJerseyBarrierGeo: THREE.BufferGeometry | null = null;

/**
 * Shared tapered concrete New Jersey barrier geometry (local X = length, Y = [-0.5..0.5], Z = cross-section).
 */
export function getSharedJerseyBarrierGeometry(): THREE.BufferGeometry {
  if (cachedJerseyBarrierGeo) return cachedJerseyBarrierGeo;
  const shape = new THREE.Shape();
  // Cross-section in (Z, Y): bottom kick -> deflecting sloped waist -> narrow top coping
  shape.moveTo(-0.32, -0.5);
  shape.lineTo(0.32, -0.5);
  shape.lineTo(0.30, -0.26);
  shape.lineTo(0.14, 0.04);
  shape.lineTo(0.11, 0.5);
  shape.lineTo(-0.11, 0.5);
  shape.lineTo(-0.14, 0.04);
  shape.lineTo(-0.30, -0.26);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false, steps: 1 });
  geo.translate(0, 0, -0.5);
  // Rotate so extrusion depth lies along +X (length axis matching makeBoxInstance)
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  cachedJerseyBarrierGeo = geo;
  return geo;
}

export function projectMetroRampHeight(
  x: number,
  z: number,
  currentY: number | undefined,
  entrance: MetroEntrance,
): number | null {
  const dx = entrance.stationX - entrance.startX;
  const dz = entrance.stationZ - entrance.startZ;
  const lengthSq = dx * dx + dz * dz;
  const t = THREE.MathUtils.clamp(
    ((x - entrance.startX) * dx + (z - entrance.startZ) * dz) /
      Math.max(0.001, lengthSq),
    0,
    1,
  );
  const rampX = entrance.startX + dx * t;
  const rampZ = entrance.startZ + dz * t;
  if (Math.hypot(x - rampX, z - rampZ) > 4.75) return null;
  const floor = THREE.MathUtils.lerp(entrance.streetY, entrance.subwayY, t);
  if (
    currentY === undefined ||
    Math.abs(currentY - floor) <= 2.25 ||
    t < 0.05
  ) {
    return floor;
  }
  return null;
}

function routeLength(points: readonly RoutePoint[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return length;
}

export function getTransitNetworkScale(): { highwayKm: number; subwayKm: number } {
  return {
    highwayKm: HIGHWAY_ROUTES.reduce((sum, route) => sum + routeLength(route.points), 0) / 1000,
    subwayKm: SUBWAY_ROUTES.reduce((sum, route) => sum + routeLength(route.points), 0) / 1000,
  };
}

export function distanceToHighwayNetwork(x: number, z: number): number {
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const route of HIGHWAY_ROUTES) {
    for (let index = 1; index < route.points.length; index++) {
      const [ax, az] = route.points[index - 1];
      const [bx, bz] = route.points[index];
      const dx = bx - ax;
      const dz = bz - az;
      const lengthSq = dx * dx + dz * dz;
      const t =
        lengthSq > 0
          ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq))
          : 0;
      bestDistance = Math.min(
        bestDistance,
        Math.hypot(x - (ax + dx * t), z - (az + dz * t)),
      );
    }
  }
  return bestDistance;
}

function sampleRoutes(
  routes: readonly TransitRoute[],
  elevation: (x: number, z: number) => number,
  rise: number,
  spacing: number,
  smoothCornersRadius = 0,
): SampledRoute[] {
  return routes.map((route) => {
    const arcSteps = smoothCornersRadius > 48 ? 10 : 8;
    const pts =
      smoothCornersRadius > 0
        ? roundPolylineCorners(route.points, smoothCornersRadius, arcSteps)
        : route.points;
    const samples: TransitSample[] = [];
    let distance = 0;
    let previous: RoutePoint | null = null;
    for (const point of pts) {
      if (previous) {
        const dx = point[0] - previous[0];
        const dz = point[1] - previous[1];
        const length = Math.hypot(dx, dz);
        const steps = Math.max(1, Math.ceil(length / spacing));
        for (let step = 1; step <= steps; step++) {
          const x = THREE.MathUtils.lerp(previous[0], point[0], step / steps);
          const z = THREE.MathUtils.lerp(previous[1], point[1], step / steps);
          const last = samples[samples.length - 1];
          distance += last
            ? Math.hypot(x - last.x, z - last.z)
            : Math.hypot(dx / steps, dz / steps);
          samples.push({ x, y: elevation(x, z) + rise, z, distance });
        }
      } else {
        samples.push({
          x: point[0],
          y: elevation(point[0], point[1]) + rise,
          z: point[1],
          distance,
        });
      }
      previous = point;
    }
    return { route, samples, totalLength: distance };
  });
}

function sampleRoute(
  route: SampledRoute,
  requestedDistance: number,
): { position: THREE.Vector3; direction: THREE.Vector3 } {
  const distance = ((requestedDistance % route.totalLength) + route.totalLength) % route.totalLength;
  let low = 0;
  let high = route.samples.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (route.samples[middle].distance < distance) low = middle;
    else high = middle;
  }
  const a = route.samples[low];
  const b = route.samples[high];
  const span = Math.max(0.0001, b.distance - a.distance);
  const t = THREE.MathUtils.clamp((distance - a.distance) / span, 0, 1);
  const position = sampledPosition.set(
    THREE.MathUtils.lerp(a.x, b.x, t),
    THREE.MathUtils.lerp(a.y, b.y, t),
    THREE.MathUtils.lerp(a.z, b.z, t),
  );
  const direction = sampledDirection.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
  return { position, direction };
}

function makeBoxInstance(
  batches: MatrixBatch[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  width: number,
  height: number,
  sideOffset = 0,
  yOffset = 0,
  lengthPadding = 0,
): void {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const direction = end.clone().sub(start);
  const length = direction.length();
  if (length <= 0.001) return;
  direction.normalize();
  const side = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
  const position = start.clone().add(end).multiplyScalar(0.5);
  position.addScaledVector(side, sideOffset);
  position.y += yOffset;
  const quaternion = new THREE.Quaternion().setFromUnitVectors(unitX, direction);
  const matrix = new THREE.Matrix4().compose(
    position,
    quaternion,
    new THREE.Vector3(Math.max(0.1, length + lengthPadding), height, width),
  );
  batches.push({ matrix });
}

function addInstancedBatch(
  scene: THREE.Scene,
  batches: MatrixBatch[],
  material: THREE.Material,
  name: string,
  receiveShadow = true,
  geometry: THREE.BufferGeometry = unitBox,
): void {
  if (batches.length === 0) return;
  const mesh = new THREE.InstancedMesh(geometry, material, batches.length);
  mesh.name = name;
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  for (let i = 0; i < batches.length; i++) mesh.setMatrixAt(i, batches[i].matrix);
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
}

function buildBoxNetwork(
  scene: THREE.Scene,
  highwayRoutes: SampledRoute[],
  subwayRoutes: SampledRoute[],
  groundHeight: (x: number, z: number) => number,
  registerCollider: (collider: BuildingCollider) => void,
): void {
  const decks: MatrixBatch[] = [];
  const barriers: MatrixBatch[] = [];
  const barrierDelineators: MatrixBatch[] = [];
  const columns: MatrixBatch[] = [];
  const pierPlinths: MatrixBatch[] = [];
  const pierCaps: MatrixBatch[] = [];
  const lightPosts: MatrixBatch[] = [];
  const lightArms: MatrixBatch[] = [];
  const lightHoods: MatrixBatch[] = [];
  const lightGlows: MatrixBatch[] = [];
  const deckLightPools: MatrixBatch[] = [];
  const metroBeds: MatrixBatch[] = [];
  const metroRails: MatrixBatch[] = [];
  const metroWalls: MatrixBatch[] = [];
  const metroCeilings: MatrixBatch[] = [];
  const texLoader = new THREE.TextureLoader();

  for (const route of highwayRoutes) {
    for (let i = 1; i < route.samples.length; i++) {
      const a = route.samples[i - 1];
      const b = route.samples[i];
      // Pad deck & barrier chord lengths slightly so wide curved segments miter cleanly without V-gaps
      makeBoxInstance(decks, a.x, a.y, a.z, b.x, b.y, b.z, 32, 1.35, 0, 0, 3.2);

      // Tapered NJ Concrete outer guardrails + raised highway center median barrier
      for (const side of [-15.85, 0, 15.85]) {
        makeBoxInstance(
          barriers,
          a.x,
          a.y,
          a.z,
          b.x,
          b.y,
          b.z,
          1.0,
          side === 0 ? 0.96 : 1.08,
          side,
          side === 0 ? 1.10 : 1.15,
          1.6,
        );
      }

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz) || 1;
      const hwyYaw = Math.atan2(dx, dz);
      const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hwyYaw);

      if (i % 2 === 0) {
        const ground = groundHeight(b.x, b.z);
        const height = Math.max(2, b.y - ground - 1.5);
        // Twin concrete pier columns + flared precast hammerhead pier cap supporting deck girder cleanly
        for (const pOff of [-8.8, 8.8]) {
          const px = b.x - (dz / segLen) * pOff;
          const pz = b.z + (dx / segLen) * pOff;
          columns.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(px, ground + height * 0.5, pz),
              qYaw,
              new THREE.Vector3(2.8, height, 2.8),
            ),
          });
          pierPlinths.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(px, ground + 0.65, pz),
              qYaw,
              new THREE.Vector3(3.55, 1.35, 3.55),
            ),
          });
        }
        pierCaps.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(b.x, b.y - 1.42, b.z),
            qYaw,
            new THREE.Vector3(24.5, 1.55, 3.6),
          ),
        });
      }

      if (i % 3 === 0) {
        // Twin-arm brushed aluminum highway light standard on center median barrier + cobra-head luminaire hoods
        const postBaseY = b.y + 1.58;
        const postH = 8.4;
        lightPosts.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(b.x, postBaseY + postH * 0.5, b.z),
            qYaw,
            new THREE.Vector3(0.24, postH, 0.24),
          ),
        });
        lightArms.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(b.x, postBaseY + postH, b.z),
            qYaw,
            new THREE.Vector3(6.8, 0.16, 0.18),
          ),
        });
        for (const lSide of [-3.1, 3.1]) {
          const lx = b.x + Math.cos(hwyYaw) * lSide;
          const lz = b.z - Math.sin(hwyYaw) * lSide;
          lightHoods.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(lx, postBaseY + postH + 0.02, lz),
              qYaw,
              new THREE.Vector3(0.94, 0.16, 0.44),
            ),
          });
          lightGlows.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(lx, postBaseY + postH - 0.10, lz),
              qYaw,
              new THREE.Vector3(0.68, 0.08, 0.32),
            ),
          });
          // Warm roadway light-pool wash directly onto the highway lanes below each cobra-head fixture
          const poolX = b.x + Math.cos(hwyYaw) * (lSide * 1.9);
          const poolZ = b.z - Math.sin(hwyYaw) * (lSide * 1.9);
          deckLightPools.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(poolX, b.y + 0.71, poolZ),
              new THREE.Quaternion(),
              new THREE.Vector3(1.4, 1, 1.4),
            ),
          });
        }
        for (const dSide of [-15.85, 0, 15.85]) {
          const rx = b.x - (dz / segLen) * dSide;
          const rz = b.z + (dx / segLen) * dSide;
          barrierDelineators.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(rx, b.y + (dSide === 0 ? 1.60 : 1.71), rz),
              qYaw,
              new THREE.Vector3(0.18, 0.11, 0.08),
            ),
          });
        }
        registerCollider({
          minX: b.x - 2.4,
          maxX: b.x + 2.4,
          minZ: b.z - 2.4,
          maxZ: b.z + 2.4,
          roofY: b.y - 0.4,
        });
      }
    }
  }

  for (const route of subwayRoutes) {
    for (let i = 1; i < route.samples.length; i++) {
      const a = route.samples[i - 1];
      const b = route.samples[i];
      makeBoxInstance(metroBeds, a.x, a.y, a.z, b.x, b.y, b.z, 8.5, 0.34);
      makeBoxInstance(
        metroRails,
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
        0.18,
        0.18,
        -1.35,
        0.3,
      );
      for (const side of [-4.75, 4.75]) {
        makeBoxInstance(
          metroWalls,
          a.x,
          a.y,
          a.z,
          b.x,
          b.y,
          b.z,
          0.42,
          6.8,
          side,
          3.4,
        );
      }
      makeBoxInstance(
        metroCeilings,
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
        9.9,
        0.36,
        0,
        6.7,
      );
      makeBoxInstance(
        metroRails,
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
        0.18,
        0.18,
        1.35,
        0.3,
      );
    }
  }

  addInstancedBatch(
    scene,
    decks,
    createHighwayDeckMaterial(texLoader),
    'Greater Leonida Elevated Highway Decks',
  );
  addInstancedBatch(
    scene,
    barriers,
    createWeatheredConcreteMaterial(texLoader, 0xa8a39b),
    'Highway Guard Rails',
    true,
    getSharedJerseyBarrierGeometry(),
  );
  addInstancedBatch(
    scene,
    columns,
    createWeatheredConcreteMaterial(texLoader, 0x898d93),
    'Highway Support Pylons',
  );
  addInstancedBatch(
    scene,
    pierPlinths,
    createWeatheredConcreteMaterial(texLoader, 0x767b82),
    'Highway Pier Plinths',
  );
  addInstancedBatch(
    scene,
    barrierDelineators,
    new THREE.MeshBasicMaterial({ color: 0xffc850 }),
    'Highway Barrier Delineators',
    false,
  );
  addInstancedBatch(
    scene,
    pierCaps,
    createWeatheredConcreteMaterial(texLoader, 0x999da3),
    'Highway Hammerhead Pier Caps',
  );
  addInstancedBatch(
    scene,
    lightPosts,
    new THREE.MeshStandardMaterial({ color: 0xaab4c0, metalness: 0.78, roughness: 0.32 }),
    'Highway Light Standards',
  );
  addInstancedBatch(
    scene,
    lightArms,
    new THREE.MeshStandardMaterial({ color: 0xb5bec8, metalness: 0.80, roughness: 0.30 }),
    'Highway Light Arms',
  );
  addInstancedBatch(
    scene,
    lightHoods,
    new THREE.MeshStandardMaterial({ color: 0x3b434e, metalness: 0.72, roughness: 0.36 }),
    'Highway Luminaire Hoods',
  );
  addInstancedBatch(
    scene,
    lightGlows,
    new THREE.MeshBasicMaterial({ color: 0xffe4b8 }),
    'Highway Luminaire Heads',
    false,
  );
  if (deckLightPools.length > 0) {
    const hwyPoolGeo = new THREE.PlaneGeometry(12, 12);
    hwyPoolGeo.rotateX(-Math.PI / 2);
    const hwyPoolInst = new THREE.InstancedMesh(hwyPoolGeo, createLightPoolDecalMaterial(), deckLightPools.length);
    hwyPoolInst.name = 'Highway Roadway Light Pools';
    hwyPoolInst.frustumCulled = false;
    const warmPoolCol = new THREE.Color(0xffdca8);
    for (let pi = 0; pi < deckLightPools.length; pi++) {
      hwyPoolInst.setMatrixAt(pi, deckLightPools[pi].matrix);
      hwyPoolInst.setColorAt(pi, warmPoolCol);
    }
    if (hwyPoolInst.instanceColor) hwyPoolInst.instanceColor.needsUpdate = true;
    scene.add(hwyPoolInst);
  }
  addInstancedBatch(
    scene,
    metroBeds,
    new THREE.MeshStandardMaterial({ color: 0x111820, roughness: 0.94 }),
    'Metro Tunnel Network',
  );
  addInstancedBatch(
    scene,
    metroRails,
    new THREE.MeshStandardMaterial({
      color: 0xc2f7ff,
      emissive: 0x008eb5,
      emissiveIntensity: 0.7,
      metalness: 0.72,
      roughness: 0.28,
    }),
    'Metro Guide Rails',
  );
  addInstancedBatch(
    scene,
    metroWalls,
    new THREE.MeshStandardMaterial({ color: 0x26313b, roughness: 0.9 }),
    'Metro Tunnel Walls',
  );
  addInstancedBatch(
    scene,
    metroCeilings,
    new THREE.MeshStandardMaterial({ color: 0x1b252d, roughness: 0.95 }),
    'Metro Tunnel Ceilings',
  );
}

function makeStationSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#07131f';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#00e5ff';
    context.lineWidth = 10;
    context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    context.fillStyle = '#dffbff';
    context.font = '700 48px Arial';
    context.textAlign = 'center';
    context.fillText('LEONIDA METRO', canvas.width / 2, 72);
    context.fillStyle = '#00e5ff';
    context.font = '600 28px Arial';
    context.fillText('SUBWAY / INTERCHANGE', canvas.width / 2, 122);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function buildMetroStations(
  scene: THREE.Scene,
  subwayRoutes: readonly TransitRoute[],
  groundHeight: (x: number, z: number) => number,
): MetroEntrance[] {
  const stations = new Map<
    string,
    { x: number; z: number; directionX: number; directionZ: number }
  >();
  for (const route of subwayRoutes) {
    for (let index = 0; index < route.points.length; index++) {
      const [x, z] = route.points[index];
      const neighbor =
        index + 1 < route.points.length
          ? route.points[index + 1]
          : route.points[index - 1] ?? route.points[index];
      let directionX = x - neighbor[0];
      let directionZ = z - neighbor[1];
      const length = Math.hypot(directionX, directionZ) || 1;
      directionX /= length;
      directionZ /= length;
      const key = `${Math.round(x / 100)}:${Math.round(z / 100)}`;
      if (!stations.has(key)) {
        stations.set(key, { x, z, directionX, directionZ });
      }
    }
  }

  const signTexture = makeStationSignTexture();
  const platformMaterial = new THREE.MeshStandardMaterial({
    color: 0x101923,
    roughness: 0.8,
    metalness: 0.25,
  });
  const canopyMaterial = new THREE.MeshStandardMaterial({
    color: 0x20384a,
    roughness: 0.35,
    metalness: 0.7,
  });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0x00d9ff });
  const stationGeometry = new THREE.BoxGeometry(1, 1, 1);
  const rampSteps: MatrixBatch[] = [];
  const entrances: MetroEntrance[] = [];

  for (const station of stations.values()) {
    const ground = groundHeight(station.x, station.z);
    const group = new THREE.Group();
    group.name = 'Leonida Metro Station';
    const stationFloor = ground - SUBWAY_DEPTH;
    group.position.set(station.x, stationFloor + 0.2, station.z);

    const platform = new THREE.Mesh(stationGeometry, platformMaterial);
    platform.scale.set(22, 0.8, 36);
    platform.receiveShadow = true;
    group.add(platform);

    const leftWall = new THREE.Mesh(stationGeometry, canopyMaterial);
    leftWall.scale.set(1.1, 4.8, 32);
    leftWall.position.set(-10.5, 2.4, 0);
    const rightWall = leftWall.clone();
    rightWall.position.x = 10.5;
    group.add(leftWall, rightWall);

    const canopy = new THREE.Mesh(stationGeometry, canopyMaterial);
    canopy.scale.set(24, 0.7, 38);
    canopy.position.y = 5.05;
    canopy.receiveShadow = true;
    group.add(canopy);

    const lightStrip = new THREE.Mesh(stationGeometry, glowMaterial);
    lightStrip.scale.set(15, 0.18, 0.3);
    lightStrip.position.set(0, 5.5, 18.7);
    group.add(lightStrip);

    const sign = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: signTexture,
        transparent: true,
        depthWrite: false,
      }),
    );
    sign.scale.set(34, 10.6, 1);
    const startX = station.x + station.directionX * SUBWAY_RAMP_LENGTH;
    const startZ = station.z + station.directionZ * SUBWAY_RAMP_LENGTH;
    sign.position.set(startX - station.x, groundHeight(startX, startZ) - stationFloor + 9, startZ - station.z);
    group.add(sign);
    scene.add(group);

    const entranceStreetY = groundHeight(startX, startZ);
    entrances.push({
      stationX: station.x,
      stationZ: station.z,
      startX,
      startZ,
      directionX: -station.directionX,
      directionZ: -station.directionZ,
      length: SUBWAY_RAMP_LENGTH,
      streetY: entranceStreetY,
      subwayY: stationFloor + 0.18,
    });

    const rampDirection = new THREE.Vector3(
      -station.directionX,
      0,
      -station.directionZ,
    ).normalize();
    const stepQuaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      rampDirection,
    );
    for (let step = 0; step < 22; step++) {
      const t = (step + 0.5) / 22;
      const x = THREE.MathUtils.lerp(startX, station.x, t);
      const z = THREE.MathUtils.lerp(startZ, station.z, t);
      const y = THREE.MathUtils.lerp(entranceStreetY, stationFloor + 0.4, t);
      rampSteps.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          stepQuaternion,
          new THREE.Vector3(6.8, 0.55, 2.25),
        ),
      });
    }
  }

  addInstancedBatch(
    scene,
    rampSteps,
    new THREE.MeshStandardMaterial({
      color: 0x6f808b,
      roughness: 0.86,
      metalness: 0.15,
    }),
    'Leonida Metro Stair Entrances',
  );
  return entrances;
}

interface MovingVehicleBatch {
  mesh: THREE.InstancedMesh;
  glassMesh?: THREE.InstancedMesh;
  trimMesh?: THREE.InstancedMesh;
  wheelMesh?: THREE.InstancedMesh;
  lightMesh?: THREE.InstancedMesh;
  vehicles: MovingTransitVehicle[];
  laneQueues: Array<{ routeIndex: number; direction: 1 | -1; indices: number[] }>;
  leadGaps: Float32Array;
  posX: Float32Array;
  posZ: Float32Array;
}

function makeMovingVehicles(
  scene: THREE.Scene,
  routes: SampledRoute[],
  count: number,
  train: boolean,
): MovingVehicleBatch {
  const muscleGeos = train ? null : getSharedVehicleGeometries('muscle');
  const sharedAuto = train ? null : getSharedAutomotiveMaterials();
  const geometry = train
    ? new THREE.BoxGeometry(3.2, 3.6, 18)
    : muscleGeos!.bodyGeo;
  const material = train
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x173d52,
        emissiveIntensity: 0.7,
        metalness: 0.68,
        roughness: 0.3,
      })
    : sharedAuto!.paintMat;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = train ? 'Leonida Metro Trains' : 'Greater Leonida Highway Traffic';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  let glassMesh: THREE.InstancedMesh | undefined;
  let trimMesh: THREE.InstancedMesh | undefined;
  let wheelMesh: THREE.InstancedMesh | undefined;
  let lightMesh: THREE.InstancedMesh | undefined;
  if (!train && muscleGeos && sharedAuto) {
    glassMesh = new THREE.InstancedMesh(
      muscleGeos.glassGeo,
      sharedAuto.glassMat,
      count,
    );
    glassMesh.name = 'Greater Leonida Highway Traffic Glass';
    glassMesh.frustumCulled = false;
    glassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(glassMesh);

    trimMesh = new THREE.InstancedMesh(
      getSharedMergedVehicleDetailGeometry('muscle'),
      getSharedMergedVehicleDetailMaterial(),
      count,
    );
    trimMesh.name = 'Greater Leonida Highway Trim';
    trimMesh.frustumCulled = false;
    trimMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(trimMesh);

    const spec = getVehicleMetricSpec('muscle');
    const pairedWheelGeo = buildPairedAxleWheelGeometry(spec.width * 0.468, spec.wheelW, spec.wheelR);
    wheelMesh = new THREE.InstancedMesh(
      pairedWheelGeo,
      sharedAuto.wheelMat,
      count * 2,
    );
    wheelMesh.name = 'Greater Leonida Highway Wheels';
    wheelMesh.frustumCulled = false;
    wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wheelMesh);

    lightMesh = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      count * 4,
    );
    lightMesh.name = 'Greater Leonida Highway Lights';
    lightMesh.frustumCulled = false;
    lightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const headCol = new THREE.Color(0xeef6ff);
    const tailCol = new THREE.Color(0xff1e3a);
    for (let i = 0; i < count; i++) {
      lightMesh.setColorAt(i * 4, headCol);
      lightMesh.setColorAt(i * 4 + 1, headCol);
      lightMesh.setColorAt(i * 4 + 2, tailCol);
      lightMesh.setColorAt(i * 4 + 3, tailCol);
    }
    if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
    scene.add(lightMesh);
  }

  const vehicles: MovingTransitVehicle[] = [];
  for (let i = 0; i < count; i++) {
    const routeIndex = i % routes.length;
    const route = routes[routeIndex];
    const routeOrdinal = Math.floor(i / routes.length);
    const laneIndex = routeOrdinal % 4;
    const vehiclesPerRoute = Math.ceil(count / routes.length);
    const direction: 1 | -1 = train ? 1 : laneIndex < 2 ? 1 : -1;
    // Right-hand highway traffic relative to transitSide = (-dir.z, 0, dir.x): sign matches travel direction
    const lane = train
      ? (laneIndex % 2 === 0 ? -1.35 : 1.35)
      : direction * (laneIndex % 2 === 0 ? 4.2 : 9.0);
    vehicles.push({
      routeIndex,
      distance: ((routeOrdinal / vehiclesPerRoute) * route.totalLength) % route.totalLength,
      speed: train ? 36 + (laneIndex % 4) * 5 : 48 + (routeOrdinal % 6) * 5.0,
      lane,
      direction,
    });
    mesh.setColorAt(
      i,
      new THREE.Color(
        train ? route.route.color : AUTOMOTIVE_PAINT_PALETTE[i % AUTOMOTIVE_PAINT_PALETTE.length],
      ),
    );
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  const queueMap = new Map<string, { routeIndex: number; direction: 1 | -1; indices: number[] }>();
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const key = `${v.routeIndex}:${v.lane}`;
    let q = queueMap.get(key);
    if (!q) {
      q = { routeIndex: v.routeIndex, direction: v.direction, indices: [] };
      queueMap.set(key, q);
    }
    q.indices.push(i);
  }
  const laneQueues = Array.from(queueMap.values());
  const leadGaps = new Float32Array(vehicles.length);
  const posX = new Float32Array(vehicles.length);
  const posZ = new Float32Array(vehicles.length);

  return { mesh, glassMesh, trimMesh, wheelMesh, lightMesh, vehicles, laneQueues, leadGaps, posX, posZ };
}

const wheelDummy = new THREE.Object3D();
const lightScale = new THREE.Vector3(0.28, 0.085, 0.06);
const lightOffsetTmp = new THREE.Vector3();

function updateMovingVehicles(
  batch: MovingVehicleBatch,
  routes: SampledRoute[],
  dt: number,
  verticalOffset: number,
  playerX?: number,
  playerZ?: number,
  frameParity = 0,
): void {
  const { mesh, glassMesh, trimMesh, wheelMesh, lightMesh, vehicles, laneQueues, leadGaps, posX, posZ } = batch;
  const isInitPass = dt === 0;
  const hasPlayer = playerX !== undefined && playerZ !== undefined && !isInitPass;
  const nearRadiusSq = 560 * 560;

  for (let qi = 0; qi < laneQueues.length; qi++) {
    const q = laneQueues[qi];
    const idxArr = q.indices;
    idxArr.sort((a, b) => vehicles[a].distance - vehicles[b].distance);
    const routeLength = routes[q.routeIndex].totalLength;
    const qLen = idxArr.length;
    for (let i = 0; i < qLen; i++) {
      const vi = idxArr[i];
      const aheadIndex = q.direction > 0 ? (i + 1) % qLen : (i - 1 + qLen) % qLen;
      let gap = (vehicles[idxArr[aheadIndex]].distance - vehicles[vi].distance) * q.direction;
      if (gap <= 0) gap += routeLength;
      leadGaps[vi] = gap;
    }
  }

  const muscleSpec = getVehicleMetricSpec('muscle');
  const axleZ = muscleSpec.length * muscleSpec.wheelBaseFrac;
  const hwHalfW = muscleSpec.width * 0.275;
  const hwHalfL = muscleSpec.length * 0.476;

  for (let i = 0; i < vehicles.length; i++) {
    const isFar =
      hasPlayer &&
      (posX[i] - playerX) * (posX[i] - playerX) + (posZ[i] - playerZ) * (posZ[i] - playerZ) > nearRadiusSq;
    if (isFar && (i & 1) !== frameParity) continue;

    const stepDt = isFar ? dt * 2 : dt;
    const vehicle = vehicles[i];
    const route = routes[vehicle.routeIndex];
    const leadGap = leadGaps[i] || route.totalLength;
    const safeSpeed = leadGap < 22
      ? vehicle.speed * THREE.MathUtils.clamp((leadGap - 7.5) / 14.5, 0, 1)
      : vehicle.speed;
    vehicle.distance =
      (vehicle.distance + safeSpeed * vehicle.direction * stepDt + route.totalLength) %
      route.totalLength;
    const sampled = sampleRoute(route, vehicle.distance);
    transitSide.set(-sampled.direction.z, 0, sampled.direction.x).normalize();
    sampled.position.addScaledVector(transitSide, vehicle.lane);
    sampled.position.y += verticalOffset;
    posX[i] = sampled.position.x;
    posZ[i] = sampled.position.z;
    const yaw =
      Math.atan2(sampled.direction.x, sampled.direction.z) +
      (vehicle.direction < 0 ? Math.PI : 0);
    const pitch = -Math.asin(THREE.MathUtils.clamp(sampled.direction.y * vehicle.direction, -0.35, 0.35));
    dummy.position.copy(sampled.position);
    dummy.rotation.set(pitch, yaw, 0, 'YXZ');
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (glassMesh) glassMesh.setMatrixAt(i, dummy.matrix);
    if (trimMesh) trimMesh.setMatrixAt(i, dummy.matrix);
    if (wheelMesh) {
      const wheelSpin = (vehicle.distance / muscleSpec.wheelR) * vehicle.direction;
      wheelDummy.rotation.set(pitch + wheelSpin, yaw, 0, 'YXZ');
      wheelDummy.scale.set(1, 1, 1);
      for (let wi = 0; wi < 2; wi++) {
        const zOff = wi === 0 ? axleZ : -axleZ;
        lightOffsetTmp.set(0, muscleSpec.wheelR, zOff).applyMatrix4(dummy.matrix);
        wheelDummy.position.copy(lightOffsetTmp);
        wheelDummy.updateMatrix();
        wheelMesh.setMatrixAt(i * 2 + wi, wheelDummy.matrix);
      }
    }
    if (lightMesh) {
      wheelDummy.matrix.copy(dummy.matrix).scale(lightScale);
      for (let li = 0; li < 4; li++) {
        const ox = li % 2 === 0 ? -hwHalfW : hwHalfW;
        const oy = li < 2 ? 0.68 : 0.82;
        const oz = li < 2 ? hwHalfL : -hwHalfL;
        lightOffsetTmp.set(ox, oy, oz).applyMatrix4(dummy.matrix);
        wheelDummy.matrix.setPosition(lightOffsetTmp);
        lightMesh.setMatrixAt(i * 4 + li, wheelDummy.matrix);
      }
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (glassMesh) glassMesh.instanceMatrix.needsUpdate = true;
  if (trimMesh) trimMesh.instanceMatrix.needsUpdate = true;
  if (wheelMesh) wheelMesh.instanceMatrix.needsUpdate = true;
  if (lightMesh) lightMesh.instanceMatrix.needsUpdate = true;
}

export function buildTransitNetwork(
  scene: THREE.Scene,
  groundHeight: (x: number, z: number) => number,
  deviceTier: DeviceTier,
  registerCollider: (collider: BuildingCollider) => void,
  abandoned = false,
): TransitNetwork {
  const highwayRoutes = sampleRoutes(HIGHWAY_ROUTES, groundHeight, 18, 95, 110);
  const subwayRoutes = sampleRoutes(
    SUBWAY_ROUTES,
    groundHeight,
    -SUBWAY_DEPTH,
    70,
    28,
  );
  buildBoxNetwork(scene, highwayRoutes, subwayRoutes, groundHeight, registerCollider);
  const metroEntrances = buildMetroStations(scene, SUBWAY_ROUTES, groundHeight);

  const densityBudget = getCityDensityBudget(deviceTier);
  const highwayTraffic = abandoned ? null : makeMovingVehicles(
    scene,
    highwayRoutes,
    densityBudget.highwayVehicles,
    false,
  );
  const metroTrains = abandoned ? null : makeMovingVehicles(scene, subwayRoutes, densityBudget.metroTrains, true);

  // Highway deck thickness is 1.35m centered on routeY (top road surface = routeY + 0.675m)
  if (highwayTraffic) updateMovingVehicles(highwayTraffic, highwayRoutes, 0, 0.68);
  if (metroTrains) updateMovingVehicles(metroTrains, subwayRoutes, 0, 1.9);

  let transitStepTick = 0;
  const CELL_SIZE = 64;
  const cellKey = (cx: number, cz: number): number => ((cx + 2048) << 12) ^ (cz + 2048);

  interface IndexedRouteSeg {
    ax: number;
    ay: number;
    az: number;
    dx: number;
    dz: number;
    dy: number;
    invLenSq: number;
  }

  const highwayGrid = new Map<number, IndexedRouteSeg[]>();
  for (const route of highwayRoutes) {
    for (let i = 1; i < route.samples.length; i++) {
      const a = route.samples[i - 1];
      const b = route.samples[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      const seg: IndexedRouteSeg = {
        ax: a.x,
        ay: a.y,
        az: a.z,
        dx,
        dz,
        dy: b.y - a.y,
        invLenSq: 1 / lenSq,
      };
      const minCX = Math.floor((Math.min(a.x, b.x) - 17.5) / CELL_SIZE);
      const maxCX = Math.floor((Math.max(a.x, b.x) + 17.5) / CELL_SIZE);
      const minCZ = Math.floor((Math.min(a.z, b.z) - 17.5) / CELL_SIZE);
      const maxCZ = Math.floor((Math.max(a.z, b.z) + 17.5) / CELL_SIZE);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const k = cellKey(cx, cz);
          let list = highwayGrid.get(k);
          if (!list) {
            list = [];
            highwayGrid.set(k, list);
          }
          list.push(seg);
        }
      }
    }
  }

  const entranceGrid = new Map<number, MetroEntrance[]>();
  for (const ent of metroEntrances) {
    const endX = ent.startX + ent.directionX * ent.length;
    const endZ = ent.startZ + ent.directionZ * ent.length;
    const minCX = Math.floor((Math.min(ent.startX, endX, ent.stationX) - 14) / CELL_SIZE);
    const maxCX = Math.floor((Math.max(ent.startX, endX, ent.stationX) + 14) / CELL_SIZE);
    const minCZ = Math.floor((Math.min(ent.startZ, endZ, ent.stationZ) - 14) / CELL_SIZE);
    const maxCZ = Math.floor((Math.max(ent.startZ, endZ, ent.stationZ) + 14) / CELL_SIZE);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = cellKey(cx, cz);
        let list = entranceGrid.get(k);
        if (!list) {
          list = [];
          entranceGrid.set(k, list);
        }
        list.push(ent);
      }
    }
  }

  const subwayGrid = new Map<number, IndexedRouteSeg[]>();
  for (const route of subwayRoutes) {
    for (let i = 1; i < route.samples.length; i++) {
      const a = route.samples[i - 1];
      const b = route.samples[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      const seg: IndexedRouteSeg = {
        ax: a.x,
        ay: a.y,
        az: a.z,
        dx,
        dz,
        dy: b.y - a.y,
        invLenSq: 1 / lenSq,
      };
      const minCX = Math.floor((Math.min(a.x, b.x) - 5.2) / CELL_SIZE);
      const maxCX = Math.floor((Math.max(a.x, b.x) + 5.2) / CELL_SIZE);
      const minCZ = Math.floor((Math.min(a.z, b.z) - 5.2) / CELL_SIZE);
      const maxCZ = Math.floor((Math.max(a.z, b.z) + 5.2) / CELL_SIZE);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const k = cellKey(cx, cz);
          let list = subwayGrid.get(k);
          if (!list) {
            list = [];
            subwayGrid.set(k, list);
          }
          list.push(seg);
        }
      }
    }
  }

  return {
    update: (dt: number, playerX?: number, playerZ?: number) => {
      if (!metroTrains || !highwayTraffic) return;
      if (dt > 0) transitStepTick++;
      const transitParity = transitStepTick & 1;
      updateMovingVehicles(highwayTraffic, highwayRoutes, dt, 0.68, playerX, playerZ, transitParity);
      updateMovingVehicles(metroTrains, subwayRoutes, dt, 1.9, playerX, playerZ, transitParity);
    },
    getHighwayHeightAt: (x, z, currentY) => {
      const bucket = highwayGrid.get(cellKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
      if (!bucket) return null;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        const t = THREE.MathUtils.clamp(
          ((x - seg.ax) * seg.dx + (z - seg.az) * seg.dz) * seg.invLenSq,
          0,
          1,
        );
        const px = seg.ax + seg.dx * t;
        const pz = seg.az + seg.dz * t;
        const ox = x - px;
        const oz = z - pz;
        if (ox * ox + oz * oz > 17 * 17) continue;
        const deckY = seg.ay + seg.dy * t + 0.65;
        if (currentY === undefined || currentY >= deckY - 5.5) return deckY;
      }
      return null;
    },
    getSubwayHeightAt: (x, z, currentY) => {
      const k = cellKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE));
      const entrances = entranceGrid.get(k);
      if (entrances) {
        for (let i = 0; i < entrances.length; i++) {
          const floor = projectMetroRampHeight(x, z, currentY, entrances[i]);
          if (floor !== null) return floor;
        }
      }

      if (currentY === undefined || currentY > 1.5) return null;
      const tunnels = subwayGrid.get(k);
      if (!tunnels) return null;
      for (let i = 0; i < tunnels.length; i++) {
        const seg = tunnels[i];
        const t = THREE.MathUtils.clamp(
          ((x - seg.ax) * seg.dx + (z - seg.az) * seg.dz) * seg.invLenSq,
          0,
          1,
        );
        const ox = x - (seg.ax + seg.dx * t);
        const oz = z - (seg.az + seg.dz * t);
        if (ox * ox + oz * oz > 4.75 * 4.75) continue;
        const floor = seg.ay + seg.dy * t + 0.18;
        if (Math.abs(currentY - floor) <= 2.25) return floor;
      }
      return null;
    },
  };
}
