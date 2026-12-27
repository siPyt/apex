import { MathUtils, Quaternion, Vector3 } from 'three';
import { blendPoseCalibratedBone as blend, type PlayerRig } from './imageCharacterForge';

const { clamp, damp, smoothstep } = MathUtils;
const pushOff = .15;

/** Keep the last actual pose during takeoff and touchdown. A running launch
 * therefore starts with whichever leg was bearing the player's weight. */
export class SupermanMotion {
  private readonly joints;
  private readonly pivot = new Vector3();
  private airborne = false;
  private transition = 1;
  private launchTime = Infinity;
  private previousSpeed = 0;
  private focus = 0;
  private exhale = 0;
  brake = 0;
  drive = 0;

  constructor(private readonly rig: PlayerRig) {
    const b = rig.bones;
    const pose = [b.hips,b.spineLower,b.spine,b.chest,b.neck,b.head,
      b.leftShoulder,b.leftArm,b.leftForeArm,b.leftHand,b.rightShoulder,b.rightArm,b.rightForeArm,b.rightHand,
      b.leftUpLeg,b.leftLeg,b.leftFoot,b.rightUpLeg,b.rightLeg,b.rightFoot];
    this.joints = pose.flatMap(j => j ? [{rotation:j.bone.quaternion, start:new Quaternion()}] : []);
    this.joints.push({rotation:rig.modelPivot.quaternion,start:new Quaternion()});
  }

  get launching() { return this.launchTime < pushOff; }
  get compression() {
    return smoothstep(this.launchTime,0,.093) - smoothstep(this.launchTime,.093,pushOff);
  }

  prepareLaunch() { this.launchTime = 0; }
  cancelLaunch() { this.launchTime = Infinity; }
  advanceLaunch(dt: number) {
    if (!this.launching) return false;
    this.launchTime += dt;
    return !this.launching;
  }

  begin(dt: number, flying: boolean, speed: number, heat: boolean, freeze: boolean) {
    if (this.airborne !== flying) {
      this.airborne = flying;
      this.transition = 0;
      this.pivot.copy(this.rig.modelPivot.position);
      for (const joint of this.joints) joint.start.copy(joint.rotation);
    }
    const acceleration = (speed-this.previousSpeed) / Math.max(.001,dt);
    this.previousSpeed = speed;
    this.drive = damp(this.drive, flying ? smoothstep(acceleration,12,145) : 0, 11, dt);
    this.brake = damp(this.brake, flying ? smoothstep(-acceleration,22,162) : 0, 10, dt);
    this.focus = damp(this.focus, heat ? 1 : 0, heat ? 19 : 9, dt);
    this.exhale = damp(this.exhale, freeze ? 1 : 0, freeze ? 15 : 9, dt);
    this.transition = Math.min(1,this.transition + dt/(flying ? .23 : .18));
  }

  finish(cruise: number, bank: number, pitch: number, handsBusy: boolean) {
    const b = this.rig.bones;
    if (this.airborne && !handsBusy) {
      // The chest leads a turn. Sweep the outside arm wider to brake and
      // let the trailing boot lag behind the lead knee as speed falls off.
      const open = 1 - smoothstep(cruise,.25,.94);
      const stop = this.brake * open;
      const push = this.drive * open;
      const turn = clamp(bank,-.55,.55);
      b.chest?.bone.rotateY(.24*turn + .12*push);
      b.hips?.bone.rotateY(-.18*turn);
      b.neck?.bone.rotateZ(-.28*turn);
      b.leftUpLeg?.bone.rotateX(-.57*stop - .24*push);
      b.leftLeg?.bone.rotateX(.72*stop + .41*push);
      b.rightUpLeg?.bone.rotateX(-.28*stop + .24*push);
      b.rightLeg?.bone.rotateX(.33*stop);
      blend(b.leftArm,.38, .54+turn*.33, .16,stop);
      blend(b.rightArm,.28,-.54+turn*.33,-.16,stop);
      blend(b.leftForeArm,-.64,0,0,stop);
      blend(b.rightForeArm,-.73,0,0,stop);
    }
    if (!handsBusy) {
      // Set the shoulders and keep the eyes steady while the torso leans
      // forward into the breath. Keep leg placement from the ground solver.
      const cast = Math.max(this.focus,this.exhale) * (1-cruise);
      const lean = this.exhale*.21 + this.focus*.08;
      blend(b.spine,lean,0,-.11*this.focus,cast);
      blend(b.chest,.06,0,.07*this.focus,cast);
      blend(b.neck,-.05,0,0,cast);
      blend(b.head,pitch-lean,0,0,cast);
      blend(b.leftArm,.19,.24,0,cast);
      blend(b.rightArm,-.18,-.21,0,cast);
      blend(b.leftForeArm,-.41,0,0,cast);
      blend(b.rightForeArm,-.75,0,0,cast);
      const load = this.compression;
      blend(b.leftArm,.81,.23,0,load);
      blend(b.rightArm,.68,-.27,0,load);
      blend(b.leftForeArm,-.58,0,0,load);
      blend(b.rightForeArm,-.43,0,0,load);
    }
    if (this.transition >= 1) return;
    const remaining = 1-smoothstep(this.transition,0,1);
    this.rig.modelPivot.position.lerp(this.pivot,remaining);
    for (const joint of this.joints) joint.rotation.slerp(joint.start,remaining);
  }
}
