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

export interface ViceCityEnvironment {
  skyDome: THREE.Mesh;
  oceanShaderUniforms: { uTime: { value: number }; uCamPos: { value: THREE.Vector3 } };
  cloudGroup: THREE.Group;
  yachts: THREE.Group[];
  roadAvenuesX: number[];
  roadAvenuesZ: number[];
  queryBuildingAt: (x: number, z: number, pad?: number) => BuildingCollider | null;
}

/**
 * Generates an aligned 80m x 80m block texture where:
 * - u=0 / u=1 and v=0 / v=1 are the EXACT centers of the 26m-wide 4-lane avenues!
 * - u=0.5, v=0.5 is the EXACT center of the building & sidewalk block!
 */
function createAlignedCityGridPBR(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 1024;
  // 26m road out of 80m cell => halfRoad = 13m / 80m = 0.1625 * 1024 = 166 px on each edge!
  const halfRoadPx = 166;
  const sidewalkPx = 68; // 5.3m wide tiled sidewalk around block

  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = size;
  cAlbedo.height = size;
  const ctx = cAlbedo.getContext('2d')!;

  // Inner building plaza concrete
  ctx.fillStyle = '#2b2d3b';
  ctx.fillRect(0, 0, size, size);

  // Tiled pastel/stone Vice sidewalk ring
  ctx.fillStyle = '#3c3f52';
  ctx.fillRect(
    halfRoadPx,
    halfRoadPx,
    size - halfRoadPx * 2,
    size - halfRoadPx * 2,
  );
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 2;
  for (let p = halfRoadPx; p <= size - halfRoadPx; p += 32) {
    ctx.beginPath();
    ctx.moveTo(p, halfRoadPx);
    ctx.lineTo(p, size - halfRoadPx);
    ctx.moveTo(halfRoadPx, p);
    ctx.lineTo(size - halfRoadPx, p);
    ctx.stroke();
  }

  // Inner building foundation pad
  const padStart = halfRoadPx + sidewalkPx;
  ctx.fillStyle = '#232533';
  ctx.fillRect(padStart, padStart, size - padStart * 2, size - padStart * 2);

  // Dark wet asphalt avenues on perimeter (wrapping seamlessly across cells!)
  ctx.fillStyle = '#10121a';
  ctx.fillRect(0, 0, size, halfRoadPx);
  ctx.fillRect(0, size - halfRoadPx, size, halfRoadPx);
  ctx.fillRect(0, 0, halfRoadPx, size);
  ctx.fillRect(size - halfRoadPx, 0, halfRoadPx, size);

  // Subtle asphalt aggregate
  for (let i = 0; i < 8000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    if (
      x < halfRoadPx ||
      x > size - halfRoadPx ||
      y < halfRoadPx ||
      y > size - halfRoadPx
    ) {
      const v = 13 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Concrete Curb Stone
  ctx.strokeStyle = '#686d85';
  ctx.lineWidth = 6;
  ctx.strokeRect(
    halfRoadPx,
    halfRoadPx,
    size - halfRoadPx * 2,
    size - halfRoadPx * 2,
  );

  // Double Yellow Center Lines along exact u=0/1 and v=0/1 road centers!
  ctx.strokeStyle = '#f5b82e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(halfRoadPx, 5);
  ctx.lineTo(size - halfRoadPx, 5);
  ctx.moveTo(halfRoadPx, size - 5);
  ctx.lineTo(size - halfRoadPx, size - 5);
  ctx.moveTo(5, halfRoadPx);
  ctx.lineTo(5, size - halfRoadPx);
  ctx.moveTo(size - 5, halfRoadPx);
  ctx.lineTo(size - 5, size - halfRoadPx);
  ctx.stroke();

  // White Dashed Inner Lane Dividers
  ctx.strokeStyle = 'rgba(235, 245, 255, 0.65)';
  ctx.setLineDash([26, 22]);
  ctx.lineWidth = 3;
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

  // Crisp White Zebra Crosswalks at every 4-way intersection!
  ctx.fillStyle = 'rgba(240, 246, 255, 0.78)';
  for (let s = 20; s < halfRoadPx - 16; s += 24) {
    // Top-left, top-right, bottom-left, bottom-right intersection approaches
    ctx.fillRect(halfRoadPx + 6, s, 26, 13);
    ctx.fillRect(halfRoadPx + 6, size - s - 13, 26, 13);
    ctx.fillRect(size - halfRoadPx - 32, s, 26, 13);
    ctx.fillRect(size - halfRoadPx - 32, size - s - 13, 26, 13);

    ctx.fillRect(s, halfRoadPx + 6, 13, 26);
    ctx.fillRect(size - s - 13, halfRoadPx + 6, 13, 26);
    ctx.fillRect(s, size - halfRoadPx - 32, 13, 26);
    ctx.fillRect(size - s - 13, size - halfRoadPx - 32, 13, 26);
  }

  // Glossy Post-Rain Puddles Roughness Map
  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rctx = cRough.getContext('2d')!;
  rctx.fillStyle = '#7c7c7c';
  rctx.fillRect(0, 0, size, size);

  for (let p = 0; p < 42; p++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 45 + Math.random() * 115;
    const g = rctx.createRadialGradient(px, py, 5, px, py, rad);
    g.addColorStop(0, '#080808');
    g.addColorStop(0.65, '#1d1d1d');
    g.addColorStop(1, 'rgba(124,124,124,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Exact world tiling: 1440m width / 80m = 18 repeats; 2560m length / 80m = 32 repeats!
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

  return { albedo, roughness };
}

function createGlassTowerMaterial(): THREE.MeshPhysicalMaterial {
  const w = 256;
  const h = 512;
  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const ctx = cMap.getContext('2d')!;

  const cEm = document.createElement('canvas');
  cEm.width = w;
  cEm.height = h;
  const ectx = cEm.getContext('2d')!;

  ctx.fillStyle = '#111a2b';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const cols = 12;
  const rows = 36;
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const roll = Math.random();
      if (roll > 0.44) {
        const col =
          roll > 0.92
            ? '#ff2a85'
            : roll > 0.84
              ? '#00f5d4'
              : roll > 0.62
                ? '#ffe1a6'
                : '#bae6fd';
        ctx.fillStyle = col;
        ctx.fillRect(c * cw + 2.5, r * ch + 2.5, cw - 5, ch - 4.5);
        ectx.fillStyle = col;
        ectx.fillRect(c * cw + 2.5, r * ch + 2.5, cw - 5, ch - 4.5);
      } else {
        ctx.fillStyle = '#0a111e';
        ctx.fillRect(c * cw + 2.5, r * ch + 2.5, cw - 5, ch - 4.5);
      }
    }
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const emissiveMap = new THREE.CanvasTexture(cEm);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshPhysicalMaterial({
    map,
    emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.78,
    roughness: 0.14,
    metalness: 0.8,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });
}

/**
 * Generates glowing GTA6 / Vice City neon storefront signboards (matching NEON ARCADE & CLUB SHIRAHA!).
 */
function createNeonSignMaterial(
  text: string,
  borderHex: string,
  textHex: string,
): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0a0816';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 108);

  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = textHex;
  ctx.shadowBlur = 18;
  ctx.fillStyle = textHex;
  ctx.fillText(text, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
}

function createCloudPuffTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255, 202, 178, 0.56)');
  grad.addColorStop(0.45, 'rgba(232, 122, 172, 0.30)');
  grad.addColorStop(0.8, 'rgba(98, 56, 128, 0.09)');
  grad.addColorStop(1, 'rgba(40, 20, 70, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a realistic curved-frond tropical Vice Palm Tree prototype geometry.
 */
function buildPalmCanopyGeometry(): THREE.BufferGeometry {
  const fronds: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 9; f++) {
    const angle = (f / 9) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(0.85, 3.8, 2, 6);
    const pos = plane.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + 1.9; // 0..3.8 outward from crown
      const x = pos.getX(i);
      const t = y / 3.8;
      // Taper tip & arch downward gracefully like real Miami coconut palms
      const widthScale = Math.sin(t * Math.PI);
      const droopY = Math.sin(t * Math.PI * 0.78) * 0.85 - t * t * 1.35;
      const outR = t * 3.35;
      const wx = Math.cos(angle) * outR - Math.sin(angle) * (x * widthScale);
      const wz = Math.sin(angle) * outR + Math.cos(angle) * (x * widthScale);
      pos.setXYZ(i, wx, droopY, wz);
    }
    plane.computeVertexNormals();
    fronds.push(plane);
  }

  // Merge all 9 arched fronds into 1 fast geometry!
  const totalVerts = fronds.reduce((acc, g) => acc + g.attributes.position.count, 0);
  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  const indices: number[] = [];
  let vOffset = 0;

  for (const g of fronds) {
    const p = g.attributes.position.array as Float32Array;
    const n = g.attributes.normal.array as Float32Array;
    mergedPos.set(p, vOffset * 3);
    mergedNorm.set(n, vOffset * 3);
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
 * Builds the richly detailed GTA6 Vice / Leonida Open World with exact 80m avenue alignment,
 * multi-tier skyscrapers, storefront neon signs, traffic signal gantries, beach clubs, and luxury yachts!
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
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    const list = spatialCells.get(`${cx}:${cz}`);
    if (!list) return null;
    for (const b of list) {
      if (
        x > b.minX - pad &&
        x < b.maxX + pad &&
        z > b.minZ - pad &&
        z < b.maxZ + pad
      ) {
        return b;
      }
    }
    return null;
  };

  // 1. Sky Dome (12,000m radius)
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(12000, 40, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.76, 0.17, -0.62).normalize() },
      },
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vLocalDir;
        uniform vec3 uSunDir;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        void main() {
          vec3 dir = normalize(vLocalDir);
          float h = clamp(dir.y, -0.15, 1.0);
          vec3 horizonCol = vec3(1.0, 0.44, 0.20);
          vec3 coralBand  = vec3(0.92, 0.20, 0.54);
          vec3 duskBand   = vec3(0.20, 0.12, 0.42);
          vec3 spaceZenith= vec3(0.02, 0.035, 0.11);
          vec3 col = mix(horizonCol, coralBand, smoothstep(-0.04, 0.14, h));
          col = mix(col, duskBand, smoothstep(0.12, 0.38, h));
          col = mix(col, spaceZenith, smoothstep(0.35, 0.85, h));
          float sunAmt = max(dot(dir, uSunDir), 0.0);
          col += vec3(1.0, 0.62, 0.24) * pow(sunAmt, 10.0) * 0.58;
          col += vec3(1.4, 1.15, 0.75) * smoothstep(0.9975, 0.9996, sunAmt) * 2.8;
          if (h > 0.35) {
            float star = pow(hash(floor(dir * 420.0)), 26.0);
            col += vec3(star) * smoothstep(0.35, 0.85, h) * 0.85;
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  scene.add(skyDome);

  // 2. Ground Physics
  const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physicsWorld.addBody(groundBody);

  // 3. GLSL Animated Atlantic Ocean & Biscayne Bay
  const oceanShaderUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
  };
  const oceanMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(16000, 16000, 1, 1),
    new THREE.ShaderMaterial({
      uniforms: oceanShaderUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec3 uCamPos;
        void main() {
          vec2 uv = vWorldPos.xz * 0.048;
          float w1 = sin(uv.x * 1.7 + uTime * 1.5) * cos(uv.y * 1.3 - uTime * 1.1);
          float w2 = sin(uv.x * 3.9 - uTime * 2.2 + uv.y * 2.7) * 0.5;
          float w3 = cos(uv.x * 8.3 + uv.y * 7.1 + uTime * 3.1) * 0.24;
          vec3 n = normalize(vec3((w1 + w2 + w3) * 0.16, 1.0, (w1 - w2 + w3) * 0.16));
          vec3 viewDir = normalize(uCamPos - vWorldPos);
          float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 4.0);
          vec3 deepWater = vec3(0.01, 0.12, 0.22);
          vec3 tropicalTeal = vec3(0.02, 0.42, 0.48);
          vec3 skyReflect = vec3(0.90, 0.32, 0.56);
          vec3 baseCol = mix(tropicalTeal, deepWater, clamp(length(vWorldPos.xz) / 2600.0, 0.0, 1.0));
          vec3 col = mix(baseCol, skyReflect, fresnel * 0.72);
          vec3 sunDir = normalize(vec3(0.76, 0.17, -0.62));
          vec3 refl = reflect(-sunDir, n);
          float spec = pow(max(dot(viewDir, refl), 0.0), 96.0);
          col += vec3(1.6, 0.95, 0.45) * spec * 1.35;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.y = -0.55;
  scene.add(oceanMesh);

  // 4. Aligned Peninsula Landmass: X in [-1120 .. +320] (width 1440m = 18 * 80m!), Z in [-1280 .. +1280] (length 2560m = 32 * 80m!)
  // Because -1120 and -1280 are exact multiples of 80m, EVERY multiple of 80m (X = 0, ±80, ±160, ±240, +320) is an EXACT 4-lane avenue!
  const { albedo: roadAlbedo, roughness: roadRoughness } = createAlignedCityGridPBR();
  const peninsulaMat = new THREE.MeshStandardMaterial({
    map: roadAlbedo,
    roughnessMap: roadRoughness,
    roughness: 0.4,
    metalness: 0.38,
  });

  const mainLand = new THREE.Mesh(new THREE.PlaneGeometry(1440, 2560), peninsulaMat);
  mainLand.rotation.x = -Math.PI / 2;
  mainLand.position.set(-400, 0, 0); // Spans X = -1120 .. +320, Z = -1280 .. +1280!
  mainLand.receiveShadow = true;
  scene.add(mainLand);

  // White-Sand South Beach along X = +320 .. +415
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xe6cda3,
    roughness: 0.88,
    metalness: 0.04,
  });
  const beachStrip = new THREE.Mesh(new THREE.PlaneGeometry(98, 2560), beachMat);
  beachStrip.rotation.x = -Math.PI / 2;
  beachStrip.position.set(369, -0.06, 0);
  beachStrip.receiveShadow = true;
  scene.add(beachStrip);

  // Oceanfront Pastel Promenade Wall separating Ocean Drive (+320) from South Beach Sand (+334)
  const seawall = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.85, 2400),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }),
  );
  seawall.position.set(333.5, 0.42, 0);
  scene.add(seawall);

  // Star Island & Causeway Bridge (aligned along Z = 0 avenue!)
  const starIsland = new THREE.Mesh(new THREE.PlaneGeometry(480, 960), peninsulaMat);
  starIsland.rotation.x = -Math.PI / 2;
  starIsland.position.set(1040, 0, 0);
  starIsland.receiveShadow = true;
  scene.add(starIsland);

  const bridgeDeck = new THREE.Mesh(
    new THREE.BoxGeometry(490, 1.4, 26),
    new THREE.MeshStandardMaterial({ color: 0x2a2f42, roughness: 0.4, metalness: 0.5 }),
  );
  bridgeDeck.position.set(565, 0.3, 0);
  bridgeDeck.receiveShadow = true;
  scene.add(bridgeDeck);

  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    emissive: new THREE.Color(0x00f5d4),
    emissiveIntensity: 0.8,
    metalness: 0.7,
    roughness: 0.2,
  });
  for (const bx of [460, 670]) {
    for (const bz of [-12.5, 12.5]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(4, 62, 4), pylonMat);
      pylon.position.set(bx, 31, bz);
      scene.add(pylon);
    }
  }

  // Exact unobstructed road centerlines!
  const roadAvenuesX = [-480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320];
  const roadAvenuesZ = [-480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320, 400, 480];

  // 5. Multi-Tier Stepped Skyscrapers, Podium Lobbies, Setbacks, Helipads & Rooftop Spires
  // Placed strictly at block centers (k * 80 + 40): ..., -200, -120, -40, +40, +120, +200, +280!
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

      const podiumW = isOceanDrive ? 36 : 38 + rand() * 5; // Max 43m -> leaves 37m clear road+sidewalk!
      const podiumD = isOceanDrive ? 38 : 38 + rand() * 5;
      const podiumH = isOceanDrive ? 10 : 12 + rand() * 6;

      let shaftH: number;
      if (isOceanDrive) {
        shaftH = 18 + rand() * 24; // Boutique pastel/neon Art Deco beachfront hotels
      } else if (dist < 300) {
        shaftH = 95 + Math.pow(rand(), 0.75) * 165; // 95m..260m Downtown Supertalls!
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

  // Star Island Towers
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

  const glassMat = createGlassTowerMaterial();
  const podiumMat = new THREE.MeshStandardMaterial({
    color: 0x222638,
    roughness: 0.35,
    metalness: 0.55,
  });
  const crownMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: new THREE.Color(0xff1744),
    emissiveIntensity: 0.9,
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
    // Podium lobby
    dummy.position.set(t.x, t.podiumH / 2, t.z);
    dummy.scale.set(t.podiumW, t.podiumH, t.podiumD);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(i, dummy.matrix);

    // Main glass tower shaft
    dummy.position.set(t.x, t.shaftH / 2, t.z);
    dummy.scale.set(t.shaftW, t.shaftH, t.shaftD);
    dummy.updateMatrix();
    shaftInst.setMatrixAt(i, dummy.matrix);

    // Upper setback penthouse tier
    dummy.position.set(t.x, t.topH / 2, t.z);
    dummy.scale.set(t.topW, t.topH, t.topD);
    dummy.updateMatrix();
    topInst.setMatrixAt(i, dummy.matrix);

    // Neon skyline crown trim
    dummy.position.set(t.x, t.shaftH + 0.4, t.z);
    dummy.scale.set(t.shaftW + 0.7, 0.75, t.shaftD + 0.7);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
    crownInst.setColorAt(i, t.crownColor);

    if (t.hasSpire) {
      dummy.position.set(t.x, t.topH + 12, t.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(spireIdx++, dummy.matrix);
    }

    registerCollider({
      minX: t.x - t.podiumW / 2,
      maxX: t.x + t.podiumW / 2,
      minZ: t.z - t.podiumD / 2,
      maxZ: t.z + t.podiumD / 2,
      roofY: t.topH,
    });

    if (t.addPhysics) {
      const bBody = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(
          new CANNON.Vec3(t.podiumW / 2, t.topH / 2, t.podiumD / 2),
        ),
        position: new CANNON.Vec3(t.x, t.topH / 2, t.z),
      });
      physicsWorld.addBody(bBody);
    }
  });

  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  scene.add(podiumInst, shaftInst, topInst, crownInst, spireInst);

  // 6. Street-Level Glowing Vice Storefront Signs (including NEON ARCADE & CLUB SHIRAHA from sovereign_hero.jpg!)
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
      const sMat = signDefs[signCount % signDefs.length];
      const signFront = new THREE.Mesh(signGeo, sMat);
      // Mount right on street-facing podium facade overlooking X avenues!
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

  // Giant Illuminated Hero Billboards overlooking Central Grand Intersection (0,0)
  const bbTex = new THREE.TextureLoader().load('/assets/characters/vice_hero_banner.jpg');
  bbTex.colorSpace = THREE.SRGBColorSpace;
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

  // 7. Realistic 9-Frond Arched Tropical Palm Trees along Sidewalks & South Beach!
  const palmCoords: Array<[number, number, number]> = [];
  for (const ax of [-240, -160, -80, 0, 80, 160, 240, 320]) {
    for (let z = -520; z <= 520; z += 26) {
      if (Math.abs(z % 80) < 16) continue; // Keep intersections clear!
      palmCoords.push([ax - 15.2, z, 0.92 + rand() * 0.25]);
      palmCoords.push([ax + 15.2, z, 0.92 + rand() * 0.25]);
    }
  }
  // Extra lush South Beach Palm Grove
  for (let z = -560; z <= 560; z += 20) {
    palmCoords.push([338, z, 1.08 + rand() * 0.28]);
    palmCoords.push([355, z + 9, 1.0 + rand() * 0.3]);
  }

  const palmTrunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.15, 0.32, 8.8, 8),
    new THREE.MeshStandardMaterial({ color: 0x634835, roughness: 0.86 }),
    palmCoords.length,
  );
  const palmCanopyInst = new THREE.InstancedMesh(
    buildPalmCanopyGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0x1e7a46,
      roughness: 0.55,
      side: THREE.DoubleSide,
    }),
    palmCoords.length,
  );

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

  // 8. Streetlights, Traffic Signal Gantries & South Beach Umbrellas!
  const lampCoords: Array<[number, number]> = [];
  for (const ax of [-240, -160, -80, 0, 80, 160, 240, 320]) {
    for (const az of [-320, -240, -160, -80, 0, 80, 160, 240, 320]) {
      lampCoords.push([ax + 14.2, az + 14.2]);
      lampCoords.push([ax - 14.2, az - 14.2]);
    }
  }

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x33394d,
    metalness: 0.85,
    roughness: 0.25,
  });
  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.14, 7.6, 6),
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

  // Colorful South Beach Umbrellas & Sun Loungers along white sand!
  const umbrellaCount = 110;
  const umbInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.1, 0.85, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
    umbrellaCount,
  );
  const umbColors = [
    new THREE.Color(0xff2a85),
    new THREE.Color(0x00f5d4),
    new THREE.Color(0xffbe0b),
    new THREE.Color(0x3a86ff),
  ];
  for (let u = 0; u < umbrellaCount; u++) {
    const ux = 360 + (u % 3) * 14;
    const uz = -520 + u * 9.6;
    dummy.position.set(ux, 2.2, uz);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0.08, u, 0);
    dummy.updateMatrix();
    umbInst.setMatrixAt(u, dummy.matrix);
    umbInst.setColorAt(u, umbColors[u % umbColors.length]);
  }
  if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
  scene.add(umbInst);

  // 9. Luxury Superyachts & Speedboats on Biscayne Bay & Atlantic Ocean!
  const yachts: THREE.Group[] = [];
  const yachtHullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.15,
    metalness: 0.25,
    clearcoat: 1.0,
  });
  const yachtGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.5,
    roughness: 0.1,
    metalness: 0.9,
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

  // 10. High-Altitude Volumetric Sunset Cloud Deck (380m .. 1050m)
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.SpriteMaterial({
    map: createCloudPuffTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  for (let c = 0; c < 240; c++) {
    const sprite = new THREE.Sprite(cloudMat);
    sprite.position.set((rand() - 0.5) * 4800, 380 + rand() * 680, (rand() - 0.5) * 4800);
    const sc = 180 + rand() * 340;
    sprite.scale.set(sc * 1.7, sc * 0.68, 1);
    cloudGroup.add(sprite);
  }
  scene.add(cloudGroup);

  return {
    skyDome,
    oceanShaderUniforms,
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

/**
 * Spawns a Draco-decoded 3D Ferrari Spider (`ferrari.glb`) on an unobstructed avenue lane
 * with a visible 3D Civilian Driver seated behind the steering wheel!
 */
export function spawnFerrariVehicle(
  id: number,
  ferrariGltf: GLTF,
  michelleGltf: GLTF,
  x: number,
  z: number,
  driveAxis: 'x' | 'z',
  laneCoord: number,
  driveDir: number,
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
): WorldVehicle {
  const preset = EXOTIC_CAR_PRESETS[id % EXOTIC_CAR_PRESETS.length];
  const mesh = new THREE.Group();

  const carClone = ferrariGltf.scene.clone(true);
  carClone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(carClone);
  const rawLen = Math.max(0.1, box.max.z - box.min.z);
  const scale = 4.65 / rawLen;
  carClone.scale.multiplyScalar(scale);
  carClone.rotation.y = Math.PI; // +Z forward
  carClone.updateMatrixWorld(true);
  const postBox = new THREE.Box3().setFromObject(carClone);
  carClone.position.y -= postBox.min.y;
  mesh.add(carClone);

  // Visible 3D Civilian Driver sitting in the left driver's bucket seat!
  const driverMesh = buildSeatedCarDriver(michelleGltf, id);
  driverMesh.position.set(0.38, 0.12, -0.12);
  mesh.add(driverMesh);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: preset.color,
    metalness: 0.84,
    roughness: 0.13,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  // Crystal-clear open spider windshield so the 3D civilian driver inside is clearly visible!
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    metalness: 0.05,
    roughness: 0.05,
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
