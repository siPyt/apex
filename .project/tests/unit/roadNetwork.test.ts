import { describe, expect, it } from 'vitest';
import {
  ROAD_CORRIDORS,
  buildSurfaceArterialRoutes,
  findCorridorAt,
  findCrossRoadForTurn,
  getRightHandLaneOffset,
  pickNearestRoadSpawns,
  pickSidewalkWalkSpots,
} from '../../../src/engine/world/roadNetwork';
import { IMPORTED_DISTRICTS } from '../../../src/engine/world/importedDistricts';
import { WORLD_BOUNDS, getGroundHeightAt } from '../../../src/engine/world/worldLayout';
import { resolveDistrictName } from '../../../src/engine/gameState';

describe('Greater Leonida road network & expanded geography', () => {
  it('enforces right-hand US traffic lane offsets for inner and outer lanes', () => {
    // Going South (+Z): right-hand lanes lie to the West (-X)
    expect(getRightHandLaneOffset('z', 1, 0)).toBeLessThan(0);
    expect(getRightHandLaneOffset('z', 1, 1)).toBeLessThan(getRightHandLaneOffset('z', 1, 0));
    // Going North (-Z): right-hand lanes lie to the East (+X)
    expect(getRightHandLaneOffset('z', -1, 0)).toBeGreaterThan(0);
    // Going East (+X): right-hand lanes lie to the South (+Z)
    expect(getRightHandLaneOffset('x', 1, 0)).toBeGreaterThan(0);
    // Going West (-X): right-hand lanes lie to the North (-Z)
    expect(getRightHandLaneOffset('x', -1, 0)).toBeLessThan(0);
  });

  it('finds valid perpendicular cross-streets for turns and blocks water turns', () => {
    // At Downtown Main St (x=0) & Flagler St (z=0), cross-street x-corridor at z=0 exists
    const cross = findCrossRoadForTurn('z', 0, 0);
    expect(cross).not.toBeNull();
    expect(cross?.axis).toBe('x');
    expect(cross?.coord).toBe(0);

    // Mid-block between Flagler (z=0) and 80m cross street (z=40) has no cross street
    expect(findCrossRoadForTurn('z', 0, 40)).toBeNull();

    // Overseas Hwy corridor (x=80) south over open water at z=3000 has no cross street
    expect(findCrossRoadForTurn('z', 80, 3000)).toBeNull();

    // Every imported district has intersecting local corridors
    const firstDist = IMPORTED_DISTRICTS[0];
    expect(findCorridorAt('z', firstDist.x, firstDist.z)).not.toBeNull();
    expect(findCorridorAt('x', firstDist.z, firstDist.x)).not.toBeNull();
  });

  it('spawns multi-axis surface traffic across Downtown, Islands, Airport, Keys, Port Vice, and highlands', () => {
    const hubs: Array<[number, number, string]> = [
      [0, 16, 'Downtown Leonida'],
      [1120, 0, 'Star Island'],
      [2040, 200, 'East Barrier Island'],
      [-1840, 2160, 'Vice Airport'],
      [160, 4040, 'Bahia Honda Key'],
      [3360, -1600, 'Port Vice Harbor'],
      [IMPORTED_DISTRICTS[0].x, IMPORTED_DISTRICTS[0].z, IMPORTED_DISTRICTS[0].name],
    ];

    for (const [hx, hz, label] of hubs) {
      const spawns = pickNearestRoadSpawns(hx, hz, 20, 380, 18, 3);
      expect(spawns.length, `${label} should produce drivable road spawns`).toBeGreaterThanOrEqual(4);
      for (const s of spawns) {
        const dist = Math.hypot(s.x - hx, s.z - hz);
        expect(dist).toBeGreaterThanOrEqual(20);
        expect(dist).toBeLessThanOrEqual(380);
      }
    }
  });

  it('provides sidewalk, boardwalk, beach, park, marina, and district walk spots', () => {
    const downtownWalkers = pickSidewalkWalkSpots(0, 16, 10, 220, 48, 7);
    expect(downtownWalkers.length).toBeGreaterThanOrEqual(20);

    const beachWalkers = pickSidewalkWalkSpots(340, 0, 8, 180, 48, 11);
    expect(beachWalkers.some((w) => w.zone === 'boardwalk' || w.zone === 'beach')).toBe(true);

    const highlandWalkers = pickSidewalkWalkSpots(
      IMPORTED_DISTRICTS[0].x,
      IMPORTED_DISTRICTS[0].z,
      8,
      260,
      24,
      5,
    );
    expect(highlandWalkers.some((w) => w.zone === 'district')).toBe(true);
  });

  it('defines closed arterial loops covering Downtown, Beaches, Keys, Airport, Port Vice, and highlands', () => {
    expect(ROAD_CORRIDORS.length).toBeGreaterThan(80);
    const loops = buildSurfaceArterialRoutes();
    expect(loops.length).toBeGreaterThanOrEqual(16);
    for (const loop of loops) {
      expect(loop.points.length).toBeGreaterThanOrEqual(4);
      const first = loop.points[0];
      const last = loop.points[loop.points.length - 1];
      expect(first[0]).toBe(last[0]);
      expect(first[1]).toBe(last[1]);
    }
  });

  it('expands landmasses, bridges, ground heights, and districts while staying within world bounds', () => {
    expect(WORLD_BOUNDS.minZ).toBeLessThanOrEqual(-10000);
    expect(WORLD_BOUNDS.maxZ).toBeGreaterThanOrEqual(5000);

    // Airport landmass & district label
    expect(getGroundHeightAt(-1840, 2160)).toBeGreaterThanOrEqual(0);
    expect(resolveDistrictName(-1840, 2160, 0)).toBe('VICE CITY INTL AIRPORT');

    // Fisher Reef Island & district label
    expect(getGroundHeightAt(2120, 2040)).toBeGreaterThanOrEqual(0);
    expect(resolveDistrictName(2120, 2040, 0)).toBe('FISHER REEF ISLAND // SOUTH BEACH');

    // Bahia Honda Key & Overseas South Bridge elevation
    expect(getGroundHeightAt(80, 4120)).toBeGreaterThanOrEqual(0);
    expect(resolveDistrictName(80, 4120, 0)).toBe('BAHIA HONDA KEY // OVERSEAS HWY');
    expect(getGroundHeightAt(80, 3540, 12)).toBeGreaterThan(3.5);

    // Port Vice Harbor & Grand Atlantic + North Biscayne Causeway Bridges
    expect(getGroundHeightAt(3340, -1600)).toBeGreaterThanOrEqual(0);
    expect(resolveDistrictName(3340, -1600, 0)).toBe('PORT VICE HARBOR // MOUNT VICE BAY');
    expect(getGroundHeightAt(2750, -1280, 14)).toBeGreaterThan(3.5);
    expect(getGroundHeightAt(1055, -1280, 14)).toBeGreaterThan(3.0);

    // Airport <-> Key Leonida South Bay Causeway Bridge (z = 2880)
    expect(getGroundHeightAt(-740, 2880, 14)).toBeGreaterThan(3.0);

    // Bayshore Canal cross-bridge smoothly arches from 0m at mainland curbs over canal below elevated I-95
    expect(getGroundHeightAt(-1102, 0, 0)).toBeCloseTo(0, 3);
    expect(getGroundHeightAt(-1080, 0, 0)).toBeGreaterThan(0.4);
    expect(getGroundHeightAt(-1080, 0, 0)).toBeLessThan(1.0);
    expect(getGroundHeightAt(-1058, 0, 0)).toBeCloseTo(0, 3);
    expect(getGroundHeightAt(-1080, 0, 15)).toBeGreaterThan(12);

    // Bridge-landing T-junctions allow turning onto island & causeway cross-streets
    expect(findCrossRoadForTurn('x', -640, 880, 6)).not.toBeNull();
    expect(findCrossRoadForTurn('z', 2000, 1280, 6)).not.toBeNull();
    expect(findCrossRoadForTurn('x', -1280, 3200, 6)).not.toBeNull();

    // Critical bridge arterial loops never slice across open ocean water between segments
    const loops = buildSurfaceArterialRoutes();
    for (const id of ['grand-atlantic-port-vice', 'overseas-keys-arterial', 'atlantic-islands-express']) {
      const loop = loops.find((l) => l.id === id);
      expect(loop).toBeDefined();
      for (let i = 1; i < loop!.points.length; i++) {
        const [x0, z0] = loop!.points[i - 1];
        const [x1, z1] = loop!.points[i];
        const midX = (x0 + x1) * 0.5;
        const midZ = (z0 + z1) * 0.5;
        expect(getGroundHeightAt(midX, midZ, 20), `${id} seg ${i} mid`).toBeGreaterThanOrEqual(-0.05);
      }
    }
  });
});
