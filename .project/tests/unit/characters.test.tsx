import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Scene, Vector3 } from 'three';
import { DifficultyMenu } from '../../../src/components/DifficultyMenu';
import { MobileTouchDeck } from '../../../src/components/MobileTouchDeck';
import { getWalkthroughSteps } from '../../../src/components/UiWalkthroughOverlay';
import { createInitialTelemetry } from '../../../src/engine/gameState';
import type { GameControls } from '../../../src/engine/gameControls';
import { CHARACTERS, type Character } from '../../../src/engine/characters';
import { GroundEffects } from '../../../src/engine/groundEffects';
import {
  feralPose, footballPose, GroundPowers, inReach, katanaPose, strikePower, swordTravel, TECHNIQUES, tidePose,
} from '../../../src/engine/groundPowers';
import { clawTargets, rushApproach, StormCharge } from '../../../src/engine/fighterCombat';
import { ApcTurret } from '../../../src/engine/apcTurret';
import { GrenadeBlast } from '../../../src/engine/grenadeBlast';
import { insideBreath, SuperEffects } from '../../../src/engine/superman';
import { SupermanMotion } from '../../../src/engine/supermanMotion';
import type { PlayerRig, RealZombieRig } from '../../../src/engine/imageCharacterForge';
import { SaberCut } from '../../../src/engine/saberCut';
import { punchTargets, SuperPunch } from '../../../src/engine/superPunch';
import { forgeSaber, saberExtension } from '../../../src/engine/violetSaber';
import { clawStroke } from '../../../src/engine/ethanMotion';
import { computeSuperPunchVelocity, isZombieWithinPunchReach, launchSpeed, strengthMultiplier } from '../../../src/engine/combatMath';
import { canPlow, flightContact } from '../../../src/engine/flight';
import { BuildingDirectory, InteriorIndex } from '../../../src/engine/world/buildingAccess';
import { BuildingLeap } from '../../../src/engine/buildingLeap';
import { aimedZombie, apcPlacement, GrenadeArc } from '../../../src/engine/mason';

afterEach(cleanup);

describe('Characters and difficulty share one run', () => {
  it.each(Object.keys(CHARACTERS) as Character[])('keeps %s through difficulty changes', id => {
    const start = vi.fn();
    render(<DifficultyMenu onStart={start} />);
    fireEvent.click(screen.getByText(CHARACTERS[id].name));
    fireEvent.click(screen.getByText('Apocalypse'));
    fireEvent.click(screen.getByText('Medium'));
    fireEvent.click(screen.getByText(/Start game/));
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ character: id, mode: 'medium' }));
  });

  it.each(['charlie','ethan','mason','superman','nolyn'] as const)('maps the three action slots for %s', id => {
    const fighter = CHARACTERS[id];
    for (const phone of [true, false]) {
      const controls = { setMobileFiring: vi.fn(), triggerPunch: vi.fn(), toggleFlight: vi.fn(),
        setMobileAscend: vi.fn(), setMobileMove: vi.fn(), setBoost: vi.fn(), triggerMeteorSlam: vi.fn() };
      render(<MobileTouchDeck engine={controls as unknown as GameControls} character={id}
        isMobilePhone={phone} telemetry={createInitialTelemetry()} />);
      for (const label of [fighter.primary, fighter.special, fighter.travel]) {
        const button = screen.getByText(label.toUpperCase()).closest('button')!;
        fireEvent.pointerDown(button, { pointerId: 4, pointerType: 'touch' });
        fireEvent.pointerUp(button, { pointerId: 4, pointerType: 'touch' });
      }
      expect(controls.setMobileFiring).toHaveBeenCalledWith(true);
      expect(controls.setMobileFiring).toHaveBeenCalledWith(false);
      expect(controls.triggerPunch).toHaveBeenCalledOnce();
      expect(controls.toggleFlight).toHaveBeenCalledOnce();
      if (id === 'superman') {
        const freeze = screen.getByText('FREEZE').closest('button')!;
        fireEvent.pointerDown(freeze, { pointerId: 6, pointerType: 'touch' });
        fireEvent.pointerUp(freeze, { pointerId: 6, pointerType: 'touch' });
        expect(controls.triggerMeteorSlam).toHaveBeenCalledOnce();
      } else expect(screen.queryByText('FLY')).toBeNull();
      const steps = getWalkthroughSteps(phone ? 'phone' : 'desktop',id);
      expect(steps[2].chips[0].badge).toContain(fighter.travel.toUpperCase());
      cleanup();
    }
  });
});

describe('Combat and choreography', () => {
  it('only lets fast flying Superman run through enemies and traffic', () => {
    for (const id of Object.keys(CHARACTERS) as Character[]) {
      expect(canPlow(id,true,54)).toBe(id==='superman');
      expect(canPlow(id,false,175)).toBe(false);
    }
    expect(canPlow('superman',true,31)).toBe(false);
  });

  it('finds crossed enemies and rotated traffic between frames and misses overflown targets', () => {
    const a = new Vector3(0,.85,-7), b = new Vector3(0,.85,7);
    expect(flightContact(a,b,0,1,0,.5,1,.5)).toBeCloseTo((7-1.35)/14);
    expect(flightContact(a,b,3,1,0,1,1,3,1,0)).toBeGreaterThan(0);
    expect(flightContact(a,b,3,1,0,1,1,3,0,1)).toBe(-1);
    expect(flightContact(a,b,0,1,11,.5,1,.5)).toBe(-1);
    a.y = b.y = 6;
    expect(flightContact(a,b,0,1,0,1,1,3)).toBe(-1);
  });

  it('applies 15% extra punch and hurl speed only to Superman, including vertical aim', () => {
    for (const id of Object.keys(CHARACTERS) as Character[]) {
      const extra = id === 'superman' ? 1.15 : 1;
      expect(strengthMultiplier(id)).toBe(extra);
      expect(launchSpeed(id)).toBeCloseTo(id === 'superman' ? 96.6 : 84);
      for (const aim of [new Vector3(1,0,1),new Vector3(0,1,0)]) {
        const apex = computeSuperPunchVelocity(aim);
        const result = computeSuperPunchVelocity(aim,undefined,id);
        for (const axis of ['x','y','z'] as const) expect(result[axis]).toBeCloseTo(apex[axis]*extra);
        expect(Math.hypot(result.x,result.y,result.z)).toBeCloseTo(launchSpeed(id));
      }
    }
  });
  it('charges Storm Punch from six contacts and spends it once', () => {
    const storm = new StormCharge();
    storm.add(5);
    expect(storm.discharge()).toBe(false);
    storm.add(5);
    expect(storm.hits).toBe(6);
    expect(storm.discharge()).toBe(true);
    expect(storm.discharge()).toBe(false);
  });

  it('chooses the ten closest visible claw targets independent of spawn order', () => {
    const pack = Array.from({length:13},(_,i)=>({x:0,y:0,z:(13-i)/4,hp:100}));
    pack[11].hp = 0;
    const chosen = clawTargets(pack,new Vector3(),0,1,z=>z!==pack[8]);
    expect(chosen).toHaveLength(10);
    expect(chosen[0]).toBe(pack[12]);
    expect(chosen).not.toContain(pack[8]);
    expect(chosen).not.toContain(pack[0]);
  });

  it('rushes only toward a visible target and finishes the katana before queued Breath', () => {
    const kit = new GroundPowers('charlie');
    const pack = [5,7,-3].map(z=>({x:0,y:0,z,hp:50}));
    expect(rushApproach(pack,new Vector3(),0,z=>z.z!==5).distance).toBeCloseTo(3.9);
    expect(rushApproach(pack,new Vector3(),0,()=>false).distance).toBe(0);
    const hit = vi.fn();
    kit.start(false);
    kit.queueBreath();
    expect(kit.advance(1.03,hit)).toBe(true);
    expect(hit).toHaveBeenCalledTimes(5);
    expect(kit.move).toBe('Breath');
    expect(kit.breathQueued).toBe(false);
    kit.advance(.4,hit);
    expect(hit).toHaveBeenLastCalledWith('Breath',2);
  });

  it('times each saber crossing and allows Blitz to break out of the combo', () => {
    const kit = new GroundPowers('nolyn'), hit = vi.fn();
    kit.start(false);
    const fx = new GroundEffects(kit,false);
    const {grip,emitter} = forgeSaber();
    expect(emitter.visible).toBe(false);
    emitter.visible = true;
    new Group().add(grip,fx.mesh);
    for (const time of TECHNIQUES.Saber.contacts) {
      expect(footballPose(time,false).arc).toBeCloseTo(0);
      kit.advance(time-kit.age,hit);
      fx.update(time,0,emitter);
    }
    expect(fx.mesh.visible).toBe(true);
    expect(hit).toHaveBeenCalledTimes(3);
    expect(kit.start(true)).toBe(true);
    kit.advance(.49,hit);
    expect(hit).toHaveBeenLastCalledWith('Blitz',0);
    expect(footballPose(.48,true).arc).toBeCloseTo(0);
    expect(footballPose(.97,true).travel).toBeCloseTo(4.9);
    expect(strikePower('Blitz',0,800).damage).toBe(800);
    fx.dispose();
  });

  it('splits even a full-health brute on any of the three saber contacts', () => {
    for (const [index] of TECHNIQUES.Saber.contacts.entries()) {
      for (const hp of [1,800,5000]) expect(strikePower('Saber',index,hp).damage).toBe(hp);
    }
    expect(inReach('Saber',0,0,3.9,0,1)).toBe(false);
    expect(inReach('Saber',0,0,-2,0,1)).toBe(false);
  });

  it('separates posed halves and restores the pooled zombie without disposing shared assets', () => {
    const scene = new Scene(), root = new Group(), bodyPivot = new Group();
    const source = new Mesh(new BoxGeometry(.6,1.7,.45),new MeshStandardMaterial());
    source.position.y = .85;
    root.position.set(5000,.2,1720);
    root.rotation.y = .96;
    scene.add(root);
    root.add(bodyPivot);
    bodyPivot.add(source);
    const geometry = vi.spyOn(source.geometry,'dispose');
    const material = vi.spyOn(source.material,'dispose');
    const cut = new SaberCut({root,bodyPivot,bones:{}} as RealZombieRig,scene,0,1,0,false);
    const [,top,bottom] = scene.children;
    expect(bodyPivot.visible).toBe(false);
    const gap = top.position.distanceTo(bottom.position);
    expect(cut.update(.16)).toBe(true);
    expect(top.position.distanceTo(bottom.position)).toBeGreaterThan(gap+.22);
    expect(top.quaternion.angleTo(bottom.quaternion)).toBeGreaterThan(.3);
    expect(cut.update(1)).toBe(false);
    cut.dispose();
    expect(scene.children).toEqual([root]);
    expect(bodyPivot.visible).toBe(true);
    expect(geometry).not.toHaveBeenCalled();
    expect(material).not.toHaveBeenCalled();
    source.geometry.dispose();
    source.material.dispose();
  });

  it('extends before the first hit, retracts on release and reverses mid-stroke', () => {
    const half = saberExtension(0,true,.05);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
    expect(saberExtension(half,false,.02)).toBeLessThan(half);
    expect(saberExtension(0,true,TECHNIQUES.Saber.contacts[0])).toBe(1);
    expect(saberExtension(1,false,.18)).toBe(0);
  });

  it('reserves the radial Force Push for Nolyn and clears behind him exactly once', () => {
    for (const id of ['ethan','mason','charlie'] as const) {
      expect(new GroundPowers(id).startPush()).toBe(false);
    }
    const kit = new GroundPowers('nolyn'), hit = vi.fn();
    kit.start(false);
    expect(kit.startPush()).toBe(true);
    expect(kit.startPush()).toBe(false);
    kit.advance(.17,hit);
    expect(hit).not.toHaveBeenCalled();
    kit.advance(.02,hit);
    kit.advance(.7,hit);
    expect(hit.mock.calls).toEqual([['Push',0]]);
    expect(inReach('Push',0,0,-12,0,1)).toBe(true);
    expect(inReach('Push',12.01,0,0,0,1)).toBe(false);
    expect(strikePower('Push',0,900)).toMatchObject({damage:900,push:42});
    expect(kit.speed).toBe(0);
  });

  it('rakes across the centre with alternating hands and brings both down on the finish', () => {
    const hits = TECHNIQUES.Frenzy.contacts;
    for (const [i,t] of hits.entries()) {
      const stroke = clawStroke(t,true,i,1);
      expect(stroke.weight).toBe(1);
      expect(stroke.side).toBe(i%2 ? -1 : 1);
      if (stroke.finish) {
        expect(clawStroke(t-.13,true,i,1).y).toBeGreaterThan(4);
        expect(stroke.y).toBeLessThan(1);
      } else {
        expect(clawStroke(t-.06,true,i,1).x*stroke.side).toBeLessThan(0);
        expect(clawStroke(t+.06,true,i,1).x*stroke.side).toBeGreaterThan(0);
      }
    }
  });

  it('applies the wider reach on every alternating punch without an automatic jump', () => {
    const punch = new SuperPunch();
    for (const hand of [1,-1,1]) {
      expect(punch.start()).toBe(true);
      expect(punch.hand).toBe(hand);
      expect(punch.advance(.1)).toBe(true);
      expect(punch.advance(.11)).toBe(false);
      for (const [x,z] of [[0,8.5],[7,-3],[0,-5.8]]) {
        expect(isZombieWithinPunchReach(x,0,z,0,1,'superman')).toBe(true);
        expect(isZombieWithinPunchReach(x,0,z,0,1,'apex')).toBe(false);
      }
      expect(isZombieWithinPunchReach(0,0,-6,0,1,'superman')).toBe(false);
      expect(isZombieWithinPunchReach(0,0,8.6,0,1,'superman')).toBe(false);
      expect(isZombieWithinPunchReach(0,4,1,0,1,'superman')).toBe(false);
    }
  });

  it('keeps the aimed zombie and caps the Superman punch at ten visible targets', () => {
    const pack = Array.from({length:14},(_,i)=>({z:{x:(i%3)-1,z:2+i*.21},dist:2+i*.21}));
    const primary = pack[11].z;
    const visible = pack.filter((_,i)=>i!==2).reverse();
    const hits = punchTargets(visible,primary,'superman');
    expect(hits).toHaveLength(10);
    expect(hits[0].z).toBe(primary);
    expect(hits[1]).toBe(pack[0]);
    expect(hits).not.toContain(pack[2]);
    expect(punchTargets(visible,primary,'apex')).toHaveLength(3);
    expect(punchTargets([pack[0]],pack[0].z,'superman')).toHaveLength(1);
  });

  it('limits freeze breath to the forward cone and clears ice at death or thaw', () => {
    const aim = new Vector3(0,0,1);
    expect(insideBreath(0,0,20,aim)).toBe(true);
    expect(insideBreath(0,0,21,aim)).toBe(false);
    expect(insideBreath(3,0,1,aim)).toBe(false);
    const hero = new Group(), head = new Object3D();
    hero.add(head);
    const effects = new SuperEffects(hero,head);
    const a = {x:0,y:0,z:9,hp:100}, b = {...a,x:1};
    effects.freeze(a,5);
    effects.freeze(b,5);
    effects.update(.016,6);
    const ice = effects.root.children.find(o=>o.visible)!;
    expect(ice).toMatchObject({count:2});
    a.hp = 0;
    effects.update(.016,8.99);
    expect(ice).toMatchObject({count:1});
    effects.update(.016,9);
    expect(ice.visible).toBe(false);
    effects.dispose();
    expect(head.children).toHaveLength(0);
  });

  it('loads both legs before takeoff and blends the last pose into acceleration and braking', () => {
    const modelPivot = new Group();
    const motion = new SupermanMotion({modelPivot,bones:{}} as PlayerRig);
    motion.prepareLaunch();
    expect(motion.advanceLaunch(.09)).toBe(false);
    expect(motion.compression).toBeGreaterThan(.95);
    expect(motion.advanceLaunch(.07)).toBe(true);
    expect(motion.advanceLaunch(.2)).toBe(false);
    expect(motion.compression).toBe(0);
    motion.begin(.02,true,25,false,false);
    modelPivot.position.y = 1;
    motion.finish(0,0,0,true);
    expect(modelPivot.position.y).toBeLessThan(.1);
    expect(motion.drive).toBeGreaterThan(0);
    motion.begin(.06,true,3,false,false);
    expect(motion.brake).toBeGreaterThan(.3);
    motion.prepareLaunch();
    motion.cancelLaunch();
    expect(motion.advanceLaunch(1)).toBe(false);
  });

  it('advances through the lunge, turns fully and lands after the uppercut', () => {
    expect(swordTravel(0)).toBe(0);
    expect(swordTravel(.19)).toBeCloseTo(1.05);
    expect(swordTravel(1.03)).toBeCloseTo(1.95);
    expect(katanaPose(.31).pivot).toBeCloseTo(1);
    expect(katanaPose(.74).lift).toBeGreaterThan(.7);
    expect(katanaPose(1.03).angle).toBeCloseTo(-2*Math.PI);
    expect(katanaPose(1.03).lift).toBe(0);
  });

  it('resolves five crossings once each, even on slow frames, and recovers', () => {
    const kit = new GroundPowers('charlie');
    const hit = vi.fn();
    kit.running = true;
    expect(kit.speed).toBeGreaterThan(60);
    kit.start(false);
    expect(kit.start(true)).toBe(false);
    expect(kit.speed).toBe(0);
    kit.advance(.46,hit);
    expect(hit.mock.calls).toEqual([['Katana',0],['Katana',1],['Katana',2]]);
    kit.advance(.7,hit);
    expect(hit).toHaveBeenLastCalledWith('Katana',4);
    expect(hit).toHaveBeenCalledTimes(5);
    expect(kit.move).toBeUndefined();
    for (const time of TECHNIQUES.Katana.contacts) expect(katanaPose(time).arc).toBeCloseTo(0);
    expect(katanaPose(.43).low).toBe(1);
    expect(katanaPose(.74).spring).toBe(1);
    expect(inReach('Katana',0,0,-3,0,1)).toBe(false);
    expect(inReach('Katana',0,0,-3,0,1,1)).toBe(true);
  });

  it('chains the five-hit opening into six reverse cuts with a buffered finish', () => {
    const kit = new GroundPowers('charlie');
    const hit = vi.fn();
    kit.start(false);
    kit.advance(1.1,hit);
    expect(kit.start(false)).toBe(true);
    expect(kit.move).toBe('Flurry');
    for (const time of TECHNIQUES.Flurry.contacts) expect(katanaPose(time,true).arc).toBeCloseTo(0);
    expect(katanaPose(1.26,true).angle).toBeCloseTo(2*Math.PI);
    expect(strikePower('Katana',0,500).damage).toBeGreaterThan(100);
    expect(strikePower('Flurry',5,500).damage).toBe(235);
    kit.queueBreath();
    expect(kit.advance(1.3,hit)).toBe(true);
    expect(hit).toHaveBeenCalledTimes(11);
    expect(kit.move).toBe('Breath');
    kit.advance(1,hit);
    kit.start(false);
    expect(kit.move).toBe('Katana');
  });

  it('accelerates through six lethal contacts in two spins and lands in under a second', () => {
    const p = new GroundPowers('charlie');
    p.start(true);
    const hit = vi.fn();
    p.advance(.12,hit);
    expect(hit).not.toHaveBeenCalled();
    p.advance(.02,hit);
    expect(hit).toHaveBeenCalledWith('Breath',0);
    p.advance(.81,hit);
    expect(hit).toHaveBeenCalledTimes(6);
    expect(p.move).toBeUndefined();
    const times = TECHNIQUES.Breath.contacts;
    for (let i=2; i<times.length; i++) expect(times[i]-times[i-1]).toBeLessThan(times[i-1]-times[i-2]);
    expect(inReach('Breath',0,0,-7,0,1)).toBe(true);
    expect(inReach('Breath',0,0,7.1,0,1)).toBe(false);
    expect(inReach('Breath',0,5,1,0,1)).toBe(false);
    expect(strikePower('Breath',0,4500).damage).toBe(4500);
    expect(tidePose(.48).angle).toBeGreaterThan(3);
    expect(tidePose(.48).lift).toBeGreaterThan(1.2);
    expect(tidePose(.94).angle).toBeCloseTo(Math.PI*4);
    expect(tidePose(.94).lift).toBeCloseTo(0);
  });

  it('plants, turns and springs into the last saber strike, returning to centre', () => {
    expect(footballPose(.17,false).cut).toBeGreaterThan(0);
    expect(footballPose(.46,false).cut).toBeLessThan(0);
    expect(footballPose(.46,false).turn).toBe(1);
    expect(footballPose(.76,false).lift).toBeGreaterThan(.7);
    expect(footballPose(1.12,false)).toMatchObject({cut:0,lift:0});
  });

  it('launches Ethan from a low stance and lands on the final contact', () => {
    expect(feralPose(.096,false,3).load).toBe(1);
    expect(feralPose(.25,false,3).travel).toBe(3);
    expect(feralPose(.25,false,0).travel).toBe(0);
    expect(feralPose(1.1,true,2).air).toBeGreaterThan(.98);
    expect(feralPose(1.23,true,2).air).toBeLessThan(.1);
    expect(feralPose(1.58,true,2).travel).toBeCloseTo(3.54);
  });

  it('alternates claws and finishes a seven-strike frenzy with both hands', () => {
    expect(inReach('Claws',2,0,1,0,1)).toBe(true);
    expect(inReach('Claws',0,0,-4,0,1)).toBe(false);
    expect(strikePower('Frenzy',6,450).damage).toBe(450);
    const kit = new GroundPowers('ethan');
    const strike = vi.fn();
    kit.start(true);
    kit.advance(1.6,strike);
    expect(strike).toHaveBeenCalledTimes(7);
    const p = new GroundPowers('ethan');
    p.start(true);
    p.cancel();
    const hit = vi.fn();
    p.advance(2,hit);
    expect(hit).not.toHaveBeenCalled();
  });

  it('reuses bounded geometry throughout both special effects', () => {
    for (const id of ['charlie','ethan'] as const) {
      const p = new GroundPowers(id), fx = new GroundEffects(p,false);
      const root = new Group(), hand = new Object3D();
      root.add(fx.mesh,hand);
      p.start(true);
      for (let i=0; i<90; i++) {
        p.advance(.016, vi.fn());
        fx.update(i*.016,0,hand);
        const g = fx.mesh.geometry;
        expect(g.drawRange.count).toBeLessThanOrEqual(g.index!.count);
      }
      fx.update(2,0);
      expect(fx.mesh.visible).toBe(false);
      fx.dispose();
    }
  });
});

it('leaps to the nearest wall, climbs it, chains forward and drops on command', () => {
  const city = { buildings: new BuildingDirectory(), interiors: new InteriorIndex() };
  const leap = new BuildingLeap(), p = new Vector3(), v = new Vector3();
  expect(leap.launch(city,p)).toBe(false);
  city.buildings.add({minX:-5,maxX:5,minZ:45,maxZ:60,roofY:69}, {use:'Offices'});
  city.buildings.add({minX:-5,maxX:5,minZ:12,maxZ:22,roofY:32}, {use:'Offices'});
  expect(leap.launch(city,p)).toBe(true);
  const tick = (n: number, forward=false, climb=false) => {
    for(let i=0;i<n;i++) leap.step(city,p,v,.02,0,forward,climb);
  };
  tick(40);
  expect(leap.phase).toBe('wall');
  expect(p.z).toBeCloseTo(10.88);
  tick(15,false,true);
  expect(p.y).toBeGreaterThan(12);
  for (let i=0; i<55 && leap.phase === 'wall'; i++) tick(1,false,true);
  expect(leap.phase).toBe('roof');
  expect(p.y).toBeCloseTo(32.03);
  tick(60,true);
  expect(p.z).toBeGreaterThan(40);
  leap.stop();
  expect(leap.phase).toBeUndefined();
});

it('clears the overpass above the starting street, then grabs the wall away from its corner', () => {
  const city = { buildings: new BuildingDirectory(), interiors: new InteriorIndex(),
    getGroundHeightAt: (_x: number,z: number,y = 0) => z > 1 && z < 10 && y > 9 ? 12 : 0 };
  const leap = new BuildingLeap(), p = new Vector3(), v = new Vector3();
  city.buildings.add({minX:3,maxX:14,minZ:28,maxZ:48,roofY:40}, {use:'Offices'});
  expect(leap.launch(city,p)).toBe(true);
  expect(leap.running).toBe(true);
  for (let i=0; i<80; i++) {
    leap.step(city,p,v,.02,0,false,false);
    if (p.z < 10) expect(p.y).toBe(0);
  }
  expect(leap.phase).toBe('wall');
  expect(p.x).toBeGreaterThan(3);
  expect(p.y).toBeGreaterThan(10);
});

it('moves inward over the terrace to climb a recessed tower facade', () => {
  const city = { buildings: new BuildingDirectory(), interiors: new InteriorIndex() };
  const leap = new BuildingLeap(), p = new Vector3(), v = new Vector3();
  const access = {use:'Offices' as const, topY:60, setback:6};
  city.buildings.add({minX:-15,maxX:15,minZ:15,maxZ:45,roofY:16,access},access);
  leap.launch(city,p);
  for(let i=0;i<90;i++) leap.step(city,p,v,.02,0,false,true);
  expect(leap.phase).toBe('wall');
  expect(p.z).toBeCloseTo(19.88);
  expect(p.y).toBeGreaterThan(21);
});

it('stays above the starting roof until it clears the far edge on a downward leap', () => {
  const city = { buildings: new BuildingDirectory(), interiors: new InteriorIndex() };
  const leap = new BuildingLeap(), p = new Vector3(), v = new Vector3();
  city.buildings.add({minX:-9,maxX:9,minZ:6,maxZ:37,roofY:80}, {use:'Offices'});
  city.buildings.add({minX:-9,maxX:9,minZ:45,maxZ:53,roofY:12}, {use:'Offices'});
  leap.launch(city,p);
  for (let i=0; i<270 && leap.phase !== 'roof'; i++) leap.step(city,p,v,.02,0,false,true);
  expect(leap.phase).toBe('roof');
  for (let i=0; i<140; i++) {
    leap.step(city,p,v,.02,0,true,false);
    if (p.z < 37) expect(p.y).toBeGreaterThanOrEqual(80);
  }
  expect(p.z).toBeGreaterThan(40);
  expect(p.y).toBeCloseTo(12.03);
});

describe('Mason', () => {
  it('keeps fire, smoke and embers together at impact and disposes the blast after the smoke fades', () => {
    const point = new Vector3(12,0,7);
    const scene = new Group();
    const blast = new GrenadeBlast(point,false);
    const reduced = new GrenadeBlast(point,true);
    scene.add(blast.mesh);
    expect(blast.mesh.position.equals(point)).toBe(true);
    expect(reduced.mesh.geometry.instanceCount).toBeLessThan(blast.mesh.geometry.instanceCount);
    expect(blast.advance(.3)).toBe(false);
    expect(blast.advance(.85)).toBe(false);
    expect(blast.advance(1)).toBe(true);
    blast.dispose();
    reduced.dispose();
    expect(scene.children).toHaveLength(0);
  });
  it('aims the roof gun independently of vehicle heading and removes it on disposal', () => {
    const hatch = new Group();
    hatch.rotation.y = .73;
    hatch.position.set(13,2,-9);
    const turret = new ApcTurret(hatch);
    const target = new Vector3(9,1,20);
    const start = turret.pivot.getWorldPosition(new Vector3());
    const muzzle = turret.fireAt(target,false);
    expect(muzzle.sub(start).normalize().dot(target.sub(start).normalize())).toBeCloseTo(1);
    turret.dispose();
    expect(hatch.children).toHaveLength(0);
  });
  it.each([true, false])('uses the same travel action to leave the APC on phone=%s', phone => {
    const controls = { toggleFlight: vi.fn(), setMobileAscend: vi.fn(), setMobileFiring: vi.fn(),
      setMobileMove: vi.fn(), setBoost: vi.fn(), setMobileBrake: vi.fn() };
    render(<MobileTouchDeck engine={controls as unknown as GameControls} character="mason"
      isMobilePhone={phone} telemetry={{ ...createInitialTelemetry(), drivingVehicleName: 'BearCat', inAPC: true }} />);
    const exit = screen.getByText('EXIT APC').closest('button')!;
    const gun = screen.getByText('MG').closest('button')!;
    fireEvent.pointerDown(gun, { pointerId: 4, pointerType: 'touch' });
    expect(controls.setMobileFiring).toHaveBeenCalledWith(true);
    fireEvent.pointerUp(gun, { pointerId: 4, pointerType: 'touch' });
    expect(controls.setMobileFiring).toHaveBeenCalledWith(false);
    fireEvent.pointerDown(exit, { pointerId: 5, pointerType: 'touch' });
    fireEvent.pointerUp(exit, { pointerId: 5, pointerType: 'touch' });
    expect(controls.toggleFlight).toHaveBeenCalledOnce();
  });

  it.each([12,30,60,120])('keeps 25 rounds per second at %i fps and stops on release', fps => {
    const p = new GroundPowers('mason'), hit = vi.fn();
    for (let i=0; i<fps; i++) {
      p.start(false);
      p.advance(1/fps,hit,true);
    }
    expect(hit).toHaveBeenCalledTimes(25);
    p.advance(.5,hit,false);
    expect(hit).toHaveBeenCalledTimes(25);
    expect(p.move).toBeUndefined();
  });

  it('repeats gunfire and allows an immediate grenade override', () => {
    const p = new GroundPowers('mason'), hit=vi.fn();
    for (let i=0;i<8;i++) { p.start(false); p.advance(.11,hit); }
    expect(hit).toHaveBeenCalledTimes(8);
    p.start(false);
    expect(p.start(true)).toBe(true);
    p.advance(.15,hit);
    expect(hit).toHaveBeenLastCalledWith('Grenade',0);
  });

  it('finds a live target and stops a ballistic round at a wall between frames', () => {
    const zombie = { x:0,y:0,z:12,hp:90 };
    expect(aimedZombie([{...zombie,hp:0},zombie], new Vector3(0,1,-5),
      new Vector3(0,0,1),new Vector3(),false)).toBe(zombie);
    const arc = new GrenadeArc(new Vector3(0,1,0),new Vector3(0,1,40));
    expect(arc.advance(.1, () => false)).toBe(false);
    expect(arc.position.y).toBeGreaterThan(1);
    expect(arc.advance(.6, p => p.z > 9 && p.z < 9.4)).toBe(true);
    expect(arc.position.z).toBeLessThan(9.4);
  });

  it('uses the current spot if clear, or finds room for the full chassis nearby', () => {
    const p=new Vector3(0,2,0);
    expect(apcPlacement(p,0,()=>2,()=>false)).toMatchObject({x:0,y:2,z:0});
    const spot = apcPlacement(p,0,()=>2,(x,_y,z)=>Math.hypot(x,z)<5)!;
    expect(Math.hypot(spot.x,spot.z)).toBeGreaterThan(5);
  });
});
