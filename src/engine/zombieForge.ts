import * as THREE from 'three';
import { relaxZombieSkin } from './zombieSkin';
import { bindInfectedLeg, plantInfectedFeet } from './zombieGait';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ZombieArchetype } from './combatMath';
import type { RealZombieRig, ZombieAnimParams } from './imageCharacterForge';

/**
 * Zombies built from the Tripo3D model shown in 80003.png. The raw export (`assets/zombie 3d model.glb`: a static
 * ~2M-triangle mesh) ships as `public/assets/models/zombie_tripo.glb` (~36k triangles, 1K WebP textures, Draco):
 *
 *   npx @gltf-transform/cli optimize "assets/zombie 3d model.glb" public/assets/models/zombie_tripo.glb \
 *     --compress draco --texture-compress webp --texture-size 1024 --simplify-ratio 0.018 --simplify-error 0.01
 *
 * The mesh has no skeleton and is sculpted mid-stride, so it is skinned here onto a skeleton fitted to that pose
 * (TRIPO_ZOMBIE_JOINTS) and the run cycle is written as offsets that pass back through the sculpt at phase π/2.
 */
export const ZOMBIE_TRIPO_URL = '/assets/models/zombie_tripo.glb';

type V3 = [number, number, number];

/** The sculpt runs ~38° off +Z; this yaw makes it run straight down +Z (the engine's facing direction). */
const MODEL_YAW = THREE.MathUtils.degToRad(-38);
const LEAPER_YAW = THREE.MathUtils.degToRad(31);

/** Joint centres in the normalised model (1 unit tall, feet at y = 0) after MODEL_YAW: +Y up, +Z forward, +X = its left. */
export const TRIPO_ZOMBIE_JOINTS: Record<string, V3> = {
  hips: [0, 0.49, -0.06],
  spine: [0, 0.59, -0.01],
  chest: [0, 0.7, 0.05],
  neck: [0, 0.8, 0.13],
  head: [0, 0.855, 0.19],
  crown: [0.01, 0.99, 0.24],
  lShoulder: [0.16, 0.81, 0.09],
  lElbow: [0.303, 0.72, -0.021],
  lWrist: [0.395, 0.582, -0.015],
  lFingers: [0.43, 0.47, 0],
  rShoulder: [-0.16, 0.82, 0.1],
  rElbow: [-0.269, 0.653, 0.155],
  rWrist: [-0.225, 0.538, 0.28],
  rFingers: [-0.17, 0.44, 0.35],
  lHip: [0.085, 0.47, -0.05],
  lKnee: [0.062, 0.356, 0.181],
  lAnkle: [0.052, 0.094, 0.059],
  lToe: [0.02, 0.03, 0.22],
  rHip: [-0.085, 0.47, -0.07],
  rKnee: [-0.085, 0.273, -0.203],
  rAnkle: [-0.06, 0.205, -0.435],
  rToe: [-0.04, 0.04, -0.45],
};

export type TripoZombieSculptVariant = 'default' | 'leaper' | 'shambler' | 'stalker';

/** Joint centres in normalised `zombie_leaper_tripo.glb` (+31 deg Y aligned down +Z). */
const TRIPO_LEAPER_JOINTS: Record<string, V3> = {
  hips: [0.02, 0.42, -0.22],
  spine: [0.0, 0.50, -0.09],
  chest: [-0.02, 0.60, 0.06],
  neck: [-0.04, 0.74, 0.10],
  head: [-0.045, 0.84, 0.14],
  crown: [-0.05, 0.96, 0.16],
  lShoulder: [0.17, 0.65, 0.01],
  lElbow: [0.20, 0.44, 0.08],
  lWrist: [0.21, 0.23, 0.15],
  lFingers: [0.21, 0.16, 0.21],
  rShoulder: [-0.201, 0.664, 0.01],
  rElbow: [-0.261, 0.62, 0.184],
  rWrist: [-0.23, 0.594, 0.375],
  rFingers: [-0.184, 0.566, 0.577],
  lHip: [0.12, 0.40, -0.22],
  lKnee: [0.17, 0.24, -0.20],
  lAnkle: [0.145, 0.092, -0.44],
  lToe: [0.21, 0.03, -0.34],
  rHip: [-0.14, 0.40, -0.23],
  rKnee: [-0.23, 0.24, -0.14],
  rAnkle: [-0.319, 0.094, -0.274],
  rToe: [-0.29, 0.025, -0.16],
};

/** Joint centres in normalised `zombie_shambler_tripo.glb` (`Zombies.glb`, natively facing +Z). */
export const TRIPO_SHAMBLER_JOINTS: Record<string, V3> = {
  hips: [0.005, 0.467, -0.016],
  spine: [0.032, 0.579, 0.0],
  chest: [0.044, 0.705, -0.038],
  neck: [0.060, 0.797, -0.064],
  head: [0.041, 0.895, -0.043],
  crown: [0.038, 0.985, -0.040],
  lShoulder: [0.195, 0.755, -0.095],
  lElbow: [0.352, 0.725, -0.125],
  lWrist: [0.445, 0.698, -0.102],
  lFingers: [0.515, 0.690, -0.092],
  rShoulder: [-0.185, 0.745, 0.012],
  rElbow: [-0.335, 0.680, 0.065],
  rWrist: [-0.415, 0.545, 0.142],
  rFingers: [-0.475, 0.435, 0.195],
  lHip: [0.115, 0.445, -0.018],
  lKnee: [0.185, 0.272, 0.002],
  lAnkle: [0.328, 0.089, 0.010],
  lToe: [0.345, 0.024, 0.085],
  rHip: [-0.120, 0.445, -0.028],
  rKnee: [-0.177, 0.265, -0.083],
  rAnkle: [-0.303, 0.088, -0.194],
  rToe: [-0.325, 0.026, -0.105],
};

/** Joint centres in normalised `zombie_stalker_tripo.glb` (`Zombies (1).glb`, natively facing +Z). */
export const TRIPO_STALKER_JOINTS: Record<string, V3> = {
  hips: [0.016, 0.476, -0.127],
  spine: [0.039, 0.583, -0.077],
  chest: [0.032, 0.693, -0.059],
  neck: [0.072, 0.802, -0.027],
  head: [0.138, 0.892, -0.030],
  crown: [0.165, 0.985, -0.020],
  lShoulder: [0.185, 0.748, -0.088],
  lElbow: [0.295, 0.715, -0.122],
  lWrist: [0.24, 0.555, -0.23],
  lFingers: [0.174, 0.534, -0.26],
  rShoulder: [-0.165, 0.735, -0.035],
  rElbow: [-0.33, 0.452, 0.064],
  rWrist: [-0.315, 0.207, 0.21],
  rFingers: [-0.319, 0.079, 0.22],
  lHip: [0.145, 0.445, -0.105],
  lKnee: [0.299, 0.23, -0.021],
  lAnkle: [0.323, 0.098, -0.081],
  lToe: [0.368, 0.022, -0.018],
  rHip: [-0.085, 0.428, -0.105],
  rKnee: [-0.129, 0.234, -0.062],
  rAnkle: [-0.149, 0.105, -0.206],
  rToe: [-0.178, 0.022, -0.160],
};

export type TripoZombieBoneName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'lUpperArm' | 'lForeArm' | 'lHand' | 'rUpperArm' | 'rForeArm' | 'rHand'
  | 'lThigh' | 'lShin' | 'lFoot' | 'rThigh' | 'rShin' | 'rFoot';

interface TripoBoneDef {
  name: TripoZombieBoneName;
  parent: number;
  from: string;
  to: string;
  /** Rough limb radius; skinning compares distances to each bone relative to it. */
  radius: number;
}

export const TRIPO_ZOMBIE_BONES: TripoBoneDef[] = [
  { name: 'hips', parent: -1, from: 'hips', to: 'spine', radius: 0.12 },
  { name: 'spine', parent: 0, from: 'spine', to: 'chest', radius: 0.13 },
  { name: 'chest', parent: 1, from: 'chest', to: 'neck', radius: 0.13 },
  { name: 'neck', parent: 2, from: 'neck', to: 'head', radius: 0.07 },
  // Generous so the jaw & chin follow the head rather than the hunched chest below them
  { name: 'head', parent: 3, from: 'head', to: 'crown', radius: 0.13 },
  { name: 'lUpperArm', parent: 2, from: 'lShoulder', to: 'lElbow', radius: 0.05 },
  { name: 'lForeArm', parent: 5, from: 'lElbow', to: 'lWrist', radius: 0.042 },
  { name: 'lHand', parent: 6, from: 'lWrist', to: 'lFingers', radius: 0.04 },
  { name: 'rUpperArm', parent: 2, from: 'rShoulder', to: 'rElbow', radius: 0.05 },
  { name: 'rForeArm', parent: 8, from: 'rElbow', to: 'rWrist', radius: 0.042 },
  { name: 'rHand', parent: 9, from: 'rWrist', to: 'rFingers', radius: 0.04 },
  { name: 'lThigh', parent: 0, from: 'lHip', to: 'lKnee', radius: 0.08 },
  { name: 'lShin', parent: 11, from: 'lKnee', to: 'lAnkle', radius: 0.06 },
  { name: 'lFoot', parent: 12, from: 'lAnkle', to: 'lToe', radius: 0.05 },
  { name: 'rThigh', parent: 0, from: 'rHip', to: 'rKnee', radius: 0.08 },
  { name: 'rShin', parent: 14, from: 'rKnee', to: 'rAnkle', radius: 0.06 },
  { name: 'rFoot', parent: 15, from: 'rAnkle', to: 'rToe', radius: 0.05 },
];

/** World height of the crouched sculpt per archetype (a ~1.8 m man in a deep running crouch; the brute is bigger). */
const ARCHETYPE_SCALE: Record<ZombieArchetype, number> = { sprinter: 1.6, leaper: 1.55, brute: 1.95 };
const ARCHETYPE_TINT: Record<ZombieArchetype, number> = { sprinter: 0xffffff, leaper: 0xe2e5ea, brute: 0xc4c9b0 };

/**
 * Adds skinIndex / skinWeight to geometry in the joint space above. Each vertex follows the bone whose segment is
 * nearest relative to that bone's radius, blended with a parent or child bone only, so limbs that merely touch
 * (a hand beside a thigh) never pull on each other.
 */
export function skinTripoZombieGeometry(
  geometry: THREE.BufferGeometry,
  joints: Record<string, V3> = TRIPO_ZOMBIE_JOINTS,
): void {
  const pos = geometry.attributes.position;
  const bones = TRIPO_ZOMBIE_BONES;
  const isLeaper = joints === TRIPO_LEAPER_JOINTS;
  const isWidePackZombie = joints === TRIPO_SHAMBLER_JOINTS || joints === TRIPO_STALKER_JOINTS;
  const segs = bones.map(
    (b) => new THREE.Line3(new THREE.Vector3(...joints[b.from]), new THREE.Vector3(...joints[b.to])),
  );
  const adjacent = bones.map((b, i) => bones.map((c, k) => k === b.parent || c.parent === i));
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  const dist = new Float32Array(bones.length);
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    // The stalker's hanging hand overlaps the shin in height. Separate
    // the two by depth so that the arm never stretches with the stride.
    const hangingHand = joints === TRIPO_STALKER_JOINTS && p.y < 0.39 && p.z > 0.007 && p.x < -0.185;
    const reachingHand = isLeaper && p.y < 0.52 && p.z > -0.055 && p.x > 0;
    // The leaper's outstretched fingertips wrap across the face in X.
    // In depth they lie well beyond its jaw and move with the wrist.
    const leadArm = isLeaper && p.z > 0.31 && p.y > 0.43 && p.y < 0.78;
    let best = 0;
    for (let b = 0; b < bones.length; b++) {
      const bName = bones[b].name;
      if ((leadArm && (b < 9 || b > 10)) ||
          (hangingHand && (b < 8 || b > 10)) || (reachingHand && (b < 5 || b > 7))) {
        dist[b] = 1e6;
      } else if (isLeaper && p.y < 0.34 && b < 11 && !reachingHand) {
        dist[b] = 1e6;
      } else if (
        isLeaper &&
        !leadArm && p.x > -0.135 &&
        (bName === 'rUpperArm' || bName === 'rForeArm' || bName === 'rHand')
      ) {
        dist[b] = 1e6;
      } else if (isLeaper && p.x < -0.145 && p.z > 0.25 && (bName === 'head' || bName === 'chest')) {
        dist[b] = 1e6;
      } else if (
        isWidePackZombie && !hangingHand &&
        (Math.abs(p.x) < 0.15 || p.y < 0.33) &&
        (bName.includes('Arm') || bName.includes('Hand'))
      ) {
        dist[b] = 1e6;
      } else if (
        joints === TRIPO_SHAMBLER_JOINTS &&
        Math.abs(p.x) > 0.29 &&
        p.y > 0.34 &&
        (bName.includes('Thigh') || bName.includes('Shin') || bName === 'hips' || bName === 'spine')
      ) {
        dist[b] = 1e6;
      } else {
        dist[b] = segs[b].closestPointToPoint(p, true, q).distanceTo(p) / bones[b].radius;
      }
      if (dist[b] < dist[best]) best = b;
    }
    let second = -1;
    for (let b = 0; b < bones.length; b++) {
      if (adjacent[best][b] && (second < 0 || dist[b] < dist[second])) second = b;
    }
    const w1 = 1 / (dist[best] * dist[best] + 1e-4);
    const w2 = second >= 0 && dist[second] < dist[best] * 2.5 ? 1 / (dist[second] * dist[second] + 1e-4) : 0;
    skinIndex[i * 4] = best;
    skinIndex[i * 4 + 1] = Math.max(0, second);
    skinWeight[i * 4] = w1 / (w1 + w2);
    skinWeight[i * 4 + 1] = w2 / (w1 + w2);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
}

// ------------------------------------------------------------------------------------------------
// Leg cycle. Angles live in the sagittal (YZ) plane: alpha = thigh forward of straight down, beta = shin forward of
// straight down, kappa = knee flexion (alpha - beta), delta = toe below horizontal. A bone's rotation.x of +θ swings
// a downward limb back by θ, so the thigh takes alpha_rest - alpha and the shin kappa - kappa_rest.
// ------------------------------------------------------------------------------------------------

interface LegRest {
  hipY: number;
  thigh: number;
  shin: number;
  foot: number;
  alpha: number;
  beta: number;
  kappa: number;
  delta: number;
}

function legRest(side: 'l' | 'r'): LegRest {
  const J = TRIPO_ZOMBIE_JOINTS;
  const hip = J[`${side}Hip`];
  const knee = J[`${side}Knee`];
  const ankle = J[`${side}Ankle`];
  const toe = J[`${side}Toe`];
  const alpha = Math.atan2(knee[2] - hip[2], hip[1] - knee[1]);
  const beta = Math.atan2(ankle[2] - knee[2], knee[1] - ankle[1]);
  return {
    hipY: hip[1],
    thigh: Math.hypot(knee[2] - hip[2], knee[1] - hip[1]),
    shin: Math.hypot(ankle[2] - knee[2], ankle[1] - knee[1]),
    foot: Math.hypot(toe[2] - ankle[2], toe[1] - ankle[1]),
    alpha,
    beta,
    kappa: alpha - beta,
    delta: Math.atan2(ankle[1] - toe[1], toe[2] - ankle[2]),
  };
}

const LEG_L = legRest('l');
const LEG_R = legRest('r');

type CycleCurve = [number, number, number, number];

/** Smooth periodic curve through k0..k3 at ψ = 0, π/2, π, 3π/2 (mid-swing, foot strike, mid-stance, toe-off). */
function cycleCurve(k0: number, k1: number, k2: number, k3: number): CycleCurve {
  return [(k0 + k1 + k2 + k3) / 4, (k0 - k2) / 2, (k1 - k3) / 2, (k0 - k1 + k2 - k3) / 4];
}

function evalCycle(c: CycleCurve, psi: number): number {
  return c[0] + c[1] * Math.cos(psi) + c[2] * Math.sin(psi) + c[3] * Math.cos(2 * psi);
}

// The sculpt is foot strike on the left leg and toe-off on the right, so one shared cycle passes through both.
const THIGH_MID = (LEG_L.alpha + LEG_R.alpha) / 2;
const THIGH_AMP = (LEG_L.alpha - LEG_R.alpha) / 2;
const KNEE_CYCLE = cycleCurve(1.95, LEG_L.kappa, (LEG_L.kappa + LEG_R.kappa) / 2 + 0.12, LEG_R.kappa);
const FOOT_CYCLE = cycleCurve(0.95, LEG_L.delta, LEG_L.delta, LEG_R.delta);
/** Ankle height above the sole when the foot is flat. */
const HEEL_DROP = 0.085;

function lowestFootY(leg: LegRest, thigh: number, shin: number, foot: number): number {
  const a = leg.alpha - thigh;
  const b = leg.beta - thigh - shin;
  const d = leg.delta + thigh + shin + foot;
  const ankleY = leg.hipY - leg.thigh * Math.cos(a) - leg.shin * Math.cos(b);
  return Math.min(ankleY - leg.foot * Math.sin(d), ankleY - HEEL_DROP * Math.max(0.2, Math.cos(d - LEG_L.delta)));
}

const REST_LOWEST = Math.min(lowestFootY(LEG_L, 0, 0, 0), lowestFootY(LEG_R, 0, 0, 0));

function setLeg(
  b: Record<TripoZombieBoneName, THREE.Bone>,
  side: 'l' | 'r',
  alpha: number,
  kappa: number,
  delta: number,
  weight = 1,
): number {
  const leg = side === 'l' ? LEG_L : LEG_R;
  const thigh = weight * (leg.alpha - alpha);
  const shin = weight * (kappa - leg.kappa);
  const foot = weight * (delta - leg.delta) - thigh - shin;
  const [t, k, f] = side === 'l' ? [b.lThigh, b.lShin, b.lFoot] : [b.rThigh, b.rShin, b.rFoot];
  t.rotation.x = thigh;
  k.rotation.x = shin;
  f.rotation.x = foot;
  return lowestFootY(leg, thigh, shin, foot);
}

// ------------------------------------------------------------------------------------------------
// Template (shared skinned geometry & materials) and per-zombie rigs
// ------------------------------------------------------------------------------------------------

interface TripoTemplate {
  geometry: THREE.BufferGeometry;
  bounds: THREE.Sphere;
  materials: Record<ZombieArchetype, THREE.Material>;
  legs: ReturnType<typeof bindInfectedLeg>[];
  joints: Record<string, V3>;
  isLeaperSculpt: boolean;
  sculptVariant: TripoZombieSculptVariant;
}

const templateCache = new WeakMap<GLTF, TripoTemplate | null>();

/**
 * Per-archetype copy of the Tripo material, brightened so the dark clothes read clearly in the city: dark texels are
 * lifted far more than light ones (luma^0.7, hue kept, so skin doesn't wash out) plus a little self-lit fill for
 * building shadows.
 */
function zombieMaterial(base: THREE.Material, tint: number): THREE.Material {
  if (!(base instanceof THREE.MeshStandardMaterial)) return base;
  const m = base.clone();
  m.color.multiply(new THREE.Color(tint));
  m.roughness = Math.min(0.64, Math.max(0.42, m.roughness * 0.86));
  m.envMapIntensity = 1.34;
  if (m.normalMap) {
    m.normalScale = new THREE.Vector2(1.55, 1.55);
  }
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float zLuma = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
        diffuseColor.rgb *= min(pow(zLuma, -0.16), 1.52);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float tripoRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
        float tripoRim = tripoRimF * tripoRimF * tripoRimF;
        reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.24 + vec3(0.030, 0.036, 0.044)) * tripoRim;
        reflectedLight.indirectSpecular += vec3(0.022, 0.024, 0.026) * tripoRim;`,
      );
  };
  return m;
}

function getTripoTemplate(
  gltf: GLTF,
  sculptVariant?: TripoZombieSculptVariant,
): TripoTemplate | null {
  const cached = templateCache.get(gltf);
  if (cached !== undefined) return cached;
  let tpl: TripoTemplate | null = null;
  gltf.scene.updateMatrixWorld(true);
  const src = gltf.scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
  if (src) {
    const geometry = src.geometry.clone().applyMatrix4(src.matrixWorld);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const h = box.max.y - box.min.y;
    const autoLeaper =
      src.name.includes('6093d7be') ||
      (src.parent?.name?.includes('6093d7be') ?? false) ||
      (h > 1e-4 && (box.max.z - box.min.z) / h > 0.92 && (box.max.x - box.min.x) / h > 0.85);
    const resolvedVariant: TripoZombieSculptVariant =
      sculptVariant ?? (autoLeaper ? 'leaper' : 'default');
    const isAdditiveSculpt = resolvedVariant !== 'default';
    const joints =
      resolvedVariant === 'shambler'
        ? TRIPO_SHAMBLER_JOINTS
        : resolvedVariant === 'stalker'
          ? TRIPO_STALKER_JOINTS
          : resolvedVariant === 'leaper'
            ? TRIPO_LEAPER_JOINTS
            : TRIPO_ZOMBIE_JOINTS;
    const yawRad =
      resolvedVariant === 'leaper'
        ? LEAPER_YAW
        : resolvedVariant === 'default'
          ? MODEL_YAW
          : 0;
    if (h > 1e-4) {
      geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      geometry.scale(1 / h, 1 / h, 1 / h);
      if (yawRad !== 0) geometry.rotateY(yawRad);
      skinTripoZombieGeometry(geometry, joints);
      relaxZombieSkin(geometry, TRIPO_ZOMBIE_BONES.length);
      geometry.computeBoundingSphere();
      const bounds = geometry.boundingSphere!.clone();
      bounds.radius *= 1.6; // room for swinging limbs
      const base = Array.isArray(src.material) ? src.material[0] : src.material;
      tpl = {
        geometry,
        bounds,
        joints,
        legs: [bindInfectedLeg(geometry, joints, resolvedVariant, 'l'),
          bindInfectedLeg(geometry, joints, resolvedVariant, 'r')],
        isLeaperSculpt: isAdditiveSculpt,
        sculptVariant: resolvedVariant,
        materials: {
          sprinter: zombieMaterial(base, ARCHETYPE_TINT.sprinter),
          leaper: zombieMaterial(base, ARCHETYPE_TINT.leaper),
          brute: zombieMaterial(base, ARCHETYPE_TINT.brute),
        },
      };
    }
  }
  templateCache.set(gltf, tpl);
  return tpl;
}

export interface TripoZombieRig extends RealZombieRig {
  tripo: {
    bones: Record<TripoZombieBoneName, THREE.Bone>;
    legs: TripoTemplate['legs'];
    archetype: ZombieArchetype;
    /** World metres per model unit. */
    scale: number;
    isLeaperSculpt?: boolean;
    sculptVariant?: TripoZombieSculptVariant;
  };
}

export function isTripoZombieRig(rig: RealZombieRig): rig is TripoZombieRig {
  return 'tripo' in rig;
}

const hpBgGeo = new THREE.PlaneGeometry(0.92, 0.09);
const hpFillGeo = new THREE.PlaneGeometry(0.88, 0.06);
const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090910, side: THREE.DoubleSide });
const hpFillMats: Record<ZombieArchetype, THREE.MeshBasicMaterial> = {
  sprinter: new THREE.MeshBasicMaterial({ color: 0xff1a3c, side: THREE.DoubleSide }),
  leaper: new THREE.MeshBasicMaterial({ color: 0x00ffe1, side: THREE.DoubleSide }),
  brute: new THREE.MeshBasicMaterial({ color: 0xff6600, side: THREE.DoubleSide }),
};
const contactGeo = new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2);
let contactMat: THREE.MeshBasicMaterial | null = null;

function getContactMaterial(): THREE.MeshBasicMaterial {
  if (contactMat) return contactMat;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  contactMat = new THREE.MeshBasicMaterial({
    map: ctx ? new THREE.CanvasTexture(canvas) : null,
    transparent: true,
    opacity: ctx ? 1 : 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return contactMat;
}

/** Builds one zombie from the Tripo GLB (null when the GLB holds no usable mesh, so callers can fall back). */
export function buildTripoZombie(
  gltf: GLTF,
  archetype: ZombieArchetype,
  sculptVariant?: TripoZombieSculptVariant,
): TripoZombieRig | null {
  const tpl = getTripoTemplate(gltf, sculptVariant);
  if (!tpl) return null;
  const scale = ARCHETYPE_SCALE[archetype];

  const root = new THREE.Group();
  const contact = new THREE.Mesh(contactGeo, getContactMaterial());
  contact.position.y = 0.03;
  contact.scale.setScalar(scale / 1.6);
  root.add(contact);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);
  const model = new THREE.Group();
  model.scale.setScalar(scale);
  bodyPivot.add(model);

  const J = tpl.joints;
  const boneList = TRIPO_ZOMBIE_BONES.map((def) => {
    const bone = new THREE.Bone();
    bone.name = def.name;
    return bone;
  });
  TRIPO_ZOMBIE_BONES.forEach((def, i) => {
    const head = J[def.from];
    const origin = def.parent < 0 ? [0, 0, 0] : J[TRIPO_ZOMBIE_BONES[def.parent].from];
    boneList[i].position.set(head[0] - origin[0], head[1] - origin[1], head[2] - origin[2]);
    if (def.parent >= 0) boneList[def.parent].add(boneList[i]);
  });

  const mesh = new THREE.SkinnedMesh(tpl.geometry, tpl.materials[archetype]);
  mesh.add(boneList[0]);
  mesh.bind(new THREE.Skeleton(boneList));
  mesh.boundingSphere = tpl.bounds.clone();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  model.add(mesh);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.y = scale + 0.22;
  hpBarGroup.add(new THREE.Mesh(hpBgGeo, hpBgMat));
  const hpBarFill = new THREE.Mesh(hpFillGeo, hpFillMats[archetype]);
  hpBarFill.position.z = 0.006;
  hpBarGroup.add(hpBarFill);
  hpBarGroup.visible = false;
  root.add(hpBarGroup);

  const bones = {} as Record<TripoZombieBoneName, THREE.Bone>;
  TRIPO_ZOMBIE_BONES.forEach((def, i) => {
    bones[def.name] = boneList[i];
  });

  return {
    root,
    bodyPivot,
    bones: { modelRoot: model },
    hpBarGroup,
    hpBarFill,
    shadowMeshes: [mesh],
    tripo: { bones, scale, legs: tpl.legs, archetype, isLeaperSculpt: tpl.isLeaperSculpt, sculptVariant: tpl.sculptVariant },
  };
}

const smooth = THREE.MathUtils.smoothstep;

/**
 * Animates a Tripo zombie from the same inputs as the ReadyPlayerMe zombies: a crouched sprint whose stride grows
 * with speed (lowest foot kept on the ground), counter-swinging arms, a canted twitching head, heaving breath when
 * standing, three claw swipes, the leaper's pounce and the knock-back flail.
 */
export function animateTripoZombie(rig: TripoZombieRig, p: ZombieAnimParams): void {
  const b = rig.tripo.bones;
  for (const def of TRIPO_ZOMBIE_BONES) b[def.name].rotation.set(0, 0, 0);
  const pivot = rig.bodyPivot;
  pivot.position.set(0, 0, 0);
  pivot.rotation.set(0, 0, 0);

  const seed = p.seedId;
  const trackYaw = THREE.MathUtils.clamp(p.headTrackYaw ?? 0, -0.85, 0.85);
  const trackPitch = THREE.MathUtils.clamp(p.headTrackPitch ?? 0, -0.40, 0.50);
  const turnBank = THREE.MathUtils.clamp(p.turnBank ?? 0, -1, 1);
  const hunger = THREE.MathUtils.clamp(p.hungerReach ?? 0, 0, 1);
  const getUp = THREE.MathUtils.clamp(p.getUpBlend ?? 0, 0, 1);
  const lurk = THREE.MathUtils.clamp(p.lurkLookBlend ?? 0, 0, 1);
  const twitch = smooth(Math.sin(p.time * 4.2 + seed * 3.7), 0.84, 1) * Math.sin(p.time * 19 + seed) * 0.065;
  b.head.rotation.z = ((seed % 5) - 2) * 0.04 + twitch;
  b.head.rotation.y = twitch * 0.35 + trackYaw * 0.62;
  b.head.rotation.x = -trackPitch * 0.55;

  if (rig.tripo.isLeaperSculpt) {
    if (p.isLeaping) {
      const tuck = smooth(p.verticalSpeed ?? 0, -9, 5);
      pivot.position.set(0, 0.06 + 0.08 * tuck, 0.11);
      pivot.rotation.x = 0.08 + 0.14 * tuck;
      b.spine.rotation.x = -0.08 - 0.12 * tuck;
      b.chest.rotation.x = -0.09;
      b.rUpperArm.rotation.x = 0.08 - 0.38 * tuck;
      b.lUpperArm.rotation.x = -0.61 - 0.51 * tuck;
      b.lThigh.rotation.x = -0.21 - 0.48 * tuck;
      b.rThigh.rotation.x = 0.38 * tuck;
      b.lShin.rotation.x = 0.14 + 0.86 * tuck;
      b.rShin.rotation.x = 0.16 + 0.62 * tuck;
      return;
    }
    if (p.isRagdolling) {
      const collapse = THREE.MathUtils.clamp(p.ragdollCollapse ?? 0, 0, 1);
      const flail = Math.sin(p.time * 16 + seed) * (1 - collapse * 0.92);
      b.spine.rotation.x = THREE.MathUtils.lerp(-0.34, 0.08, collapse);
      b.chest.rotation.x = THREE.MathUtils.lerp(-0.22, 0.04, collapse);
      b.chest.rotation.y = flail * 0.22;
      b.head.rotation.x = THREE.MathUtils.lerp(-0.42, 0.14, collapse);
      b.rUpperArm.rotation.x = THREE.MathUtils.lerp(-0.85 + flail * 0.38, -0.22, collapse);
      b.lUpperArm.rotation.x = THREE.MathUtils.lerp(-0.78 - flail * 0.38, -0.18, collapse);
      b.lThigh.rotation.x = THREE.MathUtils.lerp(-0.38 + flail * 0.32, 0.12, collapse);
      b.rThigh.rotation.x = THREE.MathUtils.lerp(-0.24 - flail * 0.32, 0.08, collapse);
      b.lShin.rotation.x = THREE.MathUtils.lerp(0.65, 0.2, collapse);
      b.rShin.rotation.x = THREE.MathUtils.lerp(0.55, 0.16, collapse);
      return;
    }
    const spd = THREE.MathUtils.clamp(p.speedRatio, 0, 1);
    const phi = p.phase;
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    const stride = smooth(spd, 0.012, 0.22);
    const calm = 1 - stride;
    const breath = Math.sin(p.time * 3.1 + seed);
    const sway = Math.sin(p.time * 1.45 + seed * 2.1);
    const isShamblerSculpt = rig.tripo.sculptVariant === 'shambler';
    const isStalkerSculpt = rig.tripo.sculptVariant === 'stalker';
    pivot.position.x = sway * 0.018 * calm + s * 0.018 * stride;
    b.chest.rotation.z = -turnBank * 0.19 * stride;
    b.spine.rotation.x = 0.04 * breath + 0.09 * Math.sin(phi * 2) * stride + hunger * 0.12 + lurk * 0.10 * calm + 0.38 * getUp;
    b.hips.rotation.y = s * 0.12 * stride + sway * 0.04 * calm;
    b.chest.rotation.y = -s * 0.16 * stride + trackYaw * 0.22;
    const swing = Math.sin(phi + 0.28) * stride * (0.20 + 0.46 * spd);
    b.lUpperArm.rotation.x = swing + breath * 0.05 - hunger * 0.48;
    b.rUpperArm.rotation.x = -swing - breath * 0.05 - hunger * 0.48;
    b.lForeArm.rotation.x = -0.36 * stride - Math.max(0, -swing) * 0.43;
    b.rForeArm.rotation.x = -0.32 * stride - Math.max(0, swing) * 0.50;
    b.lHand.rotation.x = -0.14 * c * stride;
    b.rHand.rotation.x = 0.14 * c * stride;
    if (isShamblerSculpt) {
      // Fold Zombies.glb's horizontal +X left arm forward & down into a natural shambling/reaching claw posture
      b.lUpperArm.rotation.y = -0.82 - hunger * 0.22 + 0.18 * s * stride;
      b.lUpperArm.rotation.z = -0.34 + 0.08 * breath * calm;
      b.lForeArm.rotation.y = -0.28 - hunger * 0.18;
      b.rForeArm.rotation.x = -0.18 * Math.max(0, -c) * stride - hunger * 0.24;
    } else if (isStalkerSculpt) {
      b.lUpperArm.rotation.y = -0.38 - hunger * 0.20 + 0.16 * s * stride;
      b.lForeArm.rotation.x = -0.22 * stride - hunger * 0.24;
      b.rForeArm.rotation.x = -0.20 * Math.max(0, -c) * stride - hunger * 0.26;
    } else {
      // This sculpt already reaches ahead. Swing from its raised shoulder.
      b.rUpperArm.rotation.x = 0.31 - 0.52 * swing - 0.25 * hunger;
      b.rForeArm.rotation.x = -0.14 * stride + 0.075 * c;
      b.lUpperArm.rotation.x -= 0.27 * stride;
    }
    b.head.rotation.x += -0.06 * breath - 0.08 * stride + lurk * 0.12 * calm - 0.28 * getUp;
    b.head.rotation.y += Math.sin(p.time * 1.1 + seed * 3.1) * 0.16 * (calm + lurk * 0.6);
    if (p.clawProgress > 0.001) {
      const t = p.clawProgress;
      const wind = t < 0.26 ? smooth(t, 0, 0.26) : 1 - smooth(t, 0.26, 0.42);
      const slash = smooth(t, 0.24, 0.48) * (1 - smooth(t, 0.66, 1));
      pivot.position.z += 0.24 * slash - 0.05 * wind;
      const right = p.clawVariant === 1 ? 0.18 : 1;
      const left = p.clawVariant === 0 ? 0.18 : 1;
      const raised = rig.tripo.sculptVariant === 'leaper';
      b.rUpperArm.rotation.x += right * (raised ? -0.57 * wind + 0.05 * slash : 0.26 * wind - 0.91 * slash);
      b.rForeArm.rotation.x += right * (-0.42 * wind + 0.09 * slash);
      b.lUpperArm.rotation.x += left * (0.22 * wind - 0.94 * slash);
      b.lForeArm.rotation.x += left * (-0.38 * wind + 0.16 * slash);
      b.rHand.rotation.x += right * (0.20 * wind - 0.36 * slash);
      b.lHand.rotation.x += left * (0.20 * wind - 0.36 * slash);
      b.chest.rotation.y += (p.clawVariant === 1 ? -1 : 1) * (-0.28 * wind + 0.38 * slash);
      b.spine.rotation.x += -0.10 * wind + 0.26 * slash;
    }
    plantInfectedFeet(rig, p);
    return;
  }

  if (p.isLeaping) {
    // Pounce: body pitched at the prey, legs tucked, both claws reaching
    pivot.position.set(0, 0.08, 0.1);
    pivot.rotation.x = 0.32;
    b.spine.rotation.x = 0.15;
    b.head.rotation.x = -0.3;
    b.rUpperArm.rotation.x = -0.9;
    b.lUpperArm.rotation.set(-0.55, -0.8, 0);
    setLeg(b, 'l', 0.95, 1.75, 0.9);
    setLeg(b, 'r', 0.75, 1.5, 0.9);
    return;
  }
  if (p.isRagdolling) {
    // Blasted backwards: arched spine and flailing limbs while airborne, settling limp on pavement
    const collapse = THREE.MathUtils.clamp(p.ragdollCollapse ?? 0, 0, 1);
    const flail = Math.sin(p.time * 16 + seed) * (1 - collapse * 0.92);
    b.spine.rotation.x = THREE.MathUtils.lerp(-0.38, 0.06, collapse);
    b.chest.rotation.y = flail * 0.24;
    b.head.rotation.x = THREE.MathUtils.lerp(-0.45, 0.15, collapse);
    b.rUpperArm.rotation.x = THREE.MathUtils.lerp(-0.92 + flail * 0.42, -0.25, collapse);
    b.lUpperArm.rotation.set(
      THREE.MathUtils.lerp(-0.62, -0.18, collapse),
      THREE.MathUtils.lerp(-0.55 - flail * 0.4, -0.2, collapse),
      0,
    );
    setLeg(b, 'l', THREE.MathUtils.lerp(0.74 + flail * 0.32, 0.18, collapse), THREE.MathUtils.lerp(1.0, 0.25, collapse), 0.35);
    setLeg(b, 'r', THREE.MathUtils.lerp(0.32 - flail * 0.32, 0.12, collapse), THREE.MathUtils.lerp(0.8, 0.18, collapse), 0.35);
    return;
  }

  const spd = THREE.MathUtils.clamp(p.speedRatio, 0, 1);
  const move = smooth(spd, 0.01, 0.25);
  const stride = move * THREE.MathUtils.lerp(0.55, 1, smooth(spd, 0.4, 0.9));
  const phi = p.phase;
  const s = Math.sin(phi);

  // Right leg runs half a cycle behind the left; stride blends from the sculpted pose into the full cycle
  const lowest = Math.min(
    setLeg(b, 'l', THIGH_MID + THIGH_AMP * s, evalCycle(KNEE_CYCLE, phi), evalCycle(FOOT_CYCLE, phi), stride),
    setLeg(
      b,
      'r',
      THIGH_MID - THIGH_AMP * s,
      evalCycle(KNEE_CYCLE, phi + Math.PI),
      evalCycle(FOOT_CYCLE, phi + Math.PI),
      stride,
    ),
  );
  pivot.position.y = (REST_LOWEST - lowest) * rig.tripo.scale;

  // Pelvis & shoulders counter-rotate and the arms/forearms/claws swing opposite the legs; all are zero at the
  // sculpted phase (phi = pi/2 -> s = 1, mirror = 0, cos(phi) = 0) and peak half a cycle later
  const mirror = ((1 - s) / 2) * stride;
  const cPhi = Math.cos(phi) * stride;
  pivot.rotation.z = -turnBank * 0.13 * move;
  pivot.position.z = hunger * 0.05 * move;
  b.hips.rotation.y = 0.24 * mirror;
  b.chest.rotation.y = -0.34 * mirror + trackYaw * 0.18;
  b.chest.rotation.z = 0.06 * cPhi + turnBank * 0.06;
  b.spine.rotation.x = 0.06 * stride * Math.sin(2 * phi) + hunger * 0.12;
  b.neck.rotation.x = -0.07 * mirror - trackPitch * 0.30;
  b.neck.rotation.y = 0.10 * mirror + trackYaw * 0.34;
  const back = mirror * (0.82 + ((seed * 37) % 10) / 36);
  const flail = Math.sin(phi * 2 + seed) * 0.055 * stride;
  b.rUpperArm.rotation.x = back + flail - hunger * 0.52;
  b.rForeArm.rotation.x = -back * 0.36 - 0.14 * Math.max(0, cPhi) - hunger * 0.22;
  b.rHand.rotation.x = -0.28 * mirror + 0.12 * cPhi - hunger * 0.20;
  b.lUpperArm.rotation.x = -back * 0.46 - flail - hunger * 0.48;
  b.lUpperArm.rotation.y = -back * 0.68 * (1 - hunger * 0.55);
  b.lForeArm.rotation.x = -0.26 * mirror + 0.14 * Math.max(0, -cPhi) - hunger * 0.22;
  b.lHand.rotation.x = -0.24 * mirror - 0.12 * cPhi - hunger * 0.20;
  b.head.rotation.x += -0.05 * stride * Math.sin(2 * phi) - hunger * 0.08;
  b.head.rotation.y -= (0.24 * mirror - 0.34 * mirror) * 0.7;

  // Menacing stalker breath, weight sway, sniffing lurk, and spasmodic claw flex when standing (zero change when move == 1!)
  const calm = 1 - move;
  const heave = Math.sin(p.time * 3.1 + seed);
  const sway = Math.sin(p.time * 1.4 + seed * 2.1);
  const clawTwitch = Math.sin(p.time * 6.3 + seed * 1.7);
  pivot.position.x += sway * 0.016 * calm;
  pivot.position.y -= 0.022 * lurk * calm;
  b.hips.rotation.y += sway * 0.055 * calm;
  b.hips.rotation.z += sway * 0.026 * calm;
  b.spine.rotation.x += lurk * 0.11 * calm;
  b.chest.rotation.x += heave * 0.05 * calm;
  b.chest.rotation.y -= sway * 0.048 * calm;
  b.neck.rotation.z += sway * 0.03 * calm;
  b.rUpperArm.rotation.x += (heave * 0.08 - lurk * 0.12) * calm;
  b.rForeArm.rotation.x -= heave * 0.07 * calm;
  b.rHand.rotation.x += clawTwitch * 0.12 * calm;
  b.lUpperArm.rotation.y += heave * 0.07 * calm;
  b.lHand.rotation.x -= clawTwitch * 0.12 * calm;
  b.head.rotation.x += (-heave * 0.05 + lurk * 0.14) * calm;
  b.head.rotation.y += Math.sin(p.time * (1.1 + lurk * 0.7) + seed * 3.1) * (0.14 + lurk * 0.20) * calm;

  if (getUp > 0.01) {
    pivot.position.y -= 0.30 * getUp;
    b.spine.rotation.x += 0.42 * getUp;
    b.chest.rotation.x += 0.18 * getUp;
    b.head.rotation.x -= 0.34 * getUp;
    b.rUpperArm.rotation.x += 0.45 * getUp;
    b.lUpperArm.rotation.x -= 0.35 * getUp;
  }

  if (p.clawProgress > 0.001) {
    // Windup -> slash -> recovery, lunging chest, neck & hooked hands into the strike
    const t = p.clawProgress;
    const wind = t < 0.28 ? smooth(t, 0, 0.28) : 1 - smooth(t, 0.28, 0.42);
    const slash = smooth(t, 0.28, 0.5) * (1 - smooth(t, 0.65, 1));
    pivot.position.z += 0.24 * slash - 0.06 * wind;
    b.neck.rotation.x += -0.14 * wind + 0.18 * slash;
    if (p.clawVariant === 0) {
      b.rUpperArm.rotation.x += -1.05 * wind + 0.52 * slash;
      b.rForeArm.rotation.x += -0.62 * wind + 0.18 * slash;
      b.rHand.rotation.x += 0.25 * wind - 0.42 * slash;
      b.chest.rotation.y += -0.36 * wind + 0.48 * slash;
      b.spine.rotation.x += -0.12 * wind + 0.24 * slash;
    } else if (p.clawVariant === 1) {
      b.lUpperArm.rotation.y += 0.62 * wind - 1.28 * slash;
      b.lUpperArm.rotation.x += -0.52 * wind - 0.32 * slash;
      b.lForeArm.rotation.x += -0.35 * wind + 0.15 * slash;
      b.lHand.rotation.x += 0.22 * wind - 0.40 * slash;
      b.chest.rotation.y += 0.36 * wind - 0.48 * slash;
      b.spine.rotation.x += 0.20 * slash;
    } else {
      b.rUpperArm.rotation.x += -1.02 * wind + 0.48 * slash;
      b.lUpperArm.rotation.x += -0.92 * wind + 0.38 * slash;
      b.lUpperArm.rotation.y += -0.42 * wind;
      b.rHand.rotation.x += 0.24 * wind - 0.42 * slash;
      b.lHand.rotation.x += 0.24 * wind - 0.42 * slash;
      b.spine.rotation.x += -0.22 * wind + 0.34 * slash;
    }
  }

  plantInfectedFeet(rig, p);
  const flinch = THREE.MathUtils.clamp(p.hitFlinch ?? 0, 0, 1);
  if (flinch > 0.01) {
    const fSide = p.hitSide ?? (seed % 2 === 0 ? 1 : -1);
    b.spine.rotation.x -= 0.18 * flinch;
    b.chest.rotation.x -= 0.16 * flinch;
    b.chest.rotation.y += fSide * 0.30 * flinch;
    b.chest.rotation.z += fSide * 0.14 * flinch;
    b.head.rotation.x -= 0.32 * flinch;
    b.head.rotation.y += fSide * 0.26 * flinch;
  }
}
