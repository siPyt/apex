import { getCityDensityBudget } from './cityDensity';
import { CITIES, nearestHordeSite, OUTBREAK_RULES, outbreakSites, streetPositions } from './outbreak';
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

/** Fan out onto two other streets per city. Check the actual streets after
 * district loading and avoid sending a second pack to the same block. */
export function apocalypseStreets(world: Streets) {
  const sites = [...outbreakSites('apocalypse')];
  let id = Math.max(...sites.map(site => site.id));
  for (const city of CITIES) {
    for (const side of [-1, 1]) {
      for (let n = 0; n < 64; n++) {
        const angle = Math.atan2(city.dirZ, city.dirX) + side * Math.PI / 2 + n * 2.4;
        const radius = 240 + (n % 5) * 40;
        const dirX = Math.cos(angle), dirZ = Math.sin(angle);
        const x = city.x + radius * dirX, z = city.z + radius * dirZ;
        if (nearestHordeSite(x, z).district !== city.district ||
            sites.some(site => (site.x-x)**2 + (site.z-z)**2 < 190**2)) continue;
        const y = world.getGroundHeightAt(x, z, 0);
        if (y < -.04 || world.queryBuildingAt(x, z, 2, y)) continue;
        sites.push({ ...city, id: ++id, x, z, dirX: -dirX, dirZ: -dirZ });
        break;
      }
    }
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
