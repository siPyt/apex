import { describe, it, expect, afterEach } from 'vitest';
import {
  INPUT,
  INPUT_LENGTH,
  UnityHost,
  detectUnityBuild,
  measureRefreshRate,
  parseUnityTelemetry,
  type UnityBuildManifest,
} from '../../../src/unity/unityBridge';
import { createInitialTelemetry } from '../../../src/engine/gameState';

const manifest: UnityBuildManifest = {
  loaderUrl: 'Build/unity-build.loader.js',
  dataUrl: 'Build/unity-build.data.unityweb',
  frameworkUrl: 'Build/unity-build.framework.js.unityweb',
  codeUrl: 'Build/unity-build.wasm.unityweb',
};

function fakeFetch(status: number, body: unknown, contentType = 'application/json'): typeof fetch {
  return (async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': contentType },
    })) as unknown as typeof fetch;
}

describe('Unity build detection', () => {
  it('returns the manifest when apex-build.json is served', async () => {
    const found = await detectUnityBuild(fakeFetch(200, manifest));
    expect(found).toEqual(manifest);
  });

  it('ignores a missing build (404)', async () => {
    expect(await detectUnityBuild(fakeFetch(404, 'not found', 'text/plain'))).toBeNull();
  });

  it('ignores SPA fallback pages that answer every path with index.html', async () => {
    expect(await detectUnityBuild(fakeFetch(200, '<!doctype html><html></html>', 'text/html'))).toBeNull();
  });

  it('rejects manifests without the four build files', async () => {
    expect(await detectUnityBuild(fakeFetch(200, { loaderUrl: 'Build/x.loader.js' }))).toBeNull();
  });

  it('treats network errors as no build', async () => {
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await detectUnityBuild(failing)).toBeNull();
  });
});

describe('Unity telemetry', () => {
  it('merges Unity telemetry into the HUD snapshot', () => {
    const prev = createInitialTelemetry();
    const next = parseUnityTelemetry(
      JSON.stringify({
        isLoadingAssets: false,
        isFlying: true,
        isBoosting: true,
        altitude: 412.5,
        speedKmh: 630,
        heldVehicleName: 'CAR',
        districtName: 'OCEAN DRIVE // VICE BEACH',
        fps: 58,
        playerX: 3187,
        playerZ: 50,
      }),
      prev,
    );
    expect(next.isLoadingAssets).toBe(false);
    expect(next.isFlying).toBe(true);
    expect(next.altitude).toBe(412.5);
    expect(next.speedKmh).toBe(630);
    expect(next.heldVehicleName).toBe('CAR');
    expect(next.districtName).toBe('OCEAN DRIVE // VICE BEACH');
    expect(next.vitals).toBe(prev.vitals);
    expect(next.activeZombieCount).toBe(0);
  });

  it('maps an empty held-vehicle name (Unity JsonUtility null) to null', () => {
    const next = parseUnityTelemetry('{"heldVehicleName":""}', createInitialTelemetry());
    expect(next.heldVehicleName).toBeNull();
  });

  it('keeps the previous snapshot on malformed JSON or bad values', () => {
    const prev = createInitialTelemetry();
    expect(parseUnityTelemetry('{oops', prev)).toBe(prev);
    const next = parseUnityTelemetry('{"altitude":"high","fps":null}', prev);
    expect(next.altitude).toBe(prev.altitude);
    expect(next.fps).toBe(prev.fps);
  });
});

describe('Unity input bridge', () => {
  afterEach(() => {
    delete window.__apexUnityInput;
  });

  const host = () => new UnityHost(document.createElement('div'), manifest, createInitialTelemetry());

  it('writes stick, ascend and held buttons into their slots (clamped)', () => {
    const h = host();
    h.setMobileMove(0.5, -2);
    h.setMobileAscend(3);
    h.setBoost(true);
    h.setMobileFiring(true);
    expect(h.input.length).toBe(INPUT_LENGTH);
    expect(h.input[INPUT.MoveX]).toBeCloseTo(0.5);
    expect(h.input[INPUT.MoveY]).toBe(-1);
    expect(h.input[INPUT.Ascend]).toBe(1);
    expect(h.input[INPUT.Boost]).toBe(1);
    expect(h.input[INPUT.Fire]).toBe(1);
    h.setMobileFiring(false);
    expect(h.input[INPUT.Fire]).toBe(0);
  });

  it('accumulates look and zoom deltas until Unity consumes them', () => {
    const h = host();
    h.rotateCameraByTouch(10, -4);
    h.rotateCameraByTouch(5, 1);
    h.zoomCameraByDelta(0.1);
    h.zoomCameraByDelta(Number.NaN);
    expect(h.input[INPUT.LookDX]).toBe(15);
    expect(h.input[INPUT.LookDY]).toBe(-3);
    expect(h.input[INPUT.Zoom]).toBeCloseTo(0.1);
  });

  it('turns one-shot actions into counters', () => {
    const h = host();
    h.toggleFlight();
    h.toggleFlight();
    h.triggerCarGrabOrThrow();
    h.triggerMeteorSlam();
    h.jump();
    expect(h.input[INPUT.Fly]).toBe(2);
    expect(h.input[INPUT.Grab]).toBe(1);
    expect(h.input[INPUT.Slam]).toBe(1);
    expect(h.input[INPUT.Jump]).toBe(1);
  });

  it('only removes the global input buffer it installed', () => {
    const h = host();
    const other = new Float32Array(INPUT_LENGTH);
    window.__apexUnityInput = other;
    h.dispose();
    expect(window.__apexUnityInput).toBe(other);
  });
});

describe('display refresh measurement', () => {
  const originalRaf = window.requestAnimationFrame;

  afterEach(() => {
    window.requestAnimationFrame = originalRaf;
  });

  /** Fake requestAnimationFrame ticking every intervalMs, plus optional per-frame delays (busy page). */
  const fakeRaf = (intervalMs: number, delays: number[] = []) => {
    let t = 1000;
    let n = 0;
    return (cb: FrameRequestCallback): number => {
      t += intervalMs + (delays.length > 0 ? delays[n % delays.length] : 0);
      n++;
      const now = t;
      setTimeout(() => cb(now), 0);
      return n;
    };
  };

  it('measures a 120 Hz phone display', async () => {
    window.requestAnimationFrame = fakeRaf(1000 / 120);
    expect(await measureRefreshRate()).toBe(120);
  });

  it('ignores occasional long frames while the page is busy loading', async () => {
    window.requestAnimationFrame = fakeRaf(1000 / 60, [0, 0, 0, 45, 0, 0, 0, 0]);
    expect(await measureRefreshRate()).toBe(60);
  });

  it('reports 0 (unknown) when frames never arrive', async () => {
    window.requestAnimationFrame = (() => 0) as typeof window.requestAnimationFrame;
    expect(await measureRefreshRate(24, 50)).toBe(0);
  });
});
