import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  setWorldCityNightGlow,
  setWorldRoadWetness,
  setWorldSunDirection,
} from './world/worldMaterials';

export const LEONIDA_SUN_ELEVATION_DEG = 29.0;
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
    ambientLight?: THREE.AmbientLight,
    bounceLight?: THREE.DirectionalLight,
  ) => THREE.Vector3;
  stepAdaptation?: (
    dt: number,
    isIndoors: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    ambientLight?: THREE.AmbientLight,
    bounceLight?: THREE.DirectionalLight,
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
  nightGlow: number,
): THREE.Texture | null {
  if (typeof renderer?.getContext !== 'function') {
    return null;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envProbeScene = new THREE.Scene();
  const skyDomeGeo = new THREE.SphereGeometry(480, 56, 28);
  const pos = skyDomeGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const zenithCol = new THREE.Color(zenithHex);
  const horizonCol = new THREE.Color(horizonHex);
  const groundCol = new THREE.Color(groundHex);
  const sunHaloCol = new THREE.Color(0xffe2ba).multiplyScalar(0.55 + 0.75 * sunScale);
  const cloudLitCol = new THREE.Color(0xfff1dc).lerp(horizonCol, 0.35);
  const tmp = new THREE.Color();
  const dir = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    dir.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const ny = dir.y;
    const sunDot = Math.max(0, dir.dot(sunDirection));
    if (ny >= 0) {
      tmp.copy(horizonCol).lerp(zenithCol, Math.pow(ny, 0.58));
      // Atmospheric Mie solar aureole + golden horizon scatter
      const mie = sunDot * sunDot * sunDot;
      const wideGlow = sunDot * sunDot * (1 - Math.min(1, ny * 1.35));
      const haloGain = (mie * 0.65 + wideGlow * 0.38) * sunScale;
      tmp.r += sunHaloCol.r * haloGain;
      tmp.g += sunHaloCol.g * haloGain;
      tmp.b += sunHaloCol.b * haloGain;
      // Soft backlit coastal cumulus cloud deck reflected in car hoods, glass & water
      const cloudWave =
        Math.sin(dir.x * 7.0 + dir.z * 5.0) * Math.cos(dir.z * 9.0 - dir.x * 4.0);
      const cloudBand =
        Math.max(0, cloudWave) *
        Math.exp(-Math.pow((ny - 0.19) / 0.11, 2)) *
        (0.32 + 0.48 * sunScale);
      tmp.lerp(cloudLitCol, Math.min(0.65, cloudBand));
    } else {
      tmp.copy(horizonCol).lerp(groundCol, Math.min(1, -ny * 2.6));
      // Sun-glint & dusk streetlight sheen across reflected roadplane
      const roadGlint = sunDot * sunDot * Math.exp(-Math.pow((ny + 0.12) / 0.16, 2));
      const glintGain = roadGlint * 0.26 * sunScale;
      tmp.r += sunHaloCol.r * glintGain;
      tmp.g += sunHaloCol.g * glintGain;
      tmp.b += sunHaloCol.b * glintGain;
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

  // 360° Architectural Vice City Skyline Ring + Lit Window Emissives so glass, chrome, clearcoat & puddles
  // reflect realistic tower silhouettes and warm/neon city lights at zero runtime frame cost!
  const towerCount = 20;
  const radius = 385;
  const towerSunCol = new THREE.Color(0xd8c6b8).lerp(horizonCol, 0.35);
  const towerShadeCol = new THREE.Color(0x2a364a).lerp(zenithCol, 0.25);
  const warmWinCol = new THREE.Color(1.45, 1.05, 0.62);
  const cyanWinCol = new THREE.Color(0.28, 1.18, 1.38);

  for (let t = 0; t < towerCount; t++) {
    const ang = (t / towerCount) * Math.PI * 2 + 0.19;
    const nx = Math.cos(ang);
    const nz = Math.sin(ang);
    const hFrac = 0.28 + ((t * 7 + 3) % 11) / 14;
    const towerH = 52 + hFrac * 155;
    const towerW = 36 + ((t * 5) % 4) * 14;
    const facingSun = Math.max(0, -(nx * sunDirection.x + nz * sunDirection.z));
    const bodyCol = new THREE.Color()
      .copy(towerShadeCol)
      .lerp(towerSunCol, facingSun * (0.25 + 0.75 * sunScale));

    const tMesh = new THREE.Mesh(
      new THREE.BoxGeometry(towerW, towerH, 24),
      new THREE.MeshBasicMaterial({ color: bodyCol }),
    );
    tMesh.position.set(nx * radius, towerH * 0.42 - 18, nz * radius);
    tMesh.lookAt(0, tMesh.position.y, 0);
    envProbeScene.add(tMesh);

    if (nightGlow > 0.14) {
      const winCol = new THREE.Color()
        .copy(t % 4 === 0 ? cyanWinCol : warmWinCol)
        .multiplyScalar(0.32 + 0.85 * nightGlow);
      const winStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(towerW * 0.74, towerH * 0.72),
        new THREE.MeshBasicMaterial({ color: winCol, side: THREE.DoubleSide }),
      );
      winStrip.position.set(nx * (radius - 13), towerH * 0.44 - 14, nz * (radius - 13));
      winStrip.lookAt(0, winStrip.position.y, 0);
      envProbeScene.add(winStrip);
    }
  }

  if (sunScale > 0.05) {
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(26, 14, 12),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.1 * sunScale, 2.75 * sunScale, 2.25 * sunScale),
      }),
    );
    sunDisc.position.copy(sunDirection).multiplyScalar(440);
    envProbeScene.add(sunDisc);
  }

  const tex = pmrem.fromScene(envProbeScene, 0.015).texture;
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
  const bounceDirection = new THREE.Vector3();
  let envTexCache: THREE.Texture | null = null;
  let lastEnvKey = '';
  let baseExposure = 1.08;
  let curExposure = 1.08;
  let targetWetness = 0.28;
  let curWetness = 0.28;
  let targetNightGlow = 0.48;
  let curNightGlow = 0.48;
  let targetSunIntensity = 2.04;
  let targetHemiIntensity = 1.76;
  let targetAmbientIntensity = 0.88;
  let targetBounceIntensity = 0.84;
  let targetFogDensity = 0.00048;
  const targetSunColor = new THREE.Color(0xffcfa0);
  const targetHemiColor = new THREE.Color(0xb8d8ff);
  const targetHemiGroundColor = new THREE.Color(0x8f8578);
  const targetAmbientColor = new THREE.Color(0xdce8f8);
  const targetBounceColor = new THREE.Color(0xc4deff);
  const targetFogColor = new THREE.Color(0x8d7b7e);

  const apply = (
    mode: LeonidaAtmosphereMode,
    raining: boolean,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    targetScene: THREE.Scene,
    targetRenderer: THREE.WebGLRenderer,
    ambientLight?: THREE.AmbientLight,
    bounceLight?: THREE.DirectionalLight,
  ): THREE.Vector3 => {
    const elev = mode === 'noon' ? 48.0 : mode === 'night' ? 18.0 : LEONIDA_SUN_ELEVATION_DEG;
    const azim = mode === 'night' ? 155 : LEONIDA_SUN_AZIMUTH_DEG;
    getLeonidaSunDirection(sunDirection, elev, azim);
    setWorldSunDirection(sunDirection);
    bounceDirection.set(-sunDirection.x, 0.62, -sunDirection.z).normalize();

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
      targetSunColor.setHex(raining ? 0x86a4d4 : 0xb2d4ff);
      targetSunIntensity = raining ? 0.88 : 1.18;
      targetHemiColor.setHex(0x7ca2dc);
      targetHemiGroundColor.setHex(0x52607a);
      targetHemiIntensity = raining ? 1.44 : 1.54;
      targetAmbientColor.setHex(0x9ab6e0);
      targetAmbientIntensity = raining ? 0.76 : 0.80;
      targetBounceColor.setHex(0x88aae0);
      targetBounceIntensity = raining ? 0.58 : 0.66;
      targetScene.environmentIntensity = raining ? 0.94 : 1.06;
      baseExposure = 1.28;
      targetFogColor.setHex(raining ? 0x10192c : 0x152238);
      targetFogDensity = raining ? 0.00095 : 0.00060;
    } else if (mode === 'noon') {
      targetSunColor.setHex(raining ? 0xd8e2ee : 0xfff6e8);
      targetSunIntensity = raining ? 1.44 : 2.16;
      targetHemiColor.setHex(raining ? 0xb4cae2 : 0xd8ecff);
      targetHemiGroundColor.setHex(0x989186);
      targetHemiIntensity = raining ? 1.74 : 1.88;
      targetAmbientColor.setHex(0xe6f0fc);
      targetAmbientIntensity = raining ? 0.92 : 0.90;
      targetBounceColor.setHex(0xd2e6ff);
      targetBounceIntensity = raining ? 0.76 : 0.88;
      targetScene.environmentIntensity = raining ? 1.04 : 1.18;
      baseExposure = 1.06;
      targetFogColor.setHex(raining ? 0x768598 : 0xa4bed2);
      targetFogDensity = raining ? 0.00078 : 0.00038;
    } else {
      // Rich Vice City Golden Afternoon / Sunset with bright Florida skylight & warm concrete shadow bounce
      targetSunColor.setHex(raining ? 0xd0d8e8 : 0xffd2a6);
      targetSunIntensity = raining ? 1.38 : 2.04;
      targetHemiColor.setHex(raining ? 0x9cb4d6 : 0xb8d8ff);
      targetHemiGroundColor.setHex(0x8f8578);
      targetHemiIntensity = raining ? 1.70 : 1.76;
      targetAmbientColor.setHex(0xdce8f8);
      targetAmbientIntensity = raining ? 0.92 : 0.88;
      targetBounceColor.setHex(0xc4deff);
      targetBounceIntensity = raining ? 0.74 : 0.84;
      targetScene.environmentIntensity = raining ? 1.02 : 1.16;
      baseExposure = raining ? 1.12 : 1.08;
      targetFogColor.setHex(raining ? 0x647082 : 0x948386);
      targetFogDensity = raining ? 0.00084 : 0.00046;
    }

    hemiLight.groundColor.copy(targetHemiGroundColor);
    if (bounceLight) {
      bounceLight.position.copy(bounceDirection).multiplyScalar(160);
    }

    targetWetness = raining ? 0.96 : mode === 'night' ? 0.42 : mode === 'sunset' ? 0.24 : 0.12;
    targetNightGlow = mode === 'night' ? 1.0 : raining ? 0.68 : mode === 'sunset' ? 0.48 : 0.03;

    if (firstApply) {
      sunLight.color.copy(targetSunColor);
      sunLight.intensity = targetSunIntensity;
      hemiLight.color.copy(targetHemiColor);
      hemiLight.intensity = targetHemiIntensity;
      if (ambientLight) {
        ambientLight.color.copy(targetAmbientColor);
        ambientLight.intensity = targetAmbientIntensity;
      }
      if (bounceLight) {
        bounceLight.color.copy(targetBounceColor);
        bounceLight.intensity = targetBounceIntensity;
      }
      curExposure = baseExposure;
      targetRenderer.toneMappingExposure = baseExposure;
      curWetness = targetWetness;
      setWorldRoadWetness(curWetness);
      curNightGlow = targetNightGlow;
      setWorldCityNightGlow(curNightGlow);
      if (targetScene.fog instanceof THREE.FogExp2) {
        targetScene.fog.color.copy(targetFogColor);
        targetScene.fog.density = targetFogDensity;
      }
    }

    const envKey = `${mode}:${raining ? 1 : 0}`;
    if (envKey !== lastEnvKey) {
      lastEnvKey = envKey;
      const old = envTexCache;
      const zenith = mode === 'night' ? 0x2c487c : raining ? 0x667c96 : mode === 'sunset' ? 0x5c86bd : 0x6898ce;
      const horizon = mode === 'night' ? 0x4c6896 : raining ? 0x8b9cae : mode === 'sunset' ? 0xdca88c : 0xb8cce0;
      const ground = mode === 'night' ? 0x424e64 : 0x7a808a;
      const nextProbe = buildSkyProbeTexture(
        targetRenderer,
        zenith,
        horizon,
        ground,
        sunDirection,
        mode === 'night' || raining ? 0.28 : 1.0,
        targetNightGlow,
      );
      if (nextProbe) {
        envTexCache = nextProbe;
        targetScene.environment = envTexCache;
        old?.dispose();
      }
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
    ambientLight?: THREE.AmbientLight,
    bounceLight?: THREE.DirectionalLight,
  ): void => {
    const k = Math.min(1, dt * 2.2);
    sunLight.color.lerp(targetSunColor, k);
    sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetSunIntensity, k);
    hemiLight.color.lerp(targetHemiColor, k);
    hemiLight.groundColor.lerp(targetHemiGroundColor, k);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, targetHemiIntensity, k);
    if (ambientLight) {
      ambientLight.color.lerp(targetAmbientColor, k);
      const goalAmb = isIndoors ? targetAmbientIntensity + 0.28 : targetAmbientIntensity;
      ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, goalAmb, k);
    }
    if (bounceLight) {
      bounceLight.color.lerp(targetBounceColor, k);
      bounceLight.intensity = THREE.MathUtils.lerp(bounceLight.intensity, targetBounceIntensity, k);
      bounceLight.position.copy(bounceDirection).multiplyScalar(160);
    }
    if (targetScene.fog instanceof THREE.FogExp2) {
      targetScene.fog.color.lerp(targetFogColor, k);
      targetScene.fog.density = THREE.MathUtils.lerp(targetScene.fog.density, targetFogDensity, k);
    }
    curWetness = THREE.MathUtils.lerp(curWetness, targetWetness, Math.min(1, dt * 0.85));
    setWorldRoadWetness(curWetness);
    curNightGlow = THREE.MathUtils.lerp(curNightGlow, targetNightGlow, Math.min(1, dt * 1.4));
    setWorldCityNightGlow(curNightGlow);

    // Smooth camera eye adaptation when stepping from bright daylight into a dimmer lobby/club
    const goalExp = isIndoors ? Math.min(1.44, baseExposure + 0.18) : baseExposure;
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

        // True AMD FidelityFX Contrast-Adaptive Sharpening (CAS) luma headroom weighting:
        // strongly sharpens midtone pores, aggregate, brick & weave while suppressing sky-edge halo ringing.
        vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
        float lC = dot(center.rgb, lumaW);
        float lN = dot(n, lumaW);
        float lS = dot(s, lumaW);
        float lE = dot(e, lumaW);
        float lW = dot(w, lumaW);
        float minL = min(lC, min(min(lN, lS), min(lE, lW)));
        float maxL = max(lC, max(max(lN, lS), max(lE, lW)));
        float casHeadroom = sqrt(clamp(min(minL, 1.0 - maxL) / max(maxL, 1e-4), 0.0, 1.0));
        float adaptiveGain = uSharpness * (0.32 + 0.85 * casHeadroom);

        vec3 avg = (n + s + e + w) * 0.25;
        vec3 diff = center.rgb - avg;
        vec3 sharpened = clamp(center.rgb + diff * adaptiveGain + ditherNoise(gl_FragCoord.xy), 0.0, 1.0);

        gl_FragColor = vec4(sharpened, center.a);
      }
    `,
  };

  return new ShaderPass(shader);
}
