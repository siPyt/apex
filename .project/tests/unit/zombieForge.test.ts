import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  TRIPO_ZOMBIE_BONES,
  TRIPO_ZOMBIE_JOINTS,
  animateTripoZombie,
  buildTripoZombie,
  skinTripoZombieGeometry,
} from '../../../src/engine/zombieForge';

const lerp3 = (a: number[], b: number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);

describe('Tripo zombie auto-rig', () => {
  it('skins each limb to its own bone and keeps the chin on the head above the hunched chest', () => {
    const J = TRIPO_ZOMBIE_JOINTS;
    const samples: Array<[number[], string]> = [
      [lerp3(J.lKnee, J.lAnkle, 0.5), 'lShin'],
      [lerp3(J.lHip, J.lKnee, 0.5), 'lThigh'],
      [lerp3(J.rElbow, J.rWrist, 0.5), 'rForeArm'],
      [[J.head[0], J.head[1] - 0.075, J.head[2] + 0.08], 'head'],
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(samples.flatMap(([p]) => p), 3));

    skinTripoZombieGeometry(geo);

    const index = geo.getAttribute('skinIndex');
    const weight = geo.getAttribute('skinWeight');
    samples.forEach(([, bone], i) => {
      expect(TRIPO_ZOMBIE_BONES[index.getX(i)].name).toBe(bone);
      expect(weight.getX(i) + weight.getY(i)).toBeCloseTo(1, 5);
    });
  });

  it('runs through the sculpted stride at phase π/2 and swaps the legs half a cycle later', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial());
    const rig = buildTripoZombie({ scene: new THREE.Group().add(mesh) } as unknown as GLTF, 'sprinter')!;
    const pose = (phase: number) => {
      animateTripoZombie(rig, {
        phase,
        speedRatio: 1,
        seedId: 2,
        time: 0,
        clawProgress: 0,
        clawVariant: 0,
        isLeaping: false,
        isRagdolling: false,
      });
      const b = rig.tripo.bones;
      return {
        lThigh: b.lThigh.rotation.x,
        rThigh: b.rThigh.rotation.x,
        lShin: b.lShin.rotation.x,
        rShin: b.rShin.rotation.x,
        hipsYaw: b.hips.rotation.y,
        lift: rig.bodyPivot.position.y,
      };
    };

    for (const v of Object.values(pose(Math.PI / 2))) expect(v).toBeCloseTo(0, 6);

    const swapped = pose(Math.PI * 1.5);
    expect(swapped.lThigh).toBeGreaterThan(1.5);
    expect(swapped.rThigh).toBeCloseTo(-swapped.lThigh, 6);
  });
});
