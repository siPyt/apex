import * as THREE from 'three';

// The two daylight modes share a bearing, so a single sweep can project both
// horizons. The moving shadow camera still supplies contact detail near Apex.
export const SUN_BEARING = 151;
export const HIGH_SUN = 48;
export const LOW_SUN = 15;

export interface Massing {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roofY: number;
}

export class CitySunMap {
  readonly texture: THREE.DataTexture;
  private readonly pixels: Uint8Array<ArrayBuffer>;

  constructor(readonly span: number, readonly size: number) {
    this.pixels = new Uint8Array(size * size * 4);
    this.texture = new THREE.DataTexture(this.pixels, size, size);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.name = 'Building horizons';
  }

  bake(buildings: Iterable<Massing>): void {
    const { size, pixels } = this;
    const metres = this.span / size;
    const index = (v: number) => Math.max(0, Math.min(size, Math.round(v / metres + size / 2)));
    pixels.fill(0);
    // Blue stores the local roof height. Alpha is a short contact falloff
    // around the base. All height channels use two metres per byte.
    for (const box of buildings) {
      const x0 = index(box.minX), x1 = index(box.maxX);
      const z0 = index(box.minZ), z1 = index(box.maxZ);
      if (x1 <= x0 || z1 <= z0 || box.roofY < 2) continue;
      const roof = Math.min(255, Math.round(box.roofY / 2));
      for (let z = Math.max(0, z0 - 2); z < Math.min(size, z1 + 2); z++) {
        const dz = Math.max(z0 - z, 0, z - z1 + 1);
        for (let x = Math.max(0, x0 - 2); x < Math.min(size, x1 + 2); x++) {
          const offset = (z * size + x) * 4;
          const distance = Math.max(dz, x0 - x, x - x1 + 1);
          if (!distance) pixels[offset + 2] = Math.max(roof, pixels[offset + 2]);
          pixels[offset + 3] = Math.max(pixels[offset + 3], 255 - distance * 112);
        }
      }
    }

    // Keep one floating point horizon per ray. Rounding each step to bytes
    // would make long sunset shadows never decay on small streets.
    const slope = Math.tan((180 - SUN_BEARING) * Math.PI / 180);
    const step = Math.hypot(1, slope) * metres / 2;
    const noonDrop = step * Math.tan(HIGH_SUN * Math.PI / 180);
    const duskDrop = step * Math.tan(LOW_SUN * Math.PI / 180);
    const noon = new Float32Array(size + 1), dusk = new Float32Array(size + 1);
    for (let z = 0; z < size; z++) {
      const dx = Math.round(z * slope) - Math.round((z - 1) * slope);
      for (let x = 0; x < size; x++) {
        const offset = (z * size + x) * 4;
        const height = pixels[offset + 2];
        noon[x] = Math.max(height, noon[x + dx] - noonDrop);
        dusk[x] = Math.max(height, dusk[x + dx] - duskDrop);
        pixels[offset] = Math.round(noon[x]);
        pixels[offset + 1] = Math.round(dusk[x]);
      }
    }
    this.texture.needsUpdate = true;
  }
}

type Shader = Parameters<THREE.MeshStandardMaterial['onBeforeCompile']>[0];

export function shadeCitySurface(shader: Shader, map: CitySunMap, position: string,
  sun: {value: THREE.Vector3}, wetness: {value: number}, night: {value: number}) {
  shader.uniforms.citySunMap = { value: map.texture };
  shader.uniforms.citySpan = { value: map.span };
  shader.uniforms.citySun = sun;
  shader.uniforms.cityRain = wetness;
  shader.uniforms.cityNight = night;
  shader.fragmentShader = `
    uniform sampler2D citySunMap;
    uniform float citySpan, cityRain, cityNight;
    uniform vec3 citySun;
    vec4 cityBlock(vec2 xz) {
      vec2 uv = xz / citySpan + .5;
      return texture2D(citySunMap, uv) * (1. - step(.5,max(abs(uv.x-.5),abs(uv.y-.5))));
    }
  ` + shader.fragmentShader.replace('#include <lights_fragment_end>', `
    #include <lights_fragment_end>
    vec3 cityPoint = ${position};
    vec4 blockSun = cityBlock(cityPoint.xz);
    float ceilingY = 510. * mix(blockSun.g,blockSun.r,smoothstep(.29,.72,citySun.y));
    float shadow = smoothstep(1.1, 4.5, ceilingY-cityPoint.y);
    float lightLoss = shadow * (1.-.72*cityRain) * (1.-.8*cityNight);
    float cavity = blockSun.a * (1. - smoothstep(0.,5.,cityPoint.y));
    reflectedLight.directDiffuse *= 1. - .81 * lightLoss;
    reflectedLight.directSpecular *= 1. - .86 * lightLoss;
    reflectedLight.indirectDiffuse *= mix(vec3(1.),vec3(.63,.73,.87),lightLoss) * (1.-.43*cavity);
  `);
}
