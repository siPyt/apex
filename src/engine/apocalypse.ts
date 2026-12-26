import { getCityDensityBudget } from './cityDensity';
import { CITIES, neighboringStreets, OUTBREAK_RULES, outbreakSites, streetPositions } from './outbreak';
import type { ViceCityEnvironment } from './viceCityWorld';
import type { DeviceTier } from './world/importedDistricts';
import type { HordeSpawnConfig } from './world/worldLayout';

/** Each live road car starts with one driver. Police are already pedestrians.
 * Ambient traffic meshes have no occupants, and Apex plays in both worlds. */
export function easyPopulation(tier: DeviceTier): number {
  const budget = getCityDensityBudget(tier);
  return budget.pedestrians + budget.ambientPedestrians + budget.roadVehicles + OUTBREAK_RULES.easy.group;
}

type Streets = Pick<ViceCityEnvironment, 'getGroundHeightAt' | 'queryBuildingAt'>;

/** Fill streets in rounds. If a waterfront or a narrow district runs out
 * of space, let other cities use the remaining slots. */
export const APOCALYPSE_PACKS = 364;
export function apocalypseStreets(world: Streets) {
  const sites = [...outbreakSites('apocalypse')];
  let id = Math.max(...sites.map(site => site.id));
  const streets = CITIES.map(city => neighboringStreets(world, city, sites));
  while (sites.length < APOCALYPSE_PACKS) {
    const before = sites.length;
    for (const street of streets) {
      const next = street.next();
      if (!next.done) sites.push({ ...next.value, id: ++id });
      if (sites.length === APOCALYPSE_PACKS) break;
    }
    if (sites.length === before) break;
  }
  return sites;
}

/** Allocate a larger share to the main outbreak in each city. A blocked
 * site leaves its share for other streets, keeping the full population. */
export function* apocalypseHordes(world: Streets, population: number, sites: readonly HordeSpawnConfig[] = apocalypseStreets(world)) {
  const packs = sites.map(site => ({
    positions: streetPositions(world, site),
    district: site.district,
    weight: CITIES.includes(site) ? 4 : 1,
  }));
  while (population > 0) {
    const before = population;
    for (const pack of packs) {
      for (let n = 0; n < pack.weight; n++) {
        const position = pack.positions.next();
        if (position.done) {
          pack.weight = 0;
          break;
        }
        yield { ...position.value, district: pack.district };
        if (--population === 0) return;
      }
    }
    if (before === population) throw new Error('No walkable streets for the remaining Apocalypse hordes');
  }
}
