import type * as CANNON from 'cannon-es';
import type { VehicleTurnState, WorldVehicle } from '../viceCityWorld';
import { getRightHandLaneOffset, type RoadCorridor } from './roadNetwork';
import {
  getGroundHeightAt,
  isCityParkBlock,
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
} from './worldLayout';

const DEFAULT_HALF_W = 0.96;
const DEFAULT_HALF_H = 0.66;
const DEFAULT_HALF_L = 2.25;
const SIDEWALK_CURB_HALF_WIDTH = 13.2;
const CROSSWALK_JUNCTION_HALF_SPAN = 19.5;
const SEGMENT_COLLISION_PAD = 0.08;

/** Extracts oriented collision half-extents for a physics vehicle chassis. */
export function getVehicleHalfExtents(v: WorldVehicle): {
  halfW: number;
  halfH: number;
  halfL: number;
} {
  const shape = v.body.shapes[0] as CANNON.Box | undefined;
  const he = shape && 'halfExtents' in shape ? shape.halfExtents : undefined;
  return {
    halfW: he ? Math.max(0.65, he.x) : DEFAULT_HALF_W,
    halfH: he ? Math.max(0.45, he.y) : DEFAULT_HALF_H,
    halfL: he ? Math.max(1.4, he.z) : DEFAULT_HALF_L,
  };
}

/** Computes world XZ forward unit vector (+Z local rotated by body quaternion). */
function getVehicleForwardXZ(v: WorldVehicle): { fx: number; fz: number } {
  const { x: qx, y: qy, z: qz, w: qw } = v.body.quaternion;
  const rawX = 2 * (qx * qz + qw * qy);
  const rawZ = 1 - 2 * (qx * qx + qy * qy);
  const mag = Math.hypot(rawX, rawZ);
  if (mag > 1e-5) {
    return { fx: rawX / mag, fz: rawZ / mag };
  }
  const sign = Math.sign(v.driveDir || 1);
  return v.driveAxis === 'x' ? { fx: sign, fz: 0 } : { fx: 0, fz: sign };
}

/** Evaluates position and normalized tangent along a quadratic Bezier turn curve. */
export function evaluateBezierTurn(
  turn: VehicleTurnState,
  tRaw: number,
): { x: number; z: number; tangentX: number; tangentZ: number } {
  const t = Math.max(0, Math.min(1, tRaw));
  const u = 1 - t;

  const x = u * u * turn.startX + 2 * u * t * turn.ctrlX + t * t * turn.endX;
  const z = u * u * turn.startZ + 2 * u * t * turn.ctrlZ + t * t * turn.endZ;

  const dxdt = 2 * u * (turn.ctrlX - turn.startX) + 2 * t * (turn.endX - turn.ctrlX);
  const dzdt = 2 * u * (turn.ctrlZ - turn.startZ) + 2 * t * (turn.endZ - turn.ctrlZ);
  const mag = Math.hypot(dxdt, dzdt);
  if (mag > 1e-6) {
    return { x, z, tangentX: dxdt / mag, tangentZ: dzdt / mag };
  }

  const fallbackX = turn.endX - turn.startX;
  const fallbackZ = turn.endZ - turn.startZ;
  const fbMag = Math.hypot(fallbackX, fallbackZ);
  if (fbMag > 1e-6) {
    return { x, z, tangentX: fallbackX / fbMag, tangentZ: fallbackZ / fbMag };
  }
  return { x, z, tangentX: 0, tangentZ: 1 };
}

/**
 * Builds a smooth 90° intersection Bezier turn onto `targetCorridor` after validating
 * approach alignment (`entryDot >= -1.5`), target corridor bounds, and bridge/road deck
 * support across the full arc and downstream exit so vehicles never drive off bridges.
 */
export function createBridgeSafeTurnArc(
  v: WorldVehicle,
  targetCorridor: RoadCorridor,
  newDir: number,
  laneIndex: 0 | 1 = 0,
): { turnState: VehicleTurnState; newLaneCoord: number } | null {
  if (targetCorridor.axis === v.driveAxis) return null;

  const dirSign = Math.sign(v.driveDir || 1);
  const newDirSign = Math.sign(newDir || 1);
  const newLaneCoord = targetCorridor.coord + getRightHandLaneOffset(targetCorridor.axis, newDirSign, laneIndex);

  const startX = v.body.position.x;
  const startZ = v.body.position.z;
  const fwdX = v.driveAxis === 'x' ? dirSign : 0;
  const fwdZ = v.driveAxis === 'z' ? dirSign : 0;
  const exitX = targetCorridor.axis === 'x' ? newDirSign : 0;
  const exitZ = targetCorridor.axis === 'z' ? newDirSign : 0;

  const ctrlX = targetCorridor.axis === 'x' ? startX : newLaneCoord;
  const ctrlZ = targetCorridor.axis === 'x' ? newLaneCoord : startZ;

  // Reject late turns once a car has already passed the target lane to avoid backward hooks
  const entryDot = (ctrlX - startX) * fwdX + (ctrlZ - startZ) * fwdZ;
  if (entryDot < -1.5) return null;

  const exitReach = Math.max(9.5, Math.min(18.5, Math.max(entryDot, 11.5)));
  const endX = ctrlX + exitX * exitReach;
  const endZ = ctrlZ + exitZ * exitReach;

  const endAlong = targetCorridor.axis === 'x' ? endX : endZ;
  if (endAlong < targetCorridor.minAlong + 6 || endAlong > targetCorridor.maxAlong - 6) {
    return null;
  }

  const draftTurn: VehicleTurnState = {
    active: true,
    progress: 0,
    arcLen: 16,
    startX,
    startZ,
    ctrlX,
    ctrlZ,
    endX,
    endZ,
  };

  // Probe the full turn curve, lateral bridge deck shoulders (±2.4m), and downstream exit for water/voids
  const probeTs = [0.2, 0.4, 0.6, 0.8, 1.0];
  for (const ptT of probeTs) {
    const pt = evaluateBezierTurn(draftTurn, ptT);
    if (getGroundHeightAt(pt.x, pt.z, v.body.position.y) < -0.05) {
      return null;
    }
    const perpX = -pt.tangentZ * 2.4;
    const perpZ = pt.tangentX * 2.4;
    if (
      getGroundHeightAt(pt.x + perpX, pt.z + perpZ, v.body.position.y) < -0.05 ||
      getGroundHeightAt(pt.x - perpX, pt.z - perpZ, v.body.position.y) < -0.05
    ) {
      return null;
    }
  }
  for (const lookahead of [8, 16]) {
    const lx = endX + exitX * lookahead;
    const lz = endZ + exitZ * lookahead;
    if (getGroundHeightAt(lx, lz, v.body.position.y) < -0.05) {
      return null;
    }
  }

  let arcLen = 0;
  let prevX = startX;
  let prevZ = startZ;
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const pt = evaluateBezierTurn(draftTurn, i / steps);
    arcLen += Math.hypot(pt.x - prevX, pt.z - prevZ);
    prevX = pt.x;
    prevZ = pt.z;
  }
  draftTurn.arcLen = Math.max(2, arcLen);

  return { turnState: draftTurn, newLaneCoord };
}

/**
 * Computes minimum distance and normalized separation direction (from A toward B)
 * between two 2D line segments `A0-A1` and `B0-B1`.
 */
function closestSegmentPair2D(
  ax0: number,
  az0: number,
  ax1: number,
  az1: number,
  bx0: number,
  bz0: number,
  bx1: number,
  bz1: number,
): { distSq: number; nx: number; nz: number } {
  const ux = ax1 - ax0;
  const uz = az1 - az0;
  const vx = bx1 - bx0;
  const vz = bz1 - bz0;
  const wx = ax0 - bx0;
  const wz = az0 - bz0;

  const a = ux * ux + uz * uz;
  const b = ux * vx + uz * vz;
  const c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz;
  const e = vx * wx + vz * wz;
  const D = a * c - b * b;

  let sc: number;
  let sN: number;
  let sD = D;
  let tc: number;
  let tN: number;
  let tD = D;

  if (D < 1e-7) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }

  sc = Math.abs(sN) < 1e-7 ? 0 : sN / sD;
  tc = Math.abs(tN) < 1e-7 ? 0 : tN / tD;

  const dx = bx0 + tc * vx - (ax0 + sc * ux);
  const dz = bz0 + tc * vz - (az0 + sc * uz);
  const distSq = dx * dx + dz * dz;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    return { distSq, nx: dx / dist, nz: dz / dist };
  }
  return { distSq: 0, nx: 0, nz: 0 };
}

interface VehicleCollisionMeta {
  v: WorldVehicle;
  halfW: number;
  halfL: number;
  fx: number;
  fz: number;
  axle: number;
  rad: number;
}

/**
 * Separates overlapping active vehicles using dual-axle oriented capsules, damps closing
 * velocities, and sets `brakeHoldTimer` on rear/oncoming vehicles so traffic stacks cleanly.
 */
export function resolveActiveVehicleCollisions(vehicles: WorldVehicle[]): void {
  const active: VehicleCollisionMeta[] = [];
  for (const v of vehicles) {
    if (v.exploded || v.isHeld || v.isThrown) continue;
    const { halfW, halfL } = getVehicleHalfExtents(v);
    const { fx, fz } = getVehicleForwardXZ(v);
    const rad = halfW + SEGMENT_COLLISION_PAD;
    const axle = Math.max(0.15, halfL - halfW * 0.8);
    active.push({ v, halfW, halfL, fx, fz, axle, rad });
  }

  const count = active.length;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const a = active[i];
      for (let j = i + 1; j < count; j++) {
        const b = active[j];
        const ap = a.v.body.position;
        const bp = b.v.body.position;

        // Broadphase + vertical bridge separation check
        if (Math.abs(ap.y - bp.y) > 2.2) continue;
        const reach = a.halfL + b.halfL + 1.2;
        const cdx = bp.x - ap.x;
        const cdz = bp.z - ap.z;
        if (Math.abs(cdx) > reach || Math.abs(cdz) > reach) continue;

        const seg = closestSegmentPair2D(
          ap.x - a.fx * a.axle,
          ap.z - a.fz * a.axle,
          ap.x + a.fx * a.axle,
          ap.z + a.fz * a.axle,
          bp.x - b.fx * b.axle,
          bp.z - b.fz * b.axle,
          bp.x + b.fx * b.axle,
          bp.z + b.fz * b.axle,
        );

        const sumRad = a.rad + b.rad;
        if (seg.distSq >= sumRad * sumRad) continue;

        let nx = seg.nx;
        let nz = seg.nz;
        let penetration: number;

        if (seg.distSq > 1e-6) {
          penetration = sumRad - Math.sqrt(seg.distSq);
        } else {
          // Crossing/heavy core overlap: separate along center-to-center (or forward fallback)
          const cDist = Math.hypot(cdx, cdz);
          if (cDist > 1e-4) {
            nx = cdx / cDist;
            nz = cdz / cDist;
          } else {
            nx = a.fx;
            nz = a.fz;
          }
          const projA = Math.abs(a.fx * nx + a.fz * nz) * a.axle + a.rad;
          const projB = Math.abs(b.fx * nx + b.fz * nz) * b.axle + b.rad;
          penetration = Math.max(0.25, projA + projB - cDist);
        }

        const push = penetration * 0.52;
        ap.x -= nx * push;
        ap.z -= nz * push;
        bp.x += nx * push;
        bp.z += nz * push;

        if (pass === 0) {
          const av = a.v.body.velocity;
          const bv = b.v.body.velocity;
          const closing = (av.x - bv.x) * nx + (av.z - bv.z) * nz;
          if (closing > 0) {
            const impulse = closing * 0.6;
            av.x -= nx * impulse;
            av.z -= nz * impulse;
            bv.x += nx * (closing * 0.35);
            bv.z += nz * (closing * 0.35);
          }

          if (a.fx * nx + a.fz * nz > 0.25) {
            a.v.brakeHoldTimer = Math.max(a.v.brakeHoldTimer ?? 0, 0.75);
          }
          if (-(b.fx * nx + b.fz * nz) > 0.25) {
            b.v.brakeHoldTimer = Math.max(b.v.brakeHoldTimer ?? 0, 0.75);
          }
        }
      }
    }
  }
}

/**
 * Tests whether a moving vehicle (`speed > 3.2 m/s`) strikes a pedestrian/zombie at `(px, py, pz)`
 * in the vehicle's oriented chassis footprint while respecting vertical bridge/overpass separation.
 */
export function testVehicleHitCharacter(
  v: WorldVehicle,
  px: number,
  py: number,
  pz: number,
): boolean {
  if (v.exploded || v.isHeld) return false;
  const vx = v.body.velocity.x;
  const vz = v.body.velocity.z;
  if (vx * vx + vz * vz <= 3.2 * 3.2 && !v.isThrown) return false;

  const { halfW, halfH, halfL } = getVehicleHalfExtents(v);
  if (Math.abs(v.body.position.y - (py + 0.9)) > halfH + 1.8) return false;

  const { fx, fz } = getVehicleForwardXZ(v);
  const dx = px - v.body.position.x;
  const dz = pz - v.body.position.z;

  const localFwd = Math.abs(dx * fx + dz * fz);
  const localSide = Math.abs(-dx * fz + dz * fx);
  return localSide <= halfW + 0.32 && localFwd <= halfL + 0.35;
}

function findNearestCoord(sorted: number[], value: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(sorted[lo - 1] - value) < Math.abs(sorted[lo] - value)) {
    return sorted[lo - 1];
  }
  return sorted[lo];
}

/**
 * Keeps calm pedestrians strictly on raised sidewalks mid-block while allowing crossings
 * through painted intersection crosswalk zones (`within 19.5m` of cross-streets).
 */
export function constrainCalmPedestrianStep(
  curX: number,
  curZ: number,
  nextX: number,
  nextZ: number,
): { x: number; z: number; hitCurb: boolean } {
  const bx = Math.round((nextX - 40) / 80) * 80 + 40;
  const bz = Math.round((nextZ - 40) / 80) * 80 + 40;
  if (isCityParkBlock(bx, bz)) {
    return { x: nextX, z: nextZ, hitCurb: false };
  }

  let outX = nextX;
  let outZ = nextZ;
  let hitCurb = false;

  const nearestAx = findNearestCoord(TRAFFIC_AVENUES_X, nextX);
  const nearestAz = findNearestCoord(TRAFFIC_AVENUES_Z, nextZ);

  const inGridBoundsX = nearestAx >= -1600 && nearestAx <= 320 && Math.abs(nextZ) <= 1780;
  const inGridBoundsZ = Math.abs(nextX) <= 1620 && Math.abs(nearestAz) <= 1780;

  if (
    inGridBoundsX &&
    Math.abs(nextX - nearestAx) < SIDEWALK_CURB_HALF_WIDTH &&
    Math.abs(nextZ - nearestAz) > CROSSWALK_JUNCTION_HALF_SPAN &&
    getGroundHeightAt(nearestAx, nextZ, 0) >= -0.05
  ) {
    const curbSide = (curX - nearestAx !== 0 ? curX - nearestAx : nextX - nearestAx) >= 0 ? 1 : -1;
    outX = nearestAx + curbSide * SIDEWALK_CURB_HALF_WIDTH;
    hitCurb = true;
  }

  if (
    inGridBoundsZ &&
    Math.abs(nextZ - nearestAz) < SIDEWALK_CURB_HALF_WIDTH &&
    Math.abs(outX - nearestAx) > CROSSWALK_JUNCTION_HALF_SPAN &&
    getGroundHeightAt(outX, nearestAz, 0) >= -0.05
  ) {
    const curbSide = (curZ - nearestAz !== 0 ? curZ - nearestAz : nextZ - nearestAz) >= 0 ? 1 : -1;
    outZ = nearestAz + curbSide * SIDEWALK_CURB_HALF_WIDTH;
    hitCurb = true;
  }

  return { x: outX, z: outZ, hitCurb };
}

/**
 * Computes lateral-deflected ragdoll knockback impulse when a moving vehicle strikes a zombie
 * without fatally crushing or slicing through its torso.
 */
export function computeVehicleKnockbackImpulse(
  v: WorldVehicle,
  px: number,
  pz: number,
): { x: number; y: number; z: number } {
  const vx = v.body.velocity.x;
  const vz = v.body.velocity.z;
  const speed = Math.hypot(vx, vz);
  const { fx, fz } = getVehicleForwardXZ(v);
  const rx = -fz;
  const rz = fx;
  const dx = px - v.body.position.x;
  const dz = pz - v.body.position.z;
  const sideOffset = dx * rx + dz * rz;
  const sideSign = sideOffset >= 0 ? 1 : -1;
  const sidePush = sideSign * (4.5 + Math.min(6.5, speed * 0.25));
  return {
    x: vx * 1.1 + rx * sidePush,
    y: Math.min(16, 7.8 + speed * 0.24),
    z: vz * 1.1 + rz * sidePush,
  };
}

export interface VehicleOBBContact {
  vehicle: WorldVehicle;
  penetration: number;
  /** Outward unit normal in XZ pointing FROM vehicle hull TOWARD character. */
  nx: number;
  nz: number;
  /** World XZ point on the vehicle hull where contact occurred. */
  contactX: number;
  contactZ: number;
  /** Vehicle-local coordinates of character (+fwd = front bumper, +side = right side). */
  localFwd: number;
  localSide: number;
  /** Smooth unit tangent direction around the nearer bumper end of the vehicle. */
  tangentX: number;
  tangentZ: number;
}

export interface CharacterVehicleStepResult {
  x: number;
  z: number;
  roofSupportY: number | null;
  hit: VehicleOBBContact | null;
}

/**
 * Resolves a character cylinder `(px, footY, pz, charRadius)` against all active `WorldVehicle`
 * oriented bounding boxes (with rounded bumper corners so characters smoothly glide around fenders
 * and bumpers without snagging or ever walking through a car, SWAT truck, SUV, or bus).
 */
export function resolveCharacterVsVehicles(
  px: number,
  footY: number,
  pz: number,
  charRadius: number,
  vehicles: ReadonlyArray<WorldVehicle>,
  goalDirX = 0,
  goalDirZ = 0,
): CharacterVehicleStepResult {
  let curX = px;
  let curZ = pz;
  let roofSupportY: number | null = null;
  let primaryHit: VehicleOBBContact | null = null;

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.exploded || v.isHeld || v.playerDriven) continue;

      const cx = v.body.position.x;
      const cy = v.body.position.y;
      const cz = v.body.position.z;

      // Fast XZ broadphase (handles up to 12.5m angled buses and heavy trucks with full bumper margin)
      const bdx = curX - cx;
      const bdz = curZ - cz;
      if (Math.abs(bdx) > 10.5 || Math.abs(bdz) > 10.5) continue;

      const { halfW, halfH, halfL } = getVehicleHalfExtents(v);
      const carTopY = cy + halfH;
      const carBottomY = cy - halfH;

      // Vertical separation (overpasses, bridges, flying overhead, or standing on roof)
      if (footY >= carTopY + 0.14 || footY + 1.72 <= carBottomY + 0.10) continue;

      const { fx, fz } = getVehicleForwardXZ(v);
      // Vehicle right axis (+X local)
      const rx = fz;
      const rz = -fx;

      const localFwd = bdx * fx + bdz * fz;
      const localSide = bdx * rx + bdz * rz;

      // Walkable vehicle roof when character is above roof height (e.g. jumped/landed on bus or car)
      if (footY >= carTopY - 0.38) {
        if (Math.abs(localSide) <= halfW + charRadius * 0.65 && Math.abs(localFwd) <= halfL + charRadius * 0.65) {
          roofSupportY = roofSupportY === null ? carTopY : Math.max(roofSupportY, carTopY);
        }
        continue;
      }

      // Rounded-rectangle OBB so bumper corners smoothly guide characters around cars
      const cornerR = Math.min(0.36, halfW * 0.36);
      const coreW = Math.max(0.12, halfW - cornerR);
      const coreL = Math.max(0.25, halfL - cornerR);
      const minDist = cornerR + charRadius;

      const clampedSide = Math.max(-coreW, Math.min(coreW, localSide));
      const clampedFwd = Math.max(-coreL, Math.min(coreL, localFwd));
      const ox = localSide - clampedSide;
      const oz = localFwd - clampedFwd;
      const distSq = ox * ox + oz * oz;

      if (distSq >= minDist * minDist) continue;

      let penetration: number;
      let lnx: number;
      let lnz: number;
      let hullSide: number;
      let hullFwd: number;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        penetration = minDist - dist + 1e-4;
        lnx = ox / dist;
        lnz = oz / dist;
        hullSide = clampedSide + lnx * cornerR;
        hullFwd = clampedFwd + lnz * cornerR;
      } else {
        const penSide = coreW + minDist - Math.abs(localSide);
        const penFwd = coreL + minDist - Math.abs(localFwd);
        if (penSide <= penFwd) {
          penetration = penSide + 1e-4;
          lnx = localSide >= 0 ? 1 : -1;
          lnz = 0;
          hullSide = lnx * halfW;
          hullFwd = localFwd;
        } else {
          penetration = penFwd + 1e-4;
          lnx = 0;
          lnz = localFwd >= 0 ? 1 : -1;
          hullSide = localSide;
          hullFwd = lnz * halfL;
        }
      }

      const nx = rx * lnx + fx * lnz;
      const nz = rz * lnx + fz * lnz;
      curX += nx * penetration;
      curZ += nz * penetration;

      // Choose smart go-around tangent toward the nearer bumper (biased by goal direction when tangential)
      const t1x = -nz;
      const t1z = nx;
      const t2x = nz;
      const t2z = -nx;
      const endSign = localFwd >= 0 ? 1 : -1;
      const nearBumperX = fx * endSign;
      const nearBumperZ = fz * endSign;
      const score1 = t1x * nearBumperX + t1z * nearBumperZ + (t1x * goalDirX + t1z * goalDirZ) * 0.85;
      const score2 = t2x * nearBumperX + t2z * nearBumperZ + (t2x * goalDirX + t2z * goalDirZ) * 0.85;
      const tangentX = score1 >= score2 ? t1x : t2x;
      const tangentZ = score1 >= score2 ? t1z : t2z;

      if (!primaryHit || penetration > primaryHit.penetration) {
        primaryHit = {
          vehicle: v,
          penetration,
          nx,
          nz,
          contactX: cx + rx * hullSide + fx * hullFwd,
          contactZ: cz + rz * hullSide + fz * hullFwd,
          localFwd,
          localSide,
          tangentX,
          tangentZ,
        };
      }
    }
    // A second sweep is useful only after a contact displaced the character.
    if (!primaryHit) break;
  }

  return {
    x: curX,
    z: curZ,
    roofSupportY,
    hit: primaryHit,
  };
}
