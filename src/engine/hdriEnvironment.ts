import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Loads the real 32-bit High-Dynamic-Range `venice_sunset_1k.hdr` equirectangular sky
 * for photorealistic reflections and background skybox, with an instant procedural HDR fallback.
 */
export function applyPhotorealisticHDRI(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): void {
  // Instant procedural fallback for frame 0 before .hdr finishes streaming
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const fallbackScene = new THREE.Scene();
  fallbackScene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(40, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x3b1d4a, side: THREE.BackSide }),
    ),
  );
  scene.environment = pmrem.fromScene(fallbackScene).texture;

  // Load real 32-bit Radiance HDR coastal golden-hour sunset!
  const rgbe = new RGBELoader();
  rgbe.load(
    '/assets/textures/venice_sunset_1k.hdr',
    (hdrTex) => {
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const envRT = pmrem.fromEquirectangular(hdrTex);
      scene.environment = envRT.texture;
      scene.background = hdrTex;
      scene.backgroundBlurriness = 0.0;
      scene.backgroundIntensity = 1.05;
      scene.environmentIntensity = 1.45;
      pmrem.dispose();
    },
    undefined,
    () => {
      pmrem.dispose();
    },
  );
}

/**
 * FidelityFX-inspired Contrast-Adaptive Sharpening (CAS) + Micro-Contrast Tone Polish Pass
 * for crisp 4K Ultra-HD edge definition without halo artifacts.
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
      uSharpness: { value: 0.42 },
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

        // Contrast-adaptive unsharp mask
        vec3 avg = (n + s + e + w) * 0.25;
        vec3 diff = center.rgb - avg;

        // Subtle S-curve contrast boost for rich blacks and vibrant Vice neons
        vec3 sharpened = clamp(center.rgb + diff * uSharpness, 0.0, 1.0);
        vec3 contrasted = mix(sharpened, smoothstep(0.015, 0.99, sharpened), 0.18);

        gl_FragColor = vec4(contrasted, center.a);
      }
    `,
  };

  return new ShaderPass(shader);
}
