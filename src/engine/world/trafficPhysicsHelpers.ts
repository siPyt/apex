import * as THREE from 'three';
import type { VehicleTurnState, WorldVehicle } from '../viceCityWorld';
import { getRightHandLaneOffset, type RoadCorridor } from './roadNetwork';
import { getGroundHeightAt, isCityParkBlock } from './worldLayout';

export function getVehicleHalfExtents(v: WorldVehicle): { halfW: number; halfL: number } {
  const shape = v.body.shapes[0];
  if (shape && 'halfExtents' in shape) {
    const he = (shape as { halfExtents: { x: number; z: number } }).halfExtents;
    return { halfW: he.x, halfL: he.z };
  }
  return { halfW: 0.96, halfL: 2.35 };
}

/**
 * Initiates a smooth 90° Quadratic-Bezier arc turn onto `targetCorridor` while verifying every point
 * along the curve stays safely over drivable road/bridge deck (never off bridge railings into water).
 */
export function createBridgeSafeTurnArc(
  v: WorldVehicle,
  targetCorridor: RoadCorridor,
  newDir: 1 | -1,
  laneIdx: 0 | 1,
): { newLaneCoord: number; turnState: VehicleTurnState } | null {
  const vx = v.body.position.x;
  const vz = v.body.position.z;
  const refY = v.body.position.y;
  const newLaneCoord =
    targetCorridor.coord + getRightHandLaneOffset(targetCorridor.axis, newDir, laneIdx);

  const arcReach = 11.5;
  let ctrlX = vx;
  let ctrlZ = vz;
  let endX = vx;
  let endZ = vz;

  if (v.driveAxis === 'z' && targetCorridor.axis === 'x') {
    ctrlX = vx;
    ctrlZ = newLaneCoord;
    endX = ctrlX + newDir * arcReach;
    endZ = newLaneCoord;
  } else if (v.driveAxis === 'x' && targetCorridor.axis === 'z') {
    ctrlX = newLaneCoord;
    ctrlZ = vz;
    endX = newLaneCoord;
    endZ = ctrlZ + newDir * arcReach;
  } else {
    return null;
  }

  const entryDot = v.driveAxis === 'z' ? (ctrlZ - vz) * v.driveDir : (ctrlX - vx) * v.driveDir;
  if (entryDot < -1.5) {
    return null;
  }

  const endAlong = targetCorridor.axis === 'x' ? endX : endZ;
  if (endAlong < targetCorridor.minAlong + 6 || endAlong > targetCorridor.maxAlong - 6) {
    return null;
  }

  // Probe midpoint & exit points so no car turns over a bridge rail or into ocean water
  const midX = 0.25 * vx + 0.5 * ctrlX + 0.25 * endX;
  const midZ = 0.25 * vz + 0.5 * ctrlZ + 0.25 * endZ;
  if (
    getGroundHeightAt(ctrlX, ctrlZ, refY) < -0.05 ||
    getGroundHeightAt(midX, midZ, refY) < -0.05 ||
    getGroundHeightAt(endX, endZ, refY) < -0.05
  ) {
    return null;
  }

  const d1 = Math.hypot(ctrlX - vx, ctrlZ - vz);
  const d2 = Math.hypot(endX - ctrlX, endZ - ctrlZ);
  const arcLen = Math.max(6.0, d1 + d2);

  return {
    newLaneCoord,
    turnState: {
      active: true,
      progress: 0,
      arcLen,
      startX: vx,
      startZ: vz,
      ctrlX,
      ctrlZ,
      endX,
      endZ,
    },
  };
}

export function evaluateBezierTurn(
  turn: VehicleTurnState,
  tClamped: number,
): { x: number; z: number; tangentX: number; tangentZ: number } {
  const t = THREE.MathUtils.clamp(tClamped, 0, 1);
  const omt = 1 - t;
  const x = omt * omt * turn.startX + 2 * omt * t * turn.ctrlX + t * t * turn.endX;
  const z = omt * omt * turn.startZ + 2 * omt * t * turn.ctrlZ + t * t * turn.endZ;
  const tx = 2 * omt * (turn.ctrlX - turn.startX) + 2 * t * (turn.endX - turn.ctrlX);
  const tz = 2 * omt * (turn.ctrlZ - turn.startZ) + 2 * t * (turn.endZ - turn.ctrlZ);
  const len = Math.hypot(tx, tz) || 1;
  return { x, z, tangentX: tx / len, tangentZ: tz / len };
}

/**
 * Dual-axle oriented capsule solver so vehicles never pass through each other (head-on,
 * rear-end, lane-change, or perpendicular T-bone intersections).
 */
export function resolveActiveVehicleCollisions(vehicles: WorldVehicle[]): void {
  const n = vehicles.length;
  const forwardVec = new THREE.Vector3();

  const meta: Array<{
    v: WorldVehicle;
    fx: number;
    fz: number;
    halfL: number;
    capR: number;
    pts: Array<[number, number]>;
  } | null> = new Array(n);

  for (let i = 0; i < n; i++) {
    const v = vehicles[i];
    if (v.exploded || v.isHeld || v.isThrown) {
      meta[i] = null;
      continue;
    }
    const { halfW, halfL } = getVehicleHalfExtents(v);
    forwardVec.set(0, 0, 1).applyQuaternion(
      new THREE.Quaternion(
        v.body.quaternion.x,
        v.body.quaternion.y,
        v.body.quaternion.z,
        v.body.quaternion.w,
      ),
    );
    const flen = Math.hypot(forwardVec.x, forwardVec.z) || 1;
    const fx = forwardVec.x / flen;
    const fz = forwardVec.z / flen;
    const capR = halfW * 0.94;
    const span = Math.max(0.4, halfL - capR * 0.72);
    const px = v.body.position.x;
    const pz = v.body.position.z;
    const pts: Array<[number, number]> = [
      [px + fx * span, pz + fz * span],
      [px + fx * (span * 0.34), pz + fz * (span * 0.34)],
      [px - fx * (span * 0.34), pz - fz * (span * 0.34)],
      [px - fx * span, pz - fz * span],
    ];
    meta[i] = {
      v,
      fx,
      fz,
      halfL,
      capR,
      pts,
    };
  }

  for (let i = 0; i < n; i++) {
    const a = meta[i];
    if (!a) continue;
    for (let j = i + 1; j < n; j++) {
      const b = meta[j];
      if (!b) continue;
      if (Math.abs(a.v.body.position.y - b.v.body.position.y) > 2.4) continue;

      const maxRange = a.halfL + b.halfL + 0.8;
      const cdx = b.v.body.position.x - a.v.body.position.x;
      const cdz = b.v.body.position.z - a.v.body.position.z;
      if (cdx * cdx + cdz * cdz > maxRange * maxRange) continue;

      const minSep = a.capR + b.capR;
      const minSepSq = minSep * minSep;

      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;

      for (const [p1x, p1z] of a.pts) {
        for (const [p2x, p2z] of b.pts) {
          const dx = p2x - p1x;
          const dz = p2z - p1z;
          const dSq = dx * dx + dz * dz;
          if (dSq < minSepSq) {
            const d = Math.sqrt(dSq);
            const ov = minSep - d;
            if (ov > bestOverlap) {
              bestOverlap = ov;
              if (d > 1e-4) {
                bestNx = dx / d;
                bestNz = dz / d;
              } else {
                bestNx = -a.fx;
                bestNz = -a.fz;
              }
            }
          }
        }
      }

      if (bestOverlap > 0.005) {
        const push = Math.min(0.95, bestOverlap * 0.52);
        a.v.body.position.x -= bestNx * push;
        a.v.body.position.z -= bestNz * push;
        b.v.body.position.x += bestNx * push;
        b.v.body.position.z += bestNz * push;

        for (const p of a.pts) {
          p[0] -= bestNx * push;
          p[1] -= bestNz * push;
        }
        for (const p of b.pts) {
          p[0] += bestNx * push;
          p[1] += bestNz * push;
        }

        const rvx = a.v.body.velocity.x - b.v.body.velocity.x;
        const rvz = a.v.body.velocity.z - b.v.body.velocity.z;
        const closing = rvx * bestNx + rvz * bestNz;
        if (closing > 0) {
          a.v.body.velocity.x -= bestNx * closing * 0.65;
          a.v.body.velocity.z -= bestNz * closing * 0.65;
          b.v.body.velocity.x += bestNx * closing * 0.35;
          b.v.body.velocity.z += bestNz * closing * 0.35;
        }
        const aInto = a.fx * bestNx + a.fz * bestNz;
        const bInto = -(b.fx * bestNx + b.fz * bestNz);
        if (aInto > 0.35) a.v.brakeHoldTimer = Math.max(a.v.brakeHoldTimer ?? 0, 0.55);
        if (bInto > 0.35) b.v.brakeHoldTimer = Math.max(b.v.brakeHoldTimer ?? 0, 0.55);
      }
    }
  }
}

/**
 * Checks whether a pedestrian or zombie is inside a moving car's oriented chassis footprint.
 */
export function testVehicleHitCharacter(
  v: WorldVehicle,
  px: number,
  py: number,
  pz: number,
): boolean {
  if (Math.abs(py - v.body.position.y) > 2.4) return false;
  const speedSq = v.body.velocity.x * v.body.velocity.x + v.body.velocity.z * v.body.velocity.z;
  if (speedSq < 3.2 * 3.2 && !v.isThrown) return false;

  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
    new THREE.Quaternion(
      v.body.quaternion.x,
      v.body.quaternion.y,
      v.body.quaternion.z,
      v.body.quaternion.w,
    ),
  );
  const flen = Math.hypot(fwd.x, fwd.z) || 1;
  const fx = fwd.x / flen;
  const fz = fwd.z / flen;
  const rx = fz;
  const rz = -fx;

  const dx = px - v.body.position.x;
  const dz = pz - v.body.position.z;
  const along = dx * fx + dz * fz;
  const lat = dx * rx + dz * rz;
  const { halfW, halfL } = getVehicleHalfExtents(v);
  return Math.abs(along) <= halfL + 0.45 && Math.abs(lat) <= halfW + 0.36;
}

/**
 * Keeps calm pedestrians cleanly on city sidewalks / painted zebra crosswalks when walking
 * inside the 80m urban street grid (ignoring off-grid beaches, parks, and wilderness).
 */
export function constrainCalmPedestrianStep(
  curX: number,
  curZ: number,
  nextX: number,
  nextZ: number,
): { x: number; z: number; hitCurb: boolean } {
  const inEastPeninsula = nextX >= -980 && nextX <= 336 && nextZ >= -2120 && nextZ <= 1800;
  const inWestMainland = nextX >= -2420 && nextX <= -1100 && nextZ >= -2120 && nextZ <= 1480;
  if (!inEastPeninsula && !inWestMainland) {
    return { x: nextX, z: nextZ, hitCurb: false };
  }
  const bx = Math.round((nextX - 40) / 80) * 80 + 40;
  const bz = Math.round((nextZ - 40) / 80) * 80 + 40;
  if (isCityParkBlock(bx, bz)) {
    return { x: nextX, z: nextZ, hitCurb: false };
  }

  const modX = ((nextX % 80) + 80) % 80;
  const modZ = ((nextZ % 80) + 80) % 80;
  const distX = Math.min(modX, 80 - modX);
  const distZ = Math.min(modZ, 80 - modZ);

  const inCrosswalkX = distX < 13.2 && distZ >= 13.0 && distZ <= 18.0;
  const inCrosswalkZ = distZ < 13.2 && distX >= 13.0 && distX <= 18.0;
  const inCornerCross = distX < 18.0 && distZ < 18.0;
  if ((distX >= 13.2 && distZ >= 13.2) || inCrosswalkX || inCrosswalkZ || inCornerCross) {
    return { x: nextX, z: nextZ, hitCurb: false };
  }

  let clampedX = nextX;
  let clampedZ = nextZ;
  if (distX < 13.2) {
    const signX = modX <= 40 ? 1 : -1;
    const roadCenterX = nextX - (modX <= 40 ? modX : modX - 80);
    clampedX = roadCenterX + signX * 13.65;
  }
  if (distZ < 13.2) {
    const signZ = modZ <= 40 ? 1 : -1;
    const roadCenterZ = nextZ - (modZ <= 40 ? modZ : modZ - 80);
    clampedZ = roadCenterZ + signZ * 13.65;
  }

  if (distX < 13.2 && distZ >= 18.0) clampedX = THREE.MathUtils.lerp(curX, clampedX, 0.85);
  if (distZ < 13.2 && distX >= 18.0) clampedZ = THREE.MathUtils.lerp(curZ, clampedZ, 0.85);
  return { x: clampedX, z: clampedZ, hitCurb: true };
}
