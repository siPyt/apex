import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SUPER_PUNCH_COOLDOWN_SEC } from '../../../src/engine/combatMath';
import { samplePunch, SuperPunch, CONTACT_PHASE } from '../../../src/engine/superPunch';
import { SuperPunchEffect } from '../../../src/engine/superPunchEffect';

describe('Super punch', () => {
  it.each([20, 30, 60, 144])('hits once during full extension at %i fps', fps => {
    const attack = new SuperPunch();
    expect(attack.start()).toBe(true);
    expect(attack.hand).toBe(1);
    let impacts = 0;
    for (let i = 0; i < fps; i++) {
      if (!attack.advance(1 / fps)) continue;
      impacts++;
      expect(attack.phase).toBeGreaterThanOrEqual(CONTACT_PHASE);
      expect(samplePunch(attack.phase).extension).toBe(1);
    }
    expect(impacts).toBe(1);
    expect(attack.active).toBe(false);
  });

  it('winds up, turns the hips before the shoulder, then releases the guard', () => {
    const coil = samplePunch(0.09);
    expect(coil.hip).toBeLessThan(0);
    expect(coil.shoulder).toBeLessThan(0);
    const drive = samplePunch(0.17);
    expect(drive.hip).toBeGreaterThan(drive.shoulder);
    expect(drive.shoulder).toBeGreaterThan(drive.extension);
    expect(samplePunch(0.6).extension).toBeLessThan(0.2);
    expect(samplePunch(1).weight).toBe(0);
  });

  it('alternates hands at the previous attack rate and cancels pending hits', () => {
    const attack = new SuperPunch();
    attack.start();
    expect(attack.advance(0.05)).toBe(false);
    expect(attack.start()).toBe(false);
    expect(attack.advance(0.05)).toBe(true);
    attack.advance(SUPER_PUNCH_COOLDOWN_SEC - 0.1);
    expect(attack.start()).toBe(true);
    expect(attack.hand).toBe(-1);
    attack.cancel();
    expect(attack.advance(0.13)).toBe(false);
    expect(attack.active).toBe(false);
  });

  it('anchors the burst to the strike, reuses its buffers, and distinguishes a miss', () => {
    const effect = new SuperPunchEffect();
    const fist = new THREE.Vector3(1, 1.4, 2);
    const dir = new THREE.Vector3(0, 0, -1);
    const { mesh } = effect;
    const { position } = mesh.geometry.attributes;
    effect.aim(fist, dir);
    effect.update(0.4, 1);
    const airCount = mesh.geometry.drawRange.count;
    expect(airCount).toBeGreaterThan(0);
    const target = new THREE.Vector3(2, 1.3, -3);
    effect.aim(fist, dir, target);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
      .distanceTo(target.clone().sub(fist).normalize())).toBeLessThan(1e-6);
    fist.z = 8;
    expect(mesh.position.z).toBe(2);
    for (const phase of [0.1, CONTACT_PHASE, 0.5, 0.72]) {
      effect.update(phase, -1);
      expect(mesh.visible).toBe(true);
      const n = mesh.geometry.drawRange.count;
      expect(n).toBeLessThanOrEqual(position.count);
      expect(n % 3).toBe(0);
      expect(mesh.geometry.attributes.position).toBe(position);
      expect(position.array.every(Number.isFinite)).toBe(true);
      if (phase >= CONTACT_PHASE) expect(n).toBeGreaterThan(airCount);
    }
    effect.aim(fist, dir, fist);
    effect.update(1, 1);
    expect(mesh.visible).toBe(false);
    const dispose = vi.spyOn(mesh.geometry, 'dispose');
    effect.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });
});
