import * as THREE from 'three';

/** Compile the first view against the real scene lights without reparenting
 * meshes or compiling every distant building and hidden character variant. */
export class OpeningView extends THREE.Group {
  constructor(private readonly world: THREE.Scene, private readonly camera: THREE.Camera) {
    super();
  }

  override traverse(visit: (object: THREE.Object3D) => void) {
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    this.world.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line ||
          object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
      if (!object.layers.test(this.camera.layers)) return;
      if (object.frustumCulled && !frustum.intersectsObject(object)) return;
      visit(object);
    });
  }
}

export async function prepareOpeningView(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
) {
  const previous = renderer.getRenderTarget();
  let pending;
  try {
    // The screen and an offscreen linear target use different shader programs.
    renderer.setRenderTarget(target);
    scene.updateMatrixWorld();
    pending = renderer.compileAsync(new OpeningView(scene, camera), camera, scene);
  } finally {
    renderer.setRenderTarget(previous);
  }
  await pending;
}
