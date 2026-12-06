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
    roadVehicles: 42,
    initialRoadVehicles: 24,
    pedestrians: 56,
    initialPedestrians: 28,
    policeOfficers: 7,
    ambientVehicles: 520,
    ambientPedestrians: 560,
    highwayVehicles: 600,
    metroTrains: 28,
  },
  tablet: {
    roadVehicles: 80,
    initialRoadVehicles: 48,
    pedestrians: 112,
    initialPedestrians: 56,
    policeOfficers: 14,
    ambientVehicles: 1100,
    ambientPedestrians: 1200,
    highwayVehicles: 1200,
    metroTrains: 40,
  },
  desktop: {
    roadVehicles: 140,
    initialRoadVehicles: 84,
    pedestrians: 200,
    initialPedestrians: 100,
    policeOfficers: 22,
    ambientVehicles: 2200,
    ambientPedestrians: 2400,
    highwayVehicles: 2400,
    metroTrains: 56,
  },
};

export function getCityDensityBudget(deviceTier: DeviceTier): CityDensityBudget {
  return CITY_DENSITY_BUDGETS[deviceTier];
}
