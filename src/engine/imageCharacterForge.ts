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
  auraLight: THREE.PointLight;
  fistArcs: THREE.Line[];
  suitMaterial: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.Mesh;
}

export interface RealZombieRig {
  root: THREE.Group;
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
    return {
      bone,
      restQuat: bone.quaternion.clone(),
      pitchAxis,
      adductAxis,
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
 * Rotates a calibrated bone cleanly in character-space pitch (negative = swing forward +Z,
 * positive = swing backward -Z) and optional side adduction without any gimbal/axis mismatch.
 */
export function poseCalibratedBone(
  cb: CalibratedBone | undefined,
  pitchRad: number,
  adductRad = 0,
): void {
  if (!cb) return;
  cb.bone.quaternion.copy(cb.restQuat);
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
 * Animates a realistic upright human walk or sprint cycle on any calibrated ReadyPlayerMe skeleton!
 */
export function animateHumanLocomotion(
  bones: CalibratedHumanSkeleton,
  phase: number,
  intensity: number, // 0 = idle, 0.5 = walk, 1.0 = full sprint
  feralZombie = false,
): void {
  if (intensity < 0.02 && !feralZombie) {
    poseCalibratedBone(bones.spine, 0);
    poseCalibratedBone(bones.head, 0);
    poseCalibratedBone(bones.leftArm, 0, -0.25);
    poseCalibratedBone(bones.rightArm, 0, 0.25);
    poseCalibratedBone(bones.leftForeArm, -0.2);
    poseCalibratedBone(bones.rightForeArm, -0.2);
    poseCalibratedBone(bones.leftUpLeg, 0);
    poseCalibratedBone(bones.leftLeg, 0);
    poseCalibratedBone(bones.rightUpLeg, 0);
    poseCalibratedBone(bones.rightLeg, 0);
    return;
  }

  const s = Math.sin(phase);
  const c = Math.cos(phase);

  if (feralZombie) {
    // Hunched ravenous zombie sprint: spine pitched forward, reaching claws, aggressive leg drive!
    poseCalibratedBone(bones.spine, 0.36 + Math.sin(phase * 2) * 0.06);
    poseCalibratedBone(bones.head, -0.24, Math.sin(phase * 0.7) * 0.18);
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
    // Clean upright human walk / sprint
    poseCalibratedBone(bones.spine, 0.08 * intensity);
    poseCalibratedBone(bones.head, -0.04 * intensity);

    const armSwing = s * 0.62 * intensity;
    poseCalibratedBone(bones.leftArm, armSwing, -0.32);
    poseCalibratedBone(bones.rightArm, -armSwing, 0.32);
    poseCalibratedBone(bones.leftForeArm, -0.35 - 0.35 * intensity);
    poseCalibratedBone(bones.rightForeArm, -0.35 - 0.35 * intensity);

    const legSwing = s * 0.68 * intensity;
    poseCalibratedBone(bones.leftUpLeg, -legSwing);
    poseCalibratedBone(bones.leftLeg, Math.max(0, c) * 0.85 * intensity);
    poseCalibratedBone(bones.rightUpLeg, legSwing);
    poseCalibratedBone(bones.rightLeg, Math.max(0, -c) * 0.85 * intensity);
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
export function buildApexHero(readyPlayerGltf: GLTF): ApexHeroRig {
  const root = new THREE.Group();

  const contactShadow = new THREE.Mesh(contactDiscGeo, getContactShadowMaterial());
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const modelPivot = new THREE.Group();
  root.add(modelPivot);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  cloned.scale.set(1.16, 1.09, 1.14);
  modelPivot.add(cloned);

  const bones = calibrateHumanSkeleton(cloned);

  const texLoader = new THREE.TextureLoader();
  const carbonDiff = texLoader.load('/assets/textures/Carbon.png');
  carbonDiff.wrapS = THREE.RepeatWrapping;
  carbonDiff.wrapT = THREE.RepeatWrapping;
  carbonDiff.repeat.set(14, 14);
  carbonDiff.colorSpace = THREE.SRGBColorSpace;
  carbonDiff.anisotropy = 16;

  const carbonNorm = texLoader.load('/assets/textures/Carbon_Normal.png');
  carbonNorm.wrapS = THREE.RepeatWrapping;
  carbonNorm.wrapT = THREE.RepeatWrapping;
  carbonNorm.repeat.set(14, 14);
  carbonNorm.anisotropy = 16;

  // Clean emblem-free obsidian tactical battlesuit matching `apex_hero.jpg`
  const suitMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1a1d28,
    map: carbonDiff,
    normalMap: carbonNorm,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 0.34,
    metalness: 0.52,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });

  const darkTitaniumMat = new THREE.MeshPhysicalMaterial({
    color: 0x2d3548,
    roughness: 0.22,
    metalness: 0.92,
    clearcoat: 0.85,
  });

  const bootArmorMat = new THREE.MeshPhysicalMaterial({
    color: 0x141720,
    normalMap: carbonNorm,
    roughness: 0.28,
    metalness: 0.72,
    clearcoat: 0.65,
  });

  const neonBlueGlowMat = new THREE.MeshStandardMaterial({
    color: 0xbff8ff,
    emissive: new THREE.Color(0x00e5ff),
    emissiveIntensity: 4.5,
    roughness: 0.08,
  });

  const darkBeardMat = new THREE.MeshStandardMaterial({
    color: 0x11131a,
    normalMap: carbonNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.86,
    metalness: 0.04,
  });

  let hipsBone: THREE.Object3D | undefined;
  let spine2Bone: THREE.Object3D | undefined;
  let headBoneObj: THREE.Object3D | undefined;
  let leftForeArm: THREE.Object3D | undefined;
  let rightForeArm: THREE.Object3D | undefined;

  cloned.traverse((obj) => {
    if (obj.name === 'Hips') hipsBone = obj;
    if (obj.name === 'Spine2') spine2Bone = obj;
    if (obj.name === 'Head') headBoneObj = obj;
    if (obj.name === 'LeftForeArm') leftForeArm = obj;
    if (obj.name === 'RightForeArm') rightForeArm = obj;

    // Clench APEX's fingers into tight heroic combat/flight fists!
    if (/^(Left|Right)Hand(Index|Middle|Ring|Pinky)[123]$/.test(obj.name)) {
      obj.rotateX(1.28);
    } else if (/^(Left|Right)HandThumb[23]$/.test(obj.name)) {
      obj.rotateX(0.55);
    }

    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;

      if (obj.name === 'Wolf3D_Headwear') {
        obj.visible = false;
      } else if (obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
        // Blazing Electric Neon-Blue Eyes!
        obj.material = neonBlueGlowMat;
      } else if (obj.name === 'Wolf3D_Beard') {
        obj.material = darkBeardMat;
      } else if (obj.name === 'Wolf3D_Outfit_Top' || obj.name === 'Wolf3D_Outfit_Bottom') {
        // Clean obsidian armor — NO chest lightning bolt!
        obj.material = suitMaterial;
      } else if (obj.name === 'Wolf3D_Outfit_Footwear') {
        obj.material = bootArmorMat;
      } else if (obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') {
        if (obj.material instanceof THREE.MeshStandardMaterial) {
          const skinClone = obj.material.clone();
          skinClone.roughness = 0.5;
          obj.material = skinClone;
        }
      }
    }
  });

  // Sculpted Short Textured Dark Haircut + Full Jawline Beard attached to Head Bone!
  if (headBoneObj) {
    cloned.updateMatrixWorld(true);

    // Wolf3D_Head unscaled bounds: x[-0.096..0.096], y[1.521..1.833], z[-0.087..0.147], eyes at y=1.726, z=0.098
    // Convert unscaled cranial center (0, 1.735, 0.008) * cloned.scale into Head local bone coordinates!
    const skullWorldCenter = new THREE.Vector3(
      0,
      1.735 * cloned.scale.y,
      0.008 * cloned.scale.z,
    );
    headBoneObj.parent?.updateMatrixWorld(true);
    headBoneObj.updateMatrixWorld(true);
    const localCenter = headBoneObj.worldToLocal(skullWorldCenter.clone());

    // 1. Short Textured Fade Hair Cap (covers crown, back of head, and temples; open over face/eyes!)
    const hairGeo = new THREE.SphereGeometry(1, 32, 24);
    const hPos = hairGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const nx = hPos.getX(i);
      const ny = hPos.getY(i);
      const nz = hPos.getZ(i);

      // Trim away front facial opening (forehead below hairline y < 0.35 & z > 0.32) and neck bottom (ny < -0.68)
      let rx = 0.099;
      let ry = 0.114;
      let rz = 0.112;

      // Textured spiky short-crop crown volume on top
      const strandTex =
        1.0 +
        0.035 * Math.sin(nx * 26.0 + nz * 22.0) * Math.max(0, ny) +
        0.02 * Math.cos(ny * 30.0);

      let px = nx * rx * strandTex;
      let py = ny * ry * strandTex;
      let pz = nz * rz * strandTex;

      // Recess front face zone cleanly inside skull so face, brow, and neon-blue eyes are 100% clear!
      if (nz > 0.28 && ny < 0.42) {
        pz = Math.min(pz, 0.025);
        px *= 0.82;
      }
      if (ny < -0.65) {
        py = -0.074;
        px *= 0.72;
        pz *= 0.72;
      }

      hPos.setXYZ(i, px, py, pz);
    }
    hairGeo.computeVertexNormals();

    const hairMesh = new THREE.Mesh(hairGeo, darkBeardMat);
    hairMesh.position.copy(localCenter);
    hairMesh.castShadow = true;
    headBoneObj.add(hairMesh);

    // 2. Full Masculine Jawline Beard & Sideburns connecting temples down into Wolf3D_Beard!
    const jawWorldCenter = new THREE.Vector3(
      0,
      1.635 * cloned.scale.y,
      0.068 * cloned.scale.z,
    );
    const localJaw = headBoneObj.worldToLocal(jawWorldCenter);
    const beardGeo = new THREE.SphereGeometry(1, 24, 18);
    const bPos = beardGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      const nx = bPos.getX(i);
      const ny = bPos.getY(i);
      const nz = bPos.getZ(i);

      let px = nx * 0.084;
      let py = ny * 0.064;
      let pz = nz * 0.072;

      // Taper chin slightly forward & keep upper cheeks/mouth neat
      if (ny < -0.15) {
        px *= 0.85;
        pz += 0.012;
      }
      if (ny > 0.35 && Math.abs(nx) < 0.55) {
        // Keep nose & upper cheeks clear while sideburns reach up at |nx| >= 0.55
        py = 0.018;
        pz *= 0.65;
      }
      bPos.setXYZ(i, px, py, pz);
    }
    beardGeo.computeVertexNormals();

    const fullBeardMesh = new THREE.Mesh(beardGeo, darkBeardMat);
    fullBeardMesh.position.copy(localJaw);
    fullBeardMesh.castShadow = true;
    headBoneObj.add(fullBeardMesh);
  }

  // Subtle Dark Titanium Cape Shoulder Clasps (NO chest emblem!)
  if (spine2Bone) {
    for (const side of [-1, 1]) {
      const clasp = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.025, 0.04),
        darkTitaniumMat,
      );
      clasp.position.set(side * 0.145, 0.175, 0.09);
      spine2Bone.add(clasp);
    }
  }

  // Sleek Titanium-Trimmed Tactical Belt
  if (hipsBone) {
    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.18, 0.06, 24),
      darkTitaniumMat,
    );
    belt.scale.set(1.08, 1, 0.8);
    belt.position.set(0, 0.04, 0.01);
    hipsBone.add(belt);
  }

  // Gunmetal-and-Cobalt Bracers + Crackling Electric NEON-BLUE Plasma Arcs!
  const fistArcs: THREE.Line[] = [];
  for (const fa of [leftForeArm, rightForeArm]) {
    if (!fa) continue;
    const bracer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.053, 0.044, 0.185, 18),
      darkTitaniumMat,
    );
    bracer.position.set(0, 0.14, 0);
    bracer.castShadow = true;
    fa.add(bracer);

    // Glowing neon-blue conduit strip on gauntlet
    const conduit = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.16, 0.095),
      neonBlueGlowMat,
    );
    conduit.position.set(0, 0.14, 0);
    fa.add(conduit);

    const pts = Array.from({ length: 9 }, () => new THREE.Vector3(0, 0.24, 0));
    const arc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x00e5ff }),
    );
    fa.add(arc);
    fistArcs.push(arc);
  }

  // Flowing Matte-Obsidian Cape
  const capeGeo = new THREE.PlaneGeometry(0.96, 1.66, 16, 22);
  const posAttr = capeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const x = posAttr.getX(i);
    const t = (0.83 - y) / 1.66;
    posAttr.setX(i, x * (0.56 + t * 0.64));
    if (t > 0.88) {
      posAttr.setY(i, y + Math.sin(x * 22) * 0.08 + Math.cos(x * 37) * 0.05);
    }
  }
  capeGeo.computeVertexNormals();
  const capeBasePositions = new Float32Array(posAttr.array as Float32Array);

  const capeMesh = new THREE.Mesh(
    capeGeo,
    new THREE.MeshStandardMaterial({
      color: 0x0d0f18,
      normalMap: carbonNorm,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.68,
      metalness: 0.22,
      side: THREE.DoubleSide,
    }),
  );
  capeMesh.position.set(0, 1.48, -0.17);
  capeMesh.castShadow = true;
  modelPivot.add(capeMesh);

  // Electric Neon-Blue PointLight Aura
  const auraLight = new THREE.PointLight(0x00d8ff, 2.8, 18, 1.5);
  auraLight.position.set(0, 1.35, 0.38);
  root.add(auraLight);

  return {
    root,
    modelPivot,
    bones,
    capeMesh,
    capeBasePositions,
    auraLight,
    fistArcs,
    suitMaterial,
    contactShadow,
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

const feralOrangeEyeMat = new THREE.MeshBasicMaterial({ color: 0xff3b00 });
const feralCyanEyeMat = new THREE.MeshBasicMaterial({ color: 0x00ffe1 });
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
  if (isBrute) ao.scale.setScalar(1.45);
  root.add(ao);

  const cloned = SkeletonUtils.clone(readyPlayerGltf.scene);
  if (isBrute) {
    cloned.scale.set(1.46, 1.4, 1.44);
  } else if (archetype === 'leaper') {
    cloned.scale.set(1.06, 1.04, 1.06);
  }
  root.add(cloned);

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
    if (obj instanceof THREE.Mesh) {
      obj.receiveShadow = true;

      if (obj.name === 'Wolf3D_Headwear' || obj.name === 'Wolf3D_Beard') {
        toRemove.push(obj);
      } else if (obj.name === 'EyeLeft' || obj.name === 'EyeRight') {
        obj.material = eyeMat;
      } else if (obj.name === 'Wolf3D_Teeth') {
        obj.material = bloodiedTeethMat;
      } else if (obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') {
        obj.material = skinMat;
      } else if (obj.name === 'Wolf3D_Outfit_Top') {
        obj.material = topMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Bottom') {
        obj.material = cargoPantsMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Footwear') {
        obj.material = combatBootMat;
      }
    }
  });
  for (const rem of toRemove) rem.parent?.remove(rem);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, isBrute ? 2.68 : 2.0, 0);
  root.add(hpBarGroup);
  hpBarGroup.add(new THREE.Mesh(hpBgGeo, hpBgMat));

  const hpBarFill = new THREE.Mesh(hpFillGeo, hpFillMats[archetype]);
  hpBarFill.position.z = 0.006;
  hpBarGroup.add(hpBarFill);
  hpBarGroup.visible = false;

  return {
    root,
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
const civShirtColors = [0xff4d94, 0x0ea5e9, 0xfbbf24, 0xa855f7, 0x10b981, 0xf97316, 0xf8fafc];
const civPantColors = [0x1e293b, 0x334155, 0x1e3a8a, 0x27272a, 0x3f3f46];
const civTopMats = civShirtColors.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.65 }),
);
const civBotMats = civPantColors.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 }),
);
const driverHeadGeo = new THREE.SphereGeometry(0.115, 12, 10);
const driverTorsoGeo = new THREE.CapsuleGeometry(0.155, 0.34, 6, 10);
const driverSkinMat = new THREE.MeshStandardMaterial({ color: 0xc99679, roughness: 0.55 });
const driverHairMat = new THREE.MeshStandardMaterial({ color: 0x181920, roughness: 0.85 });

/**
 * Builds a 100% UPRIGHT, lifelike 35,000-triangle Vice City Civilian (`readyplayer.me.glb`)
 * using calibrated bone locomotion — ZERO horizontal "swimming" ever!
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
  const heightScale = 0.94 + (seed % 4) * 0.03;
  cloned.scale.setScalar(heightScale);
  root.add(cloned);

  const bones = calibrateHumanSkeleton(cloned);
  const topMat = civTopMats[seed % civTopMats.length];
  const botMat = civBotMats[seed % civBotMats.length];
  const shadowMeshes: THREE.Mesh[] = [];

  cloned.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.name === 'Wolf3D_Headwear') {
        obj.visible = seed % 3 === 0;
      } else if (obj.name === 'Wolf3D_Beard') {
        obj.visible = seed % 2 === 1;
      } else if (obj.name === 'Wolf3D_Outfit_Top') {
        obj.material = topMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
      } else if (obj.name === 'Wolf3D_Outfit_Bottom') {
        obj.material = botMat;
        obj.castShadow = true;
        shadowMeshes.push(obj);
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
