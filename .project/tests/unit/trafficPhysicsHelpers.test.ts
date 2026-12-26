import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import type { WorldVehicle } from '../../../src/engine/viceCityWorld';
import {
  constrainCalmPedestrianStep,
  createBridgeSafeTurnArc,
  evaluateBezierTurn,
  resolveActiveVehicleCollisions,
  resolveCharacterVsVehicles,
  testVehicleHitCharacter,
} from '../../../src/engine/world/trafficPhysicsHelpers';
import { findCorridorAt } from '../../../src/engine/world/roadNetwork';

function makeDummyVehicle(
  id: number,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  driveAxis: 'x' | 'z' = 'z',
  driveDir = 1,
): WorldVehicle {
  const body = new CANNON.Body({
    mass: 1500,
    shape: new CANNON.Box(new CANNON.Vec3(0.95, 0.65, 2.3)),
    position: new CANNON.Vec3(x, y, z),
  });
  body.velocity.set(vx, 0, vz);
  const yaw =
    driveAxis === 'z' ? (driveDir > 0 ? 0 : Math.PI) : driveDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  body.quaternion.setFromEuler(0, yaw, 0);

  return {
    id,
    name: 'Test Sedan',
    mesh: new THREE.Group(),
    driverMesh: new THREE.Group(),
    hasDriver: true,
    wheels: [],
    body,
    paintMat: new THREE.MeshPhysicalMaterial(),
    originalColor: 0xffffff,
    isHeld: false,
    isThrown: false,
    exploded: false,
    respawnTimer: 0,
    driveAxis,
    roadCoord: 0,
    laneCoord: driveAxis === 'z' ? x : z,
    laneIndex: 0,
    driveDir,
    baseSpeed: 20,
  };
}

describe('Bridge-safe vehicle turns, car collisions, roadkill, and calm sidewalk rules', () => {
  it('avoids a second vehicle sweep for open pavement and stationary roof support', () => {
    const car = makeDummyVehicle(1, 0, .65, 0, 0, 0);
    let visits = 0;
    const vehicles = [car];
    Object.defineProperty(vehicles, 0, { get() { visits++; return car; } });
    expect(resolveCharacterVsVehicles(30, 0, 0, .44, vehicles).hit).toBeNull();
    expect(visits).toBe(1);
    visits = 0;
    expect(resolveCharacterVsVehicles(0, 1.3, 0, .44, vehicles).roofSupportY).toBeCloseTo(1.3);
    expect(visits).toBe(1);
    visits = 0;
    expect(resolveCharacterVsVehicles(0, 0, 0, .44, vehicles).hit?.vehicle).toBe(car);
    expect(visits).toBe(2);
  });

  it('builds smooth curved 90° intersection turns and rejects turns off bridge railings into ocean water', () => {
    const cross = findCorridorAt('x', 0, 0)!;
    expect(cross).not.toBeNull();

    const car = makeDummyVehicle(1, -3.4, 0.7, -14, 0, 18, 'z', 1);
    const arc = createBridgeSafeTurnArc(car, cross, 1, 0);
    expect(arc).not.toBeNull();
    expect(arc!.turnState.active).toBe(true);

    const mid = evaluateBezierTurn(arc!.turnState, 0.5);
    const end = evaluateBezierTurn(arc!.turnState, 1.0);
    expect(Math.hypot(mid.tangentX, mid.tangentZ)).toBeCloseTo(1, 5);
    expect(end.tangentX).toBeGreaterThan(0.95);
    expect(end.z).toBeCloseTo(arc!.newLaneCoord, 3);

    // Turning onto open ocean water off Fisher Reef bridge should be rejected
    const oceanCar = makeDummyVehicle(2, 2003.4, 2.5, 1460, 0, 18, 'z', 1);
    const bridgeFakeCorridor = { ...cross, coord: 1460, minAlong: 1840, maxAlong: 2320 };
    expect(createBridgeSafeTurnArc(oceanCar, bridgeFakeCorridor, 1, 0)).toBeNull();
  });

  it('prevents vehicles from driving through each other by separating overlaps and damping closing velocity', () => {
    const carA = makeDummyVehicle(1, -3.4, 0.67, 10.0, 0, 20, 'z', 1);
    const carB = makeDummyVehicle(2, -3.4, 0.67, 11.4, 0, 0, 'z', 1);

    resolveActiveVehicleCollisions([carA, carB]);

    const distAfter = Math.hypot(
      carA.body.position.x - carB.body.position.x,
      carA.body.position.z - carB.body.position.z,
    );
    expect(distAfter).toBeGreaterThan(1.4);
    expect(carA.body.velocity.z).toBeLessThan(20);
    expect(carA.brakeHoldTimer ?? 0).toBeGreaterThan(0);

    // Perpendicular T-bone intersection overlap is also separated
    const perpA = makeDummyVehicle(3, 0, 0.67, 0.5, 0, 16, 'z', 1);
    const perpB = makeDummyVehicle(4, 0.6, 0.67, 0.5, 16, 0, 'x', 1);
    resolveActiveVehicleCollisions([perpA, perpB]);
    const perpDist = Math.hypot(
      perpA.body.position.x - perpB.body.position.x,
      perpA.body.position.z - perpB.body.position.z,
    );
    expect(perpDist).toBeGreaterThan(0.6);
  });

  it('detects high-speed vehicle impacts against pedestrians on the street while ignoring sidewalk bystanders', () => {
    const fastCar = makeDummyVehicle(1, -3.4, 0.67, 10, 0, 22, 'z', 1);
    expect(testVehicleHitCharacter(fastCar, -3.4, 0, 11.2)).toBe(true);
    expect(testVehicleHitCharacter(fastCar, -15.4, 0, 11.2)).toBe(false);

    const parkedCar = makeDummyVehicle(2, -3.4, 0.67, 10, 0, 0, 'z', 1);
    expect(testVehicleHitCharacter(parkedCar, -3.4, 0, 10.5)).toBe(false);
  });

  it('keeps calm pedestrians strictly on sidewalks mid-block while allowing painted crosswalk crossings', () => {
    // Stepping off mid-block curb onto x = 11.5 at z = 40 gets clamped onto curb (>= 13.2)
    const midBlock = constrainCalmPedestrianStep(14.5, 40, 11.5, 40);
    expect(midBlock.hitCurb).toBe(true);
    expect(midBlock.x).toBeGreaterThanOrEqual(13.2);

    // Crossing through painted intersection crosswalk (z = 15, x = 10 -> 8) is permitted
    const crosswalk = constrainCalmPedestrianStep(13.6, 15, 10.0, 15.0);
    expect(crosswalk.hitCurb).toBe(false);
    expect(crosswalk.x).toBeCloseTo(10.0, 4);
  });

  it('gives outer-lane right turns a generous arc and separates sedans from long buses without ghosting', () => {
    const cross = findCorridorAt('x', 0, 0)!;
    const outerRightCar = makeDummyVehicle(5, -7.8, 0.7, -17.3, 0, 18, 'z', 1);
    outerRightCar.laneIndex = 1;
    const outerArc = createBridgeSafeTurnArc(outerRightCar, cross, -1, 1);
    expect(outerArc).not.toBeNull();
    expect(outerArc!.turnState.arcLen).toBeGreaterThan(12);

    // Long bus (halfL=5.4) stopped in traffic colliding with trailing sedan separates cleanly
    const sedan = makeDummyVehicle(6, -3.4, 0.67, 5.0, 0, 22, 'z', 1);
    const bus = makeDummyVehicle(7, -3.4, 1.4, 11.2, 0, 0, 'z', 1);
    bus.body.shapes[0] = new CANNON.Box(new CANNON.Vec3(1.22, 1.38, 5.4));
    resolveActiveVehicleCollisions([sedan, bus]);
    expect(Math.abs(bus.body.position.z - sedan.body.position.z)).toBeGreaterThan(6.4);
  });

  it('blocks APEX, civilians, SWAT, and zombies from walking through stopped or rotated cars and guides go-around tangents', () => {
    const parkedCar = makeDummyVehicle(8, 0, 0.65, 10, 0, 0, 'z', 1);
    // Rotate parked car 35 deg diagonally to exercise full 2D oriented OBB math
    const yaw = THREE.MathUtils.degToRad(35);
    parkedCar.body.quaternion.setFromEuler(0, yaw, 0);

    // Stepping into the side/front-quarter of the rotated car pushes strictly outside its hull
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const tryX = rx * 0.55 + fx * 0.8;
    const tryZ = 10 + rz * 0.55 + fz * 0.8;

    const res = resolveCharacterVsVehicles(tryX, 0, tryZ, 0.42, [parkedCar], fx, fz);
    expect(res.hit).not.toBeNull();
    const outDx = res.x - parkedCar.body.position.x;
    const outDz = res.z - parkedCar.body.position.z;
    const outSide = Math.abs(outDx * rx + outDz * rz);
    expect(outSide).toBeGreaterThanOrEqual(0.95 + 0.42 - 1e-3);
    // Go-around tangent guides toward the nearer (+front) bumper
    expect(res.hit!.tangentX * fx + res.hit!.tangentZ * fz).toBeGreaterThan(0.5);

    // Standing on top of the car roof (y >= carTopY - 0.38 = 1.30 - 0.38 = 0.92) gives solid roof support
    const onRoof = resolveCharacterVsVehicles(0, 1.28, 10, 0.42, [parkedCar]);
    expect(onRoof.hit).toBeNull();
    expect(onRoof.roofSupportY).toBeCloseTo(1.3, 3);
  });
});
