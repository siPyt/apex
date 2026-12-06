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
    roadVehicles: 60,
    initialRoadVehicles: 42,
    pedestrians: 72,
    initialPedestrians: 40,
    policeOfficers: 10,
    ambientVehicles: 900,
    ambientPedestrians: 900,
    highwayVehicles: 680,
    metroTrains: 28,
  },
  tablet: {
    roadVehicles: 110,
    initialRoadVehicles: 78,
    pedestrians: 140,
    initialPedestrians: 80,
    policeOfficers: 18,
    ambientVehicles: 1800,
    ambientPedestrians: 1900,
    highwayVehicles: 1350,
    metroTrains: 40,
  },
  desktop: {
    roadVehicles: 180,
    initialRoadVehicles: 128,
    pedestrians: 260,
    initialPedestrians: 145,
    policeOfficers: 28,
    ambientVehicles: 3400,
    ambientPedestrians: 3600,
    highwayVehicles: 2600,
    metroTrains: 56,
  },
};

export function getCityDensityBudget(deviceTier: DeviceTier): CityDensityBudget {
  return CITY_DENSITY_BUDGETS[deviceTier];
}
