import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { BuildingCollider, DestructibleProp, InteriorZone } from '../viceCityWorld';
import { createBoxFacadeMaterial, createMarbleFloorMaterial } from './facadeMaterials';
import { createWeatheredConcreteMaterial } from './worldMaterials';

export const CITY_HALL_CENTER = { x: 120, z: 40 } as const;

interface BoxItem {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  color: THREE.Color;
}

/**
 * Builds a unit-height (`y = -0.5 .. +0.5`), unit-radius true 3D fluted classical column
 * with an Attic double-torus base, 16 concave carved vertical flutes with entasis,
 * and a flared echinus + necking ring capital.
 */
function buildFlutedClassicalColumnGeometry(): THREE.BufferGeometry {
  const radialSegs = 36;
  const rings: Array<{ y: number; r: number; flute: number }> = [
    { y: -0.5, r: 1.24, flute: 0 },
    { y: -0.465, r: 1.24, flute: 0 },
    { y: -0.45, r: 1.14, flute: 0 },
    { y: -0.43, r: 1.18, flute: 0 },
    { y: -0.405, r: 1.02, flute: 0.2 },
    { y: -0.34, r: 1.0, flute: 1 },
    { y: -0.1, r: 0.985, flute: 1 },
    { y: 0.14, r: 0.945, flute: 1 },
    { y: 0.36, r: 0.895, flute: 1 },
    { y: 0.405, r: 0.91, flute: 0.2 },
    { y: 0.425, r: 0.97, flute: 0 },
    { y: 0.46, r: 1.18, flute: 0 },
    { y: 0.5, r: 1.24, flute: 0 },
  ];

  const rowCount = rings.length;
  const cols = radialSegs + 1;
  const positions = new Float32Array(rowCount * cols * 3);
  const uvs = new Float32Array(rowCount * cols * 2);
  const indices: number[] = [];

  for (let ri = 0; ri < rowCount; ri++) {
    const ring = rings[ri];
    for (let ci = 0; ci <= radialSegs; ci++) {
      const u = ci / radialSegs;
      const theta = u * Math.PI * 2;
      const fluteGroove = ring.flute * 0.068 * Math.max(0, Math.sin(theta * 16));
      const rad = ring.r * (1 - fluteGroove);
      const idx = ri * cols + ci;
      positions[idx * 3] = Math.cos(theta) * rad;
      positions[idx * 3 + 1] = ring.y;
      positions[idx * 3 + 2] = Math.sin(theta) * rad;
      uvs[idx * 2] = u * 4;
      uvs[idx * 2 + 1] = ring.y + 0.5;
    }
  }

  for (let ri = 0; ri < rowCount - 1; ri++) {
    for (let ci = 0; ci < radialSegs; ci++) {
      const a = ri * cols + ci;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a true 3D extruded triangular neoclassical pediment with projecting raking cornices
 * and a recessed triangular tympanum face.
 */
function buildTriangularPedimentGroup(
  spanW: number,
  peakH: number,
  depthD: number,
  stoneMat: THREE.Material,
  brassMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const halfW = spanW * 0.5;

  // Outer projecting raking cornice prism
  const outerShape = new THREE.Shape();
  outerShape.moveTo(-halfW, 0);
  outerShape.lineTo(halfW, 0);
  outerShape.lineTo(0, peakH);
  outerShape.closePath();

  const innerInsetX = 1.65;
  const innerFloorY = 0.42;
  const innerPeakY = Math.max(innerFloorY + 0.5, peakH - 0.58);
  const hole = new THREE.Path();
  hole.moveTo(-(halfW - innerInsetX), innerFloorY);
  hole.lineTo(0, innerPeakY);
  hole.lineTo(halfW - innerInsetX, innerFloorY);
  hole.closePath();
  outerShape.holes.push(hole);

  const frameGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: depthD,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  frameGeo.translate(0, 0, -depthD * 0.5);
  const frameMesh = new THREE.Mesh(frameGeo, stoneMat);
  frameMesh.castShadow = true;
  frameMesh.receiveShadow = true;
  group.add(frameMesh);

  // Recessed triangular tympanum backing wall
  const tympShape = new THREE.Shape();
  tympShape.moveTo(-halfW + 0.35, 0.1);
  tympShape.lineTo(halfW - 0.35, 0.1);
  tympShape.lineTo(0, peakH - 0.18);
  tympShape.closePath();
  const tympGeo = new THREE.ExtrudeGeometry(tympShape, { depth: depthD - 0.55, bevelEnabled: false });
  tympGeo.translate(0, 0, -(depthD - 0.55) * 0.5 + 0.18);
  const tympMesh = new THREE.Mesh(tympGeo, stoneMat);
  tympMesh.castShadow = true;
  tympMesh.receiveShadow = true;
  group.add(tympMesh);

  // Sculpted 3D Bronze Civic Seal & Sunburst Rays in center of tympanum
  const sealDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.28, 24), brassMat);
  sealDisc.rotation.x = Math.PI / 2;
  sealDisc.position.set(0, peakH * 0.44, -depthD * 0.5 + 0.22);
  group.add(sealDisc);
  for (let r = 0; r < 7; r++) {
    const ang = ((r - 3) / 3) * 1.18;
    const ray = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.6, 0.18), brassMat);
    ray.position.set(Math.sin(ang) * 1.45, peakH * 0.44 + Math.cos(ang) * 0.65, -depthD * 0.5 + 0.24);
    ray.rotation.z = -ang;
    group.add(ray);
  }

  return group;
}

function createClockFaceMaterial(): THREE.MeshBasicMaterial {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#2b241d';
    ctx.fillRect(0, 0, s, s);
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fillStyle = '#fdf4d7';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#927038';
    ctx.stroke();

    ctx.strokeStyle = '#1f1b16';
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2 - Math.PI / 2;
      const r0 = h % 3 === 0 ? 84 : 92;
      ctx.lineWidth = h % 3 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
      ctx.lineTo(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#141210';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + 46, 128 - 28);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 - 18, 128 - 82);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#927038';
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

function createCivicEntablatureSignMaterial(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d9d1c2';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.strokeStyle = '#8b6f3d';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 1004, 172);
    ctx.fillStyle = '#241f18';
    ctx.font = 'bold 74px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LEONIDA CITY HALL', 512, 82);
    ctx.fillStyle = '#6f5830';
    ctx.font = 'bold 28px Arial, sans-serif';
    ctx.fillText('CITY COUNCIL  ·  MUNICIPAL ARCHIVES  ·  EST. 1925', 512, 144);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.55,
    metalness: 0.15,
  });
}

function createCivicFlagMaterial(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f2d5e';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 58, 256, 44);
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(128, 80, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f2d5e';
    ctx.beginPath();
    ctx.arc(128, 80, 16, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
}

/**
 * Builds the Monumental Explorable LEONIDA CITY HALL at `(120, 40)` facing North (`-Z` onto Flagler Blvd):
 * - Honed limestone & ashlar facade with arched windows, 8-column Corinthian portico, stone pediment,
 *   clock tower with 4 illuminated clock faces, patinated copper cupola dome & civic plaza flagpoles.
 * - True multi-room 2-story walkable interior with double-height marble rotunda & brass chandelier,
 *   Municipal Treasury counters, Public Archives Law Library, walkable Grand Imperial Marble Staircase
 *   climbing to the 2nd-Floor Mezzanine Balcony & City Council Chamber!
 */
export function buildCityHallLandmark(
  scene: THREE.Scene,
  physicsWorld: CANNON.World,
  texLoader: THREE.TextureLoader,
  registerCollider: (b: BuildingCollider) => void,
  destructibles: DestructibleProp[],
  registerInterior?: (zone: InteriorZone) => void,
): void {
  const cx = CITY_HALL_CENTER.x;
  const cz = CITY_HALL_CENTER.z;
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  const facadeBoxes: BoxItem[] = [];
  const trimStoneBoxes: BoxItem[] = [];
  const woodBoxes: BoxItem[] = [];
  const brassMetalBoxes: BoxItem[] = [];
  const glassRailBoxes: BoxItem[] = [];
  const emissiveBoxes: BoxItem[] = [];
  const colSpecs: Array<{
    x: number;
    y: number;
    z: number;
    rTop: number;
    rBot: number;
    h: number;
    color: THREE.Color;
  }> = [];

  const limestone = new THREE.Color(0xe4ddd0);
  const warmStone = new THREE.Color(0xd7cfc0);
  const paleCream = new THREE.Color(0xf1ece1);
  const darkSlate = new THREE.Color(0x282b30);
  const walnutWood = new THREE.Color(0x523420);
  const oakWood = new THREE.Color(0x7c4e2d);
  const brassCol = new THREE.Color(0xc59b43);
  const copperGreen = new THREE.Color(0x3a645a);
  const greenShade = new THREE.Color(0x166534);
  const redVelvet = new THREE.Color(0x7f1d1d);
  const goldCol = new THREE.Color(0xfbbf24);
  const warmBulb = new THREE.Color(0xffe6b8);

  const addSolidWall = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: THREE.Color,
    facade = true,
    colliderMinY?: number,
    colliderRoofY?: number,
  ) => {
    const arr = facade ? facadeBoxes : trimStoneBoxes;
    arr.push({ x, y, z, w, h, d, color });
    registerCollider({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
      ...(colliderMinY !== undefined ? { minY: colliderMinY } : {}),
      roofY: colliderRoofY ?? y + h * 0.5,
    });
  };

  // =========================================================================
  // 1. NORTH CIVIC PLAZA, WALKABLE GRANITE PORTICO STEPS & FLAGPOLES
  // =========================================================================
  // Broad granite apron (`z = 14.5 .. 22.0`) stepping gently up to threshold `y = 0.22` (flush transition into rotunda!)
  trimStoneBoxes.push(
    { x: cx, y: 0.06, z: cz - 23.0, w: 46, h: 0.12, d: 8.0, color: warmStone },
    { x: cx, y: 0.14, z: cz - 20.8, w: 28, h: 0.12, d: 3.4, color: paleCream },
    { x: cx, y: 0.18, z: cz - 19.4, w: 25, h: 0.12, d: 2.4, color: paleCream },
  );
  registerCollider({
    minX: cx - 12.5,
    maxX: cx + 12.5,
    minZ: cz - 21.2,
    maxZ: cz - 18.2,
    roofY: 0.22,
    skipCameraCollide: true,
  });

  // Flanking granite staircase balustrades & plaza globe lanterns
  for (const sx of [-12.8, 12.8]) {
    trimStoneBoxes.push({ x: cx + sx, y: 0.55, z: cz - 21.0, w: 1.1, h: 1.1, d: 5.2, color: paleCream });
    for (const lz of [-23.4, -19.2]) {
      brassMetalBoxes.push({ x: cx + sx, y: 2.2, z: cz + lz, w: 0.24, h: 2.5, d: 0.24, color: darkSlate });
      emissiveBoxes.push({ x: cx + sx, y: 3.65, z: cz + lz, w: 0.52, h: 0.58, d: 0.52, color: warmBulb });
    }
  }

  // Twin Chrome Flagpoles & Draped Leonida Civic Flags
  const flagMat = createCivicFlagMaterial();
  for (const fx of [cx - 18.5, cx + 18.5]) {
    colSpecs.push({ x: fx, y: 7.2, z: cz - 24.0, rTop: 0.09, rBot: 0.14, h: 14.4, color: new THREE.Color(0xe2e8f0) });
    trimStoneBoxes.push({ x: fx, y: 0.45, z: cz - 24.0, w: 1.4, h: 0.9, d: 1.4, color: warmStone });
    const flagMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.0), flagMat);
    flagMesh.position.set(fx + 1.65, 13.0, cz - 24.0);
    scene.add(flagMesh);
  }

  // =========================================================================
  // 2. CORINTHIAN PORTICO, TRIANGULAR PEDIMENT & DESTRUCTIBLE ENTRY DOORS
  // =========================================================================
  // Main North entrance wall (`z = 22.0`, `cz - 18.0`) with centered 5.2m glass double doors!
  // Wall runs `x = cx - 22 .. cx + 22`, leaving centered entrance `[cx - 2.6, cx + 2.6]` open!
  addSolidWall(cx - 12.3, 6.8, cz - 18.0, 19.4, 13.6, 0.72, limestone, true);
  addSolidWall(cx + 12.3, 6.8, cz - 18.0, 19.4, 13.6, 0.72, limestone, true);
  // Header over doorway (`y = 3.85 .. 13.6`) — walkable underneath!
  addSolidWall(cx, 8.75, cz - 18.0, 5.4, 9.75, 0.72, limestone, true, 3.85, 13.6);

  // Bronze Doorway Jambs + Transom Fanlight & Auto-Opening/Blastable Triple Glass Double Doors
  brassMetalBoxes.push(
    { x: cx - 2.7, y: 1.95, z: cz - 18.25, w: 0.35, h: 3.9, d: 0.85, color: brassCol },
    { x: cx + 2.7, y: 1.95, z: cz - 18.25, w: 0.35, h: 3.9, d: 0.85, color: brassCol },
    { x: cx, y: 4.02, z: cz - 18.25, w: 5.8, h: 0.35, d: 0.85, color: brassCol },
  );
  emissiveBoxes.push({ x: cx, y: 4.38, z: cz - 18.4, w: 4.4, h: 0.32, d: 0.25, color: warmBulb });

  const doorGeo = new THREE.BoxGeometry(5.1, 3.76, 0.22);
  const doorMat = new THREE.MeshPhysicalMaterial({
    color: 0x203546,
    roughness: 0.1,
    metalness: 0.35,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.84,
  });
  const doorInst = new THREE.InstancedMesh(doorGeo, doorMat, 1);
  dummy.position.set(cx, 1.92, cz - 18.0);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  doorInst.setMatrixAt(0, dummy.matrix);
  scene.add(doorInst);

  const doorCollider: BuildingCollider = {
    minX: cx - 2.6,
    maxX: cx + 2.6,
    minZ: cz - 18.25,
    maxZ: cz - 17.75,
    roofY: 3.8,
    disabled: false,
    skipCameraCollide: true,
  };
  registerCollider(doorCollider);
  destructibles.push({
    id: destructibles.length + 1,
    kind: 'glass_door',
    x: cx,
    y: 1.92,
    z: cz - 18.0,
    w: 5.1,
    h: 3.76,
    d: 0.22,
    rotY: 0,
    colorHex: 0xc59b43,
    broken: false,
    collider: doorCollider,
    hideInstance: () => {
      doorInst.setMatrixAt(0, zeroMat);
      doorInst.instanceMatrix.needsUpdate = true;
    },
  });

  // 8 True 3D Fluted Portico Limestone Columns (`z = cz - 20.2`) + Abacus Plinths + Entablature & True 3D Triangular Pediment
  for (const colX of [-10.8, -7.8, -4.8, -2.6, 2.6, 4.8, 7.8, 10.8]) {
    colSpecs.push({ x: cx + colX, y: 6.2, z: cz - 20.2, rTop: 0.48, rBot: 0.56, h: 11.4, color: paleCream });
    trimStoneBoxes.push(
      { x: cx + colX, y: 0.42, z: cz - 20.2, w: 1.42, h: 0.42, d: 1.42, color: warmStone },
      { x: cx + colX, y: 12.06, z: cz - 20.2, w: 1.48, h: 0.36, d: 1.48, color: paleCream },
    );
    registerCollider({
      minX: cx + colX - 0.58,
      maxX: cx + colX + 0.58,
      minZ: cz - 20.78,
      maxZ: cz - 19.62,
      roofY: 12.2,
      skipCameraCollide: true,
    });
  }
  // Classical architrave, dentil frieze & true 3D extruded triangular gable pediment (hollow beneath up to `y = 12.1`)
  addSolidWall(cx, 12.95, cz - 19.6, 25.6, 1.5, 3.6, paleCream, false, 12.1, 13.7);
  for (let dx = -12.0; dx <= 12.0; dx += 0.9) {
    trimStoneBoxes.push({ x: cx + dx, y: 13.78, z: cz - 21.38, w: 0.42, h: 0.28, d: 0.32, color: warmStone });
  }
  const sharedStoneMat = createWeatheredConcreteMaterial(texLoader, 0xf1ece1);
  const sharedBrassMat = new THREE.MeshStandardMaterial({ color: brassCol, roughness: 0.3, metalness: 0.82 });
  const pediment3D = buildTriangularPedimentGroup(26.2, 3.85, 3.5, sharedStoneMat, sharedBrassMat);
  pediment3D.position.set(cx, 13.72, cz - 19.65);
  scene.add(pediment3D);

  // Entablature Sign Board ("LEONIDA CITY HALL") recessed flush into the frieze with bronze frame
  const signMesh = new THREE.Mesh(new THREE.BoxGeometry(15.5, 1.38, 0.24), createCivicEntablatureSignMaterial());
  signMesh.position.set(cx, 12.95, cz - 21.36);
  signMesh.rotation.y = Math.PI;
  scene.add(signMesh);

  // =========================================================================
  // 3. EXTERIOR PERIMETER WALLS, SIDE ENTRANCES, ROOF BALUSTRADE & CLOCK TOWER
  // =========================================================================
  // Footprint: `x = cx - 22 .. cx + 22` (`44m`), `z = cz - 18 .. cz + 18` (`36m`)
  // West & East perimeter walls include secondary walk-in/blastable Civic Side Doors at `z = cz - 1.75`!
  const sideDoorZ = cz - 1.75;
  const sideDoorHalf = 1.85; // 3.7m opening
  const northSegMinZ = cz - 18.0;
  const northSegMaxZ = sideDoorZ - sideDoorHalf;
  const southSegMinZ = sideDoorZ + sideDoorHalf;
  const southSegMaxZ = cz + 18.0;
  const northSegD = northSegMaxZ - northSegMinZ;
  const southSegD = southSegMaxZ - southSegMinZ;

  for (const sideSign of [-1, 1] as const) {
    const wallX = cx + sideSign * 21.64;
    addSolidWall(wallX, 6.8, (northSegMinZ + northSegMaxZ) * 0.5, 0.72, 13.6, northSegD, limestone, true);
    addSolidWall(wallX, 6.8, (southSegMinZ + southSegMaxZ) * 0.5, 0.72, 13.6, southSegD, limestone, true);
    // Header over side entrance (`y = 3.75 .. 13.6`)
    addSolidWall(wallX, 8.68, sideDoorZ, 0.72, 9.85, sideDoorHalf * 2 + 0.1, limestone, true, 3.75, 13.6);

    // 3D Stone Side-Entrance Portico Pilasters, Canopy Cornice & Steps
    const outX = wallX + sideSign * 0.48;
    trimStoneBoxes.push(
      { x: outX, y: 0.08, z: sideDoorZ, w: 1.6, h: 0.16, d: 5.4, color: warmStone },
      { x: outX, y: 2.0, z: sideDoorZ - 2.1, w: 0.58, h: 4.0, d: 0.58, color: paleCream },
      { x: outX, y: 2.0, z: sideDoorZ + 2.1, w: 0.58, h: 4.0, d: 0.58, color: paleCream },
      { x: outX + sideSign * 0.18, y: 4.22, z: sideDoorZ, w: 1.15, h: 0.48, d: 5.2, color: paleCream },
    );
    emissiveBoxes.push({ x: outX + sideSign * 0.1, y: 3.92, z: sideDoorZ, w: 0.25, h: 0.18, d: 3.0, color: warmBulb });

    // Side Destructible/Auto-Opening Glass Doors
    const sDoorInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 3.68, 3.62), doorMat, 1);
    dummy.position.set(wallX, 1.86, sideDoorZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sDoorInst.setMatrixAt(0, dummy.matrix);
    scene.add(sDoorInst);

    const sDoorCol: BuildingCollider = {
      minX: wallX - 0.38,
      maxX: wallX + 0.38,
      minZ: sideDoorZ - 1.82,
      maxZ: sideDoorZ + 1.82,
      roofY: 3.72,
      disabled: false,
      skipCameraCollide: true,
    };
    registerCollider(sDoorCol);
    destructibles.push({
      id: destructibles.length + 1,
      kind: 'glass_door',
      x: wallX,
      y: 1.86,
      z: sideDoorZ,
      w: 0.22,
      h: 3.68,
      d: 3.62,
      rotY: 0,
      colorHex: 0xc59b43,
      broken: false,
      collider: sDoorCol,
      hideInstance: () => {
        sDoorInst.setMatrixAt(0, zeroMat);
        sDoorInst.instanceMatrix.needsUpdate = true;
      },
    });
  }
  addSolidWall(cx, 6.8, cz + 17.64, 44.0, 13.6, 0.72, limestone, true);

  // 3D Exterior Architectural Relief: Base Plinth, Belt Course (`y = 4.6m`), Corner Rusticated Quoins & Roof Balustrade!
  trimStoneBoxes.push(
    { x: cx - 12.5, y: 0.42, z: cz - 18.38, w: 19.0, h: 0.84, d: 0.26, color: warmStone },
    { x: cx + 12.5, y: 0.42, z: cz - 18.38, w: 19.0, h: 0.84, d: 0.26, color: warmStone },
    { x: cx, y: 0.42, z: cz + 18.06, w: 44.6, h: 0.84, d: 0.26, color: warmStone },
    { x: cx, y: 4.62, z: cz + 18.08, w: 44.7, h: 0.36, d: 0.32, color: paleCream },
    { x: cx - 22.08, y: 4.62, z: cz, w: 0.32, h: 0.36, d: 36.6, color: paleCream },
    { x: cx + 22.08, y: 4.62, z: cz, w: 0.32, h: 0.36, d: 36.6, color: paleCream },
  );
  // Corner Rusticated Stone Quoin Blocks at all 4 exterior corners
  for (const qx of [cx - 21.85, cx + 21.85]) {
    for (const qz of [cz - 17.85, cz + 17.85]) {
      for (let qy = 0.8; qy < 13.2; qy += 1.15) {
        const longX = Math.round(qy) % 2 === 0;
        trimStoneBoxes.push({
          x: qx,
          y: qy,
          z: qz,
          w: longX ? 1.15 : 0.75,
          h: 0.52,
          d: longX ? 0.75 : 1.15,
          color: paleCream,
        });
      }
    }
  }

  // Exterior Roof Deck, Dentil Cornice & 3D Classical Roof Stone Balustrade (`minY: 11.4`)
  trimStoneBoxes.push(
    { x: cx, y: 13.8, z: cz, w: 45.4, h: 0.62, d: 37.4, color: warmStone },
    { x: cx, y: 12.5, z: cz, w: 43.2, h: 2.0, d: 35.2, color: limestone },
  );
  // Roof perimeter stone balustrade rails & piers
  trimStoneBoxes.push(
    { x: cx, y: 15.05, z: cz + 18.1, w: 44.6, h: 0.22, d: 0.42, color: paleCream },
    { x: cx - 17.2, y: 15.05, z: cz - 18.1, w: 10.2, h: 0.22, d: 0.42, color: paleCream },
    { x: cx + 17.2, y: 15.05, z: cz - 18.1, w: 10.2, h: 0.22, d: 0.42, color: paleCream },
    { x: cx - 22.1, y: 15.05, z: cz, w: 0.42, h: 0.22, d: 36.6, color: paleCream },
    { x: cx + 22.1, y: 15.05, z: cz, w: 0.42, h: 0.22, d: 36.6, color: paleCream },
  );
  for (let bx = -21.5; bx <= 21.5; bx += 1.8) {
    trimStoneBoxes.push({ x: cx + bx, y: 14.55, z: cz + 18.1, w: 0.26, h: 0.85, d: 0.26, color: paleCream });
    if (Math.abs(bx) > 12.4) {
      trimStoneBoxes.push({ x: cx + bx, y: 14.55, z: cz - 18.1, w: 0.26, h: 0.85, d: 0.26, color: paleCream });
    }
  }
  for (let bz = -17.0; bz <= 17.0; bz += 1.8) {
    trimStoneBoxes.push(
      { x: cx - 22.1, y: 14.55, z: cz + bz, w: 0.26, h: 0.85, d: 0.26, color: paleCream },
      { x: cx + 22.1, y: 14.55, z: cz + bz, w: 0.26, h: 0.85, d: 0.26, color: paleCream },
    );
  }
  registerCollider({
    minX: cx - 22.0,
    maxX: cx + 22.0,
    minZ: cz - 18.0,
    maxZ: cz + 18.0,
    minY: 11.4,
    roofY: 14.1,
  });

  // Cannon static roof physics box above 2nd-floor ceiling so thrown vehicles collide with City Hall exterior!
  physicsWorld.addBody(
    new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(22, 2.0, 18)),
      position: new CANNON.Vec3(cx, 12.8, cz),
    }),
  );

  // Iconic Clock & Rotunda Civic Tower (`y = 14.1 .. 43.0m`) with Corner Pilasters, Belfry Columns & Ribbed Copper Dome!
  facadeBoxes.push({ x: cx, y: 19.8, z: cz, w: 13.6, h: 11.4, d: 13.6, color: limestone });
  for (const tx of [-6.85, 6.85]) {
    for (const tz of [-6.85, 6.85]) {
      trimStoneBoxes.push({ x: cx + tx, y: 19.8, z: cz + tz, w: 0.92, h: 11.4, d: 0.92, color: paleCream });
    }
  }
  trimStoneBoxes.push({ x: cx, y: 25.7, z: cz, w: 14.8, h: 0.65, d: 14.8, color: paleCream });
  // Clock Housing Tier (`10.2m × 10.2m`, `y = 26.0 .. 32.0`)
  facadeBoxes.push({ x: cx, y: 29.0, z: cz, w: 10.2, h: 6.0, d: 10.2, color: paleCream });
  trimStoneBoxes.push({ x: cx, y: 32.2, z: cz, w: 11.4, h: 0.58, d: 11.4, color: paleCream });

  // 4 Illuminated Clock Faces (N / S / E / W) + True 3D Projecting Bronze Bezels & 3D Physical Clock Hands!
  const clockMat = createClockFaceMaterial();
  const clockGeo = new THREE.PlaneGeometry(4.2, 4.2);
  const bezelGeo = new THREE.TorusGeometry(2.12, 0.16, 10, 28);
  for (const [dx, dz, ry] of [
    [0, -5.18, Math.PI],
    [0, 5.18, 0],
    [-5.18, 0, -Math.PI / 2],
    [5.18, 0, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const face = new THREE.Mesh(clockGeo, clockMat);
    face.position.set(cx + dx, 29.2, cz + dz);
    face.rotation.y = ry;
    const bezel = new THREE.Mesh(bezelGeo, sharedBrassMat);
    bezel.position.set(cx + dx * 1.02, 29.2, cz + dz * 1.02);
    bezel.rotation.y = ry;
    // Physical 3D Hour & Minute Hands projecting 0.16m out from dial
    const handHub = new THREE.Group();
    handHub.position.set(cx + dx * 1.03, 29.2, cz + dz * 1.03);
    handHub.rotation.y = ry;
    const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.12), sharedBrassMat);
    hourHand.position.set(0.36, 0.24, 0.08);
    hourHand.rotation.z = -0.95;
    const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.68, 0.12), sharedBrassMat);
    minHand.position.set(-0.2, 0.68, 0.12);
    minHand.rotation.z = 0.24;
    handHub.add(hourHand, minHand);
    scene.add(face, bezel, handHub);
  }

  // Open 3D Belfry Colonnade (8 fluted columns encircling the lantern drum!) + Ribbed Verde-Copper Dome
  const domeMat = new THREE.MeshStandardMaterial({ color: copperGreen, roughness: 0.42, metalness: 0.58 });
  for (let bi = 0; bi < 8; bi++) {
    const ba = (bi / 8) * Math.PI * 2 + Math.PI / 8;
    colSpecs.push({
      x: cx + Math.cos(ba) * 4.55,
      y: 33.9,
      z: cz + Math.sin(ba) * 4.55,
      rTop: 0.24,
      rBot: 0.28,
      h: 3.0,
      color: paleCream,
    });
  }
  const lanternDrum = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.1, 3.2, 16), sharedStoneMat);
  lanternDrum.position.set(cx, 33.9, cz);
  const domeCupola = new THREE.Mesh(new THREE.SphereGeometry(4.65, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
  domeCupola.position.set(cx, 35.3, cz);
  // 8 Sculpted 3D Raised Copper Ribs converging to the cupola lantern!
  const domeGroup = new THREE.Group();
  domeGroup.add(lanternDrum, domeCupola);
  const ribArchGeo = new THREE.TorusGeometry(4.68, 0.11, 8, 20, Math.PI * 0.52);
  for (let ri = 0; ri < 8; ri++) {
    const rib = new THREE.Mesh(ribArchGeo, domeMat);
    rib.position.set(cx, 35.3, cz);
    rib.rotation.y = (ri / 8) * Math.PI;
    // Torus in XY plane from 0..PI/2; rotate so arcs crest over +Y!
    rib.rotation.z = Math.PI * 0.24;
    domeGroup.add(rib);
  }
  const spireShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.48, 5.2, 10), sharedBrassMat);
  spireShaft.position.set(cx, 41.2, cz);
  scene.add(domeGroup, spireShaft);
  emissiveBoxes.push({ x: cx, y: 44.0, z: cz, w: 0.5, h: 0.5, d: 0.5, color: goldCol });

  registerCollider({
    minX: cx - 7.0,
    maxX: cx + 7.0,
    minZ: cz - 7.0,
    maxZ: cz + 7.0,
    minY: 13.8,
    roofY: 39.5,
  });

  // =========================================================================
  // 4. EXPLORABLE TWO-STORY MULTI-ROOM MARBLE INTERIOR
  // =========================================================================
  // Honed Checkerboard Marble Floor across entire Ground Floor (`42.8m × 35m`)
  const marbleFloorGeo = new THREE.PlaneGeometry(42.8, 35.0);
  marbleFloorGeo.rotateX(-Math.PI / 2);
  const marbleFloorMesh = new THREE.Mesh(
    marbleFloorGeo,
    createMarbleFloorMaterial('#e8e2d5', '#3d3b38', 1.25),
  );
  marbleFloorMesh.position.set(cx, 0.04, cz);
  marbleFloorMesh.receiveShadow = true;
  scene.add(marbleFloorMesh);

  // Brass Civic Seal Star Medallion inlaid in the Rotunda center (`cx, cz - 2`)
  brassMetalBoxes.push(
    { x: cx, y: 0.055, z: cz - 2, w: 5.2, h: 0.02, d: 5.2, rotY: 0, color: brassCol },
    { x: cx, y: 0.056, z: cz - 2, w: 5.2, h: 0.02, d: 5.2, rotY: Math.PI / 4, color: brassCol },
  );

  // 3D Classical Cast-Bronze Civic Justice Monument Statue on Stepped Travertine & Brass Pedestal (`cx, cz - 2`)
  trimStoneBoxes.push(
    { x: cx, y: 0.24, z: cz - 2, w: 2.35, h: 0.38, d: 2.35, color: warmStone },
    { x: cx, y: 0.88, z: cz - 2, w: 1.65, h: 0.92, d: 1.65, color: paleCream },
    { x: cx, y: 1.42, z: cz - 2, w: 1.88, h: 0.18, d: 1.88, color: warmStone },
  );
  brassMetalBoxes.push(
    { x: cx, y: 0.88, z: cz - 2 - 0.84, w: 1.05, h: 0.44, d: 0.05, color: brassCol },
    { x: cx, y: 0.88, z: cz - 2 + 0.84, w: 1.05, h: 0.44, d: 0.05, color: brassCol },
  );
  const bronzePatinaMat = new THREE.MeshStandardMaterial({
    color: 0x5c4a32,
    roughness: 0.34,
    metalness: 0.84,
    envMapIntensity: 1.35,
  });
  const statueGroup = new THREE.Group();
  statueGroup.position.set(cx, 1.51, cz - 2);
  // Draped classical robe lower column + contrapposto torso + shoulders + head + raised torch/scales arms
  const robeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.25, 14), bronzePatinaMat);
  robeBase.position.y = 0.62;
  const statueTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.29, 0.86, 12), bronzePatinaMat);
  statueTorso.position.y = 1.62;
  const statueHead = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), bronzePatinaMat);
  statueHead.position.set(0, 2.24, 0.02);
  const crownLaurel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.032, 6, 16), sharedBrassMat);
  crownLaurel.rotation.x = Math.PI * 0.48;
  crownLaurel.position.set(0, 2.31, 0.02);
  const rightTorchArm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.92, 10), bronzePatinaMat);
  rightTorchArm.position.set(-0.42, 2.28, 0.08);
  rightTorchArm.rotation.z = 0.28;
  const torchFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.34, 10),
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.6,
    }),
  );
  torchFlame.position.set(-0.55, 2.84, 0.08);
  const leftScaleArm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.78, 10), bronzePatinaMat);
  leftScaleArm.position.set(0.46, 1.86, 0.16);
  leftScaleArm.rotation.set(0.45, 0, -0.62);
  const scaleBeam = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.035, 0.035), sharedBrassMat);
  scaleBeam.position.set(0.68, 1.98, 0.34);
  statueGroup.add(
    robeBase,
    statueTorso,
    statueHead,
    crownLaurel,
    rightTorchArm,
    torchFlame,
    leftScaleArm,
    scaleBeam,
  );
  statueGroup.traverse((m) => {
    if (m instanceof THREE.Mesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  scene.add(statueGroup);
  registerCollider({
    minX: cx - 1.18,
    maxX: cx + 1.18,
    minZ: cz - 3.18,
    maxZ: cz - 0.82,
    roofY: 4.4,
    skipCameraCollide: true,
  });

  // 8 Double-Height Fluted Marble Rotunda Columns supporting the 2nd-floor Balcony!
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = cx + Math.cos(ang) * 8.4;
    const rz = cz - 2.0 + Math.sin(ang) * 7.8;
    colSpecs.push({ x: rx, y: 5.6, z: rz, rTop: 0.36, rBot: 0.42, h: 11.1, color: paleCream });
    trimStoneBoxes.push({ x: rx, y: 0.26, z: rz, w: 1.05, h: 0.52, d: 1.05, color: warmStone });
    registerCollider({
      minX: rx - 0.52,
      maxX: rx + 0.52,
      minZ: rz - 0.52,
      maxZ: rz + 0.52,
      roofY: 11.4,
      skipCameraCollide: true,
    });
  }

  // 3D Coffered Octagonal Rotunda Skylight Oculus & Multi-Tier Brass Chandelier (`y = 8.4 .. 11.4m`)
  for (let oi = 0; oi < 8; oi++) {
    const oa = (oi / 8) * Math.PI;
    trimStoneBoxes.push({ x: cx, y: 11.28, z: cz - 2, w: 19.6, h: 0.34, d: 0.46, rotY: oa, color: paleCream });
  }
  const oculusFrame = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.32, 10, 28), sharedStoneMat);
  oculusFrame.rotation.x = Math.PI / 2;
  oculusFrame.position.set(cx, 11.24, cz - 2);
  scene.add(oculusFrame);
  glassRailBoxes.push({ x: cx, y: 11.34, z: cz - 2, w: 8.6, h: 0.08, d: 8.6, color: new THREE.Color(0xdcf3ff) });
  emissiveBoxes.push(
    { x: cx, y: 11.42, z: cz - 2, w: 8.2, h: 0.08, d: 8.2, color: new THREE.Color(0xfff3d6) },
    { x: cx - 15.5, y: 4.24, z: cz, w: 2.8, h: 0.10, d: 24.0, color: warmBulb },
    { x: cx + 15.5, y: 4.24, z: cz, w: 2.8, h: 0.10, d: 24.0, color: warmBulb },
    { x: cx, y: 11.15, z: cz + 13.4, w: 14.0, h: 0.12, d: 2.4, color: warmBulb },
  );
  // Coffered ground-wing ceiling beams under the 2nd-floor mezzanine slabs
  for (let bz = -14; bz <= 14; bz += 4.0) {
    trimStoneBoxes.push(
      { x: cx - 15.8, y: 4.18, z: cz + bz, w: 10.8, h: 0.24, d: 0.38, color: paleCream },
      { x: cx + 15.8, y: 4.18, z: cz + bz, w: 10.8, h: 0.24, d: 0.38, color: paleCream },
    );
  }
  const chRingOuter = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.14, 10, 28), sharedBrassMat);
  chRingOuter.rotation.x = Math.PI / 2;
  chRingOuter.position.set(cx, 8.75, cz - 2);
  const chRingInner = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.11, 10, 24), sharedBrassMat);
  chRingInner.rotation.x = Math.PI / 2;
  chRingInner.position.set(cx, 8.15, cz - 2);
  scene.add(chRingOuter, chRingInner);
  for (let ci = 0; ci < 12; ci++) {
    const ca = (ci / 12) * Math.PI * 2;
    emissiveBoxes.push({
      x: cx + Math.cos(ca) * 2.8,
      y: 8.95,
      z: cz - 2 + Math.sin(ca) * 2.8,
      w: 0.22,
      h: 0.34,
      d: 0.22,
      color: warmBulb,
    });
    if (ci % 3 === 0) {
      brassMetalBoxes.push({
        x: cx + Math.cos(ca) * 1.55,
        y: 9.75,
        z: cz - 2 + Math.sin(ca) * 1.55,
        w: 0.06,
        h: 3.1,
        d: 0.06,
        color: brassCol,
      });
    }
  }

  // Interior Partition Walls with TRUE 3D Semicircular Stone Voussoir Arches & Keystones (`z = cz - 6.0 .. cz + 2.5`)!
  for (const wallX of [cx - 10.2, cx + 10.2]) {
    addSolidWall(wallX, 2.3, cz - 11.8, 0.48, 4.6, 11.4, warmStone, false, 0, 4.6);
    addSolidWall(wallX, 2.3, cz + 10.0, 0.48, 4.6, 14.8, warmStone, false, 0, 4.6);
    // Archway pilasters & semicircular stone voussoir ring spanning `z = cz - 6.0 .. cz + 2.5` (center `cz - 1.75`, R = 3.6m)
    trimStoneBoxes.push(
      { x: wallX, y: 1.75, z: cz - 5.85, w: 0.68, h: 3.5, d: 0.68, color: paleCream },
      { x: wallX, y: 1.75, z: cz + 2.35, w: 0.68, h: 3.5, d: 0.68, color: paleCream },
    );
    const archSegments = 11;
    for (let ai = 0; ai < archSegments; ai++) {
      const t = (ai + 0.5) / archSegments;
      const theta = (t - 0.5) * Math.PI * 0.86; // gentle Roman segmental arch clearing y=3.2..4.45m
      const az = cz - 1.75 + Math.sin(theta) * 4.35;
      const ay = 2.95 + Math.cos(theta) * 1.42;
      const isKeystone = ai === Math.floor(archSegments / 2);
      trimStoneBoxes.push({
        x: wallX,
        y: ay,
        z: az,
        w: isKeystone ? 0.66 : 0.54,
        h: isKeystone ? 0.68 : 0.48,
        d: 0.82,
        rotX: theta,
        color: isKeystone ? paleCream : warmStone,
      });
    }
  }

  // 3D Interior Wall Wainscoting, Recessed Sunlit Clerestory Windows & Pilasters (so inside walls look 3D, never flat!)
  for (const sideSign of [-1, 1] as const) {
    const inX = cx + sideSign * 21.18;
    // Walnut wainscoting rail along both Ground Floor & 2nd Floor outer walls
    woodBoxes.push(
      { x: inX, y: 0.6, z: cz - 10.0, w: 0.12, h: 1.2, d: 14.0, color: walnutWood },
      { x: inX, y: 0.6, z: cz + 8.5, w: 0.12, h: 1.2, d: 16.5, color: walnutWood },
      { x: inX, y: 5.15, z: cz, w: 0.12, h: 1.1, d: 34.0, color: walnutWood },
    );
    for (const wz of [-13.2, -8.2, 4.8, 9.8, 14.4]) {
      // Ground-floor & 2nd-floor interior 3D stone window casings + translucent sunlit glass + mullions
      for (const wy of [2.45, 7.25]) {
        trimStoneBoxes.push(
          { x: inX, y: wy - 1.18, z: cz + wz, w: 0.34, h: 0.18, d: 2.45, color: paleCream },
          { x: inX, y: wy + 1.18, z: cz + wz, w: 0.34, h: 0.24, d: 2.55, color: paleCream },
          { x: inX, y: wy, z: cz + wz - 1.12, w: 0.28, h: 2.3, d: 0.22, color: warmStone },
          { x: inX, y: wy, z: cz + wz + 1.12, w: 0.28, h: 2.3, d: 0.22, color: warmStone },
        );
        glassRailBoxes.push({ x: inX + sideSign * 0.06, y: wy, z: cz + wz, w: 0.06, h: 2.15, d: 2.02, color: new THREE.Color(0xdaf1ff) });
        brassMetalBoxes.push(
          { x: inX, y: wy, z: cz + wz, w: 0.12, h: 2.15, d: 0.06, color: brassCol },
          { x: inX, y: wy + 0.35, z: cz + wz, w: 0.12, h: 0.06, d: 2.02, color: brassCol },
        );
      }
    }
  }

  // --- GROUND WEST WING (`x = 99..109.5`): MUNICIPAL TREASURY & PERMIT COUNTERS ---
  // Continuous marble/walnut counter (`x = cx - 15.8`) with brass screen + desks with green banker lamps!
  woodBoxes.push({ x: cx - 15.8, y: 0.56, z: cz, w: 1.1, h: 1.12, d: 21.0, color: walnutWood });
  glassRailBoxes.push({ x: cx - 15.4, y: 1.48, z: cz, w: 0.08, h: 0.72, d: 20.4, color: brassCol });
  for (const dz of [-7.5, -2.5, 2.5, 7.5]) {
    // Teller brass bars & green banker desk lamps behind counter
    woodBoxes.push({ x: cx - 18.6, y: 0.40, z: cz + dz, w: 1.8, h: 0.80, d: 2.6, color: oakWood });
    brassMetalBoxes.push({ x: cx - 18.6, y: 0.98, z: cz + dz, w: 0.16, h: 0.36, d: 0.16, color: brassCol });
    emissiveBoxes.push({ x: cx - 18.6, y: 1.20, z: cz + dz, w: 0.38, h: 0.16, d: 0.38, color: greenShade });
  }
  registerCollider({
    minX: cx - 16.4,
    maxX: cx - 15.2,
    minZ: cz - 10.5,
    maxZ: cz + 10.5,
    roofY: 1.5,
    skipCameraCollide: true,
  });

  // --- GROUND EAST WING (`x = 130.5..141`): PUBLIC RECORDS LAW LIBRARY & ARCHIVES ---
  // 4 Tall Mahogany Bookcase Rows (`x = cx + 17.8` & `x = cx + 13.8`, keeping walking aisles clear!)
  for (const bz of [-9.5, -2.0, 5.5]) {
    woodBoxes.push({ x: cx + 18.2, y: 1.4, z: cz + bz, w: 4.8, h: 2.8, d: 0.72, color: walnutWood });
    // Colorful bound ledger rows recessed into shelves
    trimStoneBoxes.push(
      { x: cx + 18.2, y: 0.85, z: cz + bz, w: 4.4, h: 0.42, d: 0.76, color: new THREE.Color(0x7f1d1d) },
      { x: cx + 18.2, y: 1.55, z: cz + bz, w: 4.4, h: 0.42, d: 0.76, color: new THREE.Color(0x1e3a5f) },
      { x: cx + 18.2, y: 2.25, z: cz + bz, w: 4.4, h: 0.42, d: 0.76, color: new THREE.Color(0x14532d) },
    );
    registerCollider({
      minX: cx + 15.8,
      maxX: cx + 20.6,
      minZ: cz + bz - 0.4,
      maxZ: cz + bz + 0.4,
      roofY: 2.85,
      skipCameraCollide: true,
    });
  }
  // Oak Library Reading Tables + Lamps along Center East Aisle (`cx + 12.8`)
  for (const rz of [-6.0, 2.0]) {
    woodBoxes.push({ x: cx + 12.8, y: 0.42, z: cz + rz, w: 1.6, h: 0.84, d: 3.4, color: oakWood });
    emissiveBoxes.push({ x: cx + 12.8, y: 1.15, z: cz + rz, w: 0.34, h: 0.24, d: 0.34, color: greenShade });
  }

  // --- GROUND ATRIUM WELCOME / SECURITY DESK & WAITING BENCHES ---
  woodBoxes.push({ x: cx, y: 0.54, z: cz - 11.2, w: 4.6, h: 1.08, d: 1.25, color: walnutWood });
  trimStoneBoxes.push({ x: cx, y: 1.12, z: cz - 11.2, w: 4.8, h: 0.12, d: 1.4, color: paleCream });
  registerCollider({
    minX: cx - 2.4,
    maxX: cx + 2.4,
    minZ: cz - 11.9,
    maxZ: cz - 10.5,
    roofY: 1.2,
    skipCameraCollide: true,
  });

  // --- WALKABLE GRAND IMPERIAL MARBLE STAIRCASE (`z = cz + 3.2 .. cz + 9.36`, climbing y=0 -> y=4.48m!) ---
  const stepCount = 14;
  const stairStartZ = cz + 3.2;
  const stairRun = 0.44;
  const stepRise = 4.48 / stepCount;
  for (let s = 0; s < stepCount; s++) {
    const syTop = (s + 1) * stepRise;
    const sz = stairStartZ + s * stairRun;
    trimStoneBoxes.push(
      {
        x: cx,
        y: syTop * 0.5,
        z: sz + stairRun * 0.5,
        w: 5.4,
        h: syTop,
        d: stairRun + 0.04,
        color: s % 2 === 0 ? paleCream : warmStone,
      },
      // Crimson velvet stair carpet runner climbing center of marble treads!
      {
        x: cx,
        y: syTop + 0.012,
        z: sz + stairRun * 0.5,
        w: 2.2,
        h: 0.025,
        d: stairRun + 0.05,
        color: redVelvet,
      },
    );
    // Turned brass stair balusters on each tread
    for (const sx of [-2.82, 2.82]) {
      brassMetalBoxes.push({ x: cx + sx, y: syTop + 0.48, z: sz + stairRun * 0.5, w: 0.09, h: 0.96, d: 0.09, color: brassCol });
    }
    registerCollider({
      minX: cx - 2.7,
      maxX: cx + 2.7,
      minZ: sz,
      maxZ: sz + stairRun + 0.08,
      minY: 0,
      roofY: syTop,
      skipCameraCollide: true,
    });
  }
  // Sloped 3D stone stair stringer cheek-walls, sloped brass handrails & carved marble newel globe posts at bottom!
  const stairSlopeAngle = -Math.atan2(4.48, stepCount * stairRun);
  const stairHypot = Math.hypot(4.48, stepCount * stairRun);
  for (const sx of [-2.85, 2.85]) {
    trimStoneBoxes.push(
      { x: cx + sx, y: 2.15, z: stairStartZ + 3.08, w: 0.34, h: 0.55, d: stairHypot + 0.4, rotX: stairSlopeAngle, color: paleCream },
      { x: cx + sx, y: 0.68, z: stairStartZ - 0.25, w: 0.62, h: 1.36, d: 0.62, color: paleCream },
    );
    brassMetalBoxes.push({ x: cx + sx, y: 3.22, z: stairStartZ + 3.08, w: 0.16, h: 0.12, d: stairHypot + 0.4, rotX: stairSlopeAngle, color: brassCol });
    emissiveBoxes.push({ x: cx + sx, y: 1.54, z: stairStartZ - 0.25, w: 0.36, h: 0.36, d: 0.36, color: warmBulb });
  }

  // --- 2ND-FLOOR MEZZANINE GALLERY & MAYOR'S CITY COUNCIL CHAMBER (`y = 4.59m` 360° walkable loop!) ---
  // Wing ceiling/2nd-floor decks (west bay, east bay, north entrance overlook & rear south council hall; leaves central atrium open!)
  const mezzanineSlabs: Array<[number, number, number, number]> = [
    [cx - 15.8, cz, 11.2, 34.4],      // West Balcony Wing
    [cx + 15.8, cz, 11.2, 34.4],      // East Balcony Wing
    [cx, cz - 15.0, 20.6, 4.8],       // North Overlook Gallery Bridge above main doors
    [cx, cz + 13.4, 20.6, 8.2],       // South Council Mezzanine Hall (connects cleanly at stair top `cz + 9.36`!)
  ];
  for (const [mx, mz, mw, md] of mezzanineSlabs) {
    trimStoneBoxes.push({ x: mx, y: 4.42, z: mz, w: mw, h: 0.34, d: md, color: warmStone });
    registerCollider({
      minX: mx - mw * 0.5,
      maxX: mx + mw * 0.5,
      minZ: mz - md * 0.5,
      maxZ: mz + md * 0.5,
      minY: 3.9,
      roofY: 4.59,
    });
  }

  // Mezzanine Balcony Railings framing the open central Rotunda Atrium (`z = cz - 12.6 .. cz + 9.3`)
  // Side railings stop cleanly at `cz - 12.6` and `cz + 9.3` so North & South gallery walkways remain wide open!
  const atriumRailSpecs: Array<[number, number, number, number]> = [
    [cx - 10.2, cz - 1.65, 0.16, 21.9],
    [cx + 10.2, cz - 1.65, 0.16, 21.9],
    [cx, cz - 12.6, 20.4, 0.16],
    [cx - 6.45, cz + 9.3, 7.5, 0.16],
    [cx + 6.45, cz + 9.3, 7.5, 0.16],
  ];
  for (const [rx, rz, rw, rd] of atriumRailSpecs) {
    // Molded top & bottom balustrade rails + individual 3D turned balusters every 0.72m!
    trimStoneBoxes.push({ x: rx, y: 4.68, z: rz, w: rw + 0.08, h: 0.18, d: rd + 0.08, color: paleCream });
    brassMetalBoxes.push({ x: rx, y: 5.58, z: rz, w: rw + 0.06, h: 0.12, d: rd + 0.06, color: brassCol });
    if (rd > rw) {
      const count = Math.max(2, Math.floor(rd / 0.72));
      for (let bi = 0; bi <= count; bi++) {
        const bz = rz - rd * 0.5 + (bi / count) * rd;
        colSpecs.push({ x: rx, y: 5.14, z: bz, rTop: 0.055, rBot: 0.068, h: 0.78, color: paleCream });
      }
    } else {
      const count = Math.max(2, Math.floor(rw / 0.72));
      for (let bi = 0; bi <= count; bi++) {
        const bx = rx - rw * 0.5 + (bi / count) * rw;
        colSpecs.push({ x: bx, y: 5.14, z: rz, rTop: 0.055, rBot: 0.068, h: 0.78, color: paleCream });
      }
    }
    registerCollider({
      minX: rx - rw * 0.5,
      maxX: rx + rw * 0.5,
      minZ: rz - rd * 0.5,
      maxZ: rz + rd * 0.5,
      minY: 4.55,
      roofY: 5.65,
      skipCameraCollide: true,
    });
  }

  // 2nd-Floor Council Chamber Dais, Mayor's Curved Bench, Council Chairs, Podium & Gallery Display Cases (`y = 4.59`)
  woodBoxes.push(
    { x: cx, y: 4.95, z: cz + 15.8, w: 12.0, h: 0.72, d: 2.2, color: walnutWood }, // Mayor/Council Bench
    { x: cx, y: 5.42, z: cz + 16.9, w: 5.4, h: 2.8, d: 0.22, color: walnutWood },  // Backdrop Seal Panel
    { x: cx, y: 5.12, z: cz + 13.5, w: 1.15, h: 1.06, d: 0.78, color: walnutWood }, // Speaker's Lectern Podium
    { x: cx - 5.2, y: 5.0, z: cz + 12.2, w: 4.2, h: 0.84, d: 0.9, color: oakWood }, // Gallery Spectator Pew L
    { x: cx - 5.2, y: 5.45, z: cz + 11.82, w: 4.2, h: 0.55, d: 0.14, color: walnutWood },
    { x: cx + 5.2, y: 5.0, z: cz + 12.2, w: 4.2, h: 0.84, d: 0.9, color: oakWood }, // Gallery Spectator Pew R
    { x: cx + 5.2, y: 5.45, z: cz + 11.82, w: 4.2, h: 0.55, d: 0.14, color: walnutWood },
    { x: cx, y: 4.62, z: cz + 13.6, w: 6.4, h: 0.04, d: 4.8, color: redVelvet },   // Crimson Council Carpet Runner!
  );
  // 7 High-Back Leather Council Chairs + Brass Desk Microphones behind the Dais
  for (const chX of [-4.8, -3.2, -1.6, 0, 1.6, 3.2, 4.8]) {
    const isMayor = chX === 0;
    woodBoxes.push(
      { x: cx + chX, y: 5.12, z: cz + 16.55, w: 0.74, h: 0.14, d: 0.68, color: redVelvet },
      { x: cx + chX, y: isMayor ? 5.82 : 5.66, z: cz + 16.82, w: 0.76, h: isMayor ? 1.32 : 1.02, d: 0.16, color: redVelvet },
    );
    brassMetalBoxes.push({ x: cx + chX, y: 5.46, z: cz + 15.35, w: 0.05, h: 0.32, d: 0.05, color: brassCol });
  }
  // 2nd-Floor West & East Mezzanine Gallery Museum Display Cases, Benches & Framed Historical Portraits
  for (const sideSign of [-1, 1] as const) {
    const galX = cx + sideSign * 15.6;
    for (const gz of [-9.5, 0.0, 9.5]) {
      woodBoxes.push({ x: galX, y: 5.02, z: cz + gz, w: 1.4, h: 0.86, d: 2.6, color: walnutWood });
      glassRailBoxes.push({ x: galX, y: 5.65, z: cz + gz, w: 1.32, h: 0.42, d: 2.52, color: new THREE.Color(0xdcf3ff) });
      trimStoneBoxes.push({ x: galX, y: 5.5, z: cz + gz, w: 0.9, h: 0.06, d: 1.8, color: paleCream });
    }
    for (const pz of [-11.0, -3.5, 3.5, 11.0]) {
      const wallFaceX = cx + sideSign * 21.14;
      brassMetalBoxes.push({ x: wallFaceX, y: 6.65, z: cz + pz, w: 0.08, h: 1.85, d: 1.45, color: brassCol });
      woodBoxes.push({ x: wallFaceX - sideSign * 0.03, y: 6.65, z: cz + pz, w: 0.06, h: 1.58, d: 1.18, color: oakWood });
    }
  }
  for (const [fx, fz, fw, fd] of [
    [cx, cz + 15.8, 12.0, 2.2],
    [cx - 5.2, cz + 12.2, 4.2, 0.9],
    [cx + 5.2, cz + 12.2, 4.2, 0.9],
  ] as Array<[number, number, number, number]>) {
    registerCollider({
      minX: fx - fw * 0.5,
      maxX: fx + fw * 0.5,
      minZ: fz - fd * 0.5,
      maxZ: fz + fd * 0.5,
      minY: 4.55,
      roofY: 5.35,
      skipCameraCollide: true,
    });
  }
  emissiveBoxes.push({ x: cx, y: 6.85, z: cz + 16.75, w: 1.6, h: 1.6, d: 0.12, color: goldCol });

  // Register Full City Hall Multi-Story Interior Zone (both ground & 2nd floor stay indoor ambient & trigger Elevator to Clock Tower Dome!)
  registerInterior?.({
    minX: cx - 21.4,
    maxX: cx + 21.4,
    minZ: cz - 17.4,
    maxZ: cz + 17.4,
    floorY: 0,
    ceilY: 11.4,
    roofY: 39.5,
    cx,
    cz: cz - 6.0,
    rotY: 0,
    theme: 'city_hall',
  });

  // =========================================================================
  // 5. FLUSH ALL INSTANCED MESH BATCHES FOR CITY HALL
  // =========================================================================
  const flushBoxes = (items: BoxItem[], mat: THREE.Material, castShadow = true) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
    inst.frustumCulled = false;
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    dummy.rotation.order = 'YXZ';
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rotX ?? 0, it.rotY ?? 0, it.rotZ ?? 0);
      dummy.scale.set(it.w, it.h, it.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, it.color);
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
  };

  flushBoxes(
    facadeBoxes,
    createBoxFacadeMaterial(texLoader, {
      bayW: 3.4,
      winFrac: 0.46,
      storyH: 4.4,
      winBottom: 1.0,
      winTop: 3.55,
      arched: true,
      ashlar: true,
      litChance: 0.28,
      roofColor: warmStone,
      glassTint: new THREE.Color(0x162836),
      frameColor: brassCol,
      roughness: 0.84,
      minFaceForWindows: 3.2,
    }),
  );
  flushBoxes(trimStoneBoxes, createWeatheredConcreteMaterial(texLoader, 0xffffff));
  flushBoxes(woodBoxes, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.08 }));
  flushBoxes(brassMetalBoxes, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.78 }));
  flushBoxes(
    glassRailBoxes,
    new THREE.MeshPhysicalMaterial({
      color: 0xbfe3f0,
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: 0.36,
      clearcoat: 1.0,
    }),
    false,
  );
  flushBoxes(emissiveBoxes, new THREE.MeshBasicMaterial({ color: 0xffffff }), false);

  if (colSpecs.length > 0) {
    const cylGeo = buildFlutedClassicalColumnGeometry();
    const colInst = new THREE.InstancedMesh(
      cylGeo,
      createWeatheredConcreteMaterial(texLoader, 0xffffff),
      colSpecs.length,
    );
    colInst.frustumCulled = false;
    colInst.castShadow = true;
    colInst.receiveShadow = true;
    colSpecs.forEach((cc, i) => {
      dummy.position.set(cc.x, cc.y, cc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(cc.rBot, cc.h, cc.rBot);
      dummy.updateMatrix();
      colInst.setMatrixAt(i, dummy.matrix);
      colInst.setColorAt(i, cc.color);
    });
    if (colInst.instanceColor) colInst.instanceColor.needsUpdate = true;
    scene.add(colInst);
  }
}
