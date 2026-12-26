import { scorchFacade } from './ruinedCity';
import type { CitySunMap } from './citySunMap';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type {
  BuildingCollider,
  DestructibleProp,
  LiftableWorldAsset,
} from '../viceCityWorld';
import {
  CANAL_CROSS_BRIDGES_Z,
  MARINA_FINGER_PIERS_Z,
  getGroundHeightAt,
  isCityParkBlock,
  isReservedCorridorBlock,
} from './worldLayout';
import {
  createArchitecturalPodiumMaterial,
  createArtDecoStuccoMaterial,
  createCorrugatedContainerMaterial,
  createGroundContactShadowMaterial,
  createHighwayDeckMaterial,
  createHighwaySignMaterial,
  createLightPoolDecalMaterial,
  createSuburbanHouseMaterial,
  createUltraHDGlassTowerMaterial,
  createWeatheredConcreteMaterial,
  createWorldSpaceRoadMaterial,
} from './worldMaterials';
import { getSharedJerseyBarrierGeometry } from './transitNetwork';
import { buildCityHallLandmark } from './cityHallLandmark';
import { buildHillsideSuburbs } from './hillsideSuburbs';
import {
  buildDiverseBuildingsAndNeighborhoods,
  getCustomNeighborhoodBlockInfo,
} from './neighborhoodsAndGates';
import type {
  AerialDroneActor,
  EnterableShellOptions,
  InteriorTheme,
  SkywayTrainActor,
} from './uniqueLandmarksAndInteriors';

export interface DistrictBuildOutput {
  yachts: THREE.Group[];
  skywayTrains: SkywayTrainActor[];
  cityDrones: AerialDroneActor[];
  storefrontAnchorBlocks: Array<{ x: number; z: number; halfW: number; halfD: number; style: 'downtown' | 'artdeco' | 'havana' }>;
  suburbanDriveways: Array<{ x: number; z: number; rotY: number }>;
}

function mergeStaticGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  let vOffset = 0;
  for (const g of geos) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const uAttr = g.attributes.uv;
    pos.set(pAttr.array as Float32Array, vOffset * 3);
    if (nAttr) norm.set(nAttr.array as Float32Array, vOffset * 3);
    if (uAttr) uv.set(uAttr.array as Float32Array, vOffset * 2);
    const idx = g.getIndex();
    if (idx) {
      for (let k = 0; k < idx.count; k++) {
        indices.push(idx.getX(k) + vOffset);
      }
    } else {
      for (let k = 0; k < pAttr.count; k++) {
        indices.push(k + vOffset);
      }
    }
    vOffset += pAttr.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(indices);
  return merged;
}

function makeHorizontalRect(cx: number, y: number, cz: number, w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, y, cz);
  return g;
}

export function buildLandmarksAndDistricts(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
  destructibles: DestructibleProp[],
  liftableAssets: LiftableWorldAsset[],
  rand: () => number,
  registerInterior?: (zone: import('../viceCityWorld').InteriorZone) => void,
  skyline?: CitySunMap,
  abandoned = false,
  damageMap?: THREE.DataTexture,
): DistrictBuildOutput {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ============================================================================
  // 1. MERGED WORLD-SPACE ASPHALT LANDMASSES (1 DRAW CALL FOR ALL 5 ISLANDS!)
  // ============================================================================
  const roadMat = createWorldSpaceRoadMaterial(texLoader, skyline);
  const landGeos: THREE.BufferGeometry[] = [
    // East Vice Peninsula (Downtown, Midtown, North Beach, Ocean Drive, West Industrial, Vice Port)
    makeHorizontalRect(-358, 0, -240, 1400, 4480),
    // West Leonida Mainland (Little Havana & Pastel Suburbs west of x = -1080 Bayshore Canal)
    makeHorizontalRect(-1871, 0, -240, 1538, 4480),
    // Star Island Luxury Archipelago
    makeHorizontalRect(1160, 0, 0, 720, 1760),
    // North Bay Harbor Archipelago (north of Star Island, z = -2360..-1440)
    makeHorizontalRect(1120, 0, -1900, 800, 920),
    // East Atlantic Barrier Island / North & East Vice Beach (extended north to z = -2440!)
    makeHorizontalRect(2075, 0, -520, 630, 3840),
    // Key Leonida Southern Tropical Island
    makeHorizontalRect(80, 0, 3040, 880, 640),
    // Vice City International Airport Peninsula (south of West Mainland)
    makeHorizontalRect(-1831, 0, 2440, 1458, 800),
    // Fisher Reef Resort Island (south of Vice Beach East)
    makeHorizontalRect(2120, 0, 2040, 720, 1040),
    // Bahia Honda Southern Resort Key (south of Key Leonida)
    makeHorizontalRect(80, 0, 4120, 1200, 800),
    // Expanded Port Vice Harbor Coastal Resort Town (western bay shore of Mount Vice Island)
    makeHorizontalRect(3500, 0, -1720, 760, 1280),
  ];
  const mergedLandMesh = new THREE.Mesh(mergeStaticGeometries(landGeos), roadMat);
  mergedLandMesh.receiveShadow = true;
  scene.add(mergedLandMesh);

  // ============================================================================
  // 2. GOLDEN ATLANTIC SAND BEACHES, BOARDWALKS, SEAWALLS & SUBURBAN LAWNS
  // ============================================================================
  const sandNor = texLoader.load('/assets/textures/asphalt_nor_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(90, 220);
  });
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xebd4ad,
    normalMap: sandNor,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.82,
    metalness: 0.04,
  });

  // Sloped South/North Beach & East Atlantic Beach strips
  const southBeachGeo = new THREE.PlaneGeometry(155, 3040);
  southBeachGeo.rotateX(-Math.PI / 2);
  southBeachGeo.rotateZ(-0.003);
  southBeachGeo.translate(420, -0.08, -960);

  const southPortBeachGeo = new THREE.PlaneGeometry(145, 820);
  southPortBeachGeo.rotateX(-Math.PI / 2);
  southPortBeachGeo.translate(415, -0.08, 1580);

  const eastBeachGeo = new THREE.PlaneGeometry(145, 3840);
  eastBeachGeo.rotateX(-Math.PI / 2);
  eastBeachGeo.rotateZ(-0.003);
  eastBeachGeo.translate(2455, -0.08, -520);

  const keySandNorth = makeHorizontalRect(80, -0.06, 2690, 940, 90);
  const keySandSouth = makeHorizontalRect(80, -0.06, 3395, 960, 100);
  const keySandEast = makeHorizontalRect(555, -0.06, 3040, 90, 760);
  const keySandWest = makeHorizontalRect(-395, -0.06, 3040, 90, 760);

  const fisherBeachGeo = new THREE.PlaneGeometry(140, 1040);
  fisherBeachGeo.rotateX(-Math.PI / 2);
  fisherBeachGeo.rotateZ(-0.003);
  fisherBeachGeo.translate(2545, -0.08, 2040);

  const bahiaSandNorth = makeHorizontalRect(80, -0.06, 3685, 1260, 80);
  const bahiaSandSouth = makeHorizontalRect(80, -0.06, 4560, 1300, 95);
  const bahiaSandEast = makeHorizontalRect(720, -0.06, 4120, 95, 920);
  const bahiaSandWest = makeHorizontalRect(-560, -0.06, 4120, 95, 920);

  const beachMesh = new THREE.Mesh(
    mergeStaticGeometries([
      southBeachGeo,
      southPortBeachGeo,
      eastBeachGeo,
      keySandNorth,
      keySandSouth,
      keySandEast,
      keySandWest,
      fisherBeachGeo,
      bahiaSandNorth,
      bahiaSandSouth,
      bahiaSandEast,
      bahiaSandWest,
    ]),
    beachMat,
  );
  beachMesh.receiveShadow = true;
  scene.add(beachMesh);

  // Seawalls, Boardwalk Plinth & Canal Embankments (1 InstancedMesh)
  const seawallSpecs: Array<[number, number, number, number, number, number]> = [
    // Ocean Drive promenade boardwalk & low coral seawall
    [342, 0.14, -960, 16, 0.28, 3040],
    [350.5, 0.45, -960, 1.1, 0.88, 3040],
    // Bayshore Canal east & west concrete walls (x = -1058 and x = -1102)
    [-1057.5, 0.32, -240, 1.4, 0.72, 4480],
    [-1102.5, 0.32, -240, 1.4, 0.72, 4480],
    // Vice Port southern deep-water quay wall
    [-360, 0.45, 2000, 1400, 0.95, 2.4],
    // Star Island perimeter seawalls
    [800, 0.36, 0, 1.6, 0.78, 1760],
    [1520, 0.36, 0, 1.6, 0.78, 1760],
    [1160, 0.36, -880, 720, 0.78, 1.6],
    [1160, 0.36, 880, 720, 0.78, 1.6],
    // East Atlantic Barrier Island bayfront seawall & ocean boardwalk
    [1760, 0.36, -520, 1.6, 0.78, 3840],
    [2386, 0.14, -520, 12, 0.28, 3840],
    // North Bay Harbor Island perimeter seawalls
    [720, 0.36, -1900, 1.6, 0.78, 920],
    [1520, 0.36, -1900, 1.6, 0.78, 920],
    [1120, 0.36, -2360, 800, 0.78, 1.6],
    [1120, 0.36, -1440, 800, 0.78, 1.6],
    // Fisher Reef bayfront seawall & boardwalk
    [1760, 0.36, 2040, 1.6, 0.78, 1040],
    [2474, 0.14, 2040, 12, 0.28, 1040],
    // Port Vice Harbor western quay wall
    [3120, 0.42, -1600, 2.0, 0.92, 960],
    // Vice Airport northern canal seawall
    [-1831, 0.4, 2040, 1458, 0.85, 1.8],
  ];
  const seawallInst = new THREE.InstancedMesh(
    unitBox,
    createWeatheredConcreteMaterial(texLoader, 0xb7b1a7),
    seawallSpecs.length,
  );
  seawallSpecs.forEach(([x, y, z, w, h, d], idx) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    seawallInst.setMatrixAt(idx, dummy.matrix);
  });
  seawallInst.receiveShadow = true;
  scene.add(seawallInst);

  // ============================================================================
  // 3. BRIDGES, CAUSEWAYS & ELEVATED INTERSTATE HIGHWAYS (I-95 & I-395)
  // ============================================================================
  interface DeckSegment {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    alongLen: number;
    acrossW: number;
    rotY: number;
    rotZ: number;
    addPhysics: boolean;
  }
  interface ConcretePiece {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
  }
  interface JerseyBarrierPiece {
    x: number;
    y: number;
    z: number;
    len: number;
    h: number;
    w: number;
    rotY: number;
    rotZ: number;
  }
  interface HighwayLampSpec {
    x: number;
    y: number;
    z: number;
    rotY: number;
  }

  const deckSegments: DeckSegment[] = [];
  const concretePieces: ConcretePiece[] = [];
  const jerseyBarriers: JerseyBarrierPiece[] = [];
  const highwayLamps: HighwayLampSpec[] = [];

  const addSampledSpanX = (
    startX: number,
    endX: number,
    centerZ: number,
    widthZ: number,
    steps: number,
    pillarEvery: number,
    addPhysics: boolean,
    hasCenterBarrier = widthZ >= 24,
    groundQueryY = 50,
  ) => {
    const stepLen = (endX - startX) / steps;
    for (let i = 0; i < steps; i++) {
      const x0 = startX + i * stepLen;
      const x1 = x0 + stepLen;
      const xm = (x0 + x1) * 0.5;
      const y0 = getGroundHeightAt(x0, centerZ, groundQueryY);
      const y1 = getGroundHeightAt(x1, centerZ, groundQueryY);
      const ym = (y0 + y1) * 0.5;
      const slopeAngle = Math.atan2(y1 - y0, stepLen);
      const chord = Math.hypot(stepLen, y1 - y0) + 0.35;

      deckSegments.push({
        x: xm,
        y: ym - 0.55,
        z: centerZ,
        w: chord,
        h: 1.1,
        d: widthZ,
        alongLen: chord,
        acrossW: widthZ,
        rotY: 0,
        rotZ: slopeAngle,
        addPhysics,
      });

      // Left & right tapered concrete New Jersey guardrails (1.08m high above deck)
      for (const side of [-1, 1]) {
        jerseyBarriers.push({
          x: xm,
          y: ym + 0.52,
          z: centerZ + side * (widthZ * 0.5 - 0.42),
          len: chord,
          h: 1.08,
          w: 1.12,
          rotY: 0,
          rotZ: slopeAngle,
        });
      }
      // Center concrete New Jersey divider on wide 6-lane spans
      if (hasCenterBarrier) {
        jerseyBarriers.push({
          x: xm,
          y: ym + 0.46,
          z: centerZ,
          len: chord,
          h: 0.96,
          w: 1.0,
          rotY: 0,
          rotZ: slopeAngle,
        });
        if (i % 2 === 1 && ym > 1.2) {
          highwayLamps.push({ x: xm, y: ym + 0.92, z: centerZ, rotY: Math.PI / 2 });
        }
      }

      if (ym > 1.8 && i % pillarEvery === 0) {
        const colH = ym + 1.4;
        // T-Hammerhead crossbeam + twin support columns
        concretePieces.push({
          x: xm,
          y: ym - 1.35,
          z: centerZ,
          w: 3.4,
          h: 1.5,
          d: widthZ * 0.86,
        });
        for (const pSide of [-widthZ * 0.28, widthZ * 0.28]) {
          concretePieces.push({
            x: xm,
            y: colH * 0.5 - 1.4,
            z: centerZ + pSide,
            w: 2.6,
            h: colH,
            d: 2.6,
          });
        }
      }
    }
  };

  const addSampledSpanZ = (
    centerX: number,
    startZ: number,
    endZ: number,
    widthX: number,
    steps: number,
    pillarEvery: number,
    addPhysics: boolean,
  ) => {
    const stepLen = (endZ - startZ) / steps;
    for (let i = 0; i < steps; i++) {
      const z0 = startZ + i * stepLen;
      const z1 = z0 + stepLen;
      const zm = (z0 + z1) * 0.5;
      const y0 = getGroundHeightAt(centerX, z0, 50);
      const y1 = getGroundHeightAt(centerX, z1, 50);
      const ym = (y0 + y1) * 0.5;
      const slopeAngle = Math.atan2(y1 - y0, stepLen);
      const chord = Math.hypot(stepLen, y1 - y0) + 0.35;

      deckSegments.push({
        x: centerX,
        y: ym - 0.55,
        z: zm,
        w: widthX,
        h: 1.1,
        d: chord,
        alongLen: chord,
        acrossW: widthX,
        rotY: -Math.PI / 2,
        rotZ: slopeAngle,
        addPhysics,
      });

      for (const side of [-1, 1]) {
        jerseyBarriers.push({
          x: centerX + side * (widthX * 0.5 - 0.42),
          y: ym + 0.52,
          z: zm,
          len: chord,
          h: 1.08,
          w: 1.12,
          rotY: -Math.PI / 2,
          rotZ: slopeAngle,
        });
      }
      if (widthX >= 24) {
        jerseyBarriers.push({
          x: centerX,
          y: ym + 0.46,
          z: zm,
          len: chord,
          h: 0.96,
          w: 1.0,
          rotY: -Math.PI / 2,
          rotZ: slopeAngle,
        });
        if (i % 2 === 1 && ym > 1.2) {
          highwayLamps.push({ x: centerX, y: ym + 0.92, z: zm, rotY: 0 });
        }
      }

      if (ym > 1.8 && i % pillarEvery === 0) {
        const colH = ym + 1.4;
        concretePieces.push({
          x: centerX,
          y: ym - 1.35,
          z: zm,
          w: widthX * 0.86,
          h: 1.5,
          d: 3.4,
        });
        for (const pSide of [-widthX * 0.28, widthX * 0.28]) {
          concretePieces.push({
            x: centerX + pSide,
            y: colH * 0.5 - 1.4,
            z: zm,
            w: 2.6,
            h: colH,
            d: 2.6,
          });
        }
      }
    }
  };

  // Build all 6 major highway & causeway spans!
  // 1) I-395 MacArthur Elevated Bay Skyway (z = 360, x = 330..1790, 14.5m tall!)
  addSampledSpanX(330, 510, 360, 27, 8, 2, true);
  addSampledSpanX(510, 1610, 360, 27, 22, 1, true);
  addSampledSpanX(1610, 1790, 360, 27, 8, 2, true);

  // 2) I-95 Bayshore Elevated Interstate Viaduct (x = -1080, z = -2380..1980, 13.5m tall!)
  addSampledSpanZ(-1080, -2380, -2200, 25, 6, 2, false);
  addSampledSpanZ(-1080, -2200, 1800, 25, 68, 1, true);
  addSampledSpanZ(-1080, 1800, 1980, 25, 6, 2, false);
  // I-95 Midtown Eastbound Connector Ramp (z = -360, x = -1068..-885)
  addSampledSpanX(-1068, -885, -360, 19, 7, 2, true);

  // 3) Central Star Causeway Twin Bridges (z = 0)
  addSampledSpanX(330, 800, 0, 30, 12, 2, true);
  addSampledSpanX(1520, 1780, 0, 30, 8, 2, true);

  // 4) North Venetian Causeway Twin Bridges (z = -640)
  addSampledSpanX(330, 800, -640, 28, 12, 2, true);
  addSampledSpanX(1520, 1780, -640, 28, 8, 2, false);

  // 5) Overseas Keys Causeway Bridges (North Key span + South Bahia Honda Key span)
  addSampledSpanZ(80, 1995, 2725, 28, 16, 1, true);
  addSampledSpanZ(80, 3355, 3725, 28, 10, 2, true);

  // 5b) North Biscayne Bay & Grand Atlantic Causeway Bridges (z = -1280 & North Bay z = -1920)
  addSampledSpanX(330, 1780, -1280, 28, 28, 2, true);
  addSampledSpanX(2360, 3140, -1280, 28, 18, 2, true);
  addSampledSpanX(330, 740, -1920, 28, 10, 2, true);
  addSampledSpanX(1500, 1780, -1920, 28, 8, 2, false);
  addSampledSpanX(2360, 3140, -1920, 28, 18, 2, false);

  // 5c) Fisher Inlet Bridge (x = 2000, z = 1380..1540)
  addSampledSpanZ(2000, 1380, 1540, 28, 6, 2, true);

  // 5d) Vice City International Airport Connector Bridges & Airport-Keys South Bay Causeway
  addSampledSpanX(-1140, -940, 2080, 26, 6, 2, true);
  addSampledSpanZ(-960, 1990, 2095, 26, 4, 2, true);
  addSampledSpanZ(-1120, 1990, 2095, 26, 4, 2, true);
  addSampledSpanZ(-1280, 1990, 2050, 26, 4, 2, true);
  addSampledSpanZ(-1760, 1990, 2050, 26, 4, 2, true);
  addSampledSpanZ(-1120, 2830, 2894, 26, 2, 1, true);
  addSampledSpanX(-1135, -340, 2880, 28, 18, 2, true);

  // 6) 6 Bayshore Canal Street Cross-Bridges (smoothly cambered arch joining mainland roads flush at y = 0)
  for (const cbz of CANAL_CROSS_BRIDGES_Z) {
    addSampledSpanX(-1102, -1058, cbz, 28, 4, 99, false, false, 0);
  }

  const highwayDeckMat = createHighwayDeckMaterial(texLoader);
  const deckInst = new THREE.InstancedMesh(unitBox, highwayDeckMat, deckSegments.length);
  deckInst.receiveShadow = true;
  deckInst.castShadow = false;

  dummy.rotation.order = 'YXZ';
  deckSegments.forEach((seg, idx) => {
    dummy.position.set(seg.x, seg.y, seg.z);
    dummy.rotation.set(0, seg.rotY, seg.rotZ);
    dummy.scale.set(seg.alongLen, seg.h, seg.acrossW);
    dummy.updateMatrix();
    deckInst.setMatrixAt(idx, dummy.matrix);

    // Add coarse physics bodies on flat elevated spans so hurled cars bounce on highways & bridges!
    if (seg.addPhysics && Math.abs(seg.rotZ) < 0.02 && idx % 2 === 0) {
      const pBody = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(seg.w * 0.5, seg.h * 0.5, seg.d * 0.5)),
        position: new CANNON.Vec3(seg.x, seg.y, seg.z),
      });
      physicsWorld.addBody(pBody);
    }
  });
  scene.add(deckInst);

  const concreteMat = createWeatheredConcreteMaterial(texLoader, 0xa8a39b);
  const concreteInst = new THREE.InstancedMesh(unitBox, concreteMat, concretePieces.length);
  concreteInst.castShadow = true;
  concreteInst.receiveShadow = true;
  concretePieces.forEach((cp, idx) => {
    dummy.position.set(cp.x, cp.y, cp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cp.w, cp.h, cp.d);
    dummy.updateMatrix();
    concreteInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(concreteInst);

  const jerseyInst = new THREE.InstancedMesh(
    getSharedJerseyBarrierGeometry(),
    concreteMat,
    jerseyBarriers.length,
  );
  jerseyInst.castShadow = true;
  jerseyInst.receiveShadow = true;
  jerseyBarriers.forEach((jb, idx) => {
    dummy.position.set(jb.x, jb.y, jb.z);
    dummy.rotation.set(0, jb.rotY, jb.rotZ);
    dummy.scale.set(jb.len, jb.h, jb.w);
    dummy.updateMatrix();
    jerseyInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(jerseyInst);

  const bridgeDelineators = jerseyBarriers.filter((_, idx) => idx % 3 === 0);
  if (bridgeDelineators.length > 0) {
    const delineatorInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshBasicMaterial({ color: 0xffc850 }),
      bridgeDelineators.length,
    );
    bridgeDelineators.forEach((jb, idx) => {
      dummy.position.set(jb.x, jb.y + jb.h * 0.5 + 0.04, jb.z);
      dummy.rotation.set(0, jb.rotY, jb.rotZ);
      dummy.scale.set(0.16, 0.11, 0.08);
      dummy.updateMatrix();
      delineatorInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(delineatorInst);
  }

  if (highwayLamps.length > 0) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xaab4c0, metalness: 0.78, roughness: 0.32 });
    const hwyPostInst = new THREE.InstancedMesh(unitBox, poleMat, highwayLamps.length);
    const hwyArmInst = new THREE.InstancedMesh(unitBox, poleMat, highwayLamps.length);
    const hwyHoodInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshStandardMaterial({ color: 0x3b434e, metalness: 0.72, roughness: 0.36 }),
      highwayLamps.length * 2,
    );
    const hwyHeadInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshBasicMaterial({ color: 0xffe4b8 }),
      highwayLamps.length * 2,
    );
    const bridgePoolGeo = new THREE.PlaneGeometry(11.5, 11.5);
    bridgePoolGeo.rotateX(-Math.PI / 2);
    const bridgePoolInst = new THREE.InstancedMesh(
      bridgePoolGeo,
      createLightPoolDecalMaterial(),
      highwayLamps.length * 2,
    );
    const bridgePoolCol = new THREE.Color(0xffdca8);
    const lampH = 8.2;
    highwayLamps.forEach((hl, idx) => {
      dummy.position.set(hl.x, hl.y + lampH * 0.5, hl.z);
      dummy.rotation.set(0, hl.rotY, 0);
      dummy.scale.set(0.24, lampH, 0.24);
      dummy.updateMatrix();
      hwyPostInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(hl.x, hl.y + lampH, hl.z);
      dummy.scale.set(6.4, 0.16, 0.18);
      dummy.updateMatrix();
      hwyArmInst.setMatrixAt(idx, dummy.matrix);

      const cosY = Math.cos(hl.rotY);
      const sinY = Math.sin(hl.rotY);
      [-2.9, 2.9].forEach((side, sIdx) => {
        dummy.position.set(hl.x + cosY * side, hl.y + lampH + 0.01, hl.z - sinY * side);
        dummy.rotation.set(0, hl.rotY, 0);
        dummy.scale.set(0.94, 0.15, 0.44);
        dummy.updateMatrix();
        hwyHoodInst.setMatrixAt(idx * 2 + sIdx, dummy.matrix);

        dummy.position.set(hl.x + cosY * side, hl.y + lampH - 0.12, hl.z - sinY * side);
        dummy.rotation.set(0, hl.rotY, 0);
        dummy.scale.set(0.66, 0.12, 0.34);
        dummy.updateMatrix();
        hwyHeadInst.setMatrixAt(idx * 2 + sIdx, dummy.matrix);

        dummy.position.set(hl.x + cosY * (side * 1.9), hl.y - 0.88, hl.z - sinY * (side * 1.9));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1.25, 1, 1.25);
        dummy.updateMatrix();
        bridgePoolInst.setMatrixAt(idx * 2 + sIdx, dummy.matrix);
        bridgePoolInst.setColorAt(idx * 2 + sIdx, bridgePoolCol);
      });
    });
    if (bridgePoolInst.instanceColor) bridgePoolInst.instanceColor.needsUpdate = true;
    scene.add(hwyPostInst, hwyArmInst, hwyHoodInst, hwyHeadInst, bridgePoolInst);
  }
  dummy.rotation.order = 'XYZ';

  // Signature Cable-Stayed Causeway Pylons + Tensioned Architectural Steel Stay-Cables
  const pylonCoords: Array<[number, number, number, number]> = [
    [475, 0, 72, 0xd8dee6],
    [655, 0, 72, 0xd8dee6],
    [1650, 0, 58, 0xd8dee6],
    [475, -640, 62, 0xd8dee6],
    [655, -640, 62, 0xd8dee6],
    // Signature MacArthur I-395 Skyway Structural Pylons
    [680, 360, 86, 0xe2e6ec],
    [960, 360, 86, 0xe2e6ec],
    // Grand Atlantic & North Biscayne Causeway Pylons + Airport-Keys South Bay Pylon
    [760, -1280, 62, 0xd8dee6],
    [1340, -1280, 62, 0xd8dee6],
    [2620, -1280, 68, 0xd8dee6],
    [2880, -1280, 68, 0xd8dee6],
    [-740, 2880, 64, 0xd8dee6],
  ];
  const pylonInst = new THREE.InstancedMesh(
    unitBox,
    createWeatheredConcreteMaterial(texLoader, 0xd6d2ca),
    pylonCoords.length * 3,
  );
  const cableInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.12, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.30, metalness: 0.72 }),
    pylonCoords.length * 16,
  );
  let pyIdx = 0;
  let cbIdx = 0;
  const upVec = new THREE.Vector3(0, 1, 0);
  const tmpStart = new THREE.Vector3();
  const tmpEnd = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();

  for (const [px, pz, ph, hex] of pylonCoords) {
    const halfSpanZ = pz === 360 ? 14.5 : 15.5;
    const baseDeckY = getGroundHeightAt(px, pz, 50);
    for (const side of [-halfSpanZ, halfSpanZ]) {
      dummy.position.set(px, ph * 0.5, pz + side);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(3.8, ph, 3.8);
      dummy.updateMatrix();
      pylonInst.setMatrixAt(pyIdx++, dummy.matrix);
    }
    // Cross-beam near top of twin pylon
    dummy.position.set(px, ph * 0.82, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(3.2, 2.8, halfSpanZ * 2 + 3.8);
    dummy.updateMatrix();
    pylonInst.setMatrixAt(pyIdx++, dummy.matrix);

    // 16 Diagonal stay cables fanning left & right from each pylon!
    const col = new THREE.Color(hex);
    for (const side of [-halfSpanZ, halfSpanZ]) {
      for (const dir of [-1, 1]) {
        for (let k = 1; k <= 4; k++) {
          tmpStart.set(px, ph * (0.58 + k * 0.09), pz + side);
          tmpEnd.set(px + dir * (22 + k * 21), baseDeckY + 0.8, pz + side);
          tmpDir.subVectors(tmpEnd, tmpStart);
          const len = tmpDir.length();
          tmpQuat.setFromUnitVectors(upVec, tmpDir.normalize());
          dummy.position.copy(tmpStart).lerp(tmpEnd, 0.5);
          dummy.quaternion.copy(tmpQuat);
          dummy.scale.set(1, len, 1);
          dummy.updateMatrix();
          cableInst.setMatrixAt(cbIdx, dummy.matrix);
          cableInst.setColorAt(cbIdx, col);
          cbIdx++;
        }
      }
    }
  }
  if (cableInst.instanceColor) cableInst.instanceColor.needsUpdate = true;
  scene.add(pylonInst, cableInst);

  // Iconic GTA 6 Trailer Overhead Green FDOT Highway Guide Signs + Steel Truss Gantries!
  const hwySigns = [
    // Right near Downtown spawn (Avenue x = 0) so player sees authentic GTA 6 overhead guide signs immediately!
    {
      mat: createHighwaySignMaterial('I-95', 'VICE BEACH / OCEAN DR', 'STAR ISLAND  EAST  ->'),
      x: 0,
      y: 9.2,
      z: -62,
      rotY: 0,
      spanW: 28,
    },
    {
      mat: createHighwaySignMaterial('US-1', 'LEONIDA KEYS / PORT', 'STOCKYARD  WEST  <-'),
      x: 0,
      y: 9.2,
      z: 108,
      rotY: Math.PI,
      spanW: 28,
    },
    // Central Causeway entrance to Vice Beach & Star Island
    {
      mat: createHighwaySignMaterial('A1A', 'VICE BEACH / STAR IS.', 'VENETIAN CSWY  NORTH'),
      x: 318,
      y: 9.4,
      z: 0,
      rotY: -Math.PI / 2,
      spanW: 30,
    },
    // Stockyard & Port Gellhorn West Arterial
    {
      mat: createHighwaySignMaterial('I-195', 'STOCKYARD / PORT GELLHORN', 'GRASSRIVERS  SOUTH'),
      x: -440,
      y: 9.2,
      z: 0,
      rotY: Math.PI / 2,
      spanW: 28,
    },
    // Elevated I-395 MacArthur Bay Skyway
    {
      mat: createHighwaySignMaterial('I-395', 'VICE BEACH / ATLANTIC', 'OCEAN DRIVE  EXIT 2B'),
      x: 540,
      y: 21.6,
      z: 360,
      rotY: -Math.PI / 2,
      spanW: 27,
    },
    {
      mat: createHighwaySignMaterial('I-395', 'DOWNTOWN / STOCKYARD', 'PORT GELLHORN  WEST'),
      x: 1480,
      y: 21.6,
      z: 360,
      rotY: Math.PI / 2,
      spanW: 27,
    },
    // Elevated I-95 Bayshore Expressway
    {
      mat: createHighwaySignMaterial('I-95', 'DOWNTOWN / VICE BEACH', 'PORT GELLHORN  EXIT 4'),
      x: -1080,
      y: 20.6,
      z: -620,
      rotY: 0,
      spanW: 25,
    },
    {
      mat: createHighwaySignMaterial('US-1', 'LEONIDA KEYS / GRASSRIVERS', 'VICE PORT  NEXT RIGHT'),
      x: -1080,
      y: 20.6,
      z: 680,
      rotY: Math.PI,
      spanW: 25,
    },
    // Overseas Highway entrance to Leonida Keys!
    {
      mat: createHighwaySignMaterial('US-1', 'LEONIDA KEYS', 'KEY LEONIDA LIGHTHOUSE  1 MI'),
      x: 80,
      y: 11.2,
      z: 2020,
      rotY: Math.PI,
      spanW: 28,
    },
    // Northern Foothills & Mount Leonida Scenic Highway Guide Sign!
    {
      mat: createHighwaySignMaterial('US-27', 'MOUNT LEONIDA / FOOTHILLS', 'SCENIC OVERLOOK  1.5 MI'),
      x: 0,
      y: 11.2,
      z: -1820,
      rotY: 0,
      spanW: 28,
    },
  ];
  const signBoardGeo = new THREE.PlaneGeometry(14.8, 4.3);
  const gantrySteelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.35,
    metalness: 0.82,
  });
  const gantryPartsInst = new THREE.InstancedMesh(unitBox, gantrySteelMat, hwySigns.length * 7);
  let gpIdx = 0;
  for (const hs of hwySigns) {
    const alongX = Math.abs(Math.sin(hs.rotY)) > 0.5;
    const faceSignX = Math.sin(hs.rotY);
    const faceSignZ = Math.cos(hs.rotY);

    // Offset reflective FDOT face cleanly forward of structural backing box & horizontal truss rail (zero Z-fighting!)
    const sm = new THREE.Mesh(signBoardGeo, hs.mat);
    sm.position.set(hs.x + faceSignX * 0.42, hs.y, hs.z + faceSignZ * 0.42);
    sm.rotation.y = hs.rotY;
    scene.add(sm);

    // Solid brushed aluminum sign backing cabinet + rear stiffening channel + gooseneck luminaire hood
    dummy.position.set(hs.x + faceSignX * 0.24, hs.y, hs.z + faceSignZ * 0.24);
    dummy.rotation.set(0, hs.rotY, 0);
    dummy.scale.set(15.05, 4.48, 0.22);
    dummy.updateMatrix();
    gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);

    dummy.position.set(hs.x + faceSignX * 1.15, hs.y + 2.38, hs.z + faceSignZ * 1.15);
    dummy.rotation.set(0, hs.rotY, 0);
    dummy.scale.set(11.6, 0.14, 1.35);
    dummy.updateMatrix();
    gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);

    const baseDeck = hs.y > 15 ? hs.y - 7.1 : Math.max(0, getGroundHeightAt(hs.x, hs.z, 50));
    const postH = hs.y - baseDeck + 1.15;
    const halfSpan = hs.spanW * 0.5;

    // Upper & lower horizontal steel truss chord rails strictly behind the sign cabinet
    for (const railY of [hs.y - 1.1, hs.y + 1.1]) {
      dummy.position.set(hs.x - faceSignX * 0.12, railY, hs.z - faceSignZ * 0.12);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(alongX ? 0.52 : hs.spanW + 1.2, 0.36, alongX ? hs.spanW + 1.2 : 0.52);
      dummy.updateMatrix();
      gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);
    }

    // Left & right steel gantry upright H-posts with flared base footings
    for (const side of [-halfSpan, halfSpan]) {
      const px = hs.x + (alongX ? 0 : side);
      const pz = hs.z + (alongX ? side : 0);
      dummy.position.set(px, baseDeck + postH * 0.5, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.58, postH, 0.58);
      dummy.updateMatrix();
      gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);

      dummy.position.set(px, baseDeck + 0.32, pz);
      dummy.scale.set(1.25, 0.65, 1.25);
      dummy.updateMatrix();
      gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);
    }
  }
  // Fill unused tail slots if any
  while (gpIdx < gantryPartsInst.count) {
    dummy.scale.set(0, 0, 0);
    dummy.updateMatrix();
    gantryPartsInst.setMatrixAt(gpIdx++, dummy.matrix);
  }
  scene.add(gantryPartsInst);

  // ============================================================================
  // 4. DOWNTOWN SUPERTALLS, ART-DECO HOTELS, SUBURBAN HOMES & STAR ISLAND VILLAS
  // ============================================================================
  type TowerArchetype = 'stepped' | 'slab_ns' | 'slab_ew' | 'twin_wing' | 'diag_prism';

  interface GlassTowerSpec {
    x: number;
    z: number;
    podiumW: number;
    podiumD: number;
    podiumH: number;
    shaftW: number;
    shaftD: number;
    shaftH: number;
    topW: number;
    topD: number;
    topH: number;
    archetype: TowerArchetype;
    tint: THREE.Color;
    crownColor: THREE.Color;
    hasSpire: boolean;
    hasHelipad: boolean;
    addPhysics: boolean;
  }

  interface DecoBlockSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    color: THREE.Color;
    neonColor: THREE.Color;
    hasRoofPool: boolean;
    hasFinTower: boolean;
    addPhysics: boolean;
  }

  interface SuburbanHouseSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    wallColor: THREE.Color;
    roofColor: THREE.Color;
  }

  const glassTowers: GlassTowerSpec[] = [];
  const decoBlocks: DecoBlockSpec[] = [];
  const suburbanHouses: SuburbanHouseSpec[] = [];
  const lawnPads: Array<[number, number, number, number, boolean?]> = [];
  const storefrontAnchorBlocks: DistrictBuildOutput['storefrontAnchorBlocks'] = [];
  const suburbanDriveways: DistrictBuildOutput['suburbanDriveways'] = [];

  // Architectural parapet stone & warm bronze coping palette (replaces cartoon neon roof bars)
  const neonPalette = [
    new THREE.Color(0xd8d2c7),
    new THREE.Color(0xc9c1b4),
    new THREE.Color(0xb8afa2),
    new THREE.Color(0x9e9283),
    new THREE.Color(0xd2cbc0),
    new THREE.Color(0xdfd8cc),
  ];

  // Photorealistic Brickell / Miami solar-control low-E architectural glass tints
  const glassTints = [
    new THREE.Color(0xc4d1dc), // Solar Silver-Blue
    new THREE.Color(0xb6ccc9), // Biscayne Coastal Low-E Blue-Green
    new THREE.Color(0xd1cbc2), // Warm Architectural Bronze-Silver
    new THREE.Color(0xb5c2d0), // Deep Slate Crystal
    new THREE.Color(0xd6dde2), // Clear Low-Iron Platinum
  ];

  // Sun-drenched South-Florida Coral Limestone, Bleached Travertine & Muted Stucco Tones
  const pastelDecoPalette = [
    new THREE.Color(0xdcc5b4), // Warm Coral Limestone
    new THREE.Color(0xe8e1d3), // Bleached Cream Travertine
    new THREE.Color(0xc2cfc8), // Muted Seafoam Sage
    new THREE.Color(0xd8b89e), // Terracotta Sand Stucco
    new THREE.Color(0xe4e0d8), // Weathered Off-White Coquina
    new THREE.Color(0xddd0ba), // Sun-Washed Coastal Ochre
    new THREE.Color(0xd5b9b5), // Dusty Coral Stucco
  ];

  const roofTilePalette = [
    new THREE.Color(0x9c4a35), // Weathered Spanish Terracotta
    new THREE.Color(0x7d3b30), // Aged Red Barrel Clay
    new THREE.Color(0x434952), // Architectural Charcoal Shingle
    new THREE.Color(0x635549), // Driftwood Slate
    new THREE.Color(0x4b5d6b), // Standing-Seam Coastal Slate Metal
  ];

  const towerArchetypes: TowerArchetype[] = [
    'slab_ns',
    'twin_wing',
    'slab_ew',
    'diag_prism',
    'stepped',
  ];

  // --- A) East Peninsula Urban Grid (bx = -1000 .. +280, bz = -2440 .. +1960) ---
  for (let bx = -1000; bx <= 280; bx += 80) {
    for (let bz = -2440; bz <= 1960; bz += 80) {
      if (isReservedCorridorBlock(bx, bz) || isCityParkBlock(bx, bz)) continue;
      // Leave Vice Port container yards & gantry crane quays open in south-east / south port!
      if (bz >= 840 && bx >= -920) continue;

      const customInfo = getCustomNeighborhoodBlockInfo(bx, bz);
      if (customInfo.occupied) {
        if (customInfo.needsLawnPad || customInfo.needsDirtYard) {
          lawnPads.push([bx, bz, 50, 50, customInfo.needsDirtYard]);
        }
        continue;
      }

      const distCore = Math.hypot(bx, bz);
      const isOceanDrive = bx === 280 || (bx === 200 && Math.abs(bz) <= 920);
      const isNorthShores = bz < -1480;

      if (isOceanDrive && bz >= -2360 && bz <= 760) {
        // Grand Oceanfront Miami Art-Deco Resort Hotels & Towers (9 to 18 stories = 38m..78m, leaving a clear 5.6m 360° wrap-around sidewalk!)
        const h = bx === 280 ? 38.0 + rand() * 32.0 : 44 + rand() * 34;
        const w = 40.4 + rand() * 1.8;
        const d = 40.8 + rand() * 1.8;
        decoBlocks.push({
          x: bx,
          z: bz,
          w,
          h,
          d,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.35,
          hasFinTower: bx === 280 && rand() > 0.22,
          addPhysics: Math.abs(bz) <= 440,
        });
        if (Math.abs(bz) <= 1080) {
          storefrontAnchorBlocks.push({ x: bx, z: bz, halfW: w * 0.5, halfD: d * 0.5, style: 'artdeco' });
        }
      } else if (isNorthShores && bx < 160 && rand() > 0.48) {
        // North Leonida Shores grand waterfront resort hotels & apartment blocks
        lawnPads.push([bx, bz, 50, 50]);
        const h = 32.0 + rand() * 32;
        decoBlocks.push({
          x: bx,
          z: bz,
          w: 39.5 + rand() * 2.5,
          h,
          d: 39.5 + rand() * 2.5,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.45,
          hasFinTower: rand() > 0.5,
          addPhysics: false,
        });
      } else {
        // Monumental Downtown Leonida Supertalls, Midtown High-Rises, North Beach Condos & West Industrial Complexes
        // Podiums stay within 41.2..42.4m (±20.6..21.2m) so a wide 5.6m promenade sidewalk wraps 360° around every skyscraper!
        const podiumW = 41.2 + rand() * 1.2;
        const podiumD = 41.2 + rand() * 1.2;
        const podiumH = distCore < 360 ? 25 + rand() * 9 : 18 + rand() * 7;

        let shaftH: number;
        if (distCore < 360) {
          // Colossal Downtown Leonida Supertalls! (225m - 475m)
          shaftH = 225 + Math.pow(rand(), 0.70) * 250;
        } else if (distCore < 920 || (bx >= 40 && bz < -400 && bz >= -2360)) {
          // Extended Midtown & North Beach Resort Skyline (125m - 295m)
          shaftH = 125 + rand() * 170;
        } else if (bx < -480 && bz > -1500) {
          // West Vice Heavy Industrial & Multi-Story Distribution Complexes (38m - 96m)
          shaftH = 38 + rand() * 58;
        } else {
          shaftH = 85 + rand() * 125;
        }

        const shaftW = podiumW * (shaftH < 70 ? 0.92 : 0.84);
        const shaftD = podiumD * (shaftH < 70 ? 0.92 : 0.84);
        const topH = shaftH > 95 ? shaftH + 28 + rand() * 44 : shaftH + 14;

        const arch = towerArchetypes[Math.floor(rand() * towerArchetypes.length)];
        glassTowers.push({
          x: bx,
          z: bz,
          podiumW,
          podiumD,
          podiumH,
          shaftW,
          shaftD,
          shaftH,
          topW: shaftW * 0.64,
          topD: shaftD * 0.64,
          topH,
          archetype: arch,
          tint: glassTints[Math.floor(rand() * glassTints.length)],
          crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasSpire: topH > 135 && arch !== 'twin_wing',
          hasHelipad: topH > 175 && arch === 'stepped' && rand() > 0.45,
          addPhysics: Math.abs(bx) <= 280 && Math.abs(bz) <= 280,
        });

        if (Math.abs(bx) <= 240 && Math.abs(bz) <= 440) {
          storefrontAnchorBlocks.push({
            x: bx,
            z: bz,
            halfW: podiumW * 0.5,
            halfD: podiumD * 0.5,
            style: 'downtown',
          });
        }
      }
    }
  }

  // --- B) Port Gellhorn, Little Havana, North & West Suburbs & Grassrivers Wetlands (bx = -2520 .. -1160, bz = -2440 .. +1720) ---
  const marshLagoonPads: Array<[number, number, number, number]> = [];
  for (let bx = -2520; bx <= -1160; bx += 80) {
    for (let bz = -2440; bz <= 1720; bz += 80) {
      if (isCityParkBlock(bx, bz)) continue;
      const customWest = getCustomNeighborhoodBlockInfo(bx, bz);
      if (customWest.occupied) {
        if (customWest.needsLawnPad || customWest.needsDirtYard) {
          lawnPads.push([bx, bz, 50, 50, customWest.needsDirtYard]);
        }
        continue;
      }
      // Skip only extreme marsh corners far southwest
      if (bz > 1640 && bx < -2280 && rand() > 0.5) continue;

      // Grassrivers Wetland Sawgrass & Airboat Marshland in Southwest Leonida!
      if (bx <= -1480 && bz >= 920) {
        lawnPads.push([bx, bz, 54, 54]);
        if (rand() > 0.35) {
          marshLagoonPads.push([bx + (rand() - 0.5) * 10, bz + (rand() - 0.5) * 10, 34 + rand() * 14, 26 + rand() * 14]);
        }
        continue;
      }

      const isCalleOcho = Math.abs(bz) <= 60 || Math.abs(bz - -440) <= 45;
      if (isCalleOcho && bx >= -2120) {
        // 6-to-12 story Little Havana urban blocks, cigar emporiums, cafés & apartment buildings (26m - 48m, clear 360° sidewalks!)
        const w = 40.4 + rand() * 1.8;
        const d = 40.4 + rand() * 1.8;
        const h = 26.0 + rand() * 22.0;
        decoBlocks.push({
          x: bx,
          z: bz,
          w,
          h,
          d,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: false,
          hasFinTower: rand() > 0.45,
          addPhysics: false,
        });
        if (bx >= -1800 && rand() > 0.35) {
          storefrontAnchorBlocks.push({ x: bx, z: bz, halfW: w * 0.5, halfD: d * 0.5, style: 'havana' });
        }
      } else {
        // Lush grassy residential block with massive, full-scale 2-to-3 story Florida residences (9.2m-13.4m walls + 4m roof, open walkable lawns all around!)
        lawnPads.push([bx, bz, 50, 50]);
        const singleGrandVilla = rand() > 0.45;
        const offsets = singleGrandVilla ? [0] : [-12.5, 12.5];
        for (const subOffZ of offsets) {
          const hw = singleGrandVilla ? 29.0 + rand() * 5.0 : 25.0 + rand() * 4.0;
          const hd = singleGrandVilla ? 23.0 + rand() * 4.0 : 16.5 + rand() * 2.5;
          const hh = singleGrandVilla ? 10.6 + rand() * 3.2 : 8.8 + rand() * 2.8;
          const hx = bx + (rand() - 0.5) * 4;
          const hz = bz + subOffZ;
          suburbanHouses.push({
            x: hx,
            z: hz,
            w: hw,
            h: hh,
            d: hd,
            wallColor: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
            roofColor: roofTilePalette[Math.floor(rand() * roofTilePalette.length)],
          });
          if (bx >= -1960 && Math.abs(bz) <= 1280 && rand() > 0.52) {
            suburbanDriveways.push({
              x: hx + (subOffZ >= 0 ? 14.5 : -14.5),
              z: hz + (subOffZ >= 0 ? 5.5 : -5.5),
              rotY: subOffZ >= 0 ? 0 : Math.PI,
            });
          }
        }
      }
    }
  }

  // --- C) Star Island Mansions, North Bay Harbor & Waterfront Condo Towers ---
  for (let sx = 840; sx <= 1480; sx += 80) {
    for (let sz = -2280; sz <= 840; sz += 80) {
      if (sz > -1480 && sz < -840) continue;
      if (isReservedCorridorBlock(sx, sz) || isCityParkBlock(sx, sz)) continue;
      if (Math.abs(sz) < 35 || Math.abs(sz - -640) < 35 || Math.abs(sz - -1920) < 35) continue; // Keep causeway avenues open!

      const customStar = getCustomNeighborhoodBlockInfo(sx, sz);
      if (customStar.occupied) {
        if (customStar.needsLawnPad) lawnPads.push([sx, sz, 50, 50]);
        continue;
      }

      const isNorthHarbor = sz <= -1480;
      const onWaterfront = sx === 840 || sx === 1480 || Math.abs(sz) >= 760 && !isNorthHarbor || sz <= -2200;
      if (onWaterfront) {
        // Billionaire Waterfront Villa Palace / Coastal Harbor Resort Mansion (19m - 32m + pool + lawn)
        lawnPads.push([sx, sz, 50, 50]);
        decoBlocks.push({
          x: sx,
          z: sz,
          w: 36 + rand() * 5,
          h: 19.0 + rand() * 13.0,
          d: 35 + rand() * 5,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: true,
          hasFinTower: isNorthHarbor && rand() > 0.45,
          addPhysics: false,
        });
      } else if ((isNorthHarbor || (Math.abs(sz) <= 520)) && sx >= 1000 && sx <= 1320) {
        // Central Island & North Bay Harbor Luxury Glass Sky-Condos
        const shaftH = 135 + rand() * 165;
        glassTowers.push({
          x: sx,
          z: sz,
          podiumW: 41.6,
          podiumD: 41.6,
          podiumH: 20,
          shaftW: 33,
          shaftD: 33,
          shaftH,
          topW: 22,
          topD: 22,
          topH: shaftH + 28,
          archetype: towerArchetypes[Math.floor(rand() * towerArchetypes.length)],
          tint: glassTints[Math.floor(rand() * glassTints.length)],
          crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasSpire: shaftH > 135,
          hasHelipad: false,
          addPhysics: false,
        });
      }
    }
  }

  // --- D) East Atlantic Barrier Island / North & East Vice Beach (bx = 1800 .. 2360, bz = -2360 .. +1320) ---
  for (let ex = 1800; ex <= 2360; ex += 80) {
    for (let ez = -2360; ez <= 1320; ez += 80) {
      if (isReservedCorridorBlock(ex, ez)) continue;
      if (Math.abs(ez) < 35 || Math.abs(ez - -640) < 35 || Math.abs(ez - -1280) < 35 || Math.abs(ez - -1920) < 35) continue;
      const customEast = getCustomNeighborhoodBlockInfo(ex, ez);
      if (customEast.occupied) {
        if (customEast.needsLawnPad) lawnPads.push([ex, ez, 50, 50]);
        continue;
      }

      if (ex >= 2280) {
        // Oceanfront Art-Deco Grand Resort Row
        decoBlocks.push({
          x: ex,
          z: ez,
          w: 41.2,
          h: 36 + rand() * 38,
          d: 41.6,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.38,
          hasFinTower: rand() > 0.35,
          addPhysics: false,
        });
      } else if (ex === 1960 || ex === 2120) {
        // Atlantic Resort Glass Towers
        const shaftH = 125 + rand() * 165;
        glassTowers.push({
          x: ex,
          z: ez,
          podiumW: 41.6,
          podiumD: 41.6,
          podiumH: 19,
          shaftW: 33,
          shaftD: 33,
          shaftH,
          topW: 23,
          topD: 23,
          topH: shaftH + 26,
          archetype: towerArchetypes[Math.floor(rand() * 3)],
          tint: glassTints[Math.floor(rand() * glassTints.length)],
          crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasSpire: shaftH > 125,
          hasHelipad: false,
          addPhysics: false,
        });
      } else {
        // Coastal residential blocks & bayfront mid-rises along Barrier Island interior
        lawnPads.push([ex, ez, 48, 48]);
        decoBlocks.push({
          x: ex,
          z: ez,
          w: 36 + rand() * 6,
          h: 15.5 + rand() * 14.5,
          d: 36 + rand() * 6,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.5,
          hasFinTower: false,
          addPhysics: false,
        });
      }
    }
  }

  // --- E) Key Leonida & Bahia Honda Southern Key Tropical Cabanas & Beach Resorts ---
  for (let kx = -280; kx <= 440; kx += 80) {
    for (let kz = 2800; kz <= 3200; kz += 80) {
      if (Math.abs(kx - 80) < 55) continue; // Keep central avenue to Lighthouse clear!
      lawnPads.push([kx, kz, 46, 46]);
      suburbanHouses.push({
        x: kx,
        z: kz,
        w: 20 + rand() * 5,
        h: 4.8 + rand() * 2.2,
        d: 16 + rand() * 4,
        wallColor: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
        roofColor: roofTilePalette[Math.floor(rand() * roofTilePalette.length)],
      });
    }
  }
  for (let kx = -440; kx <= 600; kx += 80) {
    for (let kz = 3760; kz <= 4440; kz += 80) {
      if (Math.abs(kx - 80) < 55) continue;
      if (kx >= 440 && kz >= 3920 && kz <= 4320) {
        decoBlocks.push({
          x: kx,
          z: kz,
          w: 36,
          h: 14 + rand() * 14,
          d: 40,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: true,
          hasFinTower: rand() > 0.4,
          addPhysics: false,
        });
      } else {
        lawnPads.push([kx, kz, 46, 46]);
        suburbanHouses.push({
          x: kx,
          z: kz,
          w: 19 + rand() * 5,
          h: 4.6 + rand() * 2.4,
          d: 16 + rand() * 4,
          wallColor: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          roofColor: roofTilePalette[Math.floor(rand() * roofTilePalette.length)],
        });
      }
    }
  }

  // --- F) Fisher Reef Resort Island (x = 1800..2440, z = 1560..2480) ---
  for (let fx = 1800; fx <= 2440; fx += 80) {
    for (let fz = 1560; fz <= 2480; fz += 80) {
      if (fx >= 2360) {
        decoBlocks.push({
          x: fx,
          z: fz,
          w: 39.2,
          h: 28 + rand() * 32,
          d: 40.8,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.35,
          hasFinTower: rand() > 0.35,
          addPhysics: false,
        });
      } else if (fx === 2120) {
        const shaftH = 115 + rand() * 145;
        glassTowers.push({
          x: fx,
          z: fz,
          podiumW: 40.4,
          podiumD: 40.4,
          podiumH: 18,
          shaftW: 28,
          shaftD: 28,
          shaftH,
          topW: 20,
          topD: 20,
          topH: shaftH + 24,
          archetype: towerArchetypes[Math.floor(rand() * 3)],
          tint: glassTints[Math.floor(rand() * glassTints.length)],
          crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasSpire: shaftH > 185,
          hasHelipad: false,
          addPhysics: false,
        });
      } else {
        lawnPads.push([fx, fz, 46, 46]);
        suburbanHouses.push({
          x: fx,
          z: fz,
          w: 25 + rand() * 6,
          h: 9.2 + rand() * 3.8,
          d: 21 + rand() * 4.5,
          wallColor: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          roofColor: roofTilePalette[Math.floor(rand() * roofTilePalette.length)],
        });
      }
    }
  }

  // --- G) Expanded Port Vice Harbor Coastal Town (x = 3160..3800, z = -2320..-1120) ---
  for (let px = 3240; px <= 3800; px += 80) {
    for (let pz = -2320; pz <= -1120; pz += 80) {
      if (Math.abs(pz - -1280) < 35 || Math.abs(pz - -1920) < 35) continue;
      if (px === 3240 || px === 3320) {
        decoBlocks.push({
          x: px,
          z: pz,
          w: 37.6,
          h: 24 + rand() * 28,
          d: 39.8,
          color: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          neonColor: neonPalette[Math.floor(rand() * neonPalette.length)],
          hasRoofPool: rand() > 0.5,
          hasFinTower: rand() > 0.45,
          addPhysics: false,
        });
      } else {
        lawnPads.push([px, pz, 45, 45]);
        suburbanHouses.push({
          x: px,
          z: pz,
          w: 24 + rand() * 6,
          h: 8.8 + rand() * 3.6,
          d: 20 + rand() * 4,
          wallColor: pastelDecoPalette[Math.floor(rand() * pastelDecoPalette.length)],
          roofColor: roofTilePalette[Math.floor(rand() * roofTilePalette.length)],
        });
      }
    }
  }

  // --- H) Vice City International Airport Runways, Colossal Terminal & 96m Control Tower (x = -2520..-1140, z = 2040..2840) ---
  {
    const runwayMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.88, metalness: 0.04 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
    for (const rz of [2480, 2690]) {
      const rwy = new THREE.Mesh(new THREE.PlaneGeometry(1220, 46), runwayMat);
      rwy.rotation.x = -Math.PI / 2;
      rwy.position.set(-1840, 0.06, rz);
      rwy.receiveShadow = true;
      scene.add(rwy);

      for (let rx = -2410; rx <= -1270; rx += 56) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(24, 1.5), stripeMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(rx, 0.08, rz);
        scene.add(dash);
      }
    }
    // Monumental International Airport Concourse Terminal & 96m FAA Air Traffic Control Tower
    decoBlocks.push({
      x: -1840,
      z: 2155,
      w: 340,
      h: 26.5,
      d: 58,
      color: new THREE.Color(0xe2e8f0),
      neonColor: new THREE.Color(0x38bdf8),
      hasRoofPool: false,
      hasFinTower: false,
      addPhysics: true,
    });
    glassTowers.push({
      x: -1420,
      z: 2140,
      podiumW: 28,
      podiumD: 28,
      podiumH: 16,
      shaftW: 11.5,
      shaftD: 11.5,
      shaftH: 82,
      topW: 21,
      topD: 21,
      topH: 96,
      archetype: 'stepped',
      tint: glassTints[0],
      crownColor: new THREE.Color(0x38bdf8),
      hasSpire: true,
      hasHelipad: false,
      addPhysics: true,
    });
    // Full-Scale Parked Commercial Jetliners on Terminal Apron (`z = 2310`, 48m fuselage x 44m wingspan + twin turbofan nacelles)
    const jetWhiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.35, clearcoat: 0.9 });
    const jetTailMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 });
    const jetGearMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.65, metalness: 0.55 });
    for (const jx of [-2120, -1900, -1680, -1460]) {
      const jg = new THREE.Group();
      const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.5, 48, 14), jetWhiteMat);
      fuselage.rotation.x = Math.PI / 2;
      fuselage.position.y = 4.2;
      const nose = new THREE.Mesh(new THREE.SphereGeometry(2.62, 12, 10), jetWhiteMat);
      nose.scale.set(1, 0.92, 1.55);
      nose.position.set(0, 4.1, 24);
      const wings = new THREE.Mesh(new THREE.BoxGeometry(44, 0.52, 6.4), jetWhiteMat);
      wings.position.set(0, 3.65, 1.8);
      const hStab = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.34, 3.6), jetWhiteMat);
      hStab.position.set(0, 4.4, -21.5);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 9.4, 7.2), jetTailMat);
      tail.position.set(0, 9.1, -20.5);
      for (const side of [-1, 1]) {
        const engine = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.08, 4.6, 12), jetTailMat);
        engine.rotation.x = Math.PI / 2;
        engine.position.set(side * 8.4, 2.45, 3.2);
        const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.4, 8), jetGearMat);
        gear.position.set(side * 3.4, 1.2, 1.2);
        jg.add(engine, gear);
      }
      const noseGear = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 2.3, 8), jetGearMat);
      noseGear.position.set(0, 1.15, 18.5);
      jg.add(fuselage, nose, wings, hStab, tail, noseGear);
      jg.position.set(jx, 0, 2310);
      jg.rotation.y = Math.PI;
      scene.add(jg);
      registerCollider({ minX: jx - 22, maxX: jx + 22, minZ: 2286, maxZ: 2336, roofY: 13.8 });
    }
  }

  // Render Grassy Residential Lawns & Run-Down Patchy Dirt/Scrub Hood Yards (1 Draw Call, non-overlapping Y!)
  const lawnMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
  lawnMat.roughness = 0.94;
  lawnMat.metalness = 0.0;
  const lushGrassColor = new THREE.Color(0x4d6338);
  const patchyHoodDirtColor = new THREE.Color(0x635b46);
  const lawnInst = new THREE.InstancedMesh(unitBox, lawnMat, lawnPads.length);
  lawnPads.forEach(([lx, lz, lw, ld, isDirt], idx) => {
    dummy.position.set(lx, 0.030, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(lw, 0.036, ld);
    dummy.updateMatrix();
    lawnInst.setMatrixAt(idx, dummy.matrix);
    lawnInst.setColorAt(idx, isDirt ? patchyHoodDirtColor : lushGrassColor);
  });
  if (lawnInst.instanceColor) lawnInst.instanceColor.needsUpdate = true;
  lawnInst.receiveShadow = true;
  scene.add(lawnInst);

  // Soft Ground-Contact AO Shadow Skirt Quads underneath EVERY Skyscraper Podium, Art-Deco Building & House!
  const totalBuildingAOs = glassTowers.length + decoBlocks.length + suburbanHouses.length;
  const buildingAOGeo = new THREE.PlaneGeometry(1, 1);
  buildingAOGeo.rotateX(-Math.PI / 2);
  const buildingAOMat = createGroundContactShadowMaterial('building');
  buildingAOMat.polygonOffset = true;
  buildingAOMat.polygonOffsetFactor = -3;
  buildingAOMat.polygonOffsetUnits = -3;
  const buildingAOInst = new THREE.InstancedMesh(
    buildingAOGeo,
    buildingAOMat,
    Math.max(1, totalBuildingAOs),
  );
  let bAoIdx = 0;

  // Render Curtain-Wall Skyscrapers (Travertine/Bronze Podiums + Combined Shaft/Top Glass + Parapet Coping + Spires + Helipads)
  const glassMat = createUltraHDGlassTowerMaterial(texLoader);
  if (abandoned || damageMap) scorchFacade(glassMat, damageMap);
  const podiumMat = createArchitecturalPodiumMaterial(texLoader);
  if (abandoned || damageMap) scorchFacade(podiumMat, damageMap);

  const podiumInst = new THREE.InstancedMesh(unitBox, podiumMat, glassTowers.length);
  // Pack BOTH main shafts AND upper setback tiers into ONE glass InstancedMesh (saves a full draw call!)
  const glassTierInst = new THREE.InstancedMesh(unitBox, glassMat, glassTowers.length * 2);

  const totalNeonStrips =
    glassTowers.length + decoBlocks.length + decoBlocks.filter((d) => d.hasFinTower).length;
  const crownInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.14,
      roughness: 0.72,
      metalness: 0.12,
    }),
    totalNeonStrips,
  );

  const spireCount = glassTowers.filter((t) => t.hasSpire).length;
  const spireInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.14, 0.5, 26, 6),
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: new THREE.Color(0xff1744),
      emissiveIntensity: 0.95,
      metalness: 0.85,
    }),
    Math.max(1, spireCount),
  );

  const helipadCount = glassTowers.filter((t) => t.hasHelipad).length;
  const helipadInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(7.5, 8.0, 0.45, 16),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 0.28,
      roughness: 0.5,
    }),
    Math.max(1, helipadCount),
  );

  glassTierInst.castShadow = true;
  glassTierInst.receiveShadow = true;
  podiumInst.receiveShadow = true;

  let neonIdx = 0;
  let spireIdx = 0;
  let heliIdx = 0;

  const coreEnterableShells: EnterableShellOptions[] = [];
  const coreThemes: InteriorTheme[] = ['lobby', 'bodega', 'club', 'bank'];

  glassTowers.forEach((t, i) => {
    const midH = Math.max(6, t.shaftH - t.podiumH);
    const shaftTopY = t.podiumH + midH;
    const upperH = Math.max(4, t.topH - shaftTopY);
    const actualRoofY = shaftTopY + upperH;

    const hasWalkInLobby = Math.hypot(t.x, t.z) < 260 && t.podiumH >= 9.0;
    const podBaseY = hasWalkInLobby ? 4.55 : 0.04;
    const podH = Math.max(2.0, t.podiumH - podBaseY);
    dummy.position.set(t.x, podBaseY + podH * 0.5, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(t.podiumW, podH, t.podiumD);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(i, dummy.matrix);
    const topCenterX =
      t.archetype === 'twin_wing'
        ? t.x - t.podiumW * 0.16
        : t.archetype === 'slab_ns'
          ? t.x + t.podiumW * 0.86 * 0.16
          : t.archetype === 'slab_ew'
            ? t.x + t.podiumW * 0.08
            : t.x;
    const topCenterZ =
      t.archetype === 'twin_wing'
        ? t.z - t.podiumD * 0.1
        : t.archetype === 'slab_ns'
          ? t.z - t.podiumD * 0.08
          : t.archetype === 'slab_ew'
            ? t.z - t.podiumD * 0.86 * 0.16
            : t.z;
    const topDeckD =
      t.archetype === 'twin_wing'
        ? t.podiumD * 0.58
        : t.archetype === 'diag_prism'
          ? t.podiumW * 0.58 * 0.68
          : t.archetype === 'slab_ns'
            ? t.podiumD * 0.44 * 0.9
            : t.archetype === 'slab_ew'
              ? t.podiumD * 0.86 * 0.58
              : t.topD * 0.86;
    // Land APEX on the open front sky-observation terrace outside the central mechanical penthouse!
    const elevX = topCenterX;
    const elevZ = topCenterZ - topDeckD * 0.36;
    const walkRoofY =
      t.archetype === 'twin_wing'
        ? actualRoofY + 0.83
        : t.hasHelipad
          ? actualRoofY + 0.48
          : actualRoofY;
    if (hasWalkInLobby) {
      const theme = coreThemes[Math.abs(Math.round((t.x + t.z) / 80) + i) % coreThemes.length];
      coreEnterableShells.push({
        x: t.x,
        z: t.z,
        w: t.podiumW,
        d: t.podiumD,
        totalH: 4.6,
        facing: t.x >= 0 ? '-x' : '+x',
        doorW: 3.8,
        doorH: 3.4,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xdad5ca),
        trimColor: new THREE.Color(0xf0ece2),
        awningColor: new THREE.Color(theme === 'club' ? 0x9f1239 : 0x0f172a),
        theme,
        skipOuterRoofVisual: true,
        elevatorRoofY: walkRoofY,
        elevatorRoofX: elevX,
        elevatorRoofZ: elevZ,
      });
    }

    // Building footprint Ground-Contact AO shadow skirt
    dummy.position.set(t.x, 0.088, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(t.podiumW + 4.4, 1, t.podiumD + 4.4);
    dummy.updateMatrix();
    buildingAOInst.setMatrixAt(bAoIdx++, dummy.matrix);

    let spireX = t.x;
    let spireZ = t.z;

    if (t.archetype === 'slab_ns') {
      // Sleek Modernist Rectangular Slab Tower (wide E-W, slender N-S) + off-center setback wing
      const sW = t.podiumW * 0.86;
      const sD = t.podiumD * 0.44;
      const szOff = -t.podiumD * 0.08;
      dummy.position.set(t.x, t.podiumH + midH * 0.5, t.z + szOff);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sW, midH, sD);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2, dummy.matrix);
      glassTierInst.setColorAt(i * 2, t.tint);

      spireX = t.x + sW * 0.16;
      spireZ = t.z + szOff;
      dummy.position.set(spireX, shaftTopY + upperH * 0.5, spireZ);
      dummy.scale.set(sW * 0.58, upperH, sD * 0.9);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      glassTierInst.setColorAt(i * 2 + 1, t.tint);

      dummy.position.set(t.x, shaftTopY + 0.42, t.z + szOff);
      dummy.scale.set(sW + 0.6, 0.82, sD + 0.6);
    } else if (t.archetype === 'slab_ew') {
      // Ocean-View Perpendicular Slab Tower + cantilevered crown wing
      const sW = t.podiumW * 0.44;
      const sD = t.podiumD * 0.86;
      const sxOff = t.podiumW * 0.08;
      dummy.position.set(t.x + sxOff, t.podiumH + midH * 0.5, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sW, midH, sD);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2, dummy.matrix);
      glassTierInst.setColorAt(i * 2, t.tint);

      spireX = t.x + sxOff;
      spireZ = t.z - sD * 0.16;
      dummy.position.set(spireX, shaftTopY + upperH * 0.5, spireZ);
      dummy.scale.set(sW * 0.9, upperH, sD * 0.58);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      glassTierInst.setColorAt(i * 2 + 1, t.tint);

      dummy.position.set(t.x + sxOff, shaftTopY + 0.42, t.z);
      dummy.scale.set(sW + 0.6, 0.82, sD + 0.6);
    } else if (t.archetype === 'twin_wing') {
      // Intersecting L-Wing / Twin-Stepped Brickell Condo Towers rising to dual heights!
      const hA = actualRoofY - t.podiumH;
      const hB = hA * 0.72;
      const xA = t.x - t.podiumW * 0.16;
      const zA = t.z - t.podiumD * 0.10;
      dummy.position.set(xA, t.podiumH + hA * 0.5, zA);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.podiumW * 0.48, hA, t.podiumD * 0.58);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2, dummy.matrix);
      glassTierInst.setColorAt(i * 2, t.tint);

      dummy.position.set(t.x + t.podiumW * 0.16, t.podiumH + hB * 0.5, t.z + t.podiumD * 0.12);
      dummy.scale.set(t.podiumW * 0.46, hB, t.podiumD * 0.54);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      glassTierInst.setColorAt(i * 2 + 1, t.tint);

      dummy.position.set(xA, actualRoofY + 0.42, zA);
      dummy.scale.set(t.podiumW * 0.49, 0.82, t.podiumD * 0.59);
    } else if (t.archetype === 'diag_prism') {
      // 45°-Rotated Chamfered Diamond Glass Skyscraper rising from street-aligned podium!
      const diagW = t.podiumW * 0.58;
      dummy.position.set(t.x, t.podiumH + midH * 0.5, t.z);
      dummy.rotation.set(0, Math.PI / 4, 0);
      dummy.scale.set(diagW, midH, diagW);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2, dummy.matrix);
      glassTierInst.setColorAt(i * 2, t.tint);

      dummy.position.set(t.x, shaftTopY + upperH * 0.5, t.z);
      dummy.scale.set(diagW * 0.68, upperH, diagW * 0.68);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      glassTierInst.setColorAt(i * 2 + 1, t.tint);

      dummy.position.set(t.x, shaftTopY + 0.42, t.z);
      dummy.scale.set(diagW + 0.6, 0.82, diagW + 0.6);
    } else {
      // Classic Stepped Financial Supertall
      dummy.position.set(t.x, t.podiumH + midH * 0.5, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.shaftW, midH, t.shaftD * 0.86);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2, dummy.matrix);
      glassTierInst.setColorAt(i * 2, t.tint);

      dummy.position.set(t.x, shaftTopY + upperH * 0.5, t.z);
      dummy.scale.set(t.topW, upperH, t.topD * 0.86);
      dummy.updateMatrix();
      glassTierInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      glassTierInst.setColorAt(i * 2 + 1, t.tint);

      dummy.position.set(t.x, shaftTopY + 0.42, t.z);
      dummy.scale.set(t.shaftW + 0.8, 0.82, t.shaftD * 0.86 + 0.8);
    }

    // Parapet stone / bronze setback coping crown
    dummy.updateMatrix();
    crownInst.setMatrixAt(neonIdx, dummy.matrix);
    crownInst.setColorAt(neonIdx, t.crownColor);
    neonIdx++;
    dummy.rotation.set(0, 0, 0);

    if (t.hasSpire) {
      dummy.position.set(spireX, actualRoofY + 13, spireZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(spireIdx++, dummy.matrix);
    }

    if (t.hasHelipad) {
      dummy.position.set(t.x, actualRoofY + 0.25, t.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      helipadInst.setMatrixAt(heliIdx++, dummy.matrix);
    }

    // Tiered exact colliders (Podium Terrace + Mid-Shaft Setback Terrace + Upper Roof / Helipad / Mechanical Bulkheads)
    // so landing on ANY tier or roof surface plants APEX's boots flush without sinking or floating!
    const podiumMinY = hasWalkInLobby ? 4.55 : undefined;
    registerCollider({
      minX: t.x - t.podiumW * 0.5,
      maxX: t.x + t.podiumW * 0.5,
      minZ: t.z - t.podiumD * 0.5,
      maxZ: t.z + t.podiumD * 0.5,
      ...(podiumMinY !== undefined ? { minY: podiumMinY } : {
        access: { use: 'Offices' as const, topY: walkRoofY, roofX: elevX, roofZ: elevZ },
      }),
      roofY: t.podiumH + 0.23,
    });

    if (t.archetype === 'twin_wing') {
      const hA = actualRoofY - t.podiumH;
      const hB = hA * 0.72;
      const xA = t.x - t.podiumW * 0.16;
      const zA = t.z - t.podiumD * 0.10;
      const wA = t.podiumW * 0.49;
      const dA = t.podiumD * 0.59;
      registerCollider({
        minX: xA - wA * 0.5,
        maxX: xA + wA * 0.5,
        minZ: zA - dA * 0.5,
        maxZ: zA + dA * 0.5,
        minY: t.podiumH,
        roofY: actualRoofY + 0.83,
      });
      // Twin-wing rooftop mechanical bulkhead (`h: 4.2` centered at `actualRoofY + 2.1`)
      registerCollider({
        minX: xA - t.podiumW * 0.13,
        maxX: xA + t.podiumW * 0.13,
        minZ: zA - t.podiumD * 0.14,
        maxZ: zA + t.podiumD * 0.14,
        minY: actualRoofY,
        roofY: actualRoofY + 4.2,
      });
      const xB = t.x + t.podiumW * 0.16;
      const zB = t.z + t.podiumD * 0.12;
      registerCollider({
        minX: xB - t.podiumW * 0.23,
        maxX: xB + t.podiumW * 0.23,
        minZ: zB - t.podiumD * 0.27,
        maxZ: zB + t.podiumD * 0.27,
        minY: t.podiumH,
        roofY: t.podiumH + hB,
      });
    } else {
      const isRot45 = t.archetype === 'diag_prism';
      const diagBoxScale = isRot45 ? 1.16 : 1.0;
      const sW =
        (isRot45
          ? t.podiumW * 0.58
          : t.archetype === 'slab_ns'
            ? t.podiumW * 0.86
            : t.archetype === 'slab_ew'
              ? t.podiumW * 0.44
              : t.shaftW) * diagBoxScale;
      const sD =
        (isRot45
          ? t.podiumW * 0.58
          : t.archetype === 'slab_ns'
            ? t.podiumD * 0.44
            : t.archetype === 'slab_ew'
              ? t.podiumD * 0.86
              : t.shaftD * 0.86) * diagBoxScale;
      const shCx = t.x + (t.archetype === 'slab_ew' ? t.podiumW * 0.08 : 0);
      const shCz = t.z + (t.archetype === 'slab_ns' ? -t.podiumD * 0.08 : 0);
      registerCollider({
        minX: shCx - (sW + 0.6) * 0.5,
        maxX: shCx + (sW + 0.6) * 0.5,
        minZ: shCz - (sD + 0.6) * 0.5,
        maxZ: shCz + (sD + 0.6) * 0.5,
        minY: t.podiumH,
        roofY: shaftTopY + 0.83,
      });

      const uW =
        (isRot45
          ? t.podiumW * 0.58 * 0.68
          : t.archetype === 'slab_ns'
            ? (t.podiumW * 0.86) * 0.58
            : t.archetype === 'slab_ew'
              ? (t.podiumW * 0.44) * 0.9
              : t.topW) * diagBoxScale;
      const uD =
        (isRot45
          ? t.podiumW * 0.58 * 0.68
          : t.archetype === 'slab_ns'
            ? (t.podiumD * 0.44) * 0.9
            : t.archetype === 'slab_ew'
              ? (t.podiumD * 0.86) * 0.58
              : t.topD * 0.86) * diagBoxScale;
      const uCx = t.archetype === 'slab_ns' ? shCx + (t.podiumW * 0.86) * 0.16 : shCx;
      const uCz = t.archetype === 'slab_ew' ? shCz - (t.podiumD * 0.86) * 0.16 : shCz;
      registerCollider({
        minX: uCx - uW * 0.5,
        maxX: uCx + uW * 0.5,
        minZ: uCz - uD * 0.5,
        maxZ: uCz + uD * 0.5,
        minY: shaftTopY,
        roofY: actualRoofY,
      });
      if (t.hasHelipad) {
        registerCollider({
          minX: t.x - 7.6,
          maxX: t.x + 7.6,
          minZ: t.z - 7.6,
          maxZ: t.z + 7.6,
          minY: actualRoofY,
          roofY: actualRoofY + 0.48,
        });
      }
      // Rooftop mechanical penthouse (`h: 4.8`) & twin cooling-tower shrouds (`h: 3.0`)
      registerCollider({
        minX: uCx - uW * 0.23,
        maxX: uCx + uW * 0.23,
        minZ: uCz - uD * 0.22,
        maxZ: uCz + uD * 0.22,
        minY: actualRoofY,
        roofY: actualRoofY + 4.8,
      });
      registerCollider({
        minX: uCx - uW * 0.35,
        maxX: uCx - uW * 0.13,
        minZ: uCz + uD * 0.11,
        maxZ: uCz + uD * 0.33,
        minY: actualRoofY,
        roofY: actualRoofY + 3.0,
      });
      registerCollider({
        minX: uCx + uW * 0.13,
        maxX: uCx + uW * 0.35,
        minZ: uCz - uD * 0.33,
        maxZ: uCz - uD * 0.11,
        minY: actualRoofY,
        roofY: actualRoofY + 3.0,
      });
    }

    if (t.addPhysics) {
      const minPhysY = Math.hypot(t.x, t.z) < 260 && t.podiumH >= 9.0 ? 4.65 : 0;
      const physH = Math.max(2, actualRoofY - minPhysY);
      const bBody = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(t.podiumW * 0.5, physH * 0.5, t.podiumD * 0.5)),
        position: new CANNON.Vec3(t.x, minPhysY + physH * 0.5, t.z),
      });
      physicsWorld.addBody(bBody);
    }
  });

  if (glassTierInst.instanceColor) glassTierInst.instanceColor.needsUpdate = true;
  scene.add(podiumInst, glassTierInst, spireInst, helipadInst);

  // Daytime 3D Exoskeleton Structural Columns, Multi-Bay Facade Mullion Fins, Cantilevered Glass Balconies,
  // Street-Level Colonnades, Rooftop Cooling Towers/Chillers & Halo Crown Rings!
  const exoBoxes: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; rotY?: number; color: THREE.Color }> = [];
  const glassBalconyBoxes: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; rotY?: number }> = [];
  const crownHalos: Array<{ x: number; y: number; z: number; r: number }> = [];
  const exoStoneCol = new THREE.Color(0x76726a);
  const exoWarmLimestone = new THREE.Color(0x9a9387);
  const exoSteelCol = new THREE.Color(0x474f5b);
  const exoDarkMullion = new THREE.Color(0x232830);

  for (let ti = 0; ti < glassTowers.length; ti++) {
    const t = glassTowers[ti];
    const midH = Math.max(8, t.shaftH - t.podiumH);
    const isRot45 = t.archetype === 'diag_prism';
    const rot = isRot45 ? Math.PI / 4 : 0;
    const sw =
      isRot45
        ? t.podiumW * 0.58
        : t.archetype === 'slab_ns'
          ? t.podiumW * 0.86
          : t.archetype === 'slab_ew'
            ? t.podiumW * 0.44
            : t.shaftW;
    const sd =
      isRot45
        ? t.podiumW * 0.58
        : t.archetype === 'slab_ns'
          ? t.podiumD * 0.44
          : t.archetype === 'slab_ew'
            ? t.podiumD * 0.86
            : t.shaftD * (t.archetype === 'stepped' ? 0.86 : 0.92);
    const cxT = t.x + (t.archetype === 'slab_ew' ? t.podiumW * 0.08 : 0);
    const czT = t.z + (t.archetype === 'slab_ns' ? -t.podiumD * 0.08 : 0);

    // 1. Two-Tier Street-Level Projecting Colonnade Canopy (y = 7.6m, 4x person height!) + Podium Crown Cornice (y = podiumH)
    exoBoxes.push({ x: t.x, y: 7.6, z: t.z, w: t.podiumW + 2.2, h: 0.64, d: t.podiumD + 2.2, color: exoWarmLimestone });
    exoBoxes.push({ x: t.x, y: t.podiumH - 0.15, z: t.z, w: t.podiumW + 1.5, h: 0.76, d: t.podiumD + 1.5, color: exoWarmLimestone });

    // Intermediate vertical podium colonnade pilasters along all 4 street fronts (skip center door bay)
    for (const side of [-1, 1]) {
      for (const bayOff of [-14.5, -7.2, 7.2, 14.5]) {
        if (Math.abs(bayOff) < t.podiumW * 0.46) {
          exoBoxes.push({
            x: t.x + bayOff,
            y: t.podiumH * 0.5,
            z: t.z + side * (t.podiumD * 0.5 + 0.18),
            w: 0.82,
            h: t.podiumH,
            d: 0.55,
            color: exoStoneCol,
          });
        }
        if (Math.abs(bayOff) < t.podiumD * 0.46) {
          exoBoxes.push({
            x: t.x + side * (t.podiumW * 0.5 + 0.18),
            y: t.podiumH * 0.5,
            z: t.z + bayOff,
            w: 0.55,
            h: t.podiumH,
            d: 0.82,
            color: exoStoneCol,
          });
        }
      }
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        exoBoxes.push({
          x: t.x + sx * (t.podiumW * 0.5 + 0.22),
          y: t.podiumH * 0.5,
          z: t.z + sz * (t.podiumD * 0.5 + 0.22),
          w: 1.48,
          h: t.podiumH + 0.5,
          d: 1.48,
          color: exoWarmLimestone,
        });
        if (t.archetype !== 'twin_wing') {
          exoBoxes.push({
            x: cxT + sx * (sw * 0.49) * Math.cos(rot) - sz * (sd * 0.49) * Math.sin(rot),
            y: t.podiumH + midH * 0.5,
            z: czT + sx * (sw * 0.49) * Math.sin(rot) + sz * (sd * 0.49) * Math.cos(rot),
            w: 1.45,
            h: midH,
            d: 1.45,
            rotY: rot,
            color: exoDarkMullion,
          });
        }
      }
    }

    // 360-degree 3D Street-Level Grand Lobby Entrance Portals on all 4 street sides of non-walk-in skyscraper podiums!
    const hasWalkInShell = Math.hypot(t.x, t.z) < 260 && t.podiumH >= 9.0;
    if (!hasWalkInShell && Math.hypot(t.x, t.z) < 1650) {
      for (const side of [-1, 1]) {
        const faceZ = t.z + side * (t.podiumD * 0.5 + 0.22);
        exoBoxes.push(
          { x: t.x - 2.3, y: 3.1, z: faceZ, w: 0.62, h: 6.2, d: 0.58, color: exoWarmLimestone },
          { x: t.x + 2.3, y: 3.1, z: faceZ, w: 0.62, h: 6.2, d: 0.58, color: exoWarmLimestone },
          { x: t.x, y: 6.32, z: faceZ + side * 0.06, w: 5.6, h: 0.52, d: 0.72, color: exoWarmLimestone },
          { x: t.x, y: 2.1, z: faceZ - side * 0.08, w: 0.22, h: 4.2, d: 0.24, color: exoDarkMullion },
          { x: t.x, y: 6.62, z: faceZ + side * 0.88, w: 7.4, h: 0.36, d: 2.05, color: exoDarkMullion },
        );
        glassBalconyBoxes.push({ x: t.x, y: 3.05, z: faceZ - side * 0.12, w: 4.1, h: 5.9, d: 0.12 });

        const faceX = t.x + side * (t.podiumW * 0.5 + 0.22);
        exoBoxes.push(
          { x: faceX, y: 3.1, z: t.z - 2.3, w: 0.58, h: 6.2, d: 0.62, color: exoWarmLimestone },
          { x: faceX, y: 3.1, z: t.z + 2.3, w: 0.58, h: 6.2, d: 0.62, color: exoWarmLimestone },
          { x: faceX + side * 0.06, y: 6.32, z: t.z, w: 0.72, h: 0.52, d: 5.6, color: exoWarmLimestone },
          { x: faceX - side * 0.08, y: 2.1, z: t.z, w: 0.24, h: 4.2, d: 0.22, color: exoDarkMullion },
          { x: faceX + side * 0.88, y: 6.62, z: t.z, w: 2.05, h: 0.36, d: 7.4, color: exoDarkMullion },
        );
        glassBalconyBoxes.push({ x: faceX - side * 0.12, y: 3.05, z: t.z, w: 0.12, h: 5.9, d: 4.1 });
      }
    }

    // Mid-tower engineering mechanical louver & structural outrigger sky-lobby bands every ~95m on tall skyscrapers!
    if (midH > 110 && t.archetype !== 'twin_wing') {
      for (let mechY = t.podiumH + 88; mechY < t.podiumH + midH - 32; mechY += 94) {
        exoBoxes.push({
          x: cxT,
          y: mechY,
          z: czT,
          w: sw + 0.95,
          h: 3.8,
          d: sd + 0.95,
          rotY: rot,
          color: exoDarkMullion,
        });
        exoBoxes.push({
          x: cxT,
          y: mechY + 2.15,
          z: czT,
          w: sw + 1.35,
          h: 0.55,
          d: sd + 1.35,
          rotY: rot,
          color: exoSteelCol,
        });
      }
    }
    if (t.archetype !== 'twin_wing' && !isRot45 && Math.hypot(t.x, t.z) < 1550) {
      for (const side of [-1, 1]) {
        for (const frac of [-0.26, 0, 0.26]) {
          exoBoxes.push({
            x: cxT + frac * sw,
            y: t.podiumH + midH * 0.5,
            z: czT + side * (sd * 0.5 + 0.16),
            w: 0.44,
            h: midH,
            d: 0.42,
            color: exoDarkMullion,
          });
          exoBoxes.push({
            x: cxT + side * (sw * 0.5 + 0.16),
            y: t.podiumH + midH * 0.5,
            z: czT + frac * sd,
            w: 0.42,
            h: midH,
            d: 0.44,
            color: exoDarkMullion,
          });
        }
      }
    }

    // 3. Horizontal 3D extruded floor-slab spandrel bands + Cantilevered Glass Sky-Balconies + Detailed Rooftop Engineering!
    if (t.archetype !== 'twin_wing') {
      const hasBalconies = (t.archetype === 'slab_ns' || t.archetype === 'slab_ew' || ti % 3 === 0) && Math.hypot(t.x, t.z) < 1600;
      const slabStep = hasBalconies ? 9.5 : 14.25; // Exact 2x / 3x multiples of 4.75m curtain-wall story height!
      const startFy = Math.ceil((t.podiumH + 4.75) / 4.75) * 4.75;
      for (let fy = startFy; fy < t.shaftH - 3.5; fy += slabStep) {
        exoBoxes.push({
          x: cxT,
          y: fy,
          z: czT,
          w: sw + (hasBalconies ? 2.1 : 0.92),
          h: 0.48,
          d: sd + (hasBalconies ? 2.1 : 0.92),
          rotY: rot,
          color: hasBalconies ? exoWarmLimestone : exoStoneCol,
        });
        if (hasBalconies && !isRot45) {
          for (const bSide of [-1, 1]) {
            glassBalconyBoxes.push({
              x: cxT,
              y: fy + 0.74,
              z: czT + bSide * (sd * 0.5 + 0.96),
              w: sw * 0.88,
              h: 1.08,
              d: 0.10,
            });
            glassBalconyBoxes.push({
              x: cxT + bSide * (sw * 0.5 + 0.96),
              y: fy + 0.74,
              z: czT,
              w: 0.10,
              h: 1.08,
              d: sd * 0.88,
            });
          }
        }
      }
      const tw = isRot45 ? sw * 0.68 : t.archetype === 'slab_ns' ? sw * 0.58 : t.archetype === 'slab_ew' ? sw * 0.9 : t.topW;
      const td = isRot45 ? sd * 0.68 : t.archetype === 'slab_ns' ? sd * 0.9 : t.archetype === 'slab_ew' ? sd * 0.58 : t.topD * 0.86;
      const topCx = t.archetype === 'slab_ns' ? cxT + sw * 0.16 : cxT;
      const topCz = t.archetype === 'slab_ew' ? czT - sd * 0.16 : czT;
      const startUy = Math.ceil((t.shaftH + 4.75) / 4.75) * 4.75;
      for (let uy = startUy; uy < t.topH - 2.5; uy += 9.5) {
        exoBoxes.push({ x: topCx, y: uy, z: topCz, w: tw + 0.84, h: 0.44, d: td + 0.84, rotY: rot, color: exoStoneCol });
      }
      // Multi-unit Rooftop Mechanical Penthouse, Twin Cooling-Tower Shrouds & Perimeter Observation Glass Parapet
      exoBoxes.push({ x: topCx, y: t.topH + 2.4, z: topCz, w: tw * 0.46, h: 4.8, d: td * 0.44, rotY: rot, color: exoSteelCol });
      exoBoxes.push({ x: topCx - tw * 0.24, y: t.topH + 1.5, z: topCz + td * 0.22, w: tw * 0.22, h: 3.0, d: td * 0.22, rotY: rot, color: exoDarkMullion });
      exoBoxes.push({ x: topCx + tw * 0.24, y: t.topH + 1.5, z: topCz - td * 0.22, w: tw * 0.22, h: 3.0, d: td * 0.22, rotY: rot, color: exoDarkMullion });
      if (hasWalkInShell && !isRot45) {
        // 3D Rooftop ElevatorVestibule Door Frame & 4-Sided Glass Sky-Deck Safety Railings on Walk-In Supertalls!
        exoBoxes.push({ x: topCx, y: t.topH + 1.45, z: topCz - td * 0.23, w: 2.3, h: 2.9, d: 0.28, color: exoWarmLimestone });
        for (const rSide of [-1, 1]) {
          glassBalconyBoxes.push({ x: topCx, y: t.topH + 0.62, z: topCz + rSide * (td * 0.48), w: tw * 0.94, h: 1.15, d: 0.10 });
          glassBalconyBoxes.push({ x: topCx + rSide * (tw * 0.48), y: t.topH + 0.62, z: topCz, w: 0.10, h: 1.15, d: td * 0.94 });
        }
      }
      if (t.topH > 105) {
        crownHalos.push({ x: topCx, y: t.topH + 5.6, z: topCz, r: Math.min(tw, td) * 0.46 });
      }
    } else {
      // Twin-Wing Rooftop Mechanical Bulkheads & Podium Terraces (aligned to 4.75m floors)
      const hA = t.topH - t.podiumH;
      const xA = t.x - t.podiumW * 0.16;
      const zA = t.z - t.podiumD * 0.10;
      exoBoxes.push({ x: xA, y: t.podiumH + hA + 2.1, z: zA, w: t.podiumW * 0.26, h: 4.2, d: t.podiumD * 0.28, color: exoSteelCol });
      const startTwinY = Math.ceil((t.podiumH + 4.75) / 4.75) * 4.75;
      for (let fy = startTwinY; fy < t.podiumH + hA - 3.5; fy += 14.25) {
        exoBoxes.push({ x: xA, y: fy, z: zA, w: t.podiumW * 0.50, h: 0.44, d: t.podiumD * 0.60, color: exoWarmLimestone });
      }
    }
  }

  // 4. Add 3D Vertical Fluted Deco Pilasters, Eyebrow Sun-Ledges (aligned to 6.5m ground + 4.45m upper stories!), Balconies & Stepped Ziggurat Crowns!
  for (let di = 0; di < decoBlocks.length; di++) {
    const d = decoBlocks[di];
    // Street-level double-height boutique arcade cornice ledge (`y = 6.52m`)
    exoBoxes.push({ x: d.x, y: 6.52, z: d.z, w: d.w + 1.5, h: 0.42, d: d.d + 1.5, color: exoWarmLimestone });
    for (let ey = 10.95; ey < d.h - 1.5; ey += 4.45) {
      exoBoxes.push({ x: d.x, y: ey, z: d.z, w: d.w + 0.72, h: 0.3, d: d.d + 0.72, color: exoWarmLimestone });
      if (di % 2 === 0 && Math.hypot(d.x, d.z) < 1800 && ey > 10) {
        glassBalconyBoxes.push({ x: d.x, y: ey + 0.58, z: d.z + d.d * 0.5 + 0.42, w: d.w * 0.62, h: 0.98, d: 0.09 });
        glassBalconyBoxes.push({ x: d.x - d.w * 0.5 - 0.42, y: ey + 0.58, z: d.z, w: 0.09, h: 0.98, d: d.d * 0.62 });
      }
    }
    // 4 Corner pilasters + central Art-Deco vertical ziggurat pier
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        exoBoxes.push({
          x: d.x + sx * (d.w * 0.5 + 0.14),
          y: d.h * 0.5,
          z: d.z + sz * (d.d * 0.5 + 0.14),
          w: 1.08,
          h: d.h + 0.48,
          d: 1.08,
          color: exoWarmLimestone,
        });
      }
      exoBoxes.push({
        x: d.x + sx * (d.w * 0.5 + 0.18),
        y: (d.h + 2.1) * 0.5,
        z: d.z,
        w: 0.58,
        h: d.h + 2.1,
        d: 5.8,
        color: exoWarmLimestone,
      });
    }
    // Rooftop elevator bulkhead & twin HVAC units
    exoBoxes.push({ x: d.x - d.w * 0.22, y: d.h + 1.65, z: d.z - d.d * 0.18, w: 5.2, h: 3.3, d: 4.6, color: exoWarmLimestone });
    exoBoxes.push({ x: d.x + d.w * 0.20, y: d.h + 1.1, z: d.z + d.d * 0.18, w: 3.9, h: 2.2, d: 3.3, color: exoSteelCol });
  }

  // 5. Add Full-Scale 3D Covered Front Porches (`y = 4.28m`), Pillars & Tall Masonry Chimneys onto Suburban Homes!
  for (let hi = 0; hi < suburbanHouses.length; hi++) {
    const sh = suburbanHouses[hi];
    const faceSign = sh.z >= 0 ? 1 : -1;
    const porchZ = sh.z + faceSign * (sh.d * 0.5 + 1.3);
    exoBoxes.push({ x: sh.x, y: 0.2, z: porchZ, w: 7.8, h: 0.4, d: 2.7, color: exoStoneCol });
    exoBoxes.push({ x: sh.x, y: 4.28, z: porchZ, w: 8.2, h: 0.3, d: 2.9, color: exoWarmLimestone });
    for (const pxOff of [-3.4, 3.4]) {
      exoBoxes.push({ x: sh.x + pxOff, y: 2.24, z: porchZ + faceSign * 1.1, w: 0.38, h: 4.08, d: 0.38, color: exoWarmLimestone });
    }
    if (hi % 2 === 0) {
      exoBoxes.push({
        x: sh.x + sh.w * 0.38,
        y: (sh.h + 3.8) * 0.5,
        z: sh.z - faceSign * 1.8,
        w: 1.25,
        h: sh.h + 3.8,
        d: 1.25,
        color: exoStoneCol,
      });
    }
  }

  if (exoBoxes.length > 0) {
    const exoInst = new THREE.InstancedMesh(
      unitBox,
      createWeatheredConcreteMaterial(texLoader, 0xffffff),
      exoBoxes.length,
    );
    exoInst.frustumCulled = false;
    exoInst.castShadow = true;
    exoInst.receiveShadow = true;
    exoBoxes.forEach((eb, idx) => {
      dummy.position.set(eb.x, eb.y, eb.z);
      dummy.rotation.set(0, eb.rotY ?? 0, 0);
      dummy.scale.set(eb.w, eb.h, eb.d);
      dummy.updateMatrix();
      exoInst.setMatrixAt(idx, dummy.matrix);
      exoInst.setColorAt(idx, eb.color);
    });
    if (exoInst.instanceColor) exoInst.instanceColor.needsUpdate = true;
    scene.add(exoInst);
  }

  if (glassBalconyBoxes.length > 0) {
    const glassBalcInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshPhysicalMaterial({
        color: 0x8bb8d0,
        roughness: 0.05,
        metalness: 0.15,
        transparent: true,
        opacity: 0.52,
        clearcoat: 1.0,
      }),
      glassBalconyBoxes.length,
    );
    glassBalcInst.frustumCulled = false;
    glassBalconyBoxes.forEach((gb, idx) => {
      dummy.position.set(gb.x, gb.y, gb.z);
      dummy.rotation.set(0, gb.rotY ?? 0, 0);
      dummy.scale.set(gb.w, gb.h, gb.d);
      dummy.updateMatrix();
      glassBalcInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(glassBalcInst);
  }

  if (crownHalos.length > 0) {
    const haloGeo = new THREE.TorusGeometry(1, 0.055, 8, 28);
    haloGeo.rotateX(Math.PI / 2);
    const haloInst = new THREE.InstancedMesh(
      haloGeo,
      new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.25, metalness: 0.78 }),
      crownHalos.length,
    );
    haloInst.frustumCulled = false;
    crownHalos.forEach((ch, idx) => {
      dummy.position.set(ch.x, ch.y, ch.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(ch.r, 1, ch.r);
      dummy.updateMatrix();
      haloInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(haloInst);
  }

  // Render Sun-Drenched Art-Deco Hotels, Rounded Corner Rotundas, Little Havana Storefronts & Star Island Villas
  const decoMat = createArtDecoStuccoMaterial(texLoader);
  if (abandoned || damageMap) scorchFacade(decoMat, damageMap);
  const decoExtraFins = decoBlocks.filter((d) => d.hasFinTower).length;
  const decoInst = new THREE.InstancedMesh(unitBox, decoMat, decoBlocks.length + decoExtraFins);
  decoInst.castShadow = true;
  decoInst.receiveShadow = true;

  // Signature Streamline-Moderne Rounded Art-Deco Corner Rotundas!
  const rotundaInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(4.4, 4.4, 1, 16),
    decoMat,
    Math.max(1, decoExtraFins),
  );
  rotundaInst.castShadow = true;

  const poolCount = decoBlocks.filter((d) => d.hasRoofPool).length;
  const poolInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshPhysicalMaterial({
      color: 0x156b7a,
      roughness: 0.05,
      metalness: 0.08,
      clearcoat: 1.0,
    }),
    Math.max(1, poolCount),
  );

  // Grassrivers Shallow Reflective Sawgrass Marsh Lagoons
  if (marshLagoonPads.length > 0) {
    const marshInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshPhysicalMaterial({
        color: 0x0d5c63,
        roughness: 0.06,
        metalness: 0.18,
        clearcoat: 1.0,
      }),
      marshLagoonPads.length,
    );
    marshLagoonPads.forEach(([mx, mz, mw, md], idx) => {
      dummy.position.set(mx, 0.09, mz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(mw, 0.06, md);
      dummy.updateMatrix();
      marshInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(marshInst);
  }

  let decoIdx = 0;
  let rotIdx = 0;
  let poolIdx = 0;
  for (const d of decoBlocks) {
    const hasWalkInDeco = Math.hypot(d.x, d.z) <= 340 && d.h >= 10.5;
    const decoBaseY = hasWalkInDeco ? 4.55 : 0;
    const decoH = Math.max(2.0, d.h - decoBaseY);
    dummy.position.set(d.x, decoBaseY + decoH * 0.5, d.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(d.w, decoH, d.d);
    dummy.updateMatrix();
    decoInst.setMatrixAt(decoIdx, dummy.matrix);
    decoInst.setColorAt(decoIdx, d.color);
    decoIdx++;
    if (hasWalkInDeco) {
      const decoThemes: InteriorTheme[] = ['club', 'bodega', 'lobby'];
      const theme = decoThemes[Math.abs(Math.round((d.x + d.z) / 80)) % decoThemes.length];
      coreEnterableShells.push({
        x: d.x,
        z: d.z,
        w: d.w,
        d: d.d,
        totalH: 4.6,
        facing: d.x >= 0 ? '-x' : '+x',
        doorW: 3.6,
        doorH: 3.4,
        doorKind: 'glass_door',
        wallColor: d.color.clone(),
        trimColor: new THREE.Color(0xf3eee4),
        awningColor: d.neonColor.clone(),
        theme,
        skipOuterRoofVisual: true,
        elevatorRoofY: d.h + 0.51,
      });
    }

    dummy.position.set(d.x, 0.092, d.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(d.w + 3.8, 1, d.d + 3.8);
    dummy.updateMatrix();
    buildingAOInst.setMatrixAt(bAoIdx++, dummy.matrix);

    // Pastel Art-Deco neon roofline trim
    dummy.position.set(d.x, d.h + 0.28, d.z);
    dummy.scale.set(d.w + 0.5, 0.45, d.d + 0.5);
    dummy.updateMatrix();
    crownInst.setMatrixAt(neonIdx, dummy.matrix);
    crownInst.setColorAt(neonIdx, d.neonColor);
    neonIdx++;

    if (d.hasFinTower) {
      // Streamline-Moderne rounded corner turret + vertical Ocean Drive marquee fin!
      const rotH = d.h + 2.6;
      dummy.position.set(d.x + d.w * 0.42, rotH * 0.5, d.z + d.d * 0.42);
      dummy.scale.set(1, rotH, 1);
      dummy.updateMatrix();
      rotundaInst.setMatrixAt(rotIdx, dummy.matrix);
      rotundaInst.setColorAt(rotIdx, d.color);
      rotIdx++;

      const finH = 5.5;
      dummy.position.set(d.x + d.w * 0.36, d.h + finH * 0.5, d.z);
      dummy.scale.set(3.2, finH, 8.5);
      dummy.updateMatrix();
      decoInst.setMatrixAt(decoIdx, dummy.matrix);
      decoInst.setColorAt(decoIdx, d.color);
      decoIdx++;

      dummy.position.set(d.x + d.w * 0.44, d.h + finH * 0.5, d.z);
      dummy.scale.set(0.45, finH + 0.8, 1.2);
      dummy.updateMatrix();
      crownInst.setMatrixAt(neonIdx, dummy.matrix);
      crownInst.setColorAt(neonIdx, d.neonColor);
      neonIdx++;
    }

    if (d.hasRoofPool) {
      dummy.position.set(d.x, d.h + 0.51, d.z);
      dummy.scale.set(d.w * 0.46, 0.08, d.d * 0.44);
      dummy.updateMatrix();
      poolInst.setMatrixAt(poolIdx++, dummy.matrix);
    }

    const decoTopY = d.h + 0.51;
    registerCollider({
      minX: d.x - (d.w + 0.5) * 0.5,
      maxX: d.x + (d.w + 0.5) * 0.5,
      minZ: d.z - (d.d + 0.5) * 0.5,
      maxZ: d.z + (d.d + 0.5) * 0.5,
      ...(hasWalkInDeco ? { minY: 4.55 } : {
        access: { use: d.w > 200 ? 'Terminal' as const : 'Hotel' as const },
      }),
      roofY: decoTopY,
    });
    // Rooftop elevator bulkhead & HVAC unit colliders so APEX lands cleanly on top of them too
    registerCollider({
      minX: d.x - d.w * 0.22 - 2.6,
      maxX: d.x - d.w * 0.22 + 2.6,
      minZ: d.z - d.d * 0.18 - 2.3,
      maxZ: d.z - d.d * 0.18 + 2.3,
      minY: decoTopY,
      roofY: d.h + 3.3,
    });
    registerCollider({
      minX: d.x + d.w * 0.20 - 1.95,
      maxX: d.x + d.w * 0.20 + 1.95,
      minZ: d.z + d.d * 0.18 - 1.65,
      maxZ: d.z + d.d * 0.18 + 1.65,
      minY: decoTopY,
      roofY: d.h + 2.2,
    });
    if (d.hasFinTower) {
      registerCollider({
        minX: d.x + d.w * 0.36 - 1.6,
        maxX: d.x + d.w * 0.36 + 1.6,
        minZ: d.z - 4.25,
        maxZ: d.z + 4.25,
        minY: decoTopY,
        roofY: d.h + 5.5,
      });
    }

    if (d.addPhysics) {
      const minDecoPhysY = Math.hypot(d.x, d.z) <= 340 && d.h >= 10.5 ? 4.65 : 0;
      const decoPhysH = Math.max(2, d.h - minDecoPhysY);
      const bBody = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(d.w * 0.5, decoPhysH * 0.5, d.d * 0.5)),
        position: new CANNON.Vec3(d.x, minDecoPhysY + decoPhysH * 0.5, d.z),
      });
      physicsWorld.addBody(bBody);
    }
  }
  if (decoInst.instanceColor) decoInst.instanceColor.needsUpdate = true;
  if (rotundaInst.instanceColor) rotundaInst.instanceColor.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  scene.add(decoInst, rotundaInst, crownInst, poolInst);

  // Render Human-Scale Suburban Houses (Walls + Pitched Terracotta/Shingle Hip Roofs + Footprint AO)
  const houseWallMat = createSuburbanHouseMaterial(texLoader);
  if (abandoned || damageMap) scorchFacade(houseWallMat, damageMap);
  const houseWallInst = new THREE.InstancedMesh(unitBox, houseWallMat, suburbanHouses.length);
  houseWallInst.castShadow = true;
  houseWallInst.receiveShadow = true;

  const pyramidRoofGeo = new THREE.ConeGeometry(0.75, 1, 4);
  pyramidRoofGeo.rotateY(Math.PI / 4);
  const houseRoofMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
  houseRoofMat.roughness = 0.82;
  const houseRoofInst = new THREE.InstancedMesh(
    pyramidRoofGeo,
    houseRoofMat,
    suburbanHouses.length,
  );
  houseRoofInst.castShadow = true;

  suburbanHouses.forEach((sh, idx) => {
    dummy.position.set(sh.x, sh.h * 0.5, sh.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sh.w, sh.h, sh.d);
    dummy.updateMatrix();
    houseWallInst.setMatrixAt(idx, dummy.matrix);
    houseWallInst.setColorAt(idx, sh.wallColor);

    dummy.position.set(sh.x, 0.095, sh.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sh.w + 3.0, 1, sh.d + 3.0);
    dummy.updateMatrix();
    buildingAOInst.setMatrixAt(bAoIdx++, dummy.matrix);

    const roofH = 3.85;
    dummy.position.set(sh.x, sh.h + roofH * 0.5, sh.z);
    dummy.scale.set(sh.w + 2.2, roofH, sh.d + 2.2);
    dummy.updateMatrix();
    houseRoofInst.setMatrixAt(idx, dummy.matrix);
    houseRoofInst.setColorAt(idx, sh.roofColor);

    registerCollider({
      minX: sh.x - sh.w * 0.5,
      maxX: sh.x + sh.w * 0.5,
      minZ: sh.z - sh.d * 0.5,
      maxZ: sh.z + sh.d * 0.5,
      roofY: sh.h + roofH * 0.65,
      access: { use: 'House' },
    });
  });
  if (houseWallInst.instanceColor) houseWallInst.instanceColor.needsUpdate = true;
  if (houseRoofInst.instanceColor) houseRoofInst.instanceColor.needsUpdate = true;
  scene.add(houseWallInst, houseRoofInst, buildingAOInst);

  // ============================================================================
  // 5. VICE PORT CONTAINER TERMINAL, GANTRY CRANES, SILOS & CARGO SHIPS
  // ============================================================================
  const containerColors = [
    new THREE.Color(0x0284c7), // Maersk Blue
    new THREE.Color(0xb91c1c), // Rust Crimson
    new THREE.Color(0x15803d), // Evergreen
    new THREE.Color(0xd97706), // Ochre Gold
    new THREE.Color(0x475569), // Industrial Slate
    new THREE.Color(0xe11d48), // Coral Red
  ];

  interface ContainerBox {
    x: number;
    y: number;
    z: number;
    rotY: number;
    color: THREE.Color;
  }
  const containers: ContainerBox[] = [];

  // Port container yard stacks (bx = -840 .. +200, bz = 920 .. 1880)
  for (let px = -840; px <= 200; px += 80) {
    for (let pz = 920; pz <= 1880; pz += 80) {
      if (Math.abs(px - 80) < 45) continue; // Keep US-1 Overseas Highway approach clear!
      // Leave room for petrochemical silos in northwest port corner
      if (px < -600 && pz < 1240) continue;

      for (const rowOffX of [-16, -5, 6, 17]) {
        for (const rowOffZ of [-18, 0, 18]) {
          if (rand() < 0.2) continue;
          const stackCount = 1 + Math.floor(rand() * 4); // 1 to 4 ISO containers high (2.6m - 10.4m)
          const cx = px + rowOffX;
          const cz = pz + rowOffZ;
          for (let s = 0; s < stackCount; s++) {
            containers.push({
              x: cx,
              y: 1.3 + s * 2.62,
              z: cz,
              rotY: 0,
              color: containerColors[Math.floor(rand() * containerColors.length)],
            });
          }
          registerCollider({
            minX: cx - 1.35,
            maxX: cx + 1.35,
            minZ: cz - 6.2,
            maxZ: cz + 6.2,
            roofY: stackCount * 2.62,
          });
        }
      }
    }
  }

  // 2 Moored Panamax Container Cargo Ships in Vice Port Channel + containers on deck!
  const shipPositions: Array<[number, number, number]> = [
    [-460, 2055, Math.PI / 2],
    [-120, 2055, Math.PI / 2],
  ];
  const shipHullMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    roughness: 0.55,
    metalness: 0.35,
  });
  const shipDeckWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.38,
    metalness: 0.25,
  });

  for (const [sx, sz, sRot] of shipPositions) {
    const shipGroup = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(28, 11, 188), shipHullMat);
    hull.position.y = 4.2;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(28.4, 1.5, 190),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 }),
    );
    deck.position.y = 10.2;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(24, 20, 16), shipDeckWhiteMat);
    bridge.position.set(0, 20.5, -62);
    shipGroup.add(hull, deck, bridge);
    shipGroup.position.set(sx, 0, sz);
    shipGroup.rotation.y = sRot;
    scene.add(shipGroup);

    // Containers stacked on the cargo ship deck!
    for (let bay = -38; bay <= 68; bay += 14) {
      for (let lane = -9; lane <= 9; lane += 3.6) {
        const layers = 2 + Math.floor(rand() * 3);
        for (let ly = 0; ly < layers; ly++) {
          containers.push({
            x: sx + bay,
            y: 12.2 + ly * 2.62,
            z: sz + lane,
            rotY: Math.PI / 2,
            color: containerColors[Math.floor(rand() * containerColors.length)],
          });
        }
      }
    }
  }

  const containerMat = createCorrugatedContainerMaterial();
  const containerInst = new THREE.InstancedMesh(unitBox, containerMat, containers.length);
  containerInst.castShadow = true;
  containerInst.receiveShadow = true;
  containers.forEach((c, idx) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, c.rotY, 0);
    dummy.scale.set(2.5, 2.6, 12.2);
    dummy.updateMatrix();
    containerInst.setMatrixAt(idx, dummy.matrix);
    containerInst.setColorAt(idx, c.color);
  });
  if (containerInst.instanceColor) containerInst.instanceColor.needsUpdate = true;
  scene.add(containerInst);

  // 6 Towering Crimson/Gold Port Gantry Cranes along the southern quay (z = 1975)!
  const craneParts: Array<[number, number, number, number, number, number]> = [];
  const craneXs = [-680, -540, -400, -220, -80, 220];
  for (const cx of craneXs) {
    const cz = 1978;
    // 4 Portal legs (58m tall)
    for (const lx of [-9, 9]) {
      for (const lz of [-9, 9]) {
        craneParts.push([cx + lx, 29, cz + lz, 1.8, 58, 1.8]);
      }
    }
    // Cross portal tie beams
    craneParts.push([cx, 18, cz - 9, 20, 1.6, 1.6]);
    craneParts.push([cx, 18, cz + 9, 20, 1.6, 1.6]);
    craneParts.push([cx, 56, cz, 21, 2.4, 22]);
    // 88m Horizontal Ship-to-Shore Boom extending out over the cargo ship channel!
    craneParts.push([cx, 58.2, cz + 26, 3.6, 2.4, 88]);
    // Apex A-frame tower
    craneParts.push([cx, 66, cz - 2, 2.2, 16, 2.2]);

    registerCollider({
      minX: cx - 10.5,
      maxX: cx + 10.5,
      minZ: cz - 10.5,
      maxZ: cz + 10.5,
      roofY: 58,
    });
  }
  const craneInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: new THREE.Color(0x450a0a),
      roughness: 0.38,
      metalness: 0.65,
    }),
    craneParts.length,
  );
  craneInst.castShadow = true;
  craneParts.forEach(([x, y, z, w, h, d], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    craneInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(craneInst);

  // Port Petrochemical Fuel Storage Silos + Key Leonida Coastal Lighthouse!
  const siloCoords: Array<[number, number, number, number]> = [
    [-820, 960, 14, 18],
    [-770, 960, 14, 18],
    [-820, 1020, 14, 18],
    [-770, 1020, 14, 18],
    [-700, 990, 18, 22],
    [-700, 1060, 18, 22],
  ];
  const siloInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 18),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42, metalness: 0.48 }),
    siloCoords.length,
  );
  siloCoords.forEach(([sx, sz, rad, sh], idx) => {
    dummy.position.set(sx, sh * 0.5, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(rad, sh, rad);
    dummy.updateMatrix();
    siloInst.setMatrixAt(idx, dummy.matrix);
    registerCollider({
      minX: sx - rad,
      maxX: sx + rad,
      minZ: sz - rad,
      maxZ: sz + rad,
      roofY: sh,
    });
  });
  scene.add(siloInst);

  // Key Leonida Landmark Lighthouse (x = 80, z = 3270, 52m tall!)
  const lighthouseGroup = new THREE.Group();
  const lhTower = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 6.4, 46, 16),
    shipDeckWhiteMat,
  );
  lhTower.position.y = 23;
  const lhRedBand = new THREE.Mesh(
    new THREE.CylinderGeometry(4.3, 5.1, 12, 16),
    shipHullMat,
  );
  lhRedBand.position.y = 26;
  const lhLantern = new THREE.Mesh(
    new THREE.CylinderGeometry(3.0, 3.0, 5.2, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe082 }),
  );
  lhLantern.position.y = 48.6;
  const lhCap = new THREE.Mesh(new THREE.ConeGeometry(4.0, 4.5, 12), shipHullMat);
  lhCap.position.y = 53.2;
  lighthouseGroup.add(lhTower, lhRedBand, lhLantern, lhCap);
  lighthouseGroup.position.set(80, 0, 3270);
  scene.add(lighthouseGroup);
  registerCollider({ minX: 73, maxX: 87, minZ: 3263, maxZ: 3277, roofY: 52, access: { use: 'Workshop' } });

  // ============================================================================
  // 6. VICE MARINA WALKABLE PIERS & 26 MOORED SUPERYACHTS / SPEEDBOATS
  // ============================================================================
  const pierPieces: Array<[number, number, number, number, number, number]> = [
    // Main waterfront marina promenade (x = 350..415, z = 560..1160)
    [382.5, 0.42, 860, 65, 0.86, 600],
  ];
  for (const pz of MARINA_FINGER_PIERS_Z) {
    // Long timber/concrete finger pier (x = 415..725)
    pierPieces.push([570, 0.42, pz, 310, 0.86, 15]);
    // Mooring pilings every 34m
    for (let mx = 435; mx <= 715; mx += 35) {
      pierPieces.push([mx, 0.9, pz - 7.8, 0.65, 2.4, 0.65]);
      pierPieces.push([mx, 0.9, pz + 7.8, 0.65, 2.4, 0.65]);
    }
  }
  const pierInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({ color: 0x8d6e53, roughness: 0.78, metalness: 0.08 }),
    pierPieces.length,
  );
  pierInst.receiveShadow = true;
  pierPieces.forEach(([x, y, z, w, h, d], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(pierInst);

  // Luxury Superyachts & Miami Cigarette Speedboats
  const yachts: THREE.Group[] = [];
  const yachtHullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.1,
    metalness: 0.25,
    clearcoat: 1.0,
  });
  const yachtGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x09131d,
    roughness: 0.04,
    metalness: 0.16,
    clearcoat: 1.0,
  });
  const yachtAccentMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    roughness: 0.28,
    metalness: 0.52,
  });

  const vesselSpots: Array<[number, number, number, number, string, number]> = [
    // Close-in accessible Speedboats & Cabin Cruisers right off Ocean Drive, Causeway & Showroom!
    [138, 134, 0.35, 0.54, 'Vice Offshore Cigarette Boat', 0xe11d48],
    [328, 22, 0.0, 0.52, 'Ocean Dr Rescue Jet-Boat', 0x0284c7],
    [356, -24, Math.PI / 2, 0.62, 'Causeway Sport Cruiser', 0xf8fafc],
    [356, 26, -Math.PI / 2, 0.58, 'Biscayne Interceptor Boat', 0x1d4ed8],
    [362, -120, 0.15, 0.60, 'South Beach Scarab Speedboat', 0xf8fafc],
    [362, 110, -0.2, 0.65, 'Atlantic Cabin Cruiser', 0xf8fafc],
    [-1080, -75, 0, 0.56, 'Bayshore Canal Patrol Boat', 0x0f172a],
    [-1080, 65, Math.PI, 0.58, 'Canal Smuggler Speedboat', 0xd97706],
  ];
  // Moored neatly in Vice Marina slips!
  for (const pz of MARINA_FINGER_PIERS_Z) {
    for (let sx = 455; sx <= 685; sx += 75) {
      vesselSpots.push([sx, pz + 21, Math.PI / 2, 1.0, 'Leonida 65ft Luxury Superyacht', 0xf8fafc]);
      vesselSpots.push([sx + 34, pz - 21, -Math.PI / 2, 0.62, 'Vice Marina Cigarette Boat', 0xf8fafc]);
    }
  }
  // Cruising Biscayne Bay & Star Island anchorages
  for (let b = 0; b < 10; b++) {
    vesselSpots.push([510 + (b % 3) * 95, -520 + b * 95, (b % 4) * 0.55, 1.15, 'Star Island Megayacht', 0xf8fafc]);
  }

  for (let i = 0; i < Math.min(36, vesselSpots.length); i++) {
    const [vx, vz, vRot, vScale, vesselName, accentHex] = vesselSpots[i];
    const yg = new THREE.Group();
    const isDryTrailer = vx < 340 && vx > -1000;

    // Shift child meshes so keel bottom sits cleanly at local `y = 0` for flush palm lifting!
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.1, 18.5), yachtHullMat);
    hull.position.y = 1.05;
    yg.add(hull);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(3.8, 7.2, 4), yachtHullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.position.set(0, 1.2, 12.6);
    yg.add(bow);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.95, 9.6), yachtGlassMat);
    cabin.position.set(0, 2.8, -0.5);
    yg.add(cabin);

    const stripeMat =
      accentHex === 0xf8fafc
        ? yachtAccentMat
        : new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.28, metalness: 0.48 });

    if (vScale >= 0.95) {
      const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.95, 5.8), yachtHullMat);
      upperDeck.position.set(0, 4.1, -1.4);
      yg.add(upperDeck);
    } else {
      const sportStripe = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.32, 15.0), stripeMat);
      sportStripe.position.set(0, 1.5, 0.5);
      yg.add(sportStripe);
    }

    yg.scale.setScalar(vScale);
    const baseY = isDryTrailer ? 0.12 : -0.22;
    yg.position.set(vx, baseY, vz);
    yg.rotation.y = vRot;
    if (!isDryTrailer) {
      const wakeMat = new THREE.MeshBasicMaterial({
        color: 0xe6f8fc,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      const wakePlane = new THREE.Mesh(new THREE.ConeGeometry(4.2, 18.0, 3), wakeMat);
      wakePlane.rotation.x = Math.PI / 2;
      wakePlane.scale.set(1, 1, 0.04);
      wakePlane.position.set(0, 0.14, -14.5);
      yg.add(wakePlane);
    }
    scene.add(yg);
    if (!isDryTrailer) {
      yachts.push(yg);
    }

    const halfW = 2.7 * vScale;
    const halfH = (vScale >= 0.95 ? 2.3 : 1.9) * vScale;
    const halfL = 11.2 * vScale;
    liftableAssets.push({
      id: 5000 + i,
      name: vesselName,
      category: 'boat',
      x: vx,
      y: baseY + halfH,
      z: vz,
      rotY: vRot,
      halfW,
      halfH,
      halfL,
      sillOffsetY: 0.06,
      colorHex: accentHex,
      claimed: false,
      materializeMesh: () => {
        const yIdx = yachts.indexOf(yg);
        if (yIdx >= 0) yachts.splice(yIdx, 1);
        const clonedPaint = new THREE.MeshPhysicalMaterial({
          color: 0xf8fafc,
          roughness: 0.12,
          metalness: 0.25,
          clearcoat: 1.0,
        });
        hull.material = clonedPaint;
        bow.material = clonedPaint;
        return { group: yg, paintMat: clonedPaint, wheels: [] };
      },
    });
  }

  // ============================================================================
  // 7. DIVERSE GTA 6 BUILDING ARCHETYPES, GATED ESTATES & FENCED NEIGHBORHOODS
  // ============================================================================
  const diverseWorld = buildDiverseBuildingsAndNeighborhoods(
    scene,
    physicsWorld,
    texLoader,
    registerCollider,
    destructibles,
    rand,
    coreEnterableShells,
    registerInterior,
  );
  suburbanDriveways.push(...diverseWorld.extraDriveways);

  // ============================================================================
  // 8. LEONIDA HILLS & WESTRIDGE — TERRACED HILLSIDE SUBURBS & LEONIDA SIGN
  // ============================================================================
  buildHillsideSuburbs(scene, texLoader, registerCollider);

  return {
    yachts,
    skywayTrains: diverseWorld.skywayTrains,
    cityDrones: diverseWorld.cityDrones,
    storefrontAnchorBlocks,
    suburbanDriveways,
  };
}
