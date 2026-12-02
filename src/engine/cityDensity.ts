import type { DeviceTier } from './world/importedDistricts';

export interface CityDensityBudget {
  roadVehicles: number;
  initialRoadVehicles: number;
  pedestrians: number;
  initialPedestrians: number;
  policeOfficers: number;
  highwayVehicles: number;
  metroTrains: number;
}

const CITY_DENSITY_BUDGETS: Record<DeviceTier, CityDensityBudget> = {
  phone: {
    roadVehicles: 24,
    initialRoadVehicles: 12,
    pedestrians: 24,
    initialPedestrians: 8,
    policeOfficers: 4,
    highwayVehicles: 480,
    metroTrains: 24,
  },
  tablet: {
    roadVehicles: 48,
    initialRoadVehicles: 24,
    pedestrians: 64,
    initialPedestrians: 16,
    policeOfficers: 9,
    highwayVehicles: 960,
    metroTrains: 36,
  },
  desktop: {
    roadVehicles: 96,
    initialRoadVehicles: 32,
    pedestrians: 128,
    initialPedestrians: 24,
    policeOfficers: 16,
    highwayVehicles: 1920,
    metroTrains: 48,
  },
};

export function getCityDensityBudget(deviceTier: DeviceTier): CityDensityBudget {
  return CITY_DENSITY_BUDGETS[deviceTier];
}
