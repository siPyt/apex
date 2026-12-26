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
    fireEvent.pointerDown(screen.getByText('NOON').closest('button')!, { pointerId: 4, pointerType: 'touch' });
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

  it('supports touch LIFT CAR / HURL for throwable vehicles & street props plus flight UP/DOWN controls', () => {
    const engine = makeControlsMock();
    const liftTelemetry = {
      ...createInitialTelemetry(),
      isFlying: true,
      heldVehicleName: null,
      nearbyDriveVehicleName: null, // Non-driveable throwable street props keep DRIVE hidden on touch
    };

    const { rerender } = render(<MobileTouchDeck engine={engine} telemetry={liftTelemetry} />);
    expect(screen.queryByText('DRIVE')).toBeNull();

    fireEvent.pointerDown(screen.getByText('LIFT CAR').closest('button')!, {
      pointerId: 11,
      pointerType: 'touch',
    });
    expect(engine.triggerCarGrabOrThrow).toHaveBeenCalledTimes(1);

    const upBtn = screen.getByText('UP').closest('button')!;
    fireEvent.pointerDown(upBtn, { pointerId: 12, pointerType: 'touch' });
    expect(engine.setMobileAscend).toHaveBeenCalledWith(1);
    fireEvent.pointerUp(upBtn, { pointerId: 12, pointerType: 'touch' });
    expect(engine.setMobileAscend).toHaveBeenCalledWith(0);

    rerender(
      <MobileTouchDeck
        engine={engine}
        telemetry={{ ...liftTelemetry, heldVehicleName: 'Steel Dumpster' }}
      />,
    );
    fireEvent.pointerDown(screen.getByText('HURL').closest('button')!, {
      pointerId: 13,
      pointerType: 'touch',
    });
    expect(engine.triggerCarGrabOrThrow).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('steers while boosting and releases only the matching touch on phone=%s', isMobilePhone => {
    const engine = makeControlsMock();
    const telemetry = { ...createInitialTelemetry(), isFlying: true };
    const view = render(<MobileTouchDeck engine={engine} telemetry={telemetry} isMobilePhone={isMobilePhone} />);
    const send = (label: string, type: string, id: number, clientX = 50) => {
      const event = new MouseEvent(type, {bubbles: true, cancelable: true, clientX, clientY: 40});
      Object.defineProperties(event, {pointerId: {value:id}, pointerType: {value:'touch'}});
      screen.getByText(label).closest('button')!.dispatchEvent(event);
    };
    send('MACH','pointerdown',1);
    send('MACH','pointermove',1,52);
    expect(engine.rotateCameraByTouch).not.toHaveBeenCalled();
    send('MACH','pointermove',1,74);
    expect(engine.rotateCameraByTouch).toHaveBeenCalledWith(24,0);
    send('MACH','pointerup',2);
    expect(engine.setBoost).toHaveBeenLastCalledWith(true);
    send('UP','pointerdown',3);
    send('UP','pointermove',3,65);
    expect(engine.rotateCameraByTouch).toHaveBeenLastCalledWith(15,0);
    send('BOLT','pointerdown',5);
    send('BOLT','pointermove',5,21);
    expect(engine.rotateCameraByTouch).toHaveBeenLastCalledWith(-29,0);
    expect(engine.setMobileFiring).toHaveBeenLastCalledWith(true);
    send('BOLT','pointercancel',5);
    send('BOLT','pointermove',5,80);
    expect(engine.setMobileFiring).toHaveBeenLastCalledWith(false);
    expect(engine.rotateCameraByTouch).toHaveBeenCalledTimes(3);
    send('MACH','pointermove',1,90);
    expect(engine.rotateCameraByTouch).toHaveBeenLastCalledWith(16,0);
    send('DOWN','pointerdown',4);
    send('DOWN','pointercancel',4);
    expect(engine.setMobileAscend).toHaveBeenLastCalledWith(1);
    send('MACH','lostpointercapture',1);
    expect(engine.setBoost).toHaveBeenLastCalledWith(false);
    view.rerender(<MobileTouchDeck engine={engine} telemetry={{...telemetry,isFlying:false}} isMobilePhone={isMobilePhone} />);
    expect(engine.setMobileAscend).toHaveBeenLastCalledWith(0);
    view.unmount();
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

  it('clamps single-frame touch-look spikes and suppresses camera snap jumps when lifting one finger out of a two-finger pinch', () => {
    const engine = makeControlsMock();
    const { container } = render(<MobileTouchDeck engine={engine} telemetry={createInitialTelemetry()} />);
    const lookPad = container.querySelector('.mobile-look-pad')!;
    const dispatchTouchPointer = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      pointerId: number,
      clientX: number,
      clientY: number,
    ) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperty(ev, 'pointerId', { value: pointerId });
      Object.defineProperty(ev, 'pointerType', { value: 'touch' });
      lookPad.dispatchEvent(ev);
    };

    // Single-finger large swipe spike (e.g. 240px) is clamped to +-72px
    dispatchTouchPointer('pointerdown', 21, 200, 150);
    dispatchTouchPointer('pointermove', 21, 440, -90);
    expect(engine.rotateCameraByTouch).toHaveBeenLastCalledWith(72, -72);

    // Second finger joins for pinch-zoom
    dispatchTouchPointer('pointerdown', 22, 300, 150);
    dispatchTouchPointer('pointermove', 22, 340, 150);
    expect(engine.zoomCameraByDelta).toHaveBeenCalled();

    // Lift second finger; very next move of first finger refreshes anchor without snapping camera
    const rotateCallsBeforeLift = (engine.rotateCameraByTouch as ReturnType<typeof vi.fn>).mock.calls.length;
    dispatchTouchPointer('pointerup', 22, 340, 150);
    dispatchTouchPointer('pointermove', 21, 460, 160);
    expect((engine.rotateCameraByTouch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(rotateCallsBeforeLift);

    // Subsequent single-finger drag resumes smooth camera rotation
    dispatchTouchPointer('pointermove', 21, 478, 152);
    expect(engine.rotateCameraByTouch).toHaveBeenLastCalledWith(18, -8);
  });

  it('suspends and resumes WebAudio cleanly for mobile backgrounding and iOS interrupted state', async () => {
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

    // Simulate iOS/iPadOS WKWebView / Safari 'interrupted' state after Siri or lockscreen wake
    fakeState = 'interrupted';
    soundFX.resumeIfUnmuted();
    expect(resumeSpy).toHaveBeenCalledTimes(2);

    expect(soundFX.setMuted(true)).toBe(true);
    soundFX.resumeIfUnmuted();
    expect(resumeSpy).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('uses a Minecraft-style bottom-center hotbar and minimal floating right-thumb circles strictly on mobile phones while leaving tablet/desktop untouched', () => {
    const engine = makeControlsMock();
    const baseTelemetry = {
      ...createInitialTelemetry(),
      nearbyDriveVehicleName: 'Vice Turismo Coupe',
      interiorActionPrompt: '[Q] Use Elevator -> Rooftop',
    };

    // 1. Tablet / Desktop (`isMobilePhone={false}`) keeps `.power-bar-dock` and has zero `.mc-phone-*` elements
    const tabletView = render(
      <MobileTouchDeck engine={engine} telemetry={baseTelemetry} isMobilePhone={false} />,
    );
    expect(tabletView.container.querySelector('.power-bar-dock')).toBeTruthy();
    expect(tabletView.container.querySelector('.mc-phone-hotbar')).toBeNull();
    expect(tabletView.container.querySelector('.mc-phone-right-pad')).toBeNull();
    tabletView.unmount();

    // 2. Mobile Phone (`isMobilePhone={true}`) removes the right-side `.power-bar-dock` box and splits controls into
    //    the bottom-center `.mc-phone-hotbar` + floating circular `.mc-phone-right-pad` + top-center `.mc-phone-top-bar`
    const { container, rerender } = render(
      <MobileTouchDeck
        engine={engine}
        telemetry={baseTelemetry}
        isMobilePhone={true}
        onGuide={vi.fn()}
        onPause={vi.fn()}
      />,
    );
    expect(container.querySelector('.power-bar-dock')).toBeNull();
    const hotbar = container.querySelector('.mc-phone-hotbar')!;
    const rightPad = container.querySelector('.mc-phone-right-pad')!;
    const topBar = container.querySelector('.mc-phone-top-bar')!;
    expect(hotbar).toBeTruthy();
    expect(rightPad).toBeTruthy();
    expect(topBar).toBeTruthy();

    // Right-thumb pad on foot grounded holds only 3 small circular reflex buttons (BOLT, PUNCH, JUMP)
    expect(rightPad.querySelectorAll('button')).toHaveLength(3);
    fireEvent.pointerDown(screen.getByText('BOLT').closest('button')!, { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerUp(screen.getByText('BOLT').closest('button')!, { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('PUNCH').closest('button')!, { pointerId: 2, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('JUMP').closest('button')!, { pointerId: 3, pointerType: 'touch' });
    expect(engine.setMobileFiring).toHaveBeenCalledWith(true);
    expect(engine.triggerPunch).toHaveBeenCalledTimes(1);
    expect(engine.triggerJumpOrVault).toHaveBeenCalledTimes(1);

    // Bottom-center hotbar triggers powers & contextual actions without crowding the right side
    fireEvent.pointerDown(screen.getByText('LIFT CAR').closest('button')!, { pointerId: 4, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('SLAM').closest('button')!, { pointerId: 5, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('FLY').closest('button')!, { pointerId: 6, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('DRIVE').closest('button')!, { pointerId: 7, pointerType: 'touch' });
    fireEvent.pointerDown(screen.getByText('USE').closest('button')!, { pointerId: 8, pointerType: 'touch' });
    expect(engine.triggerCarGrabOrThrow).toHaveBeenCalledTimes(1);
    expect(engine.triggerMeteorSlam).toHaveBeenCalledTimes(1);
    expect(engine.toggleFlight).toHaveBeenCalledTimes(1);
    expect(engine.toggleEnterExitVehicle).toHaveBeenCalledTimes(1);
    expect(engine.triggerInteriorInteraction).toHaveBeenCalledTimes(1);

    // Flight mode swaps JUMP on the right edge for Creative-style stacked UP / DOWN circles
    rerender(
      <MobileTouchDeck
        engine={engine}
        telemetry={{ ...baseTelemetry, isFlying: true }}
        isMobilePhone={true}
      />,
    );
    const upCircle = screen.getByText('UP').closest('button')!;
    const downCircle = screen.getByText('DOWN').closest('button')!;
    expect(rightPad.contains(upCircle)).toBe(true);
    expect(rightPad.contains(downCircle)).toBe(true);
    fireEvent.pointerDown(upCircle, { pointerId: 9, pointerType: 'touch' });
    expect(engine.setMobileAscend).toHaveBeenLastCalledWith(1);
    fireEvent.pointerUp(upCircle, { pointerId: 9, pointerType: 'touch' });
    expect(engine.setMobileAscend).toHaveBeenLastCalledWith(0);

    // Driving mode leaves only a single DRIFT circle under the right thumb and puts HORN/TURBO/EXIT in the bottom hotbar
    rerender(
      <MobileTouchDeck
        engine={engine}
        telemetry={{ ...baseTelemetry, drivingVehicleName: 'Vice Turismo Coupe' }}
        isMobilePhone={true}
      />,
    );
    expect(rightPad.querySelectorAll('button')).toHaveLength(1);
    expect(hotbar.contains(screen.getByText('EXIT').closest('button')!)).toBe(true);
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

    const mainAct = fs.readFileSync(
      path.join(repoRoot, 'android/app/src/main/java/com/graven/apexsovereign/MainActivity.java'),
      'utf8',
    );
    expect(mainAct).toContain('WebView.RENDERER_PRIORITY_IMPORTANT');

    const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('(loadState.ready && (isPortraitTouch || showLoadingOverlay))');
  });

  it('keeps phone, tablet, and desktop matched on Leonida color grading, soft shadows, 15km skyline, and device-scaled mobile budgets', () => {
    const desktopGrade = createLeonidaColorGradePass(1920, 1080, 1.5, false);
    const phoneGrade = createLeonidaColorGradePass(844, 390, 1.25, true);
    expect(desktopGrade.uniforms.uDither.value).toBe(0.0);
    expect(phoneGrade.uniforms.uDither.value).toBe(1.0);

    const engineSrc = fs.readFileSync(path.join(repoRoot, 'src/engine/openWorldEngine.ts'), 'utf8');
    expect(engineSrc).toContain('this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;');
    expect(engineSrc).toContain('this.colorGradePass = createLeonidaColorGradePass(width, height, dpr, isPhone);');
    expect(engineSrc).toContain('buildViceCityWorldStages(this.scene, this.physicsWorld, this.populationTier, this.apocalypse)');
    expect(engineSrc).toContain('getImportedDistrictsForTier(this.formFactor)');
    expect(engineSrc).toContain('getCityDensityBudget(this.populationTier)');
    expect(engineSrc).toContain('const targetSamples = isPhone ? 0 :');
    expect(engineSrc).toContain('const baseRange = 15000;');
    expect(engineSrc).toContain('const shadowRes = isPhone ? 1024 : isTouchDevice ? 2048 : 4096;');
    expect(engineSrc).toContain('const shadowMapW = Math.max(512, this.sunLight.shadow.mapSize.width);');
    expect(engineSrc).toContain('if (!this.isPhoneDevice || (this.animTick & 1) === 0)');
    expect(engineSrc).toContain(
      "if (a.claimed || a.category === 'boat' || a.category === 'aircraft' || a.category === 'prop') continue;",
    );
  });

  it('guards mobile/tablet WebGL2 shaders against GLSL ES 3.00 pow(<=0) NaNs and pools character/prop buffers', () => {
    const shaderFiles = [
      'src/engine/imageCharacterForge.ts',
      'src/engine/zombieForge.ts',
      'src/engine/leonidaColorGradePass.ts',
      'src/engine/world/ambientCrowds.ts',
      'src/engine/world/worldMaterials.ts',
      'src/engine/world/facadeMaterials.ts',
      'src/engine/world/neighborhoodsAndGates.ts',
      'src/engine/world/vehicleModels.ts',
      'src/engine/world/tripoVehicles.ts',
      'src/engine/viceCityWorld.ts',
    ];
    for (const rel of shaderFiles) {
      const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      expect(src).not.toContain('pow(1.0 - saturate(');
      expect(src).not.toContain('exp(-pow(');
    }

    const charForgeSrc = fs.readFileSync(path.join(repoRoot, 'src/engine/imageCharacterForge.ts'), 'utf8');
    expect(charForgeSrc).toContain('const sharedAccGeos = {');
    expect(charForgeSrc).toContain('const sharedAccMats = {');

    const crowdSrc = fs.readFileSync(path.join(repoRoot, 'src/engine/world/ambientCrowds.ts'), 'utf8');
    expect(crowdSrc).toContain('varying vec3 vPartTint;');
  });
});
