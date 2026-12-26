import { describe, expect, it } from 'vitest';
import { apocalypseHordes, easyPopulation } from '../../../src/engine/apocalypse';
import { outbreakSites } from '../../../src/engine/outbreak';

const streets = { getGroundHeightAt: () => 0, queryBuildingAt: () => null };

describe('Apocalypse population', () => {
  it.each([['phone',470], ['tablet',914], ['desktop',1712]] as const)(
    'gives the %s world one zombie per starting Easy character', (tier, count) => {
      expect(easyPopulation(tier)).toBe(count);
      const all = [...apocalypseHordes(streets, easyPopulation(tier))];
      expect(all).toHaveLength(count);
      expect(new Set(all.map(z => z.x + ',' + z.z)).size).toBe(count);
      expect(new Set(all.map(z => z.hordeId))).toEqual(new Set(outbreakSites('apocalypse').map(h => h.id)));
    });

  it('searches past blocked intersections and redistributes an underwater pack', () => {
    const terminal = outbreakSites('apocalypse').find(site => site.id === 29)!;
    const all = [...apocalypseHordes({
      getGroundHeightAt: x => x < -8100 ? -1 : 0,
      queryBuildingAt: (x,z) => Math.hypot(x-terminal.x, z-terminal.z) < 42
        ? { minX: -1900, maxX: -1780, minZ: 2100, maxZ: 2220, roofY: 12 } : null,
    }, 1712)];
    expect(all).toHaveLength(1712);
    expect(all.every(z => z.x >= -8100)).toBe(true);
    const airport = all.filter(z => z.hordeId === terminal.id);
    expect(airport.length).toBeGreaterThan(48);
    expect(airport.every(z => Math.hypot(z.x-terminal.x,z.z-terminal.z) >= 42)).toBe(true);
    expect(() => [...apocalypseHordes({...streets,getGroundHeightAt: () => -1},1)]).toThrow('No walkable streets');
  });
});
