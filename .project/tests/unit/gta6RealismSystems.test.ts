import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildAmbientCityTraffic } from '../../../src/engine/world/ambientTraffic';
import { spawnSculptedDrivingVehicle } from '../../../src/engine/world/vehicleModels';
import {
  createHighwayDeckMaterial,
  createUltraHDGlassTowerMaterial,
  createWorldSpaceRoadMaterial,
  setWorldShaderTime,
  setWorldWindStrength,
} from '../../../src/engine/world/worldMaterials';
import {
  buildDiverseBuildingsAndNeighborhoods,
  createRedBrickMasonryMaterial,
} from '../../../src/engine/world/neighborhoodsAndGates';
import { buildLandmarksAndDistricts } from '../../../src/engine/world/landmarksAndDistricts';
import { buildStreetPropsAndAtmosphere } from '../../../src/engine/world/streetPropsAndVehicles';
import {
  buildViceCityWorld,
  spawnFerrariVehicle,
  spawnSwatBearcatVehicle,
  type BuildingCollider,
  type DestructibleProp,
  type LiftableWorldAsset,
} from '../../../src/engine/viceCityWorld';
import * as CANNON from 'cannon-es';

function createMock2dCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const base: Record<string, unknown> = {
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w) * Math.max(1, h) * 4),
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w) * Math.max(1, h) * 4),
    }),
    measureText: (txt: string) => ({ width: txt.length * 8 }),
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      return noop;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('GTA 6 realism upgrades — traffic signals, car suspension/lights, spatial audio, wind/puddle shaders', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((id: string) => {
      if (id === '2d') return createMock2dCtx();
      return null;
    }) as typeof HTMLCanvasElement.prototype.getContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('halts background ambient traffic on red signals and resumes on green', () => {
    const scene = new THREE.Scene();
    let stopAll = true;
    let stopCheckCount = 0;

    const fakeSignals = {
      update: () => {},
      shouldStop: () => {
        stopCheckCount++;
        return stopAll;
      },
    };

    const sys = buildAmbientCityTraffic(scene, 'desktop', fakeSignals);
    const meshes = scene.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    expect(meshes.length).toBeGreaterThan(0);

    // Step far outside the 234m cull zone where traffic streams run; verify shouldStop is queried
    const snapshotStopped: number[] = [];
    sys.update(0.2, 5000, 0, 5000);
    expect(stopCheckCount).toBeGreaterThan(0);

    const sampleMesh = meshes[0];
    const mat = new THREE.Matrix4();
    for (let i = 0; i < Math.min(5, sampleMesh.count); i++) {
      sampleMesh.getMatrixAt(i, mat);
      snapshotStopped.push(mat.elements[12], mat.elements[14]);
    }

    stopAll = false;
    sys.update(0.25, 5000, 0, 5000);
    let movedCount = 0;
    for (let i = 0; i < Math.min(5, sampleMesh.count); i++) {
      sampleMesh.getMatrixAt(i, mat);
      if (
        Math.hypot(mat.elements[12] - snapshotStopped[i * 2], mat.elements[14] - snapshotStopped[i * 2 + 1]) > 0.05
      ) {
        movedCount++;
      }
    }
    expect(movedCount).toBeGreaterThan(0);
  });

  it('builds expressive vehicle lighting, front steering pivots, and spring chassis group', () => {
    const scene = new THREE.Scene();
    const world = new CANNON.World();
    const emptyGltf = { scene: new THREE.Group(), animations: [] } as unknown as GLTF;

    const car = spawnSculptedDrivingVehicle(
      7,
      'muscle',
      emptyGltf,
      0,
      0,
      'z',
      0,
      -3.4,
      0,
      1,
      scene,
      world,
      true,
    );

    expect(car.chassisGroup).toBeDefined();
    expect(car.frontWheelPivots?.length).toBe(2);
    expect(car.taillightMat).toBeDefined();
    expect(car.headlightBeam).toBeDefined();
    expect(car.leftSignalMesh).toBeDefined();
    expect(car.rightSignalMesh).toBeDefined();
    expect(car.wheels.length).toBe(4);
  });

  it('routes outdoor world soundscapes through an indoor low-pass muffler and activates room reverb indoors', async () => {
    const createdFilters: Array<{ type: BiquadFilterType; freqTarget: number | null }> = [];
    const convolvers: Array<{ bufferSet: boolean }> = [];
    const param = (val = 0, onTarget?: (v: number) => void) => ({
      value: val,
      setValueAtTime: vi.fn((v: number) => onTarget?.(v)),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn((v: number) => onTarget?.(v)),
    });
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });

    class MockCtx {
      sampleRate = 44100;
      state = 'running';
      currentTime = 2.0;
      destination = node();
      resume = vi.fn(async () => {});
      createDynamicsCompressor = vi.fn(() => ({
        ...node(),
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      }));
      createConvolver = vi.fn(() => {
        const rec = { ...node(), _buf: null as unknown };
        Object.defineProperty(rec, 'buffer', {
          set(v) {
            rec._buf = v;
            convolvers.push({ bufferSet: Boolean(v) });
          },
          get() {
            return rec._buf;
          },
        });
        return rec;
      });
      createBiquadFilter = vi.fn(() => {
        const rec: { type: BiquadFilterType; freqTarget: number | null } = {
          type: 'lowpass',
          freqTarget: null,
        };
        createdFilters.push(rec);
        return {
          ...node(),
          get type() {
            return rec.type;
          },
          set type(t: BiquadFilterType) {
            rec.type = t;
          },
          frequency: param(18000, (v) => {
            rec.freqTarget = v;
          }),
          Q: param(1),
        };
      });
      createBuffer = vi.fn((ch: number, len: number, rate: number) => {
        const arr = Array.from({ length: ch }, () => new Float32Array(len));
        return { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: (i: number) => arr[i] };
      });
      createBufferSource = vi.fn(() => ({ ...node(), buffer: null, loop: false, start: vi.fn(), stop: vi.fn() }));
      createWaveShaper = vi.fn(() => ({ ...node(), curve: null, oversample: 'none' }));
      createGain = vi.fn(() => ({ ...node(), gain: param(1) }));
      createOscillator = vi.fn(() => ({ ...node(), type: 'triangle', frequency: param(100), start: vi.fn(), stop: vi.fn() }));
      createStereoPanner = vi.fn(() => ({ ...node(), pan: param(0) }));
    }

    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: MockCtx,
    });

    const { soundFX } = await import('../../../src/engine/audioSynth');
    soundFX.playFootstep('marble', true, false);
    soundFX.playFootstep('puddle', false, false);
    soundFX.playFootstep('sand', false, false);
    soundFX.playGlassShatter();
    soundFX.playCarHorn(true);
    soundFX.playCarPassWhoosh(0.4, 22, 6);

    soundFX.updateAmbientEnvironment({
      isIndoors: true,
      interiorTheme: 'bank',
      isRaining: true,
      isFlying: false,
      altitude: 0,
      oceanProximity: 0.4,
      speed: 5,
    });

    expect(convolvers.length).toBeGreaterThanOrEqual(1);
    expect(convolvers[0].bufferSet).toBe(true);
    expect(createdFilters.some((f) => f.freqTarget !== null && f.freqTarget <= 750)).toBe(true);

    soundFX.updateAmbientEnvironment({
      isIndoors: false,
      interiorTheme: null,
      isRaining: true,
      isFlying: true,
      altitude: 60,
      oceanProximity: 0.9,
      speed: 25,
    });
    soundFX.playElevatorDing();
    soundFX.playCounterPurchase();
    soundFX.playDistantSirenEcho();
    expect(createdFilters.some((f) => f.freqTarget !== null && f.freqTarget >= 15000)).toBe(true);
  });

  it('resolves Leonida street names and scatters ambient crowds cleanly on explosion panic pulses', async () => {
    const { resolveStreetName } = await import('../../../src/engine/gameState');
    const { buildAmbientCityCrowds } = await import('../../../src/engine/world/ambientCrowds');

    expect(resolveStreetName(0, 45)).toBe('Biscayne Blvd');
    expect(resolveStreetName(320, 45)).toBe('Ocean Drive');

    const scene = new THREE.Scene();
    const crowds = buildAmbientCityCrowds(scene, 'desktop');
    expect(crowds.triggerPanicPulse).toBeDefined();
    crowds.triggerPanicPulse?.(342, 0, 120);
    expect(() => crowds.update(0.1, 1000, 0, 1000)).not.toThrow();

    const inst = scene.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    expect(inst).toBeDefined();
    const mat = new THREE.Matrix4();
    inst!.getMatrixAt(0, mat);
    expect(mat.elements.every((n) => Number.isFinite(n))).toBe(true);
  });

  it('computes lateral knockback impulses cleanly so vehicle impacts deflect zombies without zero/NaN vectors', async () => {
    const { computeVehicleKnockbackImpulse } = await import('../../../src/engine/world/trafficPhysicsHelpers');
    const scene = new THREE.Scene();
    const world = new CANNON.World();
    const emptyGltf = { scene: new THREE.Group(), animations: [] } as unknown as GLTF;
    const car = spawnSculptedDrivingVehicle(9, 'suv', emptyGltf, 0, 0, 'z', 0, -3.4, 0, 1, scene, world, true);
    car.body.velocity.set(0, 0, 22);

    const imp = computeVehicleKnockbackImpulse(car, 0.4, 1.2);
    expect(Math.hypot(imp.x, imp.z)).toBeGreaterThan(20);
    expect(imp.y).toBeGreaterThan(7);
    expect(Number.isFinite(imp.x) && Number.isFinite(imp.y) && Number.isFinite(imp.z)).toBe(true);
  });

  it('wires continuous shader clock and storm wind strength cleanly', () => {
    const loader = new THREE.TextureLoader();
    const mat = createWorldSpaceRoadMaterial(loader);
    const hwyMat = createHighwayDeckMaterial(loader);
    setWorldShaderTime(42.5);
    setWorldWindStrength(1.9);
    expect(mat.roughness).toBeGreaterThan(0.5);
    expect(hwyMat.roughness).toBeGreaterThan(0.5);
  });

  it('compiles upgraded glass-tower & 3D brick-masonry shaders and builds enlarged skyscrapers, parked vehicles, Ferrari, and SWAT BearCat', () => {
    const loader = new THREE.TextureLoader();
    const glassMat = createUltraHDGlassTowerMaterial(loader);
    const brickMat = createRedBrickMasonryMaterial(loader);

    for (const mat of [glassMat, brickMat]) {
      const shaderObj = {
        uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
        vertexShader: THREE.ShaderLib.physical.vertexShader,
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
      };
      mat.onBeforeCompile(shaderObj as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      const countChar = (s: string, ch: string) => s.split(ch).length - 1;
      expect(countChar(shaderObj.vertexShader, '{')).toBe(countChar(shaderObj.vertexShader, '}'));
      expect(countChar(shaderObj.fragmentShader, '{')).toBe(countChar(shaderObj.fragmentShader, '}'));
      expect(countChar(shaderObj.fragmentShader, '(')).toBe(countChar(shaderObj.fragmentShader, ')'));
    }

    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();
    const colliders: BuildingCollider[] = [];
    const destructibles: DestructibleProp[] = [];
    const liftables: LiftableWorldAsset[] = [];
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const districtOut = buildLandmarksAndDistricts(
      scene,
      physicsWorld,
      loader,
      (c) => colliders.push(c),
      destructibles,
      liftables,
      rand,
    );
    buildDiverseBuildingsAndNeighborhoods(
      scene,
      physicsWorld,
      loader,
      (c) => colliders.push(c),
      destructibles,
      rand,
    );
    buildStreetPropsAndAtmosphere(scene, loader, districtOut, (c) => colliders.push(c), liftables, rand);

    // Downtown supertalls exceed 420m height (~225x a 1.88m person!) while podiums stay <= 42.6m for 360-deg walkable sidewalks
    const maxRoofY = colliders.reduce((acc, c) => Math.max(acc, c.roofY), 0);
    expect(maxRoofY).toBeGreaterThan(420);
    expect(
      districtOut.storefrontAnchorBlocks.some((b) => b.halfW * 2 >= 40.5 && b.halfW * 2 <= 42.6),
    ).toBe(true);

    // Spawn-adjacent Federal Reserve Bank Supertall at (40, 40) towers > 220m into the sky
    const bankSupertall = colliders.find(
      (c) => c.minX <= 40 && c.maxX >= 40 && c.minZ <= 40 && c.maxZ >= 40 && c.roofY > 220,
    );
    expect(bankSupertall).toBeDefined();

    // Verify unobstructed 360-degree walkable perimeter sidewalks (`bx/bz ± 23.2m`, 0.45m human radius, 0..1.88m human height) around major blocks!
    const humanRadius = 0.45;
    const humanHeight = 1.88;
    for (const [bx, bz] of [
      [40, 40],
      [40, -40],
      [-40, 40],
      [-40, -40],
      [40, -120],
      [-120, 40],
      [120, 40],
      [-120, -40],
      [280, 40],
    ] as const) {
      const ring = 23.2;
      const samples: Array<[number, number]> = [];
      for (let t = -ring; t <= ring; t += 2.32) {
        samples.push([bx + t, bz - ring], [bx + ring, bz + t], [bx - t, bz + ring], [bx - ring, bz - t]);
      }
      for (const [px, pz] of samples) {
        const blocking = colliders.find(
          (c) =>
            (c.minY ?? 0) < humanHeight &&
            c.roofY > 0.32 &&
            px + humanRadius > c.minX &&
            px - humanRadius < c.maxX &&
            pz + humanRadius > c.minZ &&
            pz - humanRadius < c.maxZ,
        );
        expect(blocking, `Sidewalk blocked at (${px.toFixed(1)}, ${pz.toFixed(1)}) around block (${bx}, ${bz})`).toBeUndefined();
      }
    }

    // Balcony rails remain translucent without triggering a second opaque city pass.
    const hasTranslucentBalconyGlass = scene.children.some(
      (obj) =>
        obj instanceof THREE.InstancedMesh &&
        obj.material instanceof THREE.MeshPhysicalMaterial &&
        obj.material.transparent &&
        obj.geometry instanceof THREE.CylinderGeometry &&
        obj.material.opacity > 0 && obj.material.opacity < 1 &&
        !obj.material.depthWrite && obj.material.transmission === 0,
    );
    expect(hasTranslucentBalconyGlass).toBe(true);

    // Parked street vehicles include the merged 3D detail mesh (hood domes, grille slats, diffusers, B-pillars, interior dashboards) when lifted
    const firstParkedCar = liftables.find((a) => a.category === 'car');
    expect(firstParkedCar).toBeDefined();
    const liftedCar = firstParkedCar!.materializeMesh();
    expect(liftedCar.group.children.length).toBeGreaterThanOrEqual(10);
    const ferrariMock = {
      scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 4.4))),
    } as unknown as GLTF;
    const swatMock = {
      scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.459, 0.492))),
    } as unknown as GLTF;
    const rpmMock = { scene: new THREE.Group() } as unknown as GLTF;

    const ferrari = spawnFerrariVehicle(1, ferrariMock, rpmMock, 0, 0, 'z', 3.4, 1, scene, physicsWorld, true);
    ferrari.mesh.updateMatrixWorld(true);
    const fBox = new THREE.Box3().setFromObject(ferrari.mesh);
    expect(fBox.max.z - fBox.min.z).toBeGreaterThan(5.15);
    expect(ferrari.mesh.children.length).toBeGreaterThanOrEqual(6);

    const bearcat = spawnSwatBearcatVehicle(2, swatMock, rpmMock, 10, 0, 'z', 3.4, 1, scene, physicsWorld, true);
    bearcat.mesh.updateMatrixWorld(true);
    const sBox = new THREE.Box3().setFromObject(bearcat.mesh);
    expect(sBox.max.z - sBox.min.z).toBeGreaterThan(6.4);
    expect(sBox.max.y - sBox.min.y).toBeGreaterThan(2.75);
  });

  it('silences continuous background ambient noise beds during clear weather so no static over-sound hum plays', async () => {
    let loopingSourcesStarted = 0;
    const param = (val = 0) => ({
      value: val,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    });
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });

    class QuietCheckCtx {
      sampleRate = 44100;
      state = 'running';
      currentTime = 1.0;
      destination = node();
      resume = vi.fn(async () => {});
      createDynamicsCompressor = vi.fn(() => ({
        ...node(),
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      }));
      createConvolver = vi.fn(() => ({ ...node(), buffer: null }));
      createBiquadFilter = vi.fn(() => ({
        ...node(),
        type: 'lowpass',
        frequency: param(18000),
        Q: param(1),
      }));
      createBuffer = vi.fn((ch: number, len: number, rate: number) => {
        const arr = Array.from({ length: ch }, () => new Float32Array(len));
        return { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: (i: number) => arr[i] };
      });
      createBufferSource = vi.fn(() => {
        const src = {
          ...node(),
          buffer: null as unknown,
          loop: false,
          start: vi.fn(() => {
            if (src.loop) loopingSourcesStarted++;
          }),
          stop: vi.fn(),
        };
        return src;
      });
      createWaveShaper = vi.fn(() => ({ ...node(), curve: null, oversample: 'none' }));
      createGain = vi.fn(() => ({ ...node(), gain: param(1) }));
      createOscillator = vi.fn(() => ({ ...node(), type: 'triangle', frequency: param(100), start: vi.fn(), stop: vi.fn() }));
      createStereoPanner = vi.fn(() => ({ ...node(), pan: param(0) }));
    }

    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: QuietCheckCtx,
    });

    const { soundFX } = await import('../../../src/engine/audioSynth');
    // Unlock the AudioContext with a one-shot footstep first, then verify clear weather starts 0 continuous looping beds
    soundFX.playFootstep('asphalt', false, false);
    expect(loopingSourcesStarted).toBe(0);

    soundFX.updateAmbientEnvironment({
      isIndoors: false,
      interiorTheme: null,
      isRaining: false,
      isFlying: true,
      altitude: 65,
      oceanProximity: 1.0,
      speed: 38,
    });
    expect(loopingSourcesStarted).toBe(0);

    soundFX.updateAmbientEnvironment({
      isIndoors: false,
      interiorTheme: null,
      isRaining: true,
      isFlying: false,
      altitude: 0,
      oceanProximity: 0.5,
      speed: 0,
    });
    expect(loopingSourcesStarted).toBe(1);
  });

  it('registers rooftop colliders flush with parapet crowns so landing on buildings never sinks APEX to his knees', () => {
    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();
    const env = buildViceCityWorld(scene, physicsWorld, 'phone');

    // Art-Deco Ocean Drive hotel at (280, -280) includes its +0.51m crown cap, and Atlantis Sky-Court at (120, -40) sits flush at 236.98m
    const decoDeckY = env.querySupportFloorAt(288, -280, 0.42, 60.0);
    expect(decoDeckY).not.toBeNull();
    expect(decoDeckY!).toBeGreaterThan(38.5);
    const atlantisRoofY = env.querySupportFloorAt(120, -40, 0.42, 238.0);
    expect(atlantisRoofY).toBeCloseTo(236.98, 2);

    // Every multi-story elevator landing deck matches a flush support collider (zero knee-deep gap)
    for (const iz of env.interiorZones.filter((z) => z.roofY > 10.5)) {
      const rx = iz.roofX ?? iz.cx;
      const rz = iz.roofZ ?? iz.cz;
      const supportY = env.querySupportFloorAt(rx, rz, 0.42, iz.roofY + 0.6);
      expect(supportY, `Missing rooftop support collider at (${rx}, ${rz}) for ${iz.theme}`).not.toBeNull();
      expect(Math.abs(supportY! - iz.roofY)).toBeLessThan(0.25);
    }
  });

  it('equips Ferrari, SWAT BearCat, Tripo vehicles, and civilians with lifelike suspension, wheel spin signs, material shaders, eye specular, and wrist articulation', async () => {
    const { spawnTripoWorldVehicle } = await import('../../../src/engine/world/tripoVehicles');
    const { animateHumanLocomotion, buildRealisticCivilian } = await import(
      '../../../src/engine/imageCharacterForge'
    );

    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();

    // Build mock Ferrari with named wheels to verify steering pivots and forward spinSign (-1)
    const ferrariScene = new THREE.Group();
    ferrariScene.add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 4.4)));
    for (const [wName, wx, wz] of [
      ['wheel_fl', 0.85, -1.35],
      ['wheel_fr', -0.85, -1.35],
      ['wheel_rl', 0.85, 1.35],
      ['wheel_rr', -0.85, 1.35],
    ] as const) {
      const wm = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12));
      wm.name = wName;
      wm.position.set(wx, 0.34, wz);
      ferrariScene.add(wm);
    }
    const ferrariMock = { scene: ferrariScene } as unknown as GLTF;
    const swatMock = {
      scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.459, 0.492))),
    } as unknown as GLTF;

    // Build ReadyPlayerMe skeleton with hair, footwear, and eyes
    const rpmRoot = new THREE.Group();
    const bones: THREE.Bone[] = [];
    const mkBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number, rz = 0) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      b.rotation.z = rz;
      parent.add(b);
      bones.push(b);
      return b;
    };
    const hips = mkBone('Hips', rpmRoot, 0, 1.02, 0);
    const sp = mkBone('Spine', hips, 0, 0.1, 0);
    const sp1 = mkBone('Spine1', sp, 0, 0.13, 0);
    const sp2 = mkBone('Spine2', sp1, 0, 0.12, 0);
    const neck = mkBone('Neck', sp2, 0, 0.15, 0);
    mkBone('Head', neck, 0, 0.11, 0);
    const lSh = mkBone('LeftShoulder', sp2, 0.05, 0.14, 0, -1.42);
    const lArm = mkBone('LeftArm', lSh, 0, 0.12, 0, -0.58);
    const lFore = mkBone('LeftForeArm', lArm, 0, 0.28, 0, -0.06);
    mkBone('LeftHand', lFore, 0, 0.25, 0);
    const rSh = mkBone('RightShoulder', sp2, -0.05, 0.14, 0, 1.42);
    const rArm = mkBone('RightArm', rSh, 0, 0.12, 0, 0.58);
    const rFore = mkBone('RightForeArm', rArm, 0, 0.28, 0, 0.06);
    mkBone('RightHand', rFore, 0, 0.25, 0);
    const lUp = mkBone('LeftUpLeg', hips, 0.09, 0, 0, Math.PI + 0.06);
    const lLeg = mkBone('LeftLeg', lUp, 0, 0.45, 0);
    mkBone('LeftFoot', lLeg, 0, 0.44, 0);
    const rUp = mkBone('RightUpLeg', hips, -0.09, 0, 0, Math.PI - 0.06);
    const rLeg = mkBone('RightLeg', rUp, 0, 0.45, 0);
    mkBone('RightFoot', rLeg, 0, 0.44, 0);
    const sGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const sIdx = new Uint16Array(sGeo.attributes.position.count * 4);
    const sWt = new Float32Array(sGeo.attributes.position.count * 4);
    for (let i = 0; i < sGeo.attributes.position.count; i++) sWt[i * 4] = 1;
    sGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
    sGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWt, 4));
    rpmRoot.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(bones);
    skel.calculateInverses();
    for (const part of [
      'Wolf3D_Head',
      'Wolf3D_Body',
      'Wolf3D_Outfit_Top',
      'Wolf3D_Outfit_Bottom',
      'Wolf3D_Outfit_Footwear',
      'Wolf3D_Hair',
      'EyeLeft',
      'EyeRight',
    ]) {
      const sm = new THREE.SkinnedMesh(sGeo.clone(), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      sm.name = part;
      sm.bind(skel, rpmRoot.matrixWorld);
      rpmRoot.add(sm);
    }
    const rpmGltf = { scene: rpmRoot } as unknown as GLTF;

    const ferrari = spawnFerrariVehicle(11, ferrariMock, rpmGltf, 0, 0, 'z', 3.4, 1, scene, physicsWorld, true);
    expect(ferrari.chassisGroup).toBeDefined();
    expect(ferrari.frontWheelPivots?.length).toBe(2);
    expect(ferrari.wheels.length).toBe(4);
    expect(ferrari.wheels.every((w) => w.userData.spinSign === -1)).toBe(true);
    expect(ferrari.headlightBeam).toBeDefined();
    expect(ferrari.leftSignalMesh).toBeDefined();
    expect(ferrari.rightSignalMesh).toBeDefined();
    expect(ferrari.driverMesh!.position.y).toBeGreaterThanOrEqual(0.22);

    const bearcat = spawnSwatBearcatVehicle(12, swatMock, rpmGltf, 12, 0, 'z', 3.4, 1, scene, physicsWorld, true);
    expect(bearcat.chassisGroup).toBeDefined();
    expect(bearcat.taillightMat).toBeDefined();
    expect(bearcat.headlightBeam).toBeDefined();
    expect(bearcat.leftSignalMesh).toBeDefined();
    expect(bearcat.rightSignalMesh).toBeDefined();

    // Verify Tripo baked vehicle tire/glass/clearcoat shader compiles with balanced GLSL braces
    const tripoMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.4, 4.6),
      new THREE.MeshStandardMaterial({ color: 0xdbeafe }),
    );
    const tripoCarGltf = { scene: new THREE.Group().add(tripoMesh) } as unknown as GLTF;
    const tripoVeh = spawnTripoWorldVehicle(
      13,
      'mercedes_suv',
      tripoCarGltf,
      rpmGltf,
      24,
      0,
      'z',
      3.4,
      1,
      scene,
      physicsWorld,
      true,
    );
    let compiledTripoShader = false;
    tripoVeh.mesh.traverse((o) => {
      if (
        o instanceof THREE.Mesh &&
        o.material instanceof THREE.MeshPhysicalMaterial &&
        o.material.customProgramCacheKey().includes('apex-tripo-vehicle-pbr')
      ) {
        const shaderObj = {
          uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
          vertexShader: THREE.ShaderLib.physical.vertexShader,
          fragmentShader: THREE.ShaderLib.physical.fragmentShader,
        };
        o.material.onBeforeCompile(
          shaderObj as unknown as THREE.WebGLProgramParametersWithUniforms,
          {} as THREE.WebGLRenderer,
        );
        const countChar = (s: string, ch: string) => s.split(ch).length - 1;
        expect(countChar(shaderObj.vertexShader, '{')).toBe(countChar(shaderObj.vertexShader, '}'));
        expect(countChar(shaderObj.fragmentShader, '{')).toBe(countChar(shaderObj.fragmentShader, '}'));
        expect(countChar(shaderObj.fragmentShader, '(')).toBe(countChar(shaderObj.fragmentShader, ')'));
        expect(shaderObj.fragmentShader).toContain('gTvRubber');
        expect(shaderObj.fragmentShader).toContain('gTvGlass');
        compiledTripoShader = true;
      }
    });
    expect(compiledTripoShader).toBe(true);

    // Verify civilian diversity (hair & shoe tints + wet cornea MeshPhysicalMaterial eyes) and wrist tendon articulation
    const civA = buildRealisticCivilian(rpmGltf, 1);
    const civB = buildRealisticCivilian(rpmGltf, 2);
    let hairColorA = 0;
    let hairColorB = 0;
    let shoeColorA = 0;
    let shoeColorB = 0;
    let wetEyeCount = 0;
    civA.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && o.material instanceof THREE.MeshStandardMaterial) {
        if (o.name === 'Wolf3D_Hair') hairColorA = o.material.color.getHex();
        if (o.name === 'Wolf3D_Outfit_Footwear') shoeColorA = o.material.color.getHex();
        if ((o.name === 'EyeLeft' || o.name === 'EyeRight') && o.material instanceof THREE.MeshPhysicalMaterial) {
          expect(o.material.clearcoat).toBeGreaterThanOrEqual(0.9);
          expect(o.material.roughness).toBeLessThanOrEqual(0.06);
          wetEyeCount++;
        }
      }
    });
    civB.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && o.material instanceof THREE.MeshStandardMaterial) {
        if (o.name === 'Wolf3D_Hair') hairColorB = o.material.color.getHex();
        if (o.name === 'Wolf3D_Outfit_Footwear') shoeColorB = o.material.color.getHex();
      }
    });
    expect(wetEyeCount).toBe(2);
    expect(hairColorA).not.toBe(hairColorB);
    expect(shoeColorA).not.toBe(shoeColorB);

    animateHumanLocomotion(civA.bones, Math.PI * 0.4, 0.75, false, 1.2);
    expect(civA.bones.leftHand!.bone.quaternion.angleTo(civA.bones.leftHand!.restQuat)).toBeGreaterThan(0.01);
    expect(civA.bones.rightHand!.bone.quaternion.angleTo(civA.bones.rightHand!.restQuat)).toBeGreaterThan(0.01);
  });
});
