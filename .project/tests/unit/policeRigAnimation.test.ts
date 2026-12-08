import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  animateHumanLocomotion,
  buildRealisticCivilian,
  poseDeadHumanRagdoll,
  poseHeroStraightPunch,
} from '../../../src/engine/imageCharacterForge';
import {
  humanCadenceStep,
  stepPoliceTacticalState,
} from '../../../src/engine/locomotionMath';

/**
 * Builds an exact ReadyPlayerMe A-pose SkinnedMesh + 20-bone hierarchy matching
 * `readyplayer.me.glb` arm splay and bone naming so we verify Tripo police remapping cleanly.
 */
function makeReadyPlayerAPoseGLTF(): GLTF {
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  const makeBone = (
    name: string,
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rotZ = 0,
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (rotZ !== 0) b.rotation.z = rotZ;
    parent.add(b);
    bones.push(b);
    return b;
  };

  const hips = makeBone('Hips', root, 0, 1.019, 0.01);
  const spine = makeBone('Spine', hips, 0, 0.099, 0.003);
  const spine1 = makeBone('Spine1', spine, 0, 0.129, -0.013);
  const spine2 = makeBone('Spine2', spine1, 0, 0.12, -0.021);
  const neck = makeBone('Neck', spine2, 0, 0.156, -0.012);
  makeBone('Head', neck, 0, 0.115, 0.041);

  // ReadyPlayerMe A-pose shoulders & splayed arms (`LeftHand` at x ≈ +0.45, y ≈ 1.07)
  const lSh = makeBone('LeftShoulder', spine2, 0.047, 0.141, -0.017, -1.42);
  const lArm = makeBone('LeftArm', lSh, 0, 0.119, 0, -0.58);
  const lFore = makeBone('LeftForeArm', lArm, 0, 0.285, 0, -0.06);
  makeBone('LeftHand', lFore, 0, 0.252, 0.03);

  const rSh = makeBone('RightShoulder', spine2, -0.047, 0.141, -0.017, 1.42);
  const rArm = makeBone('RightArm', rSh, 0, 0.119, 0, 0.58);
  const rFore = makeBone('RightForeArm', rArm, 0, 0.285, 0, 0.06);
  makeBone('RightHand', rFore, 0, 0.252, 0.03);

  const lUp = makeBone('LeftUpLeg', hips, 0.095, 0.005, -0.003, Math.PI + 0.06);
  const lLeg = makeBone('LeftLeg', lUp, 0, 0.458, 0);
  makeBone('LeftFoot', lLeg, 0, 0.442, 0);

  const rUp = makeBone('RightUpLeg', hips, -0.095, 0.005, -0.003, Math.PI - 0.06);
  const rLeg = makeBone('RightLeg', rUp, 0, 0.458, 0);
  makeBone('RightFoot', rLeg, 0, 0.442, 0);

  const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const skinIdx = new Uint16Array(geo.attributes.position.count * 4);
  const skinWt = new Float32Array(geo.attributes.position.count * 4);
  for (let i = 0; i < geo.attributes.position.count; i++) {
    skinWt[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWt, 4));

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  for (const name of ['Wolf3D_Head', 'Wolf3D_Body', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom']) {
    const mesh = new THREE.SkinnedMesh(geo.clone(), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    mesh.name = name;
    mesh.bind(skeleton, root.matrixWorld);
    root.add(mesh);
  }

  return { scene: root } as unknown as GLTF;
}

/**
 * Builds a Tripo-like arms-down police officer mesh (normalized later in mountTripoGlbOnApexSkeleton)
 * containing tagged vertices for left-hand gun barrel, right arm, left/right legs, and torso.
 */
function makeTripoPoliceOfficerMockGLTF(): GLTF {
  const positions: number[] = [];
  const pushBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    const bx = new THREE.BoxGeometry(sx, sy, sz);
    bx.translate(cx, cy, cz);
    const p = bx.attributes.position;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    bx.dispose();
  };

  // Scale in 0..1m authoring space (will be normalized to ~1.849m)
  const H = 1.849;
  const pt = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    pushBox(x / H, y / H, z / H, sx / H, sy / H, sz / H);

  pt(0, 1.32, 0, 0.28, 0.56, 0.18); // torso/chest/pelvis
  pt(0, 1.72, 0, 0.18, 0.25, 0.20); // head
  pt(0.22, 1.25, -0.04, 0.08, 0.36, 0.08); // left upper arm/forearm hanging down
  pt(0.245, 0.65, 0.03, 0.07, 0.19, 0.09); // LEFT HAND + SCULPTED PISTOL (y=0.555..0.745, x=+0.245)
  pt(-0.22, 1.25, -0.04, 0.08, 0.36, 0.08); // right upper arm/forearm
  pt(-0.235, 0.72, 0.02, 0.07, 0.11, 0.08); // right hand
  pt(0.11, 0.50, 0, 0.12, 0.96, 0.14); // left leg/boot
  pt(-0.18, 0.50, 0, 0.12, 0.96, 0.14); // right wide-stance contrapposto leg/boot

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x1e3a8a }));
  mesh.name = 'police_tripo';
  const scene = new THREE.Group();
  scene.add(mesh);
  return { scene } as unknown as GLTF;
}

describe('Police officer rigging, left-hand gun raise, and natural walk/run', () => {
  it('binds the officer left hand & pistol cleanly to LeftHand/LeftForeArm (zero thigh bleed) and straightens right stance leg', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const tripo = makeTripoPoliceOfficerMockGLTF();
    const officer = buildRealisticCivilian(rpm, 7, tripo, undefined, true);

    let tripoSkinned: THREE.SkinnedMesh | undefined;
    officer.root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh && obj.userData.tripoHuman) {
        tripoSkinned = obj;
      }
    });
    expect(tripoSkinned).toBeDefined();

    const pos = tripoSkinned!.geometry.attributes.position;
    const idx = tripoSkinned!.geometry.attributes.skinIndex;
    const boneNames = tripoSkinned!.skeleton.bones.map((b) => b.name);

    // Every vertex inside the sculpted left hand + gun region (`x > 0.20, y in [0.56, 0.74]`)
    // must belong to `LeftHand` or `LeftForeArm`, NEVER `LeftUpLeg` or `LeftLeg`
    let gunVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      if (vx > 0.20 && vy >= 0.56 && vy <= 0.74) {
        gunVerts++;
        const primaryBone = boneNames[idx.getX(i)];
        const secondaryBone = boneNames[idx.getY(i)];
        expect(['LeftHand', 'LeftForeArm']).toContain(primaryBone);
        expect(secondaryBone.includes('Leg')).toBe(false);
      }
    }
    expect(gunVerts).toBeGreaterThan(0);

    // At rest, straightened right foot aligns symmetrically with left foot (`~±0.12m`)
    officer.root.updateMatrixWorld(true);
    const lFoot = officer.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3());
    const rFoot = officer.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3());
    expect(Math.abs(lFoot.x + rFoot.x)).toBeLessThan(0.06);
  });

  it('smoothly raises the left hand and gun forward with recoil when shooting, and swings opposite limbs cleanly in walk & run', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const tripo = makeTripoPoliceOfficerMockGLTF();
    const officer = buildRealisticCivilian(rpm, 7, tripo, undefined, true);
    officer.root.updateMatrixWorld(true);

    // 1. Idle (gun lowered by left side)
    animateHumanLocomotion(officer.bones, 0, 0, false, 0, 0, 0, { leftArmAim: 0 });
    officer.root.updateMatrixWorld(true);
    const handIdle = officer.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(handIdle.y).toBeLessThan(0.95);

    // 2. Aiming/shooting (gun lifted up in left hand & extended forward)
    animateHumanLocomotion(officer.bones, 0, 0, false, 0, 0, 0, {
      leftArmAim: 1,
      leftArmPitch: 0,
      leftArmRecoil: 0,
    });
    officer.root.updateMatrixWorld(true);
    const handAim = officer.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    const muzzleAim = officer.bones.leftHand!.bone.localToWorld(new THREE.Vector3(0, 0.175, 0));
    expect(handAim.y).toBeGreaterThan(1.25);
    expect(muzzleAim.z).toBeGreaterThan(handAim.z + 0.1);
    expect(muzzleAim.z).toBeGreaterThan(0.5);

    // 3. Shot recoil kicks muzzle upward
    animateHumanLocomotion(officer.bones, 0, 0, false, 0, 0, 0, {
      leftArmAim: 1,
      leftArmPitch: 0,
      leftArmRecoil: 1,
    });
    officer.root.updateMatrixWorld(true);
    const muzzleRecoil = officer.bones.leftHand!.bone.localToWorld(new THREE.Vector3(0, 0.175, 0));
    expect(muzzleRecoil.y).toBeGreaterThan(muzzleAim.y + 0.03);

    // 4. Natural walk (intensity 0.35) & run (intensity 0.95): opposite feet stride front vs back cleanly
    animateHumanLocomotion(officer.bones, Math.PI / 2, 0.95, false, 1.0);
    officer.root.updateMatrixWorld(true);
    const leftFootRun = officer.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3());
    const rightFootRun = officer.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3());
    expect(leftFootRun.z - rightFootRun.z).toBeGreaterThan(0.45);
    expect(Number.isFinite(leftFootRun.y)).toBe(true);

    // 5. Vehicle impact slumped ragdoll settles cleanly with finite bone transforms
    poseDeadHumanRagdoll(officer.bones, 3);
    officer.root.updateMatrixWorld(true);
    const headRag = officer.bones.head!.bone.getWorldPosition(new THREE.Vector3());
    expect(Number.isFinite(headRag.y)).toBe(true);
  });

  it('transitions smoothly without joint snapping across low-speed stop/start and holds tactical hysteresis', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const tripo = makeTripoPoliceOfficerMockGLTF();
    const officer = buildRealisticCivilian(rpm, 9, tripo, undefined, true);

    const sampleFootAndForearm = (intensity: number) => {
      animateHumanLocomotion(officer.bones, 1.15, intensity, false, 0, 0, 0, { leftArmAim: 0 });
      officer.root.updateMatrixWorld(true);
      return {
        leftFoot: officer.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3()),
        rightFoot: officer.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3()),
        rightHand: officer.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3()),
      };
    };

    const atIdle = sampleFootAndForearm(0.014);
    const justOverThreshold = sampleFootAndForearm(0.016);
    const creep = sampleFootAndForearm(0.03);

    expect(atIdle.leftFoot.distanceTo(justOverThreshold.leftFoot)).toBeLessThan(0.01);
    expect(atIdle.rightFoot.distanceTo(justOverThreshold.rightFoot)).toBeLessThan(0.01);
    expect(atIdle.rightHand.distanceTo(justOverThreshold.rightHand)).toBeLessThan(0.01);
    expect(justOverThreshold.leftFoot.distanceTo(creep.leftFoot)).toBeLessThan(0.03);

    // Police combat hysteresis prevents rapid flipping across 5m and 18m boundaries
    expect(stepPoliceTacticalState('patrol', 25)).toBe('advance');
    expect(stepPoliceTacticalState('advance', 18.2)).toBe('advance');
    expect(stepPoliceTacticalState('advance', 17.2)).toBe('engage');
    expect(stepPoliceTacticalState('engage', 18.5)).toBe('engage');
    expect(stepPoliceTacticalState('engage', 22.0)).toBe('advance');
    expect(stepPoliceTacticalState('engage', 4.6)).toBe('reposition');
    expect(stepPoliceTacticalState('reposition', 6.5)).toBe('reposition');
    expect(stepPoliceTacticalState('reposition', 9.2)).toBe('engage');

    expect(humanCadenceStep(0.01, 0.016)).toBe(0);
    expect(humanCadenceStep(1.5, 0.016)).toBeGreaterThan(0);
  });

  it('drives a tall upright straight punch with chest-level fist extension and tucked chin guard', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const hero = buildRealisticCivilian(rpm, 1, null, undefined, false);

    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    hero.root.updateMatrixWorld(true);
    const idleHead = hero.bones.head!.bone.getWorldPosition(new THREE.Vector3());

    // Peak punch extension (phase = 0.24)
    poseHeroStraightPunch(hero.bones, {
      phase: 0.24,
      handSide: 1,
      aimPitch: 0,
      aimYaw: 0,
      isFlying: false,
      horizSpeed: 0,
    });
    hero.root.updateMatrixWorld(true);

    const punchHead = hero.bones.head!.bone.getWorldPosition(new THREE.Vector3());
    const punchShoulder = hero.bones.rightArm!.bone.getWorldPosition(new THREE.Vector3());
    const punchElbow = hero.bones.rightForeArm!.bone.getWorldPosition(new THREE.Vector3());
    const punchFist = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());
    const guardElbow = hero.bones.leftForeArm!.bone.getWorldPosition(new THREE.Vector3());
    const guardFist = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());

    // 1. Torso/head stand completely straight upright (zero hunching forward)
    expect(Math.abs(punchHead.z - idleHead.z)).toBeLessThan(0.06);
    expect(Math.abs(punchHead.y - idleHead.y)).toBeLessThan(0.04);

    // 2. Right fist shoots straight forward at chest/shoulder height without elbow flaring sideways
    expect(punchFist.z).toBeGreaterThan(punchShoulder.z + 0.45);
    expect(Math.abs(punchFist.y - punchShoulder.y)).toBeLessThan(0.14);
    expect(Math.abs(punchElbow.x)).toBeLessThan(0.32);

    // 3. Left guard fist sits tucked upright in front of left chest/chin with elbow below fist
    expect(guardFist.z).toBeGreaterThan(0.14);
    expect(guardFist.y).toBeGreaterThan(guardElbow.y + 0.12);
    expect(guardFist.y).toBeGreaterThan(1.2);

    // 4. Retraction at phase = 0.58 & 0.72 pulls smoothly via elbow (zero teleport snap back to idle!)
    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    poseHeroStraightPunch(hero.bones, {
      phase: 0.58,
      handSide: 1,
      aimPitch: 0,
      aimYaw: 0,
      isFlying: false,
      horizSpeed: 0,
    });
    hero.root.updateMatrixWorld(true);
    const retractMidFist = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(retractMidFist.z).toBeGreaterThan(0.32);
    expect(retractMidFist.z).toBeLessThan(punchFist.z);
    expect(retractMidFist.y).toBeGreaterThan(1.32);

    // 5. Left-hand punch mirrors right-hand geometry cleanly
    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    poseHeroStraightPunch(hero.bones, {
      phase: 0.25,
      handSide: -1,
      aimPitch: 0,
      aimYaw: 0,
      isFlying: false,
      horizSpeed: 0,
    });
    hero.root.updateMatrixWorld(true);
    const leftPunchFist = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    const rightGuardFist = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(leftPunchFist.z).toBeGreaterThan(0.45);
    expect(rightGuardFist.z).toBeGreaterThan(0.14);
    expect(Math.abs(leftPunchFist.x + punchFist.x)).toBeLessThan(0.03);
  });
});
