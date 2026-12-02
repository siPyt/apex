export interface PlanarVelocity {
  x: number;
  z: number;
}

export function approachPlanarVelocity(
  current: PlanarVelocity,
  target: PlanarVelocity,
  acceleration: number,
  deceleration: number,
  dt: number,
): PlanarVelocity {
  const safeDt = Math.max(0, dt);
  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const remaining = Math.hypot(dx, dz);
  if (remaining <= 0.0001) return { ...current };
  const targetSpeed = Math.hypot(target.x, target.z);
  const currentSpeed = Math.hypot(current.x, current.z);
  const rate = targetSpeed < currentSpeed ? deceleration : acceleration;
  const blend = Math.min(1, rate * safeDt / remaining);
  return {
    x: current.x + dx * blend,
    z: current.z + dz * blend,
  };
}

export function shortestAngleDelta(current: number, target: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function approachAngle(
  current: number,
  target: number,
  maxRadiansPerSecond: number,
  dt: number,
): number {
  const delta = shortestAngleDelta(current, target);
  const maxStep = Math.max(0, maxRadiansPerSecond) * Math.max(0, dt);
  return current + Math.sign(delta) * Math.min(Math.abs(delta), maxStep);
}
