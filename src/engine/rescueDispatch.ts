import { supplyKey, type BuildingDirectory } from './world/buildingAccess';
import type { BuildingFloor } from './world/buildingFloor';

export const RELIEF_BONUS = 2500;

interface Position {
  x: number;
  z: number;
}

interface Resident extends Position {
  id: number;
  hp: number;
  rescuedTimer: number;
  deadTimer: number;
  isPolice: boolean;
  underAttack: boolean;
}

export interface DispatchCue {
  phase: 'rescue' | 'supply' | 'complete';
  instruction: string;
  destination?: Position & { y?: number };
}

/** A call follows one resident. A successful rescue opens a supply run, which
 * can also be finished with an unclaimed case from a different building. */
export class RescueDispatch {
  private residentId: number | null = null;
  private needsSupplies = false;
  private route?: ReturnType<BuildingDirectory['closestSupply']>;
  private retryAt = 0;
  private completedAt = -Infinity;

  tracking(id: number) {
    return this.residentId === id;
  }

  rescued(id: number) {
    if (!this.tracking(id)) return;
    this.residentId = null;
    this.needsSupplies = true;
    this.retryAt = 0;
  }

  collect(now: number) {
    if (!this.needsSupplies) return false;
    this.needsSupplies = false;
    this.route = undefined;
    this.completedAt = now;
    return true;
  }

  cue(now: number, player: Position, residents: readonly Resident[], buildings: BuildingDirectory,
    collected: ReadonlySet<string>, floor: BuildingFloor | null, inside: boolean): DispatchCue | null {
    if (now - this.completedAt < 5) {
      return { phase: 'complete', instruction: `Relief delivered  +${RELIEF_BONUS} points` };
    }
    if (now - this.completedAt < 18) return null;
    if (this.needsSupplies) {
      if (floor) {
        if (collected.has(floor.key)) {
          // Direct the player to the appropriate side of the lift doors.
          const { site, zone, level } = floor;
          const first = site.lobby ? 1 : 0;
          for (let step = 1; step < site.floors; step++) {
            for (const dir of [1, -1]) {
              const target = level + step * dir;
              if (target < first || target >= site.floors || collected.has(supplyKey(site, target))) continue;
              return { phase: 'supply', instruction: `Take the lift to floor ${target + 1}`,
                destination: { x: zone.cx + (dir < 0 ? -1 : 0), y: zone.floorY, z: zone.minZ + 1.3 } };
            }
          }
          return { phase: 'supply', instruction: 'Building searched. Use the exit',
            destination: { x: zone.cx, y: zone.floorY, z: zone.maxZ - 1.4 } };
        }
        return { phase: 'supply', instruction: 'Collect the green case', destination: floor.supplies };
      }
      if (inside) return { phase: 'supply', instruction: 'Search for supplies' };
      if (this.route && (this.route.site.bounds.disabled || collected.has(supplyKey(this.route.site, 0)) ||
          Math.hypot(player.x - this.route.x, player.z - this.route.z) > 195)) {
        this.route = undefined;
        this.retryAt = 0;
      }
      if (!this.route && now >= this.retryAt) {
        this.route = buildings.closestSupply(player.x, player.z, collected);
        this.retryAt = now + 2;
      }
      if (!this.route) return { phase: 'supply', instruction: 'Find a building with supplies' };
      const { x, z, site } = this.route;
      return { phase: 'supply', instruction: `Find supplies in ${site.use.toLowerCase()}`,
        destination: { x, y: site.streetY, z } };
    }
    if (floor || inside) return null;

    let target: Resident | undefined;
    let distance = 115;
    for (const resident of residents) {
      if (resident.isPolice || resident.hp <= 0 || resident.deadTimer > 0 ||
          resident.rescuedTimer > 0 || !resident.underAttack) continue;
      const d = Math.hypot(resident.x - player.x, resident.z - player.z);
      if (this.tracking(resident.id) && d < 150) {
        target = resident;
        break;
      }
      if (d < distance) {
        distance = d;
        target = resident;
      }
    }
    this.residentId = target?.id ?? null;
    if (!target) return null;
    return { phase: 'rescue', instruction: 'Get within 7 m or kill the attacker',
      destination: { x: target.x, z: target.z } };
  }
}
