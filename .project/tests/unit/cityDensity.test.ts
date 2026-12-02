import { describe, expect, it } from 'vitest';
import { getCityDensityBudget } from '../../../src/engine/cityDensity';

describe('Leonida city population density', () => {
  it('scales dense road, sidewalk and highway populations by device tier', () => {
    const phone = getCityDensityBudget('phone');
    const tablet = getCityDensityBudget('tablet');
    const desktop = getCityDensityBudget('desktop');

    expect(phone.roadVehicles).toBeGreaterThanOrEqual(24);
    expect(tablet.pedestrians).toBeGreaterThan(phone.pedestrians);
    expect(desktop.pedestrians).toBeGreaterThan(tablet.pedestrians);
    expect(desktop.highwayVehicles).toBeGreaterThanOrEqual(1_500);
  });

  it('starts enough traffic immediately and progressively fills the remaining budget', () => {
    for (const tier of ['phone', 'tablet', 'desktop'] as const) {
      const budget = getCityDensityBudget(tier);
      expect(budget.initialRoadVehicles).toBeLessThan(budget.roadVehicles);
      expect(budget.initialPedestrians).toBeLessThan(budget.pedestrians);
      expect(budget.policeOfficers).toBeLessThan(budget.pedestrians);
    }
  });
});
