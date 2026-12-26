import * as THREE from 'three';
import type { BuildingCollider, LiftableWorldAsset } from '../viceCityWorld';
import {
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  getGroundHeightAt,
  isCityParkBlock,
  isReservedCorridorBlock,
} from './worldLayout';
import type { DistrictBuildOutput } from './landmarksAndDistricts';
import {
  createBillboardCloudMaterial,
  createGroundContactShadowMaterial,
  createLightPoolDecalMaterial,
  createNeonSignMaterial,
  createPalmBarkMaterial,
  createVolumetricLampConeMaterial,
  sharedWindStrengthUniform,
  sharedWorldTimeUniform,
} from './worldMaterials';
import {
  type ParkedVehicleKind,
  getVehicleMetricSpec,
  getSharedVehicleGeometries,
  getSharedAutomotiveMaterials,
  getSharedMergedVehicleDetailGeometry,
  getSharedMergedVehicleDetailMaterial,
  getVehicleBodyDetailMaps,
  buildVehicleDetailLayout,
} from './vehicleModels';






const PALM_TRUNK_HEIGHT = 8.8;

/**
 * Builds a gracefully curved, tapered tropical palm trunk with horizontal leaf-scar ring undulations
 * and swollen root base (`y = 0 -> 8.8m`, top crownshaft centered near `(0.34, 8.8, 0)`).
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

export type TrafficAxis = 'x' | 'z';
export type TrafficLightState = 'green' | 'yellow' | 'red';

export interface TrafficSignalNetwork {
  update(dt: number): void;
  shouldStop(
    axis: TrafficAxis,
    direction: number,
    x: number,
    z: number,
  ): boolean;
  shouldPedestrianWait?: (
    axis: TrafficAxis,
    x: number,
    z: number,
  ) => boolean;
}

export interface StreetAtmosphereBuildOutput {
  cloudGroup: THREE.Group;
  trafficSignals: TrafficSignalNetwork;
}

export function getTrafficLightState(
  axis: TrafficAxis,
  intersectionX: number,
  intersectionZ: number,
  elapsed: number,
): TrafficLightState {
  const gridX = Math.round(intersectionX / 80);
  const gridZ = Math.round(intersectionZ / 80);
  const stagger = ((gridX * 7 + gridZ * 11) % 30 + 30) % 30;
  const phase = (elapsed + stagger) % 30;
  if (phase < 12) return axis === 'x' ? 'green' : 'red';
  if (phase < 14) return axis === 'x' ? 'yellow' : 'red';
  if (phase < 16) return 'red';
  if (phase < 28) return axis === 'z' ? 'green' : 'red';
  if (phase < 29.5) return axis === 'z' ? 'yellow' : 'red';
  return 'red';
}

export function buildStreetPropsAndAtmosphere(
  scene: THREE.Scene,
  texLoader: THREE.TextureLoader,
  districtOut: DistrictBuildOutput,
  registerCollider: (b: BuildingCollider) => void,
  liftableAssets: LiftableWorldAsset[],
  rand: () => number,
): StreetAtmosphereBuildOutput {
  const dummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ============================================================================
  // 1. SCULPTED 3D AUTOMOTIVE STREET VEHICLES + FLUSH SKY-REFLECTIVE GLASS + AO!
  // ============================================================================
  // Photorealistic GTA 6 metallic clearcoat automotive paint finishes (zero cartoon toy colors!)
  const carPaintPalette = [
    new THREE.Color(0x242a34), // Anthracite Slate Metallic
    new THREE.Color(0x464e5a), // Grigio Gunmetal Metallic
    new THREE.Color(0xa4acb6), // Liquid Iridium Silver
    new THREE.Color(0xeef1f5), // Pearl Bianco White
    new THREE.Color(0x1d4078), // Miami Sapphire Metallic
    new THREE.Color(0x991b28), // Corsa Crimson Metallic
    new THREE.Color(0x90887d), // Champagne Pewter Metallic
    new THREE.Color(0x1f5240), // Coastal Emerald Metallic
    new THREE.Color(0x4b6378), // Ocean Slate Metallic
  ];

  const vehiclePlacements: ParkedVehiclePlacement[] = [];

  // Hero-scale sculpted showcase vehicles & heavy trucks framed neatly along spawn curbs
  const heroScaleShowcase: Array<[number, number, number, ParkedVehicleKind, number]> = [
    [11.35, 32, 0, 'suv', 0x242a34],            // Anthracite Luxury SUV on East curb
    [-11.35, 38, Math.PI, 'bus', 0xe2e8f0],     // Metro Transit Coach across the street
    [-11.35, 56, Math.PI, 'pickup', 0x1d4078],  // Miami Sapphire 4x4 Crew-Cab Pickup Truck
    [11.35, 48, 0, 'police', 0x222834],         // Leonida PD Interceptor Cruiser
    [-11.35, -34, Math.PI, 'van', 0xeef1f5],    // Commercial Sprinter Van
    [11.35, -32, 0, 'muscle', 0x991b28],        // Corsa Crimson Widebody Muscle Car
    [11.35, -48, 0, 'sedan', 0xa4acb6],         // Executive Sport Sedan
    [32, 11.35, Math.PI / 2, 'pickup', 0x991b28],
    [-34, 11.35, -Math.PI / 2, 'boxtruck', 0xeef1f5], // Commercial Box Freight Truck
    [-32, -11.35, -Math.PI / 2, 'sedan', 0x464e5a],
    [112, 134, 0.25, 'pickup', 0x1f5240],
    [126, 134, -0.2, 'boxtruck', 0xe2e8f0],
    [-195, -92, Math.PI / 2, 'boxtruck', 0xeef1f5],
    [-275, -92, Math.PI / 2, 'boxtruck', 0xa4acb6],
  ];
  for (const [vx, vz, rot, kind, hex] of heroScaleShowcase) {
    vehiclePlacements.push({ x: vx, y: 0, z: vz, rotY: rot, kind, color: new THREE.Color(hex) });
  }

  const pickKind = (r: number, isOceanDr: boolean): ParkedVehicleKind => {
    if (isOceanDr) {
      if (r < 0.28) return 'muscle';
      if (r < 0.56) return 'suv';
      if (r < 0.76) return 'sedan';
      if (r < 0.88) return 'pickup';
      if (r < 0.95) return 'police';
      return 'bus';
    }
    if (r < 0.26) return 'sedan';
    if (r < 0.48) return 'suv';
    if (r < 0.64) return 'pickup';
    if (r < 0.76) return 'muscle';
    if (r < 0.85) return 'van';
    if (r < 0.92) return 'boxtruck';
    if (r < 0.97) return 'police';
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
      if (ax === 0 && Math.abs(z) < 64) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      if (rand() < 0.38) continue;

      const side = rand() > 0.5 ? 1 : -1;
      const candX = ax + side * 11.35;
      if (vehiclePlacements.some((p) => Math.abs(p.x - candX) < 3.4 && Math.abs(p.z - z) < 12.5)) {
        continue;
      }
      const kind = pickKind(rand(), isOceanDr);
      vehiclePlacements.push({
        x: candX,
        y: 0,
        z,
        rotY: side > 0 ? 0 : Math.PI,
        kind,
        color:
          kind === 'police'
            ? new THREE.Color(0x222834)
            : kind === 'bus'
              ? new THREE.Color(0xe2e8f0)
              : carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
      });
    }
  }

  // Star Island, Vice Beach East, Fisher Reef & Port Vice curbside SUVs / Muscle Cars / Sedans
  for (const ax of [880, 1120, 1360, 1840, 2240, 3200, 3360]) {
    const zStart = ax >= 3000 ? -1960 : -680;
    const zEnd = ax >= 3000 ? -1180 : ax >= 1800 ? 2360 : 680;
    for (let z = zStart; z <= zEnd; z += 110) {
      if (Math.abs(z % 80) < 22 || Math.abs(z - 360) < 35 || Math.abs(z - -1280) < 35) continue;
      if (getGroundHeightAt(ax + 11.35, z, 0) < -0.05) continue;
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

  // Suburban Driveway SUVs, Pickup Trucks, Sedans & Vans
  for (let i = 0; i < Math.min(95, districtOut.suburbanDriveways.length); i++) {
    const dw = districtOut.suburbanDriveways[i];
    const r = rand();
    const kind: ParkedVehicleKind =
      r < 0.34 ? 'suv' : r < 0.62 ? 'pickup' : r < 0.86 ? 'sedan' : 'van';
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
    localX?: number;
    localY?: number;
    localZ?: number;
  }

  interface ContactShadowEntry {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    rotY: number;
  }

  const allKinds: ParkedVehicleKind[] = [
    'sedan',
    'muscle',
    'suv',
    'van',
    'pickup',
    'boxtruck',
    'police',
    'bus',
  ];
  const byKind: Record<ParkedVehicleKind, ParkedVehiclePlacement[]> = {
    sedan: [],
    muscle: [],
    suv: [],
    van: [],
    pickup: [],
    boxtruck: [],
    police: [],
    bus: [],
  };
  const vpKindSlot = new Map<ParkedVehiclePlacement, number>();
  for (const vp of vehiclePlacements) {
    vpKindSlot.set(vp, byKind[vp.kind].length);
    byKind[vp.kind].push(vp);
  }

  // Shared automotive panel-seamed clearcoat paint & A/B/C pillar framed glass materials!
  const sharedAutoMats = getSharedAutomotiveMaterials();
  const automotivePaintMat = sharedAutoMats.paintMat;
  const automotiveGlassMat = sharedAutoMats.glassMat;
  const automotiveDetailMat = getSharedMergedVehicleDetailMaterial();

  const bodyGeoByKind = {} as Record<ParkedVehicleKind, THREE.BufferGeometry>;
  const glassGeoByKind = {} as Record<ParkedVehicleKind, THREE.BufferGeometry>;
  const detailGeoByKind = {} as Record<ParkedVehicleKind, THREE.BufferGeometry>;
  const bodyInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;
  const glassInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;
  const detailInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;

  // Spawn 1 sculpted body + 1 flush raked glass + 1 merged 3D detail (hood domes, grilles, diffusers, B-pillars, dashboards) InstancedMesh per class
  for (const kind of allKinds) {
    const list = byKind[kind];
    if (list.length === 0) continue;

    const { bodyGeo, glassGeo } = getSharedVehicleGeometries(kind);
    const detailGeo = getSharedMergedVehicleDetailGeometry(kind);
    bodyGeoByKind[kind] = bodyGeo;
    glassGeoByKind[kind] = glassGeo;
    detailGeoByKind[kind] = detailGeo;

    const bodyInst = new THREE.InstancedMesh(bodyGeo, automotivePaintMat, list.length);
    bodyInst.castShadow = true;
    bodyInst.receiveShadow = true;

    const glassInst = new THREE.InstancedMesh(glassGeo, automotiveGlassMat, list.length);
    glassInst.castShadow = false;
    glassInst.receiveShadow = true;

    const detailInst = new THREE.InstancedMesh(detailGeo, automotiveDetailMat, list.length);
    detailInst.castShadow = false;
    detailInst.receiveShadow = true;
    bodyInst.userData.detailRange = glassInst.userData.detailRange = 220;
    detailInst.userData.detailRange = 118;

    list.forEach((vp, idx) => {
      dummy.position.set(vp.x, vp.y, vp.z);
      dummy.rotation.set(0, vp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);
      bodyInst.setColorAt(idx, vp.color);
      glassInst.setMatrixAt(idx, dummy.matrix);
      detailInst.setMatrixAt(idx, dummy.matrix);
    });
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    scene.add(bodyInst, glassInst, detailInst);
    bodyInstByKind[kind] = bodyInst;
    glassInstByKind[kind] = glassInst;
    detailInstByKind[kind] = detailInst;
  }

  const wheelEntries: Array<{
    x: number;
    y: number;
    z: number;
    r: number;
    w: number;
    rotY: number;
    localX: number;
    localY: number;
    localZ: number;
  }> = [];
  const trimBoxes: BoxEntry[] = []; // Splitters, honeycomb grilles, chrome exhausts, mirrors, handles, pushbars
  const plateBoxes: BoxEntry[] = [];
  const policeDoorBoxes: BoxEntry[] = [];
  const cargoBoxes: BoxEntry[] = [];
  const lightBoxes: BoxEntry[] = [];
  const contactShadows: ContactShadowEntry[] = [];

  const whiteCol = new THREE.Color(0xebedf0);
  const chromeCol = new THREE.Color(0xcfd6df);
  const darkGrilleCol = new THREE.Color(0x0c0e12);
  const busStripeCol = new THREE.Color(0x164e78);
  const headCol = new THREE.Color(0xeef6ff);
  const drlCol = new THREE.Color(0xdff6ff);
  const tailCol = new THREE.Color(0xd9142b);
  const reverseCol = new THREE.Color(0xf8fafc);
  const policeBlue = new THREE.Color(0x0090ff);
  const busAmber = new THREE.Color(0xf5a623);

  const localOffset = (vx: number, vz: number, rotY: number, ox: number, oz: number): [number, number] => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    return [vx + ox * cos + oz * sin, vz - ox * sin + oz * cos];
  };

  interface RecordedVehicleParts {
    vp: ParkedVehiclePlacement;
    aoIdx: number;
    wheelStart: number;
    wheelCount: number;
    trimStart: number;
    trimCount: number;
    plateStart: number;
    plateCount: number;
    policeDoorIdx: number;
    cargoBoxIdx: number;
    lightStart: number;
    lightCount: number;
  }
  const recordedVehicles: RecordedVehicleParts[] = [];
  const detailLayoutCache = new Map<ParkedVehicleKind, ReturnType<typeof buildVehicleDetailLayout>>();

  for (const vp of vehiclePlacements) {
    const spec = getVehicleMetricSpec(vp.kind);
    const width = spec.width;
    const length = spec.length;
    const wheelR = spec.wheelR;

    const aoIdx = contactShadows.length;
    const wheelStart = wheelEntries.length;
    const trimStart = trimBoxes.length;
    const plateStart = plateBoxes.length;
    const lightStart = lightBoxes.length;
    let policeDoorIdx = -1;
    let cargoBoxIdx = -1;

    const pushVehTrim = (ox: number, oy: number, oz: number, w: number, h: number, d: number, color: THREE.Color) => {
      const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, ox, oz);
      trimBoxes.push({ x: wx, y: vp.y + oy, z: wz, w, h, d, rotY: vp.rotY, color, localX: ox, localY: oy, localZ: oz });
    };
    const pushVehLight = (ox: number, oy: number, oz: number, w: number, h: number, d: number, color: THREE.Color) => {
      const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, ox, oz);
      lightBoxes.push({ x: wx, y: vp.y + oy, z: wz, w, h, d, rotY: vp.rotY, color, localX: ox, localY: oy, localZ: oz });
    };

    // Soft radial Ground-Contact AO Shadow quad under EVERY parked vehicle!
    contactShadows.push({
      x: vp.x,
      y: vp.y + 0.025,
      z: vp.z,
      w: width * 1.26,
      d: length * 1.13,
      rotY: vp.rotY,
    });

    let layout = detailLayoutCache.get(vp.kind);
    if (!layout) {
      layout = buildVehicleDetailLayout(vp.kind);
      detailLayoutCache.set(vp.kind, layout);
    }

    for (const part of layout.trim) {
      if (part.role === 'police_door') {
        const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, part.x, part.z);
        policeDoorIdx = policeDoorBoxes.length;
        policeDoorBoxes.push({
          x: wx,
          y: vp.y + part.y,
          z: wz,
          w: part.w,
          h: part.h,
          d: part.d,
          rotY: vp.rotY,
          localX: part.x,
          localY: part.y,
          localZ: part.z,
        });
        continue;
      }
      if (part.role === 'cargo_box') {
        const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, part.x, part.z);
        cargoBoxIdx = cargoBoxes.length;
        cargoBoxes.push({
          x: wx,
          y: vp.y + part.y,
          z: wz,
          w: part.w,
          h: part.h,
          d: part.d,
          rotY: vp.rotY,
          localX: part.x,
          localY: part.y,
          localZ: part.z,
        });
        continue;
      }
      if (part.role === 'plate') {
        const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, part.x, part.z);
        plateBoxes.push({
          x: wx,
          y: vp.y + part.y,
          z: wz,
          w: part.w,
          h: part.h,
          d: part.d,
          rotY: vp.rotY,
          localX: part.x,
          localY: part.y,
          localZ: part.z,
        });
        continue;
      }
      const col =
        part.role === 'chrome'
          ? chromeCol
          : part.role === 'body_paint'
            ? vp.color
            : part.role === 'bus_stripe'
              ? busStripeCol
              : darkGrilleCol;
      pushVehTrim(part.x, part.y, part.z, part.w, part.h, part.d, col);
    }

    for (const lPart of layout.lights) {
      const col =
        lPart.role === 'headlight'
          ? headCol
          : lPart.role === 'drl'
            ? drlCol
            : lPart.role === 'taillight' || lPart.role === 'marker_red'
              ? tailCol
              : lPart.role === 'reverse'
                ? reverseCol
                : lPart.role === 'strobe_red'
                  ? tailCol
                  : lPart.role === 'strobe_blue'
                    ? policeBlue
                    : busAmber;
      pushVehLight(lPart.x, lPart.y, lPart.z, lPart.w, lPart.h, lPart.d, col);
    }

    // 4 Sculpted 24-Seg Y-Spoke Alloy Wheels with brake rotors & calipers sitting flush inside wheel arches
    const wheelBaseZ = length * spec.wheelBaseFrac;
    const trackX = width * 0.468;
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
          localX: sx,
          localY: wheelR,
          localZ: sz,
        });
      }
    }

    recordedVehicles.push({
      vp,
      aoIdx,
      wheelStart,
      wheelCount: wheelEntries.length - wheelStart,
      trimStart,
      trimCount: trimBoxes.length - trimStart,
      plateStart,
      plateCount: plateBoxes.length - plateStart,
      policeDoorIdx,
      cargoBoxIdx,
      lightStart,
      lightCount: lightBoxes.length - lightStart,
    });
  }

  const sharedWheelGeo = getSharedVehicleGeometries('sedan').wheelGeo;
  const sharedWheelMat = sharedAutoMats.wheelMat;

  const vehicleWheelInst = new THREE.InstancedMesh(
    sharedWheelGeo,
    sharedWheelMat,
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

  let plateInst: THREE.InstancedMesh | null = null;
  if (plateBoxes.length > 0) {
    plateInst = new THREE.InstancedMesh(unitBox, sharedAutoMats.plateMat, plateBoxes.length);
    plateBoxes.forEach((pl, idx) => {
      dummy.position.set(pl.x, pl.y, pl.z);
      dummy.rotation.set(0, pl.rotY, 0);
      dummy.scale.set(pl.w, pl.h, pl.d);
      dummy.updateMatrix();
      plateInst!.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(plateInst);
  }

  let policeDoorInst: THREE.InstancedMesh | null = null;
  if (policeDoorBoxes.length > 0) {
    policeDoorInst = new THREE.InstancedMesh(unitBox, sharedAutoMats.policeDoorMat, policeDoorBoxes.length);
    policeDoorBoxes.forEach((pb, idx) => {
      dummy.position.set(pb.x, pb.y, pb.z);
      dummy.rotation.set(0, pb.rotY, 0);
      dummy.scale.set(pb.w, pb.h, pb.d);
      dummy.updateMatrix();
      policeDoorInst!.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(policeDoorInst);
  }

  let cargoBoxInst: THREE.InstancedMesh | null = null;
  if (cargoBoxes.length > 0) {
    cargoBoxInst = new THREE.InstancedMesh(unitBox, sharedAutoMats.cargoBoxMat, cargoBoxes.length);
    cargoBoxInst.castShadow = true;
    cargoBoxes.forEach((cb, idx) => {
      dummy.position.set(cb.x, cb.y, cb.z);
      dummy.rotation.set(0, cb.rotY, 0);
      dummy.scale.set(cb.w, cb.h, cb.d);
      dummy.updateMatrix();
      cargoBoxInst!.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(cargoBoxInst);
  }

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

  for (const part of [vehicleWheelInst, vehicleTrimInst, vehicleLightInst, plateInst, policeDoorInst, cargoBoxInst]) {
    if (part) part.userData.detailRange = 220;
  }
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
  const hydrantRedCol = new THREE.Color(0xb82424);
  const hydrantChromeCol = new THREE.Color(0xcad1db);
  const meterDarkCol = new THREE.Color(0x24282e);
  const shelterDarkCol = new THREE.Color(0x1f2328);
  const curbConcreteCol = new THREE.Color(0xa29d93);
  const curbSafetyYellowCol = new THREE.Color(0xc99622);

  // Raised 3D Concrete Sidewalk Curbs & Yellow Corner No-Parking Ends on Downtown / Midtown / Beach blocks (1 batched draw call!)
  for (let bx = -280; bx <= 280; bx += 80) {
    for (let bz = -680; bz <= 680; bz += 80) {
      if (isCityParkBlock(bx, bz) || isReservedCorridorBlock(bx, bz)) continue;
      const gH = getGroundHeightAt(bx, bz, 0);
      if (gH < -0.02 || gH > 0.08) continue;

      for (const side of [-1, 1]) {
        const cx = bx + side * 26.88;
        const cz = bz + side * 26.88;
        solidProps.push({ x: cx, y: 0.07, z: bz, w: 0.28, h: 0.14, d: 44.2, rotY: 0, color: curbConcreteCol });
        solidProps.push({ x: bx, y: 0.07, z: cz, w: 44.2, h: 0.14, d: 0.28, rotY: 0, color: curbConcreteCol });
        for (const endSide of [-1, 1]) {
          solidProps.push({ x: cx, y: 0.075, z: bz + endSide * 24.1, w: 0.30, h: 0.15, d: 4.0, rotY: 0, color: curbSafetyYellowCol });
          solidProps.push({ x: bx + endSide * 24.1, y: 0.075, z: cz, w: 4.0, h: 0.15, d: 0.30, rotY: 0, color: curbSafetyYellowCol });
        }
      }
    }
  }

  const portalTrimStone = new THREE.Color(0xd8d2c6);
  const portalDoorBronze = new THREE.Color(0x222730);
  for (const sb of districtOut.storefrontAnchorBlocks) {
    const awColA = awningPalette[Math.floor(rand() * awningPalette.length)];
    const awColB = awningPalette[Math.floor(rand() * awningPalette.length)];
    const wingLenZ = Math.max(5.5, sb.halfD - 5.2);
    const wingOffZ = 4.2 + wingLenZ * 0.5;
    const wingLenX = Math.max(5.5, sb.halfW - 5.2);
    const wingOffX = 4.2 + wingLenX * 0.5;
    // 360-degree high-clearance (y = 5.45m, 3x human height!) paired storefront wing awnings + central 3D entrance portals on ALL 4 SIDES!
    for (const side of [-1, 1]) {
      const fx = sb.x + side * (sb.halfW + 0.82);
      for (const wSign of [-1, 1]) {
        solidProps.push({
          x: fx,
          y: 5.45,
          z: sb.z + wSign * wingOffZ,
          w: 1.72,
          h: 0.36,
          d: wingLenZ,
          rotY: 0,
          color: side < 0 ? awColA : awColB,
        });
      }
      const fz = sb.z + side * (sb.halfD + 0.82);
      for (const wSign of [-1, 1]) {
        solidProps.push({
          x: sb.x + wSign * wingOffX,
          y: 5.45,
          z: fz,
          w: wingLenX,
          h: 0.36,
          d: 1.72,
          rotY: 0,
          color: side < 0 ? awColB : awColA,
        });
      }

      // 3D Stone/Bronze Street-Level Entrance Portals on Art-Deco Ocean Drive & Little Havana blocks (`sb.x >= 220 || sb.x <= -200`)
      if (sb.x >= 220 || sb.x <= -200) {
        const px = sb.x + side * (sb.halfW + 0.2);
        solidProps.push(
          { x: px, y: 2.9, z: sb.z - 2.1, w: 0.44, h: 5.8, d: 0.48, rotY: 0, color: portalTrimStone },
          { x: px, y: 2.9, z: sb.z + 2.1, w: 0.44, h: 5.8, d: 0.48, rotY: 0, color: portalTrimStone },
          { x: px + side * 0.06, y: 5.95, z: sb.z, w: 0.56, h: 0.44, d: 4.9, rotY: 0, color: portalTrimStone },
          { x: px - side * 0.06, y: 2.05, z: sb.z, w: 0.16, h: 4.1, d: 0.18, rotY: 0, color: portalDoorBronze },
        );
        const pz = sb.z + side * (sb.halfD + 0.2);
        solidProps.push(
          { x: sb.x - 2.1, y: 2.9, z: pz, w: 0.48, h: 5.8, d: 0.44, rotY: 0, color: portalTrimStone },
          { x: sb.x + 2.1, y: 2.9, z: pz, w: 0.48, h: 5.8, d: 0.44, rotY: 0, color: portalTrimStone },
          { x: sb.x, y: 5.95, z: pz + side * 0.06, w: 4.9, h: 0.44, d: 0.56, rotY: 0, color: portalTrimStone },
          { x: sb.x, y: 2.05, z: pz - side * 0.06, w: 0.18, h: 4.1, d: 0.16, rotY: 0, color: portalDoorBronze },
        );
      }
    }
  }

  for (const ax of [-800, -480, -240, -160, -80, 0, 80, 160, 240, 320]) {
    for (let bz = -840; bz <= 840; bz += 80) {
      if (isReservedCorridorBlock(ax, bz)) continue;
      if (isCityParkBlock(ax + 15, bz) || isCityParkBlock(ax - 15, bz)) continue;
      const hEast = getGroundHeightAt(ax + 15, bz, 0);
      const hWest = getGroundHeightAt(ax - 15, bz, 0);
      if (hEast < -0.05 || hEast > 0.35 || hWest < -0.05 || hWest > 0.35) continue;

      // Avoid Spawn Avenue Skyway columns & station along x = -15.6 (place West furniture on East curb instead!)
      const onSkywayBlock = ax === 0 && Math.abs(bz) <= 340;
      const westSide = onSkywayBlock ? 1 : -1;

      // 3-Piece Sculpted Street Fire Hydrant (Base Flange + Octagonal Barrel + Side Hose Nozzles & Dome Cap)
      const hx = ax + 13.8;
      const hz = bz + 21;
      solidProps.push({ x: hx, y: 0.08, z: hz, w: 0.40, h: 0.16, d: 0.40, rotY: 0, color: meterDarkCol });
      solidProps.push({ x: hx, y: 0.42, z: hz, w: 0.28, h: 0.64, d: 0.28, rotY: 0, color: hydrantRedCol });
      solidProps.push({ x: hx, y: 0.56, z: hz, w: 0.44, h: 0.14, d: 0.14, rotY: 0, color: hydrantChromeCol });
      solidProps.push({ x: hx, y: 0.79, z: hz, w: 0.22, h: 0.14, d: 0.22, rotY: 0, color: hydrantChromeCol });

      // Sidewalk Parking Meters beside Downtown Curb Parking Bays
      if (Math.abs(ax) <= 240 && Math.abs(bz) <= 520) {
        for (const pzOff of [-22, 6]) {
          const pmx = ax + westSide * 13.55;
          const pmz = bz + pzOff;
          solidProps.push({ x: pmx, y: 0.58, z: pmz, w: 0.08, h: 1.16, d: 0.08, rotY: 0, color: meterDarkCol });
          solidProps.push({ x: pmx, y: 1.24, z: pmz, w: 0.18, h: 0.28, d: 0.15, rotY: 0, color: hydrantChromeCol });
        }
      }

      // Municipal trash bin + sidewalk bench + ground contact shadows
      solidProps.push({
        x: ax + westSide * 14.3,
        y: 0.54,
        z: bz - 16,
        w: 0.56,
        h: 1.08,
        d: 0.56,
        rotY: 0,
        color: binTealCol,
      });
      contactShadows.push({ x: ax + westSide * 14.3, y: 0.025, z: bz - 16, w: 0.95, d: 0.95, rotY: 0 });

      solidProps.push({
        x: ax + westSide * 14.45,
        y: 0.42,
        z: bz,
        w: 0.65,
        h: 0.84,
        d: 1.95,
        rotY: 0,
        color: benchWoodCol,
      });
      contactShadows.push({ x: ax + westSide * 14.45, y: 0.025, z: bz, w: 1.15, d: 2.35, rotY: 0 });

      // Glass Transit Bus Shelter + Ground-Contact AO Shadow Quad (seated along curb strip so 360-deg sidewalks stay wide open)!
      if (Math.abs(bz % 160) === 40 || (ax === 0 && bz === 40)) {
        const sx = ax + westSide * 14.65;
        const sz = bz - 18;
        contactShadows.push({ x: sx + westSide * 0.15, y: 0.025, z: sz, w: 2.45, d: 5.05, rotY: 0 });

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
          x: sx + westSide * 0.68,
          y: 1.26,
          z: sz - 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx + westSide * 0.68,
          y: 1.26,
          z: sz + 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx + westSide * 0.35,
          y: 0.44,
          z: sz,
          w: 0.52,
          h: 0.48,
          d: 2.6,
          rotY: 0,
          color: benchWoodCol,
        });
        shelterGlassBoxes.push({
          x: sx + westSide * 0.68,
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

  // Register EVERY parked car, SUV, van, pickup truck, box freight truck, police cruiser & city bus as liftable & throwable!
  const kindDisplayNames: Record<ParkedVehicleKind, string> = {
    sedan: 'Executive Sport Sedan',
    muscle: 'Widebody Fastback Muscle',
    suv: 'Luxury Full-Size SUV',
    van: 'Commercial Sprinter Van',
    pickup: '4x4 Crew-Cab Pickup Truck',
    boxtruck: 'Commercial Box Freight Truck',
    police: 'Leonida PD Interceptor',
    bus: 'Metro Transit City Bus',
  };

  recordedVehicles.forEach((rec, recIdx) => {
    const { vp } = rec;
    const spec = getVehicleMetricSpec(vp.kind);
    const totalH = vp.kind === 'boxtruck' ? 3.32 : spec.height;
    const cos = Math.abs(Math.cos(vp.rotY));
    const sin = Math.abs(Math.sin(vp.rotY));
    const hx = (spec.width * cos + spec.length * sin) * 0.5;
    const hz = (spec.width * sin + spec.length * cos) * 0.5;

    const vehCollider: BuildingCollider = {
      minX: vp.x - hx,
      maxX: vp.x + hx,
      minZ: vp.z - hz,
      maxZ: vp.z + hz,
      roofY: vp.y + totalH,
      disabled: false,
      skipCameraCollide: true,
    };
    registerCollider(vehCollider);

    const category: LiftableWorldAsset['category'] =
      vp.kind === 'bus'
        ? 'bus'
        : vp.kind === 'pickup' || vp.kind === 'boxtruck' || vp.kind === 'van'
          ? 'truck'
          : 'car';

    liftableAssets.push({
      id: 10000 + recIdx,
      name: kindDisplayNames[vp.kind],
      category,
      x: vp.x,
      y: vp.y + totalH * 0.5,
      z: vp.z,
      rotY: vp.rotY,
      halfW: spec.width * 0.5,
      halfH: totalH * 0.5,
      halfL: spec.length * 0.5,
      sillOffsetY: spec.groundClear * 0.72,
      colorHex: vp.color.getHex(),
      claimed: false,
      collider: vehCollider,
      materializeMesh: () => {
        vehCollider.disabled = true;
        const kSlot = vpKindSlot.get(vp);
        const bInst = bodyInstByKind[vp.kind];
        const gInst = glassInstByKind[vp.kind];
        const dInst = detailInstByKind[vp.kind];
        if (kSlot !== undefined && bInst && gInst) {
          bInst.setMatrixAt(kSlot, zeroMat);
          bInst.instanceMatrix.needsUpdate = true;
          gInst.setMatrixAt(kSlot, zeroMat);
          gInst.instanceMatrix.needsUpdate = true;
          if (dInst) {
            dInst.setMatrixAt(kSlot, zeroMat);
            dInst.instanceMatrix.needsUpdate = true;
          }
        }
        contactAOInst.setMatrixAt(rec.aoIdx, zeroMat);
        contactAOInst.instanceMatrix.needsUpdate = true;

        for (let w = rec.wheelStart; w < rec.wheelStart + rec.wheelCount; w++) {
          vehicleWheelInst.setMatrixAt(w, zeroMat);
        }
        if (rec.wheelCount > 0) vehicleWheelInst.instanceMatrix.needsUpdate = true;

        for (let t = rec.trimStart; t < rec.trimStart + rec.trimCount; t++) {
          vehicleTrimInst.setMatrixAt(t, zeroMat);
        }
        if (rec.trimCount > 0) vehicleTrimInst.instanceMatrix.needsUpdate = true;

        for (let p = rec.plateStart; p < rec.plateStart + rec.plateCount; p++) {
          plateInst?.setMatrixAt(p, zeroMat);
        }
        if (rec.plateCount > 0 && plateInst) plateInst.instanceMatrix.needsUpdate = true;

        if (rec.policeDoorIdx >= 0 && policeDoorInst) {
          policeDoorInst.setMatrixAt(rec.policeDoorIdx, zeroMat);
          policeDoorInst.instanceMatrix.needsUpdate = true;
        }
        if (rec.cargoBoxIdx >= 0 && cargoBoxInst) {
          cargoBoxInst.setMatrixAt(rec.cargoBoxIdx, zeroMat);
          cargoBoxInst.instanceMatrix.needsUpdate = true;
        }

        for (let l = rec.lightStart; l < rec.lightStart + rec.lightCount; l++) {
          vehicleLightInst.setMatrixAt(l, zeroMat);
        }
        if (rec.lightCount > 0) vehicleLightInst.instanceMatrix.needsUpdate = true;

        // Build live throwable THREE.Group with panel-seamed body, A/B/C framed glass, detailed wheels, cargo & lights!
        const group = new THREE.Group();
        const bodyMaps = getVehicleBodyDetailMaps();
        const clonedPaint = new THREE.MeshPhysicalMaterial({
          color: vp.color.getHex(),
          vertexColors: true,
          normalMap: bodyMaps.normalMap,
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughnessMap: bodyMaps.roughnessMap,
          metalness: 0.34,
          roughness: 0.21,
          clearcoat: 1.0,
          clearcoatRoughness: 0.035,
          envMapIntensity: 1.25,
        });

        const bodyMesh = new THREE.Mesh(bodyGeoByKind[vp.kind], clonedPaint);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        const glassMesh = new THREE.Mesh(glassGeoByKind[vp.kind], automotiveGlassMat);
        const detailMesh = new THREE.Mesh(detailGeoByKind[vp.kind], automotiveDetailMat);
        detailMesh.castShadow = true;
        group.add(bodyMesh, glassMesh, detailMesh);

        const wheels: THREE.Object3D[] = [];
        for (let w = rec.wheelStart; w < rec.wheelStart + rec.wheelCount; w++) {
          const we = wheelEntries[w];
          const wm = new THREE.Mesh(sharedWheelGeo, sharedWheelMat);
          wm.position.set(we.localX, we.localY, we.localZ);
          wm.scale.set(we.w, we.r, we.r);
          wm.castShadow = true;
          group.add(wm);
          wheels.push(wm);
        }

        for (let t = rec.trimStart; t < rec.trimStart + rec.trimCount; t++) {
          const tb = trimBoxes[t];
          const tm = new THREE.Mesh(
            unitBox,
            new THREE.MeshStandardMaterial({
              color: tb.color ? tb.color.getHex() : 0x111317,
              roughness: 0.42,
              metalness: 0.35,
            }),
          );
          tm.position.set(tb.localX ?? 0, tb.localY ?? 0.5, tb.localZ ?? 0);
          tm.scale.set(tb.w, tb.h, tb.d);
          tm.castShadow = true;
          group.add(tm);
        }
        for (let p = rec.plateStart; p < rec.plateStart + rec.plateCount; p++) {
          const pl = plateBoxes[p];
          const pm = new THREE.Mesh(unitBox, sharedAutoMats.plateMat);
          pm.position.set(pl.localX ?? 0, pl.localY ?? 0.5, pl.localZ ?? 0);
          pm.scale.set(pl.w, pl.h, pl.d);
          group.add(pm);
        }
        if (rec.policeDoorIdx >= 0) {
          const pb = policeDoorBoxes[rec.policeDoorIdx];
          const pm = new THREE.Mesh(unitBox, sharedAutoMats.policeDoorMat);
          pm.position.set(pb.localX ?? 0, pb.localY ?? 0.6, pb.localZ ?? 0);
          pm.scale.set(pb.w, pb.h, pb.d);
          group.add(pm);
        }
        if (rec.cargoBoxIdx >= 0) {
          const cb = cargoBoxes[rec.cargoBoxIdx];
          const cm = new THREE.Mesh(unitBox, sharedAutoMats.cargoBoxMat);
          cm.position.set(cb.localX ?? 0, cb.localY ?? 2.1, cb.localZ ?? -1.5);
          cm.scale.set(cb.w, cb.h, cb.d);
          cm.castShadow = true;
          group.add(cm);
        }

        for (let l = rec.lightStart; l < rec.lightStart + rec.lightCount; l++) {
          const lb = lightBoxes[l];
          const lm = new THREE.Mesh(
            unitBox,
            new THREE.MeshBasicMaterial({ color: lb.color ? lb.color.getHex() : 0xffffff }),
          );
          lm.position.set(lb.localX ?? 0, lb.localY ?? 0.8, lb.localZ ?? 0);
          lm.scale.set(lb.w, lb.h, lb.d);
          group.add(lm);
        }

        group.position.set(vp.x, vp.y, vp.z);
        group.rotation.y = vp.rotY;
        scene.add(group);
        return { group, paintMat: clonedPaint, wheels };
      },
    });
  });

  const makePoliceHelicopter = (): THREE.Group => {
    const group = new THREE.Group();
    const navy = new THREE.MeshPhysicalMaterial({
      color: 0x111d2c,
      metalness: 0.42,
      roughness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const blue = new THREE.MeshStandardMaterial({
      color: 0x0865b8,
      metalness: 0.5,
      roughness: 0.28,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x07141e,
      transparent: true,
      opacity: 0.76,
      metalness: 0.38,
      roughness: 0.08,
      clearcoat: 1,
    });
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x171c22,
      metalness: 0.82,
      roughness: 0.3,
    });

    const cabin = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), navy);
    cabin.scale.set(2.35, 1.55, 3.65);
    cabin.position.y = 2.2;
    group.add(cabin);

    const windscreen = new THREE.Mesh(new THREE.SphereGeometry(1.015, 18, 10), glass);
    windscreen.scale.set(1.92, 1.25, 2.42);
    windscreen.position.set(0, 2.35, 1.55);
    group.add(windscreen);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.85, 6.6), blue);
    tail.position.set(0, 2.3, -5.55);
    group.add(tail);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.7, 2.6), navy);
    tailFin.position.set(0, 3.28, -8.65);
    group.add(tailFin);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.8, 10), rotorMat);
    mast.position.y = 4.42;
    group.add(mast);

    const mainRotor = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.08, 0.42), rotorMat);
      blade.rotation.y = (i * Math.PI) / 2;
      mainRotor.add(blade);
    }
    mainRotor.position.y = 5.38;
    group.add(mainRotor);

    const tailRotor = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.18), rotorMat);
      blade.rotation.z = (i * Math.PI) / 2;
      tailRotor.add(blade);
    }
    tailRotor.position.set(-0.55, 3.12, -8.7);
    group.add(tailRotor);

    for (const side of [-1, 1]) {
      const skid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 6.9, 10),
        rotorMat,
      );
      skid.rotation.x = Math.PI / 2;
      skid.position.set(side * 1.65, 0.45, -0.6);
      group.add(skid);
      for (const z of [-1.8, 1.75]) {
        const strut = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.09, 1.65, 8),
          rotorMat,
        );
        strut.position.set(side * 1.25, 1.15, z);
        strut.rotation.z = side * -0.32;
        group.add(strut);
      }
    }

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.32, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x55c7ff }),
    );
    stripe.position.set(0, 2.3, 3.62);
    group.add(stripe);

    group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  };

  const helicopterSites = [
    { x: -176, z: 86, yaw: 0.18 },
    { x: 248, z: -238, yaw: -0.62 },
    { x: 1018, z: -382, yaw: 0.74 },
    { x: -1452, z: 720, yaw: Math.PI * 0.72 },
    { x: 224, z: 1472, yaw: -0.3 },
  ] as const;
  helicopterSites.forEach((site, index) => {
    const helicopter = makePoliceHelicopter();
    const ground = Math.max(0, getGroundHeightAt(site.x, site.z, 0));
    helicopter.position.set(site.x, ground + 0.35, site.z);
    helicopter.rotation.y = site.yaw;
    scene.add(helicopter);

    const collider: BuildingCollider = {
      minX: site.x - 5.5,
      maxX: site.x + 5.5,
      minZ: site.z - 8.5,
      maxZ: site.z + 8.5,
      roofY: ground + 5.8,
      skipCameraCollide: true,
    };
    registerCollider(collider);
    liftableAssets.push({
      id: 40000 + index,
      name: index % 2 === 0 ? 'Leonida Police Air One' : 'Police Pursuit Helicopter',
      category: 'aircraft',
      x: site.x,
      y: ground + 2.2,
      z: site.z,
      rotY: site.yaw,
      halfW: 5.5,
      halfH: 2.6,
      halfL: 8.8,
      sillOffsetY: 0.35,
      colorHex: 0x111d2c,
      claimed: false,
      collider,
      materializeMesh: () => {
        collider.disabled = true;
        helicopter.visible = false;
        const group = makePoliceHelicopter();
        group.position.set(site.x, ground + 0.35, site.z);
        group.rotation.y = site.yaw;
        scene.add(group);
        return {
          group,
          paintMat: (group.children[0] as THREE.Mesh).material as THREE.MeshPhysicalMaterial,
          wheels: [],
        };
      },
    });
  });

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
    umbrellaSpots.push([302.3, 2.35, cz, umbColors[Math.abs(cz) % umbColors.length]]);
    if (Math.abs(cz) <= 360) {
      umbrellaSpots.push([15.4, 2.35, cz, umbColors[(Math.abs(cz) + 2) % umbColors.length]]);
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

  for (const ax of [-2400, -2080, -1760, -1440, -1280, -800, -640, -480, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const zMin = ax >= -2400 && ax <= 320 ? -2400 : -1280;
    const zMax = Math.abs(ax) <= 320 ? 1360 : ax <= -1440 ? 1880 : 880;
    const step = Math.abs(ax) <= 320 ? 28 : 48;
    for (let z = zMin; z <= zMax; z += step) {
      if (Math.abs(z % 80) < 16) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      if (getGroundHeightAt(ax, z, 0) < -0.05) continue;
      palmCoords.push([ax - 15.2, 0, z, 0.92 + rand() * 0.28]);
      palmCoords.push([ax + 15.2, 0, z, 0.92 + rand() * 0.28]);
    }
  }
  for (let z = -2360; z <= 1880; z += 22) {
    if (z > 540 && z < 1180) continue;
    palmCoords.push([338, 0.2, z, 1.08 + rand() * 0.3]);
    palmCoords.push([356, 0.05, z + 10, 0.98 + rand() * 0.32]);
  }
  for (let z = -800; z <= 800; z += 36) {
    palmCoords.push([812, 0, z, 1.05 + rand() * 0.25]);
    palmCoords.push([1508, 0, z, 1.05 + rand() * 0.25]);
  }
  for (let z = -2240; z <= -1520; z += 38) {
    palmCoords.push([880, 0.1, z, 1.02 + rand() * 0.25]);
    palmCoords.push([1440, 0.1, z, 1.02 + rand() * 0.25]);
  }
  for (let z = -2320; z <= 1280; z += 38) {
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

  const palmCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  palmCanopyMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = sharedWorldTimeUniform;
    shader.uniforms.uWindStrength = sharedWindStrengthUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWindStrength;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec3 instOffset = vec3(0.0);
         #ifdef USE_INSTANCING
           instOffset = instanceMatrix[3].xyz;
         #endif
         float tipFlex = smoothstep(0.35, 3.4, length(position.xz));
         float gust = sin(uWindTime * 1.85 + instOffset.x * 0.09 + instOffset.z * 0.07) * 0.65
                    + cos(uWindTime * 3.1 + position.x * 0.8 + instOffset.z * 0.13) * 0.35;
         transformed.x += gust * tipFlex * 0.26 * uWindStrength;
         transformed.y += sin(uWindTime * 2.4 + length(position.xz) * 1.4 + instOffset.x * 0.1) * tipFlex * 0.11 * uWindStrength;
        `,
      );
  };

  const palmCanopyInst = new THREE.InstancedMesh(
    buildPalmCanopyGeometry(),
    palmCanopyMat,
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
    armDirX?: number;
    armDirZ?: number;
    armYaw?: number;
    hasTrafficSignal: boolean;
    signalAxis?: TrafficAxis;
    intersectionX?: number;
    intersectionZ?: number;
    poolColor: THREE.Color;
  }
  const lamps: LampPlacement[] = [];
  const warmSodium = new THREE.Color(0xffcfa0);
  const warmAmber = new THREE.Color(0xffdfa8);

  for (const ax of TRAFFIC_AVENUES_X) {
    if (ax < -2640) continue;
    for (const az of TRAFFIC_AVENUES_Z) {
      if (az > 1920 && az < 2680) continue;
      if (Math.abs(ax) > 480 && (Math.abs(ax % 160) > 1 || Math.abs(az % 160) > 1)) continue;
      if (getGroundHeightAt(ax, az, 0) < -0.05) continue;
      const isOcean = ax >= 240;
      const hasTrafficSignal = Math.abs(ax) <= 320 && Math.abs(az) <= 640;
      lamps.push({
        x: ax + 14.2,
        y: 0,
        z: az + 14.2,
        dir: -1,
        hasTrafficSignal,
        signalAxis: 'z',
        intersectionX: ax,
        intersectionZ: az,
        poolColor: isOcean ? warmAmber : warmSodium,
      });
      lamps.push({
        x: ax - 14.2,
        y: 0,
        z: az - 14.2,
        dir: 1,
        hasTrafficSignal,
        signalAxis: 'x',
        intersectionX: ax,
        intersectionZ: az,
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
      armDirX: 0,
      armDirZ: -1,
      armYaw: Math.PI / 2,
      hasTrafficSignal: false,
      poolColor: warmSodium,
    });
    lamps.push({
      x: hx,
      y: getGroundHeightAt(hx, 0, 50),
      z: 14.0,
      dir: -1,
      armDirX: 0,
      armDirZ: -1,
      armYaw: Math.PI / 2,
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
    color: 0x32373e,
    metalness: 0.78,
    roughness: 0.32,
  });
  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.10, 0.16, 7.6, 10),
    poleMat,
    lamps.length,
  );
  const poleBaseInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.30, 0.82, 8),
    poleMat,
    lamps.length,
  );
  const armInst = new THREE.InstancedMesh(
    unitBox,
    poleMat,
    lamps.length,
  );
  const luminaireHoodInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0x3b434e,
      metalness: 0.72,
      roughness: 0.36,
    }),
    lamps.length,
  );

  const sigCount = lamps.filter((l) => l.hasTrafficSignal).length;
  // Each signal gantry mounts 2 overhead multi-lens signal housings (front + back faces visible) + 1 street-name blade + pedestrian head
  const emissiveBulbInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lamps.length + sigCount * 13,
  );
  const signalHousingInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0x10151a,
      roughness: 0.65,
      metalness: 0.35,
    }),
    sigCount * 3,
  );
  const streetBladeInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0x0b5e42,
      roughness: 0.38,
      metalness: 0.18,
    }),
    Math.max(1, sigCount),
  );
  // FDOT retroreflective gold-rimmed signal backplates framing each overhead signal housing
  const signalBackplateInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0xd6ad22,
      roughness: 0.38,
      metalness: 0.25,
    }),
    Math.max(1, sigCount * 2),
  );

  const poolGeo = new THREE.PlaneGeometry(11, 11);
  poolGeo.rotateX(-Math.PI / 2);
  const lightPoolInst = new THREE.InstancedMesh(
    poolGeo,
    createLightPoolDecalMaterial(),
    lamps.length,
  );

  // Open-ended volumetric atmospheric light cones beneath every avenue luminaire (1 single draw call!)
  const coneGeo = new THREE.ConeGeometry(2.85, 6.9, 14, 1, true);
  coneGeo.translate(0, -3.45, 0);
  const lampConeInst = new THREE.InstancedMesh(
    coneGeo,
    createVolumetricLampConeMaterial(),
    lamps.length,
  );
  lampConeInst.renderOrder = 2;

  let bulbIdx = 0;
  let signalHousingIdx = 0;
  let bladeIdx = 0;
  let backplateIdx = 0;
  const bulbWarm = new THREE.Color(0xfff0d4);
  const sigRed = new THREE.Color(0xff2238);
  const sigAmb = new THREE.Color(0xffad1f);
  const sigGrn = new THREE.Color(0x16db78);
  const darkRed = new THREE.Color(0x28070b);
  const darkAmber = new THREE.Color(0x2b1b05);
  const darkGreen = new THREE.Color(0x052313);
  const pedWalkCol = new THREE.Color(0xe2f5ff);
  const signalBulbs: Array<{
    axis: TrafficAxis;
    intersectionX: number;
    intersectionZ: number;
    redIndices: number[];
    amberIndices: number[];
    greenIndices: number[];
  }> = [];

  lamps.forEach((lp, i) => {
    const isXArm = lp.hasTrafficSignal && lp.signalAxis === 'x';
    const armLen = lp.hasTrafficSignal ? 9.4 : 4.4;
    const dirX = lp.armDirX ?? (isXArm ? 0 : lp.dir);
    const dirZ = lp.armDirZ ?? (isXArm ? 1 : 0);
    const yaw = lp.armYaw ?? (isXArm ? Math.PI / 2 : 0);

    dummy.position.set(lp.x, lp.y + 3.8, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x, lp.y + 0.41, lp.z);
    dummy.updateMatrix();
    poleBaseInst.setMatrixAt(i, dummy.matrix);

    const armCenterDist = lp.hasTrafficSignal ? 4.4 : 2.1;
    dummy.position.set(lp.x + dirX * armCenterDist, lp.y + 7.45, lp.z + dirZ * armCenterDist);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(armLen, 0.16, 0.16);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    const lampDist = lp.hasTrafficSignal ? 8.6 : 3.8;
    dummy.position.set(lp.x + dirX * lampDist, lp.y + 7.45, lp.z + dirZ * lampDist);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1.18, 0.15, 0.44);
    dummy.updateMatrix();
    luminaireHoodInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + dirX * lampDist, lp.y + 7.34, lp.z + dirZ * lampDist);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(0.92, 0.12, 0.34);
    dummy.updateMatrix();
    emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
    emissiveBulbInst.setColorAt(bulbIdx, bulbWarm);
    bulbIdx++;

    if (lp.hasTrafficSignal) {
      const redIndices: number[] = [];
      const amberIndices: number[] = [];
      const greenIndices: number[] = [];

      // Green reflective FDOT intersection street-name blade mounted neatly on the mast arm
      dummy.position.set(lp.x + dirX * 2.1, lp.y + 7.48, lp.z + dirZ * 2.1);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(2.15, 0.44, 0.12);
      dummy.updateMatrix();
      streetBladeInst.setMatrixAt(bladeIdx++, dummy.matrix);

      // Pedestrian Crosswalk Wait/Walk housing on vertical pole
      dummy.position.set(lp.x + dirX * 0.24, lp.y + 2.65, lp.z + dirZ * 0.24);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(0.32, 0.44, 0.32);
      dummy.updateMatrix();
      signalHousingInst.setMatrixAt(signalHousingIdx++, dummy.matrix);

      dummy.position.set(lp.x + dirX * 0.42, lp.y + 2.65, lp.z + dirZ * 0.42);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(0.06, 0.22, 0.22);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, pedWalkCol);
      bulbIdx++;

      // Twin overhanging 3-lens traffic signal heads with PROUD front + back LED lenses!
      const lensPerpX = isXArm ? 1 : 0;
      const lensPerpZ = isXArm ? 0 : 1;
      for (const headDist of [3.8, 7.2]) {
        const hx = lp.x + dirX * headDist;
        const hz = lp.z + dirZ * headDist;
        dummy.position.set(hx, lp.y + 6.80, hz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.42, 1.18, 0.26);
        dummy.updateMatrix();
        signalHousingInst.setMatrixAt(signalHousingIdx++, dummy.matrix);

        dummy.position.set(hx, lp.y + 6.80, hz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.60, 1.36, 0.025);
        dummy.updateMatrix();
        signalBackplateInst.setMatrixAt(backplateIdx++, dummy.matrix);

        for (const faceSign of [-1, 1]) {
          const lx = hx + lensPerpX * faceSign * 0.145;
          const lz = hz + lensPerpZ * faceSign * 0.145;
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.22, 0.22, 0.08);

          dummy.position.set(lx, lp.y + 7.12, lz);
          dummy.updateMatrix();
          emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
          emissiveBulbInst.setColorAt(bulbIdx, darkRed);
          redIndices.push(bulbIdx++);

          dummy.position.set(lx, lp.y + 6.80, lz);
          dummy.updateMatrix();
          emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
          emissiveBulbInst.setColorAt(bulbIdx, darkAmber);
          amberIndices.push(bulbIdx++);

          dummy.position.set(lx, lp.y + 6.48, lz);
          dummy.updateMatrix();
          emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
          emissiveBulbInst.setColorAt(bulbIdx, darkGreen);
          greenIndices.push(bulbIdx++);
        }
      }
      if (
        lp.signalAxis &&
        lp.intersectionX !== undefined &&
        lp.intersectionZ !== undefined
      ) {
        signalBulbs.push({
          axis: lp.signalAxis,
          intersectionX: lp.intersectionX,
          intersectionZ: lp.intersectionZ,
          redIndices,
          amberIndices,
          greenIndices,
        });
      }
    }

    dummy.position.set(lp.x + dirX * lampDist, lp.y + 7.30, lp.z + dirZ * lampDist);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampConeInst.setMatrixAt(i, dummy.matrix);
    lampConeInst.setColorAt(i, lp.poolColor);

    dummy.position.set(lp.x + dirX * 3.2, lp.y + 0.082, lp.z + dirZ * 3.2);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lightPoolInst.setMatrixAt(i, dummy.matrix);
    lightPoolInst.setColorAt(i, lp.poolColor);
  });
  if (emissiveBulbInst.instanceColor) emissiveBulbInst.instanceColor.needsUpdate = true;
  if (lightPoolInst.instanceColor) lightPoolInst.instanceColor.needsUpdate = true;
  if (lampConeInst.instanceColor) lampConeInst.instanceColor.needsUpdate = true;
  scene.add(
    poleInst,
    poleBaseInst,
    armInst,
    luminaireHoodInst,
    signalHousingInst,
    emissiveBulbInst,
    lightPoolInst,
    lampConeInst,
  );
  if (sigCount > 0) scene.add(streetBladeInst, signalBackplateInst);

  let signalElapsed = 16.5;
  let lastSignalWindow = -1;
  const paintTrafficSignals = (): void => {
    for (const signal of signalBulbs) {
      const state = getTrafficLightState(
        signal.axis,
        signal.intersectionX,
        signal.intersectionZ,
        signalElapsed,
      );
      const rCol = state === 'red' ? sigRed : darkRed;
      const aCol = state === 'yellow' ? sigAmb : darkAmber;
      const gCol = state === 'green' ? sigGrn : darkGreen;
      for (const idx of signal.redIndices) emissiveBulbInst.setColorAt(idx, rCol);
      for (const idx of signal.amberIndices) emissiveBulbInst.setColorAt(idx, aCol);
      for (const idx of signal.greenIndices) emissiveBulbInst.setColorAt(idx, gCol);
    }
    if (emissiveBulbInst.instanceColor) {
      emissiveBulbInst.instanceColor.needsUpdate = true;
    }
  };
  paintTrafficSignals();

  const trafficSignals: TrafficSignalNetwork = {
    update: (dt) => {
      signalElapsed += dt;
      const window = Math.floor(signalElapsed * 5);
      if (window === lastSignalWindow) return;
      lastSignalWindow = window;
      paintTrafficSignals();
    },
    shouldStop: (axis, direction, x, z) => {
      if (Math.abs(x) > 345 || Math.abs(z) > 665) return false;
      const alongRoads = axis === 'z' ? TRAFFIC_AVENUES_Z : TRAFFIC_AVENUES_X;
      const position = axis === 'z' ? z : x;
      let distToStopBar = Number.POSITIVE_INFINITY;
      let intersectionCoord = 0;
      if (direction > 0) {
        for (const road of alongRoads) {
          const distance = road - position - 13.5;
          if (distance >= 0 && distance < distToStopBar) {
            distToStopBar = distance;
            intersectionCoord = road;
          }
        }
      } else {
        for (const road of alongRoads) {
          const distance = position - road - 13.5;
          if (distance >= 0 && distance < distToStopBar) {
            distToStopBar = distance;
            intersectionCoord = road;
          }
        }
      }
      if (distToStopBar > 9.0 || !Number.isFinite(distToStopBar)) return false;

      const nearestX = axis === 'z'
        ? TRAFFIC_AVENUES_X.reduce((best, value) =>
          Math.abs(value - x) < Math.abs(best - x) ? value : best,
        TRAFFIC_AVENUES_X[0])
        : intersectionCoord;
      const nearestZ = axis === 'z'
        ? intersectionCoord
        : TRAFFIC_AVENUES_Z.reduce((best, value) =>
          Math.abs(value - z) < Math.abs(best - z) ? value : best,
        TRAFFIC_AVENUES_Z[0]);
      if (Math.abs(nearestX) > 320 || Math.abs(nearestZ) > 640) return false;
      // Hold cross-traffic primarily at major 160m arterial intersections so boulevard waves keep rolling
      const gridX = Math.round(nearestX / 80);
      const gridZ = Math.round(nearestZ / 80);
      if ((gridX & 1) !== 0 || (gridZ & 1) !== 0) return false;
      const state = getTrafficLightState(axis, nearestX, nearestZ, signalElapsed);
      if (state === 'green') return false;
      // Close cars on late yellow clear the crosswalk smoothly instead of slamming brakes
      if (state === 'yellow' && distToStopBar < 4.0) return false;
      return true;
    },
    shouldPedestrianWait: (axis, x, z) => {
      if (Math.abs(x) > 345 || Math.abs(z) > 665) return false;
      const nearestX = TRAFFIC_AVENUES_X.reduce(
        (best, value) => (Math.abs(value - x) < Math.abs(best - x) ? value : best),
        TRAFFIC_AVENUES_X[0],
      );
      const nearestZ = TRAFFIC_AVENUES_Z.reduce(
        (best, value) => (Math.abs(value - z) < Math.abs(best - z) ? value : best),
        TRAFFIC_AVENUES_Z[0],
      );
      if (Math.abs(nearestX) > 320 || Math.abs(nearestZ) > 640) return false;
      const state = getTrafficLightState(axis, nearestX, nearestZ, signalElapsed);
      // Calm pedestrians strictly wait at the curb unless Walk signal (green) is active
      return state !== 'green';
    },
  };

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
    // Seat backlit bronze channel-letter signs along the architectural spandrel frieze above ground showcase windows on ALL 4 SIDES!
    const signY = sb.x >= 220 ? 6.75 : 8.45;
    signBuckets[sCounter % signDefs.length].push([
      sb.x - sb.halfW - 0.14,
      signY,
      sb.z,
      -Math.PI / 2,
    ]);
    signBuckets[(sCounter + 1) % signDefs.length].push([
      sb.x,
      signY,
      sb.z - sb.halfD - 0.14,
      Math.PI,
    ]);
    signBuckets[(sCounter + 2) % signDefs.length].push([
      sb.x + sb.halfW + 0.14,
      signY,
      sb.z,
      Math.PI / 2,
    ]);
    signBuckets[(sCounter + 3) % signDefs.length].push([
      sb.x,
      signY,
      sb.z + sb.halfD + 0.14,
      0,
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

  // Heavy Throwable Sidewalk & Alley Props (shared mobile-friendly geometry & material pool across all instances!)
  const dumpTubGeo = new THREE.BoxGeometry(2.05, 1.24, 1.38);
  const dumpRibGeo = new THREE.BoxGeometry(2.11, 0.09, 0.07);
  const dumpPocketGeo = new THREE.BoxGeometry(0.12, 0.16, 1.15);
  const dumpLidGeo = new THREE.BoxGeometry(0.98, 0.09, 1.42);
  const dumpLidMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.72, metalness: 0.18 });
  const dumpSteelTrim = new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.48, metalness: 0.72 });

  const cartBodyGeo = new THREE.BoxGeometry(1.75, 0.96, 0.98);
  const cartCounterGeo = new THREE.BoxGeometry(1.84, 0.08, 1.06);
  const cartGlassGeo = new THREE.BoxGeometry(1.55, 0.36, 0.04);
  const cartPoleGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.35, 8);
  const cartUmbGeo = new THREE.ConeGeometry(1.25, 0.44, 10);
  const cartWheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.08, 14);
  const cartStainless = new THREE.MeshStandardMaterial({ color: 0xd6dde6, roughness: 0.24, metalness: 0.88 });
  const cartCanopyRed = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.68 });
  const cartTireMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.8 });
  const cartGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.08,
    transparent: true,
    opacity: 0.45,
  });

  const makeThrowableDumpsterGroup = (paintMat: THREE.MeshPhysicalMaterial): THREE.Group => {
    const g = new THREE.Group();
    const tub = new THREE.Mesh(dumpTubGeo, paintMat);
    tub.position.y = 0.68;
    tub.castShadow = true;
    tub.receiveShadow = true;
    g.add(tub);
    for (const rz of [-0.42, 0, 0.42]) {
      const rib = new THREE.Mesh(dumpRibGeo, dumpSteelTrim);
      rib.position.set(0, 0.72, rz);
      g.add(rib);
    }
    for (const sx of [-1.06, 1.06]) {
      const pocket = new THREE.Mesh(dumpPocketGeo, dumpSteelTrim);
      pocket.position.set(sx, 0.78, 0);
      g.add(pocket);
    }
    const lidL = new THREE.Mesh(dumpLidGeo, dumpLidMat);
    lidL.position.set(-0.5, 1.34, 0);
    lidL.rotation.x = 0.08;
    const lidR = new THREE.Mesh(dumpLidGeo, dumpLidMat);
    lidR.position.set(0.5, 1.34, 0);
    lidR.rotation.x = 0.08;
    g.add(lidL, lidR);
    return g;
  };

  const makeThrowableFoodCartGroup = (paintMat: THREE.MeshPhysicalMaterial): THREE.Group => {
    const g = new THREE.Group();
    const cartBody = new THREE.Mesh(cartBodyGeo, paintMat);
    cartBody.position.y = 0.72;
    cartBody.castShadow = true;
    cartBody.receiveShadow = true;
    const counter = new THREE.Mesh(cartCounterGeo, cartStainless);
    counter.position.y = 1.24;
    const sneezeGlass = new THREE.Mesh(cartGlassGeo, cartGlassMat);
    sneezeGlass.position.set(0, 1.44, 0.46);
    const pole = new THREE.Mesh(cartPoleGeo, cartStainless);
    pole.position.set(0.35, 1.85, 0);
    const umbrella = new THREE.Mesh(cartUmbGeo, cartCanopyRed);
    umbrella.position.set(0.35, 2.52, 0);
    umbrella.castShadow = true;
    for (const wz of [-0.52, 0.52]) {
      const wheel = new THREE.Mesh(cartWheelGeo, cartTireMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(-0.25, 0.26, wz);
      g.add(wheel);
    }
    g.add(cartBody, counter, sneezeGlass, pole, umbrella);
    return g;
  };

  let throwPropIdx = 0;
  for (let bx = -320; bx <= 320; bx += 80) {
    for (let bz = -320; bz <= 320; bz += 80) {
      if ((Math.abs(bx + bz) / 80) % 2 !== 0) continue;
      const isCart = throwPropIdx % 2 === 1;
      // Place throwable taco carts & dumpsters along the outer curb strip (`roadCenter ± 14.55m` = `blockCenter ∓ 25.45m`) so 360-deg sidewalks stay wide open!
      const px = bx + (isCart ? 14.55 : -14.55);
      const pz = bz + (isCart ? 22.0 : -22.0);
      const groundY = Math.max(0, getGroundHeightAt(px, pz, 0));
      const colorHex = isCart ? (throwPropIdx % 4 === 1 ? 0xf59e0b : 0x0ea5e9) : (throwPropIdx % 4 === 0 ? 0x166534 : 0x1e3a8a);
      const makePaint = () =>
        new THREE.MeshPhysicalMaterial({
          color: colorHex,
          roughness: isCart ? 0.34 : 0.58,
          metalness: isCart ? 0.25 : 0.45,
          clearcoat: isCart ? 0.6 : 0.1,
          envMapIntensity: 1.2,
        });
      const staticPaint = makePaint();
      const staticGroup = isCart
        ? makeThrowableFoodCartGroup(staticPaint)
        : makeThrowableDumpsterGroup(staticPaint);
      const rotY = (throwPropIdx % 2) * (Math.PI * 0.5);
      staticGroup.position.set(px, groundY, pz);
      staticGroup.rotation.y = rotY;
      scene.add(staticGroup);

      const halfW = isCart ? 0.92 : 1.05;
      const halfL = isCart ? 0.55 : 0.72;
      const halfH = isCart ? 0.95 : 0.72;
      const propCol: BuildingCollider = {
        minX: px - 1.0,
        maxX: px + 1.0,
        minZ: pz - 1.0,
        maxZ: pz + 1.0,
        roofY: groundY + halfH * 2,
        disabled: false,
        skipCameraCollide: true,
      };
      registerCollider(propCol);

      const curIdx = throwPropIdx++;
      liftableAssets.push({
        id: 52000 + curIdx,
        name: isCart ? 'Leonida Street Taco Cart' : 'Industrial Steel Dumpster',
        category: 'prop',
        x: px,
        y: groundY + halfH,
        z: pz,
        rotY,
        halfW,
        halfH,
        halfL,
        sillOffsetY: 0.15,
        colorHex,
        claimed: false,
        collider: propCol,
        materializeMesh: () => {
          propCol.disabled = true;
          staticGroup.visible = false;
          const dynPaint = makePaint();
          const group = isCart
            ? makeThrowableFoodCartGroup(dynPaint)
            : makeThrowableDumpsterGroup(dynPaint);
          group.position.set(px, groundY, pz);
          group.rotation.y = rotY;
          scene.add(group);
          return { group, paintMat: dynPaint, wheels: [] };
        },
      });
    }
  }

  return { cloudGroup, trafficSignals };
}
