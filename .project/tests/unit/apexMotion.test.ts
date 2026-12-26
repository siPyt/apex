import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ApexCape } from '../../../src/engine/apexCape';
import { ApexGait, sampleFootStep } from '../../../src/engine/apexGait';
import { samplePunch } from '../../../src/engine/superPunch';
import { fitApexGeometry } from '../../../src/engine/apexSculpt';
import type { ApexHeroRig } from '../../../src/engine/imageCharacterForge';
import { groundStride, JOG_SPEED, BOOST_SPEED } from '../../../src/engine/playerMotion';
import { detectHardwareQualityTier, QualityGovernor } from '../../../src/engine/qualityGovernor';
import { createSpatialColliderSolver } from '../../../src/engine/viceCityWorld';

function testRig() {
  const root = new THREE.Group();
  const modelPivot = new THREE.Group();
  root.add(modelPivot);
  const hip = new THREE.Bone(), knee = new THREE.Bone(), ankle = new THREE.Bone();
  hip.position.set(0.1, 1.04, 0);
  knee.position.y = -0.49;
  ankle.position.y = -0.45;
  modelPivot.add(hip);
  hip.add(knee);
  knee.add(ankle);
  const capeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.35, 32, 26));
  capeMesh.geometry.translate(0, -0.675, 0);
  modelPivot.add(capeMesh);
  const hero = {
    root, modelPivot, capeMesh, capeLength: 1.35,
    capeBasePositions: new Float32Array(capeMesh.geometry.attributes.position.array),
    bones: {
      modelRoot: modelPivot,
      leftUpLeg: { bone: hip }, leftLeg: { bone: knee }, leftFoot: { bone: ankle },
    },
  } as unknown as ApexHeroRig;
  return { hero, hip, knee, ankle };
}

describe('Apex motion', () => {
  const step = (phase: number, speed: number) =>
    sampleFootStep(phase, speed, { travel: 0, height: 0, pitch: 0 });

  it('folds the heel higher at speed and sweeps the foot back for touchdown', () => {
    const anklePeak = (speed: number) =>
      Math.max(...Array.from({ length: 120 }, (_, i) => step(i * Math.PI / 60, speed).height));
    expect(anklePeak(BOOST_SPEED)).toBeGreaterThan(anklePeak(JOG_SPEED) + 0.1);
    expect(anklePeak(JOG_SPEED)).toBeGreaterThan(anklePeak(1.4) + 0.15);
    expect(step(6.17, JOG_SPEED).travel).toBeGreaterThan(step(0, JOG_SPEED).travel);
  });

  it('keeps the front foot planted while the rear heel lifts on a stationary cross', () => {
    const { hero, ankle } = testRig();
    const gait = new ApexGait(hero);
    const strike = (hand: number) => {
      hero.modelPivot.position.set(0, 0, 0);
      gait.animate(1 / 60, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, samplePunch(0.25), hand);
      return ankle.getWorldPosition(new THREE.Vector3());
    };
    const front = strike(1);
    const rear = strike(-1);
    expect(front.y).toBeCloseTo(0.103, 3);
    expect(rear.y).toBeGreaterThan(front.y + 0.055);
    expect(front.z).toBeGreaterThan(rear.z + 0.26);
  });

  it.each([1.4, JOG_SPEED, BOOST_SPEED])('matches the ground during contact at %f m/s', speed => {
    const advance = groundStride(speed, 1 / 120);
    expect(step(0, speed).travel - step(advance, speed).travel).toBeCloseTo(speed / 120, 6);
    expect(step(0, speed).travel).toBeCloseTo(step(Math.PI * 2 - 1e-6, speed).travel, 4);
    for (let i = 0; i < 120; i++) {
      const s = step(i * Math.PI / 60, speed);
      expect(s.height).toBeGreaterThanOrEqual(0);
      expect(Math.abs(s.travel)).toBeLessThan(0.62);
    }
  });

  it('holds the supporting ankle level when banking, climbing a curb and absorbing impact', () => {
    const { hero, hip, knee, ankle } = testRig();
    const gait = new ApexGait(hero);
    hero.root.rotation.y = 1.23;
    hero.root.position.set(7, 0, 23);
    for (let i = 0; i < 60; i++) {
      hero.modelPivot.position.set(0, 0, 0);
      hero.modelPivot.rotation.z = 0.08;
      gait.animate(1 / 60, 0, 0, 0, 0, i / 60, 0, 0, 0.8, 0, 0, 0.12, 0);
    }
    const point = (bone: THREE.Bone) =>
      hero.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    expect(point(ankle).y).toBeCloseTo(0.223, 3);
    expect(point(knee).z).toBeGreaterThan(point(hip).z);
    expect(point(knee).distanceTo(point(hip))).toBeCloseTo(0.49, 5);
    expect(point(knee).distanceTo(point(ankle))).toBeCloseTo(0.45, 5);
  });

  it('lifts the cape clear of the stride while keeping the top row pinned', () => {
    const { hero } = testRig();
    const cape = new ApexCape();
    const p = hero.capeMesh.geometry.attributes.position;
    for (let i = 0; i < 48; i++) cape.update(hero, 1 / 60, JOG_SPEED, 0, 0.2, 0, 0, 0);
    expect(p.getY(16)).toBeCloseTo(0);
    expect(p.getZ(16)).toBeCloseTo(0);
    expect(p.getZ(p.count - 17)).toBeLessThan(-0.65);
    expect(p.getY(p.count - 17)).toBeGreaterThan(-1.2);
    expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
  });

  it('keeps the knuckles on the wrist across UV seams and preserves thigh triangles', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0.16, 0.50, 0, 0.11, 0.49, 0, 0.16, 0.51, 0,
      0.11, 0.49, 0, 0.115, 0.49, 0, 0.11, 0.50, 0,
      0.11, 0.45, 0, 0.084, 0.43, 0, 0.09, 0.44, 0,
    ], 3));
    g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const bones = ['Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftHand', 'LeftForeArm']
      .map(name => Object.assign(new THREE.Bone(), { name }));
    const fitted = fitApexGeometry(g, bones);
    expect(fitted.index!.count).toBe(9);
    expect(fitted.attributes.skinIndex.getX(4)).toBe(3);
    expect(fitted.attributes.skinWeight.getY(6)).toBeGreaterThan(0.9);
    expect(g.attributes.skinWeight).toBeUndefined();
  });
});

describe('Camera and quality', () => {
  it('finds thin walls between samples, honours openings and moves continuously', () => {
    const scene = createSpatialColliderSolver(8);
    const wall = { minX: 9.1, maxX: 9.11, minZ: -2, maxZ: 2, roofY: 4, disabled: false };
    scene.registerCollider(wall);
    const sweep = (x: number) => scene.queryCameraSafeFraction(x, 1.5, 0, 24 + x, 1.5, 0);
    expect(sweep(0)).toBeCloseTo(8.78 / 24);
    expect(sweep(0) - sweep(0.03)).toBeCloseTo(0.03 / 24, 6);
    expect(scene.queryCameraSafeFraction(0, 6, 0, 24, 6, 0)).toBe(1);
    wall.disabled = true;
    expect(sweep(0)).toBe(1);
  });

  it('responds quickly to single digit FPS and leaves manual settings alone', async () => {
    const detection = await detectHardwareQualityTier({
      formFactor: 'desktop',
      gpuTierRunner: async () => ({ type: 'BENCHMARK', tier: 3, gpu: 'Intel Corporation Iris Xe' }),
    });
    expect(detection.tier).toBe('low');
    for (const formFactor of ['desktop', 'phone', 'tablet'] as const) {
      const governor = new QualityGovernor({ formFactor, initialMode: 'auto' });
      for (let i = 0; i < 3; i++) governor.ingestFpsSample(7);
      expect(governor.getEffectiveTier()).toBe('low');
      governor.setMode('high', null);
      for (let i = 0; i < 6; i++) governor.ingestFpsSample(7);
      expect(governor.getEffectiveTier()).toBe('high');
    }
  });
});
