import * as THREE from 'three';

/** All panel edges are evaluated in bind space so seams follow the skinned surface.
 * Pixel-width filtering keeps the thin inlays stable in the chase camera. */
const suit = `
  vec3 p = vApex;
  float x = abs(p.x);
  float y = p.y;
  float front = smoothstep(-0.04, 0.035, p.z);
  float aa = clamp(fwidth(y) * 0.65, 0.0005, 0.004);
  float value = dot(diffuseColor.rgb, vec3(0.28, 0.60, 0.12));
  float face = smoothstep(1.596, 1.635, y) * (1.0 - smoothstep(0.084, 0.101, x));
  float skin = face * smoothstep(0.012, 0.097, value);
  float arm = smoothstep(0.175, 0.217, x) * smoothstep(0.815, 0.85, y);
  float boot = 1.0 - smoothstep(0.43, 0.45, y + abs(x - 0.112) * 0.58);
  float guardY = y + (x - 0.31) * 0.29;
  float guard = arm * smoothstep(0.983, 0.99, guardY) *
    (1.0 - smoothstep(1.141, 1.148, guardY));
  float shoulderY = y - (x - 0.225) * 0.45;
  float shoulder = arm * smoothstep(1.346, 1.357, shoulderY);
  float plateY = y - 0.21 * x - 1.6 * max(0.0, x - 0.103) + 0.085 * p.z;
  float chest = front * (1.0 - smoothstep(0.171, 0.182, x)) *
    smoothstep(1.255, 1.266, plateY) * (1.0 - smoothstep(1.49, 1.508, y));
  float beltY = y - min(0.038, max(0.0, x - 0.04) * 0.48);
  float belt = (1.0 - arm) * (1.0 - smoothstep(0.031, 0.036, abs(beltY - 1.009)));
  float metal = max(max(boot, belt), max(shoulder, guard));
  vec3 textile = vec3(0.34, 0.45, 0.62) * (0.019 + min(value, 0.095) * 1.45);
  vec3 alloy = vec3(0.54, 0.66, 0.83) * (0.065 + min(value, 0.12) * 2.0);
  vec3 armor = mix(textile, alloy, metal);
  armor = mix(armor, vec3(0.033, 0.045, 0.064) * (1.0 + min(value, 0.04)), chest);
  float seam = abs(plateY - 1.26);
  float ridge = min(abs(guardY - 1.125), abs(guardY - 1.004));
  float yoke = abs(y - 1.449 - min(0.053, max(0.0, x - 0.015) * 0.74));
  float line = min(mix(1.0, ridge, arm), mix(1.0, yoke, front * (1.0 - arm)));
  line = min(line, mix(1.0, abs(shoulderY - 1.365), arm));
  line = min(line, mix(1.0, abs(abs(beltY - 1.009) - 0.026), 1.0 - arm));
  float trim = 1.0 - smoothstep(0.003 - aa, 0.004 + aa, line);
  float groove = min(line, mix(1.0, min(x * 2.6, seam), chest));
  armor *= 0.23 + 0.77 * smoothstep(0.002, 0.008 + aa, groove);
  armor = mix(armor, vec3(0.23, 0.29, 0.36), trim);
  float power = arm * (1.0 - smoothstep(0.001, 0.003 + aa, abs(guardY - 1.113)));
  vec3 complexion = diffuseColor.rgb * vec3(1.07, 0.87, 0.69);
  float beardLine = 1.652 + smoothstep(0.016, 0.082, x) * 0.041;
  float stubble = fract(sin(dot(floor(p.xy * vec2(940., 680.)), vec2(41.3, 17.1))) * 185.4);
  float beard = 1.0 - smoothstep(beardLine - 0.005, beardLine + 0.006, y);
  float lip = abs(y - 1.661 + 0.26 * x);
  beard = max(beard, (1.0 - smoothstep(0.003, 0.009, lip)) * (1.0 - smoothstep(0.021,0.03,x)));
  beard *= smoothstep(-0.017,0.027,p.z);
  float grain = (stubble - 0.5) * (1.0 - smoothstep(0.0005, 0.0016, aa));
  complexion = mix(complexion, vec3(0.021 + value * 0.12) * (1.0 + grain * 0.85), beard);
  vec3 hair = vec3(0.012, 0.010, 0.011) + 0.4 * diffuseColor.rgb;
  diffuseColor.rgb = mix(armor, mix(hair, complexion, skin), face);
  vec2 eye = vec2(abs(p.x + 0.005) - 0.036, y - 1.705 - (x - 0.035) * 0.28);
  float iris = length(eye * vec2(73.0, 202.0));
  float eyes = smoothstep(0.043, 0.065, p.z) *
    (1.0 - smoothstep(0.52, 1.10, iris) + 0.24 * exp(-iris * 0.76));
`;

export function createApexMaterial(base: THREE.MeshStandardMaterial) {
  const mat = base.clone();
  mat.name = 'Apex graphite armor';
  mat.normalScale.setScalar(0.72);
  mat.envMapIntensity = 1.1;
  mat.customProgramCacheKey = () => 'apex-graphite-v1';
  mat.onBeforeCompile = shader => {
    const varying = '#include <common>\nvarying vec3 vApex;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', varying)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvApex = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', varying)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + suit)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.59, 0.32, max(metal, trim)) + (roughnessFactor - 0.5) * 0.18;
        roughnessFactor = mix(roughnessFactor, 0.56, face);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = (0.10 + 0.39 * metal + 0.31 * trim) * (1.0 - face);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.048, 0.58, 1.55) * (eyes * 2.1 + power * 0.62);`)
      .replace('#include <normal_fragment_maps>', `vec3 smoothNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, smoothNormal, 0.9 * max(face, chest)));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float grazing = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
        reflectedLight.indirectDiffuse += vec3(0.041,0.058,0.083) * grazing * grazing;`);
  };
  return mat;
}
