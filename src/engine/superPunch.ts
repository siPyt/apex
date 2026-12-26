import { MathUtils } from 'three';
import { SUPER_PUNCH_COOLDOWN_SEC } from './combatMath';

const { smoothstep } = MathUtils;
const duration = 0.4;
export const CONTACT_PHASE = 0.24;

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
  private elapsed = duration;
  hand: 1 | -1 = -1;

  get active() { return this.elapsed < duration; }
  get phase() { return this.elapsed / duration; }

  start(): boolean {
    if (this.elapsed + 1e-8 < SUPER_PUNCH_COOLDOWN_SEC) return false;
    this.elapsed = 0;
    this.hand = this.hand === 1 ? -1 : 1;
    return true;
  }

  /** Return true exactly once, including when a frame crosses the contact time. */
  advance(dt: number): boolean {
    const before = this.phase;
    this.elapsed = Math.min(duration, this.elapsed + Math.max(0, dt));
    return before < CONTACT_PHASE && this.phase >= CONTACT_PHASE;
  }

  cancel() { this.elapsed = duration; }
}
