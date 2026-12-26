import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpeningView, prepareOpeningView } from '../../../src/engine/sceneWarmup';
import { setApexDriving } from '../../../src/engine/imageCharacterForge';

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
    compile: vi.fn(() => new Set([mat])),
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
