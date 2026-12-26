import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VisibleChildrenGroup } from '../../../src/engine/world/cityInstanceVisibility';
import { BoostCadence, flightFov, flightPitch, flightSpeed, flightStep, skimInFlight } from '../../../src/engine/flight';
import { createSpatialColliderSolver } from '../../../src/engine/viceCityWorld';
import { buildDistrict, districtMaterials } from '../../../src/engine/world/buildDistrict';
import { planDistrict } from '../../../src/engine/world/districtBlocks';
import { BLOCK, DISTRICT_SITES, districtAt } from '../../../src/engine/world/importedDistricts';
import { getGroundHeightAt } from '../../../src/engine/world/worldLayout';
import { distanceToHighwayNetwork } from '../../../src/engine/world/transitNetwork';

it('skips hidden rigs and applies parent and bone movement when they return', () => {
  const layer = new VisibleChildrenGroup();
  const root = new THREE.Group();
  const bone = new THREE.Object3D();
  root.add(bone);
  layer.add(root);
  root.visible = false;
  layer.position.x = 5;
  bone.position.z = 7;
  layer.updateMatrixWorld();
  expect(bone.matrixWorld.elements[14]).toBe(0);
  root.visible = true;
  layer.updateMatrixWorld();
  expect(bone.matrixWorld.elements[14]).toBe(7);
  expect(bone.matrixWorld.elements[12]).toBe(5);
});

describe('Boosted flight', () => {
  it('flies level at the starting camera angle and still accepts a dive or descent', () => {
    const v = new THREE.Vector3(), d = new THREE.Vector3(), pos = new THREE.Vector3(0,15,0);
    for (let i=0; i<90; i++) {
      flightStep(v,d,1/60,0,.09,1,0,0,285,true);
      pos.add(d);
    }
    expect(pos.z).toBeLessThan(-350);
    expect(pos.y).toBeCloseTo(15);
    expect(skimInFlight(280,.15,1,false)).toBe(true);
    expect(skimInFlight(280,.15,1,true)).toBe(false);
    expect(skimInFlight(280,.6,1,false)).toBe(false);
    flightStep(v,d,.05,0,.09,1,0,-1,285,true);
    expect(v.y).toBeLessThan(0);
    expect(flightPitch(.55)).toBeCloseTo(.55);
    expect(flightPitch(-.55)).toBeCloseTo(-.55);
    expect(flightPitch(.12)).toBe(0);
    expect(flightPitch(.13)).toBeLessThan(.002);
  });

  it('smooths alternating frame times in boost without reducing steady travel speed', () => {
    const cadence = new BoostCadence();
    expect(cadence.sample(.02,false)).toBe(.02);
    let total = 0, previous = .02, worst = 0;
    for(let i=0; i<240; i++) {
      const dt = cadence.sample(i%2 ? .032 : .008,true);
      worst = Math.max(worst,285*Math.abs(previous-dt));
      previous = dt;
      total += dt;
    }
    expect(worst).toBeLessThan(1);
    expect(total).toBeCloseTo(4.8,1);
    expect(cadence.sample(.04,false)).toBe(.04);
    expect(cadence.sample(.04,true)).toBe(.04);
  });

  it('keeps the same top speed without a speed or zoom jump at the old boundaries', () => {
    expect(flightSpeed(255, 0, false)).toBe(54);
    expect(flightSpeed(0, 10, true)).toBe(175);
    expect(flightSpeed(320, 0, true)).toBe(285);
    expect(flightSpeed(35, 2300, true)).toBe(285);
    expect(flightSpeed(141, 0, true) - flightSpeed(139, 0, true)).toBeLessThan(3);
    expect(flightSpeed(0, 1801, true) - flightSpeed(0, 1799, true)).toBeLessThan(1);
    expect(flightFov(0)).toBe(flightFov(54));
    expect(flightFov(285)).toBe(70);
  });

  it('matches boost and braking distances at 20, 30, 60 and 144 fps', () => {
    function trip(fps: number) {
      const pos = new THREE.Vector3(), vel = new THREE.Vector3(), delta = new THREE.Vector3();
      for (let i = 0; i < fps*2; i++) {
        flightStep(vel,delta,1/fps,0,0,i<fps ? 1 : 0,0,0,285,i<fps);
        pos.add(delta);
      }
      return pos.z;
    }
    const expected = trip(60);
    expect(expected).toBeLessThan(-240);
    for (const fps of [20,30,144]) expect(trip(fps)).toBeCloseTo(expected,7);
  });

  it('caps combined climb and forward input and keeps a hover stationary', () => {
    const v = new THREE.Vector3(), d = new THREE.Vector3();
    flightStep(v,d,.02,0,0,0,0,0,285,true);
    expect(v.length()).toBe(0);
    for(let i=0;i<100;i++) flightStep(v,d,.05,1,-.6,1,0,1,285,true);
    expect(v.length()).toBeCloseTo(285,5);
    expect(d.length()).toBeLessThanOrEqual(14.251);
  });
});

describe('Playable outer districts', () => {
  it('keeps lots on dry streets, out of travel lanes and away from interchanges', () => {
    for (const spec of DISTRICT_SITES) {
      const { plots } = planDistrict(spec);
      expect(plots.length, spec.id).toBeGreaterThan(25);
      const blocked = plots.filter(p =>
        getGroundHeightAt(p.x,p.z) !== spec.streetY ||
        districtAt(p.x,p.z)?.id !== spec.id ||
        Math.abs(p.x - BLOCK * Math.round(p.x/BLOCK)) < p.width/2+14 ||
        Math.abs(p.z - BLOCK * Math.round(p.z/BLOCK)) < p.depth/2+14 ||
        distanceToHighwayNetwork(p.x,p.z) < Math.hypot(p.width,p.depth)/2 + 16);
      expect(blocked, spec.id).toEqual([]);
      if (spec.asset === 'urban') expect(plots.every(p=>p.floors<=3)).toBe(true);
      if (['energyPlant','melbourne','newYork'].includes(spec.asset)) {
        expect(plots.some(p=>p.crown), spec.id).toBe(true);
      }
    }
  });

  it('aligns actual facade geometry, accessible entrances, setbacks and roof landings', () => {
    const spec = DISTRICT_SITES.find(s=>s.id==='skyline-south')!;
    const world = createSpatialColliderSolver();
    const city = buildDistrict(spec, world, districtMaterials(), true);
    const faces = city.root.getObjectByName('Buildings') as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    let checked = 0;
    for (let i=0; i<faces.count; i++) {
      faces.getMatrixAt(i,matrix);
      const a = matrix.elements;
      if (Math.abs(a[13]-a[5]/2) > .001) continue;
      const x = a[12]+spec.x, z = a[14]+spec.z;
      const site = world.buildings.entrance(x, spec.streetY, z+a[10]/2+2)!;
      expect(site.cx).toBe(x);
      expect(site.bounds.maxZ).toBeCloseTo(z+a[10]/2);
      expect(site.bounds.minX).toBeCloseTo(x-a[0]/2);
      expect(world.querySupportFloorAt(site.roofX,site.roofZ,.42,site.roofY)).toBeCloseTo(site.roofY);
      expect(world.queryBuildingAt(x, z, .42, spec.streetY)).toBeTruthy();
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    expect(city.map.plots.length).toBe(checked);
    const trim = city.root.getObjectByName('Rooftops') as THREE.InstancedMesh;
    // A cap exactly on the roof flickers at high altitude.
    for (let i=0; i<trim.count; i++) {
      trim.getMatrixAt(i,matrix);
      const a = matrix.elements;
      const y = a[13] + a[5] / 2;
      const x = a[12]+spec.x, z = a[14]+spec.z;
      const roof = world.buildings.nearby(x,z).find(s=>s.cx===x&&s.cz===z);
      if (roof) expect(y).toBeLessThan(roof.roofY - roof.streetY - .2);
    }
    for (const { x, z, width, depth } of city.map.plots) {
      const site = world.buildings.nearby(x,z).find(s=>s.cx===x&&s.cz===z)!;
      expect(site.bounds.maxX - site.bounds.minX).toBe(width);
      expect(site.bounds.maxZ - site.bounds.minZ).toBe(depth);
    }
  });

  it('installs the anti-aliased window grid and road markings on the shared materials', () => {
    const kit = districtMaterials();
    // These hooks only consume the sources and uniforms from the renderer parameters.
    type Shader = Parameters<typeof kit.facade.onBeforeCompile>[0];
    const shader = () => ({ ...THREE.ShaderLib.standard, uniforms: {} } as Shader);
    const facade = shader(), paving = shader();
    kit.facade.onBeforeCompile(facade, {} as THREE.WebGLRenderer);
    kit.paving.onBeforeCompile(paving, {} as THREE.WebGLRenderer);
    expect(facade.uniforms).toHaveProperty('night');
    expect(facade.vertexShader).toContain('attribute float style');
    expect(facade.fragmentShader).toContain('fwidth(grid)');
    expect(paving.fragmentShader).toContain('fwidth(p)');
    expect(paving.fragmentShader).toContain('100.');
  });

  it('keeps the center of each landing pad clear and its lights in the rooftop group', () => {
    const spec = DISTRICT_SITES.find(s => s.id === 'skyline-south')!;
    const world = createSpatialColliderSolver();
    const city = buildDistrict(spec, world, districtMaterials(), true);
    const lights = city.mid.getObjectByName('Landing lights') as THREE.InstancedMesh;
    const faces = city.root.getObjectByName('Buildings') as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    let pads = 0;
    for (let i = 0; i < faces.count; i++) {
      if (faces.geometry.getAttribute('roofType').getX(i) !== 1) continue;
      pads++;
      faces.getMatrixAt(i, m);
      const a = m.elements;
      const top = spec.streetY + a[13] + a[5] / 2;
      expect(world.querySupportFloorAt(spec.x + a[12], spec.z + a[14], .42, top + .1)).toBeCloseTo(top, 3);
      // The topmost collider on a vertical approach must be the deck itself.
      expect(world.queryBuildingAt(spec.x + a[12], spec.z + a[14], .42)?.roofY).toBeCloseTo(top, 3);
    }
    expect(pads).toBeGreaterThan(0);
    expect(lights.count).toBe(4 * pads);
  });

  it('sets street lights along the curb with supports outside the driving lanes', () => {
    const spec = DISTRICT_SITES.find(s => s.id === 'skyline-south')!;
    const world = createSpatialColliderSolver();
    const city = buildDistrict(spec, world, districtMaterials(), true);
    const lights = city.street.getObjectByName('Street lights') as THREE.InstancedMesh;
    const transform = new THREE.Matrix4();
    expect(lights.count).toBeGreaterThan(0);
    for (let i = 0; i < lights.count; i++) {
      lights.getMatrixAt(i, transform);
      const x = transform.elements[12], z = transform.elements[14];
      const road = BLOCK * Math.round(x / BLOCK);
      const pole = road + Math.sign(x - road) * 10;
      expect(world.queryBuildingAt(spec.x + pole, spec.z + z, .2, spec.streetY)).toBeTruthy();
      expect(world.queryBuildingAt(spec.x + road, spec.z + z, .5, spec.streetY)).toBeNull();
    }
  });

  it('keeps actual streets open even in lower-density districts', () => {
    const kit = districtMaterials();
    for(const spec of DISTRICT_SITES.slice(0,6)) {
      const world = createSpatialColliderSolver();
      const {map} = buildDistrict(spec,world,kit,false);
      for (const {x,z} of map.plots) {
        const roof = world.buildings.nearby(x,z).find(b=>b.cx===x&&b.cz===z)!;
        expect(world.querySupportFloorAt(roof.roofX,roof.roofZ,.42,roof.roofY+.1)).toBeCloseTo(roof.roofY);
      }
      for(let p=-300;p<=300;p+=10) {
        expect(world.queryBuildingAt(spec.x+3,spec.z+p,.5,spec.streetY)).toBeNull();
        expect(world.queryBuildingAt(spec.x+p,spec.z-3,.5,spec.streetY)).toBeNull();
      }
    }
  });
});
