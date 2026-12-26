import { MathUtils } from 'three';
import { BOOST_SPEED, JOG_SPEED } from './playerMotion';

/** A short, directional recoil and rebound. Limit each axis to a few
 * centimetres even when several explosions happen in the same frame. */
export function cameraKick(time: number, force: number, hand: number) {
  const power = Math.min(1, Math.max(0, force));
  const pulse = Math.sin(time * 41);
  return {
    lift: power * (.115 * pulse + .048 * Math.sin(time * 68)),
    side: power * .086 * Math.sin(time * 33) + hand * .055,
    pull: power * .145 * pulse + Math.abs(hand) * .12,
  };
}

export function groundFov(speed: number, pitch: number) {
  // Standing still with Shift held should never zoom the view.
  return 51 + 10 * MathUtils.smoothstep(speed, JOG_SPEED, BOOST_SPEED) + pitch * 6.5;
}

/** Move the camera with the athlete's weight transfer, keeping the aim point
 * independently stable. All amplitudes are metres, except the roll in radians. */
export class FollowMotion {
  lift = 0;
  roll = 0;
  lead = 0;
  stepWeight = 0;

  step(dt: number, speed: number, phase: number, bank: number,
    grounded: boolean, flying: boolean, landing: number, drivingRoll: number) {
    const stride = grounded ? MathUtils.smoothstep(speed, 1.5, 7) : 0;
    this.stepWeight = MathUtils.damp(this.stepWeight, stride, 12, dt);
    const glide = flying ? MathUtils.smoothstep(speed, 15, 100) : 0;
    const gait = Math.sin(2*phase - .8) * .026 * this.stepWeight;
    const shift = flying ? .36 + .32*glide : 0;
    this.lift = MathUtils.damp(this.lift, shift + gait - .16 * landing, 14, dt);
    this.lead = MathUtils.damp(this.lead, bank * (.48 * glide + .32 * stride), 6, dt);
    this.roll = MathUtils.damp(this.roll,
      MathUtils.clamp(bank * (.064 * glide + .085 * stride) + drivingRoll * .26, -.04, .04), 7, dt);
  }
}
