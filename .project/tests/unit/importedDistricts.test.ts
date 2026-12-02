import {
  IMPORTED_DISTRICTS,
  getImportedDistrictsForTier,
  resolveImportedDistrictName,
} from '../../../src/engine/world/importedDistricts';
import { WORLD_BOUNDS } from '../../../src/engine/world/worldLayout';
import {
  distanceToHighwayNetwork,
  getTransitNetworkScale,
  projectMetroRampHeight,
} from '../../../src/engine/world/transitNetwork';

describe('imported city district layout', () => {
  it('integrates every shipped city model across the expanded map', () => {
    expect(IMPORTED_DISTRICTS).toHaveLength(18);
    expect(new Set(IMPORTED_DISTRICTS.map((district) => district.asset))).toEqual(
      new Set(['coast', 'urban', 'newYork', 'melbourne', 'skyline', 'energyPlant']),
    );
  });

  it('adds city coverage in tablet and desktop tiers', () => {
    expect(getImportedDistrictsForTier('tablet')).toHaveLength(12);
    expect(getImportedDistrictsForTier('desktop')).toHaveLength(18);
  });

  it('places every city footprint inside the playable world', () => {
    for (const district of IMPORTED_DISTRICTS) {
      const radius = district.footprint * 0.5;
      expect(district.x - radius).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
      expect(district.x + radius).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
      expect(district.z - radius).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
      expect(district.z + radius).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
    }
  });

  it('reports imported district names instead of generic mountain terrain', () => {
    expect(resolveImportedDistrictName(-6400, -5000)).toBe('BAYFRONT COAST DISTRICT');
    expect(resolveImportedDistrictName(5000, 1700)).toBe('MELBOURNE WATERFRONT DISTRICT');
    expect(resolveImportedDistrictName(0, 0)).toBeNull();
  });

  it('spans more than a hundred kilometres of highway and more than fifty kilometres of metro', () => {
    const scale = getTransitNetworkScale();
    expect(scale.highwayKm).toBeGreaterThan(100);
    expect(scale.subwayKm).toBeGreaterThan(50);
  });

  it('connects every imported city center to the highway network', () => {
    for (const district of IMPORTED_DISTRICTS) {
      expect(distanceToHighwayNetwork(district.x, district.z), district.id).toBeLessThanOrEqual(1);
    }
  });

  it('provides a continuous walkable subway entrance from street level to the platform', () => {
    const entrance = {
      stationX: 0,
      stationZ: 0,
      startX: 0,
      startZ: 44,
      directionX: 0,
      directionZ: -1,
      length: 44,
      streetY: 0,
      subwayY: -13.5,
    };
    expect(projectMetroRampHeight(0, 44, 0, entrance)).toBe(0);
    expect(projectMetroRampHeight(0, 22, -6.75, entrance)).toBeCloseTo(-6.75);
    expect(projectMetroRampHeight(0, 0, -13.5, entrance)).toBeCloseTo(-13.5);
    expect(projectMetroRampHeight(7, 22, -6.75, entrance)).toBeNull();
  });
});
