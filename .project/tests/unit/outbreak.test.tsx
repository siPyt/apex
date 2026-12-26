import { DISTRICT_SITES } from '../../../src/engine/world/importedDistricts';
import { resolveDistrictName } from '../../../src/engine/gameState';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DifficultyMenu, OutbreakHud } from '../../../src/components/DifficultyMenu';
import {
  advanceExposure, cityHordePositions, CITIES, infectionCity, DIFFICULTIES, openingStreet, outbreakSites, outbreakStatus, OUTBREAK_RULES, type Resident,
} from '../../../src/engine/outbreak';
import { HORDE_SPAWN_CONFIGS } from '../../../src/engine/world/worldLayout';
import { BuildingDirectory } from '../../../src/engine/world/buildingAccess';
import { RuinedCity } from '../../../src/engine/world/ruinedCity';

afterEach(cleanup);

describe('Choosing a campaign', () => {
  it('draws a single random city with equal weight even when one city has four packs', () => {
    const draws = CITIES.map((_,i) => outbreakSites('easy', (i+.5)/CITIES.length));
    expect(draws.every(sites => sites.length === 1)).toBe(true);
    expect(draws.flat().map(site => site.district)).toEqual([...new Set(HORDE_SPAWN_CONFIGS.map(s => s.district))]);
  });

  it('keeps the full Hard outbreak on a small island when both flanking roads are underwater', () => {
    const city = CITIES[0];
    const directors = [city];
    const positions = cityHordePositions({
      getGroundHeightAt: (x,z) => Math.hypot(x-city.x,z-city.z) > 100 ? -1 : 0,
      queryBuildingAt: () => null,
    },city,OUTBREAK_RULES.hard.flanks,directors);
    const ids = Array.from({length:160}, () => positions.next().value?.hordeId);
    expect(new Set(ids)).toEqual(new Set([city.id]));
    expect(directors).toHaveLength(1);
  });

  it('uses another street if a wall, water or a ledge cuts off the nearest approach', () => {
    const world = {
      getGroundHeightAt: (x: number,z: number) => z < -2 ? -1 : x > 3 ? 15 : 0,
      queryBuildingAt: (_x: number,z: number) => z === 12 ? {minX:-2,maxX:2,minZ:11,maxZ:13,roofY:19} : null,
    };
    expect(openingStreet(world,[{x:0,z:0}])).toMatchObject({x:-44,z:0,y:0, civilian:{z:0}});
    expect(openingStreet({...world,getGroundHeightAt:()=>-4},[{x:0,z:0}])).toBeUndefined();
  });

  it('uses the city name at street level in every high-elevation district', () => {
    for (const site of DISTRICT_SITES) {
      expect(resolveDistrictName(site.x,site.z,site.streetY)).toBe(site.telemetryName);
    }
  });

  it('alternates distinct cities for Medium and fills every city for Hard', () => {
    expect(CITIES).toHaveLength(29);
    expect(outbreakSites('medium')).toEqual(CITIES.filter((_,i) => i % 2 === 0));
    expect(outbreakSites('hard')).toEqual(CITIES);
    expect(outbreakSites('apocalypse')).toEqual(HORDE_SPAWN_CONFIGS);
    expect(DIFFICULTIES.map(d => OUTBREAK_RULES[d].threat)).toEqual([1,2,3,5]);
  });

  it.each(DIFFICULTIES)('starts %s using exactly the preview and lets players skip the guide', mode => {
    const start = vi.fn();
    render(<DifficultyMenu onStart={start} />);
    const card = screen.getByRole('button', {name: new RegExp(OUTBREAK_RULES[mode].label)});
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(start).not.toHaveBeenCalled();
    const guide = screen.getByRole('checkbox') as HTMLInputElement;
    if (guide.checked) fireEvent.click(guide);
    fireEvent.click(screen.getByRole('button', {name: /Start game/}));
    const run = start.mock.calls[0][0];
    expect(run).toMatchObject({mode, guide:false});
    if (mode === 'easy') expect(screen.getByText(outbreakSites(mode,run.roll)[0].district)).toBeTruthy();
  });

  it('cancels a difficulty change without starting a game', () => {
    const start = vi.fn(), cancel = vi.fn();
    render(<DifficultyMenu initial="apocalypse" onCancel={cancel} onStart={start} />);
    fireEvent.click(screen.getByText('Easy'));
    fireEvent.click(screen.getByText('Back to pause'));
    expect(cancel).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
});

describe('City containment', () => {
  const player = {x: 0, z: 0};
  const first = {x: 10, y: 0, z: 0, hordeId: 33, hp: 50};
  const second = {...first, x: 100, hordeId: 1};
  const third = {...first, x: 1500, hordeId: 27};

  it('counts overlapping packs once, retains distant survivors and points toward the closest', () => {
    const status = outbreakStatus('hard',player,-Math.PI/2,2,[first,second],[third]);
    expect(status).toMatchObject({active:2, remaining:3,turned:2,target:{distance:10,bearing:0}});
    expect(outbreakStatus('hard',player,0,2,[],[first,second,third])).toMatchObject({active:2, remaining:3});
    expect(outbreakStatus('hard',player,0,2,[{...first,hp:0}],[third])).toMatchObject({active:1, remaining:1,target:{distance:1500}});
  });

  it('recognizes a new city when a pack infects a human outside its original district', () => {
    const city = infectionCity(1900,-3500,first.hordeId);
    expect(city).toBe('LEONIDA SKYLINE SOUTH');
    expect(outbreakStatus('easy',player,0,1,[first,{...first,city}],[]).active).toBe(2);
    expect(infectionCity(12300,11500,first.hordeId)).toBe(CITIES[0].district);
  });

  it('distinguishes a carrier warning from a full clear and shows damage near a horde', () => {
    const warning = outbreakStatus('medium',player,0,0,[],[],{carrierSeconds:22});
    const {rerender} = render(<OutbreakHud status={warning}/>);
    expect(screen.getByText('Carrier turns in 22s')).toBeTruthy();
    expect(screen.queryByText('Outbreak contained')).toBeNull();
    const infected = outbreakStatus('medium',player,0,1,[first],[],{damage:{at:()=>.5}});
    rerender(<OutbreakHud status={infected}/>);
    expect(screen.getByText('50% damage')).toBeTruthy();
    expect(screen.getByText('1 infected in 1 city')).toBeTruthy();
    const apocalypse = outbreakStatus('apocalypse',player,0,0,[first],[second],{initialPopulation:4000});
    rerender(<OutbreakHud status={apocalypse}/>);
    expect(screen.getByText('2 left')).toBeTruthy();
  });

  it('finishes only after the last living infected is gone', () => {
    const status = outbreakStatus('easy',player,0,0,[{...first,hp:0}],[]);
    expect(status.target).toBeUndefined();
    const {rerender} = render(<OutbreakHud status={status}/>);
    expect(screen.getByText('Outbreak contained')).toBeTruthy();
    rerender(<OutbreakHud status={{...status,mode:'apocalypse'}}/>);
    expect(screen.getByText('All hordes cleared')).toBeTruthy();
  });

  it('requires a sustained attack and interrupts an offscreen hit if the path becomes blocked', () => {
    const person: Resident = {id:51,x:2,z:3,deadline:35,attacker:2};
    expect(advanceExposure(person,34,true)).toBe(false);
    expect(advanceExposure(person,35,true)).toBe(false);
    expect(advanceExposure(person,35.3,false)).toBe(false);
    expect(advanceExposure(person,36,true)).toBe(false);
    expect(advanceExposure(person,36.3,true)).toBe(true);
  });
});

it('streams physical debris near city blocks and keeps the original tower material intact', () => {
  const buildings = new BuildingDirectory();
  buildings.add({minX: 2,maxX:25,minZ:2,maxZ:25,roofY:80},{use:'Offices'});
  const city = new RuinedCity({buildings, getGroundHeightAt: () => 0, queryBuildingAt: () => null}, false);
  const glass = new THREE.MeshStandardMaterial();
  const root = new THREE.Group();
  const a = new THREE.Mesh(new THREE.BoxGeometry(),glass), b = a.clone();
  root.add(a,b);
  city.burnPlot(root);
  expect(a.material).not.toBe(glass);
  expect(a.material).toBe(b.material);
  city.update({x:0,z:0},1);
  const [debris, fires] = city.root.children as THREE.InstancedMesh[];
  expect(debris.count).toBeGreaterThan(0);
  expect(fires.count).toBeGreaterThan(0);
  city.update({x:1,z:1},2);
  city.update({x:11000,z:11000},3);
  expect(debris.count).toBe(0);
  expect(fires.count).toBe(0);
  city.dispose();
});
