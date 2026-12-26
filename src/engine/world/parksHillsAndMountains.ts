import * as THREE from 'three';
import type { BuildingCollider } from '../viceCityWorld';
import { isHillsideDevelopmentAt } from './hillsideSuburbs';
import {
  CITY_PARK_ZONES,
  PARK_GRID_STEP,
  WILDERNESS_PATCHES,
  evalParkVertexHeight,
  evalWildernessVertexHeight,
  getGroundHeightAt,
  isCityParkBlock,
  isReservedCorridorBlock,
} from './worldLayout';
import {
  createWeatheredConcreteMaterial,
  getSharedDetailMaps,
} from './worldMaterials';

function mergeBufferGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasColor = false;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    const idx = g.getIndex();
    totalIndices += idx ? idx.count : g.attributes.position.count;
    if (g.attributes.color) hasColor = true;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices =
    totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const uAttr = g.attributes.uv;
    const cAttr = g.attributes.color;
    pos.set(pAttr.array as Float32Array, vOff * 3);
    if (nAttr) norm.set(nAttr.array as Float32Array, vOff * 3);
    if (uAttr) uv.set(uAttr.array as Float32Array, vOff * 2);
    if (col) {
      if (cAttr) {
        col.set(cAttr.array as Float32Array, vOff * 3);
      } else {
        col.fill(1, vOff * 3, (vOff + pAttr.count) * 3);
      }
    }
    const idx = g.getIndex();
    if (idx) {
      for (let k = 0; k < idx.count; k++) {
        indices[iOff++] = idx.getX(k) + vOff;
      }
    } else {
      for (let k = 0; k < pAttr.count; k++) {
        indices[iOff++] = k + vOff;
      }
    }
    vOff += pAttr.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Builds an indexed heightfield BufferGeometry using the exact `(u + v <= 1)` diagonal split
 * sampled by `sampleGridTriangleHeight` in `worldLayout.ts` so visual triangles and ground collision
 * match to 0.00mm at every slope and altitude!
 */
function buildExactHeightfieldGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  step: number,
  evalVertex: (x: number, z: number) => number,
): THREE.BufferGeometry {
  const segX = Math.round((maxX - minX) / step);
  const segZ = Math.round((maxZ - minZ) / step);
  const cols = segX + 1;
  const rows = segZ + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  let p = 0;
  let u = 0;
  for (let iz = 0; iz < rows; iz++) {
    const gz = minZ + iz * step;
    for (let ix = 0; ix < cols; ix++) {
      const gx = minX + ix * step;
      positions[p++] = gx;
      positions[p++] = evalVertex(gx, gz);
      positions[p++] = gz;
      uvs[u++] = gx / 12.0;
      uvs[u++] = gz / 12.0;
    }
  }

  const triCount = segX * segZ * 2;
  const indices =
    vertCount > 65535 ? new Uint32Array(triCount * 3) : new Uint16Array(triCount * 3);
  let idx = 0;
  for (let iz = 0; iz < segZ; iz++) {
    const row0 = iz * cols;
    const row1 = (iz + 1) * cols;
    for (let ix = 0; ix < segX; ix++) {
      const v00 = row0 + ix;
      const v10 = row0 + ix + 1;
      const v01 = row1 + ix;
      const v11 = row1 + ix + 1;

      // Triangle A (u + v <= 1): CCW upward normal (+Y)
      indices[idx++] = v00;
      indices[idx++] = v01;
      indices[idx++] = v10;

      // Triangle B (u + v > 1): CCW upward normal (+Y)
      indices[idx++] = v10;
      indices[idx++] = v01;
      indices[idx++] = v11;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Switch index buffers by distance to the nearest patch edge. At street level
 * the skyline only needs a coarse outline. Nearby ground keeps all collision vertices. */
export class TerrainPatch extends THREE.LOD {
  private readonly eye = new THREE.Vector3();
  private readonly bounds = new THREE.Box3();
  private readonly full: THREE.Mesh;
  private readonly far: THREE.Mesh;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, columns: number, stride: number) {
    super();
    geometry.computeBoundingBox();
    this.bounds.copy(geometry.boundingBox!);
    const rows = geometry.attributes.position.count / columns;
    const indices: number[] = [];
    for (let z = 0; z < rows - 1; z += stride) {
      const a = z * columns, b = Math.min(rows - 1, z + stride) * columns;
      for (let x = 0; x < columns - 1; x += stride) {
        const end = Math.min(columns - 1, x + stride);
        indices.push(a + x, b + x, a + end, a + end, b + x, b + end);
      }
    }
    const coarse = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) coarse.setAttribute(name, attribute);
    coarse.setIndex(indices);
    this.full = new THREE.Mesh(geometry, material);
    this.far = new THREE.Mesh(coarse, material);
    this.full.receiveShadow = true;
    this.addLevel(this.full, 0);
    this.addLevel(this.far, 480);
  }

  override update(camera: THREE.Camera) {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const distance = this.bounds.distanceToPoint(this.eye);
    this.full.visible = distance < (this.full.visible ? 520 : 480);
    this.far.visible = !this.full.visible;
  }
}

/**
 * Gritty Multi-Biome PBR Terrain Material for Parks, Rolling Foothills & 1,340m Alpine Mountains.
 * Uses 2K stone/aggregate detail maps + tri-planar cliff stratification + elevation/slope blending:
 * - Lush sun-dappled meadow & forest grass (with crushed-limestone park footpaths)
 * - Striated weathered granite & basalt rock faces on steep crags
 * - Highland alpine tundra/scree & bounded sunlit snowcaps above 740m!
 */
function createWildernessTerrainMaterial(
  texLoader: THREE.TextureLoader,
  isUrbanPark = false,
): THREE.MeshStandardMaterial {
  const detail = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: detail.nor,
    normalScale: new THREE.Vector2(1.18, 1.18),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailDiff = { value: detail.diff };
    shader.uniforms.uIsPark = { value: isUrbanPark ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vTerWorld;\nvarying vec3 vTerNorm;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpT = modelMatrix * vec4(transformed, 1.0);
         vTerWorld = wpT.xyz;
         vTerNorm = normalize(mat3(modelMatrix) * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDetailDiff;
         uniform float uIsPark;
         varying vec3 vTerWorld;
         varying vec3 vTerNorm;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float hY = vTerWorld.y;
         float upDot = clamp(vTerNorm.y, 0.0, 1.0);
         float slope = 1.0 - upDot;

         // Dual-scale 2K aggregate/soil/rock grain (close-up boot detail + macro ridge variation)
         vec3 microTex = texture2D(uDetailDiff, vTerWorld.xz / 4.2).rgb;
         vec3 macroTex = texture2D(uDetailDiff, vTerWorld.xz / 46.0).rgb;
         vec3 cliffTexX = texture2D(uDetailDiff, vTerWorld.zy / 11.0).rgb;
         vec3 cliffTexZ = texture2D(uDetailDiff, vTerWorld.xy / 11.0).rgb;
         vec3 cliffGrain = abs(vTerNorm.x) > abs(vTerNorm.z) ? cliffTexX : cliffTexZ;

         // 1. Lush Sun-Dappled Meadow & Woodland Grass (gritty organic olive/emerald, never plastic neon)
         float patchWave = 0.5 + 0.5 * sin(vTerWorld.x * 0.032 + macroTex.r * 3.2) * cos(vTerWorld.z * 0.029 - macroTex.g * 2.8);
         vec3 deepTurf = vec3(0.16, 0.28, 0.12);
         vec3 sunMeadow = vec3(0.28, 0.36, 0.16);
         vec3 grassCol = mix(deepTurf, sunMeadow, patchWave) * (0.76 + 0.48 * microTex.g);

         if (uIsPark > 0.5) {
           // Sculpted Urban Park crushed-coquina winding loop & cross promenade footpaths!
           vec2 cellCenter = floor(vTerWorld.xz / 80.0) * 80.0 + vec2(40.0);
           vec2 relP = vTerWorld.xz - cellCenter;
           float ringR = length(relP) - (14.8 + 1.8 * sin(atan(relP.y, relP.x) * 3.0));
           float diagA = abs(relP.x * 0.7071 + relP.y * 0.7071);
           float diagB = abs(relP.x * 0.7071 - relP.y * 0.7071);
           float pathDist = min(abs(ringR), min(diagA, diagB) + 0.35);
           float pathMask = (1.0 - smoothstep(1.35, 1.85, pathDist)) * step(0.45, hY);
           vec3 stonePath = vec3(0.62, 0.58, 0.50) * (0.80 + 0.38 * microTex.r);
           float curbEdge = smoothstep(1.15, 1.45, pathDist) * (1.0 - smoothstep(1.45, 1.80, pathDist)) * step(0.45, hY);
           stonePath = mix(stonePath, vec3(0.44, 0.41, 0.37), curbEdge * 0.65);
           grassCol = mix(grassCol, stonePath, pathMask);
         } else {
           // Coastal golden sand & wet surf rock fringe where wilderness meets the ocean
           float shoreMask = 1.0 - smoothstep(0.2, 4.2, hY);
           vec3 sandCol = vec3(0.68, 0.61, 0.47) * (0.82 + 0.34 * microTex.r);
           grassCol = mix(grassCol, sandCol, shoreMask);
         }

         // 2. Striated Dark Granite & Slate Cliff Rock (emerges on steep slopes & mountain crags)
         // Broad rock variation avoids the horizontal strobing of periodic height bands.
         float strata = clamp(0.65 * cliffGrain.r + 0.55 * macroTex.g, 0.0, 1.0);
         vec3 darkSlate = vec3(0.23, 0.23, 0.24);
         vec3 warmGranite = vec3(0.43, 0.40, 0.36);
         vec3 rockCol = mix(darkSlate, warmGranite, strata) * (0.74 + 0.50 * cliffGrain.g);

         // 3. Highland Alpine Tundra & Talus Scree (310m -> 740m)
         float highlandT = smoothstep(280.0, 620.0, hY);
         vec3 tundraCol = mix(vec3(0.29, 0.30, 0.20), rockCol, 0.58);
         vec3 baseBiome = mix(grassCol, tundraCol, highlandT);

         // Blend steep cliff rock across all elevations
         float cliffMask = smoothstep(0.18, 0.40, slope + highlandT * 0.14);
         vec3 terrainCol = mix(baseBiome, rockCol, cliffMask);
         vec2 ridge = vTerWorld.xz + hY * vec2(.37,-.61);
         float relief = sin(ridge.x*.027 + 1.35*sin(ridge.y*.045)) *
                        sin(ridge.y*.026 + .48*sin(ridge.x*.13));
         float scree = sin(ridge.y*.2+relief*3.) * cos(ridge.x*.135+ridge.y*.07);
         terrainCol *= 1. + (.12*relief + .052*scree) * (.42 + .58*cliffMask);

         // 4. Sunlit High-Alpine Snowcaps & Ridge Cornices above 740m (steep spires stay dark granite!)
         float snowAlt = smoothstep(730.0, 920.0 + macroTex.r * 70.0, hY);
         float snowHold = 1.0 - smoothstep(0.30, 0.52, slope);
         float snowMask = snowAlt * snowHold;
         vec3 snowCol = vec3(0.84, 0.87, 0.91) * (0.88 + 0.20 * microTex.b);
         diffuseColor.rgb = mix(terrainCol, snowCol, snowMask);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float snowR = smoothstep(730.0, 920.0, vTerWorld.y) * (1.0 - smoothstep(0.30, 0.52, 1.0 - clamp(vTerNorm.y, 0.0, 1.0)));
         roughnessFactor = mix(0.90, 0.62, snowR);
        `,
      );
  };

  return mat;
}

/**
 * Builds vertex-colored 3D tree trunk + canopy geometries for:
 * 1) Spreading Live Oak / Banyan Broadleaf Shade Trees
 * 2) Towering Mountain Pine / Conifer Trees
 * 3) Columnar Cypress Park Accent Trees
 */
export function buildTreeSpeciesGeometries(): {
  oakTrunkGeo: THREE.BufferGeometry;
  oakCanopyGeo: THREE.BufferGeometry;
  pineTrunkGeo: THREE.BufferGeometry;
  pineCanopyGeo: THREE.BufferGeometry;
  cypressCanopyGeo: THREE.BufferGeometry;
  boulderGeo: THREE.BufferGeometry;
} {
  const colorizeGeometry = (
    geo: THREE.BufferGeometry,
    evalCol: (x: number, y: number, z: number) => THREE.Color,
  ): THREE.BufferGeometry => {
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const c = evalCol(pos.getX(i), pos.getY(i), pos.getZ(i));
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  };

  // 1. Live Oak Trunk + 3 Flaring Main Boughs (unit height ~9.5m before instance scale)
  const oakTrunkParts: THREE.BufferGeometry[] = [];
  const mainBol = new THREE.CylinderGeometry(0.34, 0.62, 3.8, 8);
  mainBol.translate(0, 1.85, 0);
  oakTrunkParts.push(mainBol);

  const limbAngles = [0, 2.1, 4.2];
  for (const ang of limbAngles) {
    const limb = new THREE.CylinderGeometry(0.16, 0.28, 3.1, 6);
    limb.translate(0, 1.4, 0);
    limb.rotateZ(0.58);
    limb.rotateY(ang);
    limb.translate(0, 3.2, 0);
    oakTrunkParts.push(limb);
  }
  const oakTrunkGeo = mergeBufferGeometriesSimple(oakTrunkParts);

  // Live Oak Spreading Leafy Crown (7 organically-displaced icosahedral foliage clusters with baked bottom AO!)
  const oakClusters: Array<[number, number, number, number, number]> = [
    [0, 6.4, 0, 3.4, 2.3],
    [-2.3, 5.5, 1.2, 2.6, 1.85],
    [2.4, 5.6, 1.0, 2.55, 1.8],
    [0.2, 5.4, -2.4, 2.6, 1.85],
    [-1.8, 5.8, -1.7, 2.3, 1.7],
    [1.9, 5.9, -1.6, 2.3, 1.7],
    [0, 7.6, 0.2, 2.4, 1.65],
  ];
  const oakCanopyParts: THREE.BufferGeometry[] = [];
  for (const [cx, cy, cz, rHoriz, rVert] of oakClusters) {
    const puff = new THREE.IcosahedronGeometry(1, 1);
    const pAttr = puff.attributes.position;
    for (let k = 0; k < pAttr.count; k++) {
      const vx = pAttr.getX(k);
      const vy = pAttr.getY(k);
      const vz = pAttr.getZ(k);
      const jitter = 0.88 + 0.22 * Math.sin(vx * 4.3 + vy * 3.7 + vz * 5.1 + cx);
      pAttr.setXYZ(k, cx + vx * rHoriz * jitter, cy + vy * rVert * jitter, cz + vz * rHoriz * jitter);
    }
    puff.computeVertexNormals();
    colorizeGeometry(puff, (_x, y) => {
      // Sunlit crown tips -> deep shaded underside AO!
      const shade = THREE.MathUtils.clamp((y - 3.8) / 4.8, 0, 1);
      return new THREE.Color().setRGB(
        THREE.MathUtils.lerp(0.38, 1.02, shade),
        THREE.MathUtils.lerp(0.42, 1.04, shade),
        THREE.MathUtils.lerp(0.34, 0.92, shade),
      );
    });
    oakCanopyParts.push(puff);
  }
  const oakCanopyGeo = mergeBufferGeometriesSimple(oakCanopyParts);

  // 2. Tall Mountain Conifer / Pine Tree (~15m unit height before instance scale)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.14, 0.42, 9.5, 7);
  pineTrunkGeo.translate(0, 4.7, 0);

  const pineTiers: Array<[number, number, number]> = [
    [4.6, 3.35, 3.8],
    [6.8, 2.85, 3.6],
    [8.9, 2.30, 3.4],
    [10.8, 1.75, 3.1],
    [12.5, 1.15, 2.8],
  ];
  const pineParts: THREE.BufferGeometry[] = [];
  for (const [ty, radius, height] of pineTiers) {
    const cone = new THREE.ConeGeometry(radius, height, 9, 1);
    const pAttr = cone.attributes.position;
    for (let k = 0; k < pAttr.count; k++) {
      const vx = pAttr.getX(k);
      const vy = pAttr.getY(k);
      const vz = pAttr.getZ(k);
      if (vy < 0) {
        const ang = Math.atan2(vz, vx);
        const droop = 0.22 * Math.sin(ang * 5.0 + ty);
        pAttr.setY(k, vy + droop);
      }
    }
    cone.translate(0, ty, 0);
    cone.computeVertexNormals();
    colorizeGeometry(cone, (_x, y) => {
      const tierShade = THREE.MathUtils.clamp((y - 2.6) / 11.2, 0, 1);
      return new THREE.Color().setRGB(
        THREE.MathUtils.lerp(0.36, 0.96, tierShade),
        THREE.MathUtils.lerp(0.40, 1.00, tierShade),
        THREE.MathUtils.lerp(0.36, 0.94, tierShade),
      );
    });
    pineParts.push(cone);
  }
  const pineCanopyGeo = mergeBufferGeometriesSimple(pineParts);

  // 3. Columnar Park Cypress Spire Canopy (~11.5m unit height)
  const cypParts: THREE.BufferGeometry[] = [];
  const cypBase = new THREE.CylinderGeometry(0.22, 0.36, 2.6, 7);
  cypBase.translate(0, 1.3, 0);
  colorizeGeometry(cypBase, () => new THREE.Color(0.32, 0.24, 0.18));
  cypParts.push(cypBase);

  for (const [cy, rx, ry] of [
    [4.4, 1.45, 2.5],
    [6.9, 1.32, 2.6],
    [9.2, 0.95, 2.4],
  ] as Array<[number, number, number]>) {
    const sp = new THREE.IcosahedronGeometry(1, 1);
    const pAttr = sp.attributes.position;
    for (let k = 0; k < pAttr.count; k++) {
      pAttr.setXYZ(k, pAttr.getX(k) * rx, cy + pAttr.getY(k) * ry, pAttr.getZ(k) * rx);
    }
    sp.computeVertexNormals();
    colorizeGeometry(sp, (_x, y) => {
      const s = THREE.MathUtils.clamp((y - 2.2) / 9.2, 0, 1);
      return new THREE.Color().setRGB(
        THREE.MathUtils.lerp(0.42, 1.0, s),
        THREE.MathUtils.lerp(0.46, 1.02, s),
        THREE.MathUtils.lerp(0.36, 0.90, s),
      );
    });
    cypParts.push(sp);
  }
  const cypressCanopyGeo = mergeBufferGeometriesSimple(cypParts);

  // 4. Faceted Sculpted Granite Boulder Geometry
  const boulderRaw = new THREE.IcosahedronGeometry(1.0, 1);
  const bp = boulderRaw.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const vx = bp.getX(i);
    const vy = bp.getY(i);
    const vz = bp.getZ(i);
    const f = 0.82 + 0.26 * Math.sin(vx * 3.1 + vz * 2.7) * Math.cos(vy * 2.9 - vx * 1.8);
    bp.setXYZ(i, vx * f * 1.18, vy * f * 0.76, vz * f * 1.08);
  }
  const boulderGeo = boulderRaw.index ? boulderRaw.toNonIndexed() : boulderRaw;
  boulderGeo.computeVertexNormals();

  return {
    oakTrunkGeo,
    oakCanopyGeo,
    pineTrunkGeo,
    pineCanopyGeo,
    cypressCanopyGeo,
    boulderGeo,
  };
}

function deterministicHash(a: number, b: number, salt = 0): number {
  let h = Math.imul(Math.round(a * 13) + salt * 7919, 374761393) ^ Math.imul(Math.round(b * 17), 668265263);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Builds:
 * 1) All 10 Walkable 3D Sculpted Urban & Island Parks (rolling green hills, crushed-stone paths,
 *    reflective ponds, classical walkable gazebos, benches, boulders & dense shade tree groves).
 * 2) Vast Mainland Foothills, Mount Vice Offshore Volcanic Island & 1,340m Flyable Alpine Mountain Ranges
 *    with 100% vertex-accurate ground collision (`getGroundHeightAt`).
 * 3) 4,000+ Multi-Species 3D Trees (Live Oaks, Mountain Pines & Cypresses) + 900+ Granite Boulders
 *    + Foothill Ranger Fire-Lookout Tower + Mount Leonida Summit Stone Observatory & Signal Beacon!
 */
export function buildParksHillsAndMountains(
  scene: THREE.Scene,
  texLoader: THREE.TextureLoader,
  waterNormals: THREE.Texture,
  registerCollider: (b: BuildingCollider) => void,
): void {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ==========================================================================
  // Use a common material across patches so switching resolution keeps the same shader.
  const terrain = createWildernessTerrainMaterial(texLoader, false);
  for (const { minX, maxX, minZ, maxZ, step } of WILDERNESS_PATCHES) {
    const geo = buildExactHeightfieldGeometry(minX, maxX, minZ, maxZ, step, evalWildernessVertexHeight);
    scene.add(new TerrainPatch(geo, terrain, Math.round((maxX - minX) / step) + 1, 4));
  }

  const grass = createWildernessTerrainMaterial(texLoader, true);
  for (const zone of CITY_PARK_ZONES) {
    const geo = buildExactHeightfieldGeometry(
      zone.minX, zone.maxX, zone.minZ, zone.maxZ, PARK_GRID_STEP,
      (gx, gz) => evalParkVertexHeight(zone, gx, gz),
    );
    scene.add(new TerrainPatch(geo, grass, Math.round((zone.maxX - zone.minX) / PARK_GRID_STEP) + 1, 3));
  }

  // Reflective Park Ponds & Lagoons
  const pondWaterMat = new THREE.MeshPhysicalMaterial({
    color: 0x166b74,
    normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.07,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.05,
  });

  // Collect architectural & prop boxes across all parks and mountain summits
  interface BoxSpec {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY?: number;
    color: THREE.Color;
  }
  const stoneStructBoxes: BoxSpec[] = [];
  const timberBoxes: BoxSpec[] = [];
  const darkIronBoxes: BoxSpec[] = [];
  const warmGlowBoxes: BoxSpec[] = [];
  const boulderSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number; color: THREE.Color }> = [];

  const stoneCol = new THREE.Color(0xd6cfc2);
  const roofCopperCol = new THREE.Color(0x3a5a52);
  const cedarWoodCol = new THREE.Color(0x6e472b);
  const benchWoodCol = new THREE.Color(0x7c4f2e);
  const ironCol = new THREE.Color(0x22262c);
  const beaconOrangeCol = new THREE.Color(0xff5722);
  const lanternWarmCol = new THREE.Color(0xffe0a3);

  const granitePalette = [
    new THREE.Color(0x7d7a74),
    new THREE.Color(0x686662),
    new THREE.Color(0x8a8378),
    new THREE.Color(0x595b5d),
  ];

  // Populate ponds, walkable stone gazebos, benches, lamps & shoreline boulders in every City Park!
  const gazeboRoofs: Array<{ x: number; y: number; z: number; r: number }> = [];
  for (const zone of CITY_PARK_ZONES) {
    if (zone.pond) {
      const pondGeo = new THREE.CircleGeometry(1, 28);
      pondGeo.rotateX(-Math.PI / 2);
      pondGeo.scale(zone.pond.rx * 1.04, 1, zone.pond.rz * 1.04);
      const pondMesh = new THREE.Mesh(pondGeo, pondWaterMat);
      pondMesh.position.set(zone.pond.cx, zone.pond.waterY, zone.pond.cz);
      pondMesh.receiveShadow = true;
      scene.add(pondMesh);

      // Natural granite boulders lining pond banks
      for (let b = 0; b < 12; b++) {
        const ang = (b / 12) * Math.PI * 2 + 0.25;
        const bx = zone.pond.cx + Math.cos(ang) * (zone.pond.rx * 0.98);
        const bz = zone.pond.cz + Math.sin(ang) * (zone.pond.rz * 0.98);
        const by = getGroundHeightAt(bx, bz);
        const s = 0.65 + deterministicHash(bx, bz, 3) * 0.85;
        boulderSpecs.push({
          x: bx,
          y: by + s * 0.24,
          z: bz,
          sx: s * 1.2,
          sy: s * 0.72,
          sz: s,
          rotY: ang * 1.7,
          color: granitePalette[b % granitePalette.length],
        });
      }
    }

    if (zone.gazebo) {
      const gx = zone.gazebo.x;
      const gz = zone.gazebo.z;
      const gy = getGroundHeightAt(gx, gz);
      // Stone octagon-style stepped plinth
      stoneStructBoxes.push(
        { x: gx, y: gy + 0.18, z: gz, w: 7.4, h: 0.44, d: 7.4, color: stoneCol },
        { x: gx, y: gy + 0.18, z: gz, w: 7.4, h: 0.44, d: 7.4, rotY: Math.PI / 4, color: stoneCol },
      );
      // 8 perimeter stone columns (open interior so APEX can walk straight inside!)
      for (let c = 0; c < 8; c++) {
        const ang = (c / 8) * Math.PI * 2 + Math.PI / 8;
        const px = gx + Math.cos(ang) * 3.05;
        const pz = gz + Math.sin(ang) * 3.05;
        stoneStructBoxes.push({ x: px, y: gy + 2.0, z: pz, w: 0.34, h: 3.25, d: 0.34, color: stoneCol });
      }
      // Overhead gazebo canopy collider (`minY` lets 1.88m APEX walk cleanly inside!)
      registerCollider({
        minX: gx - 3.6,
        maxX: gx + 3.6,
        minZ: gz - 3.6,
        maxZ: gz + 3.6,
        minY: gy + 3.35,
        roofY: gy + 5.1,
      });
      gazeboRoofs.push({ x: gx, y: gy + 4.35, z: gz, r: 4.5 });
      warmGlowBoxes.push({ x: gx, y: gy + 3.45, z: gz, w: 0.55, h: 0.35, d: 0.55, color: lanternWarmCol });

      // Two interior wooden benches facing the park
      for (const side of [-1.7, 1.7]) {
        timberBoxes.push({ x: gx + side, y: gy + 0.68, z: gz, w: 0.65, h: 0.12, d: 2.2, color: benchWoodCol });
        darkIronBoxes.push(
          { x: gx + side, y: gy + 0.48, z: gz - 0.85, w: 0.55, h: 0.42, d: 0.12, color: ironCol },
          { x: gx + side, y: gy + 0.48, z: gz + 0.85, w: 0.55, h: 0.42, d: 0.12, color: ironCol },
        );
      }
    }

    // Park Perimeter & Promenade Benches + Warm Cast-Iron Globe Path Lamps
    const cx = (zone.minX + zone.maxX) * 0.5;
    const cz = (zone.minZ + zone.maxZ) * 0.5;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + 0.4;
      const rad = Math.min(zone.maxX - zone.minX, zone.maxZ - zone.minZ) * 0.31;
      const bx = cx + Math.cos(ang) * rad;
      const bz = cz + Math.sin(ang) * rad;
      if (
        zone.pond &&
        Math.hypot((bx - zone.pond.cx) / zone.pond.rx, (bz - zone.pond.cz) / zone.pond.rz) < 1.32
      ) {
        continue;
      }
      const by = getGroundHeightAt(bx, bz);
      const rot = ang + Math.PI / 2;
      // Wooden slat park bench + backrest + cast-iron legs
      timberBoxes.push(
        { x: bx, y: by + 0.48, z: bz, w: 2.1, h: 0.10, d: 0.58, rotY: rot, color: benchWoodCol },
        { x: bx, y: by + 0.82, z: bz, w: 2.1, h: 0.42, d: 0.10, rotY: rot, color: benchWoodCol },
      );
      darkIronBoxes.push({ x: bx, y: by + 0.25, z: bz, w: 1.85, h: 0.46, d: 0.52, rotY: rot, color: ironCol });

      // Cast-iron park path lamp beside every other bench
      if (k % 2 === 0) {
        const lx = bx + Math.cos(ang) * 1.8;
        const lz = bz + Math.sin(ang) * 1.8;
        const ly = getGroundHeightAt(lx, lz);
        darkIronBoxes.push({ x: lx, y: ly + 1.85, z: lz, w: 0.16, h: 3.7, d: 0.16, color: ironCol });
        warmGlowBoxes.push({ x: lx, y: ly + 3.82, z: lz, w: 0.42, h: 0.46, d: 0.42, color: lanternWarmCol });
      }
    }

    // Scenic hilltop boulder outcrop inside each park
    for (let r = 0; r < 5; r++) {
      const rx = cx + zone.hillOffX + (deterministicHash(cx, r, 11) - 0.5) * 14;
      const rz = cz + zone.hillOffZ + (deterministicHash(cz, r, 12) - 0.5) * 14;
      if (
        zone.pond &&
        Math.hypot((rx - zone.pond.cx) / zone.pond.rx, (rz - zone.pond.cz) / zone.pond.rz) < 1.35
      ) {
        continue;
      }
      if (zone.gazebo && Math.hypot(rx - zone.gazebo.x, rz - zone.gazebo.z) < 6.0) continue;
      const ry = getGroundHeightAt(rx, rz);
      const bs = 1.15 + deterministicHash(rx, rz, 13) * 1.45;
      boulderSpecs.push({
        x: rx,
        y: ry + bs * 0.28,
        z: rz,
        sx: bs * 1.25,
        sy: bs * 0.82,
        sz: bs * 1.05,
        rotY: r * 1.3,
        color: granitePalette[r % granitePalette.length],
      });
      if (bs > 1.8) {
        registerCollider({
          minX: rx - bs * 0.95,
          maxX: rx + bs * 0.95,
          minZ: rz - bs * 0.85,
          maxZ: rz + bs * 0.85,
          roofY: ry + bs * 0.85,
          skipCameraCollide: true,
        });
      }
    }
  }

  if (gazeboRoofs.length > 0) {
    const roofConeGeo = new THREE.ConeGeometry(1, 1.85, 8);
    const roofInst = new THREE.InstancedMesh(
      roofConeGeo,
      new THREE.MeshStandardMaterial({ color: roofCopperCol, roughness: 0.58, metalness: 0.32 }),
      gazeboRoofs.length,
    );
    roofInst.castShadow = true;
    roofInst.receiveShadow = true;
    roofInst.frustumCulled = false;
    gazeboRoofs.forEach((gr, idx) => {
      dummy.position.set(gr.x, gr.y, gr.z);
      dummy.rotation.set(0, Math.PI / 8, 0);
      dummy.scale.set(gr.r, 1, gr.r);
      dummy.updateMatrix();
      roofInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(roofInst);
  }

  // ==========================================================================
  // 3. FOOTHILL FIRE-LOOKOUT TOWER & MOUNT LEONIDA 1,240M SUMMIT OBSERVATORY!
  // ==========================================================================
  // A) Walkable Timber & Steel Ranger Fire-Lookout Tower on Foothill Overlook Ridge (-220, -3160)
  {
    const tx = -220;
    const tz = -3160;
    const ty = getGroundHeightAt(tx, tz);
    stoneStructBoxes.push({ x: tx, y: ty + 0.35, z: tz, w: 9.5, h: 1.2, d: 9.5, color: stoneCol });
    for (const lx of [-3.4, 3.4]) {
      for (const lz of [-3.4, 3.4]) {
        timberBoxes.push({ x: tx + lx, y: ty + 7.4, z: tz + lz, w: 0.48, h: 14.2, d: 0.48, color: cedarWoodCol });
      }
    }
    // Cross-bracing & Elevated Observation Deck at `ty + 14.5m`
    for (const braceY of [ty + 4.8, ty + 9.8]) {
      darkIronBoxes.push(
        { x: tx, y: braceY, z: tz - 3.4, w: 7.2, h: 0.24, d: 0.24, color: ironCol },
        { x: tx, y: braceY, z: tz + 3.4, w: 7.2, h: 0.24, d: 0.24, color: ironCol },
        { x: tx - 3.4, y: braceY, z: tz, w: 0.24, h: 0.24, d: 7.2, color: ironCol },
        { x: tx + 3.4, y: braceY, z: tz, w: 0.24, h: 0.24, d: 7.2, color: ironCol },
      );
    }
    timberBoxes.push(
      { x: tx, y: ty + 14.4, z: tz, w: 9.8, h: 0.45, d: 9.8, color: cedarWoodCol },
      { x: tx, y: ty + 18.4, z: tz, w: 8.6, h: 0.45, d: 8.6, color: roofCopperCol },
    );
    // Railing + 4 cabin corner posts
    for (const cxp of [-3.2, 3.2]) {
      for (const czp of [-3.2, 3.2]) {
        timberBoxes.push({ x: tx + cxp, y: ty + 16.4, z: tz + czp, w: 0.32, h: 3.8, d: 0.32, color: cedarWoodCol });
      }
    }
    warmGlowBoxes.push({ x: tx, y: ty + 17.8, z: tz, w: 1.4, h: 0.45, d: 1.4, color: lanternWarmCol });
    registerCollider({
      minX: tx - 4.9,
      maxX: tx + 4.9,
      minZ: tz - 4.9,
      maxZ: tz + 4.9,
      minY: ty + 13.8,
      roofY: ty + 14.65,
    });
  }

  // B) Mount Leonida Grand Summit Stone Observatory Deck & Aviation Beacon (-360, -5560)
  //    + Mount Vice Offshore Volcanic Rim Beacon (4460, -2160)
  for (const [sx, sz] of [
    [-360, -5560],
    [1360, -4560],
    [-5160, 240],
    [4460, -2160],
  ] as Array<[number, number]>) {
    const sy = getGroundHeightAt(sx, sz);
    stoneStructBoxes.push(
      { x: sx, y: sy + 0.55, z: sz, w: 15.0, h: 2.2, d: 15.0, color: stoneCol },
      { x: sx, y: sy + 1.85, z: sz, w: 11.5, h: 0.65, d: 11.5, color: new THREE.Color(0x949088) },
    );
    // Steel Communications / Aviation Signal Mast on each major mountain summit!
    darkIronBoxes.push(
      { x: sx, y: sy + 11.0, z: sz, w: 0.85, h: 18.0, d: 0.85, color: ironCol },
      { x: sx, y: sy + 16.5, z: sz, w: 4.6, h: 0.32, d: 0.32, color: ironCol },
    );
    warmGlowBoxes.push({ x: sx, y: sy + 20.4, z: sz, w: 0.95, h: 0.95, d: 0.95, color: beaconOrangeCol });
    registerCollider({
      minX: sx - 7.5,
      maxX: sx + 7.5,
      minZ: sz - 7.5,
      maxZ: sz + 7.5,
      roofY: sy + 2.18,
    });
  }

  // ==========================================================================
  // 4. 4,000+ MULTI-SPECIES 3D TREES (LIVE OAKS, MOUNTAIN PINES & CYPRESSES)
  // ==========================================================================
  interface TreePlacement {
    x: number;
    y: number;
    z: number;
    scale: number;
    rotY: number;
    tint: THREE.Color;
  }
  const liveOaks: TreePlacement[] = [];
  const mountainPines: TreePlacement[] = [];
  const parkCypresses: TreePlacement[] = [];

  const oakTints = [
    new THREE.Color(0x3a5f2b),
    new THREE.Color(0x2f5224),
    new THREE.Color(0x476930),
    new THREE.Color(0x355829),
    new THREE.Color(0x526e34),
  ];
  const pineTints = [
    new THREE.Color(0x234229),
    new THREE.Color(0x1d3824),
    new THREE.Color(0x2b4b2e),
    new THREE.Color(0x274532),
  ];
  const cypressTints = [
    new THREE.Color(0x365c2b),
    new THREE.Color(0x446830),
    new THREE.Color(0x2d4e25),
  ];

  // A) Dense Lush Groves inside all 10 Urban & Island Parks
  for (const zone of CITY_PARK_ZONES) {
    const area = (zone.maxX - zone.minX) * (zone.maxZ - zone.minZ);
    const count = Math.min(72, Math.max(18, Math.round(area / 135)));
    for (let i = 0; i < count; i++) {
      const rx = zone.minX + 3.5 + deterministicHash(zone.minX + i, zone.minZ, 21) * (zone.maxX - zone.minX - 7.0);
      const rz = zone.minZ + 3.5 + deterministicHash(zone.maxX, zone.maxZ + i, 22) * (zone.maxZ - zone.minZ - 7.0);
      if (
        zone.pond &&
        Math.hypot((rx - zone.pond.cx) / zone.pond.rx, (rz - zone.pond.cz) / zone.pond.rz) < 1.28
      ) {
        continue;
      }
      if (zone.gazebo && Math.hypot(rx - zone.gazebo.x, rz - zone.gazebo.z) < 6.2) continue;

      const ry = getGroundHeightAt(rx, rz);
      const speciesRoll = deterministicHash(rx, rz, 23);
      const rotY = speciesRoll * Math.PI * 2;
      const sc = 0.85 + deterministicHash(rx, rz, 24) * 0.58;

      if (speciesRoll < 0.56) {
        liveOaks.push({
          x: rx,
          y: ry - 0.12,
          z: rz,
          scale: sc,
          rotY,
          tint: oakTints[i % oakTints.length],
        });
        registerCollider({
          minX: rx - 0.48 * sc,
          maxX: rx + 0.48 * sc,
          minZ: rz - 0.48 * sc,
          maxZ: rz + 0.48 * sc,
          roofY: ry + 4.5,
          skipCameraCollide: true,
        });
      } else if (speciesRoll < 0.82) {
        parkCypresses.push({
          x: rx,
          y: ry - 0.10,
          z: rz,
          scale: sc * 1.05,
          rotY,
          tint: cypressTints[i % cypressTints.length],
        });
      } else {
        mountainPines.push({
          x: rx,
          y: ry - 0.12,
          z: rz,
          scale: sc * 0.92,
          rotY,
          tint: pineTints[i % pineTints.length],
        });
      }
    }
  }

  // B) Street-Side & Suburban Broadleaf Shade Oaks across Coral Gables, Midtown, Star Island & Port Gellhorn!
  for (let bx = -2360; bx <= 1480; bx += 80) {
    if (bx > 280 && bx < 840) continue;
    for (let bz = -1640; bz <= 1480; bz += 80) {
      if (isReservedCorridorBlock(bx, bz) || isCityParkBlock(bx, bz)) continue;
      const hRoll = deterministicHash(bx, bz, 31);
      // Higher tree density in Coral Gables, North Beach, Star Island & West Suburbs; accent oaks in Downtown!
      const isLeafyDistrict =
        (bx >= -240 && bx <= 200 && bz <= -280) ||
        bx <= -1160 ||
        bx >= 840;
      if (hRoll > (isLeafyDistrict ? 0.62 : 0.24)) continue;

      const cornerX = bx + (hRoll > 0.31 ? 23.2 : -23.2);
      const cornerZ = bz + (deterministicHash(bx, bz, 32) > 0.5 ? 23.2 : -23.2);
      const gy = getGroundHeightAt(cornerX, cornerZ);
      if (gy < -0.02 || gy > 1.5) continue;

      const sc = 0.72 + deterministicHash(bx, bz, 33) * 0.42;
      liveOaks.push({
        x: cornerX,
        y: gy - 0.08,
        z: cornerZ,
        scale: sc,
        rotY: hRoll * Math.PI * 2,
        tint: oakTints[Math.abs(Math.round(bx + bz)) % oakTints.length],
      });
    }
  }

  // C) Sprawling Foothill Woodlands, Alpine Pine Forests & Mountain Boulders (North, West & Mount Vice Island!)
  const scatterWildernessBiome = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    cell: number,
  ) => {
    for (let gx = minX; gx <= maxX; gx += cell) {
      for (let gz = minZ; gz <= maxZ; gz += cell) {
        const r1 = deterministicHash(gx, gz, 41);
        const r2 = deterministicHash(gx, gz, 42);
        const wx = gx + (r1 - 0.5) * cell * 0.88;
        const wz = gz + (r2 - 0.5) * cell * 0.88;

        // Skip built city interior, expanded islands, Port Vice, and developed hillside lots/roads
        if (wx >= -2645 && wx <= 360 && wz >= -2485 && wz <= 2010) continue;
        if (wx >= 700 && wx <= 2420 && wz >= -2460 && wz <= 1400) continue;
        if (wx >= 3100 && wx <= 3900 && wz >= -2400 && wz <= -1060) continue;
        if (isHillsideDevelopmentAt(wx, wz)) continue;

        const wy = getGroundHeightAt(wx, wz);
        if (wy < 2.2) continue;

        // Approximate local slope from 8m neighbor offsets
        const slopeX = Math.abs(getGroundHeightAt(wx + 8, wz) - wy) / 8;
        const slopeZ = Math.abs(getGroundHeightAt(wx, wz + 8) - wy) / 8;
        const maxSlope = Math.max(slopeX, slopeZ);

        // Scatter rugged granite boulders on crags, ridges & foothills
        if (r1 < 0.14 && wy < 980) {
          const bs = 1.6 + r2 * 4.2;
          boulderSpecs.push({
            x: wx,
            y: wy + bs * 0.22,
            z: wz,
            sx: bs * 1.3,
            sy: bs * 0.85,
            sz: bs,
            rotY: r1 * 18.0,
            color: granitePalette[Math.floor(r2 * granitePalette.length)],
          });
        }

        // Timberline at ~650m; cliffs steeper than 0.62 stay bare granite!
        if (wy > 650 || maxSlope > 0.60) continue;

        // Forest grove clustering so hillsides have natural meadows AND dense woods!
        const groveDensity =
          0.52 + 0.48 * Math.sin(wx * 0.0038 + 0.9) * Math.cos(wz * 0.0041 - 0.5);
        if (deterministicHash(gx, gz, 43) > groveDensity * 0.78) continue;

        const sc = 0.95 + deterministicHash(gx, gz, 44) * 0.95;
        const rotY = r1 * Math.PI * 2;
        const idx = Math.floor(r2 * 100);

        if (wy < 155 && r2 < 0.44) {
          liveOaks.push({
            x: wx,
            y: wy - 0.25,
            z: wz,
            scale: sc * 1.08,
            rotY,
            tint: oakTints[idx % oakTints.length],
          });
        } else if (wy < 95 && r2 > 0.88) {
          parkCypresses.push({
            x: wx,
            y: wy - 0.20,
            z: wz,
            scale: sc * 1.12,
            rotY,
            tint: cypressTints[idx % cypressTints.length],
          });
        } else {
          // Tall Mountain Pines dominate upper foothills & alpine valleys up to timberline!
          mountainPines.push({
            x: wx,
            y: wy - 0.30,
            z: wz,
            scale: sc * 1.18,
            rotY,
            tint: pineTints[idx % pineTints.length],
          });
        }
      }
    }
  };

  // Dense close-in foothills (`72m` cell) + broad mountain range forests (`125m` cell) + Mount Vice Island (`85m` cell)
  scatterWildernessBiome(-3900, 1900, -4500, -2490, 74);
  scatterWildernessBiome(-3900, -2650, -2480, 2200, 78);
  scatterWildernessBiome(-7600, 2600, -8400, -4520, 128);
  scatterWildernessBiome(-7200, -3950, -4480, 2900, 132);
  scatterWildernessBiome(3300, 5950, -3550, -850, 86);

  // ==========================================================================
  // 5. FLUSH ALL TREE, BOULDER & PARK ARCHITECTURE BATCHES AS INSTANCED MESHES
  // ==========================================================================
  const {
    oakTrunkGeo,
    oakCanopyGeo,
    pineTrunkGeo,
    pineCanopyGeo,
    cypressCanopyGeo,
    boulderGeo,
  } = buildTreeSpeciesGeometries();

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x4b382a,
    roughness: 0.94,
    metalness: 0.02,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.68,
  });

  if (liveOaks.length > 0) {
    const oakTrunkInst = new THREE.InstancedMesh(oakTrunkGeo, barkMat, liveOaks.length);
    const oakCanopyInst = new THREE.InstancedMesh(oakCanopyGeo, foliageMat, liveOaks.length);
    oakTrunkInst.castShadow = true;
    oakTrunkInst.receiveShadow = true;
    oakCanopyInst.castShadow = true;
    oakCanopyInst.receiveShadow = true;
    oakTrunkInst.frustumCulled = false;
    oakCanopyInst.frustumCulled = false;

    liveOaks.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      oakTrunkInst.setMatrixAt(idx, dummy.matrix);
      oakCanopyInst.setMatrixAt(idx, dummy.matrix);
      oakCanopyInst.setColorAt(idx, t.tint);
    });
    if (oakCanopyInst.instanceColor) oakCanopyInst.instanceColor.needsUpdate = true;
    scene.add(oakTrunkInst, oakCanopyInst);
  }

  if (mountainPines.length > 0) {
    const pineTrunkInst = new THREE.InstancedMesh(pineTrunkGeo, barkMat, mountainPines.length);
    const pineCanopyInst = new THREE.InstancedMesh(pineCanopyGeo, foliageMat, mountainPines.length);
    pineTrunkInst.castShadow = true;
    pineTrunkInst.receiveShadow = true;
    pineCanopyInst.castShadow = true;
    pineCanopyInst.receiveShadow = true;
    pineTrunkInst.frustumCulled = false;
    pineCanopyInst.frustumCulled = false;

    mountainPines.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      pineTrunkInst.setMatrixAt(idx, dummy.matrix);
      pineCanopyInst.setMatrixAt(idx, dummy.matrix);
      pineCanopyInst.setColorAt(idx, t.tint);
    });
    if (pineCanopyInst.instanceColor) pineCanopyInst.instanceColor.needsUpdate = true;
    scene.add(pineTrunkInst, pineCanopyInst);
  }

  if (parkCypresses.length > 0) {
    const cypressInst = new THREE.InstancedMesh(cypressCanopyGeo, foliageMat, parkCypresses.length);
    cypressInst.castShadow = true;
    cypressInst.receiveShadow = true;
    cypressInst.frustumCulled = false;
    parkCypresses.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      cypressInst.setMatrixAt(idx, dummy.matrix);
      cypressInst.setColorAt(idx, t.tint);
    });
    if (cypressInst.instanceColor) cypressInst.instanceColor.needsUpdate = true;
    scene.add(cypressInst);
  }

  if (boulderSpecs.length > 0) {
    const boulderMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
    boulderMat.roughness = 0.90;
    const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderSpecs.length);
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;
    boulderInst.frustumCulled = false;
    boulderSpecs.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(idx, dummy.matrix);
      boulderInst.setColorAt(idx, b.color);
    });
    if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
    scene.add(boulderInst);
  }

  const flushBoxes = (items: BoxSpec[], mat: THREE.Material, castShadow = true) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    items.forEach((it, idx) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY ?? 0, 0);
      dummy.scale.set(it.w, it.h, it.d);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, it.color);
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
  };

  flushBoxes(stoneStructBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff), true);
  flushBoxes(
    timberBoxes,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.04 }),
    true,
  );
  flushBoxes(
    darkIronBoxes,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.46, metalness: 0.72 }),
    true,
  );
  flushBoxes(
    warmGlowBoxes,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffb764),
      emissiveIntensity: 0.92,
      roughness: 0.25,
    }),
    false,
  );
}
