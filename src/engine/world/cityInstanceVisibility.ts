import * as THREE from 'three';

// Pooled rigs and alternate car bodies would otherwise update every bone
// and wheel in Three even while their entire branch is hidden.
export class VisibleChildrenGroup extends THREE.Group {
  override updateMatrixWorld(): void {
    if (!this.visible) return;
    this.updateWorldMatrix(false, false);
    for (const root of this.children) {
      // Refresh the full hierarchy on reentry, including a changed parent.
      if (root.visible) root.updateMatrixWorld(true);
    }
  }
}

const identity = new THREE.Matrix4();

type Stream = {
  source: THREE.InstancedBufferAttribute;
  target: THREE.InstancedBufferAttribute;
  version: number;
};

/**
 * The simulation owns stable slots (e.g. the wheels and paint of a parked car).
 * Keep those slots intact and pack a separate, short draw list for the renderer.
 * A zero scale hides a slot visually but still costs every vertex of its geometry.
 */
class VisibleBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly streams: Stream[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly bounds = new THREE.Sphere();
  private readonly moving: boolean;
  private readonly staticBounds?: Float32Array;
  private readonly ownsGeometry: boolean;
  private previousCount = -1;

  constructor(private readonly source: THREE.InstancedMesh) {
    const { geometry, material, instanceMatrix, instanceColor } = source;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const attributes = Object.entries(geometry.attributes).filter(
      ([, attr]) => attr instanceof THREE.InstancedBufferAttribute,
    );
    this.ownsGeometry = attributes.length > 0;
    const drawGeometry = this.ownsGeometry ? geometry.clone() : geometry;
    this.mesh = new THREE.InstancedMesh(drawGeometry, material, instanceMatrix.count);
    this.mesh.name = source.name;
    this.mesh.renderOrder = source.renderOrder;
    this.mesh.castShadow = source.castShadow;
    this.mesh.receiveShadow = source.receiveShadow;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.moving = instanceMatrix.usage === THREE.DynamicDrawUsage;
    if (!this.moving) this.staticBounds = new Float32Array(instanceMatrix.count * 4);
    this.addStream(instanceMatrix, this.mesh.instanceMatrix);
    if (instanceColor) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(instanceColor.array.length), instanceColor.itemSize,
      );
      this.addStream(instanceColor, this.mesh.instanceColor);
    }
    // The crowd shader indexes gait phase and clothing colours by instance ID.
    for (const [name, attribute] of attributes) {
      this.addStream(
        attribute as THREE.InstancedBufferAttribute,
        drawGeometry.getAttribute(name) as THREE.InstancedBufferAttribute,
      );
    }
  }

  private addStream(
    source: THREE.InstancedBufferAttribute,
    target: THREE.InstancedBufferAttribute,
  ): void {
    target.setUsage(THREE.DynamicDrawUsage);
    this.streams.push({ source, target, version: -1 });
  }

  update(eye: THREE.Vector3, frustum: THREE.Frustum, refresh: boolean, detail: number): void {
    const { source, mesh, matrix, bounds } = this;
    if (source.matrixAutoUpdate) source.updateMatrix();
    const transformChanged = !mesh.matrix.equals(source.matrix);
    if (transformChanged) {
      mesh.matrix.copy(source.matrix);
      mesh.matrixWorldNeedsUpdate = true;
      refresh = true;
    }
    if (
      !refresh && this.previousCount === source.count &&
      this.streams.every(s => s.version === s.source.version)
    ) {
      mesh.visible = source.visible && mesh.count > 0;
      return;
    }

    const cache = this.staticBounds;
    const rebuild = !cache || transformChanged || this.previousCount !== source.count ||
      this.streams[0].version !== source.instanceMatrix.version;
    this.previousCount = source.count;
    let count = 0;
    const streetRange = detail <= 0.5 && eye.y < 130 ? 520 + Math.max(0, eye.y - 12) * 32 : Infinity;
    const localBounds = source.geometry.boundingSphere!;
    const localIsWorld = source.matrix.equals(identity);
    const detailRange = source.userData.detailRange as number | undefined;
    const casterRange = (64 + Math.min(120, localBounds.radius * 4)) * detail;
    const slots = source.userData.drawSlots as readonly number[] | undefined;
    const candidates = slots?.length ?? source.count;
    for (let index = 0; index < candidates; index++) {
      const i = slots ? slots[index] : index;
      const slot = i * 4;
      if (rebuild) {
        source.getMatrixAt(i, matrix);
        if (!localIsWorld) matrix.premultiply(source.matrix);
        bounds.copy(localBounds).applyMatrix4(matrix);
        if (cache) {
          bounds.center.toArray(cache, slot);
          cache[slot + 3] = bounds.radius;
        }
      } else {
        bounds.center.fromArray(cache, slot);
        bounds.radius = cache[slot + 3];
      }
      if (bounds.radius <= 0) continue;

      const distanceSq = bounds.center.distanceToSquared(eye);
      // Preserve the distant skyline and large spans. Small street detail and
      // moving traffic have a shorter range, even when viewed from a rooftop.
      const range = detailRange ? detailRange * detail : this.moving ? 340 * detail :
        bounds.radius < 12 ? (120 + bounds.radius * 35) * detail : 200 + bounds.radius * 105;
      const maxRange = Math.min(range, streetRange + bounds.radius * 2);
      if (distanceSq > maxRange * maxRange) continue;
      // Keep nearby off-camera casters in the sun pass. Pad the frustum so the
      // cached static list also covers small camera movements between refreshes.
      bounds.radius += 14 + Math.sqrt(distanceSq) * 0.16;
      if (!(mesh.castShadow && distanceSq < casterRange ** 2) && !frustum.intersectsSphere(bounds)) {
        continue;
      }
      for (const stream of this.streams) {
        const { itemSize, array } = stream.source;
        const output = stream.target.array;
        for (let k = 0; k < itemSize; k++) output[count * itemSize + k] = array[i * itemSize + k];
      }
      count++;
    }

    mesh.count = count;
    mesh.visible = source.visible && count > 0;
    for (const stream of this.streams) {
      stream.version = stream.source.version;
      if (!count) continue;
      stream.target.clearUpdateRanges();
      stream.target.addUpdateRange(0, count * stream.target.itemSize);
      stream.target.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.dispose();
    if (this.ownsGeometry) this.mesh.geometry.dispose();
  }
}

/** Only root-level world batches use metre coordinates in the scene's reference frame. */
export class CityInstanceVisibility {
  private readonly batches: VisibleBatch[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastRotation = new THREE.Quaternion();
  private lastDetail = 0;
  private lastFov = 0;
  private lastAspect = 0;

  constructor(scene: THREE.Scene) {
    for (const source of [...scene.children]) {
      if (!(source instanceof THREE.InstancedMesh) || source.children.length) continue;
      const vertices = source.geometry.index ?? source.geometry.attributes.position;
      // A few dozen detailed parked cars can cost more than thousands of boxes.
      // Keep the lighter companion batches on the same distance cutoff.
      if (source.count < 2 || (!source.userData.detailRange && source.count * vertices.count < 18000)) continue;
      const batch = new VisibleBatch(source);
      scene.remove(source);
      scene.add(batch.mesh);
      this.batches.push(batch);
    }
  }

  update(camera: THREE.PerspectiveCamera, detail = 1): void {
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    const refresh =
      this.lastEye.distanceToSquared(camera.position) > 100 ||
      this.lastRotation.angleTo(camera.quaternion) > 0.12 ||
      Math.abs(this.lastFov - camera.fov) > 3 || this.lastAspect !== camera.aspect ||
      detail !== this.lastDetail;
    if (refresh) {
      this.lastEye.copy(camera.position);
      this.lastRotation.copy(camera.quaternion);
      this.lastFov = camera.fov;
      this.lastAspect = camera.aspect;
      this.lastDetail = detail;
    }
    for (const batch of this.batches) batch.update(camera.position, this.frustum, refresh, detail);
  }

  dispose(): void {
    for (const batch of this.batches) batch.dispose();
  }
}
