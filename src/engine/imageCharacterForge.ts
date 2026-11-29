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

export interface UVRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface ArticulatedCharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForeArm: THREE.Group;
  rightArm: THREE.Group;
  rightForeArm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
}

export interface SovereignExactRig extends ArticulatedCharacterRig {
  capeMesh: THREE.Mesh;
  capeBasePositions: Float32Array;
  machCone: THREE.Mesh;
  auraLight: THREE.PointLight;
  fistArcs: THREE.Line[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.Mesh;
}

export interface ViciousZombieExactRig extends ArticulatedCharacterRig {
  hpBarGroup: THREE.Group;
  hpBarFill: THREE.Mesh;
}

export interface CivilianExactRig {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  beaconMesh: THREE.Mesh;
}

const pbrCache = new Map<string, Promise<DerivedPBRMaps>>();

// Soft Ambient Occlusion contact shadow texture for grounded characters
let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;
function getContactShadowMaterial(): THREE.MeshBasicMaterial {
  if (sharedContactShadowMat) return sharedContactShadowMat;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  sharedContactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  return sharedContactShadowMat;
}

const contactDiscGeo = new THREE.PlaneGeometry(1.45, 1.45);
contactDiscGeo.rotateX(-Math.PI / 2);

/**
 * Loads a character reference image at FULL 1024x1024 Ultra-HD resolution and synthesizes
 * crisp 16x-anisotropic Albedo, Sobel 3x3 Normal, Emissive Glow, and Roughness maps.
 */
export function synthesizePBRFromImage(
  imageUrl: string,
  mode: 'gold-lightning' | 'crimson-necrotic',
): Promise<DerivedPBRMaps> {
  const cacheKey = `${imageUrl}::${mode}::uhd1024`;
  const existing = pbrCache.get(cacheKey);
  if (existing) return existing;

  const job = new Promise<DerivedPBRMaps>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = 1024;
      const h = 1024;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = w;
      srcCanvas.height = h;
      const sctx = srcCanvas.getContext('2d')!;
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(img, 0, 0, w, h);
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

      const strength = 3.2;
      const sampleH = (x: number, y: number): number => {
        const cx = Math.max(0, Math.min(w - 1, x));
        const cy = Math.max(0, Math.min(h - 1, y));
        return height[cy * w + cx];
      };

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const tl = sampleH(x - 1, y - 1);
          const t = sampleH(x, y - 1);
          const tr = sampleH(x + 1, y - 1);
          const l = sampleH(x - 1, y);
          const r = sampleH(x + 1, y);
          const bl = sampleH(x - 1, y + 1);
          const b = sampleH(x, y + 1);
          const br = sampleH(x + 1, y + 1);

          const dX = tr + 2 * r + br - (tl + 2 * l + bl);
          const dY = bl + 2 * b + br - (tl + 2 * t + tr);
          const nx = -dX * strength;
          const ny = -dY * strength;
          const nz = 1.0;
          const len = Math.sqrt(nx * nx + ny * ny + nz * nz);

          nImg.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 3] = 255;

          const sr = srcData[idx];
          const sg = srcData[idx + 1];
          const sb = srcData[idx + 2];

          if (mode === 'gold-lightning') {
            const isGold = sr > 165 && sg > 115 && sr > sb * 1.35;
            eImg.data[idx] = isGold ? sr : 0;
            eImg.data[idx + 1] = isGold ? Math.round(sg * 0.88) : 0;
            eImg.data[idx + 2] = isGold ? Math.round(sb * 0.28) : 0;
            eImg.data[idx + 3] = 255;

            const rough = isGold ? 42 : Math.round(140 - height[y * w + x] * 50);
            rImg.data[idx] = rough;
            rImg.data[idx + 1] = rough;
            rImg.data[idx + 2] = rough;
            rImg.data[idx + 3] = 255;
          } else {
            const isGlow = sr > 145 && sr > sg * 1.45 && sr > sb * 1.4;
            eImg.data[idx] = isGlow ? sr : 0;
            eImg.data[idx + 1] = isGlow ? Math.round(sg * 0.45) : 0;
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
      albedoMap.anisotropy = 16;
      albedoMap.generateMipmaps = true;
      albedoMap.minFilter = THREE.LinearMipmapLinearFilter;

      const normalMap = new THREE.CanvasTexture(normalCanvas);
      normalMap.anisotropy = 16;

      const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
      emissiveMap.colorSpace = THREE.SRGBColorSpace;

      const roughnessMap = new THREE.CanvasTexture(roughCanvas);

      // Generate smaller dataURL thumbnails for modal UI so opening modal is instant
      const thumbN = document.createElement('canvas');
      thumbN.width = 192;
      thumbN.height = 192;
      thumbN.getContext('2d')!.drawImage(normalCanvas, 0, 0, 192, 192);

      const thumbE = document.createElement('canvas');
      thumbE.width = 192;
      thumbE.height = 192;
      thumbE.getContext('2d')!.drawImage(emissiveCanvas, 0, 0, 192, 192);

      resolve({
        albedoMap,
        normalMap,
        emissiveMap,
        roughnessMap,
        previewNormalDataUrl: thumbN.toDataURL('image/jpeg', 0.85),
        previewEmissiveDataUrl: thumbE.toDataURL('image/jpeg', 0.85),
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
 * High-subdivision (44 radial x 18 vertical) smooth organic anatomical 3D body sculpture
 * with rounded hemispherical end-caps and pixel-exact Front/Back Planar UV Mapping!
 */
function createSculptedImagePart(
  lengthY: number,
  profileRadii: Array<[number, number, number]>,
  frontUV: UVRect,
  backUV: UVRect,
  originAtTop = true,
): THREE.BufferGeometry {
  const radialSegs = 40;
  const heightSegs = 16;
  const geo = new THREE.CylinderGeometry(1, 1, lengthY, radialSegs, heightSegs, false);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  const sampleProfile = (t: number): [number, number] => {
    const clamped = Math.max(0, Math.min(1, t));
    for (let i = 0; i < profileRadii.length - 1; i++) {
      const [t0, rx0, rz0] = profileRadii[i];
      const [t1, rx1, rz1] = profileRadii[i + 1];
      if (clamped >= t0 && clamped <= t1) {
        const f = (clamped - t0) / Math.max(0.0001, t1 - t0);
        const sf = (1 - Math.cos(f * Math.PI)) * 0.5;
        return [rx0 + (rx1 - rx0) * sf, rz0 + (rz1 - rz0) * sf];
      }
    }
    const last = profileRadii[profileRadii.length - 1];
    return [last[1], last[2]];
  };

  for (let i = 0; i < pos.count; i++) {
    const rawX = pos.getX(i);
    const rawY = pos.getY(i);
    const rawZ = pos.getZ(i);

    const tFromTop = Math.max(0, Math.min(1, 0.5 - rawY / lengthY));
    const [rx, rz] = sampleProfile(tFromTop);

    // Subtle muscular chest/pec/brow Z-contour shaping
    const muscleSculpt =
      1.0 + 0.06 * Math.cos(rawX * Math.PI * 2) * Math.sin(tFromTop * Math.PI);

    const sx = rawX * rx;
    const sz = rawZ * rz * muscleSculpt;
    const sy = originAtTop ? rawY - lengthY * 0.5 : rawY;
    pos.setXYZ(i, sx, sy, sz);

    const nx = rx > 0.0001 ? Math.max(-1, Math.min(1, sx / rx)) : 0;
    const isFront = rawZ >= -0.05;
    const rect = isFront ? frontUV : backUV;

    const uFrac = isFront ? nx * 0.5 + 0.5 : 0.5 - nx * 0.5;
    const uCoord = rect.u0 + uFrac * (rect.u1 - rect.u0);
    const imgVTopDown = rect.v0 + tFromTop * (rect.v1 - rect.v0);
    const vCoord = 1.0 - imgVTopDown;

    uv.setXY(i, uCoord, vCoord);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds Ultra-HD Black Adam ("Sovereign") from `sovereign_hero.jpg` at 1024x1024 with
 * MeshPhysicalMaterial clearcoat, Sobel relief, flowing cloth cape, and AO contact shadow.
 */
export function buildExactSovereignRig(): SovereignExactRig {
  const root = new THREE.Group();

  const contactShadow = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const hips = new THREE.Group();
  hips.position.y = 1.02;
  root.add(hips);

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.38,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
    emissive: new THREE.Color(0xffb700),
    emissiveIntensity: 1.55,
  });

  synthesizePBRFromImage('/assets/characters/sovereign_hero.jpg', 'gold-lightning').then(
    (maps) => {
      bodyMaterial.map = maps.albedoMap;
      bodyMaterial.normalMap = maps.normalMap;
      bodyMaterial.normalScale.set(1.15, 1.15);
      bodyMaterial.emissiveMap = maps.emissiveMap;
      bodyMaterial.roughnessMap = maps.roughnessMap;
      bodyMaterial.needsUpdate = true;
    },
  );

  const darkBackUV: UVRect = { u0: 0.42, u1: 0.58, v0: 0.52, v1: 0.68 };
  const hairBackUV: UVRect = { u0: 0.46, u1: 0.54, v0: 0.068, v1: 0.095 };

  const spine = new THREE.Group();
  hips.add(spine);

  const torsoGeo = createSculptedImagePart(
    0.72,
    [
      [0.0, 0.19, 0.14],
      [0.16, 0.35, 0.22],
      [0.46, 0.30, 0.195],
      [0.78, 0.25, 0.175],
      [1.0, 0.26, 0.18],
    ],
    { u0: 0.365, u1: 0.635, v0: 0.195, v1: 0.505 },
    darkBackUV,
    false,
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, bodyMaterial);
  torsoMesh.position.y = 0.34;
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  spine.add(torsoMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.73, 0.01);
  spine.add(head);

  const headGeo = createSculptedImagePart(
    0.31,
    [
      [0.0, 0.065, 0.075],
      [0.2, 0.122, 0.132],
      [0.5, 0.128, 0.144],
      [0.82, 0.112, 0.132],
      [1.0, 0.07, 0.08],
    ],
    { u0: 0.442, u1: 0.558, v0: 0.068, v1: 0.206 },
    hairBackUV,
    false,
  );
  const headMesh = new THREE.Mesh(headGeo, bodyMaterial);
  headMesh.position.y = 0.14;
  headMesh.castShadow = true;
  head.add(headMesh);

  const buildArm = (isLeft: boolean) => {
    const arm = new THREE.Group();
    arm.position.set(isLeft ? -0.33 : 0.33, 0.64, 0);
    spine.add(arm);

    const upperUV: UVRect = isLeft
      ? { u0: 0.61, u1: 0.725, v0: 0.225, v1: 0.385 }
      : { u0: 0.275, u1: 0.39, v0: 0.225, v1: 0.385 };

    const upperGeo = createSculptedImagePart(
      0.33,
      [
        [0.0, 0.095, 0.095],
        [0.35, 0.12, 0.115],
        [1.0, 0.088, 0.088],
      ],
      upperUV,
      darkBackUV,
      true,
    );
    const upperMesh = new THREE.Mesh(upperGeo, bodyMaterial);
    upperMesh.castShadow = true;
    arm.add(upperMesh);

    const foreArm = new THREE.Group();
    foreArm.position.y = -0.31;
    arm.add(foreArm);

    const bracerUV: UVRect = isLeft
      ? { u0: 0.665, u1: 0.775, v0: 0.375, v1: 0.555 }
      : { u0: 0.245, u1: 0.355, v0: 0.375, v1: 0.555 };

    const foreGeo = createSculptedImagePart(
      0.34,
      [
        [0.0, 0.092, 0.092],
        [0.45, 0.086, 0.086],
        [0.82, 0.072, 0.076],
        [1.0, 0.042, 0.048],
      ],
      bracerUV,
      bracerUV,
      true,
    );
    const foreMesh = new THREE.Mesh(foreGeo, bodyMaterial);
    foreMesh.castShadow = true;
    foreArm.add(foreMesh);

    return { arm, foreArm };
  };

  const leftA = buildArm(true);
  const rightA = buildArm(false);

  const fistArcs: THREE.Line[] = [];
  for (const fa of [leftA.foreArm, rightA.foreArm]) {
    const pts = Array.from({ length: 9 }, () => new THREE.Vector3(0, -0.26, 0));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xffe066 }),
    );
    fa.add(line);
    fistArcs.push(line);
  }

  const buildLeg = (isLeft: boolean) => {
    const leg = new THREE.Group();
    leg.position.set(isLeft ? -0.155 : 0.155, 0.02, 0);
    hips.add(leg);

    const thighUV: UVRect = isLeft
      ? { u0: 0.505, u1: 0.655, v0: 0.495, v1: 0.72 }
      : { u0: 0.355, u1: 0.495, v0: 0.495, v1: 0.72 };

    const thighGeo = createSculptedImagePart(
      0.48,
      [
        [0.0, 0.136, 0.136],
        [0.45, 0.13, 0.13],
        [1.0, 0.098, 0.102],
      ],
      thighUV,
      darkBackUV,
      true,
    );
    const thighMesh = new THREE.Mesh(thighGeo, bodyMaterial);
    thighMesh.castShadow = true;
    leg.add(thighMesh);

    const shin = new THREE.Group();
    shin.position.y = -0.46;
    leg.add(shin);

    const bootUV: UVRect = isLeft
      ? { u0: 0.56, u1: 0.71, v0: 0.715, v1: 0.96 }
      : { u0: 0.31, u1: 0.455, v0: 0.715, v1: 0.96 };

    const shinGeo = createSculptedImagePart(
      0.54,
      [
        [0.0, 0.102, 0.105],
        [0.4, 0.106, 0.108],
        [0.82, 0.088, 0.122],
        [1.0, 0.085, 0.148],
      ],
      bootUV,
      bootUV,
      true,
    );
    const shinMesh = new THREE.Mesh(shinGeo, bodyMaterial);
    shinMesh.castShadow = true;
    shin.add(shinMesh);

    return { leg, shin };
  };

  const leftL = buildLeg(true);
  const rightL = buildLeg(false);

  // High-density cloth cape with carbon weave normal detail
  const carbonNormal = new THREE.TextureLoader().load('/assets/textures/Carbon_Normal.png');
  carbonNormal.wrapS = THREE.RepeatWrapping;
  carbonNormal.wrapT = THREE.RepeatWrapping;
  carbonNormal.repeat.set(14, 22);

  const capeGeo = new THREE.PlaneGeometry(0.98, 1.66, 16, 22);
  const posAttr = capeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const x = posAttr.getX(i);
    const t = (0.83 - y) / 1.66;
    posAttr.setX(i, x * (0.58 + t * 0.62));
    if (t > 0.88) {
      posAttr.setY(i, y + Math.sin(x * 22) * 0.09 + Math.cos(x * 37) * 0.05);
    }
  }
  capeGeo.computeVertexNormals();
  const capeBasePositions = new Float32Array(posAttr.array as Float32Array);

  const capeMesh = new THREE.Mesh(
    capeGeo,
    new THREE.MeshStandardMaterial({
      color: 0x111119,
      normalMap: carbonNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.68,
      metalness: 0.22,
      side: THREE.DoubleSide,
    }),
  );
  capeMesh.position.set(0, -0.14, -0.18);
  capeMesh.castShadow = true;
  spine.add(capeMesh);

  const machGeo = new THREE.ConeGeometry(1.8, 3.6, 28, 1, true);
  machGeo.rotateX(Math.PI / 2);
  const machCone = new THREE.Mesh(
    machGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfff0b3,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  machCone.position.set(0, 0.25, -0.4);
  hips.add(machCone);

  const auraLight = new THREE.PointLight(0xffb830, 2.8, 18, 1.5);
  auraLight.position.set(0, 0.45, 0.35);
  hips.add(auraLight);

  return {
    root,
    hips,
    spine,
    head,
    leftArm: leftA.arm,
    leftForeArm: leftA.foreArm,
    rightArm: rightA.arm,
    rightForeArm: rightA.foreArm,
    leftLeg: leftL.leg,
    leftShin: leftL.shin,
    rightLeg: rightL.leg,
    rightShin: rightL.shin,
    capeMesh,
    capeBasePositions,
    machCone,
    auraLight,
    fistArcs,
    bodyMaterial,
    contactShadow,
  };
}

let sprinterMat: THREE.MeshStandardMaterial | null = null;
let leaperMat: THREE.MeshStandardMaterial | null = null;
let bruteMat: THREE.MeshStandardMaterial | null = null;

interface ZombieGeoSet {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  armL: THREE.BufferGeometry;
  foreL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
  foreR: THREE.BufferGeometry;
  thighL: THREE.BufferGeometry;
  shinL: THREE.BufferGeometry;
  thighR: THREE.BufferGeometry;
  shinR: THREE.BufferGeometry;
}

let sprinterGeos: ZombieGeoSet | null = null;
let bruteGeos: ZombieGeoSet | null = null;

function ensureExactZombieAssets(): void {
  if (!sprinterMat) {
    sprinterMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.08,
      emissive: new THREE.Color(0xff3300),
      emissiveIntensity: 1.35,
    });
    leaperMat = new THREE.MeshStandardMaterial({
      color: 0xd8f3dc,
      roughness: 0.5,
      metalness: 0.14,
      emissive: new THREE.Color(0x00ffcc),
      emissiveIntensity: 1.45,
    });
    synthesizePBRFromImage('/assets/characters/zombie_sprinter.jpg', 'crimson-necrotic').then(
      (maps) => {
        for (const m of [sprinterMat!, leaperMat!]) {
          m.map = maps.albedoMap;
          m.normalMap = maps.normalMap;
          m.normalScale.set(1.4, 1.4);
          m.emissiveMap = maps.emissiveMap;
          m.roughnessMap = maps.roughnessMap;
          m.needsUpdate = true;
        }
      },
    );
  }

  if (!bruteMat) {
    bruteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.48,
      metalness: 0.18,
      emissive: new THREE.Color(0xff5500),
      emissiveIntensity: 2.0,
    });
    synthesizePBRFromImage('/assets/characters/zombie_brute.jpg', 'crimson-necrotic').then(
      (maps) => {
        bruteMat!.map = maps.albedoMap;
        bruteMat!.normalMap = maps.normalMap;
        bruteMat!.normalScale.set(1.6, 1.6);
        bruteMat!.emissiveMap = maps.emissiveMap;
        bruteMat!.roughnessMap = maps.roughnessMap;
        bruteMat!.needsUpdate = true;
      },
    );
  }

  if (!sprinterGeos) {
    const shirtBack: UVRect = { u0: 0.33, u1: 0.41, v0: 0.16, v1: 0.39 };
    const skinBack: UVRect = { u0: 0.125, u1: 0.168, v0: 0.045, v1: 0.075 };
    const shortsBack: UVRect = { u0: 0.43, u1: 0.56, v0: 0.78, v1: 0.96 };

    sprinterGeos = {
      torso: createSculptedImagePart(
        0.64,
        [
          [0.0, 0.18, 0.13],
          [0.25, 0.255, 0.165],
          [0.7, 0.21, 0.14],
          [1.0, 0.22, 0.15],
        ],
        { u0: 0.082, u1: 0.212, v0: 0.145, v1: 0.395 },
        shirtBack,
        false,
      ),
      head: createSculptedImagePart(
        0.28,
        [
          [0.0, 0.07, 0.08],
          [0.32, 0.118, 0.128],
          [0.68, 0.105, 0.122],
          [1.0, 0.068, 0.078],
        ],
        { u0: 0.118, u1: 0.176, v0: 0.042, v1: 0.145 },
        skinBack,
        false,
      ),
      armL: createSculptedImagePart(
        0.3,
        [[0, 0.085, 0.085], [0.5, 0.078, 0.078], [1, 0.062, 0.062]],
        { u0: 0.198, u1: 0.242, v0: 0.16, v1: 0.29 },
        shirtBack,
        true,
      ),
      foreL: createSculptedImagePart(
        0.31,
        [[0, 0.062, 0.062], [0.6, 0.052, 0.052], [1, 0.045, 0.055]],
        { u0: 0.21, u1: 0.258, v0: 0.28, v1: 0.44 },
        skinBack,
        true,
      ),
      armR: createSculptedImagePart(
        0.3,
        [[0, 0.085, 0.085], [0.5, 0.078, 0.078], [1, 0.062, 0.062]],
        { u0: 0.052, u1: 0.096, v0: 0.16, v1: 0.29 },
        shirtBack,
        true,
      ),
      foreR: createSculptedImagePart(
        0.31,
        [[0, 0.062, 0.062], [0.6, 0.052, 0.052], [1, 0.045, 0.055]],
        { u0: 0.038, u1: 0.082, v0: 0.28, v1: 0.44 },
        skinBack,
        true,
      ),
      thighL: createSculptedImagePart(
        0.44,
        [[0, 0.115, 0.115], [0.6, 0.098, 0.098], [1, 0.078, 0.08]],
        { u0: 0.148, u1: 0.212, v0: 0.39, v1: 0.56 },
        shortsBack,
        true,
      ),
      shinL: createSculptedImagePart(
        0.48,
        [[0, 0.076, 0.078], [0.65, 0.062, 0.065], [1, 0.075, 0.125]],
        { u0: 0.155, u1: 0.218, v0: 0.555, v1: 0.748 },
        { u0: 0.155, u1: 0.218, v0: 0.555, v1: 0.748 },
        true,
      ),
      thighR: createSculptedImagePart(
        0.44,
        [[0, 0.115, 0.115], [0.6, 0.098, 0.098], [1, 0.078, 0.08]],
        { u0: 0.086, u1: 0.148, v0: 0.39, v1: 0.56 },
        shortsBack,
        true,
      ),
      shinR: createSculptedImagePart(
        0.48,
        [[0, 0.076, 0.078], [0.65, 0.062, 0.065], [1, 0.075, 0.125]],
        { u0: 0.076, u1: 0.14, v0: 0.555, v1: 0.748 },
        { u0: 0.076, u1: 0.14, v0: 0.555, v1: 0.748 },
        true,
      ),
    };
  }

  if (!bruteGeos) {
    bruteGeos = {
      torso: createSculptedImagePart(
        0.92,
        [
          [0.0, 0.3, 0.23],
          [0.25, 0.49, 0.34],
          [0.65, 0.39, 0.28],
          [1.0, 0.38, 0.27],
        ],
        { u0: 0.105, u1: 0.285, v0: 0.195, v1: 0.505 },
        { u0: 0.742, u1: 0.915, v0: 0.195, v1: 0.505 },
        false,
      ),
      head: createSculptedImagePart(
        0.36,
        [
          [0.0, 0.095, 0.11],
          [0.35, 0.162, 0.178],
          [0.75, 0.15, 0.165],
          [1.0, 0.115, 0.125],
        ],
        { u0: 0.155, u1: 0.235, v0: 0.095, v1: 0.225 },
        { u0: 0.795, u1: 0.865, v0: 0.095, v1: 0.215 },
        false,
      ),
      armL: createSculptedImagePart(
        0.44,
        [[0, 0.17, 0.17], [0.45, 0.185, 0.18], [1, 0.135, 0.135]],
        { u0: 0.268, u1: 0.348, v0: 0.21, v1: 0.41 },
        { u0: 0.902, u1: 0.975, v0: 0.21, v1: 0.41 },
        true,
      ),
      foreL: createSculptedImagePart(
        0.44,
        [[0, 0.14, 0.14], [0.5, 0.125, 0.125], [1, 0.105, 0.11]],
        { u0: 0.282, u1: 0.355, v0: 0.40, v1: 0.60 },
        { u0: 0.912, u1: 0.982, v0: 0.40, v1: 0.60 },
        true,
      ),
      armR: createSculptedImagePart(
        0.44,
        [[0, 0.17, 0.17], [0.45, 0.185, 0.18], [1, 0.135, 0.135]],
        { u0: 0.042, u1: 0.122, v0: 0.21, v1: 0.41 },
        { u0: 0.682, u1: 0.752, v0: 0.21, v1: 0.41 },
        true,
      ),
      foreR: createSculptedImagePart(
        0.44,
        [[0, 0.14, 0.14], [0.5, 0.125, 0.125], [1, 0.105, 0.11]],
        { u0: 0.035, u1: 0.108, v0: 0.40, v1: 0.60 },
        { u0: 0.678, u1: 0.745, v0: 0.40, v1: 0.60 },
        true,
      ),
      thighL: createSculptedImagePart(
        0.56,
        [[0, 0.19, 0.19], [0.55, 0.175, 0.175], [1, 0.145, 0.15]],
        { u0: 0.195, u1: 0.295, v0: 0.50, v1: 0.73 },
        { u0: 0.828, u1: 0.922, v0: 0.50, v1: 0.73 },
        true,
      ),
      shinL: createSculptedImagePart(
        0.58,
        [[0, 0.145, 0.15], [0.6, 0.125, 0.13], [1, 0.135, 0.21]],
        { u0: 0.205, u1: 0.30, v0: 0.72, v1: 0.93 },
        { u0: 0.835, u1: 0.92, v0: 0.72, v1: 0.93 },
        true,
      ),
      thighR: createSculptedImagePart(
        0.56,
        [[0, 0.19, 0.19], [0.55, 0.175, 0.175], [1, 0.145, 0.15]],
        { u0: 0.095, u1: 0.195, v0: 0.50, v1: 0.73 },
        { u0: 0.735, u1: 0.828, v0: 0.50, v1: 0.73 },
        true,
      ),
      shinR: createSculptedImagePart(
        0.58,
        [[0, 0.145, 0.15], [0.6, 0.125, 0.13], [1, 0.135, 0.21]],
        { u0: 0.09, u1: 0.185, v0: 0.72, v1: 0.93 },
        { u0: 0.735, u1: 0.82, v0: 0.72, v1: 0.93 },
        true,
      ),
    };
  }
}

const hpBgGeo = new THREE.PlaneGeometry(0.92, 0.09);
const hpFillGeo = new THREE.PlaneGeometry(0.88, 0.06);
const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090910, side: THREE.DoubleSide });

export function buildExactZombieRig(archetype: ZombieArchetype): ViciousZombieExactRig {
  ensureExactZombieAssets();

  const isBrute = archetype === 'brute';
  const geos = isBrute ? bruteGeos! : sprinterGeos!;
  const mat = isBrute ? bruteMat! : archetype === 'leaper' ? leaperMat! : sprinterMat!;

  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  if (isBrute) ao.scale.setScalar(1.45);
  root.add(ao);

  const hips = new THREE.Group();
  hips.position.y = isBrute ? 1.12 : 0.9;
  root.add(hips);

  const spine = new THREE.Group();
  hips.add(spine);

  const torsoMesh = new THREE.Mesh(geos.torso, mat);
  torsoMesh.position.y = isBrute ? 0.44 : 0.3;
  torsoMesh.castShadow = true;
  spine.add(torsoMesh);

  const head = new THREE.Group();
  head.position.set(0, isBrute ? 0.9 : 0.62, 0.03);
  spine.add(head);
  const headMesh = new THREE.Mesh(geos.head, mat);
  headMesh.position.y = isBrute ? 0.16 : 0.13;
  headMesh.castShadow = true;
  head.add(headMesh);

  const leftArm = new THREE.Group();
  leftArm.position.set(isBrute ? -0.46 : -0.25, isBrute ? 0.8 : 0.56, 0);
  spine.add(leftArm);
  leftArm.add(new THREE.Mesh(geos.armL, mat));

  const leftForeArm = new THREE.Group();
  leftForeArm.position.y = isBrute ? -0.41 : -0.28;
  leftArm.add(leftForeArm);
  leftForeArm.add(new THREE.Mesh(geos.foreL, mat));

  const rightArm = new THREE.Group();
  rightArm.position.set(isBrute ? 0.46 : 0.25, isBrute ? 0.8 : 0.56, 0);
  spine.add(rightArm);
  rightArm.add(new THREE.Mesh(geos.armR, mat));

  const rightForeArm = new THREE.Group();
  rightForeArm.position.y = isBrute ? -0.41 : -0.28;
  rightArm.add(rightForeArm);
  rightForeArm.add(new THREE.Mesh(geos.foreR, mat));

  const leftLeg = new THREE.Group();
  leftLeg.position.set(isBrute ? -0.2 : -0.12, 0.02, 0);
  hips.add(leftLeg);
  leftLeg.add(new THREE.Mesh(geos.thighL, mat));

  const leftShin = new THREE.Group();
  leftShin.position.y = isBrute ? -0.54 : -0.42;
  leftLeg.add(leftShin);
  leftShin.add(new THREE.Mesh(geos.shinL, mat));

  const rightLeg = new THREE.Group();
  rightLeg.position.set(isBrute ? 0.2 : 0.12, 0.02, 0);
  hips.add(rightLeg);
  rightLeg.add(new THREE.Mesh(geos.thighR, mat));

  const rightShin = new THREE.Group();
  rightShin.position.y = isBrute ? -0.54 : -0.42;
  rightLeg.add(rightShin);
  rightShin.add(new THREE.Mesh(geos.shinR, mat));

  if (archetype === 'leaper') {
    root.scale.setScalar(1.06);
  }

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, isBrute ? 2.55 : 1.98, 0);
  root.add(hpBarGroup);
  hpBarGroup.add(new THREE.Mesh(hpBgGeo, hpBgMat));

  const hpBarFill = new THREE.Mesh(
    hpFillGeo,
    new THREE.MeshBasicMaterial({
      color: isBrute ? 0xff6600 : archetype === 'leaper' ? 0x00ffe1 : 0xff1a3c,
      side: THREE.DoubleSide,
    }),
  );
  hpBarFill.position.z = 0.006;
  hpBarGroup.add(hpBarFill);
  hpBarGroup.visible = false;

  return {
    root,
    hips,
    spine,
    head,
    leftArm,
    leftForeArm,
    rightArm,
    rightForeArm,
    leftLeg,
    leftShin,
    rightLeg,
    rightShin,
    hpBarGroup,
    hpBarFill,
  };
}

export function animateViciousZombieRig(
  rig: ViciousZombieExactRig,
  phase: number,
  airborne: boolean,
): void {
  if (airborne) {
    rig.spine.rotation.x = 0.65;
    rig.leftArm.rotation.x = -2.2;
    rig.rightArm.rotation.x = -2.2;
    rig.leftLeg.rotation.x = -0.6;
    rig.rightLeg.rotation.x = 0.5;
    return;
  }

  const stride = Math.sin(phase) * 0.92;
  const kneeL = Math.max(0, -Math.cos(phase)) * 0.85;
  const kneeR = Math.max(0, Math.cos(phase)) * 0.85;

  rig.spine.rotation.x = 0.34 + Math.sin(phase * 2) * 0.06;
  rig.spine.rotation.z = Math.cos(phase) * 0.08;
  rig.head.rotation.x = -0.22;
  rig.head.rotation.z = Math.sin(phase * 0.7) * 0.18;

  rig.leftArm.rotation.x = -1.25 + Math.cos(phase) * 0.52;
  rig.leftForeArm.rotation.x = -0.55;
  rig.rightArm.rotation.x = -1.25 - Math.cos(phase) * 0.52;
  rig.rightForeArm.rotation.x = -0.55;

  rig.leftLeg.rotation.x = stride;
  rig.leftShin.rotation.x = kneeL;
  rig.rightLeg.rotation.x = -stride;
  rig.rightShin.rotation.x = kneeR;
}

const beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
const beaconMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
const tintShifts = [0xffffff, 0xffd6e7, 0xd6f5ff, 0xfff3c4, 0xe2d6ff, 0xd9f99d];

// Cache retargeted ReadyPlayerMe clips stripped of `mixamorig:` prefix!
const rpmRetargetCache = new Map<string, THREE.AnimationClip>();
function getRPMClip(xbotClip: THREE.AnimationClip): THREE.AnimationClip {
  const existing = rpmRetargetCache.get(xbotClip.name);
  if (existing) return existing;
  const tracks = xbotClip.tracks.map((t) => {
    const cloned = t.clone();
    cloned.name = cloned.name.replace(/^mixamorig:/, '');
    return cloned;
  });
  const retargeted = new THREE.AnimationClip(xbotClip.name, xbotClip.duration, tracks);
  rpmRetargetCache.set(xbotClip.name, retargeted);
  return retargeted;
}

/**
 * Builds ultra-detailed realistic human Vice City civilians alternating between
 * `readyplayer.me.glb` and `Michelle.glb` with retargeted Mixamo walk/run animations!
 */
export function buildRealisticCivilian(
  michelleGltf: GLTF,
  readyPlayerGltf: GLTF,
  xbotGltf: GLTF,
  seed: number,
  isRunning = true,
): CivilianExactRig {
  const root = new THREE.Group();

  const ao = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  ao.position.y = 0.03;
  ao.scale.setScalar(0.85);
  root.add(ao);

  const useRPM = seed % 2 === 0;
  const srcGltf = useRPM ? readyPlayerGltf : michelleGltf;
  const cloned = SkeletonUtils.clone(srcGltf.scene);

  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const rawH = Math.max(0.1, box.max.y - box.min.y);
  cloned.scale.multiplyScalar(1.74 / rawH);
  cloned.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(cloned);
  cloned.position.y -= postBox.min.y;
  root.add(cloned);

  const tint = tintShifts[seed % tintShifts.length];
  cloned.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      if (tint !== 0xffffff && obj.material instanceof THREE.MeshStandardMaterial) {
        const m = obj.material.clone();
        m.color.setHex(tint);
        obj.material = m;
      }
    }
  });

  const mixer = new THREE.AnimationMixer(cloned);
  const targetClipName = isRunning ? 'run' : 'walk';
  const rawClip =
    xbotGltf.animations.find((c) => c.name.toLowerCase() === targetClipName) ||
    xbotGltf.animations[0];
  if (rawClip) {
    const clip = useRPM ? getRPMClip(rawClip) : rawClip;
    const act = mixer.clipAction(clip);
    act.timeScale = isRunning ? 1.15 : 0.95;
    act.play();
  }

  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.position.set(0, 2.15, 0);
  beaconMesh.visible = false;
  root.add(beaconMesh);

  return { root, mixer, beaconMesh };
}

/**
 * Builds a high-definition 3D Civilian Driver (`readyplayer.me.glb` or `Michelle.glb`)
 * seated behind the Ferrari steering wheel!
 */
export function buildSeatedCarDriver(
  michelleGltf: GLTF,
  readyPlayerGltf: GLTF,
  seed: number,
): THREE.Group {
  const driverGroup = new THREE.Group();
  const useRPM = seed % 2 === 0;
  const cloned = SkeletonUtils.clone((useRPM ? readyPlayerGltf : michelleGltf).scene);

  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const rawH = Math.max(0.1, box.max.y - box.min.y);
  cloned.scale.multiplyScalar(1.52 / rawH);

  cloned.traverse((obj) => {
    const n = obj.name.replace(/^mixamorig:/, '');
    if (n === 'LeftUpLeg' || n === 'RightUpLeg') obj.rotation.x = -1.42;
    if (n === 'LeftLeg' || n === 'RightLeg') obj.rotation.x = 1.25;
    if (n === 'LeftArm' || n === 'RightArm') obj.rotation.x = -0.95;
  });

  driverGroup.add(cloned);
  return driverGroup;
}
