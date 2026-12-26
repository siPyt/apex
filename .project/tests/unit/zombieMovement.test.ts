import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createInitialPlayerState, ZOMBIE_FLIGHT_GRAVITY } from '../../../src/engine/combatMath';
import { zombieCadenceStep, zombiePounce } from '../../../src/engine/locomotionMath';
import { ApexOpenWorldEngine } from '../../../src/engine/openWorldEngine';
import { buildTripoZombie, animateTripoZombie } from '../../../src/engine/zombieForge';
import { getQualityProfile } from '../../../src/engine/qualityGovernor';

vi.mock('../../../src/engine/audioSynth', () => ({
  soundFX: { playZombieAggroSnarl: vi.fn(), playZombieClawSlash: vi.fn() },
}));

function createRig(variant: 'default' | 'shambler' | 'leaper' | 'stalker') {
  const mesh = new Mesh(new BoxGeometry(0.52, 1, 0.36, 6, 20, 5), new MeshStandardMaterial());
  const scene = new Group().add(mesh);
  return buildTripoZombie({ scene } as unknown as GLTF, variant === 'leaper' ? 'leaper' : 'sprinter', variant)!;
}

function encounter(distance: number, leap = false) {
  const rig = createRig(leap ? 'leaper' : 'default');
  const strike = vi.fn();
  // Exercise the engine's actual AI, collision, flight and skeletal update on an empty street.
  const engine = Object.assign(Object.create(ApexOpenWorldEngine.prototype), {
    zombies: [], vehicles: [], civilians: [], rovingHordes: [], glbs: {},
    zombieSpawnTimer: 60, zombieGroanTimer: 60, elapsedTotal: 0, animTick: 0,
    playerPos: new Vector3(), vitals: createInitialPlayerState(), nextEntityId: 5,
    qualityProfile: getQualityProfile('low', 'phone'), isPhoneDevice: true,
    cameraShake: 0, actorVisible: () => true, acquireZombieRig: () => rig,
    spawnClawSlashArc: strike, spawnSparkBurst: vi.fn(),
    worldEnv: {
      queryBuildingAt: () => false,
      getGroundHeightAt: () => 0,
      resolveCharacterWallStep: (_a: number, _b: number, x: number, z: number) => ({ x, z, hitWall: false }),
    },
  });
  engine.spawnZombie('lone_prowler', 0, { x: 0, y: 0, z: -distance, yaw: 0 });
  const zombie = engine.zombies[0];
  Object.assign(zombie, { archetype: leap ? 'leaper' : 'sprinter', leapCooldown: 0, speed: 7.4 });
  const tick = (dt = 1 / 60) => {
    engine.animTick++;
    engine.elapsedTotal += dt;
    engine.updateRovingHordesAndZombies(dt);
    rig.root.updateMatrixWorld();
    expect(rig.root.position.z).toBe(zombie.z);
  };
  return { engine, tick, strike, zombie };
}

describe('infected movement and contact', () => {
  it.each([20, 60, 120])('brakes on the near side of Apex and connects once at %i Hz', hz => {
    const { zombie, tick, strike } = encounter(11);
    for (let i = 0; i < 4 * hz && !strike.mock.calls.length; i++) {
      tick(1 / hz);
      expect(zombie.z).toBeLessThan(-0.5);
    }
    expect(strike).toHaveBeenCalledTimes(1);
    expect(zombie.clawTimer / zombie.clawDuration).toBeLessThanOrEqual(0.54);
    for (let i = 0; i < 0.24 * hz; i++) tick(1 / hz);
    expect(strike).toHaveBeenCalledTimes(1);
  });

  it('misses when the player dodges after the windup starts', () => {
    const { engine, zombie, tick, strike } = encounter(1.45);
    tick();
    expect(zombie.clawStrikePending).toBe(true);
    engine.playerPos.x += 5;
    for (let i = 0; i < 32; i++) tick();
    expect(strike).not.toHaveBeenCalled();
    expect(zombie.clawStrikePending).toBe(false);
  });

  it.each([5, 9, 13])('pounces from %i metres, lands in reach and stays grounded', distance => {
    const { tick, zombie, strike } = encounter(distance, true);
    const leap = zombiePounce(distance, ZOMBIE_FLIGHT_GRAVITY);
    expect(2 * leap.vertical * leap.speed / ZOMBIE_FLIGHT_GRAVITY).toBeCloseTo(distance - 1.12);
    tick();
    expect(zombie.isLeapingAirborne).toBe(true);
    let highest = 0;
    for (let i = 0; i < 68 && zombie.isLeapingAirborne; i++) {
      tick();
      highest = Math.max(highest, zombie.y);
      expect(strike).not.toHaveBeenCalled();
    }
    expect(highest).toBeGreaterThan(0.6);
    expect(zombie.z).toBeGreaterThan(-1.65);
    expect(zombie.z).toBeLessThan(-0.65);
    for (let i = 0; i < 16; i++) {
      tick();
      expect(zombie.y).toBe(0);
    }
  });

  it.each(['default', 'shambler', 'leaper', 'stalker'] as const)(
    'plants the %s stance foot and bends the opposite knee', variant => {
      const rig = createRig(variant);
      const { lFoot, rFoot } = rig.tripo.bones;
      const pose = (phase: number) => {
        animateTripoZombie(rig, { phase, groundSpeed: 3, speedRatio: 0.55,
          seedId: 8, time: 0.8, clawVariant: 0, clawProgress: 0, isLeaping: false, isRagdolling: false });
        rig.root.updateMatrixWorld();
        return [lFoot, rFoot].map(b => b.getWorldPosition(new Vector3()));
      };
      const phase = Math.PI / 2 + 0.48;
      const one = pose(phase);
      const two = pose(phase + zombieCadenceStep(3, rig.tripo.archetype, 1 / 60));
      expect(one[0].z - two[0].z).toBeCloseTo(3 / 60, 3);
      expect(one[1].y).toBeGreaterThan(one[0].y);
      const swap = pose(phase + Math.PI);
      expect(swap[0].y).toBeGreaterThan(swap[1].y);
    });
});
