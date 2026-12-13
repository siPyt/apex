import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * GTA 6 ("Leonida Photorealistic") Filmic Micro-Contrast, Dual-Scale Cavity AO,
 * Screen-Space Crepuscular Sun-Shafts & Color-Grading Pass.
 *
 * - Quality-scaled 5-tap / 9-tap screen-space Cavity & Contact Micro-AO (with shadow protection)
 * - Screen-space crepuscular sunbeams (God Rays) streaming around skyscrapers, palms & bridges
 * - Soft filmic highlight knee (prevents pavement/sky specular blowout)
 * - Natural sun-drenched South-Florida warmth & balanced vibrance
 * - Subtle optical vignette & 8-bit triangular-PDF anti-banding dither
 */
export function createLeonidaColorGradePass(
  width = 1920,
  height = 1080,
  dpr = 1,
  dither = false,
): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTexel: {
        value: new THREE.Vector2(
          1 / Math.max(1, width * dpr),
          1 / Math.max(1, height * dpr),
        ),
      },
      uDither: { value: dither ? 1.0 : 0.0 },
      /** xy = sun screen UV, z = 0..1 visibility/facing intensity */
      uSunScreen: { value: new THREE.Vector3(0.5, 0.72, 0.0) },
      uSunGlowColor: { value: new THREE.Color(1.0, 0.80, 0.56) },
      /** 2.0 = High (9-tap AO + 6-tap sun shafts), 1.0 = Med/Phone (5-tap AO + 4-tap shafts), 0.0 = Low */
      uQualityLevel: { value: dither ? 1.0 : 2.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uTexel;
      uniform float uDither;
      uniform vec3 uSunScreen;
      uniform vec3 uSunGlowColor;
      uniform float uQualityLevel;
      varying vec2 vUv;

      float getLuma(vec3 c) {
        return dot(c, vec3(0.2126, 0.7152, 0.0722));
      }

      // Triangular-PDF noise (+-1 LSB of 8-bit) breaks up gradient banding on the final 8-bit output.
      vec3 ditherNoise(vec2 p) {
        float a = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        float b = fract(sin(dot(p + 0.37, vec2(39.3468, 11.135))) * 24634.6345);
        return vec3((a + b - 1.0) / 255.0);
      }

      void main() {
        vec4 tex = texture2D(tDiffuse, vUv);
        vec3 col = tex.rgb;

        // 1. Dual-scale Cavity / Micro-Ambient-Occlusion (single-tap fast path on Low/Phone, 5-tap Med, 9-tap High)
        float lC = getLuma(col);
        if (uQualityLevel > 0.5) {
          vec2 stepUv = uTexel * 2.0;
          float lN = getLuma(texture2D(tDiffuse, vUv + vec2(0.0, stepUv.y)).rgb);
          float lS = getLuma(texture2D(tDiffuse, vUv - vec2(0.0, stepUv.y)).rgb);
          float lE = getLuma(texture2D(tDiffuse, vUv + vec2(stepUv.x, 0.0)).rgb);
          float lW = getLuma(texture2D(tDiffuse, vUv - vec2(stepUv.x, 0.0)).rgb);
          float localAvg = (lN + lS + lE + lW) * 0.25;

          if (uQualityLevel > 1.5) {
            vec2 diagUv = uTexel * 3.6;
            float lNE = getLuma(texture2D(tDiffuse, vUv + diagUv).rgb);
            float lNW = getLuma(texture2D(tDiffuse, vUv + vec2(-diagUv.x, diagUv.y)).rgb);
            float lSE = getLuma(texture2D(tDiffuse, vUv + vec2(diagUv.x, -diagUv.y)).rgb);
            float lSW = getLuma(texture2D(tDiffuse, vUv - diagUv).rgb);
            float diagAvg = (lNE + lNW + lSE + lSW) * 0.25;
            localAvg = localAvg * 0.62 + diagAvg * 0.38;
          }

          float shadowProtect = smoothstep(0.16, 0.46, lC);
          float cavity = clamp(localAvg - lC, 0.0, 0.24);
          col *= 1.0 - cavity * 0.46 * shadowProtect;
        }

        // 1b. Natural eye-adapted skylight shadow fill so shaded building alleys, curbs & facades stay readable
        float shadowWeight = 1.0 - smoothstep(0.02, 0.44, lC);
        col += (vec3(0.022, 0.026, 0.034) + col * 0.46) * shadowWeight;

        // 1c. Screen-Space Crepuscular Sunbeams (God Rays) & Golden Horizon Scatter around skyscrapers & palms
        if (uSunScreen.z > 0.005 && uQualityLevel > 0.5) {
          vec2 toSun = uSunScreen.xy - vUv;
          float aspect = uTexel.y / max(uTexel.x, 1e-6);
          vec2 aspectDelta = vec2(toSun.x * aspect, toSun.y);
          float sunDistSq = dot(aspectDelta, aspectDelta);
          float radialFalloff = exp(-sunDistSq * 2.4);

          if (radialFalloff > 0.015) {
            vec2 rayDelta = toSun * 0.68;
            float rayLen = length(rayDelta);
            if (rayLen > 0.42) {
              rayDelta *= 0.42 / rayLen;
            }
            float shaftAccum = 0.0;
            if (uQualityLevel > 1.5) {
              vec2 stepRay = rayDelta / 6.0;
              vec2 sampleUv = vUv;
              float decay = 1.0;
              for (int i = 0; i < 6; i++) {
                sampleUv += stepRay;
                vec2 clampedUv = clamp(sampleUv, vec2(0.002), vec2(0.998));
                float sLuma = getLuma(texture2D(tDiffuse, clampedUv).rgb);
                shaftAccum += smoothstep(0.66, 0.96, sLuma) * decay;
                decay *= 0.86;
              }
              shaftAccum /= 4.2;
            } else {
              vec2 stepRay = rayDelta * 0.25;
              vec2 sampleUv = vUv;
              float decay = 1.0;
              for (int i = 0; i < 4; i++) {
                sampleUv += stepRay;
                vec2 clampedUv = clamp(sampleUv, vec2(0.002), vec2(0.998));
                float sLuma = getLuma(texture2D(tDiffuse, clampedUv).rgb);
                shaftAccum += smoothstep(0.68, 0.96, sLuma) * decay;
                decay *= 0.84;
              }
              shaftAccum /= 3.0;
            }
            float beamStrength = shaftAccum * radialFalloff * uSunScreen.z * 0.21;
            // Subtle horizontal anamorphic lens warmth when facing the sun directly
            float anamorphicDy = toSun.y * 8.5;
            float anamorphic = exp(-anamorphicDy * anamorphicDy - toSun.x * toSun.x * 1.4) * uSunScreen.z * 0.055;
            col += uSunGlowColor * (beamStrength + anamorphic * shaftAccum);
          }
        }

        // 2. Soft filmic highlight knee to prevent road/sky blowout
        col = col / (1.0 + max(vec3(0.0), col - 0.74) * 0.52);

        float luma = getLuma(col);

        // 3. Grounded natural daylight / golden-hour color balance (clean skylight shadows, warm sunlight)
        vec3 highlightTint = vec3(1.032, 1.006, 0.962);
        vec3 shadowCool = vec3(0.988, 1.01, 1.042);
        col *= mix(shadowCool, highlightTint, smoothstep(0.18, 0.88, luma));

        // 4. Shadow-safe midtone contrast (never crushes dark shadow detail toward zero)
        col = mix(col, smoothstep(0.0, 1.0, col), 0.09 * smoothstep(0.24, 0.58, luma));

        // 5. Restrained photorealistic vibrance (avoids toy/Roblox primary-color clipping)
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = maxC - minC;
        col = mix(vec3(getLuma(col)), col, 1.0 + 0.09 * (1.0 - sat) - 0.10 * smoothstep(0.55, 0.95, sat));

        // 6. Gentle optical lens vignette that keeps lower/outer street shadows clear
        vec2 d = vUv - 0.5;
        float vig = 1.0 - dot(d, d) * 0.11;
        col *= clamp(vig, 0.94, 1.0);

        col += ditherNoise(gl_FragCoord.xy) * uDither;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
      }
    `,
  });
}
