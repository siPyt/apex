import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ZombieArchetype } from './combatMath';

export interface DerivedPBRMaps {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  previewNormalDataUrl: string;
  previewEmissiveDataUrl: string;
}

export interface CalibratedBone {
  bone: THREE.Object3D;
  restQuat: THREE.Quaternion;
  pitchAxis: THREE.Vector3; // Character-Right (+X) expressed in bone's local space
  adductAxis: THREE.Vector3; // Character-Forward (+Z) expressed in bone's local space
  yawAxis: THREE.Vector3; // Character-Up (+Y) expressed in bone's local space
}

export interface CalibratedHumanSkeleton {
  spine?: CalibratedBone;
  head?: CalibratedBone;
  leftArm?: CalibratedBone;
  leftForeArm?: CalibratedBone;
  rightArm?: CalibratedBone;
  rightForeArm?: CalibratedBone;
  leftUpLeg?: CalibratedBone;
  leftLeg?: CalibratedBone;
  rightUpLeg?: CalibratedBone;
  rightLeg?: CalibratedBone;
}

export interface ApexHeroRig {
  root: THREE.Group;
  modelPivot: THREE.Group;
  bones: CalibratedHumanSkeleton;
  capeMesh: THREE.Mesh;
  capeBasePositions: Float32Array;
  /** Cape length in metres (collar -> hem) used by the cloth sim. */
  capeLength: number;
  auraLight: THREE.PointLight;
  fistArcs: THREE.Line[];
  suitMaterial: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.Mesh;
  /** Wrist bones (palm centre is ~9 cm further along the hand). */
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  /** Standing height in metres (6'2" = 1.88 m). */
  heightMeters: number;
  /** 0 = clenched combat fist, 1 = fully open supporting palm. */
  setHandOpen: (side: 'left' | 'right', openAmount: number) => void;
  /** Anatomical wrist extension in radians (negative bends back so open palm faces along forearm). */
  setWristExtension: (side: 'left' | 'right', extensionRad: number) => void;
}

/** APEX's real-world standing height: 6'2" = 1.88 m (top of hair). */
export const APEX_HEIGHT_METERS = 1.88;
// ReadyPlayerMe avatar top-of-hair (unscaled) ≈ 1.849 m (skull centre 1.735 + hair cap 0.114).
const RPM_UNSCALED_HAIR_TOP = 1.849;
const RPM_UNSCALED_SHOULDER_Y = 1.45;

export interface RealZombieRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  bones: CalibratedHumanSkeleton;
  hpBarGroup: THREE.Group;
  hpBarFill: THREE.Mesh;
  shadowMeshes: THREE.Mesh[];
}

export interface CivilianExactRig {
  root: THREE.Group;
  bones: CalibratedHumanSkeleton;
  animPhase: number;
  beaconMesh: THREE.Mesh;
  shadowMeshes: THREE.Mesh[];
}

const pbrCache = new Map<string, Promise<DerivedPBRMaps>>();
const _tmpQuatA = new THREE.Quaternion();
const _tmpQuatB = new THREE.Quaternion();
const _tmpQuatC = new THREE.Quaternion();

let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;
function getContactShadowMaterial(): THREE.MeshBasicMaterial {
  if (sharedContactShadowMat) return sharedContactShadowMat;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedContactShadowMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return sharedContactShadowMat;
}

const contactDiscGeo = new THREE.PlaneGeometry(1.4, 1.4);
contactDiscGeo.rotateX(-Math.PI / 2);

/**
 * Computes exact character-space pitch (+X) and adduction (+Z) axes in each bone's local frame
 * from the bind pose so limb animations NEVER twist, invert, or swim horizontally!
 */
function calibrateHumanSkeleton(modelRoot: THREE.Object3D): CalibratedHumanSkeleton {
  modelRoot.updateMatrixWorld(true);
  const invRootQuat = modelRoot.getWorldQuaternion(new THREE.Quaternion()).invert();

  const calibrate = (bone?: THREE.Object3D): CalibratedBone | undefined => {
    if (!bone) return undefined;
    const wq = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(invRootQuat);
    const invBoneWorld = wq.invert();
    const pitchAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(invBoneWorld).normalize();
    const adductAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(invBoneWorld).normalize();
    const yawAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(invBoneWorld).normalize();
    return {
      bone,
      restQuat: bone.quaternion.clone(),
      pitchAxis,
      adductAxis,
      yawAxis,
    };
  };

  const found: Record<string, THREE.Object3D> = {};
  modelRoot.traverse((obj) => {
    const clean = obj.name.replace(/^mixamorig:/, '');
    if (
      [
        'Spine1',
        'Head',
        'LeftArm',
        'LeftForeArm',
        'RightArm',
        'RightForeArm',
        'LeftUpLeg',
        'LeftLeg',
        'RightUpLeg',
        'RightLeg',
      ].includes(clean)
    ) {
      found[clean] = obj;
    }
  });

  return {
    spine: calibrate(found['Spine1']),
    head: calibrate(found['Head']),
    leftArm: calibrate(found['LeftArm']),
    leftForeArm: calibrate(found['LeftForeArm']),
    rightArm: calibrate(found['RightArm']),
    rightForeArm: calibrate(found['RightForeArm']),
    leftUpLeg: calibrate(found['LeftUpLeg']),
    leftLeg: calibrate(found['LeftLeg']),
    rightUpLeg: calibrate(found['RightUpLeg']),
    rightLeg: calibrate(found['RightLeg']),
  };
}

/**
 * Rotates a calibrated bone cleanly in character-space pitch (+X), adduction (+Z),
 * and axial yaw/twist (+Y) without any gimbal or axis-roll mismatch.
 */
export function poseCalibratedBone(
  cb: CalibratedBone | undefined,
  pitchRad: number,
  adductRad = 0,
  yawRad = 0,
): void {
  if (!cb) return;
  cb.bone.quaternion.copy(cb.restQuat);
  if (Math.abs(yawRad) > 0.0005) {
    _tmpQuatC.setFromAxisAngle(cb.yawAxis, yawRad);
    cb.bone.quaternion.multiply(_tmpQuatC);
  }
  if (Math.abs(pitchRad) > 0.0005) {
    _tmpQuatA.setFromAxisAngle(cb.pitchAxis, pitchRad);
    cb.bone.quaternion.multiply(_tmpQuatA);
  }
  if (Math.abs(adductRad) > 0.0005) {
    _tmpQuatB.setFromAxisAngle(cb.adductAxis, adductRad);
    cb.bone.quaternion.multiply(_tmpQuatB);
  }
}

/**
 * Animates a realistic, fluid biomechanical human idle, walk, or sprint cycle!
 */
export function animateHumanLocomotion(
  bones: CalibratedHumanSkeleton,
  phase: number,
  intensity: number, // 0 = natural breathing idle, 0.5 = walk, 1.0 = full sprint
  feralZombie = false,
  idleTime = 0,
  headYaw = 0,
  headPitch = 0,
): void {
  if (intensity < 0.02 && !feralZombie) {
    // Natural grounded combat idle: subtle chest breathing, asymmetric guard & live head tracking!
    const breath = Math.sin(idleTime * 2.2);
    const sway = Math.sin(idleTime * 1.1);
    poseCalibratedBone(bones.spine, 0.04 + breath * 0.022, sway * 0.015, sway * 0.03);
    poseCalibratedBone(
      bones.head,
      headPitch - breath * 0.018,
      -sway * 0.01,
      headYaw - sway * 0.025,
    );
    poseCalibratedBone(bones.leftArm, -0.14 + breath * 0.025, -0.22, 0.08);
    poseCalibratedBone(bones.rightArm, 0.08 - breath * 0.025, 0.22, -0.1);
    poseCalibratedBone(bones.leftForeArm, -0.42 - breath * 0.03, -0.08);
    poseCalibratedBone(bones.rightForeArm, -0.36 - breath * 0.03, 0.08);
    poseCalibratedBone(bones.leftUpLeg, -0.07, 0.03);
    poseCalibratedBone(bones.leftLeg, 0.12);
    poseCalibratedBone(bones.rightUpLeg, 0.06, -0.03);
    poseCalibratedBone(bones.rightLeg, 0.08);
    return;
  }

  const s = Math.sin(phase);
  const c = Math.cos(phase);

  if (feralZombie) {
    // Hunched ravenous zombie sprint: spine pitched & twisting, reaching claws, aggressive leg drive!
    poseCalibratedBone(
      bones.spine,
      0.38 + Math.sin(phase * 2) * 0.06,
      s * 0.06,
      -s * 0.16,
    );
    poseCalibratedBone(bones.head, -0.26, Math.sin(phase * 0.7) * 0.18, s * 0.12);
    poseCalibratedBone(bones.leftArm, -1.15 + c * 0.45, -0.22);
    poseCalibratedBone(bones.rightArm, -1.15 - c * 0.45, 0.22);
    poseCalibratedBone(bones.leftForeArm, -0.45);
    poseCalibratedBone(bones.rightForeArm, -0.45);

    const legSwing = s * 0.82 * intensity;
    poseCalibratedBone(bones.leftUpLeg, -legSwing);
    poseCalibratedBone(bones.leftLeg, Math.max(0, c) * 0.95 * intensity);
    poseCalibratedBone(bones.rightUpLeg, legSwing);
    poseCalibratedBone(bones.rightLeg, Math.max(0, -c) * 0.95 * intensity);
  } else {
    // Athletic natural human walk / sprint with contra-lateral spine twist & across-chest arm drive!
    const spineBounce = Math.abs(s) * 0.04 * intensity;
    poseCalibratedBone(
      bones.spine,
      0.13 * intensity + spineBounce,
      s * 0.035 * intensity,
      -s * 0.17 * intensity,
    );
    poseCalibratedBone(
      bones.head,
      headPitch - 0.08 * intensity,
      -s * 0.02 * intensity,
      headYaw + s * 0.11 * intensity,
    );

    const armSwing = s * 0.72 * intensity;
    poseCalibratedBone(
      bones.leftArm,
      armSwing - 0.08 * intensity,
      -0.26 + Math.max(0, -s) * 0.12 * intensity,
      0.12 * intensity,
    );
    poseCalibratedBone(
      bones.rightArm,
      -armSwing - 0.08 * intensity,
      0.26 - Math.max(0, s) * 0.12 * intensity,
      -0.12 * intensity,
    );
    poseCalibratedBone(
      bones.leftForeArm,
      -0.42 - (0.52 + Math.max(0, -s) * 0.24) * intensity,
      -0.1 * intensity,
    );
    poseCalibratedBone(
      bones.rightForeArm,
      -0.42 - (0.52 + Math.max(0, s) * 0.24) * intensity,
      0.1 * intensity,
    );

    const legSwing = s * 0.76 * intensity;
    poseCalibratedBone(bones.leftUpLeg, -legSwing - 0.06 * intensity);
    poseCalibratedBone(bones.leftLeg, (0.12 + Math.max(0, c) * 0.92) * intensity);
    poseCalibratedBone(bones.rightUpLeg, legSwing - 0.06 * intensity);
    poseCalibratedBone(bones.rightLeg, (0.12 + Math.max(0, -c) * 0.92) * intensity);
  }
}

export interface ZombieAnimParams {
  phase: number;
  /** 0 = standing/cornered, 0.35..0.6 = shambling limp, 0.65..1.0 = feral sprint. */
  speedRatio: number;
  /** Unique integer id for per-zombie asymmetry, limp side & broken-neck cant. */
  seedId: number;
  /**Elapsed world time for spasmodic twitches & idle breathing. */
  time: number;
  /** 0 = not attacking, 0..1 = active claw windup -> slash -> recovery! */
  clawProgress: number;
  /** 0 = right overhead rake, 1 = left horizontal rip, 2 = twin-claw lunge tear. */
  clawVariant: number;
  /** True when pouncing through the air (Leaper). */
  isLeaping: boolean;
  /** True when blasted airborne / ragdolling from lightning or car impact. */
  isRagdolling: boolean;
}

/**
 * Realistic infected biomechanics:
 * - Asymmetric dragging-leg shamble when prowling vs off-balance ravenous scramble when sprinting
 * - Crooked broken-neck head cant + involuntary neurological micro-twitches
 * - 3 visceral clawing melee animations (overhead bear-rake, horizontal throat-rip, twin-claw tear)
 * - Airborne predator pounce & knockback flail
 */
export function animateZombieBiomechanics(
  rig: RealZombieRig,
  p: ZombieAnimParams,
): void {
  const b = rig.bones;
  const limpSide = p.seedId % 2 === 0 ? 1 : -1;
  const neckCant = ((p.seedId % 5) - 2) * 0.11 + limpSide * 0.14;
  // Occasional creepy neurological head/shoulder twitch
  const twitchGate = Math.sin(p.time * 6.3 + p.seedId * 3.7);
  const twitch = twitchGate > 0.92 ? Math.sin(p.time * 48.0 + p.seedId) * 0.14 : 0;

  if (p.isRagdolling && !p.isLeaping) {
    // Blasted backward by high-voltage lightning or hurled car: arched spine & flailing limbs
    const flail = Math.sin(p.time * 18 + p.seedId);
    rig.bodyPivot.position.set(0, 0.08, 0);
    rig.bodyPivot.rotation.set(-0.42, 0, flail * 0.18);
    poseCalibratedBone(b.spine, -0.32, flail * 0.12, flail * 0.22);
    poseCalibratedBone(b.head, -0.38, neckCant, -flail * 0.25);
    poseCalibratedBone(b.leftArm, -1.85 + flail * 0.4, -0.48);
    poseCalibratedBone(b.rightArm, -1.85 - flail * 0.4, 0.48);
    poseCalibratedBone(b.leftForeArm, -0.35);
    poseCalibratedBone(b.rightForeArm, -0.35);
    poseCalibratedBone(b.leftUpLeg, -0.45 + flail * 0.3);
    poseCalibratedBone(b.leftLeg, 0.65);
    poseCalibratedBone(b.rightUpLeg, -0.25 - flail * 0.3);
    poseCalibratedBone(b.rightLeg, 0.55);
    return;
  }

  if (p.isLeaping) {
    // Predator mid-air pounce: spine coiled forward, both hooked claws reaching straight at prey!
    rig.bodyPivot.position.set(0, 0.1, 0.12);
    rig.bodyPivot.rotation.set(0.36, 0, 0);
    poseCalibratedBone(b.spine, 0.44, 0, 0);
    poseCalibratedBone(b.head, -0.48, neckCant * 0.5, 0);
    poseCalibratedBone(b.leftArm, -2.15, -0.28, 0.18);
    poseCalibratedBone(b.rightArm, -2.15, 0.28, -0.18);
    poseCalibratedBone(b.leftForeArm, -0.32);
    poseCalibratedBone(b.rightForeArm, -0.32);
    poseCalibratedBone(b.leftUpLeg, -0.82);
    poseCalibratedBone(b.leftLeg, 1.28);
    poseCalibratedBone(b.rightUpLeg, -0.48);
    poseCalibratedBone(b.rightLeg, 0.95);
    return;
  }

  const s = Math.sin(p.phase);
  const c = Math.cos(p.phase);
  const spd = THREE.MathUtils.clamp(p.speedRatio, 0, 1);
  const sprintBlend = THREE.MathUtils.smoothstep(spd, 0.48, 0.85);

  if (spd < 0.08) {
    // Cornered / melee-range hunched breathing & twitching stance
    const heave = Math.sin(p.time * 4.2 + p.seedId);
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0.08, 0, limpSide * 0.04);
    poseCalibratedBone(b.spine, 0.32 + heave * 0.04, limpSide * 0.08, heave * 0.05);
    poseCalibratedBone(b.head, -0.22 + twitch, neckCant + twitch * 0.6, heave * 0.08);
    poseCalibratedBone(b.leftArm, -0.88 + heave * 0.06, -0.26, 0.14);
    poseCalibratedBone(b.rightArm, -0.96 - heave * 0.06, 0.26, -0.14);
    poseCalibratedBone(b.leftForeArm, -0.68);
    poseCalibratedBone(b.rightForeArm, -0.62);
    poseCalibratedBone(b.leftUpLeg, -0.22, 0.06);
    poseCalibratedBone(b.leftLeg, 0.38);
    poseCalibratedBone(b.rightUpLeg, -0.12, -0.06);
    poseCalibratedBone(b.rightLeg, 0.24);
  } else {
    // Blend asymmetric dragging-leg shamble (low spd) -> frantic off-balance scramble sprint (high spd)
    const leftDrag = limpSide < 0 ? 1 - 0.58 * (1 - sprintBlend) : 1.0;
    const rightDrag = limpSide > 0 ? 1 - 0.58 * (1 - sprintBlend) : 1.0;

    const lurchY =
      Math.abs(s) * (0.025 + 0.042 * sprintBlend) -
      Math.max(0, s * limpSide) * 0.038 * (1 - sprintBlend);
    const lurchRoll = s * (0.09 * (1 - sprintBlend) + 0.055 * sprintBlend) + limpSide * 0.045;
    const bodyLean = THREE.MathUtils.lerp(0.14, 0.26, sprintBlend);

    rig.bodyPivot.position.set(s * 0.035, lurchY, 0);
    rig.bodyPivot.rotation.set(bodyLean, 0, lurchRoll);

    const spinePitch = THREE.MathUtils.lerp(0.28, 0.44, sprintBlend) + Math.sin(p.phase * 2) * 0.055;
    const spineTwist = -s * THREE.MathUtils.lerp(0.14, 0.26, sprintBlend);
    poseCalibratedBone(b.spine, spinePitch, limpSide * 0.07 + s * 0.06, spineTwist);
    poseCalibratedBone(
      b.head,
      THREE.MathUtils.lerp(-0.18, -0.36, sprintBlend) + twitch,
      neckCant + c * 0.06,
      s * 0.14 + twitch * 0.5,
    );

    // Asymmetric grasping/clawing reach in sprint vs slack dangling reach in shamble
    const reachBaseL = THREE.MathUtils.lerp(-0.62, -1.28, sprintBlend);
    const reachBaseR = THREE.MathUtils.lerp(-0.48, -1.36, sprintBlend);
    const armAmp = THREE.MathUtils.lerp(0.22, 0.58, sprintBlend);
    poseCalibratedBone(
      b.leftArm,
      reachBaseL + c * armAmp,
      -0.2 + Math.max(0, c) * 0.18 * sprintBlend,
      0.16,
    );
    poseCalibratedBone(
      b.rightArm,
      reachBaseR - c * armAmp,
      0.2 - Math.max(0, -c) * 0.18 * sprintBlend,
      -0.16,
    );
    poseCalibratedBone(
      b.leftForeArm,
      THREE.MathUtils.lerp(-0.38, -0.68, sprintBlend) - Math.max(0, -c) * 0.28 * sprintBlend,
    );
    poseCalibratedBone(
      b.rightForeArm,
      THREE.MathUtils.lerp(-0.32, -0.64, sprintBlend) - Math.max(0, c) * 0.28 * sprintBlend,
    );

    const baseStride = THREE.MathUtils.lerp(0.46, 0.88, sprintBlend) * Math.max(0.45, spd);
    poseCalibratedBone(b.leftUpLeg, -s * baseStride * leftDrag - 0.08, 0.04);
    poseCalibratedBone(
      b.leftLeg,
      0.14 + Math.max(0, c) * THREE.MathUtils.lerp(0.55, 1.08, sprintBlend) * leftDrag,
    );
    poseCalibratedBone(b.rightUpLeg, s * baseStride * rightDrag - 0.08, -0.04);
    poseCalibratedBone(
      b.rightLeg,
      0.14 + Math.max(0, -c) * THREE.MathUtils.lerp(0.55, 1.08, sprintBlend) * rightDrag,
    );
  }

  // Upper-Body Visceral Clawing Attack Overlay (windup -> violent downward/cross slash -> recovery)
  if (p.clawProgress > 0.001) {
    const t = p.clawProgress; // 0 -> 1
    // Windup (0..0.28), Explosive Slash (0.28..0.62), Recovery (0.62..1.0)
    const windup = t < 0.28 ? THREE.MathUtils.smoothstep(t, 0, 0.28) : 0;
    const slash =
      t >= 0.28 && t < 0.65
        ? THREE.MathUtils.smoothstep(t, 0.28, 0.52)
        : t >= 0.65
          ? 1.0
          : 0;
    const fade = t < 0.65 ? 1.0 : 1.0 - THREE.MathUtils.smoothstep(t, 0.65, 1.0);

    // Physical forward lunge into the claw strike
    rig.bodyPivot.position.z += (slash * 0.24 - windup * 0.08) * fade;

    if (p.clawVariant === 0) {
      // Variant 0: Savage Right-Hand Overhead Bear-Rake across chest/face
      const spPitch = THREE.MathUtils.lerp(0.18, 0.56, slash) - windup * 0.18;
      const spYaw = THREE.MathUtils.lerp(-0.42 * windup, 0.48, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.28 * (1 - fade), -0.08 * slash * fade, spYaw * fade);
      poseCalibratedBone(b.head, (-0.36 + 0.18 * slash) * fade, neckCant, -spYaw * 0.35 * fade);
      poseCalibratedBone(
        b.rightArm,
        THREE.MathUtils.lerp(-2.25, -0.52, slash) * fade + -1.1 * (1 - fade),
        THREE.MathUtils.lerp(0.46, -0.34, slash) * fade,
        -0.28 * fade,
      );
      poseCalibratedBone(b.rightForeArm, THREE.MathUtils.lerp(-0.38, -0.68, slash) * fade - 0.5 * (1 - fade));
      poseCalibratedBone(b.leftArm, (-0.65 + 0.35 * slash) * fade - 0.9 * (1 - fade), -0.36 * fade);
      poseCalibratedBone(b.leftForeArm, -0.78 * fade - 0.5 * (1 - fade));
    } else if (p.clawVariant === 1) {
      // Variant 1: Vicious Left-Hand Horizontal Throat/Rib Hook-Rip
      const spPitch = THREE.MathUtils.lerp(0.22, 0.52, slash);
      const spYaw = THREE.MathUtils.lerp(0.42 * windup, -0.5, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.28 * (1 - fade), 0.08 * slash * fade, spYaw * fade);
      poseCalibratedBone(b.head, -0.32 * fade, -neckCant, -spYaw * 0.35 * fade);
      poseCalibratedBone(
        b.leftArm,
        THREE.MathUtils.lerp(-1.78, -0.78, slash) * fade + -1.1 * (1 - fade),
        THREE.MathUtils.lerp(-0.58, 0.36, slash) * fade,
        0.32 * fade,
      );
      poseCalibratedBone(b.leftForeArm, THREE.MathUtils.lerp(-0.34, -0.74, slash) * fade - 0.5 * (1 - fade));
      poseCalibratedBone(b.rightArm, (-0.62 + 0.32 * slash) * fade - 0.9 * (1 - fade), 0.36 * fade);
      poseCalibratedBone(b.rightForeArm, -0.76 * fade - 0.5 * (1 - fade));
    } else {
      // Variant 2: Frenzied Twin-Claw Overhead Lunge & Double-Tear
      const spPitch = THREE.MathUtils.lerp(-0.08 * windup, 0.62, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.3 * (1 - fade), 0, 0);
      poseCalibratedBone(b.head, (-0.45 + 0.25 * slash) * fade, neckCant * 0.5, 0);
      const armP = THREE.MathUtils.lerp(-2.3, -0.58, slash) * fade + -1.1 * (1 - fade);
      const armAdd = THREE.MathUtils.lerp(0.38, 0.06, slash) * fade;
      poseCalibratedBone(b.leftArm, armP, -armAdd, 0.22 * fade);
      poseCalibratedBone(b.rightArm, armP, armAdd, -0.22 * fade);
      poseCalibratedBone(b.leftForeArm, -0.52);
      poseCalibratedBone(b.rightForeArm, -0.52);
    }
  }
}

export function synthesizePBRFromImage(
  imageUrl: string,
  mode: 'neon-blue' | 'crimson-necrotic',
  cropRect?: { x: number; y: number; w: number; h: number },
): Promise<DerivedPBRMaps> {
  const cacheKey = `${imageUrl}::${mode}::${cropRect ? JSON.stringify(cropRect) : 'full'}`;
  const existing = pbrCache.get(cacheKey);
  if (existing) return existing;

  const job = new Promise<DerivedPBRMaps>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = 512;
      const h = 512;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = w;
      srcCanvas.height = h;
      const sctx = srcCanvas.getContext('2d')!;
      if (cropRect) {
        sctx.drawImage(
          img,
          cropRect.x * img.width,
          cropRect.y * img.height,
          cropRect.w * img.width,
          cropRect.h * img.height,
          0,
          0,
          w,
          h,
        );
      } else {
        sctx.drawImage(img, 0, 0, w, h);
      }
      const srcData = sctx.getImageData(0, 0, w, h).data;

      const height = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        height[i] =
          (0.299 * srcData[i * 4] +
            0.587 * srcData[i * 4 + 1] +
            0.114 * srcData[i * 4 + 2]) /
          255;
      }

      const normalCanvas = document.createElement('canvas');
      normalCanvas.width = w;
      normalCanvas.height = h;
      const nctx = normalCanvas.getContext('2d')!;
      const nImg = nctx.createImageData(w, h);

      const emissiveCanvas = document.createElement('canvas');
      emissiveCanvas.width = w;
      emissiveCanvas.height = h;
      const ectx = emissiveCanvas.getContext('2d')!;
      const eImg = ectx.createImageData(w, h);

      const roughCanvas = document.createElement('canvas');
      roughCanvas.width = w;
      roughCanvas.height = h;
      const rctx = roughCanvas.getContext('2d')!;
      const rImg = rctx.createImageData(w, h);

      const strength = 3.0;
      const sampleH = (x: number, y: number): number =>
        height[((y + h) % h) * w + ((x + w) % w)];

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const dX =
            sampleH(x + 1, y - 1) +
            2 * sampleH(x + 1, y) +
            sampleH(x + 1, y + 1) -
            (sampleH(x - 1, y - 1) + 2 * sampleH(x - 1, y) + sampleH(x - 1, y + 1));
          const dY =
            sampleH(x - 1, y + 1) +
            2 * sampleH(x, y + 1) +
            sampleH(x + 1, y + 1) -
            (sampleH(x - 1, y - 1) + 2 * sampleH(x, y - 1) + sampleH(x + 1, y - 1));
          const nx = -dX * strength;
          const ny = -dY * strength;
          const nz = 1.0;
          const len = Math.hypot(nx, ny, nz);

          nImg.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 3] = 255;

          const sr = srcData[idx];
          const sg = srcData[idx + 1];
          const sb = srcData[idx + 2];

          if (mode === 'neon-blue') {
            const isBlueGlow = sb > 165 && sg > 120 && sb > sr * 1.3;
            eImg.data[idx] = isBlueGlow ? Math.round(sr * 0.3) : 0;
            eImg.data[idx + 1] = isBlueGlow ? sg : 0;
            eImg.data[idx + 2] = isBlueGlow ? sb : 0;
            eImg.data[idx + 3] = 255;
            const rough = isBlueGlow ? 40 : Math.round(145 - height[y * w + x] * 50);
            rImg.data[idx] = rough;
            rImg.data[idx + 1] = rough;
            rImg.data[idx + 2] = rough;
            rImg.data[idx + 3] = 255;
          } else {
            const isGlow = sr > 130 && sr > sg * 1.38 && sr > sb * 1.3;
            eImg.data[idx] = isGlow ? sr : 0;
            eImg.data[idx + 1] = isGlow ? Math.round(sg * 0.4) : 0;
            eImg.data[idx + 2] = 0;
            eImg.data[idx + 3] = 255;
            const rough = Math.round(185 - height[y * w + x] * 55);
            rImg.data[idx] = rough;
            rImg.data[idx + 1] = rough;
            rImg.data[idx + 2] = rough;
            rImg.data[idx + 3] = 255;
          }
        }
      }

      nctx.putImageData(nImg, 0, 0);
      ectx.putImageData(eImg, 0, 0);
      rctx.putImageData(rImg, 0, 0);

      const albedoMap = new THREE.CanvasTexture(srcCanvas);
      albedoMap.colorSpace = THREE.SRGBColorSpace;
      albedoMap.wrapS = THREE.RepeatWrapping;
      albedoMap.wrapT = THREE.RepeatWrapping;
      albedoMap.anisotropy = 16;

      const normalMap = new THREE.CanvasTexture(normalCanvas);
      normalMap.wrapS = THREE.RepeatWrapping;
      normalMap.wrapT = THREE.RepeatWrapping;
      normalMap.anisotropy = 16;

      const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
      emissiveMap.colorSpace = THREE.SRGBColorSpace;
      const roughnessMap = new THREE.CanvasTexture(roughCanvas);

      resolve({
        albedoMap,
        normalMap,
        emissiveMap,
        roughnessMap,
        previewNormalDataUrl: normalCanvas.toDataURL('image/jpeg', 0.85),
        previewEmissiveDataUrl: emissiveCanvas.toDataURL('image/jpeg', 0.85),
      });
    };

    img.onerror = () => {
      const fallback = document.createElement('canvas');
      fallback.width = 64;
      fallback.height = 64;
      const tex = new THREE.CanvasTexture(fallback);
      resolve({
        albedoMap: tex,
        normalMap: tex,
        emissiveMap: tex,
        roughnessMap: tex,
        previewNormalDataUrl: '',
        previewEmissiveDataUrl: '',
      });
    };

    img.src = imageUrl;
  });

  pbrCache.set(cacheKey, job);
  return job;
}

/**
 * Builds APEX on the real 35,000-triangle sculpted human `readyplayer.me.glb` mesh matching `apex_hero.jpg`:
 * - Clean emblem-free micro-etched matte-obsidian tactical armor (NO chest lightning bolt!)
 * - Sculpted human face + full dark beard + blazing electric NEON-BLUE (`#00e5ff`) eyes
 * - Gunmetal-and-cobalt bracers surging with crackling electric NEON-BLUE plasma
 * - Matte-obsidian & titanium armored boots + flowing dark cape!
 */
function createGrittyBattleArmorMaps(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const s = 512;
  const cAlb = document.createElement('canvas');
  cAlb.width = s;
  cAlb.height = s;
  const ctx = cAlb.getContext('2d')!;

  // Matte dark charcoal-kevlar combat base
  ctx.fillStyle = '#12141a';
  ctx.fillRect(0, 0, s, s);

  const cRough = document.createElement('canvas');
  cRough.width = s;
  cRough.height = s;
  const rctx = cRough.getContext('2d')!;
  rctx.fillStyle = '#a8a8a8'; // Matte gritty tactical surface (~0.66 roughness)
  rctx.fillRect(0, 0, s, s);

  // Micro ballistic cross-weave & soot/ash battle grime
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * s;
    const y = Math.random() * s;
    const v = 12 + Math.floor(Math.random() * 18);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Darker combat soot/scorch patches
  for (let p = 0; p < 28; p++) {
    const px = Math.random() * s;
    const py = Math.random() * s;
    const rad = 24 + Math.random() * 68;
    const g = ctx.createRadialGradient(px, py, 4, px, py, rad);
    g.addColorStop(0, 'rgba(6, 7, 10, 0.55)');
    g.addColorStop(1, 'rgba(6, 7, 10, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();

    rctx.fillStyle = 'rgba(215, 215, 215, 0.35)';
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Diagonal shrapnel / claw battle scratches revealing brushed raw steel underneath!
  for (let k = 0; k < 55; k++) {
    const sx = Math.random() * s;
    const sy = Math.random() * s;
    const ang = -0.7 + (Math.random() - 0.5) * 1.1;
    const len = 14 + Math.random() * 48;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;

    ctx.strokeStyle = 'rgba(92, 104, 124, 0.42)';
    ctx.lineWidth = 1.2 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Exposed metal scratch has sharper specular glint
    rctx.strokeStyle = '#383838';
    rctx.lineWidth = 1.5;
    rctx.beginPath();
    rctx.moveTo(sx, sy);
    rctx.lineTo(ex, ey);
    rctx.stroke();
  }

  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(4, 4);
  albedo.anisotropy = 16;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(4, 4);
  roughness.anisotropy = 16;

  return { albedo, roughness };
}

/**
 * APEX's gritty, ear-less Batman-style tactical cowl. Region helpers work in the ReadyPlayerMe
 * head's bind-pose metres (face = +Z, skull centre ≈ (0, 1.735, 0.022)).
 */
const COWL_EDGE_THETA_DEG = [0, 4, 8, 12, 20, 30, 40, 50, 58, 64, 70];
// Nose piece dives to a sharp point over the nose tip, then the cheek plates sweep down to the jaw angle
const COWL_UPPER_EDGE_Y = [1.683, 1.692, 1.7, 1.704, 1.699, 1.686, 1.668, 1.648, 1.633, 1.624, 1.61];
// Chin-strap line where the cowl wraps back under the jaw and over the throat
const COWL_JAW_EDGE_Y = [1.598, 1.598, 1.598, 1.599, 1.6, 1.603, 1.606, 1.612, 1.618, 1.624, 1.636];

function sampleCowlEdge(table: number[], thetaDeg: number): number {
  if (thetaDeg <= COWL_EDGE_THETA_DEG[0]) return table[0];
  for (let i = 1; i < COWL_EDGE_THETA_DEG.length; i++) {
    if (thetaDeg <= COWL_EDGE_THETA_DEG[i]) {
      const t =
        (thetaDeg - COWL_EDGE_THETA_DEG[i - 1]) / (COWL_EDGE_THETA_DEG[i] - COWL_EDGE_THETA_DEG[i - 1]);
      return THREE.MathUtils.lerp(table[i - 1], table[i], t);
    }
  }
  return table[table.length - 1];
}

/** Signed distance (m) to the exposed mouth/chin window: > 0 where the cowl covers. */
function cowlFaceOpeningSd(ax: number, y: number, z: number): number {
  const thetaDeg = THREE.MathUtils.radToDeg(Math.atan2(ax, z + 0.005));
  const upper = sampleCowlEdge(COWL_UPPER_EDGE_Y, thetaDeg);
  const jaw = sampleCowlEdge(COWL_JAW_EDGE_Y, thetaDeg);
  return -Math.min(upper - y, y - jaw);
}

/** Signed distance (m) to the narrow, inward-slanted scowling eye slits: > 0 where the cowl covers. */
function cowlEyeSlitSd(ax: number, y: number, z: number): number {
  if (z < 0.055) return 1;
  const u = ax - 0.0305;
  const v = y - 1.7262;
  const top = 0.0058 + 0.3 * u; // upper lid line dives toward the nose for a permanent glare
  const bottom = -0.0066 + 0.06 * u;
  return Math.max(v - top, bottom - v, -0.0165 - u, u - 0.0175);
}

/** 0..1 weight over the pinna so the ears press flat beneath the cowl (no bat ears / horns). */
function cowlEarZoneWeight(ax: number, y: number, z: number): number {
  const ss = THREE.MathUtils.smoothstep;
  return (
    ss(y, 1.66, 1.672) *
    (1 - ss(y, 1.76, 1.77)) *
    ss(z, -0.016, -0.006) *
    (1 - ss(z, 0.034, 0.044)) *
    ss(ax, 0.062, 0.068)
  );
}

function weldKeyAt(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): string {
  return `${Math.round(pos.getX(i) * 20000)},${Math.round(pos.getY(i) * 20000)},${Math.round(pos.getZ(i) * 20000)}`;
}

/** Averages normals of coincident vertices (UV-seam splits) so offsets and shading never crack. */
function averageNormalsAcrossSeams(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const k = weldKeyAt(pos, i);
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  }
  const acc = new THREE.Vector3();
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    acc.set(0, 0, 0);
    for (const i of idx) acc.set(acc.x + nrm.getX(i), acc.y + nrm.getY(i), acc.z + nrm.getZ(i));
    acc.normalize();
    for (const i of idx) nrm.setXYZ(i, acc.x, acc.y, acc.z);
  }
  nrm.needsUpdate = true;
}

/** Splits every triangle into four (merging bone influences) so the cowl can carry sculpted folds. */
function subdivideSkinnedGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = geo.index!;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const vCount = pos.count;
  const P: number[] = [];
  const N: number[] = [];
  const SI: number[] = [];
  const SW: number[] = [];
  for (let i = 0; i < vCount; i++) {
    P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    N.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    SI.push(si.getX(i), si.getY(i), si.getZ(i), si.getW(i));
    SW.push(sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i));
  }
  const midCache = new Map<number, number>();
  const influences = new Map<number, number>();
  const mid = (a: number, b: number): number => {
    const key = a < b ? a * vCount + b : b * vCount + a;
    const hit = midCache.get(key);
    if (hit !== undefined) return hit;
    const id = P.length / 3;
    P.push((P[a * 3] + P[b * 3]) / 2, (P[a * 3 + 1] + P[b * 3 + 1]) / 2, (P[a * 3 + 2] + P[b * 3 + 2]) / 2);
    const nx = N[a * 3] + N[b * 3];
    const ny = N[a * 3 + 1] + N[b * 3 + 1];
    const nz = N[a * 3 + 2] + N[b * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    N.push(nx / nl, ny / nl, nz / nl);
    influences.clear();
    for (const v of [a, b]) {
      for (let k = 0; k < 4; k++) {
        const w = SW[v * 4 + k];
        if (w > 0) influences.set(SI[v * 4 + k], (influences.get(SI[v * 4 + k]) ?? 0) + w * 0.5);
      }
    }
    const top = [...influences.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
    const total = top.reduce((s, e) => s + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      SI.push(top[k] ? top[k][0] : 0);
      SW.push(top[k] ? top[k][1] / total : 0);
    }
    midCache.set(key, id);
    return id;
  };
  const out: number[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f);
    const b = index.getX(f + 1);
    const c = index.getX(f + 2);
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(out);
  return g;
}

/** Volume-preserving Taubin smoothing over welded positions (open borders stay pinned). */
function taubinSmoothWelded(
  geo: THREE.BufferGeometry,
  iterations: number,
  weightAt?: (x: number, y: number, z: number) => number,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const index = geo.index!;
  const keyToId = new Map<string, number>();
  const canon = new Int32Array(pos.count);
  const cp: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = weldKeyAt(pos, i);
    let id = keyToId.get(k);
    if (id === undefined) {
      id = keyToId.size;
      keyToId.set(k, id);
      cp.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    canon[i] = id;
  }
  const n = keyToId.size;
  const nbrs: Array<Set<number>> = Array.from({ length: n }, () => new Set<number>());
  const edgeUse = new Map<number, number>();
  for (let f = 0; f < index.count; f += 3) {
    for (let e = 0; e < 3; e++) {
      const a = canon[index.getX(f + e)];
      const b = canon[index.getX(f + ((e + 1) % 3))];
      if (a === b) continue;
      nbrs[a].add(b);
      nbrs[b].add(a);
      const key = a < b ? a * n + b : b * n + a;
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
    }
  }
  const pinned = new Uint8Array(n);
  for (const [key, uses] of edgeUse) {
    if (uses === 1) {
      pinned[Math.floor(key / n)] = 1;
      pinned[key % n] = 1;
    }
  }
  const weights = new Float32Array(n).fill(1);
  if (weightAt) {
    for (let v = 0; v < n; v++) weights[v] = weightAt(cp[v * 3], cp[v * 3 + 1], cp[v * 3 + 2]);
  }
  const next = new Float64Array(n * 3);
  for (let it = 0; it < iterations; it++) {
    for (const lambda of [0.5, -0.53]) {
      for (let v = 0; v < n; v++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (const w of nbrs[v]) {
          sx += cp[w * 3];
          sy += cp[w * 3 + 1];
          sz += cp[w * 3 + 2];
        }
        const deg = nbrs[v].size;
        const k = pinned[v] || deg === 0 ? 0 : lambda * weights[v];
        next[v * 3] = cp[v * 3] + k * (deg ? sx / deg - cp[v * 3] : 0);
        next[v * 3 + 1] = cp[v * 3 + 1] + k * (deg ? sy / deg - cp[v * 3 + 1] : 0);
        next[v * 3 + 2] = cp[v * 3 + 2] + k * (deg ? sz / deg - cp[v * 3 + 2] : 0);
      }
      for (let j = 0; j < n * 3; j++) cp[j] = next[j];
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const id = canon[i];
    pos.setXYZ(i, cp[id * 3], cp[id * 3 + 1], cp[id * 3 + 2]);
  }
  pos.needsUpdate = true;
}

/**
 * Builds the molded cowl shell from the sculpted head: subdivided & smoothed, then sculpted with
 * overhanging brow plates, deep "11" scowl creases, diagonal anger folds, a hard nose ridge,
 * sagittal crest, rolled rims and flattened ear cups. Bakes `aCowl` = (signed distance to openings,
 * eye-slit proximity).
 */
function buildApexCowlGeometry(headGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const ss = THREE.MathUtils.smoothstep;
  const src = headGeo.clone();
  averageNormalsAcrossSeams(src);
  const geo = subdivideSkinnedGeometry(src);
  taubinSmoothWelded(geo, 6);
  geo.computeVertexNormals();
  averageNormalsAcrossSeams(geo);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const count = pos.count;
  const cowlData = new Float32Array(count * 2);
  const earWeights = new Float32Array(count);
  const n = new THREE.Vector3();
  const lateral = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(x);
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i)).normalize();
    const earW = cowlEarZoneWeight(ax, y, z);
    earWeights[i] = earW;
    if (earW > 0) n.lerp(lateral.set(Math.sign(x) || 1, 0, 0), earW).normalize();

    const sdFace = cowlFaceOpeningSd(ax, y, z);
    const sdEye = cowlEyeSlitSd(ax, y, z);
    let t = y > 1.76 ? 0.0065 : 0.0055;

    if (z > 0.05) {
      // Brow line plunges in a steep angry V toward the bridge of the nose
      const above = y - (1.7315 + 0.5 * Math.max(0, ax - 0.008));
      const browBand = ss(ax, 0.003, 0.011) * (1 - ss(ax, 0.052, 0.064));
      // Heavy angular brow plates: crisp overhang lip at the slit, flat planar ramp up the forehead
      const plate = above < 0.002 ? ss(above, -0.0008, 0.002) : Math.max(0, 1 - (above - 0.002) / 0.024);
      t += 0.0072 * plate * browBand;
      // Deep vertical "11" scowl creases with the procerus bulge between them
      const glabY = ss(y, 1.731, 1.738) * (1 - ss(y, 1.762, 1.772));
      t -= 0.0021 * Math.exp(-(((ax - 0.0062) / 0.0017) ** 2)) * glabY;
      t += 0.0009 * Math.exp(-((ax / 0.0028) ** 2)) * glabY;
      // Diagonal anger folds radiating up and out from the brow pinch
      for (let k = 0; k < 3; k++) {
        const ox = 0.009 + k * 0.0055;
        const oy = 1.742 + k * 0.0035;
        const dist = (ax - ox) * 0.8192 - (y - oy) * 0.5736;
        const along = (ax - ox) * 0.5736 + (y - oy) * 0.8192;
        t -= 0.0012 * Math.exp(-((dist / 0.0014) ** 2)) * ss(along, -0.004, 0.0) * (1 - ss(along, 0.01, 0.02));
      }
      // Knife-edge nose ridge with planar flanks running down to the point
      if (y > 1.683 && y < 1.74) t += 0.0034 * Math.max(0, 1 - ax / 0.01) * ss(y, 1.683, 1.694);
    }
    if (ax < 0.009 && y > 1.77) t += 0.0012 * (1 - ax / 0.009); // sagittal crest
    // Tight taper onto the skin at the face window; slits keep a firm molded lip
    t *= THREE.MathUtils.lerp(0.3, 1, ss(sdFace, 0, 0.0032)) * THREE.MathUtils.lerp(0.55, 1, ss(sdEye, 0, 0.006));

    pos.setXYZ(i, x + n.x * t, y + n.y * t, z + n.z * t);
    cowlData[i * 2] = Math.min(sdFace, sdEye);
    cowlData[i * 2 + 1] = z > 0.055 ? 1 - ss(sdEye, 0, 0.007) : 0;
  }

  // Bridge the concave eye sockets & under-eye plates into clean molded surfaces (offsetting a
  // concave socket folds the shell, so relax that zone hard while the brow plates stay crisp)
  taubinSmoothWelded(geo, 8, (x, y, z) =>
    z < 0.04
      ? 0
      : Math.exp(-(((Math.abs(x) - 0.03) / 0.024) ** 2) - (((y - 1.71) / 0.016) ** 2)) * ss(Math.abs(x), 0.008, 0.016),
  );

  // Drop triangles entirely inside the face window / eye slits (keeps their shadows off the face too)
  const index = geo.index!;
  const kept: number[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f);
    const b = index.getX(f + 1);
    const c = index.getX(f + 2);
    if (Math.max(cowlData[a * 2], cowlData[b * 2], cowlData[c * 2]) > -0.0015) kept.push(a, b, c);
  }
  geo.setIndex(kept);
  geo.setAttribute('aCowl', new THREE.BufferAttribute(cowlData, 2));
  geo.computeVertexNormals();
  averageNormalsAcrossSeams(geo);

  // Flattened ear cups shade as one smooth molded surface
  for (let i = 0; i < count; i++) {
    const w = earWeights[i];
    if (w <= 0) continue;
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    n.lerp(lateral.set(Math.sign(pos.getX(i)) || 1, 0, 0), w).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  return geo;
}

const COWL_GLSL_COMMON = `
  varying vec2 vCowl;
  varying vec3 vCowlPos;
  float cowlHash(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }
  float cowlNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = mix(cowlHash(i), cowlHash(i + vec3(1.0, 0.0, 0.0)), f.x);
    float b = mix(cowlHash(i + vec3(0.0, 1.0, 0.0)), cowlHash(i + vec3(1.0, 1.0, 0.0)), f.x);
    float c = mix(cowlHash(i + vec3(0.0, 0.0, 1.0)), cowlHash(i + vec3(1.0, 0.0, 1.0)), f.x);
    float d = mix(cowlHash(i + vec3(0.0, 1.0, 1.0)), cowlHash(i + vec3(1.0, 1.0, 1.0)), f.x);
    return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
  }
  // Hairline scuffs streaking in a few dominant directions
  float cowlScratches(vec3 p) {
    float s = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      vec3 dir = normalize(vec3(0.7 - 0.5 * fk, -0.6 + 0.45 * fk, 0.3 + 0.2 * fk));
      vec3 q = p - dir * dot(p, dir);
      float nq = cowlNoise(q * (700.0 + 150.0 * fk) + fk * 11.0);
      float line = 1.0 - smoothstep(0.0, 0.035, abs(nq - 0.5));
      float gate = smoothstep(0.55, 0.75, cowlNoise(p * 45.0 + fk * 5.7));
      s = max(s, line * gate);
    }
    return s;
  }
`;

/**
 * Rain-soaked molded black leather cowl: glossy wet clearcoat, pebbled grain, scuffs, worn rims,
 * a stitched sagittal seam and raised rain droplets catching every highlight.
 */
function createGrittyCowlMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.0,
    specularIntensity: 0.7,
    clearcoat: 0.45,
    clearcoatRoughness: 0.32,
    side: THREE.DoubleSide, // inner lining shows at the rims so edges read thick, not paper-thin
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCowl;\nvarying vec2 vCowl;\nvarying vec3 vCowlPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCowl = aCowl;\nvCowlPos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COWL_GLSL_COMMON}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCowl.x < 0.0) discard;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 cp = vCowlPos;
         float cowlHF = 1.0 - smoothstep(0.0004, 0.0022, length(fwidth(cp)));
         float mott = cowlNoise(cp * 120.0);
         float grain = cowlNoise(cp * 900.0);
         float pebble = cowlNoise(cp * 380.0);
         float scr = cowlScratches(cp) * cowlHF;
         float edgeWear = (1.0 - smoothstep(0.0, 0.003, vCowl.x)) * (0.5 + 0.5 * grain);
         float seam = (1.0 - smoothstep(0.0006, 0.0016, abs(cp.x))) * step(1.765, cp.y);
         vec3 cowlCol = vec3(0.02, 0.021, 0.024) * (0.82 + 0.36 * mott) * (0.94 + 0.12 * grain);
         cowlCol = mix(cowlCol, vec3(0.09, 0.092, 0.1), scr * 0.4);
         cowlCol = mix(cowlCol, vec3(0.07, 0.07, 0.075), edgeWear * 0.45);
         cowlCol *= (1.0 - seam * 0.5) * (1.0 - 0.6 * vCowl.y);
         diffuseColor.rgb = cowlCol;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(0.55 + 0.12 * (mott - 0.5) + 0.08 * grain + 0.1 * scr - 0.1 * edgeWear, 0.35, 0.8);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         // Height-field bump (soft dents, leather grain & pebbling, scuffs, seam) via screen-space derivatives
         float cowlH = cowlNoise(cp * 55.0) * 0.00025
           + (grain - 0.5) * 0.00006 * cowlHF
           + (pebble - 0.5) * 0.00006 * cowlHF
           - scr * 0.0001
           - seam * 0.0004;
         vec3 cowlDpx = dFdx(-vViewPosition);
         vec3 cowlDpy = dFdy(-vViewPosition);
         vec3 cowlR1 = cross(cowlDpy, normal);
         vec3 cowlR2 = cross(normal, cowlDpx);
         float cowlDet = dot(cowlDpx, cowlR1);
         vec3 cowlGrad = sign(cowlDet) * (dFdx(cowlH) * cowlR1 + dFdy(cowlH) * cowlR2);
         normal = normalize(abs(cowlDet) * normal - cowlGrad);
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#include <clearcoat_normal_fragment_begin>
         clearcoatNormal = normal; // wet coat follows every fold, grain & droplet
        `,
      );
  };

  return mat;
}

/** Shadow-pass twin of the cowl material so the eye slits & face window never cast phantom shadows. */
function createCowlDepthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCowl;\nvarying float vCowlEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCowlEdge = aCowl.x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCowlEdge;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCowlEdge < 0.0) discard;');
  };
  return mat;
}

/**
 * Upgrades `Wolf3D_Head`'s skin material with cranial-space gritty weathered human detail:
 * - Cellular micro-pores & dermal bump relief across 100% of face/neck
 * - Deep glabellar "11" scowl furrow, horizontal forehead creases, nasolabial folds & crow's feet
 * - Dark recessed orbital eye-socket shadows + thick downward-angled scowling eyebrows
 * - Subtle healed cheekbone scar, coarse jaw stubble shadow & T-zone sweat/rain sheen
 */
function createGrittyApexFaceMaterial(baseMat: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x9c7562,
    map: baseMat.map,
    roughness: 0.5,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color(0xc97860),
    clearcoat: 0.3,
    clearcoatRoughness: 0.3,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCranialPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCranialPos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vCranialPos;
         float hashSkin(vec3 p) {
           p = fract(p * vec3(443.897, 441.423, 437.195));
           p += dot(p, p.yzx + 19.19);
           return fract((p.x + p.y) * p.z);
         }
         float noiseSkin(vec3 p) {
           vec3 i = floor(p);
           vec3 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           float n000 = hashSkin(i);
           float n100 = hashSkin(i + vec3(1.0, 0.0, 0.0));
           float n010 = hashSkin(i + vec3(0.0, 1.0, 0.0));
           float n110 = hashSkin(i + vec3(1.0, 1.0, 0.0));
           float nx0 = mix(n000, n100, f.x);
           float nx1 = mix(n010, n110, f.x);
           return mix(nx0, nx1, f.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 cp = vCranialPos;
         float frontMask = smoothstep(0.035, 0.085, cp.z);
         float ax = abs(cp.x);

         // 1. Prime-warrior rugged skin pores & warm sun/rain complexion (NO sagging aging bags or wrinkles!)
         float pores = noiseSkin(cp * 540.0);
         float complexion = noiseSkin(cp * 95.0);
         diffuseColor.rgb *= 0.92 + 0.12 * pores;
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.85, 0.80), complexion * 0.22);

         // 2. Black greasepaint around the eyes so only APEX's glare reads through the cowl slits
         vec2 eyeDelta = vec2((ax - 0.0305) * 0.85, (cp.y - 1.726) * 1.25);
         float greasepaint = clamp(exp(-dot(eyeDelta, eyeDelta) * 1100.0) * 1.6, 0.0, 1.0) * frontMask;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.012, 0.014), greasepaint * 0.96);

         // 3. Thick, low, fierce jet-black scowling eyebrows angled inward toward bridge
         float browCenterY = 1.737 + clamp(ax - 0.008, 0.0, 0.050) * 0.20;
         float inBrowX = smoothstep(0.006, 0.011, ax) * (1.0 - smoothstep(0.050, 0.059, ax));
         float browBand = exp(-pow((cp.y - browCenterY) * 205.0, 2.0)) * inBrowX * frontMask;
         float browHair = 0.72 + 0.28 * sin(cp.x * 1500.0 + cp.y * 520.0);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.04, 0.05) * browHair, browBand * 0.96);

         // 4. Intense vertical "11" glabellar warrior scowl furrow between eyebrows (like apex_hero.jpg)
         float scowl11 = exp(-pow((ax - 0.0065) * 350.0, 2.0)) * smoothstep(1.733, 1.740, cp.y) * (1.0 - smoothstep(1.756, 1.764, cp.y)) * frontMask;
         diffuseColor.rgb *= 1.0 - scowl11 * 0.44;

         // 5. Dense dark hair roots on scalp, low straight hairline (y = 1.770), vertical temple bars, sideburns & high-cheek beard!
         // Guarantees ZERO pink forehead/temple bald skin ever peeks between 3D spiky hair tufts!
         float frontHairlineY = 1.770 - 0.005 * exp(-cp.x * cp.x * 1800.0);
         float onTopScalp = smoothstep(frontHairlineY - 0.004, frontHairlineY + 0.003, cp.y) * step(-0.10, cp.z);
         float onBackScalp = step(cp.z, 0.015) * smoothstep(1.635, 1.650, cp.y) * (1.0 - step(1.68, cp.y) * step(cp.y, 1.745) * step(-0.032, cp.z));
         float onTempleSideburn = smoothstep(0.054, 0.060, ax) * smoothstep(0.012, 0.025, cp.z) * smoothstep(1.660, 1.670, cp.y) * (1.0 - smoothstep(1.774, 1.780, cp.y));
         float cheekBeardLine = 1.652 + smoothstep(0.025, 0.065, ax) * 0.038;
         float onBeardJaw = (1.0 - smoothstep(cheekBeardLine - 0.004, cheekBeardLine + 0.005, cp.y)) * smoothstep(1.545, 1.565, cp.y) * smoothstep(-0.015, 0.025, cp.z);
         float lipMask = (1.0 - smoothstep(0.022, 0.028, ax)) * smoothstep(1.641, 1.647, cp.y) * (1.0 - smoothstep(1.664, 1.67, cp.y)) * smoothstep(0.1, 0.11, cp.z);
         float hairRootMask = clamp(max(max(onTopScalp, onBackScalp), max(onTempleSideburn, onBeardJaw)), 0.0, 1.0) * (1.0 - lipMask);
         // Patchy, gritty stubble shadow (scalp roots sit under the cowl)
         float rootTex = 0.78 + 0.22 * hashSkin(floor(cp * 1100.0));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.038, 0.04) * rootTex, hairRootMask * (0.5 + 0.35 * hashSkin(floor(cp * 2600.0))));
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float tZone = exp(-pow(vCranialPos.x * 22.0, 2.0)) * smoothstep(1.69, 1.77, vCranialPos.y) * smoothstep(0.05, 0.11, vCranialPos.z);
         float rainBead = step(0.962, hashSkin(floor(vCranialPos * 390.0)));
         roughnessFactor = clamp(0.62 - 0.22 * tZone - 0.46 * rainBead, 0.16, 0.86);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         vec3 cpN = vCranialPos;
         float eN = 0.0009;
         float p0 = noiseSkin(cpN * 540.0);
         float px = noiseSkin((cpN + vec3(eN, 0.0, 0.0)) * 540.0);
         float py = noiseSkin((cpN + vec3(0.0, eN, 0.0)) * 540.0);
         float fMaskN = smoothstep(0.04, 0.09, cpN.z);
         float scowlGradX = (abs(cpN.x) - 0.0065) * exp(-pow((abs(cpN.x) - 0.0065) * 350.0, 2.0)) * sign(cpN.x) * 40.0
           * smoothstep(1.733, 1.740, cpN.y) * (1.0 - smoothstep(1.756, 1.764, cpN.y)) * fMaskN;
         normal = normalize(normal + vec3((p0 - px) * 0.50 + scowlGradX, (p0 - py) * 0.50, 0.0));
        `,
      );
  };

  return mat;
}

/**
 * Blazing superhuman electric cyan-blue eyes matching `apex_hero.jpg` (bright white-cyan core
 * radiating intense `#00e5ff` energy across the entire eye aperture).
 */
function createApexIrisGlowMaterial(origEyeMat: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x8f989e,
    map: origEyeMat.map,
    roughness: 0.04,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vEyeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvEyeUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vEyeUv;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float rEye = length(vEyeUv - vec2(0.5, 0.5));
         // Cold, piercing pale-cyan iris glint (real eye texture stays visible — no cartoon glow)
         float iris = (1.0 - smoothstep(0.13, 0.17, rEye)) * smoothstep(0.035, 0.06, rEye);
         totalEmissiveRadiance += vec3(0.05, 0.55, 0.85) * iris * 0.3;
        `,
      );
  };

  return mat;
}

/**
 * Sculpts Wolf3D_Head's actual 3D vertices (on a cloned geometry) for a rugged masculine
 * brow ridge, glabellar scowl overhang, chiseled cheekbones, and squared jaw.
 */
function sculptRuggedApexHeadGeometry(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ax = Math.abs(x);

    if (z > 0.04) {
      // Heavy overhanging masculine brow ridge + downward scowl pinch at center
      if (y > 1.734 && y < 1.762 && ax < 0.056) {
        const browW = Math.sin(((y - 1.734) / 0.028) * Math.PI) * (1 - ax / 0.056);
        z += 0.0058 * browW;
        if (ax < 0.024) {
          y -= 0.0032 * (1 - ax / 0.024) * browW;
        }
      }
      // Stronger nasal bridge
      if (y > 1.695 && y < 1.736 && ax < 0.016) {
        z += 0.0022 * (1 - ax / 0.016);
      }
      // Chiseled zygomatic cheekbone flare
      if (y > 1.686 && y < 1.722 && ax > 0.046 && ax < 0.082) {
        x *= 1.045;
        z += 0.002;
      }
    }
    // Downturned scowl at the mouth corners
    if (z > 0.08 && ax > 0.012 && ax < 0.034 && y > 1.642 && y < 1.672) {
      y -= 0.0024 * THREE.MathUtils.smoothstep(ax, 0.012, 0.027);
    }
    // Squared masculine jawline
    if (y > 1.565 && y < 1.64 && ax > 0.036) {
      x *= 1.055;
    }

    // Press the ears flat so the cowl stays sleek (no bat ears / horns)
    const earW = cowlEarZoneWeight(Math.abs(x), y, z);
    if (earW > 0 && Math.abs(x) > 0.0735) {
      x = Math.sign(x) * (0.0735 + (Math.abs(x) - 0.0735) * (1 - 0.88 * earW));
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts dense, striated superhero musculature & anatomical muscle separation directly onto
 * APEX's 35,000-triangle SkinnedMesh (`Wolf3D_Outfit_Top`, `Wolf3D_Outfit_Bottom`, `Wolf3D_Body`),
 * storing per-vertex `aMuscleCrest` (`-1` = carved anatomical groove, `+1` = taut muscle crown)
 * for PBR cavity AO & compression-suit sheen!
 */
function sculptMuscularApexPhysique(
  srcGeo: THREE.BufferGeometry,
  part: 'top' | 'bottom' | 'body',
): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const norm = geo.attributes.normal;
  const crests = new Float32Array(pos.count);

  const bell = (v: number, lo: number, hi: number): number => {
    if (v <= lo || v >= hi) return 0;
    return Math.sin(((v - lo) / (hi - lo)) * Math.PI);
  };

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const ax = Math.abs(x);
    const sx = x >= 0 ? 1 : -1;

    let normalPush = 0;
    let crest = 0;

    if (part === 'top' || part === 'body') {
      // 1. Thick Masculine Neck & Sloping Upper Trapezius (y = 1.44..1.60)
      if (y > 1.44 && y < 1.57 && ax > 0.048 && ax < 0.178) {
        const trap = bell(y, 1.44, 1.57) * bell(ax, 0.048, 0.178);
        normalPush += 0.018 * trap;
        y += 0.012 * trap;
        crest += 0.65 * trap;
      }
      if (y > 1.50 && y < 1.61 && ax < 0.085) {
        normalPush += 0.008 * bell(y, 1.50, 1.61);
      }

      // 2. Broad V-Taper Latissimus Dorsi ("Wings"), Cinched Waist & Sculpted Back Erectors (y = 1.00..1.46)
      if (y > 1.00 && y < 1.12 && ax > 0.08) {
        // Athletic 31" cinched waist so V-taper lats & obliques pop!
        const cinch = bell(y, 1.00, 1.12);
        x -= sx * 0.008 * cinch;
      }
      if (y > 1.13 && y < 1.46 && ax < 0.22) {
        const latV = bell(y, 1.13, 1.46);
        if (ax > 0.092) {
          const latWing = latV * bell(ax, 0.092, 0.22);
          x += sx * 0.032 * latWing;
          normalPush += 0.017 * latWing;
          crest += 0.7 * latWing;
        }
        if (z < -0.04) {
          if (ax < 0.016) {
            const spineGroove = latV * (1 - ax / 0.016);
            normalPush -= 0.006 * spineGroove;
            crest -= 0.85 * spineGroove;
          } else if (ax < 0.145) {
            const backSlab = latV * bell(ax, 0.016, 0.145);
            normalPush += 0.018 * backSlab;
            crest += 0.6 * backSlab;
          }
        }
      }

      // 3. Heavy Split Shelf Pectorals + Sternal Cleavage + Lower-Pec Undercut (y = 1.285..1.465, z > 0.03)
      if (y > 1.275 && y < 1.468 && z > 0.03 && ax < 0.165) {
        const pecY = bell(y, 1.285, 1.465);
        if (ax < 0.014) {
          const sternal = pecY * (1 - ax / 0.014);
          z -= 0.006 * sternal;
          crest -= 0.98 * sternal;
        } else {
          const pecX = bell(ax, 0.013, 0.158);
          const shelfBoost = y < 1.355 ? 1.26 : 1.0;
          const pecBelly = pecX * pecY * shelfBoost;
          z += 0.028 * pecBelly;
          normalPush += 0.010 * pecBelly;
          crest += 0.98 * pecBelly;
        }
        const underCut = Math.exp(-Math.pow((y - 1.288) * 145, 2)) * bell(ax, 0.012, 0.150);
        z -= 0.006 * underCut;
        crest -= 0.98 * underCut;
      }

      // 4. Chiseled 6-Pack Rectus Abdominis + Serratus Anterior + Obliques (y = 1.02..1.285, z > 0.035)
      if (y > 1.02 && y <= 1.285 && z > 0.035 && ax < 0.165) {
        const abZoneY = bell(y, 1.01, 1.29);
        if (ax < 0.010) {
          // Central linea alba vertical groove
          const linea = abZoneY * (1 - ax / 0.010);
          z -= 0.0045 * linea;
          crest -= 0.9 * linea;
        } else if (ax < 0.072) {
          // 3 stacked pairs of rectus abdominis muscle blocks separated by horizontal tendinous grooves!
          const abRowWave = Math.sin(((y - 1.035) / 0.078) * Math.PI);
          const abHoriz = bell(ax, 0.010, 0.072);
          if (abRowWave > 0.15) {
            const block = Math.pow(abRowWave, 0.75) * abHoriz * abZoneY;
            z += 0.0145 * block;
            normalPush += 0.005 * block;
            crest += 0.88 * block;
          } else {
            const groove = (1 - Math.max(0, abRowWave) / 0.15) * abHoriz * abZoneY;
            z -= 0.0035 * groove;
            crest -= 0.85 * groove;
          }
        } else {
          // Semilunaris groove at ax ≈ 0.075 + Diagonal Serratus Anterior & External Oblique ribs!
          const semiGroove = Math.exp(-Math.pow((ax - 0.075) * 130, 2)) * abZoneY;
          z -= 0.004 * semiGroove;
          crest -= 0.8 * semiGroove;

          const serratusWave = Math.sin(y * 78.0 + ax * 46.0);
          const flankMask = bell(ax, 0.080, 0.160) * abZoneY;
          normalPush += (0.007 + 0.0045 * serratusWave) * flankMask;
          crest += 0.65 * serratusWave * flankMask;
        }
      }

      // 5. 3D Capped Deltoids, Peaked Biceps, Horseshoe Triceps & Thick Forearms (along A-pose arms!)
      if (ax > 0.152) {
        const armS = Math.hypot(ax - 0.152, Math.max(0, 1.468 - y));
        if (armS < 0.145) {
          const delt = bell(armS, 0.0, 0.148);
          normalPush += 0.027 * delt;
          y += 0.007 * delt * Math.max(0, ny);
          crest += 0.9 * delt;
        } else if (armS >= 0.135 && armS < 0.162) {
          const tieGroove = bell(armS, 0.135, 0.162);
          normalPush -= 0.004 * tieGroove;
          crest -= 0.9 * tieGroove;
        } else if (armS >= 0.158 && armS < 0.32) {
          const upperArm = bell(armS, 0.155, 0.32);
          const isBicep = z > 0.005 ? 1.18 : 0.98;
          normalPush += 0.024 * upperArm * isBicep;
          crest += 0.88 * upperArm;
          const brachGroove = Math.exp(-Math.pow(z * 65, 2)) * upperArm;
          normalPush -= 0.0045 * brachGroove;
          crest -= 0.8 * brachGroove;
        } else if (armS >= 0.33 && armS < 0.52) {
          const fore = bell(armS, 0.32, 0.53);
          normalPush += 0.017 * fore;
          crest += 0.6 * fore;
        }
      }
    }

    if (part === 'bottom' || (part === 'body' && y < 1.05)) {
      // 6. Powerhouse Quadriceps Sweep, Vastus Medialis Teardrop, Glutes & Hamstrings (y = 0.55..1.03)
      if (y > 0.55 && y < 1.03) {
        const thighY = bell(y, 0.55, 1.02);
        // Outer Vastus Lateralis quad sweep
        if (ax > 0.105) {
          const sweep = thighY * bell(ax, 0.105, 0.21);
          x += sx * 0.019 * sweep;
          normalPush += 0.015 * sweep;
          crest += 0.75 * sweep;
        }
        // Anterior Rectus Femoris & Inner Vastus Medialis Teardrop above knee
        if (z > 0.02) {
          const quadFront = thighY;
          normalPush += 0.016 * quadFront;
          crest += 0.7 * quadFront;
          if (y > 0.56 && y < 0.72 && ax < 0.095) {
            const teardrop = bell(y, 0.56, 0.72) * (1 - ax / 0.095);
            normalPush += 0.012 * teardrop;
            crest += 0.65 * teardrop;
          }
        }
        // Glutes & Hamstrings posterior drive
        if (z < -0.02) {
          normalPush += 0.017 * bell(y, 0.58, 1.03);
          crest += 0.5 * thighY;
        }
        // Lateral IT-band muscle separation groove!
        if (ax > 0.135 && Math.abs(z) < 0.022) {
          const itGroove = thighY * (1 - Math.abs(z) / 0.022);
          normalPush -= 0.0045 * itGroove;
          crest -= 0.85 * itGroove;
        }
      }

      // 7. High-Inserted Diamond Gastrocnemius Calves (y = 0.23..0.51)
      if (y > 0.23 && y < 0.51 && z < 0.025) {
        const calf = bell(y, 0.25, 0.50);
        normalPush += 0.016 * calf;
        crest += 0.65 * calf;
      }
    }

    pos.setXYZ(i, x + nx * normalPush, y + ny * normalPush, z + nz * normalPush);
    crests[i] = THREE.MathUtils.clamp(crest, -1, 1);
  }

  geo.setAttribute('aMuscleCrest', new THREE.BufferAttribute(crests, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Enhances APEX's dark matte-obsidian compression armor with per-muscle cavity AO in anatomical grooves
 * and taut titanium-kevlar highlight definition across muscle bellies + micro fiber striations.
 */
function attachMuscleDefinitionShader(mat: THREE.MeshPhysicalMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aMuscleCrest;\nvarying float vMuscleCrest;\nvarying vec3 vSuitBindPos;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMuscleCrest = aMuscleCrest;\nvSuitBindPos = position;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying float vMuscleCrest;
         varying vec3 vSuitBindPos;
         // Per-pixel continuous anatomical muscle groove & striation heightfield for razor-sharp normal lighting!
         float evalMuscleRelief(vec3 p) {
           float ax = abs(p.x);
           float front = smoothstep(0.02, 0.07, p.z);
           // Sternal cleavage + lower pectoral shelf undercut
           float sternal = -exp(-pow(ax * 105.0, 2.0)) * smoothstep(1.28, 1.31, p.y) * (1.0 - smoothstep(1.44, 1.47, p.y)) * front;
           float pecUnder = -exp(-pow((p.y - 1.288) * 135.0, 2.0)) * smoothstep(0.012, 0.03, ax) * (1.0 - smoothstep(0.13, 0.155, ax)) * front;
           // 6-Pack linea alba + 3 horizontal tendinous intersections + semilunaris border
           float inAbsY = smoothstep(1.03, 1.06, p.y) * (1.0 - smoothstep(1.26, 1.29, p.y)) * front;
           float lineaAlba = -exp(-pow(ax * 135.0, 2.0)) * inAbsY;
           float abTendons = -pow(max(0.0, cos((p.y - 1.035) * 40.2)), 8.0) * smoothstep(0.01, 0.02, ax) * (1.0 - smoothstep(0.062, 0.076, ax)) * inAbsY;
           float semilunaris = -exp(-pow((ax - 0.074) * 115.0, 2.0)) * inAbsY;
           // Diagonal serratus anterior & external oblique ribs
           float serratus = 0.35 * sin(p.y * 84.0 + ax * 48.0) * smoothstep(0.08, 0.095, ax) * (1.0 - smoothstep(0.145, 0.165, ax)) * inAbsY;
           // Subtle pectoral & deltoid muscle-fiber striations
           float fibers = 0.12 * sin(p.y * 280.0 + ax * 160.0);
           return vMuscleCrest + (sternal + pecUnder + lineaAlba + abTendons * 0.85 + semilunaris * 0.8 + serratus) * 0.85 + fibers;
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float mRelief = evalMuscleRelief(vSuitBindPos);
         float groove = clamp(-mRelief, 0.0, 1.0);
         float crown = clamp(mRelief, 0.0, 1.0);
         // Deep cavity AO in sternal split, lower-pec crease, 6-pack abs, serratus & bicep/quad grooves!
         diffuseColor.rgb *= mix(1.0, 0.28, groove);
         // Taut stretched gunmetal-kevlar highlight across muscle bellies so muscles pop even in dark obsidian!
         diffuseColor.rgb += vec3(0.052, 0.060, 0.076) * pow(crown, 1.15);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float mR = evalMuscleRelief(vSuitBindPos);
         roughnessFactor = clamp(roughnessFactor + (-mR) * 0.24 - max(0.0, mR) * 0.22, 0.30, 0.92);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         float mH = evalMuscleRelief(vSuitBindPos);
         vec2 dM = vec2(dFdx(mH), dFdy(mH));
         normal = normalize(normal + vec3(-dM.x * 1.65, -dM.y * 1.65, 0.0));
        `,
      );
  };
}

export function buildApexHero(readyPlayerGltf: GLTF): ApexHeroRig {
  const root = new THREE.Group();

  const contactShadow = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const modelPivot = new THREE.Group();
  root.add(modelPivot);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  // True-to-life 6'2" (1.88 m) powerhouse build: exact 1.88m Y height with broad muscular V-taper frame!
  const heightScale = APEX_HEIGHT_METERS / RPM_UNSCALED_HAIR_TOP;
  cloned.scale.set(heightScale * 1.06, heightScale, heightScale * 1.05);
  modelPivot.add(cloned);

  const bones = calibrateHumanSkeleton(cloned);

  const texLoader = new THREE.TextureLoader();
  const carbonNorm = texLoader.load('/assets/textures/Carbon_Normal.png');
  carbonNorm.wrapS = THREE.RepeatWrapping;
  carbonNorm.wrapT = THREE.RepeatWrapping;
  carbonNorm.repeat.set(16, 16);
  carbonNorm.anisotropy = 16;

  const grittyArmor = createGrittyBattleArmorMaps();

  // Gritty battle-scarred matte charcoal kevlar & gunmetal armor (zero plastic gloss, NO chest bolt!)
  const suitMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: grittyArmor.albedo,
    roughnessMap: grittyArmor.roughness,
    normalMap: carbonNorm,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughness: 0.68,
    metalness: 0.36,
    clearcoat: 0.05,
    clearcoatRoughness: 0.65,
  });

  const darkTitaniumMat = new THREE.MeshStandardMaterial({
    color: 0x262b36,
    roughnessMap: grittyArmor.roughness,
    normalMap: carbonNorm,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.48,
    metalness: 0.84,
  });

  const bootArmorMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughnessMap: grittyArmor.roughness,
    normalMap: carbonNorm,
    roughness: 0.62,
    metalness: 0.58,
  });

  const neonBlueGlowMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    emissive: new THREE.Color(0x2f6bff),
    emissiveIntensity: 3.4,
    roughness: 0.16,
  });

  let hipsBone: THREE.Object3D | undefined;
  let spine1Bone: THREE.Object3D | undefined;
  let spine2Bone: THREE.Object3D | undefined;
  let headBoneObj: THREE.Object3D | undefined;
  let leftArmBone: THREE.Object3D | undefined;
  let rightArmBone: THREE.Object3D | undefined;
  let leftForeArm: THREE.Object3D | undefined;
  let rightForeArm: THREE.Object3D | undefined;
  let leftHandBone: THREE.Object3D | undefined;
  let rightHandBone: THREE.Object3D | undefined;
  // Per-finger open (bind) and clenched quaternions so each hand can blend fist <-> open palm
  const fingerPoses: Record<'left' | 'right', Array<{ bone: THREE.Object3D; open: THREE.Quaternion; fist: THREE.Quaternion }>> = {
    left: [],
    right: [],
  };

  let sharedEyeGlowMat: THREE.MeshPhysicalMaterial | null = null;
  let sculptedHeadGeo = null as THREE.BufferGeometry | null;
  let headSkinMesh = null as THREE.SkinnedMesh | null;

  cloned.traverse((obj) => {
    if (obj.name === 'Hips') hipsBone = obj;
    if (obj.name === 'Spine1') spine1Bone = obj;
    if (obj.name === 'Spine2') spine2Bone = obj;
    if (obj.name === 'Head') headBoneObj = obj;
    if (obj.name === 'LeftArm') leftArmBone = obj;
    if (obj.name === 'RightArm') rightArmBone = obj;
    if (obj.name === 'LeftForeArm') leftForeArm = obj;
    if (obj.name === 'RightForeArm') rightForeArm = obj;
    if (obj.name === 'LeftHand') leftHandBone = obj;
    if (obj.name === 'RightHand') rightHandBone = obj;

    // Clench APEX's fingers into tight heroic combat/flight fists!
    const fingerMatch = /^(Left|Right)Hand(Index|Middle|Ring|Pinky)[123]$/.exec(obj.name);
    const thumbMatch = /^(Left|Right)HandThumb[23]$/.exec(obj.name);
    if (fingerMatch || thumbMatch) {
      const open = obj.quaternion.clone();
      obj.rotateX(fingerMatch ? 1.28 : 0.55);
      const side = (fingerMatch ?? thumbMatch)![1] === 'Left' ? 'left' : 'right';
      fingerPoses[side].push({ bone: obj, open, fist: obj.quaternion.clone() });
    }

    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const origMat = obj.material instanceof THREE.MeshStandardMaterial ? obj.material : null;

      if (obj.name === 'Wolf3D_Headwear') {
        obj.visible = false;
      } else if (obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
        if (!sharedEyeGlowMat && origMat) {
          sharedEyeGlowMat = createApexIrisGlowMaterial(origMat);
        }
        obj.material = sharedEyeGlowMat ?? neonBlueGlowMat;
      } else if (obj.name === 'Wolf3D_Beard') {
        // Hide tiny 143-vert default goatee so our full sculpted warrior beard & chevron mustache fit cleanly!
        obj.visible = false;
      } else if (obj.name === 'Wolf3D_Outfit_Top' || obj.name === 'Wolf3D_Outfit_Bottom') {
        const isTop = obj.name === 'Wolf3D_Outfit_Top';
        obj.geometry = sculptMuscularApexPhysique(obj.geometry, isTop ? 'top' : 'bottom');
        const pieceSuit = suitMaterial.clone();
        if (origMat && origMat.normalMap) {
          pieceSuit.normalMap = origMat.normalMap;
          pieceSuit.normalScale = new THREE.Vector2(1.75, 1.75);
        }
        attachMuscleDefinitionShader(pieceSuit);
        obj.material = pieceSuit;
      } else if (obj.name === 'Wolf3D_Outfit_Footwear') {
        if (origMat && origMat.normalMap) {
          const pieceBoot = bootArmorMat.clone();
          pieceBoot.normalMap = origMat.normalMap;
          pieceBoot.normalScale = new THREE.Vector2(1.5, 1.5);
          obj.material = pieceBoot;
        } else {
          obj.material = bootArmorMat;
        }
      } else if (obj.name === 'Wolf3D_Head') {
        sculptedHeadGeo = sculptRuggedApexHeadGeometry(obj.geometry);
        obj.geometry = sculptedHeadGeo;
        if (obj instanceof THREE.SkinnedMesh) headSkinMesh = obj;
        if (origMat) {
          obj.material = createGrittyApexFaceMaterial(origMat);
        }
      } else if (obj.name === 'Wolf3D_Body') {
        obj.geometry = sculptMuscularApexPhysique(obj.geometry, 'body');
        if (origMat) {
          const skinClone = origMat.clone();
          skinClone.color.setHex(0xc4a898);
          skinClone.roughness = 0.68;
          if (origMat.normalMap) skinClone.normalScale = new THREE.Vector2(1.35, 1.35);
          obj.material = skinClone;
        }
      }
    }
  });

  // Gritty ear-less Batman-style tactical cowl: a conformal shell of APEX's own sculpted head,
  // skinned to the same skeleton so it rides every head & neck motion (replaces hair & beard).
  if (headSkinMesh && sculptedHeadGeo) {
    const cowl = headSkinMesh.clone();
    cowl.name = 'Apex_Cowl';
    cowl.geometry = buildApexCowlGeometry(sculptedHeadGeo);
    cowl.material = createGrittyCowlMaterial();
    cowl.customDepthMaterial = createCowlDepthMaterial();
    cowl.castShadow = true;
    cowl.receiveShadow = true;
    headSkinMesh.parent?.add(cowl);
  }
  void headBoneObj;

  // Brushed Gunmetal Shoulder Cloak Clasps (lets the sculpted 35k-triangle pectoral & 6-pack muscles show cleanly without boxy plates!)
  if (spine2Bone) {
    for (const side of [-1, 1]) {
      const clasp = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.024, 0.045),
        darkTitaniumMat,
      );
      clasp.position.set(side * 0.155, 0.148, -0.065);
      spine2Bone.add(clasp);
    }
  }
  void spine1Bone;

  // Sleek Scarred Gunmetal Tactical Belt fitted around athletic muscular waist
  if (hipsBone) {
    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.182, 0.186, 0.056, 24),
      darkTitaniumMat,
    );
    belt.scale.set(1.08, 1, 0.82);
    belt.position.set(0, 0.04, 0.012);
    hipsBone.add(belt);
  }
  void leftArmBone;
  void rightArmBone;

  // Gunmetal-and-Cobalt Bracers + Crackling Electric NEON-BLUE Plasma Arcs!
  const fistArcs: THREE.Line[] = [];
  for (const fa of [leftForeArm, rightForeArm]) {
    if (!fa) continue;
    const bracer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.062, 0.165, 20),
      darkTitaniumMat,
    );
    bracer.position.set(0, 0.145, 0);
    bracer.castShadow = true;
    fa.add(bracer);

    // Glowing neon-blue conduit strip on gauntlet
    const conduit = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.145, 0.112),
      neonBlueGlowMat,
    );
    conduit.position.set(0, 0.145, 0);
    fa.add(conduit);

    const pts = Array.from({ length: 13 }, () => new THREE.Vector3(0, 0.24, 0));
    const arc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({
        color: 0x9bb8ff,
        transparent: true,
        opacity: 0.92,
      }),
    );
    fa.add(arc);
    fistArcs.push(arc);
  }

  // Heavy Battle-Frayed Matte-Charcoal Cloak — top collar anchored at shoulder height (NEVER above head!)
  const shoulderY = RPM_UNSCALED_SHOULDER_Y * cloned.scale.y; // ≈ 1.47 m on a 1.88 m frame
  const capeLen = shoulderY * 0.9; // Collar -> just above boot heel
  const capeGeo = new THREE.PlaneGeometry(0.86, capeLen, 16, 22);
  capeGeo.translate(0, -capeLen * 0.5, 0); // Now y runs from 0.0 (shoulder collar) down to -capeLen (hem)!
  const posAttr = capeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i); // 0.0 at collar -> -capeLen at bottom hem
    const x = posAttr.getX(i);
    const t = Math.max(0, -y / capeLen);
    // Narrow shoulder yoke (~0.42m wide) flaring naturally down to battle-tattered hem
    posAttr.setX(i, x * (0.46 + t * 0.66));
    // Curve collar slightly over shoulder blades and fray bottom combat hem
    posAttr.setZ(i, -Math.sin(t * Math.PI) * 0.035);
    if (t > 0.85) {
      const fray =
        Math.sin(x * 29) * 0.065 +
        Math.cos(x * 53) * 0.045 +
        Math.sin(x * 89) * 0.025;
      posAttr.setY(i, y + fray * ((t - 0.85) / 0.15));
    }
  }
  capeGeo.computeVertexNormals();
  const capeBasePositions = new Float32Array(posAttr.array as Float32Array);

  const capeMesh = new THREE.Mesh(
    capeGeo,
    new THREE.MeshStandardMaterial({
      color: 0x0c0d12,
      roughnessMap: grittyArmor.roughness,
      normalMap: carbonNorm,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.92, // Heavy matte woven combat cloth — zero plastic sheen!
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  // Collar sits cleanly behind the thicker muscular upper back / traps (zero back-clipping!)
  capeMesh.position.set(0, shoulderY + 0.024, -0.132);
  capeMesh.castShadow = true;
  modelPivot.add(capeMesh);

  // Electric PointLight Aura (deep cobalt, flickers menacingly in the engine)
  const auraLight = new THREE.PointLight(0x2f6bff, 2.4, 16, 1.6);
  auraLight.position.set(0, 1.3, 0.36);
  root.add(auraLight);

  const leftWristRest = leftHandBone ? leftHandBone.quaternion.clone() : new THREE.Quaternion();
  const rightWristRest = rightHandBone ? rightHandBone.quaternion.clone() : new THREE.Quaternion();
  const _wristRot = new THREE.Quaternion();
  const _wristAxisX = new THREE.Vector3(1, 0, 0);

  const setHandOpen = (side: 'left' | 'right', openAmount: number): void => {
    const k = THREE.MathUtils.clamp(openAmount, 0, 1);
    for (const f of fingerPoses[side]) {
      f.bone.quaternion.copy(f.fist).slerp(f.open, k);
    }
  };

  const setWristExtension = (side: 'left' | 'right', extensionRad: number): void => {
    const bone = side === 'left' ? leftHandBone : rightHandBone;
    if (!bone) return;
    const rest = side === 'left' ? leftWristRest : rightWristRest;
    bone.quaternion.copy(rest);
    if (Math.abs(extensionRad) > 0.0005) {
      _wristRot.setFromAxisAngle(_wristAxisX, extensionRad);
      bone.quaternion.multiply(_wristRot);
    }
  };

  return {
    root,
    modelPivot,
    bones,
    capeMesh,
    capeBasePositions,
    capeLength: capeLen,
    auraLight,
    fistArcs,
    suitMaterial,
    contactShadow,
    leftHand: leftHandBone,
    rightHand: rightHandBone,
    heightMeters: APEX_HEIGHT_METERS,
    setHandOpen,
    setWristExtension,
  };
}

// Shared PBR materials for real 35k-triangle ReadyPlayerMe Zombies!
let zombieMaterialsReady = false;
const zombieSkinMats: Record<ZombieArchetype, THREE.MeshStandardMaterial> = {
  sprinter: new THREE.MeshStandardMaterial({
    color: 0xb5aba8,
    roughness: 0.54,
    metalness: 0.08,
    emissive: new THREE.Color(0x990f1c),
    emissiveIntensity: 0.85,
  }),
  leaper: new THREE.MeshStandardMaterial({
    color: 0x8ea89b,
    roughness: 0.48,
    metalness: 0.12,
    emissive: new THREE.Color(0x00e5c0),
    emissiveIntensity: 1.05,
  }),
  brute: new THREE.MeshStandardMaterial({
    color: 0x737d71,
    roughness: 0.46,
    metalness: 0.16,
    emissive: new THREE.Color(0xff5500),
    emissiveIntensity: 1.9,
  }),
};

const hawaiianShirtMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.68,
  metalness: 0.05,
});

const leaperTopMat = new THREE.MeshStandardMaterial({
  color: 0x1b3a36,
  roughness: 0.65,
});

const bruteRiotVestMat = new THREE.MeshPhysicalMaterial({
  color: 0x1a1c22,
  roughness: 0.42,
  metalness: 0.45,
  clearcoat: 0.25,
});

const cargoPantsMat = new THREE.MeshStandardMaterial({
  color: 0x2b3028,
  roughness: 0.78,
});

const combatBootMat = new THREE.MeshStandardMaterial({
  color: 0x16171a,
  roughness: 0.55,
  metalness: 0.25,
});

const feralOrangeEyeMat = new THREE.MeshStandardMaterial({
  color: 0x3b0d0c,
  emissive: new THREE.Color(0xd9381e),
  emissiveIntensity: 1.45,
  roughness: 0.08,
});
const feralCyanEyeMat = new THREE.MeshStandardMaterial({
  color: 0x0b2926,
  emissive: new THREE.Color(0x00cfa8),
  emissiveIntensity: 1.5,
  roughness: 0.08,
});
const bloodiedTeethMat = new THREE.MeshStandardMaterial({
  color: 0x7a1216,
  roughness: 0.3,
});

function initRealZombieMaterials(): void {
  if (zombieMaterialsReady) return;
  zombieMaterialsReady = true;

  synthesizePBRFromImage('/assets/characters/zombie_skin_albedo.jpg', 'crimson-necrotic').then(
    (maps) => {
      (['sprinter', 'leaper', 'brute'] as ZombieArchetype[]).forEach((arch) => {
        const m = zombieSkinMats[arch];
        m.map = maps.albedoMap;
        m.normalMap = maps.normalMap;
        m.normalScale.set(1.6, 1.6);
        m.emissiveMap = maps.emissiveMap;
        m.roughnessMap = maps.roughnessMap;
        m.needsUpdate = true;
      });
    },
  );

  synthesizePBRFromImage(
    '/assets/characters/zombie_sprinter.jpg',
    'crimson-necrotic',
    { x: 0.22, y: 0.77, w: 0.18, h: 0.21 },
  ).then((maps) => {
    hawaiianShirtMat.map = maps.albedoMap;
    hawaiianShirtMat.normalMap = maps.normalMap;
    hawaiianShirtMat.needsUpdate = true;
  });
}

const hpBgGeo = new THREE.PlaneGeometry(0.92, 0.09);
const hpFillGeo = new THREE.PlaneGeometry(0.88, 0.06);
const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090910, side: THREE.DoubleSide });

/**
 * Builds an upright, anatomically realistic 35,000-triangle Vicious Zombie (`readyplayer.me.glb`)
 * driven by our calibrated bone-space quaternion solver (zero limb distortion!).
 */
export function buildRealZombie(
  readyPlayerGltf: GLTF,
  archetype: ZombieArchetype,
): RealZombieRig {
  initRealZombieMaterials();

  const isBrute = archetype === 'brute';
  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  if (isBrute) ao.scale.setScalar(1.25);
  root.add(ao);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  if (isBrute) {
    // Realistic 6'9" (2.06 m) heavy mutated juggernaut instead of cartoon 8.5-ft giant
    cloned.scale.set(1.16, 1.11, 1.15);
  } else if (archetype === 'leaper') {
    cloned.scale.set(0.99, 1.0, 0.98);
  } else {
    cloned.scale.setScalar(0.97);
  }
  bodyPivot.add(cloned);

  const bones = calibrateHumanSkeleton(cloned);

  const skinMat = zombieSkinMats[archetype];
  const topMat = isBrute
    ? bruteRiotVestMat
    : archetype === 'leaper'
      ? leaperTopMat
      : hawaiianShirtMat;
  const eyeMat = archetype === 'leaper' ? feralCyanEyeMat : feralOrangeEyeMat;

  const shadowMeshes: THREE.Mesh[] = [];
  const toRemove: THREE.Object3D[] = [];

  cloned.traverse((obj) => {
    // Curl zombie fingers into splayed, crooked, ravenous hooked claws!
    if (/^(Left|Right)Hand(Index|Middle|Ring|Pinky)1$/.test(obj.name)) {
      obj.rotateX(-0.14);
      if (obj.name.includes('Index')) obj.rotateZ(obj.name.startsWith('Left') ? 0.14 : -0.14);
      if (obj.name.includes('Pinky')) obj.rotateZ(obj.name.startsWith('Left') ? -0.16 : 0.16);
    } else if (/^(Left|Right)Hand(Index|Middle|Ring|Pinky)[23]$/.test(obj.name)) {
      obj.rotateX(1.18);
    } else if (/^(Left|Right)HandThumb[23]$/.test(obj.name)) {
      obj.rotateX(0.62);
    }

    if (obj instanceof THREE.Mesh) {
      obj.receiveShadow = true;
      const orig = obj.material instanceof THREE.MeshStandardMaterial ? obj.material : null;

      if (obj.name === 'Wolf3D_Headwear' || obj.name === 'Wolf3D_Beard') {
        toRemove.push(obj);
      } else if (obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
        obj.material = eyeMat;
      } else if (obj.name === 'Wolf3D_Teeth') {
        obj.material = bloodiedTeethMat;
      } else if (obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') {
        obj.material = skinMat;
      } else if (obj.name === 'Wolf3D_Outfit_Top') {
        if (orig && orig.normalMap && !topMat.normalMap) {
          topMat.normalMap = orig.normalMap;
          topMat.normalScale = new THREE.Vector2(1.5, 1.5);
        }
        obj.material = topMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Bottom') {
        if (orig && orig.normalMap && !cargoPantsMat.normalMap) {
          cargoPantsMat.normalMap = orig.normalMap;
          cargoPantsMat.normalScale = new THREE.Vector2(1.5, 1.5);
        }
        obj.material = cargoPantsMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Footwear') {
        if (orig && orig.normalMap && !combatBootMat.normalMap) {
          combatBootMat.normalMap = orig.normalMap;
        }
        obj.material = combatBootMat;
      }
    }
  });
  for (const rem of toRemove) rem.parent?.remove(rem);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, isBrute ? 2.22 : 1.98, 0);
  root.add(hpBarGroup);
  hpBarGroup.add(new THREE.Mesh(hpBgGeo, hpBgMat));

  const hpBarFill = new THREE.Mesh(hpFillGeo, hpFillMats[archetype]);
  hpBarFill.position.z = 0.006;
  hpBarGroup.add(hpBarFill);
  hpBarGroup.visible = false;

  return {
    root,
    bodyPivot,
    bones,
    hpBarGroup,
    hpBarFill,
    shadowMeshes,
  };
}

const hpFillMats: Record<ZombieArchetype, THREE.MeshBasicMaterial> = {
  sprinter: new THREE.MeshBasicMaterial({ color: 0xff1a3c, side: THREE.DoubleSide }),
  leaper: new THREE.MeshBasicMaterial({ color: 0x00ffe1, side: THREE.DoubleSide }),
  brute: new THREE.MeshBasicMaterial({ color: 0xff6600, side: THREE.DoubleSide }),
};

const beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
const beaconMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
const civShirtTints = [0xe2e8f0, 0x94a3b8, 0xd6d3d1, 0x78909c, 0xcbd5e1, 0xbcaaa4, 0x9ca3af];
const civPantTints = [0x334155, 0x475569, 0x3b4252, 0x3f3f46, 0x52525b];
const civSkinTones = [0xe8c8b4, 0xd4a98c, 0xb88668, 0x8d5b3e, 0xf0d5c4, 0xa47152];
const civShirtColors = [0xd6d3d1, 0x64748b, 0x94a3b8, 0x475569, 0x78716c, 0xa8a29e, 0xe2e8f0];
const civTopMats = civShirtColors.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78 }),
);
const driverHeadGeo = new THREE.SphereGeometry(0.115, 12, 10);
const driverTorsoGeo = new THREE.CapsuleGeometry(0.155, 0.34, 6, 10);
const driverSkinMat = new THREE.MeshStandardMaterial({ color: 0xc99679, roughness: 0.62 });
const driverHairMat = new THREE.MeshStandardMaterial({ color: 0x181920, roughness: 0.88 });
const cachedCivTopClones = new Map<number, THREE.MeshStandardMaterial>();
const cachedCivBotClones = new Map<number, THREE.MeshStandardMaterial>();
const cachedCivSkinClones = new Map<number, THREE.MeshStandardMaterial>();

/**
 * Builds a 100% UPRIGHT, lifelike 35,000-triangle Vice City Civilian (`readyplayer.me.glb`)
 * preserving the GLB's real 400KB baked fabric textures, wrinkle normal maps & diverse skin tones!
 */
export function buildRealisticCivilian(
  readyPlayerGltf: GLTF,
  seed: number,
): CivilianExactRig {
  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  ao.scale.setScalar(0.85);
  root.add(ao);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  // Average adult height 5'8"–6'0" (1.73–1.83 m) so 6'2" (1.88 m) APEX is realistically ~2–5 in taller
  const heightScale = 0.95 + (seed % 4) * 0.02;
  cloned.scale.setScalar(heightScale);
  root.add(cloned);

  const bones = calibrateHumanSkeleton(cloned);
  const topIdx = seed % civShirtTints.length;
  const botIdx = seed % civPantTints.length;
  const skinIdx = seed % civSkinTones.length;
  const shadowMeshes: THREE.Mesh[] = [];

  cloned.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.receiveShadow = true;
      const orig = obj.material instanceof THREE.MeshStandardMaterial ? obj.material : null;
      if (obj.name === 'Wolf3D_Headwear') {
        obj.visible = seed % 3 === 0;
      } else if (obj.name === 'Wolf3D_Beard') {
        obj.visible = seed % 2 === 1;
      } else if (obj.name === 'Wolf3D_Outfit_Top' && orig) {
        let mat = cachedCivTopClones.get(topIdx);
        if (!mat) {
          mat = orig.clone();
          mat.color.setHex(civShirtTints[topIdx]);
          if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.4, 1.4);
          cachedCivTopClones.set(topIdx, mat);
        }
        obj.material = mat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Bottom' && orig) {
        let mat = cachedCivBotClones.get(botIdx);
        if (!mat) {
          mat = orig.clone();
          mat.color.setHex(civPantTints[botIdx]);
          if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.4, 1.4);
          cachedCivBotClones.set(botIdx, mat);
        }
        obj.material = mat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if ((obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') && orig) {
        const key = skinIdx * 2 + (obj.name === 'Wolf3D_Head' ? 0 : 1);
        let mat = cachedCivSkinClones.get(key);
        if (!mat) {
          mat = orig.clone();
          mat.color.setHex(civSkinTones[skinIdx]);
          mat.roughness = 0.68;
          cachedCivSkinClones.set(key, mat);
        }
        obj.material = mat;
      }
    }
  });

  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.position.set(0, 2.08, 0);
  beaconMesh.visible = false;
  root.add(beaconMesh);

  return {
    root,
    bones,
    animPhase: (seed % 11) * 0.6,
    beaconMesh,
    shadowMeshes,
  };
}

/**
 * Builds an ultra-fast static seated 3D Civilian Driver inside the Ferrari cockpit
 * (eliminating 1,470,000 unnecessary skinned triangles across 42 moving traffic cars!).
 */
export function buildSeatedCarDriver(
  _readyPlayerGltf: GLTF,
  seed: number,
): THREE.Group {
  const driverGroup = new THREE.Group();

  const torso = new THREE.Mesh(driverTorsoGeo, civTopMats[seed % civTopMats.length]);
  torso.position.set(0, 0.56, -0.04);
  torso.rotation.x = -0.18;
  driverGroup.add(torso);

  const head = new THREE.Mesh(driverHeadGeo, driverSkinMat);
  head.position.set(0, 0.88, -0.08);
  driverGroup.add(head);

  const hair = new THREE.Mesh(driverHeadGeo, driverHairMat);
  hair.scale.set(1.03, 0.92, 1.04);
  hair.position.set(0, 0.91, -0.1);
  driverGroup.add(hair);

  return driverGroup;
}
