import { createStorefrontGlass } from './storefront';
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
  elevatorRoofY?: number;
  elevatorRoofX?: number;
  elevatorRoofZ?: number;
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
  const displayWindows: BoxEntry[] = [];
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
    hasElevator = false,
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

    // Overhead warm/cool interior ceiling light panels + 3D dropped fixture frames & ceiling beams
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
        addFurn(lx, ceilY - 0.08, lz, 2.45, 0.12, 1.05, 0x334155, true, false);
        addLight(lx, ceilY - 0.15, lz, 2.2, 0.08, 0.85, lightHex);
      }
    }
    // 3D Exposed Ceiling Coffer Beams, Interior Baseboard Wainscoting & Structural Columns in Large Halls
    const trimTone = theme === 'club' ? 0x1e293b : theme === 'hood_house' ? 0x4a3728 : 0x78716c;
    addFurn(0, 0.35, -innerD * 0.485, innerW - 0.3, 0.7, 0.08, trimTone, false, false);
    addFurn(-innerW * 0.485, 0.35, 0, 0.08, 0.7, innerD - 0.3, trimTone, false, false);
    addFurn(innerW * 0.485, 0.35, 0, 0.08, 0.7, innerD - 0.3, trimTone, false, false);
    for (const bz of [-innerD * 0.25, 0, innerD * 0.25]) {
      addFurn(0, ceilY - 0.12, bz, innerW - 0.2, 0.22, 0.28, trimTone, false, false);
    }
    if (innerW >= 18 && innerD >= 16) {
      for (const cxOff of [-innerW * 0.28, innerW * 0.28]) {
        const [wx, wz] = toWorld(cxOff, 0);
        cylColumns.push({
          x: wx,
          y: ceilY * 0.5,
          z: wz,
          rTop: 0.28,
          rBot: 0.32,
          h: ceilY,
          color: new THREE.Color(theme === 'club' ? 0x1e293b : 0xe7e2d8),
        });
      }
    }

    switch (theme) {
      case 'bank': {
        // Polished marble teller counter + individual teller glass dividers + monitors + velvet queue stanchions!
        addFurn(0, 0.58, -innerD * 0.08, innerW * 0.68, 1.15, 1.15, 0xd6cfc2, false, true);
        addFurn(0, 1.18, -innerD * 0.08, innerW * 0.70, 0.08, 1.28, 0xf5f2eb, false, false);
        addFurn(0, 1.52, -innerD * 0.08, innerW * 0.66, 0.62, 0.08, 0xcbd5e1, true, false);
        for (const tx of [-innerW * 0.22, 0, innerW * 0.22]) {
          addFurn(tx, 1.52, -innerD * 0.08, 0.1, 0.66, 0.45, 0xb45309, true, false); // Brass teller dividers
          addFurn(tx, 1.34, -innerD * 0.12, 0.48, 0.32, 0.08, 0x1e293b, true, false); // Teller monitor
          addFurn(tx, 0.48, -innerD * 0.20, 0.55, 0.92, 0.55, 0x292524, false, false); // Teller chair
        }
        // Velvet rope queue stanchions in front of counter
        for (const sx of [-3.2, 0, 3.2]) {
          addFurn(sx, 0.48, innerD * 0.16, 0.12, 0.96, 0.12, 0xd97706, true, false);
        }
        addFurn(0, 0.82, innerD * 0.16, 6.4, 0.07, 0.07, 0x991b1b, false, false);
        // 3D Circular Stainless Bank Vault Door + Spoke Handle + Hinge Bars + Safety Deposit Grid + Bullion!
        addFurn(0, 1.68, -innerD * 0.43, 3.6, 3.25, 0.55, 0x64748b, true, false);
        addFurn(0, 1.68, -innerD * 0.40, 2.55, 2.55, 0.32, 0xcbd5e1, true, false);
        addFurn(0, 1.68, -innerD * 0.37, 1.1, 0.12, 0.16, 0xeab308, true, false);
        addFurn(0, 1.68, -innerD * 0.37, 0.12, 1.1, 0.16, 0xeab308, true, false);
        addFurn(1.45, 1.68, -innerD * 0.39, 0.22, 2.6, 0.28, 0x475569, true, false);
        addFurn(-3.2, 0.55, -innerD * 0.36, 1.6, 0.95, 1.1, 0xfacc15, true, false);
        addFurn(3.2, 0.55, -innerD * 0.36, 1.6, 0.95, 1.1, 0xfacc15, true, false);
        // Side executive loan desk + chairs
        addFurn(-innerW * 0.36, 0.42, innerD * 0.22, 1.8, 0.82, 1.0, 0x573b26, false, false);
        addLight(0, 2.9, -innerD * 0.38, 2.8, 0.22, 0.22, 0xfef08a);
        break;
      }
      case 'bodega': {
        // Checkout counter + conveyor + POS register + dual stocked grocery aisles + colorful shelves + ATM!
        addFurn(-innerW * 0.32, 0.55, innerD * 0.14, 1.2, 1.1, 3.6, 0x7c2d12, false, true);
        addFurn(-innerW * 0.32, 1.14, innerD * 0.14, 1.28, 0.06, 3.68, 0x1e293b, true, false);
        addLight(-innerW * 0.32, 1.32, innerD * 0.04, 0.46, 0.36, 0.42, 0x38bdf8); // POS screen
        for (const gx of [0.0, innerW * 0.26]) {
          addFurn(gx, 0.95, -0.2, 0.95, 1.9, innerD * 0.46, 0x334155, true, true);
          addFurn(gx, 0.65, -0.2, 1.04, 0.28, innerD * 0.44, 0xdc2626, false, false);
          addFurn(gx, 1.25, -0.2, 1.04, 0.28, innerD * 0.44, 0xeab308, false, false);
          addFurn(gx, 1.72, -0.2, 1.04, 0.24, innerD * 0.44, 0x16a34a, false, false);
        }
        // ATM kiosk near front corner + rear illuminated cold beverage fridge wall
        addFurn(innerW * 0.38, 0.85, innerD * 0.28, 0.78, 1.7, 0.78, 0x1e3a8a, true, false);
        addLight(innerW * 0.35, 1.18, innerD * 0.28, 0.08, 0.36, 0.42, 0x34d399);
        addFurn(0, 1.18, -innerD * 0.42, innerW * 0.72, 2.36, 0.85, 0x1e293b, true, false);
        addLight(0, 1.2, -innerD * 0.37, innerW * 0.66, 1.9, 0.08, 0x7dd3fc);
        break;
      }
      case 'chop_shop': {
        // 3D Hydraulic Vehicle Lift Posts + Overhead Crossbeam + Steel Wheel Ramps + Tool Chests + Tire Racks!
        addFurn(-2.4, 1.55, -0.5, 0.38, 3.1, 0.38, 0xdc2626, true, false);
        addFurn(2.4, 1.55, -0.5, 0.38, 3.1, 0.38, 0xdc2626, true, false);
        addFurn(0, 3.05, -0.5, 5.2, 0.24, 0.32, 0xdc2626, true, false);
        addFurn(-1.25, 0.14, -0.5, 0.62, 0.14, 4.4, 0x64748b, true, false);
        addFurn(1.25, 0.14, -0.5, 0.62, 0.14, 4.4, 0x64748b, true, false);
        addFurn(-innerW * 0.38, 0.62, -innerD * 0.26, 1.1, 1.24, 3.4, 0xb91c1c, true, true);
        addFurn(-innerW * 0.44, 1.85, -innerD * 0.26, 0.12, 1.1, 3.2, 0x334155, true, false); // Pegboard tool wall
        addFurn(innerW * 0.36, 0.52, -innerD * 0.25, 1.2, 1.04, 3.6, 0x475569, true, true);
        addLight(innerW * 0.36, 1.32, -innerD * 0.25, 0.45, 0.34, 0.55, 0x38bdf8); // Diagnostic scope
        // Stacked tires in corner
        for (let ty = 0.2; ty <= 1.2; ty += 0.32) {
          addFurn(innerW * 0.38, ty, innerD * 0.26, 0.86, 0.28, 0.86, 0x18181b, false, false);
        }
        break;
      }
      case 'precinct': {
        // Raised Desk Sergeant Podium + Duty Monitors + Detective Bullpen Desks/Chairs + Full Iron Holding Cell!
        addFurn(0, 0.64, innerD * 0.08, innerW * 0.52, 1.28, 1.2, 0x475569, false, true);
        addFurn(0, 1.32, innerD * 0.08, innerW * 0.54, 0.08, 1.32, 0x1e293b, false, false);
        addLight(-0.9, 1.52, innerD * 0.05, 0.52, 0.34, 0.08, 0x38bdf8);
        addLight(0.9, 1.52, innerD * 0.05, 0.52, 0.34, 0.08, 0x38bdf8);
        for (const dx of [-innerW * 0.28, innerW * 0.28]) {
          addFurn(dx, 0.42, -innerD * 0.10, 2.2, 0.82, 1.3, 0x94a3b8, false, false);
          addFurn(dx, 0.48, -innerD * 0.18, 0.58, 0.92, 0.58, 0x1e293b, false, false);
          addLight(dx, 1.0, -innerD * 0.10, 0.46, 0.3, 0.08, 0x93c5fd);
        }
        // Holding cell vertical bars + horizontal transom rail + cell steel bunk
        addFurn(0, 2.95, -innerD * 0.30, innerW * 0.74, 0.12, 0.12, 0x1e293b, true, false);
        addFurn(0, 1.5, -innerD * 0.30, innerW * 0.74, 0.08, 0.1, 0x1e293b, true, false);
        for (let bx = -innerW * 0.36; bx <= innerW * 0.36; bx += 0.75) {
          addFurn(bx, 1.5, -innerD * 0.30, 0.08, 3.0, 0.08, 0x1e293b, true, false);
        }
        addFurn(-innerW * 0.22, 0.36, -innerD * 0.41, 2.1, 0.12, 0.9, 0x64748b, true, false);
        break;
      }
      case 'club': {
        // Tiered Backlit Neon Bottle Wall + Barstools + Raised DJ Stage & Twin Turntables + VIP Velvet Booths!
        addFurn(0, 0.58, -innerD * 0.30, innerW * 0.62, 1.16, 1.1, 0x0f172a, false, true);
        addLight(0, 1.16, -innerD * 0.30, innerW * 0.63, 0.06, 1.16, 0xf43f5e);
        addLight(0, 1.15, -innerD * 0.42, innerW * 0.58, 1.75, 0.12, 0x06b6d4);
        for (const sy of [0.85, 1.35, 1.85]) {
          addFurn(0, sy, -innerD * 0.40, innerW * 0.56, 0.08, 0.32, 0x1e293b, true, false);
        }
        for (let sx = -innerW * 0.24; sx <= innerW * 0.24; sx += 1.3) {
          addFurn(sx, 0.42, -innerD * 0.20, 0.38, 0.84, 0.38, 0x334155, true, false);
        }
        // Raised DJ Booth & Speakers + VIP Lounge Booths & Tables
        addFurn(0, 0.22, 0.2, 3.2, 0.44, 2.2, 0x1e1b4b, false, false);
        addFurn(0, 0.88, 0.0, 2.2, 0.92, 0.85, 0x0f172a, true, false);
        addLight(0, 1.38, 0.0, 1.6, 0.08, 0.55, 0xa855f7);
        for (const side of [-1, 1]) {
          addFurn(side * innerW * 0.35, 0.42, 0.4, 1.5, 0.84, 4.4, 0x881337, false, false);
          addFurn(side * innerW * 0.41, 0.85, 0.4, 0.28, 0.72, 4.4, 0x9f1239, false, false);
          addFurn(side * innerW * 0.23, 0.34, 0.4, 0.85, 0.68, 2.6, 0x1e293b, true, false);
        }
        break;
      }
      case 'lobby': {
        // Concierge Marble Desk + Monitors + Leather Sofas & Coffee Tables + Potted Planters + Bronze Elevators!
        addFurn(0, 0.56, -innerD * 0.08, 4.4, 1.12, 1.25, 0xd6d3d1, false, true);
        addFurn(0, 1.15, -innerD * 0.08, 4.55, 0.08, 1.36, 0xf5f5f4, false, false);
        addLight(0, 1.75, -innerD * 0.44, 5.2, 1.8, 0.1, 0xfde68a); // Backlit corporate directory crest
        for (const side of [-1, 1]) {
          addFurn(side * innerW * 0.30, 0.36, innerD * 0.14, 1.35, 0.72, 3.4, 0x292524, false, false);
          addFurn(side * innerW * 0.35, 0.76, innerD * 0.14, 0.3, 0.55, 3.4, 0x1c1917, false, false);
          addFurn(side * innerW * 0.18, 0.24, innerD * 0.14, 0.9, 0.46, 1.8, 0x78716c, true, false);
          // Lobby marble planters + indoor greenery
          addFurn(side * innerW * 0.36, 0.42, -innerD * 0.32, 0.95, 0.84, 0.95, 0xd6d3d1, false, false);
          addFurn(side * innerW * 0.36, 1.25, -innerD * 0.32, 0.82, 1.15, 0.82, 0x166534, false, false);
          // Twin Bronze Elevator Doors + Floor Indicator Lanterns
          addFurn(side * 1.85, 1.4, -innerD * 0.45, 1.85, 2.75, 0.18, 0xb45309, true, false);
          addLight(side * 1.85, 2.95, -innerD * 0.44, 0.65, 0.18, 0.12, 0xfbbf24);
        }
        break;
      }
      case 'mansion': {
        // Designer L-Sectional + Marble Coffee Table + Rug + Dining Table w/ 4 Chairs + Bookshelf + Chandelier!
        addFurn(0, 0.03, 0.2, innerW * 0.62, 0.04, innerD * 0.54, 0xd6cfc2, false, false);
        addFurn(-innerW * 0.26, 0.38, 0.0, 2.0, 0.76, 4.0, 0xf5f5f4, false, false);
        addFurn(-innerW * 0.33, 0.78, 0.0, 0.34, 0.52, 4.0, 0xe7e5e4, false, false);
        addFurn(-innerW * 0.11, 0.24, 0.0, 1.1, 0.46, 2.0, 0xd6d3d1, false, false);
        addFurn(innerW * 0.24, 0.44, -innerD * 0.16, 1.8, 0.84, 3.2, 0x573b26, false, false);
        for (const czOff of [-0.9, 0.9]) {
          addFurn(innerW * 0.12, 0.45, -innerD * 0.16 + czOff, 0.55, 0.9, 0.55, 0x44403c, false, false);
          addFurn(innerW * 0.36, 0.45, -innerD * 0.16 + czOff, 0.55, 0.9, 0.55, 0x44403c, false, false);
        }
        addFurn(0, 1.3, -innerD * 0.43, 4.2, 2.5, 0.55, 0x452c1e, false, false);
        addLight(0, ceilY - 0.45, 0, 1.5, 0.42, 1.5, 0xfde68a);
        break;
      }
      case 'hood_house': {
        // Worn Couch w/ Backrest + Coffee Table + Flickering CRT TV + Kitchen Counter, Stove & Fridge!
        addFurn(-innerW * 0.25, 0.36, 0.3, 1.15, 0.72, 2.7, 0x5c4033, false, false);
        addFurn(-innerW * 0.31, 0.72, 0.3, 0.28, 0.52, 2.7, 0x4a3228, false, false);
        addFurn(-innerW * 0.04, 0.22, 0.3, 0.75, 0.44, 1.4, 0x3f2e21, false, false);
        addFurn(innerW * 0.28, 0.55, 0.3, 0.65, 1.1, 1.2, 0x27272a, false, false);
        addLight(innerW * 0.24, 0.78, 0.3, 0.08, 0.48, 0.76, 0x60a5fa);
        addFurn(innerW * 0.28, 0.94, -innerD * 0.35, 0.95, 1.88, 0.95, 0xd4d4d8, true, false);
        addFurn(-0.4, 0.46, -innerD * 0.38, 2.6, 0.92, 0.78, 0x78716c, false, false);
        break;
      }
      case 'church': {
        // Carved Wooden Pews w/ Backrests + Raised Chancel Dais + Altar + 3D Golden Cross & Stained-Glass Lancets!
        for (const pz of [-2.6, -0.4, 1.8, 3.8]) {
          for (const side of [-1, 1]) {
            addFurn(side * innerW * 0.25, 0.38, pz, innerW * 0.30, 0.68, 0.82, 0x5c3a21, false, false);
            addFurn(side * innerW * 0.25, 0.78, pz + 0.34, innerW * 0.30, 0.52, 0.14, 0x4a2e19, false, false);
          }
        }
        addFurn(0, 0.16, -innerD * 0.34, innerW * 0.68, 0.32, 3.4, 0xd6cfc2, false, false);
        addFurn(0, 0.78, -innerD * 0.36, 3.6, 1.05, 1.4, 0xe7e5e4, false, true);
        // 3D Sculpted Golden Cross & Flanking Altar Candlesticks + Stained Glass Wall Panels
        addFurn(0, 2.15, -innerD * 0.44, 0.2, 1.9, 0.2, 0xeab308, true, false);
        addFurn(0, 2.45, -innerD * 0.44, 1.15, 0.2, 0.2, 0xeab308, true, false);
        addLight(-1.2, 1.48, -innerD * 0.36, 0.18, 0.36, 0.18, 0xfef08a);
        addLight(1.2, 1.48, -innerD * 0.36, 0.18, 0.36, 0.18, 0xfef08a);
        for (const sz of [-2.4, 1.6]) {
          addLight(-innerW * 0.47, 2.25, sz, 0.08, 1.85, 0.95, 0xf59e0b);
          addLight(innerW * 0.47, 2.25, sz, 0.08, 1.85, 0.95, 0x38bdf8);
        }
        break;
      }
      case 'plant_control': {
        // SCADA Control Consoles + Multi-Screen Telemetry Array + Server Racks + Turbine Generator Core!
        addFurn(0, 0.65, -innerD * 0.12, innerW * 0.58, 1.28, 1.2, 0x334155, true, true);
        addLight(-1.4, 1.52, -innerD * 0.16, 1.4, 0.48, 0.1, 0x10b981);
        addLight(0, 1.52, -innerD * 0.16, 1.4, 0.48, 0.1, 0x38bdf8);
        addLight(1.4, 1.52, -innerD * 0.16, 1.4, 0.48, 0.1, 0xf59e0b);
        addFurn(0, 1.4, -innerD * 0.39, innerW * 0.46, 2.8, 1.8, 0x475569, true, false);
        addFurn(-innerW * 0.38, 1.1, 0.4, 0.9, 2.2, 2.4, 0x1e293b, true, false);
        addFurn(innerW * 0.38, 1.1, 0.4, 0.9, 2.2, 2.4, 0x1e293b, true, false);
        break;
      }
      case 'hospital': {
        // ER Triage Station + Monitors + Gurneys w/ Mattresses & IV Stands + X-Ray Lightboxes + Waiting Chairs!
        addFurn(0, 0.58, innerD * 0.08, 4.0, 1.15, 1.15, 0xe2e8f0, false, true);
        addFurn(0, 1.18, innerD * 0.08, 4.15, 0.08, 1.26, 0x0ea5e9, false, false);
        addLight(-0.9, 1.42, innerD * 0.06, 0.48, 0.34, 0.08, 0x38bdf8);
        addLight(0.9, 1.42, innerD * 0.06, 0.48, 0.34, 0.08, 0x34d399);
        for (const side of [-1, 1]) {
          addFurn(side * innerW * 0.28, 0.42, -innerD * 0.22, 1.25, 0.78, 2.4, 0x94a3b8, true, false);
          addFurn(side * innerW * 0.28, 0.86, -innerD * 0.22, 1.18, 0.16, 2.32, 0xf8fafc, false, false);
          addFurn(side * innerW * 0.38, 1.05, -innerD * 0.32, 0.08, 2.1, 0.08, 0xcbd5e1, true, false); // IV pole
          addLight(side * innerW * 0.46, 1.85, -innerD * 0.18, 0.08, 0.85, 1.2, 0xe0f2fe); // X-ray viewer
          addFurn(side * innerW * 0.32, 0.42, innerD * 0.28, 1.8, 0.78, 0.7, 0x0284c7, false, false);
        }
        break;
      }
      case 'motel_room': {
        // Bed w/ Headboard & Pillows + Nightstand Lamp + Dresser + Wall TV!
        addFurn(-innerW * 0.18, 0.36, -innerD * 0.18, 2.1, 0.68, 2.4, 0x9f1239, false, false);
        addFurn(-innerW * 0.18, 0.88, -innerD * 0.35, 2.15, 0.95, 0.16, 0x452c1e, false, false);
        addFurn(-innerW * 0.18, 0.74, -innerD * 0.28, 1.6, 0.14, 0.45, 0xf8fafc, false, false);
        addFurn(innerW * 0.18, 0.35, -innerD * 0.30, 0.65, 0.7, 0.65, 0x573b26, false, false);
        addLight(innerW * 0.18, 0.85, -innerD * 0.30, 0.28, 0.3, 0.28, 0xfde68a);
        addFurn(innerW * 0.28, 0.45, innerD * 0.12, 0.7, 0.9, 1.5, 0x573b26, false, false);
        addLight(innerW * 0.25, 1.15, innerD * 0.12, 0.08, 0.55, 0.95, 0x38bdf8);
        break;
      }
    }

    if (
      hasElevator &&
      theme !== 'lobby' &&
      theme !== 'church' &&
      theme !== 'mansion' &&
      theme !== 'hood_house' &&
      theme !== 'motel_room'
    ) {
      // Flush wall-mounted 3D Brushed-Bronze Elevator Door, Transom Floor Indicator & Illuminated Call Panel
      const elevX = innerW * 0.476;
      addFurn(elevX, 1.38, 0, 0.16, 2.72, 1.92, 0x92400e, true, false);
      addFurn(elevX - 0.03, 1.38, 0, 0.05, 2.62, 0.05, 0x1e293b, true, false);
      addLight(elevX - 0.05, 2.92, 0, 0.08, 0.18, 0.68, 0xfbbf24);
      addLight(elevX - 0.05, 1.24, 1.16, 0.06, 0.28, 0.14, 0x38bdf8);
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

    // Helper to populate 3D exterior showcase storefront / architectural window bays along non-door walls & wide piers
    // so walking 360 degrees around any enterable building shows crisp windows, stone sills & lintels on all 4 sides!
    const addExteriorWindowRunX = (
      spanCenterX: number,
      spanW: number,
      outerFaceZ: number,
      outNormalZ: number,
      wY: number,
      wH: number,
      isCommercial: boolean,
    ) => {
      if (spanW < 3.4) return;
      const bayPitch = isCommercial ? 6.8 : 5.4;
      const count = Math.max(1, Math.min(5, Math.floor((spanW - 1.2) / bayPitch)));
      const bayW = Math.min(isCommercial ? 4.8 : 2.8, (spanW - 1.4) / count - 0.9);
      if (bayW < 1.3) return;
      const stepX = spanW / count;
      const startX = spanCenterX - spanW * 0.5 + stepX * 0.5;
      for (let bi = 0; bi < count; bi++) {
        const bxPos = startX + bi * stepX;
        displayWindows.push({
          x: bxPos,
          y: wY,
          z: outerFaceZ + outNormalZ * 0.05,
          w: bayW,
          h: wH,
          d: 0.09,
          color: new THREE.Color(0x9fb8c8),
        });
        shellStoneBoxes.push(
          {
            x: bxPos,
            y: wY - wH * 0.5 - 0.1,
            z: outerFaceZ + outNormalZ * 0.1,
            w: bayW + 0.36,
            h: 0.2,
            d: 0.22,
            color: trimColor,
          },
          {
            x: bxPos,
            y: wY + wH * 0.5 + 0.14,
            z: outerFaceZ + outNormalZ * 0.11,
            w: bayW + 0.44,
            h: 0.28,
            d: 0.24,
            color: trimColor,
          },
        );
      }
    };

    const addExteriorWindowRunZ = (
      spanCenterZ: number,
      spanD: number,
      outerFaceX: number,
      outNormalX: number,
      wY: number,
      wH: number,
      isCommercial: boolean,
    ) => {
      if (spanD < 3.4) return;
      const bayPitch = isCommercial ? 6.8 : 5.4;
      const count = Math.max(1, Math.min(5, Math.floor((spanD - 1.2) / bayPitch)));
      const bayD = Math.min(isCommercial ? 4.8 : 2.8, (spanD - 1.4) / count - 0.9);
      if (bayD < 1.3) return;
      const stepZ = spanD / count;
      const startZ = spanCenterZ - spanD * 0.5 + stepZ * 0.5;
      for (let bi = 0; bi < count; bi++) {
        const bzPos = startZ + bi * stepZ;
        displayWindows.push({
          x: outerFaceX + outNormalX * 0.05,
          y: wY,
          z: bzPos,
          w: 0.09,
          h: wH,
          d: bayD,
          color: new THREE.Color(0x9fb8c8),
        });
        shellStoneBoxes.push(
          {
            x: outerFaceX + outNormalX * 0.1,
            y: wY - wH * 0.5 - 0.1,
            z: bzPos,
            w: 0.22,
            h: 0.2,
            d: bayD + 0.36,
            color: trimColor,
          },
          {
            x: outerFaceX + outNormalX * 0.11,
            y: wY + wH * 0.5 + 0.14,
            z: bzPos,
            w: 0.24,
            h: 0.28,
            d: bayD + 0.44,
            color: trimColor,
          },
        );
      }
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

      const isGrandPortal = totalH >= 9.5 || Boolean(opts.skipOuterRoofVisual);
      const portalTopY = isGrandPortal ? (opts.skipOuterRoofVisual ? 6.8 : Math.min(totalH - 0.5, 6.8)) : doorH + 0.2;
      const canopyY = isGrandPortal ? portalTopY + 0.18 : doorH + 0.48;
      const winY = isGrandPortal ? 2.45 : 2.05;
      const winH = isGrandPortal ? 3.15 : 2.05;

      // 360-degree exterior showcase windows on Back, Left (-X) & Right (+X) street facades!
      addExteriorWindowRunX(x, w - 1.6, z - sign * (d * 0.5), -sign, winY, winH, isGrandPortal);
      addExteriorWindowRunZ(z, d - 1.6, x - w * 0.5, -1, winY, winH, isGrandPortal);
      addExteriorWindowRunZ(z, d - 1.6, x + w * 0.5, 1, winY, winH, isGrandPortal);

      if (doorMinX - leftMinX > 0.4) {
        const lw = doorMinX - leftMinX;
        addWallBoxAndCollider(leftMinX + lw * 0.5, ceilY * 0.5, frontZ, lw, ceilY, wallT, wallColor);
        addExteriorWindowRunX(leftMinX + lw * 0.5, lw - 0.6, z + sign * (d * 0.5), sign, winY, winH, isGrandPortal);
      }
      if (rightMaxX - doorMaxX > 0.4) {
        const rw = rightMaxX - doorMaxX;
        addWallBoxAndCollider(doorMaxX + rw * 0.5, ceilY * 0.5, frontZ, rw, ceilY, wallT, wallColor);
        addExteriorWindowRunX(doorMaxX + rw * 0.5, rw - 0.6, z + sign * (d * 0.5), sign, winY, winH, isGrandPortal);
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

      // Monumental 3D Doorway Jamb Pilasters, Over-Door Clerestory Transom Glass, Threshold Step & High Canopy!
      const doorFaceZ = frontZ + sign * 0.26;
      shellStoneBoxes.push(
        { x: doorMinX - 0.22, y: portalTopY * 0.5, z: doorFaceZ, w: isGrandPortal ? 0.52 : 0.36, h: portalTopY, d: 0.48, color: trimColor },
        { x: doorMaxX + 0.22, y: portalTopY * 0.5, z: doorFaceZ, w: isGrandPortal ? 0.52 : 0.36, h: portalTopY, d: 0.48, color: trimColor },
        { x: x + doorOffset, y: doorH + 0.18, z: doorFaceZ + sign * 0.05, w: doorW + 0.86, h: 0.36, d: 0.54, color: trimColor },
        { x: x + doorOffset, y: 0.06, z: frontZ + sign * 0.44, w: doorW + 1.1, h: 0.12, d: 1.2, color: trimColor },
        {
          x: x + doorOffset,
          y: canopyY,
          z: frontZ + sign * (isGrandPortal ? 1.15 : 0.95),
          w: doorW + (isGrandPortal ? 2.4 : 1.4),
          h: isGrandPortal ? 0.38 : 0.26,
          d: isGrandPortal ? 2.15 : 1.65,
          color: awningColor,
        },
      );
      if (isGrandPortal && portalTopY > doorH + 0.9) {
        const clerestoryH = portalTopY - (doorH + 0.52);
        shellStoneBoxes.push({
          x: x + doorOffset,
          y: portalTopY + 0.22,
          z: doorFaceZ + sign * 0.08,
          w: doorW + 1.35,
          h: 0.44,
          d: 0.62,
          color: trimColor,
        });
        shellGlassBoxes.push({
          x: x + doorOffset,
          y: doorH + 0.44 + clerestoryH * 0.5,
          z: doorFaceZ + sign * 0.04,
          w: doorW - 0.08,
          h: clerestoryH,
          d: 0.14,
          color: new THREE.Color(0xa6c4d8),
        });
      }
      // Storefront doorway threshold glow & canopy soffit light so walk-in entrances stand out cleanly
      emissiveBoxes.push(
        {
          x: x + doorOffset,
          y: canopyY - 0.18,
          z: frontZ + sign * (isGrandPortal ? 0.95 : 0.72),
          w: doorW * 0.75,
          h: 0.12,
          d: 0.34,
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

      const isGrandPortal = totalH >= 9.5 || Boolean(opts.skipOuterRoofVisual);
      const portalTopY = isGrandPortal ? (opts.skipOuterRoofVisual ? 6.8 : Math.min(totalH - 0.5, 6.8)) : doorH + 0.2;
      const canopyY = isGrandPortal ? portalTopY + 0.18 : doorH + 0.48;
      const winY = isGrandPortal ? 2.45 : 2.05;
      const winH = isGrandPortal ? 3.15 : 2.05;

      // 360-degree exterior showcase windows on Back, North (-Z) & South (+Z) street facades!
      addExteriorWindowRunZ(z, d - 1.6, x - sign * (w * 0.5), -sign, winY, winH, isGrandPortal);
      addExteriorWindowRunX(x, w - 1.6, z - d * 0.5, -1, winY, winH, isGrandPortal);
      addExteriorWindowRunX(x, w - 1.6, z + d * 0.5, 1, winY, winH, isGrandPortal);

      if (doorMinZ - leftMinZ > 0.4) {
        const ld = doorMinZ - leftMinZ;
        addWallBoxAndCollider(frontX, ceilY * 0.5, leftMinZ + ld * 0.5, wallT, ceilY, ld, wallColor);
        addExteriorWindowRunZ(leftMinZ + ld * 0.5, ld - 0.6, x + sign * (w * 0.5), sign, winY, winH, isGrandPortal);
      }
      if (rightMaxZ - doorMaxZ > 0.4) {
        const rd = rightMaxZ - doorMaxZ;
        addWallBoxAndCollider(frontX, ceilY * 0.5, doorMaxZ + rd * 0.5, wallT, ceilY, rd, wallColor);
        addExteriorWindowRunZ(doorMaxZ + rd * 0.5, rd - 0.6, x + sign * (w * 0.5), sign, winY, winH, isGrandPortal);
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

      const doorFaceX = frontX + sign * 0.26;
      shellStoneBoxes.push(
        { x: doorFaceX, y: portalTopY * 0.5, z: doorMinZ - 0.22, w: 0.48, h: portalTopY, d: isGrandPortal ? 0.52 : 0.36, color: trimColor },
        { x: doorFaceX, y: portalTopY * 0.5, z: doorMaxZ + 0.22, w: 0.48, h: portalTopY, d: isGrandPortal ? 0.52 : 0.36, color: trimColor },
        { x: doorFaceX + sign * 0.05, y: doorH + 0.18, z: z + doorOffset, w: 0.54, h: 0.36, d: doorW + 0.86, color: trimColor },
        { x: frontX + sign * 0.44, y: 0.06, z: z + doorOffset, w: 1.2, h: 0.12, d: doorW + 1.1, color: trimColor },
        {
          x: frontX + sign * (isGrandPortal ? 1.15 : 0.95),
          y: canopyY,
          z: z + doorOffset,
          w: isGrandPortal ? 2.15 : 1.65,
          h: isGrandPortal ? 0.38 : 0.26,
          d: doorW + (isGrandPortal ? 2.4 : 1.4),
          color: awningColor,
        },
      );
      if (isGrandPortal && portalTopY > doorH + 0.9) {
        const clerestoryH = portalTopY - (doorH + 0.52);
        shellStoneBoxes.push({
          x: doorFaceX + sign * 0.08,
          y: portalTopY + 0.22,
          z: z + doorOffset,
          w: 0.62,
          h: 0.44,
          d: doorW + 1.35,
          color: trimColor,
        });
        shellGlassBoxes.push({
          x: doorFaceX + sign * 0.04,
          y: doorH + 0.44 + clerestoryH * 0.5,
          z: z + doorOffset,
          w: 0.14,
          h: clerestoryH,
          d: doorW - 0.08,
          color: new THREE.Color(0xa6c4d8),
        });
      }
      emissiveBoxes.push(
        {
          x: frontX + sign * (isGrandPortal ? 0.95 : 0.72),
          y: canopyY - 0.18,
          z: z + doorOffset,
          w: 0.34,
          h: 0.12,
          d: doorW * 0.75,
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

    const outerRoofTopY = skipOuterRoofVisual ? totalH : totalH + 0.44;
    registerCollider({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
      minY: 4.45,
      roofY: outerRoofTopY,
    });
    if (!skipOuterRoofVisual) {
      const chW = Math.min(4.2, w * 0.26) * 0.5;
      const chD = Math.min(3.2, d * 0.24) * 0.5;
      registerCollider({
        minX: x - w * 0.22 - chW,
        maxX: x - w * 0.22 + chW,
        minZ: z - d * 0.18 - chD,
        maxZ: z - d * 0.18 + chD,
        minY: outerRoofTopY,
        roofY: totalH + 1.68,
        skipCameraCollide: true,
      });
    }
    registerInterior?.({
      doorOffset,
      minX: x - w * 0.5 + wallT * 0.75,
      maxX: x + w * 0.5 - wallT * 0.75,
      minZ: z - d * 0.5 + wallT * 0.75,
      maxZ: z + d * 0.5 - wallT * 0.75,
      floorY: 0,
      ceilY,
      roofY:
        opts.elevatorRoofY === undefined
          ? outerRoofTopY
          : opts.elevatorRoofY > 0
            ? Math.max(opts.elevatorRoofY, outerRoofTopY)
            : 0,
      ...(opts.elevatorRoofX !== undefined ? { roofX: opts.elevatorRoofX } : {}),
      ...(opts.elevatorRoofZ !== undefined ? { roofZ: opts.elevatorRoofZ } : {}),
      cx: x,
      cz: z,
      rotY,
      theme,
    });

    const innerW = alongZ ? w - wallT * 2 : d - wallT * 2;
    const innerD = alongZ ? d - wallT * 2 : w - wallT * 2;
    const effectiveRoofY = opts.elevatorRoofY ?? totalH;
    populateInteriorTheme(x, z, innerW, innerD, ceilY, rotY, theme, effectiveRoofY > 10.5);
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
    // 1. (40, 40) — LEONIDA CENTRAL BANK & FEDERAL RESERVE SUPERTALL HQ (246m!)
    // Monumental 26m Neoclassical travertine colonnade podium + 48-story Federal Reserve
    // Glass-and-Granite Supertall Headquarters Tower rising directly beside Spawn!
    // ==========================================================================
    {
      const bx = 40;
      const bz = 40;
      addEnterableBuilding({
        x: bx + 1.5,
        z: bz,
        w: 36,
        d: 39,
        totalH: 26.5,
        facing: '-x',
        doorW: 4.0,
        doorH: 3.9,
        doorKind: 'glass_door',
        doorColorHex: 0xd4af37,
        wallColor: new THREE.Color(0xe5dfd3),
        trimColor: new THREE.Color(0xf2ede4),
        awningColor: new THREE.Color(0x85683a),
        theme: 'bank',
        elevatorRoofY: 228.62,
        elevatorRoofX: bx + 1.5,
        elevatorRoofZ: bz + 10.2,
      });
      // Grand West Portico Steps & 6 Colossal 18.6m Fluted Limestone Columns facing Avenue x = 0!
      shellStoneBoxes.push({ x: bx - 17.8, y: 0.18, z: bz, w: 4.6, h: 0.36, d: 31, color: new THREE.Color(0xded8cc) });
      for (const czOff of [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5]) {
        cylColumns.push({
          x: bx - 18.8,
          y: 9.5,
          z: bz + czOff,
          rTop: 0.84,
          rBot: 0.98,
          h: 18.6,
          color: new THREE.Color(0xf0ece1),
        });
      }
      // Classical Entablature & Stepped Pediment Crown atop the 26.5m Podium
      shellStoneBoxes.push(
        { x: bx - 17.8, y: 19.8, z: bz, w: 4.6, h: 2.2, d: 32, color: new THREE.Color(0xeae4d7) },
        { x: bx - 17.8, y: 22.1, z: bz, w: 4.2, h: 2.2, d: 23, color: new THREE.Color(0xf2ede2) },
        { x: bx - 17.8, y: 24.2, z: bz, w: 3.8, h: 1.8, d: 13.5, color: new THREE.Color(0xf5f0e6) },
      );
      emissiveBoxes.push({ x: bx - 20.1, y: 19.8, z: bz, w: 0.24, h: 0.85, d: 21, color: new THREE.Color(0xfbbf24) });

      // Towering 228m Federal Reserve Glass-and-Granite Supertall Shaft + Gilded Crown Rotunda & Spire!
      shellGlassBoxes.push(
        { x: bx + 1.5, y: 106.5, z: bz, w: 28.5, h: 160, d: 30.5, color: new THREE.Color(0xb6cdd8) },
        { x: bx + 1.5, y: 207.0, z: bz, w: 21.0, h: 41, d: 22.5, color: new THREE.Color(0xc4d8e2) },
      );
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          shellStoneBoxes.push({
            x: bx + 1.5 + sx * 14.3,
            y: 106.5,
            z: bz + sz * 15.3,
            w: 1.6,
            h: 160,
            d: 1.6,
            color: new THREE.Color(0xe5dfd3),
          });
        }
      }
      shellStoneBoxes.push(
        { x: bx + 1.5, y: 186.8, z: bz, w: 30.2, h: 1.2, d: 32.2, color: new THREE.Color(0xefe9dc) },
        { x: bx + 1.5, y: 228.0, z: bz, w: 22.6, h: 1.2, d: 24.2, color: new THREE.Color(0xefe9dc) },
      );
      cylColumns.push(
        { x: bx + 1.5, y: 234.0, z: bz, rTop: 7.8, rBot: 8.6, h: 11.0, color: new THREE.Color(0xd9ccb4) },
        { x: bx + 1.5, y: 248.5, z: bz, rTop: 0.22, rBot: 0.65, h: 18.0, color: new THREE.Color(0xd4af37) },
      );
      registerCollider({ minX: bx - 16.5, maxX: bx + 19.5, minZ: bz - 19.5, maxZ: bz + 19.5, minY: 4.55, roofY: 26.94 });
      registerCollider({ minX: bx + 1.5 - 15.1, maxX: bx + 1.5 + 15.1, minZ: bz - 16.1, maxZ: bz + 16.1, minY: 26.5, roofY: 187.4 });
      registerCollider({ minX: bx + 1.5 - 11.3, maxX: bx + 1.5 + 11.3, minZ: bz - 12.1, maxZ: bz + 12.1, minY: 186.5, roofY: 228.6 });
      registerCollider({ minX: bx + 1.5 - 8.2, maxX: bx + 1.5 + 8.2, minZ: bz - 8.2, maxZ: bz + 8.2, minY: 228.5, roofY: 239.5 });
      addUpperPhysicsTowerBox(bx + 1.5, 4.65, 228.6, bz, 34, 36);
    }

    // ==========================================================================
    // 2. (40, -40) — SOLARIS HELICAL TWISTED SKY-CONDO SUPERTALL (268m!)
    // 48 progressively twisted glass & white balcony floorplates + enterable concierge lobby!
    // ==========================================================================
    {
      const bx = 40;
      const bz = -40;
      const floors = 48;
      const floorH = 4.85;
      const roofY = 14.7 + floors * floorH;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 40,
        d: 40,
        totalH: 14.5,
        facing: '-x',
        doorW: 3.8,
        doorH: 3.8,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xdcd7cd),
        trimColor: new THREE.Color(0xf4f1ea),
        awningColor: new THREE.Color(0x0f172a),
        theme: 'lobby',
        elevatorRoofY: roofY,
        elevatorRoofZ: bz - 11.8,
      });
      for (let f = 0; f < floors; f++) {
        const y = 14.7 + f * floorH;
        const twist = f * 0.042;
        const taper = 1.0 - f * 0.0042;
        shellGlassBoxes.push({
          x: bx,
          y: y + floorH * 0.45,
          z: bz,
          w: 30.5 * taper,
          h: floorH * 0.86,
          d: 30.5 * taper,
          rotY: twist,
          color: new THREE.Color(0xa8ccd8),
        });
        twistedPlates.push({
          x: bx,
          y: y + floorH * 0.92,
          z: bz,
          w: 34.0 * taper,
          h: 0.42,
          d: 34.0 * taper,
          rotY: twist,
          color: new THREE.Color(0xf1efe9),
        });
      }
      const crownRing = new THREE.Mesh(
        new THREE.TorusGeometry(13.2, 0.65, 10, 32),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.24, metalness: 0.78 }),
      );
      crownRing.rotation.x = Math.PI / 2;
      crownRing.position.set(bx, roofY + 6.4, bz);
      scene.add(crownRing);
      cylColumns.push(
        { x: bx, y: roofY + 4.2, z: bz, rTop: 9.2, rBot: 10.6, h: 8.4, color: new THREE.Color(0xcbd5e1) },
        { x: bx, y: roofY + 17.5, z: bz, rTop: 0.22, rBot: 0.68, h: 20, color: new THREE.Color(0x94a3b8) },
      );
      emissiveBoxes.push({ x: bx, y: roofY + 0.6, z: bz, w: 19, h: 0.7, d: 19, color: new THREE.Color(0x38bdf8) });
      twistedPlates.push({ x: bx, y: roofY - 0.21, z: bz, w: 27.6, h: 0.42, d: 27.6, color: new THREE.Color(0xf1efe9) });
      registerCollider({ minX: bx - 14, maxX: bx + 14, minZ: bz - 14, maxZ: bz + 14, minY: 14.5, roofY });
      registerCollider({ minX: bx - 9.5, maxX: bx + 9.5, minZ: bz - 9.5, maxZ: bz + 9.5, minY: roofY, roofY: roofY + 0.95 });
      registerCollider({ minX: bx - 9.6, maxX: bx + 9.6, minZ: bz - 9.6, maxZ: bz + 9.6, minY: roofY + 0.9, roofY: roofY + 8.4 });
      addUpperPhysicsTowerBox(bx, 14.5, roofY, bz, 34, 34);
    }

    // ==========================================================================
    // 3. (120, -40) — THE ATLANTIS SKY-COURT ARCH SUPERTALL (236m GTA 6 Icon!)
    // Monumental glass slab tower with a colossal 68m OPEN SKY-COURT CUTOUT HOLE right through its heart!
    // ==========================================================================
    {
      const bx = 120;
      const bz = -40;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 41,
        d: 32,
        totalH: 15.5,
        facing: '-x',
        doorW: 3.8,
        doorH: 3.8,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xd5d9de),
        awningColor: new THREE.Color(0x0284c7),
        theme: 'lobby',
        elevatorRoofY: 236.98,
      });
      // Lower glass shaft (`y = 15.5 .. 94`)
      shellGlassBoxes.push({ x: bx, y: 54.75, z: bz, w: 39.6, h: 78.5, d: 26, color: new THREE.Color(0x9ac4d8) });
      // Left & Right Sky-Frame Legs (`y = 94 .. 164`) framing a colossal 18m x 70m OPEN SKY-COURT WINDOW!
      shellGlassBoxes.push(
        { x: bx - 14.3, y: 129, z: bz, w: 11, h: 70, d: 26, color: new THREE.Color(0x9ac4d8) },
        { x: bx + 14.3, y: 129, z: bz, w: 11, h: 70, d: 26, color: new THREE.Color(0x9ac4d8) },
      );
      // Iconic Crimson Spiral Stair Core suspended inside the open Sky-Court cutout!
      cylColumns.push({ x: bx + 2, y: 118, z: bz, rTop: 3.4, rBot: 3.4, h: 48, color: new THREE.Color(0xdc2626) });
      shellStoneBoxes.push({ x: bx, y: 94.6, z: bz, w: 18, h: 1.1, d: 25, color: new THREE.Color(0xe2e8f0) });
      // Upper Sky-Bridge Penthouse Span (`y = 164 .. 236`) closing the arch + 3D Floor-Slab Spandrel Ledges!
      shellGlassBoxes.push({ x: bx, y: 200, z: bz, w: 39.6, h: 72, d: 26, color: new THREE.Color(0x9ac4d8) });
      for (let sy = 22; sy <= 232; sy += 9.5) {
        if (sy > 95 && sy < 163) {
          twistedPlates.push(
            { x: bx - 14.3, y: sy, z: bz, w: 11.8, h: 0.42, d: 26.8, color: new THREE.Color(0xe2e8f0) },
            { x: bx + 14.3, y: sy, z: bz, w: 11.8, h: 0.42, d: 26.8, color: new THREE.Color(0xe2e8f0) },
          );
        } else {
          twistedPlates.push({ x: bx, y: sy, z: bz, w: 40.5, h: 0.46, d: 26.9, color: new THREE.Color(0xe2e8f0) });
        }
      }
      emissiveBoxes.push({ x: bx, y: 236.6, z: bz, w: 40.5, h: 0.75, d: 26.9, color: new THREE.Color(0x00e5ff) });
      registerCollider({ minX: bx - 20.25, maxX: bx + 20.25, minZ: bz - 13.45, maxZ: bz + 13.45, minY: 15.5, roofY: 236.98 });
      addUpperPhysicsTowerBox(bx, 15.5, 236.98, bz, 39.6, 26);
    }

    // ==========================================================================
    // 4. (-120, -40) — LEONIDA METRO POLICE HEADQUARTERS TOWER & MOTOR POOL (122m!)
    // Fortified 24m civic precinct podium + 22-story VCPD Headquarters Glass/Stone Tower
    // with perimeter walls tucked inside ±20.4m so outer sidewalks wrap 360° unobstructed!
    // ==========================================================================
    {
      const bx = -120;
      const bz = -40;
      addEnterableBuilding({
        x: bx - 3,
        z: bz - 4,
        w: 33,
        d: 26,
        totalH: 24.0,
        facing: '+z',
        doorW: 3.8,
        doorH: 3.8,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xcbd2da),
        trimColor: new THREE.Color(0x1e3a8a),
        awningColor: new THREE.Color(0x172554),
        theme: 'precinct',
        elevatorRoofY: 123.06,
      });
      // 22-Story VCPD Metro Headquarters Tower rising above the Precinct Podium (`y = 24 .. 122m`)
      shellGlassBoxes.push({ x: bx - 3, y: 73.0, z: bz - 4, w: 25, h: 98, d: 20, color: new THREE.Color(0x93b8d4) });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          shellStoneBoxes.push({
            x: bx - 3 + sx * 12.5,
            y: 73.0,
            z: bz - 4 + sz * 10.0,
            w: 1.5,
            h: 98,
            d: 1.5,
            color: new THREE.Color(0xcbd2da),
          });
        }
      }
      shellStoneBoxes.push({ x: bx - 3, y: 122.5, z: bz - 4, w: 26.8, h: 1.1, d: 21.8, color: new THREE.Color(0xe2e8f0) });
      emissiveBoxes.push({ x: bx - 3, y: 21.8, z: bz + 9.2, w: 22, h: 0.85, d: 0.25, color: new THREE.Color(0x2563eb) });
      cylColumns.push({ x: bx - 10, y: 132, z: bz - 8, rTop: 0.25, rBot: 0.72, h: 19, color: new THREE.Color(0x94a3b8) });
      emissiveBoxes.push({ x: bx - 10, y: 141.8, z: bz - 8, w: 0.55, h: 0.55, d: 0.55, color: new THREE.Color(0xef4444) });
      registerCollider({ minX: bx - 16.4, maxX: bx + 10.4, minZ: bz - 14.9, maxZ: bz + 6.9, minY: 24.0, roofY: 123.05 });
      addUpperPhysicsTowerBox(bx - 3, 24.0, 123.05, bz - 4, 25, 20);

      // Locked Precinct Motor-Pool Perimeter Wall tucked inside ±20.4m so outer 6.4m sidewalks stay 100% walkable!
      addSegmentedDestructibleWall(bx - 19.5, bz + 20.2, bx - 6, bz + 20.2, 2.5, 0.45, 0x94a3b8, 'stone_wall');
      addSegmentedDestructibleWall(bx + 4, bz + 20.2, bx + 20.2, bz + 20.2, 2.5, 0.45, 0x94a3b8, 'stone_wall');
      addSegmentedDestructibleWall(bx + 20.2, bz - 17, bx + 20.2, bz + 20.2, 2.5, 0.45, 0x94a3b8, 'stone_wall');
      registerDestructibleBox(
        'rollup_door',
        { x: bx - 1, y: 1.25, z: bz + 20.2, w: 9.6, h: 2.5, d: 0.22, rotY: 0, color: new THREE.Color(0x334155) },
        'rollupDoor',
      );
    }

    // ==========================================================================
    // 5. (200, 40) — CLUB BABYLON GRAND ART-DECO PALACE & RESORT HOTEL TOWER (108m!)
    // ==========================================================================
    {
      const bx = 200;
      const bz = 40;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 39,
        d: 40,
        totalH: 28.0,
        facing: '-x',
        doorW: 3.9,
        doorH: 3.9,
        doorKind: 'door',
        doorColorHex: 0x881337,
        wallColor: new THREE.Color(0xf0d2dc),
        trimColor: new THREE.Color(0x5eead4),
        awningColor: new THREE.Color(0xbe185d),
        theme: 'club',
        elevatorRoofY: 104.0,
        elevatorRoofX: bx + 2,
      });
      // Stepped Streamline-Moderne Resort Hotel Tower (`y = 28 .. 104m`) + 124m Vertical Neon Blade Spire!
      shellStuccoBoxes.push(
        { x: bx + 2, y: 66.0, z: bz, w: 28, h: 76, d: 30, color: new THREE.Color(0xf5dce4) },
        { x: bx - 18.0, y: 42.0, z: bz, w: 3.6, h: 56, d: 7.5, color: new THREE.Color(0xfbcfe8) },
      );
      emissiveBoxes.push(
        { x: bx - 20.0, y: 52.0, z: bz, w: 0.5, h: 88, d: 1.4, color: new THREE.Color(0xf43f5e) },
        { x: bx - 20.4, y: 7.2, z: bz, w: 3.6, h: 1.65, d: 17.5, color: new THREE.Color(0x2dd4bf) },
      );
      registerCollider({ minX: bx - 12, maxX: bx + 16, minZ: bz - 15, maxZ: bz + 15, minY: 28.0, roofY: 104.0 });
      addUpperPhysicsTowerBox(bx + 2, 4.65, 104.0, bz, 30, 32);
    }

    // ==========================================================================
    // 6. (-280, -120) — VICE HYPERBOLIC COOLING-TOWER POWER & REFINERY MEGAPLANT (68m!)
    // Perimeter walls tucked inside ±20.5m so outer sidewalks wrap 360° around the plant!
    // ==========================================================================
    {
      const bx = -280;
      const bz = -120;
      const lathePts = [
        new THREE.Vector2(13.2, 0),
        new THREE.Vector2(11.4, 14),
        new THREE.Vector2(9.4, 30),
        new THREE.Vector2(8.4, 45),
        new THREE.Vector2(9.0, 57),
        new THREE.Vector2(10.2, 68),
      ];
      const coolGeo = new THREE.LatheGeometry(lathePts, 32);
      const coolMat = createWeatheredConcreteMaterial(texLoader, 0xbab5ac);
      coolMat.side = THREE.DoubleSide;
      const coolMesh = new THREE.Mesh(coolGeo, coolMat);
      // This two-sided concrete program is unique to the power plant.
      coolMesh.userData.prepareOnLoad = true;
      coolMesh.position.set(bx - 6.8, 0, bz - 6.8);
      coolMesh.castShadow = true;
      coolMesh.receiveShadow = true;
      scene.add(coolMesh);
      registerCollider({ minX: bx - 19.8, maxX: bx + 6.2, minZ: bz - 19.8, maxZ: bz + 6.2, roofY: 68 });

      // 2 Colossal Spherical Horton Pressurized Gas Storage Tanks (`bx + 13.5`)
      const sphereMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.62 });
      for (const szOff of [-11.5, 3.0]) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(6.2, 22, 18), sphereMat);
        sp.position.set(bx + 13.2, 7.8, bz + szOff);
        sp.castShadow = true;
        scene.add(sp);
        registerCollider({ minX: bx + 7.2, maxX: bx + 19.2, minZ: bz + szOff - 6, maxZ: bz + szOff + 6, roofY: 14.2 });
      }

      // High-Bay Enterable SCADA Turbine Control Hall (`14.8m` tall!)
      addEnterableBuilding({
        x: bx - 3,
        z: bz + 12.5,
        w: 26,
        d: 14.5,
        totalH: 14.8,
        facing: '+z',
        doorW: 4.0,
        doorH: 3.8,
        doorKind: 'rollup_door',
        wallColor: new THREE.Color(0x64748b),
        trimColor: new THREE.Color(0xf59e0b),
        awningColor: new THREE.Color(0x334155),
        theme: 'plant_control',
      });

      addSegmentedDestructibleWall(bx - 20.4, bz + 20.5, bx - 8.8, bz + 20.5, 2.5, 0.42, 0x78716c, 'cinder_wall');
      addSegmentedDestructibleWall(bx + 2.2, bz + 20.5, bx + 20.4, bz + 20.5, 2.5, 0.42, 0x78716c, 'cinder_wall');
      registerDestructibleBox(
        'rollup_door',
        { x: bx - 3.3, y: 1.25, z: bz + 20.5, w: 10.6, h: 2.5, d: 0.2, rotY: 0, color: new THREE.Color(0xd97706) },
        'rollupDoor',
      );
    }

    // ==========================================================================
    // 7. (-200, 200) — SANTA MARIA GRAND BASILICA CATHEDRAL (52m Belltowers!)
    // ==========================================================================
    {
      const bx = -200;
      const bz = 200;
      addEnterableBuilding({
        x: bx,
        z: bz - 2,
        w: 28,
        d: 34,
        totalH: 22.5,
        facing: '+z',
        doorW: 3.8,
        doorH: 3.9,
        doorKind: 'door',
        doorColorHex: 0x5c3a21,
        wallColor: new THREE.Color(0xede2ce),
        trimColor: new THREE.Color(0xc29b61),
        awningColor: new THREE.Color(0x9a3412),
        theme: 'church',
        elevatorRoofY: 22.96,
        elevatorRoofX: bx,
        elevatorRoofZ: bz + 8.5,
      });
      // Central Basilica Dome + Twin 52m Limestone Belltowers + Glowing Rose Window!
      cylColumns.push({ x: bx, y: 29.5, z: bz - 5, rTop: 6.4, rBot: 7.4, h: 14.0, color: new THREE.Color(0x9a3412) });
      registerCollider({ minX: bx - 6.8, maxX: bx + 6.8, minZ: bz - 11.8, maxZ: bz + 1.8, minY: 22.9, roofY: 36.5 });
      for (const side of [-12.2, 12.2]) {
        shellStuccoBoxes.push({ x: bx + side, y: 22.5, z: bz + 12.5, w: 7.6, h: 45, d: 7.6, color: new THREE.Color(0xeadbc5) });
        cylColumns.push({ x: bx + side, y: 48.2, z: bz + 12.5, rTop: 0.5, rBot: 4.1, h: 6.6, color: new THREE.Color(0x9a3412) });
        registerCollider({ minX: bx + side - 3.8, maxX: bx + side + 3.8, minZ: bz + 8.7, maxZ: bz + 16.3, roofY: 51.5 });
      }
      emissiveBoxes.push({ x: bx, y: 14.5, z: bz + 15.1, w: 4.8, h: 4.8, d: 0.25, color: new THREE.Color(0xf59e0b) });
      addSegmentedDestructibleWall(bx - 20.2, bz + 20.4, bx - 3.4, bz + 20.4, 2.15, 0.42, 0xd6c7b2, 'stone_wall');
      addSegmentedDestructibleWall(bx + 3.4, bz + 20.4, bx + 20.2, bz + 20.4, 2.15, 0.42, 0xd6c7b2, 'stone_wall');
      registerDestructibleBox(
        'door',
        { x: bx, y: 1.15, z: bz + 20.4, w: 6.4, h: 2.3, d: 0.18, rotY: 0, color: new THREE.Color(0x27272a) },
        'woodDoor',
      );
    }

    // ==========================================================================
    // 8. (40, -200) — LEONIDA REGIONAL TRAUMA & MEDICAL CENTER TOWER (156m!)
    // ==========================================================================
    {
      const bx = 40;
      const bz = -200;
      addEnterableBuilding({
        x: bx,
        z: bz,
        w: 40,
        d: 38,
        totalH: 25.0,
        facing: '-x',
        doorW: 4.0,
        doorH: 3.9,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xf1f5f9),
        trimColor: new THREE.Color(0xcbd5e1),
        awningColor: new THREE.Color(0xdc2626),
        theme: 'hospital',
        elevatorRoofY: 157.22,
        elevatorRoofX: bx + 2,
        elevatorRoofZ: bz + 9.2,
      });
      // 30-Story Regional Medical Hospital Glass/Stone Tower (`y = 25 .. 156m`) + Glowing Red Medical Cross & Rooftop Heliport!
      shellGlassBoxes.push({ x: bx + 2, y: 90.5, z: bz, w: 30, h: 131, d: 28, color: new THREE.Color(0xb8d8e8) });
      shellStoneBoxes.push(
        { x: bx + 2, y: 156.5, z: bz, w: 31.6, h: 1.2, d: 29.6, color: new THREE.Color(0xf8fafc) },
        { x: bx + 2, y: 157.14, z: bz - 1.5, w: 15.6, h: 0.12, d: 15.6, color: new THREE.Color(0x334155) },
      );
      emissiveBoxes.push(
        { x: bx - 13.2, y: 132, z: bz, w: 0.4, h: 9.2, d: 2.8, color: new THREE.Color(0xef4444) },
        { x: bx - 13.2, y: 132, z: bz, w: 0.4, h: 2.8, d: 9.2, color: new THREE.Color(0xef4444) },
        // Rooftop Emergency Medical Helipad `H` Emblem & Perimeter Approach Beacons
        { x: bx + 2 - 2.2, y: 157.22, z: bz - 1.5, w: 0.9, h: 0.05, d: 6.4, color: new THREE.Color(0xfef08a) },
        { x: bx + 2 + 2.2, y: 157.22, z: bz - 1.5, w: 0.9, h: 0.05, d: 6.4, color: new THREE.Color(0xfef08a) },
        { x: bx + 2, y: 157.22, z: bz - 1.5, w: 4.4, h: 0.05, d: 0.9, color: new THREE.Color(0xfef08a) },
        { x: bx + 2 - 7.4, y: 157.28, z: bz - 1.5 - 7.4, w: 0.36, h: 0.22, d: 0.36, color: new THREE.Color(0x22c55e) },
        { x: bx + 2 + 7.4, y: 157.28, z: bz - 1.5 - 7.4, w: 0.36, h: 0.22, d: 0.36, color: new THREE.Color(0x22c55e) },
        { x: bx + 2 - 7.4, y: 157.28, z: bz - 1.5 + 7.4, w: 0.36, h: 0.22, d: 0.36, color: new THREE.Color(0x22c55e) },
        { x: bx + 2 + 7.4, y: 157.28, z: bz - 1.5 + 7.4, w: 0.36, h: 0.22, d: 0.36, color: new THREE.Color(0x22c55e) },
      );
      registerCollider({ minX: bx - 13, maxX: bx + 17, minZ: bz - 14, maxZ: bz + 14, minY: 25.0, roofY: 157.2 });
      addUpperPhysicsTowerBox(bx, 4.65, 157.2, bz, 36, 34);
    }

    // ==========================================================================
    // 9. (120, 120) — VICE EXOTIC MOTORS FLAGSHIP ATRIUM & CORPORATE TOWER (136m!)
    // ==========================================================================
    {
      const bx = 120;
      const bz = 120;
      addEnterableBuilding({
        x: bx,
        z: bz - 2,
        w: 40,
        d: 32,
        totalH: 18.5,
        facing: '+z',
        doorOffset: -7,
        doorW: 4.0,
        doorH: 3.9,
        doorKind: 'glass_door',
        wallColor: new THREE.Color(0xe2e8f0),
        trimColor: new THREE.Color(0x0f172a),
        awningColor: new THREE.Color(0xe11d48),
        theme: 'chop_shop',
        elevatorRoofY: 137.06,
        elevatorRoofZ: bz - 3,
      });
      // Corporate Glass Luxury Tower rising above the Exotic Motors Atrium (`y = 18.5 .. 136m`)
      shellGlassBoxes.push({ x: bx, y: 77.25, z: bz - 3, w: 28, h: 117.5, d: 22, color: new THREE.Color(0xa6c8dc) });
      shellStoneBoxes.push({ x: bx, y: 136.5, z: bz - 3, w: 29.6, h: 1.1, d: 23.6, color: new THREE.Color(0xe2e8f0) });
      emissiveBoxes.push({ x: bx, y: 15.8, z: bz + 14.2, w: 30, h: 0.75, d: 0.25, color: new THREE.Color(0xf43f5e) });
      registerCollider({ minX: bx - 14.8, maxX: bx + 14.8, minZ: bz - 14.8, maxZ: bz + 8.8, minY: 18.5, roofY: 137.05 });
      addUpperPhysicsTowerBox(bx, 18.5, 137.05, bz - 3, 28, 22);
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

    // Elevated Steel-and-Glass Daytime Pedestrian Skybridges across Downtown Avenues (`minY: 36.5`!)
    const skyBridges: Array<[number, number, number, boolean]> = [
      [0, 39.0, -120, true],   // Spans E-W across x = 0 avenue between (-40,-120) and (40,-120)
      [80, 42.0, -40, true],   // Spans E-W across x = 80 avenue between Solaris (40,-40) & Atlantis (120,-40)!
      [40, 37.5, -120, false], // Spans N-S across z = -120 avenue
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
    buildBoxInst(displayWindows, createStorefrontGlass(false), false);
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
