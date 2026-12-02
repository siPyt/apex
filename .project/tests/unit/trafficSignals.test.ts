import { getTrafficLightState } from '../../../src/engine/world/streetPropsAndVehicles';

describe('Leonida traffic signals', () => {
  it('never gives crossing traffic green lights at the same time', () => {
    for (let t = 0; t < 60; t += 0.25) {
      const eastWest = getTrafficLightState('x', 0, 0, t);
      const northSouth = getTrafficLightState('z', 0, 0, t);
      expect(eastWest === 'green' && northSouth === 'green').toBe(false);
    }
  });

  it('cycles through green, yellow and red with an all-red clearance', () => {
    expect(getTrafficLightState('x', 0, 0, 0)).toBe('green');
    expect(getTrafficLightState('x', 0, 0, 13)).toBe('yellow');
    expect(getTrafficLightState('x', 0, 0, 15)).toBe('red');
    expect(getTrafficLightState('z', 0, 0, 17)).toBe('green');
    expect(getTrafficLightState('z', 0, 0, 28.75)).toBe('yellow');
  });
});
