import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpeningView, prepareOpeningView, primeActorShadows, waitForFirstDraw } from '../../../src/engine/sceneWarmup';
import { TerrainPatch } from '../../../src/engine/world/parksHillsAndMountains';
import { setApexDriving } from '../../../src/engine/imageCharacterForge';

it('submits one shadow caster per actor variant and restores its previous visibility settings', () => {
  const scene = new THREE.Scene();
  const main = new THREE.SkinnedMesh();
  const duplicate = new THREE.SkinnedMesh();
  const textured = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  const hidden = new THREE.SkinnedMesh();
  hidden.visible = false;
  textured.castShadow = true;
  scene.add(main, duplicate, textured, hidden);
  const restore = primeActorShadows(scene);
  expect(main.castShadow).toBe(true);
  expect(main.frustumCulled).toBe(false);
  expect(duplicate.castShadow).toBe(false);
  expect(textured.frustumCulled).toBe(false);
  expect(hidden.castShadow).toBe(false);
  restore();
  expect(main.castShadow).toBe(false);
  expect(main.frustumCulled).toBe(true);
  expect(textured.castShadow).toBe(true);
  expect(textured.frustumCulled).toBe(true);
});

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 600);
  const previous = new THREE.WebGLRenderTarget();
  const complete = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  const gl = {
    isContextLost: vi.fn(() => false),
    getExtension: vi.fn(() => ({ COMPLETION_STATUS_KHR: 1 } as object | null)),
    getProgramParameter: complete,
  };
  const lookup = vi.fn();
  const frames = vi.fn((callback: FrameRequestCallback) => callback(0));
  vi.stubGlobal('requestAnimationFrame', frames);
  const a = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const b = a.clone();
  a.needsUpdate = b.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: a, normalMap: a, aoMap: previous.texture });
  const render = {
    getContext: () => gl,
    getRenderTarget: () => previous,
    setRenderTarget: vi.fn(),
    initTexture: vi.fn(),
    compile: vi.fn((view: THREE.Group) => {
      view.traverse(() => {});
      return new Set([mat]);
    }),
    properties: { get: () => ({ uniforms: { extra: { value: b } } }) },
    info: { programs: [{ program: {}, getUniforms: lookup }] },
  };
  const abort = new AbortController();
  const run = (extra?: THREE.Object3D[]) => prepareOpeningView(
    render as unknown as THREE.WebGLRenderer, scene, camera, null, abort.signal, extra);
  return { scene, camera, render, run, abort, previous, frames, lookup, a, b, gl };
}

describe('Opening camera preparation', () => {
  it('includes nearby, visible and uncullable drawables while respecting layers and visibility', () => {
    const { scene, camera } = setup();
    const near = new THREE.Mesh(), far = new THREE.Mesh(), behind = new THREE.Mesh();
    const other = new THREE.Mesh(), hidden = new THREE.Mesh();
    const sprite = new THREE.Sprite(), always = new THREE.Points();
    near.position.z = 5;
    far.position.z = sprite.position.z = -200;
    behind.position.z = always.position.z = 200;
    always.frustumCulled = false;
    other.layers.set(1);
    hidden.visible = false;
    scene.add(near, far, behind, other, hidden, sprite, always);
    scene.updateMatrixWorld();
    const seen: THREE.Object3D[] = [];
    new OpeningView(scene, camera).traverse(object => seen.push(object));
    expect(seen).toEqual([near, far, sprite, always]);
    const late: THREE.Object3D[] = [];
    new OpeningView(scene, camera, [behind, hidden]).traverse(object => late.push(object));
    expect(late).toEqual([behind]);
    expect(behind.parent).toBe(scene);
  });

  it('polls for completion before uniform lookup and uploads standard and custom maps once', async () => {
    const { run, render, frames, lookup, previous, a, b } = setup();
    await run();
    expect(frames.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(lookup).toHaveBeenCalledOnce();
    expect(render.initTexture).toHaveBeenCalledTimes(2);
    expect(render.initTexture).toHaveBeenCalledWith(a);
    expect(render.initTexture).toHaveBeenCalledWith(b);
    expect(render.setRenderTarget).toHaveBeenLastCalledWith(previous);
  });

  it('drains incoming assets with no parallel compiler extension', async () => {
    const { run, gl, render, lookup } = setup();
    gl.getExtension.mockReturnValue(null);
    const extra = [new THREE.Group()];
    await run(extra);
    expect(extra).toHaveLength(0);
    expect(render.compile).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenCalledOnce();
    expect(gl.getProgramParameter).not.toHaveBeenCalled();
  });

  it('restores the render target after compiler failure and stops on abort or context loss', async () => {
    const { render, previous, run, abort, lookup, gl } = setup();
    render.compile.mockImplementationOnce(() => { throw new Error('compile failed'); });
    await expect(run()).rejects.toThrow('compile failed');
    expect(render.setRenderTarget).toHaveBeenLastCalledWith(previous);
    gl.isContextLost.mockReturnValueOnce(true);
    await run();
    const work = run();
    abort.abort();
    await work;
    expect(lookup).not.toHaveBeenCalled();
    expect(render.initTexture).not.toHaveBeenCalled();
  });

  it('yields between GPU completion polls and releases the fence on abort', async () => {
    const { gl, frames, abort } = setup();
    const sync = {
      ...gl, fenceSync: vi.fn(() => ({})), flush: vi.fn(), deleteSync: vi.fn(),
      clientWaitSync: vi.fn().mockReturnValueOnce(0).mockReturnValue(1), TIMEOUT_EXPIRED: 0,
    };
    const ctx = sync as unknown as WebGL2RenderingContext;
    await waitForFirstDraw(ctx, abort.signal);
    expect(frames).toHaveBeenCalledTimes(2);
    expect(sync.flush).toHaveBeenCalledOnce();
    expect(sync.deleteSync).toHaveBeenCalledOnce();
    const task = waitForFirstDraw(ctx, abort.signal);
    abort.abort();
    await task;
    expect(sync.clientWaitSync).toHaveBeenCalledTimes(2);
    expect(sync.deleteSync).toHaveBeenCalledTimes(2);
  });

  it('uses one resized bitmap for two views of a shared static texture', async () => {
    const { render, abort, scene, camera } = setup();
    class Bitmap { width = 2048; height = 1024; }
    const small = { width: 1024, height: 512 };
    vi.stubGlobal('ImageBitmap', Bitmap);
    const resize = vi.fn().mockResolvedValue(small);
    vi.stubGlobal('createImageBitmap', resize);
    const map = new THREE.Texture(new Bitmap() as ImageBitmap);
    map.needsUpdate = true;
    const shared = map.clone();
    render.compile.mockReturnValue(new Set([new THREE.MeshStandardMaterial({ map, normalMap: shared })]));
    await prepareOpeningView(render as unknown as THREE.WebGLRenderer, scene, camera, null, abort.signal,
      [], { reduceMaps: true });
    expect(resize).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resizeWidth: 1024, resizeHeight: 512,
    }));
    expect(map.image).toBe(small);
    expect(shared.image).toBe(small);
  });
});

it('keeps exact ground nearby and draws fewer triangles on distant terrain', () => {
  const geometry = new THREE.PlaneGeometry(800, 400, 20, 10).rotateX(-Math.PI / 2);
  const terrain = new TerrainPatch(geometry, new THREE.MeshStandardMaterial(), 21, 4);
  const camera = new THREE.PerspectiveCamera();
  const [full, far] = terrain.children as THREE.Mesh[];
  camera.position.set(1000, 5, 0);
  camera.updateMatrixWorld();
  terrain.update(camera);
  expect(full.visible).toBe(false);
  expect(far.visible).toBe(true);
  expect(far.geometry.index!.count).toBeLessThan(geometry.index!.count / 8);
  expect(Math.max(...far.geometry.index!.array)).toBe(geometry.attributes.position.count - 1);
  camera.position.set(460, 5, 0);
  camera.updateMatrixWorld();
  terrain.update(camera);
  expect(full.visible).toBe(true);
  expect(far.visible).toBe(false);
});

it('keeps the same light count when entering and leaving a vehicle', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), auraLight = new THREE.PointLight();
  auraLight.position.set(0, 1.15, 0.75);
  root.add(auraLight);
  scene.add(root);
  for (const driving of [true, false, true, false]) {
    setApexDriving({ root, auraLight }, scene, driving);
    const lights: THREE.Light[] = [];
    scene.traverseVisible(o => { if (o instanceof THREE.Light) lights.push(o); });
    expect(lights).toEqual([auraLight]);
    expect(root.visible).toBe(!driving);
    expect(auraLight.parent).toBe(driving ? scene : root);
    expect(auraLight.position.toArray()).toEqual([0, 1.15, 0.75]);
    if (driving) expect(auraLight.intensity).toBe(0);
  }
});
