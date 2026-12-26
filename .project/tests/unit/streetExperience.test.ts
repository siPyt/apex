import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BOOST_SPEED, JOG_SPEED, chaseYaw, driveSpeed, driveYawRate, groundStride,
} from '../../../src/engine/playerMotion';
import { CityInstanceVisibility } from '../../../src/engine/world/cityInstanceVisibility';
import { buildSculptedWheelGeometry } from '../../../src/engine/world/vehicleModels';

describe('Ground movement and driving', () => {
  it('keeps steps tied to motion and bounds the super-speed gait', () => {
    expect(groundStride(0, 1)).toBe(0);
    expect(groundStride(JOG_SPEED, 1)).toBeCloseTo(groundStride(JOG_SPEED, 1 / 60) * 60);
    expect(groundStride(JOG_SPEED, 1)).toBeGreaterThan(groundStride(1.5, 1));
    expect(groundStride(BOOST_SPEED, 1)).toBeLessThan(5 * Math.PI);
  });

  it('lets the car coast, brake to a stop, reverse, and ease out of boost', () => {
    expect(driveSpeed(20, 0, false, false, 5, 1)).toBeGreaterThan(16);
    expect(driveSpeed(20, 0, false, true, 5, 1)).toBeLessThan(13);
    expect(driveSpeed(0.3, -1, false, false, 5, 0.05)).toBe(0);
    expect(driveSpeed(0, -1, false, false, 5, 0.1)).toBeLessThan(0);
    expect(driveSpeed(39, 1, false, false, 5, 0.1)).toBeGreaterThan(38);
    expect(driveSpeed(0, 1, true, false, 5, 1)).toBeGreaterThan(10);
    expect(driveSpeed(0, 1, false, false, 5, 1))
      .toBeGreaterThan(driveSpeed(0, 1, false, false, 12, 1));
  });

  it('uses wheelbase at low speed and limits lateral acceleration at high speed', () => {
    expect(driveYawRate(0, 1, 5, false)).toBe(0);
    expect(driveYawRate(5, 1, 5, false)).toBeGreaterThan(driveYawRate(5, 1, 12, false));
    expect(driveYawRate(-5, 1, 5, false)).toBeCloseTo(-driveYawRate(5, 1, 5, false));
    expect(driveYawRate(30, 1, 5, false) * 30).toBeCloseTo(9.8);
    expect(driveYawRate(30, 1, 5, true)).toBeGreaterThan(driveYawRate(30, 1, 5, false));
  });

  it('follows the vehicle across the angle seam at the same rate at 30 and 60 Hz', () => {
    const yaw = Math.PI - 0.02;
    const next = chaseYaw(yaw, 0.02, 10, 1 / 30);
    expect(next).toBeGreaterThan(yaw);
    const half = chaseYaw(yaw, 0.02, 10, 1 / 60);
    expect(chaseYaw(half, 0.02, 10, 1 / 60)).toBeCloseTo(next, 8);
    expect(chaseYaw(0, Math.PI, 20, 1)).toBeCloseTo(0);
  });
});

describe('Street rendering', () => {
  it('compacts visible slots while preserving crowd, paint and destruction indices', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry();
    const phases = new THREE.InstancedBufferAttribute(new Float32Array(600), 1);
    geometry.setAttribute('phase', phases);
    const source = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 600);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 600; i++) source.setMatrixAt(i, matrix.makeTranslation(0, 0, -5000));
    source.setMatrixAt(113, matrix.makeTranslation(0, 0, -10));
    source.setMatrixAt(209, matrix.makeTranslation(0, 0, 90));
    source.setColorAt(113, new THREE.Color(1, 0, 0));
    phases.setX(113, 9);
    scene.add(source);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 24000);
    const lists = new CityInstanceVisibility(scene);
    const draw = scene.children[0] as THREE.InstancedMesh;
    lists.update(camera);
    expect(draw.count).toBe(1);
    expect(draw.geometry.getAttribute('phase').getX(0)).toBe(9);
    expect(draw.instanceColor?.getX(0)).toBe(1);
    expect(source.count).toBe(600);
    lists.update(camera);
    source.setMatrixAt(113, matrix.makeScale(0, 0, 0));
    source.instanceMatrix.needsUpdate = true;
    lists.update(camera);
    expect(draw.visible).toBe(false);
    camera.rotation.y = Math.PI;
    lists.update(camera);
    expect(draw.count).toBe(1);
    draw.getMatrixAt(0, matrix);
    expect(matrix.elements[14]).toBe(90);
    lists.dispose();
  });

  it('culls small expensive car batches and keeps their lighter companions in range', () => {
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial();
    const bodies = new THREE.InstancedMesh(new THREE.SphereGeometry(2, 24, 24), material, 12);
    const wheels = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 12);
    wheels.userData.detailRange = 190;
    for (let i = 0; i < bodies.count; i++) {
      const matrix = new THREE.Matrix4().makeTranslation(0, 0, -22 - i * 100);
      bodies.setMatrixAt(i, matrix);
      wheels.setMatrixAt(i, matrix);
    }
    scene.add(bodies, wheels);
    const lists = new CityInstanceVisibility(scene);
    lists.update(new THREE.PerspectiveCamera(60, 1, 0.5, 24000), 0.42);
    expect(scene.children.map(o => (o as THREE.InstancedMesh).count)).toEqual([1, 1]);
    expect(bodies.count).toBe(12);
    lists.dispose();
  });

  it('packs nearby walkers with their original attributes and clears stale slots on travel', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry();
    const phases = new THREE.InstancedBufferAttribute(new Float32Array(600), 1);
    geometry.setAttribute('phase', phases);
    const source = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 600);
    source.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const slots: number[] = [540, 22];
    source.userData.drawSlots = slots;
    for (const index of slots) {
      phases.setX(index, index);
      source.setMatrixAt(index, new THREE.Matrix4().makeTranslation(0,0,-20));
    }
    scene.add(source);
    const lists = new CityInstanceVisibility(scene);
    const camera = new THREE.PerspectiveCamera();
    const mesh = scene.children[0] as THREE.InstancedMesh;
    lists.update(camera);
    const visible = mesh.geometry.getAttribute('phase');
    expect(mesh.count).toBe(2);
    expect([visible.getX(0),visible.getX(1)]).toEqual([540,22]);
    slots.length = 0;
    source.instanceMatrix.needsUpdate = true;
    lists.update(camera);
    expect(mesh.count).toBe(0);
    slots.push(22);
    source.instanceMatrix.needsUpdate = true;
    lists.update(camera);
    expect(mesh.count).toBe(1);
    expect(visible.getX(0)).toBe(22);
    lists.dispose();
  });

  it('refreshes a moving batch when its positions change without camera movement', () => {
    const scene = new THREE.Scene();
    const source = new THREE.InstancedMesh(
      new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 512,
    );
    source.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(source);
    const lists = new CityInstanceVisibility(scene);
    const camera = new THREE.PerspectiveCamera();
    lists.update(camera);
    source.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -950));
    source.instanceMatrix.needsUpdate = true;
    lists.update(camera);
    expect((scene.children[0] as THREE.InstancedMesh).count).toBe(511);
    lists.dispose();
  });

  it('keeps rubber darker than the alloy rim in linear colour space', () => {
    const colors = buildSculptedWheelGeometry().getAttribute('color');
    expect(colors.getX(5 * 24)).toBeLessThan(0.03);
    expect(colors.getX(24)).toBeGreaterThan(0.3);
  });
});
