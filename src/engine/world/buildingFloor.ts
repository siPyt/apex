import * as THREE from 'three';
import { roomFinishes } from './roomFinishes';
import type { FloorMap } from '../gameState';
import { createSpatialColliderSolver, type InteriorZone } from '../viceCityWorld';
import { supplyKey, type BuildingSite, type BuildingUse } from './buildingAccess';

export const FLOOR_LAYER = 1;
const height = 3.65;
const uses: Record<BuildingUse, InteriorZone['theme']> = {
  Apartments: 'mansion', House: 'hood_house', Hotel: 'motel_room',
  Cafe: 'bodega', Offices: 'lobby', Workshop: 'chop_shop', Terminal: 'lobby',
};

interface Part {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  color: number;
}

export type FloorAction = 'supplies' | 'next' | 'previous' | 'street' | 'roof';

/** One furnished floor at the building's world position. Its collision grid and render
 * layer keep baked exterior meshes, street traffic and the player's room separate. */
export class BuildingFloor {
  readonly grid = createSpatialColliderSolver();
  readonly root = new THREE.Group();
  readonly zone: InteriorZone;
  readonly spawn: THREE.Vector3;
  readonly supplies: THREE.Vector3;
  readonly key: string;
  readonly map: FloorMap;
  private readonly parts: Part[] = [];
  private readonly lights: Part[] = [];
  private readonly box = new THREE.BoxGeometry();
  private readonly halfW: number;
  private readonly halfD: number;
  private readonly seed: number;
  private readonly indicator: THREE.InstancedMesh;

  constructor(readonly site: BuildingSite, readonly level: number, readonly street: THREE.Vector3) {
    const { bounds, cx, cz, streetY, roofY, use } = site;
    const w = this.halfW = THREE.MathUtils.clamp((bounds.maxX - bounds.minX) / 2 - 0.3, 5, 12);
    const d = this.halfD = THREE.MathUtils.clamp((bounds.maxZ - bounds.minZ) / 2 - 0.3, 5, 13);
    const floorY = streetY + level * 4.2;
    this.seed = Math.abs(Math.round(cx * 17 + cz * 31) + level * 7);
    this.key = supplyKey(site, level);
    this.map = { cx, cz, halfWidth: w, halfDepth: d, bays: Math.max(2, Math.floor(d / 3.4)) };
    this.zone = {
      minX: cx - w, maxX: cx + w, minZ: cz - d, maxZ: cz + d,
      cx, cz, floorY, ceilY: floorY + height, roofY, rotY: 0, theme: uses[use],
    };
    this.root.name = `${use} / ${level + 1}`;
    this.root.position.set(cx, floorY, cz);
    this.spawn = new THREE.Vector3(cx, floorY, cz + d - 2.65);
    this.supplies = new THREE.Vector3(cx + (this.seed % 2 ? -1 : 1) * (w - 1.25), floorY, cz - d + 1.25);
    this.buildRooms();
    this.batch(this.parts, roomFinishes(this.parts, this.map));
    this.batch(this.lights, new THREE.MeshBasicMaterial());

    const x = this.supplies.x - cx, z = this.supplies.z - cz;
    this.indicator = this.batch([
      { x, y: 0.64, z, w: 1.1, h: 0.76, d: 0.72, color: 0x075c52 },
      { x, y: 1.06, z, w: 1.14, h: 0.09, d: 0.76, color: 0x28ffbc },
      { x, y: 0.69, z: z + 0.37, w: 0.42, h: 0.105, d: 0.02, color: 0xeafff7 },
      { x, y: 0.69, z: z + 0.37, w: 0.105, h: 0.42, d: 0.02, color: 0xeafff7 },
      { x, y: 1.78, z, w: 0.065, h: 1.3, d: 0.065, color: 0x49ffcd },
    ], new THREE.MeshBasicMaterial());
  }

  private batch(parts: Part[], material: THREE.Material) {
    const batch = new THREE.InstancedMesh(this.box, material, parts.length);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    parts.forEach((p, i) => {
      batch.setMatrixAt(i, matrix.makeScale(p.w, p.h, p.d).setPosition(p.x, p.y, p.z));
      batch.setColorAt(i, color.setHex(p.color));
    });
    batch.layers.set(FLOOR_LAYER);
    batch.receiveShadow = true;
    this.root.add(batch);
    return batch;
  }

  private part(x: number, y: number, z: number, w: number, h: number, d: number,
    color: number, solid = false, lit = false) {
    (lit ? this.lights : this.parts).push({ x, y, z, w, h, d, color });
    if (!solid) return;
    const { cx, cz, floorY } = this.zone;
    this.grid.registerCollider({
      minX: cx + x - w / 2, maxX: cx + x + w / 2,
      minZ: cz + z - d / 2, maxZ: cz + z + d / 2,
      roofY: floorY + y + h / 2,
    });
  }

  private buildRooms() {
    const { halfW: w, halfD: d, seed } = this;
    const accent = [0x185353, 0x9c4638, 0x254b72, 0x68516f, 0x75532d][seed % 5];
    const { bays } = this.map;
    const span = 2 * d / bays;
    const wing = w - 1.75;
    const wood = 0x915c39, plaster = 0xddd3bf, metal = 0x252d36;
    this.part(0, -0.08, 0, w * 2, 0.16, d * 2, 0x58473f);
    this.part(0, height + 0.1, 0, w * 2, 0.2, d * 2, 0xe5dbcb);
    this.part(0, -0.006, 0, w * 2, 0.024, d * 2, 0xb88961);
    this.part(0, 0.015, 0, 2.64, 0.02, d * 2 - 0.5, accent);
    for (const s of [-1, 1]) {
      this.part(s * 1.22, 0.031, 0, 0.035, 0.01, d * 2 - 0.65, 0xf4bc72);
      this.part(s * (w + 0.12), height / 2, 0, 0.24, height, d * 2, plaster, true);
      this.part(0, height / 2, s * (d + 0.12), w * 2 + 0.48, height, 0.24, plaster, true);
      this.part(s * (w - 0.05), 0.35, 0, 0.12, 0.7, d * 2, wood);
      // The cyan door returns to the street. The opposite end serves the upper floors.
      this.part(0, 1.4, s * (d - 0.08), 2.55, 2.8, 0.18, metal);
      for (const leaf of [-1, 1]) {
        this.part(leaf * 0.55, 1.31, s * (d - 0.19), 1.06, 2.62, 0.08, 0x786353);
        this.part(leaf * 0.16, 1.22, s * (d - 0.26), 0.06, 0.64, 0.07, 0xe8bf82);
      }
      this.part(0, 2.87, s * (d - 0.18), 2.55, 0.12, 0.22,
        s === 1 ? 0x41ebf3 : 0xffb74b, false, true);
      this.sign(s === 1 ? 'EXIT' : 'LIFT', s);
      if (s < 0) {
        // Match the three walk-up lift controls. A bar above the arrow marks the roof.
        for (const lane of [-1, 0, 1]) {
          if (lane === -1 && this.level <= (this.site.lobby ? 1 : 0)) continue;
          const roof = lane === 1 || this.level + 1 === this.site.floors && lane === 0;
          const dir = lane < 0 ? -1 : 1;
          const ink = roof ? 0x6df7ff : 0xffc36d;
          this.part(lane, 2.11, -d + .26, .54, .75, .06, metal);
          this.part(lane, 2.08, -d + .31, .06, .36, .04, ink, false, true);
          for (let k = 0; k < 3; k++) {
            this.part(lane, 2.08 + dir * (.22 - k * .06), -d + .31, .07 + k * .13, .06, .04, ink, false, true);
          }
          if (roof) this.part(lane, 2.4, -d + .31, .4, .05, .04, ink, false, true);
        }
      }
      for (let i = 0; i < bays; i++) {
        const start = -d + i * span, z = start + span / 2;
        const x = s * (w - wing / 2);
        if (i) {
          this.part(x, height / 2, start, wing, height, 0.18, plaster, true);
          for (const face of [-1, 1]) {
            this.part(x, 0.17, start + face * 0.11, wing, 0.34, 0.06, wood);
            this.part(x, 1.94, start + face * 0.13, 2.32, 1.46, 0.08, metal);
            this.part(x, 1.94, start + face * 0.18, 2.15, 1.29, 0.03, accent);
            this.part(x + 0.54 * face, 2.16, start + face * 0.21, 0.4, 0.4, 0.03, 0xffc264);
            for (let k = 0; k < 7; k++) {
              const h = 0.18 + ((seed + i + k * 3) % 7) * 0.11;
              this.part(x + (k - 3) * 0.3, 1.32 + h / 2, start + face * 0.24, 0.28, h, 0.03, metal);
            }
          }
        }
        // Recessed windows, dark mullions and a warm cove light in each room.
        this.part(s * (w - 0.1), 1.96, z, 0.18, 2.15, span * 0.66, metal);
        for (const side of [-1, 1]) {
          this.part(s * (w - 0.205), 1.96, z + side * span * 0.156, 0.04, 1.98,
            span * 0.295, i % 2 ? 0x6394a3 : 0x819da8, false, true);
          for (let k = 0; k < 6; k++) {
            const h = 0.22 + ((seed + k * 5 + i + side + 2) % 9) * 0.12;
            const paneZ = z + (side * 0.156 + (k - 2.5) * 0.047) * span;
            this.part(s * (w - 0.24), 0.98 + h / 2, paneZ, 0.025, h, span * 0.046, 0x436177, false, true);
            if (h > 0.65) this.part(s * (w - 0.26), 0.82 + h, paneZ, 0.02, 0.06, 0.1, 0xffd783, false, true);
          }
        }
        this.part(s * (w - 0.26), 0.93, z, 0.41, 0.11, span * 0.68, wood);
        this.part(x, 3.45, z, wing * 0.72, 0.08, 0.27, 0xffdc9e, false, true);
        this.part(s * 1.78, 1.82, start + 0.52, 0.28, height, 1.04, accent, true);
        this.part(s * 1.78, 3.32, z, 0.32, 0.66, span, accent);
        this.part(s * 1.78, 0.16, start + 0.52, 0.34, 0.32, 1.12, metal);
        this.part(s * 1.78, 0.34, start + 0.52, 0.35, 0.04, 1.13, 0xca9e59);
        this.part(s * 1.61, 3.06, z, 0.08, 0.085, span, 0x734833);
        this.part(s * 1.61, 3.14, z, 0.035, 0.036, span - 0.04, 0xffce85, false, true);
        this.part(s * 1.61, 2.16, start + 0.52, 0.09, 0.64, 0.22, metal);
        this.part(s * 1.55, 2.16, start + 0.52, 0.08, 0.46, 0.14, 0xffdc9e, false, true);
        // Keep a clear approach to the case even in a small garage or cafe.
        const hasCase = i === 0 && Math.sign(this.supplies.x - this.zone.cx) === s;
        if (hasCase && wing < 5.6) {
          this.part(x, 0.36, z + 1.18, 2.1, 0.72, 0.78, wood, true);
          this.part(x, 0.78, z + 1.18, 2.16, 0.12, 0.82, plaster);
        } else {
          this.furnish(x, z, i, s, accent);
        }
        if (wing > 6) this.decorateRoom(x, z, s, span, accent);
      }
    }
    for (let i = 0; i < bays; i++) {
      const z = -d + (i + 0.5) * span;
      this.part(0, 3.54, z, 2.2, 0.12, 0.5, metal);
      this.part(0, 3.46, z, 2, 0.05, 0.36, 0xffeed1, false, true);
    }
  }

  // Batch the lettering with the light strips so signs also work without canvas textures.
  private sign(label: 'LIFT' | 'EXIT', side: number) {
    const letters: Record<string, number[]> = {
      L: [4, 4, 4, 4, 7], I: [7, 2, 2, 2, 7], F: [7, 4, 6, 4, 4],
      T: [7, 2, 2, 2, 2], E: [7, 4, 6, 4, 7], X: [5, 5, 2, 5, 5],
    };
    const z = side * (this.halfD - 0.22);
    this.part(0, 3.23, z, 1.75, 0.58, 0.1, 0x172632);
    for (let i = 0; i < label.length; i++) {
      letters[label[i]].forEach((row, j) => {
        for (let k = 0; k < 3; k++) {
          if (!(row & (4 >> k))) continue;
          this.part(-side * (i * 4 + k - 7) * 0.088, 3.23 + (2 - j) * 0.088, z - side * 0.06,
            0.082, 0.082, 0.04, side > 0 ? 0x41ebf3 : 0xffb74b, false, true);
        }
      });
    }
  }

  private decorateRoom(x: number, z: number, side: number, span: number, accent: number) {
    const shelfX = x + side * 0.9, back = z + span / 2 - 0.54;
    this.part(x, 0.025, z, 4.4, 0.02, 4.1, 0x5f5146);
    this.part(x, 0.038, z, 4.12, 0.014, 3.84, accent);
    this.part(shelfX, 0.47, back, 2.48, 0.94, 0.7, 0x734833, true);
    for (let i = 0; i < 3; i++) {
      this.part(shelfX + (i - 1) * 0.79, 0.5, back - 0.36, 0.75, 0.78, 0.05, 0xa3714d);
      this.part(shelfX + (i - 1) * 0.79, 0.74, back - 0.4, 0.36, 0.04, 0.06, 0x332724);
    }
    this.part(shelfX + 0.8, 1.11, back, 0.38, 0.34, 0.38, 0xffe5ba);
    for (const t of [-1, 0, 1]) {
      this.part(shelfX + 0.8 + t * 0.15, t ? 1.4 : 1.61, back, 0.22, 0.48, 0.28, 0x497b51);
    }
    for (let book = 0; book < 5; book++) {
      const h = 0.3 + ((this.seed + book * 3) % 5) * 0.05;
      this.part(shelfX - 0.97 + book * 0.12, 0.94 + h / 2, back, 0.115, h, 0.31, book % 2 ? accent : 0xe4c996);
    }
  }

  private furnish(x: number, z: number, bay: number, side: number, accent: number) {
    const use = this.site.use;
    const steel = 0x303b46, wood = 0x76452e, linen = 0xffeedc;
    const furnitureX = x + side * 0.15;
    const variation = (this.seed + bay + side + 1) % 3;
    // Keep the same clear path around each arrangement, including the supply bay.
    if (use === 'Offices' && variation === 2 && this.halfW >= 8) {
      this.part(x, .76, z, 3.4, .12, 1.22, wood, true);
      for (const end of [-1, 1]) {
        this.part(x + end * 1.18, .38, z, .14, .76, 1.08, steel);
        for (const row of [-1, 1]) {
          this.part(x + end * .84, .31, z + row, .67, .6, .58, accent, true);
          this.part(x + end * .84, .83, z + row * 1.26, .67, .72, .1, accent, true);
          this.part(x + end * .84, .835, z + row * .39, .38, .03, .26, linen);
        }
      }
      this.part(x, .91, z, .45, .18, .28, steel);
      this.part(x, 2.92, z, 2.48, .09, .19, 0xffedc0, false, true);
      for (const end of [-1, 1]) this.part(x + end, 3.3, z, .025, .7, .025, steel);
    } else if (use === 'Cafe' && variation === 1) {
      this.part(x, .51, z, 2.52, 1.02, .92, wood, true);
      this.part(x, 1.06, z, 2.62, .09, 1.02, linen);
      this.part(x + side * .56, 1.38, z, .89, .56, .56, steel);
      this.part(x + side * .56, 1.66, z, .94, .07, .61, 0xba5435);
      for (let cup = 0; cup < 3; cup++) {
        this.part(x - side * (.22 + cup * .26), 1.2, z, .17, .2, .17, linen);
      }
      for (const k of [-1, 1]) {
        this.part(x + k * .88, 2.94, z, .025, 1.42, .025, steel);
        this.part(x + k * .88, 2.28, z, .52, .26, .52, accent);
        this.part(x + k * .88, 2.12, z, .39, .07, .39, 0xffcf83, false, true);
      }
    } else if (use === 'Terminal') {
      // Airport gate benches and departure boards.
      for (const row of [-1, 1]) {
        this.part(x, 0.22, z + row, 3.4, 0.2, 0.5, steel, true);
        for (let seat = -1; seat <= 1; seat++) {
          this.part(x + seat, 0.44, z + row, 0.9, 0.26, 0.84, accent, true);
          this.part(x + seat, 0.9, z + row + 0.36, 0.9, 0.84, 0.12, accent, true);
        }
      }
      this.part(x, 2.75, z, 2.5, 0.95, 0.1, steel);
      for (let row = 0; row < 5; row++) {
        this.part(x, 2.45 + row * 0.15, z, 2.2 - row * 0.18, 0.055, 0.12, 0xffcc66, false, true);
      }
    } else if (use === 'Workshop') {
      for (const offset of [-0.85, 0.85]) {
        this.part(x + offset, 1.25, z, 0.09, 2.5, 1.12, steel, true);
      }
      for (let shelf = 0; shelf < 4; shelf++) {
        this.part(x, 0.18 + shelf * 0.61, z, 1.86, 0.1, 1.08, 0xe78b36, true);
        for (const offset of [-0.43, 0.43]) {
          this.part(x + offset, 0.45 + shelf * 0.61, z, 0.72, 0.44, 0.86,
            (variation + shelf) % 2 ? 0xad8252 : accent);
        }
      }
    } else if (use === 'Cafe') {
      this.part(x, 0.74, z, 1.55, 0.1, 1.05, wood, true);
      this.part(x, 0.38, z, 0.25, 0.76, 0.25, steel);
      for (const s of [-1, 1]) {
        this.part(x, 0.26, z + s, 1.66, 0.52, 0.6, accent, true);
        this.part(x, 0.68, z + s * 1.23, 1.66, 0.78, 0.16, accent, true);
        this.part(x + s * 0.38, 0.86, z, 0.12, 0.16, 0.12, linen);
      }
    } else if (use === 'Offices' || (variation === 1 && use === 'Apartments')) {
      this.part(x, 0.8, z, 2.28, 0.1, 1, wood, true);
      for (const s of [-1, 1]) this.part(x + s, 0.39, z, 0.12, 0.78, 0.92, steel);
      this.part(x, 1.2, z, 1.1, 0.68, 0.13, steel);
      this.part(x, 1.22, z + 0.075, 1.01, 0.51, 0.03, 0x4ba6ae, false, true);
      this.part(x, 0.87, z + 0.32, 0.68, 0.04, 0.21, steel);
      this.part(x, 0.3, z + 1, 0.63, 0.58, 0.62, accent, true);
      this.part(x, 0.82, z + 1.29, 0.63, 0.74, 0.12, accent, true);
    } else if (bay === 0 || use === 'Hotel') {
      this.part(furnitureX, 0.21, z, 2.1, 0.42, 2.48, wood, true);
      this.part(furnitureX, 0.56, z, 2, 0.28, 2.36, linen, true);
      this.part(furnitureX, 0.71, z + 0.61, 2.03, 0.05, 1.16, accent);
      this.part(furnitureX, 0.7, z - 1.24, 2.11, 1.4, 0.14, wood, true);
      for (const s of [-1, 1]) this.part(furnitureX + s * 0.5, 0.8, z - 0.81, 0.8, 0.2, 0.45, linen);
    } else {
      this.part(x, 0.29, z, 2.45, 0.58, 1.02, accent, true);
      this.part(x, 0.78, z - 0.48, 2.45, 0.66, 0.18, accent, true);
      for (const s of [-1, 1]) this.part(x + s, 0.77, z, 0.38, 0.46, 0.72, linen);
      this.part(x, 0.26, z + 1.32, 1.46, 0.52, 0.67, wood, true);
    }
  }

  setCollected(collected: boolean) {
    this.indicator.visible = !collected;
  }

  action(position: THREE.Vector3): FloorAction {
    if (this.indicator.visible && position.distanceTo(this.supplies) < 2.1) return 'supplies';
    const { cx, minZ } = this.zone;
    if (position.z - minZ < 2.3 && Math.abs(position.x - cx) < 1.8) {
      if (position.x < cx - 0.65 && this.level > (this.site.lobby ? 1 : 0)) return 'previous';
      if (position.x > cx + 0.65) return 'roof';
      return this.level + 1 < this.site.floors ? 'next' : 'roof';
    }
    return 'street';
  }

  dispose() {
    this.root.removeFromParent();
    for (const mesh of this.root.children) {
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.material.dispose();
        mesh.dispose();
      }
    }
    this.box.dispose();
  }
}
