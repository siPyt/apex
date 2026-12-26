import { getGPUTier, type GetGPUTier, type TierResult } from 'detect-gpu';
import type * as THREE from 'three';

export type QualityMode = 'auto' | 'low' | 'medium' | 'high';
export type QualityTier = 'low' | 'medium' | 'high';
export type DeviceFormFactor = 'phone' | 'tablet' | 'desktop';

export const QUALITY_MODE_ORDER: readonly QualityMode[] = ['auto', 'low', 'medium', 'high'];
export const QUALITY_STORAGE_KEY = 'apex.qualityMode';

const TIER_RANK: Record<QualityTier, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

export interface QualityProfile {
  tier: QualityTier;
  /** Base internal 3D resolution multiplier before fine DRS stepping. */
  dprScale: number;
  bloomEnabled: boolean;
  sharpenEnabled: boolean;
  fxaaEnabled: boolean;
  /** Frames between directional sun shadow-map renders (1 = every frame, 2 = half-rate, 3 = third-rate). */
  shadowUpdateStride: number;
  /** Half-extent (meters) of the directional sun shadow camera box. */
  shadowFrustumRadius: number;
  /** Full-rate (every frame) 24-bone animation + eye saccades, fingers & facial morphs within this distance. */
  animFullDist: number;
  /** Half-rate (every 2nd frame) skeleton update, skipping eye/finger/morph micro-details. */
  animHalfDist: number;
  /** Quarter-rate (every 4th frame) skeleton update; beyond this uses 1/6th-rate updates. */
  animQuarterDist: number;
  /** Distance beyond which character SkinnedMeshes stop casting sun shadows (ground contact shadow stays). */
  charShadowDist: number;
  /** Frame stride for distant instanced crowd/wildlife stepping (dt is accumulated so speed matches 1:1). */
  ambientStepStride: number;
  /** Frame stride for hero cape vertex normal recomputation. */
  capeNormalStride: number;
}

export interface AnimationLodDecision {
  shouldAnimate: boolean;
  skipFineDetail: boolean;
  castShadow: boolean;
}

export interface HardwareDetectionResult {
  tier: QualityTier;
  gpuLabel: string;
  rawTier: number;
  source: TierResult['type'];
}

export function isValidQualityMode(val: unknown): val is QualityMode {
  return val === 'auto' || val === 'low' || val === 'medium' || val === 'high';
}

export function loadSavedQualityMode(
  storage?: Pick<Storage, 'getItem'> | null,
): QualityMode {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    const raw = store?.getItem(QUALITY_STORAGE_KEY);
    if (isValidQualityMode(raw)) return raw;
  } catch {
    // Ignore storage access errors in restricted WebViews / private mode
  }
  return 'auto';
}

export function saveQualityMode(
  mode: QualityMode,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    store?.setItem(QUALITY_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access errors in restricted WebViews / private mode
  }
}

export function nextQualityMode(current: QualityMode): QualityMode {
  const idx = QUALITY_MODE_ORDER.indexOf(current);
  return QUALITY_MODE_ORDER[(idx + 1) % QUALITY_MODE_ORDER.length];
}

export function getQualityProfile(
  tier: QualityTier,
  formFactor: DeviceFormFactor,
): QualityProfile {
  const isPhone = formFactor === 'phone';
  const isTablet = formFactor === 'tablet';
  const isDesktop = formFactor === 'desktop';

  if (tier === 'high') {
    return {
      tier: 'high',
      dprScale: isPhone ? 0.92 : isTablet ? 0.96 : 1.0,
      bloomEnabled: isDesktop,
      sharpenEnabled: !isPhone,
      fxaaEnabled: isDesktop,
      shadowUpdateStride: isDesktop ? 1 : 2,
      shadowFrustumRadius: isPhone ? 46 : isTablet ? 72 : 102,
      animFullDist: isPhone ? 16 : isTablet ? 20 : 24,
      animHalfDist: isPhone ? 32 : isTablet ? 42 : 48,
      animQuarterDist: isPhone ? 56 : isTablet ? 72 : 86,
      charShadowDist: isPhone ? 22 : isTablet ? 34 : 46,
      ambientStepStride: isPhone ? 2 : 1,
      capeNormalStride: isDesktop ? 1 : 2,
    };
  }

  if (tier === 'medium') {
    return {
      tier: 'medium',
      dprScale: isPhone ? 0.80 : isTablet ? 0.85 : 0.88,
      bloomEnabled: false,
      sharpenEnabled: isDesktop,
      fxaaEnabled: isDesktop,
      shadowUpdateStride: isPhone ? 3 : 2,
      shadowFrustumRadius: isPhone ? 40 : isTablet ? 60 : 76,
      animFullDist: isPhone ? 12 : isTablet ? 16 : 18,
      animHalfDist: isPhone ? 24 : isTablet ? 32 : 38,
      animQuarterDist: isPhone ? 44 : isTablet ? 58 : 68,
      charShadowDist: isPhone ? 14 : isTablet ? 24 : 30,
      ambientStepStride: isDesktop ? 1 : 2,
      capeNormalStride: isPhone ? 3 : 2,
    };
  }

  return {
    tier: 'low',
    dprScale: isPhone ? 0.68 : 0.74,
    bloomEnabled: false,
    sharpenEnabled: false,
    fxaaEnabled: false,
    shadowUpdateStride: 3,
    shadowFrustumRadius: isPhone ? 34 : isTablet ? 46 : 56,
    animFullDist: isPhone ? 9 : 13,
    animHalfDist: isPhone ? 18 : 28,
    animQuarterDist: isPhone ? 34 : 50,
    charShadowDist: isDesktop ? 18 : 0,
    ambientStepStride: isPhone ? 3 : 2,
    capeNormalStride: 4,
  };
}

/** Integrated laptop GPUs can score highly on the small benchmark scene but
 * share memory bandwidth with the CPU in the full city. */
export function isBudgetGpu(label: string): boolean {
  return /swiftshader|llvmpipe|software|basic render|intel.*(iris|uhd|hd graphics)/i.test(label);
}

function classifyFallbackHeuristic(
  gpuString: string | undefined,
  formFactor: DeviceFormFactor,
  hardwareConcurrency?: number,
  deviceMemory?: number,
): QualityTier {
  const gpu = (gpuString ?? '').toLowerCase();

  if (
    isBudgetGpu(gpu) ||
    gpu.includes('mali-t') ||
    gpu.includes('mali-g5') ||
    gpu.includes('mali-4') ||
    gpu.includes('powervr') ||
    gpu.includes('adreno (tm) 5') ||
    gpu.includes('adreno (tm) 61')
  ) {
    return 'low';
  }

  if ((deviceMemory !== undefined && deviceMemory <= 3) || (hardwareConcurrency !== undefined && hardwareConcurrency <= 2)) {
    return 'low';
  }

  if (
    gpu.includes('rtx') ||
    gpu.includes('radeon rx') ||
    gpu.includes('apple m1') ||
    gpu.includes('apple m2') ||
    gpu.includes('apple m3') ||
    gpu.includes('apple m4') ||
    gpu.includes('adreno (tm) 74') ||
    gpu.includes('adreno (tm) 75') ||
    gpu.includes('adreno (tm) 8')
  ) {
    return formFactor === 'phone' ? 'medium' : 'high';
  }

  if (formFactor === 'phone') {
    return (deviceMemory ?? 6) <= 4 ? 'low' : 'medium';
  }
  if (formFactor === 'tablet') {
    return 'medium';
  }
  const cores = hardwareConcurrency ?? 4;
  const mem = deviceMemory ?? 8;
  return cores >= 8 && mem >= 8 ? 'high' : cores <= 4 && mem <= 4 ? 'low' : 'medium';
}

export interface DetectHardwareOptions {
  glContext?: WebGLRenderingContext | WebGL2RenderingContext | null;
  formFactor: DeviceFormFactor;
  benchmarksURL?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  gpuTierRunner?: (opts?: GetGPUTier) => Promise<TierResult>;
}

/**
 * Queries `detect-gpu` against bundled offline benchmark tables (`/assets/gpu-benchmarks`)
 * and combines with hardware heuristics when privacy browsers mask the GPU model name.
 */
export async function detectHardwareQualityTier(
  options: DetectHardwareOptions,
): Promise<HardwareDetectionResult> {
  const runner = options.gpuTierRunner ?? getGPUTier;
  const cores =
    options.hardwareConcurrency ??
    (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined);
  const mem =
    options.deviceMemory ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined);

  try {
    const res = await runner({
      glContext: options.glContext ?? undefined,
      benchmarksURL: options.benchmarksURL ?? '/assets/gpu-benchmarks',
      failIfMajorPerformanceCaveat: false,
    });

    const label = res.gpu ? res.gpu.toUpperCase() : `${options.formFactor.toUpperCase()} GPU`;

    if (isBudgetGpu(label) || res.type === 'BLOCKLISTED' || res.type === 'WEBGL_UNSUPPORTED') {
      return { tier: 'low', gpuLabel: label, rawTier: 0, source: res.type };
    }

    if (res.type === 'BENCHMARK') {
      let tier: QualityTier =
        res.tier >= 3 ? 'high' : res.tier === 2 ? 'medium' : 'low';
      // Keep compact phones thermally stable on sustained sessions unless manually forced to HIGH
      if (options.formFactor === 'phone' && tier === 'high' && (mem !== undefined && mem <= 4)) {
        tier = 'medium';
      }
      return { tier, gpuLabel: label, rawTier: res.tier, source: res.type };
    }

    const fallbackTier = classifyFallbackHeuristic(res.gpu, options.formFactor, cores, mem);
    return {
      tier: fallbackTier,
      gpuLabel: label,
      rawTier: res.tier,
      source: res.type,
    };
  } catch {
    const fallbackTier = classifyFallbackHeuristic(undefined, options.formFactor, cores, mem);
    return {
      tier: fallbackTier,
      gpuLabel: `${options.formFactor.toUpperCase()} GPU`,
      rawTier: 1,
      source: 'FALLBACK',
    };
  }
}

const _sharedLodDecision: AnimationLodDecision = {
  shouldAnimate: true,
  skipFineDetail: false,
  castShadow: true,
};

/**
 * Distance-based Animation LOD:
 * - `0..animFullDist`: full frame rate + eye saccades, fingers & facial morphs.
 * - `animFullDist..animHalfDist`: 1/2 rate, skips micro facial/finger/eye work.
 * - `animHalfDist..animQuarterDist`: 1/4 rate, skips micro work.
 * - `> animQuarterDist`: 1/6 rate, skips micro work.
 */
export function computeAnimationLod(
  distMeters: number,
  animTick: number,
  entityId: number,
  profile: QualityProfile,
  out: AnimationLodDecision = _sharedLodDecision,
): AnimationLodDecision {
  let stride = 1;
  let skipFineDetail = false;

  if (distMeters <= profile.animFullDist) {
    stride = 1;
    skipFineDetail = false;
  } else if (distMeters <= profile.animHalfDist) {
    stride = 2;
    skipFineDetail = true;
  } else if (distMeters <= profile.animQuarterDist) {
    stride = 4;
    skipFineDetail = true;
  } else {
    stride = 6;
    skipFineDetail = true;
  }

  out.shouldAnimate = stride === 1 || (animTick + Math.abs(entityId)) % stride === 0;
  out.skipFineDetail = skipFineDetail;
  out.castShadow = distMeters <= profile.charShadowDist;
  return out;
}

/**
 * Toggles character shadow casting only when crossing the shadow LOD boundary,
 * preserving meshes that never cast shadows (ground contact shadow discs, floating HP bars).
 */
export function syncCharacterShadowLod(root: THREE.Object3D, castShadow: boolean): void {
  if (root.userData.__apexShadowLodState === castShadow) return;
  root.userData.__apexShadowLodState = castShadow;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData.__apexOrigCastShadow === undefined) {
      mesh.userData.__apexOrigCastShadow = Boolean(mesh.castShadow);
    }
    mesh.castShadow = castShadow && Boolean(mesh.userData.__apexOrigCastShadow);
  });
}

/**
 * Stepped "Waterfall" Adaptive Quality Governor:
 * 1. Starts at the hardware-detected tier (`detect-gpu`) when mode is `'auto'`.
 * 2. Under sustained low FPS, lowers internal DPR in gentle steps (`1.0 -> 0.90 -> 0.80`) first,
 *    then drops one quality tier (`high -> medium -> low`) if frame time is still heavy.
 * 3. Recovers DPR and tier upward only after wide high-FPS hysteresis so it never oscillates.
 * 4. Locks directly to `'low' | 'medium' | 'high'` when chosen by the player.
 */
export class QualityGovernor {
  public readonly formFactor: DeviceFormFactor;
  private mode: QualityMode;
  private hardwareTier: QualityTier;
  private autoTier: QualityTier;
  private fineDprMultiplier = 1.0;
  private gpuLabel: string;

  private warmupSamples = 0;
  private cooldownSamples = 0;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;

  constructor(options: {
    formFactor: DeviceFormFactor;
    initialMode?: QualityMode;
    initialHardwareTier?: QualityTier;
  }) {
    this.formFactor = options.formFactor;
    this.mode = options.initialMode ?? loadSavedQualityMode();
    this.hardwareTier =
      options.initialHardwareTier ??
      (options.formFactor === 'desktop' ? 'high' : 'medium');
    this.autoTier = this.hardwareTier;
    this.gpuLabel = `${options.formFactor.toUpperCase()} GPU`;
  }

  public getMode(): QualityMode {
    return this.mode;
  }

  public getHardwareTier(): QualityTier {
    return this.hardwareTier;
  }

  public getGpuLabel(): string {
    return this.gpuLabel;
  }

  public getEffectiveTier(): QualityTier {
    return this.mode === 'auto' ? this.autoTier : this.mode;
  }

  public getProfile(): QualityProfile {
    return getQualityProfile(this.getEffectiveTier(), this.formFactor);
  }

  public getEffectiveDprScale(): number {
    const base = this.getProfile().dprScale;
    return this.mode === 'auto'
      ? Math.max(0.62, Number((base * this.fineDprMultiplier).toFixed(3)))
      : base;
  }

  public applyHardwareDetection(result: HardwareDetectionResult): boolean {
    const prevTier = this.getEffectiveTier();
    const prevDpr = this.getEffectiveDprScale();
    this.hardwareTier = result.tier;
    this.gpuLabel = result.gpuLabel;

    if (this.mode === 'auto') {
      this.autoTier = result.tier;
      this.fineDprMultiplier = 1.0;
      this.lowFpsStreak = 0;
      this.highFpsStreak = 0;
    }

    return (
      this.getEffectiveTier() !== prevTier ||
      Math.abs(this.getEffectiveDprScale() - prevDpr) > 0.005
    );
  }

  public setMode(
    nextMode: QualityMode,
    storage?: Pick<Storage, 'setItem'> | null,
  ): boolean {
    if (!isValidQualityMode(nextMode)) return false;
    const prevTier = this.getEffectiveTier();
    const prevDpr = this.getEffectiveDprScale();

    this.mode = nextMode;
    this.lowFpsStreak = 0;
    this.highFpsStreak = 0;
    this.cooldownSamples = 0;
    this.fineDprMultiplier = 1.0;
    if (nextMode === 'auto') {
      this.autoTier = this.hardwareTier;
    }
    saveQualityMode(nextMode, storage);

    return (
      this.getEffectiveTier() !== prevTier ||
      Math.abs(this.getEffectiveDprScale() - prevDpr) > 0.005
    );
  }

  /**
   * Ingests a ~0.5s averaged FPS window. Returns `true` when effective DPR or quality tier changed.
   */
  public ingestFpsSample(fps: number): boolean {
    if (this.mode !== 'auto' || !Number.isFinite(fps) || fps <= 0) {
      return false;
    }

    const isPhone = this.formFactor === 'phone';
    const isMobile = this.formFactor !== 'desktop';
    // Don't spend tens of seconds stepping through resolution changes at single-digit FPS.
    if (fps < 18 && this.autoTier !== 'low' && this.warmupSamples >= 2) {
      this.autoTier = 'low';
      this.fineDprMultiplier = 1;
      this.cooldownSamples = 4;
      this.lowFpsStreak = this.highFpsStreak = 0;
      return true;
    }
    const warmupReq = isPhone ? 3 : isMobile ? 4 : 6;
    if (this.warmupSamples < warmupReq) {
      this.warmupSamples++;
      return false;
    }

    if (this.cooldownSamples > 0) {
      this.cooldownSamples--;
      return false;
    }

    const lowThresh = isPhone ? 44 : isMobile ? 40 : 36;
    const highThresh = isMobile ? 57 : 55;
    const lowStreakReq = isPhone ? 2 : isMobile ? 3 : 4;
    const highStreakReq = isMobile ? 14 : 10;

    if (fps < lowThresh) {
      this.lowFpsStreak++;
      this.highFpsStreak = 0;
      if (this.lowFpsStreak >= lowStreakReq) {
        this.lowFpsStreak = 0;
        // Severe lag (< 28 FPS) on phone or tablet jumps straight down a quality tier to rescue playability immediately
        if (isMobile && fps < 28 && this.autoTier !== 'low') {
          this.autoTier = this.autoTier === 'high' ? 'medium' : 'low';
          this.fineDprMultiplier = 0.88;
          this.cooldownSamples = 2;
          return true;
        }
        if (this.fineDprMultiplier > 0.81) {
          this.fineDprMultiplier = Math.max(
            0.8,
            Number((this.fineDprMultiplier - 0.1).toFixed(2)),
          );
          this.cooldownSamples = isMobile ? 2 : 3;
          return true;
        }
        if (this.autoTier !== 'low') {
          this.autoTier = this.autoTier === 'high' ? 'medium' : 'low';
          this.fineDprMultiplier = 0.95;
          this.cooldownSamples = isMobile ? 2 : 4;
          return true;
        }
      }
      return false;
    }

    if (fps >= highThresh) {
      this.lowFpsStreak = 0;
      this.highFpsStreak++;
      if (this.highFpsStreak >= highStreakReq) {
        this.highFpsStreak = 0;
        if (this.fineDprMultiplier < 0.99) {
          this.fineDprMultiplier = Math.min(
            1.0,
            Number((this.fineDprMultiplier + 0.1).toFixed(2)),
          );
          this.cooldownSamples = 4;
          return true;
        }
        if (TIER_RANK[this.autoTier] < TIER_RANK[this.hardwareTier]) {
          this.autoTier = this.autoTier === 'low' ? 'medium' : 'high';
          this.fineDprMultiplier = 0.9;
          this.cooldownSamples = 6;
          return true;
        }
      }
      return false;
    }

    this.lowFpsStreak = 0;
    this.highFpsStreak = 0;
    return false;
  }
}
