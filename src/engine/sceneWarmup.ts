import * as THREE from 'three';

/** Compile the first view against the real scene lights without reparenting
 * meshes or compiling every distant building and hidden character variant. */
export class OpeningView extends THREE.Group {
  constructor(
    private readonly world: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly additions?: THREE.Object3D[],
  ) {
    super();
  }

  override traverse(visit: (object: THREE.Object3D) => void) {
    if (this.additions) {
      // These street assets arrived during compilation and can enter view from any side.
      for (const root of this.additions) root.traverseVisible(visit);
      return;
    }
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    const eye = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const position = new THREE.Vector3();
    this.world.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line ||
          object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
      if (!object.layers.test(this.camera.layers)) return;
      // Cover the first camera turn, including cars and pedestrians behind the player.
      if (object.frustumCulled &&
          position.setFromMatrixPosition(object.matrixWorld).distanceToSquared(eye) > 120 ** 2) {
        const inView = object instanceof THREE.Sprite
          ? frustum.intersectsSprite(object) : frustum.intersectsObject(object);
        if (!inView) return;
      }
      visit(object);
    });
  }
}

/** Include maps injected by onBeforeCompile as well as standard material maps. */
function openingTextures(renderer: THREE.WebGLRenderer, materials: Set<THREE.Material>,
  seen: Set<THREE.Texture>) {
  const textures: THREE.Texture[] = [];
  const collect = (value: unknown) => {
    if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.image &&
        value.image.complete !== false && value.version > 0 && !seen.has(value)) {
      seen.add(value);
      textures.push(value);
    }
  };
  for (const material of materials) {
    Object.values(material).forEach(collect);
    const properties = renderer.properties.get(material) as {
      uniforms?: Record<string, THREE.IUniform>;
    };
    for (const uniform of Object.values(properties.uniforms ?? {})) collect(uniform.value);
  }
  return textures;
}

// The objects already passed the opening visibility test. Visit only the batch,
// without traversing its children again or changing their scene parents.
class MaterialBatch extends THREE.Group {
  constructor(private readonly objects: THREE.Object3D[]) { super(); }

  override traverse(visit: (object: THREE.Object3D) => void) {
    this.objects.forEach(visit);
  }
}

function compileView(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  objects: THREE.Object3D[],
) {
  const previous = renderer.getRenderTarget();
  try {
    // The screen and an offscreen linear target use different shader programs.
    renderer.setRenderTarget(target);
    return renderer.compile(new MaterialBatch(objects), camera, scene);
  } finally {
    renderer.setRenderTarget(previous);
  }
}

export async function prepareOpeningView(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  signal: AbortSignal,
  additions: THREE.Object3D[] = [],
) {
  const gl = renderer.getContext();
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  scene.updateMatrixWorld();
  const queue: THREE.Object3D[] = [];
  new OpeningView(scene, camera).traverse(object => queue.push(object));
  const seen = new Set<THREE.Texture>();
  const compileBatch = () => {
    const batch = queue.splice(0, 160);
    const materials = compileView(renderer, scene, camera, target, batch);
    return openingTextures(renderer, materials, seen);
  };
  const textures = compileBatch();

  // Three defers uniform/attribute lookup until the first draw, even after linking.
  // Resolve these before drawing geometry so lookups don't flush a busy GPU.
  const programs = renderer.info.programs ?? [];
  let index = 0;
  while (index < programs.length || textures.length || additions.length || queue.length) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (signal.aborted || gl.isContextLost()) return;
    const deadline = performance.now() + 6;
    if (additions.length) {
      new OpeningView(scene, camera, additions.splice(0)).traverse(object => queue.push(object));
    }
    while (queue.length && performance.now() < deadline) textures.push(...compileBatch());
    while (index < programs.length && performance.now() < deadline) {
      const program = programs[index];
      if (program.program) {
        if (parallel && !gl.getProgramParameter(program.program, parallel.COMPLETION_STATUS_KHR)) {
          break;
        }
        program.getUniforms();
      }
      index++;
    }
    while (textures.length && performance.now() < deadline) {
      renderer.initTexture(textures.pop()!);
    }
  }
}
