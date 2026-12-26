import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSpatialColliderSolver, type InteriorZone } from '../../../src/engine/viceCityWorld';
import { BuildingDirectory, doorway, indoorLanding, upperFloors, type BuildingUse } from '../../../src/engine/world/buildingAccess';
import { BuildingFloor, FLOOR_LAYER } from '../../../src/engine/world/buildingFloor';

const lobby: InteriorZone = {
  cx: -5, cz: 40, minX: -15, maxX: 5, minZ: 25, maxZ: 55,
  floorY: 0, ceilY: 4.55, roofY: 38, rotY: 0, doorOffset: -2, theme: 'lobby',
};

describe('Street and lobby access', () => {
  it('indexes late arrivals across grid edges and excludes props, disabled buildings and upper stories', () => {
    const world = createSpatialColliderSolver();
    const b = { minX: -79, maxX: -59, minZ: 65, maxZ: 79, roofY: 25, disabled: false };
    world.registerCollider(b);
    const entrance = (x: number, z: number, y = 10) => world.buildings.entrance(x, y, z);
    expect(entrance(-82, 72)).toBeNull();
    const shop = { ...b, access: { use: 'Cafe' as const, streetY: 10, topY: 52 } };
    world.registerCollider(shop);
    expect(entrance(-82, 72)).toMatchObject({ use: 'Cafe', roofY: 52, floors: 10 });
    expect(entrance(-70, 81)?.bounds).toBe(shop);
    expect(entrance(-70, 63, 17)).toBeNull();
    expect(entrance(-70, 63, 0)).toBeNull();
    expect(world.buildings.entrance(-70, 0, 63, 0)?.use).toBe('Cafe');
    expect(world.buildings.overlaps(-67, -52, 69, 75)).toBe(true);
    expect(world.buildings.overlaps(-40, -30, 69, 75)).toBe(false);
    expect(world.buildings.overlaps(400, 450, 20, 90)).toBe(false);
    expect(entrance(-70, 85)).toBeNull();
    world.registerCollider({ ...shop, minX: -96, maxX: -84 });
    expect(entrance(-83, 72)?.cx).toBe(-90);
    shop.disabled = true;
    expect(entrance(-70, 81)).toBeNull();
  });

  it('follows the signed doorway offset on each face and preserves the walk-in level', () => {
    expect(doorway(lobby)).toMatchObject({ x: -7, z: 55 });
    expect(indoorLanding(lobby, x => x === -7 ? lobby : null)).toEqual({ x: -7.8, z: 53.4 });
    expect(indoorLanding(lobby, () => lobby)).toEqual({ x: -5, z: 40 });
    expect(doorway({ ...lobby, rotY: Math.PI })).toMatchObject({ x: -7, z: 25 });
    expect(doorway({ ...lobby, rotY: -Math.PI / 2 })).toMatchObject({ x: -15, z: 38 });
    expect(doorway({ ...lobby, rotY: Math.PI / 2, doorOffset: undefined })).toMatchObject({ x: 5, z: 40 });
    expect(upperFloors({ ...lobby, roofY: 6 })).toBeNull();
    expect(upperFloors(lobby)).toMatchObject({ lobby, use: 'Offices', floors: 9 });
    expect(upperFloors({ ...lobby, theme: 'motel_room' })?.use).toBe('Hotel');
    expect(upperFloors({ ...lobby, theme: 'hood_house' })?.use).toBe('Apartments');
    expect(upperFloors({ ...lobby, theme: 'plant_control' })?.use).toBe('Workshop');
  });
});

function makeFloor(use: BuildingUse, width: number, level = 0) {
  const directory = new BuildingDirectory();
  directory.add({ minX: 14, maxX: 14 + width, minZ: 24, maxZ: 24 + width, roofY: 16 }, { use });
  return new BuildingFloor(directory.entrance(12, 0, 25)!, level, new THREE.Vector3(12, 0, 25));
}

describe('Furnished interiors', () => {
  const uses: BuildingUse[] = ['Cafe', 'House', 'Hotel', 'Offices', 'Workshop', 'Apartments', 'Terminal'];
  it.each(uses)('can walk from entry to lift and supplies in both wide and narrow %s rooms', use => {
    for (const width of [8, 13, 16, 20, 36]) {
      for (const level of [0, 1]) {
        const floor = makeFloor(use, width, level);
        const { cx, minZ, floorY, maxZ } = floor.zone;
        const { grid, spawn, supplies } = floor;
        expect(floor.action(spawn)).toBe('street');
        const walk = (x: number, z: number, tx: number, tz: number) =>
          grid.resolveCharacterWallStep(x, z, tx, tz, 0.42, floorY);
        const approach = walk(cx, spawn.z, cx, minZ + 1.8);
        expect(approach.hitWall).toBe(false);
        expect(floor.action(new THREE.Vector3(approach.x, floorY, approach.z))).toBe('next');
        const toCase = walk(approach.x, approach.z, supplies.x, approach.z);
        const pos = new THREE.Vector3(toCase.x, floorY, toCase.z);
        expect(floor.action(pos), `width ${width} level ${level}`).toBe('supplies');
        floor.setCollected(true);
        expect(floor.action(pos)).not.toBe('supplies');
        expect(walk(cx, spawn.z, cx, maxZ + 2).z).toBeLessThan(maxZ);
        expect(walk(cx, spawn.z, cx, minZ - 2).z).toBeGreaterThan(minZ);
        expect(floor.root.children).toHaveLength(3);
        expect(floor.root.children.every(obj => obj.layers.isEnabled(FLOOR_LAYER))).toBe(true);
        floor.dispose();
      }
    }
  });

  it('supports both lift directions, a direct roof, a stable loot key and disposal', () => {
    const floor = makeFloor('Offices', 18, 1);
    const { cx, minZ, floorY } = floor.zone;
    const at = (x: number) => new THREE.Vector3(cx + x, floorY, minZ + 1);
    expect(floor.action(at(-1))).toBe('previous');
    expect(floor.action(at(0))).toBe('next');
    expect(floor.action(at(1))).toBe('roof');
    const top = makeFloor('Offices', 18, 2);
    expect(top.action(at(0))).toBe('roof');
    expect(top.key).not.toBe(floor.key);
    const repeat = makeFloor('Offices', 18, 1);
    expect(repeat.key).toBe(floor.key);
    expect(repeat.supplies.equals(floor.supplies)).toBe(true);
    const scene = new THREE.Scene();
    scene.add(floor.root);
    const mesh = floor.root.children[0] as THREE.InstancedMesh;
    const released = vi.spyOn(mesh.geometry, 'dispose');
    floor.dispose();
    expect(scene.children).toHaveLength(0);
    expect(released).toHaveBeenCalledOnce();
    top.dispose();
    repeat.dispose();
  });
});
