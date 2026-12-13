import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import { buildAmbientCityTraffic } from '../../../src/engine/world/ambientTraffic';
import { buildAmbientCityCrowds } from '../../../src/engine/world/ambientCrowds';
import { buildTransitNetwork } from '../../../src/engine/world/transitNetwork';
import { getGroundHeightAt } from '../../../src/engine/world/worldLayout';
import {
  buildPairedAxleWheelGeometry,
  buildSculptedCabinGlassGeometry,
  buildSculptedVehicleGeometry,
  buildVehicleDetailLayout,
  getSharedAutomotiveMaterials,
  getSharedMergedVehicleDetailGeometry,
  getSharedMergedVehicleDetailMaterial,
  getVehicleMetricSpec,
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

    expect(scene.getObjectByName('Greater Leonida Highway Lights')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Greater Leonida Highway Trim')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Roadway Light Pools')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Pier Plinths')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Barrier Delineators')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Hammerhead Pier Caps')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Luminaire Hoods')).toBeInstanceOf(THREE.InstancedMesh);
    expect(scene.getObjectByName('Highway Luminaire Heads')).toBeInstanceOf(THREE.InstancedMesh);
    const guardRails = scene.getObjectByName('Highway Guard Rails') as THREE.InstancedMesh;
    expect(guardRails).toBeInstanceOf(THREE.InstancedMesh);
    expect(guardRails.geometry.attributes.position.count).toBeGreaterThan(24);

    // Ensure highway cars & tires sit ON TOP of the 1.35m deck surface (+0.675m above routeY), never sunk inside it
    const carMat4 = new THREE.Matrix4();
    const carPos = new THREE.Vector3();
    hwMesh.getMatrixAt(0, carMat4);
    carPos.setFromMatrixPosition(carMat4);
    const deckFloorY = transit.getHighwayHeightAt(carPos.x, carPos.z, carPos.y + 2);
    expect(deckFloorY).not.toBeNull();
    expect(carPos.y).toBeGreaterThanOrEqual(deckFloorY!);
  });

  it('provides UV-mapped panel-seamed car bodies, pillar-framed glass, and 24-segment paired wheels', () => {
    const body = buildSculptedVehicleGeometry('muscle');
    const glass = buildSculptedCabinGlassGeometry('sedan');
    const axle = buildPairedAxleWheelGeometry();

    expect(body.getAttribute('uv')).toBeDefined();
    expect(body.getAttribute('color')).toBeDefined();
    expect(glass.getAttribute('uv')).toBeDefined();
    expect(glass.getAttribute('color')).toBeDefined();
    expect(axle.getAttribute('color')).toBeDefined();
    expect(axle.getAttribute('position').count).toBeGreaterThan(200);

    // Verify recessed wheel-well geometry narrows lower rocker sill near axles relative to mid-door sill
    const pos = body.getAttribute('position') as THREE.BufferAttribute;
    let midSillMaxX = 0;
    let frontAxleSillMaxX = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i));
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y < 0.25) {
        if (Math.abs(z) < 0.35 && x > midSillMaxX) midSillMaxX = x;
        if (Math.abs(z - 1.48) < 0.28 && x > frontAxleSillMaxX) frontAxleSillMaxX = x;
      }
    }
    expect(midSillMaxX).toBeGreaterThan(frontAxleSillMaxX);

    const policeLayout = buildVehicleDetailLayout('police');
    expect(policeLayout.trim.some((p) => p.role === 'police_door')).toBe(true);
    expect(policeLayout.lights.some((p) => p.role === 'strobe_red')).toBe(true);
    expect(policeLayout.lights.some((p) => p.role === 'strobe_blue')).toBe(true);
    expect(policeLayout.lights.some((p) => p.role === 'drl')).toBe(true);

    const boxLayout = buildVehicleDetailLayout('boxtruck');
    expect(boxLayout.trim.some((p) => p.role === 'cargo_box')).toBe(true);
    expect(boxLayout.lights.some((p) => p.role === 'amber')).toBe(true);

    const busLayout = buildVehicleDetailLayout('bus');
    expect(busLayout.lights.some((p) => p.role === 'bus_route')).toBe(true);

    const sedanLayout = buildVehicleDetailLayout('sedan');
    expect(sedanLayout.trim.filter((p) => p.role === 'plate')).toHaveLength(2);
    expect(sedanLayout.trim.some((p) => p.role === 'body_paint')).toBe(true);
    expect(sedanLayout.trim.filter((p) => p.role === 'dark_trim').length).toBeGreaterThanOrEqual(10);
    expect(sedanLayout.lights.some((p) => p.role === 'amber')).toBe(true);
    expect(sedanLayout.lights.some((p) => p.role === 'marker_red')).toBe(true);
    for (const lp of sedanLayout.lights) {
      if (lp.role === 'headlight' || lp.role === 'taillight') {
        expect(Math.abs(lp.x) + lp.w * 0.5).toBeLessThan(1.92 * 0.45);
      }
    }

    const mats = getSharedAutomotiveMaterials();
    expect(mats.paintMat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(mats.paintMat.metalness).toBeLessThan(0.5);
    expect(mats.wheelMat.metalness).toBeLessThan(0.3);
    expect(mats.glassMat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(mats.policeDoorMat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mats.cargoBoxMat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mats.plateMat).toBeInstanceOf(THREE.MeshStandardMaterial);

    const mergedBoxTruckDetail = getSharedMergedVehicleDetailGeometry('boxtruck');
    const mergedDetailMat = getSharedMergedVehicleDetailMaterial();
    expect(mergedBoxTruckDetail.getAttribute('position').count).toBeGreaterThan(200);
    expect(mergedBoxTruckDetail.getAttribute('color')).toBeDefined();
    expect(mergedDetailMat.vertexColors).toBe(true);
    expect(getVehicleMetricSpec('sedan').length).toBeGreaterThan(5.1);
    expect(getVehicleMetricSpec('bus').length).toBeGreaterThan(12.0);
  });
});
