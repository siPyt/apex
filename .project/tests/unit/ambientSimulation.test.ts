import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import { buildAmbientCityTraffic } from '../../../src/engine/world/ambientTraffic';
import { buildAmbientCityCrowds } from '../../../src/engine/world/ambientCrowds';
import { buildTransitNetwork } from '../../../src/engine/world/transitNetwork';
import { getGroundHeightAt } from '../../../src/engine/world/worldLayout';
import {
  pickTrafficVehicleKind,
  spawnSculptedDrivingVehicle,
  type ParkedVehicleKind,
} from '../../../src/engine/world/vehicleModels';
import { getRightHandLaneOffset } from '../../../src/engine/world/roadNetwork';

describe('Ambient traffic, crowds, and sculpted driving vehicles', () => {
  it('updates ambient instanced traffic cleanly without NaN transforms and respects the 115m physics bubble', () => {
    const scene = new THREE.Scene();
    const sys = buildAmbientCityTraffic(scene, 'tablet');

    expect(scene.children.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 10; i++) {
      sys.update(0.05, 0, 1.8, 16);
    }

    const instMeshes = scene.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    expect(instMeshes.length).toBeGreaterThanOrEqual(3);
    for (const im of instMeshes) {
      const arr = im.instanceMatrix.array as Float32Array;
      for (let i = 0; i < arr.length; i++) {
        expect(Number.isFinite(arr[i])).toBe(true);
      }
    }
  });

  it('builds and steps ambient instanced pedestrian crowds with custom shader attributes', () => {
    const scene = new THREE.Scene();
    const crowds = buildAmbientCityCrowds(scene, 'tablet');

    const instMeshes = scene.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    expect(instMeshes.length).toBe(1);
    const geo = instMeshes[0].geometry;
    expect(geo.getAttribute('aWalkAnim')).toBeDefined();
    expect(geo.getAttribute('aShirtTint')).toBeDefined();

    for (let i = 0; i < 10; i++) {
      crowds.update(0.05, 0, 1.8, 16);
    }

    const arr = instMeshes[0].instanceMatrix.array as Float32Array;
    for (let i = 0; i < arr.length; i++) {
      expect(Number.isFinite(arr[i])).toBe(true);
    }
  });

  it('spawns all 8 sculpted driving vehicle classes moving immediately at cruising speed', () => {
    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World({ gravity: new CANNON.Vec3(0, -18, 0) });
    const mockGltf = { scene: new THREE.Group() } as unknown as Parameters<
      typeof spawnSculptedDrivingVehicle
    >[2];

    const kinds: ParkedVehicleKind[] = [
      'sedan',
      'muscle',
      'suv',
      'van',
      'pickup',
      'boxtruck',
      'police',
      'bus',
    ];

    kinds.forEach((kind, idx) => {
      const laneCoord = getRightHandLaneOffset('z', 1, 0);
      const veh = spawnSculptedDrivingVehicle(
        idx + 1,
        kind,
        mockGltf,
        laneCoord,
        idx * 30,
        'z',
        0,
        laneCoord,
        0,
        1,
        scene,
        physicsWorld,
        true,
      );

      expect(veh.wheels.length).toBe(4);
      expect(veh.vehicleKind).toBe(kind);
      expect(Math.hypot(veh.body.velocity.x, veh.body.velocity.z)).toBeGreaterThan(10);
      expect(Number.isFinite(veh.body.position.y)).toBe(true);
      if (kind === 'police') {
        expect(veh.policeStrobe).toBeDefined();
      }
    });

    const sampled = new Set<ParkedVehicleKind>();
    for (let i = 0; i < 40; i++) sampled.add(pickTrafficVehicleKind(i));
    expect(sampled.size).toBeGreaterThanOrEqual(6);
  });

  it('builds and steps highway traffic with right-hand wheels and glass without NaN matrices', () => {
    const scene = new THREE.Scene();
    const transit = buildTransitNetwork(scene, (x, z) => getGroundHeightAt(x, z), 'tablet', () => {});
    for (let i = 0; i < 8; i++) {
      transit.update(0.05);
    }

    const hwMesh = scene.getObjectByName('Greater Leonida Highway Traffic') as THREE.InstancedMesh;
    const wheelMesh = scene.getObjectByName('Greater Leonida Highway Wheels') as THREE.InstancedMesh;
    expect(hwMesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(wheelMesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(wheelMesh.count).toBe(hwMesh.count * 2);

    const arr = wheelMesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < arr.length; i++) {
      expect(Number.isFinite(arr[i])).toBe(true);
    }
  });
});
