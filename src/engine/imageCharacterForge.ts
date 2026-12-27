import { samplePunch } from './superPunch';
import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ZombieArchetype } from './combatMath';
import { APEX_SCULPT_NODE, fitApexGeometry } from './apexSculpt';
import { flightSuit } from './fighterUniforms';
import { createApexMaterial } from './apexMaterials';
import { createCapeMaterial } from './apexCape';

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
  modelRoot: THREE.Object3D;
  hips?: CalibratedBone;
  spineLower?: CalibratedBone;
  spine?: CalibratedBone;
  chest?: CalibratedBone;
  neck?: CalibratedBone;
  head?: CalibratedBone;
  leftShoulder?: CalibratedBone;
  leftArm?: CalibratedBone;
  leftForeArm?: CalibratedBone;
  leftHand?: CalibratedBone;
  rightShoulder?: CalibratedBone;
  rightArm?: CalibratedBone;
  rightForeArm?: CalibratedBone;
  rightHand?: CalibratedBone;
  leftUpLeg?: CalibratedBone;
  leftLeg?: CalibratedBone;
  leftFoot?: CalibratedBone;
  leftToe?: CalibratedBone;
  rightUpLeg?: CalibratedBone;
  rightLeg?: CalibratedBone;
  rightFoot?: CalibratedBone;
  rightToe?: CalibratedBone;
  leftEye?: CalibratedBone;
  rightEye?: CalibratedBone;
  isTripoNativeRig?: boolean;
  isCarbineReadySwat?: boolean;
}

export interface PlayerRig {
  root: THREE.Group;
  modelPivot: THREE.Group;
  bones: CalibratedHumanSkeleton;
  auraLight: THREE.PointLight;
  contactShadow: THREE.Mesh;
  /** Wrist bones (palm centre is ~9 cm further along the hand). */
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  /** Standing height in metres. */
  heightMeters: number;
  /** 0 = clenched combat fist, 1 = fully open supporting palm. */
  setHandOpen: (side: 'left' | 'right', openAmount: number) => void;
  /** Anatomical wrist extension in radians (negative bends back so open palm faces along forearm). */
  setWristExtension: (side: 'left' | 'right', extensionRad: number) => void;
}

export interface ApexHeroRig extends PlayerRig {
  capeMesh: THREE.Mesh;
  capeBasePositions: Float32Array;
  /** Cape length in metres (collar -> hem) used by the cloth sim. */
  capeLength: number;
  fistArcs: THREE.Line[];
  suitMaterial: THREE.MeshPhysicalMaterial;
}

/** Keep the same light count when hiding the driver so city shaders stay reusable. */
export function setApexDriving(
  hero: Pick<ApexHeroRig, 'root' | 'auraLight'>,
  scene: THREE.Scene,
  driving: boolean,
): void {
  hero.root.visible = !driving;
  if (driving) {
    hero.auraLight.intensity = 0;
    scene.add(hero.auraLight);
  } else {
    // Restore the local offset. The next pose update fades the light back in.
    hero.root.add(hero.auraLight);
  }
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
  jawMeshes?: THREE.Mesh[];
  archetype?: ZombieArchetype;
  variantSeed?: number;
}

export interface CivilianExactRig {
  root: THREE.Group;
  bones: CalibratedHumanSkeleton;
  animPhase: number;
  beaconMesh: THREE.Mesh;
  shadowMeshes: THREE.Mesh[];
  isPolice: boolean;
  faceMeshes?: THREE.Mesh[];
  propVariant?: number;
}

const pbrCache = new Map<string, Promise<DerivedPBRMaps>>();
const _tmpQuatA = new THREE.Quaternion();
const _tmpQuatB = new THREE.Quaternion();
const _tmpQuatC = new THREE.Quaternion();
const _aimRootWQ = new THREE.Quaternion();
const _aimParentWQ = new THREE.Quaternion();
const _aimCurWQ = new THREE.Quaternion();
const _aimSwingQ = new THREE.Quaternion();
const _aimTwistQ = new THREE.Quaternion();
const _aimCurY = new THREE.Vector3();
const _aimDesY = new THREE.Vector3();
const _aimCurUp = new THREE.Vector3();
const _aimDesUp = new THREE.Vector3();

let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;
function getContactShadowMaterial(): THREE.MeshBasicMaterial {
  if (sharedContactShadowMat) return sharedContactShadowMat;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  sharedContactShadowMat = new THREE.MeshBasicMaterial({
    map: ctx ? new THREE.CanvasTexture(c) : null,
    transparent: true,
    opacity: ctx ? 1 : 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return sharedContactShadowMat;
}

const contactDiscGeo = new THREE.PlaneGeometry(1.4, 1.4);
contactDiscGeo.rotateX(-Math.PI / 2);

export function playerShadow() {
  const shadow = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  shadow.position.y = .03;
  return shadow;
}

/**
 * Computes exact character-space pitch (+X) and adduction (+Z) axes in each bone's local frame
 * from the bind pose so limb animations NEVER twist, invert, or swim horizontally!
 */
export function calibrateHumanSkeleton(modelRoot: THREE.Object3D): CalibratedHumanSkeleton {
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

  const TRIPO_BONE_ALIASES: Record<string, string> = {
    Hip: 'Hips',
    Waist: 'Spine',
    Spine01: 'Spine1',
    Spine02: 'Spine2',
    NeckTwist01: 'Neck',
    L_Eye: 'LeftEye',
    R_Eye: 'RightEye',
    L_Clavicle: 'LeftShoulder',
    L_Upperarm: 'LeftArm',
    L_Forearm: 'LeftForeArm',
    L_Hand: 'LeftHand',
    R_Clavicle: 'RightShoulder',
    R_Upperarm: 'RightArm',
    R_Forearm: 'RightForeArm',
    R_Hand: 'RightHand',
    L_Thigh: 'LeftUpLeg',
    L_Calf: 'LeftLeg',
    L_Foot: 'LeftFoot',
    L_ToeBase: 'LeftToeBase',
    R_Thigh: 'RightUpLeg',
    R_Calf: 'RightLeg',
    R_Foot: 'RightFoot',
    R_ToeBase: 'RightToeBase',
  };

  const found: Record<string, THREE.Object3D> = {};
  let hasTripoNativeHip = false;
  modelRoot.traverse((obj) => {
    const stripped = obj.name.replace(/^mixamorig:/, '');
    if (stripped === 'Hip' || stripped === 'L_Forearm') hasTripoNativeHip = true;
    const clean = TRIPO_BONE_ALIASES[stripped] ?? stripped;
    if (
      [
        'Hips',
        'Spine',
        'Spine1',
        'Spine2',
        'Neck',
        'Head',
        'LeftShoulder',
        'LeftArm',
        'LeftForeArm',
        'LeftHand',
        'RightShoulder',
        'RightArm',
        'RightForeArm',
        'RightHand',
        'LeftUpLeg',
        'LeftLeg',
        'LeftFoot',
        'LeftToeBase',
        'RightUpLeg',
        'RightLeg',
        'RightFoot',
        'RightToeBase',
        'LeftEye',
        'RightEye',
      ].includes(clean)
    ) {
      found[clean] = obj;
    }
  });

  return {
    modelRoot,
    hips: calibrate(found['Hips']),
    spineLower: calibrate(found['Spine']),
    spine: calibrate(found['Spine1']),
    chest: calibrate(found['Spine2']),
    neck: calibrate(found['Neck']),
    head: calibrate(found['Head']),
    leftShoulder: calibrate(found['LeftShoulder']),
    leftArm: calibrate(found['LeftArm']),
    leftForeArm: calibrate(found['LeftForeArm']),
    leftHand: calibrate(found['LeftHand']),
    rightShoulder: calibrate(found['RightShoulder']),
    rightArm: calibrate(found['RightArm']),
    rightForeArm: calibrate(found['RightForeArm']),
    rightHand: calibrate(found['RightHand']),
    leftUpLeg: calibrate(found['LeftUpLeg']),
    leftLeg: calibrate(found['LeftLeg']),
    leftFoot: calibrate(found['LeftFoot']),
    leftToe: calibrate(found['LeftToeBase']),
    rightUpLeg: calibrate(found['RightUpLeg']),
    rightLeg: calibrate(found['RightLeg']),
    rightFoot: calibrate(found['RightFoot']),
    rightToe: calibrate(found['RightToeBase']),
    leftEye: calibrate(found['LeftEye']),
    rightEye: calibrate(found['RightEye']),
    isTripoNativeRig: hasTripoNativeHip,
  };
}

/**
 * Points a limb segment's longitudinal (+Y) axis directly along `(dirX, dirY, dirZ)` in character
 * model space and aligns `localUp` with `(upX, upY, upZ)` (zero heap allocations).
 * Eliminates Mixamo/RPM A-pose hinge roll so elbows stay tucked beside the ribs and fists
 * pump cleanly in front of the chest -> hip pocket with natural thumb-up runner alignment!
 */
export function aimCalibratedLimb(
  cb: CalibratedBone | undefined,
  modelRoot: THREE.Object3D,
  dirX: number,
  dirY: number,
  dirZ: number,
  upX: number,
  upY: number,
  upZ: number,
  localUpX: number,
  localUpY: number,
  localUpZ: number,
): void {
  if (!cb || !cb.bone.parent) return;
  modelRoot.updateWorldMatrix(true, false);
  cb.bone.parent.updateWorldMatrix(true, false);
  modelRoot.getWorldQuaternion(_aimRootWQ);
  cb.bone.parent.getWorldQuaternion(_aimParentWQ);

  // Start from bind restQuat for minimal-twist skin deformation
  cb.bone.quaternion.copy(cb.restQuat);
  cb.bone.updateWorldMatrix(false, false);
  cb.bone.getWorldQuaternion(_aimCurWQ);

  _aimCurY.set(0, 1, 0).applyQuaternion(_aimCurWQ).normalize();
  _aimDesY.set(dirX, dirY, dirZ).normalize().applyQuaternion(_aimRootWQ);
  _aimSwingQ.setFromUnitVectors(_aimCurY, _aimDesY);
  _aimCurWQ.premultiply(_aimSwingQ);

  _aimCurUp.set(localUpX, localUpY, localUpZ).applyQuaternion(_aimCurWQ);
  _aimCurUp.addScaledVector(_aimDesY, -_aimCurUp.dot(_aimDesY));
  _aimDesUp.set(upX, upY, upZ).applyQuaternion(_aimRootWQ);
  _aimDesUp.addScaledVector(_aimDesY, -_aimDesUp.dot(_aimDesY));

  if (_aimCurUp.lengthSq() > 1e-4 && _aimDesUp.lengthSq() > 1e-4) {
    _aimCurUp.normalize();
    _aimDesUp.normalize();
    _aimTwistQ.setFromUnitVectors(_aimCurUp, _aimDesUp);
    _aimCurWQ.premultiply(_aimTwistQ);
  }

  cb.bone.quaternion.copy(_aimParentWQ.invert().multiply(_aimCurWQ));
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

const _poseBlendTmp = new THREE.Quaternion();

/**
 * Spheric-linearly blends a calibrated bone toward target `(pitchRad, adductRad, yawRad)`
 * from its current quaternion so overlay poses enter and exit without frame-1 snapping.
 */
export function blendPoseCalibratedBone(
  cb: CalibratedBone | undefined,
  pitchRad: number,
  adductRad = 0,
  yawRad = 0,
  weight = 1,
): void {
  if (!cb || weight <= 0.001) return;
  if (weight >= 0.999) {
    poseCalibratedBone(cb, pitchRad, adductRad, yawRad);
    return;
  }
  _poseBlendTmp.copy(cb.bone.quaternion);
  poseCalibratedBone(cb, pitchRad, adductRad, yawRad);
  _poseBlendTmp.slerp(cb.bone.quaternion, weight);
  cb.bone.quaternion.copy(_poseBlendTmp);
}

export interface HumanLocomotionOptions {
  /** 0..1 blend lifting left arm forward to aim a handgun while standing, walking, or running. */
  leftArmAim?: number;
  /** Vertical aim pitch in radians (+ = upward, - = downward). */
  leftArmPitch?: number;
  /** 0..1 recoil kick immediately after firing (muzzle flip upward). */
  leftArmRecoil?: number;
  /** -1..1 centripetal turn bank into corners (+ = banking left, - = banking right). */
  turnBank?: number;
  /** -1..1 planar acceleration lean (+ = explosive burst forward, - = heel-braking stop). */
  accelPitch?: number;
  /** 0..1 airborne jump pose blend (athletic knee drive on ascent -> landing extension on descent). */
  airborne?: number;
  /** Vertical velocity (m/s) used when `airborne > 0` to transition ascent -> apex -> descent. */
  verticalVel?: number;
  /** 0..1 terrified civilian survival sprint (high defensive forearms & frantic shoulder glances). */
  panicLevel?: number;
  /** 0..1 cornered civilian waving/shielding urgently for rescue when stationary. */
  distressWave?: number;
  /** Morph-target face meshes (`[0] = mouthOpen`, `[1] = mouthSmile`) for live human expressions. */
  faceMeshes?: THREE.Mesh[];
  /** Everyday sidewalk activity when strolling or paused (`phone`, `coffee`, `watch`). */
  idleActivity?: 'none' | 'phone' | 'coffee' | 'watch';
  /** 0..1 blend weight for `idleActivity`. */
  activityBlend?: number;
  /** True when tropical rain is falling (civilians hunch slightly & shield brow). */
  inRain?: boolean;
  /** True when a zombie is actively grappling this civilian (visceral fend-off struggle). */
  isGrappled?: boolean;
  /** 0..1 proximity awe/smile when calm civilian watches APEX up close. */
  heroProximity?: number;
  /** Skips micro eye saccades, sidewalk habit gestures & facial morph updates at medium/far distance. */
  skipFineDetail?: boolean;
}

const _aimBlendTmp = new THREE.Quaternion();

export function slerpCalibratedLimb(
  cb: CalibratedBone | undefined,
  modelRoot: THREE.Object3D,
  dirX: number,
  dirY: number,
  dirZ: number,
  upX: number,
  upY: number,
  upZ: number,
  localUpX: number,
  localUpY: number,
  localUpZ: number,
  weight: number,
): void {
  if (!cb || weight <= 0.001) return;
  if (weight >= 0.999) {
    aimCalibratedLimb(cb, modelRoot, dirX, dirY, dirZ, upX, upY, upZ, localUpX, localUpY, localUpZ);
    return;
  }
  _aimBlendTmp.copy(cb.bone.quaternion);
  aimCalibratedLimb(cb, modelRoot, dirX, dirY, dirZ, upX, upY, upZ, localUpX, localUpY, localUpZ);
  _aimBlendTmp.slerp(cb.bone.quaternion, weight);
  cb.bone.quaternion.copy(_aimBlendTmp);
}

/**
 * Animates a realistic, fluid biomechanical human idle, walk, or sprint cycle, with optional
 * spherical-blended left-handed pistol aim & recoil overlay for tactical officers!
 */
export function animateHumanLocomotion(
  bones: CalibratedHumanSkeleton,
  phase: number,
  intensity: number, // 0 = natural breathing idle, 0.5 = walk, 1.0 = full sprint
  feralZombie = false,
  idleTime = 0,
  headYaw = 0,
  headPitch = 0,
  options?: HumanLocomotionOptions,
): void {
  const aim = feralZombie ? 0 : THREE.MathUtils.clamp(options?.leftArmAim ?? 0, 0, 1);
  const aimPitch = THREE.MathUtils.clamp(options?.leftArmPitch ?? 0, -0.55, 0.55);
  const recoil = THREE.MathUtils.clamp(options?.leftArmRecoil ?? 0, 0, 1);
  const turnBank = THREE.MathUtils.clamp(options?.turnBank ?? 0, -1, 1);
  const accelPitch = THREE.MathUtils.clamp(options?.accelPitch ?? 0, -1, 1);
  const airborne = feralZombie ? 0 : THREE.MathUtils.clamp(options?.airborne ?? 0, 0, 1);
  const vertVel = options?.verticalVel ?? 0;
  const panic = feralZombie ? 0 : THREE.MathUtils.clamp(options?.panicLevel ?? 0, 0, 1);
  const distress = feralZombie ? 0 : THREE.MathUtils.clamp(options?.distressWave ?? 0, 0, 1);
  const actKind = feralZombie ? 'none' : (options?.idleActivity ?? 'none');
  const actRaw = feralZombie ? 0 : THREE.MathUtils.clamp(options?.activityBlend ?? 0, 0, 1);
  const inRain = !feralZombie && Boolean(options?.inRain);
  const isGrappled = !feralZombie && Boolean(options?.isGrappled);
  const heroProx = feralZombie ? 0 : THREE.MathUtils.clamp(options?.heroProximity ?? 0, 0, 1);
  const skipFine = Boolean(options?.skipFineDetail);

  if (feralZombie) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    // Hunched ravenous zombie sprint: full spine chain pitched & twisting, reaching claws, aggressive leg drive!
    poseCalibratedBone(bones.hips, 0.06, s * 0.05, s * 0.14);
    poseCalibratedBone(bones.spineLower, 0.16, s * 0.04, -s * 0.08);
    poseCalibratedBone(
      bones.spine,
      0.24 + Math.sin(phase * 2) * 0.06,
      s * 0.05,
      -s * 0.14,
    );
    poseCalibratedBone(bones.chest, 0.14, -s * 0.03, -s * 0.10);
    poseCalibratedBone(bones.neck, -0.14, 0, s * 0.08);
    poseCalibratedBone(bones.head, -0.22, Math.sin(phase * 0.7) * 0.18, s * 0.12);
    poseCalibratedBone(bones.leftShoulder, -0.12, 0, c * 0.14);
    poseCalibratedBone(bones.rightShoulder, -0.12, 0, c * 0.14);
    poseCalibratedBone(bones.leftArm, -1.15 + c * 0.45, -0.22);
    poseCalibratedBone(bones.rightArm, -1.15 - c * 0.45, 0.22);
    poseCalibratedBone(bones.leftForeArm, -0.45);
    poseCalibratedBone(bones.rightForeArm, -0.45);

    const legSwing = s * 0.82 * intensity;
    poseCalibratedBone(bones.leftUpLeg, -legSwing);
    poseCalibratedBone(bones.leftLeg, Math.max(0, c) * 0.95 * intensity);
    poseCalibratedBone(bones.rightUpLeg, legSwing);
    poseCalibratedBone(bones.rightLeg, Math.max(0, -c) * 0.95 * intensity);
    return;
  }

  // Unified zero-snap 20-bone human biomechanics: walkBlend === 0 below 0.015 guarantees exact C1 continuity!
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const walkBlend = THREE.MathUtils.smoothstep(intensity, 0.015, 0.16);
  const idleWeight = 1 - walkBlend;
  const breath = Math.sin(idleTime * 2.2) * idleWeight;
  const sway = Math.sin(idleTime * 1.1) * idleWeight;
  const microScan = Math.sin(idleTime * 0.65 + 0.8) * Math.cos(idleTime * 0.42) * idleWeight;
  const run = THREE.MathUtils.smoothstep(intensity, 0.36, 0.70);
  const sprint = THREE.MathUtils.clamp((intensity - 0.72) / 0.28, 0, 1);
  const stride = Math.min(1, intensity / 0.45) * walkBlend;

  // 1. Pelvis: subtle contrapposto weight shift at idle -> natural pelvic list (roll) & forward hip yaw in gait
  const hipPitch =
    THREE.MathUtils.lerp(0.01 * aim, 0.03 * run + accelPitch * 0.06, walkBlend) +
    panic * 0.04 * walkBlend;
  const hipRoll =
    THREE.MathUtils.lerp(sway * 0.014 * (1 - aim * 0.6), s * (0.034 + 0.018 * run) * intensity, walkBlend) +
    turnBank * 0.04;
  const hipYaw = THREE.MathUtils.lerp(
    sway * 0.018 * (1 - aim) - 0.14 * aim,
    s * (0.085 + 0.045 * run) * intensity * (1 - aim * 0.35) - 0.10 * aim,
    walkBlend,
  );
  poseCalibratedBone(bones.hips, hipPitch, hipRoll, hipYaw);

  // 2. Distributed 3-segment Spine (spineLower -> spine -> chest) + Clavicle Breathing & X-Factor Dissociation
  const doubleBeat = Math.abs(s);
  const spineBounce = doubleBeat * 0.038 * intensity;
  const dynPitch = accelPitch * 0.11 * walkBlend + panic * 0.10 * walkBlend - recoil * 0.05 * aim;
  const torsoCounterYaw = -s * (0.19 + 0.09 * run) * intensity * (1 - aim * 0.48);

  poseCalibratedBone(
    bones.spineLower,
    THREE.MathUtils.lerp(breath * 0.008, (0.035 * intensity + 0.025 * run) + dynPitch * 0.35, walkBlend),
    THREE.MathUtils.lerp(-sway * 0.008 * (1 - aim * 0.5), -s * 0.016 * intensity + turnBank * 0.045, walkBlend),
    THREE.MathUtils.lerp(sway * 0.01 * (1 - aim), torsoCounterYaw * 0.28, walkBlend),
  );
  poseCalibratedBone(
    bones.spine,
    THREE.MathUtils.lerp(
      0.024 + breath * 0.016 + 0.04 * aim,
      0.065 * intensity + spineBounce + 0.045 * run + dynPitch * 0.45,
      walkBlend,
    ),
    THREE.MathUtils.lerp(sway * 0.010 * (1 - aim * 0.5), s * 0.022 * intensity + turnBank * 0.065, walkBlend),
    THREE.MathUtils.lerp(
      sway * 0.022 * (1 - aim) - 0.12 * aim,
      torsoCounterYaw * 0.45 - 0.10 * aim,
      walkBlend,
    ),
  );
  const carbineAimPitch = bones.isCarbineReadySwat ? (-aimPitch * 0.52 - recoil * 0.11) * aim : 0;
  const carbineBraceYaw = bones.isCarbineReadySwat ? 0.28 * aim : 0;
  poseCalibratedBone(
    bones.chest,
    THREE.MathUtils.lerp(
      0.008 + breath * 0.014 + carbineAimPitch,
      0.035 * intensity + c * c * 0.018 * run + dynPitch * 0.35 + carbineAimPitch,
      walkBlend,
    ),
    THREE.MathUtils.lerp(sway * 0.006 * (1 - aim * 0.5), -s * 0.014 * intensity + turnBank * 0.055, walkBlend),
    THREE.MathUtils.lerp(
      sway * 0.012 * (1 - aim) - 0.04 * aim + carbineBraceYaw + recoil * 0.06 * aim,
      torsoCounterYaw * (bones.isCarbineReadySwat && aim > 0.2 ? 0.15 : 0.42) - 0.04 * aim + carbineBraceYaw + recoil * 0.06 * aim,
      walkBlend,
    ),
  );

  // Clavicles rise gently on inhale and protract/retract organically with each arm pump
  const clavInhale = Math.max(0, breath) * 0.022;
  const clavPump = s * (0.06 + 0.06 * run) * walkBlend * (1 - aim * 0.6);
  poseCalibratedBone(bones.leftShoulder, 0, -clavInhale, -clavPump + aim * 0.06);
  poseCalibratedBone(bones.rightShoulder, 0, clavInhale, -clavPump);

  // 3. Neck & Head Vestibulo-Ocular Stabilization (absorbs torso twist so gaze stays locked & natural)
  const panicGlance = panic > 0.1 ? Math.sin(idleTime * 5.4) * 0.32 * panic : 0;
  const stabilizedYaw = -torsoCounterYaw * 0.52 * walkBlend;
  poseCalibratedBone(
    bones.neck,
    THREE.MathUtils.lerp(-breath * 0.008, -0.035 * intensity - 0.025 * run - dynPitch * 0.35, walkBlend),
    turnBank * 0.05,
    stabilizedYaw * 0.45 + turnBank * 0.06 + panicGlance * 0.35,
  );
  poseCalibratedBone(
    bones.head,
    THREE.MathUtils.lerp(
      headPitch - breath * 0.014 - aimPitch * 0.55 * aim - 0.04 * aim,
      headPitch - 0.045 * intensity - 0.035 * run - aimPitch * 0.5 * aim - dynPitch * 0.4,
      walkBlend,
    ),
    THREE.MathUtils.lerp(-sway * 0.01 * (1 - aim), -s * 0.016 * intensity + turnBank * 0.05, walkBlend),
    THREE.MathUtils.lerp(
      headYaw - sway * 0.02 * (1 - aim) + microScan * 0.035 * (1 - aim) + 0.24 * aim + panicGlance * 0.65,
      headYaw + stabilizedYaw * 0.65 + 0.18 * aim + turnBank * 0.10 + panicGlance * 0.65,
      walkBlend,
    ),
  );

  // 4. Character-Space Arm & Forearm Mechanics (athletic pump, panic survival guard, or distress wave)
  for (let armIdx = 0; armIdx < 2; armIdx++) {
    const isLeft = armIdx === 0;
    const sgn = isLeft ? 1 : -1;
    const armSwing = isLeft ? -s : s; // Opposite the ipsilateral leg
    const fwdDrive = Math.max(0, armSwing);
    const backDrive = Math.max(0, -armSwing);

    const walkUx = sgn * THREE.MathUtils.lerp(0.16, 0.125, run);
    const walkUy = -THREE.MathUtils.lerp(0.95, 0.82 - 0.06 * sprint, run);
    const walkUz =
      armSwing * THREE.MathUtils.lerp(0.34 * stride, 0.62 + 0.12 * sprint, run) -
      0.05 * run;

    const walkFx = sgn * THREE.MathUtils.lerp(0.02, -0.12 * fwdDrive, run);
    const walkFy = THREE.MathUtils.lerp(
      -0.86 + 0.26 * fwdDrive - 0.10 * backDrive,
      0.12 + (0.46 + 0.10 * sprint) * fwdDrive - 0.44 * backDrive,
      run,
    );
    const walkFz = THREE.MathUtils.lerp(0.44, 0.88 - 0.20 * backDrive, run);

    let uX = THREE.MathUtils.lerp(sgn * 0.14, walkUx, walkBlend);
    let uY = THREE.MathUtils.lerp(-0.98, walkUy, walkBlend);
    let uZ = THREE.MathUtils.lerp((isLeft ? 0.01 : 0.02) + sgn * breath * 0.015, walkUz, walkBlend);
    let fX = THREE.MathUtils.lerp(sgn * 0.03, walkFx, walkBlend);
    let fY = THREE.MathUtils.lerp(-0.96, walkFy, walkBlend);
    let fZ = THREE.MathUtils.lerp((isLeft ? 0.24 : 0.22) + breath * 0.015, walkFz, walkBlend);

    // Panicking civilians pull elbows & hands up protectively near chest/neck while sprinting
    if (panic > 0.02) {
      const pPump = Math.sin(phase * 1.15 + (isLeft ? 0 : Math.PI)) * 0.18;
      uX = THREE.MathUtils.lerp(uX, sgn * 0.20, panic * 0.75);
      uY = THREE.MathUtils.lerp(uY, -0.58 + pPump * 0.35, panic * 0.75);
      uZ = THREE.MathUtils.lerp(uZ, 0.48 + pPump, panic * 0.75);
      fX = THREE.MathUtils.lerp(fX, -sgn * 0.12, panic * 0.8);
      fY = THREE.MathUtils.lerp(fY, 0.66 + pPump * 0.4, panic * 0.8);
      fZ = THREE.MathUtils.lerp(fZ, 0.62, panic * 0.8);
    }

    // Cornered endangered civilians wave/shield urgently for APEX rescue
    if (distress > 0.02) {
      const wave = Math.sin(idleTime * 7.5 + (isLeft ? 0 : 1.4));
      uX = THREE.MathUtils.lerp(uX, sgn * (0.26 + wave * 0.08), distress);
      uY = THREE.MathUtils.lerp(uY, isLeft ? 0.42 + wave * 0.18 : 0.18, distress);
      uZ = THREE.MathUtils.lerp(uZ, 0.62, distress);
      fX = THREE.MathUtils.lerp(fX, sgn * (0.14 + wave * 0.22), distress);
      fY = THREE.MathUtils.lerp(fY, 0.86, distress);
      fZ = THREE.MathUtils.lerp(fZ, 0.38, distress);
    }

    const upperBone = isLeft ? bones.leftArm : bones.rightArm;
    const foreBone = isLeft ? bones.leftForeArm : bones.rightForeArm;
    const handBone = isLeft ? bones.leftHand : bones.rightHand;
    const armLocalUpX = bones.isTripoNativeRig ? 1 : 0;
    const armLocalUpZ = bones.isTripoNativeRig ? 0 : 1;
    aimCalibratedLimb(
      upperBone,
      bones.modelRoot,
      uX,
      uY,
      uZ,
      0,
      THREE.MathUtils.lerp(0.3, 0.42, walkBlend),
      1,
      armLocalUpX,
      0,
      armLocalUpZ,
    );
    aimCalibratedLimb(
      foreBone,
      bones.modelRoot,
      fX,
      fY,
      fZ,
      0,
      THREE.MathUtils.lerp(0.3, 0.38, walkBlend),
      1,
      armLocalUpX,
      0,
      armLocalUpZ,
    );
    if (handBone) {
      // Natural anatomical wrist tendon lag & subtle breath relaxation instead of rigid mannequin wrists
      const wristPitch = (-armSwing * (0.11 + 0.06 * run) + 0.04 * backDrive) * walkBlend + breath * 0.018;
      const wristRoll = sgn * (0.035 * walkBlend + 0.015 * breath);
      poseCalibratedBone(handBone, wristPitch, wristRoll, 0);
    }
  }

  // 5. Biomechanical Leg Cycle (toe-off push, high sprint heel-fold, cushioned stance knee absorption)
  const thighCenter = THREE.MathUtils.lerp(0.04, 0.22 + 0.07 * sprint, run) * walkBlend;
  const thighAmp = THREE.MathUtils.lerp(0.36 * stride, 0.58 + 0.10 * sprint, run) * walkBlend;
  const kneeSwing = THREE.MathUtils.lerp(0.94 * stride, 1.78 + 0.22 * sprint, run) * walkBlend;
  const kneeStance = THREE.MathUtils.lerp(0.15, 0.38, run) * walkBlend;
  const toeOff = -Math.PI / 2;
  const strike = THREE.MathUtils.lerp(Math.PI / 2 + 0.1, 2.35, run);
  const swingLen = strike - toeOff;
  const stanceLen = Math.PI * 2 - swingLen;
  for (let side = 0; side < 2; side++) {
    const left = side === 0;
    const legPhase = left ? phase : phase + Math.PI;
    const u = Math.atan2(Math.sin(legPhase), Math.cos(legPhase));
    const thigh = thighCenter + thighAmp * Math.sin(legPhase);
    let knee = 0.07 + 0.06 * run;
    let ankle = 0;
    const t = (u - toeOff) / swingLen;
    if (t >= 0 && t <= 1) {
      knee += kneeSwing * Math.pow(Math.sin(Math.PI * t), 1.2);
      ankle =
        t < 0.4
          ? (1 - t / 0.4) * 0.28 * intensity
          : -Math.sin(((t - 0.4) / 0.6) * Math.PI) * 0.24 * intensity;
    } else {
      const sinceStrike = u > strike ? u - strike : u - strike + Math.PI * 2;
      const stNorm = Math.min(1, sinceStrike / stanceLen);
      knee += kneeStance * Math.sin(Math.PI * stNorm);
      ankle = stNorm > 0.6 ? ((stNorm - 0.6) / 0.4) * 0.34 * intensity : 0;
    }
    poseCalibratedBone(
      left ? bones.leftUpLeg : bones.rightUpLeg,
      THREE.MathUtils.lerp(left ? -0.05 : 0.04, -thigh, walkBlend),
      (left ? 0.02 : -0.02) * idleWeight,
    );
    poseCalibratedBone(
      left ? bones.leftLeg : bones.rightLeg,
      THREE.MathUtils.lerp(left ? 0.09 : 0.07, knee, walkBlend),
    );
    poseCalibratedBone(
      left ? bones.leftFoot : bones.rightFoot,
      THREE.MathUtils.lerp(left ? -0.03 : -0.02, ankle, walkBlend),
    );
    // Metatarsal forefoot toe-roll keeps ball of shoe planted flat against pavement as heel peels up on push-off
    const toeRoll = -Math.max(0, ankle) * 0.85 * walkBlend;
    poseCalibratedBone(left ? bones.leftToe : bones.rightToe, toeRoll);
  }

  // 5b. Step-Smoothed Human Eye Saccades & Gaze Lead (eliminates thousand-yard mannequin stare)
  if (!skipFine && (bones.leftEye || bones.rightEye)) {
    const saccadeX = Math.tanh(Math.sin(idleTime * 1.45 + 0.6) * 4.5) * 0.055 * (1 - aim);
    const saccadeY = Math.tanh(Math.cos(idleTime * 1.05 + 1.9) * 4.2) * 0.032 * (1 - aim);
    const eyeYaw = THREE.MathUtils.clamp(headYaw * 0.34 + saccadeX + turnBank * 0.06, -0.34, 0.34);
    const eyePitch = THREE.MathUtils.clamp(headPitch * 0.30 + saccadeY, -0.24, 0.24);
    poseCalibratedBone(bones.leftEye, eyePitch, 0, eyeYaw);
    poseCalibratedBone(bones.rightEye, eyePitch, 0, eyeYaw);
  }

  // 5c. Everyday Sidewalk Micro-Habits (reading/scrolling smartphone, sipping iced coffee, checking wristwatch, rain brow-shield & grapple struggle)
  const actW = skipFine
    ? 0
    : actRaw * (1 - run * 0.85) * (1 - panic) * (1 - distress) * (1 - aim) * (isGrappled ? 0 : 1);
  if (actW > 0.01 && actKind !== 'none') {
    if (actKind === 'phone') {
      const scroll = Math.sin(idleTime * 3.8) * 0.03;
      slerpCalibratedLimb(bones.rightArm, bones.modelRoot, -0.14, -0.82, 0.34, 0, 0.45, 0.89, 0, 0, 1, actW * 0.9);
      slerpCalibratedLimb(bones.rightForeArm, bones.modelRoot, 0.16, 0.32 + scroll, 0.88, 0, 0.55, 0.83, 0, 0, 1, actW * 0.92);
      blendPoseCalibratedBone(bones.head, headPitch + 0.28, 0, headYaw - 0.06, actW * 0.78);
      blendPoseCalibratedBone(bones.leftEye, 0.18, 0, -0.04, actW * 0.85);
      blendPoseCalibratedBone(bones.rightEye, 0.18, 0, -0.04, actW * 0.85);
    } else if (actKind === 'coffee') {
      const sip = THREE.MathUtils.smoothstep(Math.sin(idleTime * 1.25), 0.25, 0.88);
      const cupW = actW * (0.35 + 0.65 * sip);
      slerpCalibratedLimb(bones.rightArm, bones.modelRoot, -0.15, THREE.MathUtils.lerp(-0.84, -0.58, sip), THREE.MathUtils.lerp(0.30, 0.62, sip), 0, 0.45, 0.89, 0, 0, 1, cupW);
      slerpCalibratedLimb(bones.rightForeArm, bones.modelRoot, 0.14, THREE.MathUtils.lerp(0.22, 0.86, sip), THREE.MathUtils.lerp(0.88, 0.46, sip), 0, 0.55, 0.83, 0, 0, 1, cupW);
    } else if (actKind === 'watch') {
      slerpCalibratedLimb(bones.leftArm, bones.modelRoot, 0.16, -0.78, 0.38, 0, 0.45, 0.89, 0, 0, 1, actW * 0.88);
      slerpCalibratedLimb(bones.leftForeArm, bones.modelRoot, -0.28, 0.38, 0.82, 0, 0.55, 0.83, 0, 0, 1, actW * 0.9);
      blendPoseCalibratedBone(bones.head, headPitch + 0.24, 0.05, headYaw + 0.16, actW * 0.75);
    }
  }

  if (!skipFine && inRain && aim < 0.05 && panic < 0.25 && distress < 0.1 && !isGrappled) {
    const rainShieldW = 0.72 * (0.4 + 0.6 * walkBlend);
    blendPoseCalibratedBone(bones.leftShoulder, 0, -0.08, 0.08, rainShieldW);
    blendPoseCalibratedBone(bones.rightShoulder, 0, 0.08, 0.06, rainShieldW);
    slerpCalibratedLimb(bones.leftArm, bones.modelRoot, 0.18, -0.35, 0.68, 0, 0.5, 0.86, 0, 0, 1, rainShieldW * 0.75);
    slerpCalibratedLimb(bones.leftForeArm, bones.modelRoot, -0.16, 0.78, 0.56, 0, 0.5, 0.86, 0, 0, 1, rainShieldW * 0.8);
  }

  if (isGrappled) {
    const struggle = Math.sin(idleTime * 14.0);
    blendPoseCalibratedBone(bones.spine, -0.14, struggle * 0.08, struggle * 0.26, 0.9);
    blendPoseCalibratedBone(bones.chest, -0.10, 0, -struggle * 0.22, 0.9);
    blendPoseCalibratedBone(bones.head, -0.22, struggle * 0.10, -struggle * 0.28, 0.9);
    slerpCalibratedLimb(bones.leftArm, bones.modelRoot, 0.24, 0.12 + struggle * 0.15, 0.86, 0, 0.5, 0.86, 0, 0, 1, 0.92);
    slerpCalibratedLimb(bones.leftForeArm, bones.modelRoot, -0.18, 0.76, 0.58, 0, 0.5, 0.86, 0, 0, 1, 0.92);
    slerpCalibratedLimb(bones.rightArm, bones.modelRoot, -0.24, 0.12 - struggle * 0.15, 0.86, 0, 0.5, 0.86, 0, 0, 1, 0.92);
    slerpCalibratedLimb(bones.rightForeArm, bones.modelRoot, 0.18, 0.76, 0.58, 0, 0.5, 0.86, 0, 0, 1, 0.92);
  }

  // 5d. Live Facial Expression Morphs (`mouthOpen` [0], `mouthSmile` [1])
  if (!skipFine && options?.faceMeshes && options.faceMeshes.length > 0) {
    let mouthOpen = 0;
    let mouthSmile = 0;
    if (isGrappled || panic > 0.25 || distress > 0.2) {
      const fearAmt = isGrappled ? 1.0 : Math.max(panic, distress);
      mouthOpen = THREE.MathUtils.clamp((0.48 + 0.36 * Math.abs(Math.sin(idleTime * 6.2))) * fearAmt, 0, 0.92);
      mouthSmile = 0;
    } else {
      // Periodic natural human eyelid micro-blink + subtle conversational mouth motion
      const blinkCycle = (idleTime * 0.27 + (headYaw * 1.7)) % 1;
      const blink = blinkCycle > 0.94 ? Math.sin(((blinkCycle - 0.94) / 0.06) * Math.PI) : 0;
      const talking =
        (actW > 0.2 && actKind === 'phone') || (idleWeight > 0.5 && Math.sin(idleTime * 0.7) > 0.25)
          ? Math.max(0, Math.sin(idleTime * 9.5) * Math.cos(idleTime * 4.1)) * 0.22
          : 0;
      mouthOpen = THREE.MathUtils.clamp(talking + heroProx * 0.16, 0, 0.45);
      mouthSmile = THREE.MathUtils.clamp(
        0.14 + heroProx * 0.34 + (actKind === 'phone' ? 0.12 * actW : 0) - blink * 0.06,
        0,
        0.58,
      );
    }
    for (const fm of options.faceMeshes) {
      if (fm.morphTargetInfluences) {
        if (fm.morphTargetInfluences.length > 0) fm.morphTargetInfluences[0] = mouthOpen;
        if (fm.morphTargetInfluences.length > 1) fm.morphTargetInfluences[1] = mouthSmile;
      }
    }
  }

  // 6. Dedicated Airborne Jump Suspension (ascent knee drive -> apex float -> descent touchdown reach)
  if (airborne > 0.01) {
    const riseBlend = THREE.MathUtils.clamp(vertVel / 9.5, -1, 1);
    const leadHip = THREE.MathUtils.lerp(-0.34, -0.78, (riseBlend + 1) * 0.5);
    const leadKnee = THREE.MathUtils.lerp(0.45, 1.22, (riseBlend + 1) * 0.5);
    const trailHip = THREE.MathUtils.lerp(-0.14, 0.24, (riseBlend + 1) * 0.5);
    const trailKnee = THREE.MathUtils.lerp(0.22, 0.68, (riseBlend + 1) * 0.5);

    blendPoseCalibratedBone(bones.spine, 0.12 - riseBlend * 0.08, turnBank * 0.08, 0, airborne * 0.85);
    blendPoseCalibratedBone(bones.chest, 0.06 - riseBlend * 0.06, 0, 0, airborne * 0.85);
    blendPoseCalibratedBone(bones.leftUpLeg, leadHip, 0.04, 0, airborne);
    blendPoseCalibratedBone(bones.leftLeg, leadKnee, 0, 0, airborne);
    blendPoseCalibratedBone(bones.leftFoot, 0.18 * riseBlend, 0, 0, airborne);
    blendPoseCalibratedBone(bones.rightUpLeg, trailHip, -0.04, 0, airborne);
    blendPoseCalibratedBone(bones.rightLeg, trailKnee, 0, 0, airborne);
    blendPoseCalibratedBone(bones.rightFoot, 0.24, 0, 0, airborne);

    slerpCalibratedLimb(bones.leftArm, bones.modelRoot, 0.24, -0.62 + riseBlend * 0.18, 0.34, 0, 0.4, 1, 0, 0, 1, airborne * 0.82);
    slerpCalibratedLimb(bones.leftForeArm, bones.modelRoot, 0.10, -0.15 + riseBlend * 0.25, 0.86, 0, 0.4, 1, 0, 0, 1, airborne * 0.82);
    slerpCalibratedLimb(bones.rightArm, bones.modelRoot, -0.24, -0.68 + riseBlend * 0.14, -0.18, 0, 0.4, 1, 0, 0, 1, airborne * 0.82);
    slerpCalibratedLimb(bones.rightForeArm, bones.modelRoot, -0.10, -0.22 + riseBlend * 0.22, 0.72, 0, 0.4, 1, 0, 0, 1, airborne * 0.82);
  }

  // 7. Tactical Police Left-Hand Pistol Aim, Recoil Kick & Right-Hand Weaver Chest Check
  if (aim > 0.01) {
    const recoilPitch = recoil * 0.28;
    const armY = Math.sin(aimPitch * 0.72 + recoilPitch * 0.55) + 0.03;
    const foreY = Math.sin(aimPitch + recoilPitch * 0.9) + 0.05;

    slerpCalibratedLimb(
      bones.leftArm,
      bones.modelRoot,
      0.06,
      armY,
      0.99,
      0,
      1,
      0,
      0,
      0,
      1,
      aim,
    );
    slerpCalibratedLimb(
      bones.leftForeArm,
      bones.modelRoot,
      0.02,
      foreY,
      0.995,
      0,
      1,
      0,
      0,
      0,
      1,
      aim,
    );
    // Support right hand rises into a poised tactical chest/belt guard when aiming while stationary or walking
    const weaverW = aim * (1 - run * 0.55) * 0.78;
    slerpCalibratedLimb(
      bones.rightArm,
      bones.modelRoot,
      -0.15,
      -0.74,
      0.46,
      0,
      0.45,
      0.89,
      0,
      0,
      1,
      weaverW,
    );
    slerpCalibratedLimb(
      bones.rightForeArm,
      bones.modelRoot,
      0.16,
      0.26,
      0.86,
      0,
      0.5,
      0.86,
      0,
      0,
      1,
      weaverW,
    );
  }
}

export interface HeroPunchParams {
  /** Normalized progress `0..1` over the punch clip duration. */
  phase: number;
  /** `1` for orthodox right rear cross, `-1` for southpaw left rear cross. */
  handSide: 1 | -1;
  aimPitch: number;
  aimYaw: number;
  isFlying: boolean;
  horizSpeed: number;
  /** Ground IK has already placed the feet and turned the pelvis. */
  planted?: boolean;
  /** Forward tilt of the whole character while lunging. */
  bodyPitch?: number;
}

/** Drive a cross through the shoulders and keep the guarding glove close to the chin. */
export function poseHeroStraightPunch(
  bones: CalibratedHumanSkeleton,
  p: HeroPunchParams,
): void {
  const phase = THREE.MathUtils.clamp(p.phase, 0, 1);
  const side = p.handSide;
  // In character +X=Left, -X=Right space, right side lies at -X (punchXSign=-1) and midline/left lies at +X.
  const punchXSign = side > 0 ? -1 : 1;

  const { weight: poseW, hip: hipDrive, shoulder: torsoWhip, extension: piston, windup } = samplePunch(phase);

  // Terminal inward fist/forearm pronation (~75-85 deg) locking knuckles horizontal right at impact
  const pronate = THREE.MathUtils.smoothstep(piston, 0.36, 0.96);
  // Aim above the torso in local space when the whole rig tilts into flight.
  const elevation = (p.bodyPitch ?? 0) - p.aimPitch * (p.isFlying ? 1 : 0.55);
  const aimY = Math.sin(elevation);
  const aimZ = Math.cos(elevation);

  const hipsYaw = p.isFlying ? 0 : side * 0.29 * hipDrive;
  const spineLowerYaw = side * 0.06 * torsoWhip * poseW;
  const spineYaw = side * 0.19 * torsoWhip;
  const chestYaw = side * 0.21 * torsoWhip * poseW;
  const totalTorsoYaw = hipsYaw * poseW + spineLowerYaw + spineYaw * poseW + chestYaw;

  if (!p.isFlying) {
    if (!p.planted) blendPoseCalibratedBone(bones.hips, 0, 0, hipsYaw, poseW);
    blendPoseCalibratedBone(bones.head, p.aimPitch - (p.bodyPitch ?? 0), 0, p.aimYaw - totalTorsoYaw, poseW);

    // Grounded rear-foot push/pivot & planted lead brace when stationary or walking slowly (no squat/crouch)
    const legW = poseW * (1 - THREE.MathUtils.smoothstep(p.horizSpeed, 1.4, 3.6));
    if (!p.planted && legW > 0.005) {
      const leadUpLeg = side > 0 ? bones.leftUpLeg : bones.rightUpLeg;
      const leadLeg = side > 0 ? bones.leftLeg : bones.rightLeg;
      const leadFoot = side > 0 ? bones.leftFoot : bones.rightFoot;
      const rearUpLeg = side > 0 ? bones.rightUpLeg : bones.leftUpLeg;
      const rearLeg = side > 0 ? bones.rightLeg : bones.leftLeg;
      const rearFoot = side > 0 ? bones.rightFoot : bones.leftFoot;

      blendPoseCalibratedBone(leadUpLeg, -0.10 * legW, 0, -side * 0.14 * hipDrive, legW);
      blendPoseCalibratedBone(leadLeg, 0.16 * legW, 0, 0, legW);
      blendPoseCalibratedBone(leadFoot, -0.06 * legW, 0, 0, legW);

      // Rear leg extends behind COM while heel pivots outward (internal femur rotation + plantar push)
      blendPoseCalibratedBone(rearUpLeg, 0.18 * hipDrive * legW, 0, side * 0.14 * hipDrive, legW);
      blendPoseCalibratedBone(rearLeg, 0.12 * legW, 0, 0, legW);
      blendPoseCalibratedBone(rearFoot, 0.20 * hipDrive * legW, 0, 0, legW);
    }
  }

  blendPoseCalibratedBone(bones.spineLower, 0, 0, spineLowerYaw, poseW);
  blendPoseCalibratedBone(bones.spine, 0, 0, spineYaw, poseW);
  blendPoseCalibratedBone(bones.chest, 0, 0, chestYaw, poseW);

  const punchShoulder = side > 0 ? bones.rightShoulder : bones.leftShoulder;
  const guardShoulder = side > 0 ? bones.leftShoulder : bones.rightShoulder;
  blendPoseCalibratedBone(punchShoulder, 0, 0, side * 0.26 * torsoWhip, poseW);
  blendPoseCalibratedBone(guardShoulder, 0, 0, -side * 0.08 * torsoWhip, poseW);

  const punchUpper = side > 0 ? bones.rightArm : bones.leftArm;
  const punchFore = side > 0 ? bones.rightForeArm : bones.leftForeArm;
  const punchHand = side > 0 ? bones.rightHand : bones.leftHand;
  const guardUpper = side > 0 ? bones.leftArm : bones.rightArm;
  const guardFore = side > 0 ? bones.leftForeArm : bones.rightForeArm;
  const guardHand = side > 0 ? bones.leftHand : bones.rightHand;

  // Straight shoulder-height line from compact guard (piston=0) straight along centerline target (piston=1)
  const uDx = THREE.MathUtils.lerp(punchXSign * (0.06 + 0.36 * windup), -punchXSign * 0.15, piston);
  const uDy = THREE.MathUtils.lerp(-0.76, -0.02 + aimY, piston);
  const uDz = THREE.MathUtils.lerp(0.64 - 1.13 * windup, 0.988 * aimZ, piston);
  const fDx = THREE.MathUtils.lerp(-punchXSign * 0.22, -punchXSign * 0.16, piston);
  const fDy = THREE.MathUtils.lerp(0.66 - windup * 0.16 + aimY * 0.35, -0.01 + aimY, piston);
  const fDz = THREE.MathUtils.lerp(0.71 + 0.2 * windup, 0.987 * aimZ, piston);

  // Thumb/crease inward pronation: midline direction is (-punchXSign, 0, 0)
  const uUpX = -punchXSign * 0.42 * pronate + punchXSign * 0.08 * (1 - pronate);
  const uUpY = THREE.MathUtils.lerp(0.64, 0.88 * aimZ, piston);
  const uUpZ = THREE.MathUtils.lerp(0.76, 0.2 * aimZ - 0.88 * aimY, piston);

  const fUpX = -punchXSign * 0.94 * pronate;
  const fUpY = THREE.MathUtils.lerp(0.84, 0.18, pronate);
  const fUpZ = THREE.MathUtils.lerp(0.54, 0.28, pronate);

  const puFwd = punchUpper?.adductAxis;
  const pfFwd = punchFore?.adductAxis;
  const phFwd = punchHand?.adductAxis;
  const guFwd = guardUpper?.adductAxis;
  const gfFwd = guardFore?.adductAxis;

  slerpCalibratedLimb(
    punchUpper,
    bones.modelRoot,
    uDx,
    uDy,
    uDz,
    uUpX,
    uUpY,
    uUpZ,
    puFwd?.x ?? 0,
    puFwd?.y ?? 0,
    puFwd?.z ?? 1,
    poseW,
  );
  slerpCalibratedLimb(
    punchFore,
    bones.modelRoot,
    fDx,
    fDy,
    fDz,
    fUpX,
    fUpY,
    fUpZ,
    pfFwd?.x ?? 0,
    pfFwd?.y ?? 0,
    pfFwd?.z ?? 1,
    poseW,
  );
  if (punchHand) {
    punchHand.bone.quaternion.copy(punchHand.restQuat);
    slerpCalibratedLimb(
      punchHand,
      bones.modelRoot,
      fDx,
      fDy,
      fDz,
      fUpX,
      fUpY,
      fUpZ,
      phFwd?.x ?? 0,
      phFwd?.y ?? 0,
      phFwd?.z ?? 1,
      poseW,
    );
  }

  // Compact non-punching lead guard held clear in front of lead cheek/chin while shoulders whip the rear cross
  const guardW = poseW * 0.92;
  slerpCalibratedLimb(
    guardUpper,
    bones.modelRoot,
    -punchXSign * 0.06,
    -0.78,
    0.58 - 0.12 * torsoWhip,
    0,
    0.58,
    0.81,
    guFwd?.x ?? 0,
    guFwd?.y ?? 0,
    guFwd?.z ?? 1,
    guardW,
  );
  slerpCalibratedLimb(
    guardFore,
    bones.modelRoot,
    punchXSign * 0.18,
    0.76,
    0.64 - 0.08 * torsoWhip,
    0,
    0.62,
    0.78,
    gfFwd?.x ?? 0,
    gfFwd?.y ?? 0,
    gfFwd?.z ?? 1,
    guardW,
  );
  if (guardHand) {
    guardHand.bone.quaternion.copy(guardHand.restQuat);
  }
}

/** Relaxes limbs into a natural slumped ragdoll posture after a fatal vehicle strike. */
export function poseDeadHumanRagdoll(bones: CalibratedHumanSkeleton, variant = 0): void {
  const side = variant % 2 === 0 ? 1 : -1;
  poseCalibratedBone(bones.spine, 0.16, side * 0.12, side * 0.18);
  poseCalibratedBone(bones.head, 0.28, -side * 0.24, side * 0.36);
  aimCalibratedLimb(bones.leftArm, bones.modelRoot, 0.45, -0.78, 0.25, 0, 0.4, 1, 0, 0, 1);
  aimCalibratedLimb(bones.leftForeArm, bones.modelRoot, 0.35, -0.62, 0.65, 0, 0.4, 1, 0, 0, 1);
  aimCalibratedLimb(bones.rightArm, bones.modelRoot, -0.48, -0.75, 0.32, 0, 0.4, 1, 0, 0, 1);
  aimCalibratedLimb(bones.rightForeArm, bones.modelRoot, -0.32, -0.58, 0.68, 0, 0.4, 1, 0, 0, 1);
  poseCalibratedBone(bones.leftUpLeg, -0.24, 0.14, side * 0.12);
  poseCalibratedBone(bones.leftLeg, 0.55);
  poseCalibratedBone(bones.rightUpLeg, -0.14, -0.18, -side * 0.1);
  poseCalibratedBone(bones.rightLeg, 0.38);
}

export interface ZombieAnimParams {
  /** Measured ground travel in metres per second and vertical leap velocity. */
  groundSpeed?: number;
  verticalSpeed?: number;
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
  /** Seconds elapsed since knockback impact (0 = instantaneous chest whip). */
  ragdollElapsed?: number;
  /** 0 = airborne limb flail, 1 = settled limp collapse on asphalt. */
  ragdollCollapse?: number;
  /** 0..1 non-lethal bullet/shock upper-body hit-stagger impulse. */
  hitFlinch?: number;
  /** Lateral direction (-1 or 1) of upper-body hit-stagger whip. */
  hitSide?: number;
  /** Skips jaw morph-target updates at medium/far distance. */
  skipFineDetail?: boolean;
  /** Signed yaw (-0.85..+0.85 rad) from body heading toward prey so head & eyes lock on first. */
  headTrackYaw?: number;
  /** Signed pitch (-0.4..+0.5 rad) looking up/down toward prey. */
  headTrackPitch?: number;
  /** -1..+1 centripetal turn bank into corners (+ = banking left, - = banking right). */
  turnBank?: number;
  /** 0..1 proximity hunger reach when closing within ~9m -> 2m of prey. */
  hungerReach?: number;
  /** 0..1 hands-to-knees scramble push-up recovery at the end of a non-lethal knockdown. */
  getUpBlend?: number;
  /** 0..1 unaggroed lurking/sniffing/looking-around pause blend. */
  lurkLookBlend?: number;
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
  const seed = p.seedId;
  const arch = rig.archetype ?? 'sprinter';
  const limpSide = seed % 2 === 0 ? 1 : -1;
  const personality = Math.abs(seed) % 4; // 0 = ankle-limper, 1 = feral sprinter, 2 = neck-twitcher, 3 = heavy lurcher
  const neckCant =
    (((seed % 5) - 2) * 0.11 + limpSide * 0.14) * (personality === 2 ? 1.32 : 1.0);

  // Multi-frequency organic nervous tremors + sudden jerky head ticks (zero robotic symmetry)
  const twitchFreq = personality === 2 ? 7.1 : 5.5;
  const twitchGate = Math.sin(p.time * twitchFreq + seed * 3.7) * Math.cos(p.time * 2.3 - seed);
  const twitch =
    twitchGate > 0.70
      ? Math.sin(p.time * 40.0 + seed) * (personality === 2 ? 0.21 : 0.14)
      : Math.sin(p.time * 12.5 + seed) * 0.022;
  const breath = Math.sin(p.time * 3.6 + seed * 1.9);
  const weightSway = Math.sin(p.time * 1.55 + seed * 2.3);
  const s = Math.sin(p.phase);
  const c = Math.cos(p.phase);
  const spd = THREE.MathUtils.clamp(p.speedRatio, 0, 1);
  const trackYaw = THREE.MathUtils.clamp(p.headTrackYaw ?? 0, -0.85, 0.85);
  const trackPitch = THREE.MathUtils.clamp(p.headTrackPitch ?? 0, -0.40, 0.50);
  const turnBank = THREE.MathUtils.clamp(p.turnBank ?? 0, -1, 1);
  const hunger = THREE.MathUtils.clamp(p.hungerReach ?? 0, 0, 1);
  const getUp = THREE.MathUtils.clamp(p.getUpBlend ?? 0, 0, 1);
  const lurk = THREE.MathUtils.clamp(p.lurkLookBlend ?? 0, 0, 1);

  const setJawOpen = (amount: number): void => {
    if (p.skipFineDetail || !rig.jawMeshes) return;
    const clamped = THREE.MathUtils.clamp(amount, 0, 1);
    for (const jm of rig.jawMeshes) {
      if (jm.morphTargetInfluences && jm.morphTargetInfluences.length > 0) {
        jm.morphTargetInfluences[0] = clamped;
      }
    }
  };

  if (p.isRagdolling && !p.isLeaping) {
    const collapse = THREE.MathUtils.clamp(p.ragdollCollapse ?? 0, 0, 1);
    const whipEnv = Math.exp(-Math.max(0, (p.ragdollElapsed ?? 0) - 0.08) * 1.4);
    const flail = Math.sin(p.time * 16 + seed) * (1 - collapse * 0.92);
    const side = seed % 2 === 0 ? 1 : -1;
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    poseCalibratedBone(b.hips, -0.14 * (1 - collapse), flail * 0.08, flail * 0.16);
    poseCalibratedBone(b.spineLower, THREE.MathUtils.lerp(-0.24 * whipEnv, 0.04, collapse), 0, flail * 0.11);
    poseCalibratedBone(b.spine, THREE.MathUtils.lerp(-0.38 - 0.18 * whipEnv, 0.08, collapse), flail * 0.1, flail * 0.2 + side * 0.12 * collapse);
    poseCalibratedBone(b.chest, THREE.MathUtils.lerp(-0.24 * whipEnv, 0.06, collapse), 0, -flail * 0.14);
    poseCalibratedBone(b.neck, THREE.MathUtils.lerp(-0.28, 0.1, collapse), 0, 0);
    poseCalibratedBone(b.head, THREE.MathUtils.lerp(-0.48 - 0.16 * whipEnv, 0.18, collapse), neckCant, -flail * 0.24 + side * 0.22 * collapse);
    poseCalibratedBone(b.leftShoulder, -0.12 * (1 - collapse), 0.24);
    poseCalibratedBone(b.rightShoulder, -0.12 * (1 - collapse), -0.24);
    aimCalibratedLimb(b.leftArm, b.modelRoot, 0.42 + 0.18 * (1 - collapse), THREE.MathUtils.lerp(0.62 - flail * 0.26, -0.35, collapse), THREE.MathUtils.lerp(0.62, 0.22, collapse), 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.rightArm, b.modelRoot, -0.42 - 0.18 * (1 - collapse), THREE.MathUtils.lerp(0.62 + flail * 0.26, -0.35, collapse), THREE.MathUtils.lerp(0.62, 0.26, collapse), 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.leftForeArm, b.modelRoot, 0.28, THREE.MathUtils.lerp(0.84 - flail * 0.18, -0.18, collapse), THREE.MathUtils.lerp(0.48, 0.44, collapse), 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.rightForeArm, b.modelRoot, -0.28, THREE.MathUtils.lerp(0.84 + flail * 0.18, -0.18, collapse), THREE.MathUtils.lerp(0.48, 0.48, collapse), 0, 0.3, 1, 0, 0, 1);
    poseCalibratedBone(b.leftHand, flail * 0.35);
    poseCalibratedBone(b.rightHand, -flail * 0.35);
    poseCalibratedBone(b.leftUpLeg, THREE.MathUtils.lerp(-0.52 + flail * 0.38, -0.14, collapse), 0.08, side * 0.12 * collapse);
    poseCalibratedBone(b.leftLeg, THREE.MathUtils.lerp(0.76, 0.26, collapse));
    poseCalibratedBone(b.leftFoot, THREE.MathUtils.lerp(0.32, 0.14, collapse));
    poseCalibratedBone(b.rightUpLeg, THREE.MathUtils.lerp(-0.24 - flail * 0.38, -0.06, collapse), -0.08, -side * 0.1 * collapse);
    poseCalibratedBone(b.rightLeg, THREE.MathUtils.lerp(0.62, 0.18, collapse));
    poseCalibratedBone(b.rightFoot, THREE.MathUtils.lerp(0.24, 0.12, collapse));
    setJawOpen(THREE.MathUtils.lerp(0.88, 0.35, collapse));
    return;
  }

  if (p.isLeaping) {
    rig.bodyPivot.position.set(0, 0.12, 0.14);
    rig.bodyPivot.rotation.set(0.38, 0, 0);
    poseCalibratedBone(b.hips, 0.18, 0, 0);
    poseCalibratedBone(b.spineLower, 0.22, 0, 0);
    poseCalibratedBone(b.spine, 0.34, 0, 0);
    poseCalibratedBone(b.chest, 0.18, 0, 0);
    poseCalibratedBone(b.neck, -0.24, 0, 0);
    poseCalibratedBone(b.head, -0.38, neckCant * 0.45, 0);
    poseCalibratedBone(b.leftShoulder, -0.22, -0.18);
    poseCalibratedBone(b.rightShoulder, -0.22, 0.18);
    aimCalibratedLimb(b.leftArm, b.modelRoot, 0.18, 0.22, 0.94, 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.rightArm, b.modelRoot, -0.18, 0.22, 0.94, 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.leftForeArm, b.modelRoot, 0.12, 0.34, 0.92, 0, 0.3, 1, 0, 0, 1);
    aimCalibratedLimb(b.rightForeArm, b.modelRoot, -0.12, 0.34, 0.92, 0, 0.3, 1, 0, 0, 1);
    poseCalibratedBone(b.leftHand, -0.22, 0, 0.18);
    poseCalibratedBone(b.rightHand, -0.22, 0, -0.18);
    poseCalibratedBone(b.leftUpLeg, -0.92);
    poseCalibratedBone(b.leftLeg, 1.42);
    poseCalibratedBone(b.leftFoot, 0.42);
    poseCalibratedBone(b.rightUpLeg, -0.58);
    poseCalibratedBone(b.rightLeg, 1.08);
    poseCalibratedBone(b.rightFoot, 0.36);
    setJawOpen(0.95);
    return;
  }

  // Unified C1-continuous zero-snap zombie biomechanics (moveBlend === 0 below 0.012 -> seamless shamble -> feral sprint)
  const isLeaper = arch === 'leaper';
  const isBrute = arch === 'brute';
  const isDragLimper = personality === 0 && !isBrute;
  const isFeralStalker = personality === 1 || isLeaper;
  const isHeavyLurcher = personality === 3 || isBrute;

  const moveBlend = THREE.MathUtils.smoothstep(spd, 0.012, 0.22);
  const idleWeight = 1 - moveBlend;
  const sprintBlend = THREE.MathUtils.smoothstep(spd, 0.38, 0.80) * moveBlend;
  const stride = THREE.MathUtils.lerp(0.46, 1.0, THREE.MathUtils.smoothstep(spd, 0.14, 0.62)) * moveBlend;
  const wristTremor = Math.sin(p.time * 4.5 + seed) * 0.06;

  const limpAmt = isBrute ? 0.07 : isDragLimper ? 0.30 : 0.16;
  const leftLimbScale = limpSide < 0 ? 1 - limpAmt * (1 - sprintBlend * 0.75) : 1.0;
  const rightLimbScale = limpSide > 0 ? 1 - limpAmt * (1 - sprintBlend * 0.75) : 1.0;

  // 1. Grounded Kinematic Pelvis & Body Pivot (negative crouch sink keeps bent-knee stance feet planted on asphalt!)
  const idleSink = -0.014 - Math.abs(weightSway) * 0.005 - lurk * 0.026;
  const crouchBaseSink = -(isLeaper ? 0.044 : isBrute ? 0.018 : isFeralStalker ? 0.034 : 0.024) - 0.016 * sprintBlend;
  const footStrikeDip = -Math.abs(c) * (isBrute ? 0.028 : 0.016);
  const limpSink = -Math.max(0, s * limpSide) * (isDragLimper ? 0.026 : 0.014) * (1 - sprintBlend);
  const sprintAirBounce = Math.max(0, Math.abs(s) - 0.56) * 0.046 * sprintBlend;
  const gaitY = crouchBaseSink + footStrikeDip + limpSink + sprintAirBounce;

  const lateralSwayIdle = weightSway * 0.018;
  const lateralSwayGait = s * (isHeavyLurcher ? 0.034 : 0.016) * stride;
  rig.bodyPivot.position.set(
    THREE.MathUtils.lerp(lateralSwayIdle, lateralSwayGait, moveBlend),
    THREE.MathUtils.lerp(idleSink, gaitY, moveBlend),
    hunger * 0.05 * moveBlend,
  );

  const idlePivotPitch = (isLeaper ? 0.08 : isBrute ? 0.03 : 0.05) + breath * 0.012 + lurk * 0.08;
  const gaitPivotPitch =
    THREE.MathUtils.lerp(
      isLeaper ? 0.07 : 0.035,
      isLeaper ? 0.14 : isBrute ? 0.06 : 0.095,
      sprintBlend,
    ) + hunger * 0.06;
  rig.bodyPivot.rotation.set(
    THREE.MathUtils.lerp(idlePivotPitch, gaitPivotPitch, moveBlend),
    THREE.MathUtils.lerp(weightSway * 0.028, 0, moveBlend),
    THREE.MathUtils.lerp(0, limpSide * 0.024 * (1 - sprintBlend), moveBlend) - turnBank * 0.13 * moveBlend,
  );

  // 2. Pelvis & 3-Segment Spine Chain (asymmetric hip hike, counter-twist, turn bank & sniffing lurk)
  const hipListGait = s * (isHeavyLurcher ? 0.056 : 0.036) + limpSide * (isDragLimper ? 0.042 : 0.024) * (1 - sprintBlend);
  poseCalibratedBone(
    b.hips,
    THREE.MathUtils.lerp(0.02, (isLeaper ? 0.05 : 0.025) * sprintBlend, moveBlend),
    THREE.MathUtils.lerp(weightSway * 0.035, hipListGait, moveBlend),
    THREE.MathUtils.lerp(-weightSway * 0.055, s * THREE.MathUtils.lerp(0.08, isLeaper ? 0.16 : 0.13, sprintBlend), moveBlend),
  );

  const gaitSpinePitch =
    THREE.MathUtils.lerp(
      isFeralStalker ? 0.20 : 0.14,
      isLeaper ? 0.30 : isBrute ? 0.18 : 0.24,
      sprintBlend,
    ) +
    Math.abs(s) * 0.026 +
    hunger * 0.10;
  const gaitSpineTwist = -s * THREE.MathUtils.lerp(0.12, isLeaper ? 0.24 : 0.20, sprintBlend);
  const shoulderRoll = s * (isHeavyLurcher ? 0.072 : 0.036) + turnBank * 0.07;

  poseCalibratedBone(
    b.spineLower,
    THREE.MathUtils.lerp(0.08 + breath * 0.028 + lurk * 0.07, gaitSpinePitch * 0.45, moveBlend),
    THREE.MathUtils.lerp(limpSide * 0.03, limpSide * 0.03 + turnBank * 0.04, moveBlend),
    THREE.MathUtils.lerp(weightSway * 0.04, gaitSpineTwist * 0.42 + trackYaw * 0.10, moveBlend),
  );
  poseCalibratedBone(
    b.spine,
    THREE.MathUtils.lerp(0.14 + breath * 0.036 + lurk * 0.10, gaitSpinePitch * 0.72, moveBlend),
    THREE.MathUtils.lerp(limpSide * 0.04, shoulderRoll, moveBlend),
    THREE.MathUtils.lerp(breath * 0.03 + trackYaw * 0.12, gaitSpineTwist * 0.76 + trackYaw * 0.16, moveBlend),
  );
  poseCalibratedBone(
    b.chest,
    THREE.MathUtils.lerp(0.08 + breath * 0.028 + lurk * 0.05, (isLeaper ? 0.10 : 0.07) + breath * 0.024 + hunger * 0.07, moveBlend),
    THREE.MathUtils.lerp(-weightSway * 0.03, -shoulderRoll * 0.65 + turnBank * 0.05, moveBlend),
    THREE.MathUtils.lerp(trackYaw * 0.14, gaitSpineTwist * 0.35 + trackYaw * 0.18, moveBlend),
  );

  // Clavicles lunge forward alternately as infected reach & claw, hunching uneven on twitchers
  const clavReach = s * THREE.MathUtils.lerp(0.06, 0.16, sprintBlend) * moveBlend;
  const twitchShrug = personality === 2 ? Math.max(0, twitch) * 0.25 : 0;
  poseCalibratedBone(
    b.leftShoulder,
    -0.06 * (sprintBlend + hunger * 0.6),
    -0.04 * sprintBlend - twitchShrug,
    -clavReach - hunger * 0.10,
  );
  poseCalibratedBone(
    b.rightShoulder,
    -0.06 * (sprintBlend + hunger * 0.6),
    0.04 * sprintBlend + twitchShrug * 0.5,
    -clavReach - hunger * 0.10,
  );

  // 3. Prey-Locked Neck, Head & Eyes (head snaps onto target ahead of turning torso + sniffing scan when lurking)
  const lurkScanYaw = Math.sin(p.time * (0.95 + lurk * 0.85) + seed * 4.1) * (0.16 + lurk * 0.26);
  const lurkSniffPitch = lurk * (0.14 + Math.sin(p.time * 4.2 + seed) * 0.06);
  poseCalibratedBone(
    b.neck,
    THREE.MathUtils.lerp(-0.06 + breath * 0.02 + lurkSniffPitch * 0.5, -gaitSpinePitch * 0.52, moveBlend) - trackPitch * 0.32,
    neckCant * 0.28 + turnBank * 0.04,
    THREE.MathUtils.lerp(weightSway * 0.07 + lurkScanYaw * 0.35, -gaitSpineTwist * 0.35, moveBlend) + trackYaw * 0.36,
  );
  poseCalibratedBone(
    b.head,
    THREE.MathUtils.lerp(
      -0.12 - breath * 0.028 + lurkSniffPitch,
      THREE.MathUtils.lerp(-0.12, isLeaper ? -0.26 : -0.20, sprintBlend) - hunger * 0.08,
      moveBlend,
    ) -
      trackPitch * 0.62 +
      twitch * 0.44,
    neckCant * 0.74 + c * 0.045 * moveBlend + twitch * 0.28,
    THREE.MathUtils.lerp(lurkScanYaw, -gaitSpineTwist * 0.45, moveBlend) + trackYaw * 0.58 + twitch * 0.26,
  );
  if (!p.skipFineDetail && (b.leftEye || b.rightEye)) {
    const eyeYaw = THREE.MathUtils.clamp(trackYaw * 0.36 + twitch * 0.2, -0.34, 0.34);
    const eyePitch = THREE.MathUtils.clamp(-trackPitch * 0.28, -0.24, 0.24);
    poseCalibratedBone(b.leftEye, eyePitch, 0, eyeYaw);
    poseCalibratedBone(b.rightEye, eyePitch, 0, eyeYaw);
  }

  // 4. Unified Arms & Hands: relaxed lurking dangle -> asymmetric shamble -> feral sprinting/hunger throat-reach!
  const elbowSpread = isFeralStalker ? 0.23 : isHeavyLurcher ? 0.20 : 0.15;
  for (let armIdx = 0; armIdx < 2; armIdx++) {
    const isLeft = armIdx === 0;
    const sgn = isLeft ? 1 : -1;
    const idleSw = (isLeft ? weightSway : breath) * 0.085;
    // Drag-limpers dangle one crippled arm lower while reaching asymmetrically with the opposite claw
    const crippledArm = isDragLimper && ((isLeft && limpSide < 0) || (!isLeft && limpSide > 0));
    const asymDrop = crippledArm ? 0.18 * (1 - sprintBlend) : 0;

    const idleUx = sgn * 0.18;
    const idleUy = (isFeralStalker && !isLeft ? -0.74 : -0.90) + idleSw * 0.28 - lurk * 0.05;
    const idleUz = (isFeralStalker && !isLeft ? 0.56 : 0.30) + idleSw + lurk * 0.14;
    const idleFx = sgn * 0.04;
    const idleFy = (isFeralStalker && !isLeft ? -0.40 : -0.74) + idleSw * 0.22 + lurk * 0.18;
    const idleFz = (isFeralStalker && !isLeft ? 0.86 : 0.60) + idleSw * 0.2;

    const armSwing = isLeft ? -s : s;
    const fwdDrive = Math.max(0, armSwing);
    const backDrive = Math.max(0, -armSwing);
    // Counter-flare outside arm when banking hard into a corner
    const bankFlare = Math.max(0, sgn * turnBank) * 0.14 * moveBlend;

    const gaitUx = sgn * (THREE.MathUtils.lerp(0.17, elbowSpread, sprintBlend) + bankFlare);
    const gaitUy =
      -THREE.MathUtils.lerp(0.84 + asymDrop, isFeralStalker ? 0.40 : 0.50, sprintBlend) +
      fwdDrive * 0.24 * sprintBlend;
    const gaitUz =
      THREE.MathUtils.lerp(0.30 - asymDrop * 0.6, 0.58, sprintBlend) +
      armSwing * THREE.MathUtils.lerp(0.32 * stride, 0.50, sprintBlend);

    const gaitFx = sgn * THREE.MathUtils.lerp(0.04, -0.09 * fwdDrive, sprintBlend);
    const gaitFy = THREE.MathUtils.lerp(
      -0.48 - asymDrop,
      0.16 + 0.34 * fwdDrive - 0.36 * backDrive,
      sprintBlend,
    );
    const gaitFz = THREE.MathUtils.lerp(0.70, 0.94 - 0.16 * backDrive, sprintBlend);

    // Proximity hunger reach: stretch both clawed hands forward toward prey as zombie closes within ~9m!
    const reachWeight = hunger * (crippledArm ? 0.55 : 0.88);
    const reachWave = Math.sin(p.phase + (isLeft ? 0 : 2.2)) * 0.10 * hunger;
    const uX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleUx, gaitUx, moveBlend), sgn * 0.17, reachWeight * 0.6);
    const uY = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleUy, gaitUy, moveBlend), -0.18 + reachWave, reachWeight);
    const uZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleUz, gaitUz, moveBlend), 0.92, reachWeight);
    const fX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleFx, gaitFx, moveBlend), sgn * -0.05, reachWeight * 0.7);
    const fY = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleFy, gaitFy, moveBlend), 0.14 + reachWave, reachWeight);
    const fZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleFz, gaitFz, moveBlend), 0.96, reachWeight);

    aimCalibratedLimb(isLeft ? b.leftArm : b.rightArm, b.modelRoot, uX, uY, uZ, 0, 0.38, 1, 0, 0, 1);
    aimCalibratedLimb(isLeft ? b.leftForeArm : b.rightForeArm, b.modelRoot, fX, fY, fZ, 0, 0.38, 1, 0, 0, 1);
  }

  const lRake = (Math.max(0, -s) * 0.24 * sprintBlend + hunger * 0.22) * moveBlend;
  const rRake = (Math.max(0, s) * 0.24 * sprintBlend + hunger * 0.22) * moveBlend;
  poseCalibratedBone(b.leftHand, -0.14 - lRake + wristTremor * 0.65, 0, 0.09);
  poseCalibratedBone(b.rightHand, -0.14 - rRake - wristTremor * 0.65, 0, -0.09);

  // 5. Unified Legs, Ankles & Metatarsal Toe Push-Off (zero snap from standing weight-shift -> dragging shamble -> sprint)
  const legShift = weightSway * 0.03;
  const thighCenter = THREE.MathUtils.lerp(0.04, isLeaper ? 0.20 : 0.15, sprintBlend);
  const thighAmp = THREE.MathUtils.lerp(0.34 * stride, isLeaper ? 0.60 : isBrute ? 0.50 : 0.55, sprintBlend);
  const kneeSwing = THREE.MathUtils.lerp(0.80 * stride, isLeaper ? 1.50 : 1.40, sprintBlend);
  const kneeStance = THREE.MathUtils.lerp(0.10, isLeaper ? 0.26 : 0.22, sprintBlend);
  const toeOff = -Math.PI / 2;
  const strike = THREE.MathUtils.lerp(Math.PI / 2 + 0.1, 2.25, sprintBlend);
  const swingLen = strike - toeOff;
  const stanceLen = Math.PI * 2 - swingLen;

  for (let side = 0; side < 2; side++) {
    const left = side === 0;
    const isLimpingLeg = (left && limpSide < 0) || (!left && limpSide > 0);
    const limbScale = left ? leftLimbScale : rightLimbScale;
    const legPhase = left ? p.phase : p.phase + Math.PI;
    const u = Math.atan2(Math.sin(legPhase), Math.cos(legPhase));
    const gaitThigh = -(thighCenter + thighAmp * Math.sin(legPhase)) * limbScale;
    let gaitKnee = (0.06 + 0.05 * sprintBlend) + (isLimpingLeg ? 0.10 * (1 - sprintBlend) : 0);
    let gaitAnkle = 0;
    const t = (u - toeOff) / swingLen;
    if (t >= 0 && t <= 1) {
      gaitKnee += kneeSwing * Math.pow(Math.sin(Math.PI * t), 1.2) * limbScale;
      gaitAnkle =
        t < 0.4
          ? (1 - t / 0.4) * 0.24 * spd
          : -Math.sin(((t - 0.4) / 0.6) * Math.PI) * 0.18 * spd;
      if (isLimpingLeg) gaitAnkle += (isDragLimper ? 0.28 : 0.18) * (1 - sprintBlend);
    } else {
      const sinceStrike = u > strike ? u - strike : u - strike + Math.PI * 2;
      const stNorm = Math.min(1, sinceStrike / stanceLen);
      gaitKnee += kneeStance * Math.sin(Math.PI * stNorm);
      gaitAnkle = stNorm > 0.6 ? ((stNorm - 0.6) / 0.4) * 0.26 * spd : 0;
    }

    const idleThigh = (left ? -0.11 + legShift : -0.06 - legShift) - lurk * 0.08;
    const idleKnee = (left ? 0.19 - legShift * 0.5 : 0.14 + legShift * 0.5) + lurk * 0.16;
    const idleAnkle = left ? -0.05 + legShift * 0.3 : -0.04 - legShift * 0.3;
    const stanceSpread = (left ? 1 : -1) * (isHeavyLurcher ? 0.055 : isLeaper ? 0.065 : 0.036);

    const finalAnkle = THREE.MathUtils.lerp(idleAnkle, gaitAnkle, moveBlend);
    poseCalibratedBone(
      left ? b.leftUpLeg : b.rightUpLeg,
      THREE.MathUtils.lerp(idleThigh, gaitThigh, moveBlend),
      stanceSpread,
      (left ? 0.03 : -0.03) * idleWeight,
    );
    poseCalibratedBone(
      left ? b.leftLeg : b.rightLeg,
      THREE.MathUtils.lerp(idleKnee, gaitKnee, moveBlend),
    );
    poseCalibratedBone(left ? b.leftFoot : b.rightFoot, finalAnkle);
    poseCalibratedBone(left ? b.leftToe : b.rightToe, -Math.max(0, finalAnkle) * 0.82 * moveBlend);
  }

  // 5b. Visceral Hands-on-Pavement Scramble Get-Up Recovery after surviving a knockdown
  if (getUp > 0.01) {
    rig.bodyPivot.position.y = THREE.MathUtils.lerp(rig.bodyPivot.position.y, -0.32, getUp);
    rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(rig.bodyPivot.rotation.x, 0.26, getUp);
    blendPoseCalibratedBone(b.spineLower, 0.24, 0, limpSide * 0.12, getUp * 0.9);
    blendPoseCalibratedBone(b.spine, 0.38, limpSide * 0.08, -limpSide * 0.16, getUp * 0.92);
    blendPoseCalibratedBone(b.chest, 0.22, 0, 0, getUp * 0.9);
    blendPoseCalibratedBone(b.head, -0.44, neckCant * 0.5, trackYaw * 0.5, getUp * 0.92);
    blendPoseCalibratedBone(b.leftUpLeg, -1.05, 0.08, 0, getUp * 0.92);
    blendPoseCalibratedBone(b.leftLeg, 1.38, 0, 0, getUp * 0.92);
    blendPoseCalibratedBone(b.rightUpLeg, -0.68, -0.08, 0, getUp * 0.92);
    blendPoseCalibratedBone(b.rightLeg, 1.12, 0, 0, getUp * 0.92);
    // Push off the asphalt with one arm while reaching forward with the other
    slerpCalibratedLimb(b.rightArm, b.modelRoot, -0.22, -0.88, 0.34, 0, 0.35, 1, 0, 0, 1, getUp * 0.9);
    slerpCalibratedLimb(b.rightForeArm, b.modelRoot, -0.10, -0.92, 0.26, 0, 0.35, 1, 0, 0, 1, getUp * 0.9);
    slerpCalibratedLimb(b.leftArm, b.modelRoot, 0.24, -0.45, 0.72, 0, 0.35, 1, 0, 0, 1, getUp * 0.85);
    slerpCalibratedLimb(b.leftForeArm, b.modelRoot, 0.08, -0.18, 0.90, 0, 0.35, 1, 0, 0, 1, getUp * 0.85);
  }

  setJawOpen(
    THREE.MathUtils.lerp(
      0.20 + 0.12 * Math.max(0, breath) + lurk * 0.14,
      THREE.MathUtils.lerp(0.24, 0.68, sprintBlend) + Math.max(0, s) * 0.14,
      moveBlend,
    ) +
      hunger * 0.24 +
      (twitchGate > 0.70 ? 0.24 : 0),
  );

  // Upper-Body Visceral Clawing & Biting Lunge Overlay
  if (p.clawProgress > 0.001) {
    const t = p.clawProgress;
    const windup = t < 0.28 ? THREE.MathUtils.smoothstep(t, 0, 0.28) : 0;
    const slash =
      t >= 0.28 && t < 0.65
        ? THREE.MathUtils.smoothstep(t, 0.28, 0.52)
        : t >= 0.65
          ? 1.0
          : 0;
    const fade = t < 0.65 ? 1.0 : 1.0 - THREE.MathUtils.smoothstep(t, 0.65, 1.0);

    rig.bodyPivot.position.z += (slash * 0.28 - windup * 0.1) * fade;
    setJawOpen(THREE.MathUtils.lerp(0.38, 0.96, slash) * fade + 0.25 * (1 - fade));

    if (p.clawVariant === 0) {
      const spPitch = THREE.MathUtils.lerp(0.14, 0.44, slash) - windup * 0.16;
      const spYaw = THREE.MathUtils.lerp(-0.38 * windup, 0.42, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.18 * (1 - fade), -0.06 * slash * fade, spYaw * fade);
      poseCalibratedBone(b.chest, 0.12 * slash * fade, 0, spYaw * 0.35 * fade);
      poseCalibratedBone(b.head, (-0.28 + 0.16 * slash) * fade, neckCant, -spYaw * 0.3 * fade);
      poseCalibratedBone(b.rightShoulder, (-0.2 * windup + 0.14 * slash) * fade, 0, -spYaw * 0.25 * fade);
      slerpCalibratedLimb(b.rightArm, b.modelRoot, -0.14 - 0.12 * windup, THREE.MathUtils.lerp(0.65, -0.45, slash), THREE.MathUtils.lerp(0.45, 0.85, slash), 0, 0.4, 1, 0, 0, 1, fade);
      slerpCalibratedLimb(b.rightForeArm, b.modelRoot, -0.05, THREE.MathUtils.lerp(0.55, -0.28, slash), THREE.MathUtils.lerp(0.65, 0.92, slash), 0, 0.4, 1, 0, 0, 1, fade);
      poseCalibratedBone(b.rightHand, -0.28 * slash * fade);
      slerpCalibratedLimb(b.leftArm, b.modelRoot, 0.20, -0.65, 0.55, 0, 0.3, 1, 0, 0, 1, fade * 0.65);
      slerpCalibratedLimb(b.leftForeArm, b.modelRoot, 0.08, -0.25, 0.88, 0, 0.3, 1, 0, 0, 1, fade * 0.65);
    } else if (p.clawVariant === 1) {
      const spPitch = THREE.MathUtils.lerp(0.16, 0.42, slash);
      const spYaw = THREE.MathUtils.lerp(0.38 * windup, -0.44, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.18 * (1 - fade), 0.06 * slash * fade, spYaw * fade);
      poseCalibratedBone(b.chest, 0.12 * slash * fade, 0, spYaw * 0.35 * fade);
      poseCalibratedBone(b.head, -0.26 * fade, -neckCant, -spYaw * 0.3 * fade);
      poseCalibratedBone(b.leftShoulder, (-0.2 * windup + 0.14 * slash) * fade, 0, -spYaw * 0.25 * fade);
      slerpCalibratedLimb(b.leftArm, b.modelRoot, 0.14 + 0.12 * windup, THREE.MathUtils.lerp(0.55, -0.40, slash), THREE.MathUtils.lerp(0.50, 0.88, slash), 0, 0.4, 1, 0, 0, 1, fade);
      slerpCalibratedLimb(b.leftForeArm, b.modelRoot, 0.05, THREE.MathUtils.lerp(0.45, -0.25, slash), THREE.MathUtils.lerp(0.68, 0.94, slash), 0, 0.4, 1, 0, 0, 1, fade);
      poseCalibratedBone(b.leftHand, -0.28 * slash * fade);
      slerpCalibratedLimb(b.rightArm, b.modelRoot, -0.20, -0.65, 0.55, 0, 0.3, 1, 0, 0, 1, fade * 0.65);
      slerpCalibratedLimb(b.rightForeArm, b.modelRoot, -0.08, -0.25, 0.88, 0, 0.3, 1, 0, 0, 1, fade * 0.65);
    } else {
      const spPitch = THREE.MathUtils.lerp(-0.08 * windup, 0.48, slash);
      poseCalibratedBone(b.spine, spPitch * fade + 0.20 * (1 - fade), 0, 0);
      poseCalibratedBone(b.chest, 0.14 * slash * fade, 0, 0);
      poseCalibratedBone(b.head, (-0.34 + 0.2 * slash) * fade, neckCant * 0.45, 0);
      const armY = THREE.MathUtils.lerp(0.62, -0.42, slash);
      const armZ = THREE.MathUtils.lerp(0.52, 0.86, slash);
      slerpCalibratedLimb(b.leftArm, b.modelRoot, 0.16, armY, armZ, 0, 0.4, 1, 0, 0, 1, fade);
      slerpCalibratedLimb(b.rightArm, b.modelRoot, -0.16, armY, armZ, 0, 0.4, 1, 0, 0, 1, fade);
      slerpCalibratedLimb(b.leftForeArm, b.modelRoot, 0.06, armY * 0.6, 0.92, 0, 0.4, 1, 0, 0, 1, fade);
      slerpCalibratedLimb(b.rightForeArm, b.modelRoot, -0.06, armY * 0.6, 0.92, 0, 0.4, 1, 0, 0, 1, fade);
      poseCalibratedBone(b.leftHand, -0.26 * slash * fade);
      poseCalibratedBone(b.rightHand, -0.26 * slash * fade);
    }
  }

  // Non-lethal bullet / shock upper-body hit-flinch recoil while legs keep churning forward
  const flinch = THREE.MathUtils.clamp(p.hitFlinch ?? 0, 0, 1);
  if (flinch > 0.01) {
    const fSide = p.hitSide ?? limpSide;
    blendPoseCalibratedBone(b.spine, -0.18 * flinch, fSide * 0.14 * flinch, fSide * 0.28 * flinch, flinch * 0.85);
    blendPoseCalibratedBone(b.chest, -0.22 * flinch, fSide * 0.12 * flinch, fSide * 0.34 * flinch, flinch * 0.9);
    blendPoseCalibratedBone(b.head, -0.36 * flinch, neckCant + fSide * 0.22 * flinch, fSide * 0.32 * flinch, flinch * 0.92);
    setJawOpen(Math.max(0.88 * flinch, 0.3));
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
  // Optional per-vertex panel/layer id carried through (edges never span two layers)
  const layerAttr = geo.getAttribute('aLayer');
  const LA: number[] = [];
  for (let i = 0; i < vCount; i++) {
    P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    N.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    SI.push(si.getX(i), si.getY(i), si.getZ(i), si.getW(i));
    SW.push(sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i));
    if (layerAttr) LA.push(layerAttr.getX(i));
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
    if (layerAttr) LA.push(LA[a]);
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
  if (layerAttr) g.setAttribute('aLayer', new THREE.Float32BufferAttribute(LA, 1));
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
         float apexSq(float x) { return x * x; }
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
         float browBand = exp(-apexSq((cp.y - browCenterY) * 205.0)) * inBrowX * frontMask;
         float browHair = 0.72 + 0.28 * sin(cp.x * 1500.0 + cp.y * 520.0);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.04, 0.05) * browHair, browBand * 0.96);

         // 4. Intense vertical "11" glabellar warrior scowl furrow between eyebrows (like apex_hero.jpg)
         float scowl11 = exp(-apexSq((ax - 0.0065) * 350.0)) * smoothstep(1.733, 1.740, cp.y) * (1.0 - smoothstep(1.756, 1.764, cp.y)) * frontMask;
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
         float tZone = exp(-apexSq(vCranialPos.x * 22.0)) * smoothstep(1.69, 1.77, vCranialPos.y) * smoothstep(0.05, 0.11, vCranialPos.z);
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
         float scowlGradX = (abs(cpN.x) - 0.0065) * exp(-apexSq((abs(cpN.x) - 0.0065) * 350.0)) * sign(cpN.x) * 40.0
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

// ---------------------------------------------------------------------------------------------
// Form-fitting black bodysuit. The ReadyPlayerMe tuxedo meshes are re-fitted onto an analytic
// athletic body — torso cross-sections ∪ arm & leg capsules — in bind-pose mesh metres (+Y up,
// +Z front, +X = character left; the right side is mirrored). Tux accessories are discarded and
// every remaining layer collapses onto the same skin-tight surface, so it reads as one garment.
// ---------------------------------------------------------------------------------------------

const SUIT_SHOULDER = new THREE.Vector3(0.166, 1.503, -0.038);
const SUIT_ELBOW = new THREE.Vector3(0.31, 1.258, -0.06);
const SUIT_WRIST = new THREE.Vector3(0.45, 1.069, 0.031);
const SUIT_HIP = new THREE.Vector3(0.095, 1.024, 0.007);
const SUIT_KNEE = new THREE.Vector3(0.125, 0.567, 0.001);
const SUIT_ANKLE = new THREE.Vector3(0.152, 0.126, -0.042);
/** Jacket tails are trimmed to a clean hem here (hidden under the belt). */
const SUIT_HEM_Y = 1.05;
/** Pelvic floor / crotch height. */
const SUIT_TORSO_BOTTOM = 0.915;
/** The neck axis sits behind the torso centre. */
const SUIT_NECK_ZC = -0.02;
const SUIT_BLEND = 0.02;

// y, half-width, front depth, back depth, centre z, superellipse exponent
const SUIT_TORSO: number[][] = [
  [0.9, 0.148, 0.078, 0.1, 0.01, 2.2],
  [0.96, 0.154, 0.085, 0.108, 0.01, 2.2],
  [1.02, 0.152, 0.088, 0.1, 0.012, 2.3],
  [1.08, 0.142, 0.086, 0.092, 0.014, 2.4],
  [1.14, 0.136, 0.085, 0.09, 0.016, 2.4],
  [1.2, 0.14, 0.088, 0.093, 0.016, 2.5],
  [1.27, 0.151, 0.094, 0.098, 0.012, 2.6],
  [1.34, 0.162, 0.099, 0.103, 0.006, 2.6],
  [1.41, 0.168, 0.097, 0.107, -0.003, 2.5],
  [1.46, 0.166, 0.09, 0.107, -0.01, 2.4],
  [1.5, 0.155, 0.08, 0.1, -0.015, 2.3],
  [1.53, 0.12, 0.068, 0.088, -0.019, 2.2],
  [1.56, 0.08, 0.06, 0.072, -0.021, 2.0],
];

interface SuitLimb {
  pts: THREE.Vector3[];
  cum: number[];
  /** [arc length from the first point, radius] keys */
  radius: Array<[number, number]>;
}

function makeSuitLimb(pts: THREE.Vector3[], radius: Array<[number, number]>): SuitLimb {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, cum, radius };
}

function extendSuitAxis(from: THREE.Vector3, to: THREE.Vector3, dist: number): THREE.Vector3 {
  return to.clone().add(to.clone().sub(from).normalize().multiplyScalar(dist));
}

// Capsules start a little below the shoulder / hip joints so the deltoid & glute caps sit at anatomical
// height, and run past the wrist / ankle so sleeve & leg ends stay cylindrical into the glove / boot.
const SUIT_ARM = makeSuitLimb(
  [
    SUIT_SHOULDER.clone().lerp(SUIT_ELBOW, 0.03 / SUIT_SHOULDER.distanceTo(SUIT_ELBOW)),
    SUIT_ELBOW,
    SUIT_WRIST,
    extendSuitAxis(SUIT_ELBOW, SUIT_WRIST, 0.08),
  ],
  [
    [0, 0.047], [0.06, 0.046], [0.14, 0.043], [0.22, 0.038], [0.255, 0.036], [0.3, 0.039],
    [0.36, 0.037], [0.45, 0.031], [0.508, 0.029], [0.6, 0.029],
  ],
);
const SUIT_LEG = makeSuitLimb(
  [
    SUIT_HIP.clone().lerp(SUIT_KNEE, 0.06 / SUIT_HIP.distanceTo(SUIT_KNEE)),
    SUIT_KNEE,
    SUIT_ANKLE,
    extendSuitAxis(SUIT_KNEE, SUIT_ANKLE, 0.08),
  ],
  [
    [0, 0.08], [0.08, 0.077], [0.2, 0.068], [0.33, 0.055], [0.398, 0.048], [0.46, 0.05], [0.53, 0.051],
    [0.64, 0.043], [0.78, 0.035], [0.84, 0.034], [0.93, 0.034],
  ],
);

function suitCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
}

function sampleSuitCurve(keys: Array<[number, number]>, s: number): number {
  const n = keys.length;
  if (s <= keys[0][0]) return keys[0][1];
  if (s >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && s > keys[i + 1][0]) i++;
  const t = (s - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);
  return suitCatmullRom(keys[Math.max(0, i - 1)][1], keys[i][1], keys[i + 1][1], keys[Math.min(n - 1, i + 2)][1], t);
}

const _suitRow = new Float64Array(5);
/** Smoothly interpolated torso cross-section at height y: [half-width, front, back, centre z, exponent]. */
function sampleSuitTorso(y: number): Float64Array {
  const k = SUIT_TORSO;
  const n = k.length;
  const yc = THREE.MathUtils.clamp(y, k[0][0], k[n - 1][0]);
  let i = 0;
  while (i < n - 2 && yc > k[i + 1][0]) i++;
  const t = (yc - k[i][0]) / (k[i + 1][0] - k[i][0]);
  const r0 = k[Math.max(0, i - 1)];
  const r3 = k[Math.min(n - 1, i + 2)];
  for (let c = 1; c <= 5; c++) _suitRow[c - 1] = suitCatmullRom(r0[c], k[i][c], k[i + 1][c], r3[c], t);
  return _suitRow;
}

/** Projects p onto the torso (superellipse cross-sections with a flat pelvic floor); returns signed distance. */
function projectSuitTorso(p: THREE.Vector3, outP: THREE.Vector3, outN: THREE.Vector3): number {
  const row = sampleSuitTorso(p.y);
  const a = row[0];
  const zc = row[3];
  const e = row[4];
  const dz = p.z - zc;
  const rho = Math.hypot(p.x, dz);
  const ux = rho > 1e-6 ? p.x / rho : 0;
  const uz = rho > 1e-6 ? dz / rho : 1;
  const d = uz >= 0 ? row[1] : row[2];
  const R = Math.pow(Math.pow(Math.abs(ux) / a, e) + Math.pow(Math.abs(uz) / d, e), -1 / e);
  const radial = rho - R;
  const below = SUIT_TORSO_BOTTOM - p.y;
  if (below > radial) {
    const k = rho > R ? R / rho : 1;
    outP.set(p.x * k, SUIT_TORSO_BOTTOM, zc + dz * k);
    outN.set(0, -1, 0);
    return below;
  }
  const sx = ux * R;
  const sz = uz * R;
  outP.set(sx, p.y, zc + sz);
  outN.set(
    (Math.sign(sx) * Math.pow(Math.abs(sx) / a, e - 1)) / a,
    0,
    (Math.sign(sz) * Math.pow(Math.abs(sz) / d, e - 1)) / d,
  );
  if (outN.lengthSq() < 1e-12) outN.set(ux, 0, uz);
  outN.normalize();
  return radial;
}

const _suitSegA = new THREE.Vector3();
const _suitSegB = new THREE.Vector3();
const _suitBest = new THREE.Vector3();
/** Projects p onto a limb capsule chain (radius varies along the arc); returns signed distance. */
function projectSuitLimb(limb: SuitLimb, p: THREE.Vector3, outP: THREE.Vector3, outN: THREE.Vector3): number {
  let bestD2 = Infinity;
  let bestS = 0;
  for (let i = 0; i < limb.pts.length - 1; i++) {
    const a = limb.pts[i];
    _suitSegA.subVectors(limb.pts[i + 1], a);
    const len2 = _suitSegA.lengthSq();
    const t = THREE.MathUtils.clamp(_suitSegB.subVectors(p, a).dot(_suitSegA) / len2, 0, 1);
    _suitSegB.copy(a).addScaledVector(_suitSegA, t);
    const d2 = _suitSegB.distanceToSquared(p);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestS = limb.cum[i] + t * Math.sqrt(len2);
      _suitBest.copy(_suitSegB);
    }
  }
  const r = sampleSuitCurve(limb.radius, bestS);
  const dist = Math.sqrt(bestD2);
  if (dist > 1e-6) outN.subVectors(p, _suitBest).divideScalar(dist);
  else outN.set(1, 0, 0);
  outP.copy(_suitBest).addScaledVector(outN, r);
  return dist - r;
}

const _suitQ = new THREE.Vector3();
const _suitP = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _suitN = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _suitD = [0, 0, 0];
/** Fits a bind-pose point onto the smooth union of torso, arm & leg; returns its arm membership (0..1). */
function fitSuitPoint(x: number, y: number, z: number, outP: THREE.Vector3, outN: THREE.Vector3): number {
  const side = x < 0 ? -1 : 1;
  _suitQ.set(x * side, y, z);
  _suitD[0] = projectSuitTorso(_suitQ, _suitP[0], _suitN[0]);
  _suitD[1] = projectSuitLimb(SUIT_ARM, _suitQ, _suitP[1], _suitN[1]);
  _suitD[2] = projectSuitLimb(SUIT_LEG, _suitQ, _suitP[2], _suitN[2]);
  let i1 = 0;
  for (let k = 1; k < 3; k++) if (_suitD[k] < _suitD[i1]) i1 = k;
  let i2 = i1 === 0 ? 1 : 0;
  for (let k = 0; k < 3; k++) if (k !== i1 && _suitD[k] < _suitD[i2]) i2 = k;
  const h = THREE.MathUtils.clamp(0.5 + (0.5 * (_suitD[i2] - _suitD[i1])) / SUIT_BLEND, 0, 1);
  outP.copy(_suitP[i2]).lerp(_suitP[i1], h);
  outN.copy(_suitN[i2]).lerp(_suitN[i1], h);
  if (outN.lengthSq() < 1e-8) outN.copy(_suitN[i1]);
  outN.normalize();
  outP.x *= side;
  outN.x *= side;
  return (i1 === 1 ? h : 0) + (i2 === 1 ? 1 - h : 0);
}

const SUIT_NECK_BINS = 36;
const SUIT_NECK_Y0 = 1.5;
const SUIT_NECK_Y1 = 1.64;
const SUIT_NECK_ROWS = 36;

interface SuitNeck {
  /** Lowest edge of the head mesh (= the cowl's bottom lip) per angle bin, and its radius. */
  ringY: Float32Array;
  ringR: Float32Array;
  /** Neck-skin radius per (height row, angle bin); NaN where the head mesh doesn't reach. */
  skinR: Float32Array;
}

function suitBinOf(theta: number, bins: number): number {
  return Math.floor(((theta + Math.PI) / (Math.PI * 2)) * bins) % bins;
}

/** Linearly samples a circular table of angle bins. */
function sampleCircularBins(table: Float32Array, theta: number): number {
  const n = table.length;
  const u = ((theta + Math.PI) / (Math.PI * 2)) * n - 0.5;
  const i0 = Math.floor(u);
  const t = u - i0;
  const a = table[((i0 % n) + n) % n];
  const b = table[(((i0 + 1) % n) + n) % n];
  return a + (b - a) * t;
}

/** Fills empty angle bins by interpolating between the nearest populated neighbours. */
function fillCircularGaps(tables: Float32Array[], isEmpty: (i: number) => boolean): boolean {
  const n = tables[0].length;
  const full: number[] = [];
  for (let i = 0; i < n; i++) if (!isEmpty(i)) full.push(i);
  if (full.length === 0) return false;
  for (let i = 0; i < n; i++) {
    if (!isEmpty(i)) continue;
    let prev = full[full.length - 1] - n;
    let next = full[0] + n;
    for (const f of full) {
      if (f < i) prev = f;
      else {
        next = f;
        break;
      }
    }
    const t = (i - prev) / (next - prev);
    for (const table of tables) {
      const a = table[((prev % n) + n) % n];
      const b = table[next % n];
      table[i] = a + (b - a) * t;
    }
  }
  return true;
}

function buildSuitNeck(headGeo: THREE.BufferGeometry): SuitNeck | null {
  const index = headGeo.index;
  if (!index) return null;
  const pos = headGeo.attributes.position;
  const ids = new Map<string, number>();
  const canon = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = weldKeyAt(pos, i);
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    canon[i] = id;
  }
  const n = ids.size;
  const edgeUse = new Map<number, number>();
  for (let f = 0; f < index.count; f += 3) {
    for (let e = 0; e < 3; e++) {
      const a = canon[index.getX(f + e)];
      const b = canon[index.getX(f + ((e + 1) % 3))];
      if (a === b) continue;
      const key = a < b ? a * n + b : b * n + a;
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
    }
  }
  const onBorder = new Uint8Array(n);
  for (const [key, uses] of edgeUse) {
    if (uses === 1) {
      onBorder[Math.floor(key / n)] = 1;
      onBorder[key % n] = 1;
    }
  }
  const ringY = new Float32Array(SUIT_NECK_BINS).fill(Infinity);
  const ringR = new Float32Array(SUIT_NECK_BINS);
  for (let i = 0; i < pos.count; i++) {
    if (!onBorder[canon[i]]) continue;
    const y = pos.getY(i);
    const dz = pos.getZ(i) - SUIT_NECK_ZC;
    const r = Math.hypot(pos.getX(i), dz);
    if (y > 1.6 || r > 0.13) continue;
    const bin = suitBinOf(Math.atan2(pos.getX(i), dz), SUIT_NECK_BINS);
    if (y < ringY[bin]) {
      ringY[bin] = y;
      ringR[bin] = r;
    }
  }
  if (!fillCircularGaps([ringY, ringR], (i) => !Number.isFinite(ringY[i]))) return null;

  // Tabulate the neck-skin radius once, raycasting only the neck band's triangles.
  const band: number[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f);
    const b = index.getX(f + 1);
    const c = index.getX(f + 2);
    const lo = Math.min(pos.getY(a), pos.getY(b), pos.getY(c));
    const hi = Math.max(pos.getY(a), pos.getY(b), pos.getY(c));
    if (hi >= SUIT_NECK_Y0 - 0.01 && lo <= SUIT_NECK_Y1 + 0.01) band.push(a, b, c);
  }
  const probeGeo = new THREE.BufferGeometry();
  probeGeo.setAttribute('position', pos);
  probeGeo.setIndex(band);
  const probe = new THREE.Mesh(probeGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  probe.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  ray.far = 0.3;
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const skinR = new Float32Array(SUIT_NECK_ROWS * SUIT_NECK_BINS);
  for (let row = 0; row < SUIT_NECK_ROWS; row++) {
    const y = SUIT_NECK_Y0 + (row / (SUIT_NECK_ROWS - 1)) * (SUIT_NECK_Y1 - SUIT_NECK_Y0);
    for (let bin = 0; bin < SUIT_NECK_BINS; bin++) {
      const theta = -Math.PI + ((bin + 0.5) / SUIT_NECK_BINS) * Math.PI * 2;
      ray.set(origin.set(0, y, SUIT_NECK_ZC), dir.set(Math.sin(theta), 0, Math.cos(theta)));
      const hits = ray.intersectObject(probe, false);
      skinR[row * SUIT_NECK_BINS + bin] = hits.length ? hits[hits.length - 1].distance : NaN;
    }
  }
  return { ringY, ringR, skinR };
}

function sampleSuitNeckRow(table: Float32Array, row: number, theta: number): number {
  const n = SUIT_NECK_BINS;
  const u = ((theta + Math.PI) / (Math.PI * 2)) * n - 0.5;
  const i0 = Math.floor(u);
  const a = table[row * n + (((i0 % n) + n) % n)];
  const b = table[row * n + ((((i0 + 1) % n) + n) % n)];
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  return a + (b - a) * (u - i0);
}

/** Neck-skin radius at height y along angle theta (bilinear over the table), or null outside it. */
function probeSuitNeck(neck: SuitNeck, y: number, theta: number): number | null {
  const fr = ((y - SUIT_NECK_Y0) / (SUIT_NECK_Y1 - SUIT_NECK_Y0)) * (SUIT_NECK_ROWS - 1);
  if (fr < 0 || fr > SUIT_NECK_ROWS - 1) return null;
  const r0 = Math.floor(fr);
  const r1 = Math.min(SUIT_NECK_ROWS - 1, r0 + 1);
  const a = sampleSuitNeckRow(neck.skinR, r0, theta);
  const b = sampleSuitNeckRow(neck.skinR, r1, theta);
  if (Number.isNaN(a)) return Number.isNaN(b) ? null : b;
  if (Number.isNaN(b)) return a;
  return a + (b - a) * (fr - r0);
}

/** Tucks the collar under the cowl: hugs the neck skin above the cowl lip and blends into it below. */
function fitSuitNeck(neck: SuitNeck, p: THREE.Vector3): void {
  const dz = p.z - SUIT_NECK_ZC;
  const rho = Math.hypot(p.x, dz);
  if (rho < 1e-6 || rho > 0.14) return;
  const theta = Math.atan2(p.x, dz);
  const ringY = sampleCircularBins(neck.ringY, theta);
  const ringR = sampleCircularBins(neck.ringR, theta);
  let r: number;
  if (p.y >= ringY) {
    r = Math.min(rho, (probeSuitNeck(neck, p.y, theta) ?? ringR) - 0.0025);
  } else {
    const ss = THREE.MathUtils.smoothstep;
    const w = ss(p.y, ringY - 0.045, ringY) * (1 - ss(rho, ringR + 0.02, ringR + 0.05));
    r = THREE.MathUtils.lerp(rho, ringR - 0.002, w);
  }
  p.x *= r / rho;
  p.z = SUIT_NECK_ZC + dz * (r / rho);
}

function copySuitAttribute(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  integer: boolean,
): THREE.BufferAttribute {
  const size = attr.itemSize;
  const out = integer ? new Uint16Array(attr.count * size) : new Float32Array(attr.count * size);
  const getters = [attr.getX, attr.getY, attr.getZ, attr.getW];
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < size; c++) out[i * size + c] = getters[c].call(attr, i);
  }
  return new THREE.BufferAttribute(out, size);
}

/**
 * Re-fits a tuxedo piece into a skin-tight bodysuit panel: keeps only the full-length garment shells
 * (drops bow tie, buttons, pocket square, cuffs, belt & loops), trims the coat tails, collapses every
 * layer onto the analytic body (inner layers a hair beneath), drops inward-facing linings and tucks
 * the collar under the cowl. Returns per-vertex arm membership for the muscle sculpt.
 */
function fitBodysuitGeometry(
  src: THREE.BufferGeometry,
  part: 'top' | 'bottom',
  neck: SuitNeck | null,
): { geometry: THREE.BufferGeometry; armWeight: Float32Array } {
  const ss = THREE.MathUtils.smoothstep;
  const srcPos = src.attributes.position;
  const index = src.index!;
  const srcCount = srcPos.count;

  // Connected shells over welded positions (union-find)
  const ids = new Map<string, number>();
  const canon = new Int32Array(srcCount);
  for (let i = 0; i < srcCount; i++) {
    const key = weldKeyAt(srcPos, i);
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    canon[i] = id;
  }
  const parent = Int32Array.from({ length: ids.size }, (_, i) => i);
  const find = (v: number): number => {
    let r = v;
    while (parent[r] !== r) {
      parent[r] = parent[parent[r]];
      r = parent[r];
    }
    return r;
  };
  for (let f = 0; f < index.count; f += 3) {
    const a = find(canon[index.getX(f)]);
    parent[find(canon[index.getX(f + 1)])] = a;
    parent[find(canon[index.getX(f + 2)])] = a;
  }
  const stats = new Map<number, { tris: number; minY: number; maxY: number }>();
  for (let f = 0; f < index.count; f += 3) {
    const root = find(canon[index.getX(f)]);
    let s = stats.get(root);
    if (!s) {
      s = { tris: 0, minY: Infinity, maxY: -Infinity };
      stats.set(root, s);
    }
    s.tris++;
    for (let k = 0; k < 3; k++) {
      const y = srcPos.getY(index.getX(f + k));
      s.minY = Math.min(s.minY, y);
      s.maxY = Math.max(s.maxY, y);
    }
  }
  const layerOf = new Map<number, number>();
  [...stats.entries()]
    .filter(([, s]) => s.maxY - s.minY > 0.15)
    .sort((p, q) => q[1].tris - p[1].tris)
    .forEach(([root], rank) => layerOf.set(root, rank));

  // Keep only the full-length garment panels and trim the coat tails, then subdivide so the sculpted
  // muscle forms stay smooth (new vertices are re-fitted onto the curved body below).
  const srcLayer = new Float32Array(srcCount).fill(-1);
  for (let i = 0; i < srcCount; i++) srcLayer[i] = layerOf.get(find(canon[i])) ?? -1;
  const keptSrc: number[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f);
    const b = index.getX(f + 1);
    const c = index.getX(f + 2);
    if (srcLayer[a] < 0 || srcLayer[b] < 0 || srcLayer[c] < 0) continue;
    if (
      part === 'top' &&
      Math.max(srcPos.getY(a), srcPos.getY(b), srcPos.getY(c)) < SUIT_HEM_Y - 0.004 &&
      Math.abs(srcPos.getX(a)) < 0.26
    ) {
      continue; // coat tails
    }
    keptSrc.push(a, b, c);
  }
  let base = new THREE.BufferGeometry();
  base.setAttribute('position', copySuitAttribute(srcPos, false));
  base.setAttribute('normal', copySuitAttribute(src.getAttribute('normal'), false));
  base.setAttribute('skinIndex', copySuitAttribute(src.getAttribute('skinIndex'), true));
  base.setAttribute('skinWeight', copySuitAttribute(src.getAttribute('skinWeight'), false));
  base.setAttribute('aLayer', new THREE.BufferAttribute(srcLayer, 1));
  base.setIndex(keptSrc);
  for (let level = 0; level < (part === 'top' ? 2 : 1); level++) base = subdivideSkinnedGeometry(base);

  const pos = base.attributes.position;
  const layerAttr = base.attributes.aLayer;
  const count = pos.count;
  const fitPos = new Float32Array(count * 3);
  const fitNrm = new Float32Array(count * 3);
  const armWeight = new Float32Array(count);
  const p = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = pos.getY(i);
    if (part === 'top') {
      if (y < SUIT_HEM_Y && Math.abs(x) < 0.26) y = SUIT_HEM_Y;
      if (neck && y > 1.47) {
        const dz = z - SUIT_NECK_ZC;
        if (Math.hypot(x, dz) < 0.14) y = Math.min(y, sampleCircularBins(neck.ringY, Math.atan2(x, dz)) + 0.012);
      }
    } else if (y < SUIT_TORSO_BOTTOM) {
      // Lift the baggy trouser crotch seam up to the pelvic floor
      y += (SUIT_TORSO_BOTTOM - y) * (1 - ss(Math.abs(x), 0.012, 0.05)) * ss(y, 0.78, 0.84);
    }
    armWeight[i] = fitSuitPoint(x, y, z, p, nrm);
    if (part === 'top' && neck && p.y > 1.46) fitSuitNeck(neck, p);
    p.toArray(fitPos, i * 3);
    nrm.toArray(fitNrm, i * 3);
  }

  const baseIndex = base.index!;
  const kept: number[] = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (let f = 0; f < baseIndex.count; f += 3) {
    const a = baseIndex.getX(f);
    const b = baseIndex.getX(f + 1);
    const c = baseIndex.getX(f + 2);
    va.fromArray(fitPos, a * 3);
    vb.fromArray(fitPos, b * 3).sub(va);
    vc.fromArray(fitPos, c * 3).sub(va);
    vb.cross(vc);
    if (vb.lengthSq() < 1e-16) continue;
    const ox = fitNrm[a * 3] + fitNrm[b * 3] + fitNrm[c * 3];
    const oy = fitNrm[a * 3 + 1] + fitNrm[b * 3 + 1] + fitNrm[c * 3 + 1];
    const oz = fitNrm[a * 3 + 2] + fitNrm[b * 3 + 2] + fitNrm[c * 3 + 2];
    if (vb.x * ox + vb.y * oy + vb.z * oz <= 0) continue; // inward-facing lining / folded-under layer
    kept.push(a, b, c);
  }

  // Inner layers sit a hair beneath the outer panel; trousers tuck under the jacket hem.
  const outPos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const L = layerAttr.getX(i);
    let off = L > 0 ? -0.0012 * L : 0;
    if (part === 'bottom') off -= 0.0016 * ss(fitPos[i * 3 + 1], 0.995, 1.025);
    for (let c = 0; c < 3; c++) outPos[i * 3 + c] = fitPos[i * 3 + c] + fitNrm[i * 3 + c] * off;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('skinIndex', base.attributes.skinIndex);
  geo.setAttribute('skinWeight', base.attributes.skinWeight);
  geo.setIndex(kept);
  taubinSmoothWelded(geo, 1);
  // The body's own surface normal (identical for every layer) drives the muscle push, so stacked
  // panels stay parallel; the sculpt recomputes shading normals afterwards.
  geo.setAttribute('normal', new THREE.BufferAttribute(fitNrm, 3));
  return { geometry: geo, armWeight };
}

/** Drops the bare-ankle skin strip that sat between the trouser hem and the shoe (now inside suit & boot). */
function dropSuitAnkleSkin(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.clone();
  const pos = geo.attributes.position;
  const index = geo.index;
  if (!index) return geo;
  const kept: number[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f);
    const b = index.getX(f + 1);
    const c = index.getX(f + 2);
    if (Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) < 0.4) continue;
    kept.push(a, b, c);
  }
  geo.setIndex(kept);
  return geo;
}

/** Skin-tight black compression suit: near-black, low-reflectance fabric; muscle relief comes from the shader. */
function createBlackBodysuitMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0b0d,
    roughness: 0.56,
    metalness: 0.0,
    specularIntensity: 0.55,
  });
  attachMuscleDefinitionShader(mat);
  return mat;
}

/** Black tactical leather gloves (keeps the hand normal map for knuckle & finger detail). */
function createBlackGloveMaterial(orig: THREE.MeshStandardMaterial | null): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0x0c0d0f,
    normalMap: orig?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.5,
    metalness: 0.0,
    specularIntensity: 0.6,
    clearcoat: 0.2,
    clearcoatRoughness: 0.45,
  });
}

/** Tactical belt band sized to the fitted suit's waist (+7 mm), expressed in the hips bone's space. */
function buildSuitBelt(
  suitGeos: THREE.BufferGeometry[],
  cloned: THREE.Object3D,
  hipsBone: THREE.Object3D,
  mat: THREE.Material,
): THREE.Mesh {
  const BINS = 72;
  const beltY = 1.06;
  const zc = sampleSuitTorso(beltY)[3];
  const radii = new Float32Array(BINS);
  for (const g of suitGeos) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const x = p.getX(i);
      if (y < 1.035 || y > 1.085 || Math.abs(x) > 0.26) continue;
      const dz = p.getZ(i) - zc;
      const bin = suitBinOf(Math.atan2(x, dz), BINS);
      radii[bin] = Math.max(radii[bin], Math.hypot(x, dz));
    }
  }
  fillCircularGaps([radii], (i) => radii[i] === 0);
  const smooth = radii.map((_, i) => (radii[(i + BINS - 1) % BINS] + 2 * radii[i] + radii[(i + 1) % BINS]) / 4);

  const geo = new THREE.CylinderGeometry(1, 1, 0.052, BINS, 1, false);
  const gp = geo.attributes.position;
  cloned.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i);
    const z = gp.getZ(i);
    let wx = 0;
    let wz = zc;
    if (Math.hypot(x, z) > 1e-6) {
      const theta = Math.atan2(x, z);
      const r = sampleCircularBins(smooth, theta) + 0.007;
      wx = Math.sin(theta) * r;
      wz = zc + Math.cos(theta) * r;
    }
    v.set(wx * cloned.scale.x, (beltY + gp.getY(i)) * cloned.scale.y, wz * cloned.scale.z);
    hipsBone.worldToLocal(v);
    gp.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const belt = new THREE.Mesh(geo, mat);
  belt.castShadow = true;
  return belt;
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
  armWeight?: Float32Array,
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
      // Torso muscles only shape torso vertices and arm muscles only arm vertices (bodysuit membership)
      const torsoW = armWeight ? 1 - armWeight[i] : 1;
      const tx0 = x;
      const ty0 = y;
      const tz0 = z;
      const tPush0 = normalPush;
      const tCrest0 = crest;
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

      x = tx0 + (x - tx0) * torsoW;
      y = ty0 + (y - ty0) * torsoW;
      z = tz0 + (z - tz0) * torsoW;
      normalPush = tPush0 + (normalPush - tPush0) * torsoW;
      crest = tCrest0 + (crest - tCrest0) * torsoW;

      const limbW = armWeight ? armWeight[i] : 1;
      const aPush0 = normalPush;
      const aY0 = y;
      const aCrest0 = crest;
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
      normalPush = aPush0 + (normalPush - aPush0) * limbW;
      y = aY0 + (y - aY0) * limbW;
      crest = aCrest0 + (crest - aCrest0) * limbW;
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
  averageNormalsAcrossSeams(geo);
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
         float suitSq(float x) { return x * x; }
         float suitPow8(float x) { float x2 = x * x; float x4 = x2 * x2; return x4 * x4; }
         // Per-pixel continuous anatomical muscle groove & striation heightfield for razor-sharp normal lighting!
         float evalMuscleRelief(vec3 p) {
           float ax = abs(p.x);
           float front = smoothstep(0.02, 0.07, p.z);
           // Sternal cleavage + lower pectoral shelf undercut
           float sternal = -exp(-suitSq(ax * 105.0)) * smoothstep(1.28, 1.31, p.y) * (1.0 - smoothstep(1.44, 1.47, p.y)) * front;
           float pecUnder = -exp(-suitSq((p.y - 1.288) * 135.0)) * smoothstep(0.012, 0.03, ax) * (1.0 - smoothstep(0.13, 0.155, ax)) * front;
           // 6-Pack linea alba + 3 horizontal tendinous intersections + semilunaris border
           float inAbsY = smoothstep(1.03, 1.06, p.y) * (1.0 - smoothstep(1.26, 1.29, p.y)) * front;
           float lineaAlba = -exp(-suitSq(ax * 135.0)) * inAbsY;
           float abTendons = -suitPow8(max(0.0, cos((p.y - 1.035) * 40.2))) * smoothstep(0.01, 0.02, ax) * (1.0 - smoothstep(0.062, 0.076, ax)) * inAbsY;
           float semilunaris = -exp(-suitSq((ax - 0.074) * 115.0)) * inAbsY;
           // Diagonal serratus anterior & external oblique ribs
           float serratus = 0.35 * sin(p.y * 84.0 + ax * 48.0) * smoothstep(0.08, 0.095, ax) * (1.0 - smoothstep(0.145, 0.165, ax)) * inAbsY;
           return vMuscleCrest + (sternal + pecUnder + lineaAlba + abTendons * 0.85 + semilunaris * 0.8 + serratus) * 0.85;
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float mRelief = evalMuscleRelief(vSuitBindPos);
         float groove = clamp(-mRelief, 0.0, 1.0);
         // Cavity shadow in the sternal split, pec crease, six-pack, serratus & arm/leg separations
         diffuseColor.rgb *= mix(1.0, 0.3, groove);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Taut muscle bellies catch a soft satin highlight, grooves stay matte (form reads, colour stays black)
         float mR = evalMuscleRelief(vSuitBindPos);
         roughnessFactor = clamp(roughnessFactor + max(0.0, -mR) * 0.25 - max(0.0, mR) * 0.14, 0.38, 0.9);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         float mH = evalMuscleRelief(vSuitBindPos);
         float suitTexel = length(fwidth(vSuitBindPos));
         // Fine compression-knit texture, faded out before it can alias at a distance
         float knitFade = 1.0 - smoothstep(0.0006, 0.0025, suitTexel);
         mH += 0.04 * knitFade * sin((vSuitBindPos.y + vSuitBindPos.x * 0.35) * 2600.0) * sin((vSuitBindPos.y - vSuitBindPos.x * 0.35 + vSuitBindPos.z) * 2600.0);
         // Screen-space relief fades with distance (the sculpted geometry carries the forms there)
         vec2 dM = vec2(dFdx(mH), dFdy(mH)) * (1.0 - smoothstep(0.004, 0.012, suitTexel));
         normal = normalize(normal + vec3(-dM.x * 1.65, -dM.y * 1.65, 0.0));
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         // Subtle satin skylight contour rim on sculpted musculature (zero mobile pow(0,y) NaNs)
         float suitRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float suitRim3 = suitRimF * suitRimF * suitRimF;
         float crestBoost = 0.42 + 0.58 * clamp(evalMuscleRelief(vSuitBindPos) + 0.45, 0.0, 1.0);
         reflectedLight.indirectSpecular += vec3(0.052, 0.068, 0.090) * suitRim3 * crestBoost;
        `,
      );
  };
}

/**
 * Places a geometry authored in unscaled bind-pose character metres (`0..1.84m` Y, `+Z` front, `+X` hero left)
 * directly into `targetBone`'s exact local space so it rides skeletal animation with zero offset/rotation error!
 */
function buildBoneMountedMesh(
  geo: THREE.BufferGeometry,
  cloned: THREE.Object3D,
  targetBone: THREE.Object3D,
  mat: THREE.Material,
): THREE.Mesh {
  const g = geo.clone();
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) * cloned.scale.x, p.getY(i) * cloned.scale.y, p.getZ(i) * cloned.scale.z);
    targetBone.worldToLocal(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeTranslatedBox(
  w: number,
  h: number,
  d: number,
  cx: number,
  cy: number,
  cz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) g.rotateX(rx);
  if (ry !== 0) g.rotateY(ry);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(cx, cy, cz);
  return g;
}

/**
 * Strips any protruding handheld rifle geometry, flattens tall bat-ears, scrubs any red Batman chest insignia
 * into clean gunmetal armor, and auto-skins a Tripo3D `.glb` mesh directly onto APEX's calibrated humanoid skeleton!
 */
interface TripoHumanMountOptions {
  apexCleanup?: boolean;
  meshName?: string;
  policeRig?: boolean;
  poseHint?: 'carbine_ready';
}

/**
 * Aligns a cloned bone's local `+Y` axis toward `targetClonedPos` (given in unscaled `cloned` space)
 * and resizes `childBone.position.y` to match the anatomical reach so arms-down Tripo characters
 * bind directly onto shoulders, elbows, wrists, and hands without thigh cross-skinning.
 */
function aimBoneSegmentInCloned(
  cloned: THREE.Object3D,
  bone: THREE.Bone | undefined,
  childBone: THREE.Bone | undefined,
  targetClonedPos: THREE.Vector3,
  rollForwardCloned?: THREE.Vector3,
): void {
  if (!bone || !bone.parent) return;
  cloned.updateMatrixWorld(true);
  const clonedWQ = cloned.getWorldQuaternion(new THREE.Quaternion());
  const invClonedMat = cloned.matrixWorld.clone().invert();
  const invClonedQ = clonedWQ.clone().invert();

  const originCloned = bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(invClonedMat);
  const dirCloned = targetClonedPos.clone().sub(originCloned);
  const desiredLen = dirCloned.length();
  if (desiredLen < 1e-4) return;
  dirCloned.normalize();

  const boneWQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const curClonedQ = boneWQ.clone().premultiply(invClonedQ);
  const curY = new THREE.Vector3(0, 1, 0).applyQuaternion(curClonedQ).normalize();
  const swing = new THREE.Quaternion().setFromUnitVectors(curY, dirCloned);
  const nextClonedQ = swing.multiply(curClonedQ);

  if (rollForwardCloned) {
    const curZ = new THREE.Vector3(0, 0, 1).applyQuaternion(nextClonedQ);
    curZ.addScaledVector(dirCloned, -curZ.dot(dirCloned));
    const desZ = rollForwardCloned.clone();
    desZ.addScaledVector(dirCloned, -desZ.dot(dirCloned));
    if (curZ.lengthSq() > 1e-4 && desZ.lengthSq() > 1e-4) {
      const twist = new THREE.Quaternion().setFromUnitVectors(curZ.normalize(), desZ.normalize());
      nextClonedQ.premultiply(twist);
    }
  }

  const parentWQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const targetWQ = clonedWQ.clone().multiply(nextClonedQ);
  bone.quaternion.copy(parentWQ.invert().multiply(targetWQ));

  if (childBone) {
    childBone.position.set(0, desiredLen, 0);
  }
  cloned.updateMatrixWorld(true);
}

/** Orients `handBone`'s local `+Y` along `dirCloned` and `+Z` along `rollForwardCloned` in `cloned` space. */
function aimLeafBoneInCloned(
  cloned: THREE.Object3D,
  bone: THREE.Bone | undefined,
  dirCloned: THREE.Vector3,
  rollForwardCloned: THREE.Vector3,
): void {
  if (!bone || !bone.parent) return;
  cloned.updateMatrixWorld(true);
  const clonedWQ = cloned.getWorldQuaternion(new THREE.Quaternion());
  const invClonedQ = clonedWQ.clone().invert();
  const desDir = dirCloned.clone().normalize();

  const boneWQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const curClonedQ = boneWQ.clone().premultiply(invClonedQ);
  const curY = new THREE.Vector3(0, 1, 0).applyQuaternion(curClonedQ).normalize();
  const nextClonedQ = new THREE.Quaternion().setFromUnitVectors(curY, desDir).multiply(curClonedQ);

  const curZ = new THREE.Vector3(0, 0, 1).applyQuaternion(nextClonedQ);
  curZ.addScaledVector(desDir, -curZ.dot(desDir));
  const desZ = rollForwardCloned.clone();
  desZ.addScaledVector(desDir, -desZ.dot(desDir));
  if (curZ.lengthSq() > 1e-4 && desZ.lengthSq() > 1e-4) {
    nextClonedQ.premultiply(new THREE.Quaternion().setFromUnitVectors(curZ.normalize(), desZ.normalize()));
  }

  const parentWQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const targetWQ = clonedWQ.clone().multiply(nextClonedQ);
  bone.quaternion.copy(parentWQ.invert().multiply(targetWQ));
  cloned.updateMatrixWorld(true);
}

function mountTripoGlbOnApexSkeleton(
  tripoGltf: GLTF,
  cloned: THREE.Object3D,
  skeleton: THREE.Skeleton,
  options: TripoHumanMountOptions = {},
  prepared?: THREE.BufferGeometry[],
): boolean {
  const tripoScene = tripoGltf.scene.clone(true);
  tripoScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3();
  tripoScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && (!options.meshName || obj.name === options.meshName)) {
      rawBox.union(new THREE.Box3().setFromObject(obj));
    }
  });
  const rawH = rawBox.max.y - rawBox.min.y;
  if (rawH < 0.01) return false;

  // Normalize into bind-pose character metres matching `cloned` (`height = RPM_UNSCALED_HAIR_TOP ≈ 1.849m`).
  // A legacy headless body export may occupy ~86% of its original one-metre authoring height.
  const targetUnscaledH = RPM_UNSCALED_HAIR_TOP;
  const sourceFullH = rawH > 0.8 && rawH < 0.9 ? 1 : rawH;
  const normScale = targetUnscaledH / sourceFullH;
  let centerX = (rawBox.min.x + rawBox.max.x) * 0.5;
  let centerZ = (rawBox.min.z + rawBox.max.z) * 0.5;

  const isPolice = Boolean(options.policeRig);
  const normWidth = (rawBox.max.x - rawBox.min.x) * normScale;
  const normDepth = (rawBox.max.z - rawBox.min.z) * normScale;
  const hasSculptedCape = Boolean(options.apexCleanup) && normDepth > 0.56;
  const isCarbineReadySwat = isPolice && options.poseHint === 'carbine_ready';
  const isWideAPosePolice = isPolice && !isCarbineReadySwat && normWidth >= 0.95; // e.g. sci-fi soldier 45-deg A-pose (1.10m span)
  const isWideStanceSwat = isPolice && !isCarbineReadySwat && !isWideAPosePolice && normWidth >= 0.74; // e.g. agente swat wide tactical stance (0.785m span)
  const isArmsDown =
    (Boolean(options.apexCleanup) && normWidth < 0.94) ||
    (!options.apexCleanup && (isPolice || normWidth < 0.78));

  // Align central spine X/Z to torso/head centroid when asymmetric feet skew the raw AABB
  if (isArmsDown) {
    let sumX = 0;
    let sumZ = 0;
    let cnt = 0;
    tripoScene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      if (options.meshName && obj.name !== options.meshName) return;
      const p = obj.geometry.attributes.position;
      if (!p) return;
      const wpTmp = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        wpTmp.fromBufferAttribute(p, i).applyMatrix4(obj.matrixWorld);
        const ux = (wpTmp.x - centerX) * normScale;
        const uy = (wpTmp.y - rawBox.min.y) * normScale;
        if (uy > 1.15 && uy < 1.72 && Math.abs(ux) < 0.14) {
          sumX += wpTmp.x;
          sumZ += wpTmp.z;
          cnt++;
        }
      }
    });
    if (cnt > 25) {
      centerX = sumX / cnt;
      centerZ = sumZ / cnt;
    }
  }

  const boneMap = new Map<string, THREE.Bone>();
  skeleton.bones.forEach((b) => boneMap.set(b.name, b));
  const fwdZ = new THREE.Vector3(0, 0, 1);

  let activeSkeleton = skeleton;
  if (isArmsDown) {
    if (isWideAPosePolice) {
      // Conform skeleton to 45-deg A-pose tactical exo-soldier (`scifi_soldier_tripo.glb`)
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftShoulder'), boneMap.get('LeftArm'), new THREE.Vector3(0.185, 1.44, -0.05), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftArm'), boneMap.get('LeftForeArm'), new THREE.Vector3(0.30, 1.13, 0.04), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftForeArm'), boneMap.get('LeftHand'), new THREE.Vector3(0.42, 0.94, 0.13), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('LeftHand'), new THREE.Vector3(0.55, -0.72, 0.22), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('RightShoulder'), boneMap.get('RightArm'), new THREE.Vector3(-0.185, 1.44, -0.04), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightArm'), boneMap.get('RightForeArm'), new THREE.Vector3(-0.30, 1.13, 0.04), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightForeArm'), boneMap.get('RightHand'), new THREE.Vector3(-0.43, 0.94, 0.14), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('RightHand'), new THREE.Vector3(-0.55, -0.72, 0.22), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('LeftUpLeg'), boneMap.get('LeftLeg'), new THREE.Vector3(0.185, 0.54, 0.01), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftLeg'), boneMap.get('LeftFoot'), new THREE.Vector3(0.195, 0.10, 0.03), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.185, 0.54, 0.01), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.195, 0.10, 0.03), fwdZ);
    } else if (isWideStanceSwat) {
      // Conform skeleton to wide-stance SWAT tactical breacher (`swat_agent_tripo.glb`) with left-hand ready weapon
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftShoulder'), boneMap.get('LeftArm'), new THREE.Vector3(0.20, 1.44, -0.08), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftArm'), boneMap.get('LeftForeArm'), new THREE.Vector3(0.225, 1.12, -0.03), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftForeArm'), boneMap.get('LeftHand'), new THREE.Vector3(0.245, 0.92, 0.12), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('LeftHand'), new THREE.Vector3(0.04, -0.55, 0.82), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('RightShoulder'), boneMap.get('RightArm'), new THREE.Vector3(-0.195, 1.44, -0.07), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightArm'), boneMap.get('RightForeArm'), new THREE.Vector3(-0.22, 1.12, -0.06), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightForeArm'), boneMap.get('RightHand'), new THREE.Vector3(-0.215, 0.75, -0.07), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('RightHand'), new THREE.Vector3(0, -1, 0.02), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('LeftUpLeg'), boneMap.get('LeftLeg'), new THREE.Vector3(0.21, 0.54, -0.08), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftLeg'), boneMap.get('LeftFoot'), new THREE.Vector3(0.28, 0.10, -0.09), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.20, 0.54, -0.06), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.25, 0.10, -0.08), fwdZ);
    } else if (isCarbineReadySwat) {
      // Conform legs to carbine-ready SWAT boots (`swat_officer_carbine_tripo.glb`) while keeping two-handed chest carbine solid on Spine2
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftUpLeg'), boneMap.get('LeftLeg'), new THREE.Vector3(0.20, 0.54, -0.05), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftLeg'), boneMap.get('LeftFoot'), new THREE.Vector3(0.28, 0.10, -0.05), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.18, 0.54, -0.09), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.24, 0.10, -0.14), fwdZ);
    } else {
      const armElbowX = options.apexCleanup ? 0.305 : 0.24;
      const armWristX = options.apexCleanup ? 0.335 : 0.245;
      const armWristY = options.apexCleanup ? 0.82 : 0.74;
      // Conform RPM A-pose arms down beside the ribs (centered at +-0.32m on broad-shouldered APEX Tripo sculpt!)
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftShoulder'), boneMap.get('LeftArm'), new THREE.Vector3(options.apexCleanup ? 0.205 : 0.185, 1.44, -0.04), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftArm'), boneMap.get('LeftForeArm'), new THREE.Vector3(armElbowX, 1.115, -0.03), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftForeArm'), boneMap.get('LeftHand'), new THREE.Vector3(armWristX, armWristY, 0.02), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('LeftHand'), new THREE.Vector3(0, -1, 0.04), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('RightShoulder'), boneMap.get('RightArm'), new THREE.Vector3(options.apexCleanup ? -0.205 : -0.185, 1.44, -0.04), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightArm'), boneMap.get('RightForeArm'), new THREE.Vector3(-armElbowX, 1.115, -0.03), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('RightForeArm'), boneMap.get('RightHand'), new THREE.Vector3(-armWristX, armWristY, 0.02), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('RightHand'), new THREE.Vector3(0, -1, 0.04), fwdZ);

      aimBoneSegmentInCloned(cloned, boneMap.get('LeftUpLeg'), boneMap.get('LeftLeg'), new THREE.Vector3(0.106, 0.55, -0.01), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftLeg'), boneMap.get('LeftFoot'), new THREE.Vector3(0.122, 0.10, 0.005), fwdZ);
      if (isPolice) {
        // Match the officer's sculpted wide-stance right leg at bind time so weights cover 100% of his boot & calf
        aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.155, 0.55, -0.01), fwdZ);
        aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.213, 0.10, 0.005), fwdZ);
      } else {
        aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.106, 0.55, -0.01), fwdZ);
        aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.122, 0.10, 0.005), fwdZ);
      }
    }

    cloned.updateMatrixWorld(true);
    activeSkeleton = new THREE.Skeleton(skeleton.bones);
    activeSkeleton.calculateInverses();
  }

  // Collect bone bind-pose segments in `cloned` world space for smooth 2-bone auto-skinning!
  cloned.updateMatrixWorld(true);
  const allowedBoneNames = new Set([
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'LeftArm',
    'LeftForeArm',
    'LeftHand',
    'RightShoulder',
    'RightArm',
    'RightForeArm',
    'RightHand',
    'LeftUpLeg',
    'LeftLeg',
    'LeftFoot',
    'RightUpLeg',
    'RightLeg',
    'RightFoot',
  ]);

  interface BoneSeg {
    boneIdx: number;
    name: string;
    a: THREE.Vector3;
    b: THREE.Vector3;
  }
  const segs: BoneSeg[] = [];
  const sy = cloned.scale.y || 1;
  const sz = cloned.scale.z || 1;
  activeSkeleton.bones.forEach((b, idx) => {
    if (!allowedBoneNames.has(b.name)) return;
    const a = b.getWorldPosition(new THREE.Vector3());
    let bEnd = a.clone();
    const childBone = b.children.find((ch) => ch instanceof THREE.Bone && allowedBoneNames.has(ch.name));
    if (childBone) {
      bEnd = childBone.getWorldPosition(new THREE.Vector3());
    } else if (b.name === 'Head') {
      bEnd = a.clone().add(new THREE.Vector3(0, 0.16 * sy, 0));
    } else if (b.name === 'LeftHand') {
      bEnd = a.clone().add(
        isWideAPosePolice
          ? new THREE.Vector3(0.13 * sy, -0.10 * sy, 0.05 * sz)
          : isWideStanceSwat
            ? new THREE.Vector3(0.01 * sy, -0.08 * sy, 0.16 * sz)
            : new THREE.Vector3(0, (isPolice ? -0.185 : -0.10) * sy, (isPolice ? 0.02 : 0) * sz),
      );
    } else if (b.name === 'RightHand') {
      bEnd = a.clone().add(
        isWideAPosePolice
          ? new THREE.Vector3(-0.13 * sy, -0.10 * sy, 0.05 * sz)
          : new THREE.Vector3(0, -0.10 * sy, 0),
      );
    } else if (b.name === 'LeftFoot' || b.name === 'RightFoot') {
      bEnd = a.clone().add(new THREE.Vector3(0, -0.09 * sy, 0.13 * sz));
    }
    segs.push({ boneIdx: idx, name: b.name, a, b: bEnd });
  });
  if (segs.length === 0) return false;

  const segPointDistSq = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number => {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-6) return p.distanceToSquared(a);
    const t = THREE.MathUtils.clamp(
      ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq,
      0,
      1,
    );
    const qx = a.x + abx * t - p.x;
    const qy = a.y + aby * t - p.y;
    const qz = a.z + abz * t - p.z;
    return qx * qx + qy * qy + qz * qz;
  };

  let mountedCount = 0;
  const invCloneMat = new THREE.Matrix4().copy(cloned.matrixWorld).invert();

  const prepareGeometry = (obj: THREE.Mesh) => {
    const g = obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);

    const pos = g.attributes.position;
    if (!pos || pos.count === 0) return;

    // Normalize vertices into `0..1.849m` unscaled character coordinates + flatten any tall bat-ears!
    for (let i = 0; i < pos.count; i++) {
      const nx = (pos.getX(i) - centerX) * normScale;
      let ny = (pos.getY(i) - rawBox.min.y) * normScale;
      const nz = (pos.getZ(i) - centerZ) * normScale;
      if (options.apexCleanup && ny > 1.805 && Math.abs(nx) > 0.022 && Math.abs(nx) < 0.095) {
        ny = 1.805 + (ny - 1.805) * 0.14; // Crop pointed bat-ears to sleek tactical helmet crown!
      }
      pos.setXYZ(i, nx, ny, nz);
    }

    // Strip protruding handheld rifle/gun triangles only when the raw export actually contains a forward-protruding weapon (`normDepth > 0.46`)
    const isGunVertex = (idx: number): boolean => {
      const vx = pos.getX(idx);
      const vy = pos.getY(idx);
      const vz = pos.getZ(idx);
      return Math.abs(vx) > 0.235 && vy < 0.96 && vz > 0.145;
    };

    if (options.apexCleanup && normDepth > 0.46 && g.index) {
      const srcIdx = g.index;
      const kept: number[] = [];
      for (let f = 0; f < srcIdx.count; f += 3) {
        const i0 = srcIdx.getX(f);
        const i1 = srcIdx.getX(f + 1);
        const i2 = srcIdx.getX(f + 2);
        if (isGunVertex(i0) && isGunVertex(i1) && isGunVertex(i2)) continue;
        kept.push(i0, i1, i2);
      }
      g.setIndex(kept);
    }

    // Compute smooth 2-bone skinIndex & skinWeight per vertex with anatomical limb isolation!
    const vCount = pos.count;
    const skinIndices = new Uint16Array(vCount * 4);
    const skinWeights = new Float32Array(vCount * 4);
    const uyCache = new Float32Array(vCount);
    const wp = new THREE.Vector3();
    const isBroadBrute = !options.apexCleanup && !isPolice && normWidth >= 0.78;
    const boneByIdx = new Map<number, string>();
    for (const s of segs) boneByIdx.set(s.boneIdx, s.name);

    for (let i = 0; i < vCount; i++) {
      const ux = pos.getX(i);
      const uy = pos.getY(i);
      const uz = pos.getZ(i);
      uyCache[i] = uy;
      wp.set(ux * cloned.scale.x, uy * cloned.scale.y, uz * cloned.scale.z);
      const isCapeBack =
        hasSculptedCape &&
        uy < 1.46 &&
        (uz < -0.068 || (uy < 0.45 && Math.abs(ux) > 0.20 && uz < -0.03)) &&
        !(uy < 0.22 && Math.abs(ux) < 0.17 && uz > -0.082);

      // Partition outer arms/hands cleanly from torso/hips/thighs on arms-down, wide-SWAT & A-pose Tripo sculpts
      const isBackpackAntenna = isWideAPosePolice && uy > 1.48 && uz < -0.10;
      const apexArmMinX = 0.215;
      const inLeftArm =
        !isCarbineReadySwat &&
        !isBackpackAntenna &&
        ((isWideAPosePolice && uy >= 0.78 && uy <= 1.48 && ux >= 0.19) ||
          (Boolean(options.apexCleanup) && isArmsDown && uy >= 0.72 && uy <= 1.47 && ux >= apexArmMinX) ||
          (!options.apexCleanup &&
            !isWideAPosePolice &&
            isArmsDown &&
            uy <= 1.46 &&
            uy >= (isPolice ? 0.54 : 0.64) &&
            ((uy >= 1.24 && ux >= (isPolice ? 0.162 : 0.18)) ||
              (uy >= 0.86 && uy < 1.24 && ux >= (isPolice ? 0.172 : 0.198)) ||
              (uy >= 0.56 && uy < 0.86 && ux >= (isPolice ? 0.178 : 0.184)) ||
              (isPolice && uy < 0.56 && ux >= 0.196))) ||
          (isBroadBrute && uy >= 0.63 && uy <= 1.42 && ux >= 0.27));
      const inRightArm =
        !isCarbineReadySwat &&
        !isBackpackAntenna &&
        ((isWideAPosePolice && uy >= 0.78 && uy <= 1.48 && ux <= -0.19) ||
          (Boolean(options.apexCleanup) && isArmsDown && uy >= 0.72 && uy <= 1.47 && ux <= -apexArmMinX) ||
          (!options.apexCleanup &&
            !isWideAPosePolice &&
            isArmsDown &&
            uy <= 1.46 &&
            uy >= (isPolice ? 0.675 : 0.64) &&
            ((uy >= 1.24 && ux <= (isPolice ? -0.162 : -0.18)) ||
              (uy >= 0.86 && uy < 1.24 && ux <= (isPolice ? -0.172 : -0.198)) ||
              (uy < 0.86 && ux <= -0.184))) ||
          (isBroadBrute && uy >= 0.63 && uy <= 1.42 && ux <= -0.27));

      let best1 = segs[0].boneIdx;
      let best2 = segs[0].boneIdx;
      let d1 = Infinity;
      let d2 = Infinity;

      for (const s of segs) {
        if (isCapeBack && (s.name.includes('Leg') || s.name.includes('Foot') || s.name.includes('Arm') || s.name.includes('Hand'))) {
          continue;
        }
        // Upper torso/arms above hip joint never pull on leg/foot bones
        if (uy > 1.01 && (s.name.includes('Leg') || s.name.includes('Foot'))) {
          continue;
        }
        if (isBackpackAntenna && (s.name.includes('Shoulder') || s.name.includes('Arm') || s.name.includes('Hand'))) {
          continue;
        }
        if (isCarbineReadySwat && (s.name.includes('Shoulder') || s.name.includes('Arm') || s.name.includes('Hand'))) {
          continue;
        }
        // Keep central broad neck/traps & head purely on Head/Neck/Spine2 so brute shoulder swings don't shear the neck
        if (isBroadBrute && uy > 1.36 && Math.abs(ux) < 0.24 && (s.name.includes('Shoulder') || s.name.includes('Arm') || s.name.includes('Hand'))) {
          continue;
        }
        if (inLeftArm) {
          if (s.name !== 'LeftArm' && s.name !== 'LeftForeArm' && s.name !== 'LeftHand' && !(uy > (isBroadBrute ? 1.22 : 1.26) && s.name === 'LeftShoulder')) {
            continue;
          }
        } else if (inRightArm) {
          if (s.name !== 'RightArm' && s.name !== 'RightForeArm' && s.name !== 'RightHand' && !(uy > (isBroadBrute ? 1.22 : 1.26) && s.name === 'RightShoulder')) {
            continue;
          }
        } else if (isArmsDown || isBroadBrute) {
          if (uy < (isPolice ? 1.22 : 1.32) && (s.name.includes('Arm') || s.name.includes('Hand'))) {
            continue;
          }
          if (uy < 0.96) {
            if (isPolice && uy >= 0.86 && Math.abs(ux) < 0.04 && s.name !== 'Hips' && s.name !== 'Spine') continue;
            if (ux > 0.025 && (s.name === 'RightUpLeg' || s.name === 'RightLeg' || s.name === 'RightFoot')) continue;
            if (ux < -0.025 && (s.name === 'LeftUpLeg' || s.name === 'LeftLeg' || s.name === 'LeftFoot')) continue;
          }
        }

        const dSq = segPointDistSq(wp, s.a, s.b);
        if (dSq < d1) {
          d2 = d1;
          best2 = best1;
          d1 = dSq;
          best1 = s.boneIdx;
        } else if (dSq < d2) {
          d2 = dSq;
          best2 = s.boneIdx;
        }
      }

      const r1 = Math.sqrt(d1) + 1e-4;
      const r2 = Math.sqrt(d2) + 1e-4;
      const inv1 = 1 / (r1 * r1);
      const inv2 = r2 < r1 * 2.1 ? 1 / (r2 * r2) : 0;
      const sum = inv1 + inv2;

      skinIndices[i * 4] = best1;
      skinIndices[i * 4 + 1] = best2;
      skinWeights[i * 4] = inv1 / sum;
      skinWeights[i * 4 + 1] = inv2 / sum;

      // Convert vertex into `cloned` local space so it matches `skeleton.boneInverses`!
      wp.applyMatrix4(invCloneMat);
      pos.setXYZ(i, wp.x, wp.y, wp.z);
    }

    // 2-pass anatomically-guarded Laplacian skin-weight relaxation (zero torso/armpit holes, zero arm-to-leg/cape web spikes!)
    if ((isArmsDown || isBroadBrute || options.apexCleanup) && g.index) {
      const nBones = activeSkeleton.bones.length;
      const boneGroup = new Uint8Array(nBones);
      for (let bi = 0; bi < nBones; bi++) {
        const bName = activeSkeleton.bones[bi].name;
        if (bName === 'LeftArm' || bName === 'LeftForeArm' || bName === 'LeftHand') {
          boneGroup[bi] = 1;
        } else if (bName === 'RightArm' || bName === 'RightForeArm' || bName === 'RightHand') {
          boneGroup[bi] = 2;
        } else if (
          bName === 'LeftUpLeg' ||
          bName === 'LeftLeg' ||
          bName === 'LeftFoot' ||
          bName === 'RightUpLeg' ||
          bName === 'RightLeg' ||
          bName === 'RightFoot'
        ) {
          boneGroup[bi] = 3;
        }
      }

      const idxAttr = g.index;
      // Separate only marching-cubes bridge triangles where hanging arms/hands fuse to waist/hips/thighs below the armpit,
      // or where a ground-length cape hem fuses onto boots/calves well below the pelvis.
      let maxModelY = 1.75;
      for (let i = 0; i < vCount; i++) {
        const py = pos.getY(i);
        if (py > maxModelY) maxModelY = py;
      }
      const lowTorsoY = maxModelY * 0.705; // ~1.26m on 1.8m human (well below shoulder/armpit at ~1.36m)
      const belowPelvisY = maxModelY * 0.45; // ~0.81m on 1.8m human (leaves groin/hip 100% welded)
      const cleanIdx: number[] = [];
      let strippedArmLegTris = 0;
      for (let f = 0; f < idxAttr.count; f += 3) {
        const a = idxAttr.getX(f);
        const b = idxAttr.getX(f + 1);
        const c = idxAttr.getX(f + 2);
        const ga = boneGroup[skinIndices[a * 4]];
        const gb = boneGroup[skinIndices[b * 4]];
        const gc = boneGroup[skinIndices[c * 4]];
        const hasArm = ga === 1 || gb === 1 || gc === 1 || ga === 2 || gb === 2 || gc === 2;
        const hasLeg = ga === 3 || gb === 3 || gc === 3;
        const maxTriY = Math.max(pos.getY(a), pos.getY(b), pos.getY(c));
        const hasLowTorso = (ga === 0 || gb === 0 || gc === 0) && maxTriY < lowTorsoY;
        const hasCapeLegBridge =
          hasSculptedCape &&
          (ga === 0 || gb === 0 || gc === 0) &&
          hasLeg &&
          maxTriY < belowPelvisY;
        if ((hasArm && (hasLeg || hasLowTorso)) || hasCapeLegBridge) {
          strippedArmLegTris++;
          continue;
        }
        cleanIdx.push(a, b, c);
      }
      if (strippedArmLegTris > 0 && cleanIdx.length >= 3) {
        g.setIndex(cleanIdx);
      }

      const activeIdx = g.index;
      const adj: number[][] = Array.from({ length: vCount }, () => []);
      const canBlendVerts = (u: number, v: number): boolean => {
        const gu = boneGroup[skinIndices[u * 4]];
        const gv = boneGroup[skinIndices[v * 4]];
        if (gu === gv) return true;
        if ((gu === 0 && gv === 3) || (gu === 3 && gv === 0)) {
          return Math.min(pos.getY(u), pos.getY(v)) >= belowPelvisY;
        }
        if ((gu === 0 && (gv === 1 || gv === 2)) || (gv === 0 && (gu === 1 || gu === 2))) {
          return Math.min(pos.getY(u), pos.getY(v)) >= lowTorsoY;
        }
        return false;
      };
      for (let f = 0; f < activeIdx.count; f += 3) {
        const a = activeIdx.getX(f);
        const b = activeIdx.getX(f + 1);
        const c = activeIdx.getX(f + 2);
        if (canBlendVerts(a, b)) { adj[a].push(b); adj[b].push(a); }
        if (canBlendVerts(b, c)) { adj[b].push(c); adj[c].push(b); }
        if (canBlendVerts(c, a)) { adj[c].push(a); adj[a].push(c); }
      }
      const dense = new Float32Array(vCount * nBones);
      for (let i = 0; i < vCount; i++) {
        for (let k = 0; k < 4; k++) {
          const w = skinWeights[i * 4 + k];
          if (w > 0) dense[i * nBones + skinIndices[i * 4 + k]] += w;
        }
      }
      const isSeamVert = new Uint8Array(vCount);
      for (let i = 0; i < vCount; i++) {
        const myB = skinIndices[i * 4];
        for (const nb of adj[i]) {
          if (skinIndices[nb * 4] !== myB) {
            isSeamVert[i] = 1;
            break;
          }
        }
      }
      const nextDense = new Float32Array(dense);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < vCount; i++) {
          if (!isSeamVert[i]) continue;
          const nbs = adj[i];
          if (nbs.length === 0) continue;
          const invN = 0.5 / nbs.length;
          const base = i * nBones;
          for (let bi = 0; bi < nBones; bi++) nextDense[base + bi] = dense[base + bi] * 0.5;
          for (const nb of nbs) {
            const nbBase = nb * nBones;
            for (let bi = 0; bi < nBones; bi++) {
              nextDense[base + bi] += dense[nbBase + bi] * invN;
            }
          }
        }
        dense.set(nextDense);
      }
      // Write top-4 smoothed weights back
      const topB = [0, 0, 0, 0];
      const topW = [0, 0, 0, 0];
      for (let i = 0; i < vCount; i++) {
        topB.fill(0);
        topW.fill(0);
        const base = i * nBones;
        for (let bi = 0; bi < nBones; bi++) {
          const w = dense[base + bi];
          if (w <= 0.001) continue;
          if (w > topW[3]) {
            topW[3] = w;
            topB[3] = bi;
            for (let k = 2; k >= 0 && topW[k + 1] > topW[k]; k--) {
              const tw = topW[k]; topW[k] = topW[k + 1]; topW[k + 1] = tw;
              const tb = topB[k]; topB[k] = topB[k + 1]; topB[k + 1] = tb;
            }
          }
        }
        const sum = topW[0] + topW[1] + topW[2] + topW[3] || 1;
        for (let k = 0; k < 4; k++) {
          skinIndices[i * 4 + k] = topB[k];
          skinWeights[i * 4 + k] = topW[k] / sum;
        }
      }
    }

    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    g.computeVertexNormals();
    return g;
  };

  let part = 0;
  tripoScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    if (options.meshName && obj.name !== options.meshName) return;
    const index = part++;
    const g = prepared?.[index] ?? prepareGeometry(obj);
    if (!g) return;
    if (prepared) prepared[index] = g;

    // Clone material, boost PBR grazing rim/micro-relief so dark armor & uniforms show crisp muscle/fold detail in shade,
    // and scrub any red Batman chest insignia (`|x| < 0.15, y ∈ [1.18, 1.46], z > 0.03`) into dark gunmetal!
    const baseMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mat =
      baseMat instanceof THREE.MeshStandardMaterial
        ? baseMat.clone()
        : new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.48, metalness: 0.55 });
    mat.envMapIntensity = options.apexCleanup ? 1.38 : 1.26;
    if (mat.normalMap) {
      mat.normalScale = new THREE.Vector2(1.42, 1.42);
    }

    const scrubApexLogo = Boolean(options.apexCleanup);
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTripoPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTripoPos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTripoPos;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           ${
             scrubApexLogo
               ? `// Scrub red Bat-emblem on chest into weathered dark gunmetal while preserving red ocular eyes (y > 1.58)!
           float inChestLogo = step(abs(vTripoPos.x), 0.155) * step(1.16, vTripoPos.y) * step(vTripoPos.y, 1.47) * step(0.025, vTripoPos.z);
           float redExcess = diffuseColor.r - max(diffuseColor.g, diffuseColor.b) * 1.25;
           if (inChestLogo > 0.5 && redExcess > 0.04) {
             float lum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
             diffuseColor.rgb = vec3(lum * 0.42, lum * 0.44, lum * 0.48);
           }`
               : ''
           }
           // Lift crushed dark cloth/armor folds slightly so muscular & tactical seam details read clearly in shadow
           float charLuma = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
           diffuseColor.rgb *= mix(1.24, 1.0, smoothstep(0.04, 0.34, charLuma));
          `,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           // Subtle grazing Fresnel skylight rim-sheen (polynomial multiply avoids Adreno/Mali pow(0,y) NaN pixels!)
           float rimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
           float rimFresnel = rimF * rimF * rimF;
           reflectedLight.indirectDiffuse += diffuseColor.rgb * rimFresnel * 0.26 + vec3(0.030, 0.038, 0.050) * rimFresnel;
          `,
        );
    };

    const skinned = new THREE.SkinnedMesh(g, mat);
    skinned.userData.tripoHuman = true;
    skinned.userData.tripoWideAPose = isWideAPosePolice;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    skinned.bind(activeSkeleton, cloned.matrixWorld);
    cloned.add(skinned);
    mountedCount++;
  });

  if (mountedCount > 0 && isPolice) {
    if (isWideStanceSwat || isWideAPosePolice || isCarbineReadySwat) {
      // Straighten wide-stance SWAT boots symmetrically under hips so gait tracks straight
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftUpLeg'), boneMap.get('LeftLeg'), new THREE.Vector3(0.118, 0.55, -0.01), fwdZ);
      aimBoneSegmentInCloned(cloned, boneMap.get('LeftLeg'), boneMap.get('LeftFoot'), new THREE.Vector3(0.128, 0.10, 0.005), fwdZ);
      aimLeafBoneInCloned(cloned, boneMap.get('LeftFoot'), new THREE.Vector3(0, -1, 0), fwdZ);
    }
    // Straighten the sculpted contrapposto right leg symmetrically under the hip after binding so stride tracks straight
    aimBoneSegmentInCloned(cloned, boneMap.get('RightUpLeg'), boneMap.get('RightLeg'), new THREE.Vector3(-0.108, 0.55, -0.01), fwdZ);
    aimBoneSegmentInCloned(cloned, boneMap.get('RightLeg'), boneMap.get('RightFoot'), new THREE.Vector3(-0.122, 0.10, 0.005), fwdZ);
    aimLeafBoneInCloned(cloned, boneMap.get('RightFoot'), new THREE.Vector3(0, -1, 0), fwdZ);
  }

  return mountedCount > 0;
}

/** Fit the actual shoulder, elbow and wrist centres before recording the rest pose. */
function mountApexSculpt(
  source: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
  model: THREE.Object3D,
  rig: THREE.Skeleton,
  superman = false,
): void {
  const forward = new THREE.Vector3(0, 0, 1);
  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1;
    const joint = (name: string) => rig.getBoneByName(side + name);
    const segment = (a: string, b: string, x: number, y: number, z: number) => {
      const target = new THREE.Vector3(sign * x, y, z);
      aimBoneSegmentInCloned(model, joint(a), joint(b), target, forward);
    };
    segment('Shoulder', 'Arm', 0.212, 1.465, -0.092);
    segment('Arm', 'ForeArm', 0.304, 1.184, -0.103);
    segment('ForeArm', 'Hand', 0.301, 0.988, 0.013);
    aimLeafBoneInCloned(model, joint('Hand'), new THREE.Vector3(-sign * 0.17, -1, 0.2), forward);
    segment('UpLeg', 'Leg', 0.11, 0.54, -0.003);
    segment('Leg', 'Foot', 0.122, 0.10, -0.012);
  }
  model.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(
    fitApexGeometry(source.geometry, rig.bones),
    superman ? flightSuit(source.material) : createApexMaterial(source.material),
  );
  mesh.name = superman ? 'Superman' : 'Apex';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.tripoHuman = true;
  mesh.bind(new THREE.Skeleton(rig.bones), model.matrixWorld);
  model.add(mesh);
}

export function buildApexHero(
  readyPlayerGltf: GLTF,
  tripoGltf?: GLTF | null,
  superman = false,
): ApexHeroRig {
  const root = new THREE.Group();

  const contactShadow = playerShadow();
  root.add(contactShadow);

  const modelPivot = new THREE.Group();
  root.add(modelPivot);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  // True-to-life 6'2" (1.88 m) powerhouse build: exact 1.88m Y height with broad muscular V-taper frame!
  const heightScale = APEX_HEIGHT_METERS / RPM_UNSCALED_HAIR_TOP;
  cloned.scale.setScalar(heightScale);
  modelPivot.add(cloned);

  const texLoader = new THREE.TextureLoader();
  const carbonNorm = texLoader.load('/assets/textures/Carbon_Normal.png');
  carbonNorm.wrapS = THREE.RepeatWrapping;
  carbonNorm.wrapT = THREE.RepeatWrapping;
  carbonNorm.repeat.set(16, 16);
  carbonNorm.anisotropy = 16;

  const grittyArmor = createGrittyBattleArmorMaps();

  // Skin-tight black compression bodysuit (shared by the fitted top & bottom panels)
  const suitMaterial = createBlackBodysuitMaterial();

  // Brushed dark gunmetal for tactical armor trim & gauntlets (clear metallic contrast against black undersuit!)
  const darkTitaniumMat = new THREE.MeshStandardMaterial({
    color: 0x282d36,
    roughnessMap: grittyArmor.roughness,
    normalMap: carbonNorm,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.36,
    metalness: 0.66,
  });

  const bootArmorMat = new THREE.MeshStandardMaterial({
    color: 0x0d0e10,
    roughnessMap: grittyArmor.roughness,
    normalMap: carbonNorm,
    roughness: 0.6,
    metalness: 0.45,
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
  let leftUpLegBone: THREE.Object3D | undefined;
  let rightUpLegBone: THREE.Object3D | undefined;
  let leftLegBone: THREE.Object3D | undefined;
  let rightLegBone: THREE.Object3D | undefined;
  // Per-finger open (bind) and clenched quaternions so each hand can blend fist <-> open palm
  const fingerPoses: Record<'left' | 'right', Array<{ bone: THREE.Object3D; open: THREE.Quaternion; fist: THREE.Quaternion }>> = {
    left: [],
    right: [],
  };

  let sharedEyeGlowMat: THREE.MeshPhysicalMaterial | null = null;
  let sculptedHeadGeo = null as THREE.BufferGeometry | null;
  let headSkinMesh = null as THREE.SkinnedMesh | null;
  const suitPieces: THREE.Mesh[] = [];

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
    if (obj.name === 'LeftUpLeg') leftUpLegBone = obj;
    if (obj.name === 'RightUpLeg') rightUpLegBone = obj;
    if (obj.name === 'LeftLeg') leftLegBone = obj;
    if (obj.name === 'RightLeg') rightLegBone = obj;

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
        // Re-fitted into the bodysuit once the head is sculpted (the collar tucks under the cowl)
        suitPieces.push(obj);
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
        // Only hands (+ a bare-ankle strip) are exposed on this rig: black tactical gloves
        obj.geometry = dropSuitAnkleSkin(obj.geometry);
        obj.material = createBlackGloveMaterial(origMat);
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

  // Skin-tight black bodysuit: tux pieces re-fitted onto the athletic body, then muscle-sculpted
  const suitNeck = sculptedHeadGeo ? buildSuitNeck(sculptedHeadGeo) : null;
  const suitGeos: THREE.BufferGeometry[] = [];
  for (const piece of suitPieces) {
    const part = piece.name === 'Wolf3D_Outfit_Top' ? 'top' : 'bottom';
    const fitted = fitBodysuitGeometry(piece.geometry, part, suitNeck);
    piece.geometry = sculptMuscularApexPhysique(fitted.geometry, part, fitted.armWeight);
    piece.material = suitMaterial;
    suitGeos.push(piece.geometry);
  }

  // If user dropped an exported Tripo3D `.glb` at `/assets/models/apex_tripo.glb`, auto-skin & scrub gun/insignia!
  let usingCustomTripoMesh = false;
  if (tripoGltf && headSkinMesh?.skeleton) {
    const source = tripoGltf.scene.getObjectByName(APEX_SCULPT_NODE);
    if (source instanceof THREE.Mesh && source.geometry.index &&
        source.material instanceof THREE.MeshStandardMaterial) {
      mountApexSculpt(source, cloned, headSkinMesh.skeleton,superman);
      usingCustomTripoMesh = true;
    } else {
      usingCustomTripoMesh = mountTripoGlbOnApexSkeleton(
        tripoGltf, cloned, headSkinMesh.skeleton, { apexCleanup: true },
      );
    }
    if (usingCustomTripoMesh) {
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.name.startsWith('Wolf3D_')) {
          obj.visible = false;
        }
        if (obj.name === 'Apex_Cowl' || obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
          obj.visible = false;
        }
      });
    }
  }

  // ============================================================================
  // 80002.PNG HELGHAST-STYLE HEAVY TACTICAL ARMORED JUGGERNAUT SUIT (NO GUN, NO BAT INSIGNIA!)
  // ============================================================================
  if (!usingCustomTripoMesh) {
    cloned.updateMatrixWorld(true);

    const gunmetalPlateMat = new THREE.MeshStandardMaterial({
      color: 0x3a404c,
      roughnessMap: grittyArmor.roughness,
      normalMap: carbonNorm,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.34,
      metalness: 0.72,
    });
    const darkRubberHoseMat = new THREE.MeshStandardMaterial({
      color: 0x15171a,
      roughness: 0.68,
      metalness: 0.24,
    });
    const crimsonTrimMat = new THREE.MeshStandardMaterial({
      color: 0x881318,
      roughness: 0.42,
      metalness: 0.48,
    });
    const crimsonOcularMat = new THREE.MeshStandardMaterial({
      color: 0xff2a2a,
      emissive: new THREE.Color(0xff1111),
      emissiveIntensity: 3.8,
      roughness: 0.1,
    });

    // 1. HEAD: Armored Tactical Brow, Blazing Red Helghast Ocular Goggles, Rebreather Gas-Mask & Twin Corrugated Hoses!
    if (headBoneObj) {
      // Tactical brow plate & cropped ear-less crown rails
      headBoneObj.add(
        buildBoneMountedMesh(makeTranslatedBox(0.118, 0.024, 0.048, 0, 1.752, 0.095, 0.15, 0, 0), cloned, headBoneObj, gunmetalPlateMat),
      );
      for (const s of [-1, 1]) {
        // Cropped low-profile tactical helmet crown ridges (NO Batman ears!)
        headBoneObj.add(
          buildBoneMountedMesh(makeTranslatedBox(0.016, 0.022, 0.115, s * 0.046, 1.812, 0.015), cloned, headBoneObj, gunmetalPlateMat),
        );
        // Side tactical comms ear-pods
        const podGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.018, 12);
        podGeo.rotateZ(Math.PI / 2);
        podGeo.translate(s * 0.082, 1.705, 0.008);
        headBoneObj.add(buildBoneMountedMesh(podGeo, cloned, headBoneObj, gunmetalPlateMat));

        // Armored Gunmetal Goggle Bezel + Blazing Crimson-Red Convex Ocular Lens!
        const bezelGeo = new THREE.TorusGeometry(0.0175, 0.0048, 8, 16);
        bezelGeo.rotateZ(s * -0.16);
        bezelGeo.translate(s * 0.032, 1.725, 0.101);
        headBoneObj.add(buildBoneMountedMesh(bezelGeo, cloned, headBoneObj, gunmetalPlateMat));

        const lensGeo = new THREE.SphereGeometry(0.0155, 12, 10);
        lensGeo.scale(1.12, 0.82, 0.55);
        lensGeo.translate(s * 0.032, 1.725, 0.103);
        headBoneObj.add(buildBoneMountedMesh(lensGeo, cloned, headBoneObj, crimsonOcularMat));
      }

      // Helghast Armored Rebreather Faceplate + Central Intake Snout + Side Filter Canisters!
      headBoneObj.add(
        buildBoneMountedMesh(makeTranslatedBox(0.098, 0.068, 0.065, 0, 1.652, 0.094, 0.12, 0, 0), cloned, headBoneObj, gunmetalPlateMat),
        buildBoneMountedMesh(makeTranslatedBox(0.048, 0.056, 0.046, 0, 1.648, 0.122, 0.18, 0, 0), cloned, headBoneObj, darkTitaniumMat),
        buildBoneMountedMesh(makeTranslatedBox(0.038, 0.010, 0.008, 0, 1.660, 0.146), cloned, headBoneObj, crimsonTrimMat),
      );

      // Twin Thick Corrugated Respirator Hoses curving from Mask Cheek-Ports down into Chest Collar!
      for (const s of [-1, 1]) {
        const canGeo = new THREE.CylinderGeometry(0.018, 0.019, 0.034, 12);
        canGeo.rotateX(Math.PI * 0.42);
        canGeo.rotateZ(s * -0.38);
        canGeo.translate(s * 0.042, 1.638, 0.106);
        headBoneObj.add(buildBoneMountedMesh(canGeo, cloned, headBoneObj, gunmetalPlateMat));

        const hoseCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(s * 0.044, 1.632, 0.108),
          new THREE.Vector3(s * 0.084, 1.585, 0.096),
          new THREE.Vector3(s * 0.096, 1.525, 0.082),
          new THREE.Vector3(s * 0.064, 1.478, 0.088),
        ]);
        const hoseGeo = new THREE.TubeGeometry(hoseCurve, 18, 0.0145, 10, false);
        // Sculpt corrugated hose ribs along tube!
        const hp = hoseGeo.attributes.position;
        const hn = hoseGeo.attributes.normal;
        for (let vi = 0; vi < hp.count; vi++) {
          const ringIdx = Math.floor(vi / 11);
          const rib = ringIdx % 2 === 0 ? 0.0026 : -0.0012;
          hp.setXYZ(
            vi,
            hp.getX(vi) + hn.getX(vi) * rib,
            hp.getY(vi) + hn.getY(vi) * rib,
            hp.getZ(vi) + hn.getZ(vi) * rib,
          );
        }
        headBoneObj.add(buildBoneMountedMesh(hoseGeo, cloned, headBoneObj, darkRubberHoseMat));
      }
    }

    // 2. CHEST & TORSO: Clean Segmented Gunmetal Ballistic Pectoral, Sternum & 6-Tile Ab Plates (ZERO Bat Insignia!)
    if (spine2Bone) {
      // Armored neck gorget collar + hose docking ports
      spine2Bone.add(
        buildBoneMountedMesh(makeTranslatedBox(0.185, 0.036, 0.135, 0, 1.472, 0.022), cloned, spine2Bone, gunmetalPlateMat),
        // Central Clean Beveled Sternum Trauma Plate (strictly utilitarian military geometry — NO bat symbol!)
        buildBoneMountedMesh(makeTranslatedBox(0.064, 0.115, 0.026, 0, 1.378, 0.104, -0.08, 0, 0), cloned, spine2Bone, darkTitaniumMat),
      );
      for (const s of [-1, 1]) {
        // Left & Right Heavy Angled Pectoral Ballistic Plates + Subtle Crimson Rim Bevel
        spine2Bone.add(
          buildBoneMountedMesh(
            makeTranslatedBox(0.108, 0.118, 0.028, s * 0.082, 1.384, 0.095, -0.1, s * 0.22, s * -0.08),
            cloned,
            spine2Bone,
            gunmetalPlateMat,
          ),
          buildBoneMountedMesh(
            makeTranslatedBox(0.096, 0.012, 0.030, s * 0.084, 1.438, 0.088, -0.1, s * 0.22, s * -0.12),
            cloned,
            spine2Bone,
            crimsonTrimMat,
          ),
          // Upper back scapular armor plates
          buildBoneMountedMesh(
            makeTranslatedBox(0.105, 0.135, 0.024, s * 0.075, 1.385, -0.106, 0.08, s * -0.18, 0),
            cloned,
            spine2Bone,
            gunmetalPlateMat,
          ),
        );
      }
    }

    if (spine1Bone) {
      // 3 Stacked Pairs of Articulated Abdominal Armor Plates + Oblique Flank Guards
      for (const [rowIdx, ay] of [
        [0, 1.258],
        [1, 1.196],
        [2, 1.134],
      ] as const) {
        const wTile = 0.058 - rowIdx * 0.004;
        for (const s of [-1, 1]) {
          spine1Bone.add(
            buildBoneMountedMesh(
              makeTranslatedBox(wTile, 0.048, 0.024, s * 0.038, ay, 0.097 - rowIdx * 0.003, 0.04, s * 0.1, 0),
              cloned,
              spine1Bone,
              gunmetalPlateMat,
            ),
          );
        }
      }
      for (const s of [-1, 1]) {
        spine1Bone.add(
          buildBoneMountedMesh(
            makeTranslatedBox(0.032, 0.155, 0.095, s * 0.138, 1.205, 0.025, 0, 0, s * 0.08),
            cloned,
            spine1Bone,
            darkTitaniumMat,
          ),
        );
      }
    }

    // 3. LAYERED HEAVY SHOULDER PAULDRONS + BICEP CUFFS (Left & Right Arms)
    for (const [s, armBone] of [
      [1, leftArmBone],
      [-1, rightArmBone],
    ] as const) {
      if (!armBone) continue;
      // Upper curved pauldron cap + lower overlapping deltoid plate + crimson tactical trim!
      armBone.add(
        buildBoneMountedMesh(
          makeTranslatedBox(0.108, 0.095, 0.138, s * 0.192, 1.505, -0.032, 0, 0, s * -0.42),
          cloned,
          armBone,
          gunmetalPlateMat,
        ),
        buildBoneMountedMesh(
          makeTranslatedBox(0.096, 0.078, 0.124, s * 0.235, 1.432, -0.038, 0, 0, s * -0.52),
          cloned,
          armBone,
          darkTitaniumMat,
        ),
        buildBoneMountedMesh(
          makeTranslatedBox(0.102, 0.014, 0.132, s * 0.212, 1.468, -0.034, 0, 0, s * -0.46),
          cloned,
          armBone,
          crimsonTrimMat,
        ),
      );
    }

    // 4. WAIST: Molded Tactical Utility Pouch Belt with Subtle Crimson Latches!
    if (hipsBone) {
      hipsBone.add(buildSuitBelt(suitGeos, cloned, hipsBone, gunmetalPlateMat));
      // Central heavy tactical buckle
      hipsBone.add(
        buildBoneMountedMesh(makeTranslatedBox(0.068, 0.058, 0.028, 0, 1.055, 0.102), cloned, hipsBone, gunmetalPlateMat),
        buildBoneMountedMesh(makeTranslatedBox(0.044, 0.014, 0.032, 0, 1.055, 0.104), cloned, hipsBone, crimsonTrimMat),
      );
      // 6 Tactical Utility / Charge Pouches around waist ring!
      const pouchAngles = [-2.2, -1.45, -0.68, 0.68, 1.45, 2.2];
      for (const ang of pouchAngles) {
        const px = Math.sin(ang) * 0.156;
        const pz = 0.012 + Math.cos(ang) * 0.104;
        hipsBone.add(
          buildBoneMountedMesh(
            makeTranslatedBox(0.046, 0.064, 0.036, px, 1.052, pz, 0, ang, 0),
            cloned,
            hipsBone,
            darkTitaniumMat,
          ),
          buildBoneMountedMesh(
            makeTranslatedBox(0.032, 0.012, 0.039, px, 1.072, pz, 0, ang, 0),
            cloned,
            hipsBone,
            crimsonTrimMat,
          ),
        );
      }
    }

    // 5. LEGS: Outer Thigh Tactical Armor Plates + Faceted Knee Guards & Shin Greaves!
    for (const [s, upLeg, lowLeg] of [
      [1, leftUpLegBone, leftLegBone],
      [-1, rightUpLegBone, rightLegBone],
    ] as const) {
      if (upLeg) {
        upLeg.add(
          buildBoneMountedMesh(
            makeTranslatedBox(0.034, 0.165, 0.105, s * 0.172, 0.80, 0.012, 0, 0, s * -0.06),
            cloned,
            upLeg,
            gunmetalPlateMat,
          ),
          buildBoneMountedMesh(
            makeTranslatedBox(0.145, 0.024, 0.148, s * 0.112, 0.82, 0.008),
            cloned,
            upLeg,
            darkRubberHoseMat,
          ),
        );
      }
      if (lowLeg) {
        // Faceted angular knee guard + armored shin greave
        lowLeg.add(
          buildBoneMountedMesh(
            makeTranslatedBox(0.088, 0.095, 0.042, s * 0.126, 0.568, 0.062, -0.08, 0, 0),
            cloned,
            lowLeg,
            gunmetalPlateMat,
          ),
          buildBoneMountedMesh(
            makeTranslatedBox(0.082, 0.195, 0.038, s * 0.138, 0.365, 0.044, 0.08, 0, 0),
            cloned,
            lowLeg,
            darkTitaniumMat,
          ),
        );
      }
    }
  } else if (hipsBone) {
    void spine1Bone;
    void spine2Bone;
    void leftArmBone;
    void rightArmBone;
    void leftUpLegBone;
    void rightUpLegBone;
    void leftLegBone;
    void rightLegBone;
  }

  const bones = calibrateHumanSkeleton(cloned);

  // Heavy Bladed Forearm Tactical Gauntlets (BOTH HANDS FREE — ZERO GUN!) + Electric Plasma Arcs!
  const fistArcs: THREE.Line[] = [];
  for (const [sideSign, fa] of [
    [1, leftForeArm],
    [-1, rightForeArm],
  ] as const) {
    if (!fa) continue;
    if (!usingCustomTripoMesh) {
      const bracer = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.066, 0.185, 16),
        darkTitaniumMat,
      );
      bracer.position.set(0, 0.142, 0);
      bracer.castShadow = true;
      fa.add(bracer);

      // 3 Angled Utilitarian Combat Gauntlet Deflector Fins along outer forearm!
      for (const fIdx of [0, 1, 2]) {
        const fin = new THREE.Mesh(
          new THREE.BoxGeometry(0.008, 0.044, 0.036),
          darkTitaniumMat,
        );
        fin.position.set(sideSign * 0.058, 0.085 + fIdx * 0.052, -0.012);
        fin.rotation.z = sideSign * -0.35;
        fa.add(fin);
      }
    }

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

  // Measured nape and shoulder clearance in the fitted bind pose.
  const shoulderY = RPM_UNSCALED_SHOULDER_Y * cloned.scale.y; // ≈ 1.474 m on a 1.88 m frame
  const collarY = shoulderY + 0.166 * (cloned.scale.y || 1); // ≈ 1.642 m right at the nape of APEX's neck!
  const capeLen = collarY - 0.29;

  // Measure exact mounted neck-nape & shoulder-blade back Z directly in modelPivot space so there is zero gap or clip
  modelPivot.updateMatrixWorld(true);
  const invPivotForCape = new THREE.Matrix4().copy(modelPivot.matrixWorld).invert();
  const meshToPivot = new THREE.Matrix4();
  const vProbe = new THREE.Vector3();
  let measuredNeckZ = Infinity;
  let measuredTrapZ = Infinity;
  cloned.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.geometry) return;
    if (usingCustomTripoMesh && !obj.userData.tripoHuman) return;
    const p = obj.geometry.attributes.position;
    if (!p) return;
    meshToPivot.multiplyMatrices(invPivotForCape, obj.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      vProbe.fromBufferAttribute(p, i).applyMatrix4(meshToPivot);
      if (Math.abs(vProbe.x) < 0.095 && vProbe.y >= collarY - 0.026 && vProbe.y <= collarY + 0.020) {
        if (vProbe.z < measuredNeckZ) measuredNeckZ = vProbe.z;
      }
      if (Math.abs(vProbe.x) < 0.21 && vProbe.y >= collarY - 0.24 && vProbe.y <= collarY - 0.05) {
        if (vProbe.z < measuredTrapZ) measuredTrapZ = vProbe.z;
      }
    }
  });

  const collarBaseZ =
    measuredNeckZ < Infinity ? measuredNeckZ - 0.006 : usingCustomTripoMesh ? -0.096 : -0.126;
  const trapDepth =
    measuredTrapZ < Infinity
      ? Math.max(0.026, collarBaseZ - (measuredTrapZ - 0.016))
      : usingCustomTripoMesh
        ? 0.068
        : 0.038;

  const capeGeo = new THREE.PlaneGeometry(0.86, capeLen, 32, 26);
  capeGeo.translate(0, -capeLen * 0.5, 0); // y runs from 0.0 (neck collar) down to -capeLen (hem)!
  const posAttr = capeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i); // 0.0 at neck collar -> -capeLen at bottom hem
    const x = posAttr.getX(i);
    const nx = x / 0.43; // -1 .. +1 across width
    const t = Math.max(0, -y / capeLen);
    const trapFlare = THREE.MathUtils.smoothstep(t, 0.0, 0.096);
    const widthScale = 0.36 + 0.255 * trapFlare + 0.31 * t;
    posAttr.setX(i, x * widthScale);

    // Slope outer collar tabs downward along APEX's trapezius ridge while wrapping gently into the neck/clavicle seam
    const collarSlopeY = -0.038 * (nx * nx) * (1 - THREE.MathUtils.smoothstep(t, 0.0, 0.13));
    const collarWrap = (1 - THREE.MathUtils.smoothstep(t, 0.0, 0.09)) * (nx * nx) * 0.024;
    const trapSweep = THREE.MathUtils.smoothstep(t, 0.0, 0.09);
    posAttr.setZ(i, collarWrap - trapSweep * trapDepth - Math.sin(t * Math.PI) * 0.022);
    const hem = t * t * (nx * nx * 0.09 + 0.013 * Math.sin(nx * 10));
    posAttr.setY(i, y + collarSlopeY + hem);
  }
  capeGeo.computeVertexNormals();
  const capeBasePositions = new Float32Array(posAttr.array as Float32Array);

  const capeMesh = new THREE.Mesh(
    capeGeo,
    superman ? new THREE.MeshPhysicalMaterial({
      name:'Crimson cape', color:0xd00b20, sheen:.48, sheenColor:0xff5454,
      roughness:.72, normalMap:carbonNorm, normalScale:new THREE.Vector2(.12,.12), side:THREE.DoubleSide,
    }) : createCapeMaterial(carbonNorm),
  );
  if (posAttr instanceof THREE.BufferAttribute) posAttr.setUsage(THREE.DynamicDrawUsage);
  capeMesh.frustumCulled = false;
  // Anchor collar right at the base of APEX's neck and store exact rest Neck-to-collar offsets for live animation
  capeMesh.position.set(0, collarY, collarBaseZ);
  if (bones.neck) {
    const neckRestInPivot = modelPivot.worldToLocal(
      bones.neck.bone.getWorldPosition(new THREE.Vector3()),
    );
    capeMesh.userData.neckOffsetY = collarY - neckRestInPivot.y;
    capeMesh.userData.neckOffsetZ = collarBaseZ - neckRestInPivot.z;
    capeMesh.userData.neckRestZ = neckRestInPivot.z;
  } else {
    capeMesh.userData.neckOffsetY = 0.092 * (cloned.scale.y || 1);
    capeMesh.userData.neckOffsetZ = usingCustomTripoMesh ? -0.061 : -0.092;
    capeMesh.userData.neckRestZ = -0.035;
  }
  capeMesh.castShadow = true;
  modelPivot.add(capeMesh);

  // Electric PointLight Aura (deep cobalt, flickers in the engine) — held off the chest so the suit stays black
  const auraLight = new THREE.PointLight(0x2f6bff, 1.2, 16, 1.6);
  auraLight.position.set(0, 1.15, 0.75);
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

// Shared PBR horror materials & shaders for hyper-realistic articulated Zombies (`readyplayer.me.glb`)!
let zombieMaterialsReady = false;
const zombieSkinDetailMaps: {
  normalMap?: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
} = {};

const cachedZombieSkinMats = new Map<string, THREE.MeshPhysicalMaterial>();
const cachedZombieTopMats = new Map<string, THREE.MeshStandardMaterial>();
const cachedZombieBotMats = new Map<number, THREE.MeshStandardMaterial>();
const cachedZombieHeadwearMats = new Map<number, THREE.MeshStandardMaterial>();
let cachedZombieBeardMat: THREE.MeshStandardMaterial | null = null;
let cachedZombieBootMat: THREE.MeshStandardMaterial | null = null;

const zombieTopPalettes = [
  0x6b7268, // Sweat-stained ash green tee
  0x7c2d2d, // Blood-darkened crimson resort shirt
  0x2c3440, // Ripped charcoal security polo
  0x9a8f7c, // Soiled weathered Miami linen
  0x2f4338, // Torn olive camp shirt
  0x4a3b47, // Faded bruised plum top
];
const zombieBotPalettes = [0x262b26, 0x1e242e, 0x332d28, 0x2b3036, 0x1a1c20];
const zombieSkinTints: Record<ZombieArchetype, readonly number[]> = {
  sprinter: [0x9da39a, 0x8f9991, 0xa89f96],
  leaper: [0x76857d, 0x697a74],
  brute: [0x6e786c, 0x636c63],
};

const necroticEyeMat = new THREE.MeshPhysicalMaterial({
  color: 0xc2c8bd,
  emissive: new THREE.Color(0x521210),
  emissiveIntensity: 0.42,
  roughness: 0.06,
  metalness: 0.04,
  clearcoat: 1.0,
});
const leaperEyeMat = new THREE.MeshPhysicalMaterial({
  color: 0xb2ccc4,
  emissive: new THREE.Color(0x136f63),
  emissiveIntensity: 0.62,
  roughness: 0.06,
  metalness: 0.05,
  clearcoat: 1.0,
});
const bloodiedTeethMat = new THREE.MeshPhysicalMaterial({
  color: 0xac7d75,
  roughness: 0.22,
  metalness: 0.02,
  clearcoat: 0.85,
});

function initRealZombieMaterials(): void {
  if (zombieMaterialsReady) return;
  zombieMaterialsReady = true;
  if (typeof HTMLCanvasElement === 'undefined') return;
  synthesizePBRFromImage('/assets/characters/zombie_skin_albedo.jpg', 'crimson-necrotic').then(
    (maps) => {
      zombieSkinDetailMaps.normalMap = maps.normalMap;
      zombieSkinDetailMaps.roughnessMap = maps.roughnessMap;
      for (const mat of cachedZombieSkinMats.values()) {
        if (!mat.normalMap) {
          mat.normalMap = maps.normalMap;
          mat.normalScale.set(1.25, 1.25);
        }
        mat.needsUpdate = true;
      }
    },
  );
}

function getZombieSkinMaterial(
  orig: THREE.MeshStandardMaterial | null,
  archetype: ZombieArchetype,
  tintVariant: number,
  isHead: boolean,
): THREE.MeshPhysicalMaterial {
  const tints = zombieSkinTints[archetype];
  const tintHex = tints[tintVariant % tints.length];
  const key = `${archetype}:${isHead ? 'h' : 'b'}:${tintVariant % tints.length}`;
  const cached = cachedZombieSkinMats.get(key);
  if (cached) return cached;

  const isBrute = archetype === 'brute';
  const mat = new THREE.MeshPhysicalMaterial({
    map: orig?.map ?? null,
    normalMap: orig?.normalMap ?? zombieSkinDetailMaps.normalMap ?? null,
    normalScale: new THREE.Vector2(1.55, 1.55),
    color: tintHex,
    roughness: 0.52,
    metalness: 0.03,
    clearcoat: 0.42,
    clearcoatRoughness: 0.30,
    sheen: 0.28,
    sheenRoughness: 0.48,
    sheenColor: new THREE.Color(0x9ab0b8),
    envMapIntensity: 1.26,
    emissive: new THREE.Color(isBrute ? 0x5c1106 : 0x090404),
    emissiveIntensity: isBrute ? 0.28 : 0.06,
  });
  mat.customProgramCacheKey = () => `apex-zombie-flesh-${archetype}-v2`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZombieLocalPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZombieLocalPos = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZombieLocalPos;\nfloat zSkinSq(float x) { return x * x; }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float fleshLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        // Cadaverous pale/cyanotic pallor preserving pore detail, tendon ridges & sub-dermal vein networks
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(fleshLuma * 0.90, fleshLuma * 0.96, fleshLuma * 0.88), 0.54);
        float mottle = sin(vZombieLocalPos.x * 38.0 + vZombieLocalPos.z * 29.0) * cos(vZombieLocalPos.y * 34.0);
        float veinWave = abs(sin(vZombieLocalPos.x * 82.0 + sin(vZombieLocalPos.y * 28.0) * 2.4) + cos(vZombieLocalPos.y * 64.0 - vZombieLocalPos.z * 52.0) * 0.55);
        float veinMask = (1.0 - smoothstep(0.0, 0.085, veinWave)) * 0.42;
        diffuseColor.rgb *= 0.93 + mottle * 0.08;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.19, 0.26), veinMask);

        // Sunken dark bruised sockets around eye region
        float eyeBand = exp(-zSkinSq((vZombieLocalPos.y - 1.71) / 0.038)) * step(0.03, vZombieLocalPos.z);
        float eyePair = exp(-zSkinSq((abs(vZombieLocalPos.x) - 0.032) / 0.022));
        diffuseColor.rgb *= mix(1.0, 0.36, clamp(eyeBand * eyePair * 1.15, 0.0, 0.86));

        // Wet coagulated crimson blood streaking mouth/chin/neck & clawed hands/forearms
        float mouthBleed = exp(-zSkinSq((vZombieLocalPos.y - 1.60) / 0.068)) * exp(-zSkinSq(vZombieLocalPos.x / 0.048)) * step(0.035, vZombieLocalPos.z);
        float handBleed = smoothstep(0.26, 0.44, abs(vZombieLocalPos.x)) * (0.55 + 0.45 * sin(vZombieLocalPos.x * 24.0 + vZombieLocalPos.y * 19.0));
        float splatter = clamp(mouthBleed * 1.15 + handBleed * 0.65, 0.0, 1.0);
        vec3 clottedBlood = vec3(0.28, 0.024, 0.026);
        diffuseColor.rgb = mix(diffuseColor.rgb, clottedBlood, splatter * 0.86);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float mouthWet = exp(-zSkinSq((vZombieLocalPos.y - 1.60) / 0.068)) * exp(-zSkinSq(vZombieLocalPos.x / 0.048)) * step(0.035, vZombieLocalPos.z);
        float handWet = smoothstep(0.26, 0.44, abs(vZombieLocalPos.x));
        float wetBlood = clamp(mouthWet + handWet * 0.55, 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.12, wetBlood * 0.88);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float zRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
        float zRim = zRimF * zRimF * zRimF;
        reflectedLight.indirectDiffuse += vec3(0.036, 0.044, 0.052) * zRim;
        `,
      );
  };

  cachedZombieSkinMats.set(key, mat);
  return mat;
}

function getZombieOutfitTopMaterial(
  orig: THREE.MeshStandardMaterial | null,
  archetype: ZombieArchetype,
  variant: number,
): THREE.MeshStandardMaterial {
  const isBrute = archetype === 'brute';
  const key = isBrute ? 'brute' : `${archetype}:${variant % zombieTopPalettes.length}`;
  const cached = cachedZombieTopMats.get(key);
  if (cached) return cached;

  const mat = orig ? orig.clone() : new THREE.MeshStandardMaterial();
  mat.color.setHex(
    isBrute ? 0x1b1e24 : archetype === 'leaper' ? 0x20322f : zombieTopPalettes[variant % zombieTopPalettes.length],
  );
  mat.roughness = isBrute ? 0.52 : 0.74;
  mat.metalness = isBrute ? 0.28 : 0.04;
  if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.5, 1.5);
  mat.customProgramCacheKey = () => 'apex-zombie-cloth-top-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZClothPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZClothPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZClothPos;\nfloat zClothSq(float x) { return x * x; }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float grimeNoise = clamp(0.5 + 0.5 * sin(vZClothPos.x * 22.0 + vZClothPos.y * 14.0) * cos(vZClothPos.z * 24.0), 0.0, 1.0);
        float collarStain = exp(-zClothSq((vZClothPos.y - 1.38) / 0.14)) * step(-0.02, vZClothPos.z);
        float bloodSplash = smoothstep(0.62, 0.92, grimeNoise) * clamp(collarStain + exp(-zClothSq((vZClothPos.y - 1.12) / 0.16)) * 0.7, 0.0, 1.0);
        diffuseColor.rgb *= mix(0.86, 0.52, grimeNoise * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.02, 0.022), bloodSplash * 0.82);
        `,
      );
  };

  cachedZombieTopMats.set(key, mat);
  return mat;
}

const hpBgGeo = new THREE.PlaneGeometry(0.92, 0.09);
const hpFillGeo = new THREE.PlaneGeometry(0.88, 0.06);
const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090910, side: THREE.DoubleSide });

/**
 * Builds an upright, anatomically realistic 35,000-triangle Vicious Zombie (`readyplayer.me.glb`)
 * driven by our calibrated bone-space quaternion solver + animated snarling jaw morphs!
 */
// A sculpt can be worn by several sizes of infected. Only the immutable
// mesh data is shared. Each spawn binds its own bones and damage material.
const infectedMeshes = new WeakMap<GLTF, WeakMap<GLTF, THREE.BufferGeometry[]>>();

export function buildRealZombie(
  readyPlayerGltf: GLTF,
  archetype: ZombieArchetype,
  tripoGltf?: GLTF | null,
  variantSeed = 0,
): RealZombieRig {
  initRealZombieMaterials();

  const isBrute = archetype === 'brute';
  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  if (isBrute) ao.scale.setScalar(1.28);
  root.add(ao);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  const isRPMBase = cloned.getObjectByName('Wolf3D_Head') !== undefined;
  const isSoldierBase = cloned.getObjectByName('vanguard_Mesh') !== undefined;
  const isMixamoHumanBase = !isRPMBase && cloned.getObjectByName('mixamorig:Hips') !== undefined;
  if (isSoldierBase) {
    // Soldier.glb's inner Character root faces -Z in bind pose; pre-rotate by +PI around Y inside cloned
    // BEFORE calibrateHumanSkeleton so +Z is forward and +X is left across all 20 bones!
    const charNode = cloned.getObjectByName('Character') ?? cloned.children[0];
    if (charNode) {
      charNode.quaternion.premultiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
      );
    }
  }
  let baseUnitNormalize = 1;
  if (!isRPMBase) {
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const rawH = box.max.y - box.min.y;
    if (rawH > 0.1 && rawH < 1.35) {
      baseUnitNormalize = 1.82 / rawH;
      cloned.position.y = -box.min.y * baseUnitNormalize;
    } else if (isMixamoHumanBase && !isSoldierBase && rawH > 1.35 && rawH < 1.68) {
      baseUnitNormalize = 1.72 / rawH;
    }
  }
  if (isBrute) {
    // Towering heavy mutated juggernaut (~2.14m broad build)
    cloned.scale.set(1.24 * baseUnitNormalize, 1.15 * baseUnitNormalize, 1.26 * baseUnitNormalize);
  } else if (archetype === 'leaper') {
    cloned.scale.set(0.91 * baseUnitNormalize, 0.94 * baseUnitNormalize, 0.95 * baseUnitNormalize);
  } else {
    const sVar = 0.93 + (Math.abs(variantSeed) % 5) * 0.015;
    cloned.scale.set(sVar * baseUnitNormalize, (sVar + ((variantSeed % 3) - 1) * 0.012) * baseUnitNormalize, sVar * baseUnitNormalize);
  }
  bodyPivot.add(cloned);

  let bones = calibrateHumanSkeleton(cloned);
  const eyeMat = archetype === 'leaper' ? leaperEyeMat : necroticEyeMat;
  const botKey = variantSeed % zombieBotPalettes.length;

  const shadowMeshes: THREE.Mesh[] = [];
  const jawMeshes: THREE.Mesh[] = [];

  cloned.traverse((obj) => {
    const cleanBone = obj.name.replace(/^mixamorig:/, '');
    // Curl zombie fingers asymmetrically into splayed, crooked, ravenous hooked claws!
    if (/^(Left|Right)Hand(Index|Middle|Ring|Pinky)1$/.test(cleanBone)) {
      obj.rotateX(-0.12);
      if (cleanBone.includes('Index')) obj.rotateZ(cleanBone.startsWith('Left') ? 0.16 : -0.16);
      if (cleanBone.includes('Pinky')) obj.rotateZ(cleanBone.startsWith('Left') ? -0.18 : 0.18);
    } else if (/^(Left|Right)Hand(Index|Middle|Ring|Pinky)[23]$/.test(cleanBone)) {
      obj.rotateX(1.24);
    } else if (/^(Left|Right)HandThumb[23]$/.test(cleanBone)) {
      obj.rotateX(0.68);
    }

    if (obj instanceof THREE.Mesh) {
      obj.receiveShadow = true;
      const orig = obj.material instanceof THREE.MeshStandardMaterial ? obj.material : null;
      if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) {
        jawMeshes.push(obj);
      }

      if (isRPMBase && (obj.name === 'Wolf3D_Headwear' || obj.name === 'Mesh')) {
        const showHair = !isBrute && Math.abs(variantSeed) % 3 !== 0;
        obj.visible = showHair;
        if (showHair && orig) {
          const hwKey = variantSeed % 3;
          let hwMat = cachedZombieHeadwearMats.get(hwKey);
          if (!hwMat) {
            hwMat = orig.clone();
            hwMat.color.setHex([0x28292b, 0x3b332c, 0x1e2226][hwKey]);
            hwMat.roughness = 0.88;
            cachedZombieHeadwearMats.set(hwKey, hwMat);
          }
          obj.material = hwMat;
          obj.castShadow = true;
          shadowMeshes.push(obj);
        }
      } else if (obj.name === 'Wolf3D_Beard') {
        const showBeard = Math.abs(variantSeed) % 2 === 1;
        obj.visible = showBeard;
        if (showBeard && orig) {
          if (!cachedZombieBeardMat) {
            cachedZombieBeardMat = orig.clone();
            cachedZombieBeardMat.color.setHex(0x2a1c19);
            cachedZombieBeardMat.roughness = 0.86;
          }
          obj.material = cachedZombieBeardMat;
        }
      } else if (obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
        obj.material = eyeMat;
      } else if (obj.name === 'Wolf3D_Teeth') {
        obj.material = bloodiedTeethMat;
      } else if (obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') {
        obj.material = getZombieSkinMaterial(
          orig,
          archetype,
          variantSeed,
          obj.name === 'Wolf3D_Head',
        );
        if (obj.name === 'Wolf3D_Head') {
          obj.castShadow = true;
          shadowMeshes.push(obj);
        }
      } else if (obj.name === 'Wolf3D_Outfit_Top') {
        obj.material = getZombieOutfitTopMaterial(orig, archetype, variantSeed);
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Bottom') {
        let botMat = cachedZombieBotMats.get(botKey);
        if (!botMat) {
          botMat = orig ? orig.clone() : new THREE.MeshStandardMaterial();
          botMat.color.setHex(zombieBotPalettes[botKey]);
          botMat.roughness = 0.84;
          if (botMat.normalMap) botMat.normalScale = new THREE.Vector2(1.4, 1.4);
          cachedZombieBotMats.set(botKey, botMat);
        }
        obj.material = botMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Footwear') {
        if (!cachedZombieBootMat) {
          cachedZombieBootMat = orig ? orig.clone() : new THREE.MeshStandardMaterial();
          cachedZombieBootMat.color.setHex(0x16171a);
          cachedZombieBootMat.roughness = 0.62;
          cachedZombieBootMat.metalness = 0.18;
        }
        obj.material = cachedZombieBootMat;
      } else if (!isRPMBase) {
        // Preserve baked Tripo3D zombie PBR (`zombie_rigged_tripo.glb`), or convert Mixamo humans
        // (`Michelle.glb` female sprinter / `Soldier.glb` armored SWAT infected) with necrotic pallor & blood!
        if (orig) {
          const zMat = orig.clone();
          zMat.roughness = Math.max(0.56, orig.roughness);
          zMat.envMapIntensity = 1.26;
          if (obj.name === 'vanguard_visor') {
            zMat.color.setHex(0x3a0c0c);
            zMat.emissive = new THREE.Color(0x7f1d1d);
            zMat.emissiveIntensity = 0.35;
            zMat.roughness = 0.22;
          } else if (isMixamoHumanBase) {
            const zTint = isSoldierBase ? 0x6e7872 : [0xb4c2b8, 0x9fb0aa, 0xc2b8a8][Math.abs(variantSeed) % 3];
            zMat.color.multiply(new THREE.Color(zTint));
            zMat.onBeforeCompile = (shader) => {
              shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vMixZPos;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMixZPos = position;');
              shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vMixZPos;')
                .replace(
                  '#include <color_fragment>',
                  `#include <color_fragment>
                   float mLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                   diffuseColor.rgb = mix(diffuseColor.rgb, vec3(mLuma * 0.84, mLuma * 0.92, mLuma * 0.84), 0.58);
                   float goreWave = sin(vMixZPos.x * 0.22 + vMixZPos.y * 0.17) * cos(vMixZPos.z * 0.25 + vMixZPos.y * 0.13);
                   float chestBlood = smoothstep(0.32, 0.78, goreWave * 0.5 + 0.5) * smoothstep(85.0, 155.0, abs(vMixZPos.y) + abs(vMixZPos.z));
                   diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.022, 0.024), chestBlood * 0.62);
                  `,
                )
                .replace(
                  '#include <lights_fragment_end>',
                  `#include <lights_fragment_end>
                   float mzRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
                   float mzRim = mzRimF * mzRimF * mzRimF;
                   reflectedLight.indirectDiffuse += vec3(0.034, 0.042, 0.050) * mzRim;
                  `,
                );
            };
          }
          obj.material = zMat;
        }
        obj.castShadow = true;
        shadowMeshes.push(obj);
      }
    }
  });

  const mountedHead = cloned.getObjectByName('Wolf3D_Head') as THREE.SkinnedMesh | null;
  if (tripoGltf && mountedHead?.skeleton) {
    let skins = infectedMeshes.get(readyPlayerGltf);
    if (!skins) infectedMeshes.set(readyPlayerGltf, skins = new WeakMap());
    let parts = skins.get(tripoGltf);
    if (!parts) skins.set(tripoGltf, parts = []);
    // Compute weights in the source rig's bind space, before applying the
    // character's height and build. Traversal order is fixed for a given GLB.
    const size = cloned.scale.clone();
    cloned.scale.setScalar(1);
    cloned.updateMatrixWorld(true);
    const mounted = mountTripoGlbOnApexSkeleton(tripoGltf, cloned, mountedHead.skeleton, {}, parts);
    cloned.scale.copy(size);
    cloned.updateMatrixWorld(true);
    if (mounted) {
      bones = calibrateHumanSkeleton(cloned);
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.userData.tripoHuman) {
            obj.castShadow = true;
            shadowMeshes.push(obj);
          } else if (obj.name.startsWith('Wolf3D_') || obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
            obj.visible = false;
          }
        }
      });
    }
  }

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, isBrute ? 2.28 : 1.98, 0);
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
    jawMeshes,
    archetype,
    variantSeed,
  };
}

const hpFillMats: Record<ZombieArchetype, THREE.MeshBasicMaterial> = {
  sprinter: new THREE.MeshBasicMaterial({ color: 0xff1a3c, side: THREE.DoubleSide }),
  leaper: new THREE.MeshBasicMaterial({ color: 0x00ffe1, side: THREE.DoubleSide }),
  brute: new THREE.MeshBasicMaterial({ color: 0xff6600, side: THREE.DoubleSide }),
};

const beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
const beaconMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
const civShirtTints = [
  0xf4f6f8, // Crisp Miami Linen
  0x5b82a6, // Ocean Chambray
  0xc87a5b, // Sunbaked Terracotta
  0x5f7464, // Tropical Olive
  0x2c4668, // Biscayne Navy Polo
  0xd8cbb8, // Warm Sand Cotton
  0xa85566, // Muted Coral Henley
  0x7c8b99, // Harbor Slate
  0x6b4c5e, // Plum Casual
];
const civPantTints = [0x334155, 0x4b5563, 0x6b5e4c, 0x2c384a, 0x8b7e6a, 0x3f4652];
const civSkinTones = [0xeccbb6, 0xd8ad90, 0xbc896a, 0x8f5d40, 0xf2d7c6, 0xa67354];
const civHairTints = [0x1a1715, 0x3b2618, 0x634227, 0x9e784a, 0x4c535e, 0x6e331f, 0x28221e];
const civShoeTints = [0xf1f5f9, 0x1e222a, 0x78583f, 0x24364e, 0x475569, 0xd6cfc2];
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
const cachedCivHairClones = new Map<number, THREE.MeshStandardMaterial>();
const cachedCivShoeClones = new Map<number, THREE.MeshStandardMaterial>();
let cachedCivEyeMat: THREE.MeshPhysicalMaterial | null = null;
const _accScaleVec = new THREE.Vector3();

// Shared static VRAM geometry & material pool for all civilian/SWAT wearable accessories (zero duplicate mobile buffers!)
const sharedAccGeos = {
  gunSlide: new THREE.BoxGeometry(0.034, 0.19, 0.044),
  gunGrip: new THREE.BoxGeometry(0.030, 0.055, 0.105),
  gunLight: new THREE.CylinderGeometry(0.009, 0.009, 0.055, 8),
  glassLens: new THREE.BoxGeometry(0.052, 0.034, 0.012),
  glassBridge: new THREE.BoxGeometry(0.132, 0.008, 0.014),
  capCrown: new THREE.SphereGeometry(0.108, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
  capBrim: new THREE.BoxGeometry(0.145, 0.010, 0.095),
  packBag: new THREE.BoxGeometry(0.25, 0.34, 0.13),
  packPocket: new THREE.BoxGeometry(0.20, 0.16, 0.045),
  packStrap: new THREE.BoxGeometry(0.038, 0.28, 0.19),
  watch: new THREE.CylinderGeometry(0.036, 0.036, 0.022, 10),
  phoneBody: new THREE.BoxGeometry(0.075, 0.14, 0.014),
  phoneScreen: new THREE.PlaneGeometry(0.064, 0.12),
  cup: new THREE.CylinderGeometry(0.038, 0.028, 0.125, 8),
};
const sharedAccMats = {
  gunMetal: new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.34, metalness: 0.82 }),
  gunGrip: new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.75, metalness: 0.12 }),
  glassFrames: [
    new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.28, metalness: 0.25 }),
    new THREE.MeshStandardMaterial({ color: 0xc69c4e, roughness: 0.28, metalness: 0.85 }),
  ],
  glassLenses: [
    new THREE.MeshPhysicalMaterial({ color: 0x0b1622, roughness: 0.08, metalness: 0.35, clearcoat: 1.0 }),
    new THREE.MeshPhysicalMaterial({ color: 0x1c140e, roughness: 0.08, metalness: 0.35, clearcoat: 1.0 }),
  ],
  caps: [0x1e3a5f, 0xd8d2c5, 0x991b1b, 0x27352a].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.82 }),
  ),
  packs: [0x27303f, 0x6b4f3a, 0x3f4d3b, 0x7c2d12].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78 }),
  ),
  packStrap: new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.85 }),
  watches: [
    new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.25, metalness: 0.88 }),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.88 }),
  ],
  phoneBody: new THREE.MeshBasicMaterial({ color: 0x1e293b }),
  phoneScreen: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
  cupWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }),
  cupKraft: new THREE.MeshStandardMaterial({ color: 0xc2854c, roughness: 0.6 }),
};

/**
 * Builds a 100% UPRIGHT, lifelike 35,000-triangle Vice City Civilian (`readyplayer.me.glb`)
 * preserving the GLB's real 400KB baked fabric textures, wrinkle normal maps & diverse skin tones!
 */
export function buildRealisticCivilian(
  readyPlayerGltf: GLTF,
  seed: number,
  tripoGltf?: GLTF | null,
  tripoMeshName?: string,
  isPolice = false,
  poseHint?: 'carbine_ready',
): CivilianExactRig {
  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  ao.scale.setScalar(0.85);
  root.add(ao);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  const isRPMBase = cloned.getObjectByName('Wolf3D_Head') !== undefined;
  const isSoldierBase = cloned.getObjectByName('vanguard_Mesh') !== undefined;
  const isMichelleBase =
    !isRPMBase &&
    !isSoldierBase &&
    (cloned.getObjectByName('Ch03') !== undefined ||
      cloned.getObjectByName('mixamorig:Hips') !== undefined);
  const isTripoNativeRigBase =
    !isRPMBase &&
    !isSoldierBase &&
    !isMichelleBase &&
    cloned.getObjectByName('Hip') !== undefined;
  if (isSoldierBase) {
    const charNode = cloned.getObjectByName('Character') ?? cloned.children[0];
    if (charNode) {
      charNode.quaternion.premultiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
      );
    }
  }
  let baseUnitNormalize = 1;
  if (isTripoNativeRigBase) {
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const rawH = box.max.y - box.min.y;
    if (rawH > 0.1 && rawH < 1.35) {
      baseUnitNormalize = 1.85 / rawH;
      cloned.position.y = -box.min.y * baseUnitNormalize;
    }
  }
  // Realistic human stature diversity: 5'6"–5'9" women (Michelle), 6'0" SWAT Vanguard / Tripo SWAT, 5'8"–6'0" men (RPM)
  const heightScale = isMichelleBase
    ? 1.04 + (seed % 4) * 0.022
    : isSoldierBase || isTripoNativeRigBase
      ? 0.99 + (seed % 3) * 0.015
      : 0.95 + (seed % 4) * 0.02;
  const widthTaper = isPolice ? 1.03 : 0.96 + (seed % 5) * 0.022;
  cloned.scale.set(
    heightScale * widthTaper * baseUnitNormalize,
    heightScale * baseUnitNormalize,
    heightScale * widthTaper * baseUnitNormalize,
  );
  root.add(cloned);

  let bones = calibrateHumanSkeleton(cloned);
  const topIdx = seed % civShirtTints.length;
  const botIdx = seed % civPantTints.length;
  const skinIdx = seed % civSkinTones.length;
  const shadowMeshes: THREE.Mesh[] = [];
  const faceMeshes: THREE.Mesh[] = [];
  const hasRightHandProp = !isPolice && seed % 3 !== 2;
  const propVariant = hasRightHandProp ? seed % 3 : -1;

  cloned.traverse((obj) => {
    // Natural anatomical finger cascade (eliminates stiff flat T-pose mannequin paddles) + snug prop/weapon grip!
    const cleanFinger = obj.name.replace(/^mixamorig:/, '');
    const fingerMatch =
      /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(cleanFinger) ??
      /^(L|R)_(Thumb|Index|Mid|Middle|Ring|Pinky)0?([123])$/.exec(cleanFinger);
    if (fingerMatch) {
      const isLeftHand = fingerMatch[1] === 'Left' || fingerMatch[1] === 'L';
      const digit = fingerMatch[2] === 'Mid' ? 'Middle' : fingerMatch[2];
      const jointIdx = Number(fingerMatch[3]);
      const grippingGun = isPolice && (isSoldierBase || isTripoNativeRigBase) && isLeftHand;
      const grippingProp = !isPolice && hasRightHandProp && !isLeftHand;
      if (grippingGun) {
        if (digit === 'Thumb') {
          obj.rotateX(0.45);
          obj.rotateZ(0.28);
        } else if (digit === 'Index') {
          // Trigger-finger index discipline along frame/guard
          obj.rotateX(jointIdx === 1 ? 0.25 : 0.52);
        } else {
          obj.rotateX(jointIdx === 1 ? 0.85 : 1.05);
        }
      } else if (grippingProp) {
        if (digit === 'Thumb') {
          obj.rotateX(0.42);
          obj.rotateZ(-0.24);
        } else {
          obj.rotateX(propVariant === 0 ? 0.58 : 0.78);
        }
      } else {
        // Relaxed living human finger cascade (Index lightest curl -> Pinky deepest natural curl)
        const cascade =
          digit === 'Index'
            ? 0.14
            : digit === 'Middle'
              ? 0.21
              : digit === 'Ring'
                ? 0.28
                : digit === 'Pinky'
                  ? 0.35
                  : 0.12;
        obj.rotateX(cascade * (jointIdx === 3 ? 0.7 : 1.0));
      }
    }

    if (obj instanceof THREE.Mesh) {
      obj.receiveShadow = true;
      if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) {
        faceMeshes.push(obj);
      }
      const orig = obj.material instanceof THREE.MeshStandardMaterial ? obj.material : null;
      if (isSoldierBase && orig) {
        const swatMat = orig.clone();
        swatMat.envMapIntensity = 1.3;
        if (obj.name === 'vanguard_visor') {
          swatMat.color.setHex(0x162436);
          swatMat.roughness = 0.14;
          swatMat.metalness = 0.82;
        } else {
          // Tactical VCPD SWAT dark navy / urban slate armor tint
          swatMat.color.multiply(new THREE.Color(seed % 2 === 0 ? 0x8ea4c8 : 0x9aa4b2));
          swatMat.roughness = Math.max(0.46, orig.roughness);
        }
        obj.material = swatMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (isTripoNativeRigBase && orig) {
        const tripoRigMat = orig.clone();
        tripoRigMat.envMapIntensity = 1.32;
        if (tripoRigMat.normalMap) {
          tripoRigMat.normalScale = new THREE.Vector2(1.38, 1.38);
        }
        tripoRigMat.customProgramCacheKey = () => 'apex-tripo-rigged-swat-v1';
        tripoRigMat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
               float trLuma = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
               diffuseColor.rgb *= mix(1.22, 1.0, smoothstep(0.04, 0.34, trLuma));
              `,
            )
            .replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
               float trRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
               float trRim = trRimF * trRimF * trRimF;
               reflectedLight.indirectDiffuse += diffuseColor.rgb * trRim * 0.24 + vec3(0.028, 0.036, 0.048) * trRim;
              `,
            );
        };
        obj.material = tripoRigMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (isMichelleBase && orig) {
        const femMat = orig.clone();
        femMat.envMapIntensity = 1.24;
        const shirtShift = new THREE.Color(civShirtTints[topIdx]);
        femMat.onBeforeCompile = (shader) => {
          shader.uniforms.uFemTint = { value: shirtShift };
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uFemTint;')
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
               // Re-tint only high-saturation fabric regions so skin, hair, eyes, and white sneakers stay natural!
               float maxCh = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
               float minCh = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
               float satCh = maxCh - minCh;
               float isTurquoiseTop = smoothstep(0.14, 0.30, satCh) * step(diffuseColor.r, diffuseColor.g + 0.04);
               float lumCh = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
               diffuseColor.rgb = mix(diffuseColor.rgb, uFemTint * (0.45 + lumCh * 0.95), isTurquoiseTop * 0.85);
              `,
            )
            .replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
               float femRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
               float femRim = femRimF * femRimF * femRimF;
               reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.22 + vec3(0.024, 0.022, 0.022)) * femRim;
              `,
            );
        };
        obj.material = femMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Headwear') {
        obj.visible = seed % 3 === 0;
      } else if ((obj.name === 'Wolf3D_Hair' || obj.name === 'Wolf3D_Beard') && orig) {
        if (obj.name === 'Wolf3D_Beard') {
          obj.visible = seed % 2 === 1;
        }
        const hairIdx = (seed * 3 + 1) % civHairTints.length;
        const hairKey = hairIdx * 2 + (obj.name === 'Wolf3D_Hair' ? 0 : 1);
        let hMat = cachedCivHairClones.get(hairKey);
        if (!hMat) {
          hMat = orig.clone();
          hMat.color.setHex(civHairTints[hairIdx]);
          hMat.roughness = 0.64;
          hMat.metalness = 0.06;
          hMat.envMapIntensity = 1.18;
          cachedCivHairClones.set(hairKey, hMat);
        }
        obj.material = hMat;
      } else if (obj.name === 'Wolf3D_Outfit_Footwear' && orig) {
        const shoeIdx = (seed * 5 + 2) % civShoeTints.length;
        let sMat = cachedCivShoeClones.get(shoeIdx);
        if (!sMat) {
          sMat = orig.clone();
          sMat.color.setHex(civShoeTints[shoeIdx]);
          sMat.roughness = 0.56;
          sMat.envMapIntensity = 1.18;
          cachedCivShoeClones.set(shoeIdx, sMat);
        }
        obj.material = sMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if ((obj.name === 'EyeLeft' || obj.name === 'EyeRight') && orig) {
        if (!cachedCivEyeMat) {
          cachedCivEyeMat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map: orig.map ?? null,
            roughness: 0.04,
            metalness: 0.04,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.75,
          });
        }
        obj.material = cachedCivEyeMat;
      } else if (obj.name === 'Wolf3D_Outfit_Top' && orig) {
        let mat = cachedCivTopClones.get(topIdx);
        if (!mat) {
          mat = orig.clone();
          mat.color.setHex(civShirtTints[topIdx]);
          mat.roughness = 0.76;
          mat.envMapIntensity = 1.22;
          if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.6, 1.6);
          mat.customProgramCacheKey = () => 'apex-civ-cloth-sheen-v1';
          mat.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
               float clothRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
               float clothRim = clothRimF * clothRimF * clothRimF;
               reflectedLight.indirectDiffuse += diffuseColor.rgb * clothRim * 0.24;
              `,
            );
          };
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
          mat.roughness = 0.8;
          mat.envMapIntensity = 1.2;
          if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.55, 1.55);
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
          mat.roughness = 0.58;
          mat.envMapIntensity = 1.22;
          if (mat.normalMap) mat.normalScale = new THREE.Vector2(1.38, 1.38);
          mat.customProgramCacheKey = () => 'apex-human-skin-sss-v1';
          mat.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
               // Warm dermal subsurface wrap & peach-fuzz grazing rim (polynomial multiply avoids mobile pow(0,y) NaNs)
               float skinRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
               float skinRim = skinRimF * skinRimF * skinRimF;
               reflectedLight.indirectDiffuse += (diffuseColor.rgb * vec3(1.08, 0.86, 0.78) * 0.22 + vec3(0.026, 0.022, 0.020)) * skinRim;
              `,
            );
          };
          cachedCivSkinClones.set(key, mat);
        }
        obj.material = mat;
        if (obj.name === 'Wolf3D_Head') {
          obj.castShadow = true;
          shadowMeshes.push(obj);
        }
      }
    }
  });

  let needsHandgunProp = isSoldierBase || isTripoNativeRigBase;
  const mountedHead = cloned.getObjectByName('Wolf3D_Head') as THREE.SkinnedMesh | null;
  if (tripoGltf && mountedHead?.skeleton) {
    const mounted = mountTripoGlbOnApexSkeleton(tripoGltf, cloned, mountedHead.skeleton, {
      meshName: tripoMeshName,
      policeRig: isPolice,
      poseHint,
    });
    if (mounted) {
      bones = calibrateHumanSkeleton(cloned);
      if (poseHint === 'carbine_ready') {
        bones.isCarbineReadySwat = true;
      }
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.userData.tripoHuman) {
            obj.castShadow = true;
            shadowMeshes.push(obj);
            if (obj.userData.tripoWideAPose) needsHandgunProp = true;
          } else if (obj.name.startsWith('Wolf3D_') || obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
            obj.visible = false;
          }
        }
      });
    }
  }

  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.position.set(0, 2.08, 0);
  beaconMesh.visible = false;
  root.add(beaconMesh);

  cloned.updateMatrixWorld(true);
  const attachMeterScaledAccessory = (cb: CalibratedBone | undefined, acc: THREE.Object3D) => {
    if (!cb) return;
    const ws = Math.abs(cb.bone.getWorldScale(_accScaleVec).y) || 1;
    acc.scale.multiplyScalar((cloned.scale.y || 1) / ws);
    cb.bone.add(acc);
  };

  // Mount shared-VRAM 3D tactical service weapon in LeftHand for SWAT Soldier & Sci-Fi Tactical police rigs
  if (isPolice && needsHandgunProp && bones.leftHand) {
    const gunGroup = new THREE.Group();
    const slide = new THREE.Mesh(sharedAccGeos.gunSlide, sharedAccMats.gunMetal);
    slide.position.set(0, 0.11, 0.015);
    const grip = new THREE.Mesh(sharedAccGeos.gunGrip, sharedAccMats.gunGrip);
    grip.position.set(0, 0.045, -0.028);
    grip.rotation.x = 0.22;
    const tacLight = new THREE.Mesh(sharedAccGeos.gunLight, sharedAccMats.gunMetal);
    tacLight.position.set(0, 0.13, -0.014);
    gunGroup.add(slide, grip, tacLight);
    if (isTripoNativeRigBase) {
      // Align gun top slide (+Z) onto Tripo L_Hand's radial thumb/index edge (+X) so barrel points straight downrange
      gunGroup.rotation.y = Math.PI / 2;
    }
    attachMeterScaledAccessory(bones.leftHand, gunGroup);
  }

  // Sculpted 3D wearable civilian details sharing a single static VRAM geometry/material pool across phones & tablets!
  if (!isPolice) {
    // 1. Eyewear: Miami Wayfarer / Aviator Sunglasses (~45% of street pedestrians)
    if (bones.head && seed % 9 < 4) {
      const glasses = new THREE.Group();
      const frameMat = sharedAccMats.glassFrames[seed % 2];
      const lensMat = sharedAccMats.glassLenses[seed % 3 === 0 ? 0 : 1];
      const leftLens = new THREE.Mesh(sharedAccGeos.glassLens, lensMat);
      leftLens.position.set(0.034, 0.072, 0.102);
      const rightLens = new THREE.Mesh(sharedAccGeos.glassLens, lensMat);
      rightLens.position.set(-0.034, 0.072, 0.102);
      const bridge = new THREE.Mesh(sharedAccGeos.glassBridge, frameMat);
      bridge.position.set(0, 0.084, 0.101);
      glasses.add(leftLens, rightLens, bridge);
      attachMeterScaledAccessory(bones.head, glasses);
    }

    // 2. Baseball Cap / Sun Visor (~25% of civilians without built-in RPM headwear)
    if (bones.head && !isMichelleBase && seed % 3 !== 0 && seed % 4 === 1) {
      const cap = new THREE.Group();
      const capMat = sharedAccMats.caps[seed % 4];
      const crown = new THREE.Mesh(sharedAccGeos.capCrown, capMat);
      crown.position.set(0, 0.105, -0.004);
      const brim = new THREE.Mesh(sharedAccGeos.capBrim, capMat);
      brim.position.set(0, 0.102, 0.105);
      brim.rotation.x = 0.12;
      cap.add(crown, brim);
      attachMeterScaledAccessory(bones.head, cap);
    }

    // 3. Daypack Backpack with Shoulder Straps (~30% of pedestrians/tourists)
    if (bones.chest && seed % 10 < 3) {
      const pack = new THREE.Group();
      const packMat = sharedAccMats.packs[seed % 4];
      const bag = new THREE.Mesh(sharedAccGeos.packBag, packMat);
      bag.position.set(0, 0.06, -0.145);
      bag.castShadow = true;
      const pocket = new THREE.Mesh(sharedAccGeos.packPocket, packMat);
      pocket.position.set(0, -0.01, -0.22);
      const lStrap = new THREE.Mesh(sharedAccGeos.packStrap, sharedAccMats.packStrap);
      lStrap.position.set(0.095, 0.09, -0.01);
      const rStrap = new THREE.Mesh(sharedAccGeos.packStrap, sharedAccMats.packStrap);
      rStrap.position.set(-0.095, 0.09, -0.01);
      pack.add(bag, pocket, lStrap, rStrap);
      attachMeterScaledAccessory(bones.chest, pack);
    }

    // 4. Metallic / Sport Wristwatch on Left Wrist (~50% of civilians)
    if (bones.leftForeArm && seed % 2 === 0) {
      const watch = new THREE.Mesh(
        sharedAccGeos.watch,
        sharedAccMats.watches[seed % 4 === 0 ? 0 : 1],
      );
      watch.position.set(0, 0.21, 0);
      attachMeterScaledAccessory(bones.leftForeArm, watch);
    }

    // 5. Everyday handheld props (smartphones, iced coffee cups, bodega bags)
    if (bones.rightHand && seed % 3 !== 2) {
      const pv = seed % 3;
      const handProp = new THREE.Group();
      if (pv === 0) {
        const phone = new THREE.Mesh(sharedAccGeos.phoneBody, sharedAccMats.phoneBody);
        const screen = new THREE.Mesh(sharedAccGeos.phoneScreen, sharedAccMats.phoneScreen);
        screen.position.z = 0.008;
        handProp.add(phone, screen);
        handProp.position.set(0.02, 0.07, 0.04);
        handProp.rotation.set(-0.4, 0, 0.2);
      } else {
        const cup = new THREE.Mesh(
          sharedAccGeos.cup,
          pv === 1 ? sharedAccMats.cupWhite : sharedAccMats.cupKraft,
        );
        handProp.add(cup);
        handProp.position.set(0.015, 0.06, 0.035);
      }
      attachMeterScaledAccessory(bones.rightHand, handProp);
    }
  }

  return {
    root,
    bones,
    animPhase: (seed % 11) * 0.6,
    beaconMesh,
    shadowMeshes,
    isPolice,
    faceMeshes,
    propVariant,
  };
}

/**
 * Builds an ultra-fast static seated 3D Civilian Driver inside vehicle cockpits
 * with diverse skin tones, hairstyles/caps/sunglasses, neck, shoulders & steering-wheel arms
 * (eliminating 1,470,000 unnecessary skinned triangles across 42 moving traffic cars!).
 */
const driverNeckGeo = new THREE.CylinderGeometry(0.044, 0.052, 0.085, 8);
const driverArmGeo = new THREE.CapsuleGeometry(0.042, 0.26, 4, 8);
const driverGlassesGeo = new THREE.BoxGeometry(0.135, 0.032, 0.024);
const driverHairColors = [0x181920, 0x3b281c, 0x6b4a2b, 0xb88b4a, 0x4b5563];
const driverHairMats = driverHairColors.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86 }),
);
const driverSkinMats = civSkinTones.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.58 }),
);
const driverGlassesMat = new THREE.MeshPhysicalMaterial({
  color: 0x11161f,
  roughness: 0.12,
  metalness: 0.4,
  clearcoat: 1.0,
});

export function buildSeatedCarDriver(
  _readyPlayerGltf: GLTF,
  seed: number,
): THREE.Group {
  const driverGroup = new THREE.Group();
  const sIdx = Math.abs(seed);
  const topMat = civTopMats[sIdx % civTopMats.length];
  const skinMat = driverSkinMats[sIdx % driverSkinMats.length];
  const hairMat = driverHairMats[sIdx % driverHairMats.length];

  const torso = new THREE.Mesh(driverTorsoGeo, topMat);
  torso.position.set(0, 0.56, -0.04);
  torso.rotation.x = -0.18;
  driverGroup.add(torso);

  const neck = new THREE.Mesh(driverNeckGeo, skinMat);
  neck.position.set(0, 0.78, -0.065);
  driverGroup.add(neck);

  const head = new THREE.Mesh(driverHeadGeo, skinMat);
  head.position.set(0, 0.88, -0.08);
  driverGroup.add(head);

  const hair = new THREE.Mesh(driverHeadGeo, hairMat);
  hair.scale.set(1.04, 0.94, 1.05);
  hair.position.set(0, 0.91, -0.1);
  driverGroup.add(hair);

  if (sIdx % 2 === 0) {
    const shades = new THREE.Mesh(driverGlassesGeo, driverGlassesMat);
    shades.position.set(0, 0.885, 0.025);
    driverGroup.add(shades);
  }

  // Left & right arms reaching forward at 10-and-2 onto the steering wheel
  for (const side of [-1, 1]) {
    const upperArm = new THREE.Mesh(driverArmGeo, topMat);
    upperArm.position.set(side * 0.18, 0.63, 0.08);
    upperArm.rotation.set(1.12, side * -0.18, 0);
    const foreArm = new THREE.Mesh(driverArmGeo, skinMat);
    foreArm.scale.set(0.85, 0.88, 0.85);
    foreArm.position.set(side * 0.135, 0.61, 0.28);
    foreArm.rotation.set(1.42, side * -0.25, 0);
    driverGroup.add(upperArm, foreArm);
  }

  return driverGroup;
}
