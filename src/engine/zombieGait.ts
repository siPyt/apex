import { MathUtils, Quaternion, Vector3, type Bone, type BufferGeometry } from 'three';
import type { ZombieAnimParams } from './imageCharacterForge';
import type { TripoZombieRig, TripoZombieSculptVariant } from './zombieForge';
import { zombieCadenceStep } from './locomotionMath';

const { clamp, lerp, smoothstep } = MathUtils;
const tau = 2 * Math.PI;
const lateral = new Vector3(1, 0, 0);
const thigh = new Vector3();
const shin = new Vector3();
const axis = new Vector3();
const knee = new Vector3();
const upper = new Quaternion();
const lower = new Quaternion();
const inverse = new Quaternion();
const foot = new Quaternion();

type JointTable = Record<string, [number, number, number]>;

/** Sample the boot's support height over a range of ankle pitches once per
 * sculpt. This accommodates the running model's nearly vertical rear boot. */
export function bindInfectedLeg(
  geometry: BufferGeometry, joints: JointTable, variant: TripoZombieSculptVariant, side: 'l' | 'r',
) {
  const point = (name: string) => new Vector3(...joints[side + name]);
  const hip = point('Hip'), ankle = point('Ankle'), joint = point('Knee');
  const a = joint.sub(hip);
  const b = ankle.clone().sub(point('Knee'));
  const restPitch = variant === 'default' && side === 'r' ? -1.33 : 0;
  const pos = geometry.getAttribute('position'), bones = geometry.getAttribute('skinIndex');
  const sole = new Float32Array(17);
  for (let i = 0; i < pos.count; i++) {
    const id = bones.getX(i);
    if (id !== (side === 'l' ? 13 : 16) && id !== (side === 'l' ? 12 : 15)) continue;
    const y = pos.getY(i) - ankle.y, z = pos.getZ(i) - ankle.z;
    if (y > 0.052 || Math.abs(z) > 0.20) continue;
    for (let j = 0; j < sole.length; j++) {
      const pitch = restPitch + (j - 3) * 0.1;
      sole[j] = Math.max(sole[j], z * Math.sin(pitch) - y * Math.cos(pitch));
    }
  }
  return {
    hip, origin: new Vector3(...joints.hips), restPitch, sole,
    a: a.length(), b: b.length(), upper: a.normalize(), lower: b.normalize(),
    sign: side === 'l' ? 1 : -1,
  };
}

type Leg = ReturnType<typeof bindInfectedLeg>;

function solveLeg(leg: Leg, pelvis: Bone, thighBone: Bone, shinBone: Bone, footBone: Bone,
  x: number, y: number, z: number, pitch: number, weight: number) {
  const { a, b } = leg;
  const j = clamp(pitch * 10 + 3, 0, 15.99), sample = Math.floor(j);
  const height = lerp(leg.sole[sample], leg.sole[sample + 1], j - sample);
  thigh.copy(leg.hip).sub(leg.origin).applyQuaternion(pelvis.quaternion).add(leg.origin);
  axis.set(x, y + height, z).sub(thigh);
  const d = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
  axis.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  knee.set(leg.sign * 0.21, 0, 1);
  knee.addScaledVector(axis, -knee.dot(axis)).normalize();
  thigh.copy(axis).multiplyScalar(along).addScaledVector(knee, Math.sqrt(Math.max(0, a * a - along * along)));
  shin.copy(axis).multiplyScalar(d).sub(thigh).normalize();
  upper.setFromUnitVectors(leg.upper, thigh.normalize());
  lower.setFromUnitVectors(leg.lower, shin);
  foot.setFromAxisAngle(lateral, pitch + leg.restPitch);
  thighBone.quaternion.slerp(inverse.copy(pelvis.quaternion).invert().multiply(upper), weight);
  shinBone.quaternion.slerp(upper.invert().multiply(lower), weight);
  footBone.quaternion.slerp(lower.invert().multiply(foot), weight);
}

/** Travel in model space, heel contact at pi/2. The stance foot travels
 * backwards at road speed. Recovery folds the knee and leads with the toe. */
export function plantInfectedFeet(rig: TripoZombieRig, p: ZombieAnimParams) {
  const { bones: b, scale, legs, archetype, sculptVariant } = rig.tripo;
  const pivot = rig.bodyPivot;
  const ratio = clamp(p.speedRatio, 0, 1);
  const run = smoothstep(ratio, 0.26, 0.86);
  const move = smoothstep(ratio, 0.014, 0.18);
  // Preserve the authored full sprint on the runner. Its stationary bind
  // pose is mid-stride, so unwind that pose progressively at walking speeds.
  const blend = sculptVariant === 'default' ? 1 - smoothstep(ratio, 0.78, 1) : 1;
  if (!blend) return;
  const speed = Math.max(0.1, p.groundSpeed ?? ratio * 6);
  const stride = speed * tau / (scale * zombieCadenceStep(speed, archetype, 1));
  const stance = Math.min(lerp(0.58, 0.31, run), 0.38 / stride);
  const reach = stride * stance;
  const weightShift = Math.sin(p.phase - 0.75) * move;
  const limp = (p.seedId % 2 ? -1 : 1) * weightShift * (1 - run);
  const sink = 0.023 + (0.013 + 0.024 * run) * move * (0.5 - 0.5 * Math.cos(2 * p.phase))
    + 0.013 * limp + (p.getUpBlend ?? 0) * 0.109 + (p.lurkLookBlend ?? 0) * 0.018;
  const wide = sculptVariant === 'shambler' || sculptVariant === 'stalker';
  pivot.position.y = lerp(pivot.position.y, -sink * scale, blend);
  pivot.position.x += weightShift * 0.023 * blend;
  b.chest.rotation.z += (0.069 * weightShift + 0.042 * limp) * blend;
  b.spine.rotation.x += (0.17 * run + 0.04 * limp) * blend;
  for (const leg of legs) {
    const left = leg.sign === 1;
    const u = MathUtils.euclideanModulo(p.phase / tau + (left ? -0.25 : 0.25), 1);
    const swing = clamp((u - stance) / (1 - stance), 0, 1);
    const t = Math.min(u / stance, 1);
    const lift = Math.sin(Math.PI * swing);
    const arc = Math.sin(Math.PI * Math.pow(swing, 0.72));
    const push = 0.3 + run * 0.48;
    const pitch = move * (push * smoothstep(t, 0.57, 1) * (1 - smoothstep(swing, 0.15, 0.9))
      - 0.10 * (1 - smoothstep(t, 0, 0.3) + smoothstep(swing, 0.79, 1)));
    const travel = reach * (0.47 - t + smoothstep(swing, 0, 1)) - lift * 0.073 * run;
    const width = lerp(wide ? 0.216 : 0.143, wide ? 0.135 : 0.092, move);
    const x = leg.sign * width - pivot.position.x / scale;
    const y = sink + move * (lift * lift * 0.047 + run * arc * arc * 0.113);
    const z = leg.origin.z + lerp(leg.sign * 0.078, travel, move) - pivot.position.z / scale;
    solveLeg(leg, b.hips, left ? b.lThigh : b.rThigh, left ? b.lShin : b.rShin,
      left ? b.lFoot : b.rFoot, x, y, z, pitch, blend);
  }
}
