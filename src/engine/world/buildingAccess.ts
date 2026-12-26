import type { BuildingCollider, InteriorZone } from '../viceCityWorld';

export type BuildingUse = 'Apartments' | 'Offices' | 'Hotel' | 'House' | 'Workshop' | 'Cafe' | 'Terminal';

export interface BuildingAccess {
  use: BuildingUse;
  streetY?: number;
  topY?: number;
  roofX?: number;
  roofZ?: number;
}

export interface BuildingSite {
  bounds: BuildingCollider;
  lobby?: InteriorZone;
  use: BuildingUse;
  cx: number;
  cz: number;
  streetY: number;
  roofY: number;
  roofX: number;
  roofZ: number;
  floors: number;
}

/** Walk-in buildings keep their existing ground floor, counter and express roof lift. */
export function upperFloors(zone: InteriorZone): BuildingSite | null {
  const floors = Math.floor((zone.roofY - zone.floorY) / 4.2);
  if (floors < 2) return null;
  const use = zone.theme === 'motel_room' ? 'Hotel'
    : zone.theme === 'mansion' || zone.theme === 'hood_house' ? 'Apartments'
    : zone.theme === 'chop_shop' || zone.theme === 'plant_control' ? 'Workshop' : 'Offices';
  return {
    bounds: zone, lobby: zone, use, floors, streetY: zone.floorY,
    roofY: zone.roofY, cx: zone.cx, cz: zone.cz,
    roofX: zone.roofX ?? zone.cx, roofZ: zone.roofZ ?? zone.cz,
  };
}

/** Keep architecture separate from vehicle, scenery and retaining wall colliders. */
export class BuildingDirectory {
  private readonly cells = new Map<string, BuildingSite[]>();
  private readonly size = 80;

  add(bounds: BuildingCollider, access: BuildingAccess): void {
    const streetY = access.streetY ?? 0;
    const roofY = access.topY ?? bounds.roofY;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minZ + bounds.maxZ) / 2;
    const site: BuildingSite = {
      bounds, use: access.use, streetY, roofY, cx, cz,
      roofX: access.roofX ?? cx, roofZ: access.roofZ ?? cz,
      floors: Math.max(1, Math.floor((roofY - streetY) / 4.2)),
    };
    for (let x = Math.floor((bounds.minX - 5) / this.size); x <= (bounds.maxX + 5) / this.size; x++) {
      for (let z = Math.floor((bounds.minZ - 5) / this.size); z <= (bounds.maxZ + 5) / this.size; z++) {
        const key = `${x}:${z}`;
        const list = this.cells.get(key);
        if (list) list.push(site);
        else this.cells.set(key, [site]);
      }
    }
  }

  nearby(x: number, z: number): BuildingSite[] {
    return this.cells.get(`${Math.floor(x / this.size)}:${Math.floor(z / this.size)}`) ?? [];
  }

  /** Any street-facing side works, including facades crossing a grid boundary. */
  entrance(x: number, y: number, z: number): BuildingSite | null {
    let best: BuildingSite | null = null;
    let distance = 4.8;
    for (const site of this.nearby(x, z)) {
      const b = site.bounds;
      if (b.disabled || y > site.streetY + 2.2 || y < site.streetY - 5) continue;
      const dx = Math.max(b.minX - x, 0, x - b.maxX);
      const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
      const d = Math.hypot(dx, dz);
      if (d < distance) {
        distance = d;
        best = site;
      }
    }
    return best;
  }
}

/** Locate the actual doorway instead of directing players into the middle of a wall. */
export function doorway(zone: InteriorZone) {
  const dx = Math.round(Math.sin(zone.rotY));
  const dz = Math.round(Math.cos(zone.rotY));
  const x = zone.cx + dx * (zone.maxX - zone.minX) / 2 + (zone.doorOffset ?? 0) * Math.abs(dz);
  const z = zone.cz + dz * (zone.maxZ - zone.minZ) / 2 + (zone.doorOffset ?? 0) * Math.abs(dx);
  return { x, z, dx, dz };
}
