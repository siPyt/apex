import * as THREE from 'three';

/**
 * Generates a high-frequency tiled micro-aggregate normal map so asphalt & concrete
 * show crisp stone grain even 1 meter from the camera.
 */
export function createMicroAsphaltNormalMap(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const h = new Float32Array(s * s);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < s * s; i++) {
    h[i] = nextRand();
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const idx = (y * s + x) * 4;
      const r = h[y * s + ((x + 1) % s)];
      const l = h[y * s + ((x - 1 + s) % s)];
      const b = h[((y + 1) % s) * s + x];
      const t = h[((y - 1 + s) % s) * s + x];
      const nx = (l - r) * 1.9;
      const ny = (t - b) * 1.9;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      img.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(320, 480);
  tex.anisotropy = 16;
  return tex;
}

/**
 * Generates a 2048x2048 Ultra-HD aligned 80m x 80m city block texture with warm Coral-Stone/Brick paver sidewalks,
 * beveled curbs, storm grates, manhole covers, tire wear tracks, crisp lane markings, and mirror-glossy rain puddles!
 */
export function createUltraHDCityGridPBR(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 2048;
  const halfRoadPx = 332; // Exact ~13m half-road out of 80m world block
  const sidewalkPx = 148; // ~5.8m generous pedestrian promenade sidewalk

  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = size;
  cAlbedo.height = size;
  const ctx = cAlbedo.getContext('2d')!;

  ctx.fillStyle = '#272836';
  ctx.fillRect(0, 0, size, size);

  // Warm Miami travertine / coral-stone paver sidewalk
  ctx.fillStyle = '#5c5b6e';
  ctx.fillRect(halfRoadPx, halfRoadPx, size - halfRoadPx * 2, size - halfRoadPx * 2);

  // Decorative pastel terrazzo outer sidewalk border band
  ctx.strokeStyle = '#736d82';
  ctx.lineWidth = 22;
  ctx.strokeRect(
    halfRoadPx + 18,
    halfRoadPx + 18,
    size - (halfRoadPx + 18) * 2,
    size - (halfRoadPx + 18) * 2,
  );

  // Crisp sidewalk paver expansion joints (human-scale ~1.1m x 1.1m slabs = 28px)
  ctx.strokeStyle = 'rgba(18, 20, 30, 0.36)';
  ctx.lineWidth = 2;
  for (let p = halfRoadPx; p <= size - halfRoadPx; p += 28) {
    ctx.beginPath();
    ctx.moveTo(p, halfRoadPx);
    ctx.lineTo(p, size - halfRoadPx);
    ctx.moveTo(halfRoadPx, p);
    ctx.lineTo(size - halfRoadPx, p);
    ctx.stroke();
  }

  // Inner building plaza foundation
  const padStart = halfRoadPx + sidewalkPx;
  ctx.fillStyle = '#262838';
  ctx.fillRect(padStart, padStart, size - padStart * 2, size - padStart * 2);

  // Rich dark wet sun-shower asphalt avenues
  ctx.fillStyle = '#10121a';
  ctx.fillRect(0, 0, size, halfRoadPx);
  ctx.fillRect(0, size - halfRoadPx, size, halfRoadPx);
  ctx.fillRect(0, 0, halfRoadPx, size);
  ctx.fillRect(size - halfRoadPx, 0, halfRoadPx, size);

  // Subtle glossy tire-wear tracks along traffic & curbside parking lanes
  ctx.fillStyle = 'rgba(4, 5, 9, 0.46)';
  for (const laneCenter of [84, 232, size - 232, size - 84]) {
    ctx.fillRect(0, laneCenter - 26, size, 16);
    ctx.fillRect(0, laneCenter + 10, size, 16);
    ctx.fillRect(laneCenter - 26, 0, 16, size);
    ctx.fillRect(laneCenter + 10, 0, 16, size);
  }

  // Fine stone aggregate speckle
  let rSeed = 99;
  const rand = () => {
    rSeed = (rSeed * 48271) % 2147483647;
    return (rSeed - 1) / 2147483646;
  };
  for (let i = 0; i < 18000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    if (x < halfRoadPx || x > size - halfRoadPx || y < halfRoadPx || y > size - halfRoadPx) {
      const v = 13 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Concrete gutter shadow + bright beveled concrete curb + Miami red/yellow no-parking corner paint
  ctx.strokeStyle = '#07080e';
  ctx.lineWidth = 14;
  ctx.strokeRect(
    halfRoadPx - 4,
    halfRoadPx - 4,
    size - halfRoadPx * 2 + 8,
    size - halfRoadPx * 2 + 8,
  );
  ctx.strokeStyle = '#8b90a6';
  ctx.lineWidth = 9;
  ctx.strokeRect(
    halfRoadPx + 3,
    halfRoadPx + 3,
    size - halfRoadPx * 2 - 6,
    size - halfRoadPx * 2 - 6,
  );

  // Curbside parallel-parking stall ticks
  ctx.strokeStyle = 'rgba(235, 242, 255, 0.45)';
  ctx.lineWidth = 3;
  for (let s = halfRoadPx + 96; s < size - halfRoadPx - 96; s += 165) {
    ctx.beginPath();
    // Top & bottom edges of block
    ctx.moveTo(s, halfRoadPx - 58);
    ctx.lineTo(s, halfRoadPx - 8);
    ctx.moveTo(s, size - halfRoadPx + 8);
    ctx.lineTo(s, size - halfRoadPx + 58);
    // Left & right edges of block
    ctx.moveTo(halfRoadPx - 58, s);
    ctx.lineTo(halfRoadPx - 8, s);
    ctx.moveTo(size - halfRoadPx + 8, s);
    ctx.lineTo(size - halfRoadPx + 58, s);
    ctx.stroke();
  }

  // Iron manhole covers & storm drain grates
  ctx.fillStyle = '#2a2d3a';
  for (const [mx, my] of [
    [160, 520],
    [1024, 160],
    [size - 160, 1420],
    [1420, size - 160],
  ]) {
    ctx.beginPath();
    ctx.arc(mx, my, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4d5268';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Double Yellow Center Lines
  ctx.strokeStyle = '#f8be2c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(halfRoadPx, 8);
  ctx.lineTo(size - halfRoadPx, 8);
  ctx.moveTo(halfRoadPx, size - 8);
  ctx.lineTo(size - halfRoadPx, size - 8);
  ctx.moveTo(8, halfRoadPx);
  ctx.lineTo(8, size - halfRoadPx);
  ctx.moveTo(size - 8, halfRoadPx);
  ctx.lineTo(size - 8, size - halfRoadPx);
  ctx.stroke();

  // Crisp White Dashed Lane Dividers
  ctx.strokeStyle = 'rgba(244, 249, 255, 0.82)';
  ctx.setLineDash([44, 36]);
  ctx.lineWidth = 5;
  const laneMid = Math.round(halfRoadPx * 0.52);
  ctx.beginPath();
  ctx.moveTo(halfRoadPx, laneMid);
  ctx.lineTo(size - halfRoadPx, laneMid);
  ctx.moveTo(halfRoadPx, size - laneMid);
  ctx.lineTo(size - halfRoadPx, size - laneMid);
  ctx.moveTo(laneMid, halfRoadPx);
  ctx.lineTo(laneMid, size - halfRoadPx);
  ctx.moveTo(size - laneMid, halfRoadPx);
  ctx.lineTo(size - laneMid, size - halfRoadPx);
  ctx.stroke();
  ctx.setLineDash([]);

  // High-DPI Zebra Crosswalks + Stop Bars
  ctx.fillStyle = 'rgba(245, 249, 255, 0.88)';
  for (let s = 32; s < halfRoadPx - 26; s += 42) {
    ctx.fillRect(halfRoadPx + 12, s, 56, 23);
    ctx.fillRect(halfRoadPx + 12, size - s - 23, 56, 23);
    ctx.fillRect(size - halfRoadPx - 68, s, 56, 23);
    ctx.fillRect(size - halfRoadPx - 68, size - s - 23, 56, 23);

    ctx.fillRect(s, halfRoadPx + 12, 23, 56);
    ctx.fillRect(size - s - 23, halfRoadPx + 12, 23, 56);
    ctx.fillRect(s, size - halfRoadPx - 68, 23, 56);
    ctx.fillRect(size - s - 23, size - halfRoadPx - 68, 23, 56);
  }

  // 2048x2048 Glare-Free Dielectric Asphalt + Localized Soft Rain-Puddle Roughness Map
  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rctx = cRough.getContext('2d')!;
  // Matte-natural dry asphalt base (#d4d4d4 => ~0.83 roughness, zero blinding solar glare!)
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, size, size);
  // Rough coral-stone paver sidewalk (#dedede => ~0.87 roughness)
  rctx.fillStyle = '#dedede';
  rctx.fillRect(halfRoadPx, halfRoadPx, size - halfRoadPx * 2, size - halfRoadPx * 2);

  // Subtle tire-track wear along avenues
  rctx.fillStyle = 'rgba(165, 165, 165, 0.35)';
  for (const laneCenter of [125, size - 125]) {
    rctx.fillRect(0, laneCenter - 44, size, 88);
    rctx.fillRect(laneCenter - 44, 0, 88, size);
  }

  // 36 Localized Soft Post-Rain Puddles (#343434-#444444 => roughness ~0.22-0.28, soft reflection without mirror glare!)
  for (let p = 0; p < 36; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rad = 45 + rand() * 135;
    const g = rctx.createRadialGradient(px, py, 8, px, py, rad);
    g.addColorStop(0, '#343434');
    g.addColorStop(0.55, '#464646');
    g.addColorStop(0.85, '#8c8c8c');
    g.addColorStop(1, 'rgba(212,212,212,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlbedo);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = 16;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = 16;

  return { albedo, roughness };
}

/**
 * World-Space 80m City Grid + Photographic 2K PolyHaven Asphalt PBR Material.
 * Pure dielectric asphalt (`metalness: 0.0`, `roughness: 0.82`, `clearcoat: 0.10`, `envMapIntensity: 0.55`)
 * eliminating harsh solar pavement glare while retaining crisp aggregate & soft localized rain puddles.
 */
export function createWorldSpaceRoadMaterial(texLoader: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const asphaltDiff = texLoader.load('/assets/textures/asphalt_diff_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
  });
  const asphaltNor = texLoader.load('/assets/textures/asphalt_nor_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
  });
  const asphaltRough = texLoader.load('/assets/textures/asphalt_rough_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
  });

  const { albedo: roadOverlay, roughness: puddleRoughness } = createUltraHDCityGridPBR();

  const mat = new THREE.MeshPhysicalMaterial({
    map: asphaltDiff,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: asphaltRough,
    roughness: 0.82,
    metalness: 0.0,
    clearcoat: 0.10,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.55,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGridOverlay = { value: roadOverlay };
    shader.uniforms.uPuddleRoughness = { value: puddleRoughness };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWorldRoadXZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpRoad = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpRoad = instanceMatrix * wpRoad;
         #endif
         wpRoad = modelMatrix * wpRoad;
         vWorldRoadXZ = wpRoad.xz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uGridOverlay;
         uniform sampler2D uPuddleRoughness;
         varying vec2 vWorldRoadXZ;
        `,
      )
      .replace(
        '#include <map_fragment>',
        `vec4 sampledAsphalt = texture2D(map, vWorldRoadXZ / 10.0);
         diffuseColor *= sampledAsphalt;
         vec2 gridUv = vWorldRoadXZ / 80.0;
         vec4 gridSample = texture2D(uGridOverlay, gridUv);
         float luma = dot(gridSample.rgb, vec3(0.299, 0.587, 0.114));
         // Rich dark dielectric asphalt in road lanes + crisp yellow/white markings & coral-stone sidewalks
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.70, gridSample.rgb, smoothstep(0.12, 0.26, luma));
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
         float microR = texture2D(roughnessMap, vWorldRoadXZ / 10.0).g;
         float puddleR = texture2D(uPuddleRoughness, vWorldRoadXZ / 80.0).g;
         roughnessFactor = clamp(mix(puddleR, max(0.72, microR), 0.35), 0.24, 0.94);
        `,
      );
  };

  return mat;
}

/**
 * Curtain-Wall Glass Skyscraper PBR Material with:
 * - Exact 3.8m metric story heights (never stretches regardless of tower height!)
 * - Ground-floor human-scale 4.4m retail/hotel lobby glass & 2.35m glowing double-doors!
 * - Pseudo-3D parallax office, luxury sunset suite, and Vice neon lounge interiors!
 */
export function createUltraHDGlassTowerMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.07,
    metalness: 0.84,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPosGlass;\nvarying vec3 vWorldNormGlass;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpGlass = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpGlass = instanceMatrix * wpGlass;
         #endif
         wpGlass = modelMatrix * wpGlass;
         vWorldPosGlass = wpGlass.xyz;
         mat3 nMat = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMat = nMat * mat3(instanceMatrix);
         #endif
         vWorldNormGlass = normalize(nMat * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPosGlass;
         varying vec3 vWorldNormGlass;
         float hash21G(vec2 p) {
           p = fract(p * vec2(123.34, 456.21));
           p += dot(p, p + 45.32);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         if (abs(vWorldNormGlass.y) > 0.7) {
           diffuseColor.rgb = vec3(0.13, 0.15, 0.20);
         } else if (vWorldPosGlass.y < 4.4) {
           // Human-scale ground-floor lobby & 2.35m entrance doors!
           float hCoord = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
           float bay = fract(hCoord / 3.2);
           float isPillar = step(bay, 0.11) + step(0.89, bay);
           float isTransom = step(2.38, vWorldPosGlass.y) * step(vWorldPosGlass.y, 2.58);
           float isTopLint = step(4.05, vWorldPosGlass.y);
           float isDoorLeaf = step(abs(bay - 0.5), 0.025) * step(vWorldPosGlass.y, 2.38);
           float frame = clamp(isPillar + isTransom + isTopLint + isDoorLeaf, 0.0, 1.0);
           vec3 lobbyWarm = mix(vec3(1.0, 0.82, 0.55), vec3(0.45, 0.28, 0.16), vWorldPosGlass.y / 4.4);
           diffuseColor.rgb = mix(lobbyWarm, vec3(0.09, 0.11, 0.16), frame);
         } else {
           float horizCoord = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
           vec2 cellUv = vec2(horizCoord / 2.6, vWorldPosGlass.y / 3.75);
           vec2 cellId = floor(cellUv);
           vec2 fUv = fract(cellUv);

           float isMullion = step(fUv.x, 0.075) + step(0.925, fUv.x);
           float isSpandrel = step(fUv.y, 0.17) + step(0.91, fUv.y);
           float frameMask = clamp(isMullion + isSpandrel, 0.0, 1.0);

           vec3 viewRay = normalize(vWorldPosGlass - cameraPosition);
           vec2 parallaxUv = clamp(fUv + viewRay.xy * 0.14, 0.0, 1.0);
           float roomSeed = hash21G(cellId + floor(vWorldPosGlass.xz * 0.0125));

           vec3 unlitGlass = diffuseColor.rgb * vec3(0.06, 0.11, 0.18);
           vec3 roomCol = unlitGlass;
           if (roomSeed > 0.42) {
             vec3 warmGold   = mix(vec3(1.0, 0.83, 0.54), vec3(0.35, 0.21, 0.10), 1.0 - parallaxUv.y);
             vec3 peachSuite = mix(vec3(1.0, 0.64, 0.48), vec3(0.30, 0.12, 0.14), 1.0 - parallaxUv.y);
             vec3 cyanSuite  = mix(vec3(0.18, 0.92, 0.98), vec3(0.04, 0.18, 0.28), 1.0 - parallaxUv.y);
             vec3 neonLounge = mix(vec3(1.0, 0.24, 0.62), vec3(0.24, 0.05, 0.22), 1.0 - parallaxUv.y);
             roomCol = roomSeed > 0.93 ? neonLounge : (roomSeed > 0.84 ? cyanSuite : (roomSeed > 0.68 ? peachSuite : warmGold));
             roomCol *= 0.82 + 0.18 * sin(parallaxUv.y * 40.0);
           }

           vec3 frameCol = diffuseColor.rgb * vec3(0.14, 0.17, 0.23);
           diffuseColor.rgb = mix(roomCol, frameCol, frameMask);
         }
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormGlass.y) < 0.7) {
           if (vWorldPosGlass.y < 4.0) {
             totalEmissiveRadiance += diffuseColor.rgb * 0.75;
           } else {
             float horizCoordE = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
             vec2 cellUvE = vec2(horizCoordE / 2.6, vWorldPosGlass.y / 3.75);
             vec2 cellIdE = floor(cellUvE);
             vec2 fUvE = fract(cellUvE);
             float frameMaskE = clamp(step(fUvE.x, 0.075) + step(0.925, fUvE.x) + step(fUvE.y, 0.17) + step(0.91, fUvE.y), 0.0, 1.0);
             float roomSeedE = hash21G(cellIdE + floor(vWorldPosGlass.xz * 0.0125));
             if (roomSeedE > 0.42 && frameMaskE < 0.5) {
               totalEmissiveRadiance += diffuseColor.rgb * 0.88;
             }
           }
         }
        `,
      );
  };

  return mat;
}

/**
 * Pastel Art-Deco Boutique Hotel, Little Havana Storefront & Star Island Villa Stucco Shader!
 * Respects `instanceColor` (mint, flamingo pink, coral peach, sky aqua, cream, lavender) while carving
 * human-scale 3.5m stories, horizontal Art-Deco "eyebrow" sun ledges, 2.3m ground-floor doors, and warm lit hotel windows!
 */
export function createArtDecoStuccoMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.06,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPosDeco;\nvarying vec3 vWorldNormDeco;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpDeco = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpDeco = instanceMatrix * wpDeco;
         #endif
         wpDeco = modelMatrix * wpDeco;
         vWorldPosDeco = wpDeco.xyz;
         mat3 nMatD = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMatD = nMatD * mat3(instanceMatrix);
         #endif
         vWorldNormDeco = normalize(nMatD * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPosDeco;
         varying vec3 vWorldNormDeco;
         float hash21D(vec2 p) {
           p = fract(p * vec2(234.17, 567.89));
           p += dot(p, p + 33.71);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 stuccoCol = diffuseColor.rgb;
         if (abs(vWorldNormDeco.y) > 0.7) {
           // Bright white-terrazzo Art-Deco roof deck
           diffuseColor.rgb = mix(stuccoCol, vec3(0.88, 0.87, 0.85), 0.65);
         } else if (vWorldPosDeco.y < 3.6) {
           // Human-scale 3.6m ground floor with 2.35m pastel doors & boutique windows
           float hX = abs(vWorldNormDeco.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
           float bay = fract(hX / 3.4);
           float inOpening = step(0.18, bay) * step(bay, 0.82) * step(vWorldPosDeco.y, 2.35);
           vec3 cafeGlow = mix(vec3(1.0, 0.86, 0.62), vec3(0.52, 0.30, 0.22), vWorldPosDeco.y / 2.35);
           // White Art-Deco frieze band at y = 3.2..3.55m
           float frieze = step(3.2, vWorldPosDeco.y);
           vec3 baseWall = mix(stuccoCol, vec3(0.97, 0.96, 0.94), frieze * 0.65);
           diffuseColor.rgb = mix(baseWall, cafeGlow, inOpening);
         } else {
           // Upper 3.4m hotel/apartment stories with crisp white Art-Deco eyebrow ledges!
           float hX = abs(vWorldNormDeco.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
           vec2 winUv = vec2(hX / 2.9, (vWorldPosDeco.y - 3.6) / 3.4);
           vec2 winId = floor(winUv);
           vec2 f = fract(winUv);

           float eyebrow = step(0.76, f.y) * step(f.y, 0.85) * step(0.08, f.x) * step(f.x, 0.92);
           float winPane = step(0.20, f.x) * step(f.x, 0.80) * step(0.22, f.y) * step(f.y, 0.74);
           float mullion = winPane * (step(abs(f.x - 0.5), 0.03) + step(abs(f.y - 0.48), 0.03));

           float rSeed = hash21D(winId + floor(vWorldPosDeco.xz * 0.02));
           vec3 glassCol = rSeed > 0.38
             ? (rSeed > 0.86 ? vec3(0.98, 0.46, 0.72) : vec3(1.0, 0.85, 0.58))
             : vec3(0.10, 0.16, 0.24);

           vec3 wallWithEyebrow = mix(stuccoCol, vec3(0.98, 0.98, 0.97), eyebrow * 0.85);
           vec3 finalPane = mix(glassCol, vec3(0.92, 0.93, 0.95), clamp(mullion, 0.0, 1.0));
           diffuseColor.rgb = mix(wallWithEyebrow, finalPane, winPane);
         }
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormDeco.y) < 0.7) {
           float hXE = abs(vWorldNormDeco.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
           if (vWorldPosDeco.y < 2.35) {
             float bayE = fract(hXE / 3.4);
             if (bayE > 0.18 && bayE < 0.82) {
               totalEmissiveRadiance += vec3(0.55, 0.42, 0.26);
             }
           } else if (vWorldPosDeco.y >= 3.6) {
             vec2 winUvE = vec2(hXE / 2.9, (vWorldPosDeco.y - 3.6) / 3.4);
             vec2 winIdE = floor(winUvE);
             vec2 fE = fract(winUvE);
             float winPaneE = step(0.20, fE.x) * step(fE.x, 0.80) * step(0.22, fE.y) * step(fE.y, 0.74);
             float rSeedE = hash21D(winIdE + floor(vWorldPosDeco.xz * 0.02));
             if (winPaneE > 0.5 && rSeedE > 0.38) {
               totalEmissiveRadiance += diffuseColor.rgb * 0.62;
             }
           }
         }
        `,
      );
  };

  return mat;
}

/**
 * Human-scale 1–2 story Leonida Suburban House Wall Shader (doors at 2.1m, shuttered cottage windows, pastel stucco).
 */
export function createSuburbanHouseMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.04,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPosSub;\nvarying vec3 vWorldNormSub;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpSub = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpSub = instanceMatrix * wpSub;
         #endif
         wpSub = modelMatrix * wpSub;
         vWorldPosSub = wpSub.xyz;
         mat3 nMatS = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMatS = nMatS * mat3(instanceMatrix);
         #endif
         vWorldNormSub = normalize(nMatS * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPosSub;
         varying vec3 vWorldNormSub;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         if (abs(vWorldNormSub.y) < 0.7) {
           float hx = abs(vWorldNormSub.x) > 0.5 ? vWorldPosSub.z : vWorldPosSub.x;
           float cellX = fract(hx / 3.1);
           float styY = mod(vWorldPosSub.y, 3.2);
           float isWin = step(0.26, cellX) * step(cellX, 0.74) * step(0.95, styY) * step(styY, 2.15);
           float isTrim = step(0.22, cellX) * step(cellX, 0.78) * step(0.88, styY) * step(styY, 2.22) - isWin;
           vec3 warmLamp = vec3(0.98, 0.84, 0.55);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.95, 0.93), clamp(isTrim, 0.0, 1.0));
           diffuseColor.rgb = mix(diffuseColor.rgb, warmLamp, isWin * 0.85);
         }
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormSub.y) < 0.7) {
           float hxE = abs(vWorldNormSub.x) > 0.5 ? vWorldPosSub.z : vWorldPosSub.x;
           float cellXE = fract(hxE / 3.1);
           float styYE = mod(vWorldPosSub.y, 3.2);
           if (cellXE > 0.26 && cellXE < 0.74 && styYE > 0.95 && styYE < 2.15) {
             totalEmissiveRadiance += vec3(0.42, 0.32, 0.16);
           }
         }
        `,
      );
  };

  return mat;
}

/**
 * Corrugated ISO Shipping Container Steel Material (supports `instanceColor` for Maersk blue, rust red, evergreen, gold).
 */
export function createCorrugatedContainerMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.52,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosCont;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpC = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpC = instanceMatrix * wpC;
         #endif
         wpC = modelMatrix * wpC;
         vWorldPosCont = wpC.xyz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosCont;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float rib = 0.84 + 0.16 * sin((vWorldPosCont.x + vWorldPosCont.z) * 22.0);
         float seam = step(fract(vWorldPosCont.y / 2.6), 0.06) + step(0.94, fract(vWorldPosCont.y / 2.6));
         diffuseColor.rgb *= mix(rib, 0.62, clamp(seam, 0.0, 1.0));
        `,
      );
  };

  return mat;
}

/**
 * 1-Draw-Call GPU Billboarded Volumetric Cloud Material for `THREE.InstancedMesh`!
 * Replaces 220+ individual `THREE.Sprite` draw calls with a single instanced draw call
 * supporting per-instance golden-peach, coral-rose, and twilight-violet cloud colors.
 */
export function createBillboardCloudMaterial(): THREE.MeshBasicMaterial {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  // Multi-lobe soft cumulus puff alpha & warm core shading
  ctx.clearRect(0, 0, s, s);
  const lobes = [
    [128, 134, 118, 0.58],
    [92, 142, 78, 0.42],
    [166, 140, 82, 0.42],
    [128, 104, 84, 0.46],
  ];
  for (const [lx, ly, lr, alpha] of lobes) {
    const grad = ctx.createRadialGradient(lx, ly - lr * 0.12, 6, lx, ly, lr);
    grad.addColorStop(0, `rgba(255, 248, 242, ${alpha})`);
    grad.addColorStop(0.48, `rgba(246, 212, 218, ${alpha * 0.55})`);
    grad.addColorStop(0.82, `rgba(175, 132, 178, ${alpha * 0.16})`);
    grad.addColorStop(1, 'rgba(90, 60, 120, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
       #ifdef USE_INSTANCING
         vec3 cloudWorldCenter = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
         float cloudSX = length(instanceMatrix[0].xyz);
         float cloudSY = length(instanceMatrix[1].xyz);
         mvPosition = viewMatrix * vec4(cloudWorldCenter, 1.0);
         mvPosition.xy += transformed.xy * vec2(cloudSX, cloudSY);
       #else
         mvPosition = modelViewMatrix * mvPosition;
       #endif
       gl_Position = projectionMatrix * mvPosition;
      `,
    );
  };

  return mat;
}

/**
 * Soft additive light-pool decal material for wet-asphalt sodium streetlamp & neon hotel reflections.
 */
export function createLightPoolDecalMaterial(): THREE.MeshBasicMaterial {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  g.addColorStop(0.38, 'rgba(255, 255, 255, 0.18)');
  g.addColorStop(0.75, 'rgba(255, 255, 255, 0.05)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export function createNeonSignMaterial(
  text: string,
  borderHex: string,
  textHex: string,
  bgHex = '#090714',
): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.font = 'bold 96px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = textHex;
  ctx.shadowBlur = 30;
  ctx.fillStyle = textHex;
  ctx.fillText(text, 512, 132);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
}

/**
 * Interstate Highway Reflective Green Overhead Exit Sign Material (FDOT / Leonida Turnpike style!).
 */
export function createHighwaySignMaterial(
  routeBadge: string,
  headline: string,
  subline: string,
): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 320;
  const ctx = c.getContext('2d')!;

  // Reflective FDOT Interstate green
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 1024, 320);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 12;
  ctx.strokeRect(14, 14, 996, 292);

  // Interstate shield badge
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(46, 56, 150, 120);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(46, 56, 150, 34);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeRect(46, 56, 150, 120);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(routeBadge, 121, 142);

  ctx.textAlign = 'left';
  ctx.font = 'bold 72px sans-serif';
  ctx.fillText(headline, 232, 132);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 46px sans-serif';
  ctx.fillText(subline, 232, 228);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;

  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0x064e3b),
    emissiveMap: tex,
    emissiveIntensity: 0.45,
    roughness: 0.32,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
}
