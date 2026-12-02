import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const LEONIDA_SUN_ELEVATION_DEG = 24.5;
export const LEONIDA_SUN_AZIMUTH_DEG = 132;

/**
 * Computes the shared normalized Leonida daytime sun direction vector
 * so Sky scattering, directional sunlight, and shadows align identically.
 */
export function getLeonidaSunDirection(target = new THREE.Vector3()): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - LEONIDA_SUN_ELEVATION_DEG);
  const theta = THREE.MathUtils.degToRad(LEONIDA_SUN_AZIMUTH_DEG);
  return target.setFromSphericalCoords(1, phi, theta);
}

/**
 * Sets up:
 * 1) Deep, rich daytime Preetham `Sky` (deep cobalt-slate zenith, zero white-out glare).
 * 2) Physically bounded Daytime Urban PMREM Environment (`scene.environmentIntensity = 0.52`)
 *    with dark asphalt ground bounce so city streets, concrete, and towers stay moody & grounded, never overexposed!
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
  skyUniforms['turbidity'].value = 3.8;
  skyUniforms['rayleigh'].value = 2.15;
  skyUniforms['mieCoefficient'].value = 0.0032;
  skyUniforms['mieDirectionalG'].value = 0.82;
  skyUniforms['sunPosition'].value.copy(sunDirection);

  // Calibrated bounded PBR environment dome (avoids raw Preetham Sky's 10x HDR irradiance blowout!)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envProbeScene = new THREE.Scene();
  const skyDomeGeo = new THREE.SphereGeometry(480, 24, 16);
  const pos = skyDomeGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const zenithCol = new THREE.Color(0x2f4b6e);
  const horizonCol = new THREE.Color(0x6c8096);
  const groundCol = new THREE.Color(0x16191f);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 480;
    if (ny >= 0) {
      tmp.copy(horizonCol).lerp(zenithCol, Math.pow(ny, 0.65));
    } else {
      tmp.copy(horizonCol).lerp(groundCol, Math.min(1, -ny * 3.5));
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

  // Specular sun highlight card for crisp windshield & clearcoat glints without flooding diffuse albedo
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(26, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.05, 1.85) }),
  );
  sunDisc.position.copy(sunDirection).multiplyScalar(440);
  envProbeScene.add(sunDisc);

  scene.environment = pmrem.fromScene(envProbeScene, 0.02).texture;
  skyDomeGeo.dispose();
  pmrem.dispose();
  scene.environmentIntensity = 0.52;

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
