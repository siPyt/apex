import type { DeviceTier } from './world/importedDistricts';

export interface CityDensityBudget {
  roadVehicles: number;
  initialRoadVehicles: number;
  pedestrians: number;
  initialPedestrians: number;
  policeOfficers: number;
  ambientVehicles: number;
  ambientPedestrians: number;
  highwayVehicles: number;
  metroTrains: number;
}

// Including pedestrians, drivers and the opening Easy pack, these crowds
// give the three worlds 4,000, 8,000 and 16,000 non-player characters.
const CITY_DENSITY_BUDGETS: Record<DeviceTier, CityDensityBudget> = {
  phone: {
    roadVehicles: 24,
    initialRoadVehicles: 14,
    pedestrians: 24,
    initialPedestrians: 14,
    policeOfficers: 5,
    ambientVehicles: 400,
    ambientPedestrians: 3904,
    highwayVehicles: 320,
    metroTrains: 12,
  },
  tablet: {
    roadVehicles: 44,
    initialRoadVehicles: 26,
    pedestrians: 48,
    initialPedestrians: 28,
    policeOfficers: 7,
    ambientVehicles: 780,
    ambientPedestrians: 7860,
    highwayVehicles: 680,
    metroTrains: 18,
  },
  desktop: {
    roadVehicles: 72,
    initialRoadVehicles: 44,
    pedestrians: 88,
    initialPedestrians: 52,
    policeOfficers: 10,
    ambientVehicles: 1450,
    ambientPedestrians: 15792,
    highwayVehicles: 1500,
    metroTrains: 28,
  },
};

export function getCityDensityBudget(deviceTier: DeviceTier): CityDensityBudget {
  return CITY_DENSITY_BUDGETS[deviceTier];
}
