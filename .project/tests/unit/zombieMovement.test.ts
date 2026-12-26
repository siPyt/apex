import { outbreakSites } from '../../../src/engine/outbreak';
import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Euler, Group, Quaternion, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createInitialPlayerState, ZOMBIE_FLIGHT_GRAVITY } from '../../../src/engine/combatMath';
import { zombieCadenceStep, zombiePounce } from '../../../src/engine/locomotionMath';
import { ApexOpenWorldEngine } from '../../../src/engine/openWorldEngine';
import { buildTripoZombie, animateTripoZombie } from '../../../src/engine/zombieForge';
import { chooseZombieModel, ZOMBIE_MODELS } from '../../../src/engine/zombieModels';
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
    distantZombies: [], lastOutbreakX: Infinity, lastOutbreakZ: Infinity, zombieGroanTimer: 60, elapsedTotal: 0, animTick: 0,
    playerPos: new Vector3(), vitals: createInitialPlayerState(), nextEntityId: 5,
    qualityProfile: getQualityProfile('low', 'phone'), isPhoneDevice: true,
    tmpRagdollEuler: new Euler(), tmpRagdollQuat: new Quaternion(), tmpRagdollVec: new Vector3(),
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

describe('Human infection and persistent street hordes', () => {
  function exposure() {
    const scene = encounter(16);
    const { engine, zombie } = scene;
    const victim = {
      id: 70, x: 0, z: -15, heading: 1.5, hp: 3, isPolice: false,
      deadTimer: 0, rescuedTimer: 0, panicTimer: 0, underAttack: false, rig: {},
    };
    Object.assign(engine, {
      glbs: Object.fromEntries(ZOMBIE_MODELS.map(key => [key, {}])),
      spawnBloodBurst: vi.fn(), spawnShockwaveRing: vi.fn(),
      releaseCivilianRig: vi.fn(), releaseZombieRig: vi.fn(),
      acquireZombieRig: () => createRig('shambler'),
    });
    engine.civilians.push(victim);
    engine.rovingHordes.push({id: 27, x: 0, z: -16, dirX: 0, dirZ: 1, speed: 0});
    zombie.role = 'roving_horde';
    zombie.hordeId = 27;
    return { ...scene, victim };
  }

  it('chooses across every loaded infected model, including a reduced phone selection', () => {
    const { engine } = exposure();
    ZOMBIE_MODELS.forEach((model, index) =>
      expect(chooseZombieModel(engine.glbs, (index + .5) / ZOMBIE_MODELS.length)).toBe(model));
    const partial = { zombieStalkerTripo: {}, zombieTripo: {} } as typeof engine.glbs;
    expect(chooseZombieModel(partial, 0)).toBe('zombieTripo');
    expect(chooseZombieModel(partial, .99)).toBe('zombieStalkerTripo');
    expect(chooseZombieModel({} as typeof engine.glbs, .2)).toBeNull();
  });

  it.each([20, 60, 120])('one contact turns a human in place and joins the attacking pack at %i Hz', hz => {
    const { engine, zombie, tick, victim } = exposure();
    tick(1 / hz);
    expect(zombie.biteTargetId).toBe(victim.id);
    expect(engine.civilians).toHaveLength(1);
    for (let i=0; i<hz && engine.civilians.length; i++) tick(1 / hz);
    expect(engine.civilians).toHaveLength(0);
    expect(engine.zombies).toHaveLength(2);
    const turned = engine.zombies[1];
    expect(turned).toMatchObject({ id: victim.id, turned: true, x: victim.x, z: victim.z,
      facingYaw: victim.heading, role: zombie.role, hordeId: zombie.hordeId });
    expect(ZOMBIE_MODELS).toContain(turned.model);
    expect(turned.rig.root.position.toArray()).toEqual([victim.x,0,victim.z]);
    expect(turned.rig.root.rotation.y).toBe(victim.heading);
    expect(engine.releaseCivilianRig).toHaveBeenCalledOnce();
    engine.convertCivilianToZombie(victim, zombie);
    expect(engine.zombies).toHaveLength(2);
  });

  it.each(['rescue', 'knockback', 'escape', 'wall', 'different floor', 'vehicle death'])(
    'cancels a pending attack on %s', reason => {
      const { engine, zombie, tick, victim } = exposure();
      tick();
      expect(zombie.biteTargetId).toBe(victim.id);
      if (reason === 'rescue') victim.rescuedTimer = 4;
      if (reason === 'knockback') engine.applyZombieKnockback(zombie, {x: 0,y: 2,z: -6});
      if (reason === 'escape') victim.z += 10;
      if (reason === 'wall') engine.worldEnv.queryBuildingAt = () => ({roofY: 4});
      if (reason === 'different floor') engine.worldEnv.getGroundHeightAt = (_x: number,z: number) => z === victim.z ? 7 : 0;
      if (reason === 'vehicle death') victim.deadTimer = 3;
      for (let i=0; i<22; i++) tick();
      expect(engine.civilians).toHaveLength(1);
      expect(engine.zombies).toHaveLength(1);
      expect(engine.releaseCivilianRig).not.toHaveBeenCalled();
    },
  );

  it('can spread from a newly turned human after the first attacker is gone', () => {
    const { engine, tick, zombie, victim } = exposure();
    for (let i=0; i<20; i++) tick();
    zombie.hp = 0;
    engine.civilians.push({...victim, id: 71, x: .75, isPolice: true, hp: 9});
    for (let i=0; i<100 && engine.civilians.length; i++) tick();
    expect(engine.zombies.map((z: { id: number }) => z.id)).toEqual([70,71]);
    expect(engine.releaseCivilianRig).toHaveBeenCalledTimes(2);
  });

  it('carries a real pursuit across a fast departure and resolves only one bite', () => {
    const { engine, zombie, victim } = exposure();
    Object.assign(engine, {populationTier:'phone',residents:[],infections:0,nextExposureCheck:0});
    Object.assign(victim,{underAttack:true,z:zombie.z+6});
    engine.retainPursuit(victim);
    engine.retainPursuit(victim);
    expect(engine.residents).toHaveLength(1);
    expect(engine.residents[0]).toMatchObject({id:victim.id,attacker:zombie.id,pursuit:{hp:3,heading:1.5}});
    engine.playerPos.x = 800;
    engine.civilians = [];
    engine.zombies = [];
    engine.distantZombies = [zombie];
    for (let i=0; i<12; i++) {
      engine.elapsedTotal += .31;
      engine.updateDistantAttacks();
    }
    expect(engine.infections).toBe(1);
    expect(engine.residents).toHaveLength(0);
    expect(engine.distantZombies[1]).toMatchObject({id:victim.id,turned:true,z:victim.z,facingYaw:victim.heading});
  });

  it('keeps the person safe when the path becomes blocked after departure', () => {
    const { engine, zombie, victim } = exposure();
    Object.assign(engine, {populationTier:'phone',residents:[],infections:0,nextExposureCheck:0});
    Object.assign(zombie,{biteTargetId:victim.id,clawTimer:.5});
    engine.retainPursuit(victim);
    expect(engine.residents[0].strikeAt).toBeGreaterThan(0);
    engine.worldEnv.queryBuildingAt = () => ({roofY:10});
    engine.zombies = [];
    engine.distantZombies = [zombie];
    engine.playerPos.x = 800;
    engine.elapsedTotal += .5;
    engine.updateDistantAttacks();
    expect(engine.residents[0].strikeAt).toBeUndefined();
    expect(engine.infections).toBe(0);
  });

  it.each(['rescued','dead','knockback','escaping'])('does not invent an offscreen bite after %s', reason => {
    const { engine, zombie, victim } = exposure();
    engine.residents = [];
    victim.underAttack = true;
    if (reason === 'rescued') victim.rescuedTimer = 2;
    if (reason === 'dead') victim.hp = 0;
    if (reason === 'knockback') zombie.ragdollTimer = 1;
    if (reason === 'escaping') victim.x = 19;
    engine.retainPursuit(victim);
    expect(engine.residents).toHaveLength(0);
  });

  it('hands a remote strike to the street AI without duplicating its victim', () => {
    const { engine, zombie } = exposure();
    engine.civilians = [];
    engine.residents = [{id: 92, attacker: zombie.id, x:0, z:-15,deadline:1, strikeAt:1.5}];
    engine.populationTier = 'phone';
    engine.nextExposureCheck = 0;
    engine.elapsedTotal = 3;
    engine.playerPos.x = 115;
    engine.spawnSidewalkCivilian = vi.fn();
    engine.updateDistantAttacks();
    expect(engine.residents[0].strikeAt).toBeUndefined();
    expect(engine.spawnSidewalkCivilian).not.toHaveBeenCalled();
    engine.playerPos.x = 70;
    engine.elapsedTotal++;
    engine.updateDistantAttacks();
    expect(engine.spawnSidewalkCivilian).toHaveBeenCalledWith(0,-15,true,expect.objectContaining({id:92}));
    expect(engine.residents).toHaveLength(0);
    expect(engine.zombies).toHaveLength(1);
  });

  it('spreads among the original distant residents only after contact, then stops', () => {
    const { engine, zombie } = exposure();
    engine.civilians = [];
    engine.residents = [{id: 92, attacker: zombie.id, x:0, z:-15,deadline:1}];
    engine.populationTier = 'phone';
    engine.nextExposureCheck = engine.infections = 0;
    engine.playerPos.x = 910;
    engine.zombies = [];
    engine.distantZombies = [zombie];
    for (const time of [1,2,10,1000]) {
      engine.elapsedTotal = time;
      engine.updateDistantAttacks();
      expect(engine.distantZombies).toHaveLength(time === 1 ? 1 : 2);
    }
    expect(engine.distantZombies[1]).toMatchObject({id:92,x:0,z:-15,turned:true});
    expect(engine.infections).toBe(1);
    expect(engine.residents).toHaveLength(0);
    expect(engine.zombies).toHaveLength(0);
  });

  function containment(mode: string) {
    const { engine, victim, zombie } = exposure();
    Object.assign(engine, {
      zombies: [], difficulty: mode, infections: 0, loadReadyEmitted: true,
      callbacks: { onAnnouncement: vi.fn() }, dispatch: { rescued: vi.fn() },
    });
    engine.updateCarrierRisk();
    return { engine, victim, zombie };
  }

  it.each([['easy',30],['medium',22],['hard',14]] as const)(
    'warns on %s for %i seconds before turning the same civilian in place', (mode, grace) => {
      const { engine, victim } = containment(mode);
      expect(engine.carrier).toBeUndefined();
      expect(engine.nextCarrierCheck).toBeGreaterThan(0);
      engine.elapsedTotal = engine.nextCarrierCheck;
      engine.updateCarrierRisk();
      expect(engine.callbacks.onAnnouncement).toHaveBeenCalledOnce();
      expect(engine.carrier.person).toBe(victim);
      expect(engine.carrier.turnsAt).toBe(engine.elapsedTotal + grace);
      engine.elapsedTotal += grace - .1;
      engine.updateCarrierRisk();
      expect(engine.zombies).toHaveLength(0);
      engine.elapsedTotal += .2;
      engine.updateCarrierRisk();
      expect(engine.civilians).toHaveLength(0);
      expect(engine.zombies).toHaveLength(1);
      expect(engine.zombies[0]).toMatchObject({id:victim.id,x:victim.x,z:victim.z,turned:true});
      expect(ZOMBIE_MODELS).toContain(engine.zombies[0].model);
      expect(engine.infections).toBe(1);
      expect(engine.carrier).toBeUndefined();
      engine.elapsedTotal += 1000;
      engine.updateCarrierRisk();
      expect(engine.nextCarrierCheck).toBeUndefined();
    });

  it('allows a carrier rescue within seven metres, but never through a wall', () => {
    const { engine, victim } = containment('easy');
    engine.elapsedTotal = engine.nextCarrierCheck;
    engine.updateCarrierRisk();
    engine.playerPos.z = -10;
    engine.worldEnv.queryBuildingAt = () => ({roofY:4});
    engine.updateCarrierRisk();
    expect(engine.carrier.person).toBe(victim);
    engine.worldEnv.queryBuildingAt = () => null;
    engine.updateCarrierRisk();
    expect(engine.carrier).toBeUndefined();
    expect(engine.vitals.civiliansSaved).toBe(1);
    expect(victim.rescuedTimer).toBeGreaterThan(0);
    engine.elapsedTotal += 100;
    engine.updateCarrierRisk();
    expect(engine.zombies).toHaveLength(0);
  });

  it('preserves a warned carrier who turns after Apex flies away', () => {
    const { engine, victim } = containment('easy');
    engine.elapsedTotal = engine.nextCarrierCheck;
    engine.updateCarrierRisk();
    engine.playerPos.x = 1800;
    engine.elapsedTotal = engine.carrier.turnsAt;
    engine.updateCarrierRisk();
    expect(engine.distantZombies).toHaveLength(1);
    expect(engine.zombies).toHaveLength(0);
    engine.playerPos.x = 0;
    engine.restoreNearbyZombies();
    expect(engine.zombies[0].id).toBe(victim.id);
    expect(engine.distantZombies).toHaveLength(0);
  });

  it.each(['apocalypse','no people','police','rescued','dead','distant outbreak'])(
    'prevents a new carrier with %s', reason => {
      const { engine, victim, zombie } = containment(reason === 'apocalypse' ? reason : 'easy');
      if (reason === 'no people') engine.civilians = [];
      if (reason === 'police') victim.isPolice = true;
      if (reason === 'rescued') victim.rescuedTimer = 1;
      if (reason === 'dead') victim.hp = 0;
      if (reason === 'distant outbreak') engine.distantZombies = [zombie];
      for (const t of [300,600,900]) {
        engine.elapsedTotal = t;
        engine.updateCarrierRisk();
      }
      expect(engine.carrier).toBeUndefined();
      expect(engine.callbacks.onAnnouncement).not.toHaveBeenCalled();
      expect(engine.infections).toBe(0);
    });

  it.each([['easy', 1, 48], ['medium', 15, 96], ['hard', 29, 160]] as const)(
    'keeps the full %s population on phones across %i outbreaks of %i', (mode, sites, count) => {
      const { engine } = encounter(10);
      const origins = outbreakSites(mode, 0);
      Object.assign(engine, {
        zombies: [], populationTier: 'phone', isMobileDevice: true, difficulty: mode,
        playerPos: new Vector3(10000,0,10000), pendingSpawnQueue: [], residents: [],
      });
      const airport = outbreakSites('hard').find(site => site.id === 29)!;
      engine.worldEnv.queryBuildingAt = (x: number, z: number) =>
        Math.hypot(x-airport.x,z-airport.z) < 42 ? {roofY: 18} : null;
      for (const origin of origins) engine.queueHorde(origin);
      for (const seed of engine.pendingSpawnQueue) seed();
      const seeded = engine.distantZombies as {id:number; city:string; x:number; z:number}[];
      expect(origins).toHaveLength(sites);
      expect(seeded).toHaveLength(sites * count);
      expect(new Set(seeded.map(z => z.id)).size).toBe(seeded.length);
      for (const site of origins) {
        expect(seeded.filter(z => z.city === site.district)).toHaveLength(count);
      }
      expect(seeded.every(z => !engine.worldEnv.queryBuildingAt(z.x,z.z))).toBe(true);
    });

  it('keeps the same finite roster across a flyover and rejects all additions after a clear', () => {
    const { engine } = encounter(10);
    Object.assign(engine, {
      zombies: [], populationTier: 'phone', isMobileDevice: true, difficulty: 'apocalypse',
      playerPos: new Vector3(10000,0,10000), pendingSpawnQueue: [], residents: [],
      releaseZombieRig: vi.fn(),
    });
    engine.queueApocalypseHordes();
    for (const seed of engine.pendingSpawnQueue) seed();
    engine.loadReadyEmitted = true;
    expect(engine.distantZombies).toHaveLength(4000);
    const ids = new Set(engine.distantZombies.map((z: {id: number}) => z.id));
    const eliminated = new Set<number>();
    engine.playerPos.set(80,0,-207);
    engine.restoreNearbyZombies();
    expect(engine.zombies).toHaveLength(3);
    engine.restoreNearbyZombies();
    expect(engine.zombies).toHaveLength(6);
    for (let trip = 0; trip < 500; trip++) {
      const next = engine.distantZombies[0];
      if (next) engine.playerPos.set(next.x,0,next.z);
      engine.restoreNearbyZombies();
      for (const zombie of engine.zombies) {
        eliminated.add(zombie.id);
        zombie.hp = 0;
      }
      engine.updateRovingHordesAndZombies(1/60);
      if (!engine.distantZombies.length && !engine.zombies.length) break;
    }
    expect(eliminated).toEqual(ids);
    engine.spawnZombie('roving_horde', 33, engine.playerPos);
    engine.spawnZombie('roving_horde', 33, engine.playerPos, 42);
    engine.playerPos.set(80,0,-96);
    engine.updateRovingHordesAndZombies(1);
    expect(engine.zombies).toHaveLength(0);
    expect(engine.distantZombies).toHaveLength(0);
    expect(engine.residents).toHaveLength(0);
  });

  it('does not add people or police heat in Apocalypse', () => {
    const { engine } = exposure();
    engine.difficulty = 'apocalypse';
    engine.civilians = [];
    engine.wantedLevel = 0;
    engine.spawnSidewalkCivilian(0,1,true);
    engine.addWantedHeat(500);
    expect(engine.civilians).toHaveLength(0);
    expect(engine.wantedLevel).toBe(0);
  });

  it('keeps offscreen survivors and never refills a cleared street', () => {
    const { engine, zombie, tick } = exposure();
    engine.civilians = [];
    zombie.hp = 9;
    engine.playerPos.x = 900;
    tick();
    expect(engine.zombies).toHaveLength(0);
    expect(engine.distantZombies).toHaveLength(1);
    engine.playerPos.x = 0;
    tick();
    expect(engine.zombies[0]).toMatchObject({id: zombie.id, hp: 9, model: zombie.model, hordeId: 27});
    engine.zombies[0].hp = 0;
    for (let i=0; i<400; i++) tick(.05);
    engine.playerPos.x = 900;
    tick();
    engine.playerPos.x = 0;
    tick();
    expect(engine.zombies).toHaveLength(0);
    expect(engine.distantZombies).toHaveLength(0);
  });
});
