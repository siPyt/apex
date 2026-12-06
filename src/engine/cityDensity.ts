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
    roadVehicles: 64,
    initialRoadVehicles: 44,
    pedestrians: 84,
    initialPedestrians: 48,
    policeOfficers: 6,
    ambientVehicles: 960,
    ambientPedestrians: 960,
    highwayVehicles: 720,
    metroTrains: 28,
  },
  tablet: {
    roadVehicles: 116,
    initialRoadVehicles: 82,
    pedestrians: 160,
    initialPedestrians: 92,
    policeOfficers: 10,
    ambientVehicles: 1900,
    ambientPedestrians: 1960,
    highwayVehicles: 1400,
    metroTrains: 40,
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
