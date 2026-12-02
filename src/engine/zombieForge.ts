import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ZombieArchetype } from './combatMath';

/**
 * Zombie looks for the three archetypes, matched to the Tripo3D reference renders in the repo root:
 *  - sprinter -> 80003.png: pale, bloodied ghoul with short black hair, glowing red eyes, a torn charcoal tee
 *    and ripped jeans.
 *  - brute    -> 80004.png: broad olive-skinned undead with a skull-like face, glowing yellow eyes, exposed ribs,
 *    a gaping gut wound, crossed leather straps, a ragged scarf, shoulder guards, bandage wraps, torn shorts and
 *    bare clawed feet.
 *  - leaper   -> 80005.png: gaunt, bald, ivory/clay-coloured ghoul in a shredded vest and trousers, barefoot,
 *    snarling in a deep hunched crouch.
 *
 * The ReadyPlayerMe rig is re-dressed in code: every surface is painted in the shader from bind-pose positions
 * (character metres, +Y up, +Z front, +X = character left), so no UVs or extra textures are needed. A real Tripo3D
 * export dropped at `public/assets/models/zombie_<archetype>_tripo.glb` replaces the procedural look: rigged
 * humanoid exports keep their own skeleton (straightened into the RPM A-pose); static meshes are auto-skinned
 * onto the RPM skeleton.
 */

/** Optional Tripo3D exports (one per archetype) that replace the built-in procedural looks. */
export const ZOMBIE_TRIPO_GLB_URLS: Record<ZombieArchetype, string> = {
  sprinter: '/assets/models/zombie_sprinter_tripo.glb', // 80003.png
  brute: '/assets/models/zombie_brute_tripo.glb', // 80004.png
  leaper: '/assets/models/zombie_leaper_tripo.glb', // 80005.png
};

/** Up to 48 zombies share the screen, so raw multi-million-triangle Tripo exports must be decimated first. */
export const ZOMBIE_TRIPO_MAX_TRIANGLES = 150_000;

/** Unscaled RPM avatar height (top of the head) in bind-pose metres. */
const RPM_STANDING_HEIGHT = 1.849;

export function countSceneTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const g = mesh.geometry;
    tris += Math.floor((g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3);
  });
  return tris;
}

export interface ZombiePosture {
  /** Extra forward spine pitch (rad). */
  hunch: number;
  /** 0..1 hip & knee flexion that lowers the body into a crouch. */
  crouch: number;
  /** Arm abduction away from the body (rad). */
  armSpread: number;
  /** Arms raised forward (rad). */
  reach: number;
  /** Resting `mouthOpen` morph influence (values above 1 overdrive the RPM jaw into a snarl). */
  snarl: number;
  /** `mouthSmile` influence that pulls the lips back off the teeth. */
  grimace: number;
}

export const ZOMBIE_POSTURES: Record<ZombieArchetype, ZombiePosture> = {
  sprinter: { hunch: 0.1, crouch: 0.2, armSpread: 0.05, reach: 0.15, snarl: 1.15, grimace: 0.25 },
  brute: { hunch: 0.02, crouch: 0.14, armSpread: 0.3, reach: -0.12, snarl: 0.7, grimace: 0.1 },
  leaper: { hunch: 0.28, crouch: 0.6, armSpread: 0.08, reach: 0.3, snarl: 1.55, grimace: 0.35 },
};

/** Body proportions applied to the RPM clone: lean ghoul, broad 6'9" brute, gaunt crawler. */
export const ZOMBIE_BODY_SCALE: Record<ZombieArchetype, [number, number, number]> = {
  sprinter: [0.97, 0.97, 0.97],
  brute: [1.16, 1.11, 1.15],
  leaper: [0.93, 1.0, 0.9],
};

let zombieLiteShading = false;

/** Phones & tablets get 2-octave noise in the zombie shaders. Call before the first zombie is built. */
export function setZombieLiteShading(lite: boolean): void {
  zombieLiteShading = lite;
}

// ------------------------------------------------------------------------------------------------
// Small CPU-side helpers (mirroring the GLSL region functions so shells line up with the paint)
// ------------------------------------------------------------------------------------------------

function sstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const n = (dx: number, dy: number, dz: number): number => hash3(ix + dx, iy + dy, iz + dz);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(n(0, 0, 0), n(1, 0, 0), ux), l(n(0, 1, 0), n(1, 1, 0), ux), uy),
    l(l(n(0, 0, 1), n(1, 0, 1), ux), l(n(0, 1, 1), n(1, 1, 1), ux), uy),
    uz,
  );
}

/** Height of the sprinter's hairline around the skull (front 1.786 m, above the ears 1.735 m, nape 1.632 m). */
function hairlineY(x: number, z: number): number {
  const a = Math.abs(Math.atan2(x, z - 0.015));
  let line = 1.786 - 0.048 * sstep(0.3, 1.2, a);
  line += (1.735 - line) * sstep(1.1, 1.6, a);
  return line + (1.632 - line) * sstep(1.75, 2.7, a);
}

/** Brute's scarf: a V-shaped drape over the chest, lower and straighter across the back. */
function scarfWeight(x: number, y: number, z: number, margin: number): number {
  const ax = Math.abs(x);
  const th = Math.abs(Math.atan2(x, z + 0.02));
  const front = 1.375 + 0.5 * ax;
  const edge = front + (1.37 + 0.2 * ax - front) * sstep(1.2, 2.0, th);
  return sstep(edge - 0.004 - margin, edge + 0.004, y) * (1 - sstep(0.185, 0.2, ax));
}

/** Brute's leather shoulder guards. */
function padWeight(x: number, y: number, z: number): number {
  const d = Math.hypot(Math.abs(x) - 0.205, (y - 1.468) * 1.25, z + 0.03);
  return (1 - sstep(0.056, 0.066, d)) * sstep(1.39, 1.41, y);
}

/** Averages normals of coincident vertices (UV-seam splits) so offsets and shading never crack. */
function averageSeamNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  if (!nrm) return;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 20000)},${Math.round(pos.getY(i) * 20000)},${Math.round(pos.getZ(i) * 20000)}`;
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

// ------------------------------------------------------------------------------------------------
// GLSL: shared library. All coordinates are bind-pose character metres (the `position` attribute).
// ------------------------------------------------------------------------------------------------

const ZOMBIE_GLSL_LIB = /* glsl */ `
varying vec3 vZp;
varying vec3 vZn;
float zPx;

vec3 zLin(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

float zHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float zNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(zHash(i), zHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(zHash(i + vec3(0.0, 1.0, 0.0)), zHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(zHash(i + vec3(0.0, 0.0, 1.0)), zHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(zHash(i + vec3(0.0, 1.0, 1.0)), zHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

float zFbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < Z_OCTAVES; i++) {
    s += a * zNoise(p);
    norm += a;
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / norm;
}

// 1 on thin wandering lines (veins, cracks, wrinkles)
float zRidge(vec3 p, float width) {
  return 1.0 - smoothstep(0.0, width, abs(zNoise(p) - 0.5));
}

// Fades out detail of a given world-space period once a pixel covers too much of it (no shimmer)
float zFade(float period) {
  return 1.0 - smoothstep(0.25 * period, 0.6 * period, zPx);
}

float zSeg(vec3 p, vec3 a, vec3 b, out float t) {
  vec3 ab = b - a;
  t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}

const vec3 Z_SHO = vec3(0.166, 1.503, -0.038);
const vec3 Z_ELB = vec3(0.31, 1.258, -0.06);
const vec3 Z_WRI = vec3(0.45, 1.069, 0.031);
const vec3 Z_HIP = vec3(0.095, 1.024, 0.007);
const vec3 Z_KNE = vec3(0.125, 0.567, 0.001);
const vec3 Z_ANK = vec3(0.152, 0.126, -0.042);
const float Z_FOOT_CX = 0.166;

// Limb coordinates on the mirrored (character-left) side: x = distance to the bone chain,
// y = 0 at the root joint / 0.5 at the middle joint / 1 at the end joint, z = angle around the bone,
// w = metres along the chain.
vec4 zLimb(vec3 p, vec3 a, vec3 b, vec3 c, vec3 side) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float t1;
  float t2;
  float d1 = zSeg(q, a, b, t1);
  float d2 = zSeg(q, b, c, t2);
  float l1 = length(b - a);
  bool upper = d1 < d2;
  vec3 s0 = upper ? a : b;
  vec3 s1 = upper ? b : c;
  float t = upper ? t1 : t2;
  vec3 axis = normalize(s1 - s0);
  vec3 r = q - (s0 + (s1 - s0) * t);
  vec3 u = normalize(cross(axis, side));
  vec3 v = cross(axis, u);
  return vec4(
    upper ? d1 : d2,
    upper ? 0.5 * t : 0.5 + 0.5 * t,
    atan(dot(r, v), dot(r, u)),
    upper ? t * l1 : l1 + t * length(c - b));
}

vec4 zArm(vec3 p) { return zLimb(p, Z_SHO, Z_ELB, Z_WRI, vec3(0.0, 0.0, 1.0)); }
vec4 zLeg(vec3 p) { return zLimb(p, Z_HIP, Z_KNE, Z_ANK, vec3(1.0, 0.0, 0.0)); }

// Seamless noise around a limb (the angle wraps without a seam)
float zRing(float ang, float along, float freq, float seed) {
  return zNoise(vec3(cos(ang) * freq, sin(ang) * freq, along * freq + seed));
}

// Height-field bump in metres (Mikkelsen surface-gradient form, scale-correct at any distance)
vec3 zBump(vec3 surfPos, vec3 surfNorm, float h, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, surfNorm);
  vec3 r2 = cross(surfNorm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * surfNorm - grad);
}

void zBlood(float amount, float fresh, inout vec3 col, inout float rough, inout float h) {
  float k = clamp(amount, 0.0, 1.0);
  col = mix(col, mix(zLin(vec3(0.2, 0.03, 0.025)), zLin(vec3(0.45, 0.025, 0.02)), fresh), k);
  rough = mix(rough, mix(0.55, 0.18, fresh), k);
  h += k * 0.0003;
}

// Spiral cloth wrap (bandages) along a limb: returns the position across one turn; hh = per-turn bulge
float zWrap(vec4 limb, float pitch, float tilt, out float hh) {
  float w = fract(limb.w / pitch + limb.z * 0.159155 * tilt);
  hh = sin(w * 3.14159265) * 0.0014;
  return w;
}

vec3 zBandageCol(vec3 p, float w) {
  vec3 c = mix(zLin(vec3(0.63, 0.56, 0.44)), zLin(vec3(0.38, 0.29, 0.19)), smoothstep(0.5, 0.85, zFbm(p * 16.0)) * 0.8);
  return c * (0.72 + 0.28 * smoothstep(0.0, 0.12, w) * (1.0 - smoothstep(0.88, 1.0, w)));
}

vec3 zLeather(vec3 p) {
  return zLin(vec3(0.24, 0.145, 0.082)) * (0.8 + 0.35 * zFbm(p * 50.0));
}

// Straight leather strap in the body's xy plane: coverage, distance to its centre line and length along it
float zStrap(vec2 xy, vec2 a, vec2 b, float w, out float dist, out float along) {
  vec2 ab = b - a;
  float len = length(ab);
  vec2 d = ab / len;
  along = dot(xy - a, d);
  dist = abs(d.x * (xy.y - a.y) - d.y * (xy.x - a.x));
  return (1.0 - smoothstep(w - 0.0025, w, dist)) * step(0.0, along) * step(along, len);
}

// Painted toes for bare feet on the shoe mesh: grooves across the toe box, nails at the tips, dirty soles
void zToes(vec3 p, inout vec3 col, inout float rough, inout float h, vec3 nailCol) {
  float toes = smoothstep(0.12, 0.15, p.z);
  float gx = abs(fract((abs(p.x) - Z_FOOT_CX) / 0.019 + 0.5) - 0.5);
  float groove = (1.0 - smoothstep(0.03, 0.12, gx)) * toes * smoothstep(0.012, 0.025, p.y);
  col *= 1.0 - groove * 0.45;
  h -= groove * 0.0015;
  float nail = smoothstep(0.195, 0.21, p.z) * smoothstep(0.018, 0.03, p.y);
  col = mix(col, nailCol, nail);
  rough = mix(rough, 0.35, nail);
  col *= 1.0 - (1.0 - smoothstep(0.006, 0.014, p.y)) * 0.3;
}

float zHairline(vec3 p) {
  float a = abs(atan(p.x, p.z - 0.015));
  float line = 1.786 - 0.048 * smoothstep(0.3, 1.2, a);
  line = mix(line, 1.735, smoothstep(1.1, 1.6, a));
  return mix(line, 1.632, smoothstep(1.75, 2.7, a));
}

float zScarf(vec3 p) {
  float ax = abs(p.x);
  float th = abs(atan(p.x, p.z + 0.02));
  float edge = mix(1.375 + 0.5 * ax, 1.37 + 0.2 * ax, smoothstep(1.2, 2.0, th));
  edge += (zNoise(vec3(p.x * 28.0, 0.0, p.z * 28.0)) - 0.5) * 0.05;
  return smoothstep(edge - 0.004, edge + 0.004, p.y) * (1.0 - smoothstep(0.185, 0.2, ax));
}

vec3 zScarfCol(vec3 p) {
  float folds = sin(atan(p.x, p.z + 0.02) * 9.0 + zNoise(p * vec3(30.0, 10.0, 30.0)) * 3.0) * 0.5 + 0.5;
  return mix(zLin(vec3(0.3, 0.22, 0.15)), zLin(vec3(0.42, 0.33, 0.23)), folds) * (0.8 + 0.3 * zFbm(p * 20.0));
}

float zPad(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  return (1.0 - smoothstep(0.056, 0.066, length((q - vec3(0.205, 1.468, -0.03)) * vec3(1.0, 1.25, 1.0))))
    * smoothstep(1.39, 1.41, p.y);
}
`;

// ------------------------------------------------------------------------------------------------
// GLSL per archetype. Each block defines: zSkinTone, zSkinFX, zFaceFX, zHandFX, zTop, zBottom, zFeet, zShell.
// ------------------------------------------------------------------------------------------------

/** 80003: pale bloodied ghoul — short black hair, red eyes, torn charcoal tee, ripped jeans, worn shoes. */
const ZOMBIE_GLSL_SPRINTER = /* glsl */ `
#define Z_SKIN_ROUGH 0.52
#define Z_FACE_DETAIL 0.85

vec3 zSkinTone(vec3 p) {
  float m = zFbm(p * 13.0);
  float m2 = zFbm(p * 37.0 + 4.0);
  vec3 c = mix(zLin(vec3(0.78, 0.75, 0.72)), zLin(vec3(0.56, 0.5, 0.57)), smoothstep(0.52, 0.85, m));
  c = mix(c, zLin(vec3(0.74, 0.7, 0.6)), smoothstep(0.55, 0.8, m2) * 0.35);
  return mix(c, zLin(vec3(0.4, 0.42, 0.55)), zRidge(p * vec3(48.0, 20.0, 48.0), 0.03) * 0.28 * zFade(0.02));
}

void zSkinFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  float g = zFbm(p * 7.5 + 11.0);
  float gash = smoothstep(0.69, 0.74, g);
  col *= 1.0 - 0.4 * (smoothstep(0.62, 0.69, g) - gash);
  zBlood(gash, 0.85, col, rough, h);
  h -= gash * 0.0015;
  zBlood(smoothstep(0.76, 0.82, zFbm(p * 55.0 + 2.0)) * 0.8, 0.3, col, rough, h);
}

void zFaceFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float front = smoothstep(0.04, 0.09, p.z);
  float sock = 1.0 - smoothstep(0.012, 0.034, length((q - vec3(0.031, 1.724, 0.1)) * vec3(1.0, 1.35, 0.8)));
  col = mix(col, zLin(vec3(0.3, 0.2, 0.24)), sock * 0.65);
  h -= sock * 0.0012;
  float lips = (1.0 - smoothstep(0.004, 0.012, abs(p.y - 1.656))) * (1.0 - smoothstep(0.02, 0.036, q.x)) * front;
  col = mix(col, zLin(vec3(0.28, 0.07, 0.07)), lips * 0.75);
  // blood smeared around the mouth and running down the chin & neck
  float mouth = 1.0 - smoothstep(0.016, 0.05, length((p - vec3(0.0, 1.646, 0.12)) * vec3(0.85, 1.2, 1.0)));
  float sel = zNoise(vec3(p.x * 95.0, 0.5, 2.0));
  float len = 0.03 + 0.12 * zNoise(vec3(p.x * 60.0, 3.5, 1.0));
  float drip = step(0.45, sel) * smoothstep(1.645 - len, 1.657 - len, p.y) * step(p.y, 1.652)
    * (1.0 - smoothstep(0.022, 0.05, q.x)) * smoothstep(-0.02, 0.03, p.z);
  float spl = smoothstep(0.7, 0.78, zFbm(p * 70.0)) * (1.0 - smoothstep(1.62, 1.77, p.y)) * front;
  float gash = smoothstep(0.6, 0.66, zFbm(p * 24.0 + 7.0)) * (1.0 - smoothstep(0.0, 0.032, length(p - vec3(-0.055, 1.75, 0.085))));
  zBlood(mouth * 0.95 + drip + spl * 0.8 + gash, 0.75, col, rough, h);
  h -= gash * 0.002;
  // the hair is a separate shell; darken the scalp beneath it so gaps never flash skin
  float line = zHairline(p);
  float scalp = smoothstep(line - 0.004, line + 0.006, p.y);
  col = mix(col, zLin(vec3(0.05, 0.045, 0.04)), scalp);
  rough = mix(rough, 0.7, scalp);
}

void zHandFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float tip = smoothstep(0.03, 0.17, dot(q - Z_WRI, normalize(Z_WRI - Z_ELB)));
  zBlood(smoothstep(0.42, 0.72, zFbm(p * 22.0) + tip * 0.4), 0.7, col, rough, h);
}

void zTop(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec4 a = zArm(p);
  float onArm = step(a.x, 0.075) * smoothstep(0.05, 0.09, a.y);
  float torso = 1.0 - onArm;
  // short sleeves with a ragged hem; bare, scratched forearms below
  float hem = 0.25 + (zRing(a.z, 0.0, 1.6, 3.0) - 0.5) * 0.1;
  float bare = onArm * smoothstep(hem - 0.008, hem + 0.008, a.y);
  float grime = zFbm(p * 6.0);
  vec3 cloth = mix(zLin(vec3(0.22, 0.22, 0.23)), zLin(vec3(0.34, 0.34, 0.34)), smoothstep(0.55, 0.85, grime) * 0.6);
  cloth = mix(cloth, zLin(vec3(0.11, 0.1, 0.09)), (1.0 - smoothstep(0.15, 0.45, grime)) * 0.55);
  float knit = zNoise(p * vec3(520.0, 380.0, 520.0)) * zFade(0.004);
  cloth *= 0.92 + knit * 0.16;
  float folds = zFbm(vec3(p.x * 14.0, p.y * 38.0, p.z * 14.0));
  // rips over the chest, belly and flank expose gashed skin
  float ripF = zFbm(p * 8.0 + vec3(3.0, 1.0, 7.0))
    + 0.17 * (1.0 - smoothstep(0.0, 0.09, length(p - vec3(0.07, 1.31, 0.1))))
    + 0.17 * (1.0 - smoothstep(0.0, 0.08, length(p - vec3(-0.06, 1.13, 0.1))))
    + 0.13 * (1.0 - smoothstep(0.0, 0.07, length(p - vec3(-0.15, 1.24, 0.0))));
  float rip = smoothstep(0.7, 0.72, ripF) * torso;
  float ripEdge = (smoothstep(0.64, 0.7, ripF) - rip) * torso;
  col = mix(cloth, cloth * 0.45, ripEdge);
  rough = 0.92;
  h += (folds - 0.5) * 0.004 + knit * 0.00025 - ripEdge * 0.0008;
  // blood running from the mouth down the chest, plus spatter
  float sel = zNoise(vec3(p.x * 70.0, 0.0, 3.0));
  float len = 0.06 + 0.3 * zNoise(vec3(p.x * 45.0, 5.0, 1.0));
  float drip = step(0.5, sel) * smoothstep(1.5 - len, 1.52 - len, p.y) * (1.0 - smoothstep(0.03, 0.1, abs(p.x)));
  float stain = smoothstep(0.5, 0.72, zFbm(p * 11.0)) * (1.0 - smoothstep(0.04, 0.13, length((p.xy - vec2(0.0, 1.43)) * vec2(1.0, 1.7))));
  float spat = smoothstep(0.74, 0.8, zFbm(p * 48.0 + 6.0));
  zBlood((drip + stain + spat * 0.8) * smoothstep(-0.02, 0.05, p.z) * torso, 0.5, col, rough, h);
  vec3 sc = zSkinTone(p);
  float sr = Z_SKIN_ROUGH;
  float sh = 0.0;
  zSkinFX(p, sc, sr, sh);
  zBlood(rip * smoothstep(0.74, 0.8, ripF), 0.9, sc, sr, sh);
  zBlood(bare * smoothstep(0.55, 0.8, zFbm(p * 14.0 + 3.0)) * smoothstep(0.55, 0.95, a.y), 0.6, sc, sr, sh);
  float skinMask = max(rip, bare);
  col = mix(col, sc, skinMask);
  rough = mix(rough, sr, skinMask);
  h = mix(h, sh - rip * 0.0015, skinMask);
  float hemBand = onArm * (1.0 - bare) * smoothstep(hem - 0.04, hem, a.y);
  col *= 1.0 - hemBand * 0.35;
  h += hemBand * 0.0015;
  // ragged bottom hem: the jeans' waistband shows through
  float hemY = 1.052 + 0.03 * zNoise(vec3(p.x * 30.0, 0.0, p.z * 30.0)) + 0.012 * zNoise(vec3(p.x * 90.0, 2.0, p.z * 90.0));
  if (torso > 0.5 && p.y < hemY) cut = 1.0;
}

void zBottom(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float wear = zFbm(p * 5.0);
  vec3 denim = mix(zLin(vec3(0.17, 0.19, 0.24)), zLin(vec3(0.29, 0.32, 0.37)), smoothstep(0.55, 0.85, wear) * 0.7);
  denim = mix(denim, zLin(vec3(0.3, 0.33, 0.38)),
    smoothstep(0.02, 0.09, p.z) * smoothstep(0.62, 0.8, p.y) * (1.0 - smoothstep(0.88, 0.98, p.y)) * 0.35);
  float weave = zNoise(vec3(p.x * 700.0 + p.y * 500.0, p.y * 900.0, p.z * 700.0)) * zFade(0.003);
  denim *= 0.9 + weave * 0.2;
  float mud = (1.0 - smoothstep(0.12, 0.42, p.y)) * smoothstep(0.4, 0.7, zFbm(p * 9.0 + 5.0));
  denim = mix(denim, zLin(vec3(0.16, 0.13, 0.1)), mud * 0.8);
  // blown-out knees with white thread across the holes
  float kneeD = length((q - vec3(0.125, 0.56, 0.07)) * vec3(1.0, 0.7, 1.0));
  float ripF = zFbm(p * 10.0 + 2.0) + 0.32 * (1.0 - smoothstep(0.02, 0.09, kneeD));
  float rip = smoothstep(0.78, 0.8, ripF);
  float ripEdge = smoothstep(0.72, 0.78, ripF) - rip;
  float threads = smoothstep(0.6, 1.0, sin(p.y * 900.0) * 0.5 + 0.5) * rip * zFade(0.007);
  col = mix(denim, zLin(vec3(0.75, 0.73, 0.7)), ripEdge * 0.7);
  rough = 0.9;
  vec3 sc = zSkinTone(p);
  float sr = Z_SKIN_ROUGH;
  float sh = 0.0;
  zSkinFX(p, sc, sr, sh);
  zBlood(smoothstep(0.82, 0.9, ripF), 0.6, sc, sr, sh);
  col = mix(col, sc, rip * (1.0 - threads));
  col = mix(col, zLin(vec3(0.8, 0.78, 0.74)), threads);
  rough = mix(rough, sr, rip);
  h += (zFbm(vec3(p.x * 16.0, p.y * 45.0, p.z * 16.0)) - 0.5) * 0.003 + weave * 0.0002 - rip * 0.0015;
  zBlood(smoothstep(0.75, 0.82, zFbm(p * 40.0 + 9.0)) * smoothstep(0.6, 0.9, p.y), 0.4, col, rough, h);
}

void zFeet(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  float scuff = smoothstep(0.55, 0.85, zFbm(p * 30.0));
  col = mix(zLin(vec3(0.17, 0.12, 0.09)), zLin(vec3(0.34, 0.28, 0.22)), scuff * 0.6);
  rough = mix(0.55, 0.85, scuff);
  col = mix(col, zLin(vec3(0.07, 0.06, 0.06)), 1.0 - smoothstep(0.018, 0.026, p.y));
  float mud = (1.0 - smoothstep(0.0, 0.06, p.y)) * smoothstep(0.4, 0.7, zFbm(p * 18.0));
  col = mix(col, zLin(vec3(0.2, 0.16, 0.12)), mud * 0.6);
  h += (scuff - 0.5) * 0.0008;
}

// Shell = short, messy black hair
void zShell(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  float line = zHairline(p);
  float edge = smoothstep(line - 0.002, line + 0.01, p.y) + (zNoise(p * 220.0) - 0.5) * 0.7 + (zNoise(p * 60.0) - 0.5) * 0.5;
  if (edge < 0.5) cut = 1.0;
  float strands = zNoise(vec3(p.x * 420.0, p.y * 70.0, p.z * 420.0)) * zFade(0.003);
  float clumps = zFbm(p * 45.0);
  col = mix(zLin(vec3(0.045, 0.038, 0.034)), zLin(vec3(0.13, 0.11, 0.09)), clumps * 0.6 + strands * 0.35);
  rough = 0.6 + strands * 0.2;
  h += (strands - 0.5) * 0.0006 + (clumps - 0.5) * 0.003;
}
`;

/** 80005: gaunt, bald ivory/clay ghoul — shredded vest & trousers, bare feet, deep wrinkles, sunken eyes. */
const ZOMBIE_GLSL_LEAPER = /* glsl */ `
#define Z_SKIN_ROUGH 0.8
#define Z_FACE_DETAIL 0.3

vec3 zSkinTone(vec3 p) {
  float m = zFbm(p * 9.0);
  float m2 = zFbm(p * 31.0 + 2.0);
  vec3 c = mix(zLin(vec3(0.82, 0.78, 0.71)), zLin(vec3(0.66, 0.62, 0.55)), smoothstep(0.45, 0.8, m) * 0.7);
  return c * (0.94 + 0.08 * m2);
}

void zSkinFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  // deep sculpted wrinkles, cracks and sinew of a dried-out corpse
  float wr = zRidge(vec3(p.x * 70.0, p.y * 26.0, p.z * 70.0), 0.05) * zFade(0.02);
  float cr = zRidge(p * 38.0 + 5.0, 0.03) * zFade(0.03);
  col *= 1.0 - 0.22 * wr - 0.3 * cr;
  h -= wr * 0.0009 + cr * 0.0012;
  h += zRidge(vec3(p.x * 30.0, p.y * 8.0, p.z * 30.0) + 2.0, 0.06) * 0.0012;
  col *= 1.0 - 0.18 * (1.0 - smoothstep(0.1, 0.35, zFbm(p * 12.0)));
}

void zFaceFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float front = smoothstep(0.04, 0.09, p.z);
  float sock = 1.0 - smoothstep(0.012, 0.036, length((q - vec3(0.031, 1.724, 0.1)) * vec3(1.0, 1.3, 0.8)));
  col *= 1.0 - 0.5 * sock;
  h -= sock * 0.0015;
  float forehead = smoothstep(1.755, 1.77, p.y) * (1.0 - smoothstep(1.8, 1.815, p.y)) * front * (1.0 - smoothstep(0.02, 0.06, q.x));
  float fw = sin(p.y * 520.0 + zNoise(p * 40.0) * 3.0) * 0.5 + 0.5;
  col *= 1.0 - forehead * fw * 0.12;
  h -= forehead * fw * 0.0008;
  float fold = (1.0 - smoothstep(0.0, 0.004, abs(q.x - 0.026 - (1.69 - p.y) * 0.35)))
    * smoothstep(1.64, 1.655, p.y) * (1.0 - smoothstep(1.685, 1.7, p.y)) * front;
  col *= 1.0 - fold * 0.25;
  h -= fold * 0.001;
  float lips = (1.0 - smoothstep(0.004, 0.012, abs(p.y - 1.656))) * (1.0 - smoothstep(0.02, 0.036, q.x)) * front;
  col *= 1.0 - lips * 0.45;
}

void zHandFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float nail = smoothstep(0.15, 0.17, dot(q - Z_WRI, normalize(Z_WRI - Z_ELB)));
  col = mix(col, zLin(vec3(0.6, 0.55, 0.45)), nail);
  rough = mix(rough, 0.45, nail);
  col *= 1.0 - 0.25 * smoothstep(0.6, 0.85, zFbm(p * 30.0));
}

void zTop(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec4 a = zArm(p);
  float onArm = step(a.x, 0.075) * smoothstep(0.03, 0.07, a.y);
  float torso = 1.0 - onArm;
  // sleeveless: bare arms from a ragged armhole
  float armhole = 0.075 + (zRing(a.z, 0.0, 2.0, 3.0) - 0.5) * 0.07;
  float bare = onArm * smoothstep(armhole - 0.01, armhole + 0.01, a.y);
  vec3 cloth = mix(zLin(vec3(0.74, 0.71, 0.65)), zLin(vec3(0.57, 0.54, 0.49)), smoothstep(0.5, 0.85, zFbm(p * 7.0)) * 0.6);
  float folds = zFbm(vec3(p.x * 18.0, p.y * 46.0, p.z * 18.0));
  // long vertical shreds
  float shred = zFbm(vec3(p.x * 16.0, p.y * 4.5, p.z * 16.0) + 5.0);
  float rip = smoothstep(0.64, 0.67, shred) * torso;
  float edge = (smoothstep(0.58, 0.64, shred) - rip) * torso;
  col = mix(cloth, cloth * 0.55, edge);
  rough = 0.88;
  h += (folds - 0.5) * 0.006 - edge * 0.0015;
  vec3 sc = zSkinTone(p);
  float sr = Z_SKIN_ROUGH;
  float sh = 0.0;
  zSkinFX(p, sc, sr, sh);
  // ribs press through the starved flanks
  float flank = smoothstep(0.03, 0.09, abs(p.x)) * smoothstep(1.06, 1.16, p.y) * (1.0 - smoothstep(1.36, 1.42, p.y));
  float rv = fract((p.y - 1.14 + 1.4 * p.x * p.x) / 0.03);
  float rib = smoothstep(0.2, 0.4, rv) * (1.0 - smoothstep(0.6, 0.8, rv)) * flank;
  sc *= 1.0 - (flank - rib) * 0.14;
  sh += rib * 0.0025;
  float skinMask = max(rip, bare);
  col = mix(col, sc, skinMask);
  rough = mix(rough, sr, skinMask);
  h = mix(h, sh - rip * 0.002, skinMask);
  float hemY = 1.052 + 0.034 * zNoise(vec3(p.x * 26.0, 0.0, p.z * 26.0)) + 0.01 * zNoise(vec3(p.x * 80.0, 1.0, p.z * 80.0));
  if (torso > 0.5 && p.y < hemY) cut = 1.0;
}

void zBottom(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec4 l = zLeg(p);
  vec3 cloth = mix(zLin(vec3(0.7, 0.67, 0.61)), zLin(vec3(0.55, 0.52, 0.47)), smoothstep(0.5, 0.85, zFbm(p * 6.0)) * 0.6);
  float folds = zFbm(vec3(p.x * 16.0, p.y * 40.0, p.z * 16.0));
  // trousers shredded away below the knee into strips of uneven length
  float hemY = 0.44 - zRing(l.z, 0.0, 1.3, 7.0) * 0.18 + (zRing(l.z, p.y, 6.0, 2.0) - 0.5) * 0.05;
  float bare = 1.0 - smoothstep(hemY - 0.008, hemY + 0.008, p.y);
  float shred = zFbm(vec3(p.x * 14.0, p.y * 5.0, p.z * 14.0) + 9.0);
  float rip = smoothstep(0.66, 0.69, shred) * (1.0 - bare);
  float edge = clamp(smoothstep(0.6, 0.66, shred) - rip + (1.0 - smoothstep(0.0, 0.025, p.y - hemY)), 0.0, 1.0) * (1.0 - bare);
  col = mix(cloth, cloth * 0.55, edge);
  rough = 0.88;
  h += (folds - 0.5) * 0.006;
  vec3 sc = zSkinTone(p);
  float sr = Z_SKIN_ROUGH;
  float sh = 0.0;
  zSkinFX(p, sc, sr, sh);
  float skinMask = max(bare, rip);
  col = mix(col, sc, skinMask);
  rough = mix(rough, sr, skinMask);
  h = mix(h, sh, skinMask);
}

void zFeet(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  col = zSkinTone(p);
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  zToes(p, col, rough, h, zLin(vec3(0.6, 0.55, 0.45)));
}

void zShell(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  cut = 1.0;
}
`;

/** 80004: olive-skinned skeletal brute — skull face, ribs, gut wound, straps, scarf, guards, bandages, shorts. */
const ZOMBIE_GLSL_BRUTE = /* glsl */ `
#define Z_SKIN_ROUGH 0.62
#define Z_FACE_DETAIL 0.25

vec3 zSkinTone(vec3 p) {
  float m = zFbm(p * 11.0);
  float m2 = zFbm(p * 33.0 + 7.0);
  vec3 c = mix(zLin(vec3(0.52, 0.49, 0.31)), zLin(vec3(0.33, 0.33, 0.19)), smoothstep(0.5, 0.8, m));
  return mix(c, zLin(vec3(0.64, 0.58, 0.39)), smoothstep(0.55, 0.85, m2) * 0.5);
}

void zSkinFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  float cr = zRidge(p * 34.0 + 3.0, 0.035) * zFade(0.03);
  col *= 1.0 - 0.45 * cr;
  h -= cr * 0.0012;
  float vein = zRidge(vec3(p.x * 40.0, p.y * 14.0, p.z * 40.0), 0.04) * zFade(0.02);
  col = mix(col, zLin(vec3(0.25, 0.28, 0.16)), vein * 0.4);
  h += vein * 0.0008;
  float rot = smoothstep(0.7, 0.76, zFbm(p * 9.0 + 13.0));
  col = mix(col, zLin(vec3(0.26, 0.12, 0.07)), rot);
  rough = mix(rough, 0.35, rot);
  h -= rot * 0.0015;
}

void zFaceFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float front = smoothstep(0.04, 0.09, p.z);
  // hollow black sockets
  float sock = 1.0 - smoothstep(0.016, 0.034, length((q - vec3(0.032, 1.724, 0.1)) * vec3(1.0, 1.15, 0.7)));
  col = mix(col, zLin(vec3(0.06, 0.05, 0.03)), sock * 0.85);
  h -= sock * 0.002;
  // bone showing through over the cheekbones, brow and jaw
  float bn = smoothstep(0.32, 0.58, zFbm(p * 32.0));
  float cheek = 1.0 - smoothstep(0.008, 0.03, length(q - vec3(0.054, 1.696, 0.092)));
  float brow = (1.0 - smoothstep(0.0, 0.016, abs(p.y - 1.757))) * (1.0 - smoothstep(0.03, 0.065, q.x)) * front;
  float jaw = 1.0 - smoothstep(0.006, 0.024, length((q - vec3(0.034, 1.618, 0.1)) * vec3(1.0, 1.5, 1.0)));
  float bone = clamp(max(max(cheek, brow), jaw) * bn * 1.5, 0.0, 1.0);
  col = mix(col, zLin(vec3(0.8, 0.74, 0.6)), bone);
  h += bone * 0.0012;
  // lipless mouth: a row of bared teeth
  float teeth = (1.0 - smoothstep(0.006, 0.013, abs(p.y - 1.656))) * (1.0 - smoothstep(0.026, 0.04, q.x)) * front;
  float gaps = 1.0 - smoothstep(0.08, 0.2, abs(fract(p.x * 105.0) - 0.5));
  col = mix(col, mix(zLin(vec3(0.76, 0.69, 0.52)), zLin(vec3(0.12, 0.06, 0.04)), gaps), teeth);
  // rotted-away nose
  float nose = 1.0 - smoothstep(0.006, 0.017, length((p - vec3(0.0, 1.692, 0.135)) * vec3(1.0, 0.75, 1.0)));
  col = mix(col, zLin(vec3(0.05, 0.03, 0.02)), nose * 0.92);
  h -= nose * 0.003;
  // dirty bandage wound across the brow
  float ang = atan(p.x, p.z);
  float bv = p.y - 1.779 + 0.2 * (p.z - 0.05) + 0.006 * sin(ang * 2.0);
  float band = 1.0 - smoothstep(0.009, 0.013, abs(bv));
  col = mix(col, zBandageCol(p, fract(bv / 0.009 + ang * 0.35)), band);
  rough = mix(rough, 0.92, band);
  h += band * 0.002;
}

void zHandFX(vec3 p, inout vec3 col, inout float rough, inout float h) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float claw = smoothstep(0.145, 0.16, dot(q - Z_WRI, normalize(Z_WRI - Z_ELB)));
  col = mix(col, zLin(vec3(0.09, 0.075, 0.055)), claw);
  rough = mix(rough, 0.3, claw);
  col *= 1.0 - 0.3 * smoothstep(0.55, 0.8, zFbm(p * 28.0));
}

void zBelt(vec3 p, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float belt = smoothstep(1.032, 1.036, p.y) * (1.0 - smoothstep(1.084, 1.088, p.y));
  float plate = (1.0 - smoothstep(0.024, 0.028, abs(p.x))) * (1.0 - smoothstep(0.019, 0.023, abs(p.y - 1.06))) * smoothstep(0.03, 0.06, p.z);
  float hole = (1.0 - smoothstep(0.014, 0.017, abs(p.x))) * (1.0 - smoothstep(0.01, 0.013, abs(p.y - 1.06)));
  float frame = plate * (1.0 - hole);
  col = mix(col, zLeather(p), belt);
  rough = mix(rough, 0.6, belt);
  h += belt * 0.003;
  col = mix(col, zLin(vec3(0.42, 0.38, 0.32)), frame);
  metal = mix(metal, 0.85, frame);
  rough = mix(rough, 0.38, frame);
  h += frame * 0.002;
}

void zTop(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec4 a = zArm(p);
  float onArm = step(a.x, 0.075) * smoothstep(0.06, 0.1, a.y);
  float torso = 1.0 - onArm;
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float front = smoothstep(-0.02, 0.04, p.z);
  col = zSkinTone(p);
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  // exposed ribcage
  float win = 1.0 - smoothstep(0.78, 1.0, length(vec2(q.x / 0.15, (p.y - 1.275) / 0.15)) + (zFbm(p * 18.0) - 0.5) * 0.4);
  win *= front * torso;
  float rv = fract((p.y - 1.13 + 1.6 * q.x * q.x) / 0.034);
  float band = smoothstep(0.15, 0.32, rv) * (1.0 - smoothstep(0.66, 0.84, rv));
  float sternum = (1.0 - smoothstep(0.009, 0.014, q.x)) * smoothstep(1.16, 1.19, p.y);
  float bone = max(band * smoothstep(0.012, 0.016, q.x), sternum);
  vec3 boneCol = zLin(vec3(0.78, 0.71, 0.56)) * (0.82 + 0.25 * zFbm(p * 60.0));
  col = mix(col, mix(zLin(vec3(0.2, 0.06, 0.04)), boneCol, bone), win);
  rough = mix(rough, mix(0.4, 0.55, bone), win);
  h += win * (bone * 0.003 - (1.0 - bone) * 0.003);
  // gaping wound through the abdomen
  float hd = length(vec2(p.x / 0.055, (p.y - 1.105) / 0.04)) + (zFbm(p * 30.0) - 0.5) * 0.5;
  float hole = (1.0 - smoothstep(0.85, 1.0, hd)) * front * torso;
  float rim = (1.0 - smoothstep(1.0, 1.4, hd)) * (1.0 - hole) * front * torso;
  col = mix(col, zLin(vec3(0.4, 0.08, 0.05)), rim);
  rough = mix(rough, 0.3, rim);
  col = mix(col, zLin(vec3(0.07, 0.02, 0.015)), hole);
  h += rim * 0.002 - hole * 0.012 * clamp(1.0 - hd, 0.0, 1.0);
  // crossed leather straps with stitching and iron buckles
  float d1;
  float l1;
  float d2;
  float l2;
  float s1 = zStrap(p.xy, vec2(0.155, 1.49), vec2(-0.17, 1.02), 0.021, d1, l1);
  float s2 = zStrap(p.xy, vec2(-0.155, 1.49), vec2(0.17, 1.02), 0.021, d2, l2);
  float strap = max(s1, s2) * torso;
  float sd = s1 > s2 ? d1 : d2;
  float sl = s1 > s2 ? l1 : l2;
  vec3 leather = zLeather(p) * (1.0 - 0.35 * smoothstep(0.014, 0.021, sd));
  float stitch = (1.0 - smoothstep(0.0007, 0.0014, abs(sd - 0.0155))) * step(0.45, fract(sl * 110.0)) * zFade(0.009);
  leather = mix(leather, zLin(vec3(0.55, 0.47, 0.35)), stitch);
  col = mix(col, leather, strap);
  rough = mix(rough, 0.55, strap);
  h += strap * (0.0035 - 0.0015 * smoothstep(0.016, 0.021, sd));
  vec2 bc = vec2(p.x, p.y - 1.265);
  float plate = (1.0 - smoothstep(0.022, 0.026, max(abs(bc.x), abs(bc.y)))) * front * torso;
  float rivet = (1.0 - smoothstep(0.0025, 0.004, length(abs(bc) - vec2(0.015)))) * plate;
  float buckle = (1.0 - smoothstep(0.011, 0.014, max(abs(sl - 0.085), sd * 0.9))) * strap;
  float iron = max(plate, buckle);
  vec3 ironCol = mix(zLin(vec3(0.36, 0.34, 0.31)), zLin(vec3(0.36, 0.2, 0.1)), smoothstep(0.5, 0.8, zFbm(p * 70.0)));
  col = mix(col, ironCol, iron);
  col = mix(col, zLin(vec3(0.6, 0.57, 0.52)), rivet);
  metal = mix(metal, 0.8, iron);
  rough = mix(rough, 0.4, iron);
  h += iron * 0.004 + rivet * 0.0015;
  // ragged scarf & leather shoulder guards (the gear shell adds their volume)
  float sw = zScarf(p);
  col = mix(col, zScarfCol(p), sw);
  rough = mix(rough, 0.9, sw);
  float pad = zPad(p);
  col = mix(col, zLeather(p) * 0.8, pad);
  rough = mix(rough, 0.5, pad);
  // bandage wraps on the upper arm & forearm, leather cuffs at the wrists
  float hh;
  float w = zWrap(a, 0.028, 1.1, hh);
  float upper = smoothstep(0.17, 0.19, a.y + (zRing(a.z, 0.0, 1.5, 1.0) - 0.5) * 0.03)
    * (1.0 - smoothstep(0.4, 0.42, a.y + (zRing(a.z, 0.0, 1.5, 2.0) - 0.5) * 0.03));
  float lower = smoothstep(0.6, 0.62, a.y + (zRing(a.z, 0.0, 1.5, 5.0) - 0.5) * 0.03) * (1.0 - smoothstep(0.92, 0.935, a.y));
  float wrap = onArm * max(upper, lower);
  col = mix(col, zBandageCol(p, w), wrap);
  rough = mix(rough, 0.92, wrap);
  h += wrap * (0.003 + hh);
  float cuff = onArm * smoothstep(0.935, 0.945, a.y);
  col = mix(col, zLeather(p), cuff);
  rough = mix(rough, 0.6, cuff);
  h += cuff * 0.004;
  zBelt(p, col, rough, metal, h);
}

void zBottom(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  vec4 l = zLeg(p);
  col = zSkinTone(p);
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  float hemY = 0.6 + (zRing(l.z, 0.0, 2.0, 4.0) - 0.5) * 0.07 + (zRing(l.z, 0.0, 7.0, 1.0) - 0.5) * 0.025;
  float shorts = smoothstep(hemY - 0.004, hemY + 0.004, p.y);
  // bandaged knees & shins, leather cuffs above the ankles
  float hh;
  float w = zWrap(l, 0.03, 1.2, hh);
  float knee = smoothstep(0.43, 0.45, l.y) * (1.0 - smoothstep(0.57, 0.59, l.y));
  float shin = smoothstep(0.63, 0.65, l.y + (zRing(l.z, 0.0, 1.5, 6.0) - 0.5) * 0.03) * (1.0 - smoothstep(0.86, 0.88, l.y));
  float wrap = max(knee, shin) * (1.0 - shorts);
  col = mix(col, zBandageCol(p, w), wrap);
  rough = mix(rough, 0.92, wrap);
  h += wrap * (0.003 + hh);
  float cuff = smoothstep(0.9, 0.91, l.y);
  col = mix(col, zLeather(p), cuff);
  rough = mix(rough, 0.6, cuff);
  h += cuff * 0.004;
  // torn dark-brown shorts
  vec3 cloth = zLin(vec3(0.25, 0.18, 0.12)) * (0.8 + 0.3 * zFbm(p * 9.0));
  float folds = zFbm(vec3(p.x * 16.0, p.y * 40.0, p.z * 16.0));
  float tear = smoothstep(0.7, 0.72, zFbm(p * 9.0 + 4.0)) * smoothstep(hemY + 0.03, hemY + 0.08, p.y);
  cloth *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.02, p.y - hemY));
  float cover = shorts * (1.0 - tear);
  col = mix(col, cloth, cover);
  rough = mix(rough, 0.9, cover);
  h += cover * ((folds - 0.5) * 0.005 + 0.002);
  zBelt(p, col, rough, metal, h);
}

void zFeet(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  col = zSkinTone(p);
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  zToes(p, col, rough, h, zLin(vec3(0.1, 0.08, 0.06)));
  float wrap = smoothstep(0.085, 0.095, p.y);
  col = mix(col, zLeather(p), wrap);
  rough = mix(rough, 0.6, wrap);
  h += wrap * 0.003;
}

// Shell = scarf & studded shoulder guards
void zShell(vec3 p, vec3 n, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
  float sw = zScarf(p);
  float pad = zPad(p);
  if (max(sw, pad) < 0.5) cut = 1.0;
  if (pad > sw) {
    vec3 q = vec3(abs(p.x), p.y, p.z);
    vec2 g = fract((abs(n.y) > abs(n.x) ? q.xz : q.yz) / 0.022) - 0.5;
    float stud = (1.0 - smoothstep(0.12, 0.2, length(g))) * zFade(0.01);
    col = mix(zLeather(p) * 0.85, zLin(vec3(0.5, 0.47, 0.42)), stud);
    metal = stud * 0.85;
    rough = mix(0.5, 0.35, stud);
    h += stud * 0.0015 + (zFbm(p * 40.0) - 0.5) * 0.001;
  } else {
    col = zScarfCol(p);
    rough = 0.92;
    float folds = sin(atan(p.x, p.z + 0.02) * 9.0 + zNoise(p * vec3(30.0, 10.0, 30.0)) * 3.0);
    h += folds * 0.002 + (zFbm(p * 25.0) - 0.5) * 0.002;
  }
}
`;

/** Dispatch per surface (ZSURF): 0 head, 1 hands, 2 top, 3 bottom, 4 feet, 5 shell (hair / gear). */
const ZOMBIE_GLSL_PAINT = /* glsl */ `
void zPaint(vec3 p, vec3 n, vec3 texel, inout vec3 col, inout float rough, inout float metal, inout float h, inout float cut) {
#if ZSURF == 0
  // skin tone x the avatar texture's own facial detail (brows, lids, nostrils, lips)
  float detail = clamp(dot(texel, vec3(0.2126, 0.7152, 0.0722)) / 0.254, 0.45, 1.5);
  col = zSkinTone(p) * mix(1.0, detail, Z_FACE_DETAIL);
  col = mix(col, zLin(vec3(0.22, 0.04, 0.04)), smoothstep(3.0, 5.0, texel.r / max(texel.g, 0.004)));
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  zFaceFX(p, col, rough, h);
#elif ZSURF == 1
  col = zSkinTone(p);
  rough = Z_SKIN_ROUGH;
  zSkinFX(p, col, rough, h);
  zHandFX(p, col, rough, h);
#elif ZSURF == 2
  zTop(p, n, col, rough, metal, h, cut);
#elif ZSURF == 3
  zBottom(p, n, col, rough, metal, h, cut);
#elif ZSURF == 4
  zFeet(p, n, col, rough, metal, h, cut);
#else
  zShell(p, n, col, rough, metal, h, cut);
#endif
}
`;

const ZOMBIE_GLSL_MAIN = /* glsl */ `
zPx = length(fwidth(vZp));
vec3 zCol = diffuseColor.rgb;
float zRough = 0.8;
float zMetal = 0.0;
float zH = 0.0;
float zCut = 0.0;
zPaint(vZp, normalize(vZn), diffuseColor.rgb, zCol, zRough, zMetal, zH, zCut);
if (zCut > 0.5) discard;
diffuseColor.rgb = zCol;
`;

//__ZOMBIE_FORGE_APPEND__
