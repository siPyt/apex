import {
  approachAngle,
  approachPlanarVelocity,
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
});
