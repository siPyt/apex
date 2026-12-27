import { MathUtils } from 'three';
import { SUPER_PUNCH_COOLDOWN_SEC } from './combatMath';

const { smoothstep } = MathUtils;
const duration = 0.4;
export const CONTACT_PHASE = 0.24;

/** The lifted knee sells the feint. The leg then drives back on the punching
 * side while the opposite knee stays tucked until the landing. */
export function jumpingCross(t: number) {
  const load = smoothstep(t,0,.105) - smoothstep(t,.105,.21);
  const up = smoothstep(t,0,.24) - smoothstep(t,.24,.43);
  const kick = smoothstep(t,.23,.43) - smoothstep(t,.56,.83);
  const air = Math.max(0,1-((t-.46)/.30)**2);
  const land = smoothstep(t,.68,.8) - smoothstep(t,.8,1);
  return {load,up,kick,air,land,travel:1.27*smoothstep(t,.16,.63)};
}

/** The rear hip turns first. Keep the knuckles extended through a slow frame
 * so the player can see the strike that launched the target. */
export function samplePunch(phase: number) {
  const windup = smoothstep(phase, 0, 0.11) * (1 - smoothstep(phase, 0.11, 0.22));
  const hip = smoothstep(phase, 0.08, 0.21) * (1 - smoothstep(phase, 0.36, 0.78));
  const shoulder = smoothstep(phase, 0.11, CONTACT_PHASE) * (1 - smoothstep(phase, 0.4, 0.76));
  const extension = smoothstep(phase, 0.13, CONTACT_PHASE) * (1 - smoothstep(phase, 0.39, 0.67));
  const weight = smoothstep(phase, 0, 0.08) * (1 - smoothstep(phase, 0.56, 1));
  return {
    windup,
    hip: hip - windup * 0.64 * (1 - smoothstep(phase, 0.09, 0.15)),
    shoulder: shoulder - windup * 0.72 * (1 - smoothstep(phase, 0.11, 0.17)),
    extension, weight,
  };
}

/** Keep the existing attack rate independent of the longer visual recovery. */
export class SuperPunch {
  private elapsed = Infinity;
  private jumping = false;
  hand: 1 | -1 = -1;

  get active() { return this.progress < 1; }
  get progress() { return Math.min(1,this.elapsed/(this.jumping ? .64 : duration)); }
  get airborne() { return this.jumping && this.active; }
  get phase() {
    const t = this.progress;
    if (!this.jumping) return t;
    return t < .43 ? t*CONTACT_PHASE/.43 : CONTACT_PHASE + (t-.43)*(1-CONTACT_PHASE)/.57;
  }

  stepDistance(dt: number) {
    return this.airborne ? jumpingCross((this.elapsed+dt)/.64).travel - jumpingCross(this.progress).travel : 0;
  }

  start(jumping = false): boolean {
    if (this.elapsed + 1e-8 < SUPER_PUNCH_COOLDOWN_SEC || this.airborne) return false;
    this.jumping = jumping;
    this.elapsed = 0;
    this.hand = this.hand === 1 ? -1 : 1;
    return true;
  }

  /** Return true exactly once, including when a frame crosses the contact time. */
  advance(dt: number): boolean {
    const before = this.phase;
    this.elapsed += Math.max(0, dt);
    return before < CONTACT_PHASE && this.phase >= CONTACT_PHASE;
  }

  cancel() { this.elapsed = Infinity; }
}
