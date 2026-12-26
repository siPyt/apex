import * as THREE from 'three';
import type { LeonidaAtmosphereMode } from './hdriEnvironment';

// A repeating noise tile keeps clouds continuous across the six faces of the sky.
// Use a local seed so weather can't affect the city's procedural layout.
function cloudNoise(): THREE.DataTexture {
  const pixels = new Uint8Array(128 * 128);
  let state = 107;
  for (let i = 0; i < pixels.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    pixels[i] = state >>> 24;
  }
  const map = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createCoastalSky() {
  const uniforms = {
    noiseTile: { value: cloudNoise() },
    wind: { value: 0 },
    storm: { value: 0 },
    sun: { value: new THREE.Vector3() },
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    sunlight: { value: new THREE.Color() },
    cloudLight: { value: new THREE.Color() },
    cloudShadow: { value: new THREE.Color() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    side: THREE.BackSide,
    toneMapped: false,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform sampler2D noiseTile;
      uniform float wind, storm;
      uniform vec3 sun, zenith, horizon, sunlight, cloudShadow, cloudLight;
      void main() {
        vec3 ray = normalize(direction);
        float h = max(ray.y, 0.);
        float alignment = max(0., dot(ray, sun));
        vec3 sky = mix(horizon, zenith, 1. - exp(-3.85 * h));
        float halo = 0.23 * pow(alignment, 10.) + 0.52 * pow(alignment, 360.);
        float disc = smoothstep(0.99988, 0.99995, alignment);
        sky += sunlight * (halo + 1.6 * disc) * (1. - storm * 0.94);

        vec2 p = ray.xz / (h + 0.08) * 0.023 + vec2(wind, wind * 0.27);
        float n = texture2D(noiseTile, p).r * .53
                + texture2D(noiseTile, p * 2.13).r * .26
                + texture2D(noiseTile, p * 4.67).r * .13
                + texture2D(noiseTile, p * 9.71).r * .08;
        float cover = n + 0.25 * storm;
        float alpha = smoothstep(.56, .71, cover) * smoothstep(.005, .14, h);
        float light = clamp(.38 + h + 1.7 * (.72 - cover) + halo, .0, 1.);
        vec3 clouds = mix(cloudShadow, cloudLight, light);
        gl_FragColor = vec4(mix(sky, clouds, alpha * .93), 1.);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.name = 'CoastalSky';
  mesh.frustumCulled = false;
  // Draw behind opaque surfaces, so only exposed sky pixels run the cloud shader.
  mesh.renderOrder = 1000;
  return {
    mesh,
    apply(mode: LeonidaAtmosphereMode, rain: boolean, direction: THREE.Vector3) {
      const night = mode === 'night';
      const dusk = mode === 'sunset';
      uniforms.storm.value = rain ? 1 : 0;
      uniforms.sun.value.copy(direction);
      uniforms.zenith.value.setHex(night ? 0x03091e : rain ? 0x536683 : dusk ? 0x305092 : 0x1764ad);
      uniforms.horizon.value.setHex(night ? 0x1b3050 : rain ? 0x9aafc5 : dusk ? 0xffc19b : 0xc1e1f6);
      uniforms.sunlight.value.setHex(night ? 0x92baff : dusk ? 0xffac6d : 0xfff8dd);
      uniforms.cloudLight.value.setHex(night ? 0x213551 : rain ? 0xb4c4d2 : dusk ? 0xffdfbf : 0xfffefa);
      uniforms.cloudShadow.value.setHex(night ? 0x0b1726 : rain ? 0x374457 : dusk ? 0x976f86 : 0x88adcf);
    },
    step(dt: number) {
      uniforms.wind.value += dt * (uniforms.storm.value ? 0.001 : 0.0003);
    },
    dispose() {
      uniforms.noiseTile.value.dispose();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
