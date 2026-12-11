import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type {
  BuildingCollider,
  DestructibleProp,
  DestructiblePropKind,
  InteriorZone,
} from '../viceCityWorld';
import { isReservedCorridorBlock } from './worldLayout';
import { createMarbleFloorMaterial } from './facadeMaterials';
import { buildCityHallLandmark } from './cityHallLandmark';
import {
  createArtDecoStuccoMaterial,
  createGroundContactShadowMaterial,
  createUltraHDGlassTowerMaterial,
  createWeatheredConcreteMaterial,
} from './worldMaterials';

export type DoorFacing = '+z' | '-z' | '+x' | '-x';

export type InteriorTheme =
  | 'bank'
  | 'bodega'
  | 'chop_shop'
  | 'precinct'
  | 'club'
  | 'lobby'
  | 'mansion'
  | 'hood_house'
  | 'church'
  | 'plant_control'
  | 'hospital'
  | 'motel_room'
  | 'city_hall';

export interface EnterableShellOptions {
  x: number;
  z: number;
  w: number;
  d: number;
  totalH: number;
  facing: DoorFacing;
  doorOffset?: number;
  doorW?: number;
  doorH?: number;
  doorKind?: 'door' | 'glass_door' | 'rollup_door';
  doorColorHex?: number;
  wallColor: THREE.Color;
  trimColor?: THREE.Color;
  awningColor?: THREE.Color;
  theme: InteriorTheme;
  skipOuterRoofVisual?: boolean;
}

interface BoxEntry {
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

interface InstHolder {
  inst: THREE.InstancedMesh | null;
}

function createPaneledDoorMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8baa8';
  ctx.fillRect(0, 0, w, h);

  // Center double-door seam
  ctx.fillStyle = '#26211c';
  ctx.fillRect(w / 2 - 2, 0, 4, h);

  // Recessed architectural door panels on left & right leaves
  for (const leafX of [14, w / 2 + 12]) {
    const lw = w / 2 - 26;
    ctx.strokeStyle = '#5a4e42';
    ctx.lineWidth = 5;
    ctx.strokeRect(leafX, 24, lw, 175);
    ctx.fillStyle = '#182430';
    ctx.fillRect(leafX + 8, 32, lw - 16, 159); // Upper glazed transom window pane!

    ctx.strokeRect(leafX, 224, lw, 115);
    ctx.strokeRect(leafX, 360, lw, 118);
  }

  // Brass push plates / handles
  ctx.fillStyle = '#eab308';
  ctx.fillRect(w / 2 - 18, 255, 9, 44);
  ctx.fillRect(w / 2 + 9, 255, 9, 44);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    roughness: 0.48,
    metalness: 0.25,
  });
}

function createCommercialGlassDoorMaterial(): THREE.MeshPhysicalMaterial {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#162838';
  ctx.fillRect(0, 0, w, h);

  // Crisp anodized bronze/aluminum double-door stiles & rails
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(w / 2 - 6, 0, 12, h);
  ctx.fillRect(0, h - 56, w, 56);

  // Push bar
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(18, h * 0.52, w - 36, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tex,
    roughness: 0.12,
    metalness: 0.35,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.88,
  });
}

function createSteelRollupBayMaterial(): THREE.MeshStandardMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#aeb6bf';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    ctx.fillStyle = 'rgba(30, 36, 44, 0.42)';
    ctx.fillRect(0, y, s, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(0, y + 4, s, 3);
  }
  // Yellow/black hazard bottom bar
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, s - 22, s, 22);
  ctx.fillStyle = '#18181b';
  for (let x = -20; x < s + 20; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, s - 22);
    ctx.lineTo(x + 16, s - 22);
    ctx.lineTo(x + 6, s);
    ctx.lineTo(x - 10, s);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    roughness: 0.52,
    metalness: 0.62,
  });
}

export interface SkywayTrainActor {
  mesh: THREE.Group;
  axis: 'x' | 'z';
  fixedCoord: number;
  minRange: number;
  maxRange: number;
  pos: number;
  dir: number;
  speed: number;
  y: number;
}

export interface AerialDroneActor {
  mesh: THREE.Group;
  rotors: THREE.Object3D[];
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  phase: number;
  speed: number;
}

export interface LandmarkAndInteriorBuilder {
  addEnterableBuilding: (opts: EnterableShellOptions) => void;
  registerDestructibleBox: (
    kind: DestructiblePropKind,
    item: BoxEntry,
    targetBatch: 'woodDoor' | 'glassDoor' | 'rollupDoor' | 'stoneWall',
  ) => void;
  buildSignatureLandmarksAndStreetDetails: () => void;
  flushBatches: () => { skywayTrains: SkywayTrainActor[]; cityDrones: AerialDroneActor[] };
}

export function createLandmarkAndInteriorBuilder(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
  destructibles: DestructibleProp[],
  _rand: () => number,
  registerInterior?: (zone: InteriorZone) => void,
): LandmarkAndInteriorBuilder {
  const dummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const shellStuccoBoxes: BoxEntry[] = [];
  const shellStoneBoxes: BoxEntry[] = [];
  const shellGlassBoxes: BoxEntry[] = [];
  const interiorFloorBoxes: BoxEntry[] = [];
  const interiorFurnitureBoxes: BoxEntry[] = [];
  const interiorMetalBoxes: BoxEntry[] = [];
  const emissiveBoxes: BoxEntry[] = [];
  const cylColumns: Array<{ x: number; y: number; z: number; rTop: number; rBot: number; h: number; color: THREE.Color }> = [];
  const twistedPlates: BoxEntry[] = [];
  const powerWireCyls: Array<{ x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }> = [];
  const aoQuads: Array<[number, number, number, number]> = [];
  const skywayTrains: SkywayTrainActor[] = [];
  const cityDrones: AerialDroneActor[] = [];

  // Destructible batches with InstancedMesh holders so individual doors/walls vanish on lightning impact!
  const woodDoorBoxes: BoxEntry[] = [];
  const woodDoorHolder: InstHolder = { inst: null };

  const glassDoorBoxes: BoxEntry[] = [];
  const glassDoorHolder: InstHolder = { inst: null };

  const rollupDoorBoxes: BoxEntry[] = [];
  const rollupDoorHolder: InstHolder = { inst: null };

  const destructibleStoneWallBoxes: BoxEntry[] = [];
  const stoneWallHolder: InstHolder = { inst: null };

  const registerDestructibleBox = (
    kind: DestructiblePropKind,
    item: BoxEntry,
    targetBatch: 'woodDoor' | 'glassDoor' | 'rollupDoor' | 'stoneWall',
  ) => {
    const arr =
      targetBatch === 'woodDoor'
        ? woodDoorBoxes
        : targetBatch === 'glassDoor'
          ? glassDoorBoxes
          : targetBatch === 'rollupDoor'
            ? rollupDoorBoxes
            : destructibleStoneWallBoxes;
    const holder =
      targetBatch === 'woodDoor'
        ? woodDoorHolder
        : targetBatch === 'glassDoor'
          ? glassDoorHolder
          : targetBatch === 'rollupDoor'
            ? rollupDoorHolder
            : stoneWallHolder;

    const idx = arr.length;
    arr.push(item);

    const rot = item.rotY ?? 0;
    const cos = Math.abs(Math.cos(rot));
    const sin = Math.abs(Math.sin(rot));
    const halfX = Math.max(0.36, (item.w * cos + item.d * sin) * 0.5);
    const halfZ = Math.max(0.36, (item.w * sin + item.d * cos) * 0.5);

    const collider: BuildingCollider = {
      minX: item.x - halfX,
      maxX: item.x + halfX,
      minZ: item.z - halfZ,
      maxZ: item.z + halfZ,
      roofY: item.y + item.h * 0.5,
      disabled: false,
      skipCameraCollide: kind === 'glass_door',
    };
    registerCollider(collider);

    destructibles.push({
      id: destructibles.length + 1,
      kind,
      x: item.x,
      y: item.y,
      z: item.z,
      w: item.w,
      h: item.h,
      d: item.d,
      rotY: rot,
      colorHex: item.color ? item.color.getHex() : 0xc8baa8,
      broken: false,
      collider,
      hideInstance: () => {
        if (holder.inst) {
          holder.inst.setMatrixAt(idx, zeroMat);
          holder.inst.instanceMatrix.needsUpdate = true;
        }
      },
    });
  };

  /**
   * Populates themed 3D interior floors, glowing ceiling lights & walkable furniture inside `(cx, cz)`.
   * Local `(lx, lz)` is oriented so `+lz` points toward the front entrance door (`facing`)!
   */
  const populateInteriorTheme = (
    cx: number,
    cz: number,
    innerW: number,
    innerD: number,
    ceilY: number,
    rotY: number,
    theme: InteriorTheme,
  ) => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const toWorld = (lx: number, lz: number): [number, number] => [
      cx + lx * cos + lz * sin,
      cz - lx * sin + lz * cos,
    ];

    const addFurn = (
      lx: number,
      y: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      hex: number,
      metal = false,
      solid = false,
    ) => {
      const [wx, wz] = toWorld(lx, lz);
      const entry: BoxEntry = { x: wx, y, z: wz, w, h, d, rotY, color: new THREE.Color(hex) };
      if (metal) interiorMetalBoxes.push(entry);
      else interiorFurnitureBoxes.push(entry);

      if (solid) {
        const hx = (w * Math.abs(cos) + d * Math.abs(sin)) * 0.5;
        const hz = (w * Math.abs(sin) + d * Math.abs(cos)) * 0.5;
        registerCollider({
          minX: wx - hx,
          maxX: wx + hx,
          minZ: wz - hz,
          maxZ: wz + hz,
          roofY: y + h * 0.5,
          skipCameraCollide: true,
        });
      }
    };

    const addLight = (lx: number, y: number, lz: number, w: number, h: number, d: number, hex: number) => {
      const [wx, wz] = toWorld(lx, lz);
      emissiveBoxes.push({ x: wx, y, z: wz, w, h, d, rotY, color: new THREE.Color(hex) });
    };

    // Floor color by interior theme
    const floorHex =
      theme === 'bank' || theme === 'lobby'
        ? 0xe7e0d2
        : theme === 'chop_shop' || theme === 'plant_control'
          ? 0x4b5057
          : theme === 'club'
            ? 0x181924
            : theme === 'hospital'
              ? 0xdce6ea
              : theme === 'hood_house'
                ? 0x6b5844
                : 0xc8bfa8;

    interiorFloorBoxes.push({
      x: cx,
      y: 0.045,
      z: cz,
      w: innerW,
      h: 0.05,
      d: innerD,
      rotY,
      color: new THREE.Color(floorHex),
    });

    // Overhead warm/cool interior ceiling light panels so rooms glow invitingly from the street!
    const lightHex =
      theme === 'club'
        ? 0xf43f5e
        : theme === 'plant_control'
          ? 0xfbbf24
          : theme === 'hospital' || theme === 'chop_shop'
            ? 0xe0f2fe
            : 0xffe4b5;
    for (const lx of innerW > 12 ? [-innerW * 0.26, innerW * 0.26] : [0]) {
      for (const lz of [-innerD * 0.22, innerD * 0.22]) {
        addLight(lx, ceilY - 0.14, lz, 2.2, 0.1, 0.85, lightHex);
      }
    }

    switch (theme) {
      case 'bank': {
        // Polished marble teller counter + brass security screen + rear glowing gold vault & bullion!
        addFurn(0, 0.58, -innerD * 0.08, innerW * 0.68, 1.15, 1.1, 0xd6cfc2, false, true);
        addFurn(0, 1.45, -innerD * 0.08, innerW * 0.66, 0.58, 0.12, 0xcbd5e1, true, false);
        // Circular stainless steel bank vault door at back wall + stacks of gold bars!
        addFurn(0, 1.65, -innerD * 0.42, 3.2, 3.1, 0.65, 0x94a3b8, true, false);
        addFurn(-2.8, 0.55, -innerD * 0.36, 1.6, 0.95, 1.1, 0xfacc15, true, false);
        addFurn(2.8, 0.55, -innerD * 0.36, 1.6, 0.95, 1.1, 0xfacc15, true, false);
        addLight(0, 2.8, -innerD * 0.38, 2.6, 0.22, 0.22, 0xfef08a);
        break;
      }
      case 'bodega': {
        // Checkout counter on side + stocked grocery gondola shelves + glowing cold drink fridges along back!
        addFurn(-innerW * 0.32, 0.55, innerD * 0.12, 1.2, 1.1, 3.4, 0x7c2d12, false, true);
        addLight(-innerW * 0.32, 1.25, innerD * 0.05, 0.45, 0.35, 0.45, 0x38bdf8); // Cash register screen
        addFurn(innerW * 0.22, 0.95, 0, 1.0, 1.9, innerD * 0.45, 0x334155, true, true);
        addFurn(0, 1.15, -innerD * 0.41, innerW * 0.65, 2.3, 0.85, 0x1e293b, true, false);
        addLight(0, 1.2, -innerD * 0.37, innerW * 0.58, 1.85, 0.08, 0x7dd3fc); // Glowing beverage coolers!
        break;
      }
      case 'chop_shop': {
        // Hydraulic two-post lift columns + red mechanic tool chests + workbenches + tire stacks!
        addFurn(-2.4, 1.45, -0.5, 0.38, 2.9, 0.38, 0xdc2626, true, false);
        addFurn(2.4, 1.45, -0.5, 0.38, 2.9, 0.38, 0xdc2626, true, false);
        addFurn(-innerW * 0.38, 0.62, -innerD * 0.28, 1.1, 1.24, 3.2, 0xb91c1c, true, true);
        addFurn(innerW * 0.36, 0.52, -innerD * 0.25, 1.2, 1.04, 3.6, 0x475569, true, true);
        break;
      }
      case 'precinct': {
        // Desk Sergeant podium + briefing desks + iron-barred holding cell at rear!
        addFurn(0, 0.62, innerD * 0.06, innerW * 0.52, 1.24, 1.15, 0x475569, false, true);
        addFurn(-innerW * 0.26, 0.42, -innerD * 0.14, 2.2, 0.82, 1.4, 0x94a3b8, false, false);
        addFurn(innerW * 0.26, 0.42, -innerD * 0.14, 2.2, 0.82, 1.4, 0x94a3b8, false, false);
        // Holding cell Partition bars at rear
        for (let bx = -innerW * 0.36; bx <= innerW * 0.36; bx += 0.85) {
          addFurn(bx, 1.5, -innerD * 0.30, 0.08, 3.0, 0.08, 0x1e293b, true, false);
        }
        break;
      }
      case 'club': {
        // Backlit neon magenta/cyan bar + raised DJ booth stage + VIP velvet lounge booths!
        addFurn(0, 0.58, -innerD * 0.32, innerW * 0.62, 1.16, 1.1, 0x0f172a, false, true);
        addLight(0, 0.95, -innerD * 0.38, innerW * 0.58, 1.4, 0.14, 0x06b6d4);
        addFurn(-innerW * 0.34, 0.42, 0, 1.5, 0.84, 4.2, 0x881337, false, false);
        addFurn(innerW * 0.34, 0.42, 0, 1.5, 0.84, 4.2, 0x881337, false, false);
        break;
      }
      case 'lobby': {
        // Concierge marble desk + twin leather sofas + bronze elevator doors at rear!
        addFurn(0, 0.56, -innerD * 0.08, 4.2, 1.12, 1.2, 0xd6d3d1, false, true);
        addFurn(-innerW * 0.28, 0.42, innerD * 0.14, 1.4, 0.82, 3.2, 0x292524, false, false);
        addFurn(innerW * 0.28, 0.42, innerD * 0.14, 1.4, 0.82, 3.2, 0x292524, false, false);
        addFurn(-1.8, 1.4, -innerD * 0.45, 1.8, 2.7, 0.18, 0xb45309, true, false);
        addFurn(1.8, 1.4, -innerD * 0.45, 1.8, 2.7, 0.18, 0xb45309, true, false);
        break;
      }
      case 'mansion': {
        // White designer sectional sofa + coffee table + grand dining table + warm chandelier!
        addFurn(-innerW * 0.24, 0.42, -0.5, 2.2, 0.84, 3.8, 0xf5f5f4, false, false);
        addFurn(innerW * 0.24, 0.45, -innerD * 0.18, 1.8, 0.88, 3.2, 0x573b26, false, false);
        addLight(0, ceilY - 0.45, 0, 1.4, 0.45, 1.4, 0xfde68a);
        break;
      }
      case 'hood_house': {
        // Worn couch + flickering blue CRT TV + old fridge & stove in back corner!
        addFurn(-innerW * 0.25, 0.40, 0.2, 1.2, 0.80, 2.6, 0x5c4033, false, false);
        addFurn(innerW * 0.28, 0.55, 0.2, 0.65, 1.1, 1.1, 0x27272a, false, false);
        addLight(innerW * 0.24, 0.78, 0.2, 0.08, 0.48, 0.72, 0x60a5fa); // TV glow!
        addFurn(innerW * 0.28, 0.92, -innerD * 0.34, 0.95, 1.84, 0.95, 0xd4d4d8, true, false);
        break;
      }
      case 'church': {
        // Left & right rows of wooden pews flanking central walkable nave + raised altar & candles!
        for (const pz of [-2.5, 0.5, 3.5]) {
          addFurn(-innerW * 0.24, 0.44, pz, innerW * 0.28, 0.88, 0.95, 0x5c3a21, false, false);
          addFurn(innerW * 0.24, 0.44, pz, innerW * 0.28, 0.88, 0.95, 0x5c3a21, false, false);
        }
        addFurn(0, 0.65, -innerD * 0.36, 3.6, 1.1, 1.5, 0xe7e5e4, false, true);
        addLight(0, 1.45, -innerD * 0.36, 1.8, 0.32, 0.32, 0xfbbf24);
        break;
      }
      case 'plant_control': {
        // SCADA Industrial Control Consoles + Glowing Amber/Emerald Status Screens + Turbine Core!
        addFurn(0, 0.65, -innerD * 0.15, innerW * 0.56, 1.3, 1.2, 0x334155, true, true);
        addLight(0, 1.45, -innerD * 0.18, innerW * 0.50, 0.42, 0.12, 0x10b981);
        addFurn(0, 1.35, -innerD * 0.38, innerW * 0.44, 2.7, 1.8, 0x475569, true, false);
        break;
      }
      case 'hospital': {
        // ER Triage desk + privacy curtains + hospital gurneys!
        addFurn(0, 0.58, innerD * 0.08, 3.8, 1.15, 1.1, 0xe2e8f0, false, true);
        addFurn(-innerW * 0.28, 0.48, -innerD * 0.22, 1.3, 0.92, 2.4, 0xf8fafc, true, false);
        addFurn(innerW * 0.28, 0.48, -innerD * 0.22, 1.3, 0.92, 2.4, 0xf8fafc, true, false);
        break;
      }
      case 'motel_room': {
        addFurn(-innerW * 0.18, 0.38, -innerD * 0.18, 2.1, 0.72, 2.4, 0x9f1239, false, false);
        addFurn(innerW * 0.28, 0.45, innerD * 0.1, 0.7, 0.9, 1.4, 0x573b26, false, false);
        break;
      }
    }
  };

  /**
   * Builds a true hollow 4-wall + upper-story shell with recessed 3D doorway trim, awning,
   * solid destructible door (`DestructibleProp`), and a furnished walkable interior!
   */
  const addEnterableBuilding = (opts: EnterableShellOptions) => {
    const {
      x,
      z,
      w,
      d,
      totalH,
      facing,
      doorOffset = 0,
      doorW = 3.2,
      doorH = 3.25,
      doorKind = 'door',
      doorColorHex = 0xc8baa8,
      wallColor,
      trimColor = new THREE.Color(0xe5e0d5),
      awningColor = new THREE.Color(0x1e3a5f),
      theme,
      skipOuterRoofVisual = false,
    } = opts;

    const ceilY = Math.min(totalH, 4.55);
    const wallT = 0.56;

    const alongZ = facing === '+z' || facing === '-z';
    const sign = facing === '+z' || facing === '+x' ? 1 : -1;
    const rotY =
      facing === '+z' ? 0 : facing === '-z' ? Math.PI : facing === '+x' ? Math.PI / 2 : -Math.PI / 2;

    const addWallBoxAndCollider = (
      wx: number,
      wy: number,
      wz: number,
      ww: number,
      wh: number,
      wd: number,
      col: THREE.Color,
    ) => {
      shellStuccoBoxes.push({ x: wx, y: wy, z: wz, w: ww, h: wh, d: wd, color: col });
      registerCollider({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        roofY: totalH,
      });
    };

    if (alongZ) {
      const frontZ = z + sign * (d * 0.5 - wallT * 0.5);
      const backZ = z - sign * (d * 0.5 - wallT * 0.5);
      // Back, Left (-X), and Right (+X) solid ground-floor walls
      addWallBoxAndCollider(x, ceilY * 0.5, backZ, w, ceilY, wallT, wallColor);
      addWallBoxAndCollider(x - w * 0.5 + wallT * 0.5, ceilY * 0.5, z, wallT, ceilY, d - wallT * 2, wallColor);
      addWallBoxAndCollider(x + w * 0.5 - wallT * 0.5, ceilY * 0.5, z, wallT, ceilY, d - wallT * 2, wallColor);

      // Front wall split into Left Pier + Right Pier around `doorOffset`!
      const doorMinX = x + doorOffset - doorW * 0.5;
      const doorMaxX = x + doorOffset + doorW * 0.5;
      const leftMinX = x - w * 0.5;
      const rightMaxX = x + w * 0.5;

      if (doorMinX - leftMinX > 0.4) {
        const lw = doorMinX - leftMinX;
        addWallBoxAndCollider(leftMinX + lw * 0.5, ceilY * 0.5, frontZ, lw, ceilY, wallT, wallColor);
        // Framed storefront/house window on left pier
        if (lw > 3.2) {
          shellGlassBoxes.push({
            x: leftMinX + lw * 0.5,
            y: 1.85,
            z: frontZ + sign * 0.06,
            w: Math.min(lw - 1.4, 4.6),
            h: 1.75,
            d: wallT + 0.08,
            color: new THREE.Color(0x9fb8c8),
          });
        }
      }
      if (rightMaxX - doorMaxX > 0.4) {
        const rw = rightMaxX - doorMaxX;
        addWallBoxAndCollider(doorMaxX + rw * 0.5, ceilY * 0.5, frontZ, rw, ceilY, wallT, wallColor);
        if (rw > 3.2) {
          shellGlassBoxes.push({
            x: doorMaxX + rw * 0.5,
            y: 1.85,
            z: frontZ + sign * 0.06,
            w: Math.min(rw - 1.4, 4.6),
            h: 1.75,
            d: wallT + 0.08,
            color: new THREE.Color(0x9fb8c8),
          });
        }
      }

      // Header transom wall above doorway (`doorH .. ceilY`)
      if (ceilY > doorH + 0.05) {
        const th = ceilY - doorH;
        shellStuccoBoxes.push({
          x: x + doorOffset,
          y: doorH + th * 0.5,
          z: frontZ,
          w: doorW + 0.2,
          h: th,
          d: wallT,
          color: wallColor,
        });
      }

      // 3D Doorway Jamb Pilasters, Threshold Step, Awning Canopy & Glowing Transom Light!
      const doorFaceZ = frontZ + sign * 0.24;
      shellStoneBoxes.push(
        { x: doorMinX - 0.16, y: doorH * 0.5, z: doorFaceZ, w: 0.34, h: doorH + 0.2, d: 0.42, color: trimColor },
        { x: doorMaxX + 0.16, y: doorH * 0.5, z: doorFaceZ, w: 0.34, h: doorH + 0.2, d: 0.42, color: trimColor },
        { x: x + doorOffset, y: doorH + 0.18, z: doorFaceZ + sign * 0.05, w: doorW + 0.72, h: 0.36, d: 0.52, color: trimColor },
        { x: x + doorOffset, y: 0.06, z: frontZ + sign * 0.42, w: doorW + 0.9, h: 0.12, d: 1.1, color: trimColor },
        { x: x + doorOffset, y: doorH + 0.48, z: frontZ + sign * 0.95, w: doorW + 1.4, h: 0.26, d: 1.65, color: awningColor },
      );
      // Storefront doorway threshold glow & upper facade transom light so walk-in entrances stand out cleanly
      emissiveBoxes.push(
        {
          x: x + doorOffset,
          y: doorH + 0.32,
          z: frontZ + sign * 0.72,
          w: doorW * 0.65,
          h: 0.12,
          d: 0.28,
          color: new THREE.Color(0xffdca8),
        },
        {
          x: x + doorOffset,
          y: 0.08,
          z: frontZ + sign * 0.55,
          w: doorW * 0.85,
          h: 0.04,
          d: 0.14,
          color: new THREE.Color(theme === 'club' ? 0xf43f5e : 0x38bdf8),
        },
      );

      // Solid Destructible Door across the doorway!
      const batchKind =
        doorKind === 'glass_door' ? 'glassDoor' : doorKind === 'rollup_door' ? 'rollupDoor' : 'woodDoor';
      registerDestructibleBox(
        doorKind,
        {
          x: x + doorOffset,
          y: doorH * 0.5,
          z: frontZ,
          w: doorW - 0.06,
          h: doorH - 0.04,
          d: 0.16,
          rotY: 0,
          color: new THREE.Color(doorColorHex),
        },
        batchKind,
      );
    } else {
      const frontX = x + sign * (w * 0.5 - wallT * 0.5);
      const backX = x - sign * (w * 0.5 - wallT * 0.5);
      addWallBoxAndCollider(backX, ceilY * 0.5, z, wallT, ceilY, d, wallColor);
      addWallBoxAndCollider(x, ceilY * 0.5, z - d * 0.5 + wallT * 0.5, w - wallT * 2, ceilY, wallT, wallColor);
      addWallBoxAndCollider(x, ceilY * 0.5, z + d * 0.5 - wallT * 0.5, w - wallT * 2, ceilY, wallT, wallColor);

      const doorMinZ = z + doorOffset - doorW * 0.5;
      const doorMaxZ = z + doorOffset + doorW * 0.5;
      const leftMinZ = z - d * 0.5;
      const rightMaxZ = z + d * 0.5;

      if (doorMinZ - leftMinZ > 0.4) {
        const ld = doorMinZ - leftMinZ;
        addWallBoxAndCollider(frontX, ceilY * 0.5, leftMinZ + ld * 0.5, wallT, ceilY, ld, wallColor);
        if (ld > 3.2) {
          shellGlassBoxes.push({
            x: frontX + sign * 0.06,
            y: 1.85,
            z: leftMinZ + ld * 0.5,
            w: wallT + 0.08,
            h: 1.75,
            d: Math.min(ld - 1.4, 4.6),
            color: new THREE.Color(0x9fb8c8),
          });
        }
      }
      if (rightMaxZ - doorMaxZ > 0.4) {
        const rd = rightMaxZ - doorMaxZ;
        addWallBoxAndCollider(frontX, ceilY * 0.5, doorMaxZ + rd * 0.5, wallT, ceilY, rd, wallColor);
        if (rd > 3.2) {
          shellGlassBoxes.push({
            x: frontX + sign * 0.06,
            y: 1.85,
            z: doorMaxZ + rd * 0.5,
            w: wallT + 0.08,
            h: 1.75,
            d: Math.min(rd - 1.4, 4.6),
            color: new THREE.Color(0x9fb8c8),
          });
        }
      }

      if (ceilY > doorH + 0.05) {
        const th = ceilY - doorH;
        shellStuccoBoxes.push({
          x: frontX,
          y: doorH + th * 0.5,
          z: z + doorOffset,
          w: wallT,
          h: th,
          d: doorW + 0.2,
          color: wallColor,
        });
      }

      const doorFaceX = frontX + sign * 0.24;
      shellStoneBoxes.push(
        { x: doorFaceX, y: doorH * 0.5, z: doorMinZ - 0.16, w: 0.42, h: doorH + 0.2, d: 0.34, color: trimColor },
        { x: doorFaceX, y: doorH * 0.5, z: doorMaxZ + 0.16, w: 0.42, h: doorH + 0.2, d: 0.34, color: trimColor },
        { x: doorFaceX + sign * 0.05, y: doorH + 0.18, z: z + doorOffset, w: 0.52, h: 0.36, d: doorW + 0.72, color: trimColor },
        { x: frontX + sign * 0.42, y: 0.06, z: z + doorOffset, w: 1.1, h: 0.12, d: doorW + 0.9, color: trimColor },
        { x: frontX + sign * 0.95, y: doorH + 0.48, z: z + doorOffset, w: 1.65, h: 0.26, d: doorW + 1.4, color: awningColor },
      );
      emissiveBoxes.push(
        {
          x: frontX + sign * 0.72,
          y: doorH + 0.32,
          z: z + doorOffset,
          w: 0.28,
          h: 0.12,
          d: doorW * 0.65,
          color: new THREE.Color(0xffdca8),
        },
        {
          x: frontX + sign * 0.55,
          y: 0.08,
          z: z + doorOffset,
          w: 0.14,
          h: 0.04,
          d: doorW * 0.85,
          color: new THREE.Color(theme === 'club' ? 0xf43f5e : 0x38bdf8),
        },
      );

      const batchKind =
        doorKind === 'glass_door' ? 'glassDoor' : doorKind === 'rollup_door' ? 'rollupDoor' : 'woodDoor';
      registerDestructibleBox(
        doorKind,
        {
          x: frontX,
          y: doorH * 0.5,
          z: z + doorOffset,
          w: doorW - 0.06,
          h: doorH - 0.04,
          d: 0.16,
          rotY: Math.PI / 2,
          color: new THREE.Color(doorColorHex),
        },
        batchKind,
      );
    }

    // Ceiling / Upper-Story Volume (`minY: 4.45` so 1.88m APEX walks freely inside the room while roof stays landable!)
    if (!skipOuterRoofVisual) {
      const upperH = Math.max(0.42, totalH - ceilY);
      shellStuccoBoxes.push({
        x,
        y: ceilY + upperH * 0.5,
        z,
        w,
        h: upperH,
        d,
        color: wallColor,
      });
      // Architectural parapet cornice ledge around roofline
      shellStoneBoxes.push({
        x,
        y: totalH + 0.22,
        z,
        w: w + 0.65,
        h: 0.44,
        d: d + 0.65,
        color: trimColor,
      });

      // 3D Extruded Corner Pilasters, Horizontal Belt-Course Ledges, Exterior Conduit Pipes & Upper-Story Window Bays!
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          shellStoneBoxes.push({
            x: x + sx * (w * 0.5 + 0.08),
            y: totalH * 0.5,
            z: z + sz * (d * 0.5 + 0.08),
            w: 0.58,
            h: totalH + 0.2,
            d: 0.58,
            color: trimColor,
          });
        }
      }
      // Horizontal floor-slab spandrel bands + punched upper-floor windows with projecting sills!
      for (let fy = 6.2; fy < totalH - 1.8; fy += 3.8) {
        shellStoneBoxes.push({
          x,
          y: fy - 1.05,
          z,
          w: w + 0.34,
          h: 0.26,
          d: d + 0.34,
          color: trimColor,
        });
        const winSpan = alongZ ? w : d;
        const winCount = Math.max(2, Math.min(5, Math.floor(winSpan / 6.5)));
        for (let wi = 0; wi < winCount; wi++) {
          const wOff = ((wi + 0.5) / winCount - 0.5) * (winSpan - 3.6);
          if (alongZ) {
            const wz = z + sign * (d * 0.5 + 0.04);
            shellGlassBoxes.push({ x: x + wOff, y: fy, z: wz, w: 2.2, h: 1.55, d: 0.14, color: new THREE.Color(0x88b4c8) });
            shellStoneBoxes.push({ x: x + wOff, y: fy - 0.84, z: wz + sign * 0.12, w: 2.5, h: 0.16, d: 0.32, color: trimColor });
          } else {
            const wx = x + sign * (w * 0.5 + 0.04);
            shellGlassBoxes.push({ x: wx, y: fy, z: z + wOff, w: 0.14, h: 1.55, d: 2.2, color: new THREE.Color(0x88b4c8) });
            shellStoneBoxes.push({ x: wx + sign * 0.12, y: fy - 0.84, z: z + wOff, w: 0.32, h: 0.16, d: 2.5, color: trimColor });
          }
        }
      }
      // Exterior steel riser conduit pipe + wall AC condenser + rooftop chiller skid!
      cylColumns.push({
        x: x - w * 0.5 - 0.14,
        y: totalH * 0.5,
        z: z - d * 0.28,
        rTop: 0.09,
        rBot: 0.09,
        h: totalH,
        color: new THREE.Color(0x64748b),
      });
      interiorMetalBoxes.push(
        { x: x + w * 0.5 + 0.32, y: 2.85, z: z, w: 0.58, h: 0.68, d: 0.92, color: new THREE.Color(0x94a3b8) },
        { x: x - w * 0.22, y: totalH + 0.95, z: z - d * 0.18, w: Math.min(4.2, w * 0.26), h: 1.45, d: Math.min(3.2, d * 0.24), color: new THREE.Color(0x64748b) },
      );
    } else {
      // Interior ceiling slab only (for skyscrapers / custom landmark upper geometry)
      shellStoneBoxes.push({ x, y: ceilY + 0.18, z, w, h: 0.36, d, color: trimColor });
    }

    registerCollider({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
      minY: 4.45,
      roofY: totalH,
    });
    registerInterior?.({
      minX: x - w * 0.5 + wallT * 0.75,
      maxX: x + w * 0.5 - wallT * 0.75,
      minZ: z - d * 0.5 + wallT * 0.75,
      maxZ: z + d * 0.5 - wallT * 0.75,
      floorY: 0,
      ceilY,
      roofY: totalH,
      cx: x,
      cz: z,
      rotY,
      theme,
    });

    const innerW = alongZ ? w - wallT * 2 : d - wallT * 2;
    const innerD = alongZ ? d - wallT * 2 : w - wallT * 2;
    populateInteriorTheme(x, z, innerW, innerD, ceilY, rotY, theme);
    aoQuads.push([x, z, w + 3.2, d + 3.2]);
  };

  /**
   * Adds a perimeter stone/brick/cinderblock wall segmented into ~7.5m destructible panels
   * so blasting a wall with lightning punches an authentic walkable breach hole!
   */
  const addSegmentedDestructibleWall = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    h: number,
    thickness: number,
    colorHex: number,
    kind: 'stone_wall' | 'cinder_wall' = 'stone_wall',
  ) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.5) return;
    const segs = Math.max(1, Math.round(totalLen / 7.8));
    const segLen = totalLen / segs;
    const rotY = Math.atan2(dx, dz) + Math.PI / 2;

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      registerDestructibleBox(
        kind,
        {
          x: x1 + dx * t,
          y: h * 0.5,
          z: z1 + dz * t,
          w: segLen - 0.04,
          h,
          d: thickness,
          rotY,
          color: new THREE.Color(colorHex),
        },
        'stoneWall',
      );
    }
  };

  const addUpperPhysicsTowerBox = (x: number, minY: number, topY: number, z: number, w: number, d: number) => {
    const h = topY - minY;
    if (h <= 0.5) return;
    physicsWorld.addBody(
      new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)),
        position: new CANNON.Vec3(x, minY + h * 0.5, z),
      }),
    );
  };

  const buildSignatureLandmarksAndStreetDetails = () => {
    // ==========================================================================
    // 1. (40, 40) — LEONIDA CENTRAL BANK & GOLD VAULT (Right beside Spawn!)
    // Neoclassical travertine colonnade, 8 fluted columns, triangular stone pediment,
    // gilded dome drum & blow-open bronze double doors into marble vault interior!
    // ==========================================================================
    {
      const bx = 40;
      const bz = 40;
      addEnterableBuilding({
        x: bx + 2,
        z: bz,
        w: 32,
        d: 36,
        totalH: 18.5,
        facing: '-x',
        doorW: 3.6,
        doorH: 3.5,
        doorKind: 'glass_door',
        doorColorHex: 0xd4af37,
        wallColor: new THREE.Color(0xe5dfd3),
        trimColor: new THREE.Color(0xf2ede4),
        awningColor: new THREE.Color(0x85683a),
        theme: 'bank',
      });
      // Grand West Portico Steps & 6 Classical Fluted Limestone Columns facing Avenue x = 0!
      shellStoneBoxes.push({ x: bx - 16.5, y: 0.18, z: bz, w: 5.5, h: 0.36, d: 28, color: new THREE.Color(0xded8cc) });
      for (const czOff of [-11.5, -6.9, -2.3, 2.3, 6.9, 11.5]) {
        cylColumns.push({
          x: bx - 17.8,
          y: 6.8,
          z: bz + czOff,
          rTop: 0.68,
          rBot: 0.78,
          h: 13.2,
          color: new THREE.Color(0xf0ece1),
        });
      }
      // Classical Entablature & Stepped Pediment Crown + Rooftop Rotunda Drum
      shellStoneBoxes.push(
        { x: bx - 16.8, y: 14.2, z: bz, w: 4.8, h: 1.8, d: 29, color: new THREE.Color(0xeae4d7) },
        { x: bx - 16.8, y: 16.0, z: bz, w: 4.4, h: 1.8, d: 21, color: new THREE.Color(0xf2ede2) },
        { x: bx - 16.8, y: 17.5, z: bz, w: 4.0, h: 1.4, d: 12, color: new THREE.Color(0xf5f0e6) },
      );
      cylColumns.push({ x: bx + 2, y: 22.5, z: bz, rTop: 8.5, rBot: 9.2, h: 8.0, color: new THREE.Color(0xd9ccb4) });
      emissiveBoxes.push({ x: bx - 19.2, y: 14.2, z: bz, w: 0.24, h: 0.75, d: 18, color: new THREE.Color(0xfbbf24) });
      addUpperPhysicsTowerBox(bx + 2, 4.65, 18.5, bz, 32, 36);
    }

    // ==========================================================================
    // 2. (40, -40) — SOLARIS HELICAL TWISTED SKY-CONDO TOWER (158m!)
    // 32 progressively twisted (2.5° per story) glass & white balcony floorplates + enterable concierge lobby!
    // ==========================================================================
    {
      const bx = 40;
      const bz = -40;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 34,
        d: 34,
        totalH: 9.2,
        facing: '-x',
        doorW: 3.4,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xdcd7cd),
        trimColor: new THREE.Color(0xf4f1ea),
        awningColor: new THREE.Color(0x0f172a),
        theme: 'lobby',
      });
      const floors = 32;
      const floorH = 4.4;
      for (let f = 0; f < floors; f++) {
        const y = 9.4 + f * floorH;
        const twist = f * 0.046;
        const taper = 1.0 - f * 0.006;
        shellGlassBoxes.push({
          x: bx,
          y: y + floorH * 0.45,
          z: bz,
          w: 23.5 * taper,
          h: floorH * 0.86,
          d: 23.5 * taper,
          rotY: twist,
          color: new THREE.Color(0xa8ccd8),
        });
        twistedPlates.push({
          x: bx,
          y: y + floorH * 0.92,
          z: bz,
          w: 26.2 * taper,
          h: 0.36,
          d: 26.2 * taper,
          rotY: twist,
          color: new THREE.Color(0xf1efe9),
        });
      }
      const roofY = 9.4 + floors * floorH;
      const crownRing = new THREE.Mesh(
        new THREE.TorusGeometry(10.8, 0.55, 10, 32),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.24, metalness: 0.78 }),
      );
      crownRing.rotation.x = Math.PI / 2;
      crownRing.position.set(bx, roofY + 5.2, bz);
      scene.add(crownRing);
      cylColumns.push(
        { x: bx, y: roofY + 3.2, z: bz, rTop: 7.2, rBot: 8.4, h: 6.4, color: new THREE.Color(0xcbd5e1) },
        { x: bx, y: roofY + 12.5, z: bz, rTop: 0.18, rBot: 0.55, h: 14, color: new THREE.Color(0x94a3b8) },
      );
      emissiveBoxes.push({ x: bx, y: roofY + 0.6, z: bz, w: 15, h: 0.6, d: 15, color: new THREE.Color(0x38bdf8) });
      registerCollider({ minX: bx - 13, maxX: bx + 13, minZ: bz - 13, maxZ: bz + 13, minY: 9.2, roofY });
      addUpperPhysicsTowerBox(bx, 9.2, roofY, bz, 26, 26);
    }

    // ==========================================================================
    // 3. (120, -40) — THE ATLANTIS SKY-COURT ARCH TOWER (Brickell / GTA 6 Icon!)
    // Wide glass slab tower with a giant 28m OPEN SKY-COURT CUTOUT HOLE right through its heart!
    // ==========================================================================
    {
      const bx = 120;
      const bz = -40;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 38,
        d: 28,
        totalH: 10.5,
        facing: '-x',
        doorW: 3.4,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xd5d9de),
        awningColor: new THREE.Color(0x0284c7),
        theme: 'lobby',
      });
      // Lower glass shaft (`y = 10.5 .. 54`)
      shellGlassBoxes.push({ x: bx, y: 32.25, z: bz, w: 36, h: 43.5, d: 22, color: new THREE.Color(0x9ac4d8) });
      // Left & Right Sky-Frame Legs (`y = 54 .. 90`) framing a giant 16m x 36m OPEN SKY-COURT WINDOW!
      shellGlassBoxes.push(
        { x: bx - 13, y: 72, z: bz, w: 10, h: 36, d: 22, color: new THREE.Color(0x9ac4d8) },
        { x: bx + 13, y: 72, z: bz, w: 10, h: 36, d: 22, color: new THREE.Color(0x9ac4d8) },
      );
      // Iconic Crimson Spiral Stair Core suspended inside the open Sky-Court cutout!
      cylColumns.push({ x: bx + 2, y: 66, z: bz, rTop: 2.8, rBot: 2.8, h: 24, color: new THREE.Color(0xdc2626) });
      shellStoneBoxes.push({ x: bx, y: 54.4, z: bz, w: 16, h: 0.8, d: 21, color: new THREE.Color(0xe2e8f0) });
      // Upper Sky-Bridge Penthouse Span (`y = 90 .. 126`) closing the arch + 3D Floor-Slab Spandrel Ledges!
      shellGlassBoxes.push({ x: bx, y: 108, z: bz, w: 36, h: 36, d: 22, color: new THREE.Color(0x9ac4d8) });
      for (let sy = 16; sy <= 122; sy += 8.5) {
        if (sy > 55 && sy < 89) {
          twistedPlates.push(
            { x: bx - 13, y: sy, z: bz, w: 10.7, h: 0.34, d: 22.7, color: new THREE.Color(0xe2e8f0) },
            { x: bx + 13, y: sy, z: bz, w: 10.7, h: 0.34, d: 22.7, color: new THREE.Color(0xe2e8f0) },
          );
        } else {
          twistedPlates.push({ x: bx, y: sy, z: bz, w: 36.8, h: 0.38, d: 22.8, color: new THREE.Color(0xe2e8f0) });
        }
      }
      emissiveBoxes.push({ x: bx, y: 126.5, z: bz, w: 36.8, h: 0.65, d: 22.8, color: new THREE.Color(0x00e5ff) });
      registerCollider({ minX: bx - 18, maxX: bx + 18, minZ: bz - 11, maxZ: bz + 11, minY: 10.5, roofY: 126.5 });
      addUpperPhysicsTowerBox(bx, 10.5, 126.5, bz, 36, 22);
    }

    // ==========================================================================
    // 4. (-120, -40) — LEONIDA METRO POLICE PRECINCT HQ & GATED MOTOR POOL
    // Solid destructible perimeter walls + locked motor pool gate + blow-open Precinct HQ doors!
    // ==========================================================================
    {
      const bx = -120;
      const bz = -40;
      addEnterableBuilding({
        x: bx - 4,
        z: bz - 6,
        w: 28,
        d: 24,
        totalH: 14.5,
        facing: '+z',
        doorW: 3.4,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xcbd2da),
        trimColor: new THREE.Color(0x1e3a8a),
        awningColor: new THREE.Color(0x172554),
        theme: 'precinct',
      });
      // Glowing Blue VCPD Sign Band + Rooftop Communications Mast & Helipad
      emissiveBoxes.push({ x: bx - 4, y: 13.4, z: bz + 6.2, w: 18, h: 0.65, d: 0.25, color: new THREE.Color(0x2563eb) });
      cylColumns.push({ x: bx - 12, y: 21, z: bz - 10, rTop: 0.25, rBot: 0.65, h: 13, color: new THREE.Color(0x94a3b8) });
      emissiveBoxes.push({ x: bx - 12, y: 27.8, z: bz - 10, w: 0.45, h: 0.45, d: 0.45, color: new THREE.Color(0xef4444) });

      // Locked Precinct Motor-Pool Perimeter Wall (Segmented & Destructible by Lightning!)
      addSegmentedDestructibleWall(bx - 18, bz + 22, bx - 6, bz + 22, 2.3, 0.45, 0x94a3b8, 'stone_wall');
      addSegmentedDestructibleWall(bx + 4, bz + 22, bx + 21, bz + 22, 2.3, 0.45, 0x94a3b8, 'stone_wall');
      addSegmentedDestructibleWall(bx + 21, bz - 18, bx + 21, bz + 22, 2.3, 0.45, 0x94a3b8, 'stone_wall');
      // Solid Locked Steel Security Gate across Motor Pool Driveway (`bx - 1`) — blast open with lightning!
      registerDestructibleBox(
        'rollup_door',
        { x: bx - 1, y: 1.15, z: bz + 22, w: 9.6, h: 2.3, d: 0.22, rotY: 0, color: new THREE.Color(0x334155) },
        'rollupDoor',
      );
    }

    // ==========================================================================
    // 5. (200, 40) — CLUB BABYLON ART-DECO THEATER & NIGHTCLUB PALACE
    // Curved Streamline-Moderne neon marquee, 28m vertical blade fin & blow-open doors into neon club!
    // ==========================================================================
    {
      const bx = 200;
      const bz = 40;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 34,
        d: 38,
        totalH: 15.5,
        facing: '-x',
        doorW: 3.6,
        doorKind: 'door',
        doorColorHex: 0x881337,
        wallColor: new THREE.Color(0xf0d2dc),
        trimColor: new THREE.Color(0x5eead4),
        awningColor: new THREE.Color(0xbe185d),
        theme: 'club',
      });
      // Towering Art-Deco Vertical Neon Fin Spire + Cantilevered Marquee!
      shellStuccoBoxes.push({ x: bx - 16.5, y: 15.5, z: bz, w: 3.2, h: 17, d: 6.5, color: new THREE.Color(0xfbcfe8) });
      emissiveBoxes.push(
        { x: bx - 18.3, y: 16.5, z: bz, w: 0.45, h: 19, d: 1.2, color: new THREE.Color(0xf43f5e) },
        { x: bx - 19.0, y: 5.4, z: bz, w: 4.2, h: 1.35, d: 14.5, color: new THREE.Color(0x2dd4bf) },
      );
    }

    // ==========================================================================
    // 6. (-280, -120) — VICE HYPERBOLIC COOLING-TOWER POWER & REFINERY MEGAPLANT
    // True curved hyperbolic concrete cooling tower + spherical pressure tanks + enterable SCADA Hall!
    // ==========================================================================
    {
      const bx = -280;
      const bz = -120;
      // Waisted Hyperbolic Concrete Cooling Tower (`LatheGeometry` profile: r=12.5 base -> r=7.8 waist -> r=9.4 rim, h=38m!)
      const lathePts = [
        new THREE.Vector2(12.4, 0),
        new THREE.Vector2(10.6, 8),
        new THREE.Vector2(8.8, 17),
        new THREE.Vector2(7.8, 25),
        new THREE.Vector2(8.3, 32),
        new THREE.Vector2(9.2, 38),
      ];
      const coolGeo = new THREE.LatheGeometry(lathePts, 28);
      const coolMat = createWeatheredConcreteMaterial(texLoader, 0xbab5ac);
      coolMat.side = THREE.DoubleSide;
      const coolMesh = new THREE.Mesh(coolGeo, coolMat);
      coolMesh.position.set(bx - 9, 0, bz - 9);
      coolMesh.castShadow = true;
      coolMesh.receiveShadow = true;
      scene.add(coolMesh);
      registerCollider({ minX: bx - 21, maxX: bx + 3, minZ: bz - 21, maxZ: bz + 3, roofY: 38 });

      // 2 Spherical Horton Pressurized Gas Storage Tanks on Legs (`bx + 14, bz - 12`)
      const sphereMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.62 });
      for (const szOff of [-12, 2]) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(5.2, 20, 16), sphereMat);
        sp.position.set(bx + 14, 6.2, bz + szOff);
        sp.castShadow = true;
        scene.add(sp);
        registerCollider({ minX: bx + 9, maxX: bx + 19, minZ: bz + szOff - 5, maxZ: bz + szOff + 5, roofY: 11.4 });
      }

      // Enterable SCADA Turbine Control Building (`bz + 14`) with Blow-Open Steel Roll-Up Door!
      addEnterableBuilding({
        x: bx - 4,
        z: bz + 14,
        w: 24,
        d: 14,
        totalH: 7.8,
        facing: '+z',
        doorW: 3.8,
        doorH: 3.4,
        doorKind: 'rollup_door',
        wallColor: new THREE.Color(0x64748b),
        trimColor: new THREE.Color(0xf59e0b),
        awningColor: new THREE.Color(0x334155),
        theme: 'plant_control',
      });

      // Solid Destructible Security Wall around Megaplant Yard!
      addSegmentedDestructibleWall(bx - 23, bz + 23.5, bx - 9, bz + 23.5, 2.3, 0.42, 0x78716c, 'cinder_wall');
      addSegmentedDestructibleWall(bx + 2, bz + 23.5, bx + 23, bz + 23.5, 2.3, 0.42, 0x78716c, 'cinder_wall');
      registerDestructibleBox(
        'rollup_door',
        { x: bx - 3.5, y: 1.2, z: bz + 23.5, w: 10.5, h: 2.4, d: 0.2, rotY: 0, color: new THREE.Color(0xd97706) },
        'rollupDoor',
      );
    }

    // ==========================================================================
    // 7. (-200, 200) — SANTA MARIA OLD MISSION CHURCH (Southside / Little Havana)
    // Twin limestone belltowers with terracotta domes, gated courtyard & enterable pew sanctuary!
    // ==========================================================================
    {
      const bx = -200;
      const bz = 200;
      addEnterableBuilding({
        x: bx,
        z: bz - 2,
        w: 22,
        d: 32,
        totalH: 12.5,
        facing: '+z',
        doorW: 3.4,
        doorH: 3.6,
        doorKind: 'door',
        doorColorHex: 0x5c3a21,
        wallColor: new THREE.Color(0xede2ce),
        trimColor: new THREE.Color(0xc29b61),
        awningColor: new THREE.Color(0x9a3412),
        theme: 'church',
      });
      // Twin Front Belltowers + Glowing Rose Window + Crosses!
      for (const side of [-10.5, 10.5]) {
        shellStuccoBoxes.push({ x: bx + side, y: 11.5, z: bz + 12, w: 6.4, h: 23, d: 6.4, color: new THREE.Color(0xeadbc5) });
        cylColumns.push({ x: bx + side, y: 24.8, z: bz + 12, rTop: 0.4, rBot: 3.4, h: 3.8, color: new THREE.Color(0x9a3412) });
        registerCollider({ minX: bx + side - 3.2, maxX: bx + side + 3.2, minZ: bz + 8.8, maxZ: bz + 15.2, roofY: 25 });
      }
      emissiveBoxes.push({ x: bx, y: 8.8, z: bz + 14.1, w: 3.4, h: 3.4, d: 0.25, color: new THREE.Color(0xf59e0b) });
      // Destructible Coral-Stone Courtyard Wall & Gate!
      addSegmentedDestructibleWall(bx - 21, bz + 22.5, bx - 3.2, bz + 22.5, 1.95, 0.42, 0xd6c7b2, 'stone_wall');
      addSegmentedDestructibleWall(bx + 3.2, bz + 22.5, bx + 21, bz + 22.5, 1.95, 0.42, 0xd6c7b2, 'stone_wall');
      registerDestructibleBox(
        'door',
        { x: bx, y: 1.05, z: bz + 22.5, w: 6.2, h: 2.1, d: 0.18, rotY: 0, color: new THREE.Color(0x27272a) },
        'woodDoor',
      );
    }

    // ==========================================================================
    // 8. (40, -200) — LEONIDA TRAUMA & EMERGENCY MEDICAL CENTER
    // Modernist stepped white hospital wings, Red-Cross ER Canopy & blow-open Emergency Doors!
    // ==========================================================================
    {
      const bx = 40;
      const bz = -200;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 36,
        d: 32,
        totalH: 28,
        facing: '-x',
        doorW: 3.6,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xf1f5f9),
        trimColor: new THREE.Color(0xcbd5e1),
        awningColor: new THREE.Color(0xdc2626),
        theme: 'hospital',
      });
      // Glowing Red Medical Cross on Tower Facade!
      emissiveBoxes.push(
        { x: bx - 18.2, y: 21, z: bz, w: 0.3, h: 5.4, d: 1.6, color: new THREE.Color(0xef4444) },
        { x: bx - 18.2, y: 21, z: bz, w: 0.3, h: 1.6, d: 5.4, color: new THREE.Color(0xef4444) },
      );
      addUpperPhysicsTowerBox(bx, 4.65, 28, bz, 36, 32);
    }

    // ==========================================================================
    // 9. (120, 120) — VICE EXOTIC & HEAVY MOTORS GLASS SHOWROOM & SERVICE BAYS
    // ==========================================================================
    {
      const bx = 120;
      const bz = 120;
      addEnterableBuilding({
        x: bx,
        z: bz - 4,
        w: 36,
        d: 24,
        totalH: 7.4,
        facing: '+z',
        doorOffset: -7,
        doorW: 3.6,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xe2e8f0),
        trimColor: new THREE.Color(0x0f172a),
        awningColor: new THREE.Color(0xe11d48),
        theme: 'chop_shop',
      });
      emissiveBoxes.push({ x: bx, y: 6.8, z: bz + 8.2, w: 28, h: 0.55, d: 0.25, color: new THREE.Color(0xf43f5e) });
    }

    // ==========================================================================
    // 9b. (120, 40) — EXPLORABLE 2-STORY LEONIDA CITY HALL & ROTUNDA CLOCK TOWER
    // ==========================================================================
    buildCityHallLandmark(
      scene,
      physicsWorld,
      texLoader,
      registerCollider,
      destructibles,
      registerInterior,
    );

    // ==========================================================================
    // 10. STREET-LEVEL URBAN CLUTTER: UTILITY POLES + OVERHEAD POWER WIRES,
    // CONCRETE JERSEY BARRIERS, STEEL BOLLARDS, MAILBOXES & ROOF WATER TOWERS!
    // ==========================================================================
    // Wooden Utility Poles & Overhead Power Lines along Southside Hood & Industrial Streets!
    const poleRowsZ = [-240, -160, 160, 240, 320, 400];
    for (const pz of poleRowsZ) {
      let prevPole: [number, number, number] | null = null;
      for (let px = -620; px <= -140; px += 48) {
        const poleX = px;
        const poleZ = pz + 12.6;
        // Creosote timber pole + crossarm
        cylColumns.push({ x: poleX, y: 4.8, z: poleZ, rTop: 0.13, rBot: 0.19, h: 9.6, color: new THREE.Color(0x4a3828) });
        interiorFurnitureBoxes.push({ x: poleX, y: 9.1, z: poleZ, w: 0.18, h: 0.18, d: 2.2, color: new THREE.Color(0x5c4632) });
        if (prevPole) {
          for (const wireOffZ of [-0.85, 0.85]) {
            powerWireCyls.push({
              x1: prevPole[0],
              y1: 9.15,
              z1: prevPole[2] + wireOffZ,
              x2: poleX,
              y2: 9.15,
              z2: poleZ + wireOffZ,
            });
          }
        }
        prevPole = [poleX, 9.15, poleZ];
      }
    }

    // Sidewalk Fire Hydrants, Blue Mailboxes, Newspaper Vending Boxes & Concrete Jersey Barriers!
    const streetDetailAves = [-320, -240, -160, -80, 0, 80, 160, 240];
    for (const ax of streetDetailAves) {
      for (let sz = -440; sz <= 440; sz += 64) {
        if (Math.abs(sz % 80) < 18) continue;
        const curbX = ax + (sz % 128 === 0 ? 13.4 : -13.4);
        // Iconic Yellow/Red Cast-Iron Fire Hydrant
        cylColumns.push({ x: curbX, y: 0.42, z: sz, rTop: 0.16, rBot: 0.20, h: 0.84, color: new THREE.Color(0xdc2626) });
        // Blue US Postal Drop Box & Red/Yellow Newspaper Vending Dispenser near intersections
        if (Math.abs((sz + 24) % 160) < 28) {
          interiorMetalBoxes.push(
            { x: curbX, y: 0.58, z: sz + 4.2, w: 0.56, h: 1.16, d: 0.56, color: new THREE.Color(0x1d4ed8) },
            { x: curbX, y: 0.48, z: sz + 5.1, w: 0.46, h: 0.96, d: 0.44, color: new THREE.Color(0xeab308) },
          );
        }
      }
    }

    // Concrete Jersey Roadwork Barriers & Yellow Steel Bollards at Industrial & Port Intersections!
    const barrierSpots: Array<[number, number, number]> = [
      [-172, -88, 0.3],
      [-176, -86, 0.25],
      [-252, -168, -0.2],
      [-132, 168, 0.4],
      [-52, 248, -0.35],
    ];
    for (const [jx, jz, rot] of barrierSpots) {
      registerDestructibleBox(
        'cinder_wall',
        { x: jx, y: 0.48, z: jz, w: 3.2, h: 0.96, d: 0.58, rotY: rot, color: new THREE.Color(0xd6d3cd) },
        'stoneWall',
      );
    }

    // ==========================================================================
    // 11. DAYTIME 3D COMMERCIAL STOREFRONT SIGNBOARDS + ELEVATED SKYBRIDGES!
    // ==========================================================================
    const addCommercialSign3D = (
      sx: number,
      sy: number,
      sz: number,
      sw: number,
      sh: number,
      rotY: number,
      title: string,
      subtitle: string,
      bgHex: string,
      accentHex: string,
    ) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 160;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 512, 160);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 496, 144);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, 256, 78);
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 24px Arial, sans-serif';
      ctx.fillText(subtitle, 256, 122);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(sw, sh, 0.24),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.18 }),
      );
      signMesh.position.set(sx, sy, sz);
      signMesh.rotation.y = rotY;
      scene.add(signMesh);

      // Steel outrigger mounting brackets behind sign
      interiorMetalBoxes.push({ x: sx, y: sy, z: sz, w: sw + 0.25, h: 0.18, d: 0.42, rotY, color: new THREE.Color(0x334155) });
    };

    addCommercialSign3D(20.4, 13.8, 40, 14, 2.2, -Math.PI / 2, 'LEONIDA TRUST BANK', 'BULLION & FEDERAL RESERVES', '#1c1917', '#eab308');
    addCommercialSign3D(22.2, 6.2, -40, 11, 1.8, -Math.PI / 2, 'SOLARIS TOWER', 'LUXURY SKY RESIDENCES', '#0f172a', '#38bdf8');
    addCommercialSign3D(100.2, 6.8, -40, 12, 1.9, -Math.PI / 2, 'THE ATLANTIS ARCH', 'BRICKELL SKY-COURT PLAZA', '#0c4a6e', '#7dd3fc');
    addCommercialSign3D(-124, 11.4, -33.6, 14, 2.0, 0, 'METRO POLICE HQ', '1ST PRECINCT & MOTOR POOL', '#172554', '#60a5fa');
    addCommercialSign3D(182.2, 8.6, 40, 13, 2.2, -Math.PI / 2, 'CLUB BABYLON', 'CINEMA PALACE & LOUNGE', '#4c0519', '#2dd4bf');
    addCommercialSign3D(-284, 6.2, -98.5, 13, 1.9, 0, 'LEONIDA POWER CO.', 'TURBINE & COOLING UNIT 04', '#1e293b', '#f59e0b');
    addCommercialSign3D(21.4, 7.2, -200, 13, 2.0, -Math.PI / 2, 'TRAUMA MEDICAL', '24H EMERGENCY & HELIPORT', '#f8fafc', '#dc2626');
    addCommercialSign3D(120, 6.2, 128.4, 15, 2.1, 0, 'VICE EXOTIC MOTORS', 'SUPERCAR & TRUCK SHOWROOM', '#0f172a', '#f43f5e');

    // Elevated Steel-and-Glass Daytime Pedestrian Skybridges across Downtown Avenues (`minY: 26.5`!)
    const skyBridges: Array<[number, number, number, boolean]> = [
      [0, 29.0, -120, true],   // Spans E-W across x = 0 avenue between (-40,-120) and (40,-120)
      [80, 32.0, -40, true],   // Spans E-W across x = 80 avenue between Solaris (40,-40) & Atlantis (120,-40)!
      [40, 27.5, -120, false], // Spans N-S across z = -120 avenue
    ];
    for (const [sbx, sby, sbz, spanAlongX] of skyBridges) {
      const bw = spanAlongX ? 46 : 5.8;
      const bd = spanAlongX ? 5.8 : 46;
      // Structural steel deck & roof chords + glazed skywalk corridor
      interiorMetalBoxes.push(
        { x: sbx, y: sby - 2.1, z: sbz, w: bw, h: 0.65, d: bd, color: new THREE.Color(0x334155) },
        { x: sbx, y: sby + 2.1, z: sbz, w: bw, h: 0.55, d: bd, color: new THREE.Color(0x475569) },
      );
      shellGlassBoxes.push({ x: sbx, y: sby, z: sbz, w: bw - 0.4, h: 3.6, d: bd - 0.4, color: new THREE.Color(0x9ac4d8) });
      registerCollider({
        minX: sbx - bw * 0.5,
        maxX: sbx + bw * 0.5,
        minZ: sbz - bd * 0.5,
        maxZ: sbz + bd * 0.5,
        minY: sby - 2.4,
        roofY: sby + 2.4,
      });
    }

    // ==========================================================================
    // 12. 80001.PNG DAYTIME MEGACITY STREET-CANYON DENSITY LAYERS!
    //   A) 3D Raised Concrete Sidewalks + Granite Curbs + Steel Curb Bollards
    //   B) Elevated Daytime Transit Skyway Guideway + Station + Gliding Skyway Trains
    //   C) Projecting Vertical Blade Signs + Giant 3D Tower Graphic Billboards
    //   D) Sidewalk Noodle/Café Counters, Barstools, Drink Vending Machines & Crates
    //   E) 14 Detailed 3D Quad-Rotor City Camera & Delivery Drones + Overhead Cables
    // ==========================================================================

    // A) Corner Stainless Steel Pedestrian Curb Bollards sitting directly on the gritty 2048x2048 Expansion-Joint Sidewalks
    // (Preserves 100% of `createWorldSpaceRoadMaterial`'s 2K stone pores, paver joints, gutter grime & building AO shadows!)
    for (let sbx = -280; sbx <= 280; sbx += 80) {
      for (let sbz = -360; sbz <= 360; sbz += 80) {
        if (isReservedCorridorBlock(sbx, sbz)) continue;
        for (const cxS of [-25.2, 25.2]) {
          for (const czS of [-25.2, 25.2]) {
            cylColumns.push({
              x: sbx + cxS,
              y: 0.46,
              z: sbz + czS,
              rTop: 0.11,
              rBot: 0.12,
              h: 0.9,
              color: new THREE.Color(0x2d333b),
            });
          }
        }
      }
    }

    // B) Elevated Daytime Metromover / Maglev-Style Transit Skyway Guideway (`y = 11.4m`) + Animated Trains!
    const skywayX = -15.6; // Runs cleanly along west curb of Spawn Avenue x = 0!
    const skywayZ = -64.4; // Runs E-W along south curb of z = -80 Avenue!
    // N-S Guideway Beam (`z = -360 .. +360`)
    twistedPlates.push({ x: skywayX, y: 11.35, z: 0, w: 4.4, h: 1.15, d: 720, color: new THREE.Color(0xd6d3cd) });
    interiorMetalBoxes.push(
      { x: skywayX - 1.95, y: 12.15, z: 0, w: 0.22, h: 0.65, d: 720, color: new THREE.Color(0x475569) },
      { x: skywayX + 1.95, y: 12.15, z: 0, w: 0.22, h: 0.65, d: 720, color: new THREE.Color(0x475569) },
      { x: skywayX, y: 11.98, z: 0, w: 0.55, h: 0.16, d: 720, color: new THREE.Color(0x0284c7) }, // Maglev stator rail!
    );
    registerCollider({ minX: skywayX - 2.2, maxX: skywayX + 2.2, minZ: -360, maxZ: 360, minY: 10.6, roofY: 12.0 });

    for (let pz = -340; pz <= 340; pz += 40) {
      if (Math.abs(pz % 80) < 15) continue; // Keep avenue intersections clear!
      cylColumns.push({ x: skywayX, y: 5.4, z: pz, rTop: 0.68, rBot: 0.82, h: 10.8, color: new THREE.Color(0xbab5ac) });
      twistedPlates.push({ x: skywayX, y: 10.55, z: pz, w: 4.8, h: 0.65, d: 1.8, color: new THREE.Color(0xc5c0b7) });
    }

    // Glazed Elevated Downtown Skyway Station right near Spawn (`x = -15.6, z = 40`)!
    twistedPlates.push({ x: skywayX - 3.6, y: 11.85, z: 40, w: 3.4, h: 0.45, d: 26, color: new THREE.Color(0xe2e8f0) });
    shellGlassBoxes.push({ x: skywayX - 1.8, y: 15.1, z: 40, w: 8.6, h: 0.35, d: 26, color: new THREE.Color(0x7dd3fc) });
    for (const stZ of [29, 40, 51]) {
      interiorMetalBoxes.push({ x: skywayX - 5.1, y: 13.5, z: stZ, w: 0.28, h: 3.2, d: 0.28, color: new THREE.Color(0x334155) });
    }

    // E-W Higher-Tier Skyway Guideway (`y = 15.6m`, `x = -260 .. +260` along `z = -64.4`)
    twistedPlates.push({ x: 0, y: 15.55, z: skywayZ, w: 520, h: 1.15, d: 4.4, color: new THREE.Color(0xd6d3cd) });
    interiorMetalBoxes.push({ x: 0, y: 16.18, z: skywayZ, w: 520, h: 0.16, d: 0.55, color: new THREE.Color(0x0284c7) });
    registerCollider({ minX: -260, maxX: 260, minZ: skywayZ - 2.2, maxZ: skywayZ + 2.2, minY: 14.8, roofY: 16.2 });
    for (let px = -220; px <= 220; px += 44) {
      if (Math.abs(px % 80) < 16) continue;
      cylColumns.push({ x: px, y: 7.5, z: skywayZ, rTop: 0.68, rBot: 0.84, h: 15.0, color: new THREE.Color(0xbab5ac) });
    }

    // Spawn 4 Sleek Daytime Articulated Skyway Maglev Transit Trains!
    const trainBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      metalness: 0.35,
      roughness: 0.14,
      clearcoat: 1.0,
    });
    const trainGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.2,
      roughness: 0.05,
      clearcoat: 1.0,
    });
    const trainStripeMat = new THREE.MeshBasicMaterial({ color: 0x0284c7 });

    const buildSkywayTrainGroup = (): THREE.Group => {
      const tg = new THREE.Group();
      for (const carOffZ of [-6.8, 6.8]) {
        const shell = new THREE.Mesh(new THREE.BoxGeometry(2.95, 2.75, 12.4), trainBodyMat);
        shell.position.set(0, 1.55, carOffZ);
        shell.castShadow = true;
        const winBand = new THREE.Mesh(new THREE.BoxGeometry(3.02, 1.05, 11.2), trainGlassMat);
        winBand.position.set(0, 1.85, carOffZ);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.22, 12.42), trainStripeMat);
        stripe.position.set(0, 1.12, carOffZ);
        tg.add(shell, winBand, stripe);
      }
      const bellow = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 2.35, 1.4),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 }),
      );
      bellow.position.set(0, 1.5, 0);
      tg.add(bellow);
      scene.add(tg);
      return tg;
    };

    skywayTrains.push(
      { mesh: buildSkywayTrainGroup(), axis: 'z', fixedCoord: skywayX, minRange: -340, maxRange: 340, pos: -40, dir: 1, speed: 24, y: 12.02 },
      { mesh: buildSkywayTrainGroup(), axis: 'z', fixedCoord: skywayX, minRange: -340, maxRange: 340, pos: 180, dir: -1, speed: 22, y: 12.02 },
      { mesh: buildSkywayTrainGroup(), axis: 'x', fixedCoord: skywayZ, minRange: -240, maxRange: 240, pos: -60, dir: 1, speed: 25, y: 16.22 },
      { mesh: buildSkywayTrainGroup(), axis: 'x', fixedCoord: skywayZ, minRange: -240, maxRange: 240, pos: 130, dir: -1, speed: 23, y: 16.22 },
    );

    // C) Projecting Vertical Street-Canyon Blade Signs & Giant Framed Tower Graphic Billboards!
    const addVerticalBladeSign = (
      bx: number,
      by: number,
      bz: number,
      bw: number,
      bh: number,
      rotY: number,
      word: string,
      bgHex: string,
      accentHex: string,
    ) => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 512;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 160, 512);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 144, 496);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px Arial, sans-serif';
      ctx.textAlign = 'center';
      const chars = word.split('');
      const stepY = Math.min(54, 430 / Math.max(1, chars.length));
      const startY = 256 - ((chars.length - 1) * stepY) * 0.5 + 14;
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, 80, startY + idx * stepY);
      });
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(bw, bh, 0.28),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.28, metalness: 0.2 }),
      );
      m.position.set(bx, by, bz);
      m.rotation.y = rotY;
      scene.add(m);
      interiorMetalBoxes.push(
        { x: bx, y: by + bh * 0.36, z: bz, w: bw + 0.8, h: 0.16, d: 0.16, rotY, color: new THREE.Color(0x334155) },
        { x: bx, y: by - bh * 0.36, z: bz, w: bw + 0.8, h: 0.16, d: 0.16, rotY, color: new THREE.Color(0x334155) },
      );
    };

    // Vertical projecting blade signs lining Spawn Canyon (x = 0) & Midtown!
    addVerticalBladeSign(19.2, 9.5, 22, 1.65, 7.2, 0, 'TRUST', '#1c1917', '#eab308');
    addVerticalBladeSign(21.2, 11.5, -24, 1.7, 8.2, 0, 'SOLARIS', '#0f172a', '#38bdf8');
    addVerticalBladeSign(-20.8, 9.2, -26, 1.65, 7.4, 0, 'RAMEN', '#7f1d1d', '#fde047');
    addVerticalBladeSign(-19.8, 10.0, 24, 1.65, 7.2, 0, 'PARKING', '#1e3a8a', '#f8fafc');
    addVerticalBladeSign(99.5, 12.0, -24, 1.75, 8.6, 0, 'ATLANTIS', '#0c4a6e', '#2dd4bf');
    addVerticalBladeSign(181.5, 11.0, 24, 1.75, 8.2, 0, 'BABYLON', '#4c0519', '#f43f5e');
    addVerticalBladeSign(21.0, 9.8, 104, 1.65, 7.4, 0, 'HOTEL', '#134e4a', '#5eead4');
    addVerticalBladeSign(-21.0, 9.5, -104, 1.65, 7.2, 0, 'EXPRESS', '#991b1b', '#fef08a');

    // High-Altitude Megatower 3D Framed Daylight Advertising Billboards (`80001.png` tower billboards!)
    addCommercialSign3D(-20.2, 24.5, 40, 15, 5.2, Math.PI / 2, 'FLY LEONIDA AIR', 'NONSTOP KEYS & STAR ISLAND', '#0369a1', '#fde047');
    addCommercialSign3D(22.6, 28.0, -40, 16, 5.6, -Math.PI / 2, 'HYPERCAR GT-R', 'VICE EXOTIC SHOWROOM', '#be123c', '#f8fafc');
    addCommercialSign3D(-20.8, 22.0, -40, 14, 4.8, Math.PI / 2, ' GOLDEN BAO & NOODLE', 'DOWNTOWN BRICKELL ALLEY', '#7c2d12', '#fbbf24');
    addCommercialSign3D(99.8, 34.0, -40, 17, 5.8, -Math.PI / 2, 'OCEAN DR RESORT', 'DAYLIGHT BEACH CLUB', '#0f766e', '#99f6e4');

    // D) Street-Level Storefront Clutter: Sidewalk Noodle/Espresso Bars with Stools, Vending Machines & Crates!
    const streetShopSpots: Array<[number, number, number]> = [
      [-21.2, -32, 1],
      [-21.2, -48, 1],
      [21.8, -28, -1],
      [21.8, 56, -1],
      [98.5, -28, -1],
      [-98.5, 28, 1],
    ];
    for (const [sx, sz, dirX] of streetShopSpots) {
      // Wood walk-up noodle/coffee counter + 3 red/slate barstools + sunlit drink vending machine!
      interiorFurnitureBoxes.push({ x: sx, y: 0.68, z: sz, w: 0.95, h: 1.08, d: 3.8, color: new THREE.Color(0x78350f) });
      for (const stOff of [-1.2, 0, 1.2]) {
        cylColumns.push({ x: sx + dirX * 0.85, y: 0.48, z: sz + stOff, rTop: 0.22, rBot: 0.16, h: 0.68, color: new THREE.Color(0xdc2626) });
      }
      interiorMetalBoxes.push({ x: sx, y: 1.15, z: sz + 2.8, w: 0.88, h: 2.05, d: 1.15, color: new THREE.Color(0x0284c7) });
      emissiveBoxes.push({ x: sx + dirX * 0.45, y: 1.25, z: sz + 2.8, w: 0.06, h: 1.35, d: 0.85, color: new THREE.Color(0xe0f2fe) });
    }

    // Overhead Cross-Street Catenary Cables spanning Downtown Alleys & Side Streets!
    for (const cz of [-150, -95, -25, 32, 95, 155]) {
      powerWireCyls.push({ x1: -20.5, y1: 13.8, z1: cz, x2: 20.5, y2: 14.4, z2: cz + 3 });
    }

    // E) 14 Detailed 3D Quad-Rotor City Camera & Delivery Drones (`80001.png` foreground drone in crisp daylight!)
    const droneBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.72 });
    const droneShroudMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.65 });
    const droneLensMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const shroudGeo = new THREE.TorusGeometry(0.46, 0.055, 6, 16);
    shroudGeo.rotateX(Math.PI / 2);
    const bladeGeo = new THREE.BoxGeometry(0.76, 0.025, 0.09);

    for (let d = 0; d < 14; d++) {
      const dg = new THREE.Group();
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.34, 1.15), droneBodyMat);
      const pod = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), droneLensMat);
      pod.position.set(0, -0.22, 0.28);
      dg.add(core, pod);

      // Cargo parcel slung underneath half of the drones!
      if (d % 2 === 0) {
        const parcel = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.38, 0.56),
          new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.75 }),
        );
        parcel.position.set(0, -0.36, -0.1);
        dg.add(parcel);
      }

      const rotors: THREE.Object3D[] = [];
      for (const ax of [-0.72, 0.72]) {
        for (const az of [-0.72, 0.72]) {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.09), droneBodyMat);
          arm.position.set(ax * 0.5, 0.06, az * 0.5);
          arm.rotation.y = Math.atan2(ax, az);
          const shroud = new THREE.Mesh(shroudGeo, droneShroudMat);
          shroud.position.set(ax, 0.1, az);
          const blade = new THREE.Mesh(bladeGeo, droneBodyMat);
          blade.position.set(ax, 0.11, az);
          dg.add(arm, shroud, blade);
          rotors.push(blade);
        }
      }
      scene.add(dg);
      cityDrones.push({
        mesh: dg,
        rotors,
        centerX: ((d % 4) - 1.5) * 85,
        centerZ: (Math.floor(d / 4) - 1.2) * 95,
        radiusX: 28 + (d % 3) * 18,
        radiusZ: 34 + ((d + 1) % 3) * 20,
        baseY: 14.5 + (d % 5) * 6.5,
        phase: (d / 14) * Math.PI * 2,
        speed: 0.32 + (d % 4) * 0.07,
      });
    }
  };

  const flushBatches = () => {
    const buildBoxInst = (items: BoxEntry[], mat: THREE.Material, castShadow = true): THREE.InstancedMesh | null => {
      if (items.length === 0) return null;
      const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
      inst.frustumCulled = false;
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      const white = new THREE.Color(0xffffff);
      items.forEach((it, idx) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY ?? 0, it.rotZ ?? 0);
        dummy.scale.set(it.w, it.h, it.d);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        inst.setColorAt(idx, it.color ?? white);
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      scene.add(inst);
      return inst;
    };

    buildBoxInst(shellStuccoBoxes, createArtDecoStuccoMaterial(texLoader), true);
    buildBoxInst(shellStoneBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
    buildBoxInst(shellGlassBoxes, createUltraHDGlassTowerMaterial(texLoader), true);
    buildBoxInst(twistedPlates, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
    buildBoxInst(
      interiorFloorBoxes,
      createMarbleFloorMaterial('#eae5db', '#9f998e', 1.1),
      false,
    );
    buildBoxInst(
      interiorFurnitureBoxes,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.12 }),
      true,
    );
    buildBoxInst(
      interiorMetalBoxes,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.72 }),
      true,
    );
    buildBoxInst(
      emissiveBoxes,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      false,
    );

    woodDoorHolder.inst = buildBoxInst(woodDoorBoxes, createPaneledDoorMaterial(), true);
    glassDoorHolder.inst = buildBoxInst(glassDoorBoxes, createCommercialGlassDoorMaterial(), false);
    rollupDoorHolder.inst = buildBoxInst(rollupDoorBoxes, createSteelRollupBayMaterial(), true);
    stoneWallHolder.inst = buildBoxInst(
      destructibleStoneWallBoxes,
      createWeatheredConcreteMaterial(texLoader, 0xffffff),
      true,
    );

    if (cylColumns.length > 0) {
      const colGeo = new THREE.CylinderGeometry(0.92, 1.0, 1, 18);
      const colInst = new THREE.InstancedMesh(colGeo, createWeatheredConcreteMaterial(texLoader, 0xffffff), cylColumns.length);
      colInst.frustumCulled = false;
      colInst.castShadow = true;
      colInst.receiveShadow = true;
      cylColumns.forEach((cc, idx) => {
        dummy.position.set(cc.x, cc.y, cc.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(cc.rBot, cc.h, cc.rBot);
        dummy.updateMatrix();
        colInst.setMatrixAt(idx, dummy.matrix);
        colInst.setColorAt(idx, cc.color);
      });
      if (colInst.instanceColor) colInst.instanceColor.needsUpdate = true;
      scene.add(colInst);
    }

    if (powerWireCyls.length > 0) {
      const wireGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 5);
      const wireMat = new THREE.MeshBasicMaterial({ color: 0x18191c });
      const wireInst = new THREE.InstancedMesh(wireGeo, wireMat, powerWireCyls.length);
      wireInst.frustumCulled = false;
      const up = new THREE.Vector3(0, 1, 0);
      const p1 = new THREE.Vector3();
      const p2 = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const q = new THREE.Quaternion();
      powerWireCyls.forEach((w, idx) => {
        p1.set(w.x1, w.y1, w.z1);
        p2.set(w.x2, w.y2, w.z2);
        dir.subVectors(p2, p1);
        const len = dir.length();
        q.setFromUnitVectors(up, dir.normalize());
        dummy.position.copy(p1).lerp(p2, 0.5);
        dummy.quaternion.copy(q);
        dummy.scale.set(1, len, 1);
        dummy.updateMatrix();
        wireInst.setMatrixAt(idx, dummy.matrix);
      });
      scene.add(wireInst);
    }

    if (aoQuads.length > 0) {
      const aoGeo = new THREE.PlaneGeometry(1, 1);
      aoGeo.rotateX(-Math.PI / 2);
      const aoMat = createGroundContactShadowMaterial('building');
      aoMat.polygonOffset = true;
      aoMat.polygonOffsetFactor = -3;
      aoMat.polygonOffsetUnits = -3;
      const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, aoQuads.length);
      aoInst.frustumCulled = false;
      aoQuads.forEach(([ax, az, aw, ad], idx) => {
        dummy.position.set(ax, 0.086, az);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(aw, 1, ad);
        dummy.updateMatrix();
        aoInst.setMatrixAt(idx, dummy.matrix);
      });
      scene.add(aoInst);
    }

    return { skywayTrains, cityDrones };
  };

  return {
    addEnterableBuilding,
    registerDestructibleBox,
    buildSignatureLandmarksAndStreetDetails,
    flushBatches,
  };
}
