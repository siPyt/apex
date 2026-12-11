import { describe, it, expect } from 'vitest';
import {
  applyPoliceShots,
  createInitialPlayerState,
  getScaledZombieStats,
  applyDamageToPlayer,
  regeneratePlayerVitals,
  registerZombieKill,
  registerCivilianSaved,
  computeRadialImpact,
  pickZombieArchetype,
  isCivilianWithinRescueRange,
  findSegmentObstruction,
  SUPER_PUNCH_LAUNCH_SPEED,
  ZOMBIE_FLIGHT_GRAVITY,
  computeImpactFlipRate,
  computeSuperPunchVelocity,
  isZombieWithinPunchReach,
  resolveNearestFlatPitch,
} from '../../../src/engine/combatMath';
import {
  createInitialTelemetry,
  resolveDistrictName,
  DEFAULT_CHARACTER_SKINS,
} from '../../../src/engine/gameState';
import {
  CANAL_CROSS_BRIDGES_Z,
  getGroundHeightAt,
  isCityParkBlock,
} from '../../../src/engine/world/worldLayout';
import {
  getHillsideLayout,
  isHillsideDevelopmentAt,
} from '../../../src/engine/world/hillsideSuburbs';

describe('Apex Sovereign Open-World Combat, Invulnerability & Rescue Math (AAA)', () => {
  it('requires three police shots to eliminate a zombie at any health value', () => {
    expect(applyPoliceShots(65, 0)).toBe(65);
    expect(applyPoliceShots(65, 1)).toBeCloseTo(65 * (2 / 3));
    expect(applyPoliceShots(65, 2)).toBeCloseTo(65 / 3);
    expect(applyPoliceShots(65, 3)).toBe(0);
    expect(applyPoliceShots(190, 3)).toBe(0);
  });

  it('initializes Sovereign as 100% invulnerable with starting wrath and zero rescues', () => {
    const state = createInitialPlayerState();
    expect(state.hp).toBe(100);
    expect(state.shield).toBe(100);
    expect(state.invulnerable).toBe(true);
    expect(state.civiliansSaved).toBe(0);
    expect(state.score).toBe(0);
  });

  it('keeps Black Adam 100% invulnerable to all zombie attacks', () => {
    const initial = createInitialPlayerState();
    const afterGroundSwarm = applyDamageToPlayer(initial, 999, false);
    const afterAirSwarm = applyDamageToPlayer(initial, 500, true);

    expect(afterGroundSwarm.hp).toBe(100);
    expect(afterGroundSwarm.shield).toBe(100);
    expect(afterAirSwarm.hp).toBe(100);
    expect(afterAirSwarm.invulnerable).toBe(true);
  });

  it('raises player score primarily when saving civilians in the open world', () => {
    let state = createInitialPlayerState();
    state = registerCivilianSaved(state);
    expect(state.civiliansSaved).toBe(1);
    expect(state.score).toBe(1000);

    for (let i = 0; i < 4; i++) {
      state = registerCivilianSaved(state);
    }
    expect(state.civiliansSaved).toBe(5);
    expect(state.score).toBeGreaterThan(5000);
  });

  it('scales fast zombie HP and speed with Outbreak Intensity while attackDamage stays 0', () => {
    const lvl1 = getScaledZombieStats('sprinter', 1);
    const lvl5 = getScaledZombieStats('sprinter', 5);
    expect(lvl5.maxHp).toBeGreaterThan(lvl1.maxHp);
    expect(lvl5.speed).toBeGreaterThan(lvl1.speed);
    expect(lvl5.attackDamage).toBe(0);
  });

  it('decays combo timer cleanly in regeneratePlayerVitals', () => {
    const active = { ...createInitialPlayerState(), combo: 4, comboTimer: 1.0 };
    const mid = regeneratePlayerVitals(active, 0.4, 2.0);
    const expired = regeneratePlayerVitals(mid, 1.0, 2.0);

    expect(mid.combo).toBe(4);
    expect(expired.combo).toBe(0);
    expect(regeneratePlayerVitals(active, 0, 1).combo).toBe(4);
  });

  it('charges SHAZAM wrath and escalates outbreak intensity on zombie kills', () => {
    let state = createInitialPlayerState();
    for (let i = 0; i < 25; i++) {
      state = registerZombieKill(state, i % 3 === 0 ? 'brute' : 'sprinter');
    }
    expect(state.kills).toBe(25);
    expect(state.wrath).toBe(100);
    expect(state.threatLevel).toBeGreaterThanOrEqual(2);
  });

  it('computes radial falloff damage and impulse for hurled Ferrari explosions and SHAZAM strikes', () => {
    const directHit = computeRadialImpact(0, 22, 520, 46);
    const midHit = computeRadialImpact(10, 22, 520, 46);
    const outOfRange = computeRadialImpact(30, 22, 520, 46);

    expect(directHit.hit).toBe(true);
    expect(directHit.damage).toBe(520);
    expect(midHit.damage).toBeLessThan(directHit.damage);
    expect(outOfRange.hit).toBe(false);
  });

  it('selects zombie archetypes and resolves districts up to the stratosphere', () => {
    expect(pickZombieArchetype(1, 0.2)).toBe('sprinter');
    expect(pickZombieArchetype(1, 0.9)).toBe('leaper');
    expect(pickZombieArchetype(2, 0.95)).toBe('brute');
    expect(pickZombieArchetype(3, 0.7)).toBe('leaper');
    expect(pickZombieArchetype(5, 0.9)).toBe('brute');

    expect(resolveDistrictName(0, 0, 1500)).toBe('UPPER STRATOSPHERE // LEONIDA');
    expect(resolveDistrictName(0, 0, 500)).toBe('CLOUD DECK // VICE SKYLINE');
    expect(resolveDistrictName(320, 0, 10)).toBe('OCEAN DRIVE & SOUTH BEACH');
    expect(resolveDistrictName(900, 0, 10)).toBe('STAR ISLAND BAY & ATLANTIC');
    expect(resolveDistrictName(-400, -280, 10)).toBe('STOCKYARD INDUSTRIAL PLANTS');
    expect(resolveDistrictName(0, -400, 10)).toBe('CORAL GABLES GATED ESTATES');
    expect(resolveDistrictName(-280, 240, 10)).toBe('SOUTHSIDE HOOD & BACK ALLEYS');
    expect(resolveDistrictName(-500, 0, 10)).toBe('WEST VICE INDUSTRIAL & BAY');
    expect(resolveDistrictName(0, -800, 10)).toBe('NORTH BEACH CONDOS');
    expect(resolveDistrictName(0, 400, 10)).toBe('VICE PORT & HARBOR');
    expect(resolveDistrictName(0, 0, 10)).toBe('DOWNTOWN LEONIDA SUPERTALLS');
    expect(resolveDistrictName(195, 195, 10)).toBe('NEON PALM BOULEVARD');

    expect(createInitialTelemetry().isLoadingAssets).toBe(true);
    expect(DEFAULT_CHARACTER_SKINS.length).toBe(3);
  });

  it('provides sculpted city parks, rolling foothills, and 1,100m+ flyable mountain summits', () => {
    expect(isCityParkBlock(-40, 120)).toBe(true);
    expect(isCityParkBlock(-1400, -920)).toBe(true);
    expect(isCityParkBlock(40, 40)).toBe(false);

    // Park grassy hills rise cleanly above street level while Downtown avenues stay at 0
    expect(getGroundHeightAt(0, 0)).toBe(0);
    expect(getGroundHeightAt(-45, 115)).toBeGreaterThan(0.5);
    expect(getGroundHeightAt(-1370, -890)).toBeGreaterThan(8.0);

    // Northern Foothill Overlook, Mount Leonida Summit, Bluehorn Range & Mount Vice Island
    expect(getGroundHeightAt(-220, -3160)).toBeGreaterThan(200);
    expect(getGroundHeightAt(-360, -5560)).toBeGreaterThan(1100);
    expect(getGroundHeightAt(-5160, 240)).toBeGreaterThan(950);
    expect(getGroundHeightAt(4500, -2160)).toBeGreaterThan(550);

    expect(resolveDistrictName(-45, 115, 4)).toBe('EMERALD COMMONS PARK');
    expect(resolveDistrictName(-220, -3160, 240)).toBe('LEONIDA FOOTHILLS & PINE FORESTS');
    expect(resolveDistrictName(-360, -5560, 1220)).toBe('MOUNT LEONIDA ALPINE PEAKS');
    expect(resolveDistrictName(4640, -2200, 640)).toBe('MOUNT VICE VOLCANIC ISLAND');
  });

  it('uses relative vertical distance for civilian rescues so elevated players succeed and high flyers do not rescue through roofs', () => {
    // Elevated plaza (both hero & civilian at y=6m, 2m apart horizontally -> within range)
    expect(isCivilianWithinRescueRange(12, 6, 12, 10, 6, 12)).toBe(true);
    // Street civilian (y=0) with hero hovering 12m overhead -> out of range
    expect(isCivilianWithinRescueRange(12, 0, 12, 12, 12, 12)).toBe(false);
    // Previously buggy case: hero standing 10m away from origin with playerPos.y=9 would pass raw playerPos.y into hypot
    expect(isCivilianWithinRescueRange(10, 8.5, 10, 8, 9, 10)).toBe(true);
  });

  it('detects intervening building walls along police bullet trajectories while leaving clear corridors open', () => {
    const wallAtX5 = (x: number, y: number, _z: number) => Math.abs(x - 5) < 1.2 && y < 12;
    const hit = findSegmentObstruction(0, 1.5, 0, 12, 1.5, 0, wallAtX5);
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeGreaterThan(3.5);
    expect(hit!.x).toBeLessThan(6.5);

    // Clear shot over the rooftop (y=15 > 12) has no obstruction
    expect(findSegmentObstruction(0, 15, 0, 12, 15, 0, wallAtX5)).toBeNull();
    // Same-side shot ending before the building has no obstruction
    expect(findSegmentObstruction(0, 1.5, 0, 3, 1.5, 0, wallAtX5)).toBeNull();
  });

  it('connects close-range punches and launches punched zombies 100m+ across the screen matching thrown cars', () => {
    // Zombie directly in front or beside player within melee reach connects
    expect(isZombieWithinPunchReach(0, 0, -4.2, 0, -1)).toBe(true);
    expect(isZombieWithinPunchReach(2.4, 0.5, 1.0, 0, -1)).toBe(true);
    // Out-of-range zombie or zombie far above/below cannot be punched
    expect(isZombieWithinPunchReach(0, 0, -8.5, 0, -1)).toBe(false);
    expect(isZombieWithinPunchReach(0, 5.0, -2.0, 0, -1)).toBe(false);

    const vel = computeSuperPunchVelocity({ x: 0, y: 0, z: -1 });
    const totalSpeed = Math.hypot(vel.x, vel.y, vel.z);
    expect(totalSpeed).toBeCloseTo(SUPER_PUNCH_LAUNCH_SPEED, 3);
    expect(vel.y).toBeGreaterThan(18);

    // Ballistic horizontal travel from chest height (1.38m) under ZOMBIE_FLIGHT_GRAVITY (28 m/s^2)
    const flightTime = (vel.y + Math.sqrt(vel.y * vel.y + 2 * ZOMBIE_FLIGHT_GRAVITY * 1.38)) / ZOMBIE_FLIGHT_GRAVITY;
    const horizDistance = Math.hypot(vel.x, vel.z) * flightTime;
    expect(horizDistance).toBeGreaterThan(100);

    // Backward chest-whip angular impulse & flat ground settlement target
    const lethalFlip = computeImpactFlipRate(81, 1, true);
    const staggerTilt = computeImpactFlipRate(12, 1, false);
    expect(lethalFlip).toBeLessThan(-5);
    expect(staggerTilt).toBeLessThan(0);
    expect(staggerTilt).toBeGreaterThan(lethalFlip);
    expect(resolveNearestFlatPitch(-1.2)).toBeCloseTo(-Math.PI * 0.5, 4);
    expect(resolveNearestFlatPitch(-4.3)).toBeCloseTo(-Math.PI * 1.5, 4);
  });

  it('builds populated hillside suburbs and resolves expanded bay and hillside districts cleanly', () => {
    const layout = getHillsideLayout();
    expect(layout.lots.length).toBeGreaterThan(100);
    expect(layout.roads.length).toBeGreaterThan(10);

    const northLot = layout.lots.find((l) => l.z < -2500);
    const westLot = layout.lots.find((l) => l.x < -2660);
    expect(northLot).toBeDefined();
    expect(westLot).toBeDefined();

    expect(isHillsideDevelopmentAt(northLot!.x, northLot!.z)).toBe(true);
    expect(isHillsideDevelopmentAt(westLot!.x, westLot!.z)).toBe(true);
    expect(isHillsideDevelopmentAt(0, 0)).toBe(false);

    expect(resolveDistrictName(northLot!.x, northLot!.z, 120)).toBe('LEONIDA HILLS ESTATES');
    expect(resolveDistrictName(westLot!.x, westLot!.z, 120)).toBe('WESTRIDGE HILLS');
    expect(resolveDistrictName(-220, -3160, 240)).toBe('LEONIDA FOOTHILLS & PINE FORESTS');
    expect(resolveDistrictName(1120, -1840, 10)).toBe('NORTH BAY HARBOR ISLAND');
    expect(resolveDistrictName(2080, -1840, 10)).toBe('NORTH VICE BEACH & PALM SHORES');
    expect(resolveDistrictName(3400, -2200, 20)).toBe('PORT VICE HARBOR // MOUNT VICE BAY');

    // Every East-West arterial crossing the x = -1080 Bayshore Canal has an elevated bridge deck (never -0.25m water)
    expect(CANAL_CROSS_BRIDGES_Z).toEqual(
      expect.arrayContaining([-2240, -1920, -1600, -1280, -960, -640, -320, 0, 640, 1280, 1600]),
    );
    for (const cbz of CANAL_CROSS_BRIDGES_Z) {
      expect(getGroundHeightAt(-1080, cbz, 0)).toBeGreaterThan(0.5);
    }
  });
});
