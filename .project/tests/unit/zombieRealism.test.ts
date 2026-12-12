import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  animateZombieBiomechanics,
  buildRealZombie,
} from '../../../src/engine/imageCharacterForge';

function makeMockReadyPlayerZombieGLTF(): GLTF {
  const root = new THREE.Group();
  const makeBone = (name: string, parent: THREE.Object3D, y: number, x = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  };

  const hips = makeBone('Hips', root, 1.0);
  const spine = makeBone('Spine', hips, 0.1);
  const spine1 = makeBone('Spine1', spine, 0.13);
  const spine2 = makeBone('Spine2', spine1, 0.12);
  const neck = makeBone('Neck', spine2, 0.15);
  makeBone('Head', neck, 0.12);

  const lSh = makeBone('LeftShoulder', spine2, 0.12, 0.05);
  const lArm = makeBone('LeftArm', lSh, 0.12);
  const lFore = makeBone('LeftForeArm', lArm, 0.28);
  makeBone('LeftHand', lFore, 0.24);

  const rSh = makeBone('RightShoulder', spine2, 0.12, -0.05);
  const rArm = makeBone('RightArm', rSh, 0.12);
  const rFore = makeBone('RightForeArm', rArm, 0.28);
  makeBone('RightHand', rFore, 0.24);

  const lUp = makeBone('LeftUpLeg', hips, -0.05, 0.09);
  const lLeg = makeBone('LeftLeg', lUp, -0.42);
  makeBone('LeftFoot', lLeg, -0.4);

  const rUp = makeBone('RightUpLeg', hips, -0.05, -0.09);
  const rLeg = makeBone('RightLeg', rUp, -0.42);
  makeBone('RightFoot', rLeg, -0.4);

  const box = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const addMesh = (name: string, withMorph = false) => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const m = new THREE.Mesh(box, mat);
    m.name = name;
    if (withMorph) {
      m.morphTargetInfluences = [0, 0];
    }
    root.add(m);
  };

  addMesh('Wolf3D_Head', true);
  addMesh('Wolf3D_Teeth', true);
  addMesh('EyeLeft', true);
  addMesh('EyeRight', true);
  addMesh('Wolf3D_Body', false);
  addMesh('Wolf3D_Outfit_Top', false);
  addMesh('Wolf3D_Outfit_Bottom', false);
  addMesh('Wolf3D_Outfit_Footwear', false);
  addMesh('Wolf3D_Headwear', false);
  addMesh('Wolf3D_Beard', false);

  return { scene: root } as unknown as GLTF;
}

describe('Realistic articulated zombies', () => {
  it('calibrates full 20-bone hierarchy, jaw morph targets, and dark horror PBR skin without neon glow', () => {
    const gltf = makeMockReadyPlayerZombieGLTF();
    const sprinter = buildRealZombie(gltf, 'sprinter', null, 1);
    const brute = buildRealZombie(gltf, 'brute', null, 2);

    expect(sprinter.bones.hips).toBeDefined();
    expect(sprinter.bones.chest).toBeDefined();
    expect(sprinter.bones.leftShoulder).toBeDefined();
    expect(sprinter.bones.leftHand).toBeDefined();
    expect(sprinter.bones.leftFoot).toBeDefined();
    expect(sprinter.jawMeshes?.length).toBeGreaterThanOrEqual(4);

    // Ensure zombies do not emit cartoonish bright neon skin light
    const headMesh = sprinter.root.getObjectByName('Wolf3D_Head') as THREE.Mesh;
    const skinMat = headMesh.material as THREE.MeshPhysicalMaterial;
    expect(skinMat.emissiveIntensity).toBeLessThan(0.5);

    const bruteMesh = brute.root.getObjectByName('Wolf3D_Head') as THREE.Mesh;
    const bruteSkin = bruteMesh.material as THREE.MeshPhysicalMaterial;
    expect(bruteSkin.emissiveIntensity).toBeLessThan(0.5);
  });

  it('continuously shifts weight, breathes, scans, and snaps jaw even when standing idle — never statue-still', () => {
    const gltf = makeMockReadyPlayerZombieGLTF();
    const rig = buildRealZombie(gltf, 'leaper', null, 5);

    animateZombieBiomechanics(rig, {
      phase: 0,
      speedRatio: 0,
      seedId: 5,
      time: 0.25,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
    });
    const hipQ1 = rig.bones.hips!.bone.quaternion.clone();
    const headQ1 = rig.bones.head!.bone.quaternion.clone();
    const armQ1 = rig.bones.rightArm!.bone.quaternion.clone();

    animateZombieBiomechanics(rig, {
      phase: 0,
      speedRatio: 0,
      seedId: 5,
      time: 1.55,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
    });
    const hipQ2 = rig.bones.hips!.bone.quaternion.clone();
    const headQ2 = rig.bones.head!.bone.quaternion.clone();
    const armQ2 = rig.bones.rightArm!.bone.quaternion.clone();

    expect(hipQ1.angleTo(hipQ2)).toBeGreaterThan(0.02);
    expect(headQ1.angleTo(headQ2)).toBeGreaterThan(0.02);
    expect(armQ1.angleTo(armQ2)).toBeGreaterThan(0.02);

    // Claw attack opens jaw wide to bite/snarl
    animateZombieBiomechanics(rig, {
      phase: 1.2,
      speedRatio: 0.7,
      seedId: 5,
      time: 2.0,
      clawProgress: 0.48,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
    });
    expect(rig.jawMeshes?.[0].morphTargetInfluences?.[0] ?? 0).toBeGreaterThan(0.75);

    // Non-lethal bullet/shock hitFlinch whips chest & head sideways/back with snarling jaw open while legs keep running
    animateZombieBiomechanics(rig, {
      phase: 0.9,
      speedRatio: 0.85,
      seedId: 5,
      time: 2.2,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
      hitFlinch: 0,
    });
    const steadyChestQ = rig.bones.chest!.bone.quaternion.clone();
    const steadyHeadQ = rig.bones.head!.bone.quaternion.clone();
    const steadyLeftFootQ = rig.bones.leftFoot!.bone.quaternion.clone();

    animateZombieBiomechanics(rig, {
      phase: 0.9,
      speedRatio: 0.85,
      seedId: 5,
      time: 2.2,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
      hitFlinch: 1,
      hitSide: 1,
    });
    expect(rig.bones.chest!.bone.quaternion.angleTo(steadyChestQ)).toBeGreaterThan(0.2);
    expect(rig.bones.head!.bone.quaternion.angleTo(steadyHeadQ)).toBeGreaterThan(0.25);
    expect(rig.bones.leftFoot!.bone.quaternion.angleTo(steadyLeftFootQ)).toBeLessThan(0.001);
    expect(rig.jawMeshes?.[0].morphTargetInfluences?.[0] ?? 0).toBeGreaterThan(0.8);
  });

  it('eliminates the spd=0.08 pose snap, grounds stance feet (no positive hover), and supports prey gaze, hunger reach & get-up recovery', () => {
    const gltf = makeMockReadyPlayerZombieGLTF();
    const rig = buildRealZombie(gltf, 'sprinter', null, 8);

    const sampleHandAndHip = (speedRatio: number) => {
      animateZombieBiomechanics(rig, {
        phase: 0.75,
        speedRatio,
        seedId: 8,
        time: 1.0,
        clawProgress: 0,
        clawVariant: 0,
        isLeaping: false,
        isRagdolling: false,
      });
      rig.root.updateMatrixWorld(true);
      const rHand = new THREE.Vector3();
      const lFoot = new THREE.Vector3();
      rig.bones.rightHand!.bone.getWorldPosition(rHand);
      rig.bones.leftFoot!.bone.getWorldPosition(lFoot);
      return {
        rHand,
        lFoot,
        pivotY: rig.bodyPivot.position.y,
        thighQ: rig.bones.leftUpLeg!.bone.quaternion.clone(),
      };
    };

    // Seamless C1 continuity across the former 0.08 speed threshold (zero limb pop!)
    const below = sampleHandAndHip(0.078);
    const above = sampleHandAndHip(0.082);
    expect(below.rHand.distanceTo(above.rHand)).toBeLessThan(0.015);
    expect(below.lFoot.distanceTo(above.lFoot)).toBeLessThan(0.01);
    expect(below.thighQ.angleTo(above.thighQ)).toBeLessThan(0.025);

    // Grounded crouch kinematics: shambling stance never lifts bodyPivot upward off the asphalt
    const shamble = sampleHandAndHip(0.35);
    expect(shamble.pivotY).toBeLessThanOrEqual(0);

    // Head-first prey tracking & proximity hunger reach extend hands forward toward victim
    animateZombieBiomechanics(rig, {
      phase: 0.4,
      speedRatio: 0.65,
      seedId: 8,
      time: 1.4,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
      headTrackYaw: 0,
      hungerReach: 0,
    });
    rig.root.updateMatrixWorld(true);
    const baseHeadQ = rig.bones.head!.bone.quaternion.clone();
    const baseHandPos = new THREE.Vector3();
    rig.bones.rightHand!.bone.getWorldPosition(baseHandPos);

    animateZombieBiomechanics(rig, {
      phase: 0.4,
      speedRatio: 0.65,
      seedId: 8,
      time: 1.4,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
      headTrackYaw: 0.65,
      hungerReach: 0.95,
    });
    rig.root.updateMatrixWorld(true);
    const reachHandPos = new THREE.Vector3();
    rig.bones.rightHand!.bone.getWorldPosition(reachHandPos);
    expect(rig.bones.head!.bone.quaternion.angleTo(baseHeadQ)).toBeGreaterThan(0.2);
    expect(reachHandPos.z).toBeGreaterThan(baseHandPos.z + 0.08);

    // Hands-on-pavement scramble push-up recovery drops center of mass low after knockdown
    animateZombieBiomechanics(rig, {
      phase: 0.4,
      speedRatio: 0.15,
      seedId: 8,
      time: 1.6,
      clawProgress: 0,
      clawVariant: 0,
      isLeaping: false,
      isRagdolling: false,
      getUpBlend: 0.95,
    });
    expect(rig.bodyPivot.position.y).toBeLessThan(-0.25);
  });
});
