import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { BuildingCollider } from '../viceCityWorld';
import { isReservedCorridorBlock } from './worldLayout';
import {
  createArtDecoStuccoMaterial,
  createGroundContactShadowMaterial,
  createSuburbanHouseMaterial,
  createUltraHDGlassTowerMaterial,
  createWeatheredConcreteMaterial,
  getSharedDetailMaps,
} from './worldMaterials';

const EXPLICIT_CUSTOM_BLOCKS = new Set<string>([
  // Cylindrical Marina / Brickell Condo Towers
  '40,-40',
  '-120,-120',
  '120,-120',
  '200,-280',
  '1080,-200',
  '1240,200',
  '2040,-200',
  // Downtown / Midtown Historic Brick Lofts, Parking Garages & Corner Gas Stations
  '-40,-40',
  '-40,40',
  '40,120',
  '120,40',
  '-40,-120',
  '200,200',
  // West Mainland Commercial Anchors
  '-1240,40',
  '-1400,40',
  '-1720,-440',
  '-1320,-120',
]);

const STAR_ISLAND_GATED_Z = new Set<number>([-600, -440, -280, -120, 120, 280, 520, 680]);

/**
 * Single source of truth telling `landmarksAndDistricts.ts` whether `(bx, bz)` is populated
 * by `buildDiverseBuildingsAndNeighborhoods` and whether it needs a green grass lawn pad.
 */
export function getCustomNeighborhoodBlockInfo(
  bx: number,
  bz: number,
): { occupied: boolean; needsLawnPad: boolean } {
  if (isReservedCorridorBlock(bx, bz)) {
    return { occupied: false, needsLawnPad: false };
  }
  if (EXPLICIT_CUSTOM_BLOCKS.has(`${bx},${bz}`)) {
    return { occupied: true, needsLawnPad: false };
  }
  // Coral Gables / North Midtown Gated Luxury Mansion Estates (2.5 blocks north of spawn)
  if (bx >= -200 && bx <= 120 && bz >= -600 && bz <= -280) {
    return { occupied: true, needsLawnPad: true };
  }
  // Star Island Waterfront Gated Mansion Estates
  if ((bx === 840 || bx === 1480) && STAR_ISLAND_GATED_Z.has(bz)) {
    return { occupied: true, needsLawnPad: true };
  }
  // Close-In Little Havana, Motels, Brick Walk-Ups, Strip Malls, Stockyard Warehouses & Fenced Suburban Homes
  if (bx >= -920 && bx <= -200 && bz >= -520 && bz <= 680 && !(bx === -200 && bz <= -280)) {
    const isUrbanTransition = bx >= -360 && Math.abs(bz) <= 120;
    const isStockyardIndustrial = bx <= -600 && bz < -120;
    const isCalleOchoCommercial = Math.abs(bz) <= 40;
    const isFencedResidential = !isUrbanTransition && !isStockyardIndustrial && !isCalleOchoCommercial;
    return { occupied: true, needsLawnPad: isFencedResidential };
  }
  return { occupied: false, needsLawnPad: false };
}

/**
 * Photorealistic World-Space Red/Brown Clay Brick Masonry & Recessed Window PBR Material
 * (for historic mid-rises, Little Havana walk-up apartments, warehouses & gate pillars).
 */
export function createRedBrickMasonryMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const detail = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.03,
    clearcoat: 0.0,
    envMapIntensity: 0.65,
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
         vec3 grainB = texture2D(uStoneDiff, vec2(hCoordB, vBrickWorld.y) / 3.5).rgb;

         if (isRoofB > 0.5) {
           // Tar & gravel flat urban roof with dark parapet edge grime
           diffuseColor.rgb = vec3(0.16, 0.16, 0.17) * (0.75 + 0.5 * grainB.r);
         } else {
           // Running-bond brick courses (0.24m x 0.085m real brick scale)
           float row = floor(vBrickWorld.y / 0.09);
           float brickX = (hCoordB + mod(row, 2.0) * 0.13) / 0.26;
           vec2 bCell = vec2(floor(brickX), row);
           vec2 bFrac = fract(vec2(brickX, vBrickWorld.y / 0.09));
           float mortar = step(bFrac.x, 0.08) + step(bFrac.y, 0.14);
           float bVar = 0.82 + 0.34 * hashBrick(bCell);
           vec3 brickCol = baseTint * bVar * (0.78 + 0.42 * grainB.r);
           vec3 mortarCol = vec3(0.62, 0.59, 0.54) * (0.8 + 0.35 * grainB.g);
           vec3 wallCol = mix(brickCol, mortarCol, clamp(mortar, 0.0, 1.0));

           // Limestone belt-course cornice every 3.6m floor + 1.1m stone water-table base
           float storyY = mod(vBrickWorld.y, 3.6);
           float stoneBand = step(3.38, storyY) + step(vBrickWorld.y, 0.95);
           wallCol = mix(wallCol, vec3(0.76, 0.72, 0.65) * (0.82 + 0.35 * grainB.r), clamp(stoneBand, 0.0, 1.0));

           // Recessed double-hung sash windows on upper stories & storefront glass on ground floor
           float winBay = fract(hCoordB / 3.1);
           float inWinX = step(0.22, winBay) * step(winBay, 0.78);
           float inWinY = vBrickWorld.y > 3.7 ? step(0.75, storyY) * step(storyY, 2.65) : step(0.35, vBrickWorld.y) * step(vBrickWorld.y, 2.75);
           float winMask = inWinX * inWinY;
           float sash = winMask * (step(abs(winBay - 0.5), 0.022) + step(abs(storyY - 1.72), 0.04));
           float litSeed = hashBrick(vec2(floor(hCoordB / 3.1), floor(vBrickWorld.y / 3.6)));
           vec3 winCol = litSeed > 0.68
             ? mix(vec3(0.88, 0.72, 0.46), vec3(0.35, 0.24, 0.14), fract(storyY))
             : vec3(0.06, 0.09, 0.13);
           // White limestone window lintel & sill
           float lintel = step(0.18, winBay) * step(winBay, 0.82) * (step(2.65, storyY) * step(storyY, 2.86) + step(0.58, storyY) * step(storyY, 0.75)) * step(3.7, vBrickWorld.y);
           wallCol = mix(wallCol, vec3(0.80, 0.77, 0.71), clamp(lintel, 0.0, 1.0));
           vec3 finalWin = mix(winCol, vec3(0.84, 0.83, 0.80), clamp(sash, 0.0, 1.0));
           diffuseColor.rgb = mix(wallCol, finalWin, winMask);

           // Ground-contact soot & rainwater AO
           diffuseColor.rgb *= mix(0.48, 1.0, smoothstep(0.0, 3.6, vBrickWorld.y));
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
           float wM = step(0.22, wBX) * step(wBX, 0.78) * (vBrickWorld.y > 3.7 ? step(0.75, sYB) * step(sYB, 2.65) : step(0.35, vBrickWorld.y) * step(vBrickWorld.y, 2.75));
           roughnessFactor = mix(0.88, 0.05, wM);
         }
        `,
      );
  };

  return mat;
}

/**
 * Alpha-tested Ornamental Black Wrought-Iron Picket Fence & Gate Grille Material!
 * Renders crisp vertical spear-tipped iron bars + top/bottom rails in 1 quad per gate/panel!
 */
export function createWroughtIronGateMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#141619';
  // Top & bottom horizontal iron rails + middle decorative lock rail
  ctx.fillRect(0, 14, w, 12);
  ctx.fillRect(0, 42, w, 8);
  ctx.fillRect(0, h - 22, w, 14);
  ctx.fillRect(0, Math.floor(h * 0.54), w, 8);

  // Vertical iron pickets + spear finials along top + decorative rings between top rails
  for (let x = 8; x < w; x += 16) {
    ctx.fillRect(x - 3, 16, 6, h - 24);
    ctx.beginPath();
    ctx.moveTo(x - 5, 16);
    ctx.lineTo(x, 2);
    ctx.lineTo(x + 5, 16);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#1d2026';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x + 8, 30, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Outer heavy gate stile frame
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
    roughness: 0.38,
    metalness: 0.84,
    side: THREE.DoubleSide,
  });
}

/**
 * Alpha-tested Galvanized Diamond-Mesh Chain-Link Security Fence & Gate Material
 * (for Stockyard warehouses, alleys, parking lots, and industrial yards).
 */
export function createChainLinkFenceMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  // Top & bottom galvanized steel pipe rails
  ctx.fillStyle = '#9aa3ad';
  ctx.fillRect(0, 4, s, 9);
  ctx.fillRect(0, s - 10, s, 9);

  // Criss-cross diamond chain-link wire mesh
  ctx.strokeStyle = 'rgba(175, 184, 194, 0.88)';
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
    color: 0xaab4bf,
    map: tex,
    alphaMap: tex,
    alphaTest: 0.35,
    roughness: 0.42,
    metalness: 0.78,
    side: THREE.DoubleSide,
  });
}

/**
 * Procedural Cedar / White-Painted Wooden Plank Privacy Fence Material.
 */
function createWoodPrivacyFenceMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8b8a2';
  ctx.fillRect(0, 0, s, s);

  for (let x = 0; x < s; x += 16) {
    const shade = 175 + ((x * 37) % 38);
    ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.91)}, ${Math.round(shade * 0.79)})`;
    ctx.fillRect(x + 1, 0, 14, s);
    ctx.fillStyle = '#383028';
    ctx.fillRect(x, 0, 1.5, s);
  }
  // Horizontal stringer rails & bottom soil weathering AO
  ctx.fillStyle = 'rgba(72, 58, 44, 0.45)';
  ctx.fillRect(0, 36, s, 9);
  ctx.fillRect(0, s - 48, s, 9);
  const aoGrad = ctx.createLinearGradient(0, s - 46, 0, s);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(20,18,14,0.58)');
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
    roughness: 0.88,
    metalness: 0.02,
  });
}

/**
 * Paneled Residential Sectional Garage Door & Commercial Roll-Up Bay Door Material.
 */
function createSectionalGarageDoorMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5e2dc';
  ctx.fillRect(0, 0, s, s);

  // 4 horizontal sectional panels + top row of dark tinted garage windows
  for (let row = 0; row < 4; row++) {
    const y = row * 62 + 6;
    ctx.strokeStyle = '#9b968e';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, y, s - 16, 52);
    for (let col = 0; col < 4; col++) {
      const px = 16 + col * 58;
      if (row === 0) {
        ctx.fillStyle = '#1a2430';
        ctx.fillRect(px, y + 10, 48, 30);
      } else {
        ctx.strokeStyle = '#b8b3aa';
        ctx.lineWidth = 3;
        ctx.strokeRect(px, y + 9, 48, 34);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.56,
    metalness: 0.18,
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
}

export interface DiverseWorldAdditions {
  extraDriveways: Array<{ x: number; z: number; rotY: number }>;
}

/**
 * Populates Greater Leonida (starting RIGHT within 1–3 blocks of spawn `(0, 0, 16)`) with
 * rich GTA 6 architectural diversity & authentic gated neighborhoods:
 * - Cylindrical Marina Condo Towers with 3D wraparound projecting balcony rings
 * - Red/Brown Brick Historic Lofts & Walk-Up Apartments with exterior wrought-iron balconies
 * - Multi-Story Open-Deck Concrete Parking Garages
 * - Corner Gas Stations with glowing canopies, fuel pump islands & price monolith signs
 * - 2-Story U-Shaped Roadside Florida Motels with exterior 2nd-floor walkways & courtyard pools
 * - Strip Malls, Bodegas & Auto-Repair Garages with roll-up bays & chain-link yard gates
 * - Gated Mansion Estates (coral-stone walls, lantern pillars, wrought-iron double driveway gates, guardhouses)
 * - Fenced Suburban Homes (L-wing garages, sectional garage doors, front porches, driveways, wood privacy fences, hedges, pools & mailboxes)
 */
export function buildDiverseBuildingsAndNeighborhoods(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
  rand: () => number,
): DiverseWorldAdditions {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const extraDriveways: Array<{ x: number; z: number; rotY: number }> = [];

  const brickBoxes: BoxItem[] = [];
  const concreteBoxes: BoxItem[] = [];
  const stuccoBoxes: BoxItem[] = [];
  const houseWings: BoxItem[] = [];
  const roofPyramids: BoxItem[] = [];
  const woodFenceBoxes: BoxItem[] = [];
  const hedgeBoxes: BoxItem[] = [];
  const poolBoxes: BoxItem[] = [];
  const hvacBoxes: BoxItem[] = [];
  const lanternGlowBoxes: BoxItem[] = [];
  const garageDoorPlanes: PlaneItem[] = [];
  const wroughtIronPlanes: PlaneItem[] = [];
  const chainLinkPlanes: PlaneItem[] = [];
  const aoFootprints: Array<[number, number, number, number]> = [];

  const cylTowers: Array<{ x: number; z: number; r: number; h: number; tint: THREE.Color; addPhys: boolean }> = [];
  const balconyRings: Array<{ x: number; y: number; z: number; r: number }> = [];
  const rectBalconies: BoxItem[] = [];

  const brickPalette = [
    new THREE.Color(0x8f4334), // Classic Miami / Little Havana Red Clay Brick
    new THREE.Color(0x784438), // Aged Brownstone Brick
    new THREE.Color(0x9e5842), // Terracotta Kiln Brick
    new THREE.Color(0x6b4c42), // Smoked Warehouse Brick
    new THREE.Color(0xa87c5f), // Tan Buff Pre-War Brick
  ];

  const estateWallPalette = [
    new THREE.Color(0xe6dfd3), // Bleached Coral Stone
    new THREE.Color(0xdccbb8), // Warm Coconut-Grove Travertine
    new THREE.Color(0xd5c7ba), // Mediterranean Sand Stucco
    new THREE.Color(0xe2ddd5), // Crisp Modern White Stucco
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

  const woodTints = [
    new THREE.Color(0xb89b78), // Warm Cedar
    new THREE.Color(0x9c8265), // Weathered Cypress
    new THREE.Color(0xe6e3dc), // Painted White Privacy Fence
  ];

  // Helper: Cylindrical Brickell / Marina Luxury Glass Condo Tower with 3D projecting balcony rings!
  const addCylindricalCondoTower = (x: number, z: number, radius: number, height: number, addPhys: boolean) => {
    const podW = radius * 2.35;
    concreteBoxes.push({ x, y: 4.6, z, w: podW, h: 9.2, d: podW, color: new THREE.Color(0xd8d2c6) });
    cylTowers.push({
      x,
      z,
      r: radius,
      h: height,
      tint: new THREE.Color(rand() > 0.5 ? 0xb4cbd2 : 0xc2d2de),
      addPhys,
    });
    for (let by = 12.5; by < height - 2.5; by += 3.8) {
      balconyRings.push({ x, y: by, z, r: radius + 1.15 });
    }
    // Rooftop mechanical penthouse & HVAC chillers
    hvacBoxes.push({ x: x - 2.4, y: height + 1.6, z: z + 1.5, w: 4.6, h: 3.2, d: 4.6 });
    hvacBoxes.push({ x: x + 2.8, y: height + 1.1, z: z - 2.0, w: 3.2, h: 2.2, d: 2.8 });
    aoFootprints.push([x, z, podW + 4.5, podW + 4.5]);
    registerCollider({ minX: x - podW * 0.5, maxX: x + podW * 0.5, minZ: z - podW * 0.5, maxZ: z + podW * 0.5, roofY: height });
    if (addPhys) {
      physicsWorld.addBody(
        new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(new CANNON.Vec3(podW * 0.5, height * 0.5, podW * 0.5)),
          position: new CANNON.Vec3(x, height * 0.5, z),
        }),
      );
    }
  };

  // Helper: Red/Brown Brick Historic Loft / Apartment Walk-Up with exterior wrought-iron balconies & rooftop water tank!
  const addBrickApartmentOrLoft = (x: number, z: number, w: number, h: number, d: number, addPhys: boolean) => {
    const col = brickPalette[Math.floor(rand() * brickPalette.length)];
    brickBoxes.push({ x, y: h * 0.5, z, w, h, d, color: col });
    // Projecting stone cornice at roofline
    concreteBoxes.push({ x, y: h + 0.35, z, w: w + 0.9, h: 0.7, d: d + 0.9, color: new THREE.Color(0xd2cbc0) });
    // Exterior wrought-iron balconies on front & back facades
    for (let fy = 4.2; fy < h - 2.2; fy += 3.6) {
      for (const sideZ of [-1, 1]) {
        for (const offX of [-w * 0.24, w * 0.24]) {
          const bz = z + sideZ * (d * 0.5 + 0.75);
          rectBalconies.push({ x: x + offX, y: fy, z: bz, w: 4.4, h: 0.22, d: 1.5 });
          wroughtIronPlanes.push({ x: x + offX, y: fy + 0.62, z: bz + sideZ * 0.72, w: 4.4, h: 1.05, rotY: 0 });
        }
      }
    }
    // Rooftop HVAC & classic wooden/steel water tank bulkhead
    hvacBoxes.push({ x: x + w * 0.22, y: h + 1.4, z: z - d * 0.18, w: 4.2, h: 2.8, d: 3.6 });
    hvacBoxes.push({ x: x - w * 0.24, y: h + 2.1, z: z + d * 0.2, w: 3.0, h: 3.6, d: 3.0 });
    // Rear/side wrought-iron courtyard fence & gate
    wroughtIronPlanes.push({ x: x - w * 0.5 - 2.6, y: 1.05, z, w: d * 0.75, h: 2.1, rotY: Math.PI / 2 });
    aoFootprints.push([x, z, w + 4.0, d + 4.0]);
    registerCollider({ minX: x - w * 0.5, maxX: x + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: h + 0.7 });
    if (addPhys) {
      physicsWorld.addBody(
        new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)),
          position: new CANNON.Vec3(x, h * 0.5, z),
        }),
      );
    }
  };

  // Helper: Multi-Story Open-Deck Concrete Parking Garage (stacked open horizontal decks + stair core!)
  const addParkingGarage = (x: number, z: number, levels: number, addPhys: boolean) => {
    const w = 40;
    const d = 36;
    const levelH = 3.5;
    const totalH = levels * levelH;
    const concCol = new THREE.Color(0xcbc6bc);
    for (let lv = 1; lv <= levels; lv++) {
      const y = lv * levelH;
      // Floor slab
      concreteBoxes.push({ x, y: y - 0.22, z, w, h: 0.44, d, color: concCol });
      // Perimeter concrete spandrel crash-barriers (open gap above for air/light!)
      concreteBoxes.push({ x, y: y + 0.58, z: z + d * 0.5 - 0.25, w, h: 1.16, d: 0.5, color: concCol });
      concreteBoxes.push({ x, y: y + 0.58, z: z - d * 0.5 + 0.25, w, h: 1.16, d: 0.5, color: concCol });
      concreteBoxes.push({ x: x + w * 0.5 - 0.25, y: y + 0.58, z, w: 0.5, h: 1.16, d, color: concCol });
      concreteBoxes.push({ x: x - w * 0.5 + 0.25, y: y + 0.58, z, w: 0.5, h: 1.16, d, color: concCol });
    }
    // Corner structural columns
    for (const cx of [-w * 0.46, 0, w * 0.46]) {
      for (const cz of [-d * 0.45, d * 0.45]) {
        concreteBoxes.push({ x: x + cx, y: totalH * 0.5, z: z + cz, w: 1.1, h: totalH, d: 1.1, color: concCol });
      }
    }
    // Brick/Concrete Elevator & Stairwell Tower at corner
    brickBoxes.push({
      x: x + w * 0.42,
      y: (totalH + 3.2) * 0.5,
      z: z + d * 0.4,
      w: 6.4,
      h: totalH + 3.2,
      d: 6.4,
      color: new THREE.Color(0x884739),
    });
    // Entry security gate arm at ground entrance
    lanternGlowBoxes.push({ x: x - 6, y: 1.15, z: z + d * 0.5 + 1.2, w: 4.2, h: 0.14, d: 0.14, color: new THREE.Color(0xef4444) });
    aoFootprints.push([x, z, w + 4.0, d + 4.0]);
    registerCollider({ minX: x - w * 0.5, maxX: x + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, roofY: totalH });
    if (addPhys) {
      physicsWorld.addBody(
        new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(new CANNON.Vec3(w * 0.5, totalH * 0.5, d * 0.5)),
          position: new CANNON.Vec3(x, totalH * 0.5, z),
        }),
      );
    }
  };

  // Helper: GTA 6 Corner Gas Station & Convenience Store Mart (canopy + 4 pump islands + mart + price sign)
  const addCornerGasStation = (x: number, z: number) => {
    // 1-story convenience mart at back of lot
    stuccoBoxes.push({ x, y: 2.3, z: z - 12, w: 22, h: 4.6, d: 11, color: new THREE.Color(0xe6e1d6) });
    hvacBoxes.push({ x: x + 5, y: 5.1, z: z - 12, w: 2.8, h: 1.1, d: 2.4 });
    // High-clearance fuel canopy (y = 5.4m) with glowing fascia band & 4 steel columns
    concreteBoxes.push({ x, y: 5.4, z: z + 5, w: 24, h: 0.75, d: 14, color: new THREE.Color(0xf4f4f0) });
    lanternGlowBoxes.push({ x, y: 5.45, z: z + 12.05, w: 24.2, h: 0.42, d: 0.18, color: new THREE.Color(0xe11d48) });
    lanternGlowBoxes.push({ x, y: 5.0, z: z + 5, w: 21, h: 0.08, d: 11, color: new THREE.Color(0xfffbeb) });
    for (const px of [-8.5, 8.5]) {
      for (const pz of [z + 0.5, z + 9.5]) {
        concreteBoxes.push({ x: x + px, y: 2.7, z: pz, w: 0.65, h: 5.4, d: 0.65, color: new THREE.Color(0xd4d4d8) });
      }
    }
    // 4 Fuel Pump Islands
    for (const px of [-5.2, 5.2]) {
      for (const pz of [z + 2.5, z + 7.5]) {
        concreteBoxes.push({ x: x + px, y: 0.12, z: pz, w: 3.4, h: 0.24, d: 1.2, color: new THREE.Color(0xa8a29e) });
        hvacBoxes.push({ x: x + px, y: 1.15, z: pz, w: 1.05, h: 1.9, d: 0.68 });
      }
    }
    // Tall corner price monolith pylon sign + rear privacy fence
    concreteBoxes.push({ x: x + 16, y: 4.2, z: z + 15, w: 2.4, h: 8.4, d: 0.55, color: new THREE.Color(0x1e293b) });
    lanternGlowBoxes.push({ x: x + 16, y: 6.2, z: z + 15.32, w: 2.1, h: 2.8, d: 0.1, color: new THREE.Color(0xef4444) });
    woodFenceBoxes.push({ x, y: 0.95, z: z - 20, w: 36, h: 1.9, d: 0.18, color: woodTints[0] });
    aoFootprints.push([x, z - 12, 25, 14]);
    registerCollider({ minX: x - 11, maxX: x + 11, minZ: z - 17.5, maxZ: z - 6.5, roofY: 4.6 });
    registerCollider({ minX: x - 12, maxX: x + 12, minZ: z - 2, maxZ: z + 12, roofY: 5.8 });
  };

  // Helper: 2-Story U-Shaped GTA 6 Florida Roadside Motel with Exterior 2nd-Floor Walkway, Iron Railings & Pool!
  const addRoadsideMotel = (x: number, z: number) => {
    const col = houseWallPalette[Math.floor(rand() * houseWallPalette.length)];
    // Back main wing + left & right side wings (2 stories = 6.8m)
    stuccoBoxes.push({ x, y: 3.4, z: z - 12, w: 40, h: 6.8, d: 9.5, color: col });
    stuccoBoxes.push({ x: x - 15.2, y: 3.4, z: z + 3, w: 9.5, h: 6.8, d: 22, color: col });
    stuccoBoxes.push({ x: x + 15.2, y: 3.4, z: z + 3, w: 9.5, h: 6.8, d: 22, color: col });
    // Exterior 2nd-floor concrete walkway balcony + wrought-iron safety railings
    concreteBoxes.push({ x, y: 3.45, z: z - 6.3, w: 22, h: 0.28, d: 1.9, color: new THREE.Color(0xd6d3cd) });
    wroughtIronPlanes.push({ x, y: 4.1, z: z - 5.4, w: 21.5, h: 1.05, rotY: 0 });
    // Courtyard turquoise swimming pool enclosed by wrought-iron safety fence & gate!
    poolBoxes.push({ x, y: 0.14, z: z + 4, w: 11.5, h: 0.22, d: 15 });
    wroughtIronPlanes.push({ x, y: 0.65, z: z + 12.6, w: 13.5, h: 1.3, rotY: 0 });
    wroughtIronPlanes.push({ x: x - 6.8, y: 0.65, z: z + 4, w: 17, h: 1.3, rotY: Math.PI / 2 });
    wroughtIronPlanes.push({ x: x + 6.8, y: 0.65, z: z + 4, w: 17, h: 1.3, rotY: Math.PI / 2 });
    aoFootprints.push([x, z - 12, 43, 12.5]);
    registerCollider({ minX: x - 20, maxX: x + 20, minZ: z - 17, maxZ: z - 7, roofY: 6.8 });
    registerCollider({ minX: x - 20, maxX: x - 10.4, minZ: z - 8, maxZ: z + 14, roofY: 6.8 });
    registerCollider({ minX: x + 10.4, maxX: x + 20, minZ: z - 8, maxZ: z + 14, roofY: 6.8 });
  };

  // Helper: Strip Mall / Auto-Body Garage / Warehouse with Roll-Up Bay Doors & Chain-Link Yard Fence + Gate!
  const addStripMallOrAutoShop = (x: number, z: number, industrial: boolean) => {
    const w = 36;
    const d = 16;
    const h = industrial ? 7.8 : 5.2;
    if (industrial) {
      brickBoxes.push({ x, y: h * 0.5, z: z - 6, w, h, d, color: brickPalette[3] });
    } else {
      stuccoBoxes.push({ x, y: h * 0.5, z: z - 6, w, h, d, color: new THREE.Color(0xded8cc) });
      // Parapet sign fascia
      concreteBoxes.push({ x, y: h + 0.45, z: z + 2.1, w: w + 0.6, h: 0.9, d: 0.8, color: new THREE.Color(0x475569) });
    }
    // 3 Sectional / Roll-up mechanic & loading bay doors
    for (const bxOff of [-10, 0, 10]) {
      garageDoorPlanes.push({ x: x + bxOff, y: 1.65, z: z + 2.08, w: 4.4, h: 3.2, rotY: 0 });
    }
    hvacBoxes.push({ x: x - 9, y: h + 0.8, z: z - 6, w: 3.0, h: 1.5, d: 2.6 });
    hvacBoxes.push({ x: x + 8, y: h + 0.8, z: z - 6, w: 2.6, h: 1.4, d: 2.4 });
    // Chain-link fenced yard in front/rear with open sliding truck gate!
    chainLinkPlanes.push({ x: x - 11, y: 1.25, z: z + 17, w: 14, h: 2.5, rotY: 0 });
    chainLinkPlanes.push({ x: x + 11, y: 1.25, z: z + 17, w: 14, h: 2.5, rotY: 0 });
    // Sliding gate partially rolled open (offset by +3.5m!)
    chainLinkPlanes.push({ x: x + 3.6, y: 1.25, z: z + 16.7, w: 7.8, h: 2.5, rotY: 0 });
    chainLinkPlanes.push({ x: x - 18, y: 1.25, z: z + 5, w: 24, h: 2.5, rotY: Math.PI / 2 });
    chainLinkPlanes.push({ x: x + 18, y: 1.25, z: z + 5, w: 24, h: 2.5, rotY: Math.PI / 2 });
    aoFootprints.push([x, z - 6, w + 3.5, d + 3.5]);
    registerCollider({ minX: x - w * 0.5, maxX: x + w * 0.5, minZ: z - 6 - d * 0.5, maxZ: z - 6 + d * 0.5, roofY: h });
  };

  // Helper: Gated Luxury Estate / Mansion (Perimeter Stucco Walls + Stone Lantern Pillars + Double Wrought-Iron Gates + Multi-Wing Villa + Garage + Driveway + Pool!)
  const addGatedLuxuryEstate = (x: number, z: number, facingSignZ = 1) => {
    const lotW = 46;
    const lotD = 46;
    const wallCol = estateWallPalette[Math.floor(rand() * estateWallPalette.length)];
    const roofCol = houseRoofPalette[Math.floor(rand() * 2)];
    const wallH = 2.05;
    const gateZ = z + facingSignZ * (lotD * 0.5);
    const backZ = z - facingSignZ * (lotD * 0.5);

    // Back & left/right masonry perimeter property walls
    concreteBoxes.push({ x, y: wallH * 0.5, z: backZ, w: lotW, h: wallH, d: 0.42, color: wallCol });
    concreteBoxes.push({ x: x - lotW * 0.5, y: wallH * 0.5, z, w: 0.42, h: wallH, d: lotD, color: wallCol });
    concreteBoxes.push({ x: x + lotW * 0.5, y: wallH * 0.5, z, w: 0.42, h: wallH, d: lotD, color: wallCol });

    // Front wall flanking a 7.6m gated driveway opening + wrought-iron view grilles set into upper wall!
    const flankW = (lotW - 7.6) * 0.5;
    for (const s of [-1, 1]) {
      const fx = x + s * (3.8 + flankW * 0.5);
      concreteBoxes.push({ x: fx, y: 0.55, z: gateZ, w: flankW, h: 1.1, d: 0.42, color: wallCol });
      wroughtIronPlanes.push({ x: fx, y: 1.58, z: gateZ, w: flankW - 0.8, h: 1.05, rotY: 0 });
      // Heavy Stone Gate Pillar (2.65m tall) + glowing warm coach lantern on top!
      const pilX = x + s * 3.85;
      brickBoxes.push({ x: pilX, y: 1.32, z: gateZ, w: 0.92, h: 2.64, d: 0.92, color: brickPalette[0] });
      concreteBoxes.push({ x: pilX, y: 2.72, z: gateZ, w: 1.12, h: 0.18, d: 1.12, color: wallCol });
      lanternGlowBoxes.push({ x: pilX, y: 2.98, z: gateZ, w: 0.34, h: 0.42, d: 0.34, color: new THREE.Color(0xffd28a) });
    }

    // Twin Ornamental Wrought-Iron Driveway Security Gates (some closed, some swung open 35°-55° into the driveway!)
    const swingOpen = rand() > 0.45 ? (0.55 + rand() * 0.38) * -facingSignZ : 0;
    const leafW = 3.55;
    for (const s of [-1, 1]) {
      const hingeX = x + s * 3.65;
      const angle = s * swingOpen;
      const cx = hingeX - s * Math.cos(angle) * (leafW * 0.5);
      const cz = gateZ - Math.sin(Math.abs(angle)) * (leafW * 0.5) * facingSignZ;
      wroughtIronPlanes.push({ x: cx, y: 1.18, z: cz, w: leafW, h: 2.28, rotY: angle });
    }

    // Paved Travertine Driveway connecting road curb -> through gate -> into 2-car garage!
    concreteBoxes.push({
      x,
      y: 0.088,
      z: z + facingSignZ * 14.5,
      w: 6.4,
      h: 0.06,
      d: 24,
      color: new THREE.Color(0xb8b2a6),
    });
    extraDriveways.push({ x, z: z + facingSignZ * 12, rotY: facingSignZ > 0 ? 0 : Math.PI });

    // Multi-Wing Mansion: 2-story central villa + 1-story garage wing + columned front portico!
    const mainZ = z - facingSignZ * 3.5;
    houseWings.push({ x: x - 3.0, y: 3.9, z: mainZ, w: 20, h: 7.8, d: 15, color: wallCol });
    roofPyramids.push({ x: x - 3.0, y: 7.8 + 1.35, z: mainZ, w: 21.6, h: 2.7, d: 16.6, color: roofCol });

    // Attached 2-Car Side Garage Wing + Sectional Garage Door
    const garX = x + 11.5;
    const garZ = z + facingSignZ * 1.5;
    houseWings.push({ x: garX, y: 2.2, z: garZ, w: 9.5, h: 4.4, d: 11, color: wallCol });
    roofPyramids.push({ x: garX, y: 4.4 + 0.95, z: garZ, w: 10.6, h: 1.9, d: 12.2, color: roofCol });
    garageDoorPlanes.push({
      x: garX,
      y: 1.45,
      z: garZ + facingSignZ * 5.56,
      w: 5.6,
      h: 2.65,
      rotY: facingSignZ > 0 ? 0 : Math.PI,
    });

    // Covered Front Portico Roof + Twin Classical Columns
    const porchZ = mainZ + facingSignZ * 8.9;
    concreteBoxes.push({ x: x - 3.0, y: 3.65, z: porchZ, w: 7.4, h: 0.35, d: 3.2, color: wallCol });
    for (const colSide of [-2.8, 2.8]) {
      concreteBoxes.push({ x: x - 3.0 + colSide, y: 1.8, z: porchZ + facingSignZ * 1.2, w: 0.44, h: 3.6, d: 0.44, color: new THREE.Color(0xf2efe9) });
    }

    // Backyard Turquoise Swimming Pool + Manicured Privacy Hedges
    poolBoxes.push({ x: x - 2, y: 0.14, z: z - facingSignZ * 16.5, w: 12, h: 0.18, d: 6.8 });
    hedgeBoxes.push({ x: x - lotW * 0.5 + 1.1, y: 0.85, z, w: 1.4, h: 1.7, d: lotD - 4 });
    hedgeBoxes.push({ x: x + lotW * 0.5 - 1.1, y: 0.85, z, w: 1.4, h: 1.7, d: lotD - 4 });

    aoFootprints.push([x - 3.0, mainZ, 23, 18]);
    registerCollider({ minX: x - 13, maxX: x + 16.3, minZ: Math.min(mainZ - 7.5, garZ - 5.5), maxZ: Math.max(mainZ + 7.5, garZ + 5.5), roofY: 9.2 });
  };

  // Helper: Real Fenced Single-Family Suburban Lot (L-Wing House + Garage + Porch + Driveway + Wood Privacy Fence + Side Gate + Hedges + Mailbox!)
  const addFencedSuburbanHome = (x: number, z: number, facingSignZ: number) => {
    const wallCol = houseWallPalette[Math.floor(rand() * houseWallPalette.length)];
    const roofCol = houseRoofPalette[Math.floor(rand() * houseRoofPalette.length)];
    const fenceCol = woodTints[Math.floor(rand() * woodTints.length)];
    const h = rand() > 0.38 ? 4.2 : 6.4;

    // Main residential body
    houseWings.push({ x: x - 2.6, y: h * 0.5, z, w: 13.5, h, d: 10.5, color: wallCol });
    roofPyramids.push({ x: x - 2.6, y: h + 1.05, z, w: 14.8, h: 2.1, d: 11.8, color: roofCol });

    // Protruding L-Wing Single/Double Garage + Garage Door + Concrete Driveway to Street!
    const gx = x + 6.2;
    const gz = z + facingSignZ * 2.2;
    houseWings.push({ x: gx, y: 1.95, z: gz, w: 6.8, h: 3.9, d: 8.6, color: wallCol });
    roofPyramids.push({ x: gx, y: 3.9 + 0.8, z: gz, w: 7.8, h: 1.6, d: 9.6, color: roofCol });
    garageDoorPlanes.push({
      x: gx,
      y: 1.32,
      z: gz + facingSignZ * 4.35,
      w: 4.5,
      h: 2.4,
      rotY: facingSignZ > 0 ? 0 : Math.PI,
    });
    concreteBoxes.push({
      x: gx,
      y: 0.088,
      z: gz + facingSignZ * 8.4,
      w: 4.8,
      h: 0.06,
      d: 8.2,
      color: new THREE.Color(0xa8a49c),
    });

    // Covered Front Porch + Mailbox at curb
    concreteBoxes.push({ x: x - 2.6, y: 2.85, z: z + facingSignZ * 6.2, w: 5.4, h: 0.24, d: 2.2, color: wallCol });
    hvacBoxes.push({ x: gx - 3.0, y: 0.62, z: gz + facingSignZ * 11.8, w: 0.36, h: 1.15, d: 0.52 });

    // Wooden Backyard Privacy Fence (1.85m tall) + Side-Yard Wood Gate + Front Low Wrought-Iron / Hedge Border!
    const backZ = z - facingSignZ * 10.2;
    woodFenceBoxes.push({ x: x + 0.8, y: 0.92, z: backZ, w: 22.4, h: 1.84, d: 0.14, color: fenceCol });
    woodFenceBoxes.push({ x: x - 10.4, y: 0.92, z: z - facingSignZ * 2.6, w: 0.14, h: 1.84, d: 15.2, color: fenceCol });
    woodFenceBoxes.push({ x: x + 12.0, y: 0.92, z: z - facingSignZ * 2.6, w: 0.14, h: 1.84, d: 15.2, color: fenceCol });
    // Side-yard wood fence return + hinged side gate next to house
    woodFenceBoxes.push({ x: x - 9.9, y: 0.92, z: z + facingSignZ * 4.8, w: 1.2, h: 1.84, d: 0.14, color: fenceCol });
    // Front yard low wrought-iron fence & green shrub hedge framing the lawn!
    wroughtIronPlanes.push({ x: x - 4.2, y: 0.52, z: z + facingSignZ * 11.6, w: 11.5, h: 1.0, rotY: 0 });
    hedgeBoxes.push({ x: x - 2.6, y: 0.55, z: z + facingSignZ * 5.0, w: 6.5, h: 1.0, d: 0.9 });

    if (rand() > 0.58) {
      poolBoxes.push({ x: x - 2.0, y: 0.14, z: z - facingSignZ * 7.2, w: 6.8, h: 0.16, d: 3.8 });
    }

    aoFootprints.push([x + 1.0, z, 21, 13]);
    registerCollider({
      minX: x - 9.4,
      maxX: x + 9.6,
      minZ: Math.min(z - 5.3, gz - 4.4),
      maxZ: Math.max(z + 5.3, gz + 4.4),
      roofY: h + 1.4,
    });
  };

  // Helper: Gated-Community Entrance Guardhouse + Raised Security Barrier Arms (on avenue medians entering gated districts!)
  const addNeighborhoodGuardhouse = (x: number, z: number, alongEastWest = false) => {
    const bw = alongEastWest ? 4.6 : 2.5;
    const bd = alongEastWest ? 2.5 : 4.6;
    stuccoBoxes.push({ x, y: 1.65, z, w: bw, h: 3.3, d: bd, color: estateWallPalette[0] });
    roofPyramids.push({ x, y: 3.3 + 0.65, z, w: bw + 0.8, h: 1.3, d: bd + 0.8, color: houseRoofPalette[0] });
    lanternGlowBoxes.push({ x, y: 2.1, z, w: bw * 0.78, h: 0.9, d: bd * 0.78, color: new THREE.Color(0xffe4b5) });

    // Raised (42°) incoming/outgoing security boom-barrier arms so live Ferraris pass cleanly underneath!
    if (!alongEastWest) {
      lanternGlowBoxes.push({ x: x - 3.1, y: 2.85, z: z + 1.2, w: 4.8, h: 0.14, d: 0.14, rotZ: -0.74, color: new THREE.Color(0xef4444) });
      lanternGlowBoxes.push({ x: x + 3.1, y: 2.85, z: z - 1.2, w: 4.8, h: 0.14, d: 0.14, rotZ: 0.74, color: new THREE.Color(0xef4444) });
    } else {
      lanternGlowBoxes.push({ x: x + 1.2, y: 2.85, z: z - 3.1, w: 4.8, h: 0.14, d: 0.14, rotY: Math.PI / 2, rotZ: -0.74, color: new THREE.Color(0xef4444) });
      lanternGlowBoxes.push({ x: x - 1.2, y: 2.85, z: z + 3.1, w: 4.8, h: 0.14, d: 0.14, rotY: Math.PI / 2, rotZ: 0.74, color: new THREE.Color(0xef4444) });
    }
  };

  // ============================================================================
  // PLACE DIVERSE BUILDINGS & REAL GATED NEIGHBORHOODS RIGHT AROUND SPAWN & ACROSS LEONIDA!
  // ============================================================================

  // 1. Immediate Mixed Downtown / Brickell Variety (within 40m–200m of spawn `(0, 0, 16)`!)
  addCylindricalCondoTower(40, -40, 14.5, 168, true);
  addCylindricalCondoTower(-120, -120, 15.5, 192, true);
  addCylindricalCondoTower(120, -120, 13.8, 146, true);
  addCylindricalCondoTower(200, -280, 14.2, 134, false);
  addCylindricalCondoTower(1080, -200, 14.5, 142, false);
  addCylindricalCondoTower(1240, 200, 15.0, 158, false);
  addCylindricalCondoTower(2040, -200, 14.0, 128, false);

  // Historic Brick Mid-Rises & Parking Garages right in Downtown/Midtown!
  addBrickApartmentOrLoft(-40, -40, 36, 32, 34, true);
  addParkingGarage(-40, 40, 5, true);
  addBrickApartmentOrLoft(40, 120, 38, 26, 36, true);
  addParkingGarage(120, 40, 6, true);
  addCornerGasStation(-40, -120);
  addCornerGasStation(200, 200);

  // 2. Coral Gables / North Midtown Gated Luxury Mansion Estates — JUST 2.5 BLOCKS NORTH OF SPAWN (`bz = -280..-600`)!
  addNeighborhoodGuardhouse(0, -222, false);
  addNeighborhoodGuardhouse(-160, -222, false);
  for (let bx = -200; bx <= 120; bx += 80) {
    for (let bz = -600; bz <= -280; bz += 80) {
      addGatedLuxuryEstate(bx, bz, 1);
    }
  }

  // Also place Gated Luxury Mansion Estates on Star Island waterfront (`sx = 840..1480`)!
  addNeighborhoodGuardhouse(806, 0, true);
  for (let sx = 840; sx <= 1480; sx += 80) {
    for (const sz of [-600, -440, -280, -120, 120, 280, 520, 680]) {
      if (sx === 840 || sx === 1480) {
        addGatedLuxuryEstate(sx, sz, sz > 0 ? -1 : 1);
      }
    }
  }

  // 3. Close-In Little Havana, Roadside Motels, Brick Walk-Ups, Strip Malls & Fenced Neighborhoods (`bx = -920..-200`)!
  for (let bx = -920; bx <= -200; bx += 80) {
    for (let bz = -520; bz <= 680; bz += 80) {
      if (bx === -200 && bz <= -280) continue; // Already populated by Coral Gables Gated Estates above!
      if (isReservedCorridorBlock(bx, bz)) continue;

      const roll = ((Math.abs(bx * 7 + bz * 13)) % 100) / 100;
      if (bx >= -360 && Math.abs(bz) <= 120) {
        // Urban transition: Brick walk-ups with iron balconies, motels, strip malls & corner gas stations!
        if (bx === -200 && bz === -40) {
          addRoadsideMotel(bx, bz);
        } else if (bx === -280 && bz === 40) {
          addCornerGasStation(bx, bz);
        } else if (roll < 0.45) {
          addBrickApartmentOrLoft(bx, bz, 36, 15 + (roll * 18), 32, Math.abs(bx) <= 280);
        } else if (roll < 0.75) {
          addStripMallOrAutoShop(bx, bz, false);
        } else {
          addRoadsideMotel(bx, bz);
        }
      } else if (bx <= -600 && bz < -120) {
        // Stockyard Industrial Warehouses with Chain-Link Security Fences & Sliding Truck Gates!
        addStripMallOrAutoShop(bx, bz, true);
      } else if (Math.abs(bz) <= 40) {
        // Calle Ocho Commercial Corridor (Motels, Gas Stations, Strip Malls, Brick Bodega Walk-Ups)
        if (bx === -520) addCornerGasStation(bx, bz);
        else if (bx === -680) addRoadsideMotel(bx, bz);
        else if (roll < 0.5) addStripMallOrAutoShop(bx, bz, false);
        else addBrickApartmentOrLoft(bx, bz, 36, 12.5, 32, false);
      } else {
        // Real Fenced Single-Family Residential Neighborhoods (2 fenced homes per 80m block, back-to-back!)
        addFencedSuburbanHome(bx, bz - 14.5, -1);
        addFencedSuburbanHome(bx, bz + 14.5, 1);
      }
    }
  }

  // 4. Upgrade West Mainland Port Gellhorn (`bx = -2200..-1160`) with Motels, Gas Stations & Wood Privacy Fences!
  addCornerGasStation(-1240, 40);
  addRoadsideMotel(-1400, 40);
  addRoadsideMotel(-1720, -440);
  addParkingGarage(-1320, -120, 4, false);
  for (let bx = -2120; bx <= -1160; bx += 160) {
    for (let bz = -1080; bz <= 760; bz += 160) {
      if (Math.abs(bz) <= 60 || Math.abs(bz - -440) <= 50) continue;
      // Add wooden privacy fences & front wrought-iron gates around existing West Mainland residential blocks!
      woodFenceBoxes.push({ x: bx, y: 0.92, z: bz, w: 44, h: 1.84, d: 0.16, color: woodTints[0] });
      wroughtIronPlanes.push({ x: bx - 12, y: 0.55, z: bz + 24.5, w: 16, h: 1.05, rotY: 0 });
      wroughtIronPlanes.push({ x: bx - 12, y: 0.55, z: bz - 24.5, w: 16, h: 1.05, rotY: 0 });
    }
  }

  // ============================================================================
  // BATCH ALL NEW ARCHITECTURAL TYPES, GATES & FENCES INTO LOW-DRAW-CALL INSTANCED MESHES!
  // ============================================================================
  const addBoxBatch = (items: BoxItem[], mat: THREE.Material, castShadow = true) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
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
  };

  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const addPlaneBatch = (items: PlaneItem[], mat: THREE.Material, castShadow = false) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(unitPlane, mat, items.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    items.forEach((it, idx) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.w, it.h, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(inst);
  };

  addBoxBatch(brickBoxes, createRedBrickMasonryMaterial(texLoader), true);
  addBoxBatch(concreteBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
  addBoxBatch(stuccoBoxes, createArtDecoStuccoMaterial(texLoader), true);
  addBoxBatch(houseWings, createSuburbanHouseMaterial(texLoader), true);

  // Pitched Hip Roofs for Villas, Guardhouses & Suburban Homes
  if (roofPyramids.length > 0) {
    const pyrGeo = new THREE.ConeGeometry(0.75, 1, 4);
    pyrGeo.rotateY(Math.PI / 4);
    const roofMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
    roofMat.roughness = 0.82;
    const rInst = new THREE.InstancedMesh(pyrGeo, roofMat, roofPyramids.length);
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

  // Cylindrical Glass Condo Towers + Wraparound 3D Balcony Slab Rings
  if (cylTowers.length > 0) {
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28);
    const cylInst = new THREE.InstancedMesh(cylGeo, createUltraHDGlassTowerMaterial(texLoader), cylTowers.length);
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
    const ringGeo = new THREE.CylinderGeometry(1, 1, 0.24, 28);
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6e4de,
      roughness: 0.32,
      metalness: 0.18,
      clearcoat: 0.5,
    });
    const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, balconyRings.length);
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

  addBoxBatch(
    rectBalconies,
    new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.55, metalness: 0.65 }),
    true,
  );
  addBoxBatch(woodFenceBoxes, createWoodPrivacyFenceMaterial(), true);
  addBoxBatch(
    hedgeBoxes,
    new THREE.MeshStandardMaterial({ color: 0x2d4c2b, roughness: 0.92, metalness: 0.0 }),
    true,
  );
  addBoxBatch(
    poolBoxes,
    new THREE.MeshPhysicalMaterial({ color: 0x12788a, roughness: 0.04, metalness: 0.08, clearcoat: 1.0 }),
    false,
  );
  addBoxBatch(
    hvacBoxes,
    new THREE.MeshStandardMaterial({ color: 0x646b73, roughness: 0.58, metalness: 0.52 }),
    true,
  );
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
  addPlaneBatch(wroughtIronPlanes, createWroughtIronGateMaterial(), true);
  addPlaneBatch(chainLinkPlanes, createChainLinkFenceMaterial(), false);

  if (aoFootprints.length > 0) {
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    aoGeo.rotateX(-Math.PI / 2);
    const aoInst = new THREE.InstancedMesh(aoGeo, createGroundContactShadowMaterial('building'), aoFootprints.length);
    aoFootprints.forEach(([ax, az, aw, ad], idx) => {
      dummy.position.set(ax, 0.096, az);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(aw, 1, ad);
      dummy.updateMatrix();
      aoInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(aoInst);
  }

  return { extraDriveways };
}
