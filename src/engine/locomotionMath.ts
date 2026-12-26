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

export type PoliceTacticalState = 'patrol' | 'advance' | 'engage' | 'reposition';

/**
 * Transitions a police officer between combat stances with wide distance hysteresis bands
 * so oscillating/spinning never happens across range boundaries (5m break-away, 17.5..21.5m pocket).
 */
export function stepPoliceTacticalState(
  prevState: PoliceTacticalState | undefined,
  distance: number,
): PoliceTacticalState {
  if (distance < 5.0) {
    return 'reposition';
  }
  if (prevState === 'reposition') {
    return distance < 9.0 ? 'reposition' : 'engage';
  }
  if (prevState === 'engage') {
    return distance <= 21.5 ? 'engage' : 'advance';
  }
  return distance <= 17.5 ? 'engage' : 'advance';
}

/**
 * Advances biomechanical gait phase in lockstep with ground speed and halts cleanly when planted,
 * preventing micro-shuffling or idle phase drift.
 */
export function humanCadenceStep(currentSpeed: number, dt: number): number {
  if (dt <= 0 || currentSpeed <= 0.02) return 0;
  return dt * (Math.min(1, currentSpeed / 0.85) * 2.2 + currentSpeed * 1.85);
}

/**
 * Advances zombie gait phase strictly from actual ground travel (zero stationary foot-sliding),
 * scaled by archetype leg length & stride mechanics (heavy Brute stomp vs frantic Leaper/Sprinter).
 */
export function zombieCadenceStep(
  actualSpeed: number,
  archetype: 'sprinter' | 'leaper' | 'brute',
  dt: number,
): number {
  if (dt <= 0 || actualSpeed <= 0.035) return 0;
  const heavy = archetype === 'brute';
  const feral = archetype === 'leaper';
  const stride = (heavy ? 1.68 : feral ? 1.12 : 1.33) + Math.min(1, actualSpeed / 6) *
    (heavy ? 1.94 : feral ? 1.64 : 1.8);
  const maxHz = heavy ? 1.78 : feral ? 2.58 : 2.32;
  return dt * 2 * Math.PI * Math.min(maxHz, actualSpeed / stride);
}

/** Aim short of the target so the feet land in striking range. */
export function zombiePounce(distance: number, gravity: number) {
  const duration = Math.max(0.44, Math.min(0.85, 0.29 + distance * 0.04));
  return {
    speed: Math.max(0, distance - 1.12) / duration,
    vertical: 0.5 * gravity * duration,
  };
}

/** Brake over the remaining approach distance. Keep a small dead zone at the
 * goal so a stopped attacker does not continually reverse its feet. */
export function zombieApproachSpeed(speed: number, distance: number, braking: number) {
  const remaining = Math.max(0, distance - 0.09);
  return Math.min(speed, 4.1 * remaining, Math.sqrt(2 * braking * remaining));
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
