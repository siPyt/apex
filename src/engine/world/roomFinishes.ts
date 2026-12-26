import * as THREE from 'three';
import type { FloorMap } from '../gameState';

interface Footprint {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
}

// Bake contact shadows from the actual walls and furniture when the room opens.
// The second channel is a seamless grain tile for the timber, plaster and carpet.
function roomTexture(parts: readonly Footprint[], w: number, d: number) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 2);
  let seed = 971;
  for (let i = 0; i < pixels.length; i += 2) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = 255;
    pixels[i + 1] = seed >>> 24;
  }
  const sx = size / (2 * w), sz = size / (2 * d);
  for (const p of parts) {
    if (p.h < 0.2 || p.y - p.h / 2 > 0.22) continue;
    const radius = Math.min(0.95, 0.32 + p.h * 0.24);
    const u = (p.x + w) * sx, v = (p.z + d) * sz;
    const du = (p.w / 2 + radius) * sx, dv = (p.d / 2 + radius) * sz;
    for (let y = Math.max(0, Math.floor(v - dv)); y < Math.min(size, v + dv); y++) {
      const dz = Math.max(0, Math.abs(y + 0.5 - v) / sz - p.d / 2);
      for (let x = Math.max(0, Math.floor(u - du)); x < Math.min(size, u + du); x++) {
        const dx = Math.max(0, Math.abs(x + 0.5 - u) / sx - p.w / 2);
        const shade = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz) / radius);
        const i = (y * size + x) * 2;
        pixels[i] = Math.min(pixels[i], 255 - 200 * shade * shade);
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Floor-local coordinates let every room share one instanced material. */
export function roomFinishes(parts: readonly Footprint[], map: FloorMap) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.72 });
  const texture = roomTexture(parts, map.halfWidth, map.halfDepth);
  material.addEventListener('dispose', () => texture.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFinish = { value: texture };
    shader.uniforms.uRoom = { value: new THREE.Vector3(map.halfWidth, map.halfDepth, map.bays) };
    shader.vertexShader = 'varying vec3 roomPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       roomPos = (instanceMatrix * vec4(position, 1.)).xyz;`,
    );
    shader.fragmentShader = `
      varying vec3 roomPos;
      uniform vec3 uRoom;
      uniform sampler2D uFinish;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 p = roomPos;
      vec2 roomUV = .5 + .5 * p.xz / uRoom.xy;
      float contact = texture2D(uFinish, roomUV).r;
      float nearFloor = 1. - smoothstep(.06, .66, p.y);
      float across = abs(p.x);
      float bay = fract(roomUV.y * uRoom.z);
      float pool = 1. - abs(bay * 2. - 1.);
      pool *= pool * (3. - 2. * pool);
      float hall = 1. - smoothstep(1.1, 2.4, across);
      float cove = smoothstep(2.5, 3.55, p.y);
      float windowLight = smoothstep(.45, 1., across / uRoom.x) * pool;
      float plaster = texture2D(uFinish, vec2(p.x + p.z, p.y + p.z) * .68).g;
      float surface = .88 + .22 * plaster;
      if (p.y < .012) {
        // Stagger board seams and vary the grain with the cut of each plank.
        vec2 board = vec2(p.x / 2.6, p.z / .23);
        board.x += floor(board.y) * .374;
        vec2 seam = abs(fract(board) - .5);
        vec2 aa = max(vec2(.001), fwidth(board));
        vec2 gap = smoothstep(.5 - aa, vec2(.5), seam) * min(vec2(1.), vec2(.004,.055) / aa);
        float plank = texture2D(uFinish, (floor(board) + .5) / 256.).g;
        float cut = texture2D(uFinish, board * vec2(.029,.074)).g;
        float grain = texture2D(uFinish, vec2(board.x * .09, board.y * .46 + cut * .03)).g;
        surface = (.45 + plank * .34 + cut * .16 + grain * .38) * (1. - .55 * max(gap.x, gap.y));
      } else if (p.y < .06) {
        float border = 1. - smoothstep(.01, .035, abs(across - 1.13));
        float pattern = abs(sin(p.z * 12.) + cos(p.x * 12.));
        surface *= .66 + .12 * pattern + border * hall;
      }
      // Pools below each ceiling fixture, dim corners and cooler light near the windows.
      vec3 bounce = vec3(.43,.43,.48) + vec3(.67,.52,.35) * pool * (.54 + hall * .37)
        + vec3(.45,.62,.8) * windowLight;
      float wallEdge = min(uRoom.x - across, uRoom.y - abs(p.z));
      bounce *= .68 + .32 * smoothstep(.0, .52, wallEdge + (1. - nearFloor) * .22);
      outgoingLight *= surface * bounce * mix(1., contact, nearFloor);
      outgoingLight += vec3(.40,.24,.09) * cove * pool * (.22 + .78 * hall);
      #include <opaque_fragment>
    `);
  };
  return material;
}
