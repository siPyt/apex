import * as THREE from 'three';
import type { BuildingCollider } from '../viceCityWorld';
import { getGroundHeightAt } from './worldLayout';
import { resolveImportedDistrictName } from './importedDistricts';
import { HIGHWAY_ROUTES } from './transitNetwork';
import { createWeatheredConcreteMaterial } from './worldMaterials';
import { createBoxFacadeMaterial, createHillRoadMaterial } from './facadeMaterials';
import { buildTreeSpeciesGeometries } from './parksHillsAndMountains';

/**
 * LEONIDA HILLS & WESTRIDGE — terraced hillside suburbs climbing the foothills above the city.
 *
 * Roads are traced along the real terrain contours (like real hill neighborhoods), plus winding
 * switchback connectors climbing up from the city's avenue grid. Homes sit on cut pads with
 * concrete foundations, retaining walls, sloped driveways, cantilevered decks, pools and yard trees.
 */

export type HillHouseType = 'modern' | 'villa' | 'ranch';

export interface HillRoad {
  id: number;
  pts: Array<{ x: number; z: number }>;
}

export interface HillLot {
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  base: number;
  low: number;
  roadY: number;
  roadX: number;
  roadZ: number;
  setback: number;
  type: HillHouseType;
  seed: number;
}

export interface HillsideLayout {
  roads: HillRoad[];
  lots: HillLot[];
}

const CELL = 4;
const ROAD_STEP = 8;
const MAX_LOTS = 420;

/** Hillside development regions: north above Downtown/North Beach, west above Port Gellhorn. */
const HILL_REGIONS = [
  { name: 'LEONIDA HILLS ESTATES', minX: -2400, maxX: 1700, minZ: -4200, maxZ: -2500 },
  { name: 'WESTRIDGE HILLS', minX: -3950, maxX: -2660, minZ: -2300, maxZ: 1900 },
] as const;

/** The hillside "LEONIDA" sign on the foothill overlook facing the city. */
export const LEONIDA_SIGN = { cx: -220, z: -2770, letterW: 11, letterH: 14, gap: 2.2 };
const SIGN_RESERVE = { minX: -320, maxX: -120, minZ: -2830, maxZ: -2700 };

function hash2(a: number, b: number, salt = 0): number {
  let h = Math.imul(Math.round(a * 7) + salt * 9176, 374761393) ^ Math.imul(Math.round(b * 11) + 1, 668265263);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const hAt = (x: number, z: number) => getGroundHeightAt(x, z);

function regionAt(x: number, z: number): (typeof HILL_REGIONS)[number] | null {
  for (const r of HILL_REGIONS) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return r;
  }
  return null;
}

export function resolveHillsideDistrictName(x: number, z: number): string | null {
  return regionAt(x, z)?.name ?? null;
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}
let highwaySegs: Seg[] | null = null;
function nearHighway(x: number, z: number, clearance: number): boolean {
  if (!highwaySegs) {
    highwaySegs = [];
    for (const r of HIGHWAY_ROUTES) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i];
        const [bx, bz] = r.points[i + 1];
        highwaySegs.push({ ax, az, bx, bz });
      }
    }
  }
  for (const s of highwaySegs) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
    const px = s.ax + dx * t;
    const pz = s.az + dz * t;
    if ((x - px) * (x - px) + (z - pz) * (z - pz) < clearance * clearance) return true;
  }
  return false;
}

function isExcluded(x: number, z: number): boolean {
  if (x >= SIGN_RESERVE.minX && x <= SIGN_RESERVE.maxX && z >= SIGN_RESERVE.minZ && z <= SIGN_RESERVE.maxZ) {
    return true;
  }
  if (resolveImportedDistrictName(x, z)) return true;
  return nearHighway(x, z, 55);
}

function gradAt(x: number, z: number): { gx: number; gz: number; len: number } {
  const gx = (hAt(x + 4, z) - hAt(x - 4, z)) / 8;
  const gz = (hAt(x, z + 4) - hAt(x, z - 4)) / 8;
  return { gx, gz, len: Math.hypot(gx, gz) };
}

class Reservation {
  private cells = new Map<string, number>();
  private key(cx: number, cz: number): string {
    return `${cx}:${cz}`;
  }
  mark(x: number, z: number, r: number, id: number): void {
    const c0x = Math.floor((x - r) / CELL);
    const c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL);
    const c1z = Math.floor((z + r) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const k = this.key(cx, cz);
        if (!this.cells.has(k) || id >= 0) this.cells.set(k, id);
      }
    }
  }
  /** Returns true when any cell within `r` matches `pred(id)`. */
  any(x: number, z: number, r: number, pred: (id: number) => boolean): boolean {
    const c0x = Math.floor((x - r) / CELL);
    const c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL);
    const c1z = Math.floor((z + r) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const id = this.cells.get(this.key(cx, cz));
        if (id !== undefined && pred(id)) return true;
      }
    }
    return false;
  }
  has(x: number, z: number): boolean {
    return this.cells.has(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
  }
}

function chaikin(pts: Array<{ x: number; z: number }>, iterations: number): Array<{ x: number; z: number }> {
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    if (out.length < 3) return out;
    const next: Array<{ x: number; z: number }> = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i];
      const b = out[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

function resample(pts: Array<{ x: number; z: number }>, step: number): Array<{ x: number; z: number }> {
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d <= segLen) {
      const t = d / segLen;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      d += step;
    }
    carry = segLen - (d - step);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.z - tail.z) > step * 0.4) out.push(last);
  return out;
}

let cachedLayout: { layout: HillsideLayout; reserve: Reservation } | null = null;

function generateLayout(): { layout: HillsideLayout; reserve: Reservation } {
  const reserve = new Reservation();
  const roads: HillRoad[] = [];
  let nextId = 0;

  const commitRoad = (raw: Array<{ x: number; z: number }>, id: number): void => {
    const pts = resample(chaikin(raw, 2), ROAD_STEP);
    if (pts.length < 10) return;
    for (const p of pts) reserve.mark(p.x, p.z, 4.8, id);
    roads.push({ id, pts });
  };

  // ---------- 1. Switchback connector roads climbing out of the city grid ----------
  const connectors: Array<{ x: number; z: number; dx: number; dz: number }> = [
    ...[-2240, -1760, -1280, -800, -320, 160, 640, 1120].map((x) => ({ x, z: -2482, dx: 0, dz: -1 })),
    ...[-1920, -1280, -640, 0, 640, 1280].map((z) => ({ x: -2642, z, dx: -1, dz: 0 })),
  ];
  for (const c of connectors) {
    const id = nextId++;
    const raw: Array<{ x: number; z: number }> = [{ x: c.x, z: c.z }];
    const desired = Math.atan2(c.dx, c.dz);
    let heading = desired;
    let x = c.x;
    let z = c.z;
    for (let step = 0; step < 200; step++) {
      const hCur = hAt(x, z);
      let bestCost = Infinity;
      let bestHd = heading;
      for (let off = -70; off <= 70; off += 10) {
        const hd = heading + (off * Math.PI) / 180;
        const nx = x + Math.sin(hd) * ROAD_STEP;
        const nz = z + Math.cos(hd) * ROAD_STEP;
        if (step > 3 && (!regionAt(nx, nz) || isExcluded(nx, nz))) continue;
        const grade = (hAt(nx, nz) - hCur) / ROAD_STEP;
        let dDes = hd - desired;
        while (dDes > Math.PI) dDes -= Math.PI * 2;
        while (dDes < -Math.PI) dDes += Math.PI * 2;
        const cost =
          Math.abs(off) * 0.004 +
          Math.max(0, Math.abs(dDes) - 0.5) * 1.6 +
          Math.max(0, Math.abs(grade) - 0.1) * 30 +
          (grade < -0.02 ? 0.4 : 0);
        if (cost < bestCost) {
          bestCost = cost;
          bestHd = hd;
        }
      }
      if (!Number.isFinite(bestCost)) break;
      heading = bestHd;
      x += Math.sin(heading) * ROAD_STEP;
      z += Math.cos(heading) * ROAD_STEP;
      raw.push({ x, z });
      if (step > 10 && reserve.any(x, z, 10, (rid) => rid >= 0 && rid !== id)) break;
      if (hAt(x, z) > 300) break;
    }
    commitRoad(raw, id);
  }

  // ---------- 2. Contour-following residential streets (terraced like real hill neighborhoods) ----------
  for (const region of HILL_REGIONS) {
    const spacing = 210;
    for (let gx = region.minX + 80; gx <= region.maxX - 80; gx += spacing) {
      for (let gz = region.minZ + 80; gz <= region.maxZ - 80; gz += spacing) {
        const sx = gx + (hash2(gx, gz, 1) - 0.5) * spacing * 0.7;
        const sz = gz + (hash2(gx, gz, 2) - 0.5) * spacing * 0.7;
        if (!regionAt(sx, sz) || isExcluded(sx, sz)) continue;
        const h0 = hAt(sx, sz);
        if (h0 < 8 || h0 > 300) continue;
        const g0 = gradAt(sx, sz);
        if (g0.len > 0.34 || g0.len < 0.015) continue;
        if (reserve.any(sx, sz, 64, (rid) => rid >= 0)) continue;

        const id = nextId++;
        const gradeBias = (hash2(sx, sz, 3) - 0.5) * 0.12;
        const halves: Array<Array<{ x: number; z: number }>> = [];
        for (const sign of [1, -1]) {
          const half: Array<{ x: number; z: number }> = [];
          let x = sx;
          let z = sz;
          let px = 0;
          let pz = 0;
          for (let step = 0; step < 110; step++) {
            const g = gradAt(x, z);
            if (g.len < 0.006) break;
            let tx = (-g.gz / g.len) * sign;
            let tz = (g.gx / g.len) * sign;
            if (step > 0 && tx * px + tz * pz < 0) {
              tx = -tx;
              tz = -tz;
            }
            tx += (g.gx / g.len) * gradeBias;
            tz += (g.gz / g.len) * gradeBias;
            if (step > 0) {
              tx = px * 0.55 + tx * 0.45;
              tz = pz * 0.55 + tz * 0.45;
            }
            const tl = Math.hypot(tx, tz) || 1;
            tx /= tl;
            tz /= tl;
            const nx = x + tx * ROAD_STEP;
            const nz = z + tz * ROAD_STEP;
            if (!regionAt(nx, nz) || isExcluded(nx, nz)) break;
            const hn = hAt(nx, nz);
            if (hn < 5 || hn > 330) break;
            if (gradAt(nx, nz).len > 0.45) break;
            if (step > 2 && reserve.any(nx, nz, 11, (rid) => rid >= 0 && rid !== id)) {
              half.push({ x: nx, z: nz });
              break;
            }
            x = nx;
            z = nz;
            px = tx;
            pz = tz;
            half.push({ x, z });
          }
          halves.push(half);
        }
        const raw = [...halves[1].reverse(), { x: sx, z: sz }, ...halves[0]];
        if (raw.length * ROAD_STEP < 140) continue;
        commitRoad(raw, id);
      }
    }
  }

  // ---------- 3. Residential lots along every road ----------
  const lots: HillLot[] = [];
  for (const road of roads) {
    const pts = road.pts;
    for (let i = 3; i < pts.length - 3 && lots.length < MAX_LOTS; i += 4) {
      const p = pts[i];
      const a = pts[i - 1];
      const b = pts[i + 1];
      let tx = b.x - a.x;
      let tz = b.z - a.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz;
      const nz = tx;
      for (const side of [1, -1]) {
        const seed = hash2(p.x, p.z, side > 0 ? 5 : 6);
        if (seed < 0.12) continue;
        const w = 13 + hash2(p.x, p.z, 7) * 7;
        const d = 11 + hash2(p.x, p.z, 8) * 4.5;
        const setback = d * 0.5 + 10.5 + hash2(p.x, p.z, 9) * 3.5;
        const cx = p.x + nx * side * setback;
        const cz = p.z + nz * side * setback;
        if (!regionAt(cx, cz) || isExcluded(cx, cz)) continue;
        const span = Math.hypot(w, d) * 0.5;
        if (reserve.any(cx, cz, d * 0.5 + 1.2, (rid) => rid >= 0)) continue;
        if (reserve.any(cx, cz, span + 2.5, (rid) => rid >= 0 && rid !== road.id)) continue;
        if (reserve.any(cx, cz, span + 1.5, (rid) => rid === -1)) continue;

        const rotY = Math.atan2(-nx * side, -nz * side);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        let hMin = Infinity;
        let hMax = -Infinity;
        for (const [lx, lz] of [
          [-w / 2, -d / 2],
          [w / 2, -d / 2],
          [-w / 2, d / 2],
          [w / 2, d / 2],
          [0, 0],
        ]) {
          const wx = cx + lx * cos + lz * sin;
          const wz = cz - lx * sin + lz * cos;
          const hh = hAt(wx, wz);
          hMin = Math.min(hMin, hh);
          hMax = Math.max(hMax, hh);
        }
        if (hMin < 2 || hMax - hMin > 12.0) continue;

        const typeRoll = hash2(cx, cz, 10);
        const type: HillHouseType = typeRoll < 0.42 ? 'modern' : typeRoll < 0.78 ? 'villa' : 'ranch';
        lots.push({
          x: cx,
          z: cz,
          rotY,
          w,
          d,
          base: hMax + 0.2,
          low: hMin - 0.6,
          roadY: hAt(p.x, p.z),
          roadX: p.x,
          roadZ: p.z,
          setback,
          type,
          seed,
        });
        reserve.mark(cx, cz, span + 1, -1);
      }
    }
  }

  return { layout: { roads, lots }, reserve };
}

export function getHillsideLayout(): HillsideLayout {
  if (!cachedLayout) cachedLayout = generateLayout();
  return cachedLayout.layout;
}

/** True when (x, z) is occupied by a hillside road, house lot, or the LEONIDA sign (keeps forests off yards). */
export function isHillsideDevelopmentAt(x: number, z: number): boolean {
  if (!regionAt(x, z)) return false;
  if (x >= SIGN_RESERVE.minX && x <= SIGN_RESERVE.maxX && z >= SIGN_RESERVE.minZ && z <= SIGN_RESERVE.maxZ) {
    return true;
  }
  if (!cachedLayout) cachedLayout = generateLayout();
  return cachedLayout.reserve.has(x, z);
}

interface BoxSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  rotX?: number;
  color?: THREE.Color;
}

function buildRoadRibbon(road: HillRoad, halfW: number): THREE.BufferGeometry {
  const pts = road.pts;
  // 7-column cross-section: outer embankment skirts (k=0, 6) + 5 leveled/crowned roadbed columns (k=1..5)
  const across = 7;
  const skirtW = halfW + 1.45;
  const verts = new Float32Array(pts.length * across * 3);
  const uvs = new Float32Array(pts.length * across * 2);
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const nx = -tz;
    const nz = tx;
    if (i > 0) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);

    const cx = pts[i].x;
    const cz = pts[i].z;
    const hCenter = hAt(cx, cz);
    const hLeft = hAt(cx - nx * halfW, cz - nz * halfW);
    const hRight = hAt(cx + nx * halfW, cz + nz * halfW);
    // Graded bench sits cleanly above 40m terrain triangle creases while eliminating steep 20-deg sideways camber
    const benchY = Math.max(hCenter, (hLeft + hRight) * 0.5, Math.max(hLeft, hRight) - halfW * 0.14) + 0.30;
    const gentleCrossTilt = THREE.MathUtils.clamp((hRight - hLeft) * 0.14, -0.32, 0.32);

    for (let k = 0; k < across; k++) {
      const vi = (i * across + k) * 3;
      const ui = (i * across + k) * 2;
      if (k === 0 || k === across - 1) {
        const side = k === 0 ? -1 : 1;
        const x = cx + nx * side * skirtW;
        const z = cz + nz * side * skirtW;
        const hOuter = hAt(x, z);
        const edgeRoadY = benchY + side * gentleCrossTilt;
        verts[vi] = x;
        verts[vi + 1] = Math.min(hOuter, edgeRoadY - 0.35) - 0.35;
        verts[vi + 2] = z;
        uvs[ui] = k === 0 ? 0.0 : 1.0;
        uvs[ui + 1] = dist / 12;
      } else {
        const roadT = (k - 1) / (across - 3); // 0..1 across paved width
        const s = roadT * 2 - 1;
        const x = cx + nx * s * halfW;
        const z = cz + nz * s * halfW;
        const crown = (1 - s * s) * 0.05;
        verts[vi] = x;
        verts[vi + 1] = benchY + s * gentleCrossTilt + crown;
        verts[vi + 2] = z;
        uvs[ui] = roadT;
        uvs[ui + 1] = dist / 12;
      }
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < across - 1; k++) {
      const a = i * across + k;
      const b = a + 1;
      const c = a + across;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const g of geos) {
    vCount += g.attributes.position.count;
    iCount += g.getIndex()!.count;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const idx = new Uint32Array(iCount);
  let vo = 0;
  let io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array as Float32Array, vo * 3);
    nor.set(g.attributes.normal.array as Float32Array, vo * 3);
    uv.set(g.attributes.uv.array as Float32Array, vo * 2);
    const gi = g.getIndex()!;
    for (let k = 0; k < gi.count; k++) idx[io++] = gi.getX(k) + vo;
    vo += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Builds a true 3D pitched hip-ridge roof with a horizontal ridge line, overhanging eave fascia band,
 * and flat soffit underside (normalized to `[-1..1]` X/Z footprint and `[-0.5..+0.5]` height so it drops
 * directly into the existing `hipRoofs` scaling convention without looking like a 4-triangle pyramid cone!).
 */
function buildPitchedHipRoofGeometry(): THREE.BufferGeometry {
  // Base eaves sit at `[-0.71, +0.71]` (`1 / sqrt(2)`) so existing `w * 0.5 * Math.SQRT2` callers fit 1:1!
  const ex = Math.SQRT1_2;
  const ez = Math.SQRT1_2;
  const rx = ex * 0.38; // Horizontal ridge span!
  const yBot = -0.5;
  const yFascia = -0.38;
  const yTop = 0.5;

  const pos: number[] = [];
  const uvs: number[] = [];
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(ax + 0.75, az + 0.75, bx + 0.75, bz + 0.75, cx + 0.75, cz + 0.75);
  };
  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  // Front (+Z) & Back (-Z) sloped trapezoidal roof faces
  pushQuad(-ex, yFascia, ez, ex, yFascia, ez, rx, yTop, 0, -rx, yTop, 0);
  pushQuad(ex, yFascia, -ez, -ex, yFascia, -ez, -rx, yTop, 0, rx, yTop, 0);
  // Left (-X) & Right (+X) triangular hip end faces
  pushTri(-ex, yFascia, -ez, -ex, yFascia, ez, -rx, yTop, 0);
  pushTri(ex, yFascia, ez, ex, yFascia, -ez, rx, yTop, 0);
  // Vertical 3D fascia trim around all 4 eaves
  pushQuad(-ex, yBot, ez, ex, yBot, ez, ex, yFascia, ez, -ex, yFascia, ez);
  pushQuad(ex, yBot, -ez, -ex, yBot, -ez, -ex, yFascia, -ez, ex, yFascia, -ez);
  pushQuad(-ex, yBot, -ez, -ex, yBot, ez, -ex, yFascia, ez, -ex, yFascia, -ez);
  pushQuad(ex, yBot, ez, ex, yBot, -ez, ex, yFascia, -ez, ex, yFascia, ez);
  // Underside soffit closure so looking up from downhill decks shows solid eaves!
  pushQuad(-ex, yBot, -ez, ex, yBot, -ez, ex, yBot, ez, -ex, yBot, ez);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds true 3D extruded vector geometry (`THREE.ExtrudeGeometry`) for each letter of `LEONIDA`
 * with physical 1.35m thickness and chamfered bevels (zero flat 2D alpha-cutout planes!).
 */
function build3DLeonidaLetterShape(ch: string, w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w * 0.5;
  const t = w * 0.24; // stroke width

  switch (ch) {
    case 'L': {
      s.moveTo(-hw, 0);
      s.lineTo(hw, 0);
      s.lineTo(hw, t);
      s.lineTo(-hw + t, t);
      s.lineTo(-hw + t, h);
      s.lineTo(-hw, h);
      s.closePath();
      break;
    }
    case 'E': {
      const midY = h * 0.46;
      s.moveTo(-hw, 0);
      s.lineTo(hw, 0);
      s.lineTo(hw, t * 0.9);
      s.lineTo(-hw + t, t * 0.9);
      s.lineTo(-hw + t, midY);
      s.lineTo(hw * 0.72, midY);
      s.lineTo(hw * 0.72, midY + t * 0.85);
      s.lineTo(-hw + t, midY + t * 0.85);
      s.lineTo(-hw + t, h - t * 0.9);
      s.lineTo(hw, h - t * 0.9);
      s.lineTo(hw, h);
      s.lineTo(-hw, h);
      s.closePath();
      break;
    }
    case 'O': {
      s.moveTo(-hw + t * 0.35, 0);
      s.lineTo(hw - t * 0.35, 0);
      s.lineTo(hw, t * 0.45);
      s.lineTo(hw, h - t * 0.45);
      s.lineTo(hw - t * 0.35, h);
      s.lineTo(-hw + t * 0.35, h);
      s.lineTo(-hw, h - t * 0.45);
      s.lineTo(-hw, t * 0.45);
      s.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-hw + t, t * 0.95);
      hole.lineTo(-hw + t, h - t * 0.95);
      hole.lineTo(hw - t, h - t * 0.95);
      hole.lineTo(hw - t, t * 0.95);
      hole.closePath();
      s.holes.push(hole);
      break;
    }
    case 'N': {
      s.moveTo(-hw, 0);
      s.lineTo(-hw + t, 0);
      s.lineTo(-hw + t, h * 0.62);
      s.lineTo(hw - t, 0);
      s.lineTo(hw, 0);
      s.lineTo(hw, h);
      s.lineTo(hw - t, h);
      s.lineTo(hw - t, h * 0.38);
      s.lineTo(-hw + t, h);
      s.lineTo(-hw, h);
      s.closePath();
      break;
    }
    case 'I': {
      const iw = t * 0.55;
      s.moveTo(-iw, 0);
      s.lineTo(iw, 0);
      s.lineTo(iw, h);
      s.lineTo(-iw, h);
      s.closePath();
      break;
    }
    case 'D': {
      s.moveTo(-hw, 0);
      s.lineTo(hw * 0.55, 0);
      s.lineTo(hw, t * 0.65);
      s.lineTo(hw, h - t * 0.65);
      s.lineTo(hw * 0.55, h);
      s.lineTo(-hw, h);
      s.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-hw + t, t * 0.95);
      hole.lineTo(-hw + t, h - t * 0.95);
      hole.lineTo(hw - t, h - t * 0.95);
      hole.lineTo(hw - t, t * 0.95);
      hole.closePath();
      s.holes.push(hole);
      break;
    }
    default: {
      // 'A'
      s.moveTo(-hw, 0);
      s.lineTo(-hw + t, 0);
      s.lineTo(-hw * 0.36, h * 0.34);
      s.lineTo(hw * 0.36, h * 0.34);
      s.lineTo(hw - t, 0);
      s.lineTo(hw, 0);
      s.lineTo(t * 0.55, h);
      s.lineTo(-t * 0.55, h);
      s.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-hw * 0.22, h * 0.52);
      hole.lineTo(0, h * 0.78);
      hole.lineTo(hw * 0.22, h * 0.52);
      hole.closePath();
      s.holes.push(hole);
      break;
    }
  }
  return s;
}

/**
 * Builds all hillside roads, homes, foundations, driveways, decks, pools, street lights,
 * yard trees and the LEONIDA hillside sign.
 */
export function buildHillsideSuburbs(
  scene: THREE.Scene,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
): { roadCount: number; houseCount: number } {
  const { roads, lots } = getHillsideLayout();
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ---------- Roads ----------
  if (roads.length > 0) {
    const roadMesh = new THREE.Mesh(
      mergeGeos(roads.map((r) => buildRoadRibbon(r, 4.4))),
      createHillRoadMaterial(),
    );
    roadMesh.receiveShadow = true;
    roadMesh.frustumCulled = false;
    scene.add(roadMesh);
  }

  const modernWalls: BoxSpec[] = [];
  const villaWalls: BoxSpec[] = [];
  const concrete: BoxSpec[] = [];
  const darkTrim: BoxSpec[] = [];
  const wood: BoxSpec[] = [];
  const glassRail: BoxSpec[] = [];
  const pools: BoxSpec[] = [];
  const hedges: BoxSpec[] = [];
  const metal: BoxSpec[] = [];
  const lampHeads: BoxSpec[] = [];
  const hipRoofs: BoxSpec[] = [];
  const yardOaks: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];
  const yardCypress: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];

  const modernPalette = [0xeceae4, 0xd9d6cf, 0x34373b, 0xc8beb0, 0xf3f1ec].map((c) => new THREE.Color(c));
  const villaPalette = [0xe8d8bf, 0xd8b98f, 0xe3c7a8, 0xf0e6d4, 0xcfae8c, 0xd9c3a3].map((c) => new THREE.Color(c));
  const roofPalette = [0x9c4a35, 0x8a3f2f, 0x7d3b30, 0x4b4f55, 0x5b4d42].map((c) => new THREE.Color(c));
  const concreteCol = new THREE.Color(0x9b968d);
  const stoneWallCol = new THREE.Color(0x8b8173);
  const trimCol = new THREE.Color(0x1f2124);
  const woodCol = new THREE.Color(0x7a5234);
  const garageCol = new THREE.Color(0x585c62);
  const doorCol = new THREE.Color(0x4a2f1d);

  for (const lot of lots) {
    const { x: cx, z: cz, rotY, w, d, base, low, type, seed } = lot;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const toWorld = (lx: number, lz: number) => ({ x: cx + lx * cos + lz * sin, z: cz - lx * sin + lz * cos });
    const add = (arr: BoxSpec[], lx: number, y: number, lz: number, bw: number, bh: number, bd: number, color?: THREE.Color, rotX = 0) => {
      const p = toWorld(lx, lz);
      arr.push({ x: p.x, y, z: p.z, w: bw, h: bh, d: bd, rotY, rotX, color });
    };
    const colorPick = (pal: THREE.Color[], salt: number) => pal[Math.floor(hash2(cx, cz, salt) * pal.length) % pal.length];

    let footW = w;
    let footD = d;
    let roofTop = base;
    const foundH = base - low;

    if (type === 'modern') {
      const wallCol = colorPick(modernPalette, 21);
      const accent = hash2(cx, cz, 22) > 0.5 ? woodCol : new THREE.Color(0x2b2e33);
      if (foundH > 0.25) add(concrete, 0, low + foundH / 2, 0, w, foundH, d, concreteCol);
      add(modernWalls, 0, base + 1.7, 0, w, 3.4, d, wallCol);
      add(darkTrim, 0, base + 3.54, 0, w + 0.9, 0.28, d + 0.9, trimCol);
      const w2 = w * 0.82;
      const d2 = d * 0.86;
      const off2 = -d * 0.22;
      add(modernWalls, w * 0.06, base + 3.68 + 1.6, off2, w2, 3.2, d2, hash2(cx, cz, 23) > 0.6 ? accent : wallCol);
      add(darkTrim, w * 0.06, base + 7.0, off2, w2 + 1.4, 0.3, d2 + 1.4, trimCol);
      // Roof terrace glass rail on the lower roof (front)
      add(glassRail, 0, base + 4.2, d / 2 - 0.1, w * 0.9, 1.05, 0.06);
      // Cantilevered rear deck with glass balustrade and steel posts down the slope
      const deckZ = -d / 2 - 2.7;
      add(wood, 0, base + 0.1, deckZ, w * 0.92, 0.24, 5.4, woodCol);
      add(glassRail, 0, base + 0.75, deckZ - 2.65, w * 0.92, 1.05, 0.06);
      for (const px of [-w * 0.42, 0, w * 0.42]) {
        const postH = Math.max(0.3, base - low);
        add(metal, px, low + postH / 2, deckZ - 2.5, 0.24, postH, 0.24);
      }
      if (seed > 0.5) {
        add(concrete, w * 0.16, base + 0.28, deckZ, w * 0.5, 0.18, 3.6, new THREE.Color(0xd8d3ca));
        add(pools, w * 0.16, base + 0.32, deckZ, w * 0.44, 0.14, 3.0);
        // 3D Poolside Sun-Loungers on cantilevered deck
        add(wood, -w * 0.22, base + 0.38, deckZ - 0.6, 0.75, 0.28, 1.85, new THREE.Color(0xf5f5f4));
        add(wood, -w * 0.32, base + 0.38, deckZ - 0.6, 0.75, 0.28, 1.85, new THREE.Color(0xf5f5f4));
      }
      // 3D Cedar Pergola Sun-Louvers over upper front roof terrace!
      for (let lx = -w * 0.36; lx <= w * 0.36; lx += 1.15) {
        add(wood, lx, base + 3.74, d * 0.32, 0.16, 0.22, d * 0.28, woodCol);
      }
      // 3D Paneled Garage Door Ribs, Entry Canopy & Warm Porch Sconces facing the street
      add(darkTrim, w * 0.24, base + 1.3, d / 2 + 0.04, 4.8, 2.6, 0.12, garageCol);
      for (const gy of [0.55, 1.15, 1.75, 2.32]) {
        add(metal, w * 0.24, base + gy, d / 2 + 0.11, 4.65, 0.06, 0.05);
      }
      add(wood, -w * 0.18, base + 1.25, d / 2 + 0.05, 1.2, 2.5, 0.1, doorCol);
      add(darkTrim, -w * 0.18, base + 2.68, d / 2 + 0.65, 2.4, 0.16, 1.3, trimCol);
      add(lampHeads, -w * 0.18 - 0.95, base + 1.95, d / 2 + 0.14, 0.18, 0.32, 0.18);
      add(lampHeads, w * 0.24 + 2.68, base + 2.05, d / 2 + 0.14, 0.18, 0.32, 0.18);
      footD = d + 5.4;
      roofTop = base + 7.15;
    } else if (type === 'villa') {
      const wallCol = colorPick(villaPalette, 24);
      const roofCol = colorPick(roofPalette, 25);
      const terrace = lot.base - lot.low < 4.5;
      if (foundH > 0.25) add(concrete, 0, low + foundH / 2, terrace ? -2.6 : 0, w, foundH, terrace ? d + 5.2 : d, stoneWallCol);
      add(villaWalls, 0, base + 3.2, 0, w, 6.4, d, wallCol);
      add(hipRoofs, 0, base + 6.4 + 1.35, 0, (w / 2 + 0.7) * Math.SQRT2, 2.7, (d / 2 + 0.7) * Math.SQRT2, roofCol);
      // 3D Stucco Chimney Stack + Clay Chimney Pots!
      add(concrete, -w * 0.32, base + 7.4, -d * 0.18, 1.15, 2.6, 1.15, wallCol);
      add(darkTrim, -w * 0.32, base + 8.76, -d * 0.18, 1.32, 0.16, 1.32, roofCol);
      // 3D Entry Portico Columns supporting the 2nd-floor balcony + Coach Lanterns
      add(concrete, 0, base + 3.25, d / 2 + 0.75, w * 0.38, 0.22, 1.5, new THREE.Color(0xe6dccb));
      add(concrete, -w * 0.16, base + 1.58, d / 2 + 1.32, 0.34, 3.16, 0.34, new THREE.Color(0xe6dccb));
      add(concrete, w * 0.16, base + 1.58, d / 2 + 1.32, 0.34, 3.16, 0.34, new THREE.Color(0xe6dccb));
      add(darkTrim, 0, base + 3.8, d / 2 + 1.42, w * 0.38, 0.9, 0.06, trimCol);
      add(wood, 0, base + 1.3, d / 2 + 0.05, 1.6, 2.6, 0.1, doorCol);
      add(lampHeads, -1.15, base + 2.0, d / 2 + 0.14, 0.18, 0.34, 0.18);
      add(lampHeads, 1.15, base + 2.0, d / 2 + 0.14, 0.18, 0.34, 0.18);
      // Attached garage wing with 3D horizontal panel seams
      add(villaWalls, w / 2 + 3.2, base + 1.6, d / 2 - 3.6, 6.4, 3.2, 7.2, wallCol);
      add(hipRoofs, w / 2 + 3.2, base + 3.2 + 0.7, d / 2 - 3.6, 4.6 * Math.SQRT2 * 0.82, 1.4, 4.4 * Math.SQRT2, roofCol);
      add(darkTrim, w / 2 + 3.2, base + 1.25, d / 2 + 0.05, 4.6, 2.5, 0.1, garageCol);
      for (const gy of [0.55, 1.15, 1.75]) {
        add(metal, w / 2 + 3.2, base + gy, d / 2 + 0.11, 4.45, 0.06, 0.05);
      }
      if (terrace) {
        add(concrete, -w * 0.12, base + 0.06, -d / 2 - 3.4, w * 0.5, 0.14, 3.6, new THREE.Color(0xd8d3ca));
        add(pools, -w * 0.12, base + 0.1, -d / 2 - 3.4, w * 0.44, 0.14, 3.0);
        add(wood, w * 0.24, base + 0.2, -d / 2 - 3.4, 0.75, 0.26, 1.85, new THREE.Color(0xf5f5f4));
      }
      footW = w + 6.4;
      footD = terrace ? d + 5.2 : d;
      roofTop = base + 9.1;
    } else {
      const wallCol = colorPick(villaPalette, 26);
      const roofCol = colorPick(roofPalette, 27);
      const rw = w * 1.12;
      if (foundH > 0.25) add(concrete, 0, low + foundH / 2, 0, rw, foundH, d, concreteCol);
      add(villaWalls, 0, base + 1.8, 0, rw, 3.6, d, wallCol);
      add(hipRoofs, 0, base + 3.6 + 0.9, 0, (rw / 2 + 0.9) * Math.SQRT2, 1.8, (d / 2 + 0.9) * Math.SQRT2, roofCol);
      add(concrete, rw * 0.3, base + 5.2, -d * 0.1, 1.1, 2.4, 1.1, new THREE.Color(0x8a6a58));
      add(darkTrim, -rw * 0.26, base + 1.25, d / 2 + 0.05, 4.8, 2.5, 0.1, garageCol);
      for (const gy of [0.55, 1.15, 1.75]) {
        add(metal, -rw * 0.26, base + gy, d / 2 + 0.11, 4.65, 0.06, 0.05);
      }
      add(wood, rw * 0.12, base + 1.2, d / 2 + 0.05, 1.1, 2.4, 0.1, doorCol);
      // 3D Covered Front Porch Overhang & Timber Posts!
      add(wood, rw * 0.16, base + 2.75, d / 2 + 0.95, rw * 0.38, 0.18, 1.9, roofCol);
      add(wood, rw * 0.0, base + 1.38, d / 2 + 1.75, 0.22, 2.76, 0.22, woodCol);
      add(wood, rw * 0.32, base + 1.38, d / 2 + 1.75, 0.22, 2.76, 0.22, woodCol);
      add(lampHeads, rw * 0.12 + 0.85, base + 1.9, d / 2 + 0.14, 0.18, 0.3, 0.18);
      footW = rw;
      roofTop = base + 5.4;
    }

    // Tight inscribed core collider around true structural center so rotated corners never bulge into driveways/roads
    const coreLocalX = type === 'villa' ? 1.4 : 0;
    const coreLocalZ = type === 'modern' ? -0.9 : 0;
    const coreCenter = toWorld(coreLocalX, coreLocalZ);
    const coreW = footW * 0.82;
    const coreD = d * 0.86;
    const hx = (Math.abs(cos) * coreW + Math.abs(sin) * coreD) * 0.5;
    const hz = (Math.abs(sin) * coreW + Math.abs(cos) * coreD) * 0.5;
    registerCollider({
      minX: coreCenter.x - hx,
      maxX: coreCenter.x + hx,
      minZ: coreCenter.z - hz,
      maxZ: coreCenter.z + hz,
      roofY: roofTop,
    });

    // Driveway from the street edge to the garage, or a stone retaining wall when the pad is cut high above the road.
    const rise = base - lot.roadY;
    const runStart = d / 2;
    const runEnd = lot.setback - 4.6;
    const run = runEnd - runStart;
    const gx = type === 'modern' ? w * 0.24 : type === 'villa' ? w / 2 + 3.2 : -w * 0.29;
    if (run > 1 && Math.abs(rise) < run * 0.5) {
      const len = Math.hypot(run, rise);
      const midZ = (runStart + runEnd) / 2;
      add(concrete, gx, (base + lot.roadY) / 2 + 0.05, midZ, 4.2, 0.24, len, new THREE.Color(0xb1aca2), Math.atan2(rise, run));
    } else if (rise > 2.2) {
      const wallH = rise + 0.5;
      const wallSpan = w + 6;
      add(concrete, 0, lot.roadY - 0.3 + wallH / 2, runEnd - 0.4, wallSpan, wallH, 0.7, stoneWallCol);
      // 4 compact segmented colliders along the wall line instead of 1 giant rotated AABB jutting into diagonal roads!
      for (const frac of [-0.36, -0.12, 0.12, 0.36]) {
        const segP = toWorld(frac * wallSpan, runEnd - 0.4);
        registerCollider({
          minX: segP.x - 1.5,
          maxX: segP.x + 1.5,
          minZ: segP.z - 1.5,
          maxZ: segP.z + 1.5,
          roofY: lot.roadY - 0.3 + wallH,
          skipCameraCollide: true,
        });
      }
    }

    // Street-side mailbox
    {
      const mp = toWorld(-w * 0.45, lot.setback - 4.9);
      const my = hAt(mp.x, mp.z);
      metal.push({ x: mp.x, y: my + 0.55, z: mp.z, w: 0.1, h: 1.1, d: 0.1, rotY });
      darkTrim.push({ x: mp.x, y: my + 1.18, z: mp.z, w: 0.3, h: 0.28, d: 0.5, rotY, color: new THREE.Color(0x30343a) });
    }

    // Front hedge where the yard is fairly level with the house
    const frontP = toWorld(0, d / 2 + 2.6);
    const frontY = hAt(frontP.x, frontP.z);
    if (Math.abs(frontY - base) < 1.4) {
      hedges.push({ x: frontP.x, y: frontY + 0.55, z: frontP.z, w: w * 0.55, h: 1.1, d: 1.0, rotY });
    }

    // Yard trees
    for (const sideX of [-1, 1]) {
      if (hash2(cx, cz, 30 + sideX) < 0.35) continue;
      const tp = toWorld(sideX * (footW / 2 + 2.8), (hash2(cx, cz, 32 + sideX) - 0.5) * d);
      const ty = hAt(tp.x, tp.z);
      if (Math.abs(ty - base) > 6) continue;
      const entry = { x: tp.x, y: ty - 0.15, z: tp.z, s: 0.62 + hash2(tp.x, tp.z, 33) * 0.35, r: hash2(tp.x, tp.z, 34) * 6.28 };
      if (hash2(tp.x, tp.z, 35) > 0.5) yardCypress.push(entry);
      else yardOaks.push(entry);
    }
  }

  // ---------- Street lights along every hillside road ----------
  for (const road of roads) {
    for (let i = 2; i < road.pts.length - 1; i += 6) {
      const p = road.pts[i];
      const n0 = road.pts[i + 1];
      let tx = n0.x - p.x;
      let tz = n0.z - p.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const side = (i / 6) % 2 === 0 ? 1 : -1;
      const nx = -tz * side;
      const nz = tx * side;
      const lx = p.x + nx * 5.4;
      const lz = p.z + nz * 5.4;
      const ly = hAt(lx, lz);
      const yaw = Math.atan2(-nx, -nz);
      metal.push({ x: lx, y: ly + 3.6, z: lz, w: 0.18, h: 7.2, d: 0.18, rotY: yaw });
      metal.push({ x: lx - nx * 0.9, y: ly + 7.1, z: lz - nz * 0.9, w: 0.1, h: 0.1, d: 1.9, rotY: yaw });
      lampHeads.push({ x: lx - nx * 1.75, y: ly + 7.0, z: lz - nz * 1.75, w: 0.36, h: 0.16, d: 0.62, rotY: yaw });
    }
  }

  // ---------- Flush instanced batches ----------
  const flush = (items: BoxSpec[], mat: THREE.Material, geo: THREE.BufferGeometry = unitBox, cast = true) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.castShadow = cast;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    const white = new THREE.Color(0xffffff);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rotX ?? 0, it.rotY, 0);
      dummy.scale.set(it.w, it.h, it.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, it.color ?? white);
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
  };

  flush(
    modernWalls,
    createBoxFacadeMaterial(texLoader, {
      bayW: 3.2,
      winFrac: 0.78,
      storyH: 3.4,
      winBottom: 0.3,
      winTop: 3.0,
      litChance: 0.16,
      roofColor: new THREE.Color(0x55524d),
      glassTint: new THREE.Color(0x0e1a22),
      frameColor: new THREE.Color(0x1c1e21),
      roughness: 0.62,
    }),
  );
  flush(
    villaWalls,
    createBoxFacadeMaterial(texLoader, {
      bayW: 3.4,
      winFrac: 0.4,
      storyH: 3.2,
      winBottom: 0.95,
      winTop: 2.55,
      arched: false,
      litChance: 0.2,
      roofColor: new THREE.Color(0x6b5546),
      glassTint: new THREE.Color(0x101a20),
      frameColor: new THREE.Color(0xeee8dc),
      roughness: 0.88,
    }),
  );
  const concreteMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
  flush(concrete, concreteMat);
  flush(darkTrim, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.35 }));
  flush(wood, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02 }));
  flush(
    glassRail,
    new THREE.MeshPhysicalMaterial({ color: 0x9fb8c4, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, clearcoat: 1 }),
    unitBox,
    false,
  );
  flush(
    pools,
    new THREE.MeshPhysicalMaterial({ color: 0x1690a8, roughness: 0.04, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
    unitBox,
    false,
  );
  flush(hedges, new THREE.MeshStandardMaterial({ color: 0x2f4a26, roughness: 0.95 }));
  flush(metal, new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.45, metalness: 0.75 }));
  flush(
    lampHeads,
    new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: new THREE.Color(0xffd9a0), emissiveIntensity: 0.55, roughness: 0.3 }),
    unitBox,
    false,
  );
  const hipGeo = buildPitchedHipRoofGeometry();
  const roofMat = createWeatheredConcreteMaterial(texLoader, 0xffffff);
  roofMat.roughness = 0.8;
  flush(hipRoofs, roofMat, hipGeo);

  // Yard trees reuse the park/forest species meshes
  const species = buildTreeSpeciesGeometries();
  const foliage = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 });
  const bark = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.94 });
  const flushTrees = (
    list: Array<{ x: number; y: number; z: number; s: number; r: number }>,
    geos: Array<[THREE.BufferGeometry, THREE.Material]>,
    tint: THREE.Color,
  ) => {
    if (list.length === 0) return;
    for (const [geo, mat] of geos) {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      list.forEach((t, i) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.r, 0);
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        if (mat === foliage) inst.setColorAt(i, tint);
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      scene.add(inst);
    }
  };
  flushTrees(yardOaks, [[species.oakTrunkGeo, bark], [species.oakCanopyGeo, foliage]], new THREE.Color(0x3d6130));
  flushTrees(yardCypress, [[species.cypressCanopyGeo, foliage]], new THREE.Color(0x355a2a));
  species.pineTrunkGeo.dispose();
  species.pineCanopyGeo.dispose();
  species.boulderGeo.dispose();

  // ---------- True 3D Extruded LEONIDA Hillside Monument Sign (1.35m thick 3D letters + A-frame steel trusses + uplights!) ----------
  {
    const letters = 'LEONIDA'.split('');
    const { cx, z, letterW, letterH, gap } = LEONIDA_SIGN;
    const total = letters.length * letterW + (letters.length - 1) * gap;
    const signGroup = new THREE.Group();
    const signMat = createWeatheredConcreteMaterial(texLoader, 0xf5f2ea);
    signMat.roughness = 0.54;
    signMat.metalness = 0.18;
    const posts: BoxSpec[] = [];
    const signLights: BoxSpec[] = [];

    letters.forEach((ch, i) => {
      const lx = cx - total / 2 + letterW / 2 + i * (letterW + gap);
      const ly = Math.min(hAt(lx - letterW / 2, z), hAt(lx + letterW / 2, z), hAt(lx, z)) + 0.85;
      const shape = build3DLeonidaLetterShape(ch, letterW, letterH * 1.15);
      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 1.35,
        bevelEnabled: true,
        bevelThickness: 0.16,
        bevelSize: 0.14,
        bevelSegments: 2,
      });
      extrudeGeo.translate(0, 0, -0.68);
      const letterMesh = new THREE.Mesh(extrudeGeo, signMat);
      letterMesh.position.set(lx, ly, z);
      letterMesh.rotation.x = -0.08;
      letterMesh.castShadow = true;
      letterMesh.receiveShadow = true;
      signGroup.add(letterMesh);

      registerCollider({
        minX: lx - (ch === 'I' ? letterW * 0.22 : letterW * 0.5),
        maxX: lx + (ch === 'I' ? letterW * 0.22 : letterW * 0.5),
        minZ: z - 0.9,
        maxZ: z + 0.9,
        roofY: ly + letterH * 1.16,
      });

      // Concrete footings + Rear A-frame steel truss braces + Horizontal crossbars + Solar ground uplights!
      const spanOffs = ch === 'I' ? [0] : [-letterW * 0.3, letterW * 0.3];
      for (const off of spanOffs) {
        const frontFootY = hAt(lx + off, z);
        const backY = hAt(lx + off, z - 2.6);
        const mastH = ly + letterH * 1.05 - backY;
        posts.push(
          { x: lx + off, y: frontFootY + 0.35, z, w: 0.95, h: 1.1, d: 1.3, rotY: 0 },
          { x: lx + off, y: backY + mastH / 2, z: z - 2.4, w: 0.28, h: mastH, d: 0.28, rotY: 0 },
          { x: lx + off, y: backY + mastH * 0.45, z: z - 1.2, w: 0.18, h: mastH * 0.82, d: 0.18, rotY: 0, rotX: -0.32 },
        );
      }
      if (spanOffs.length > 1) {
        posts.push(
          { x: lx, y: ly + letterH * 0.35, z: z - 1.5, w: letterW * 0.72, h: 0.18, d: 0.18, rotY: 0 },
          { x: lx, y: ly + letterH * 0.78, z: z - 1.9, w: letterW * 0.72, h: 0.18, d: 0.18, rotY: 0 },
        );
      }
      const frontGround = hAt(lx, z + 2.2);
      posts.push({ x: lx, y: frontGround + 0.22, z: z + 2.2, w: 0.85, h: 0.45, d: 0.55, rotY: 0 });
      signLights.push({ x: lx, y: frontGround + 0.48, z: z + 2.15, w: 0.68, h: 0.16, d: 0.32, rotY: 0, rotX: -0.45 });
    });
    scene.add(signGroup);
    flush(posts, new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.58, metalness: 0.65 }));
    flush(
      signLights,
      new THREE.MeshStandardMaterial({ color: 0xfff5dc, emissive: new THREE.Color(0xffe0a3), emissiveIntensity: 0.9, roughness: 0.25 }),
      unitBox,
      false,
    );
  }

  return { roadCount: roads.length, houseCount: lots.length };
}
