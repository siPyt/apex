import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createLeonidaAtmosphereController } from '../../../src/engine/hdriEnvironment';
import { RescueDispatch } from '../../../src/engine/rescueDispatch';
import { BuildingDirectory, supplyKey } from '../../../src/engine/world/buildingAccess';
import { BuildingFloor } from '../../../src/engine/world/buildingFloor';

describe('Coastal weather', () => {
  it('keeps a clear skyline, follows the sun through rain and night, and releases the cloud tile', () => {
    const scene = new THREE.Scene();
    const fog = scene.fog = new THREE.FogExp2(0, 0.002);
    const renderer = {} as THREE.WebGLRenderer;
    const controller = createLeonidaAtmosphereController(renderer, scene);
    const { uniforms } = (scene.getObjectByName('CoastalSky') as THREE.Mesh<
      THREE.BoxGeometry, THREE.ShaderMaterial>).material;
    const dispose = vi.spyOn(uniforms.noiseTile.value, 'dispose');
    const sun = new THREE.DirectionalLight();
    const hemi = new THREE.HemisphereLight();
    for (const mode of ['noon', 'sunset', 'night'] as const) {
      for (const rain of [false, true]) {
        const direction = controller.apply(mode, rain, sun, hemi, scene, renderer);
        for (let i = 0; i < 120; i++) controller.stepAdaptation?.(0.05, false, sun, hemi, scene, renderer);
        expect(uniforms.sun.value.equals(direction)).toBe(true);
        expect(uniforms.storm.value).toBe(Number(rain));
        const opacity = 1 - Math.exp(-Math.pow(fog.density * 500, 2));
        if (rain) expect(opacity).toBeGreaterThan(0.1);
        else expect(opacity).toBeLessThan(0.05);
      }
    }
    expect(uniforms.wind.value).toBeGreaterThan(0);
    controller.dispose?.();
    expect(dispose).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);
  });
});

describe('Rescue dispatch', () => {
  const resident = { id: 2, x: 35, z: 0, hp: 3, deadTimer: 0, rescuedTimer: 0, isPolice: false, underAttack: true };
  const player = { x: 0, z: 0 };
  const empty = new Set<string>();

  it('only tracks living civilians under attack and stays with the target until the danger passes', () => {
    const calls = new RescueDispatch();
    const directory = new BuildingDirectory();
    const cue = (...people: typeof resident[]) => calls.cue(10, player, people, directory, empty, null, false);
    expect(cue({ ...resident, isPolice: true }, { ...resident, hp: 0 }, { ...resident, deadTimer: 1 },
      { ...resident, rescuedTimer: 1 }, { ...resident, underAttack: false }, { ...resident, x: 180 })).toBeNull();
    expect(cue(resident)?.phase).toBe('rescue');
    const closer = { ...resident, id: 9, x: 12 };
    expect(cue(closer, resident)?.destination?.x).toBe(35);
    calls.rescued(9);
    expect(calls.collect(10)).toBe(false);
    expect(cue(closer, { ...resident, hp: 0 })?.destination?.x).toBe(12);
    expect(cue()).toBeNull();
  });

  it('skips looted sites, finds an accessible entrance, marks a case and awards one bonus per call', () => {
    const calls = new RescueDispatch();
    const buildings = new BuildingDirectory();
    const collected = new Set<string>();
    const cue = (now: number, floor: BuildingFloor | null = null) =>
      calls.cue(now, player, [resident], buildings, collected, floor, !!floor);
    expect(cue(0)?.phase).toBe('rescue');
    calls.rescued(2);
    expect(cue(1)?.destination).toBeUndefined();
    for (const x of [15, -40, 85]) {
      buildings.add({ minX: x - 7, maxX: x + 7, minZ: -10, maxZ: 10, roofY: 32 }, { use: 'Offices' });
    }
    const nearest = buildings.closestSupply(0, 0, collected)!;
    expect(nearest.site.cx).toBe(15);
    collected.add(supplyKey(nearest.site, 0));
    const door = cue(4)!.destination!;
    const site = buildings.entrance(door.x, 0, door.z)!;
    expect(site.cx).toBe(-40);
    site.bounds.disabled = true;
    const next = cue(5)!.destination!;
    const office = buildings.entrance(next.x, 0, next.z)!;
    expect(office.cx).toBe(85);
    const floor = new BuildingFloor(office, 0, new THREE.Vector3());
    expect(cue(6, floor)?.destination).toBe(floor.supplies);
    expect(floor.action(floor.supplies)).toBe('supplies');
    collected.add(floor.key);
    expect(cue(7, floor)?.destination).toBeUndefined();
    expect(calls.collect(8)).toBe(true);
    expect(calls.collect(9)).toBe(false);
    expect(cue(10)?.phase).toBe('complete');
    expect(cue(20)).toBeNull();
    expect(cue(28)?.phase).toBe('rescue');
    floor.dispose();
  });
});
