import { BLOCK, districtRadius, type ImportedDistrictSpec } from './importedDistricts';
import { distanceToHighwayNetwork } from './transitNetwork';
import type { BuildingUse } from './buildingAccess';

export interface DistrictPlot {
  x: number;
  z: number;
  width: number;
  depth: number;
  floors: number;
  podium: number;
  setback: number;
  use: BuildingUse;
  style: number;
  tint: number;
  crown?: 'spire' | 'pyramid' | 'plant' | 'beacon';
}

const stone = [0xf1e7d6, 0xb9cbcf, 0xb98669, 0xded5ca, 0x6b8393, 0xe6cfac];
const brick = [0x954f38, 0x874c43, 0xa66451, 0xe3dbc8, 0x91786b, 0xc8b08e];
const shop = [0xc4aa81, 0xd9d3bd, 0xab755b, 0xaba497, 0x98846f, 0xcc9577];
const glass = [0x416880, 0x6fadae, 0x7194ad, 0x315163, 0x507f92, 0x447b85];

export function planDistrict(spec: ImportedDistrictSpec, dense = true) {
  let seed = Math.imul(spec.x, 2654435761) ^ spec.z;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const radius = districtRadius(spec);
  const waterfront = spec.asset === 'coast' || spec.asset === 'melbourne';
  const market = spec.asset === 'urban';
  const downtown = spec.asset === 'newYork';
  const skyline = spec.asset === 'skyline';
  const industrial = spec.asset === 'energyPlant';
  const peak = { skyline: 82, newYork: 72, urban: 44, coast: 53, melbourne: 61, energyPlant: 27 }[spec.asset];
  const plots: DistrictPlot[] = [];
  const parks: Array<{ x: number; z: number }> = [];
  // Keep the avenue and its sidewalks clear even at the widest podium.
  const lot = BLOCK - 28;
  const focusX = (random() - 0.5) * radius * 0.7;
  const focusZ = (random() - 0.5) * radius * 0.7;
  for (let dx = -radius + BLOCK / 2; dx < radius; dx += BLOCK) {
    for (let dz = -radius + BLOCK / 2; dz < radius; dz += BLOCK) {
      const cx = spec.x + dx, cz = spec.z + dz;
      const density = Math.max(0.08, 1 - Math.hypot(dx - focusX, dz - focusZ) / (radius * 1.22));
      const before = plots.length;
      // A campus with ponds to the north, a market strip, a central business
      // district or an industrial estate, following each source model.
      const green = spec.asset === 'coast' && dz < -radius * 0.51;
      if (!green && random() > (industrial ? 0.19 : skyline || downtown ? 0.025 : 0.069)) {
        const splitX = dense && random() < 0.49;
        const splitZ = dense && random() < (splitX ? 0.32 : 0.52);
        const w = market ? lot/3 : splitX ? lot / 2 : lot;
        const d = market ? lot/2 : splitZ ? lot / 2 : lot;
        for (let i = 0; i < lot; i += w) {
          for (let j = 0; j < lot; j += d) {
            const x = cx - lot / 2 + i + w / 2;
            const z = cz - lot / 2 + j + d / 2;
            const width = market ? 21 : Math.floor(w * (0.62 + random() * 0.29));
            const depth = market ? 32 : Math.floor(d * (0.62 + random() * 0.29));
            // Elevated highway decks, pillars and station approaches cross at arbitrary angles.
            if (distanceToHighwayNetwork(x, z) < 16 + Math.hypot(width, depth) * 0.5) continue;
            const landmark = density > 0.64 && random() < 0.15;
            const skyscraper = skyline || landmark || random() < density * (downtown ? 1.4 : 0.67);
            const floors = market ? 1 + Math.floor(random() * 2.4)
              : industrial ? 2 + Math.floor(random()*4)
              : spec.asset === 'coast' && !(dx > radius * .4 && dz < 0) ? 3 + Math.floor(random()*5)
              : spec.asset === 'melbourne' && density < .62 ? 1 + Math.floor(random()*5)
              : skyscraper
              ? Math.round(6 + peak * density * (landmark ? 1.12 : 0.32 + random() * 0.58))
              : 2 + Math.floor(random() * (industrial ? 5 : 10));
            const style = market ? 3 : industrial ? 2 : spec.asset === 'coast' ? 0 : skyscraper && random() < 0.77 ? 0 : 1 + Math.floor(random() * 3);
            const use: BuildingUse = industrial ? 'Workshop' :
              floors <= 3 ? 'Cafe' : waterfront && random() < 0.42 ? 'Hotel' :
                style === 0 || random() < 0.35 ? 'Offices' : 'Apartments';
            const podium = floors > 11 && random() < 0.84 ? 2 + Math.floor(random() * 4) : 0;
            const setback = podium ? Math.floor(Math.min(width, depth) * (0.09 + random() * 0.09)) : 0;
            const palette = market ? shop : style === 0 ? glass : downtown ? brick : stone;
            const tint = palette[Math.floor(random() * palette.length)];
            plots.push({ x, z, width, depth, floors, podium, setback, use, style, tint });
          }
        }
      }
      if (plots.length === before) parks.push({ x: cx, z: cz });
    }
  }
  const crown = downtown ? 'spire' : industrial ? 'plant' :
    spec.asset === 'melbourne' ? 'pyramid' : spec.asset === 'coast' ? 'beacon' : undefined;
  if (crown) {
    const landmark = plots.filter(p => Math.min(p.width,p.depth) >= 42)
      .sort((a,b) => Math.hypot(a.x-spec.x,a.z-spec.z) - Math.hypot(b.x-spec.x,b.z-spec.z))[0];
    if (landmark) {
      landmark.crown = crown;
      landmark.floors = industrial ? 30 : downtown ? 92 : waterfront && spec.asset === 'melbourne' ? 69 : 38;
      landmark.style = 0;
      landmark.use = industrial ? 'Workshop' : 'Offices';
      landmark.tint = downtown ? 0x52708b : 0x235477;
      landmark.podium = industrial ? 0 : 4;
      landmark.setback = industrial ? 0 : 6;
    }
  }
  return { plots, parks };
}
