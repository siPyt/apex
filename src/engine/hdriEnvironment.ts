import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { setWorldRoadWetness } from './world/worldMaterials';

export const LEONIDA_SUN_ELEVATION_DEG = 21.0;
export const LEONIDA_SUN_AZIMUTH_DEG = 136;

export type LeonidaAtmosphereMode = 'sunset' | 'night' | 'noon';

export interface LeonidaAtmosphereController {
  mode: LeonidaAtmosphereMode;
  raining: boolean;
  sunDirection: THREE.Vector3;
  apply: (
    mode: LeonidaAtmosphereMode,
    raining: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
  ) => THREE.Vector3;
  stepAdaptation?: (
    dt: number,
    isIndoors: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
  ) => void;
  dispose?: () => void;
}

/**
 * Computes normalized sun direction vector for a given elevation/azimuth in degrees.
 */
export function getLeonidaSunDirection(
  target = new THREE.Vector3(),
  elevationDeg = LEONIDA_SUN_ELEVATION_DEG,
  azimuthDeg = LEONIDA_SUN_AZIMUTH_DEG,
): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
  const theta = THREE.MathUtils.degToRad(azimuthDeg);
  return target.setFromSphericalCoords(1, phi, theta);
}

function buildSkyProbeTexture(
  renderer: THREE.WebGLRenderer,
  zenithHex: number,
  horizonHex: number,
  groundHex: number,
  sunDirection: THREE.Vector3,
  sunScale: number,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envProbeScene = new THREE.Scene();
  const skyDomeGeo = new THREE.SphereGeometry(480, 24, 16);
  const pos = skyDomeGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const zenithCol = new THREE.Color(zenithHex);
  const horizonCol = new THREE.Color(horizonHex);
  const groundCol = new THREE.Color(groundHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 480;
    if (ny >= 0) {
      tmp.copy(horizonCol).lerp(zenithCol, Math.pow(ny, 0.62));
    } else {
      tmp.copy(horizonCol).lerp(groundCol, Math.min(1, -ny * 3.0));
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  skyDomeGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  envProbeScene.add(
    new THREE.Mesh(
      skyDomeGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
    ),
  );

  if (sunScale > 0.05) {
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(28, 12, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6 * sunScale, 2.35 * sunScale, 2.0 * sunScale) }),
    );
    sunDisc.position.copy(sunDirection).multiplyScalar(440);
    envProbeScene.add(sunDisc);
  }

  const tex = pmrem.fromScene(envProbeScene, 0.02).texture;
  envProbeScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.dispose();
    }
  });
  pmrem.dispose();
  return tex;
}

/**
 * Sets up Preetham atmospheric Sky, dynamic PMREM reflections, and switchable GTA 6
 * time-of-day + tropical rain lighting presets (`sunset` default, `night`, `noon`).
 */
export function createLeonidaAtmosphereController(
  _renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): LeonidaAtmosphereController {
  const sky = new Sky();
  sky.scale.setScalar(52000);
  sky.frustumCulled = false;
  scene.add(sky);

  const sunDirection = getLeonidaSunDirection();
  let envTexCache: THREE.Texture | null = null;
  let lastEnvKey = '';
  let baseExposure = 1.04;
  let curExposure = 1.04;
  let targetWetness = 0.28;
  let curWetness = 0.28;
  let targetSunIntensity = 2.02;
  let targetHemiIntensity = 0.82;
  let targetFogDensity = 0.00054;
  const targetSunColor = new THREE.Color(0xffcfa0);
  const targetHemiColor = new THREE.Color(0x86aad8);
  const targetFogColor = new THREE.Color(0x8d7b7e);

  const apply = (
    mode: LeonidaAtmosphereMode,
    raining: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    targetScene: THREE.Scene,
    targetRenderer: THREE.WebGLRenderer,
  ): THREE.Vector3 => {
    const elev = mode === 'noon' ? 36.0 : mode === 'night' ? 9.0 : 21.0;
    const azim = mode === 'night' ? 155 : LEONIDA_SUN_AZIMUTH_DEG;
    getLeonidaSunDirection(sunDirection, elev, azim);

    const skyUniforms = sky.material.uniforms;
    skyUniforms['turbidity'].value = raining ? 9.5 : mode === 'sunset' ? 4.8 : mode === 'night' ? 2.2 : 3.2;
    skyUniforms['rayleigh'].value = mode === 'night' ? 0.35 : mode === 'sunset' ? 2.15 : 1.65;
    skyUniforms['mieCoefficient'].value = raining ? 0.012 : mode === 'sunset' ? 0.0046 : 0.0028;
    skyUniforms['mieDirectionalG'].value = mode === 'sunset' ? 0.84 : 0.78;
    skyUniforms['sunPosition'].value.copy(
      mode === 'night'
        ? getLeonidaSunDirection(new THREE.Vector3(), -2.5, azim)
        : sunDirection,
    );

    const firstApply = lastEnvKey === '';
    if (mode === 'night') {
      targetSunColor.setHex(raining ? 0x6b87b8 : 0x94bfff);
      targetSunIntensity = raining ? 0.52 : 0.78;
      targetHemiColor.setHex(0x3a5482);
      hemiLight.groundColor.setHex(0x161a24);
      targetHemiIntensity = raining ? 0.58 : 0.64;
      targetScene.environmentIntensity = raining ? 0.45 : 0.58;
      baseExposure = 1.14;
      targetFogColor.setHex(raining ? 0x0b1220 : 0x0f182a);
      targetFogDensity = raining ? 0.00115 : 0.00072;
    } else if (mode === 'noon') {
      targetSunColor.setHex(raining ? 0xd2dce8 : 0xfff5e6);
      targetSunIntensity = raining ? 1.25 : 2.12;
      targetHemiColor.setHex(raining ? 0x8ea4bd : 0xcbe2fa);
      hemiLight.groundColor.setHex(0x464e5a);
      targetHemiIntensity = raining ? 0.72 : 0.86;
      targetScene.environmentIntensity = raining ? 0.65 : 0.88;
      baseExposure = 1.02;
      targetFogColor.setHex(raining ? 0x6f7d8f : 0x9eb8cc);
      targetFogDensity = raining ? 0.00088 : 0.00042;
    } else {
      // Rich Vice City Golden Dusk / Sunset
      targetSunColor.setHex(raining ? 0xc2c8d8 : 0xffcfa0);
      targetSunIntensity = raining ? 1.18 : 2.02;
      targetHemiColor.setHex(raining ? 0x6f86a8 : 0x86aad8);
      hemiLight.groundColor.setHex(0x303848);
      targetHemiIntensity = raining ? 0.72 : 0.82;
      targetScene.environmentIntensity = raining ? 0.62 : 0.82;
      baseExposure = raining ? 1.06 : 1.04;
      targetFogColor.setHex(raining ? 0x5c6678 : 0x8d7b7e);
      targetFogDensity = raining ? 0.00095 : 0.00054;
    }

    targetWetness = raining ? 0.96 : mode === 'night' ? 0.42 : mode === 'sunset' ? 0.28 : 0.14;

    if (firstApply) {
      sunLight.color.copy(targetSunColor);
      sunLight.intensity = targetSunIntensity;
      hemiLight.color.copy(targetHemiColor);
      hemiLight.intensity = targetHemiIntensity;
      curExposure = baseExposure;
      targetRenderer.toneMappingExposure = baseExposure;
      curWetness = targetWetness;
      setWorldRoadWetness(curWetness);
      if (targetScene.fog instanceof THREE.FogExp2) {
        targetScene.fog.color.copy(targetFogColor);
        targetScene.fog.density = targetFogDensity;
      }
    }

    const envKey = `${mode}:${raining ? 1 : 0}`;
    if (envKey !== lastEnvKey) {
      lastEnvKey = envKey;
      const old = envTexCache;
      const zenith = mode === 'night' ? 0x0b1630 : raining ? 0x455870 : mode === 'sunset' ? 0x3b6399 : 0x4a74a8;
      const horizon = mode === 'night' ? 0x1d2e4c : raining ? 0x6c7c8e : mode === 'sunset' ? 0xc79276 : 0x9bb0c4;
      const ground = mode === 'night' ? 0x141820 : 0x2f343e;
      envTexCache = buildSkyProbeTexture(
        targetRenderer,
        zenith,
        horizon,
        ground,
        sunDirection,
        mode === 'night' || raining ? 0.18 : 1.0,
      );
      targetScene.environment = envTexCache;
      old?.dispose();
    }

    controller.mode = mode;
    controller.raining = raining;
    return sunDirection;
  };

  const stepAdaptation = (
    dt: number,
    isIndoors: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    targetScene: THREE.Scene,
    targetRenderer: THREE.WebGLRenderer,
  ): void => {
    const k = Math.min(1, dt * 2.2);
    sunLight.color.lerp(targetSunColor, k);
    sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetSunIntensity, k);
    hemiLight.color.lerp(targetHemiColor, k);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, targetHemiIntensity, k);
    if (targetScene.fog instanceof THREE.FogExp2) {
      targetScene.fog.color.lerp(targetFogColor, k);
      targetScene.fog.density = THREE.MathUtils.lerp(targetScene.fog.density, targetFogDensity, k);
    }
    curWetness = THREE.MathUtils.lerp(curWetness, targetWetness, Math.min(1, dt * 0.85));
    setWorldRoadWetness(curWetness);

    // Smooth camera eye adaptation when stepping from bright daylight into a dimmer lobby/club
    const goalExp = isIndoors ? Math.min(1.24, baseExposure + 0.14) : baseExposure;
    curExposure = THREE.MathUtils.lerp(curExposure, goalExp, Math.min(1, dt * 1.8));
    targetRenderer.toneMappingExposure = curExposure;
  };

  const dispose = (): void => {
    if (scene.environment === envTexCache) {
      scene.environment = null;
    }
    envTexCache?.dispose();
    envTexCache = null;
    scene.remove(sky);
    sky.geometry.dispose();
    sky.material.dispose();
  };

  const controller: LeonidaAtmosphereController = {
    mode: 'sunset',
    raining: false,
    sunDirection,
    apply,
    stepAdaptation,
    dispose,
  };

  return controller;
}

/**
 * Legacy helper preserving existing calls while initializing the default golden-hour PBR environment.
 */
export function applyPhotorealisticHDRI(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): THREE.Vector3 {
  const ctrl = createLeonidaAtmosphereController(renderer, scene);
  const dummySun = new THREE.DirectionalLight();
  const dummyHemi = new THREE.HemisphereLight();
  return ctrl.apply('sunset', false, dummySun, dummyHemi, scene, renderer);
}

/**
 * FidelityFX-inspired Contrast-Adaptive Sharpening (CAS) + subtle warm golden-hour micro-contrast pass.
 */
export function createUltraHDSharpenPass(
  width: number,
  height: number,
  dpr: number,
): ShaderPass {
  const shader = {
    uniforms: {
      tDiffuse: { value: null },
      uTexel: {
        value: new THREE.Vector2(
          1 / Math.max(1, width * dpr),
          1 / Math.max(1, height * dpr),
        ),
      },
      uSharpness: { value: 0.36 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 uTexel;
      uniform float uSharpness;
      varying vec2 vUv;

      // Final 8-bit output: +-1 LSB triangular dither so sky and fog gradients don't band.
      vec3 ditherNoise(vec2 p) {
        float a = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        float b = fract(sin(dot(p + 0.37, vec2(39.3468, 11.135))) * 24634.6345);
        return vec3((a + b - 1.0) / 255.0);
      }

      void main() {
        vec4 center = texture2D(tDiffuse, vUv);
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;

        vec3 avg = (n + s + e + w) * 0.25;
        vec3 diff = center.rgb - avg;
        vec3 sharpened = clamp(center.rgb + diff * uSharpness + ditherNoise(gl_FragCoord.xy), 0.0, 1.0);

        gl_FragColor = vec4(sharpened, center.a);
      }
    `,
  };

  return new ShaderPass(shader);
}
