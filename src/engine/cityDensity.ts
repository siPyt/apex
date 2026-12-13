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

const CITY_DENSITY_BUDGETS: Record<DeviceTier, CityDensityBudget> = {
  phone: {
    roadVehicles: 36,
    initialRoadVehicles: 22,
    pedestrians: 42,
    initialPedestrians: 24,
    policeOfficers: 7,
    ambientVehicles: 520,
    ambientPedestrians: 560,
    highwayVehicles: 420,
    metroTrains: 18,
  },
  tablet: {
    roadVehicles: 96,
    initialRoadVehicles: 64,
    pedestrians: 120,
    initialPedestrians: 72,
    policeOfficers: 10,
    ambientVehicles: 1600,
    ambientPedestrians: 1700,
    highwayVehicles: 1200,
    metroTrains: 34,
  },
  desktop: {
    roadVehicles: 185,
    initialRoadVehicles: 132,
    pedestrians: 280,
    initialPedestrians: 155,
    policeOfficers: 14,
    ambientVehicles: 3500,
    ambientPedestrians: 3600,
    highwayVehicles: 2650,
    metroTrains: 56,
  },
};

export function getCityDensityBudget(deviceTier: DeviceTier): CityDensityBudget {
  return CITY_DENSITY_BUDGETS[deviceTier];
}
