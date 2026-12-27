import { MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import { poseCalibratedBone as pose, type CalibratedHumanSkeleton } from './imageCharacterForge';
import { TECHNIQUES, type GroundPowers } from './groundPowers';
import type { BuildingLeap } from './buildingLeap';

const {clamp, lerp, smoothstep} = MathUtils;
const {sin, PI} = Math;

/** Frenzy alternates a high rake, a return cut, two rising hooks and a
 * crossing pair, then lifts both arms before pounding the pavement. */
export function clawStroke(age: number, frenzy: boolean, index: number, hand: number) {
  const hits = frenzy ? TECHNIQUES.Frenzy.contacts : TECHNIQUES.Claws.contacts;
  const finish = frenzy && index === hits.length-1;
  const before = finish ? .22 : frenzy ? .145 : .22;
  const after = finish ? .34 : frenzy ? .16 : .33;
  const delta = age-hits[index];
  const t = clamp(delta/(delta<0 ? before : after),-1,1);
  const side = hand * (index % 2 ? -1 : 1);
  const weight = smoothstep(t,-1,-.45)*(1-smoothstep(t,.41,1));
  const arc = 2*smoothstep(t,-.68,.66)-1;
  const rising = index === 2 || index === 3;
  const height = rising ? 1.53 + arc : 1.82 - arc*(index===1 ? .25 : .92);
  const slam = smoothstep(t,-.72,.03);
  return { side, finish, weight, arc, slam, t,
    x: finish ? side*.57 : side*(.17+1.78*arc),
    y: finish ? lerp(4.54,.62,slam) : height,
    z: finish ? 1.07 + sin(slam*PI)*1.2 : 2.52 - arc*arc*1.62 };
}

/** The slender model has a deep bend at the elbow even in its bind pose.
 * Solve shoulder and elbow against the desired wrist position in player
 * space, preserving both segment lengths throughout the swing. */
class ClawArm {
  readonly wrist = new Vector3();
  readonly fingers = new Vector3();
  private readonly upper;
  private readonly lower;
  private readonly hand;
  private readonly upperRest;
  private readonly lowerRest;
  private readonly clawRest = new Vector3(0,-1,.13).normalize();
  private readonly origin = new Vector3();
  private readonly pole = new Vector3();
  private readonly reach = new Vector3();
  private readonly elbow = new Vector3();
  private readonly local = new Vector3();
  private readonly parent = new Quaternion();
  private readonly rotation = new Quaternion();

  constructor(private readonly root: Object3D, bones: CalibratedHumanSkeleton, readonly side: number) {
    this.upper = (side>0 ? bones.rightArm : bones.leftArm)!;
    this.lower = (side>0 ? bones.rightForeArm : bones.leftForeArm)!;
    this.hand = (side>0 ? bones.rightHand : bones.leftHand)!;
    this.upperRest = this.lower.bone.position.clone().normalize();
    this.lowerRest = this.hand.bone.position.clone().normalize();
  }

  private aim(joint: Object3D, rest: Vector3, direction: Vector3, amount: number) {
    joint.parent!.getWorldQuaternion(this.parent).invert().multiply(this.root.quaternion);
    this.local.copy(direction).applyQuaternion(this.parent).normalize();
    this.rotation.setFromUnitVectors(rest,this.local);
    joint.quaternion.slerp(this.rotation,amount);
  }

  solve(amount: number) {
    this.root.worldToLocal(this.upper.bone.getWorldPosition(this.origin));
    const a = this.lower.bone.position.length(), b = this.hand.bone.position.length();
    const line = this.reach.subVectors(this.wrist,this.origin);
    const d = clamp(line.length(),Math.abs(a-b)+.01,a+b-.012);
    line.normalize();
    const along = (a*a - b*b + d*d)/(2*d);
    const bend = this.pole.set(-this.side, -.26, -.86);
    bend.addScaledVector(line,-bend.dot(line)).normalize();
    this.elbow.copy(line).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)));
    this.aim(this.upper.bone,this.upperRest,this.elbow,amount);
    this.aim(this.lower.bone,this.lowerRest,line.multiplyScalar(d).sub(this.elbow),amount);
    this.aim(this.hand.bone,this.clawRest,this.fingers,amount);
  }
}

export class EthanMotion {
  private readonly arms;
  private climbCycle = 0;

  constructor(root: Object3D, private readonly bones: CalibratedHumanSkeleton) {
    this.arms = [new ClawArm(root,bones,1),new ClawArm(root,bones,-1)];
  }

  animate(pivot: Object3D, powers: GroundPowers, dt: number, time: number,
    stride: number, swing: number, leap?: BuildingLeap, dive = 0) {
    const b = this.bones;
    const {move,age,hand} = powers;
    const attacking = move === 'Claws' || move === 'Frenzy';
    const leapAir = leap?.phase === 'leap' && !leap.running;
    const wall = leap?.phase === 'wall';
    const pulse = sin(time*2.27);
    const breath = .022*pulse + .009*sin(time*16.3);
    for (const arm of this.arms) {
      const s = arm.side, drive = s*swing;
      pose(s>0 ? b.rightArm : b.leftArm, .68*drive - .11*stride + breath, -.08*s*stride);
      pose(s>0 ? b.rightForeArm : b.leftForeArm, -.34*stride + .24*drive + breath);
      pose(s>0 ? b.rightHand : b.leftHand, .17*drive + .09*sin(time*3+s));
    }
    b.neck!.bone.rotateY(.087*sin(time*1.73)*(1-stride));
    b.head!.bone.rotateZ(.058*sin(time*2.3) + breath);
    b.spine!.bone.rotateX(breath + stride*.09);
    b.chest!.bone.rotateY(.18*swing);
    if (dive || wall || leapAir) {
      // Stretch on launch, tuck in midair and open the hands before contact.
      const t = leap?.airProgress ?? 0;
      const tuck = leapAir ? sin(PI*t) : 0;
      const catchWall = wall ? 1 : leapAir ? smoothstep(t,.62,1) : 0;
      if (wall && leap.climbing) this.climbCycle += dt*18;
      const stroke = wall ? sin(this.climbCycle) : 0;
      const pull = wall ? leap.mantle : 0;
      const crouch = wall ? leap.catchWeight : 0;
      pivot.position.y -= .24*crouch + .25*pull;
      pivot.position.z -= .17*catchWall;
      pose(b.hips,0,0,-.15*stroke);
      pose(b.spineLower,.17*tuck+.27*dive+.18*pull);
      pose(b.spine,.15*pull+.34*dive,0,.2*stroke);
      pose(b.chest,-.12*catchWall,0,.12*stroke);
      pose(b.head,-.39*catchWall+.18*dive);
      for (const arm of this.arms) {
        const s = arm.side;
        const reach = stroke*s;
        const knee = catchWall*(.88-.43*reach)+tuck*(s>0 ? 1.43 : .47)+.41*dive+.39*crouch;
        pose(s>0 ? b.rightUpLeg : b.leftUpLeg, -knee,-s*(.24*catchWall+.22*tuck));
        pose(s>0 ? b.rightLeg : b.leftLeg, knee*1.24+.61*tuck+.57*dive);
        pose(s>0 ? b.rightFoot : b.leftFoot, .47*tuck-.34*catchWall);
        if (dive) {
          arm.wrist.set(-s*(2.17-1.53*dive),2.63-1.85*dive,1.06+.61*dive);
          arm.fingers.set(s*.21,-.38-dive,1-dive);
        } else {
          arm.wrist.set(-s*lerp(1.08+1.22*tuck,.86,catchWall),
            lerp(2.8+.73*s*tuck,3.16+.84*reach-.29*crouch-1.61*pull,catchWall),
            lerp(1.86-.85*tuck,1.03,catchWall));
          arm.fingers.set(-.1*s,lerp(-.43,1,catchWall),1-.89*catchWall);
        }
        arm.solve(1);
      }
      return;
    }
    if (!attacking) return;
    const frenzy = move === 'Frenzy';
    const hits = TECHNIQUES[move].contacts;
    const active = smoothstep(age,0,.095)*(1-smoothstep(age,TECHNIQUES[move].duration-.16,TECHNIQUES[move].duration));
    let twist = 0, lean = 0, lift = 0, shift = 0;
    for (const arm of this.arms) {
      arm.wrist.set(-arm.side*1.36,1.39,.32);
      arm.fingers.set(0,-.75,.48);
    }
    for (const [i,hit] of hits.entries()) {
      if (Math.abs(age-hit)>.35) continue;
      const p = clawStroke(age,frenzy,i,hand);
      if (!p.weight) continue;
      if (p.finish) {
        lift += p.weight*(.26-.77*p.slam);
        lean += p.weight*(-.34+.99*p.slam);
      } else {
        twist += p.side*(.39+p.arc*.63)*p.weight;
        lean += p.weight*(.32-.13*p.arc);
        shift += p.side*.21*p.arc*p.weight;
      }
      for (const arm of this.arms) {
        if (arm.side !== p.side && !p.finish) continue;
        const target = arm.wrist;
        target.x = lerp(target.x,p.finish ? -.57*arm.side : p.x,p.weight);
        target.y = lerp(target.y,p.y,p.weight);
        target.z = lerp(target.z,p.z,p.weight);
        arm.fingers.set(p.finish ? 0 : .47*p.side, p.finish ? 1-2*p.slam : -.43, 1);
      }
    }
    pivot.position.y += lift-.13*active;
    pivot.position.z += .36*active;
    pivot.position.x += shift;
    b.hips!.bone.rotateY(.19*twist);
    b.spineLower!.bone.rotateX(lean*.47);
    b.spine!.bone.rotateY(.34*twist);
    b.chest!.bone.rotateY(.48*twist);
    b.chest!.bone.rotateX(.53*lean);
    b.neck!.bone.rotateY(-.61*twist);
    b.head!.bone.rotateX(-.64*lean);
    for (const arm of this.arms) {
      const s = arm.side;
      const sink = .33*active - lift*.9 + s*.13*twist;
      (s>0 ? b.rightUpLeg : b.leftUpLeg)!.bone.rotateX(-sink);
      (s>0 ? b.rightLeg : b.leftLeg)!.bone.rotateX(1.69*sink);
      (s>0 ? b.rightFoot : b.leftFoot)!.bone.rotateX(-.69*sink);
      arm.solve(active);
    }
  }
}
