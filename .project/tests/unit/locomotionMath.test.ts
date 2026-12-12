import {
  approachAngle,
  approachPlanarVelocity,
  zombieCadenceStep,
} from '../../../src/engine/locomotionMath';

describe('natural locomotion math', () => {
  it('accelerates and decelerates instead of snapping velocity', () => {
    const accelerated = approachPlanarVelocity(
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      2,
      6,
      0.5,
    );
    expect(accelerated.x).toBeCloseTo(1);
    expect(accelerated.z).toBe(0);

    const stopped = approachPlanarVelocity(accelerated, { x: 0, z: 0 }, 2, 6, 0.5);
    expect(stopped.x).toBeCloseTo(0);
  });

  it('turns through the shortest arc with a bounded angular speed', () => {
    const start = Math.PI - 0.1;
    const target = -Math.PI + 0.1;
    const turned = approachAngle(start, target, 1, 0.1);
    expect(Math.abs(target - turned)).toBeCloseTo(2 * Math.PI - 0.1, 1);
    expect(turned).toBeGreaterThan(start);
  });

  it('locks zombie foot cadence to actual ground travel (zero stationary drift) and scales stride by archetype', () => {
    expect(zombieCadenceStep(0, 'sprinter', 0.016)).toBe(0);
    expect(zombieCadenceStep(0.02, 'brute', 0.016)).toBe(0);

    const bruteStep = zombieCadenceStep(4.5, 'brute', 0.1);
    const sprinterStep = zombieCadenceStep(4.5, 'sprinter', 0.1);
    const leaperStep = zombieCadenceStep(4.5, 'leaper', 0.1);
    expect(bruteStep).toBeGreaterThan(0);
    expect(sprinterStep).toBeGreaterThan(bruteStep);
    expect(leaperStep).toBeGreaterThan(sprinterStep);
  });
});
