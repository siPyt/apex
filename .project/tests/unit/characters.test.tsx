import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, Object3D, Vector3 } from 'three';
import { DifficultyMenu } from '../../../src/components/DifficultyMenu';
import { MobileTouchDeck } from '../../../src/components/MobileTouchDeck';
import { getWalkthroughSteps } from '../../../src/components/UiWalkthroughOverlay';
import { createInitialTelemetry } from '../../../src/engine/gameState';
import type { GameControls } from '../../../src/engine/gameControls';
import { CHARACTERS, type Character } from '../../../src/engine/characters';
import { GroundEffects } from '../../../src/engine/groundEffects';
import {
  GroundPowers, inReach, katanaPose, strikePower, swordTravel, TECHNIQUES, tidePose,
} from '../../../src/engine/groundPowers';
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

  it.each(['charlie','ethan','mason'] as const)('maps the three action slots for %s', id => {
    const fighter = CHARACTERS[id];
    for (const phone of [true, false]) {
      const controls = { setMobileFiring: vi.fn(), triggerPunch: vi.fn(), toggleFlight: vi.fn(),
        setMobileAscend: vi.fn(), setMobileMove: vi.fn(), setBoost: vi.fn() };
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
      expect(screen.queryByText('FLY')).toBeNull();
      const steps = getWalkthroughSteps(phone ? 'phone' : 'desktop',id);
      expect(steps[2].chips[0].badge).toContain(fighter.travel.toUpperCase());
      cleanup();
    }
  });
});

describe('Combat and choreography', () => {
  it('advances through the lunge, turns fully and lands after the uppercut', () => {
    expect(swordTravel(0)).toBe(0);
    expect(swordTravel(.19)).toBeCloseTo(1.05);
    expect(swordTravel(1.03)).toBeCloseTo(1.95);
    expect(katanaPose(.31).pivot).toBeCloseTo(1);
    expect(katanaPose(.74).lift).toBeGreaterThan(.7);
    expect(katanaPose(1.03).angle).toBeCloseTo(-2*Math.PI);
    expect(katanaPose(1.03).lift).toBe(0);
  });

  it('resolves three crossings once each, even on slow frames, and recovers', () => {
    const kit = new GroundPowers('charlie');
    const hit = vi.fn();
    kit.running = true;
    expect(kit.speed).toBeGreaterThan(60);
    kit.start(false);
    expect(kit.start(true)).toBe(false);
    expect(kit.speed).toBe(0);
    kit.advance(.46,hit);
    expect(hit.mock.calls).toEqual([['Katana',0],['Katana',1]]);
    kit.advance(.7,hit);
    expect(hit).toHaveBeenLastCalledWith('Katana',2);
    expect(kit.move).toBeUndefined();
    for (const time of TECHNIQUES.Katana.contacts) expect(katanaPose(time).arc).toBeCloseTo(0);
    expect(katanaPose(.43).low).toBe(1);
    expect(katanaPose(.74).spring).toBe(1);
    expect(inReach('Katana',0,0,-3,0,1)).toBe(false);
  });

  it('spins through a full revolution and kills even a scaled brute behind Charlie', () => {
    const p = new GroundPowers('charlie');
    p.start(true);
    const hit = vi.fn();
    p.advance(.37,hit);
    expect(hit).not.toHaveBeenCalled();
    p.advance(.02,hit);
    expect(hit).toHaveBeenCalledWith('Breath',0);
    expect(inReach('Breath',0,0,-7,0,1)).toBe(true);
    expect(inReach('Breath',0,0,7.1,0,1)).toBe(false);
    expect(inReach('Breath',0,5,1,0,1)).toBe(false);
    expect(strikePower('Breath',0,4500).damage).toBe(4500);
    expect(tidePose(.48).angle).toBeGreaterThan(3);
    expect(tidePose(.48).lift).toBeGreaterThan(1.2);
    expect(tidePose(1.03).angle).toBeCloseTo(Math.PI*2);
    expect(tidePose(1.03).lift).toBeCloseTo(0);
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
  it.each([true, false])('uses the same travel action to leave the APC on phone=%s', phone => {
    const controls = { toggleFlight: vi.fn(), setMobileAscend: vi.fn(), setMobileFiring: vi.fn(),
      setMobileMove: vi.fn(), setBoost: vi.fn(), setMobileBrake: vi.fn() };
    render(<MobileTouchDeck engine={controls as unknown as GameControls} character="mason"
      isMobilePhone={phone} telemetry={{ ...createInitialTelemetry(), drivingVehicleName: 'BearCat', inAPC: true }} />);
    const exit = screen.getByText('EXIT APC').closest('button')!;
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
