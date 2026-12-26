import { MathUtils } from 'three';
import { shortestAngleDelta } from './locomotionMath';

/** Metres per second. Retain APEX's super-speed as an explicit power. */
export const JOG_SPEED = 3.65;
export const BOOST_SPEED = 19;

/** One complete gait cycle takes two steps. Bound cadence during super-speed. */
export function groundStride(speed: number, dt: number): number {
  const cycleLength = 1.48 + 1.05 * MathUtils.smoothstep(speed, 1.45, 4.1);
  return Math.max(0, dt) * Math.PI * 2 * MathUtils.clamp(speed / cycleLength, 0, 2.25);
}

/** Signed longitudinal speed, with engine braking, rolling resistance and drag. */
export function driveSpeed(
  speed: number,
  throttle: number,
  boost: boolean,
  handbrake: boolean,
  length: number,
  dt: number,
): number {
  const pedal = MathUtils.clamp(throttle, -1, 1);
  const magnitude = Math.abs(speed);
  const load = MathUtils.clamp(4.9 / length, 0.52, 1.1);
  const limit = pedal < 0 ? 9 : boost ? 40 : 28;
  if (handbrake || Math.abs(pedal) < 0.05 || speed * pedal < 0 || magnitude > limit) {
    const drag = 0.65 + 0.0028 * speed * speed;
    const braking = speed * pedal < 0 ? 10.5 * Math.abs(pedal) : 0;
    const loss = (drag + (handbrake ? 8 : braking)) * dt;
    return Math.sign(speed) * Math.max(0, magnitude - loss);
  }
  const power = pedal < 0 ? 3.8 : boost ? 11.8 : 6.6;
  const torque = power * load * (1 - 0.65 * (speed / limit) ** 2);
  return MathUtils.clamp(speed + pedal * torque * dt, -9, limit);
}

/** Bicycle steering model with a lateral acceleration limit on fast corners. */
export function driveYawRate(speed: number, steer: number, length: number, drift: boolean): number {
  const wheelbase = Math.max(1.8, length * 0.59);
  const demand = speed * Math.tan(steer * 0.56) / wheelbase;
  const grip = (drift ? 15 : 9.8) / Math.max(1, Math.abs(speed));
  return MathUtils.clamp(demand, -grip, grip);
}

/** The vehicle's nose is local +Z. A Three.js camera looks down local -Z. */
export function chaseYaw(yaw: number, heading: number, speed: number, dt: number): number {
  const gain = 4.6 + 3.6 * MathUtils.smoothstep(Math.abs(speed), 2, 24);
  const delta = shortestAngleDelta(yaw, heading + Math.PI);
  return yaw + delta * (1 - Math.exp(-gain * dt));
}
