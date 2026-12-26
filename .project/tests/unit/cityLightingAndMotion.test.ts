import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CitySunMap } from '../../../src/engine/world/citySunMap';
import { districtFacade, districtGarden, districtPaving } from '../../../src/engine/world/districtMaterials';
import { BuildingDirectory, InteriorIndex } from '../../../src/engine/world/buildingAccess';
import type { InteriorZone } from '../../../src/engine/viceCityWorld';
import { FollowMotion, cameraKick, groundFov } from '../../../src/engine/followMotion';

describe('Building shadows and indoor navigation', () => {
  it('casts north-lit silhouettes to the southwest and lengthens them toward dusk', () => {
    const map = new CitySunMap(128, 128);
    map.bake([{minX:-4,maxX:4,minZ:-4,maxZ:4,roofY:40}]);
    const texel = (x: number,z: number) => {
      const i = ((z+64)*128+x+64)*4;
      return Array.from(map.texture.image.data.slice(i,i+4));
    };
    expect(texel(0,0)).toEqual([20,20,20,255]);
    expect(texel(-5,10)[0]).toBeGreaterThan(0);
    expect(texel(-28,50)[0]).toBe(0);
    expect(texel(-28,50)[1]).toBeGreaterThan(0);
    expect(texel(5,-10)).toEqual([0,0,0,0]);
    expect(texel(4,0)[3]).toBeGreaterThan(texel(5,0)[3]);
    map.bake([]);
    expect(texel(0,0)).toEqual([0,0,0,0]);
  });

  it('keeps the tallest overlapping roof, clips edges and excludes disabled buildings', () => {
    const map = new CitySunMap(64,64);
    const sites = new BuildingDirectory();
    for (const height of [80,40,100]) {
      sites.add({minX:-85,maxX:15,minZ:-70,maxZ:14,roofY:height,disabled:height===100}, {use:'Offices'});
    }
    expect([...sites.streetBuildings()]).toHaveLength(2);
    map.bake(sites.streetBuildings());
    expect(map.texture.image.data[2]).toBe(40);
    expect(map.texture.image.data.at(-2)).toBe(0);
  });

  it('uses the same map on street, garden and facade with an invariant window seed', () => {
    const map = new CitySunMap(100,64);
    for (const surface of [districtFacade(map), districtGarden(map), districtPaving(map)]) {
      type Shader = Parameters<typeof surface.onBeforeCompile>[0];
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as Shader;
      surface.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      expect(shader.uniforms.citySunMap.value).toBe(map.texture);
      expect(shader.fragmentShader).toContain('ceilingY-cityPoint.y');
      expect(shader.fragmentShader).not.toContain('floor(blockXZ-localP.xz)');
    }
  });

  it('includes walk-in doors across cell boundaries and lifts offset from a building', () => {
    const index = new InteriorIndex();
    const zone = {minX:-138, maxX:-121, minZ:119, maxZ:143, cx:-130, cz:131,
      floorY:0, ceilY:4, roofY:50, rotY:0, theme:'lobby', roofX:-512, roofZ:101} as InteriorZone;
    index.add(zone);
    expect(index.nearby(-128,128)).toContain(zone);
    expect(index.nearby(-301,120)).toContain(zone);
    expect(index.nearby(-523,101)).toContain(zone);
    expect(index.nearby(500,0)).toHaveLength(0);
  });
});

describe('Follow camera', () => {
  it('responds to ground speed and keeps contact impulses bounded', () => {
    expect(groundFov(0,0)).toBe(51);
    expect(groundFov(10,0)).toBeGreaterThan(groundFov(3.65,0));
    expect(groundFov(23,0)).toBe(61);
    expect(cameraKick(0,0,0)).toEqual({side:0,lift:0,pull:0});
    expect(cameraKick(0,0,1).side).toBe(-cameraKick(0,0,-1).side);
    for (let i=0;i<120;i++) {
      const kick = cameraKick(i/60,3,1);
      expect(Math.abs(kick.lift)).toBeLessThan(.17);
      expect(Math.abs(kick.pull)).toBeLessThan(.27);
    }
  });

  it('settles to the same flight framing at 30 and 120 Hz, then levels off', () => {
    function fly(hz: number) {
      const camera = new FollowMotion();
      for (let i=0;i<hz;i++) camera.step(1/hz,255,0,.52,false,true,0,0);
      return camera;
    }
    const a = fly(30), b = fly(120);
    expect(a.roll).toBeCloseTo(b.roll,5);
    expect(a.lift).toBeCloseTo(b.lift,5);
    expect(a.lift).toBeGreaterThan(.5);
    for (let i=0;i<60;i++) a.step(1/60,0,0,0,true,false,0,0);
    expect(a.lift).toBeCloseTo(0,4);
    expect(a.roll).toBeCloseTo(0,3);
  });
});
