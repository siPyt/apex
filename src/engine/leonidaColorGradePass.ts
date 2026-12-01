import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * GTA 6 ("Leonida Golden-Hour") Cinematic Color-Grading Pass.
 *
 * Emulates the signature Rockstar RAGE9 South-Florida look from Trailers 1 & 2:
 * - Warm sun-drenched peach/amber highlights
 * - Humid tropical rose-violet shadow lift (eliminates harsh crushed black shadows)
 * - Rich turquoise coastal & neon magenta-cyan vibrance (skin-safe vibrance curve)
 * - Subtle anamorphic edge vignette
 */
export function createLeonidaColorGradePass(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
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
      varying vec2 vUv;

      void main() {
        vec4 tex = texture2D(tDiffuse, vUv);
        vec3 col = tex.rgb;

        // 1. Soft filmic highlight knee to tame any harsh road/metal sun-glare before color-grading
        col = col / (1.0 + max(vec3(0.0), col - 0.72) * 0.55);

        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

        // 1. Humid Leonida split-toning: warm peach-gold highlights + soft mauve-indigo shadows
        vec3 shadowTint = vec3(0.030, 0.016, 0.038);
        vec3 highlightTint = vec3(1.045, 1.005, 0.945);
        col = col * mix(vec3(1.0), highlightTint, smoothstep(0.35, 0.95, luma));
        col += shadowTint * (1.0 - smoothstep(0.0, 0.42, luma));

        // 2. Crisp sun-drenched S-curve contrast without clipping highlights
        col = mix(col, smoothstep(0.0, 1.0, col), 0.14);

        // 3. Tropical vibrance (boosts muted teals, corals & palms more than already-saturated neons)
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = maxC - minC;
        float vibrance = 0.22 * (1.0 - sat);
        col = mix(vec3(luma), col, 1.0 + vibrance);

        // 4. Subtle optical lens vignette
        vec2 d = vUv - 0.5;
        float vig = 1.0 - dot(d, d) * 0.24;
        col *= clamp(vig, 0.82, 1.0);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
      }
    `,
  });
}
