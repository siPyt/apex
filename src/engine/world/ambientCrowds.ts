import * as THREE from 'three';
import type { DeviceTier } from './importedDistricts';
import { getCityDensityBudget } from '../cityDensity';
import { ROAD_CORRIDORS, getGroundElevationForSurfacePoint } from './roadNetwork';
import { CITY_PARK_ZONES, MARINA_FINGER_PIERS_Z } from './worldLayout';

interface CrowdWalker {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  baseSpeed: number;
  panicTimer: number;
  scaleY: number;
  yaw: number;
  targetYaw: number;
  lastUpdate: number;
}

export interface AmbientCrowdSystem {
  update(dt: number, playerX: number, playerY: number, playerZ: number): void;
  triggerPanicPulse?: (x: number, z: number, radius?: number) => void;
}

interface CrowdSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  weight: number;
  isBeach?: boolean;
}

/**
 * Mask channels encoded in `aRoleMask`:
 *   0.0 = vertex color as-is (shoes, hair crown, watch/strap accents)
 *   1.0 = shirt/jacket tint (`aShirtTint`)
 *   2.0 = skin tone (`aSkinTint`)
 *   3.0 = pants/shorts tint (`aPantsTint`)
 */
function appendPartGeo(
  g: THREE.BufferGeometry,
  pos: number[],
  norm: number[],
  col: number[],
  limb: number[],
  roleMask: number[],
  cx: number,
  cy: number,
  cz: number,
  limbId: number,
  colorHex: number,
  role: number,
  idxOut: number[],
): void {
  g.translate(cx, cy, cz);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const idx = g.getIndex();
  const base = pos.length / 3;
  const c = new THREE.Color(colorHex);

  for (let i = 0; i < p.count; i++) {
    pos.push(p.getX(i), p.getY(i), p.getZ(i));
    norm.push(n.getX(i), n.getY(i), n.getZ(i));
    col.push(c.r, c.g, c.b);
    limb.push(limbId);
    roleMask.push(role);
  }
  if (idx) {
    for (let i = 0; i < idx.count; i++) {
      idxOut.push(idx.getX(i) + base);
    }
  }
  g.dispose();
}

function buildArticulatedCrowdGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const limb: number[] = [];
  const roleMask: number[] = [];
  const idx: number[] = [];

  // Limb IDs:
  //   0 = lower pelvis/waist
  //   7 = upper chest/head/collar (counter-twists opposite pelvis!)
  //   1 = leftUpperArm, 5 = leftForeArm (hinges at elbow y = 1.18)
  //   2 = rightUpperArm, 6 = rightForeArm (hinges at elbow y = 1.18)
  //   3 = leftThigh (pivots at hip y = 0.90), 8 = leftShin+Shoe (hinges at knee y = 0.49!)
  //   4 = rightThigh (pivots at hip y = 0.90), 9 = rightShin+Shoe (hinges at knee y = 0.49!)

  // Rounded Cranium, Jaw, Hair Crown, Ears & Neck
  appendPartGeo(new THREE.SphereGeometry(0.105, 10, 8), pos, norm, col, limb, roleMask, 0, 1.63, 0.005, 7, 0xffffff, 2.0, idx);
  appendPartGeo(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58), pos, norm, col, limb, roleMask, 0, 1.655, -0.01, 7, 0x201a16, 0.0, idx);
  appendPartGeo(new THREE.BoxGeometry(0.13, 0.032, 0.03), pos, norm, col, limb, roleMask, 0, 1.635, 0.098, 7, 0x16181d, 0.0, idx); // Sunglasses / brow shadow detail
  appendPartGeo(new THREE.CylinderGeometry(0.052, 0.06, 0.09, 8), pos, norm, col, limb, roleMask, 0, 1.50, 0, 7, 0xffffff, 2.0, idx);

  // Tapered Upper Torso + Collar + Lower Waist + Belt
  appendPartGeo(new THREE.CylinderGeometry(0.195, 0.165, 0.32, 10), pos, norm, col, limb, roleMask, 0, 1.31, 0, 7, 0xffffff, 1.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.165, 0.16, 0.18, 10), pos, norm, col, limb, roleMask, 0, 1.07, 0, 0, 0xffffff, 1.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.164, 0.164, 0.045, 10), pos, norm, col, limb, roleMask, 0, 0.97, 0, 0, 0x1f232a, 0.0, idx);

  // Left & Right Two-Segment Arms (Upper Sleeve + Hinged Forearm & Hand)
  appendPartGeo(new THREE.CylinderGeometry(0.056, 0.048, 0.24, 8), pos, norm, col, limb, roleMask, -0.225, 1.31, 0, 1, 0xffffff, 1.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.044, 0.036, 0.25, 8), pos, norm, col, limb, roleMask, -0.225, 1.06, 0.02, 5, 0xffffff, 2.0, idx);
  appendPartGeo(new THREE.SphereGeometry(0.04, 7, 6), pos, norm, col, limb, roleMask, -0.225, 0.92, 0.03, 5, 0xffffff, 2.0, idx);

  appendPartGeo(new THREE.CylinderGeometry(0.056, 0.048, 0.24, 8), pos, norm, col, limb, roleMask, 0.225, 1.31, 0, 2, 0xffffff, 1.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.044, 0.036, 0.25, 8), pos, norm, col, limb, roleMask, 0.225, 1.06, 0.02, 6, 0xffffff, 2.0, idx);
  appendPartGeo(new THREE.SphereGeometry(0.04, 7, 6), pos, norm, col, limb, roleMask, 0.225, 0.92, 0.03, 6, 0xffffff, 2.0, idx);

  // Pelvis + Two-Segment Hinged Thighs, Calves & Sculpted Sneakers!
  appendPartGeo(new THREE.CylinderGeometry(0.162, 0.155, 0.13, 10), pos, norm, col, limb, roleMask, 0, 0.90, 0, 0, 0xffffff, 3.0, idx);
  // Left Thigh (3) + Left Calf & Sneaker (8)
  appendPartGeo(new THREE.CylinderGeometry(0.076, 0.062, 0.41, 8), pos, norm, col, limb, roleMask, -0.092, 0.69, 0, 3, 0xffffff, 3.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.060, 0.046, 0.40, 8), pos, norm, col, limb, roleMask, -0.092, 0.29, 0, 8, 0xffffff, 3.0, idx);
  appendPartGeo(new THREE.BoxGeometry(0.115, 0.085, 0.23), pos, norm, col, limb, roleMask, -0.092, 0.045, 0.038, 8, 0xf1f5f9, 0.0, idx);

  // Right Thigh (4) + Right Calf & Sneaker (9)
  appendPartGeo(new THREE.CylinderGeometry(0.076, 0.062, 0.41, 8), pos, norm, col, limb, roleMask, 0.092, 0.69, 0, 4, 0xffffff, 3.0, idx);
  appendPartGeo(new THREE.CylinderGeometry(0.060, 0.046, 0.40, 8), pos, norm, col, limb, roleMask, 0.092, 0.29, 0, 9, 0xffffff, 3.0, idx);
  appendPartGeo(new THREE.BoxGeometry(0.115, 0.085, 0.23), pos, norm, col, limb, roleMask, 0.092, 0.045, 0.038, 9, 0xf1f5f9, 0.0, idx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aLimbId', new THREE.Float32BufferAttribute(limb, 1));
  geo.setAttribute('aShirtMask', new THREE.Float32BufferAttribute(roleMask, 1));
  geo.setIndex(idx);
  return geo;
}

function buildWalkSegments(): CrowdSegment[] {
  const segs: CrowdSegment[] = [];

  for (const c of ROAD_CORRIDORS) {
    const isCore = Math.abs(c.coord) <= 640 && c.minAlong >= -2080 && c.maxAlong <= 1840;
    const w = isCore ? 3.8 : 1.1;
    // Keep calm sidewalk walkers inside the 360° concrete promenade corridor (clear of 14.65m bus shelters & 19.2m building walls)
    for (let blockStart = c.minAlong + 18; blockStart <= c.maxAlong - 62; blockStart += 80) {
      const blockEnd = Math.min(c.maxAlong - 18, blockStart + 44);
      if (blockEnd - blockStart < 14) continue;
      for (const baseSide of [-16.9, 16.9]) {
        const side =
          c.axis === 'z' && c.coord === 0 && baseSide < 0 && Math.abs(blockStart) <= 380
            ? -17.35
            : baseSide;
        if (c.axis === 'z') {
          segs.push({
            x0: c.coord + side,
            z0: blockStart,
            x1: c.coord + side,
            z1: blockEnd,
            weight: w,
          });
        } else {
          segs.push({
            x0: blockStart,
            z0: c.coord + side,
            x1: blockEnd,
            z1: c.coord + side,
            weight: w,
          });
        }
      }
    }
  }

  // Ocean Drive Boardwalk & South/North Beaches (packed beach crowds!)
  segs.push({ x0: 342, z0: -1800, x1: 342, z1: 520, weight: 8.0, isBeach: true });
  segs.push({ x0: 374, z0: -1650, x1: 374, z1: 500, weight: 6.5, isBeach: true });
  segs.push({ x0: 405, z0: -1600, x1: 405, z1: 480, weight: 5.0, isBeach: true });
  segs.push({ x0: 2386, z0: -1400, x1: 2386, z1: 1280, weight: 4.5, isBeach: true });
  segs.push({ x0: 2425, z0: -1200, x1: 2425, z1: 1180, weight: 4.0, isBeach: true });
  segs.push({ x0: 2474, z0: 1580, x1: 2474, z1: 2480, weight: 3.5, isBeach: true });

  // Vice Marina Piers
  for (const pz of MARINA_FINGER_PIERS_Z) {
    segs.push({ x0: 365, z0: pz, x1: 705, z1: pz, weight: 2.2 });
  }

  // City Park Walkways
  for (const park of CITY_PARK_ZONES) {
    segs.push({
      x0: park.minX + 6,
      z0: (park.minZ + park.maxZ) * 0.5,
      x1: park.maxX - 6,
      z1: (park.minZ + park.maxZ) * 0.5,
      weight: 2.5,
    });
    segs.push({
      x0: (park.minX + park.maxX) * 0.5,
      z0: park.minZ + 6,
      x1: (park.minX + park.maxX) * 0.5,
      z1: park.maxZ - 6,
      weight: 2.5,
    });
  }

  // Vice Airport Terminal Promenade & Bahia Key Beach
  segs.push({ x0: -2060, z0: 2124, x1: -1580, z1: 2124, weight: 3.0 });
  segs.push({ x0: -420, z0: 3760, x1: 580, z1: 3760, weight: 2.5, isBeach: true });

  return segs;
}

const SHIRT_PALETTE = [
  0xf8fafc, // Crisp White Linen
  0x1e293b, // Obsidian Casual
  0x0284c7, // Miami Ocean Blue
  0xf43f5e, // Coral Sunset Pink
  0x10b981, // Tropical Emerald
  0xf59e0b, // Sunburst Amber
  0x8b5cf6, // Vice Neon Violet
  0xe11d48, // Flamingo Red
  0x0d9488, // Biscayne Teal
  0x64748b, // Slate Charcoal
  0xfb923c, // Mandarin Beachwear
  0xec4899, // Art-Deco Rose
];

export function buildAmbientCityCrowds(
  scene: THREE.Scene,
  deviceTier: DeviceTier,
): AmbientCrowdSystem {
  const budget = getCityDensityBudget(deviceTier);
  const count = budget.ambientPedestrians;
  const segments = buildWalkSegments();
  let totalWeight = 0;
  const segmentEnds = segments.map(segment => totalWeight += segment.weight);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const pickSegment = (): CrowdSegment => {
    const target = rand() * totalWeight;
    let low = 0, high = segments.length - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (target <= segmentEnds[mid]) high = mid;
      else low = mid + 1;
    }
    return segments[low];
  };

  const SKIN_PALETTE = [0xf0d2be, 0xdcad90, 0xc28f70, 0x946244, 0x68422c, 0xe8c2aa];
  const PANTS_PALETTE = [0x2c3645, 0x475569, 0x6b5e4c, 0x1e293b, 0x8b7e6a, 0x374151, 0xd6cfc2];

  const walkers: CrowdWalker[] = [];
  const geo = buildArticulatedCrowdGeometry();

  const animData = new Float32Array(count * 2); // (phaseOffset, animFreq)
  const shirtColors = new Float32Array(count * 3);
  const skinColors = new Float32Array(count * 3);
  const pantsColors = new Float32Array(count * 3);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const seg = pickSegment();
    const t = rand();
    const lateral = (rand() - 0.5) * (seg.isBeach ? 14 : 1.75);
    const sx = seg.x1 - seg.x0;
    const sz = seg.z1 - seg.z0;
    const slen = Math.hypot(sx, sz) || 1;
    const nx = -sz / slen;
    const nz = sx / slen;
    const x = THREE.MathUtils.lerp(seg.x0, seg.x1, t) + nx * lateral;
    const z = THREE.MathUtils.lerp(seg.z0, seg.z1, t) + nz * lateral;
    const sign = rand() > 0.5 ? 1 : -1;
    const dirX = (sx / slen) * sign;
    const dirZ = (sz / slen) * sign;
    const isJogger = seg.isBeach && rand() < 0.25;
    const speed = isJogger ? 3.2 + rand() * 1.1 : 1.15 + rand() * 0.65;
    const y = Math.max(0, getGroundElevationForSurfacePoint(x, z));
    const initYaw = Math.atan2(dirX, dirZ);

    walkers.push({
      minX: Math.min(seg.x0, seg.x1) - Math.abs(nx * 14),
      maxX: Math.max(seg.x0, seg.x1) + Math.abs(nx * 14),
      minZ: Math.min(seg.z0, seg.z1) - Math.abs(nz * 14),
      maxZ: Math.max(seg.z0, seg.z1) + Math.abs(nz * 14),
      x,
      y,
      z,
      dirX,
      dirZ,
      speed,
      baseSpeed: speed,
      panicTimer: 0,
      scaleY: 0.94 + rand() * 0.13,
      yaw: initYaw,
      targetYaw: initYaw,
      lastUpdate: 0,
    });

    animData[i * 2] = rand() * Math.PI * 2;
    animData[i * 2 + 1] = speed * 3.6;
    tmpCol.setHex(SHIRT_PALETTE[Math.floor(rand() * SHIRT_PALETTE.length)]);
    shirtColors[i * 3] = tmpCol.r;
    shirtColors[i * 3 + 1] = tmpCol.g;
    shirtColors[i * 3 + 2] = tmpCol.b;

    tmpCol.setHex(SKIN_PALETTE[Math.floor(rand() * SKIN_PALETTE.length)]);
    skinColors[i * 3] = tmpCol.r;
    skinColors[i * 3 + 1] = tmpCol.g;
    skinColors[i * 3 + 2] = tmpCol.b;

    tmpCol.setHex(PANTS_PALETTE[Math.floor(rand() * PANTS_PALETTE.length)]);
    pantsColors[i * 3] = tmpCol.r;
    pantsColors[i * 3 + 1] = tmpCol.g;
    pantsColors[i * 3 + 2] = tmpCol.b;
  }

  const walkAnimAttr = new THREE.InstancedBufferAttribute(animData, 2);
  walkAnimAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aWalkAnim', walkAnimAttr);
  geo.setAttribute('aShirtTint', new THREE.InstancedBufferAttribute(shirtColors, 3));
  geo.setAttribute('aSkinTint', new THREE.InstancedBufferAttribute(skinColors, 3));
  geo.setAttribute('aPantsTint', new THREE.InstancedBufferAttribute(pantsColors, 3));

  const timeUniform = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 1.2,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCrowdTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aLimbId;
         attribute float aShirtMask;
         attribute vec2 aWalkAnim;
         attribute vec3 aShirtTint;
         attribute vec3 aSkinTint;
         attribute vec3 aPantsTint;
         uniform float uCrowdTime;
         varying vec3 vPartTint;
         varying float vUsePartTint;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vUsePartTint = step(0.5, aShirtMask);
         vPartTint = aShirtMask > 2.5 ? aPantsTint : (aShirtMask > 1.5 ? aSkinTint : aShirtTint);

         float ph = uCrowdTime * aWalkAnim.y + aWalkAnim.x;
         float runAmt = clamp((aWalkAnim.y - 6.8) / 8.5, 0.0, 1.0);
         float amp = mix(0.46, 0.82, runAmt);
         float sPh = sin(ph);

         // Upper chest & head counter-rotation opposite advancing hip + sprint forward lean
         if (aLimbId > 6.5 && aLimbId < 7.5) {
           float twist = -sPh * mix(0.11, 0.22, runAmt);
           float ct = cos(twist);
           float st = sin(twist);
           float rx = transformed.x * ct + transformed.z * st;
           float rz = -transformed.x * st + transformed.z * ct;
           transformed.x = rx;
           transformed.z = rz + (transformed.y - 1.05) * runAmt * 0.16;
         }

         // Two-segment arms (shoulder pivot y=1.41, hinged elbow flex y=1.18)
         bool isLeftArm = (aLimbId > 0.5 && aLimbId < 1.5) || (aLimbId > 4.5 && aLimbId < 5.5);
         bool isRightArm = (aLimbId > 1.5 && aLimbId < 2.5) || (aLimbId > 5.5 && aLimbId < 6.5);
         if (isLeftArm || isRightArm) {
           float armDir = isLeftArm ? 1.0 : -1.0;
           float shAng = sPh * amp * 0.88 * armDir;
           bool isFore = aLimbId > 4.5;
           if (isFore) {
             // Bend forearm forward around elbow (y=1.18) before rotating whole arm around shoulder
             float elbBend = mix(0.24, 0.95, runAmt) + max(0.0, shAng) * 0.45;
             float ey = transformed.y - 1.18;
             float ez = transformed.z;
             float ce = cos(elbBend);
             float se = sin(elbBend);
             transformed.y = 1.18 + ey * ce - ez * se;
             transformed.z = ey * se + ez * ce;
           }
           float ay = transformed.y - 1.41;
           float az = transformed.z;
           float ca = cos(shAng);
           float sa = sin(shAng);
           transformed.y = 1.41 + ay * ca - az * sa;
           transformed.z = ay * sa + az * ca + runAmt * 0.06;
         }

         // Two-segment legs (hip pivot y=0.90, hinged knee flexion y=0.49 during swing phase!)
         bool isLeftLeg = (aLimbId > 2.5 && aLimbId < 3.5) || (aLimbId > 7.5 && aLimbId < 8.5);
         bool isRightLeg = (aLimbId > 3.5 && aLimbId < 4.5) || (aLimbId > 8.5);
         if (isLeftLeg || isRightLeg) {
           float legPh = isLeftLeg ? ph + 3.14159265 : ph;
           float thAng = sin(legPh) * amp * 0.92;
           bool isShin = aLimbId > 7.5;
           if (isShin) {
             // Knee bends backward (-angle) cleanly during forward swing phase (cos(legPh) > 0)
             float swingLift = max(0.0, cos(legPh));
             float kneeBend = -(mix(0.52, 1.28, runAmt) * swingLift + 0.08);
             float ky = transformed.y - 0.49;
             float kz = transformed.z;
             float ck = cos(kneeBend);
             float sk = sin(kneeBend);
             transformed.y = 0.49 + ky * ck - kz * sk;
             transformed.z = ky * sk + kz * ck;
           }
           float hy = transformed.y - 0.90;
           float hz = transformed.z;
           float ch = cos(thAng);
           float sh = sin(thAng);
           transformed.y = 0.90 + hy * ch - hz * sh;
           transformed.z = hy * sh + hz * ch;
         }

         // Keep stance shoe planted flush on sidewalk: pelvis drops on wide double-support (|sPh|=1) and springs over mid-stance (sPh=0)
         float maxSpread = amp * 0.92;
         float hipDrop = -0.80 * (1.0 - cos(sPh * maxSpread)) + runAmt * max(0.0, abs(sPh) - 0.55) * 0.065;
         transformed.y += hipDrop;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPartTint;
         varying float vUsePartTint;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb = mix(diffuseColor.rgb, vPartTint, vUsePartTint);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float pedRimF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float pedRim = pedRimF * pedRimF * pedRimF;
         reflectedLight.indirectDiffuse += diffuseColor.rgb * pedRim * 0.22;
        `,
      );
  };

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'Greater Leonida Sidewalk & Beach Crowds';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  // CityInstanceVisibility can skip distant walkers without transforming
  // thousands of bounds. Stable indices keep the correct clothes and gait.
  const drawSlots: number[] = [];
  mesh.userData.drawSlots = drawSlots;
  let elapsed = 0, distantBatch = 0;

  const stepAndRender = (dt: number, px: number, py: number, pz: number) => {
    timeUniform.value += dt;
    const isInitPass = dt === 0;
    elapsed += dt;
    drawSlots.length = 0;
    if (!isInitPass) distantBatch = (distantBatch + 1) & 15;
    // Within 34m, foreground skinned Tripo/ReadyPlayerMe NPCs & police own the street view
    const hideRadiusSq = py < 95 ? 34 * 34 : 0;
    const nearUpdateRadiusSq = 420 * 420;
    let animDirty = false;

    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const preDx = w.x - px;
      const preDz = w.z - pz;
      const isFar = !isInitPass && preDx * preDx + preDz * preDz > nearUpdateRadiusSq;
      if (isFar && (i & 15) !== distantBatch) continue;
      const stepDt = elapsed - w.lastUpdate;
      w.lastUpdate = elapsed;

      if (w.panicTimer > 0) {
        w.panicTimer = Math.max(0, w.panicTimer - stepDt);
        if (w.panicTimer <= 0) {
          w.speed = w.baseSpeed;
          animData[i * 2 + 1] = w.speed * 3.6;
          animDirty = true;
        }
      }
      w.x += w.dirX * w.speed * stepDt;
      w.z += w.dirZ * w.speed * stepDt;

      let bounced = false;
      if (w.x < w.minX) {
        w.x = w.minX;
        w.dirX = Math.abs(w.dirX);
        bounced = true;
      } else if (w.x > w.maxX) {
        w.x = w.maxX;
        w.dirX = -Math.abs(w.dirX);
        bounced = true;
      }
      if (w.z < w.minZ) {
        w.z = w.minZ;
        w.dirZ = Math.abs(w.dirZ);
        bounced = true;
      } else if (w.z > w.maxZ) {
        w.z = w.maxZ;
        w.dirZ = -Math.abs(w.dirZ);
        bounced = true;
      }
      if (bounced) {
        w.targetYaw = Math.atan2(w.dirX, w.dirZ);
      }
      // Refresh the pose on re-entry, even if the last distant batch
      // was several frames ago. Movement still uses elapsed game time.
      if (isFar) continue;
      // Smooth human turn rotation instead of instant 180-degree snapping
      let yawDelta = w.targetYaw - w.yaw;
      while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
      while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
      w.yaw += yawDelta * Math.min(1, stepDt * (w.panicTimer > 0 ? 11 : 6.5));

      if (w.y > 0.15) {
        w.y = getGroundElevationForSurfacePoint(w.x, w.z);
      }

      const dx = w.x - px;
      const dz = w.z - pz;
      if (dx * dx + dz * dz < hideRadiusSq) {
        mesh.setMatrixAt(i, zeroMat);
        continue;
      }

      drawSlots.push(i);
      dummy.position.set(w.x, w.y, w.z);
      dummy.rotation.set(0, w.yaw, 0);
      dummy.scale.set(1, w.scaleY, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    if (animDirty) {
      walkAnimAttr.needsUpdate = true;
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  stepAndRender(0, 0, 0, 16);

  const triggerPanicPulse = (cx: number, cz: number, radius = 42) => {
    const rSq = radius * radius;
    let changed = false;
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const dx = w.x - cx;
      const dz = w.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.01 && dSq < rSq) {
        const len = Math.sqrt(dSq);
        w.dirX = dx / len;
        w.dirZ = dz / len;
        w.targetYaw = Math.atan2(w.dirX, w.dirZ);
        w.speed = Math.max(w.baseSpeed * 2.4, 5.2);
        w.panicTimer = 4.2 + (i % 4) * 0.5;
        animData[i * 2 + 1] = w.speed * 3.1;
        changed = true;
      }
    }
    if (changed) {
      walkAnimAttr.needsUpdate = true;
    }
  };

  return {
    update: (dt, px, py, pz) => {
      stepAndRender(dt, px, py, pz);
    },
    triggerPanicPulse,
  };
}
