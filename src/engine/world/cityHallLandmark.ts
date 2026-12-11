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
  rotY?: number;
  color: THREE.Color;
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

  // 8 Fluted Portico Limestone Columns (`z = cz - 20.2`) + Capitals + Entablature & Stepped Pediment
  for (const colX of [-10.8, -7.8, -4.8, -2.6, 2.6, 4.8, 7.8, 10.8]) {
    colSpecs.push({ x: cx + colX, y: 6.2, z: cz - 20.2, rTop: 0.46, rBot: 0.56, h: 11.4, color: paleCream });
    trimStoneBoxes.push(
      { x: cx + colX, y: 0.62, z: cz - 20.2, w: 1.35, h: 0.36, d: 1.35, color: warmStone },
      { x: cx + colX, y: 12.05, z: cz - 20.2, w: 1.45, h: 0.42, d: 1.45, color: paleCream },
    );
  }
  // Stepped classical portico entablature & triangular gable pediment (hollow beneath up to `y = 12.2`)
  addSolidWall(cx, 13.0, cz - 19.6, 25.4, 1.6, 3.6, paleCream, false, 12.1, 13.8);
  trimStoneBoxes.push(
    { x: cx, y: 14.3, z: cz - 19.8, w: 19.5, h: 1.1, d: 2.8, color: paleCream },
    { x: cx, y: 15.3, z: cz - 19.8, w: 12.5, h: 1.0, d: 2.5, color: paleCream },
    { x: cx, y: 16.2, z: cz - 19.8, w: 5.8, h: 0.9, d: 2.2, color: paleCream },
  );
  // Entablature Sign Board ("LEONIDA CITY HALL")
  const signMesh = new THREE.Mesh(new THREE.BoxGeometry(15.5, 2.3, 0.28), createCivicEntablatureSignMaterial());
  signMesh.position.set(cx, 13.2, cz - 21.45);
  signMesh.rotation.y = Math.PI;
  scene.add(signMesh);

  // =========================================================================
  // 3. EXTERIOR PERIMETER WALLS, WING SHELLS, ROTUNDA ROOF & CLOCK TOWER
  // =========================================================================
  // Footprint: `x = cx - 22 .. cx + 22` (`44m`), `z = cz - 18 .. cz + 18` (`36m`)
  // West, East & South solid exterior walls (h = 13.6m)
  addSolidWall(cx - 21.64, 6.8, cz, 0.72, 13.6, 36.0, limestone, true);
  addSolidWall(cx + 21.64, 6.8, cz, 0.72, 13.6, 36.0, limestone, true);
  addSolidWall(cx, 6.8, cz + 17.64, 44.0, 13.6, 0.72, limestone, true);

  // Exterior Roof Deck & Parapet Cornice over interior rooms (`minY: 11.4` so BOTH Ground Floor y=0 and 2nd Floor y=4.6 are clear!)
  trimStoneBoxes.push(
    { x: cx, y: 13.8, z: cz, w: 45.2, h: 0.6, d: 37.2, color: warmStone },
    { x: cx, y: 12.5, z: cz, w: 43.2, h: 2.0, d: 35.2, color: limestone },
  );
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

  // Iconic Clock & Rotunda Civic Tower (`y = 14.1 .. 43.0m`)
  // Lower Tower Tier (`13.6m × 13.6m`, `y = 14.1 .. 25.5`)
  facadeBoxes.push({ x: cx, y: 19.8, z: cz, w: 13.6, h: 11.4, d: 13.6, color: limestone });
  trimStoneBoxes.push({ x: cx, y: 25.7, z: cz, w: 14.4, h: 0.6, d: 14.4, color: paleCream });
  // Clock Housing Tier (`10.2m × 10.2m`, `y = 26.0 .. 32.0`)
  facadeBoxes.push({ x: cx, y: 29.0, z: cz, w: 10.2, h: 6.0, d: 10.2, color: paleCream });
  trimStoneBoxes.push({ x: cx, y: 32.2, z: cz, w: 11.0, h: 0.55, d: 11.0, color: paleCream });

  // 4 Illuminated Clock Faces (N / S / E / W)
  const clockMat = createClockFaceMaterial();
  const clockGeo = new THREE.PlaneGeometry(4.2, 4.2);
  for (const [dx, dz, ry] of [
    [0, -5.18, Math.PI],
    [0, 5.18, 0],
    [-5.18, 0, -Math.PI / 2],
    [5.18, 0, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const face = new THREE.Mesh(clockGeo, clockMat);
    face.position.set(cx + dx, 29.2, cz + dz);
    face.rotation.y = ry;
    scene.add(face);
  }

  // Patinated Verde-Copper Dome & Golden Civic Beacon Lantern (`y = 32.5 .. 43.2`)
  const domeMat = new THREE.MeshStandardMaterial({ color: copperGreen, roughness: 0.42, metalness: 0.58 });
  const lanternDrum = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.8, 3.2, 16), domeMat);
  lanternDrum.position.set(cx, 33.9, cz);
  const domeCupola = new THREE.Mesh(new THREE.SphereGeometry(4.5, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
  domeCupola.position.set(cx, 35.3, cz);
  const spireShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.45, 5.2, 8),
    new THREE.MeshStandardMaterial({ color: brassCol, metalness: 0.85, roughness: 0.25 }),
  );
  spireShaft.position.set(cx, 41.2, cz);
  scene.add(lanternDrum, domeCupola, spireShaft);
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

  // Warm Interior Coffered Rotunda Ceiling & Glowing Brass Ring Chandelier (`y = 10.6m`)
  emissiveBoxes.push(
    { x: cx, y: 11.35, z: cz - 2, w: 8.5, h: 0.14, d: 8.5, color: warmBulb },
    { x: cx - 15.5, y: 4.35, z: cz, w: 3.5, h: 0.10, d: 22.0, color: warmBulb },
    { x: cx + 15.5, y: 4.35, z: cz, w: 3.5, h: 0.10, d: 22.0, color: warmBulb },
    { x: cx, y: 9.8, z: cz + 12.0, w: 14.0, h: 0.12, d: 2.2, color: warmBulb },
  );
  const chRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.6, 0.14, 8, 24),
    new THREE.MeshStandardMaterial({ color: brassCol, metalness: 0.85, roughness: 0.22 }),
  );
  chRing.rotation.x = Math.PI / 2;
  chRing.position.set(cx, 8.9, cz - 2);
  scene.add(chRing);
  emissiveBoxes.push({ x: cx, y: 8.9, z: cz - 2, w: 3.4, h: 0.18, d: 3.4, color: warmBulb });

  // Interior Partition Walls separating Rotunda Atrium from West Treasury & East Archives (with open 4.2m Archways!)
  for (const wallX of [cx - 10.2, cx + 10.2]) {
    // North wing partition (`z = cz - 17.5 .. cz - 6.0`)
    addSolidWall(wallX, 2.3, cz - 11.8, 0.45, 4.6, 11.4, warmStone, false, 0, 4.6);
    // South wing partition (`z = cz + 2.5 .. cz + 17.4`)
    addSolidWall(wallX, 2.3, cz + 10.0, 0.45, 4.6, 14.8, warmStone, false, 0, 4.6);
    // Archway lintel over middle opening (`z = cz - 6.0 .. cz + 2.5`, height `3.6 .. 4.6m`)
    trimStoneBoxes.push({ x: wallX, y: 4.15, z: cz - 1.75, w: 0.48, h: 0.9, d: 8.6, color: paleCream });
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

  // --- WALKABLE GRAND IMPERIAL MARBLE STAIRCASE (`z = cz + 3.5 .. cz + 9.4`, climbing y=0 -> y=4.55m!) ---
  const stepCount = 14;
  const stairStartZ = cz + 3.2;
  const stairRun = 0.44;
  const stepRise = 4.48 / stepCount;
  for (let s = 0; s < stepCount; s++) {
    const syTop = (s + 1) * stepRise;
    const sz = stairStartZ + s * stairRun;
    trimStoneBoxes.push({
      x: cx,
      y: syTop * 0.5,
      z: sz + stairRun * 0.5,
      w: 5.4,
      h: syTop,
      d: stairRun + 0.04,
      color: s % 2 === 0 ? paleCream : warmStone,
    });
    registerCollider({
      minX: cx - 2.7,
      maxX: cx + 2.7,
      minZ: sz,
      maxZ: sz + stairRun + 0.08,
      minY: Math.max(0, syTop - 0.6),
      roofY: syTop,
      skipCameraCollide: true,
    });
  }
  // Staircase stone stringers & brass handrails
  for (const sx of [-2.85, 2.85]) {
    woodBoxes.push({ x: cx + sx, y: 2.35, z: stairStartZ + 3.0, w: 0.22, h: 0.18, d: 7.4, color: brassCol });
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
    brassMetalBoxes.push({ x: rx, y: 5.12, z: rz, w: rw, h: 1.05, d: rd, color: brassCol });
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

  // 2nd-Floor Council Chamber Dais, Mayor's Curved Bench & Spectator Pews (`y = 4.59`)
  woodBoxes.push(
    { x: cx, y: 4.95, z: cz + 15.8, w: 12.0, h: 0.72, d: 2.2, color: walnutWood }, // Mayor/Council Bench
    { x: cx, y: 5.35, z: cz + 16.9, w: 4.2, h: 2.6, d: 0.2, color: walnutWood },   // Backdrop Seal Panel
    { x: cx - 5.2, y: 5.0, z: cz + 12.2, w: 4.2, h: 0.84, d: 0.9, color: oakWood }, // Gallery Spectator Pew L
    { x: cx + 5.2, y: 5.0, z: cz + 12.2, w: 4.2, h: 0.84, d: 0.9, color: oakWood }, // Gallery Spectator Pew R
    { x: cx, y: 4.62, z: cz + 13.6, w: 6.4, h: 0.04, d: 4.8, color: redVelvet },   // Crimson Council Carpet Runner!
  );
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
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY ?? 0, 0);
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
    const cylGeo = new THREE.CylinderGeometry(0.92, 1.0, 1, 18);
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
