export type DeviceTier = 'phone' | 'tablet' | 'desktop';
export type ImportedDistrictAsset =
  | 'coast'
  | 'urban'
  | 'newYork'
  | 'melbourne'
  | 'skyline'
  | 'energyPlant';

export interface ImportedDistrictSpec {
  id: string;
  asset: ImportedDistrictAsset;
  name: string;
  telemetryName: string;
  x: number;
  z: number;
  footprint: number;
  yaw: number;
  tier: DeviceTier;
}

export const IMPORTED_DISTRICTS: readonly ImportedDistrictSpec[] = [
  {
    id: 'bayfront-coast',
    asset: 'coast',
    name: 'Bayfront Coast District',
    telemetryName: 'BAYFRONT COAST DISTRICT',
    x: -6400,
    z: -5000,
    footprint: 2100,
    yaw: 0.1,
    tier: 'phone',
  },
  {
    id: 'southside-urban',
    asset: 'urban',
    name: 'Southside Urban District',
    telemetryName: 'SOUTHSIDE URBAN DISTRICT',
    x: 4800,
    z: -6500,
    footprint: 2150,
    yaw: -0.18,
    tier: 'phone',
  },
  {
    id: 'north-manhattan',
    asset: 'newYork',
    name: 'North Manhattan District',
    telemetryName: 'NORTH MANHATTAN DISTRICT',
    x: -3600,
    z: -8000,
    footprint: 2050,
    yaw: 0.06,
    tier: 'phone',
  },
  {
    id: 'melbourne-waterfront',
    asset: 'melbourne',
    name: 'Melbourne Waterfront District',
    telemetryName: 'MELBOURNE WATERFRONT DISTRICT',
    x: 5000,
    z: 1700,
    footprint: 1850,
    yaw: 0.23,
    tier: 'phone',
  },
  {
    id: 'leonida-skyline',
    asset: 'skyline',
    name: 'Leonida Skyline District',
    telemetryName: 'LEONIDA SKYLINE DISTRICT',
    x: -700,
    z: -8500,
    footprint: 2450,
    yaw: -0.05,
    tier: 'phone',
  },
  {
    id: 'leonida-energy-quarter',
    asset: 'energyPlant',
    name: 'Leonida Energy Quarter',
    telemetryName: 'LEONIDA ENERGY QUARTER',
    x: -8200,
    z: 100,
    footprint: 1800,
    yaw: 0.32,
    tier: 'phone',
  },
  {
    id: 'bayfront-annex',
    asset: 'coast',
    name: 'Bayfront Annex',
    telemetryName: 'BAYFRONT COAST ANNEX',
    x: -5000,
    z: -2200,
    footprint: 1850,
    yaw: -0.14,
    tier: 'tablet',
  },
  {
    id: 'southside-east',
    asset: 'urban',
    name: 'Southside East District',
    telemetryName: 'SOUTHSIDE EAST DISTRICT',
    x: 3600,
    z: -3000,
    footprint: 1460,
    yaw: 0.12,
    tier: 'tablet',
  },
  {
    id: 'manhattan-heights',
    asset: 'newYork',
    name: 'Manhattan Heights',
    telemetryName: 'MANHATTAN HEIGHTS',
    x: -2500,
    z: -4300,
    footprint: 1850,
    yaw: -0.22,
    tier: 'tablet',
  },
  {
    id: 'melbourne-basin',
    asset: 'melbourne',
    name: 'Melbourne Basin',
    telemetryName: 'MELBOURNE BASIN WATERFRONT',
    x: 4200,
    z: 2800,
    footprint: 1600,
    yaw: 0.04,
    tier: 'tablet',
  },
  {
    id: 'leonida-midtown',
    asset: 'skyline',
    name: 'Leonida Midtown Heights',
    telemetryName: 'LEONIDA MIDTOWN HEIGHTS',
    x: 800,
    z: -5200,
    footprint: 1980,
    yaw: 0.19,
    tier: 'tablet',
  },
  {
    id: 'energy-north',
    asset: 'energyPlant',
    name: 'Leonida Energy North',
    telemetryName: 'LEONIDA ENERGY NORTH',
    x: -6500,
    z: 2000,
    footprint: 1650,
    yaw: -0.28,
    tier: 'tablet',
  },
  {
    id: 'bayfront-west',
    asset: 'coast',
    name: 'Bayfront West District',
    telemetryName: 'BAYFRONT WEST DISTRICT',
    x: -7800,
    z: -2600,
    footprint: 1900,
    yaw: 0.26,
    tier: 'desktop',
  },
  {
    id: 'urban-east',
    asset: 'urban',
    name: 'Urban East District',
    telemetryName: 'URBAN EAST DISTRICT',
    x: 6000,
    z: -1500,
    footprint: 1850,
    yaw: -0.08,
    tier: 'desktop',
  },
  {
    id: 'north-manhattan-west',
    asset: 'newYork',
    name: 'North Manhattan West',
    telemetryName: 'NORTH MANHATTAN WEST',
    x: -5200,
    z: -6900,
    footprint: 1900,
    yaw: 0.16,
    tier: 'desktop',
  },
  {
    id: 'melbourne-south',
    asset: 'melbourne',
    name: 'Melbourne South Waterfront',
    telemetryName: 'MELBOURNE SOUTH WATERFRONT',
    x: 5600,
    z: 3100,
    footprint: 1650,
    yaw: -0.2,
    tier: 'desktop',
  },
  {
    id: 'skyline-south',
    asset: 'skyline',
    name: 'Leonida Skyline South',
    telemetryName: 'LEONIDA SKYLINE SOUTH',
    x: 1900,
    z: -3500,
    footprint: 1900,
    yaw: 0.09,
    tier: 'desktop',
  },
  {
    id: 'energy-south',
    asset: 'energyPlant',
    name: 'Leonida Energy South',
    telemetryName: 'LEONIDA ENERGY SOUTH',
    x: -7800,
    z: 3000,
    footprint: 1680,
    yaw: 0.31,
    tier: 'desktop',
  },
];

const TIER_RANK: Record<DeviceTier, number> = {
  phone: 0,
  tablet: 1,
  desktop: 2,
};

export function getImportedDistrictsForTier(tier: DeviceTier): readonly ImportedDistrictSpec[] {
  return IMPORTED_DISTRICTS.filter((district) => TIER_RANK[district.tier] <= TIER_RANK[tier]);
}

export function resolveImportedDistrictName(x: number, z: number): string | null {
  for (const district of IMPORTED_DISTRICTS) {
    const radius = district.footprint * 0.5;
    if (Math.hypot(x - district.x, z - district.z) <= radius) {
      return district.telemetryName;
    }
  }
  return null;
}
