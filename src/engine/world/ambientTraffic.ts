import * as THREE from 'three';
import type { DeviceTier } from './importedDistricts';
import type { TrafficSignalNetwork } from './streetPropsAndVehicles';
import { getCityDensityBudget } from '../cityDensity';
import {
  buildSurfaceArterialRoutes,
  getGroundElevationForSurfacePoint,
  roundPolylineCorners,
  type SurfaceArterialLoop,
} from './roadNetwork';
import {
  AUTOMOTIVE_PAINT_PALETTE,
  type ParkedVehicleKind,
  buildPairedAxleWheelGeometry,
  getSharedAutomotiveMaterials,
  getSharedMergedVehicleDetailGeometry,
  getSharedMergedVehicleDetailMaterial,
  getSharedVehicleGeometries,
  getVehicleMetricSpec,
} from './vehicleModels';

interface SampledLoopNode {
  x: number;
  y: number;
  z: number;
  dist: number;
}

interface SampledArterial {
  loop: SurfaceArterialLoop;
  nodes: SampledLoopNode[];
  totalLen: number;
}

interface AmbientCar {
  arterialIdx: number;
  kind: ParkedVehicleKind;
  slotInKind: number;
  distance: number;
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  laneIndex: 0 | 1;
}

export interface AmbientTrafficSystem {
  update(dt: number, playerX: number, playerY: number, playerZ: number): void;
}

const AMBIENT_KINDS: readonly ParkedVehicleKind[] = [
  'sedan',
  'muscle',
  'suv',
  'pickup',
  'van',
  'boxtruck',
  'police',
  'bus',
];

function sampleArterialLoop(loop: SurfaceArterialLoop): SampledArterial {
  const smoothedPoints = roundPolylineCorners(loop.points, 10, 4);
  const nodes: SampledLoopNode[] = [];
  let dist = 0;
  let prev: readonly [number, number] | null = null;
  for (const pt of smoothedPoints) {
    if (prev) {
      const dx = pt[0] - prev[0];
      const dz = pt[1] - prev[1];
      const len = Math.hypot(dx, dz);
      const steps = Math.max(1, Math.ceil(len / 28));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const x = prev[0] + dx * t;
        const z = prev[1] + dz * t;
        const last = nodes[nodes.length - 1];
        dist += Math.hypot(x - last.x, z - last.z);
        nodes.push({ x, y: getGroundElevationForSurfacePoint(x, z), z, dist });
      }
    } else {
      nodes.push({
        x: pt[0],
        y: getGroundElevationForSurfacePoint(pt[0], pt[1]),
        z: pt[1],
        dist: 0,
      });
    }
    prev = pt;
  }
  return { loop, nodes, totalLen: Math.max(1, dist) };
}

function evalLoopAt(
  arterial: SampledArterial,
  requestedDist: number,
  outPos: THREE.Vector3,
  outDir: THREE.Vector3,
): void {
  const d = ((requestedDist % arterial.totalLen) + arterial.totalLen) % arterial.totalLen;
  const nodes = arterial.nodes;
  let lo = 0;
  let hi = nodes.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].dist < d) lo = mid;
    else hi = mid;
  }
  const a = nodes[lo];
  const b = nodes[hi];
  const span = Math.max(0.001, b.dist - a.dist);
  const t = THREE.MathUtils.clamp((d - a.dist) / span, 0, 1);
  outPos.set(
    THREE.MathUtils.lerp(a.x, b.x, t),
    THREE.MathUtils.lerp(a.y, b.y, t),
    THREE.MathUtils.lerp(a.z, b.z, t),
  );
  outDir.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
}

function pickAmbientKind(index: number): ParkedVehicleKind {
  const r = index % 20;
  if (r < 6) return 'sedan';
  if (r < 10) return 'muscle';
  if (r < 14) return 'suv';
  if (r < 17) return 'pickup';
  if (r === 17) return 'van';
  if (r === 18) return 'boxtruck';
  return index % 40 === 19 ? 'bus' : 'police';
}

export function buildAmbientCityTraffic(
  scene: THREE.Scene,
  deviceTier: DeviceTier,
  trafficSignals?: TrafficSignalNetwork,
): AmbientTrafficSystem {
  const budget = getCityDensityBudget(deviceTier);
  const totalCount = budget.ambientVehicles;
  const arterials = buildSurfaceArterialRoutes().map(sampleArterialLoop);

  const cars: AmbientCar[] = [];
  const countsByKind: Record<ParkedVehicleKind, number> = {
    sedan: 0,
    muscle: 0,
    suv: 0,
    van: 0,
    pickup: 0,
    boxtruck: 0,
    police: 0,
    bus: 0,
  };

  for (let i = 0; i < totalCount; i++) {
    const arterialIdx = i % arterials.length;
    const arterial = arterials[arterialIdx];
    const ordinal = Math.floor(i / arterials.length);
    const totalPerLoop = Math.max(1, Math.ceil(totalCount / arterials.length));
    const dir: 1 | -1 = ordinal % 2 === 0 ? 1 : -1;
    const laneIndex: 0 | 1 = arterial.loop.lanesPerSide > 1 ? ((ordinal >> 1) % 2 as 0 | 1) : 0;
    // sideVec = (-dirVec.z, 0, dirVec.x) points 90° RIGHT of +dirVec.
    // Multiplying by `dir` keeps BOTH directions strictly inside US/Florida right-hand lanes!
    const laneOffset = dir * (laneIndex === 0 ? 3.4 : 7.8);
    const kind = pickAmbientKind(i);
    const slotInKind = countsByKind[kind]++;
    const laneBonus = laneIndex === 0 ? 3.5 : -1.5;
    const kindFactor = kind === 'bus' || kind === 'boxtruck' ? 0.78 : kind === 'muscle' ? 1.15 : 1.0;

    cars.push({
      arterialIdx,
      kind,
      slotInKind,
      distance: ((ordinal / totalPerLoop) * arterial.totalLen + (laneIndex * 19)) % arterial.totalLen,
      speed: (arterial.loop.speed + laneBonus + (ordinal % 4) * 1.1) * kindFactor,
      dir,
      laneOffset,
      laneIndex,
    });
  }

  const sharedAutoMats = getSharedAutomotiveMaterials();
  const paintMat = sharedAutoMats.paintMat;
  const glassMat = sharedAutoMats.glassMat;
  const detailMat = getSharedMergedVehicleDetailMaterial();

  const bodyInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;
  const glassInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;
  const detailInstByKind = {} as Record<ParkedVehicleKind, THREE.InstancedMesh | undefined>;
  for (const kind of AMBIENT_KINDS) {
    const n = countsByKind[kind];
    if (n === 0) continue;
    const { bodyGeo, glassGeo } = getSharedVehicleGeometries(kind);
    const detailGeo = getSharedMergedVehicleDetailGeometry(kind);
    const bodyInst = new THREE.InstancedMesh(bodyGeo, paintMat, n);
    bodyInst.frustumCulled = false;
    bodyInst.receiveShadow = true;
    bodyInst.castShadow = false;
    bodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const glassInst = new THREE.InstancedMesh(glassGeo, glassMat, n);
    glassInst.frustumCulled = false;
    glassInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const detailInst = new THREE.InstancedMesh(detailGeo, detailMat, n);
    detailInst.frustumCulled = false;
    detailInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    scene.add(bodyInst, glassInst, detailInst);
    bodyInstByKind[kind] = bodyInst;
    glassInstByKind[kind] = glassInst;
    detailInstByKind[kind] = detailInst;
  }

  // Color every instance
  const tmpColor = new THREE.Color();
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const bodyInst = bodyInstByKind[car.kind];
    if (!bodyInst) continue;
    const hex =
      car.kind === 'police'
        ? 0x222834
        : car.kind === 'bus'
          ? 0xe2e8f0
          : AUTOMOTIVE_PAINT_PALETTE[i % AUTOMOTIVE_PAINT_PALETTE.length];
    tmpColor.setHex(hex);
    bodyInst.setColorAt(car.slotInKind, tmpColor);
  }
  for (const kind of AMBIENT_KINDS) {
    const inst = bodyInstByKind[kind];
    if (inst?.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  // Headlights & Taillights in 1 InstancedMesh (4 boxes per car: 2 headlights, 2 taillights)
  const lightInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    totalCount * 4,
  );
  lightInst.frustumCulled = false;
  lightInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const headCol = new THREE.Color(0xeef6ff);
  const tailCol = new THREE.Color(0xff1a38);
  for (let i = 0; i < totalCount; i++) {
    lightInst.setColorAt(i * 4, headCol);
    lightInst.setColorAt(i * 4 + 1, headCol);
    lightInst.setColorAt(i * 4 + 2, tailCol);
    lightInst.setColorAt(i * 4 + 3, tailCol);
  }
  if (lightInst.instanceColor) lightInst.instanceColor.needsUpdate = true;
  scene.add(lightInst);

  // Add paired 24-segment Y-spoke alloy wheels onto ambient traffic so no car ever floats!
  const ambientAxleGeo = buildPairedAxleWheelGeometry(0.86, 0.28, 0.36);
  const wheelInst = new THREE.InstancedMesh(ambientAxleGeo, sharedAutoMats.wheelMat, totalCount * 2);
  wheelInst.name = 'Greater Leonida Ambient Street Wheels';
  wheelInst.frustumCulled = false;
  wheelInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(wheelInst);

  const dummy = new THREE.Object3D();
  const lightDummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const pos = new THREE.Vector3();
  const dirVec = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const lightOffset = new THREE.Vector3();
  const hideRadius = deviceTier === 'phone' ? 132 : deviceTier === 'tablet' ? 194 : 234;
  const nearUpdateRadius = deviceTier === 'phone' ? 280 : deviceTier === 'tablet' ? 400 : 520;
  const farStride = deviceTier === 'phone' ? 4 : 2;
  const carCount = cars.length;
  const carX = new Float32Array(carCount);
  const carY = new Float32Array(carCount);
  const carZ = new Float32Array(carCount);
  const carFx = new Float32Array(carCount);
  const carFz = new Float32Array(carCount);
  const leadGaps = new Float32Array(carCount);

  // Pre-group static arterial+direction+lane queues once so stepAndRender makes zero Map/Array allocations per frame.
  const queueByKey = new Map<string, { loopLen: number; dir: 1 | -1; indices: number[] }>();
  for (let i = 0; i < carCount; i++) {
    const car = cars[i];
    const key = `${car.arterialIdx}:${car.dir}:${car.laneIndex}`;
    let group = queueByKey.get(key);
    if (!group) {
      group = { loopLen: arterials[car.arterialIdx].totalLen, dir: car.dir, indices: [] };
      queueByKey.set(key, group);
    }
    group.indices.push(i);
  }
  const laneQueues = Array.from(queueByKey.values());
  for (let i = 0; i < carCount; i++) {
    const car = cars[i];
    const arterial = arterials[car.arterialIdx];
    evalLoopAt(arterial, car.distance, pos, dirVec);
    sideVec.set(-dirVec.z, 0, dirVec.x).normalize();
    pos.addScaledVector(sideVec, car.laneOffset);
    carX[i] = pos.x;
    carY[i] = pos.y;
    carZ[i] = pos.z;
    carFx[i] = dirVec.x * car.dir;
    carFz[i] = dirVec.z * car.dir;
  }

  // Zero-allocation fixed spatial hash grid across all arterial overlaps.
  const CELL_HASH_SIZE = 16384;
  const CELL_HASH_MASK = CELL_HASH_SIZE - 1;
  const cellHead = new Int32Array(CELL_HASH_SIZE);
  const cellNext = new Int32Array(carCount);
  let stepTick = 0;

  const stepAndRender = (dt: number, playerX: number, playerY: number, playerZ: number) => {
    const isInitPass = dt === 0;
    if (!isInitPass) stepTick++;

    for (let qi = 0; qi < laneQueues.length; qi++) {
      const q = laneQueues[qi];
      const idxArr = q.indices;
      idxArr.sort((a, b) => cars[a].distance - cars[b].distance);
      const qLen = idxArr.length;
      for (let i = 0; i < qLen; i++) {
        const ci = idxArr[i];
        const aheadIdx = q.dir > 0 ? (i + 1) % qLen : (i - 1 + qLen) % qLen;
        let gap = (cars[idxArr[aheadIdx]].distance - cars[ci].distance) * q.dir;
        if (gap <= 0) gap += q.loopLen;
        leadGaps[ci] = gap;
      }
    }

    // Match active physics car culling bubble (126 / 188 / 228m) with headroom so ambient & physics cars NEVER overlap
    const hideRadiusSq = playerY < 360 ? hideRadius * hideRadius : 0;
    const nearUpdateRadiusSq = nearUpdateRadius * nearUpdateRadius;

    // Spatial grid across ALL overlapping & crossing arterial loops so ambient cars never ghost through each other
    cellHead.fill(-1);
    for (let i = 0; i < carCount; i++) {
      const gx = Math.round(carX[i] / 8);
      const gz = Math.round(carZ[i] / 8);
      const bucket = ((gx * 73856093) ^ (gz * 19349663)) & CELL_HASH_MASK;
      cellNext[i] = cellHead[bucket];
      cellHead[bucket] = i;
    }

    for (let i = 0; i < carCount; i++) {
      const pdx = carX[i] - playerX;
      const pdz = carZ[i] - playerZ;
      const isFar = !isInitPass && pdx * pdx + pdz * pdz > nearUpdateRadiusSq;
      if (isFar && (i % farStride) !== (stepTick % farStride)) continue;

      const stepDt = isFar ? dt * farStride : dt;
      const car = cars[i];
      const arterial = arterials[car.arterialIdx];
      const gap = leadGaps[i] || arterial.totalLen;
      let safeSpeed =
        gap < 19 ? car.speed * THREE.MathUtils.clamp((gap - 9.5) / 9.5, 0, 1) : car.speed;

      // Check 8m and 13.5m forward along travel direction across neighboring arterial cells
      if (safeSpeed > 0.1) {
        const px0 = carX[i];
        const py0 = carY[i];
        const pz0 = carZ[i];
        const fx = carFx[i];
        const fz = carFz[i];
        const pgx = Math.round((px0 + fx * 9.0) / 8);
        const pgz = Math.round((pz0 + fz * 9.0) / 8);
        let blocked = false;
        for (let ox = -1; ox <= 1 && !blocked; ox++) {
          for (let oz = -1; oz <= 1 && !blocked; oz++) {
            const bucket = (((pgx + ox) * 73856093) ^ ((pgz + oz) * 19349663)) & CELL_HASH_MASK;
            let j = cellHead[bucket];
            while (j !== -1) {
              if (j !== i && Math.abs(carY[j] - py0) <= 2.2) {
                const dx = carX[j] - px0;
                const dz = carZ[j] - pz0;
                const fwdDist = dx * fx + dz * fz;
                if (fwdDist >= 2.5 && fwdDist <= 14.2) {
                  const latDist = Math.abs(-dx * fz + dz * fx);
                  if (latDist < 3.5) {
                    const sameWay = carFx[j] * fx + carFz[j] * fz;
                    // Always brake for a car directly in front of our lane; yield by deterministic priority on cross intersections
                    if (sameWay > 0.5 || fwdDist < 7.8 || j < i) {
                      blocked = true;
                      break;
                    }
                  }
                }
              }
              j = cellNext[j];
            }
          }
        }
        if (blocked) safeSpeed = 0;

        // Sync distant background traffic streams with intersection traffic lights at street level
        if (safeSpeed > 0.1 && trafficSignals && py0 < 2.2) {
          const majorAxis = Math.abs(fx) > Math.abs(fz) ? 'x' : 'z';
          const signDir = (majorAxis === 'x' ? fx : fz) >= 0 ? 1 : -1;
          if (trafficSignals.shouldStop(majorAxis, signDir, px0, pz0)) {
            safeSpeed = 0;
          }
        }
      }

      car.distance =
        (car.distance + safeSpeed * car.dir * stepDt + arterial.totalLen) % arterial.totalLen;
      evalLoopAt(arterial, car.distance, pos, dirVec);

      sideVec.set(-dirVec.z, 0, dirVec.x).normalize();
      pos.addScaledVector(sideVec, car.laneOffset);
      carX[i] = pos.x;
      carY[i] = pos.y;
      carZ[i] = pos.z;
      carFx[i] = dirVec.x * car.dir;
      carFz[i] = dirVec.z * car.dir;

      const dx = pos.x - playerX;
      const dz = pos.z - playerZ;
      const hidden = dx * dx + dz * dz < hideRadiusSq;
      const bodyInst = bodyInstByKind[car.kind]!;
      const glassInst = glassInstByKind[car.kind]!;
      const detailInst = detailInstByKind[car.kind]!;

      if (hidden) {
        bodyInst.setMatrixAt(car.slotInKind, zeroMat);
        glassInst.setMatrixAt(car.slotInKind, zeroMat);
        detailInst.setMatrixAt(car.slotInKind, zeroMat);
        wheelInst.setMatrixAt(i * 2, zeroMat);
        wheelInst.setMatrixAt(i * 2 + 1, zeroMat);
        lightInst.setMatrixAt(i * 4, zeroMat);
        lightInst.setMatrixAt(i * 4 + 1, zeroMat);
        lightInst.setMatrixAt(i * 4 + 2, zeroMat);
        lightInst.setMatrixAt(i * 4 + 3, zeroMat);
        continue;
      }

      const yaw = Math.atan2(dirVec.x, dirVec.z) + (car.dir < 0 ? Math.PI : 0);
      const pitch = -Math.asin(THREE.MathUtils.clamp(dirVec.y * car.dir, -0.35, 0.35));

      dummy.position.copy(pos);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(pitch, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(car.slotInKind, dummy.matrix);
      glassInst.setMatrixAt(car.slotInKind, dummy.matrix);
      detailInst.setMatrixAt(car.slotInKind, dummy.matrix);

      const spec = getVehicleMetricSpec(car.kind);
      const wheelBaseZ = spec.length * spec.wheelBaseFrac;
      const trackScaleX = (spec.width * 0.468) / 0.86;
      const wheelScale = spec.wheelR / 0.36;
      const wheelSpin = (car.distance / spec.wheelR) * car.dir;
      for (let wi = 0; wi < 2; wi++) {
        const zOff = wi === 0 ? wheelBaseZ : -wheelBaseZ;
        lightOffset.set(0, spec.wheelR, zOff).applyEuler(dummy.rotation).add(pos);
        lightDummy.position.copy(lightOffset);
        lightDummy.rotation.order = 'YXZ';
        lightDummy.rotation.set(pitch + wheelSpin, yaw, 0);
        lightDummy.scale.set(trackScaleX, wheelScale, wheelScale);
        lightDummy.updateMatrix();
        wheelInst.setMatrixAt(i * 2 + wi, lightDummy.matrix);
      }

      const headY =
        car.kind === 'suv' || car.kind === 'van' || car.kind === 'pickup' || car.kind === 'boxtruck'
          ? 0.96
          : car.kind === 'bus'
            ? 0.98
            : 0.72;
      const tailY =
        car.kind === 'suv' || car.kind === 'van' || car.kind === 'pickup' || car.kind === 'boxtruck'
          ? 1.08
          : car.kind === 'bus'
            ? 1.12
            : 0.86;
      const halfW = car.kind === 'sedan' ? 0.56 : spec.width * 0.275;
      const halfL = spec.length * 0.477;

      const lightSpecs: ReadonlyArray<readonly [number, number, number]> = [
        [-halfW, headY, halfL],
        [halfW, headY, halfL],
        [-halfW, tailY, -halfL],
        [halfW, tailY, -halfL],
      ];
      for (let li = 0; li < 4; li++) {
        const [ox, oy, oz] = lightSpecs[li];
        lightOffset.set(ox, oy, oz).applyEuler(dummy.rotation).add(pos);
        lightDummy.position.copy(lightOffset);
        lightDummy.rotation.copy(dummy.rotation);
        lightDummy.scale.set(0.28, 0.085, 0.06);
        lightDummy.updateMatrix();
        lightInst.setMatrixAt(i * 4 + li, lightDummy.matrix);
      }
    }

    for (const kind of AMBIENT_KINDS) {
      const b = bodyInstByKind[kind];
      const g = glassInstByKind[kind];
      const d = detailInstByKind[kind];
      if (b) b.instanceMatrix.needsUpdate = true;
      if (g) g.instanceMatrix.needsUpdate = true;
      if (d) d.instanceMatrix.needsUpdate = true;
    }
    lightInst.instanceMatrix.needsUpdate = true;
    wheelInst.instanceMatrix.needsUpdate = true;
  };

  stepAndRender(0, 0, 0, 16);

  return {
    update: (dt, px, py, pz) => {
      stepAndRender(dt, px, py, pz);
    },
  };
}
