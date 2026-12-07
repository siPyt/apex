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
    roadVehicles: 165,
    initialRoadVehicles: 118,
    pedestrians: 250,
    initialPedestrians: 140,
    policeOfficers: 14,
    ambientVehicles: 3200,
    ambientPedestrians: 3300,
    highwayVehicles: 2450,
    metroTrains: 52,
  },
  tablet: {
    roadVehicles: 175,
    initialRoadVehicles: 125,
    pedestrians: 265,
    initialPedestrians: 148,
    policeOfficers: 14,
    ambientVehicles: 3350,
    ambientPedestrians: 3450,
    highwayVehicles: 2550,
    metroTrains: 54,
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
