import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createLeonidaAtmosphereController,
  createUltraHDSharpenPass,
  getLeonidaSunDirection,
} from '../../../src/engine/hdriEnvironment';
import { createLeonidaColorGradePass } from '../../../src/engine/leonidaColorGradePass';
import {
  createVolumetricLampConeMaterial,
  setWorldCityNightGlow,
  setWorldRoadWetness,
  setWorldSunDirection,
  sharedCityNightGlowUniform,
  sharedSunDirectionUniform,
} from '../../../src/engine/world/worldMaterials';
import { buildDiverseBuildingsAndNeighborhoods } from '../../../src/engine/world/neighborhoodsAndGates';
import { buildParksHillsAndMountains } from '../../../src/engine/world/parksHillsAndMountains';
import { buildHillsideSuburbs, LEONIDA_SIGN } from '../../../src/engine/world/hillsideSuburbs';
import type { BuildingCollider, DestructibleProp, InteriorZone } from '../../../src/engine/viceCityWorld';

function createMock2dContext(): CanvasRenderingContext2D {
  const noop = () => {};
  const gradientStub = { addColorStop: noop };
  const base: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '16px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    createLinearGradient: () => gradientStub,
    createRadialGradient: () => gradientStub,
    createPattern: () => null,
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
    measureText: (text: string) => ({ width: text.length * 8 }),
  };

  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      return noop;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('GTA 6 walk-in interiors, doors, and Leonida atmosphere', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((contextId: string) => {
      if (contextId === '2d') return createMock2dContext();
      return null;
    }) as typeof HTMLCanvasElement.prototype.getContext);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('registers walk-in landmark & core downtown interiors with unobstructed ground doorways and raised upper physics boxes', () => {
    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();
    const texLoader = new THREE.TextureLoader();
    const colliders: BuildingCollider[] = [];
    const destructibles: DestructibleProp[] = [];
    const interiors: InteriorZone[] = [];
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    buildDiverseBuildingsAndNeighborhoods(
      scene,
      physicsWorld,
      texLoader,
      (b) => colliders.push(b),
      destructibles,
      rand,
      [
        {
          x: 40,
          z: -120,
          w: 38,
          d: 38,
          totalH: 4.6,
          facing: '-x',
          doorW: 3.8,
          doorH: 3.4,
          doorKind: 'glass_door',
          wallColor: new THREE.Color(0xdad5ca),
          theme: 'lobby',
          skipOuterRoofVisual: true,
        },
      ],
      (iz) => interiors.push(iz),
    );

    const openableDoors = destructibles.filter(
      (d) => d.kind === 'glass_door' || d.kind === 'door',
    );
    expect(openableDoors.length).toBeGreaterThan(10);

    // Bank (40, 40) front door at ~x = 26, z = 40: walking at foot level y = 0 hits zero non-door blocking colliders once door opens.
    const bankUpper = colliders.find(
      (c) =>
        c.minX <= 40 &&
        c.maxX >= 40 &&
        c.minZ <= 40 &&
        c.maxZ >= 40 &&
        (c.minY ?? 0) >= 4.4,
    );
    expect(bankUpper).toBeDefined();

    // Custom core lobby at (40, -120) must have an automatic glass entrance door facing x = 21.
    const coreLobbyDoor = destructibles.find(
      (d) => d.kind === 'glass_door' && Math.abs(d.z - -120) < 1.5 && d.x > 18 && d.x < 25,
    );
    expect(coreLobbyDoor).toBeDefined();

    // Bank Cannon physics tower clearance stays above walk-in doorway height (minY >= 4.65m).
    const lowBankPhysicsBlock = physicsWorld.bodies.find((b) => {
      const shape = b.shapes[0];
      if (!(shape instanceof CANNON.Box)) return false;
      const inBankFootprint = Math.abs(b.position.x - 42) < 2 && Math.abs(b.position.z - 40) < 2;
      const bottomY = b.position.y - shape.halfExtents.y;
      return inBankFootprint && bottomY < 4.0;
    });
    expect(lowBankPhysicsBlock).toBeUndefined();

    // City Hall (120, 40) 2-story interior: walkable staircase steps up to 4.5m, 2nd-floor mezzanine at ~4.59m, and raised roof >= 11.4m.
    const cityHallStairSteps = colliders.filter(
      (c) =>
        Math.abs((c.minX + c.maxX) * 0.5 - 120) < 35 &&
        Math.abs((c.minZ + c.maxZ) * 0.5 - 40) < 35 &&
        (c.minY ?? 0) < 0.1 &&
        c.roofY > 0.25 &&
        c.roofY < 4.55,
    );
    expect(cityHallStairSteps.length).toBeGreaterThanOrEqual(8);

    const cityHallMezzanine = colliders.find(
      (c) =>
        Math.abs((c.minX + c.maxX) * 0.5 - 120) < 25 &&
        Math.abs((c.minZ + c.maxZ) * 0.5 - 40) < 28 &&
        c.roofY > 4.5 &&
        c.roofY < 4.8,
    );
    expect(cityHallMezzanine).toBeDefined();

    // 360-degree 2nd-floor Mezzanine loop includes North Overlook Gallery (z = 25) and unobstructed South Council corner walkways (z = 51..56, x = 109.8)
    const northOverlookMezzanine = colliders.find(
      (c) =>
        c.minX <= 120 &&
        c.maxX >= 120 &&
        c.minZ <= 25 &&
        c.maxZ >= 25 &&
        c.roofY > 4.5 &&
        c.roofY < 4.8,
    );
    expect(northOverlookMezzanine).toBeDefined();

    const blockingSouthCornerRail = colliders.find(
      (c) =>
        c.minX <= 109.8 &&
        c.maxX >= 109.8 &&
        c.minZ <= 52.5 &&
        c.maxZ >= 52.5 &&
        c.roofY > 5.0 &&
        c.roofY < 6.0,
    );
    expect(blockingSouthCornerRail).toBeUndefined();

    const cityHallUpperRoof = colliders.find(
      (c) =>
        c.minX <= 120 &&
        c.maxX >= 120 &&
        c.minZ <= 40 &&
        c.maxZ >= 40 &&
        (c.minY ?? 0) >= 11.3,
    );
    expect(cityHallUpperRoof).toBeDefined();

    // City Hall has 3 walk-in/blastable glass entrances (North Portico + West Civic Plaza + East Garden)
    const cityHallDoors = destructibles.filter(
      (d) => d.kind === 'glass_door' && Math.abs(d.x - 120) < 24 && Math.abs(d.z - 40) < 20,
    );
    expect(cityHallDoors.length).toBe(3);

    // Every multi-story elevator interior (`roofY > 10.5`) must deliver APEX onto a clear rooftop above any solid tower collider
    const elevatorZones = interiors.filter((iz) => iz.roofY > 10.5);
    expect(elevatorZones.length).toBeGreaterThan(12);
    for (const iz of elevatorZones) {
      const rx = iz.roofX ?? iz.cx;
      const rz = iz.roofZ ?? iz.cz;
      const landY = iz.roofY + 0.15;
      const trappedInUpperTower = colliders.find(
        (c) =>
          !c.disabled &&
          rx > c.minX + 0.45 &&
          rx < c.maxX - 0.45 &&
          rz > c.minZ + 0.45 &&
          rz < c.maxZ - 0.45 &&
          landY >= (c.minY ?? 0) &&
          landY < c.roofY - 0.05,
      );
      expect(trappedInUpperTower).toBeUndefined();
    }
  });

  it('keeps sun direction vectors normalized across elevations and clamps road wetness cleanly', () => {
    for (const elev of [9, 21, 36]) {
      const v = getLeonidaSunDirection(new THREE.Vector3(), elev, 136);
      expect(v.length()).toBeCloseTo(1, 5);
      expect(v.y).toBeGreaterThan(0);
    }

    expect(() => {
      setWorldRoadWetness(-0.5);
      setWorldRoadWetness(0.28);
      setWorldRoadWetness(1.4);
    }).not.toThrow();
  });

  it('builds parks and boulder geometry without non-indexed warnings and disposes atmosphere sky cleanly', () => {
    const warnSpy = vi.spyOn(console, 'warn');
    const scene = new THREE.Scene();
    const texLoader = new THREE.TextureLoader();
    const colliders: BuildingCollider[] = [];
    buildParksHillsAndMountains(scene, texLoader, new THREE.Texture(), (b) => colliders.push(b));
    expect(colliders.length).toBeGreaterThan(0);
    expect(
      warnSpy.mock.calls.some((args) => String(args[0]).includes('already non-indexed')),
    ).toBe(false);

    const ctrl = createLeonidaAtmosphereController({} as THREE.WebGLRenderer, scene);
    const countWithSky = scene.children.length;
    ctrl.dispose?.();
    expect(scene.children.length).toBe(countWithSky - 1);

    // Hillside suburbs & 3D extruded LEONIDA monument sign build valid 3D meshes and letter colliders
    const hillColliders: BuildingCollider[] = [];
    const hillScene = new THREE.Scene();
    const hillOut = buildHillsideSuburbs(hillScene, texLoader, (b) => hillColliders.push(b));
    expect(hillOut.roadCount).toBeGreaterThan(10);
    expect(hillOut.houseCount).toBeGreaterThan(100);
    const signColliders = hillColliders.filter(
      (c) =>
        Math.abs((c.minZ + c.maxZ) * 0.5 - LEONIDA_SIGN.z) < 2.5 &&
        Math.abs((c.minX + c.maxX) * 0.5 - LEONIDA_SIGN.cx) < 60,
    );
    expect(signColliders.length).toBe(7);
    warnSpy.mockRestore();
  });

  it('fills building shadows with skylight hemisphere bounce, ambient GI, and anti-sun counter light', () => {
    const scene = new THREE.Scene();
    const ctrl = createLeonidaAtmosphereController({} as THREE.WebGLRenderer, scene);
    const sun = new THREE.DirectionalLight();
    const hemi = new THREE.HemisphereLight();
    const ambient = new THREE.AmbientLight();
    const bounce = new THREE.DirectionalLight();
    const mockRenderer = { toneMappingExposure: 1.0 } as unknown as THREE.WebGLRenderer;

    // Stub scene.environment probe generation without a live WebGL context by testing stepAdaptation
    // after apply sets target intensities, or pre-seeding apply safely:
    ctrl.stepAdaptation?.(10, false, sun, hemi, scene, mockRenderer, ambient, bounce);

    expect(hemi.intensity).toBeGreaterThan(1.5);
    expect(ambient.intensity).toBeGreaterThan(0.7);
    expect(bounce.intensity).toBeGreaterThan(0.6);
    // Warm concrete ground-bounce must never drop to near-black linear darkness
    expect(hemi.groundColor.r).toBeGreaterThan(0.18);

    // Stepping indoors lifts exposure and ambient shadow fill smoothly
    const outdoorExp = mockRenderer.toneMappingExposure;
    const outdoorAmb = ambient.intensity;
    ctrl.stepAdaptation?.(10, true, sun, hemi, scene, mockRenderer, ambient, bounce);
    expect(mockRenderer.toneMappingExposure).toBeGreaterThan(outdoorExp);
    expect(ambient.intensity).toBeGreaterThan(outdoorAmb);

    ctrl.dispose?.();
  });

  it('wires crepuscular sun-shaft uniforms, CAS sharpening, volumetric lamp cones, and time-of-day night glow cleanly', () => {
    const gradeHigh = createLeonidaColorGradePass(1920, 1080, 1.5, false);
    const gradePhone = createLeonidaColorGradePass(844, 390, 1.25, true);
    expect(gradeHigh.uniforms.uQualityLevel.value).toBe(2.0);
    expect(gradePhone.uniforms.uQualityLevel.value).toBe(1.0);
    expect(gradeHigh.uniforms.uSunScreen.value).toBeInstanceOf(THREE.Vector3);
    expect(gradeHigh.uniforms.uSunGlowColor.value).toBeInstanceOf(THREE.Color);

    const casPass = createUltraHDSharpenPass(1920, 1080, 1.5);
    expect(casPass.material.fragmentShader).toContain('casHeadroom');

    const coneMat = createVolumetricLampConeMaterial();
    expect(coneMat.blending).toBe(THREE.AdditiveBlending);
    expect(coneMat.depthWrite).toBe(false);

    setWorldCityNightGlow(1.4);
    expect(sharedCityNightGlowUniform.value).toBe(1);
    setWorldCityNightGlow(-0.2);
    expect(sharedCityNightGlowUniform.value).toBe(0);

    setWorldSunDirection(new THREE.Vector3(2, 3, -4));
    expect(sharedSunDirectionUniform.value.length()).toBeCloseTo(1, 5);

    const scene = new THREE.Scene();
    const ctrl = createLeonidaAtmosphereController({} as THREE.WebGLRenderer, scene);
    const sun = new THREE.DirectionalLight();
    const hemi = new THREE.HemisphereLight();
    const mockRenderer = { toneMappingExposure: 1.0 } as unknown as THREE.WebGLRenderer;

    ctrl.apply('noon', false, sun, hemi, scene, mockRenderer);
    ctrl.stepAdaptation?.(10, false, sun, hemi, scene, mockRenderer);
    expect(sharedCityNightGlowUniform.value).toBeLessThan(0.08);

    ctrl.apply('night', false, sun, hemi, scene, mockRenderer);
    ctrl.stepAdaptation?.(10, false, sun, hemi, scene, mockRenderer);
    expect(sharedCityNightGlowUniform.value).toBeGreaterThan(0.95);

    ctrl.dispose?.();
  });
});
