import type { BuildingCollider, InteriorZone } from '../viceCityWorld';

export type BuildingUse = 'Apartments' | 'Offices' | 'Hotel' | 'House' | 'Workshop' | 'Cafe' | 'Terminal';

export interface BuildingAccess {
  use: BuildingUse;
  /** Horizontal inset of the upper facade above the entrance podium. */
  setback?: number;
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

export function supplyKey(site: BuildingSite, level: number): string {
  return `${site.cx}:${site.cz}:${level}`;
}

/** Cache candidates for indoor movement, walk-up prompts and the 165m radar.
 * Register in construction order to preserve precedence where two rooms meet. */
export class InteriorIndex {
  private readonly cells = new Map<string, InteriorZone[]>();
  private readonly empty: readonly InteriorZone[] = [];
  private readonly size = 128;

  add(zone: InteriorZone) {
    const fromX = Math.min(zone.minX - 165, (zone.roofX ?? zone.cx) - 12);
    const fromZ = Math.min(zone.minZ - 165, (zone.roofZ ?? zone.cz) - 12);
    const toX = Math.max(zone.maxX + 165, (zone.roofX ?? zone.cx) + 12);
    const toZ = Math.max(zone.maxZ + 165, (zone.roofZ ?? zone.cz) + 12);
    for (let x = Math.floor(fromX / this.size); x <= Math.floor(toX / this.size); x++) {
      for (let z = Math.floor(fromZ / this.size); z <= Math.floor(toZ / this.size); z++) {
        const key = x + ':' + z;
        const list = this.cells.get(key);
        if (list) list.push(zone);
        else this.cells.set(key, [zone]);
      }
    }
  }

  nearby(x: number, z: number) {
    return this.cells.get(Math.floor(x / this.size) + ':' + Math.floor(z / this.size)) ?? this.empty;
  }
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

  *streetBuildings() {
    const seen = new Set<BuildingSite>();
    for (const cell of this.cells.values()) {
      for (const site of cell) {
        if (site.bounds.disabled || seen.has(site)) continue;
        seen.add(site);
        yield site.bounds;
      }
    }
  }

  /** Pick a sidewalk that actually resolves to this building's ground floor. */
  closestSupply(x: number, z: number, collected: ReadonlySet<string>) {
    let best: { site: BuildingSite; x: number; z: number } | undefined;
    let distance = 160;
    const radius = Math.ceil(distance / this.size);
    const seen = new Set<BuildingSite>();
    for (let i = -radius; i <= radius; i++) {
      for (let j = -radius; j <= radius; j++) {
        for (const site of this.nearby(x + i * this.size, z + j * this.size)) {
          if (seen.has(site)) continue;
          seen.add(site);
          const b = site.bounds;
          if (b.disabled || collected.has(supplyKey(site, 0))) continue;
          for (const [sx, sz] of [
            [site.cx, b.minZ - 2.5], [site.cx, b.maxZ + 2.5],
            [b.minX - 2.5, site.cz], [b.maxX + 2.5, site.cz],
          ]) {
            const d = Math.hypot(sx - x, sz - z);
            if (d >= distance || this.entrance(sx, site.streetY, sz) !== site) continue;
            distance = d;
            best = { site, x: sx, z: sz };
          }
        }
      }
    }
    return best;
  }

  /** Two streamed district meshes can overlap. Give already placed buildings
   * and their sidewalks priority over a duplicate landscape sample. */
  overlaps(minX: number, maxX: number, minZ: number, maxZ: number): boolean {
    for (let x = Math.floor(minX / this.size); x <= Math.floor(maxX / this.size); x++) {
      for (let z = Math.floor(minZ / this.size); z <= Math.floor(maxZ / this.size); z++) {
        const sites = this.cells.get(`${x}:${z}`);
        if (!sites) continue;
        for (const { bounds: b } of sites) {
          if (minX < b.maxX + 1.5 && maxX > b.minX - 1.5 &&
              minZ < b.maxZ + 1.5 && maxZ > b.minZ - 1.5) return true;
        }
      }
    }
    return false;
  }

  /** Any street-facing side works, including facades crossing a grid boundary. */
  entrance(x: number, y: number, z: number, terrainY?: number): BuildingSite | null {
    let best: BuildingSite | null = null;
    let distance = 4.8;
    for (const site of this.nearby(x, z)) {
      const b = site.bounds;
      const onSlope = terrainY !== undefined && Math.abs(y - terrainY) < 1.2;
      if (b.disabled || (!onSlope && (y > site.streetY + 2.2 || y < site.streetY - 5))) continue;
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

/** Avoid placing the player inside a display, workbench or reception counter. */
export function indoorLanding(zone: InteriorZone,
  blocked: (x: number, z: number, pad: number, y: number) => BuildingCollider | null) {
  const { x, z, dx, dz } = doorway(zone);
  for (const depth of [1.6, 2.4, 3.2, 4, 4.8, 5.6]) {
    for (const side of [0, -0.8, 0.8, -1.6, 1.6, -2.4, 2.4]) {
      const px = x - dx * depth + dz * side, pz = z - dz * depth - dx * side;
      if (px < zone.minX + 0.5 || px > zone.maxX - 0.5 ||
          pz < zone.minZ + 0.5 || pz > zone.maxZ - 0.5) continue;
      const wall = blocked(px, pz, 0.45, zone.floorY);
      if (!wall || wall.roofY <= zone.floorY + 0.5) return { x: px, z: pz };
    }
  }
  return { x: zone.cx, z: zone.cz };
}
