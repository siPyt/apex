import { describe, expect, it } from 'vitest';
import { BuildingDirectory } from '../../../src/engine/world/buildingAccess';
import { DistrictDamage } from '../../../src/engine/world/districtDamage';
import { RuinedCity } from '../../../src/engine/world/ruinedCity';

describe('Neighborhood damage', () => {
  const downtown = { x:80, z:-96, hp:50 };
  const beach = { x:240, z:120, hp:50 };

  it.each([['easy',480], ['medium',360], ['hard',240]] as const)(
    '%s reaches full destruction after %i occupied seconds',
    (mode, duration) => {
      const damage = new DistrictDamage();
      const first = {...downtown};
      const second = {...beach};
      damage.update(mode,.1,[first],[]);
      expect(damage.revision).toBe(0);
      damage.update(mode,duration/2-.1,[first, {...downtown, hp:0}], [first]);
      expect(damage.at(first.x,first.z)).toBeCloseTo(.5);
      expect(damage.at(second.x,second.z)).toBe(0);
      damage.update(mode,duration,[{...first,hp:0}],[second]);
      expect(damage.at(first.x,first.z)).toBeCloseTo(.5);
      expect(damage.at(second.x,second.z)).toBe(1);
      damage.update(mode,duration/2,[],[first]);
      expect(damage.at(first.x,first.z)).toBe(1);
      const version = damage.revision;
      damage.update(mode,duration,[first],[second]);
      expect(damage.revision).toBe(version);
      damage.texture.dispose();
    });

  it('tracks the current street as an infected person moves across city limits', () => {
    const damage = new DistrictDamage();
    const walker = { ...downtown, city: 'elsewhere' };
    damage.update('hard',60,[walker],[]);
    expect(walker.city).toBe('DOWNTOWN LEONIDA SUPERTALLS');
    Object.assign(walker, beach);
    damage.update('hard',120,[],[walker]);
    expect(walker.city).toBe('OCEAN DRIVE & SOUTH BEACH');
    expect(damage.at(downtown.x,downtown.z)).toBeCloseTo(.25);
    expect(damage.at(beach.x,beach.z)).toBeCloseTo(.5);
    damage.texture.dispose();
  });

  it('adds rubble and fires without requiring a camera move and preserves damage after a clear', () => {
    const damage = new DistrictDamage();
    const buildings = new BuildingDirectory();
    buildings.add({minX: 2,maxX:25,minZ:2,maxZ:25,roofY:80},{use:'Offices'});
    const ruins = new RuinedCity({damage,buildings,getGroundHeightAt:()=>0,queryBuildingAt:()=>null},false);
    const [debris,fires] = ruins.root.children as import('three').InstancedMesh[];
    ruins.update(downtown,0);
    expect(debris.count).toBe(0);
    damage.update('hard',60,[{...downtown}],[]);
    ruins.update(downtown,60);
    const first = debris.count;
    expect(first).toBeGreaterThan(0);
    expect(fires.count).toBe(0);
    damage.update('hard',180,[],[]);
    ruins.update(downtown,240);
    expect(debris.count).toBe(first);
    damage.update('hard',180,[],[{...downtown}]);
    ruins.update(downtown,420);
    expect(debris.count).toBeGreaterThan(first);
    expect(fires.count).toBeGreaterThan(0);
    ruins.update({x:9000,z:-9000},421);
    expect(debris.count).toBe(0);
    ruins.update(downtown,422);
    expect(debris.count).toBeGreaterThan(first);
    ruins.dispose();
  });
});
