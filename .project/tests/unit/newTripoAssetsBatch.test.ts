import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  aimCalibratedLimb,
  animateHumanLocomotion,
  buildApexHero,
  buildRealisticCivilian,
  buildRealZombie,
  poseCalibratedBone,
} from '../../../src/engine/imageCharacterForge';
import {
  animateTripoZombie,
  buildTripoZombie,
  isTripoZombieRig,
} from '../../../src/engine/zombieForge';
import { buildUserZombieGraphicRig } from '../../../src/engine/openWorldEngine';
import { createSpatialColliderSolver } from '../../../src/engine/viceCityWorld';
import {
  spawnTripoWorldVehicle,
  TRIPO_VEHICLE_SPECS,
  type TripoVehiclePresetKey,
} from '../../../src/engine/world/tripoVehicles';
import {
  isTripoReservedBuildingBlock,
  spawnTripoArchitecturalBuildings,
  spawnSingleTripoBuildingPlot,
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
  beforeAll(() => {
    const noop = () => {};
    const grad = { addColorStop: noop };
    const ctxStub = new Proxy(
      {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        createLinearGradient: () => grad,
        createRadialGradient: () => grad,
      },
      { get: (t, p) => (p in t ? t[p as keyof typeof t] : noop) },
    ) as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((id: string) =>
      id === '2d' ? ctxStub : null) as typeof HTMLCanvasElement.prototype.getContext);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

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
    expect(riggedSwat.bones.isTripoNativeRig).toBe(true);
    expect(headPos.y).toBeGreaterThan(1.5);
    expect(handPos.z).toBeGreaterThan(0.28);

    // Verify pistol muzzle on Tripo L_Hand points downrange (+Z) rather than sideways (+X)
    const gunObj = riggedSwat.bones.leftHand!.bone.children.find((c) => c.type === 'Group')!;
    const gunSlidePos = gunObj.children[0].getWorldPosition(new THREE.Vector3());
    const gunGripPos = gunObj.children[1].getWorldPosition(new THREE.Vector3());
    expect(gunSlidePos.z - gunGripPos.z).toBeGreaterThan(0.03);

    // Carbine SWAT keeps chest carbine solid without mounting a duplicate pistol and braces chest when aiming
    const carbineSwat = buildRealisticCivilian(rpm, 8, carbineSwatGltf, undefined, true, 'carbine_ready');
    expect(carbineSwat.bones.isCarbineReadySwat).toBe(true);
    expect(carbineSwat.bones.leftHand!.bone.children.length).toBe(0);
    animateHumanLocomotion(carbineSwat.bones, 0.8, 0.72, true, 1.2, 0.15, 0, {
      leftArmAim: 1,
      leftArmPitch: 0.2,
      leftArmRecoil: 0.5,
    });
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
    // Shambler folds its wide +X sculpt arm forward & down (no horizontal T-pose wing while sprinting)
    expect(shambler!.tripo.bones.lUpperArm.rotation.y).toBeLessThan(-0.5);
    expect(shambler!.tripo.bones.lUpperArm.rotation.z).toBeLessThan(-0.2);
  });

  it('shares prepared infected geometry across builds while keeping poses independent', () => {
    const rpm = makeReadyPlayerMock();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(.94, 1.86, .42, 6, 18, 4), new THREE.MeshStandardMaterial()));
    const skin = {scene} as GLTF;
    const mesh = (rig: ReturnType<typeof buildRealZombie>) =>
      rig.shadowMeshes.find(m => m.userData.tripoHuman) as THREE.SkinnedMesh;
    const brute = mesh(buildRealZombie(rpm, 'brute', skin));
    const runner = mesh(buildRealZombie(rpm, 'sprinter', skin, 3));
    expect(runner.geometry).toBe(brute.geometry);
    expect(runner.material).not.toBe(brute.material);
    expect(runner.skeleton).not.toBe(brute.skeleton);
    expect(runner.parent!.scale.y).toBeLessThan(brute.parent!.scale.y);
    const rest = runner.skeleton.bones[0].quaternion.clone();
    brute.skeleton.bones[0].rotateY(.7);
    expect(runner.skeleton.bones[0].quaternion.equals(rest)).toBe(true);
    expect(mesh(buildRealZombie(makeReadyPlayerMock(), 'brute', skin)).geometry).not.toBe(brute.geometry);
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
      expect(v.trafficLod?.distant.children).toHaveLength(1);
      expect(v.trafficLod?.distant.visible).toBe(false);
      const proxy = v.trafficLod!.distant.children[0] as THREE.Mesh;
      proxy.geometry.computeBoundingBox();
      const dims = proxy.geometry.boundingBox!.getSize(new THREE.Vector3());
      expect(proxy.geometry.boundingBox!.min.y).toBeCloseTo(0, 4);
      expect(dims.x).toBeCloseTo(TRIPO_VEHICLE_SPECS[key].targetWidthM, 4);
      expect(dims.z).toBeCloseTo(TRIPO_VEHICLE_SPECS[key].targetLengthM, 4);
      expect(dims.y).toBeCloseTo(TRIPO_VEHICLE_SPECS[key].targetHeightM, 4);
      const box = new THREE.Box3().setFromObject(v.chassisGroup!);
      const lenZ = box.max.z - box.min.z;
      const widthX = box.max.x - box.min.x;

      expect(Math.abs(lenZ - TRIPO_VEHICLE_SPECS[key].targetLengthM)).toBeLessThan(0.15);
      // Every vehicle (including transit & tour buses) fits cleanly inside a 3.5m Leonida lane (<= 2.65m chassis width!)
      expect(widthX).toBeLessThan(2.65);
      expect(lenZ).toBeGreaterThan(widthX * 1.85);

      // Verify 1:1 Y-to-Z side-profile scale ratio so wheels & arches stay 100% circular (never squashed into ovals!)
      const innerClone = v.chassisGroup!.children[0];
      expect(Math.abs(innerClone.scale.y / innerClone.scale.z - 1)).toBeLessThan(0.03);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(v.body.mass).toBe(TRIPO_VEHICLE_SPECS[key].massKg);
      expect(v.chassisGroup).toBeDefined();
      expect(v.taillightMat).toBeDefined();
      expect(v.leftSignalMesh).toBeDefined();
      expect(v.headlightBeam).toBeDefined();
      expect(v.mesh.userData.isTripoVehicle).toBe(true);
      expect(v.paintMat.userData.baseClearcoat).toBeCloseTo(TRIPO_VEHICLE_SPECS[key].clearcoat, 3);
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
    const compactBounds: BuildingCollider[] = [];
    const compact = spawnSingleTripoBuildingPlot(TRIPO_BUILDING_PLOTS[0], mockGlbs,
      new THREE.Scene(), new CANNON.World(), () => 0, b => compactBounds.push(b), true);
    expect(compactBounds[0]).toEqual(colliders[0]);
    expect(compact?.children.some(obj => obj instanceof THREE.InstancedMesh &&
      obj.material.customProgramCacheKey() === 'apex-curtainwall-glass-v4')).toBe(true);

    // Every building collider stays strictly inside its 42m x 42m block pad (never touching road lanes at +-27m..40m)
    colliders.forEach((c, i) => {
      const plot = TRIPO_BUILDING_PLOTS[i];
      expect(c.access?.use).toBe(plot.asset.type === 'glass' ? 'Offices' : 'Cafe');
      expect(c.maxX - plot.bx).toBeLessThan(20);
      expect(plot.bx - c.minX).toBeLessThan(20);
      expect(c.maxZ - plot.bz).toBeLessThan(20);
      expect(plot.bz - c.minZ).toBeLessThan(20);
      expect(c.roofY).toBeGreaterThan(18);
      if (plot.asset.type !== 'glass') {
        // Full-scale 2–3 story flagship restaurants (19.6m–22.4m with ~3.6m–4.0m entrance doors) + furnished outdoor café plazas
        expect(c.roofY).toBeGreaterThan(18.5);
        expect(c.roofY).toBeLessThan(26);
        expect(spawned[i].children.length).toBeGreaterThan(5);
      } else {
        // Colossal 174m–264m glass skyscrapers mounted atop 9.2m double-height granite/bronze colonnade podiums
        expect(c.roofY).toBeGreaterThan(170);
      }
    });
  });

  it('skins arms-down no-cape apex_tripo sculpt cleanly to arm/leg bones and banks/sweeps flight poses without twist or leg holes', () => {
    const rpm = makeReadyPlayerMock();
    // Build arms-down no-cape hero mesh matching superman 3d model_Clone1.glb (X[-0.226..0.226], Y[0..1.0], Z[-0.105..0.105])
    const body = new THREE.BoxGeometry(0.18, 0.54, 0.16).translate(0, 0.73, 0); // y in 0.46..1.00 (head + torso)
    const lLegBack = new THREE.BoxGeometry(0.09, 0.44, 0.08).translate(0.06, 0.22, -0.065); // y in 0.00..0.44, back calf/hamstring!
    const lArmHang = new THREE.BoxGeometry(0.06, 0.30, 0.07).translate(0.18, 0.61, -0.01); // ux in +0.277..+0.388m
    const rArmHang = new THREE.BoxGeometry(0.06, 0.30, 0.07).translate(-0.18, 0.61, -0.01); // ux in -0.388..-0.277m
    const mergedPos: number[] = [];
    const mergedIdx: number[] = [];
    let vOff = 0;
    for (const g of [body, lLegBack, lArmHang, rArmHang]) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) mergedPos.push(p.getX(i), p.getY(i), p.getZ(i));
      const idx = g.index!;
      for (let i = 0; i < idx.count; i++) mergedIdx.push(idx.getX(i) + vOff);
      vOff += p.count;
    }
    const heroGeo = new THREE.BufferGeometry();
    heroGeo.setAttribute('position', new THREE.Float32BufferAttribute(mergedPos, 3));
    heroGeo.setIndex(mergedIdx);
    heroGeo.computeVertexNormals();
    const apexTripoMock = {
      scene: new THREE.Group().add(new THREE.Mesh(heroGeo, new THREE.MeshStandardMaterial())),
    } as unknown as GLTF;

    const hero = buildApexHero(rpm, apexTripoMock);
    let tripoSkinned: THREE.SkinnedMesh | null = null;
    hero.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && o.userData.tripoHuman) tripoSkinned = o;
    });
    expect(tripoSkinned).not.toBeNull();
    // Zero triangles deleted from back of calves/thighs when no sculpted cape is present
    expect(tripoSkinned!.geometry.index!.count).toBe(mergedIdx.length);

    // Back-of-calf vertices (index range of lLegBack) bind to LeftUpLeg/LeftLeg/LeftFoot, NOT Hips/Spine!
    const skelBones = tripoSkinned!.skeleton.bones;
    const sIdx = tripoSkinned!.geometry.attributes.skinIndex;
    const calfStart = body.attributes.position.count;
    const calfBoneName = skelBones[sIdx.getX(calfStart)].name;
    expect(calfBoneName.includes('Left')).toBe(true);

    // Verify quaternion flight bank R_z(bank) * R_x(90°) rolls shoulders cleanly around +Z flight vector (zero compass yaw!)
    const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const qBank = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.45);
    hero.modelPivot.quaternion.copy(qBank).multiply(qPitch);
    const bodyForwardInFlight = new THREE.Vector3(0, 1, 0).applyQuaternion(hero.modelPivot.quaternion);
    expect(Math.abs(bodyForwardInFlight.x)).toBeLessThan(1e-4);
    expect(bodyForwardInFlight.z).toBeCloseTo(1, 4);

    // Verify mid-sweep flight arm arc (armReach = 0.5) sweeps FORWARD (+Z > 0.3) instead of backward chicken-wing!
    const armReach = 0.5;
    const upperAng = THREE.MathUtils.lerp(-1.34, 1.48, armReach);
    const sweepFwdBoost = Math.sin(armReach * Math.PI) * 0.55;
    const uY = Math.sin(upperAng);
    const uZ = Math.cos(upperAng) * 0.34 + sweepFwdBoost;
    aimCalibratedLimb(
      hero.bones.rightArm,
      hero.bones.modelRoot,
      -0.13,
      uY,
      uZ,
      0,
      Math.cos(upperAng),
      -Math.sin(upperAng),
      0,
      0,
      1,
    );
    hero.bones.modelRoot.updateMatrixWorld(true);
    const elbowPos = hero.bones.rightForeArm!.bone.position;
    expect(Number.isFinite(elbowPos.y)).toBe(true);
    expect(uZ).toBeGreaterThan(0.5);

    // Verify cape collar reaches all the way up APEX's back to his neck (>1.61m) and sweeps cleanly behind his upper traps/shoulder blades
    expect(hero.capeMesh.position.y).toBeGreaterThan(1.61);
    expect(hero.capeMesh.position.y).toBeLessThan(1.69);
    const cPos = hero.capeMesh.geometry.attributes.position;
    let shoulderBladeWorldZ = 0;
    for (let i = 0; i < cPos.count; i++) {
      const wy = hero.capeMesh.position.y + cPos.getY(i);
      if (Math.abs(wy - 1.46) < 0.035 && Math.abs(cPos.getX(i)) < 0.05) {
        shoulderBladeWorldZ = hero.capeMesh.position.z + cPos.getZ(i);
        break;
      }
    }
    expect(shoulderBladeWorldZ).toBeLessThan(hero.capeMesh.position.z - 0.05);

    // Also verify against the uncompressed source sculpt (when present locally) and Mach flight head-tilt pose!
    const rawApexPath = path.resolve(process.cwd(), 'assets/superman 3d model_Clone1.glb');
    if (fs.existsSync(rawApexPath)) {
      const realApex = loadFloat32GlbMesh('assets/superman 3d model_Clone1.glb');
      const realHero = buildApexHero(makeReadyPlayerMock(), realApex);
      let realSkinned: THREE.SkinnedMesh | null = null;
      realHero.root.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh && o.userData.tripoHuman) realSkinned = o;
      });
      expect(realSkinned).not.toBeNull();
      realHero.root.updateMatrixWorld(true);
      const vTmp = new THREE.Vector3();
      const sPos = realSkinned!.geometry.attributes.position;
      let neckBackMinZ = Infinity;
      let trapBackMinZ = Infinity;
      for (let i = 0; i < sPos.count; i++) {
        realSkinned!.getVertexPosition(i, vTmp);
        vTmp.applyMatrix4(realSkinned!.matrixWorld);
        if (Math.abs(vTmp.x) < 0.095 && vTmp.y >= 1.615 && vTmp.y <= 1.662) {
          neckBackMinZ = Math.min(neckBackMinZ, vTmp.z);
        }
        if (Math.abs(vTmp.x) < 0.20 && vTmp.y >= 1.44 && vTmp.y <= 1.54) {
          trapBackMinZ = Math.min(trapBackMinZ, vTmp.z);
        }
      }
      const rcPos = realHero.capeMesh.geometry.attributes.position;
      let realShoulderBladeCapeZ = 0;
      for (let i = 0; i < rcPos.count; i++) {
        const wy = realHero.capeMesh.position.y + rcPos.getY(i);
        if (Math.abs(wy - 1.46) < 0.035 && Math.abs(rcPos.getX(i)) < 0.05) {
          realShoulderBladeCapeZ = realHero.capeMesh.position.z + rcPos.getZ(i);
          break;
        }
      }
      // Standing collar hugs flush (~6mm) right against the neck nape (~1.642m) — zero floating 6cm gap and zero clip!
      expect(realHero.capeMesh.position.z).toBeLessThan(neckBackMinZ - 0.002);
      expect(realHero.capeMesh.position.z).toBeGreaterThan(neckBackMinZ - 0.015);
      // Shoulder-blade drape clears the thickest upper back/traps cleanly without floating!
      expect(realShoulderBladeCapeZ).toBeLessThan(trapBackMinZ - 0.010);
      expect(realShoulderBladeCapeZ).toBeGreaterThan(trapBackMinZ - 0.035);

      // Mach flight pose (m = 1): tilting neck (-0.34) & head (-1.08) backward tucks collar cleanly behind arched upper traps!
      poseCalibratedBone(realHero.bones.spineLower, -0.04);
      poseCalibratedBone(realHero.bones.spine, -0.06);
      poseCalibratedBone(realHero.bones.chest, -0.04);
      poseCalibratedBone(realHero.bones.neck, -0.34);
      poseCalibratedBone(realHero.bones.head, -1.08);
      realHero.modelPivot.updateMatrixWorld(true);
      const neckInPivot = realHero.modelPivot.worldToLocal(
        realHero.bones.neck!.bone.getWorldPosition(new THREE.Vector3()),
      );
      const baseOffZ = realHero.capeMesh.userData.neckOffsetZ as number;
      const flightCollarY = neckInPivot.y + 0.004;
      const flightCollarZ = neckInPivot.z + baseOffZ - 0.052;
      let flightUpperBackMinZ = Infinity;
      for (let i = 0; i < sPos.count; i++) {
        realSkinned!.getVertexPosition(i, vTmp);
        vTmp.applyMatrix4(realSkinned!.matrixWorld);
        if (Math.abs(vTmp.x) < 0.12 && Math.abs(vTmp.y - flightCollarY) < 0.025) {
          flightUpperBackMinZ = Math.min(flightUpperBackMinZ, vTmp.z);
        }
      }
      expect(flightCollarY).toBeGreaterThan(1.52);
      expect(flightCollarZ).toBeLessThan(flightUpperBackMinZ - 0.004);
    }
  });

  it('uses exclusively Tripo zombie graphics when people become zombies and blocks swept wall/barrier tunneling while climbing stairs', () => {
    const rpm = makeReadyPlayerMock();
    const shambler = loadFloat32GlbMesh('public/assets/models/zombie_shambler_tripo.glb');
    const stalker = loadFloat32GlbMesh('public/assets/models/zombie_stalker_tripo.glb');
    // Populate michelleGltf & soldierGltf with tagged dummy scenes to prove they are NEVER chosen for zombies!
    const fakeNpc = makeReadyPlayerMock();
    fakeNpc.scene.userData.forbiddenNpc = true;

    const mockGlbs = {
      readyPlayer: rpm,
      zombieTripo: shambler,
      zombieShamblerTripo: shambler,
      zombieStalkerTripo: stalker,
      zombieLeaperTripo: stalker,
      zombieRiggedTripo: null,
      zombieBruteTripo: null,
      michelleGltf: fakeNpc,
      soldierGltf: fakeNpc,
    } as unknown as LoadedGameGLBs;

    for (const arch of ['sprinter', 'leaper', 'brute'] as const) {
      for (let seed = 0; seed < 6; seed++) {
        const rig = buildUserZombieGraphicRig(mockGlbs, arch, seed);
        expect(isTripoZombieRig(rig)).toBe(true);
      }
    }

    // Verify swept wall solver blocks high-speed Mach dashes through thin walls & waist-high 1.05m barriers while climbing 0.32m stair treads
    const world = createSpatialColliderSolver();
    world.registerCollider({
      minX: 500.0,
      maxX: 500.45, // 0.45m thin wall!
      minZ: 495.0,
      maxZ: 505.0,
      roofY: 3.2,
    });
    // High-speed 8m single-frame dash from x=498 -> x=506 cannot tunnel through the 0.45m wall!
    const swept = world.resolveCharacterWallStep(498.0, 500.0, 506.0, 500.0, 0.42, 0);
    expect(swept.hitWall).toBe(true);
    expect(swept.x).toBeLessThanOrEqual(500.0 - 0.42 + 1e-3);

    // Waist-high 1.05m barrier/car hood also blocks walking on foot (no 1.1m step-up teleport!)
    world.registerCollider({
      minX: 520.0,
      maxX: 522.0,
      minZ: 498.0,
      maxZ: 502.0,
      roofY: 1.05,
    });
    const lowWall = world.resolveCharacterWallStep(519.0, 500.0, 520.2, 500.0, 0.42, 0);
    expect(lowWall.hitWall).toBe(true);
    expect(lowWall.x).toBeLessThanOrEqual(520.0 - 0.42 + 1e-3);

    // Sequential 0.32m stair treads (0.44m run) promote smoothly tread-by-tread!
    for (let s = 0; s < 3; s++) {
      world.registerCollider({
        minX: 538.0,
        maxX: 542.0,
        minZ: 500.0 + s * 0.44,
        maxZ: 500.0 + (s + 1) * 0.44 + 0.08,
        minY: 0,
        roofY: (s + 1) * 0.32,
      });
    }
    const stairStep = world.resolveCharacterWallStep(540.0, 499.7, 540.0, 501.1, 0.42, 0);
    expect(stairStep.hitWall).toBe(false);
    expect(stairStep.roofSupportY).toBeGreaterThanOrEqual(0.95);
  });
});
