import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const LEONIDA_SUN_ELEVATION_DEG = 14.2;
export const LEONIDA_SUN_AZIMUTH_DEG = 128;

/**
 * Computes the shared normalized GTA6 Leonida golden-hour sun direction vector
 * so Sky scattering, directional sunlight, and horizon corona flares align identically.
 */
export function getLeonidaSunDirection(target = new THREE.Vector3()): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - LEONIDA_SUN_ELEVATION_DEG);
  const theta = THREE.MathUtils.degToRad(LEONIDA_SUN_AZIMUTH_DEG);
  return target.setFromSphericalCoords(1, phi, theta);
}

/**
 * Sets up:
 * 1) Mathematically infinite-resolution Preetham Atmospheric Scattering `Sky` scaled to 34,000m
 *    tuned for natural humid South Florida golden-hour atmospheric perspective (warm coastal horizon haze, crisp azure zenith).
 * 2) Real 32-bit Radiance `.hdr` PMREM IBL Reflection Probe on `scene.environment` with balanced specular intensity
 *    so raked windshields, clearcoat vehicles, curtain-wall skyscrapers, and ocean swells reflect real sky & clouds.
 */
export function applyPhotorealisticHDRI(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): THREE.Vector3 {
  const sky = new Sky();
  sky.scale.setScalar(34000);
  sky.frustumCulled = false;
  scene.add(sky);

  const sunDirection = getLeonidaSunDirection();

  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 5.4;
  skyUniforms['rayleigh'].value = 1.75;
  skyUniforms['mieCoefficient'].value = 0.0038;
  skyUniforms['mieDirectionalG'].value = 0.81;
  skyUniforms['sunPosition'].value.copy(sunDirection);

  // Instant PMREM from golden-hour Sky, seamlessly upgraded once 32-bit Radiance .hdr finishes loading
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  scene.environment = pmrem.fromScene(sky as unknown as THREE.Scene).texture;
  scene.environmentIntensity = 1.08;

  const rgbe = new RGBELoader();
  rgbe.load(
    '/assets/textures/venice_sunset_1k.hdr',
    (hdrTex) => {
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const envRT = pmrem.fromEquirectangular(hdrTex);
      scene.environment = envRT.texture;
      // Crisp golden-hour IBL intensity for automotive clearcoat & architectural low-E glass
      scene.environmentIntensity = 1.15;
      pmrem.dispose();
    },
    undefined,
    () => {
      pmrem.dispose();
    },
  );

  return sunDirection;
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
