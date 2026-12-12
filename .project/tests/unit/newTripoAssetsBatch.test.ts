import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  animateHumanLocomotion,
  buildRealisticCivilian,
} from '../../../src/engine/imageCharacterForge';
import {
  animateTripoZombie,
  buildTripoZombie,
} from '../../../src/engine/zombieForge';
import {
  spawnTripoWorldVehicle,
  TRIPO_VEHICLE_SPECS,
  type TripoVehiclePresetKey,
} from '../../../src/engine/world/tripoVehicles';
import {
  isTripoReservedBuildingBlock,
  spawnTripoArchitecturalBuildings,
  TRIPO_BUILDING_PLOTS,
} from '../../../src/engine/world/tripoBuildings';
import { getCustomNeighborhoodBlockInfo } from '../../../src/engine/world/neighborhoodsAndGates';
import { isCityParkBlock, isReservedCorridorBlock } from '../../../src/engine/world/worldLayout';
import type { LoadedGameGLBs } from '../../../src/engine/glbAssetLoader';
import type { BuildingCollider } from '../../../src/engine/viceCityWorld';

function loadFloat32GlbMesh(relFile: string): GLTF {
  const buf = fs.readFileSync(path.resolve(process.cwd(), relFile));
  const jl = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const binOff = 20 + jl + 8;
  const prim = gltf.meshes[0].primitives[0];
  const posAcc = gltf.accessors[prim.attributes.POSITION];
  const posBv = gltf.bufferViews[posAcc.bufferView];
  const posBase = binOff + (posBv.byteOffset || 0) + (posAcc.byteOffset || 0);
  const posStride = posBv.byteStride || 12;
  const positions = new Float32Array(posAcc.count * 3);
  for (let i = 0; i < posAcc.count; i++) {
    const off = posBase + i * posStride;
    positions[i * 3] = buf.readFloatLE(off);
    positions[i * 3 + 1] = buf.readFloatLE(off + 4);
    positions[i * 3 + 2] = buf.readFloatLE(off + 8);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: (gltf.images?.length ?? 0) > 0 ? new THREE.Texture() : null,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const scene = new THREE.Group();
  scene.add(mesh);
  return { scene } as unknown as GLTF;
}

function loadRiggedGlbHierarchy(relFile: string): GLTF {
  const buf = fs.readFileSync(path.resolve(process.cwd(), relFile));
  const jl = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const binOff = 20 + jl + 8;

  const jointSet = new Set<number>(gltf.skins?.[0]?.joints ?? []);
  const nodes: THREE.Object3D[] = gltf.nodes.map((n: Record<string, unknown>, idx: number) => {
    const obj = jointSet.has(idx) ? new THREE.Bone() : new THREE.Object3D();
    obj.name = (n.name as string) || '';
    if (Array.isArray(n.translation)) obj.position.fromArray(n.translation as number[]);
    if (Array.isArray(n.rotation)) obj.quaternion.fromArray(n.rotation as number[]);
    if (Array.isArray(n.scale)) obj.scale.fromArray(n.scale as number[]);
    return obj;
  });
  gltf.nodes.forEach((n: Record<string, unknown>, idx: number) => {
    if (Array.isArray(n.children)) {
      for (const c of n.children as number[]) nodes[idx].add(nodes[c]);
    }
  });

  const scene = new THREE.Group();
  const rootIndices: number[] = gltf.scenes?.[0]?.nodes ?? [];
  for (const ri of rootIndices) scene.add(nodes[ri]);
  scene.updateMatrixWorld(true);

  const prim = gltf.meshes[0].primitives[0];
  const posAcc = gltf.accessors[prim.attributes.POSITION];
  const posBv = gltf.bufferViews[posAcc.bufferView];
  const posBase = binOff + (posBv.byteOffset || 0) + (posAcc.byteOffset || 0);
  const posStride = posBv.byteStride || 12;
  const positions = new Float32Array(posAcc.count * 3);
  for (let i = 0; i < posAcc.count; i++) {
    const off = posBase + i * posStride;
    positions[i * 3] = buf.readFloatLE(off);
    positions[i * 3 + 1] = buf.readFloatLE(off + 4);
    positions[i * 3 + 2] = buf.readFloatLE(off + 8);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const skinIdx = new Uint16Array(posAcc.count * 4);
  const skinWt = new Float32Array(posAcc.count * 4);
  for (let i = 0; i < posAcc.count; i++) skinWt[i * 4] = 1;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWt, 4));

  const joints: THREE.Bone[] = (gltf.skins[0].joints as number[]).map((ji) => nodes[ji] as THREE.Bone);
  const skeleton = new THREE.Skeleton(joints);
  skeleton.calculateInverses();

  const skinned = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  const meshNodeIdx = gltf.nodes.findIndex((n: Record<string, unknown>) => n.mesh !== undefined);
  const parent = meshNodeIdx >= 0 && nodes[meshNodeIdx].parent ? nodes[meshNodeIdx].parent! : scene;
  parent.add(skinned);
  skinned.bind(skeleton, scene.matrixWorld);

  return { scene } as unknown as GLTF;
}

function makeReadyPlayerMock(): GLTF {
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  const mk = (name: string, parent: THREE.Object3D, x: number, y: number, z: number, rz = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (rz) b.rotation.z = rz;
    parent.add(b);
    bones.push(b);
    return b;
  };
  const hips = mk('Hips', root, 0, 1.019, 0.01);
  const sp = mk('Spine', hips, 0, 0.099, 0.003);
  const sp1 = mk('Spine1', sp, 0, 0.129, -0.013);
  const sp2 = mk('Spine2', sp1, 0, 0.12, -0.021);
  const nk = mk('Neck', sp2, 0, 0.156, -0.012);
  mk('Head', nk, 0, 0.115, 0.041);
  const ls = mk('LeftShoulder', sp2, 0.047, 0.141, -0.017, -1.42);
  const la = mk('LeftArm', ls, 0, 0.119, 0, -0.58);
  const lf = mk('LeftForeArm', la, 0, 0.285, 0, -0.06);
  mk('LeftHand', lf, 0, 0.252, 0.03);
  const rs = mk('RightShoulder', sp2, -0.047, 0.141, -0.017, 1.42);
  const ra = mk('RightArm', rs, 0, 0.119, 0, 0.58);
  const rf = mk('RightForeArm', ra, 0, 0.285, 0, 0.06);
  mk('RightHand', rf, 0, 0.252, 0.03);
  const lu = mk('LeftUpLeg', hips, 0.095, 0.005, -0.003, Math.PI + 0.06);
  const ll = mk('LeftLeg', lu, 0, 0.458, 0);
  mk('LeftFoot', ll, 0, 0.442, 0);
  const ru = mk('RightUpLeg', hips, -0.095, 0.005, -0.003, Math.PI - 0.06);
  const rl = mk('RightLeg', ru, 0, 0.458, 0);
  mk('RightFoot', rl, 0, 0.442, 0);

  const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(geo.attributes.position.count * 4), 4));
  const wt = new Float32Array(geo.attributes.position.count * 4);
  for (let i = 0; i < geo.attributes.position.count; i++) wt[i * 4] = 1;
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wt, 4));
  root.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(bones);
  skel.calculateInverses();
  const m = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  m.name = 'Wolf3D_Head';
  m.bind(skel, root.matrixWorld);
  root.add(m);
  return { scene: root } as unknown as GLTF;
}

describe('Batch 2 & 3 Tripo3D SWAT officers, zombies, vehicles, glass skyscrapers, and restaurants', () => {
  it('calibrates native 78-joint swat_officer_rigged.glb and carbine-ready swat_officer_carbine_tripo.glb cleanly', () => {
    const rpm = makeReadyPlayerMock();
    const riggedSwatGltf = loadRiggedGlbHierarchy('public/assets/models/swat_officer_rigged.glb');
    const carbineSwatGltf = loadFloat32GlbMesh('public/assets/models/swat_officer_carbine_tripo.glb');

    const riggedSwat = buildRealisticCivilian(riggedSwatGltf, 7, null, undefined, true);
    expect(riggedSwat.bones.hips).toBeDefined();
    expect(riggedSwat.bones.leftArm).toBeDefined();
    expect(riggedSwat.bones.leftHand).toBeDefined();
    expect(riggedSwat.bones.leftUpLeg).toBeDefined();
    expect(riggedSwat.bones.leftEye).toBeDefined();
    // 3D service pistol mounted in LeftHand
    expect(riggedSwat.bones.leftHand!.bone.children.length).toBeGreaterThan(0);

    animateHumanLocomotion(riggedSwat.bones, 0.4, 0.55, false, 1.0, 0, 0, { leftArmAim: 1 });
    riggedSwat.root.updateMatrixWorld(true);
    const handPos = riggedSwat.bones.leftHand!.bone.getWorldPosition(new THREE.Vector3());
    const headPos = riggedSwat.bones.head!.bone.getWorldPosition(new THREE.Vector3());
    expect(headPos.y).toBeGreaterThan(1.5);
    expect(handPos.z).toBeGreaterThan(0.28);

    // Carbine SWAT keeps chest carbine solid without mounting a duplicate pistol
    const carbineSwat = buildRealisticCivilian(rpm, 8, carbineSwatGltf, undefined, true, 'carbine_ready');
    expect(carbineSwat.bones.leftHand!.bone.children.length).toBe(0);
    animateHumanLocomotion(carbineSwat.bones, 0.8, 0.72, true, 1.2, 0.15, 0);
    carbineSwat.root.updateMatrixWorld(true);
    const lFoot = carbineSwat.bones.leftFoot!.bone.getWorldPosition(new THREE.Vector3());
    const rFoot = carbineSwat.bones.rightFoot!.bone.getWorldPosition(new THREE.Vector3());
    expect(Number.isFinite(lFoot.z)).toBe(true);
    expect(Number.isFinite(rFoot.z)).toBe(true);
  });

  it('auto-skins zombie_shambler_tripo.glb and zombie_stalker_tripo.glb onto 17-bone rigs with smooth additive gait', () => {
    const shamblerGltf = loadFloat32GlbMesh('public/assets/models/zombie_shambler_tripo.glb');
    const stalkerGltf = loadFloat32GlbMesh('public/assets/models/zombie_stalker_tripo.glb');

    const shambler = buildTripoZombie(shamblerGltf, 'sprinter', 'shambler');
    const stalker = buildTripoZombie(stalkerGltf, 'leaper', 'stalker');
    expect(shambler).not.toBeNull();
    expect(stalker).not.toBeNull();

    for (const rig of [shambler!, stalker!]) {
      animateTripoZombie(rig, {
        phase: 1.1,
        speedRatio: 0.82,
        seedId: 5,
        time: 2.4,
        clawProgress: 0.35,
        clawVariant: 1,
        isLeaping: false,
        isRagdolling: false,
        headTrackYaw: 0.3,
        turnBank: 0.25,
        hungerReach: 0.6,
      });
      rig.root.updateMatrixWorld(true);
      expect(Number.isFinite(rig.tripo.bones.head.rotation.y)).toBe(true);
      expect(Math.abs(rig.tripo.bones.lThigh.rotation.x)).toBeGreaterThan(0.05);
    }
  });

  it('spawns all 7 new Tripo3D vehicles aligned along +Z, grounded at Y=0, with accurate physics bodies', () => {
    const rpm = makeReadyPlayerMock();
    const vehicleFiles: Record<TripoVehiclePresetKey, string> = {
      swat_cruiser: 'public/assets/models/swat_police_vehicle_tripo.glb',
      blue_city_bus: 'public/assets/models/blue_city_bus_tripo.glb',
      rock_tour_bus: 'public/assets/models/rock_tour_bus_tripo.glb',
      mercedes_suv: 'public/assets/models/mercedes_suv_tripo.glb',
      black_suv: 'public/assets/models/black_suv_tripo.glb',
      tofas_kartal: 'public/assets/models/tofas_kartal_tripo.glb',
      hyundai_i10: 'public/assets/models/hyundai_i10_tripo.glb',
    };

    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();

    (Object.keys(vehicleFiles) as TripoVehiclePresetKey[]).forEach((key, idx) => {
      const gltf = loadFloat32GlbMesh(vehicleFiles[key]);
      const v = spawnTripoWorldVehicle(
        200 + idx,
        key,
        gltf,
        rpm,
        0,
        idx * 25,
        'z',
        0,
        1,
        scene,
        physicsWorld,
        true,
      );
      v.mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(v.mesh);
      const lenZ = box.max.z - box.min.z;
      const widthX = box.max.x - box.min.x;

      expect(Math.abs(lenZ - TRIPO_VEHICLE_SPECS[key].targetLengthM * 1.06)).toBeLessThan(0.25);
      expect(lenZ).toBeGreaterThan(widthX * 1.65);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(v.body.mass).toBe(TRIPO_VEHICLE_SPECS[key].massKg);
      if (key === 'swat_cruiser') {
        expect(v.policeStrobe?.left).toBeDefined();
        expect(v.policeStrobe?.right).toBeDefined();
      }
    });
  });

  it('places all 15 modern glass building & restaurant plots on conflict-free city blocks with colliders', () => {
    for (const plot of TRIPO_BUILDING_PLOTS) {
      expect(Math.abs(plot.bx % 80)).toBe(40);
      expect(Math.abs(plot.bz % 80)).toBe(40);
      expect(isCityParkBlock(plot.bx, plot.bz)).toBe(false);
      expect(isReservedCorridorBlock(plot.bx, plot.bz)).toBe(false);
      expect(isTripoReservedBuildingBlock(plot.bx, plot.bz)).toBe(true);
      expect(getCustomNeighborhoodBlockInfo(plot.bx, plot.bz).kind).toBe('tripo_building');
    }

    const glassBuildings = Array.from({ length: 9 }, (_, i) =>
      loadFloat32GlbMesh(`public/assets/models/glass_building_${i}.glb`),
    );
    const pizza = loadFloat32GlbMesh('public/assets/models/pizza_restaurant_tripo.glb');
    const lodge1 = loadFloat32GlbMesh('public/assets/models/lodge_restaurant_1_tripo.glb');
    const lodge2 = loadFloat32GlbMesh('public/assets/models/lodge_restaurant_2_tripo.glb');

    const mockGlbs = {
      glassBuildings,
      pizzaRestaurantTripo: pizza,
      lodgeRestaurant1Tripo: lodge1,
      lodgeRestaurant2Tripo: lodge2,
    } as unknown as LoadedGameGLBs;

    const scene = new THREE.Scene();
    const physicsWorld = new CANNON.World();
    const colliders: BuildingCollider[] = [];

    const spawned = spawnTripoArchitecturalBuildings(
      mockGlbs,
      scene,
      physicsWorld,
      () => 0,
      (c) => colliders.push(c),
    );
    expect(spawned.length).toBe(TRIPO_BUILDING_PLOTS.length);
    expect(colliders.length).toBe(TRIPO_BUILDING_PLOTS.length);
    expect(physicsWorld.bodies.length).toBe(TRIPO_BUILDING_PLOTS.length);

    // Every building collider stays strictly inside its 42m x 42m block pad (never touching road lanes at +-27m..40m)
    colliders.forEach((c, i) => {
      const plot = TRIPO_BUILDING_PLOTS[i];
      expect(c.maxX - plot.bx).toBeLessThan(20);
      expect(plot.bx - c.minX).toBeLessThan(20);
      expect(c.maxZ - plot.bz).toBeLessThan(20);
      expect(plot.bz - c.minZ).toBeLessThan(20);
      expect(c.roofY).toBeGreaterThan(8);
    });
  });
});
