import * as THREE from 'three';

/** Shadow programs use the light's camera and a different material from the
 * color pass. Submit one of each common actor variant behind the loading screen. */
export function primeActorShadows(scene: THREE.Scene): () => void {
  const variants = new Set<string>();
  const changes: Array<{ mesh: THREE.Mesh; cast: boolean; cull: boolean }> = [];
  scene.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || mesh instanceof THREE.InstancedMesh ||
        Array.isArray(mesh.material) || !mesh.material.visible || mesh.customDepthMaterial) return;
    const material = mesh.material;
    if (!(mesh instanceof THREE.SkinnedMesh) && !material.map) return;
    const variant = [mesh instanceof THREE.SkinnedMesh, material.side, !!material.map,
      !!mesh.geometry.morphAttributes.position, material.alphaTest > 0].join('/');
    if (variants.has(variant)) return;
    variants.add(variant);
    changes.push({ mesh, cast: mesh.castShadow, cull: mesh.frustumCulled });
    mesh.castShadow = true;
    mesh.frustumCulled = false;
  });
  return () => {
    for (const { mesh, cast, cull } of changes) {
      mesh.castShadow = cast;
      mesh.frustumCulled = cull;
    }
  };
}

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
    // Street batches behind the camera currently have no visible instances.
    // A camera turn can expose their materials before the next streaming tick.
    for (const child of this.world.children) {
      if (child instanceof THREE.InstancedMesh && !child.visible && child.layers.test(this.camera.layers)) {
        visit(child);
      }
    }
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

/** Limit upload cost on shared-memory graphics. Keep live canvases, compressed
 * data, environment maps and textures that already have GPU storage untouched. */
async function prepareMap(texture: THREE.Texture, signal: AbortSignal) {
  const image = texture.image;
  if (typeof createImageBitmap !== 'function' || typeof ImageBitmap === 'undefined' ||
      !(image instanceof ImageBitmap || image instanceof HTMLImageElement) ||
      texture.mapping !== THREE.UVMapping || texture.mipmaps?.length) return;
  const scale = 1024 / Math.max(image.width, image.height);
  if (scale >= 1) return;
  try {
    const bitmap = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * scale)),
      resizeHeight: Math.max(1, Math.round(image.height * scale)),
      resizeQuality: 'medium',
      imageOrientation: texture.flipY && !(image instanceof ImageBitmap) ? 'flipY' : 'from-image',
      premultiplyAlpha: texture.premultiplyAlpha ? 'premultiply' : 'none',
    });
    if (signal.aborted || texture.image !== image) {
      bitmap.close();
      return;
    }
    texture.image = bitmap;
    texture.needsUpdate = true;
  } catch {
    // The original texture remains valid on WebViews without bitmap resizing.
  }
}

export async function prepareOpeningView(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  signal: AbortSignal,
  additions: THREE.Object3D[] = [],
  options: { reduceMaps?: boolean; awaitingBuildings?: () => boolean } = {},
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
  const textures: THREE.Texture[] = [];
  const resizing = new Map<THREE.Source, Promise<void>>();
  let pendingMaps = 0;
  const collect = (batch: THREE.Texture[]) => {
    for (const texture of batch) {
      if (!options.reduceMaps || Math.max(texture.image.width, texture.image.height) <= 1024) {
        textures.push(texture);
        continue;
      }
      let resize = resizing.get(texture.source);
      if (!resize) {
        resize = prepareMap(texture, signal);
        resizing.set(texture.source, resize);
      }
      pendingMaps++;
      void resize.then(() => {
        textures.push(texture);
        pendingMaps--;
      });
    }
  };
  collect(compileBatch());

  // Three defers uniform/attribute lookup until the first draw, even after linking.
  // Resolve these before drawing geometry so lookups don't flush a busy GPU.
  const programs = renderer.info.programs ?? [];
  const warmupEnd = performance.now() + 15000;
  let buildingDeadline = 0;
  let index = 0;
  while (index < programs.length || textures.length || pendingMaps || additions.length || queue.length ||
      (options.awaitingBuildings?.() && performance.now() < (buildingDeadline ||= performance.now() + 1800))) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (signal.aborted || gl.isContextLost() || performance.now() > warmupEnd) return;
    const deadline = performance.now() + 6;
    if (additions.length) {
      new OpeningView(scene, camera, additions.splice(0)).traverse(object => queue.push(object));
    }
    while (queue.length && performance.now() < deadline) collect(compileBatch());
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

/** A draw only submits commands. Let the driver finish the first upload-heavy frame
 * before enabling input, without blocking the browser with gl.finish(). */
export async function waitForFirstDraw(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  try {
    gl.flush();
    const deadline = performance.now() + 4000;
    while (!signal.aborted && !gl.isContextLost() && performance.now() < deadline) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (signal.aborted || gl.isContextLost() ||
          gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) return;
    }
  } finally {
    if (!gl.isContextLost()) gl.deleteSync(fence);
  }
}
