import type { GameControls } from '../engine/gameControls';
import type { TelemetrySnapshot } from '../engine/gameState';

/**
 * Hosts the Unity WebGL build of APEX (unity-project/, built with `npm run build:unity`) inside the
 * Ionic/React app and bridges the React touch deck to it.
 *
 * Input travels through `window.__apexUnityInput` (Float32Array, read every frame by
 * Assets/Plugins/WebGL/ApexBridge.jslib). Slots 2..4 accumulate and are zeroed by Unity after
 * reading; slots 8..11 are counters (a change triggers the action once).
 */
export const INPUT = {
  MoveX: 0,
  MoveY: 1,
  LookDX: 2,
  LookDY: 3,
  Zoom: 4,
  Ascend: 5,
  Boost: 6,
  Fire: 7,
  Fly: 8,
  Grab: 9,
  Slam: 10,
  Jump: 11,
  TouchUi: 12,
  /** Display refresh rate in Hz, measured before Unity starts (drives vsync-paced frame caps). */
  RefreshHz: 13,
} as const;

export const INPUT_LENGTH = 16;
export const UNITY_BUILD_BASE = '/unity-build/';

export interface UnityBuildManifest {
  loaderUrl: string;
  dataUrl: string;
  frameworkUrl: string;
  codeUrl: string;
  companyName?: string;
  productName?: string;
  productVersion?: string;
}

export interface UnityInstance {
  Quit(): Promise<void>;
}

export interface UnityHostCallbacks {
  onTelemetry?: (snapshot: TelemetrySnapshot) => void;
  onProgress?: (progress: number) => void;
  onReady?: () => void;
  onError?: (error: unknown) => void;
}

declare global {
  interface Window {
    __apexUnityInput?: Float32Array;
    __apexUnityTelemetry?: (json: string) => void;
    __apexUnityReady?: () => void;
    createUnityInstance?: (
      canvas: HTMLCanvasElement,
      config: Record<string, unknown>,
      onProgress?: (progress: number) => void,
    ) => Promise<UnityInstance>;
  }
}

/**
 * Touch is the primary input (phones, tablets). Touchscreen laptops that also have a mouse or trackpad
 * count as desktop, so they keep mouse-look and desktop quality.
 */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  if (window.matchMedia('(pointer: coarse)').matches) return true;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  return touchPoints > 0 && !window.matchMedia('(any-pointer: fine)').matches;
}

/** Looks for public/unity-build/apex-build.json (written by the Unity build pipeline). */
export async function detectUnityBuild(
  fetchImpl: typeof fetch = fetch,
  base: string = UNITY_BUILD_BASE,
): Promise<UnityBuildManifest | null> {
  try {
    const res = await fetchImpl(`${base}apex-build.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    // SPA hosts answer unknown paths with index.html; that is not a build.
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) return null;
    const data = (await res.json()) as Partial<UnityBuildManifest> | null;
    if (
      !data ||
      typeof data.loaderUrl !== 'string' ||
      typeof data.dataUrl !== 'string' ||
      typeof data.frameworkUrl !== 'string' ||
      typeof data.codeUrl !== 'string'
    ) {
      return null;
    }
    return data as UnityBuildManifest;
  } catch {
    return null;
  }
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** Merges a telemetry JSON message from Unity into the React HUD snapshot. */
export function parseUnityTelemetry(json: string, previous: TelemetrySnapshot): TelemetrySnapshot {
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return previous;
    raw = parsed as Record<string, unknown>;
  } catch {
    return previous;
  }
  const held = raw.heldVehicleName;
  return {
    ...previous,
    isLoadingAssets: bool(raw.isLoadingAssets, previous.isLoadingAssets),
    isFlying: bool(raw.isFlying, previous.isFlying),
    isBoosting: bool(raw.isBoosting, previous.isBoosting),
    altitude: num(raw.altitude, previous.altitude),
    speedKmh: num(raw.speedKmh, previous.speedKmh),
    heldVehicleName: typeof held === 'string' && held.length > 0 ? held : null,
    nearbyVehiclePrompt: bool(raw.nearbyVehiclePrompt, previous.nearbyVehiclePrompt),
    activeZombieCount: 0,
    endangeredCivilians: 0,
    districtName: typeof raw.districtName === 'string' && raw.districtName ? raw.districtName : previous.districtName,
    fps: num(raw.fps, previous.fps),
    pointerLocked: bool(raw.pointerLocked, previous.pointerLocked),
    playerX: num(raw.playerX, previous.playerX),
    playerZ: num(raw.playerZ, previous.playerZ),
    playerHeading: num(raw.playerHeading, previous.playerHeading),
  };
}

/** Display refresh rate (median requestAnimationFrame rate) in Hz, or 0 when it can't be measured. */
export function measureRefreshRate(samples = 24, timeoutMs = 1500): Promise<number> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      resolve(0);
      return;
    }
    const intervals: number[] = [];
    let last = -1;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (intervals.length < 5) {
        resolve(0);
        return;
      }
      const sorted = [...intervals].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      resolve(median > 0 ? Math.round(1000 / median) : 0);
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const tick = (t: number): void => {
      if (done) return;
      if (last >= 0) intervals.push(t - last);
      last = t;
      if (intervals.length >= samples) finish();
      else window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  });
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-apex-unity="${src}"]`);
    if (existing && typeof window.createUnityInstance === 'function') {
      resolve();
      return;
    }
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
    if (!existing) {
      script.src = src;
      script.async = true;
      script.dataset.apexUnity = src;
      document.body.appendChild(script);
    }
  });
}

const clamp1 = (v: number): number => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

export class UnityHost implements GameControls {
  readonly input = new Float32Array(INPUT_LENGTH);
  readonly canvas: HTMLCanvasElement;
  private instance: UnityInstance | null = null;
  private disposed = false;
  private telemetry: TelemetrySnapshot;

  constructor(
    private readonly container: HTMLElement,
    private readonly manifest: UnityBuildManifest,
    initialTelemetry: TelemetrySnapshot,
    private readonly callbacks: UnityHostCallbacks = {},
    private readonly base: string = UNITY_BUILD_BASE,
  ) {
    this.telemetry = initialTelemetry;
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'apex-unity-canvas';
    this.canvas.tabIndex = -1;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    this.input[INPUT.TouchUi] = isTouchDevice() ? 1 : 0;
  }

  async start(): Promise<void> {
    try {
      window.__apexUnityInput = this.input;
      window.__apexUnityTelemetry = this.onTelemetryJson;
      window.__apexUnityReady = this.onUnityReady;
      this.container.appendChild(this.canvas);

      const [refreshHz] = await Promise.all([
        measureRefreshRate(),
        loadScript(this.base + this.manifest.loaderUrl),
      ]);
      this.input[INPUT.RefreshHz] = refreshHz;
      if (this.disposed) return;
      const create = window.createUnityInstance;
      if (typeof create !== 'function') throw new Error('Unity loader did not define createUnityInstance');

      const touch = isTouchDevice();
      const dpr = typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : 1;
      const instance = await create(
        this.canvas,
        {
          dataUrl: this.base + this.manifest.dataUrl,
          frameworkUrl: this.base + this.manifest.frameworkUrl,
          codeUrl: this.base + this.manifest.codeUrl,
          streamingAssetsUrl: this.base + 'StreamingAssets',
          companyName: this.manifest.companyName ?? 'Graven',
          productName: this.manifest.productName ?? 'APEX Leonida',
          productVersion: this.manifest.productVersion ?? '1.0',
          // Phones: cap the backbuffer so the GPU isn't rendering 3x retina pixels (heat + lag).
          devicePixelRatio: Math.min(dpr, touch ? 1.5 : 2),
          matchWebGLToCanvasSize: true,
          webglContextAttributes: {
            powerPreference: 'high-performance',
            antialias: false,
            alpha: false,
            preserveDrawingBuffer: false,
          },
        },
        (progress) => this.callbacks.onProgress?.(progress),
      );
      if (this.disposed) {
        instance.Quit().catch(() => undefined);
        return;
      }
      this.instance = instance;
    } catch (error) {
      if (!this.disposed) this.callbacks.onError?.(error);
    }
  }

  private readonly onTelemetryJson = (json: string): void => {
    if (this.disposed) return;
    this.telemetry = parseUnityTelemetry(json, this.telemetry);
    this.callbacks.onTelemetry?.(this.telemetry);
  };

  private readonly onUnityReady = (): void => {
    if (!this.disposed) this.callbacks.onReady?.();
  };

  setMobileMove(x: number, y: number): void {
    this.input[INPUT.MoveX] = clamp1(x);
    this.input[INPUT.MoveY] = clamp1(y);
  }

  rotateCameraByTouch(dx: number, dy: number): void {
    if (Number.isFinite(dx)) this.input[INPUT.LookDX] += dx;
    if (Number.isFinite(dy)) this.input[INPUT.LookDY] += dy;
  }

  zoomCameraByDelta(delta: number): void {
    if (Number.isFinite(delta)) this.input[INPUT.Zoom] += delta;
  }

  setMobileFiring(active: boolean): void {
    this.input[INPUT.Fire] = active ? 1 : 0;
  }

  triggerCarGrabOrThrow(): void {
    this.input[INPUT.Grab] += 1;
  }

  triggerMeteorSlam(): void {
    this.input[INPUT.Slam] += 1;
  }

  toggleFlight(): void {
    this.input[INPUT.Fly] += 1;
  }

  jump(): void {
    this.input[INPUT.Jump] += 1;
  }

  triggerJumpOrVault(): void {
    this.jump();
  }

  setMobileAscend(dir: number): void {
    this.input[INPUT.Ascend] = clamp1(dir);
  }

  setBoost(active: boolean): void {
    this.input[INPUT.Boost] = active ? 1 : 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (window.__apexUnityInput === this.input) delete window.__apexUnityInput;
    if (window.__apexUnityTelemetry === this.onTelemetryJson) delete window.__apexUnityTelemetry;
    if (window.__apexUnityReady === this.onUnityReady) delete window.__apexUnityReady;
    const instance = this.instance;
    this.instance = null;
    const canvas = this.canvas;
    if (instance) {
      instance
        .Quit()
        .catch(() => undefined)
        .finally(() => canvas.remove());
    } else {
      canvas.remove();
    }
  }
}
