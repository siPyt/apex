import * as THREE from 'three';

export function isMobileTouchGpu(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const mobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent ?? '');
  return coarse || mobileUa;
}

export const PREFERRED_TEXTURE_ANISOTROPY = isMobileTouchGpu() ? 2 : 16;

interface SharedDetailTextures {
  diff: THREE.Texture;
  nor: THREE.Texture;
  rough: THREE.Texture;
}

let cachedDetailTextures: SharedDetailTextures | null = null;

/**
 * Loads and caches the 2K PolyHaven stone/aggregate diffuse, normal, and roughness maps once
 * so roads, concrete sidewalks, stucco facades, limestone podiums, and highway pillars share GPU memory.
 */
export function getSharedDetailMaps(texLoader?: THREE.TextureLoader): SharedDetailTextures {
  if (cachedDetailTextures) return cachedDetailTextures;
  const loader = texLoader ?? new THREE.TextureLoader();

  const diff = loader.load('/assets/textures/asphalt_diff_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  });
  diff.wrapS = THREE.RepeatWrapping;
  diff.wrapT = THREE.RepeatWrapping;
  diff.colorSpace = THREE.SRGBColorSpace;

  const nor = loader.load('/assets/textures/asphalt_nor_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  });
  nor.wrapS = THREE.RepeatWrapping;
  nor.wrapT = THREE.RepeatWrapping;

  const rough = loader.load('/assets/textures/asphalt_rough_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  });
  rough.wrapS = THREE.RepeatWrapping;
  rough.wrapT = THREE.RepeatWrapping;

  cachedDetailTextures = { diff, nor, rough };
  return cachedDetailTextures;
}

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
  tex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;
  return tex;
}

/**
 * Generates an aligned 80m x 80m South-Florida city block texture (2048x2048 on desktop, 1024x1024 on mobile/tablet
 * to save 24 MB of RGBA canvas/mipmap VRAM while keeping identical coordinate proportions):
 * - Natural weathered warm Florida concrete/limestone sidewalks (#8a8780 / #7d7a74) with per-slab variation
 * - Dark ambient-occlusion grime along storm gutters, curbs, and building foundation perimeters
 * - Weathered thermoplastic FDOT lane lines, continental crosswalks with tire-wear tracks, manholes & storm grates
 */
export function createUltraHDCityGridPBR(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 2048;
  const backingScale = isMobileTouchGpu() ? 0.5 : 1.0;
  const backingSize = Math.round(size * backingScale);
  const halfRoadPx = 332; // Exact ~12.97m half-road out of 80m world block
  const sidewalkPx = 148; // ~5.78m pedestrian concrete promenade sidewalk
  const padStart = halfRoadPx + sidewalkPx; // 480px (~18.75m)

  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = backingSize;
  cAlbedo.height = backingSize;
  const ctx = cAlbedo.getContext('2d')!;
  if (backingScale !== 1.0 && typeof ctx.scale === 'function') {
    ctx.scale(backingScale, backingScale);
  }

  let rSeed = 99;
  const rand = () => {
    rSeed = (rSeed * 48271) % 2147483647;
    return (rSeed - 1) / 2147483646;
  };

  // 1. Base sun-baked charcoal asphalt roadbed
  ctx.fillStyle = '#1b1c1f';
  ctx.fillRect(0, 0, size, size);

  // 2. Gritty weathered Florida poured-concrete sidewalk (#6c6963) with crisp expansion joints & grime
  ctx.fillStyle = '#6c6963';
  ctx.fillRect(halfRoadPx, halfRoadPx, size - halfRoadPx * 2, size - halfRoadPx * 2);

  // Individual poured-concrete slab tonal variation (~1.09m x 1.09m = 28px slabs)
  const slabPx = 28;
  for (let sy = halfRoadPx; sy < size - halfRoadPx; sy += slabPx) {
    for (let sx = halfRoadPx; sx < size - halfRoadPx; sx += slabPx) {
      const inPlaza =
        sx >= padStart && sx < size - padStart && sy >= padStart && sy < size - padStart;
      if (inPlaza) continue;
      const delta = Math.round((rand() - 0.5) * 18);
      const r = Math.min(255, Math.max(0, 108 + delta));
      const g = Math.min(255, Math.max(0, 105 + delta));
      const b = Math.min(255, Math.max(0, 99 + delta - 1));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(sx, sy, slabPx, slabPx);
    }
  }

  // Subtle warm coral-travertine curbside border band (natural stone, zero purple!)
  ctx.strokeStyle = '#7d7971';
  ctx.lineWidth = 22;
  ctx.strokeRect(
    halfRoadPx + 18,
    halfRoadPx + 18,
    size - (halfRoadPx + 18) * 2,
    size - (halfRoadPx + 18) * 2,
  );

  // Crisp concrete sidewalk expansion joints
  ctx.strokeStyle = 'rgba(32, 30, 27, 0.44)';
  ctx.lineWidth = 2;
  for (let p = halfRoadPx; p <= size - halfRoadPx; p += slabPx) {
    ctx.beginPath();
    ctx.moveTo(p, halfRoadPx);
    ctx.lineTo(p, size - halfRoadPx);
    ctx.moveTo(halfRoadPx, p);
    ctx.lineTo(size - halfRoadPx, p);
    ctx.stroke();
  }

  // 3. Inner building plaza foundation (honed architectural warm limestone/concrete #75726b)
  ctx.fillStyle = '#75726b';
  ctx.fillRect(padStart, padStart, size - padStart * 2, size - padStart * 2);

  // Architectural 2.2m plaza stone joints & subtle block variation
  for (let py = padStart; py < size - padStart; py += 56) {
    for (let px = padStart; px < size - padStart; px += 56) {
      const d = Math.round((rand() - 0.5) * 10);
      ctx.fillStyle = `rgb(${117 + d},${114 + d},${107 + d})`;
      ctx.fillRect(px, py, 56, 56);
    }
  }
  ctx.strokeStyle = 'rgba(34, 32, 29, 0.32)';
  ctx.lineWidth = 2;
  for (let p = padStart; p <= size - padStart; p += 56) {
    ctx.beginPath();
    ctx.moveTo(p, padStart);
    ctx.lineTo(p, size - padStart);
    ctx.moveTo(padStart, p);
    ctx.lineTo(size - padStart, p);
    ctx.stroke();
  }

  // Dark Ambient-Occlusion grime ring around building foundation perimeter (grounds buildings onto plazas/sidewalks!)
  for (let ring = 0; ring < 10; ring++) {
    const off = ring * 5 - 18;
    const alpha = (1 - ring / 10) * 0.16;
    ctx.strokeStyle = `rgba(14, 13, 12, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(
      padStart + off,
      padStart + off,
      size - (padStart + off) * 2,
      size - (padStart + off) * 2,
    );
  }

  // 4. Asphalt Avenues & Intersections
  ctx.fillStyle = '#18191c';
  ctx.fillRect(0, 0, size, halfRoadPx);
  ctx.fillRect(0, size - halfRoadPx, size, halfRoadPx);
  ctx.fillRect(0, 0, halfRoadPx, size);
  ctx.fillRect(size - halfRoadPx, 0, halfRoadPx, size);

  // Dark oil-drip center streak & tire-wear tracks along traffic lanes
  ctx.fillStyle = 'rgba(6, 7, 9, 0.44)';
  for (const laneCenter of [84, 232, size - 232, size - 84]) {
    ctx.fillRect(0, laneCenter - 26, size, 16);
    ctx.fillRect(0, laneCenter + 10, size, 16);
    ctx.fillRect(laneCenter - 26, 0, 16, size);
    ctx.fillRect(laneCenter + 10, 0, 16, size);
    // Subtle dark oil drip down center of lane
    ctx.fillStyle = 'rgba(5, 5, 7, 0.28)';
    ctx.fillRect(0, laneCenter - 4, size, 8);
    ctx.fillRect(laneCenter - 4, 0, 8, size);
    ctx.fillStyle = 'rgba(6, 7, 9, 0.44)';
  }

  // Stormwater gutter grime + beveled concrete curb + FDOT yellow corner no-parking curb paint
  for (let g = 0; g < 6; g++) {
    const expand = g * 6;
    const a = (1 - g / 6) * 0.24;
    ctx.strokeStyle = `rgba(8, 8, 10, ${a.toFixed(3)})`;
    ctx.lineWidth = 7;
    ctx.strokeRect(
      halfRoadPx - expand,
      halfRoadPx - expand,
      size - (halfRoadPx - expand) * 2,
      size - (halfRoadPx - expand) * 2,
    );
  }
  // Inner sidewalk curb-edge grime AO
  ctx.strokeStyle = 'rgba(24, 22, 19, 0.28)';
  ctx.lineWidth = 14;
  ctx.strokeRect(
    halfRoadPx + 9,
    halfRoadPx + 9,
    size - (halfRoadPx + 9) * 2,
    size - (halfRoadPx + 9) * 2,
  );
  // Crisp sun-bleached concrete curb lip
  ctx.strokeStyle = '#a49f95';
  ctx.lineWidth = 8;
  ctx.strokeRect(
    halfRoadPx + 2,
    halfRoadPx + 2,
    size - halfRoadPx * 2 - 4,
    size - halfRoadPx * 2 - 4,
  );

  // Curbside parallel-parking stall ticks
  ctx.strokeStyle = 'rgba(226, 228, 232, 0.46)';
  ctx.lineWidth = 3;
  for (let s = halfRoadPx + 96; s < size - halfRoadPx - 96; s += 165) {
    ctx.beginPath();
    ctx.moveTo(s, halfRoadPx - 54);
    ctx.lineTo(s, halfRoadPx - 10);
    ctx.moveTo(s, size - halfRoadPx + 10);
    ctx.lineTo(s, size - halfRoadPx + 54);
    ctx.moveTo(halfRoadPx - 54, s);
    ctx.lineTo(halfRoadPx - 10, s);
    ctx.moveTo(size - halfRoadPx + 10, s);
    ctx.lineTo(size - halfRoadPx + 54, s);
    ctx.stroke();
  }

  // Crisp dual-frequency dark charcoal asphalt + analytical markings in createWorldSpaceRoadMaterial
  // (keep fallback baked overlay subtle & clean for distant mipmaps without washing out asphalt!)
  ctx.fillStyle = '#d9a528';
  ctx.lineWidth = 4;
  for (const off of [5, 12]) {
    ctx.beginPath();
    ctx.moveTo(halfRoadPx, off);
    ctx.lineTo(size - halfRoadPx, off);
    ctx.moveTo(halfRoadPx, size - off);
    ctx.lineTo(size - halfRoadPx, size - off);
    ctx.moveTo(off, halfRoadPx);
    ctx.lineTo(off, size - halfRoadPx);
    ctx.moveTo(size - off, halfRoadPx);
    ctx.lineTo(size - off, size - halfRoadPx);
    ctx.stroke();
  }

  // Subtle manhole & storm grate shadows (sharp vector detail added per-pixel in shader)
  for (const [mx, my] of [
    [160, 520],
    [1024, 160],
    [size - 160, 1420],
    [1420, size - 160],
  ]) {
    ctx.fillStyle = '#252628';
    ctx.beginPath();
    ctx.arc(mx, my, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#484a4e';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Dielectric Asphalt & Concrete Roughness Map (scaled cleanly on mobile/tablet to save VRAM)
  const cRough = document.createElement('canvas');
  cRough.width = backingSize;
  cRough.height = backingSize;
  const rctx = cRough.getContext('2d')!;
  if (backingScale !== 1.0 && typeof rctx.scale === 'function') {
    rctx.scale(backingScale, backingScale);
  }
  rctx.fillStyle = '#d6d6d6';
  rctx.fillRect(0, 0, size, size);
  // Matte weathered concrete sidewalk (#e4e4e4 => ~0.89 roughness)
  rctx.fillStyle = '#e4e4e4';
  rctx.fillRect(halfRoadPx, halfRoadPx, size - halfRoadPx * 2, size - halfRoadPx * 2);

  // Slightly smoother polished wheel tracks on asphalt
  rctx.fillStyle = 'rgba(170, 170, 170, 0.32)';
  for (const laneCenter of [125, size - 125]) {
    rctx.fillRect(0, laneCenter - 44, size, 88);
    rctx.fillRect(laneCenter - 44, 0, 88, size);
  }

  // Localized damp post-rain asphalt puddles along curbs/roads
  for (let p = 0; p < 28; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rad = 40 + rand() * 115;
    const g = rctx.createRadialGradient(px, py, 6, px, py, rad);
    g.addColorStop(0, '#2c2c2c');
    g.addColorStop(0.55, '#484848');
    g.addColorStop(0.85, '#969696');
    g.addColorStop(1, 'rgba(214,214,214,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlbedo);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;

  return { albedo, roughness };
}

const sharedRoadWetnessUniform = { value: 0.28 };
export const sharedWorldTimeUniform = { value: 0.0 };
export const sharedWindStrengthUniform = { value: 0.72 };
export const sharedCityNightGlowUniform = { value: 0.48 };
export const sharedSunDirectionUniform = {
  value: new THREE.Vector3(0.58, 0.48, -0.65).normalize(),
};

/** Adjusts global street wetness (0 = dry afternoon, 0.28 = coastal dusk, 0.96 = rain-slick storm mirror). */
export function setWorldRoadWetness(wetness: number): void {
  sharedRoadWetnessUniform.value = THREE.MathUtils.clamp(wetness, 0, 1);
}

/** Updates continuous world shader clock for rain ripples, ocean surf, and foliage breeze. */
export function setWorldShaderTime(seconds: number): void {
  sharedWorldTimeUniform.value = seconds;
}

/** Scales coastal breeze & storm wind amplitude across palm fronds and park canopies. */
export function setWorldWindStrength(strength: number): void {
  sharedWindStrengthUniform.value = THREE.MathUtils.clamp(strength, 0.2, 2.5);
}

/** Adjusts dusk/rain/night city streetlamp, volumetric cone, and wet-asphalt light-pool glow (0..1). */
export function setWorldCityNightGlow(glow: number): void {
  sharedCityNightGlowUniform.value = THREE.MathUtils.clamp(glow, 0, 1);
}

/** Updates normalized world-space sun direction for ocean subsurface scatter, cloud silver-linings & speculars. */
export function setWorldSunDirection(dir: THREE.Vector3): void {
  if (dir.lengthSq() > 1e-6) {
    sharedSunDirectionUniform.value.copy(dir).normalize();
  }
}

/**
 * World-Space 80m City Grid + Dual-Scale Photographic 2K PolyHaven PBR Material.
 * Preserves crisp photographic stone/concrete grain AND world-space normal bump across ALL roads,
 * curbs, sidewalks, and building plazas with gutter & perimeter Ambient Occlusion!
 */
export function createWorldSpaceRoadMaterial(texLoader: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: asphaltDiff, nor: asphaltNor, rough: asphaltRough } = getSharedDetailMaps(texLoader);
  const { albedo: roadOverlay, roughness: puddleRoughness } = createUltraHDCityGridPBR();

  const mat = new THREE.MeshPhysicalMaterial({
    map: asphaltDiff,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(1.42, 1.42),
    roughnessMap: asphaltRough,
    roughness: 0.88,
    metalness: 0.0,
    clearcoat: isMobileTouchGpu() ? 0 : 0.06,
    clearcoatRoughness: 0.42,
    envMapIntensity: 1.08,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGridOverlay = { value: roadOverlay };
    shader.uniforms.uPuddleRoughness = { value: puddleRoughness };
    shader.uniforms.uRoadWetness = sharedRoadWetnessUniform;
    shader.uniforms.uWorldTime = sharedWorldTimeUniform;
    shader.uniforms.uCityNightGlow = sharedCityNightGlowUniform;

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
         uniform float uRoadWetness;
         uniform float uWorldTime;
         uniform float uCityNightGlow;
         varying vec2 vWorldRoadXZ;
         float gRoadPoolMask = 0.0;
         float gRoadTireWear = 0.0;
         float roadHash21(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.23);
           return fract(p.x * p.y);
         }
         float roadNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(roadHash21(i), roadHash21(i + vec2(1.0, 0.0)), f.x),
             mix(roadHash21(i + vec2(0.0, 1.0)), roadHash21(i + vec2(1.0, 1.0)), f.x),
             f.y
           );
         }
         float computeRainPoolMask(vec2 wp, float gutterProx) {
           float w = sin(wp.x * 0.13 + cos(wp.y * 0.11) * 1.6) * cos(wp.y * 0.15 - sin(wp.x * 0.09) * 1.4);
           float w2 = sin(wp.x * 0.37 - wp.y * 0.31) * 0.35;
           return smoothstep(0.28, 0.68, w * 0.5 + 0.5 + w2 + gutterProx * 0.28);
         }
         float aaBoxMask(vec2 p, vec2 c, vec2 halfSize) {
           vec2 d = abs(p - c) - halfSize;
           float dist = max(d.x, d.y);
           float aa = clamp(fwidth(dist) * 1.15, 0.012, 0.16);
           return 1.0 - smoothstep(-aa, aa, dist);
         }
         float aaStripeMask(float dist, float halfW) {
           float aa = clamp(fwidth(dist) * 1.15, 0.010, 0.14);
           return 1.0 - smoothstep(halfW - aa, halfW + aa, dist);
         }
         float laneArrowMask(vec2 localCoord) {
           // Straight + slight curve-ready crisp white arrow silhouette (total ~3.6m tall)
           float stem = aaBoxMask(localCoord, vec2(0.0, -0.35), vec2(0.11, 1.15));
           float headY = clamp((1.65 - localCoord.y) / 1.05, 0.0, 1.0);
           float headIn = step(0.58, localCoord.y) * step(localCoord.y, 1.65) * aaStripeMask(abs(localCoord.x), headY * 0.44);
           return max(stem, headIn);
         }
         // Returns vec3(whitePaint, yellowPaint, catEyeBumpMask) in millimeter-crisp world space
         vec3 evalRoadMarkings(vec2 wp) {
           vec2 s = mod(wp + 40.0, 80.0) - 40.0;
           float ax = abs(s.x);
           float az = abs(s.y);
           float yellow = 0.0;
           float white = 0.0;
           float studs = 0.0;

           // 1. Dual FDOT Yellow Centerlines (outside intersections az > 15.6 / ax > 15.6)
           float nsStem = smoothstep(15.3, 15.65, az);
           float ewStem = smoothstep(15.3, 15.65, ax);
           yellow = max(yellow, aaStripeMask(abs(ax - 0.16), 0.075) * nsStem);
           yellow = max(yellow, aaStripeMask(abs(az - 0.16), 0.075) * ewStem);

           // Corner yellow No-Parking curb zone paint near intersections (12.97..13.28m strip)
           float cornerBandX = aaStripeMask(abs(ax - 13.06), 0.11) * step(12.97, az) * (1.0 - smoothstep(19.5, 20.5, az));
           float cornerBandZ = aaStripeMask(abs(az - 13.06), 0.11) * step(12.97, ax) * (1.0 - smoothstep(19.5, 20.5, ax));
           yellow = max(yellow, max(cornerBandX, cornerBandZ) * 0.85);

           // 2. Dashed White Lane Dividers at ±5.60m + Solid White Parking/Edge Line at ±9.95m
           float nsDash = smoothstep(0.04, 0.18, fract(wp.y / 9.0) - 0.62) * (1.0 - smoothstep(0.88, 0.98, fract(wp.y / 9.0)));
           float ewDash = smoothstep(0.04, 0.18, fract(wp.x / 9.0) - 0.62) * (1.0 - smoothstep(0.88, 0.98, fract(wp.x / 9.0)));
           float nsLaneValid = smoothstep(17.2, 17.6, az);
           float ewLaneValid = smoothstep(17.2, 17.6, ax);
           white = max(white, aaStripeMask(abs(ax - 5.60), 0.075) * nsDash * nsLaneValid);
           white = max(white, aaStripeMask(abs(az - 5.60), 0.075) * ewDash * ewLaneValid);
           white = max(white, aaStripeMask(abs(ax - 9.95), 0.07) * nsLaneValid * 0.78);
           white = max(white, aaStripeMask(abs(az - 9.95), 0.07) * ewLaneValid * 0.78);

           // 3. Bold White Stop Bars behind crosswalks (right-hand approach sides)
           float nsStopNorth = aaBoxMask(s, vec2(-5.2, -16.25), vec2(4.7, 0.28));
           float nsStopSouth = aaBoxMask(s, vec2(5.2, 16.25), vec2(4.7, 0.28));
           float ewStopWest = aaBoxMask(s, vec2(-16.25, 5.2), vec2(0.28, 4.7));
           float ewStopEast = aaBoxMask(s, vec2(16.25, -5.2), vec2(0.28, 4.7));
           white = max(white, max(max(nsStopNorth, nsStopSouth), max(ewStopWest, ewStopEast)));

           // 4. High-Contrast Continental Zebra Crosswalk Bars + FDOT Transverse Edge Striping
           float barRepX = abs(fract((s.x + 0.74) / 1.48) - 0.5) * 1.48;
           float barRepZ = abs(fract((s.y + 0.74) / 1.48) - 0.5) * 1.48;
           float cwNS = step(abs(ax), 11.4) * aaStripeMask(abs(az - 13.8), 1.25) * aaStripeMask(barRepX, 0.32);
           float cwEW = step(abs(az), 11.4) * aaStripeMask(abs(ax - 13.8), 1.25) * aaStripeMask(barRepZ, 0.32);
           float cwEdgeNS = step(abs(ax), 11.6) * max(aaStripeMask(abs(az - 12.28), 0.08), aaStripeMask(abs(az - 15.32), 0.08));
           float cwEdgeEW = step(abs(az), 11.6) * max(aaStripeMask(abs(ax - 12.28), 0.08), aaStripeMask(abs(ax - 15.32), 0.08));
           white = max(white, max(max(cwNS, cwEW), max(cwEdgeNS, cwEdgeEW) * 0.85));

           // 5. Crisp White Directional Lane Arrows at 22m before intersections (all 4 approach legs on right-hand lanes)
           for (int li = 0; li < 2; li++) {
             float loff = li == 0 ? 3.4 : 7.8;
             // Northbound (-Z travel at s.x = +loff, s.y = +22) & Southbound (+Z travel at s.x = -loff, s.y = -22)
             white = max(white, laneArrowMask(vec2(s.x - loff, -(s.y - 22.0))));
             white = max(white, laneArrowMask(vec2(-(s.x + loff), s.y + 22.0)));
             // Eastbound (+X travel at s.y = +loff, s.x = -22) & Westbound (-X travel at s.y = -loff, s.x = +22)
             white = max(white, laneArrowMask(vec2(-(s.y - loff), s.x + 22.0)));
             white = max(white, laneArrowMask(vec2(s.y + loff, -(s.x - 22.0))));
           }

           // 6. Raised Reflective Pavement Markers (Botts' Dots / Cat's Eyes every 9m along center & lane line)
           float studAlongZ = abs(fract((wp.y + 4.5) / 9.0) - 0.5) * 9.0;
           float studAlongX = abs(fract((wp.x + 4.5) / 9.0) - 0.5) * 9.0;
           float nsCenterStud = (1.0 - smoothstep(0.06, 0.11, length(vec2(ax, studAlongZ)))) * nsStem;
           float ewCenterStud = (1.0 - smoothstep(0.06, 0.11, length(vec2(az, studAlongX)))) * ewStem;
           float nsLaneStud = (1.0 - smoothstep(0.055, 0.10, length(vec2(ax - 5.60, abs(fract((wp.y + 0.8) / 9.0) - 0.5) * 9.0)))) * nsLaneValid;
           float ewLaneStud = (1.0 - smoothstep(0.055, 0.10, length(vec2(az - 5.60, abs(fract((wp.x + 0.8) / 9.0) - 0.5) * 9.0)))) * ewLaneValid;
           studs = max(max(nsCenterStud, ewCenterStud), max(nsLaneStud, ewLaneStud));

           return vec3(white, yellow, studs);
         }
        `,
      )
      .replace(
        '#include <map_fragment>',
        `// Non-repeating dual-rotated photographic stone/concrete aggregate sampling (crisp from 0.4m to 200m)
         vec2 rotXZ = vec2(vWorldRoadXZ.x * 0.8 - vWorldRoadXZ.y * 0.6, vWorldRoadXZ.x * 0.6 + vWorldRoadXZ.y * 0.8);
         vec3 stoneMacro = texture2D(map, vWorldRoadXZ / 13.5).rgb;
         vec3 stoneRot = texture2D(map, rotXZ / 4.8).rgb;
         vec3 stoneMicro = texture2D(map, vWorldRoadXZ / 1.35).rgb;
         vec3 photoStone = stoneMacro * 0.34 + stoneRot * 0.36 + stoneMicro * 0.30;
         float microRoughSample = texture2D(roughnessMap, vWorldRoadXZ / 2.2).g * 0.65
                                + texture2D(roughnessMap, rotXZ / 5.4).g * 0.35;

         vec2 gridUv = vWorldRoadXZ / 80.0;
         vec4 gridSample = texture2D(uGridOverlay, gridUv);
         vec2 sRoad = mod(vWorldRoadXZ + 40.0, 80.0) - 40.0;
         float ax = abs(sRoad.x);
         float az = abs(sRoad.y);
         bool inSidewalkOrPlaza = (ax > 12.97 && az > 12.97);

         float stoneLuma = dot(photoStone, vec3(0.3333));
         float concreteGrain = clamp(0.76 + (microRoughSample - 0.50) * 0.88, 0.58, 1.28)
                             * clamp(0.80 + stoneLuma * 1.45, 0.68, 1.26);

         vec2 cloudDrift = vWorldRoadXZ * 0.011 + vec2(uWorldTime * 0.18, uWorldTime * 0.07);
         float cloudPatch = 0.5 + 0.5 * sin(cloudDrift.x + cos(cloudDrift.y * 0.8) * 1.4) * cos(cloudDrift.y);
         float cloudShade = mix(0.93, 1.0, smoothstep(0.28, 0.72, cloudPatch));

         if (inSidewalkOrPlaza) {
           // Crisp poured-concrete 1.25m sidewalk tiles & subtle limestone variation (sharp at street height!)
           bool inPlaza = (ax > 18.75 && az > 18.75);
           float tileScale = inPlaza ? 2.25 : 1.25;
           vec2 slabId = floor(vWorldRoadXZ / tileScale);
           vec2 slabF = fract(vWorldRoadXZ / tileScale);
           float slabTone = 0.94 + (roadHash21(slabId) - 0.5) * 0.11;
           float jointLine = 1.0 - 0.38 * max(
             1.0 - smoothstep(0.0, 0.028, min(slabF.x, 1.0 - slabF.x)),
             1.0 - smoothstep(0.0, 0.028, min(slabF.y, 1.0 - slabF.y))
           );
           vec3 concreteCol = gridSample.rgb * concreteGrain * slabTone * jointLine;
           // Tactile ADA corner curb ramp detectable warning mat at crosswalk approaches
           bool inCornerApron = (ax > 13.2 && ax < 14.3 && az > 13.2 && az < 14.3);
           if (inCornerApron) {
             concreteCol = mix(concreteCol, vec3(0.56, 0.44, 0.16), 0.72);
           }
           // Analytical curb-edge & building-perimeter Ambient Occlusion (subtle contact crease without darkening shaded sidewalks)
           float distCurb = min(ax - 12.97, az - 12.97);
           float curbEdgeAO = mix(0.84, 1.0, smoothstep(0.0, 0.75, distCurb));
           float distPlaza = min(abs(ax - 18.75), abs(az - 18.75));
           bool nearBuildingEdge = (ax >= 17.6 && az >= 17.6);
           float buildingEdgeAO = nearBuildingEdge ? mix(0.82, 1.0, smoothstep(0.0, 1.1, distPlaza)) : 1.0;
           diffuseColor.rgb = concreteCol * curbEdgeAO * buildingEdgeAO * cloudShade;
         } else {
           // Sun-bleached Florida limestone-aggregate asphalt (clear & readable inside building shadows)
           float fineTooth = roadHash21(floor(vWorldRoadXZ * 22.0));
           vec3 rawAsphalt = mix(vec3(0.180, 0.188, 0.200), vec3(0.282, 0.292, 0.306), clamp(stoneLuma * 2.1, 0.0, 1.0));
           rawAsphalt *= mix(0.92, 1.12, microRoughSample) * (0.95 + fineTooth * 0.10);

           // Clean directional tire-wear tracks & subtle curbside parking-stall oil patina
           float nsRut = smoothstep(12.2, 14.5, az) * (
             smoothstep(0.45, 0.06, abs(abs(ax - 3.4) - 0.72)) +
             smoothstep(0.45, 0.06, abs(abs(ax - 7.8) - 0.72))
           );
           float ewRut = smoothstep(12.2, 14.5, ax) * (
             smoothstep(0.45, 0.06, abs(abs(az - 3.4) - 0.72)) +
             smoothstep(0.45, 0.06, abs(abs(az - 7.8) - 0.72))
           );
           float nsParkOil = smoothstep(16.0, 18.0, az) * smoothstep(0.85, 0.08, abs(ax - 11.35));
           float ewParkOil = smoothstep(16.0, 18.0, ax) * smoothstep(0.85, 0.08, abs(az - 11.35));
           float tireWear = clamp(nsRut + ewRut + max(nsParkOil, ewParkOil) * 0.45, 0.0, 1.0);
           vec3 asphaltCol = rawAsphalt * mix(1.0, 0.78, tireWear);

           // Organic meandering sealed tar crack repair lines + utility patch blocks
           float cWarp = roadNoise(vWorldRoadXZ * 0.22) * 3.5;
           float crackWave = abs(sin(vWorldRoadXZ.x * 0.41 + cWarp) + cos(vWorldRoadXZ.y * 0.37 - cWarp) * 0.65);
           float tarCrack = (1.0 - smoothstep(0.0, 0.036, crackWave)) * step(0.48, roadNoise(vWorldRoadXZ * 0.08));
           asphaltCol = mix(asphaltCol, vec3(0.024, 0.025, 0.028), tarCrack * 0.78);

           // Storm-drain grates near curb gutters every 40m & circular cast-iron roadway utility manholes
           float nsGrate = step(abs(ax - 12.42), 0.32) * step(abs(fract(vWorldRoadXZ.y / 40.0) - 0.5) * 40.0, 0.55) * step(15.5, az);
           float ewGrate = step(abs(az - 12.42), 0.32) * step(abs(fract(vWorldRoadXZ.x / 40.0) - 0.5) * 40.0, 0.55) * step(15.5, ax);
           float grateSlot = step(0.45, fract(vWorldRoadXZ.x * 11.0 + vWorldRoadXZ.y * 11.0));
           float grateMask = max(nsGrate, ewGrate);
           asphaltCol = mix(asphaltCol, mix(vec3(0.02, 0.02, 0.025), vec3(0.16, 0.17, 0.18), grateSlot), grateMask);

           float mhDist = min(
             length(vec2(abs(ax - 5.1) - 0.0, abs(fract(vWorldRoadXZ.y / 48.0) - 0.5) * 48.0)) + (az < 16.5 ? 5.0 : 0.0),
             length(vec2(abs(fract(vWorldRoadXZ.x / 48.0) - 0.5) * 48.0, abs(az - 5.1))) + (ax < 16.5 ? 5.0 : 0.0)
           );
           float mhLid = 1.0 - smoothstep(0.36, 0.40, mhDist);
           float mhRim = smoothstep(0.32, 0.35, mhDist) * (1.0 - smoothstep(0.37, 0.40, mhDist));
           float mhTex = 0.72 + 0.28 * sin(mhDist * 58.0);
           asphaltCol = mix(asphaltCol, mix(vec3(0.14, 0.15, 0.165) * mhTex, vec3(0.24, 0.25, 0.27), mhRim), mhLid * 0.90);

           // Razor-sharp analytical FDOT yellow & white thermoplastic markings with subtle stone bleed-through
           vec3 marks = evalRoadMarkings(vWorldRoadXZ);
           float paintWear = mix(0.84, 1.0, smoothstep(0.25, 0.65, roadNoise(vWorldRoadXZ * 5.2)));
           vec3 whitePaint = vec3(0.84, 0.86, 0.88) * mix(0.88, 1.06, microRoughSample);
           vec3 yellowPaint = vec3(0.85, 0.60, 0.11) * mix(0.88, 1.06, microRoughSample);

           float dGutter = min(
             az > 12.97 ? abs(ax - 12.97) : 10.0,
             ax > 12.97 ? abs(az - 12.97) : 10.0
           );
           float gutterProx = 1.0 - smoothstep(0.0, 1.65, dGutter);
           float gutterAO = mix(0.76, 1.0, smoothstep(0.0, 1.05, dGutter));
           float wetAmt = clamp(uRoadWetness, 0.0, 1.0);
           float puddlePool = computeRainPoolMask(vWorldRoadXZ, gutterProx) * wetAmt;
           gRoadPoolMask = puddlePool;
           gRoadTireWear = tireWear;
           float wetDarken = (1.0 - 0.18 * wetAmt) * mix(1.0, 0.76, puddlePool);

           vec3 baseSurf = asphaltCol * gutterAO * wetDarken;
           baseSurf = mix(baseSurf, yellowPaint * (1.0 - puddlePool * 0.25), marks.y * paintWear);
           baseSurf = mix(baseSurf, whitePaint * (1.0 - puddlePool * 0.25), marks.x * paintWear);
           // Reflective Cat's-Eye Botts' Dot pavement markers
           vec3 studCol = mix(vec3(0.92, 0.94, 0.96), vec3(1.0, 0.72, 0.14), step(0.1, marks.y));
           baseSurf = mix(baseSurf, studCol, marks.z * 0.92);
           diffuseColor.rgb = baseSurf * cloudShade;
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
         float microR = texture2D(roughnessMap, vWorldRoadXZ / 2.2).g;
         vec2 rS = mod(vWorldRoadXZ + 40.0, 80.0) - 40.0;
         float rAx = abs(rS.x);
         float rAz = abs(rS.y);
         bool rInSidewalk = (rAx > 12.97 && rAz > 12.97);
         float wetAmt = clamp(uRoadWetness, 0.0, 1.0);
         if (rInSidewalk) {
           float baseConcR = clamp(0.84 + (microR - 0.5) * 0.20, 0.76, 0.96);
           roughnessFactor = mix(baseConcR, 0.42, wetAmt * 0.55);
         } else {
           float puddleR = texture2D(uPuddleRoughness, vWorldRoadXZ / 80.0).g;
           vec3 rMarks = evalRoadMarkings(vWorldRoadXZ);
           float paintGlint = max(rMarks.x, rMarks.y);
           float dryAsphaltR = mix(clamp(mix(puddleR, max(0.76, microR), 0.48), 0.34, 0.94), 0.36, paintGlint * 0.75);
           dryAsphaltR = mix(dryAsphaltR, 0.14, rMarks.z);
           float rainDampR = clamp(mix(0.13, 0.32, puddleR * microR), 0.10, 0.34);
           float rGut = min(
             rAz > 12.97 ? abs(rAx - 12.97) : 10.0,
             rAx > 12.97 ? abs(rAz - 12.97) : 10.0
           );
           float poolMaskR = computeRainPoolMask(vWorldRoadXZ, 1.0 - smoothstep(0.0, 1.65, rGut)) * wetAmt;
           roughnessFactor = mix(mix(dryAsphaltR, rainDampR, wetAmt), 0.025, poolMaskR);
         }
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `// Dual-scale crisp aggregate normal bump + analytical concrete paver expansion joints & road studs!
         vec2 nRotXZ = vec2(vWorldRoadXZ.x * 0.8 - vWorldRoadXZ.y * 0.6, vWorldRoadXZ.x * 0.6 + vWorldRoadXZ.y * 0.8);
         vec3 nMacro = texture2D(normalMap, nRotXZ / 6.2).xyz * 2.0 - 1.0;
         vec3 nMicro = texture2D(normalMap, vWorldRoadXZ / 1.45).xyz * 2.0 - 1.0;
         vec2 nS = mod(vWorldRoadXZ + 40.0, 80.0) - 40.0;
         float nAx = abs(nS.x);
         float nAz = abs(nS.y);
         bool nInSidewalk = (nAx > 12.97 && nAz > 12.97);
         float aggStrength = nInSidewalk ? 0.78 : 1.24;
         vec2 bumpXZ = (nMacro.xy * 0.48 + nMicro.xy * 0.92) * aggStrength;

         if (nInSidewalk) {
           float tileScale = (nAx > 18.75 && nAz > 18.75) ? 2.25 : 1.25;
           vec2 slabF = fract(vWorldRoadXZ / tileScale);
           bumpXZ.x += (step(slabF.x, 0.03) - step(0.97, slabF.x)) * 0.44;
           bumpXZ.y += (step(slabF.y, 0.03) - step(0.97, slabF.y)) * 0.44;
           if (nAx > 13.2 && nAx < 14.3 && nAz > 13.2 && nAz < 14.3) {
             // Tactile ADA truncated dome warning bump grid
             vec2 domeF = fract(vWorldRoadXZ * 11.0) - 0.5;
             bumpXZ += domeF * 1.2 * (1.0 - smoothstep(0.18, 0.35, length(domeF)));
           }
         }
         // Curb lip bevel + granite curb-block joint grooves at ±12.97m
         float curbSignX = sign(nS.x);
         float curbSignZ = sign(nS.y);
         float curbDx = (nAx - 12.97) * 7.5;
         float curbDz = (nAz - 12.97) * 7.5;
         float curbBandX = exp(-curbDx * curbDx);
         float curbBandZ = exp(-curbDz * curbDz);
         float curbJointX = 1.0 - smoothstep(0.02, 0.06, abs(fract(vWorldRoadXZ.y / 1.85) - 0.5) * 1.85);
         float curbJointZ = 1.0 - smoothstep(0.02, 0.06, abs(fract(vWorldRoadXZ.x / 1.85) - 0.5) * 1.85);
         if (nAz > 12.8) {
           bumpXZ.x -= curbSignX * curbBandX * 0.95;
           bumpXZ.y += curbJointX * curbBandX * 0.45;
         }
         if (nAx > 12.8) {
           bumpXZ.y -= curbSignZ * curbBandZ * 0.95;
           bumpXZ.x += curbJointZ * curbBandZ * 0.45;
         }

         if (!nInSidewalk) {
           // 3D hemispherical Botts' Dot road-stud profile, raised thermoplastic paint edge bevel & puddles
           vec3 nMarks = evalRoadMarkings(vWorldRoadXZ);
           float paintThickness = max(nMarks.x, nMarks.y);
           bumpXZ += vec2(dFdx(paintThickness), dFdy(paintThickness)) * 1.35;
           bumpXZ *= mix(1.0, 0.25, nMarks.z);
           float nWet = clamp(uRoadWetness, 0.0, 1.0);
           float nGut = min(
             nAz > 12.97 ? abs(nAx - 12.97) : 10.0,
             nAx > 12.97 ? abs(nAz - 12.97) : 10.0
           );
           float nPool = computeRainPoolMask(vWorldRoadXZ, 1.0 - smoothstep(0.0, 1.65, nGut)) * nWet;
           bumpXZ *= (1.0 - nPool * 0.96);
           if (nWet > 0.35 && nPool > 0.2) {
             vec2 dropGrid = vWorldRoadXZ * 2.4;
             vec2 dropId = floor(dropGrid);
             vec2 dropF = fract(dropGrid) - 0.5;
             float phase = fract(uWorldTime * 1.45 + roadHash21(dropId));
             vec2 jitter = vec2(roadHash21(dropId + 1.3), roadHash21(dropId + 5.7)) - 0.5;
             vec2 dv = dropF - jitter * 0.42;
             float dRad = length(dv);
             float ring = sin((dRad - phase * 0.48) * 54.0) * exp(-abs(dRad - phase * 0.48) * 18.0) * (1.0 - phase);
             bumpXZ += normalize(dv + 1e-4) * ring * 0.22 * nPool;
           }
         }

         vec3 worldRoadNormal = normalize(vec3(bumpXZ.x, 1.0, bumpXZ.y));
         normal = normalize(mat3(viewMatrix) * worldRoadNormal);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         // Grazing-angle wet-asphalt & standing-puddle Fresnel sky/streetlight mirror sheen
         float rdFresF = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
         float rdFres3 = rdFresF * rdFresF * rdFresF;
         float rdWet = clamp(uRoadWetness, 0.0, 1.0);
         vec3 citySheenCol = mix(
           vec3(0.11, 0.15, 0.21),
           mix(vec3(0.32, 0.22, 0.12), vec3(0.08, 0.26, 0.34), fract(sin(dot(floor(vWorldRoadXZ / 80.0), vec2(12.9, 78.2))) * 437.5)),
           uCityNightGlow * 0.72
         );
         float wetGlaze = (rdWet * (0.22 + 0.35 * gRoadTireWear) + gRoadPoolMask * 0.95) * rdFres3;
         reflectedLight.indirectSpecular += citySheenCol * wetGlaze;
        `,
      );
  };

  return mat;
}

/**
 * Elevated Interstate & Causeway Box-Girder Highway Material (`InstancedMesh` BoxGeometry decks
 * where local +X is along the deck and local +Z spans across the highway width):
 * Renders grooved wearing-course asphalt, multi-lane yellow median/center markings, crisp dashed white
 * lane dividers, white fog shoulder lines, milled concrete rumble strips, steel bridge expansion joints,
 * weathered precast concrete side box-girder fascias, and rain-reactive specular sheen.
 */
export function createHighwayDeckMaterial(texLoader: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: asphaltDiff, nor: asphaltNor, rough: asphaltRough } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshPhysicalMaterial({
    map: asphaltDiff,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: asphaltRough,
    roughness: 0.84,
    metalness: 0.04,
    clearcoat: 0.06,
    clearcoatRoughness: 0.42,
    envMapIntensity: 1.08,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWetness = sharedRoadWetnessUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vHwyWorldXZ;
         varying vec2 vHwyLocalM;
         varying float vHwyHalfW;
         varying vec3 vHwyLocalN;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vHwyLocalN = normal;
         vec3 hwyScale = vec3(1.0);
         vec4 wpHwy = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           hwyScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
           wpHwy = instanceMatrix * wpHwy;
         #endif
         wpHwy = modelMatrix * wpHwy;
         vHwyWorldXZ = wpHwy.xz;
         vHwyLocalM = vec2(transformed.x * hwyScale.x, transformed.z * hwyScale.z);
         vHwyHalfW = hwyScale.z * 0.5;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uRoadWetness;
         varying vec2 vHwyWorldXZ;
         varying vec2 vHwyLocalM;
         varying float vHwyHalfW;
         varying vec3 vHwyLocalN;
         float hwyStripe(float dist, float halfW) {
           float aa = clamp(fwidth(dist) * 1.15, 0.012, 0.16);
           return 1.0 - smoothstep(halfW - aa, halfW + aa, dist);
         }
        `,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 agg = texture2D(map, vHwyWorldXZ / 4.2).rgb * 0.55 + texture2D(map, vHwyWorldXZ / 1.4).rgb * 0.45;
         float rSamp = texture2D(roughnessMap, vHwyWorldXZ / 2.4).g;
         float luma = dot(agg, vec3(0.3333));

         if (vHwyLocalN.y > 0.5) {
           // Top roadway wearing surface: sunlit South Florida grooved concrete-aggregate deck + diamond-ground patina
           vec3 deckBase = mix(vec3(0.195, 0.202, 0.214), vec3(0.325, 0.332, 0.344), clamp(luma * 2.4, 0.0, 1.0));
           deckBase *= mix(0.90, 1.10, rSamp);
           // Tire tracks down multi-lane highway lanes (symmetrical around median)
           float absZ = abs(vHwyLocalM.y);
           float halfW = max(10.0, vHwyHalfW);
           float fogPos = halfW > 14.6 ? 11.8 : halfW - 2.35;
           float rumPos = fogPos + 0.55;
           float innerTrack = smoothstep(0.5, 0.08, abs(abs(absZ - 4.2) - 0.72));
           float outerTrack = smoothstep(0.5, 0.08, abs(abs(absZ - 9.0) - 0.72));
           deckBase *= mix(1.0, 0.80, clamp(innerTrack + outerTrack, 0.0, 1.0));

           // Soft overhead highway lamp illumination pools spaced along freeway deck so traffic & tires stay visible
           float lampCycle = abs(fract((vHwyLocalM.x + 22.5) / 45.0) - 0.5) * 45.0;
           float lampSpill = exp(-(lampCycle * lampCycle) * 0.008) * smoothstep(13.5, 2.0, absZ);
           deckBase += vec3(0.048, 0.040, 0.028) * lampSpill;

           // Milled asphalt rumble strip recesses just outside outer fog lines
           float shoulderRumble = hwyStripe(abs(absZ - rumPos), 0.28)
             * step(0.45, fract(vHwyLocalM.x * 2.5));
           deckBase *= (1.0 - shoulderRumble * 0.24);

           // Crisp Yellow Median Double Edge Lines + Dashed White Multi-Lane Dividers + White Outer Fog Lines
           float dashLong = step(0.56, fract((vHwyLocalM.x + 1000.0) * 0.11));
           float yellowMedian = max(hwyStripe(abs(absZ - 0.92), 0.08), hwyStripe(abs(absZ - 1.20), 0.08));
           float whiteLane = hwyStripe(abs(absZ - 6.60), 0.085) * (1.0 - dashLong);
           float whiteFog = hwyStripe(abs(absZ - fogPos), 0.095);

           // Steel finger bridge expansion joints crossing laterally every ~22m + reflective Cat's-Eye lane studs
           float jointPos = abs(fract((vHwyLocalM.x + 11.0) / 22.0) - 0.5) * 22.0;
           float steelJoint = 1.0 - smoothstep(0.06, 0.14, jointPos);
           float toothPattern = step(0.5, fract(absZ * 4.5));
           vec3 jointCol = mix(vec3(0.04, 0.04, 0.045), vec3(0.32, 0.34, 0.37), toothPattern);

           float studAlong = abs(fract((vHwyLocalM.x + 1000.0) * 0.11) - 0.56) * 9.09;
           float laneStud = 1.0 - smoothstep(0.06, 0.11, length(vec2(abs(absZ - 6.60), studAlong)));
           float medStud = 1.0 - smoothstep(0.06, 0.11, length(vec2(abs(absZ - 1.25), abs(fract((vHwyLocalM.x + 4.5) / 9.0) - 0.5) * 9.0)));

           float wetAmt = clamp(uRoadWetness, 0.0, 1.0);
           vec3 roadCol = deckBase * (1.0 - 0.28 * wetAmt);
           roadCol = mix(roadCol, vec3(0.86, 0.61, 0.12), yellowMedian * 0.90);
           roadCol = mix(roadCol, vec3(0.86, 0.88, 0.90), max(whiteLane, whiteFog) * 0.90);
           roadCol = mix(roadCol, vec3(0.95, 0.97, 1.0), laneStud * 0.92);
           roadCol = mix(roadCol, vec3(1.0, 0.74, 0.16), medStud * 0.92);
           roadCol = mix(roadCol, jointCol, steelJoint * 0.85);
           diffuseColor.rgb = roadCol;
         } else {
           // Bridge concrete fascia girder & soffit (precast weathered limestone/concrete + form-tie ribs & deck drain scupper stains)
           float ribBeat = 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.22, abs(fract(vHwyLocalM.x / 6.0) - 0.5) * 6.0));
           float scupperCycle = abs(fract(vHwyLocalM.x / 18.0) - 0.5) * 18.0;
           float scupperStain = 1.0 - 0.22 * (1.0 - smoothstep(0.08, 0.32, scupperCycle));
           vec3 girderConcrete = vec3(0.46, 0.45, 0.43) * mix(0.86, 1.14, luma) * ribBeat * scupperStain;
           if (vHwyLocalN.y < -0.5) girderConcrete *= 0.88; // Soft underside soffit shading without blackening underpasses
           diffuseColor.rgb = girderConcrete;
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float rHwy = texture2D(roughnessMap, vHwyWorldXZ / 2.4).g;
         float wetAmtH = clamp(uRoadWetness, 0.0, 1.0);
         float roughnessFactor = vHwyLocalN.y > 0.5
           ? mix(clamp(0.68 + (rHwy - 0.5) * 0.3, 0.42, 0.92), 0.14, wetAmtH * 0.85)
           : 0.88;
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 nHwy = texture2D(normalMap, vHwyWorldXZ / 2.0).xyz * 2.0 - 1.0;
         vec2 bHwy = nHwy.xy * (vHwyLocalN.y > 0.5 ? 0.95 : 0.45);
         if (vHwyLocalN.y > 0.5) {
           // Longitudinal highway concrete/asphalt diamond tine grooves, rumble strip dimples, & steel expansion-joint relief
           bHwy.y += sin(vHwyLocalM.y * 55.0) * 0.16;
           float halfW = max(10.0, vHwyHalfW);
           float rumPos = (halfW > 14.6 ? 11.8 : halfW - 2.35) + 0.55;
           float inRum = hwyStripe(abs(abs(vHwyLocalM.y) - rumPos), 0.28);
           bHwy.x += sin(vHwyLocalM.x * 16.0) * 0.55 * inRum;
           float nJoint = 1.0 - smoothstep(0.06, 0.14, abs(fract((vHwyLocalM.x + 11.0) / 22.0) - 0.5) * 22.0);
           bHwy.y += sin(vHwyLocalM.y * 28.0) * 0.65 * nJoint;
           normal = normalize(normal + mat3(viewMatrix) * vec3(bHwy.x, 0.0, bHwy.y) * 0.38);
         } else {
           normal = normalize(normal + vec3(bHwy.x, bHwy.y, 0.0) * 0.35);
         }
        `,
      );
  };

  return mat;
}

/**
 * Photorealistic Miami / Brickell Curtain-Wall Skyscraper PBR Material:
 * - Separate per-pixel roughness & metalness: mirror-crisp solar-tinted sky glass (`roughness = 0.035, clearcoat = 1.0`)
 *   vs architectural bronze/slate mullions (`roughness = 0.38`) & precast limestone spandrel ledges (`roughness = 0.82, clearcoat = 0.0`)!
 * - Subtle thermal glass-pane waviness + 3D mullion/slab normal bevels + world-space Ground-Contact AO!
 */
export function createUltraHDGlassTowerMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: wallDiff, nor: wallNor } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.05,
    metalness: 0.18,
    clearcoat: isMobileTouchGpu() ? 0 : 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.22,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallDiff = { value: wallDiff };
    shader.uniforms.uWallNor = { value: wallNor };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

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
         uniform sampler2D uWallDiff;
         uniform sampler2D uWallNor;
         uniform float uNightGlow;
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
         float gGlassPaneMask = 0.0;
         float gStoneSpandrelMask = 0.0;
         vec2 gFacadeBevel = vec2(0.0);
         float gFacadeCavityAO = 1.0;

         vec3 baseTint = diffuseColor.rgb;
         float hCoordG = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
         vec3 stoneSampleG = texture2D(uWallDiff, vec2(hCoordG, vWorldPosGlass.y) / 3.8).rgb;
         float stoneGrainG = clamp(0.78 + dot(stoneSampleG, vec3(0.333)) * 1.65, 0.68, 1.25);

         if (abs(vWorldNormGlass.y) > 0.7) {
           // Weathered concrete/gravel mechanical roof deck
           vec3 roofTex = texture2D(uWallDiff, vWorldPosGlass.xz / 4.5).rgb;
           diffuseColor.rgb = vec3(0.36, 0.35, 0.33) * clamp(0.72 + dot(roofTex, vec3(0.333)) * 1.9, 0.60, 1.28);
           gStoneSpandrelMask = 1.0;
         } else if (vWorldPosGlass.y < 8.4) {
           // Monumental 8.4m double-height granite & bronze skyscraper lobby arcade (4.5x person height!)
           float bay = fract(hCoordG / 5.2);
           float isPillar = (1.0 - smoothstep(0.11, 0.145, bay)) + smoothstep(0.855, 0.89, bay);
           float isTransom = smoothstep(5.12, 5.20, vWorldPosGlass.y) * (1.0 - smoothstep(5.46, 5.54, vWorldPosGlass.y));
           float isTopLint = smoothstep(7.55, 7.68, vWorldPosGlass.y);
           float isDoorFrame = (1.0 - smoothstep(0.018, 0.036, abs(bay - 0.5))) * (1.0 - smoothstep(5.12, 5.20, vWorldPosGlass.y));
           float stoneMask = clamp(isPillar + isTopLint, 0.0, 1.0);
           float bronzeMask = clamp(isTransom + isDoorFrame, 0.0, 1.0) * (1.0 - stoneMask);
           float frameMask = clamp(stoneMask + bronzeMask, 0.0, 1.0);
           gGlassPaneMask = 1.0 - frameMask;
           gStoneSpandrelMask = stoneMask;

           vec3 travertineCol = vec3(0.58, 0.55, 0.50) * stoneGrainG;
           vec3 bronzeCol = vec3(0.11, 0.10, 0.09) * stoneGrainG;
           vec3 lobbyDepth = mix(vec3(0.62, 0.49, 0.34), vec3(0.12, 0.14, 0.17), clamp(vWorldPosGlass.y / 7.8, 0.0, 1.0));
           vec3 frameCol = mix(bronzeCol, travertineCol, stoneMask);
           diffuseColor.rgb = mix(lobbyDepth, frameCol, frameMask);

           gFacadeBevel.x = (smoothstep(0.10, 0.145, bay) - smoothstep(0.855, 0.90, bay)) * 0.48 * gGlassPaneMask;
           gFacadeBevel.y = -smoothstep(7.45, 7.68, vWorldPosGlass.y) * 0.68;
           gFacadeCavityAO = mix(1.0, 0.70, smoothstep(7.0, 7.65, vWorldPosGlass.y) * gGlassPaneMask);
         } else {
           // Massive 4.75m commercial floor-to-floor curtain-wall stories x 3.65m structural glass modules!
           vec2 cellUv = vec2(hCoordG / 3.65, (vWorldPosGlass.y - 8.4) / 4.75);
           vec2 cellId = floor(cellUv);
           vec2 fUv = fract(cellUv);
           vec2 fw = clamp(fwidth(cellUv), 0.002, 0.35);

           // Every 14th floor renders recessed architectural mechanical HVAC intake louvers (authentic supertall detail!)
           float isMechFloor = step(13.0, mod(cellId.y, 14.0)) * step(18.0, vWorldPosGlass.y);

           float mullionEdge = 1.0 - smoothstep(0.055, 0.055 + fw.x * 1.4, min(fUv.x, 1.0 - fUv.x));
           float subMullion = (1.0 - smoothstep(0.016, 0.016 + fw.x * 1.2, abs(fUv.x - 0.5))) * 0.72;
           float isMullion = clamp(mullionEdge + subMullion, 0.0, 1.0);

           float slabLedge = 1.0 - smoothstep(0.075, 0.075 + fw.y * 1.4, min(fUv.y, 1.0 - fUv.y));
           float spandrelBand = smoothstep(0.07, 0.095, fUv.y) * (1.0 - smoothstep(0.21, 0.235, fUv.y));
           float transomBar = (1.0 - smoothstep(0.014, 0.014 + fw.y * 1.2, abs(fUv.y - 0.76))) * 0.65;
           float frameMask = clamp(max(isMullion, max(slabLedge, max(spandrelBand, transomBar))), 0.0, 1.0);
           // Fade micro-mullions smoothly at far mip distances so distant towers never show harsh black/white zebra moiré
           float distMipFade = 1.0 - smoothstep(0.14, 0.34, max(fw.x, fw.y));
           frameMask = mix(0.24, frameMask, distMipFade);

           gGlassPaneMask = (1.0 - frameMask) * (1.0 - isMechFloor);
           gStoneSpandrelMask = clamp(slabLedge + isMechFloor * 0.65, 0.0, 1.0);

           vec3 viewRay = normalize(vWorldPosGlass - cameraPosition);
           vec3 wTangGlass = normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNormGlass));
           // True 3D Tangent-Space Interior Mapping (virtual office/penthouse cube behind curtain wall!)
           vec3 rLocal = vec3(
             dot(viewRay, wTangGlass),
             viewRay.y,
             -max(0.18, abs(dot(viewRay, vWorldNormGlass)))
           );
           vec3 invR = 1.0 / (abs(rLocal) + 1e-4);
           vec2 cellO = vec2(fUv.x, 1.0 - fUv.y);
           vec2 tSide = vec2(
             rLocal.x > 0.0 ? (1.0 - cellO.x) * invR.x : cellO.x * invR.x,
             rLocal.y > 0.0 ? (1.0 - cellO.y) * invR.y : cellO.y * invR.y
           );
           float tRoom = min(min(tSide.x, tSide.y), 1.05 * invR.z);
           vec3 roomHit = vec3(cellO, 0.0) + rLocal * tRoom;
           float roomSeed = hash21G(cellId + floor(vWorldPosGlass.xz * 0.015));
           float blindSeed = hash21G(cellId * 1.73 + 9.1);

           // Luminous coastal sky-reflecting low-E architectural glass + 3D interior ceiling & partition depth
           float skyHorizonGrad = clamp(0.35 + vWorldPosGlass.y * 0.0045, 0.25, 1.0);
           vec3 solarGlass = baseTint * mix(vec3(0.095, 0.165, 0.235), vec3(0.19, 0.30, 0.40), skyHorizonGrad);
           float depthShade = mix(0.54, 1.0, clamp(1.0 + roomHit.z * 0.55, 0.0, 1.0));
           float isCeilingFace = step(0.97, roomHit.y);
           float ceilingGrid = (0.86 + 0.14 * sin(roomHit.x * 18.85)) * depthShade;
           vec3 roomCol = solarGlass * ceilingGrid;

           // Subtle recessed office ceiling LED panel & mid-depth desk/partition silhouette
           if (roomSeed > 0.60 && isCeilingFace > 0.5) {
             float stripX = smoothstep(0.20, 0.28, roomHit.x) * (1.0 - smoothstep(0.72, 0.80, roomHit.x));
             roomCol += vec3(0.48, 0.45, 0.39) * stripX;
           }
           float midDeskZ = -0.45 / max(0.15, -rLocal.z);
           if (midDeskZ < tRoom && midDeskZ > 0.0) {
             vec2 deskPos = cellO + rLocal.xy * midDeskZ;
             if (deskPos.y < 0.36 && abs(deskPos.x - 0.5) < 0.36) {
               roomCol *= 0.66;
             }
           }

           // Partial roller-shades / motorized architectural blinds in ~45% of daylight windows
           if (blindSeed > 0.55) {
             float blindBottom = 0.38 + 0.44 * fract(blindSeed * 7.3);
             float inBlind = smoothstep(blindBottom - 0.02, blindBottom + 0.02, fUv.y);
             vec3 blindCol = baseTint * vec3(0.24, 0.235, 0.22) * (0.92 + 0.08 * sin(fUv.y * 90.0));
             roomCol = mix(roomCol, blindCol, inBlind * 0.72 * distMipFade);
           }

           // Realistic warm evening/night lit offices & condos with dynamic sunset/night occupancy + recessed 3D depth falloff
           float litCutoffG = mix(0.76, 0.42, clamp(uNightGlow, 0.0, 1.0));
           if (roomSeed > litCutoffG) {
             vec3 warmArchLight = mix(vec3(0.94, 0.77, 0.52), vec3(0.26, 0.19, 0.12), clamp(-roomHit.z, 0.0, 1.0) * 0.62);
             vec3 daylightOffice = mix(vec3(0.64, 0.77, 0.88), vec3(0.18, 0.24, 0.30), clamp(-roomHit.z, 0.0, 1.0) * 0.62);
             vec3 litInterior = roomSeed > 0.87 ? daylightOffice : warmArchLight;
             roomCol = mix(roomCol, litInterior * ceilingGrid, mix(0.72, 0.90, clamp(uNightGlow, 0.0, 1.0)));
           }

           // Anodized architectural gunmetal-aluminum mullions, spandrel back-pans & honed limestone slab bands
           vec3 bronzeMullion = vec3(0.17, 0.19, 0.22) * stoneGrainG;
           vec3 spandrelBackpan = baseTint * vec3(0.12, 0.17, 0.22) * stoneGrainG;
           vec3 limestoneSlab = vec3(0.50, 0.49, 0.47) * stoneGrainG;
           float rainStreak = mix(0.86, 1.0, smoothstep(0.0, 0.22, 1.0 - fUv.y));
           limestoneSlab *= rainStreak;

           vec3 frameCol = mix(mix(bronzeMullion, spandrelBackpan, spandrelBand * (1.0 - isMullion)), limestoneSlab, clamp(slabLedge, 0.0, 1.0));
           vec3 surfaceCol = mix(roomCol, frameCol, frameMask);
           if (isMechFloor > 0.5) {
             float louverSlat = 0.68 + 0.32 * sin(fUv.y * 78.0);
             vec3 mechLouverCol = vec3(0.20, 0.22, 0.25) * louverSlat * stoneGrainG;
             surfaceCol = mix(mechLouverCol, bronzeMullion, clamp(mullionEdge + slabLedge, 0.0, 1.0));
           }
           diffuseColor.rgb = surfaceCol;

           // Analytical 3D bevels + subtle per-pane thermal glass waviness for realistic skyscraper reflections!
           float paneWaveX = sin(cellId.x * 4.1 + cellId.y * 2.3 + fUv.x * 3.14159) * 0.032;
           float paneWaveY = cos(cellId.y * 3.7 + fUv.y * 3.14159) * 0.026;
           float mbX0 = (fUv.x - 0.07) * 38.0;
           float mbX1 = (fUv.x - 0.93) * 38.0;
           float sbY0 = (fUv.y - 0.095) * 36.0;
           float sbY1 = (fUv.y - 0.945) * 36.0;
           float mullBevelX = (exp(-mbX0 * mbX0) - exp(-mbX1 * mbX1)) * 0.55;
           float slabBevelY = (exp(-sbY0 * sbY0) - exp(-sbY1 * sbY1)) * 0.78;
           gFacadeBevel = mix(vec2(mullBevelX, slabBevelY), vec2(paneWaveX, paneWaveY), gGlassPaneMask);

           // Recessed glass edge AO & under-slab drop shadow
           float underSlabShadow = mix(0.62, 1.0, smoothstep(0.82, 0.93, 1.0 - (fUv.y - 0.10)));
           float edgeRecess = smoothstep(0.06, 0.13, fUv.x) * smoothstep(0.06, 0.13, 1.0 - fUv.x);
           gFacadeCavityAO = mix(1.0, (0.76 + 0.24 * edgeRecess) * underSlabShadow, gGlassPaneMask);
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(mix(0.36, 0.84, gStoneSpandrelMask), 0.035, gGlassPaneMask);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = mix(mix(0.68, 0.04, gStoneSpandrelMask), 0.14, gGlassPaneMask);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 worldNG = normalize(vWorldNormGlass);
         if (abs(worldNG.y) < 0.7) {
           float hCoordN = abs(worldNG.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
           vec3 detN = texture2D(uWallNor, vec2(hCoordN, vWorldPosGlass.y) / 2.8).xyz * 2.0 - 1.0;
           float stoneBumpAmt = mix(0.18, 0.62, gStoneSpandrelMask) * (1.0 - gGlassPaneMask);
           vec3 wUp = vec3(0.0, 1.0, 0.0);
           vec3 wTang = normalize(cross(wUp, worldNG));
           vec3 perturbedWorldN = normalize(
             worldNG
             + wTang * (detN.x * stoneBumpAmt + gFacadeBevel.x)
             + wUp * (detN.y * stoneBumpAmt + gFacadeBevel.y)
           );
           normal = normalize(mat3(viewMatrix) * perturbedWorldN);
         }
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#ifdef USE_CLEARCOAT
           vec3 clearcoatNormal = normal;
         #endif
        `,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= gGlassPaneMask;
         #endif
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormGlass.y) < 0.7 && gGlassPaneMask > 0.5) {
           float nightBoostG = mix(0.24, 0.72, clamp(uNightGlow, 0.0, 1.0));
           if (vWorldPosGlass.y < 8.4) {
             totalEmissiveRadiance += diffuseColor.rgb * (0.24 + 0.38 * clamp(uNightGlow, 0.0, 1.0));
           } else {
             float hCoordE = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
             vec2 cellIdE = floor(vec2(hCoordE / 3.65, (vWorldPosGlass.y - 8.4) / 4.75));
             float roomSeedE = hash21G(cellIdE + floor(vWorldPosGlass.xz * 0.015));
             float emissiveCutoffG = mix(0.80, 0.44, clamp(uNightGlow, 0.0, 1.0));
             if (roomSeedE > emissiveCutoffG) {
               totalEmissiveRadiance += diffuseColor.rgb * nightBoostG;
             }
           }
         }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float groundContactAOG = mix(0.84, 1.0, smoothstep(0.0, 0.9, vWorldPosGlass.y)) * mix(1.0, gFacadeCavityAO, 0.45);
         reflectedLight.indirectDiffuse *= groundContactAOG;
         reflectedLight.directDiffuse *= mix(1.0, groundContactAOG, 0.42);
         #if defined( USE_ENVMAP ) && defined( STANDARD )
           float dotNVg = saturate( dot( geometryNormal, geometryViewDir ) );
           reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVg, groundContactAOG, material.roughness );
         #endif
         #ifdef USE_CLEARCOAT
           clearcoatSpecularIndirect *= groundContactAOG;
         #endif
        `,
      );
  };

  return mat;
}

/**
 * Photorealistic Sun-Drenched Miami Art-Deco Limestone & Stucco Shader (Ocean Drive, Little Havana, Star Island):
 * - Samples 2K photographic stone/plaster grain & normal bump on stucco walls (`roughness = 0.85, metalness = 0.03`)
 * - Crisp HDRI sky-reflective recessed glass windows (`roughness = 0.04, clearcoat = 1.0`)
 * - 3D normal-beveled Art-Deco "eyebrow" sun-ledges, sills, friezes & Ground-Contact Ambient Occlusion!
 */
export function createArtDecoStuccoMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: wallDiff, nor: wallNor } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.12,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallDiff = { value: wallDiff };
    shader.uniforms.uWallNor = { value: wallNor };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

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
         uniform sampler2D uWallDiff;
         uniform sampler2D uWallNor;
         uniform float uNightGlow;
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
         float gDecoGlassMask = 0.0;
         vec2 gDecoBevel = vec2(0.0);
         float gDecoCavityAO = 1.0;

         float hXD = abs(vWorldNormDeco.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
         vec3 stuccoMacro = texture2D(uWallDiff, vec2(hXD, vWorldPosDeco.y) / 4.2).rgb;
         vec3 stuccoMicro = texture2D(uWallDiff, vec2(hXD, vWorldPosDeco.y) / 1.05).rgb;
         float plasterGrain = clamp(0.76 + dot(mix(stuccoMacro, stuccoMicro, 0.55), vec3(0.333)) * 1.72, 0.65, 1.24);

         // Vertical tropical rain-wash & gritty urban soot streaks along stucco facade
         float streakWave = 0.88 + 0.12 * sin(hXD * 2.9 + sin(hXD * 0.7) * 2.0);
         float dampPlinth = mix(0.62, 1.0, smoothstep(0.0, 1.15, vWorldPosDeco.y));
         vec3 stuccoCol = diffuseColor.rgb * 0.78 * plasterGrain * streakWave * dampPlinth;
         vec3 bleachedLimestone = vec3(0.58, 0.55, 0.51) * plasterGrain;

         if (abs(vWorldNormDeco.y) > 0.7) {
           // Sun-bleached gravel/terrazzo roof deck with parapet edge darkening
           vec3 roofD = texture2D(uWallDiff, vWorldPosDeco.xz / 3.6).rgb;
           diffuseColor.rgb = mix(stuccoCol, vec3(0.76, 0.74, 0.70), 0.72) * clamp(0.75 + dot(roofD, vec3(0.333)) * 1.7, 0.65, 1.22);
         } else if (vWorldPosDeco.y < 6.5) {
           // Grand 6.5m double-height Art-Deco hotel & boutique storefront arcade (4.85m tall showcase glass!)
           float bay = fract(hXD / 4.8);
           float inWinX = smoothstep(0.15, 0.18, bay) * (1.0 - smoothstep(0.82, 0.85, bay));
           float inWinY = smoothstep(0.45, 0.50, vWorldPosDeco.y) * (1.0 - smoothstep(4.85, 4.92, vWorldPosDeco.y));
           float opening = inWinX * inWinY;
           float bronzeFrame = opening * clamp(
             (1.0 - smoothstep(0.18, 0.21, bay)) + smoothstep(0.79, 0.82, bay) +
             (1.0 - smoothstep(0.018, 0.036, abs(bay - 0.5))) +
             (1.0 - smoothstep(0.50, 0.55, vWorldPosDeco.y)) + smoothstep(4.78, 4.85, vWorldPosDeco.y),
             0.0, 1.0
           );
           gDecoGlassMask = opening * (1.0 - bronzeFrame);

           float plinth = 1.0 - smoothstep(0.82, 0.92, vWorldPosDeco.y);
           float frieze = smoothstep(5.72, 5.84, vWorldPosDeco.y);
           vec3 wallCol = mix(stuccoCol, bleachedLimestone, clamp(plinth * 0.58 + frieze * 0.85, 0.0, 1.0));

           vec3 storeInterior = mix(vec3(0.58, 0.45, 0.30), vec3(0.09, 0.11, 0.14), clamp(vWorldPosDeco.y / 4.85, 0.0, 1.0));
           vec3 bronzeCol = vec3(0.12, 0.10, 0.085);
           vec3 openingCol = mix(storeInterior, bronzeCol, bronzeFrame);
           diffuseColor.rgb = mix(wallCol, openingCol, opening);

           float dBy0 = (vWorldPosDeco.y - 5.75) * 14.0;
           float dBy1 = (vWorldPosDeco.y - 6.42) * 14.0;
           float dBx0 = (bay - 0.17) * 35.0;
           float dBx1 = (bay - 0.83) * 35.0;
           gDecoBevel.y = (exp(-dBy0 * dBy0) - exp(-dBy1 * dBy1)) * 0.76;
           gDecoBevel.x = (exp(-dBx0 * dBx0) - exp(-dBx1 * dBx1)) * 0.55 * inWinY;
           gDecoCavityAO = mix(1.0, 0.68, opening * (1.0 - smoothstep(4.35, 4.85, vWorldPosDeco.y)) * 0.35 + smoothstep(5.35, 5.75, vWorldPosDeco.y) * 0.35);
         } else {
           // Upper 4.45m grand hotel & apartment stories with sculpted 3D Art-Deco "eyebrow" sun-ledges!
           vec2 winUv = vec2(hXD / 3.85, (vWorldPosDeco.y - 6.5) / 4.45);
           vec2 winId = floor(winUv);
           vec2 f = fract(winUv);

           // Projecting horizontal Art-Deco concrete eyebrow ledge (y = 0.76..0.85) & window sill (y = 0.17..0.22)
           float eyebrow = smoothstep(0.755, 0.775, f.y) * (1.0 - smoothstep(0.84, 0.86, f.y))
                         * smoothstep(0.07, 0.09, f.x) * (1.0 - smoothstep(0.91, 0.93, f.x));
           float sill = smoothstep(0.165, 0.18, f.y) * (1.0 - smoothstep(0.215, 0.23, f.y))
                      * smoothstep(0.16, 0.18, f.x) * (1.0 - smoothstep(0.82, 0.84, f.x));
           // Fluted vertical pilaster band between window bays
           float pilaster = (1.0 - smoothstep(0.04, 0.06, f.x)) + smoothstep(0.94, 0.96, f.x);

           // Window opening & crisp architectural muntin frame
           float winBox = smoothstep(0.20, 0.22, f.x) * (1.0 - smoothstep(0.78, 0.80, f.x))
                        * smoothstep(0.22, 0.24, f.y) * (1.0 - smoothstep(0.73, 0.75, f.y));
           float frameBorder = clamp(
             (1.0 - smoothstep(0.22, 0.255, f.x)) + smoothstep(0.745, 0.78, f.x) +
             (1.0 - smoothstep(0.24, 0.275, f.y)) + smoothstep(0.695, 0.73, f.y) +
             (1.0 - smoothstep(0.018, 0.032, abs(f.x - 0.5))) +
             (1.0 - smoothstep(0.018, 0.032, abs(f.y - 0.485))),
             0.0, 1.0
           );
           gDecoGlassMask = winBox * (1.0 - frameBorder);

           float rSeed = hash21D(winId + floor(vWorldPosDeco.xz * 0.02));
           vec3 decoView = normalize(vWorldPosDeco - cameraPosition);
           vec2 decoParallax = clamp(f + vec2(decoView.x + decoView.z, decoView.y) * 0.11, 0.0, 1.0);
           // Dark solar-tinted reflective glass in daylight + sheer curtain slats + recessed warm ceiling gradient
           float curtainSlat = 0.88 + 0.12 * sin(decoParallax.x * 55.0);
           vec3 darkSkyGlass = vec3(0.038, 0.062, 0.088) * curtainSlat;
           if (rSeed > 0.45 && rSeed <= 0.76) {
             // Sunlit sheer white linen hotel drapes behind glass
             float drapeMask = (1.0 - smoothstep(0.24, 0.42, decoParallax.x)) + smoothstep(0.58, 0.76, decoParallax.x);
             darkSkyGlass = mix(darkSkyGlass, vec3(0.22, 0.21, 0.19) * curtainSlat, clamp(drapeMask, 0.0, 1.0) * 0.65);
           }
           vec3 warmRoomGlow = mix(vec3(0.94, 0.75, 0.46), vec3(0.26, 0.17, 0.10), 1.0 - decoParallax.y) * curtainSlat;
           float decoLitCutoff = mix(0.78, 0.46, clamp(uNightGlow, 0.0, 1.0));
           vec3 glassCol = rSeed > decoLitCutoff ? warmRoomGlow : darkSkyGlass;

           // Under-sill weathering drip stain on stucco
           float sillStain = 1.0 - 0.14 * smoothstep(0.18, 0.82, f.x) * (1.0 - smoothstep(0.02, 0.17, f.y)) * step(f.y, 0.18);
           vec3 trimMaskCol = mix(stuccoCol * sillStain, bleachedLimestone, clamp(eyebrow * 0.90 + sill * 0.85 + pilaster * 0.35, 0.0, 1.0));
           vec3 muntinCol = vec3(0.82, 0.80, 0.76) * plasterGrain;
           vec3 fullWindow = mix(glassCol, muntinCol, frameBorder);
           diffuseColor.rgb = mix(trimMaskCol, fullWindow, winBox);

           // Strong 3D normal bevels on Art-Deco eyebrows (+Y top, -Y soffit), window sills & recessed jambs!
           float etD = (f.y - 0.85) * 42.0;
           float ebD = (f.y - 0.76) * 42.0;
           float stD = (f.y - 0.22) * 45.0;
           float wrD = (f.y - 0.73) * 45.0;
           float jlD = (f.x - 0.22) * 42.0;
           float jrD = (f.x - 0.78) * 42.0;
           float eyeTop = exp(-etD * etD) * step(0.07, f.x) * step(f.x, 0.93);
           float eyeBot = exp(-ebD * ebD) * step(0.07, f.x) * step(f.x, 0.93);
           float sillTop = exp(-stD * stD) * step(0.16, f.x) * step(f.x, 0.84);
           float winTopRecess = exp(-wrD * wrD) * winBox;
           float jambL = exp(-jlD * jlD) * winBox;
           float jambR = exp(-jrD * jrD) * winBox;
           gDecoBevel.y = (eyeTop - eyeBot) * 0.95 + sillTop * 0.65 - winTopRecess * 0.65;
           gDecoBevel.x = (jambL - jambR) * 0.62;

           // Real cast drop-shadow beneath Art-Deco eyebrow sun-ledge + recessed window cavity AO!
           float eyebrowCast = (f.x > 0.08 && f.x < 0.92 && f.y > 0.58 && f.y < 0.76)
             ? mix(1.0, 0.56, smoothstep(0.58, 0.755, f.y))
             : 1.0;
           float recessAO = winBox > 0.5
             ? mix(0.68, 1.0, smoothstep(0.21, 0.30, f.x) * smoothstep(0.21, 0.30, 1.0 - f.x) * (1.0 - smoothstep(0.66, 0.74, f.y) * 0.45))
             : 1.0;
           gDecoCavityAO = eyebrowCast * recessAO;
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(0.85, 0.04, gDecoGlassMask);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = mix(0.03, 0.14, gDecoGlassMask);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 worldND = normalize(vWorldNormDeco);
         if (abs(worldND.y) < 0.7) {
           float hXDN = abs(worldND.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
           vec3 stucN1 = texture2D(uWallNor, vec2(hXDN, vWorldPosDeco.y) / 3.4).xyz * 2.0 - 1.0;
           vec3 stucN2 = texture2D(uWallNor, vec2(hXDN, vWorldPosDeco.y) / 0.88).xyz * 2.0 - 1.0;
           vec2 stucBump = (stucN1.xy * 0.45 + stucN2.xy * 0.65) * (1.0 - gDecoGlassMask) * 0.62;
           vec3 wUpD = vec3(0.0, 1.0, 0.0);
           vec3 wTangD = normalize(cross(wUpD, worldND));
           vec3 perturbedDecoN = normalize(
             worldND
             + wTangD * (stucBump.x + gDecoBevel.x)
             + wUpD * (stucBump.y + gDecoBevel.y)
           );
           normal = normalize(mat3(viewMatrix) * perturbedDecoN);
         }
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#ifdef USE_CLEARCOAT
           vec3 clearcoatNormal = normal;
         #endif
        `,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= gDecoGlassMask;
         #endif
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormDeco.y) < 0.7 && gDecoGlassMask > 0.5) {
           float hXE = abs(vWorldNormDeco.x) > 0.5 ? vWorldPosDeco.z : vWorldPosDeco.x;
           if (vWorldPosDeco.y < 5.0) {
             totalEmissiveRadiance += vec3(0.24, 0.18, 0.11);
           } else if (vWorldPosDeco.y >= 6.5) {
             vec2 winIdE = floor(vec2(hXE / 3.85, (vWorldPosDeco.y - 6.5) / 4.45));
             float rSeedE = hash21D(winIdE + floor(vWorldPosDeco.xz * 0.02));
             if (rSeedE > mix(0.78, 0.46, clamp(uNightGlow, 0.0, 1.0))) {
               totalEmissiveRadiance += diffuseColor.rgb * mix(0.28, 0.68, clamp(uNightGlow, 0.0, 1.0));
             }
           }
         }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float groundContactAOD = mix(0.84, 1.0, smoothstep(0.0, 0.9, vWorldPosDeco.y)) * mix(1.0, gDecoCavityAO, 0.45);
         reflectedLight.indirectDiffuse *= groundContactAOD;
         reflectedLight.directDiffuse *= mix(1.0, groundContactAOD, 0.45);
         #if defined( USE_ENVMAP ) && defined( STANDARD )
           float dotNVd = saturate( dot( geometryNormal, geometryViewDir ) );
           reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVd, groundContactAOD, material.roughness );
         #endif
         #ifdef USE_CLEARCOAT
           clearcoatSpecularIndirect *= groundContactAOD;
         #endif
        `,
      );
  };

  return mat;
}

/**
 * Photorealistic 1–2 Story Florida Residential Stucco/Clapboard Wall Shader:
 * - Photographic stucco micro-grain & normal bump (`roughness = 0.86`)
 * - Crisp sky-reflecting recessed windows (`roughness = 0.04, clearcoat = 1.0`), louvered shutters, foundation plinth & Ground AO!
 */
export function createSuburbanHouseMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: wallDiff, nor: wallNor } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.08,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallDiff = { value: wallDiff };
    shader.uniforms.uWallNor = { value: wallNor };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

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
         uniform sampler2D uWallDiff;
         uniform sampler2D uWallNor;
         varying vec3 vWorldPosSub;
         varying vec3 vWorldNormSub;
         float hash21S(vec2 p) {
           p = fract(p * vec2(312.41, 619.17));
           p += dot(p, p + 29.43);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float gSubGlassMask = 0.0;
         vec2 gSubBevel = vec2(0.0);
         float gSubCavityAO = 1.0;

         if (abs(vWorldNormSub.y) < 0.7) {
           float hxS = abs(vWorldNormSub.x) > 0.5 ? vWorldPosSub.z : vWorldPosSub.x;
           vec3 stucS = texture2D(uWallDiff, vec2(hxS, vWorldPosSub.y) / 1.8).rgb;
           float grainS = clamp(0.76 + dot(stucS, vec3(0.333)) * 1.72, 0.66, 1.24);
           float sidingLap = 0.96 + 0.04 * sin(vWorldPosSub.y * 28.0);
           vec3 wallColS = diffuseColor.rgb * grainS * sidingLap;

           // Concrete block foundation plinth at base (y < 0.68m)
           float plinthS = 1.0 - smoothstep(0.62, 0.70, vWorldPosSub.y);
           wallColS = mix(wallColS, vec3(0.48, 0.46, 0.43) * grainS, plinthS);

           float cellX = fract(hxS / 4.2);
           float cellIdX = floor(hxS / 4.2);
           float styY = mod(vWorldPosSub.y, 4.35);
           float styIdY = floor(vWorldPosSub.y / 4.35);

           float winBoxS = smoothstep(0.26, 0.28, cellX) * (1.0 - smoothstep(0.72, 0.74, cellX))
                         * smoothstep(1.12, 1.16, styY) * (1.0 - smoothstep(3.22, 3.26, styY));
           float trimBoxS = smoothstep(0.21, 0.23, cellX) * (1.0 - smoothstep(0.77, 0.79, cellX))
                          * smoothstep(1.02, 1.06, styY) * (1.0 - smoothstep(3.32, 3.36, styY));
           float shutterMask = (
             smoothstep(0.12, 0.135, cellX) * (1.0 - smoothstep(0.205, 0.22, cellX)) +
             smoothstep(0.78, 0.795, cellX) * (1.0 - smoothstep(0.865, 0.88, cellX))
           ) * smoothstep(1.08, 1.12, styY) * (1.0 - smoothstep(3.25, 3.29, styY));

           float muntinS = winBoxS * clamp(
             (1.0 - smoothstep(0.016, 0.030, abs(cellX - 0.5))) +
             (1.0 - smoothstep(0.025, 0.048, abs(styY - 2.18))),
             0.0, 1.0
           );
           gSubGlassMask = winBoxS * (1.0 - muntinS);

           float wSeed = hash21S(vec2(cellIdX, styIdY) + floor(vWorldPosSub.xz * 0.05));
           vec3 glassDarkS = mix(vec3(0.10, 0.17, 0.24), vec3(0.22, 0.34, 0.44), clamp((styY - 1.12) / 2.14, 0.0, 1.0));
           vec3 glassLitS = vec3(0.88, 0.71, 0.44);
           vec3 paneColS = wSeed > 0.72 ? glassLitS : glassDarkS;

           float louver = 0.85 + 0.15 * sin(styY * 65.0);
           vec3 shutterCol = vec3(0.18, 0.24, 0.22) * grainS * louver;
           vec3 trimCol = vec3(0.88, 0.86, 0.82) * grainS;

           diffuseColor.rgb = mix(wallColS, shutterCol, clamp(shutterMask, 0.0, 1.0));
           diffuseColor.rgb = mix(diffuseColor.rgb, trimCol, clamp(trimBoxS - winBoxS + muntinS, 0.0, 1.0));
           diffuseColor.rgb = mix(diffuseColor.rgb, paneColS, gSubGlassMask);

           float subD0 = (styY - 1.05) * 28.0;
           float subD1 = (styY - 3.30) * 28.0;
           gSubBevel.y = (exp(-subD0 * subD0) - exp(-subD1 * subD1)) * 0.62 * trimBoxS
                       + cos(vWorldPosSub.y * 24.0) * 0.08 * (1.0 - trimBoxS);
           gSubCavityAO = mix(1.0, 0.72, gSubGlassMask * smoothstep(2.85, 3.24, styY));
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(0.86, 0.04, gSubGlassMask);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = mix(0.03, 0.12, gSubGlassMask);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 worldNS = normalize(vWorldNormSub);
         if (abs(worldNS.y) < 0.7) {
           float hxSN = abs(worldNS.x) > 0.5 ? vWorldPosSub.z : vWorldPosSub.x;
           vec3 subN = texture2D(uWallNor, vec2(hxSN, vWorldPosSub.y) / 1.35).xyz * 2.0 - 1.0;
           float subBump = 0.55 * (1.0 - gSubGlassMask);
           vec3 wUpS = vec3(0.0, 1.0, 0.0);
           vec3 wTangS = normalize(cross(wUpS, worldNS));
           vec3 perturbedSubN = normalize(
             worldNS + wTangS * (subN.x * subBump) + wUpS * (subN.y * subBump + gSubBevel.y)
           );
           normal = normalize(mat3(viewMatrix) * perturbedSubN);
         }
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#ifdef USE_CLEARCOAT
           vec3 clearcoatNormal = normal;
         #endif
        `,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= gSubGlassMask;
         #endif
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormSub.y) < 0.7 && gSubGlassMask > 0.5) {
           float hxSE = abs(vWorldNormSub.x) > 0.5 ? vWorldPosSub.z : vWorldPosSub.x;
           float wSeedE = hash21S(vec2(floor(hxSE / 4.2), floor(vWorldPosSub.y / 4.35)) + floor(vWorldPosSub.xz * 0.05));
           if (wSeedE > 0.72) {
             totalEmissiveRadiance += vec3(0.28, 0.20, 0.10);
           }
         }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float groundContactAOS = mix(0.85, 1.0, smoothstep(0.0, 0.85, vWorldPosSub.y)) * mix(1.0, gSubCavityAO, 0.45);
         reflectedLight.indirectDiffuse *= groundContactAOS;
         reflectedLight.directDiffuse *= mix(1.0, groundContactAOS, 0.42);
         #if defined( USE_ENVMAP ) && defined( STANDARD )
           float dotNVs = saturate( dot( geometryNormal, geometryViewDir ) );
           reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVs, groundContactAOS, material.roughness );
         #endif
         #ifdef USE_CLEARCOAT
           clearcoatSpecularIndirect *= groundContactAOS;
         #endif
        `,
      );
  };

  return mat;
}

/**
 * Architectural Travertine & Bronze Skyscraper Podium Material:
 * Replaces untextured dark podium cubes with honed limestone/granite ashlar blocks, recessed sky-reflecting
 * retail colonnade windows, 3D stone joint bevels, and heavy Ground-Contact Ambient Occlusion!
 */
export function createArchitecturalPodiumMaterial(texLoader?: THREE.TextureLoader): THREE.MeshPhysicalMaterial {
  const { diff: wallDiff, nor: wallNor } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.15,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallDiff = { value: wallDiff };
    shader.uniforms.uWallNor = { value: wallNor };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPosPod;\nvarying vec3 vWorldNormPod;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpPod = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpPod = instanceMatrix * wpPod;
         #endif
         wpPod = modelMatrix * wpPod;
         vWorldPosPod = wpPod.xyz;
         mat3 nMatP = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMatP = nMatP * mat3(instanceMatrix);
         #endif
         vWorldNormPod = normalize(nMatP * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uWallDiff;
         uniform sampler2D uWallNor;
         varying vec3 vWorldPosPod;
         varying vec3 vWorldNormPod;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float gPodGlass = 0.0;
         vec2 gPodBevel = vec2(0.0);

         float hXP = abs(vWorldNormPod.x) > 0.5 ? vWorldPosPod.z : vWorldPosPod.x;
         vec3 stoneP = texture2D(uWallDiff, vec2(hXP, vWorldPosPod.y) / 2.6).rgb;
         float grainP = clamp(0.75 + dot(stoneP, vec3(0.333)) * 1.78, 0.64, 1.26);

         if (abs(vWorldNormPod.y) > 0.7) {
           vec3 deckTex = texture2D(uWallDiff, vWorldPosPod.xz / 4.0).rgb;
           diffuseColor.rgb = vec3(0.56, 0.54, 0.50) * clamp(0.74 + dot(deckTex, vec3(0.333)) * 1.8, 0.62, 1.24);
         } else {
           // Honed warm charcoal-travertine stone piers + monumental 7.4m x 6.0m double-height colonnade portals!
           float bayP = fract(hXP / 6.0);
           float lvlY = mod(vWorldPosPod.y, 7.4);
           float inBayX = smoothstep(0.16, 0.19, bayP) * (1.0 - smoothstep(0.81, 0.84, bayP));
           float inBayY = smoothstep(0.45, 0.52, lvlY) * (1.0 - smoothstep(6.05, 6.18, lvlY));
           float openingP = inBayX * inBayY;
           float mullionP = openingP * clamp(
             (1.0 - smoothstep(0.015, 0.03, abs(bayP - 0.5))) +
             (1.0 - smoothstep(0.03, 0.06, abs(lvlY - 4.25))),
             0.0, 1.0
           );
           gPodGlass = openingP * (1.0 - mullionP);

           // Massive cut granite ashlar stone blocks every 2.0m x 1.15m
           vec2 ashlarF = fract(vec2(hXP / 2.0, vWorldPosPod.y / 1.15));
           float jointP = step(ashlarF.x, 0.026) + step(ashlarF.y, 0.034);
           vec3 honedLimestone = vec3(0.54, 0.51, 0.47) * grainP * mix(1.0, 0.76, clamp(jointP, 0.0, 1.0));
           vec3 bronzeFrameP = vec3(0.11, 0.10, 0.09) * grainP;
           vec3 retailGlassCol = vWorldPosPod.y < 7.6
             ? mix(vec3(0.48, 0.38, 0.26), vec3(0.08, 0.12, 0.16), clamp(lvlY / 6.1, 0.0, 1.0))
             : vec3(0.09, 0.15, 0.22);

           float podSplashGrime = mix(0.68, 1.0, smoothstep(0.0, 1.25, vWorldPosPod.y));
           diffuseColor.rgb = mix(honedLimestone, mix(retailGlassCol, bronzeFrameP, mullionP), openingP) * podSplashGrime;
           float podX0 = (bayP - 0.18) * 32.0;
           float podX1 = (bayP - 0.82) * 32.0;
           float podY0 = (lvlY - 6.10) * 24.0;
           gPodBevel.x = (exp(-podX0 * podX0) - exp(-podX1 * podX1)) * 0.65 * inBayY;
           gPodBevel.y = -exp(-podY0 * podY0) * 0.72 * inBayX;
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(0.78, 0.04, gPodGlass);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = mix(0.05, 0.15, gPodGlass);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 worldNP = normalize(vWorldNormPod);
         if (abs(worldNP.y) < 0.7) {
           float hXPN = abs(worldNP.x) > 0.5 ? vWorldPosPod.z : vWorldPosPod.x;
           vec3 podN = texture2D(uWallNor, vec2(hXPN, vWorldPosPod.y) / 2.1).xyz * 2.0 - 1.0;
           float pBump = 0.62 * (1.0 - gPodGlass);
           vec3 wUpP = vec3(0.0, 1.0, 0.0);
           vec3 wTangP = normalize(cross(wUpP, worldNP));
           normal = normalize(mat3(viewMatrix) * normalize(worldNP + wTangP * (podN.x * pBump + gPodBevel.x) + wUpP * (podN.y * pBump + gPodBevel.y)));
         }
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#ifdef USE_CLEARCOAT
           vec3 clearcoatNormal = normal;
         #endif
        `,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= gPodGlass;
         #endif
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float podAO = mix(0.84, 1.0, smoothstep(0.0, 0.9, vWorldPosPod.y));
         reflectedLight.indirectDiffuse *= podAO;
         reflectedLight.directDiffuse *= mix(1.0, podAO, 0.45);
         #if defined( USE_ENVMAP ) && defined( STANDARD )
           float dotNVp = saturate( dot( geometryNormal, geometryViewDir ) );
           reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVp, podAO, material.roughness );
         #endif
         #ifdef USE_CLEARCOAT
           clearcoatSpecularIndirect *= podAO;
         #endif
        `,
      );
  };

  return mat;
}

/**
 * Photorealistic Weathered Civil-Engineering Poured Concrete Material (Highway Pillars, Viaducts, Seawalls):
 * Samples 2K stone grain + normal bump + formwork seams + vertical rain/exhaust streaks + Ground-Contact AO!
 */
export function createWeatheredConcreteMaterial(
  texLoader?: THREE.TextureLoader,
  baseHex = 0xa8a39b,
): THREE.MeshStandardMaterial {
  const { diff: wallDiff, nor: wallNor } = getSharedDetailMaps(texLoader);

  const mat = new THREE.MeshStandardMaterial({
    color: baseHex,
    roughness: 0.86,
    metalness: 0.04,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallDiff = { value: wallDiff };
    shader.uniforms.uWallNor = { value: wallNor };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPosConc;\nvarying vec3 vWorldNormConc;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpConc = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpConc = instanceMatrix * wpConc;
         #endif
         wpConc = modelMatrix * wpConc;
         vWorldPosConc = wpConc.xyz;
         mat3 nMatCc = mat3(modelMatrix);
         #ifdef USE_INSTANCING
           nMatCc = nMatCc * mat3(instanceMatrix);
         #endif
         vWorldNormConc = normalize(nMatCc * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uWallDiff;
         uniform sampler2D uWallNor;
         varying vec3 vWorldPosConc;
         varying vec3 vWorldNormConc;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 concUv = abs(vWorldNormConc.y) > 0.7
           ? vWorldPosConc.xz
           : vec2(abs(vWorldNormConc.x) > 0.5 ? vWorldPosConc.z : vWorldPosConc.x, vWorldPosConc.y);
         vec3 cTex1 = texture2D(uWallDiff, concUv / 4.5).rgb;
         vec3 cTex2 = texture2D(uWallDiff, concUv / 1.15).rgb;
         float cGrain = clamp(0.74 + dot(mix(cTex1, cTex2, 0.52), vec3(0.333)) * 1.80, 0.62, 1.26);

         // Concrete formwork panel seams (2.4m x 1.2m) & vertical water/exhaust streaks
         vec2 formF = fract(concUv / vec2(2.4, 1.2));
         float formSeam = step(formF.x, 0.025) + step(formF.y, 0.035);
         float rainStreakC = 0.90 + 0.10 * sin(concUv.x * 3.8 + sin(concUv.x * 1.1) * 1.6);
         diffuseColor.rgb *= cGrain * rainStreakC * mix(1.0, 0.80, clamp(formSeam, 0.0, 1.0));
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 worldNC = normalize(vWorldNormConc);
         vec2 concUvN = abs(worldNC.y) > 0.7
           ? vWorldPosConc.xz
           : vec2(abs(worldNC.x) > 0.5 ? vWorldPosConc.z : vWorldPosConc.x, vWorldPosConc.y);
         vec3 cNor = texture2D(uWallNor, concUvN / 1.8).xyz * 2.0 - 1.0;
         if (abs(worldNC.y) > 0.7) {
           normal = normalize(mat3(viewMatrix) * normalize(vec3(cNor.x * 0.65, worldNC.y, cNor.y * 0.65)));
         } else {
           vec3 wUpC = vec3(0.0, 1.0, 0.0);
           vec3 wTangC = normalize(cross(wUpC, worldNC));
           normal = normalize(mat3(viewMatrix) * normalize(worldNC + wTangC * (cNor.x * 0.68) + wUpC * (cNor.y * 0.68)));
         }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float concAO = mix(0.84, 1.0, smoothstep(-0.2, 0.9, vWorldPosConc.y));
         reflectedLight.indirectDiffuse *= concAO;
         reflectedLight.directDiffuse *= mix(1.0, concAO, 0.45);
        `,
      );
  };

  return mat;
}

/**
 * Soft Ground-Contact Ambient Occlusion Shadow Quad Material (`depthWrite: false, polygonOffset`).
 * Grounds parked vehicles, transit bus shelters, sidewalk props, and building footprints onto pavement!
 */
export function createGroundContactShadowMaterial(mode: 'vehicle' | 'building' = 'vehicle'): THREE.MeshBasicMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = (x / (s - 1)) * 2 - 1;
      const ny = (y / (s - 1)) * 2 - 1;
      let alpha: number;
      if (mode === 'vehicle') {
        // Rounded-box superellipse chassis contact shadow: dense under tires/sills, smooth penumbra outward
        const rx = Math.abs(nx);
        const ry = Math.abs(ny);
        const qx = Math.max(0, rx - 0.46) / 0.54;
        const qy = Math.max(0, ry - 0.58) / 0.42;
        const dist = Math.hypot(qx, qy);
        const core = Math.max(0, 1 - dist);
        alpha = Math.pow(core, 1.75) * 0.52;
      } else {
        // Subtle architectural building footprint perimeter AO seam (never blackens shaded sidewalks)
        const rx = Math.abs(nx);
        const ry = Math.abs(ny);
        const qx = Math.max(0, rx - 0.72) / 0.28;
        const qy = Math.max(0, ry - 0.72) / 0.28;
        const dist = Math.hypot(qx, qy);
        const core = Math.max(0, 1 - dist);
        alpha = Math.pow(core, 1.65) * 0.18;
      }
      const idx = (y * s + x) * 4;
      img.data[idx] = 4;
      img.data[idx + 1] = 5;
      img.data[idx + 2] = 7;
      img.data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: mode === 'vehicle' ? -3 : -2,
    polygonOffsetUnits: mode === 'vehicle' ? -3 : -2,
  });
}

/**
 * Procedural Botanical Royal/Coconut Palm Ringed Bark PBR Material (Albedo + Normal Map).
 */
export function createPalmBarkMaterial(): THREE.MeshStandardMaterial {
  const w = 128;
  const h = 512;
  const cCol = document.createElement('canvas');
  cCol.width = w;
  cCol.height = h;
  const ctx = cCol.getContext('2d')!;

  const cNor = document.createElement('canvas');
  cNor.width = w;
  cNor.height = h;
  const nctx = cNor.getContext('2d')!;
  const nImg = nctx.createImageData(w, h);
  const heightField = new Float32Array(w * h);

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1); // v=0 at bottom, v=1 at crown
    const isCrownshaft = v > 0.85;
    const ringWave = Math.sin(v * 145.0);
    for (let x = 0; x < w; x++) {
      const fiber = (rand() - 0.5) * 0.25 + Math.sin((x / w) * Math.PI * 18.0) * 0.12;
      if (isCrownshaft) {
        // Smooth olive-green / waxy Royal Palm crownshaft at top of trunk!
        const ct = (v - 0.85) / 0.15;
        const r = Math.round(74 - ct * 14 + fiber * 12);
        const g = Math.round(104 + ct * 12 + fiber * 14);
        const b = Math.round(52 - ct * 8 + fiber * 10);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x, y, 1, 1);
        heightField[y * w + x] = 0.5 + fiber * 0.08;
      } else {
        // Weathered grey-taupe ringed South Florida palm bark with darker leaf-scar crevices & moss base
        const baseDarken = v < 0.12 ? 0.72 + (v / 0.12) * 0.28 : 1.0;
        const scar = ringWave > 0.62 ? -18 : ringWave * 8;
        const r = Math.min(255, Math.max(0, Math.round((132 + scar + fiber * 26) * baseDarken)));
        const g = Math.min(255, Math.max(0, Math.round((121 + scar + fiber * 24) * baseDarken)));
        const b = Math.min(255, Math.max(0, Math.round((107 + scar + fiber * 22) * baseDarken)));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x, y, 1, 1);
        heightField[y * w + x] = 0.5 + ringWave * 0.28 + fiber * 0.18;
      }
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = heightField[y * w + ((x - 1 + w) % w)];
      const r = heightField[y * w + ((x + 1) % w)];
      const t = heightField[Math.max(0, y - 1) * w + x];
      const b = heightField[Math.min(h - 1, y + 1) * w + x];
      const nx = (l - r) * 2.2;
      const ny = (t - b) * 2.6;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      nImg.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(cNor);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.86,
    metalness: 0.02,
  });
}

/**
 * Corrugated ISO Shipping Container Steel Material (supports `instanceColor` + Ground AO).
 */
export function createCorrugatedContainerMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.54,
    metalness: 0.48,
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
         float rib = 0.82 + 0.18 * sin((vWorldPosCont.x + vWorldPosCont.z) * 22.0);
         float seam = step(fract(vWorldPosCont.y / 2.6), 0.06) + step(0.94, fract(vWorldPosCont.y / 2.6));
         float contAO = mix(0.55, 1.0, smoothstep(0.0, 2.2, vWorldPosCont.y));
         diffuseColor.rgb *= mix(rib, 0.58, clamp(seam, 0.0, 1.0)) * contAO;
        `,
      );
  };

  return mat;
}

/**
 * 1-Draw-Call GPU Billboarded Volumetric Cloud Material for `THREE.InstancedMesh`!
 * Tuned for natural humid South Florida golden-hour cumulus (warm sunlit ivory tops, soft atmospheric taupe bases).
 */
export function createBillboardCloudMaterial(): THREE.MeshBasicMaterial {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, s, s);
  const lobes = [
    [128, 134, 118, 0.56],
    [92, 142, 78, 0.40],
    [166, 140, 82, 0.40],
    [128, 102, 86, 0.48],
    [106, 114, 68, 0.36],
    [152, 116, 70, 0.36],
  ];
  for (const [lx, ly, lr, alpha] of lobes) {
    const grad = ctx.createRadialGradient(lx, ly - lr * 0.16, 6, lx, ly, lr);
    grad.addColorStop(0, `rgba(255, 250, 244, ${alpha})`);
    grad.addColorStop(0.50, `rgba(238, 224, 214, ${alpha * 0.54})`);
    grad.addColorStop(0.84, `rgba(176, 160, 154, ${alpha * 0.18})`);
    grad.addColorStop(1, 'rgba(158, 139, 132, 0.0)');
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
    opacity: 0.76,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudSunDir = sharedSunDirectionUniform;
    shader.uniforms.uCloudWetness = sharedRoadWetnessUniform;
    shader.uniforms.uCloudNight = sharedCityNightGlowUniform;
    shader.uniforms.uCloudTime = sharedWorldTimeUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vCloudLocalUv;
         varying vec3 vCloudWorldDir;
         varying float vCloudSeed;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4(transformed, 1.0);
         vCloudLocalUv = uv;
         #ifdef USE_INSTANCING
           vec3 cloudWorldCenter = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
           float cloudSX = length(instanceMatrix[0].xyz);
           float cloudSY = length(instanceMatrix[1].xyz);
           mvPosition = viewMatrix * vec4(cloudWorldCenter, 1.0);
           mvPosition.xy += transformed.xy * vec2(cloudSX, cloudSY);
           vCloudWorldDir = normalize(cloudWorldCenter - cameraPosition);
           vCloudSeed = fract(sin(dot(cloudWorldCenter.xz, vec2(0.0129, 0.0371))) * 4375.85);
         #else
           mvPosition = modelViewMatrix * mvPosition;
           vCloudWorldDir = vec3(0.0, 0.4, -0.9);
           vCloudSeed = 0.5;
         #endif
         gl_Position = projectionMatrix * mvPosition;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uCloudSunDir;
         uniform float uCloudWetness;
         uniform float uCloudNight;
         uniform float uCloudTime;
         varying vec2 vCloudLocalUv;
         varying vec3 vCloudWorldDir;
         varying float vCloudSeed;
         float cloudHash(vec2 p) {
           p = fract(p * vec2(127.1, 311.7));
           p += dot(p, p + 34.23);
           return fract(p.x * p.y);
         }
         float cloudNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(cloudHash(i), cloudHash(i + vec2(1.0, 0.0)), f.x),
             mix(cloudHash(i + vec2(0.0, 1.0)), cloudHash(i + vec2(1.0, 1.0)), f.x),
             f.y
           );
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Multi-octave FBM cauliflower billow detail + forward-scattered golden silver-lining rim
         vec2 cUv = vCloudLocalUv * 3.8 + vec2(vCloudSeed * 11.3 + uCloudTime * 0.008, vCloudSeed * 7.1);
         float fbm = cloudNoise(cUv) * 0.58 + cloudNoise(cUv * 2.15 + 3.7) * 0.28 + cloudNoise(cUv * 4.4 - 1.9) * 0.14;
         diffuseColor.a *= smoothstep(0.16, 0.62, fbm + diffuseColor.a * 0.42);

         float topGrad = smoothstep(0.18, 0.86, vCloudLocalUv.y);
         vec3 stormBelly = mix(vec3(0.62, 0.58, 0.58), vec3(0.32, 0.36, 0.44), clamp(uCloudWetness, 0.0, 1.0));
         diffuseColor.rgb *= mix(stormBelly, vec3(1.06, 1.03, 0.99), topGrad);
         diffuseColor.rgb *= mix(1.0, 0.34, clamp(uCloudNight, 0.0, 1.0));

         float sunAlign = max(0.0, dot(normalize(vCloudWorldDir), normalize(uCloudSunDir)));
         float s2 = sunAlign * sunAlign;
         float silverEdge = (1.0 - clamp(diffuseColor.a, 0.0, 1.0)) * (0.35 + 0.65 * topGrad);
         vec3 rimCol = mix(vec3(1.0, 0.80, 0.54), vec3(0.45, 0.62, 0.88), clamp(uCloudNight, 0.0, 1.0));
         diffuseColor.rgb += rimCol * (s2 * s2 * 0.72 + s2 * 0.22) * silverEdge;
        `,
      );
  };

  return mat;
}

/**
 * Subtle warm golden-hour streetlamp ground-glint decal material (understated in daylight, zero neon circles).
 */
export function createLightPoolDecalMaterial(): THREE.MeshBasicMaterial {
  let tex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext?.('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255, 240, 215, 0.18)');
      g.addColorStop(0.42, 'rgba(255, 232, 198, 0.07)');
      g.addColorStop(1, 'rgba(255, 232, 198, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
    }
  }

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    opacity: tex ? 1.0 : 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLampNightGlow = sharedCityNightGlowUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLampNightGlow;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.a *= clamp(uLampNightGlow * 1.45, 0.02, 1.0);
        `,
      );
  };

  return mat;
}

/**
 * Single-draw-call Volumetric Streetlamp Atmospheric Light-Cone Material.
 * Renders soft Tyndall/humidity light beams beneath avenue streetlamps at dusk, rain, and night,
 * fading cleanly away at high noon and dissolving at grazing cone edges with zero hard geometry seams.
 */
export function createVolumetricLampConeMaterial(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffe4b8,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLampNightGlow = sharedCityNightGlowUniform;
    shader.uniforms.uRoadWetness = sharedRoadWetnessUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying float vConeV;
         varying vec3 vConeViewN;
         varying vec3 vConeViewPos;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vConeV = uv.y;
         vec3 cNorm = normal;
         #ifdef USE_INSTANCING
           cNorm = mat3(instanceMatrix) * cNorm;
         #endif
         vConeViewN = normalize(mat3(modelViewMatrix) * cNorm);
         vConeViewPos = -mvPosition.xyz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uLampNightGlow;
         uniform float uRoadWetness;
         varying float vConeV;
         varying vec3 vConeViewN;
         varying vec3 vConeViewPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float edgeSoft = abs(dot(normalize(vConeViewN), normalize(vConeViewPos)));
         float edgeFade = edgeSoft * edgeSoft;
         float vertFade = smoothstep(0.0, 0.88, vConeV) * (1.0 - smoothstep(0.90, 1.0, vConeV));
         float distFade = 1.0 - smoothstep(42.0, 145.0, length(vConeViewPos));
         float humidityBoost = 1.0 + clamp(uRoadWetness, 0.0, 1.0) * 0.65;
         float glowWeight = clamp((uLampNightGlow - 0.08) * 1.15, 0.0, 1.0);
         diffuseColor.a = edgeFade * vertFade * distFade * glowWeight * humidityBoost * 0.095;
        `,
      );
  };

  return mat;
}

/**
 * Sleek Architectural Brushed Dark-Bronze & Halo-Lit Channel-Letter Storefront Sign Material
 * (Replaces flat MS-Paint neon boxes with upscale Miami architectural signage!).
 */
export function createNeonSignMaterial(
  text: string,
  accentHex: string,
  letterHex: string,
  bgHex = '#191614',
): THREE.MeshStandardMaterial {
  const cCol = document.createElement('canvas');
  cCol.width = 1024;
  cCol.height = 256;
  const ctx = cCol.getContext('2d')!;

  const cEmissive = document.createElement('canvas');
  cEmissive.width = 1024;
  cEmissive.height = 256;
  const ectx = cEmissive.getContext('2d')!;

  // Brushed anodized architectural dark-bronze fascia panel
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, '#24201d');
  bgGrad.addColorStop(0.5, bgHex);
  bgGrad.addColorStop(1, '#12100f');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 256);

  // Subtle horizontal brushed-metal hairline striations
  ctx.fillStyle = 'rgba(255, 248, 238, 0.03)';
  for (let y = 0; y < 256; y += 3) {
    ctx.fillRect(0, y, 1024, 1);
  }

  // Slim architectural bronze outer frame bezel & inner reveal
  ctx.strokeStyle = '#5c4d3e';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 236);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(24, 24, 976, 208);

  // 3D drop-shadow behind physical raised channel letters
  ctx.font = '600 76px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillText(text, 516, 136);

  // Crisp backlit channel-letter face
  ctx.shadowColor = letterHex;
  ctx.shadowBlur = 16;
  ctx.fillStyle = letterHex;
  ctx.fillText(text, 512, 130);
  ctx.shadowBlur = 0;

  // Emissive map: ONLY the warm halo-lit channel letters & hairline accent glow softly
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 1024, 256);
  ectx.strokeStyle = accentHex;
  ectx.lineWidth = 2;
  ectx.strokeRect(24, 24, 976, 208);
  ectx.font = '600 76px Georgia, "Times New Roman", serif';
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.shadowColor = letterHex;
  ectx.shadowBlur = 20;
  ectx.fillStyle = letterHex;
  ectx.fillText(text, 512, 130);

  const tex = new THREE.CanvasTexture(cCol);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;

  const emTex = new THREE.CanvasTexture(cEmissive);
  emTex.colorSpace = THREE.SRGBColorSpace;
  emTex.anisotropy = PREFERRED_TEXTURE_ANISOTROPY;

  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: emTex,
    emissiveIntensity: 0.58,
    roughness: 0.30,
    metalness: 0.68,
    side: THREE.DoubleSide,
  });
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

  // Authentic weathered FDOT Interstate reflective green aluminum panel
  const g = ctx.createLinearGradient(0, 0, 0, 320);
  g.addColorStop(0, '#06553e');
  g.addColorStop(1, '#04402e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 320);

  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 292);

  // Interstate shield badge
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(46, 56, 150, 120);
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(46, 56, 150, 34);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 4;
  ctx.strokeRect(46, 56, 150, 120);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(routeBadge, 121, 142);

  ctx.textAlign = 'left';
  ctx.font = 'bold 68px sans-serif';
  ctx.fillText(headline, 232, 132);

  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText(subline, 232, 228);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;

  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0x052e22),
    emissiveMap: tex,
    emissiveIntensity: 0.25,
    roughness: 0.36,
    metalness: 0.28,
    side: THREE.DoubleSide,
  });
}
