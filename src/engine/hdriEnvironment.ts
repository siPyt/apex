import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Sets up:
 * 1) Mathematically infinite-resolution Preetham Atmospheric Scattering `Sky` (zero blurry skybox pixels!)
 * 2) Real 32-bit Radiance `.hdr` PMREM IBL Reflection Probe on `scene.environment` for photorealistic reflections!
 */
export function applyPhotorealisticHDRI(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): THREE.Vector3 {
  // 1. Infinite-resolution physically-based golden-hour atmospheric scattering sky!
  const sky = new Sky();
  sky.scale.setScalar(10500);
  sky.frustumCulled = false;
  scene.add(sky);

  const sunDirection = new THREE.Vector3();
  const elevation = 4.2; // Golden-hour low sunset elevation
  const azimuth = 128;
  const phi = THREE.MathUtils.degToRad(90 - elevation);
  const theta = THREE.MathUtils.degToRad(azimuth);
  sunDirection.setFromSphericalCoords(1, phi, theta);

  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 8.5;
  skyUniforms['rayleigh'].value = 2.85;
  skyUniforms['mieCoefficient'].value = 0.005;
  skyUniforms['mieDirectionalG'].value = 0.82;
  skyUniforms['sunPosition'].value.copy(sunDirection);

  // 2. Instant PMREM from Sky, upgraded seamlessly once 32-bit Radiance .hdr finishes loading
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  scene.environment = pmrem.fromScene(sky as unknown as THREE.Scene).texture;
  scene.environmentIntensity = 1.35;

  const rgbe = new RGBELoader();
  rgbe.load(
    '/assets/textures/venice_sunset_1k.hdr',
    (hdrTex) => {
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const envRT = pmrem.fromEquirectangular(hdrTex);
      scene.environment = envRT.texture;
      // Keep infinite-res Sky.js visible — never stretch 1k equirectangular pixels across background!
      scene.environmentIntensity = 1.5;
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
 * FidelityFX-inspired Contrast-Adaptive Sharpening (CAS) Pass for razor-sharp 4K detail.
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
      uSharpness: { value: 0.35 },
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

      void main() {
        vec4 center = texture2D(tDiffuse, vUv);
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;

        vec3 avg = (n + s + e + w) * 0.25;
        vec3 diff = center.rgb - avg;
        vec3 sharpened = clamp(center.rgb + diff * uSharpness, 0.0, 1.0);

        gl_FragColor = vec4(sharpened, center.a);
      }
    `,
  };

  return new ShaderPass(shader);
}
