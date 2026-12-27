import { MathUtils, Quaternion, Vector3 } from 'three';
import {
  type PlayerRig, type CalibratedHumanSkeleton, aimCalibratedLimb, poseCalibratedBone,
} from './imageCharacterForge';
import { groundStride } from './playerMotion';
import type { jumpingCross, samplePunch } from './superPunch';

const { clamp, damp, lerp, smoothstep } = MathUtils;
const cycle = Math.PI * 2;
const lateral = new Vector3(1, 0, 0);

export interface FootStep {
  travel: number;
  height: number;
  pitch: number;
}

/** Phase zero is heel contact. Match the stance velocity to the pavement. The return
 * arc has the same tangents at both ends to avoid a pop at toe-off or touchdown. */
export function sampleFootStep(phase: number, speed: number, out: FootStep): FootStep {
  const u = MathUtils.euclideanModulo(phase / cycle, 1);
  const run = smoothstep(speed, 1.45, 3.5);
  const sprint = smoothstep(speed, 3.65, 10);
  const stride = speed > 0 ? speed * cycle / groundStride(speed, 1) : 0;
  const stance = Math.min(lerp(0.56, 0.34, run), 0.85 / Math.max(0.01, stride));
  const span = stance * stride;
  const contact = span * 0.44;
  const heel = -lerp(0.21, 0.065, run);
  const release = 0.48 + run * 0.35;
  if (u < stance) {
    const t = u / stance;
    out.travel = contact - u * stride;
    out.pitch = heel * (1 - smoothstep(t, 0, 0.26)) + release * smoothstep(t, 0.57, 1);
    out.height = 0;
  } else {
    const t = (u - stance) / (1 - stance);
    const lift = Math.sin(Math.PI * t);
    const fold = Math.sin(Math.PI * Math.pow(t, 0.74));
    const tangent = Math.min(1.55, stride * (1 - stance));
    out.travel = contact - span + span * t * t * (3 - 2 * t) -
      tangent * t * (1 - t) * (1 - 2 * t);
    // Fold the heel toward the hamstring first, then drive the knee through
    // with the toes coming up before the foot sweeps back onto the ground.
    out.pitch = lerp(release, heel, smoothstep(t, 0.12, 0.78)) + (0.36 * run + 0.12 * sprint) * lift;
    out.height = (0.085 + sprint * 0.05) * lift * lift + (run * 0.29 + sprint * 0.087) * fold * fold;
  }
  // Rotation is about the ankle, so compensate for the heel and toe lever arms.
  out.height += Math.max(0, Math.sin(out.pitch) * (out.pitch > 0 ? 0.182 : -0.097)
    + 0.098 * (Math.cos(out.pitch) - 1));
  return out;
}

function bindLeg(hero: PlayerRig, left: boolean) {
  const b = hero.bones;
  const hip = (left ? b.leftUpLeg : b.rightUpLeg)?.bone;
  const knee = (left ? b.leftLeg : b.rightLeg)?.bone;
  const ankle = (left ? b.leftFoot : b.rightFoot)?.bone;
  if (!hip || !knee || !ankle) return;
  const inRoot = hero.root.getWorldQuaternion(new Quaternion()).invert();
  const rest = (bone: typeof hip) => bone.getWorldQuaternion(new Quaternion()).premultiply(inRoot);
  const origin = (bone: typeof hip) => hero.root.worldToLocal(bone.getWorldPosition(new Vector3()));
  const shin = origin(ankle).sub(origin(knee));
  const thigh = origin(knee).sub(origin(hip));
  return {
    hip, knee, ankle, sign: left ? 1 : -1, sole: origin(ankle),
    upper: thigh.length(), lower: shin.length(), thigh: thigh.normalize(), shin: shin.normalize(),
    upperRest: rest(hip), lowerRest: rest(knee), footRest: rest(ankle),
    step: { travel: 0, pitch: 0, height: 0 }, floor: 0,
  };
}

type Leg = NonNullable<ReturnType<typeof bindLeg>>;

/** Two-bone IK in player space. Resolve the knee forward of the hip/ankle line,
 * then convert back to bone-local rotations, cancelling torso lean and hip twist. */
export class ApexGait {
  private readonly legs;
  private readonly origin = new Vector3();
  private readonly direction = new Vector3();
  private readonly bend = new Vector3();
  private readonly shin = new Vector3();
  private readonly target = new Vector3();
  private readonly parent = new Quaternion();
  private readonly upper = new Quaternion();
  private readonly lower = new Quaternion();
  private readonly foot = new Quaternion();
  private readonly inverseRoot = new Quaternion();
  private readonly inverseMatrix;
  private weight = 0;
  private strideSpeed = 0;
  private jumpLead = 1;
  private lastAir = 0;
  private brake = 0;
  private lastSpeed = 0;
  private forward = 1;
  private side = 0;

  constructor(private readonly hero: PlayerRig) {
    this.inverseMatrix = hero.root.matrixWorld.clone();
    this.legs = [bindLeg(hero, true), bindLeg(hero, false)];
  }

  private solve(leg: Leg, pitch: number) {
    const { hip, knee, ankle, upper: a, lower: b } = leg;
    hip.updateWorldMatrix(true, false);
    this.origin.setFromMatrixPosition(hip.matrixWorld).applyMatrix4(this.inverseMatrix);
    const dir = this.direction.subVectors(this.target, this.origin);
    const d = clamp(dir.length(), Math.abs(a - b) + 0.001, a + b - 0.0001);
    dir.normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const offset = Math.sqrt(Math.max(0, a * a - along * along));
    const bend = this.bend.set(leg.sign * 0.12 + this.side * 0.18, 0, 1);
    bend.addScaledVector(dir, -bend.dot(dir)).normalize();
    this.shin.copy(dir).multiplyScalar(d - along).addScaledVector(bend, -offset).normalize();
    dir.multiplyScalar(along).addScaledVector(bend, offset).normalize();
    this.upper.setFromUnitVectors(leg.thigh, dir).multiply(leg.upperRest);
    this.lower.setFromUnitVectors(leg.shin, this.shin).multiply(leg.lowerRest);
    this.foot.setFromAxisAngle(lateral, pitch).multiply(leg.footRest);
    hip.parent!.getWorldQuaternion(this.parent).premultiply(this.inverseRoot).invert();
    hip.quaternion.copy(this.parent).multiply(this.upper);
    knee.quaternion.copy(this.upper.invert()).multiply(this.lower);
    ankle.quaternion.copy(this.lower.invert()).multiply(this.foot);
  }

  animate(
    dt: number, phase: number, speed: number, vx: number, vz: number, time: number,
    air: number, vertical: number, impact: number, yaw: number, pitch: number,
    leftFloor: number, rightFloor: number,
    punch?: ReturnType<typeof samplePunch>, hand = 1, cross?: ReturnType<typeof jumpingCross>,
  ) {
    const { root, bones, modelPivot } = this.hero;
    // Carry the last stride briefly into a sudden stop or a wall contact.
    this.strideSpeed = Math.max(speed, damp(this.strideSpeed, speed, 13, dt));
    const run = smoothstep(this.strideSpeed, 1.45, 3.5);
    const sprint = smoothstep(this.strideSpeed, 3.65, 10);
    this.weight = damp(this.weight, smoothstep(speed, 0.03, 0.84), 21, dt);
    const w = this.weight * (1 - air) * (cross && punch ? 1 - punch.weight : 1);
    if (speed > 0.05) {
      const sin = Math.sin(root.rotation.y), cos = Math.cos(root.rotation.y);
      this.side = damp(this.side, (vx * cos - vz * sin) / speed, 18, dt);
      this.forward = damp(this.forward, (vx * sin + vz * cos) / speed, 18, dt);
    }
    // Continue the actual lead leg into a running jump. Hold the choice
    // until contact so the knees never exchange sides in midair.
    if (air > .08 && this.lastAir <= .08) this.jumpLead = Math.cos(phase) > 0 ? -1 : 1;
    this.lastAir = air;
    const braking = (this.lastSpeed - speed) / Math.max(.004, dt);
    this.brake = damp(this.brake, smoothstep(braking, 8, 32) * (1-air), braking > 8 ? 24 : 9, dt);
    this.lastSpeed = speed;
    const rising = smoothstep(vertical, -11, 9);
    const tuck = air * run * (.44 + .56 * rising);
    const breath = Math.sin(time * 1.83) * (1 - w);
    const drive = Math.cos(phase + 0.39 + run * 0.26 + sprint * 0.49) * w;
    const stance = 0.5 + 0.5 * Math.cos(2 * phase - 1.38 + sprint * 0.67);
    const sink = lerp(0.081 - 0.047 * stance, 0.006 + 0.102 * stance, run);
    const sway = 0.012 * Math.sin(time * 0.93) * (1 - w) + 0.027 * w * Math.sin(phase);
    modelPivot.position.x += sway;
    modelPivot.position.y -= lerp(0.009 - breath * 0.003, sink, w) + 0.16 * impact + .072 * this.brake;
    let hipTurn = -drive * (0.087 + 0.038 * run);
    const brace = punch ? punch.weight * (1 - air) * (1 - smoothstep(speed, 1.4, 3.6)) : 0;
    if (punch) {
      // Shift weight through the planted feet, without moving the collision body.
      hipTurn = lerp(hipTurn, hand * 0.29 * punch.hip, punch.weight);
      modelPivot.position.z += (0.165 * punch.hip - 0.045 * punch.windup) * (1 - air);
      modelPivot.position.y -= (0.085 * punch.windup + 0.066 * punch.weight) * (1 - air);
    }
    if (cross) {
      // Move the pelvis before solving either knee. The support foot stays
      // on the floor during the feint and takes the weight on the way down.
      modelPivot.position.x += hand * (.127*cross.up - .09*cross.follow + .058*cross.land);
      modelPivot.position.y += .68*cross.air - .107*cross.load - .21*cross.land;
      modelPivot.position.z += .18*cross.kick - .075*cross.load;
      hipTurn += hand*(.27*cross.follow-.15*cross.up);
    }
    poseCalibratedBone(bones.hips, 0, drive * 0.028, hipTurn);
    poseCalibratedBone(bones.spineLower, impact * 0.21 + tuck*.15 + this.brake*.065, -sway * 0.4, drive * 0.06);
    poseCalibratedBone(bones.spine, 0.022 + breath * 0.012 + impact * 0.22, 0, drive * (0.085 + run * 0.05));
    poseCalibratedBone(bones.chest, 0.01 + breath * 0.014 + w * 0.024, 0, drive * (0.063 + run * 0.065) - this.jumpLead*tuck*.16);
    poseCalibratedBone(bones.neck, -0.048 - impact * 0.15, 0, yaw * 0.28 - drive * 0.035);
    poseCalibratedBone(bones.head, pitch - 0.07 - run * 0.097 - sprint * 0.13 - impact * 0.14, 0,
      yaw * 0.72 - drive * (0.085 + 0.076 * run) + Math.sin(time * 0.63) * (1 - w) * 0.041);
    if ('capeMesh' in this.hero) this.poseArms(bones, drive, w, run, sprint, breath, air, impact, tuck);

    root.updateWorldMatrix(true, false);
    this.inverseMatrix.copy(root.matrixWorld).invert();
    this.inverseRoot.copy(root.quaternion).invert();

    for (const leg of this.legs) {
      if (!leg) continue;
      const left = leg.sign > 0;
      const targetFloor = clamp(left ? leftFloor : rightFloor, -0.16, 0.24);
      leg.floor = damp(leg.floor, targetFloor, 18, dt);
      const step = sampleFootStep(phase + (left ? 0 : Math.PI), this.strideSpeed, leg.step);
      const z = step.travel * w;
      const stanceWidth = this.hero.heightMeters > 2 ? lerp(.40, .27, w) : lerp(.156, .103, w);
      const x = leg.sign * stanceWidth + this.side * z * 0.46;
      this.target.set(
        x, leg.sole.y + 0.003 + step.height * w + leg.floor * (1 - air),
        leg.sole.z + this.forward * z + leg.sign * (1 - w) * 0.042,
      );
      const lead = leg.sign === this.jumpLead;
      this.target.y += air * (lead ? .06 + .32 * rising : .04 + .16 * rising) + tuck * (lead ? .12 : .065);
      this.target.z += air * (lead ? .115 : -.16 - rising * .24) + (lead ? tuck*.18 : -tuck*.058);
      this.target.x += leg.sign * (impact * .033 + this.brake * .04);
      this.target.z += this.brake * (lead ? .14 : -.03);
      const rear = leg.sign !== hand;
      this.target.x += leg.sign * brace * 0.045;
      this.target.z += brace * (rear ? -0.17 : 0.16);
      const heelLift = rear && punch ? Math.max(0, punch.hip) * brace : 0;
      this.target.y += heelLift * 0.075;
      let pitch = step.pitch * w + air * (lead ? 0.22 : 0.62) + 0.46 * heelLift;
      if (cross && punch) {
        const {up,kick,air:flight,land} = cross;
        // Pull the knee up first. Snap that boot back as the same fist
        // extends. Recover heel first with a staggered stance.
        const offset = rear ? .25*up - .74*kick - .23*land : .23*land + .29*flight;
        this.target.z = lerp(this.target.z,leg.sole.z + offset,punch.weight);
        this.target.y += .64*flight + (rear ? .49*up + .28*kick : .25*flight);
        pitch = lerp(pitch,rear ? .62*up + .93*kick : .31*flight - .09*land,punch.weight);
      }
      this.solve(leg, pitch);
    }
  }

  private poseArms(
    b: CalibratedHumanSkeleton, drive: number, w: number, run: number, sprint: number,
    breath: number, air: number, impact: number, tuck: number,
  ) {
    for (let side = 1; side >= -1; side -= 2) {
      const left = side > 0;
      const armDrive = -side * drive;
      const swing = armDrive * (0.34 + run * 0.48 + sprint * 0.2)
        - Math.min(0, armDrive) * (run * 0.09 + sprint * 0.16);
      const humerus = swing - 0.09 - run * 0.12 - impact * 0.35 - side * this.jumpLead * (air * .42 + tuck * .56) + this.brake * .18;
      const forearm = humerus + 0.32 + w * 0.12 + run * 1.12 + run * 0.10 * swing +
        air * 0.61 + breath * 0.032;
      poseCalibratedBone(left ? b.leftShoulder : b.rightShoulder, 0, side * breath * 0.016,
        drive * (0.065 + run * 0.074));
      aimCalibratedLimb(left ? b.leftArm : b.rightArm, b.modelRoot,
        side * (0.217 + air * 0.25 + this.brake * .22 + impact * .15), -Math.cos(humerus), Math.sin(humerus),
        0, Math.sin(humerus), Math.cos(humerus), 0, 0, 1);
      aimCalibratedLimb(left ? b.leftForeArm : b.rightForeArm, b.modelRoot,
        -side * (0.024 + Math.max(0, swing) * 0.34), -Math.cos(forearm), Math.sin(forearm),
        0, Math.sin(forearm), Math.cos(forearm), 0, 0, 1);
      poseCalibratedBone(left ? b.leftHand : b.rightHand, 0.13 - swing * 0.085, side * 0.05);
    }
  }
}
