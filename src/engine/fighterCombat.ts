import { CLAW_LIMIT, TECHNIQUES, inReach } from './groundPowers';

interface Position { x: number; y: number; z: number }
type Target = Position & { hp: number };

export const STORM_HITS = 6;

/** A full charge survives a missed punch, a vehicle lift or a change of altitude. */
export class StormCharge {
  hits = 0;

  get ready() {
    return this.hits === STORM_HITS;
  }

  add(hits: number) {
    this.hits = Math.min(STORM_HITS, this.hits + hits);
  }

  discharge() {
    if (!this.ready) return false;
    this.hits = 0;
    return true;
  }
}

/** Cull in world space first. Test cover in distance order only until enough
 * contacts have been found, regardless of how the horde was spawned. */
export function nearbyTargets<T extends Target>(
  zombies: readonly T[], origin: Position, range: number, limit: number,
  visible: (z: T) => boolean, accept?: (dx: number, dy: number, dz: number) => boolean,
) {
  const candidates: {z: T; distance2: number}[] = [];
  for (const z of zombies) {
    if (z.hp <= 0) continue;
    const x = z.x-origin.x, y = z.y-origin.y, dz = z.z-origin.z;
    const distance2 = x*x + dz*dz;
    if (distance2 > range*range || Math.abs(y)>3.4 || (accept && !accept(x,y,dz))) continue;
    candidates.push({z, distance2});
  }
  if (candidates.length > limit) candidates.sort((a,b) => a.distance2-b.distance2);
  const result: T[] = [];
  for (const {z} of candidates) {
    if (!visible(z)) continue;
    result.push(z);
    if (result.length === limit) break;
  }
  return result;
}

export function clawTargets<T extends Target>(
  zombies: readonly T[], origin: Position, fx: number, fz: number, visible: (z:T) => boolean,
) {
  return nearbyTargets(zombies,origin,TECHNIQUES.Claws.range,CLAW_LIMIT,visible,
    (x,y,z) => inReach('Claws',x,y,z,fx,fz));
}

/** Stop the rush short of the target so that all three cuts have room to connect. */
export function rushApproach<T extends Target>(
  zombies: readonly T[], origin: Position, yaw: number, visible: (z:T) => boolean,
) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const [target] = nearbyTargets(zombies,origin,10,1,visible,
    (x,y,z) => Math.abs(y) <= 1.8 && fx*x + fz*z >= Math.hypot(x,z)*.88);
  if (!target) return {yaw, distance: 0};
  const dx = target.x-origin.x, dz = target.z-origin.z;
  const distance = Math.max(0, Math.hypot(dx,dz)-3.1);
  return { yaw: distance > 0 ? Math.atan2(dx,dz) : yaw, distance };
}
