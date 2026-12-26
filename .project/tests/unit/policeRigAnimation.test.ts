import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  animateHumanLocomotion,
  buildRealisticCivilian,
  buildSeatedCarDriver,
  poseDeadHumanRagdoll,
  poseHeroStraightPunch,
} from '../../../src/engine/imageCharacterForge';
import {
  humanCadenceStep,
  stepPoliceTacticalState,
} from '../../../src/engine/locomotionMath';
import { spawnSwatBearcatVehicle } from '../../../src/engine/viceCityWorld';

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

  it('executes upright rear-cross kinetic chain, pronation, piston retraction, and clean reset', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const hero = buildRealisticCivilian(rpm, 1, null, undefined, false);

    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    hero.root.updateMatrixWorld(true);
    const idleHead = hero.bones.head!.bone.getWorldPosition(new THREE.Vector3());
    const idleRightHandPos = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());

    // Early chamber (phase = 0.08): vertical guard fist (thumb UP) as hips initiate rotation
    poseHeroStraightPunch(hero.bones, {
      phase: 0.08,
      handSide: 1,
      aimPitch: 0,
      aimYaw: 0,
      isFlying: false,
      horizSpeed: 0,
    });
    hero.root.updateMatrixWorld(true);
    const earlyThumbWorld = hero.bones.rightHand!.adductAxis
      .clone()
      .applyQuaternion(hero.bones.rightHand!.bone.getWorldQuaternion(new THREE.Quaternion()));
    expect(earlyThumbWorld.y).toBeGreaterThan(0.8);

    // Peak impact (phase = 0.25): forward hip drive + X-factor shoulder whip + terminal fist pronation
    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    poseHeroStraightPunch(hero.bones, {
      phase: 0.25,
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
    const guardFist = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    const hipFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
      hero.bones.hips!.bone.getWorldQuaternion(new THREE.Quaternion()),
    );
    const chestFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
      hero.bones.chest!.bone.getWorldQuaternion(new THREE.Quaternion()),
    );
    const headFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
      hero.bones.head!.bone.getWorldQuaternion(new THREE.Quaternion()),
    );
    const peakThumbWorld = hero.bones.rightHand!.adductAxis
      .clone()
      .applyQuaternion(hero.bones.rightHand!.bone.getWorldQuaternion(new THREE.Quaternion()));

    // 1. Torso/head stand completely straight upright & head stays eyes-forward on target
    expect(Math.abs(punchHead.z - idleHead.z)).toBeLessThan(0.06);
    expect(Math.abs(punchHead.y - idleHead.y)).toBeLessThan(0.04);
    expect(headFwd.z).toBeGreaterThan(0.95);

    // 2. Proximal-to-distal X-factor drive: rear hip rotates forward & shoulders overtake past hip
    expect(hipFwd.x).toBeGreaterThan(0.15);
    expect(chestFwd.x).toBeGreaterThan(hipFwd.x + 0.15);

    // 3. Straight shoulder-height centerline punch & terminal inward pronation (thumb rotated to midline +X)
    expect(punchFist.z).toBeGreaterThan(punchShoulder.z + 0.45);
    expect(Math.abs(punchFist.y - punchShoulder.y)).toBeLessThan(0.14);
    expect(Math.abs(punchElbow.x)).toBeLessThan(0.32);
    expect(peakThumbWorld.x).toBeGreaterThan(0.8);

    // 4. Compact lead guard tucked inside close to cheek/collarbone behind extended punch
    expect(Math.abs(guardFist.x)).toBeLessThan(0.18);
    expect(guardFist.z).toBeLessThan(punchFist.z - 0.35);

    // 5. Straight linear piston retraction at phase = 0.62 before lowering arm to side
    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    poseHeroStraightPunch(hero.bones, {
      phase: 0.62,
      handSide: 1,
      aimPitch: 0,
      aimYaw: 0,
      isFlying: false,
      horizSpeed: 0,
    });
    hero.root.updateMatrixWorld(true);
    const retractMidFist = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(retractMidFist.z).toBeGreaterThan(0.18);
    expect(retractMidFist.z).toBeLessThan(punchFist.z);
    expect(retractMidFist.y).toBeGreaterThan(1.25);

    // 6. Clean return to rest when overlay ends (zero persistent twist on chest/hand)
    animateHumanLocomotion(hero.bones, 0, 0, false, 0, 0, 0);
    hero.root.updateMatrixWorld(true);
    const postFist = hero.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(postFist.distanceTo(idleRightHandPos)).toBeLessThan(0.01);

    // 7. Southpaw left cross mirrors orthodox right cross cleanly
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
    expect(rightGuardFist.z).toBeLessThan(leftPunchFist.z - 0.35);
    expect(Math.abs(leftPunchFist.x + punchFist.x)).toBeLessThan(0.03);
  });

  it('articulates full 20-bone spine/clavicles in sprint, jump suspension, and civilian panic/distress', () => {
    const rpm = makeReadyPlayerAPoseGLTF();
    const hero = buildRealisticCivilian(rpm, 3, null, undefined, false);

    // 1. Full sprint drives clavicles & ribcage counter-rotation (not frozen at restQuat)
    animateHumanLocomotion(hero.bones, Math.PI / 2, 1.0, false, 1.2, 0, 0, {
      turnBank: 0.5,
      accelPitch: 0.6,
    });
    expect(hero.bones.chest!.bone.quaternion.angleTo(hero.bones.chest!.restQuat)).toBeGreaterThan(0.08);
    expect(
      hero.bones.leftShoulder!.bone.quaternion.angleTo(hero.bones.leftShoulder!.restQuat),
    ).toBeGreaterThan(0.04);

    // 2. Airborne jump ascent drives lead knee higher than descent landing prep
    animateHumanLocomotion(hero.bones, 0, 0.7, false, 1.0, 0, 0, {
      airborne: 1,
      verticalVel: 10,
    });
    hero.root.updateMatrixWorld(true);
    const ascentFootY = hero.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3()).y;

    animateHumanLocomotion(hero.bones, 0, 0.7, false, 1.0, 0, 0, {
      airborne: 1,
      verticalVel: -10,
    });
    hero.root.updateMatrixWorld(true);
    const descentFootY = hero.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3()).y;
    expect(ascentFootY).toBeGreaterThan(descentFootY + 0.12);

    // 3. Civilian panic raises protective hands higher than calm sprint, and distress wave raises hands above shoulders
    animateHumanLocomotion(hero.bones, 0.4, 0.85, false, 2.0, 0, 0, { panicLevel: 0 });
    hero.root.updateMatrixWorld(true);
    const calmRunHandY = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3()).y;

    animateHumanLocomotion(hero.bones, 0.4, 0.85, false, 2.0, 0, 0, { panicLevel: 1 });
    hero.root.updateMatrixWorld(true);
    const panicRunHandY = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3()).y;
    expect(panicRunHandY).toBeGreaterThan(calmRunHandY + 0.1);

    animateHumanLocomotion(hero.bones, 0, 0, false, 0.2, 0, 0, { distressWave: 1 });
    hero.root.updateMatrixWorld(true);
    const distressHandY = hero.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3()).y;
    expect(distressHandY).toBeGreaterThan(1.45);
  });

  it('calibrates real Michelle.glb female civilians/zombies and rotates Soldier.glb SWAT rigs to +Z with meter-scaled props', () => {
    const loadRealHierarchy = (relFile: string): GLTF => {
      const buf = fs.readFileSync(path.resolve(process.cwd(), relFile));
      const jl = buf.readUInt32LE(12);
      const parsed = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
      const objs = parsed.nodes.map((n: Record<string, unknown>) => {
        const o =
          n.mesh !== undefined
            ? new THREE.Mesh(
                new THREE.BoxGeometry(0.1, 0.1, 0.1),
                new THREE.MeshStandardMaterial(),
              )
            : new THREE.Object3D();
        o.name = (n.name as string) || '';
        if (Array.isArray(n.translation)) o.position.fromArray(n.translation as number[]);
        if (Array.isArray(n.rotation)) o.quaternion.fromArray(n.rotation as number[]);
        if (Array.isArray(n.scale)) o.scale.fromArray(n.scale as number[]);
        return o;
      });
      parsed.nodes.forEach((n: { children?: number[] }, i: number) =>
        (n.children || []).forEach((c: number) => objs[i].add(objs[c])),
      );
      const scene = new THREE.Group();
      (parsed.scenes?.[parsed.scene ?? 0]?.nodes ?? [0]).forEach((r: number) =>
        scene.add(objs[r]),
      );
      scene.updateWorldMatrix(true, true);
      return { scene } as unknown as GLTF;
    };

    const michelle = loadRealHierarchy('public/assets/models/Michelle.glb');
    const soldier = loadRealHierarchy('public/assets/models/Soldier.glb');

    // Female civilian (seed 0 attaches sunglasses, backpack, wristwatch, and smartphone at 1:1 meter scale)
    const femCiv = buildRealisticCivilian(michelle, 0, null, undefined, false);
    animateHumanLocomotion(femCiv.bones, Math.PI / 2, 0.85, false, 1.0);
    femCiv.root.updateMatrixWorld(true);
    const femLeftArm = femCiv.bones.leftArm!.bone.getWorldPosition(new THREE.Vector3());
    const femLeftFoot = femCiv.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3());
    const femRightFoot = femCiv.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3());
    expect(femLeftArm.x).toBeGreaterThan(0.05);
    expect(femLeftFoot.z - femRightFoot.z).toBeGreaterThan(0.4);

    // SWAT Soldier officer pre-rotates from -Z to +Z so leftArm is +X and pistol aims forward along +Z
    const swat = buildRealisticCivilian(soldier, 2, null, undefined, true);
    animateHumanLocomotion(swat.bones, 0, 0, false, 0, 0, 0, {
      leftArmAim: 1,
      leftArmPitch: 0,
      leftArmRecoil: 0,
    });
    swat.root.updateMatrixWorld(true);
    const swatLeftArm = swat.bones.leftArm!.bone.getWorldPosition(new THREE.Vector3());
    const swatLeftHand = swat.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(swatLeftArm.x).toBeGreaterThan(0.15);
    expect(swatLeftHand.z).toBeGreaterThan(0.4);
    expect(swatLeftHand.y).toBeGreaterThan(1.3);

    // Real ReadyPlayerMe hierarchy: eye gaze saccades, metatarsal toe push-off, facial morphs, phone habit & car driver
    const rpmReal = loadRealHierarchy('public/assets/models/readyplayer.me.glb');
    rpmReal.scene.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.name === 'Wolf3D_Head' || o.name === 'Wolf3D_Teeth')) {
        o.morphTargetInfluences = [0, 0];
      }
    });
    const civ = buildRealisticCivilian(rpmReal, 0, null, undefined, false);
    expect(civ.bones.leftEye).toBeDefined();
    expect(civ.bones.leftToe).toBeDefined();
    expect(civ.faceMeshes?.length).toBeGreaterThan(0);

    // Late-stance push-off (phase = -Math.PI * 0.62 -> ankle plantar-flexes, toe rolls dorsally)
    animateHumanLocomotion(civ.bones, -Math.PI * 0.62, 0.9, false, 1.5, 0.4, 0);
    expect(civ.bones.leftEye!.bone.quaternion.angleTo(civ.bones.leftEye!.restQuat)).toBeGreaterThan(0.05);
    expect(civ.bones.leftToe!.bone.quaternion.angleTo(civ.bones.leftToe!.restQuat)).toBeGreaterThan(0.05);

    // Phone reading activity raises right hand in front of chest & smiles/talks calmly
    animateHumanLocomotion(civ.bones, 0, 0, false, 0, 0, 0);
    civ.root.updateMatrixWorld(true);
    const baseRightHandY = civ.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3()).y;

    animateHumanLocomotion(civ.bones, 0, 0, false, 0.8, 0, 0, {
      faceMeshes: civ.faceMeshes,
      idleActivity: 'phone',
      activityBlend: 1,
      heroProximity: 0.7,
    });
    civ.root.updateMatrixWorld(true);
    const phoneRightHandY = civ.bones.rightHand!.bone.getWorldPosition(new THREE.Vector3()).y;
    expect(phoneRightHandY).toBeGreaterThan(baseRightHandY + 0.2);
    expect(civ.faceMeshes![0].morphTargetInfluences![1]).toBeGreaterThan(0.25);

    // Zombie grapple struggle triggers open-mouthed scream & raised defensive arms
    animateHumanLocomotion(civ.bones, 0, 0.2, false, 1.1, 0, 0, {
      faceMeshes: civ.faceMeshes,
      isGrappled: true,
    });
    expect(civ.faceMeshes![0].morphTargetInfluences![0]).toBeGreaterThan(0.45);
    expect(civ.faceMeshes![0].morphTargetInfluences![1]).toBe(0);

    // Seated car driver includes torso, neck, head, hair, eyewear, and 4 upper/forearm segments on steering wheel
    const driver = buildSeatedCarDriver(rpmReal, 2);
    expect(driver.children.length).toBeGreaterThanOrEqual(8);
  });

  it('auto-rigs real swat_agent_tripo.glb and scifi_soldier_tripo.glb and spawns oriented driveable/liftable SWAT BearCat APC', () => {
    const loadFloat32GlbMesh = (relFile: string): GLTF => {
      const buf = fs.readFileSync(path.resolve(process.cwd(), relFile));
      const jl = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
      const binOff = 20 + jl + 8;
      const prim = gltf.meshes[0].primitives[0];
      const posAcc = gltf.accessors[prim.attributes.POSITION];
      const posBv = gltf.bufferViews[posAcc.bufferView];
      const posBase = binOff + (posBv.byteOffset || 0) + (posAcc.byteOffset || 0);
      const posStride = posBv.byteStride || 12;
      const positions = new Float32Array(posAcc.count * 3);
      for (let i = 0; i < posAcc.count; i++) {
        const off = posBase + i * posStride;
        positions[i * 3] = buf.readFloatLE(off);
        positions[i * 3 + 1] = buf.readFloatLE(off + 4);
        positions[i * 3 + 2] = buf.readFloatLE(off + 8);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      const scene = new THREE.Group();
      scene.add(mesh);
      return { scene } as unknown as GLTF;
    };

    const rpm = makeReadyPlayerAPoseGLTF();
    const swatAgentGltf = loadFloat32GlbMesh('public/assets/models/swat_agent_tripo.glb');
    const scifiSoldierGltf = loadFloat32GlbMesh('public/assets/models/scifi_soldier_tripo.glb');
    const swatVehicleGltf = loadFloat32GlbMesh('public/assets/models/swat_vehicle_tripo.glb');

    // 1. Wide-stance SWAT Agent (`agente swat 3d modelo.glb`) skins cleanly & aims left hand forward (+Z)
    const swatAgent = buildRealisticCivilian(rpm, 3, swatAgentGltf, undefined, true);
    let swatSkinnedVerts = 0;
    swatAgent.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && o.userData.tripoHuman) {
        swatSkinnedVerts = o.geometry.attributes.position.count;
      }
    });
    expect(swatSkinnedVerts).toBeGreaterThan(15000);
    animateHumanLocomotion(swatAgent.bones, 0, 0, false, 0.5, 0, 0, { leftArmAim: 1 });
    swatAgent.root.updateMatrixWorld(true);
    const agentAimHand = swatAgent.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    const agentLFoot = swatAgent.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3());
    const agentRFoot = swatAgent.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3());
    expect(agentAimHand.z).toBeGreaterThan(0.32);
    expect(agentAimHand.y).toBeGreaterThan(1.25);
    expect(Math.abs(agentLFoot.x + agentRFoot.x)).toBeLessThan(0.06);

    // 2. 45-deg A-pose Sci-Fi Tactical Soldier (`sci-fi soldier 3d model.glb`) skins cleanly, mounts 3D pistol & aims forward
    const scifiSwat = buildRealisticCivilian(rpm, 4, scifiSoldierGltf, undefined, true);
    expect(scifiSwat.bones.leftHand!.bone.children.length).toBeGreaterThan(0);
    animateHumanLocomotion(scifiSwat.bones, 0, 0, false, 0.5, 0, 0, { leftArmAim: 1 });
    scifiSwat.root.updateMatrixWorld(true);
    const scifiAimHand = scifiSwat.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    expect(scifiAimHand.z).toBeGreaterThan(0.32);
    expect(scifiAimHand.y).toBeGreaterThan(1.25);

    // 3. SWAT BearCat APC (`swat vehicle 3d model.glb`) aligns 5.80m length along +Z, grounds tires at Y=0, and mounts flashing strobes
    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();
    const apc = spawnSwatBearcatVehicle(
      99,
      swatVehicleGltf,
      rpm,
      24,
      40,
      'z',
      24,
      1,
      scene,
      physicsWorld,
      true,
    );
    expect(apc.name).toBe('VCPD SWAT BearCat APC');
    expect(apc.vehicleKind).toBe('swat_apc');
    expect(apc.trafficLod?.distant.children).toHaveLength(1);
    expect(apc.trafficLod?.distant.visible).toBe(false);
    expect(apc.body.mass).toBe(3400);
    expect(apc.policeStrobe?.left).toBeDefined();
    expect(apc.policeStrobe?.right).toBeDefined();

    apc.mesh.updateMatrixWorld(true);
    const apcBox = new THREE.Box3().setFromObject(apc.mesh);
    const lenZ = apcBox.max.z - apcBox.min.z;
    const widthX = apcBox.max.x - apcBox.min.x;
    const heightY = apcBox.max.y - apcBox.min.y;
    expect(lenZ).toBeGreaterThan(5.6);
    expect(lenZ).toBeGreaterThan(widthX * 1.8);
    expect(heightY).toBeGreaterThan(2.35);
    expect(apcBox.min.y).toBeGreaterThanOrEqual(-0.02);
  });
});
