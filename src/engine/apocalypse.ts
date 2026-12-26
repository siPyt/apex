import { getCityDensityBudget } from './cityDensity';
import { CITIES, OUTBREAK_RULES, outbreakSites } from './outbreak';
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

function* streetPositions(world: Streets, site: HordeSpawnConfig) {
  // A sunflower spiral keeps bodies separated and reaches streets beyond
  // obstructed intersections, including the airport terminal.
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 1; i <= 2400; i++) {
    const radius = 1.75 * Math.sqrt(i);
    const angle = i * goldenAngle + site.id;
    const x = site.x + radius * Math.cos(angle);
    const z = site.z + radius * Math.sin(angle);
    const y = world.getGroundHeightAt(x, z, 0);
    if (y < -.04 || world.queryBuildingAt(x, z, .8, y)) continue;
    yield { hordeId: site.id, x, y, z };
  }
}

/** Deal out one fixed roster across the map. Give each city's main horde
 * three places per round and its satellite packs one. A blocked site leaves
 * its share for the other streets instead of losing part of the population. */
export function* apocalypseHordes(world: Streets, population: number) {
  const packs = outbreakSites('apocalypse').map(site => ({
    positions: streetPositions(world, site),
    weight: CITIES.includes(site) ? 3 : 1,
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
        yield position.value;
        if (--population === 0) return;
      }
    }
    if (before === population) throw new Error('No walkable streets for the remaining Apocalypse hordes');
  }
}
