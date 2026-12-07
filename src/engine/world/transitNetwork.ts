import * as THREE from 'three';
import type { DeviceTier } from './importedDistricts';
import type { BuildingCollider } from '../viceCityWorld';
import { getCityDensityBudget } from '../cityDensity';
import { getSharedVehicleGeometries } from './vehicleModels';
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
  update(dt: number): void;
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
): void {
  const mesh = new THREE.InstancedMesh(unitBox, material, batches.length);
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
  const markings: MatrixBatch[] = [];
  const barriers: MatrixBatch[] = [];
  const columns: MatrixBatch[] = [];
  const metroBeds: MatrixBatch[] = [];
  const metroRails: MatrixBatch[] = [];
  const metroWalls: MatrixBatch[] = [];
  const metroCeilings: MatrixBatch[] = [];

  for (const route of highwayRoutes) {
    for (let i = 1; i < route.samples.length; i++) {
      const a = route.samples[i - 1];
      const b = route.samples[i];
      makeBoxInstance(decks, a.x, a.y, a.z, b.x, b.y, b.z, 32, 1.25);
      for (const offset of [-12, -4, 4, 12]) {
        makeBoxInstance(
          markings,
          a.x,
          a.y,
          a.z,
          b.x,
          b.y,
          b.z,
          0.22,
          0.08,
          offset,
          0.67,
          -9,
        );
      }
      for (const side of [-16.15, 16.15]) {
        makeBoxInstance(
          barriers,
          a.x,
          a.y,
          a.z,
          b.x,
          b.y,
          b.z,
          0.32,
          1.05,
          side,
          1.1,
        );
      }
      if (i % 3 === 0) {
        const ground = groundHeight(b.x, b.z);
        const height = Math.max(2, b.y - ground - 0.6);
        const matrix = new THREE.Matrix4().compose(
          new THREE.Vector3(b.x, ground + height * 0.5, b.z),
          new THREE.Quaternion(),
          new THREE.Vector3(3.6, height, 6.8),
        );
        columns.push({ matrix });
        registerCollider({
          minX: b.x - 2.1,
          maxX: b.x + 2.1,
          minZ: b.z - 3.6,
          maxZ: b.z + 3.6,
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
    new THREE.MeshStandardMaterial({ color: 0x242a32, roughness: 0.86, metalness: 0.08 }),
    'Greater Leonida Elevated Highway Decks',
  );
  addInstancedBatch(
    scene,
    markings,
    new THREE.MeshBasicMaterial({ color: 0xf5d96b }),
    'Highway Lane Markings',
    false,
  );
  addInstancedBatch(
    scene,
    barriers,
    new THREE.MeshStandardMaterial({ color: 0x9aa6ae, roughness: 0.52, metalness: 0.74 }),
    'Highway Guard Rails',
  );
  addInstancedBatch(
    scene,
    columns,
    new THREE.MeshStandardMaterial({ color: 0x7d8790, roughness: 0.9 }),
    'Highway Support Pylons',
  );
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

function makeMovingVehicles(
  scene: THREE.Scene,
  routes: SampledRoute[],
  count: number,
  train: boolean,
): {
  mesh: THREE.InstancedMesh;
  glassMesh?: THREE.InstancedMesh;
  wheelMesh?: THREE.InstancedMesh;
  vehicles: MovingTransitVehicle[];
} {
  const muscleGeos = train ? null : getSharedVehicleGeometries('muscle');
  const geometry = train
    ? new THREE.BoxGeometry(3.2, 3.6, 18)
    : muscleGeos!.bodyGeo;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: train ? 0x173d52 : 0x0c0c0c,
    emissiveIntensity: train ? 0.7 : 0.2,
    metalness: train ? 0.68 : 0.78,
    roughness: train ? 0.3 : 0.16,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = train ? 'Leonida Metro Trains' : 'Greater Leonida Highway Traffic';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  let glassMesh: THREE.InstancedMesh | undefined;
  let wheelMesh: THREE.InstancedMesh | undefined;
  if (!train && muscleGeos) {
    glassMesh = new THREE.InstancedMesh(
      muscleGeos.glassGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x091018,
        metalness: 0.15,
        roughness: 0.05,
        clearcoat: 1.0,
      }),
      count,
    );
    glassMesh.name = 'Greater Leonida Highway Traffic Glass';
    glassMesh.frustumCulled = false;
    glassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(glassMesh);

    const axleGeo = new THREE.CylinderGeometry(0.35, 0.35, 1.92, 10);
    axleGeo.rotateZ(Math.PI / 2);
    wheelMesh = new THREE.InstancedMesh(
      axleGeo,
      new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.72, metalness: 0.18 }),
      count * 2,
    );
    wheelMesh.name = 'Greater Leonida Highway Wheels';
    wheelMesh.frustumCulled = false;
    wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wheelMesh);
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
      : direction * (laneIndex % 2 === 0 ? 6.8 : 11.2);
    vehicles.push({
      routeIndex,
      distance: ((routeOrdinal / vehiclesPerRoute) * route.totalLength) % route.totalLength,
      speed: train ? 36 + (laneIndex % 4) * 5 : 48 + (routeOrdinal % 6) * 5.0,
      lane,
      direction,
    });
    const highwayColors = [0xf0f2f4, 0x1c2f48, 0x9d1d2c, 0xd8a72f, 0x4b5563, 0x168a8a, 0x111317];
    mesh.setColorAt(
      i,
      new THREE.Color(train ? route.route.color : highwayColors[i % highwayColors.length]),
    );
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  return { mesh, glassMesh, wheelMesh, vehicles };
}

const wheelDummy = new THREE.Object3D();

function updateMovingVehicles(
  mesh: THREE.InstancedMesh,
  routes: SampledRoute[],
  vehicles: MovingTransitVehicle[],
  dt: number,
  verticalOffset: number,
  glassMesh?: THREE.InstancedMesh,
  wheelMesh?: THREE.InstancedMesh,
): void {
  const queues = new Map<string, MovingTransitVehicle[]>();
  for (const vehicle of vehicles) {
    const key = `${vehicle.routeIndex}:${vehicle.lane}`;
    const queue = queues.get(key);
    if (queue) queue.push(vehicle);
    else queues.set(key, [vehicle]);
  }
  const leadGaps = new Map<MovingTransitVehicle, number>();
  for (const queue of queues.values()) {
    queue.sort((a, b) => a.distance - b.distance);
    const routeLength = routes[queue[0].routeIndex].totalLength;
    for (let i = 0; i < queue.length; i++) {
      const vehicle = queue[i];
      const aheadIndex = vehicle.direction > 0
        ? (i + 1) % queue.length
        : (i - 1 + queue.length) % queue.length;
      let gap = (queue[aheadIndex].distance - vehicle.distance) * vehicle.direction;
      if (gap <= 0) gap += routeLength;
      leadGaps.set(vehicle, gap);
    }
  }

  for (let i = 0; i < vehicles.length; i++) {
    const vehicle = vehicles[i];
    const route = routes[vehicle.routeIndex];
    const leadGap = leadGaps.get(vehicle) ?? route.totalLength;
    const safeSpeed = leadGap < 22
      ? vehicle.speed * THREE.MathUtils.clamp((leadGap - 7.5) / 14.5, 0, 1)
      : vehicle.speed;
    vehicle.distance =
      (vehicle.distance + safeSpeed * vehicle.direction * dt + route.totalLength) %
      route.totalLength;
    const sampled = sampleRoute(route, vehicle.distance);
    transitSide.set(-sampled.direction.z, 0, sampled.direction.x).normalize();
    sampled.position.addScaledVector(transitSide, vehicle.lane);
    sampled.position.y += verticalOffset;
    const yaw =
      Math.atan2(sampled.direction.x, sampled.direction.z) +
      (vehicle.direction < 0 ? Math.PI : 0);
    const pitch = -Math.asin(THREE.MathUtils.clamp(sampled.direction.y * vehicle.direction, -0.35, 0.35));
    dummy.position.copy(sampled.position);
    dummy.rotation.order = 'YXZ';
    dummy.rotation.set(pitch, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (glassMesh) glassMesh.setMatrixAt(i, dummy.matrix);
    if (wheelMesh) {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      for (let wi = 0; wi < 2; wi++) {
        const zOff = wi === 0 ? 1.44 : -1.44;
        wheelDummy.position.set(
          sampled.position.x + sinY * zOff,
          sampled.position.y + 0.35,
          sampled.position.z + cosY * zOff,
        );
        wheelDummy.rotation.set(pitch, yaw, 0);
        wheelDummy.updateMatrix();
        wheelMesh.setMatrixAt(i * 2 + wi, wheelDummy.matrix);
      }
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (glassMesh) glassMesh.instanceMatrix.needsUpdate = true;
  if (wheelMesh) wheelMesh.instanceMatrix.needsUpdate = true;
}

export function buildTransitNetwork(
  scene: THREE.Scene,
  groundHeight: (x: number, z: number) => number,
  deviceTier: DeviceTier,
  registerCollider: (collider: BuildingCollider) => void,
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
  const highwayTraffic = makeMovingVehicles(
    scene,
    highwayRoutes,
    densityBudget.highwayVehicles,
    false,
  );
  const metroTrains = makeMovingVehicles(scene, subwayRoutes, densityBudget.metroTrains, true);

  updateMovingVehicles(
    highwayTraffic.mesh,
    highwayRoutes,
    highwayTraffic.vehicles,
    0,
    0.04,
    highwayTraffic.glassMesh,
    highwayTraffic.wheelMesh,
  );
  updateMovingVehicles(metroTrains.mesh, subwayRoutes, metroTrains.vehicles, 0, 1.9);

  return {
    update: (dt) => {
      updateMovingVehicles(
        highwayTraffic.mesh,
        highwayRoutes,
        highwayTraffic.vehicles,
        dt,
        0.04,
        highwayTraffic.glassMesh,
        highwayTraffic.wheelMesh,
      );
      updateMovingVehicles(metroTrains.mesh, subwayRoutes, metroTrains.vehicles, dt, 1.9);
    },
    getHighwayHeightAt: (x, z, currentY) => {
      for (const route of highwayRoutes) {
        for (let i = 1; i < route.samples.length; i++) {
          const a = route.samples[i - 1];
          const b = route.samples[i];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const lengthSq = dx * dx + dz * dz;
          if (lengthSq < 0.01) continue;
          const t = THREE.MathUtils.clamp(
            ((x - a.x) * dx + (z - a.z) * dz) / lengthSq,
            0,
            1,
          );
          const px = a.x + dx * t;
          const pz = a.z + dz * t;
          if ((x - px) ** 2 + (z - pz) ** 2 > 17 ** 2) continue;
          const deckY = THREE.MathUtils.lerp(a.y, b.y, t) + 0.65;
          if (currentY === undefined || currentY >= deckY - 5.5) return deckY;
        }
      }
      return null;
    },
    getSubwayHeightAt: (x, z, currentY) => {
      for (const entrance of metroEntrances) {
        const floor = projectMetroRampHeight(x, z, currentY, entrance);
        if (floor !== null) return floor;
      }

      if (currentY === undefined) return null;
      for (const route of subwayRoutes) {
        for (let index = 1; index < route.samples.length; index++) {
          const a = route.samples[index - 1];
          const b = route.samples[index];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const lengthSq = dx * dx + dz * dz;
          if (lengthSq < 0.01) continue;
          const t = THREE.MathUtils.clamp(
            ((x - a.x) * dx + (z - a.z) * dz) / lengthSq,
            0,
            1,
          );
          const floorX = a.x + dx * t;
          const floorZ = a.z + dz * t;
          if (Math.hypot(x - floorX, z - floorZ) > 4.75) continue;
          const floor = THREE.MathUtils.lerp(a.y, b.y, t) + 0.18;
          if (Math.abs(currentY - floor) <= 2.25) return floor;
        }
      }
      return null;
    },
  };
}
