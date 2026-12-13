import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  computeAnimationLod,
  detectHardwareQualityTier,
  getQualityProfile,
  loadSavedQualityMode,
  nextQualityMode,
  QUALITY_STORAGE_KEY,
  QualityGovernor,
  syncCharacterShadowLod,
} from '../../../src/engine/qualityGovernor';

const repoRoot = path.resolve(__dirname, '../../..');

describe('detect-gpu offline benchmarks & hardware tier classification', () => {
  it('bundles all 16 detect-gpu benchmark JSON tables locally for offline Capacitor Android/iOS & Vercel', () => {
    const benchDir = path.join(repoRoot, 'public/assets/gpu-benchmarks');
    expect(fs.existsSync(benchDir)).toBe(true);
    const files = fs.readdirSync(benchDir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(16);
    expect(files).toContain('m-adreno.json');
    expect(files).toContain('m-apple.json');
    expect(files).toContain('m-apple-ipad.json');
    expect(files).toContain('m-mali.json');
    expect(files).toContain('d-intel.json');
    expect(files).toContain('d-geforce.json');
  });

  it('maps detect-gpu BENCHMARK tiers 1/2/3, caps 4GB phones thermally, and falls back offline cleanly', async () => {
    const runnerSpy = vi.fn(async () => ({
      tier: 3,
      type: 'BENCHMARK' as const,
      gpu: 'nvidia geforce rtx 4070',
      isMobile: false,
    }));
    const highDesktop = await detectHardwareQualityTier({
      formFactor: 'desktop',
      gpuTierRunner: runnerSpy,
    });
    expect(runnerSpy).toHaveBeenCalledWith(
      expect.objectContaining({ benchmarksURL: '/assets/gpu-benchmarks' }),
    );
    expect(highDesktop.tier).toBe('high');
    expect(highDesktop.gpuLabel).toContain('RTX 4070');

    const thermalCappedPhone = await detectHardwareQualityTier({
      formFactor: 'phone',
      deviceMemory: 4,
      gpuTierRunner: async () => ({
        tier: 3,
        type: 'BENCHMARK',
        gpu: 'adreno 740',
        isMobile: true,
      }),
    });
    expect(thermalCappedPhone.tier).toBe('medium');

    const midTablet = await detectHardwareQualityTier({
      formFactor: 'tablet',
      gpuTierRunner: async () => ({
        tier: 2,
        type: 'BENCHMARK',
        gpu: 'apple a14 gpu',
        isMobile: true,
      }),
    });
    expect(midTablet.tier).toBe('medium');

    const weakLaptop = await detectHardwareQualityTier({
      formFactor: 'desktop',
      hardwareConcurrency: 2,
      deviceMemory: 4,
      gpuTierRunner: async () => ({
        tier: 1,
        type: 'FALLBACK',
        gpu: 'intel(r) hd graphics 4000',
      }),
    });
    expect(weakLaptop.tier).toBe('low');

    const rejectedOffline = await detectHardwareQualityTier({
      formFactor: 'tablet',
      gpuTierRunner: async () => {
        throw new Error('offline');
      },
    });
    expect(rejectedOffline.tier).toBe('medium');
    expect(rejectedOffline.source).toBe('FALLBACK');
  });
});

describe('Distance-based Animation LOD & Character Shadow Culling', () => {
  it('throttles skeletal updates across full, half, quarter, and 1/6th distance bands', () => {
    const prof = getQualityProfile('high', 'desktop');

    // Close range (<= 24m): every single tick with full facial/eye/finger detail
    for (let tick = 0; tick < 6; tick++) {
      const close = computeAnimationLod(10, tick, 3, prof);
      expect(close.shouldAnimate).toBe(true);
      expect(close.skipFineDetail).toBe(false);
      expect(close.castShadow).toBe(true);
    }

    // Mid range (24..48m): 1/2 rate, skips micro details
    let midCount = 0;
    for (let tick = 0; tick < 12; tick++) {
      const mid = computeAnimationLod(34, tick, 5, prof);
      if (mid.shouldAnimate) midCount++;
      expect(mid.skipFineDetail).toBe(true);
      expect(mid.castShadow).toBe(true);
    }
    expect(midCount).toBe(6);

    // Far range (48..86m): 1/4 rate, castShadow disabled (> 46m)
    let quarterCount = 0;
    for (let tick = 0; tick < 12; tick++) {
      const far = computeAnimationLod(64, tick, 2, prof);
      if (far.shouldAnimate) quarterCount++;
      expect(far.skipFineDetail).toBe(true);
      expect(far.castShadow).toBe(false);
    }
    expect(quarterCount).toBe(3);

    // Horizon range (> 86m): 1/6 rate
    let sixthCount = 0;
    for (let tick = 0; tick < 12; tick++) {
      if (computeAnimationLod(110, tick, 1, prof).shouldAnimate) sixthCount++;
    }
    expect(sixthCount).toBe(2);
  });

  it('toggles character mesh castShadow cleanly without enabling shadows on ground contact-shadow discs', () => {
    const root = new THREE.Group();
    const contactDisc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    contactDisc.castShadow = false;
    const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial());
    bodyMesh.castShadow = true;
    root.add(contactDisc, bodyMesh);

    syncCharacterShadowLod(root, false);
    expect(bodyMesh.castShadow).toBe(false);
    expect(contactDisc.castShadow).toBe(false);

    syncCharacterShadowLod(root, true);
    expect(bodyMesh.castShadow).toBe(true);
    expect(contactDisc.castShadow).toBe(false);
  });
});

describe('Stepped Waterfall QualityGovernor & manual Auto/Low/Med/High persistence', () => {
  it('steps down DPR first and then drops quality tiers under sustained low FPS, recovering cleanly at high FPS', () => {
    const gov = new QualityGovernor({
      formFactor: 'desktop',
      initialMode: 'auto',
      initialHardwareTier: 'high',
    });

    // Warmup samples (6 on desktop) never trigger premature scaling during shader compile
    for (let i = 0; i < 6; i++) {
      expect(gov.ingestFpsSample(20)).toBe(false);
    }
    expect(gov.getEffectiveTier()).toBe('high');
    expect(gov.getEffectiveDprScale()).toBe(1.0);

    // First sustained low-FPS streak lowers DPR from 1.0 -> 0.9 while staying on 'high'
    let changed = false;
    for (let i = 0; i < 5; i++) {
      if (gov.ingestFpsSample(26)) changed = true;
    }
    expect(changed).toBe(true);
    expect(gov.getEffectiveTier()).toBe('high');
    expect(gov.getEffectiveDprScale()).toBe(0.9);

    // Continued sustained low FPS lowers DPR to 0.8 and then cascades tier 'high' -> 'medium' -> 'low'
    for (let i = 0; i < 40; i++) {
      gov.ingestFpsSample(24);
    }
    expect(gov.getEffectiveTier()).toBe('low');
    expect(gov.getProfile().bloomEnabled).toBe(false);
    expect(gov.getProfile().shadowUpdateStride).toBe(3);

    // Sustained 60 FPS recovers DPR and steps tier back up toward hardware ceiling ('high')
    for (let i = 0; i < 90; i++) {
      gov.ingestFpsSample(60);
    }
    expect(gov.getEffectiveTier()).toBe('high');
    expect(gov.getEffectiveDprScale()).toBe(1.0);
  });

  it('locks manual Low / Medium / High modes and persists preference to storage', () => {
    const storeMap = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
    };

    const gov = new QualityGovernor({
      formFactor: 'tablet',
      initialMode: 'auto',
      initialHardwareTier: 'high',
    });

    expect(gov.setMode('low', mockStorage)).toBe(true);
    expect(storeMap.get(QUALITY_STORAGE_KEY)).toBe('low');
    expect(loadSavedQualityMode(mockStorage)).toBe('low');
    expect(gov.getEffectiveTier()).toBe('low');

    // Manual mode never changes even if 60 FPS or 15 FPS samples arrive
    for (let i = 0; i < 30; i++) {
      expect(gov.ingestFpsSample(60)).toBe(false);
    }
    expect(gov.getEffectiveTier()).toBe('low');

    expect(nextQualityMode('auto')).toBe('low');
    expect(nextQualityMode('low')).toBe('medium');
    expect(nextQualityMode('medium')).toBe('high');
    expect(nextQualityMode('high')).toBe('auto');
  });

  it('fast-tracks phone QualityGovernor down to zero-character-shadow low tier under severe mobile frame drops', () => {
    const phoneGov = new QualityGovernor({
      formFactor: 'phone',
      initialMode: 'auto',
      initialHardwareTier: 'medium',
    });

    // 3 warmup samples + 2 severe (<28 FPS) samples immediately drops phone tier from medium -> low
    for (let i = 0; i < 3; i++) {
      expect(phoneGov.ingestFpsSample(20)).toBe(false);
    }
    let dropped = false;
    for (let i = 0; i < 2; i++) {
      if (phoneGov.ingestFpsSample(20)) dropped = true;
    }
    expect(dropped).toBe(true);
    expect(phoneGov.getEffectiveTier()).toBe('low');
    expect(phoneGov.getProfile().charShadowDist).toBe(0);
    expect(phoneGov.getProfile().ambientStepStride).toBe(3);

    const tabletGov = new QualityGovernor({
      formFactor: 'tablet',
      initialMode: 'auto',
      initialHardwareTier: 'high',
    });
    expect(tabletGov.getProfile().bloomEnabled).toBe(false);
    expect(tabletGov.getProfile().shadowUpdateStride).toBe(2);
    for (let i = 0; i < 4; i++) {
      expect(tabletGov.ingestFpsSample(22)).toBe(false);
    }
    let tabletDropped = false;
    for (let i = 0; i < 3; i++) {
      if (tabletGov.ingestFpsSample(22)) tabletDropped = true;
    }
    expect(tabletDropped).toBe(true);
    expect(tabletGov.getEffectiveTier()).toBe('medium');
  });
});
