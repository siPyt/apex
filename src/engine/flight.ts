import { MathUtils, Vector3 } from 'three';

export function flightSpeed(height: number, distance: number, boost: boolean) {
  if (!boost) return 54;
  const openSky = MathUtils.smoothstep(height, 85, 205);
  const outerCity = MathUtils.smoothstep(distance, 1540, 2060);
  return 175 + 110 * Math.max(openSky, outerCity);
}

export function flightFov(speed: number) {
  return 60 + MathUtils.smoothstep(speed, 54, 265) * 10;
}

/** Integrate exponential acceleration analytically so a slow frame covers
 * the same distance as several short frames, including the first boost. */
export function flightStep(velocity: Vector3, displacement: Vector3, dt: number,
  yaw: number, pitch: number, forward: number, right: number, vertical: number,
  speed: number, boosting: boolean) {
  const horizontal = Math.cos(pitch) * forward;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const rise = MathUtils.clamp(vertical,-1,1) * (boosting ? 165 : 52);
  displacement.set(
    (-sin*horizontal + cos*right*.85)*speed,
    -Math.sin(pitch)*forward*speed + rise,
    (-cos*horizontal - sin*right*.85)*speed,
  ).clampLength(0,speed);
  const response = boosting && displacement.lengthSq() > velocity.lengthSq() ? 4.6 : 9;
  const blend = -Math.expm1(-dt*response);
  const x = velocity.x, y = velocity.y, z = velocity.z;
  velocity.lerp(displacement,blend);
  displacement.multiplyScalar(dt).set(
    displacement.x - (velocity.x - x)/response,
    displacement.y - (velocity.y - y)/response,
    displacement.z - (velocity.z - z)/response,
  );
}
