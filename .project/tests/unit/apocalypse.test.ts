import { describe, expect, it } from 'vitest';
import { apocalypseHordes, apocalypseStreets, easyPopulation } from '../../../src/engine/apocalypse';
import { CITIES, nearestHordeSite, outbreakSites } from '../../../src/engine/outbreak';

const streets = { getGroundHeightAt: () => 0, queryBuildingAt: () => null };

describe('Apocalypse population', () => {
  it.each([['phone',4000], ['tablet',8000], ['desktop',16000]] as const)(
    'gives the %s world one zombie per starting Easy character', (tier, count) => {
      expect(easyPopulation(tier)).toBe(count);
      const all = [...apocalypseHordes(streets, easyPopulation(tier))];
      expect(all).toHaveLength(count);
      expect(new Set(all.map(z => z.x + ',' + z.z)).size).toBe(count);
      expect(new Set(all.map(z => z.hordeId))).toEqual(new Set(apocalypseStreets(streets).map(h => h.id)));
    });

  it('spreads 364 packs over separate streets within their city boundaries', () => {
    const base = outbreakSites('apocalypse');
    const sites = apocalypseStreets(streets);
    expect(sites).toHaveLength(364);
    for (const city of CITIES) expect(sites.some(site => site !== city && site.district === city.district)).toBe(true);
    expect(new Set(sites.map(h => h.id)).size).toBe(sites.length);
    for (const pack of sites.slice(base.length)) {
      expect(nearestHordeSite(pack.x, pack.z).district).toBe(pack.district);
      expect(sites.every(h => h === pack || Math.hypot(h.x-pack.x,h.z-pack.z) >= 245)).toBe(true);
    }
  });

  it('searches past blocked intersections and redistributes an underwater pack', () => {
    const terminal = outbreakSites('apocalypse').find(site => site.id === 29)!;
    const all = [...apocalypseHordes({
      getGroundHeightAt: x => x < -8100 ? -1 : 0,
      queryBuildingAt: (x,z) => Math.hypot(x-terminal.x, z-terminal.z) < 42
        ? { minX: -1900, maxX: -1780, minZ: 2100, maxZ: 2220, roofY: 12 } : null,
    }, 16000)];
    expect(all).toHaveLength(16000);
    expect(all.every(z => z.x >= -8100)).toBe(true);
    const airport = all.filter(z => z.hordeId === terminal.id);
    expect(airport.length).toBeGreaterThan(48);
    expect(airport.every(z => Math.hypot(z.x-terminal.x,z.z-terminal.z) >= 42)).toBe(true);
    expect(() => [...apocalypseHordes({...streets,getGroundHeightAt: () => -1},1)]).toThrow('No walkable streets');
  });
});
