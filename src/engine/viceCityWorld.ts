import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSeatedCarDriver } from './imageCharacterForge';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roofY: number;
}

export interface WorldVehicle {
  id: number;
  name: string;
  mesh: THREE.Group;
  driverMesh: THREE.Group;
  hasDriver: boolean;
  wheels: THREE.Object3D[];
  body: CANNON.Body;
  paintMat: THREE.MeshPhysicalMaterial;
  originalColor: number;
  isHeld: boolean;
  isThrown: boolean;
  exploded: boolean;
  respawnTimer: number;
  driveAxis: 'x' | 'z';
  laneCoord: number;
  driveDir: number;
  baseSpeed: number;
  policeStrobe?: { left: THREE.Mesh; right: THREE.Mesh };
}

export interface AnimatedFlamingo {
  mesh: THREE.Group;
  mixer: THREE.AnimationMixer;
  angle: number;
  radius: number;
  alt: number;
  speed: number;
}

export interface ViceCityEnvironment {
  waterNormals: THREE.Texture;
  cloudGroup: THREE.Group;
  yachts: THREE.Group[];
  roadAvenuesX: number[];
  roadAvenuesZ: number[];
  queryBuildingAt: (x: number, z: number, pad?: number) => BuildingCollider | null;
}

/**
 * Generates a high-frequency tiled micro-aggregate normal map so asphalt & concrete
 * show razor-sharp stone grain even 1 meter from the camera!
 */
function createMicroAsphaltNormalMap(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const h = new Float32Array(s * s);
  for (let i = 0; i < s * s; i++) {
    h[i] = Math.random();
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const idx = (y * s + x) * 4;
      const r = h[y * s + ((x + 1) % s)];
      const l = h[y * s + ((x - 1 + s) % s)];
      const b = h[((y + 1) % s) * s + x];
      const t = h[((y - 1 + s) % s) * s + x];
      const nx = (l - r) * 1.8;
      const ny = (t - b) * 1.8;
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
  tex.repeat.set(220, 390);
  tex.anisotropy = 16;
  return tex;
}

/**
 * Generates a 2048x2048 Ultra-HD aligned 80m x 80m city block texture with brick paver sidewalks,
 * storm grates, manhole covers, tire wear tracks, crisp lane markings, and glossy rain puddles!
 */
function createUltraHDCityGridPBR(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const size = 2048;
  const halfRoadPx = 332; // Exact 13m half-road out of 80m block
  const sidewalkPx = 136;

  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = size;
  cAlbedo.height = size;
  const ctx = cAlbedo.getContext('2d')!;

  ctx.fillStyle = '#282a38';
  ctx.fillRect(0, 0, size, size);

  // Architectural stone paver sidewalk
  ctx.fillStyle = '#434659';
  ctx.fillRect(halfRoadPx, halfRoadPx, size - halfRoadPx * 2, size - halfRoadPx * 2);

  ctx.strokeStyle = 'rgba(15, 18, 28, 0.35)';
  ctx.lineWidth = 2;
  for (let p = halfRoadPx; p <= size - halfRoadPx; p += 32) {
    ctx.beginPath();
    ctx.moveTo(p, halfRoadPx);
    ctx.lineTo(p, size - halfRoadPx);
    ctx.moveTo(halfRoadPx, p);
    ctx.lineTo(size - halfRoadPx, p);
    ctx.stroke();
  }

  // Building plaza foundation
  const padStart = halfRoadPx + sidewalkPx;
  ctx.fillStyle = '#202230';
  ctx.fillRect(padStart, padStart, size - padStart * 2, size - padStart * 2);

  // Rich dark wet asphalt avenues
  ctx.fillStyle = '#11131b';
  ctx.fillRect(0, 0, size, halfRoadPx);
  ctx.fillRect(0, size - halfRoadPx, size, halfRoadPx);
  ctx.fillRect(0, 0, halfRoadPx, size);
  ctx.fillRect(size - halfRoadPx, 0, halfRoadPx, size);

  // Subtle darker tire-wear tracks along lanes
  ctx.fillStyle = 'rgba(5, 6, 10, 0.42)';
  for (const laneCenter of [85, 245, size - 245, size - 85]) {
    ctx.fillRect(0, laneCenter - 26, size, 16);
    ctx.fillRect(0, laneCenter + 10, size, 16);
    ctx.fillRect(laneCenter - 26, 0, 16, size);
    ctx.fillRect(laneCenter + 10, 0, 16, size);
  }

  // Fine asphalt speckle
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    if (x < halfRoadPx || x > size - halfRoadPx || y < halfRoadPx || y > size - halfRoadPx) {
      const v = 14 + Math.floor(Math.random() * 20);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Beveled concrete curb + gutter shadow
  ctx.strokeStyle = '#090a10';
  ctx.lineWidth = 14;
  ctx.strokeRect(halfRoadPx - 4, halfRoadPx - 4, size - halfRoadPx * 2 + 8, size - halfRoadPx * 2 + 8);
  ctx.strokeStyle = '#787e96';
  ctx.lineWidth = 8;
  ctx.strokeRect(halfRoadPx + 2, halfRoadPx + 2, size - halfRoadPx * 2 - 4, size - halfRoadPx * 2 - 4);

  // Iron manhole covers & storm drain grates
  ctx.fillStyle = '#2b2e3b';
  for (const [mx, my] of [
    [160, 512],
    [1024, 160],
    [size - 160, 1400],
    [1400, size - 160],
  ]) {
    ctx.beginPath();
    ctx.arc(mx, my, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#474c61';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Double Yellow Center Lines
  ctx.strokeStyle = '#f7bc2a';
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

  // Crisp White Stop Bars & Dashed Lane Dividers
  ctx.strokeStyle = 'rgba(242, 248, 255, 0.78)';
  ctx.setLineDash([44, 38]);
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

  // High-DPI Zebra Crosswalks
  ctx.fillStyle = 'rgba(244, 248, 255, 0.85)';
  for (let s = 34; s < halfRoadPx - 28; s += 44) {
    ctx.fillRect(halfRoadPx + 12, s, 54, 24);
    ctx.fillRect(halfRoadPx + 12, size - s - 24, 54, 24);
    ctx.fillRect(size - halfRoadPx - 66, s, 54, 24);
    ctx.fillRect(size - halfRoadPx - 66, size - s - 24, 54, 24);

    ctx.fillRect(s, halfRoadPx + 12, 24, 54);
    ctx.fillRect(size - s - 24, halfRoadPx + 12, 24, 54);
    ctx.fillRect(s, size - halfRoadPx - 66, 24, 54);
    ctx.fillRect(size - s - 24, size - halfRoadPx - 66, 24, 54);
  }

  // 2048x2048 Specular Rain-Puddle Roughness Map
  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rctx = cRough.getContext('2d')!;
  rctx.fillStyle = '#7e7e7e';
  rctx.fillRect(0, 0, size, size);

  for (let p = 0; p < 65; p++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 70 + Math.random() * 210;
    const g = rctx.createRadialGradient(px, py, 8, px, py, rad);
    g.addColorStop(0, '#050505'); // Mirror-glossy rain puddle reflecting HDRI sky & neon!
    g.addColorStop(0.65, '#191919');
    g.addColorStop(1, 'rgba(126,126,126,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlbedo);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(18, 32);
  albedo.anisotropy = 16;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(18, 32);
  roughness.anisotropy = 16;

  return { albedo, roughness, normal: createMicroAsphaltNormalMap() };
}

/**
 * Generates a 1024x2048 Ultra-HD Curtain-Wall Glass Skyscraper PBR Material with:
 * - Metallic aluminum window mullions & concrete floor spandrels
 * - Normal-mapped mullion bevel relief
 * - Interior room depth gradients (ceilings, venetian blinds, warm hotel lamps, cyan/pink accents)
 */
function createUltraHDGlassTowerMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.82,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  // World-Space Metric Curtain-Wall + Pseudo-3D Interior Parallax Shader (exact 3.8m stories, zero stretching!)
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
         float hash21(vec2 p) {
           p = fract(p * vec2(123.34, 456.21));
           p += dot(p, p + 45.32);
           return fract(p.x * p.y);
         }
        `,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         if (abs(vWorldNormGlass.y) > 0.7) {
           // Concrete rooftop surface with subtle gravel grid
           diffuseColor.rgb = vec3(0.12, 0.14, 0.19);
         } else {
           float horizCoord = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
           vec2 cellUv = vec2(horizCoord / 2.6, vWorldPosGlass.y / 3.8);
           vec2 cellId = floor(cellUv);
           vec2 fUv = fract(cellUv);

           // Crisp metallic aluminum mullions & concrete floor slab spandrels
           float isMullion = step(fUv.x, 0.07) + step(0.93, fUv.x);
           float isSpandrel = step(fUv.y, 0.16) + step(0.92, fUv.y);
           float frameMask = clamp(isMullion + isSpandrel, 0.0, 1.0);

           // Pseudo-3D parallax room interior depth!
           vec3 viewRay = normalize(vWorldPosGlass - cameraPosition);
           vec2 parallaxUv = clamp(fUv + viewRay.xy * 0.14, 0.0, 1.0);
           float roomSeed = hash21(cellId + floor(vWorldPosGlass.xz * 0.0125));

           vec3 unlitGlass = vec3(0.04, 0.08, 0.14);
           vec3 roomCol = unlitGlass;
           float isLit = step(0.44, roomSeed);
           if (isLit > 0.5) {
             vec3 warmOffice = mix(vec3(1.0, 0.84, 0.58), vec3(0.32, 0.20, 0.10), 1.0 - parallaxUv.y);
             vec3 cyanSuite  = mix(vec3(0.15, 0.92, 0.98), vec3(0.04, 0.18, 0.28), 1.0 - parallaxUv.y);
             vec3 neonLounge = mix(vec3(1.0, 0.22, 0.62), vec3(0.24, 0.05, 0.22), 1.0 - parallaxUv.y);
             roomCol = roomSeed > 0.92 ? neonLounge : (roomSeed > 0.82 ? cyanSuite : warmOffice);
             // Venetian blinds / interior ceiling beam detail
             float blinds = 0.82 + 0.18 * sin(parallaxUv.y * 42.0);
             roomCol *= blinds;
           }

           vec3 frameCol = vec3(0.11, 0.14, 0.20);
           diffuseColor.rgb = mix(roomCol, frameCol, frameMask);
         }
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (abs(vWorldNormGlass.y) < 0.7) {
           float horizCoordE = abs(vWorldNormGlass.x) > 0.5 ? vWorldPosGlass.z : vWorldPosGlass.x;
           vec2 cellUvE = vec2(horizCoordE / 2.6, vWorldPosGlass.y / 3.8);
           vec2 cellIdE = floor(cellUvE);
           vec2 fUvE = fract(cellUvE);
           float frameMaskE = clamp(step(fUvE.x, 0.07) + step(0.93, fUvE.x) + step(fUvE.y, 0.16) + step(0.92, fUvE.y), 0.0, 1.0);
           float roomSeedE = hash21(cellIdE + floor(vWorldPosGlass.xz * 0.0125));
           if (roomSeedE > 0.44 && frameMaskE < 0.5) {
             totalEmissiveRadiance += diffuseColor.rgb * 0.85;
           }
         }
        `,
      );
  };

  return mat;
}

function createNeonSignMaterial(
  text: string,
  borderHex: string,
  textHex: string,
): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090714';
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.font = 'bold 108px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = textHex;
  ctx.shadowBlur = 32;
  ctx.fillStyle = textHex;
  ctx.fillText(text, 512, 132);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
}

function createCloudPuffTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255, 206, 182, 0.54)');
  grad.addColorStop(0.45, 'rgba(232, 128, 175, 0.28)');
  grad.addColorStop(0.8, 'rgba(98, 56, 128, 0.08)');
  grad.addColorStop(1, 'rgba(40, 20, 70, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPalmCanopyGeometry(): THREE.BufferGeometry {
  const fronds: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 10; f++) {
    const angle = (f / 10) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(0.88, 3.9, 3, 8);
    const pos = plane.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + 1.95;
      const x = pos.getX(i);
      const t = y / 3.9;
      const widthScale = Math.sin(t * Math.PI);
      const droopY = Math.sin(t * Math.PI * 0.78) * 0.9 - t * t * 1.4;
      const outR = t * 3.4;
      const wx = Math.cos(angle) * outR - Math.sin(angle) * (x * widthScale);
      const wz = Math.sin(angle) * outR + Math.cos(angle) * (x * widthScale);
      pos.setXYZ(i, wx, droopY, wz);
    }
    plane.computeVertexNormals();
    fronds.push(plane);
  }

  const totalVerts = fronds.reduce((acc, g) => acc + g.attributes.position.count, 0);
  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  const indices: number[] = [];
  let vOffset = 0;

  for (const g of fronds) {
    mergedPos.set(g.attributes.position.array as Float32Array, vOffset * 3);
    mergedNorm.set(g.attributes.normal.array as Float32Array, vOffset * 3);
    const idx = g.getIndex();
    if (idx) {
      for (let k = 0; k < idx.count; k++) indices.push(idx.getX(k) + vOffset);
    }
    vOffset += g.attributes.position.count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  out.setIndex(indices);
  return out;
}

/**
 * Builds the Ultra-HD Vice Metropolis with Real Planar-Reflected `Water`, Optical `Lensflare`,
 * 2048px Normal-Mapped Roads & Glass Skyscrapers, Neon Storefronts, Palms, and Yachts.
 */
export function buildViceCityWorld(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
): ViceCityEnvironment {
  const cellSize = 80;
  const spatialCells = new Map<string, BuildingCollider[]>();

  const registerCollider = (b: BuildingCollider) => {
    const minCX = Math.floor((b.minX - 4) / cellSize);
    const maxCX = Math.floor((b.maxX + 4) / cellSize);
    const minCZ = Math.floor((b.minZ - 4) / cellSize);
    const maxCZ = Math.floor((b.maxZ + 4) / cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const key = `${cx}:${cz}`;
        let arr = spatialCells.get(key);
        if (!arr) {
          arr = [];
          spatialCells.set(key, arr);
        }
        arr.push(b);
      }
    }
  };

  const queryBuildingAt = (x: number, z: number, pad = 0.6): BuildingCollider | null => {
    const list = spatialCells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`);
    if (!list) return null;
    for (const b of list) {
      if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
        return b;
      }
    }
    return null;
  };

  // 1. Zero-Stall Additive Sunset Horizon Corona (safe with WebGL2 MSAA render targets!)
  const texLoader = new THREE.TextureLoader();
  const flare0 = texLoader.load('/assets/textures/lensflare0.png');
  const sunCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flare0,
      color: 0xffcfa0,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sunCorona.position.set(3800, 520, -3100);
  sunCorona.scale.set(950, 950, 1);
  scene.add(sunCorona);

  // 2. Ground Physics
  const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physicsWorld.addBody(groundBody);

  // 3. Single-Pass 64-Bit HDR Fresnel Ocean (`waternormals.jpg` + 32-bit Radiance `.hdr` IBL)
  // Eliminates Water.js's mid-frame framebuffer switch and 5,000,000-triangle double-render!
  const waterNormals = texLoader.load('/assets/textures/waternormals.jpg', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(165, 165);
    tex.anisotropy = 16;
  });

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x004e66,
    normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.06,
    metalness: 0.14,
    ior: 1.333,
    reflectivity: 0.95,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), oceanMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -0.55;
  scene.add(waterMesh);

  // 4. Real 2K Photographic PolyHaven PBR Asphalt (`asphalt_02`) + Crisp Boulevard Markings!
  const asphaltDiff = texLoader.load('/assets/textures/asphalt_diff_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(160, 280);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
  });
  const asphaltNor = texLoader.load('/assets/textures/asphalt_nor_2k.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(160, 280);
    t.anisotropy = 16;
  });
  const { albedo: roadOverlay, roughness: roadRoughness } = createUltraHDCityGridPBR();

  const peninsulaMat = new THREE.MeshPhysicalMaterial({
    map: asphaltDiff,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: roadRoughness,
    roughness: 0.42,
    metalness: 0.25,
    clearcoat: 0.48,
    clearcoatRoughness: 0.18,
  });

  // Blend Boulevard Lane Lines & Crosswalks cleanly over the real 2K photographic asphalt!
  peninsulaMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGridOverlay = { value: roadOverlay };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vGridUv;',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvGridUv = uv * vec2(18.0, 32.0);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uGridOverlay;\nvarying vec2 vGridUv;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec4 gridSample = texture2D(uGridOverlay, vGridUv);
         float luma = dot(gridSample.rgb, vec3(0.299, 0.587, 0.114));
         // Blend crisp yellow/white lane markings & stone sidewalks onto photographic 2K asphalt
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.72, gridSample.rgb, smoothstep(0.14, 0.28, luma));
        `,
      );
  };

  const mainLand = new THREE.Mesh(new THREE.PlaneGeometry(1454, 2560), peninsulaMat);
  mainLand.rotation.x = -Math.PI / 2;
  mainLand.position.set(-393, 0, 0);
  mainLand.receiveShadow = true;
  scene.add(mainLand);

  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xe8cfa6,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
    metalness: 0.04,
  });
  const beachStrip = new THREE.Mesh(new THREE.PlaneGeometry(84, 2560), beachMat);
  beachStrip.rotation.x = -Math.PI / 2;
  beachStrip.position.set(376, -0.04, 0);
  beachStrip.receiveShadow = true;
  scene.add(beachStrip);

  const seawall = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.85, 2400),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 }),
  );
  seawall.position.set(333.5, 0.42, 0);
  scene.add(seawall);

  const starIsland = new THREE.Mesh(new THREE.PlaneGeometry(480, 960), peninsulaMat);
  starIsland.rotation.x = -Math.PI / 2;
  starIsland.position.set(1040, 0, 0);
  starIsland.receiveShadow = true;
  scene.add(starIsland);

  const bridgeDeck = new THREE.Mesh(
    new THREE.BoxGeometry(490, 1.4, 26),
    new THREE.MeshStandardMaterial({ color: 0x2a2f42, roughness: 0.35, metalness: 0.55 }),
  );
  bridgeDeck.position.set(565, 0.3, 0);
  bridgeDeck.receiveShadow = true;
  scene.add(bridgeDeck);

  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    emissive: new THREE.Color(0x00f5d4),
    emissiveIntensity: 0.85,
    metalness: 0.75,
    roughness: 0.18,
  });
  for (const bx of [460, 670]) {
    for (const bz of [-12.5, 12.5]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(4, 62, 4), pylonMat);
      pylon.position.set(bx, 31, bz);
      scene.add(pylon);
    }
  }

  const roadAvenuesX = [-480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320];
  const roadAvenuesZ = [-480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320, 400, 480];

  // 5. Ultra-HD Multi-Tier Curtain-Wall Skyscrapers
  interface TowerSpec {
    x: number;
    z: number;
    podiumW: number;
    podiumD: number;
    podiumH: number;
    shaftW: number;
    shaftD: number;
    shaftH: number;
    topW: number;
    topD: number;
    topH: number;
    crownColor: THREE.Color;
    hasSpire: boolean;
    addPhysics: boolean;
  }

  const towers: TowerSpec[] = [];
  const neonPalette = [
    new THREE.Color(0xff2a85),
    new THREE.Color(0x00f5d4),
    new THREE.Color(0xffb703),
    new THREE.Color(0xa855f7),
    new THREE.Color(0x00bbff),
  ];

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let bx = -1080; bx <= 280; bx += 80) {
    for (let bz = -1240; bz <= 1240; bz += 80) {
      const dist = Math.hypot(bx, bz);
      const isOceanDrive = bx === 280;

      const podiumW = isOceanDrive ? 36 : 38 + rand() * 5;
      const podiumD = isOceanDrive ? 38 : 38 + rand() * 5;
      const podiumH = isOceanDrive ? 10 : 12 + rand() * 6;

      let shaftH: number;
      if (isOceanDrive) {
        shaftH = 18 + rand() * 24;
      } else if (dist < 300) {
        shaftH = 95 + Math.pow(rand(), 0.75) * 165;
      } else if (dist < 700) {
        shaftH = 45 + rand() * 95;
      } else {
        shaftH = 24 + rand() * 55;
      }

      const shaftW = podiumW * (isOceanDrive ? 0.92 : 0.78);
      const shaftD = podiumD * (isOceanDrive ? 0.92 : 0.78);
      const topH = shaftH > 70 ? shaftH + 16 + rand() * 22 : shaftH;
      const topW = shaftW * 0.65;
      const topD = shaftD * 0.65;

      towers.push({
        x: bx,
        z: bz,
        podiumW,
        podiumD,
        podiumH,
        shaftW,
        shaftD,
        shaftH,
        topW,
        topD,
        topH,
        crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
        hasSpire: topH > 130,
        addPhysics: Math.abs(bx) <= 300 && Math.abs(bz) <= 300,
      });
    }
  }

  for (let sx = 840; sx <= 1240; sx += 80) {
    for (let sz = -440; sz <= 440; sz += 80) {
      const shaftH = 60 + rand() * 130;
      towers.push({
        x: sx,
        z: sz,
        podiumW: 38,
        podiumD: 38,
        podiumH: 12,
        shaftW: 28,
        shaftD: 28,
        shaftH,
        topW: 18,
        topD: 18,
        topH: shaftH + 18,
        crownColor: neonPalette[Math.floor(rand() * neonPalette.length)],
        hasSpire: true,
        addPhysics: false,
      });
    }
  }

  const glassMat = createUltraHDGlassTowerMaterial();
  const podiumMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e2436,
    roughness: 0.25,
    metalness: 0.65,
    clearcoat: 0.6,
  });
  const crownMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: new THREE.Color(0xff1744),
    emissiveIntensity: 0.95,
    metalness: 0.85,
  });

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const podiumInst = new THREE.InstancedMesh(unitBox, podiumMat, towers.length);
  const shaftInst = new THREE.InstancedMesh(unitBox, glassMat, towers.length);
  const topInst = new THREE.InstancedMesh(unitBox, glassMat, towers.length);
  const crownInst = new THREE.InstancedMesh(unitBox, crownMat, towers.length);
  const spireInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.45, 24, 6),
    spireMat,
    towers.filter((t) => t.hasSpire).length,
  );

  shaftInst.castShadow = true;
  shaftInst.receiveShadow = true;
  podiumInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let spireIdx = 0;

  towers.forEach((t, i) => {
    const podH = Math.max(4, t.podiumH - 0.04);
    dummy.position.set(t.x, 0.04 + podH * 0.5, t.z);
    dummy.scale.set(t.podiumW, podH, t.podiumD);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(i, dummy.matrix);

    const midH = Math.max(6, t.shaftH - t.podiumH);
    const shaftTopY = t.podiumH + midH;
    dummy.position.set(t.x, t.podiumH + midH * 0.5, t.z);
    dummy.scale.set(t.shaftW, midH, t.shaftD);
    dummy.updateMatrix();
    shaftInst.setMatrixAt(i, dummy.matrix);

    const upperH = Math.max(5, t.topH - shaftTopY);
    const actualRoofY = shaftTopY + upperH;
    dummy.position.set(t.x, shaftTopY + upperH * 0.5, t.z);
    dummy.scale.set(t.topW, upperH, t.topD);
    dummy.updateMatrix();
    topInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, shaftTopY + 0.4, t.z);
    dummy.scale.set(t.shaftW + 0.7, 0.75, t.shaftD + 0.7);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
    crownInst.setColorAt(i, t.crownColor);

    if (t.hasSpire) {
      dummy.position.set(t.x, actualRoofY + 12, t.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(spireIdx++, dummy.matrix);
    }

    registerCollider({
      minX: t.x - t.podiumW / 2,
      maxX: t.x + t.podiumW / 2,
      minZ: t.z - t.podiumD / 2,
      maxZ: t.z + t.podiumD / 2,
      roofY: actualRoofY,
    });

    if (t.addPhysics) {
      const bBody = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(t.podiumW / 2, actualRoofY / 2, t.podiumD / 2)),
        position: new CANNON.Vec3(t.x, actualRoofY / 2, t.z),
      });
      physicsWorld.addBody(bBody);
    }
  });

  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  scene.add(podiumInst, shaftInst, topInst, crownInst, spireInst);

  // 6. Crisp 1024px Street-Level Neon Storefronts
  const signDefs = [
    createNeonSignMaterial('NEON ARCADE', '#00f5d4', '#ff2a85'),
    createNeonSignMaterial('CLUB SHIRAHA', '#ff2a85', '#ffffff'),
    createNeonSignMaterial('OCEAN DRIVE HOTEL', '#00f5d4', '#ffd166'),
    createNeonSignMaterial('VICE PALM LOUNGE', '#a855f7', '#00f5d4'),
    createNeonSignMaterial('STARLIGHT CASINO', '#ffb703', '#ff2a85'),
    createNeonSignMaterial('BEACH CLUB 86', '#00bbff', '#ff70a6'),
  ];

  const signGeo = new THREE.PlaneGeometry(11, 2.8);
  let signCount = 0;
  for (let bx = -200; bx <= 280; bx += 80) {
    for (let bz = -280; bz <= 280; bz += 80) {
      const signFront = new THREE.Mesh(signGeo, signDefs[signCount % signDefs.length]);
      signFront.position.set(bx - 20.6, 6.2, bz);
      signFront.rotation.y = -Math.PI / 2;
      scene.add(signFront);

      const signSide = new THREE.Mesh(
        signGeo,
        signDefs[(signCount + 1) % signDefs.length],
      );
      signSide.position.set(bx, 6.2, bz - 20.6);
      signSide.rotation.y = Math.PI;
      scene.add(signSide);
      signCount++;
    }
  }

  const bbTex = texLoader.load('/assets/characters/vice_hero_banner.jpg');
  bbTex.colorSpace = THREE.SRGBColorSpace;
  bbTex.anisotropy = 16;
  const bbMat = new THREE.MeshBasicMaterial({ map: bbTex, side: THREE.DoubleSide });
  for (const [bx, by, bz, ry] of [
    [-40, 22, -20.8, Math.PI],
    [40, 22, -20.8, Math.PI],
    [40, 22, 20.8, 0],
    [-40, 22, 20.8, 0],
  ]) {
    const bb = new THREE.Mesh(new THREE.PlaneGeometry(18, 10.2), bbMat);
    bb.position.set(bx, by, bz);
    bb.rotation.y = ry;
    scene.add(bb);
  }

  // 7. Arched 10-Frond Tropical Palms (with Shadow Casting!)
  const palmCoords: Array<[number, number, number]> = [];
  for (const ax of [-240, -160, -80, 0, 80, 160, 240, 320]) {
    for (let z = -520; z <= 520; z += 26) {
      if (Math.abs(z % 80) < 16) continue;
      palmCoords.push([ax - 15.2, z, 0.92 + rand() * 0.25]);
      palmCoords.push([ax + 15.2, z, 0.92 + rand() * 0.25]);
    }
  }
  for (let z = -560; z <= 560; z += 20) {
    palmCoords.push([338, z, 1.08 + rand() * 0.28]);
    palmCoords.push([355, z + 9, 1.0 + rand() * 0.3]);
  }

  const palmTrunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.15, 0.32, 8.8, 10),
    new THREE.MeshStandardMaterial({ color: 0x634835, roughness: 0.85 }),
    palmCoords.length,
  );
  palmTrunkInst.castShadow = true;

  const palmCanopyInst = new THREE.InstancedMesh(
    buildPalmCanopyGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0x1e7a46,
      roughness: 0.5,
      side: THREE.DoubleSide,
    }),
    palmCoords.length,
  );
  palmCanopyInst.castShadow = true;

  palmCoords.forEach(([px, pz, sc], idx) => {
    dummy.position.set(px, 4.4 * sc, pz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, idx * 1.1, (idx % 2 === 0 ? 1 : -1) * 0.05);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(px, 8.75 * sc, pz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, idx * 0.85, 0);
    dummy.updateMatrix();
    palmCanopyInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(palmTrunkInst, palmCanopyInst);

  // 8. Streetlights, Traffic Signal Gantries & Beach Umbrellas
  const lampCoords: Array<[number, number]> = [];
  for (const ax of [-240, -160, -80, 0, 80, 160, 240, 320]) {
    for (const az of [-320, -240, -160, -80, 0, 80, 160, 240, 320]) {
      lampCoords.push([ax + 14.2, az + 14.2]);
      lampCoords.push([ax - 14.2, az - 14.2]);
    }
  }

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x33394d,
    metalness: 0.88,
    roughness: 0.22,
  });
  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.14, 7.6, 8),
    poleMat,
    lampCoords.length,
  );
  const armInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(3.8, 0.12, 0.12),
    poleMat,
    lampCoords.length,
  );
  const bulbInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.85, 0.14, 0.35),
    new THREE.MeshBasicMaterial({ color: 0xfff0c2 }),
    lampCoords.length,
  );
  const signalGreenInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.24, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x00ff88 }),
    lampCoords.length,
  );

  lampCoords.forEach(([lx, lz], i) => {
    const dir = i % 2 === 0 ? -1 : 1;
    dummy.position.set(lx, 3.8, lz);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx + dir * 1.8, 7.4, lz);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx + dir * 3.3, 7.32, lz);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx + dir * 2.4, 7.15, lz);
    dummy.updateMatrix();
    signalGreenInst.setMatrixAt(i, dummy.matrix);
  });
  scene.add(poleInst, armInst, bulbInst, signalGreenInst);

  const umbrellaCount = 110;
  const umbInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.1, 0.85, 12),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }),
    umbrellaCount,
  );
  const umbColors = [
    new THREE.Color(0xff2a85),
    new THREE.Color(0x00f5d4),
    new THREE.Color(0xffbe0b),
    new THREE.Color(0x3a86ff),
  ];
  for (let u = 0; u < umbrellaCount; u++) {
    dummy.position.set(360 + (u % 3) * 14, 2.2, -520 + u * 9.6);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0.08, u, 0);
    dummy.updateMatrix();
    umbInst.setMatrixAt(u, dummy.matrix);
    umbInst.setColorAt(u, umbColors[u % umbColors.length]);
  }
  if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
  scene.add(umbInst);

  // 9. Luxury Superyachts
  const yachts: THREE.Group[] = [];
  const yachtHullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 1.0,
  });
  const yachtGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.9,
    clearcoat: 1.0,
  });

  for (let y = 0; y < 14; y++) {
    const yg = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 18), yachtHullMat);
    hull.position.y = 0.8;
    yg.add(hull);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(3.9, 7, 4), yachtHullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.position.set(0, 0.95, 12.2);
    yg.add(bow);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 9.5), yachtGlassMat);
    cabin.position.set(0, 2.6, -0.5);
    yg.add(cabin);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.9, 5.5), yachtHullMat);
    upperDeck.position.set(0, 3.9, -1.2);
    yg.add(upperDeck);

    yg.position.set(470 + (y % 4) * 85, -0.2, -480 + y * 78);
    yg.rotation.y = (y % 3) * 0.45;
    scene.add(yg);
    yachts.push(yg);
  }

  // 10. Volumetric Cloud Deck
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.SpriteMaterial({
    map: createCloudPuffTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  for (let c = 0; c < 220; c++) {
    const sprite = new THREE.Sprite(cloudMat);
    sprite.position.set((rand() - 0.5) * 4800, 420 + rand() * 680, (rand() - 0.5) * 4800);
    const sc = 180 + rand() * 340;
    sprite.scale.set(sc * 1.7, sc * 0.68, 1);
    cloudGroup.add(sprite);
  }
  scene.add(cloudGroup);

  return {
    waterNormals,
    cloudGroup,
    yachts,
    roadAvenuesX,
    roadAvenuesZ,
    queryBuildingAt,
  };
}

const EXOTIC_CAR_PRESETS = [
  { name: 'Ferrari Vice Magenta', color: 0xff1478, police: false },
  { name: 'Ferrari Miami Cyan', color: 0x00d8ff, police: false },
  { name: 'Leonida PD Interceptor', color: 0x12151f, police: true },
  { name: 'Kahndaq Solar Gold Spider', color: 0xffaa00, police: false },
  { name: 'Rosso Corsa Spider', color: 0xe6192e, police: false },
  { name: 'Star Island Pearl GT', color: 0xf8fafc, police: false },
  { name: 'Neon Lime Roadster', color: 0x84cc16, police: false },
];

let sharedFerrariAOMat: THREE.MeshBasicMaterial | null = null;
const ferrariAOGeo = new THREE.PlaneGeometry(0.655 * 4.2, 1.3 * 4.2);
ferrariAOGeo.rotateX(-Math.PI / 2);

/**
 * Spawns a Draco-decoded 3D Ferrari Spider with official `ferrari_ao.png` contact shadow,
 * metallic clearcoat reflections, and a seated 3D Civilian Driver!
 */
export function spawnFerrariVehicle(
  id: number,
  ferrariGltf: GLTF,
  readyPlayerGltf: GLTF,
  x: number,
  z: number,
  driveAxis: 'x' | 'z',
  laneCoord: number,
  driveDir: number,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
): WorldVehicle {
  if (!sharedFerrariAOMat) {
    const aoTex = new THREE.TextureLoader().load('/assets/textures/ferrari_ao.png');
    sharedFerrariAOMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  const preset = EXOTIC_CAR_PRESETS[id % EXOTIC_CAR_PRESETS.length];
  const mesh = new THREE.Group();

  // Official baked Ferrari ground contact AO shadow!
  const aoMesh = new THREE.Mesh(ferrariAOGeo, sharedFerrariAOMat);
  aoMesh.position.y = 0.03;
  mesh.add(aoMesh);

  const carClone = ferrariGltf.scene.clone(true);
  carClone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(carClone);
  const rawLen = Math.max(0.1, box.max.z - box.min.z);
  const scale = 4.65 / rawLen;
  carClone.scale.multiplyScalar(scale);
  carClone.rotation.y = Math.PI;
  carClone.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(carClone);
  carClone.position.y -= postBox.min.y;
  mesh.add(carClone);

  const driverMesh = buildSeatedCarDriver(readyPlayerGltf, id);
  driverMesh.position.set(0.38, 0.12, -0.12);
  mesh.add(driverMesh);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: preset.color,
    metalness: 0.88,
    roughness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    metalness: 0.05,
    roughness: 0.04,
    transparent: true,
    opacity: 0.22,
    clearcoat: 1.0,
  });

  const taillightGlow = new THREE.MeshBasicMaterial({ color: 0xff1a38 });
  const headlightGlow = new THREE.MeshBasicMaterial({ color: 0xfff6d6 });

  const wheels: THREE.Object3D[] = [];
  carClone.traverse((obj) => {
    if (
      obj.name === 'wheel_fl' ||
      obj.name === 'wheel_fr' ||
      obj.name === 'wheel_rl' ||
      obj.name === 'wheel_rr'
    ) {
      wheels.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const matName = Array.isArray(obj.material)
        ? ''
        : (obj.material?.name || '').toLowerCase();
      if (obj.name === 'body' || matName.includes('body_color') || matName.includes('yellow')) {
        obj.material = paintMat;
      } else if (obj.name === 'glass' || matName.includes('glass_gray')) {
        obj.material = glassMat;
      } else if (obj.name === 'lights_red' || matName.includes('taillight')) {
        obj.material = taillightGlow;
      } else if (obj.name === 'lights' || matName.includes('projector')) {
        obj.material = headlightGlow;
      }
    }
  });

  let policeStrobe: { left: THREE.Mesh; right: THREE.Mesh } | undefined;
  if (preset.police) {
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.11, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff1744 }),
    );
    left.position.set(-0.32, 1.32, -0.1);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.11, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x00b0ff }),
    );
    right.position.set(0.32, 1.32, -0.1);
    mesh.add(left, right);
    policeStrobe = { left, right };
  }

  scene.add(mesh);

  const body = new CANNON.Body({
    mass: 1250,
    shape: new CANNON.Box(new CANNON.Vec3(1.02, 0.58, 2.25)),
    position: new CANNON.Vec3(x, 0.65, z),
    linearDamping: 0.18,
    angularDamping: 0.35,
  });
  const initYaw =
    driveAxis === 'z' ? (driveDir > 0 ? 0 : Math.PI) : driveDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  body.quaternion.setFromEuler(0, initYaw, 0);
  physicsWorld.addBody(body);

  return {
    id,
    name: preset.name,
    mesh,
    driverMesh,
    hasDriver: true,
    wheels,
    body,
    paintMat,
    originalColor: preset.color,
    isHeld: false,
    isThrown: false,
    exploded: false,
    respawnTimer: 0,
    driveAxis,
    laneCoord,
    driveDir,
    baseSpeed: 13 + (id % 5) * 2.5,
    policeStrobe,
  };
}

/**
 * Spawns animated 3D Miami Pink Flamingos (`Flamingo.glb`) soaring over South Beach!
 */
export function spawnSouthBeachFlamingos(
  flamingoGltf: GLTF,
  scene: THREE.Scene,
): AnimatedFlamingo[] {
  const flock: AnimatedFlamingo[] = [];
  for (let i = 0; i < 12; i++) {
    const g = new THREE.Group();
    const m = flamingoGltf.scene.clone(true);
    m.scale.setScalar(0.042);
    g.add(m);
    scene.add(g);

    const mixer = new THREE.AnimationMixer(m);
    if (flamingoGltf.animations[0]) {
      const act = mixer.clipAction(flamingoGltf.animations[0]);
      act.timeScale = 0.9 + (i % 4) * 0.1;
      act.startAt(i * 0.2);
      act.play();
    }

    flock.push({
      mesh: g,
      mixer,
      angle: (i / 12) * Math.PI * 2,
      radius: 85 + (i % 3) * 35,
      alt: 38 + (i % 4) * 12,
      speed: 0.18 + (i % 3) * 0.03,
    });
  }
  return flock;
}
