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

function appendBoxPart(
  pos: number[],
  norm: number[],
  col: number[],
  limb: number[],
  shirtMask: number[],
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  limbId: number,
  colorHex: number,
  mask: number,
  idxOut: number[],
): void {
  const g = new THREE.BoxGeometry(w, h, d);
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
    shirtMask.push(mask);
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
  const shirtMask: number[] = [];
  const idx: number[] = [];

  // Limb IDs: 0 = torso/head, 1 = leftArm, 2 = rightArm, 3 = leftLeg, 4 = rightLeg
  // Head + Hair + Neck
  appendBoxPart(pos, norm, col, limb, shirtMask, 0, 1.62, 0, 0.19, 0.21, 0.20, 0, 0xd4a485, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0, 1.71, -0.01, 0.20, 0.07, 0.21, 0, 0x1e1b18, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0, 1.49, 0, 0.10, 0.08, 0.10, 0, 0xd4a485, 0.0, idx);

  // Torso (shirtColor tinted!)
  appendBoxPart(pos, norm, col, limb, shirtMask, 0, 1.21, 0, 0.36, 0.48, 0.21, 0, 0xffffff, 1.0, idx);

  // Left & Right Arms (upper sleeve uses shirt tint, forearm uses skin tone; swing around y = 1.40)
  appendBoxPart(pos, norm, col, limb, shirtMask, -0.23, 1.32, 0, 0.10, 0.20, 0.11, 1, 0xffffff, 1.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, -0.23, 1.07, 0, 0.085, 0.30, 0.09, 1, 0xd4a485, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0.23, 1.32, 0, 0.10, 0.20, 0.11, 2, 0xffffff, 1.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0.23, 1.07, 0, 0.085, 0.30, 0.09, 2, 0xd4a485, 0.0, idx);

  // Pelvis / Shorts / Pants (swing around hip y = 0.88)
  appendBoxPart(pos, norm, col, limb, shirtMask, 0, 0.92, 0, 0.33, 0.14, 0.20, 0, 0x2c3645, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, -0.095, 0.49, 0, 0.14, 0.78, 0.15, 3, 0x2e3847, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0.095, 0.49, 0, 0.14, 0.78, 0.15, 4, 0x2e3847, 0.0, idx);

  // Sneakers
  appendBoxPart(pos, norm, col, limb, shirtMask, -0.095, 0.055, 0.03, 0.14, 0.11, 0.23, 3, 0xf1f5f9, 0.0, idx);
  appendBoxPart(pos, norm, col, limb, shirtMask, 0.095, 0.055, 0.03, 0.14, 0.11, 0.23, 4, 0xf1f5f9, 0.0, idx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aLimbId', new THREE.Float32BufferAttribute(limb, 1));
  geo.setAttribute('aShirtMask', new THREE.Float32BufferAttribute(shirtMask, 1));
  geo.setIndex(idx);
  return geo;
}

function buildWalkSegments(): CrowdSegment[] {
  const segs: CrowdSegment[] = [];

  for (const c of ROAD_CORRIDORS) {
    const isCore = Math.abs(c.coord) <= 640 && c.minAlong >= -2080 && c.maxAlong <= 1840;
    const w = isCore ? 3.8 : 1.1;
    // Keep calm sidewalk walkers inside concrete block sidewalk stretches (between 80m intersections)
    for (let blockStart = c.minAlong + 17; blockStart <= c.maxAlong - 63; blockStart += 80) {
      const blockEnd = Math.min(c.maxAlong - 17, blockStart + 46);
      if (blockEnd - blockStart < 14) continue;
      for (const side of [-15.4, 15.4]) {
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
  const totalWeight = segments.reduce((sum, s) => sum + s.weight, 0);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const pickSegment = (): CrowdSegment => {
    let target = rand() * totalWeight;
    for (const seg of segments) {
      target -= seg.weight;
      if (target <= 0) return seg;
    }
    return segments[0];
  };

  const walkers: CrowdWalker[] = [];
  const geo = buildArticulatedCrowdGeometry();

  const animData = new Float32Array(count * 2); // (phaseOffset, animFreq)
  const shirtColors = new Float32Array(count * 3);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const seg = pickSegment();
    const t = rand();
    const lateral = (rand() - 0.5) * (seg.isBeach ? 14 : 2.1);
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
      yaw: Math.atan2(dirX, dirZ),
    });

    animData[i * 2] = rand() * Math.PI * 2;
    animData[i * 2 + 1] = speed * 3.6;
    tmpCol.setHex(SHIRT_PALETTE[Math.floor(rand() * SHIRT_PALETTE.length)]);
    shirtColors[i * 3] = tmpCol.r;
    shirtColors[i * 3 + 1] = tmpCol.g;
    shirtColors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('aWalkAnim', new THREE.InstancedBufferAttribute(animData, 2));
  geo.setAttribute('aShirtTint', new THREE.InstancedBufferAttribute(shirtColors, 3));

  const timeUniform = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.04,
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
         uniform float uCrowdTime;
         varying vec3 vShirtTint;
         varying float vShirtMask;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vShirtTint = aShirtTint;
         vShirtMask = aShirtMask;
         float swing = sin(uCrowdTime * aWalkAnim.y + aWalkAnim.x) * 0.56;
         float limbAngle = 0.0;
         float pivotY = 0.0;
         if (aLimbId > 0.5 && aLimbId < 1.5) {
           limbAngle = swing;
           pivotY = 1.40;
         } else if (aLimbId > 1.5 && aLimbId < 2.5) {
           limbAngle = -swing;
           pivotY = 1.40;
         } else if (aLimbId > 2.5 && aLimbId < 3.5) {
           limbAngle = -swing * 0.92;
           pivotY = 0.88;
         } else if (aLimbId > 3.5) {
           limbAngle = swing * 0.92;
           pivotY = 0.88;
         }
         if (aLimbId > 0.5) {
           float relY = transformed.y - pivotY;
           float c = cos(limbAngle);
           float s = sin(limbAngle);
           float rotY = relY * c - transformed.z * s;
           float rotZ = relY * s + transformed.z * c;
           transformed.y = pivotY + rotY;
           transformed.z = rotZ;
         }
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vShirtTint;
         varying float vShirtMask;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb = mix(diffuseColor.rgb, vShirtTint, vShirtMask);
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
  let frameParity = 0;

  const stepAndRender = (dt: number, px: number, py: number, pz: number) => {
    timeUniform.value += dt;
    const isInitPass = dt === 0;
    if (!isInitPass) frameParity ^= 1;
    // Within 34m, foreground skinned Tripo/ReadyPlayerMe NPCs & police own the street view
    const hideRadiusSq = py < 95 ? 34 * 34 : 0;
    const nearUpdateRadiusSq = 420 * 420;

    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const preDx = w.x - px;
      const preDz = w.z - pz;
      const isFar = !isInitPass && preDx * preDx + preDz * preDz > nearUpdateRadiusSq;
      if (isFar && (i & 1) !== frameParity) continue;
      const stepDt = isFar ? dt * 2 : dt;

      if (w.panicTimer > 0) {
        w.panicTimer = Math.max(0, w.panicTimer - stepDt);
        if (w.panicTimer <= 0) {
          w.speed = w.baseSpeed;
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
        w.yaw = Math.atan2(w.dirX, w.dirZ);
      }
      if (w.y > 0.15) {
        w.y = getGroundElevationForSurfacePoint(w.x, w.z);
      }

      const dx = w.x - px;
      const dz = w.z - pz;
      if (dx * dx + dz * dz < hideRadiusSq) {
        mesh.setMatrixAt(i, zeroMat);
        continue;
      }

      dummy.position.set(w.x, w.y, w.z);
      dummy.rotation.set(0, w.yaw, 0);
      dummy.scale.set(1, w.scaleY, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  };

  stepAndRender(0, 0, 0, 16);

  const triggerPanicPulse = (cx: number, cz: number, radius = 42) => {
    const rSq = radius * radius;
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const dx = w.x - cx;
      const dz = w.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.01 && dSq < rSq) {
        const len = Math.sqrt(dSq);
        w.dirX = dx / len;
        w.dirZ = dz / len;
        w.yaw = Math.atan2(w.dirX, w.dirZ);
        w.speed = Math.max(w.baseSpeed * 2.4, 5.2);
        w.panicTimer = 4.2 + (i % 4) * 0.5;
      }
    }
  };

  return {
    update: (dt, px, py, pz) => {
      stepAndRender(dt, px, py, pz);
    },
    triggerPanicPulse,
  };
}
