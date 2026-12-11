import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileTouchDeck } from '../../../src/components/MobileTouchDeck';
import type { GameControls } from '../../../src/engine/gameControls';
import { createInitialTelemetry } from '../../../src/engine/gameState';
import { createLeonidaColorGradePass } from '../../../src/engine/leonidaColorGradePass';

const repoRoot = path.resolve(__dirname, '../../..');

function makeControlsMock(): GameControls {
  return {
    setMobileMove: vi.fn(),
    rotateCameraByTouch: vi.fn(),
    zoomCameraByDelta: vi.fn(),
    setMobileFiring: vi.fn(),
    triggerPunch: vi.fn(),
    triggerCarGrabOrThrow: vi.fn(),
    triggerMeteorSlam: vi.fn(),
    toggleFlight: vi.fn(),
    setMobileAscend: vi.fn(),
    setBoost: vi.fn(),
    toggleEnterExitVehicle: vi.fn(),
    setMobileBrake: vi.fn(),
    triggerCarHorn: vi.fn(),
    triggerInteriorInteraction: vi.fn(),
    triggerJumpOrVault: vi.fn(),
    cycleAtmosphereMode: vi.fn(),
    toggleRain: vi.fn(),
    toggleAudioMute: vi.fn(() => true),
    setPaused: vi.fn(),
    dispose: vi.fn(),
  };
}

describe('Mobile touch deck & contextual driving/interior controls', () => {
  beforeEach(() => {
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = vi.fn();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes contextual DRIVE, USE, JUMP, and utility buttons on foot and triggers engine handlers', () => {
    const engine = makeControlsMock();
    const telemetry = {
      ...createInitialTelemetry(),
      nearbyDriveVehicleName: 'Vice Turismo Coupe',
      interiorActionPrompt: '[Q] Use Elevator -> Rooftop',
    };

    render(<MobileTouchDeck engine={engine} telemetry={telemetry} />);

    fireEvent.pointerDown(screen.getByText('PUNCH').closest('button')!, { pointerId: 7, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('JUMP').closest('button')!, { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('DRIVE').closest('button')!, { pointerId: 2, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('USE').closest('button')!, { pointerId: 3, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('SUNSET').closest('button')!, { pointerId: 4, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('RAIN').closest('button')!, { pointerId: 5, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('SFX').closest('button')!, { pointerId: 6, pointerType: 'touch' });

    expect(engine.triggerPunch).toHaveBeenCalledTimes(1);
    expect(engine.triggerJumpOrVault).toHaveBeenCalledTimes(1);
    expect(engine.toggleEnterExitVehicle).toHaveBeenCalledTimes(1);
    expect(engine.triggerInteriorInteraction).toHaveBeenCalledTimes(1);
    expect(engine.cycleAtmosphereMode).toHaveBeenCalledTimes(1);
    expect(engine.toggleRain).toHaveBeenCalledTimes(1);
    expect(engine.toggleAudioMute).toHaveBeenCalledTimes(1);
    expect(screen.getByText('MUTED')).toBeTruthy();
  });

  it('switches the action dock into driving mode (DRIFT, HORN, TURBO, EXIT) inside a car', () => {
    const engine = makeControlsMock();
    const telemetry = {
      ...createInitialTelemetry(),
      drivingVehicleName: 'Vice Turismo Coupe',
    };

    render(<MobileTouchDeck engine={engine} telemetry={telemetry} />);

    const driftBtn = screen.getByText('DRIFT').closest('button')!;
    fireEvent.pointerDown(driftBtn, { pointerId: 7, pointerType: 'touch' });
    expect(engine.setMobileBrake).toHaveBeenCalledWith(true);
    fireEvent.pointerUp(driftBtn, { pointerId: 7, pointerType: 'touch' });
    expect(engine.setMobileBrake).toHaveBeenCalledWith(false);

    fireEvent.pointerDown(screen.getByText('HORN').closest('button')!, { pointerId: 8, pointerType: 'touch' });
    expect(engine.triggerCarHorn).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByText('EXIT').closest('button')!, { pointerId: 9, pointerType: 'touch' });
    expect(engine.toggleEnterExitVehicle).toHaveBeenCalledTimes(1);
  });

  it('suspends and resumes WebAudio cleanly for mobile backgrounding', async () => {
    let fakeState = 'running';
    const suspendSpy = vi.fn(async () => {
      fakeState = 'suspended';
    });
    const resumeSpy = vi.fn(async () => {
      fakeState = 'running';
    });

    vi.resetModules();
    vi.stubGlobal(
      'AudioContext',
      class {
        get state() {
          return fakeState;
        }
        resume = resumeSpy;
        suspend = suspendSpy;
      },
    );

    const { soundFX } = await import('../../../src/engine/audioSynth');
    soundFX.unlock();
    soundFX.suspend();
    expect(suspendSpy).toHaveBeenCalledTimes(1);

    soundFX.resumeIfUnmuted();
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    expect(soundFX.setMuted(true)).toBe(true);
    soundFX.resumeIfUnmuted();
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('Vercel-safe Android & Apple store config checks', () => {
  it('enforces landscape orientation, offline fonts, privacy policy, and iOS PrivacyInfo without altering Vercel', () => {
    const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
    expect(html).toContain('/assets/fonts/fonts.css');
    expect(html).not.toContain('fonts.googleapis.com');

    expect(fs.existsSync(path.join(repoRoot, 'public/assets/fonts/fonts.css'))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, 'public/assets/privacy.html'))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, 'public/assets/draco/draco_encoder.js'))).toBe(false);

    const manifest = fs.readFileSync(
      path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    expect(manifest).toContain('android:screenOrientation="sensorLandscape"');
    expect(manifest).toContain('android:glEsVersion="0x00030000"');
    expect(manifest).toContain('android:allowBackup="false"');

    const plist = fs.readFileSync(path.join(repoRoot, 'ios/App/App/Info.plist'), 'utf8');
    expect(plist).toContain('<key>ITSAppUsesNonExemptEncryption</key>');
    expect(plist).toContain('<key>UIRequiresFullScreen</key>');
    expect(plist).toContain('<string>arm64</string>');
    expect(plist).not.toContain('<string>armv7</string>');
    expect(plist).not.toContain('UIInterfaceOrientationPortrait');

    const privacyManifest = fs.readFileSync(
      path.join(repoRoot, 'ios/App/App/PrivacyInfo.xcprivacy'),
      'utf8',
    );
    expect(privacyManifest).toContain('NSPrivacyAccessedAPICategoryUserDefaults');

    const vercelConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
    expect(vercelConfig.buildCommand).toBe('npm run build');
    expect(vercelConfig.outputDirectory).toBe('dist');

    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@capacitor/core']).toMatch(/^\^8\./);
    expect(pkg.dependencies['@capacitor/android']).toMatch(/^\^8\./);
    expect(pkg.dependencies['@capacitor/ios']).toMatch(/^\^8\./);
    expect(pkg.dependencies['@capacitor/app']).toMatch(/^\^8\./);

    const vars = fs.readFileSync(path.join(repoRoot, 'android/variables.gradle'), 'utf8');
    expect(vars).toContain('compileSdkVersion = 36');
    expect(vars).toContain('targetSdkVersion = 36');
    expect(vars).toContain('minSdkVersion = 24');

    const podfile = fs.readFileSync(path.join(repoRoot, 'ios/App/Podfile'), 'utf8');
    expect(podfile).toContain("platform :ios, '15.0'");

    const capConfig = fs.readFileSync(path.join(repoRoot, 'capacitor.config.ts'), 'utf8');
    expect(capConfig).toContain('SystemBars:');
    expect(capConfig).toContain("insetsHandling: 'disable'");
  });

  it('keeps phone, tablet, and desktop matched on Leonida color grading, soft shadows, 15km skyline, and desktop world density', () => {
    const desktopGrade = createLeonidaColorGradePass(1920, 1080, 1.5, false);
    const phoneGrade = createLeonidaColorGradePass(844, 390, 1.25, true);
    expect(desktopGrade.uniforms.uDither.value).toBe(0.0);
    expect(phoneGrade.uniforms.uDither.value).toBe(1.0);

    const engineSrc = fs.readFileSync(path.join(repoRoot, 'src/engine/openWorldEngine.ts'), 'utf8');
    expect(engineSrc).toContain('this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;');
    expect(engineSrc).toContain('this.colorGradePass = createLeonidaColorGradePass(width, height, dpr, isPhone);');
    expect(engineSrc).toContain("getImportedDistrictsForTier('desktop')");
    expect(engineSrc).toContain("getCityDensityBudget('desktop')");
    expect(engineSrc).toContain('const baseRange = 15000;');
  });
});
