import type { ViceCityEnvironment } from './viceCityWorld';
import { HORDE_SPAWN_CONFIGS, type HordeSpawnConfig } from './world/worldLayout';

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'apocalypse'] as const;
export type Difficulty = typeof DIFFICULTIES[number];

export const OUTBREAK_RULES = {
  easy:       { label: 'Easy',       group: 48,  flanks: 0, threat: 1, exposureSeconds: 75, warningSeconds: 30, ruinSeconds: 480 },
  medium:     { label: 'Medium',     group: 96,  flanks: 1, threat: 2, exposureSeconds: 55, warningSeconds: 22, ruinSeconds: 360 },
  hard:       { label: 'Hard',       group: 160, flanks: 2, threat: 3, exposureSeconds: 35, warningSeconds: 14, ruinSeconds: 240 },
  apocalypse: { label: 'Apocalypse',            threat: 5, exposureSeconds: 0 },
} as const;

// The map has several starting intersections in Downtown and South Beach.
// Preserve map order and give every named district one vote in the draw.
export const CITIES = HORDE_SPAWN_CONFIGS.filter((site, i, sites) =>
  sites.findIndex(other => other.district === site.district) === i);
const districtByPack = new Map(HORDE_SPAWN_CONFIGS.map(site => [site.id, site.district]));

export function outbreakSites(mode: Difficulty, roll = Math.random()): readonly HordeSpawnConfig[] {
  switch (mode) {
    case 'easy': return [CITIES[Math.min(CITIES.length - 1, Math.floor(roll * CITIES.length))]];
    case 'medium': return CITIES.filter((_, i) => i % 2 === 0);
    case 'hard': return CITIES;
    case 'apocalypse': return HORDE_SPAWN_CONFIGS;
  }
}

interface Location { x: number; z: number }
type Streets = Pick<ViceCityEnvironment, 'getGroundHeightAt' | 'queryBuildingAt'>;

/** Find open streets in this city's own catchment. Check closer avenues
 * first, then the outer blocks. Space separate packs beyond their layouts. */
export function* neighboringStreets(world: Streets, city: HordeSpawnConfig, occupied: readonly Location[]) {
  const direction = Math.atan2(city.dirZ, city.dirX) + Math.PI / 2;
  for (let n = 0; n < 320; n++) {
    const angle = direction + n * Math.PI * (3 - Math.sqrt(5));
    const radius = 290 + (n % 5) * 25 + Math.min(440, Math.floor(n / 20) * 64);
    const dirX = Math.cos(angle), dirZ = Math.sin(angle);
    const x = city.x + radius * dirX, z = city.z + radius * dirZ;
    if (nearestHordeSite(x,z).district !== city.district ||
        occupied.some(site => (site.x-x)**2 + (site.z-z)**2 < 245**2)) continue;
    const y = world.getGroundHeightAt(x,z,0);
    if (y < -.04 || world.queryBuildingAt(x,z,2,y)) continue;
    yield { ...city, x, z, dirX: -dirX, dirZ: -dirZ };
  }
}

export function* streetPositions(world: Streets, site: Pick<HordeSpawnConfig, 'id' | 'x' | 'z'>) {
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

/** Keep the whole outbreak within its city, with twice as many attackers
 * on the main street. Resolve the extra streets lazily after collision setup. */
export function* cityHordePositions(world: Streets, city: HordeSpawnConfig, flanks: number,
  directors: HordeSpawnConfig[]) {
  const main = streetPositions(world, city);
  const lanes = [{ site: city, positions: main }];
  const streets = neighboringStreets(world, city, directors);
  let id = Math.max(...HORDE_SPAWN_CONFIGS.map(site => site.id), ...directors.map(site => site.id));
  for (let n = 0; n < flanks; n++) {
    const next = streets.next();
    if (next.done) break;
    const site = { ...next.value, id: ++id };
    directors.push(site);
    lanes.push({ site, positions: streetPositions(world, site) });
  }
  while (lanes.length) {
    for (let lane = 0; lane < lanes.length; lane++) {
      const { site, positions } = lanes[lane];
      const share = site === city ? 2 : 1;
      for (let i = 0; i < share; i++) {
        const next = positions.next();
        if (next.done) {
          lanes.splice(lane--, 1);
          break;
        }
        yield { ...next.value, district: city.district, site };
      }
    }
  }
}

/** Pick a walkable line to a real member of the opening pack. The nominal
 * centre can be inside a station, a plaza or even an airport terminal. */
export function openingStreet(world: Streets, pack: readonly Location[]) {
  for (const distance of [44, 32, 22, 14]) {
    for (const { x, z } of pack) {
      for (const [dx,dz] of [[0,1],[1,0],[0,-1],[-1,0],[.6,.8],[-.8,.6],[-.6,-.8],[.8,-.6]]) {
        let y = world.getGroundHeightAt(x,z,0);
        let clear = true;
        for (let m=1; m<=distance; m++) {
          const px = x + dx*m, pz = z + dz*m;
          const floor = world.getGroundHeightAt(px,pz,0);
          if (floor < -.04 || Math.abs(floor-y) > .65 || world.queryBuildingAt(px,pz,.65,floor)) {
            clear = false;
            break;
          }
          y = floor;
        }
        if (clear) return {
          x: x+dx*distance, y: Math.max(0,y), z: z+dz*distance, yaw: Math.atan2(dx,dz),
          civilian: {x: x+dx*distance*.32, z: z+dz*distance*.32},
        };
      }
    }
  }
}

interface Infected extends Location { hp: number; hordeId: number; y: number; city?: string }

export function nearestHordeSite(x: number, z: number) {
  let closest = HORDE_SPAWN_CONFIGS[0];
  let best = Infinity;
  for (const site of HORDE_SPAWN_CONFIGS) {
    const d = (site.x-x)**2 + (site.z-z)**2;
    if (d < best) {
      closest = site;
      best = d;
    }
  }
  return closest;
}

// A bite across a district boundary starts a new outbreak there. Keep the
// attacker's pack for steering, and count the victim's city for containment.
export function infectionCity(x: number, z: number, hordeId: number) {
  const site = nearestHordeSite(x, z);
  return (site.x-x)**2 + (site.z-z)**2 < 600 ** 2 ? site.district : districtByPack.get(hordeId);
}

export interface OutbreakStatus {
  mode: Difficulty;
  active: number;
  remaining: number;
  initialPopulation?: number;
  carrierSeconds?: number;
  turned: number;
  target?: { city: string; distance: number; bearing: number; damage?: number };
}

/** Include dormant survivors. Crossing a streaming boundary must never
 * count as saving a city. The nearest actual zombie guides the next trip. */
export function outbreakStatus(mode: Difficulty, player: Location, yaw: number, turned: number,
  active: readonly Infected[], distant: readonly Infected[],
  options: { initialPopulation?: number; carrierSeconds?: number; damage?: { at(x: number, z: number): number } } = {},
): OutbreakStatus {
  const affected = new Set<string>();
  let remaining = 0, best = Infinity;
  let nearest: Infected | undefined;
  for (const group of [active, distant]) {
    for (const z of group) {
      if (z.hp <= 0) continue;
      remaining++;
      const city = z.city ?? districtByPack.get(z.hordeId);
      if (city) affected.add(city);
      const d = (z.x - player.x) ** 2 + (z.z - player.z) ** 2;
      if (d < best) { nearest = z; best = d; }
    }
  }
  return {
    mode, remaining, active: affected.size, turned,
    initialPopulation: options.initialPopulation, carrierSeconds: options.carrierSeconds,
    target: nearest && {
      city: nearest.city ?? districtByPack.get(nearest.hordeId) ?? 'Leonida',
      distance: Math.round(Math.sqrt(best)),
      damage: options.damage?.at(nearest.x, nearest.z),
      bearing: Math.atan2(nearest.x - player.x, player.z - nearest.z) + yaw,
    },
  };
}

/** A finite set of residents sharing the opening streets with distant
 * infected. Hand the encounter to normal AI as soon as it comes into view.
 * Only a living, reachable attacker can finish the swing off screen. */
export interface Resident extends Location {
  id: number;
  attacker: number;
  deadline: number;
  strikeAt?: number;
  // Only present when a real pursuit leaves the active street.
  pursuit?: { hp: number; heading: number; police: boolean; lastStep: number };
}

export function advanceExposure(resident: Resident, now: number, inReach: boolean) {
  if (!inReach) {
    resident.strikeAt = undefined;
    return false;
  }
  if (now < resident.deadline) return false;
  resident.strikeAt ??= now + .54 * .46;
  return now >= resident.strikeAt;
}
