import * as THREE from 'three';
import {
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  getGroundHeightAt,
  isReservedCorridorBlock,
} from './worldLayout';
import type { DistrictBuildOutput } from './landmarksAndDistricts';
import {
  createBillboardCloudMaterial,
  createLightPoolDecalMaterial,
  createNeonSignMaterial,
} from './worldMaterials';

function buildPalmCanopyGeometry(): THREE.BufferGeometry {
  const fronds: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 10; f++) {
    const angle = (f / 10) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(0.92, 4.1, 3, 8);
    const pos = plane.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + 2.05;
      const x = pos.getX(i);
      const t = y / 4.1;
      const widthScale = Math.sin(t * Math.PI);
      const droopY = Math.sin(t * Math.PI * 0.78) * 0.95 - t * t * 1.48;
      const outR = t * 3.55;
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
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  out.setIndex(indices);
  return out;
}

type ParkedVehicleKind = 'sedan' | 'muscle' | 'suv' | 'van' | 'police' | 'bus';

interface ParkedVehiclePlacement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  kind: ParkedVehicleKind;
  color: THREE.Color;
}

export function buildStreetPropsAndAtmosphere(
  scene: THREE.Scene,
  texLoader: THREE.TextureLoader,
  districtOut: DistrictBuildOutput,
  rand: () => number,
): THREE.Group {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ============================================================================
  // 1. HUMAN-SCALE PARKED STREET VEHICLES (1.42m - 3.15m TALL! 4 DRAW CALLS TOTAL!)
  // ============================================================================
  const carPaintPalette = [
    new THREE.Color(0xf8fafc), // Pearl White
    new THREE.Color(0x18181b), // Obsidian Black
    new THREE.Color(0x94a3b8), // Liquid Silver
    new THREE.Color(0xef4444), // Torino Red
    new THREE.Color(0x0284c7), // Vice Ocean Blue
    new THREE.Color(0xf97316), // Gauntlet Muscle Orange
    new THREE.Color(0x10b981), // Tropical Mint Metallic
    new THREE.Color(0xfacc15), // Sunburst Yellow
    new THREE.Color(0xf472b6), // Ocean Drive Coral Pink
    new THREE.Color(0x334155), // Gunmetal Grey
  ];

  const vehiclePlacements: ParkedVehiclePlacement[] = [];

  // Guarantee hero-scale reference vehicles right around player spawn (0, 0, 16) on Avenue x=0 & z=0!
  const heroScaleShowcase: Array<[number, number, number, ParkedVehicleKind, number]> = [
    [11.35, 14, 0, 'suv', 0x18181b],       // 1.86m Full-Size Black Luxury SUV right next to 1.88m hero!
    [-11.35, 18, Math.PI, 'bus', 0x0284c7], // 3.15m Vice Metro Transit Bus across the street!
    [11.35, 25, 0, 'police', 0xf8fafc],     // 1.62m Leonida PD Cruiser
    [-11.35, -14, Math.PI, 'van', 0xf8fafc],// 2.28m Commercial Cargo Van
    [11.35, -12, 0, 'muscle', 0xf97316],    // 1.42m American Muscle Car
    [11.35, -26, 0, 'sedan', 0x94a3b8],     // 1.48m Executive Sedan
    [24, 11.35, Math.PI / 2, 'suv', 0xf8fafc],
    [-24, -11.35, -Math.PI / 2, 'sedan', 0xef4444],
  ];
  for (const [vx, vz, rot, kind, hex] of heroScaleShowcase) {
    vehiclePlacements.push({ x: vx, y: 0, z: vz, rotY: rot, kind, color: new THREE.Color(hex) });
  }

  const pickKind = (r: number, isOceanDr: boolean): ParkedVehicleKind => {
    if (isOceanDr) {
      if (r < 0.30) return 'muscle';
      if (r < 0.62) return 'suv';
      if (r < 0.86) return 'sedan';
      if (r < 0.94) return 'police';
      return 'bus';
    }
    if (r < 0.34) return 'sedan';
    if (r < 0.64) return 'suv';
    if (r < 0.78) return 'muscle';
    if (r < 0.90) return 'van';
    if (r < 0.96) return 'police';
    return 'bus';
  };

  // Curbside parallel-parked vehicles along major North-South avenues (at avenue +- 11.35m, clear of +-5.2m driving lanes!)
  for (const ax of [-1600, -1440, -1280, -800, -640, -480, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const isOceanDr = ax >= 240;
    const zMin = Math.abs(ax) <= 320 ? -1360 : -880;
    const zMax = Math.abs(ax) <= 320 ? 880 : 720;
    const step = Math.abs(ax) <= 320 ? 54 : 92;

    for (let z = zMin; z <= zMax; z += step) {
      // Keep intersections (multiples of 80m) and spawn showcase clear
      if (Math.abs(z % 80) < 20) continue;
      if (ax === 0 && Math.abs(z) < 34) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      if (rand() < 0.38) continue;

      const side = rand() > 0.5 ? 1 : -1;
      const kind = pickKind(rand(), isOceanDr);
      vehiclePlacements.push({
        x: ax + side * 11.35,
        y: 0,
        z,
        rotY: side > 0 ? 0 : Math.PI,
        kind,
        color:
          kind === 'police'
            ? new THREE.Color(0x111827)
            : kind === 'bus'
              ? new THREE.Color(0x0ea5e9)
              : carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
      });
    }
  }

  // Star Island & Vice Beach East curbside SUVs / Muscle Cars
  for (const ax of [880, 1120, 1360, 1840, 2240]) {
    for (let z = -680; z <= 680; z += 95) {
      if (Math.abs(z % 80) < 22 || Math.abs(z - 360) < 35) continue;
      const kind = pickKind(rand(), true);
      if (kind === 'bus') continue;
      vehiclePlacements.push({
        x: ax + 11.35,
        y: 0,
        z,
        rotY: 0,
        kind,
        color: carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
      });
    }
  }

  // Suburban Driveway SUVs, Sedans & Vans in Port Gellhorn / West Leonida!
  for (let i = 0; i < Math.min(95, districtOut.suburbanDriveways.length); i++) {
    const dw = districtOut.suburbanDriveways[i];
    const r = rand();
    const kind: ParkedVehicleKind = r < 0.45 ? 'suv' : r < 0.8 ? 'sedan' : 'van';
    vehiclePlacements.push({
      x: dw.x,
      y: 0.05,
      z: dw.z,
      rotY: dw.rotY,
      kind,
      color: carPaintPalette[Math.floor(rand() * carPaintPalette.length)],
    });
  }

  // Build instanced buffers for all parked vehicles (2 body boxes + 1 glass greenhouse + 4 wheels + 4 lights per vehicle)
  interface BoxEntry {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    color?: THREE.Color;
  }

  const paintBoxes: BoxEntry[] = [];
  const glassBoxes: BoxEntry[] = [];
  const wheelEntries: Array<{ x: number; y: number; z: number; r: number; w: number; rotY: number }> = [];
  const lightBoxes: BoxEntry[] = [];

  const whiteCol = new THREE.Color(0xf8fafc);
  const headCol = new THREE.Color(0xfff4c2);
  const tailCol = new THREE.Color(0xff1744);
  const policeBlue = new THREE.Color(0x00b0ff);
  const busAmber = new THREE.Color(0xffbe0b);

  const localOffset = (vx: number, vz: number, rotY: number, ox: number, oz: number): [number, number] => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    return [vx + ox * cos + oz * sin, vz - ox * sin + oz * cos];
  };

  for (const vp of vehiclePlacements) {
    // Authentic real-world metric vehicle dimensions (critical for 1.88m hero scale!):
    let width = 1.92;
    let length = 4.85;
    let lowerH = 0.72;
    let cabinH = 0.62;
    let cabinLen = 2.45;
    let cabinZ = -0.15;
    let wheelR = 0.36;
    let groundClear = 0.24;

    if (vp.kind === 'muscle') {
      width = 1.98;
      length = 4.96;
      lowerH = 0.70;
      cabinH = 0.50; // Total 1.42m sleek fastback muscle car!
      cabinLen = 2.15;
      cabinZ = -0.28;
      wheelR = 0.37;
      groundClear = 0.22;
    } else if (vp.kind === 'suv') {
      width = 2.08;
      length = 5.12;
      lowerH = 0.86;
      cabinH = 0.70; // 0.30 + 0.86 + 0.70 = 1.86m tall full-size SUV!
      cabinLen = 3.35;
      cabinZ = -0.42;
      wheelR = 0.43;
      groundClear = 0.30;
    } else if (vp.kind === 'van') {
      width = 2.10;
      length = 5.48;
      lowerH = 0.98;
      cabinH = 1.02; // 0.28 + 0.98 + 1.02 = 2.28m tall commercial van!
      cabinLen = 4.35;
      cabinZ = -0.32;
      wheelR = 0.40;
      groundClear = 0.28;
    } else if (vp.kind === 'police') {
      width = 1.95;
      length = 4.98;
      lowerH = 0.74;
      cabinH = 0.60; // + 0.14m lightbar = 1.72m tall cruiser!
      cabinLen = 2.50;
      cabinZ = -0.15;
      wheelR = 0.37;
      groundClear = 0.24;
    } else if (vp.kind === 'bus') {
      width = 2.58;
      length = 11.4;
      lowerH = 1.28;
      cabinH = 1.56; // 0.31 + 1.28 + 1.56 = 3.15m tall city transit / tour coach!
      cabinLen = 11.1;
      cabinZ = 0;
      wheelR = 0.52;
      groundClear = 0.31;
    }

    const lowerCenterY = vp.y + groundClear + lowerH * 0.5;
    const cabinCenterY = vp.y + groundClear + lowerH + cabinH * 0.5;
    const roofCapY = vp.y + groundClear + lowerH + cabinH - 0.06;

    // Lower painted body chassis
    paintBoxes.push({
      x: vp.x,
      y: lowerCenterY,
      z: vp.z,
      w: width,
      h: lowerH,
      d: length,
      rotY: vp.rotY,
      color: vp.color,
    });

    // Upper painted roof cap (white contrast roof on VCPD police cruisers & buses!)
    const [rcx, rcz] = localOffset(vp.x, vp.z, vp.rotY, 0, cabinZ);
    paintBoxes.push({
      x: rcx,
      y: roofCapY,
      z: rcz,
      w: width * 0.86,
      h: 0.16,
      d: cabinLen * 0.94,
      rotY: vp.rotY,
      color: vp.kind === 'police' || vp.kind === 'bus' ? whiteCol : vp.color,
    });

    // Tinted glass greenhouse
    glassBoxes.push({
      x: rcx,
      y: cabinCenterY - 0.04,
      z: rcz,
      w: width * 0.88,
      h: cabinH * 0.88,
      d: cabinLen,
      rotY: vp.rotY,
    });

    // 4 Sculpted Wheels
    const wheelBaseZ = length * 0.32;
    const trackX = width * 0.48;
    for (const sx of [-trackX, trackX]) {
      for (const sz of [-wheelBaseZ, wheelBaseZ]) {
        const [wx, wz] = localOffset(vp.x, vp.z, vp.rotY, sx, sz);
        wheelEntries.push({
          x: wx,
          y: vp.y + wheelR,
          z: wz,
          r: wheelR,
          w: 0.28,
          rotY: vp.rotY,
        });
      }
    }

    // Headlights & Taillights
    for (const lxOff of [-width * 0.34, width * 0.34]) {
      const [hx, hz] = localOffset(vp.x, vp.z, vp.rotY, lxOff, length * 0.5);
      lightBoxes.push({
        x: hx,
        y: vp.y + groundClear + lowerH * 0.62,
        z: hz,
        w: 0.34,
        h: 0.16,
        d: 0.08,
        rotY: vp.rotY,
        color: headCol,
      });
      const [tx, tz] = localOffset(vp.x, vp.z, vp.rotY, lxOff, -length * 0.5);
      lightBoxes.push({
        x: tx,
        y: vp.y + groundClear + lowerH * 0.65,
        z: tz,
        w: 0.38,
        h: 0.16,
        d: 0.08,
        rotY: vp.rotY,
        color: tailCol,
      });
    }

    // VCPD Police Lightbar or Tour Bus Illuminated Route Header!
    if (vp.kind === 'police') {
      const [plx, plz] = localOffset(vp.x, vp.z, vp.rotY, -0.34, cabinZ);
      const [prx, prz] = localOffset(vp.x, vp.z, vp.rotY, 0.34, cabinZ);
      lightBoxes.push({
        x: plx,
        y: roofCapY + 0.14,
        z: plz,
        w: 0.52,
        h: 0.13,
        d: 0.24,
        rotY: vp.rotY,
        color: tailCol,
      });
      lightBoxes.push({
        x: prx,
        y: roofCapY + 0.14,
        z: prz,
        w: 0.52,
        h: 0.13,
        d: 0.24,
        rotY: vp.rotY,
        color: policeBlue,
      });
    } else if (vp.kind === 'bus') {
      const [bhx, bhz] = localOffset(vp.x, vp.z, vp.rotY, 0, length * 0.5);
      lightBoxes.push({
        x: bhx,
        y: roofCapY - 0.18,
        z: bhz,
        w: 1.55,
        h: 0.28,
        d: 0.08,
        rotY: vp.rotY,
        color: busAmber,
      });
    }
  }

  const vehiclePaintInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.78,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
    paintBoxes.length,
  );
  vehiclePaintInst.castShadow = true;
  vehiclePaintInst.receiveShadow = true;
  paintBoxes.forEach((b, idx) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.rotY, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    vehiclePaintInst.setMatrixAt(idx, dummy.matrix);
    if (b.color) vehiclePaintInst.setColorAt(idx, b.color);
  });
  if (vehiclePaintInst.instanceColor) vehiclePaintInst.instanceColor.needsUpdate = true;

  const vehicleGlassInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.88,
      roughness: 0.06,
      clearcoat: 1.0,
    }),
    glassBoxes.length,
  );
  glassBoxes.forEach((b, idx) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.rotY, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    vehicleGlassInst.setMatrixAt(idx, dummy.matrix);
  });

  const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const vehicleWheelInst = new THREE.InstancedMesh(
    wheelGeo,
    new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.75, metalness: 0.22 }),
    wheelEntries.length,
  );
  wheelEntries.forEach((w, idx) => {
    dummy.position.set(w.x, w.y, w.z);
    dummy.rotation.set(0, w.rotY, 0);
    dummy.scale.set(w.w, w.r, w.r);
    dummy.updateMatrix();
    vehicleWheelInst.setMatrixAt(idx, dummy.matrix);
  });

  const vehicleLightInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lightBoxes.length,
  );
  lightBoxes.forEach((lb, idx) => {
    dummy.position.set(lb.x, lb.y, lb.z);
    dummy.rotation.set(0, lb.rotY, 0);
    dummy.scale.set(lb.w, lb.h, lb.d);
    dummy.updateMatrix();
    vehicleLightInst.setMatrixAt(idx, dummy.matrix);
    if (lb.color) vehicleLightInst.setColorAt(idx, lb.color);
  });
  if (vehicleLightInst.instanceColor) vehicleLightInst.instanceColor.needsUpdate = true;

  scene.add(vehiclePaintInst, vehicleGlassInst, vehicleWheelInst, vehicleLightInst);

  // ============================================================================
  // 2. HUMAN-SCALE SIDEWALK FURNITURE, BUS SHELTERS, AWNINGS & LIFEGUARD TOWERS
  // ============================================================================
  const solidProps: BoxEntry[] = []; // Benches, Trash Bins, Hydrants, Bus Shelter Roofs, Storefront Awnings, Lifeguard Cabins!
  const shelterGlassBoxes: BoxEntry[] = [];

  const awningPalette = [
    new THREE.Color(0xff2a85),
    new THREE.Color(0x00b4d8),
    new THREE.Color(0xef4444),
    new THREE.Color(0x10b981),
    new THREE.Color(0xf59e0b),
    new THREE.Color(0x8b5cf6),
  ];
  const benchWoodCol = new THREE.Color(0x8d5b3e);
  const binTealCol = new THREE.Color(0x0f766e);
  const hydrantYellowCol = new THREE.Color(0xfacc15);
  const shelterDarkCol = new THREE.Color(0x1e293b);

  // Storefront Awnings (3.1m height, human-scale!) on Downtown, Ocean Drive Art-Deco, and Little Havana blocks
  for (const sb of districtOut.storefrontAnchorBlocks) {
    const awCol = awningPalette[Math.floor(rand() * awningPalette.length)];
    // West & East sidewalk-facing awnings
    solidProps.push({
      x: sb.x - sb.halfW - 0.9,
      y: 3.1,
      z: sb.z,
      w: 1.85,
      h: 0.42,
      d: sb.halfD * 1.45,
      rotY: 0,
      color: awCol,
    });
    solidProps.push({
      x: sb.x + sb.halfW + 0.9,
      y: 3.1,
      z: sb.z,
      w: 1.85,
      h: 0.42,
      d: sb.halfD * 1.45,
      rotY: 0,
      color: awningPalette[Math.floor(rand() * awningPalette.length)],
    });
  }

  // Transit Bus Shelters (2.55m tall!), Sidewalk Benches (0.82m), Trash Bins (1.08m) & Fire Hydrants (0.82m)
  for (const ax of [-800, -480, -240, -160, -80, 0, 80, 160, 240, 320]) {
    for (let bz = -840; bz <= 840; bz += 80) {
      if (isReservedCorridorBlock(ax, bz)) continue;

      // Fire hydrant near intersection corner (0.82m tall!)
      solidProps.push({
        x: ax + 13.8,
        y: 0.41,
        z: bz + 21,
        w: 0.34,
        h: 0.82,
        d: 0.34,
        rotY: 0,
        color: hydrantYellowCol,
      });

      // Municipal trash bin (1.08m tall!) + wooden sidewalk bench (0.82m tall!)
      solidProps.push({
        x: ax - 14.3,
        y: 0.54,
        z: bz - 16,
        w: 0.56,
        h: 1.08,
        d: 0.56,
        rotY: 0,
        color: binTealCol,
      });
      solidProps.push({
        x: ax - 16.4,
        y: 0.42,
        z: bz,
        w: 0.65,
        h: 0.84,
        d: 1.95,
        rotY: 0,
        color: benchWoodCol,
      });

      // Illuminated 2.55m Glass Transit Bus Shelter every ~160m (including right at x = -14.8, z = 20 near spawn!)
      if (Math.abs(bz % 160) === 40 || (ax === 0 && bz === 40)) {
        const sx = ax - 15.2;
        const sz = bz - 18;
        // Shelter roof canopy at 2.55m
        solidProps.push({
          x: sx,
          y: 2.52,
          z: sz,
          w: 1.65,
          h: 0.14,
          d: 4.3,
          rotY: 0,
          color: shelterDarkCol,
        });
        // Shelter rear pillars + bench inside
        solidProps.push({
          x: sx - 0.68,
          y: 1.26,
          z: sz - 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx - 0.68,
          y: 1.26,
          z: sz + 2.0,
          w: 0.14,
          h: 2.52,
          d: 0.14,
          rotY: 0,
          color: shelterDarkCol,
        });
        solidProps.push({
          x: sx - 0.35,
          y: 0.44,
          z: sz,
          w: 0.52,
          h: 0.48,
          d: 2.6,
          rotY: 0,
          color: benchWoodCol,
        });
        // Tinted glass back wall
        shelterGlassBoxes.push({
          x: sx - 0.68,
          y: 1.32,
          z: sz,
          w: 0.08,
          h: 2.25,
          d: 3.9,
          rotY: 0,
        });
      }
    }
  }

  // Iconic GTA 6 Trailer Colorful Wooden Vice Beach Lifeguard Towers on the Sand!
  const lifeguardColors = [
    new THREE.Color(0xff4d94), // Hot Flamingo Pink
    new THREE.Color(0x00e5ff), // Miami Turquoise
    new THREE.Color(0xffbe0b), // Sunshine Mango
    new THREE.Color(0xa855f7), // Orchid Purple
    new THREE.Color(0x38b000), // Key Lime
    new THREE.Color(0xfb5607), // Coral Tangerine
  ];
  const timberCol = new THREE.Color(0xa47551);

  const addLifeguardTower = (lx: number, lz: number, col: THREE.Color) => {
    // Timber stilt base & observation deck at y = 1.75m
    solidProps.push({ x: lx, y: 0.88, z: lz, w: 2.8, h: 1.75, d: 2.8, rotY: 0.12, color: timberCol });
    solidProps.push({ x: lx, y: 1.82, z: lz, w: 3.8, h: 0.18, d: 3.8, rotY: 0.12, color: timberCol });
    // Pastel wooden lifeguard cabin (y = 1.9m -> 4.05m) + overhanging sun roof!
    solidProps.push({ x: lx, y: 2.98, z: lz, w: 2.75, h: 2.15, d: 2.75, rotY: 0.12, color: col });
    solidProps.push({ x: lx, y: 4.22, z: lz, w: 3.95, h: 0.36, d: 3.95, rotY: 0.12, color: whiteCol });
    // Sloped wooden beach entry ramp
    solidProps.push({ x: lx - 2.3, y: 0.9, z: lz, w: 2.4, h: 0.2, d: 1.2, rotY: 0.12, color: timberCol });
  };

  let lgCount = 0;
  for (let lz = -1680; lz <= 480; lz += 135) {
    addLifeguardTower(398, lz, lifeguardColors[lgCount++ % lifeguardColors.length]);
  }
  for (let lz = -1200; lz <= 1080; lz += 210) {
    addLifeguardTower(2428, lz, lifeguardColors[lgCount++ % lifeguardColors.length]);
  }

  const solidPropInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.12 }),
    solidProps.length,
  );
  solidPropInst.castShadow = true;
  solidPropInst.receiveShadow = true;
  solidProps.forEach((sp, idx) => {
    dummy.position.set(sp.x, sp.y, sp.z);
    dummy.rotation.set(0, sp.rotY, 0);
    dummy.scale.set(sp.w, sp.h, sp.d);
    dummy.updateMatrix();
    solidPropInst.setMatrixAt(idx, dummy.matrix);
    if (sp.color) solidPropInst.setColorAt(idx, sp.color);
  });
  if (solidPropInst.instanceColor) solidPropInst.instanceColor.needsUpdate = true;
  scene.add(solidPropInst);

  if (shelterGlassBoxes.length > 0) {
    const shelterGlassInst = new THREE.InstancedMesh(
      unitBox,
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.08,
        metalness: 0.15,
        transparent: true,
        opacity: 0.42,
      }),
      shelterGlassBoxes.length,
    );
    shelterGlassBoxes.forEach((gb, idx) => {
      dummy.position.set(gb.x, gb.y, gb.z);
      dummy.rotation.set(0, gb.rotY, 0);
      dummy.scale.set(gb.w, gb.h, gb.d);
      dummy.updateMatrix();
      shelterGlassInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(shelterGlassInst);
  }

  // Sidewalk Café Patio Umbrellas (Ocean Drive & Calle Ocho) + Vice Beach Umbrellas!
  const umbrellaSpots: Array<[number, number, number, THREE.Color]> = [];
  const umbColors = [
    new THREE.Color(0xff2a85),
    new THREE.Color(0x00f5d4),
    new THREE.Color(0xffbe0b),
    new THREE.Color(0x3a86ff),
    new THREE.Color(0xfb5607),
    new THREE.Color(0xffffff),
  ];

  // Beach umbrellas on South/North Vice Beach & East Beach
  for (let u = 0; u < 180; u++) {
    const bz = -1640 + u * 12.2;
    if (bz > 520 && bz < 1200) continue;
    umbrellaSpots.push([372 + (u % 3) * 14, 2.25, bz, umbColors[u % umbColors.length]]);
  }
  for (let u = 0; u < 80; u++) {
    umbrellaSpots.push([2408 + (u % 2) * 14, 2.25, -1200 + u * 30, umbColors[u % umbColors.length]]);
  }
  // Ocean Drive & Downtown sidewalk café patio umbrellas (2.35m human scale!)
  for (let cz = -960; cz <= 480; cz += 28) {
    if (Math.abs(cz % 80) < 16) continue;
    umbrellaSpots.push([299.5, 2.35, cz, umbColors[Math.abs(cz) % umbColors.length]]);
    if (Math.abs(cz) <= 360) {
      umbrellaSpots.push([18.2, 2.35, cz, umbColors[(Math.abs(cz) + 2) % umbColors.length]]);
    }
  }

  const umbInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.05, 0.82, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.52 }),
    umbrellaSpots.length,
  );
  const tablePoleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.55, 0.42, 0.78, 8),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 }),
    umbrellaSpots.length,
  );
  umbrellaSpots.forEach(([ux, uy, uz, uCol], idx) => {
    dummy.position.set(ux, uy, uz);
    dummy.rotation.set(0.05, idx * 0.7, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    umbInst.setMatrixAt(idx, dummy.matrix);
    umbInst.setColorAt(idx, uCol);

    dummy.position.set(ux, 0.4, uz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tablePoleInst.setMatrixAt(idx, dummy.matrix);
  });
  if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
  scene.add(umbInst, tablePoleInst);

  // ============================================================================
  // 3. ARCHED 10-FROND TROPICAL ROYAL & COCONUT PALMS ACROSS ALL DISTRICTS
  // ============================================================================
  const palmCoords: Array<[number, number, number, number]> = []; // x, y, z, scale

  // Urban avenue sidewalks
  for (const ax of [-1440, -1280, -800, -640, -480, -320, -240, -160, -80, 0, 80, 160, 240, 320]) {
    const zSpan = Math.abs(ax) <= 320 ? 1360 : 880;
    const step = Math.abs(ax) <= 320 ? 28 : 48;
    for (let z = -zSpan; z <= zSpan; z += step) {
      if (Math.abs(z % 80) < 16) continue;
      if (isReservedCorridorBlock(ax, z)) continue;
      palmCoords.push([ax - 15.2, 0, z, 0.92 + rand() * 0.28]);
      palmCoords.push([ax + 15.2, 0, z, 0.92 + rand() * 0.28]);
    }
  }
  // Ocean Drive Boardwalk & South/North Beach Coconut Palm Clusters
  for (let z = -2200; z <= 1880; z += 22) {
    if (z > 540 && z < 1180) continue;
    palmCoords.push([338, 0.2, z, 1.08 + rand() * 0.3]);
    palmCoords.push([356, 0.05, z + 10, 0.98 + rand() * 0.32]);
  }
  // Star Island, East Atlantic Beach, Grassrivers Hammocks & Leonida Keys Palms!
  for (let z = -800; z <= 800; z += 36) {
    palmCoords.push([812, 0, z, 1.05 + rand() * 0.25]);
    palmCoords.push([1508, 0, z, 1.05 + rand() * 0.25]);
  }
  for (let z = -1480; z <= 1280; z += 38) {
    palmCoords.push([2382, 0.15, z, 1.05 + rand() * 0.28]);
  }
  for (let kx = -320; kx <= 480; kx += 48) {
    for (let kz = 2740; kz <= 3340; kz += 52) {
      if (Math.abs(kx - 80) < 22) continue;
      palmCoords.push([kx + (rand() - 0.5) * 14, 0, kz + (rand() - 0.5) * 14, 0.95 + rand() * 0.35]);
    }
  }

  const palmTrunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.15, 0.33, 8.8, 9),
    new THREE.MeshStandardMaterial({ color: 0x664a36, roughness: 0.86 }),
    palmCoords.length,
  );
  palmTrunkInst.castShadow = true;

  const palmCanopyInst = new THREE.InstancedMesh(
    buildPalmCanopyGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0x228249,
      roughness: 0.48,
      side: THREE.DoubleSide,
    }),
    palmCoords.length,
  );
  palmCanopyInst.castShadow = true;

  palmCoords.forEach(([px, py, pz, sc], idx) => {
    const lean = (idx % 2 === 0 ? 1 : -1) * 0.055;
    dummy.position.set(px, py + 4.4 * sc, pz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, idx * 1.1, lean);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(px - Math.sin(lean) * 4.2 * sc, py + 8.72 * sc, pz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, idx * 0.85, 0);
    dummy.updateMatrix();
    palmCanopyInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(palmTrunkInst, palmCanopyInst);

  // ============================================================================
  // 4. STREETLAMPS, TRAFFIC SIGNAL GANTRIES & WET-STREET LIGHT-POOL REFLECTIONS
  // ============================================================================
  interface LampPlacement {
    x: number;
    y: number;
    z: number;
    dir: number;
    hasTrafficSignal: boolean;
    poolColor: THREE.Color;
  }
  const lamps: LampPlacement[] = [];
  const warmSodium = new THREE.Color(0xffb86b);
  const vicePinkPool = new THREE.Color(0xff2a85);
  const viceCyanPool = new THREE.Color(0x00f5d4);

  // Urban avenue intersections
  for (const ax of TRAFFIC_AVENUES_X) {
    if (ax < -1600) continue;
    for (const az of TRAFFIC_AVENUES_Z) {
      if (Math.abs(az) > 1280) continue;
      if (Math.abs(ax) > 480 && (Math.abs(ax % 160) > 1 || Math.abs(az % 160) > 1)) continue;
      const isOcean = ax >= 240;
      lamps.push({
        x: ax + 14.2,
        y: 0,
        z: az + 14.2,
        dir: -1,
        hasTrafficSignal: Math.abs(ax) <= 320 && Math.abs(az) <= 640,
        poolColor: isOcean ? vicePinkPool : warmSodium,
      });
      lamps.push({
        x: ax - 14.2,
        y: 0,
        z: az - 14.2,
        dir: 1,
        hasTrafficSignal: false,
        poolColor: isOcean ? viceCyanPool : warmSodium,
      });
    }
  }

  // Elevated I-395 Skyway, I-95 Expressway & Bay Causeway highway light poles!
  for (let hx = 380; hx <= 1740; hx += 85) {
    lamps.push({
      x: hx,
      y: getGroundHeightAt(hx, 360, 50),
      z: 360 + 12.6,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: warmSodium,
    });
    lamps.push({
      x: hx,
      y: getGroundHeightAt(hx, 0, 50),
      z: 14.0,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: viceCyanPool,
    });
  }
  for (let hz = -2100; hz <= 1700; hz += 110) {
    lamps.push({
      x: -1080 + 11.6,
      y: getGroundHeightAt(-1080, hz, 50),
      z: hz,
      dir: -1,
      hasTrafficSignal: false,
      poolColor: warmSodium,
    });
  }

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x33394d,
    metalness: 0.88,
    roughness: 0.22,
  });
  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.15, 7.6, 8),
    poleMat,
    lamps.length,
  );
  const armInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(4.4, 0.14, 0.14),
    poleMat,
    lamps.length,
  );

  // Bulbs + 3-aspect Red/Amber/Green traffic lights packed into 1 emissive InstancedMesh!
  const sigCount = lamps.filter((l) => l.hasTrafficSignal).length;
  const emissiveBulbInst = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lamps.length + sigCount * 3,
  );

  // Wet-street specular light pools beneath lamps!
  const poolGeo = new THREE.PlaneGeometry(15, 15);
  poolGeo.rotateX(-Math.PI / 2);
  const lightPoolInst = new THREE.InstancedMesh(
    poolGeo,
    createLightPoolDecalMaterial(),
    lamps.length,
  );

  let bulbIdx = 0;
  const bulbWarm = new THREE.Color(0xffe8b0);
  const sigRed = new THREE.Color(0xff1744);
  const sigAmb = new THREE.Color(0xffbe0b);
  const sigGrn = new THREE.Color(0x00ff88);

  lamps.forEach((lp, i) => {
    dummy.position.set(lp.x, lp.y + 3.8, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + lp.dir * 2.1, lp.y + 7.45, lp.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + lp.dir * 3.8, lp.y + 7.34, lp.z);
    dummy.scale.set(0.92, 0.14, 0.36);
    dummy.updateMatrix();
    emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
    emissiveBulbInst.setColorAt(bulbIdx, bulbWarm);
    bulbIdx++;

    if (lp.hasTrafficSignal) {
      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 7.12, lp.z);
      dummy.scale.set(0.24, 0.24, 0.24);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, i % 3 === 0 ? sigRed : sigGrn);
      bulbIdx++;

      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 6.82, lp.z);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, sigAmb);
      bulbIdx++;

      dummy.position.set(lp.x + lp.dir * 2.7, lp.y + 6.52, lp.z);
      dummy.updateMatrix();
      emissiveBulbInst.setMatrixAt(bulbIdx, dummy.matrix);
      emissiveBulbInst.setColorAt(bulbIdx, i % 3 === 0 ? sigGrn : sigRed);
      bulbIdx++;
    }

    dummy.position.set(lp.x + lp.dir * 3.2, lp.y + 0.06, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lightPoolInst.setMatrixAt(i, dummy.matrix);
    lightPoolInst.setColorAt(i, lp.poolColor);
  });
  if (emissiveBulbInst.instanceColor) emissiveBulbInst.instanceColor.needsUpdate = true;
  if (lightPoolInst.instanceColor) lightPoolInst.instanceColor.needsUpdate = true;
  scene.add(poleInst, armInst, emissiveBulbInst, lightPoolInst);

  // ============================================================================
  // 5. NEON STOREFRONTS & BILLBOARDS (INSTANCED PER SIGN VARIANT)
  // ============================================================================
  const signDefs = [
    createNeonSignMaterial('OCEAN VIEW HOTEL', '#00f5d4', '#ff2a85'),
    createNeonSignMaterial('CLUB BABYLON', '#ff2a85', '#ffffff'),
    createNeonSignMaterial('JACK OF HEARTS', '#ffb703', '#ff2a85'),
    createNeonSignMaterial('VICE BEACH LOUNGE', '#00bbff', '#ffd166'),
    createNeonSignMaterial('CALLE OCHO CAFE', '#10b981', '#fde047'),
    createNeonSignMaterial('LEONIDA ARCADE', '#a855f7', '#00f5d4'),
  ];

  const signBuckets: Array<Array<[number, number, number, number]>> = signDefs.map(() => []);
  let sCounter = 0;
  for (const sb of districtOut.storefrontAnchorBlocks) {
    signBuckets[sCounter % signDefs.length].push([
      sb.x - sb.halfW - 0.35,
      5.8,
      sb.z,
      -Math.PI / 2,
    ]);
    signBuckets[(sCounter + 1) % signDefs.length].push([
      sb.x,
      5.8,
      sb.z - sb.halfD - 0.35,
      Math.PI,
    ]);
    sCounter++;
  }

  const signGeo = new THREE.PlaneGeometry(11.5, 2.85);
  signBuckets.forEach((list, sIdx) => {
    if (list.length === 0) return;
    const sInst = new THREE.InstancedMesh(signGeo, signDefs[sIdx], list.length);
    list.forEach(([sx, sy, sz, ry], k) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sInst.setMatrixAt(k, dummy.matrix);
    });
    scene.add(sInst);
  });

  // High-impact Vice Hero Rooftop & Highway Billboards (1 InstancedMesh!)
  const bbTex = texLoader.load('/assets/characters/vice_hero_banner.jpg');
  bbTex.colorSpace = THREE.SRGBColorSpace;
  bbTex.anisotropy = 16;
  const bbMat = new THREE.MeshBasicMaterial({ map: bbTex, side: THREE.DoubleSide });
  const bbLocations: Array<[number, number, number, number]> = [
    [-40, 22, -21.2, Math.PI],
    [40, 22, -21.2, Math.PI],
    [40, 22, 21.2, 0],
    [-40, 22, 21.2, 0],
    [280, 24, -120, -Math.PI / 2],
    [280, 24, 120, -Math.PI / 2],
    [-1062, 24, -320, Math.PI / 2],
    [-1062, 24, 320, Math.PI / 2],
    [420, 24, 382, Math.PI],
  ];
  const bbInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(18.5, 10.4), bbMat, bbLocations.length);
  bbLocations.forEach(([bx, by, bz, ry], idx) => {
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bbInst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(bbInst);

  // ============================================================================
  // 6. TOWERING GTA 6 CUMULONIMBUS CLOUD TOWERS + MULTI-ALTITUDE SUNSET DECK (1 DRAW CALL!)
  // ============================================================================
  const cloudGroup = new THREE.Group();
  interface CloudPuff {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    color: THREE.Color;
  }
  const clouds: CloudPuff[] = [];

  const cloudBaseLavender = new THREE.Color(0xb87aa8); // Humid twilight lavender-rose underside
  const cloudMidCoral = new THREE.Color(0xffb5a0);     // Warm GTA 6 peach-coral mid-belly
  const cloudTopGold = new THREE.Color(0xffe6bd);      // Sunlit golden-cream anvil crown!

  // 16 Towering Tropical Cumulonimbus Thunderhead Supercells around the Florida horizon!
  for (let t = 0; t < 16; t++) {
    const ang = (t / 16) * Math.PI * 2 + 0.18;
    const dist = 3400 + (t % 3) * 1150;
    const baseCX = Math.cos(ang) * dist;
    const baseCZ = Math.sin(ang) * dist;

    // Stack 11 vertical billowing puffs from y = 420m up to 2,350m with spreading anvil top!
    for (let layer = 0; layer < 11; layer++) {
      const frac = layer / 10;
      const py = 430 + frac * 1920;
      const anvilSpread = frac > 0.78 ? 1.0 + (frac - 0.78) * 3.2 : 1.0 - frac * 0.18;
      const baseW = (440 + rand() * 210) * anvilSpread;
      const baseH = 260 + rand() * 130;
      const col = new THREE.Color().copy(
        frac < 0.35
          ? cloudBaseLavender
          : frac < 0.72
            ? cloudMidCoral
            : cloudTopGold,
      );

      clouds.push({
        x: baseCX + (rand() - 0.5) * 260,
        y: py,
        z: baseCZ + (rand() - 0.5) * 260,
        sx: baseW,
        sy: baseH,
        color: col,
      });
    }
  }

  // 280 Multi-altitude scattered fair-weather sunset cumulus & stratocumulus puffs overhead
  for (let c = 0; c < 280; c++) {
    const altBand = c % 3;
    const cy = altBand === 0 ? 410 + rand() * 220 : altBand === 1 ? 680 + rand() * 340 : 1120 + rand() * 520;
    const sc = 210 + rand() * 380;
    const col = altBand === 0 ? cloudBaseLavender : altBand === 1 ? cloudMidCoral : cloudTopGold;
    clouds.push({
      x: (rand() - 0.5) * 11500,
      y: cy,
      z: (rand() - 0.5) * 11500,
      sx: sc * 1.85,
      sy: sc * 0.72,
      color: col,
    });
  }

  const cloudInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    createBillboardCloudMaterial(),
    clouds.length,
  );
  cloudInst.frustumCulled = false;
  clouds.forEach((cp, idx) => {
    dummy.position.set(cp.x, cp.y, cp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cp.sx, cp.sy, 1);
    dummy.updateMatrix();
    cloudInst.setMatrixAt(idx, dummy.matrix);
    cloudInst.setColorAt(idx, cp.color);
  });
  if (cloudInst.instanceColor) cloudInst.instanceColor.needsUpdate = true;
  cloudGroup.add(cloudInst);
  scene.add(cloudGroup);

  return cloudGroup;
}
