import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getWalkthroughSteps,
  hasCompletedWalkthrough,
  UiWalkthroughOverlay,
  WALKTHROUGH_STORAGE_KEY,
  type WalkthroughSpotlightZone,
} from '../../../src/components/UiWalkthroughOverlay';
import { MobileTouchDeck } from '../../../src/components/MobileTouchDeck';
import { createInitialTelemetry } from '../../../src/engine/gameState';
import type { GameControls } from '../../../src/engine/gameControls';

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

describe('Responsive Interactive UI Walkthrough (Mobile Phone, Tablet & Desktop)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('walks through all 5 mobile touch steps cleanly, updates HUD spotlight zones, and persists completion', () => {
    expect(hasCompletedWalkthrough()).toBe(false);
    const onClose = vi.fn();
    const zones: WalkthroughSpotlightZone[] = [];

    render(
      <UiWalkthroughOverlay
        deviceMode="phone"
        onClose={onClose}
        onStepChange={(z) => zones.push(z)}
      />,
    );

    const dialog = screen.getByTestId('ui-walkthrough-dialog');
    expect(dialog.getAttribute('data-device-mode')).toBe('phone');
    expect(screen.getByText(/MOBILE TOUCH · STEP 1 OF 5/i)).toBeTruthy();
    expect(screen.getByText('LEFT STICK')).toBeTruthy();

    // Advance through Steps 2, 3, 4, 5
    fireEvent.click(screen.getByRole('button', { name: 'NEXT' }));
    expect(screen.getByText(/MOBILE TOUCH · STEP 2 OF 5/i)).toBeTruthy();
    expect(screen.getByText('HOLD BOLT')).toBeTruthy();

    // Test BACK button then step tab dot jump
    fireEvent.click(screen.getByRole('button', { name: 'BACK' }));
    expect(screen.getByText(/MOBILE TOUCH · STEP 1 OF 5/i)).toBeTruthy();

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    fireEvent.click(tabs[3]);
    expect(screen.getByText(/MOBILE TOUCH · STEP 4 OF 5/i)).toBeTruthy();
    expect(screen.getByText('DRIVE')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'NEXT' }));
    expect(screen.getByText(/MOBILE TOUCH · STEP 5 OF 5/i)).toBeTruthy();

    // Finish on final step
    fireEvent.click(screen.getByRole('button', { name: 'START PLAYING' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hasCompletedWalkthrough()).toBe(true);
    expect(window.localStorage.getItem(WALKTHROUGH_STORAGE_KEY)).toBe('1');
    expect(zones).toEqual(['movement', 'powers', 'movement', 'vehicles', 'hud']);
  });

  it('renders tablet-labeled touch walkthrough and marks completion immediately on SKIP', () => {
    const onClose = vi.fn();
    render(<UiWalkthroughOverlay deviceMode="tablet" onClose={onClose} />);

    expect(screen.getByText(/TABLET TOUCH · STEP 1 OF 5/i)).toBeTruthy();
    expect(getWalkthroughSteps('tablet')).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: /skip walkthrough/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hasCompletedWalkthrough()).toBe(true);
  });

  it('supports full desktop keyboard walkthrough navigation (ArrowRight, ArrowLeft, Enter, Escape)', () => {
    const onClose = vi.fn();
    render(<UiWalkthroughOverlay deviceMode="desktop" onClose={onClose} />);

    expect(screen.getByText(/DESKTOP MOUSE & KEYBOARD · STEP 1 OF 5/i)).toBeTruthy();
    expect(screen.getByText('W / A / S / D')).toBeTruthy();

    fireEvent.keyDown(window, { code: 'ArrowRight' });
    expect(screen.getByText(/DESKTOP MOUSE & KEYBOARD · STEP 2 OF 5/i)).toBeTruthy();
    expect(screen.getByText('LEFT CLICK [LMB]')).toBeTruthy();

    fireEvent.keyDown(window, { code: 'ArrowLeft' });
    expect(screen.getByText(/DESKTOP MOUSE & KEYBOARD · STEP 1 OF 5/i)).toBeTruthy();

    fireEvent.keyDown(window, { code: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hasCompletedWalkthrough()).toBe(true);
  });

  it('supports touch horizontal swipe step navigation and live TOUCH / KEYS preview switching on hybrid tablets', () => {
    const onClose = vi.fn();
    render(<UiWalkthroughOverlay deviceMode="tablet" onClose={onClose} />);

    const dialog = screen.getByTestId('ui-walkthrough-dialog');
    const card = dialog.querySelector('.walkthrough-card') as HTMLElement;
    expect(card).toBeTruthy();
    expect(screen.getByText(/TABLET TOUCH · STEP 1 OF 5/i)).toBeTruthy();

    // Swipe left with touch gesture to advance to Step 2
    fireEvent.touchStart(card, { touches: [{ clientX: 280, clientY: 160 }] });
    fireEvent.touchEnd(card, { changedTouches: [{ clientX: 180, clientY: 165 }] });
    expect(screen.getByText(/TABLET TOUCH · STEP 2 OF 5/i)).toBeTruthy();

    // Swipe right with touch gesture to return to Step 1
    fireEvent.touchStart(card, { touches: [{ clientX: 160, clientY: 160 }] });
    fireEvent.touchEnd(card, { changedTouches: [{ clientX: 260, clientY: 158 }] });
    expect(screen.getByText(/TABLET TOUCH · STEP 1 OF 5/i)).toBeTruthy();

    // Switch control preview to KEYS (for keyboard-attached tablets / Chromebooks / 2-in-1s) and back to TOUCH
    fireEvent.click(screen.getByRole('button', { name: 'KEYS' }));
    expect(dialog.getAttribute('data-device-mode')).toBe('desktop');
    expect(screen.getByText('W / A / S / D')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'TOUCH' }));
    expect(dialog.getAttribute('data-device-mode')).toBe('tablet');
    expect(screen.getByText('LEFT STICK')).toBeTruthy();
  });

  it('keeps GUIDE, PAUSE, paused touch-latch reset, and controlled audio mute synchronized on MobileTouchDeck', () => {
    const engine = makeControlsMock();
    const onGuide = vi.fn();
    const onPause = vi.fn();
    let muted = false;
    const onToggleAudio = vi.fn(() => {
      muted = !muted;
    });

    const { rerender } = render(
      <MobileTouchDeck
        engine={engine}
        telemetry={createInitialTelemetry()}
        paused={false}
        audioMuted={muted}
        onToggleAudio={onToggleAudio}
        onGuide={onGuide}
        onPause={onPause}
      />,
    );

    expect(screen.getByText('SFX')).toBeTruthy();
    fireEvent.pointerDown(screen.getByText('GUIDE').closest('button')!, {
      pointerId: 1,
      pointerType: 'touch',
    });
    expect(onGuide).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByText('PAUSE').closest('button')!, {
      pointerId: 2,
      pointerType: 'touch',
    });
    expect(onPause).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByText('SFX').closest('button')!, {
      pointerId: 3,
      pointerType: 'touch',
    });
    expect(onToggleAudio).toHaveBeenCalledTimes(1);

    // Hold BOLT firing, then open modal (`paused={true}`) -> verifies latched touch controls auto-release!
    fireEvent.pointerDown(screen.getByText('BOLT').closest('button')!, {
      pointerId: 4,
      pointerType: 'touch',
    });
    expect(engine.setMobileFiring).toHaveBeenLastCalledWith(true);

    rerender(
      <MobileTouchDeck
        engine={engine}
        telemetry={createInitialTelemetry()}
        paused={true}
        audioMuted={true}
        onToggleAudio={onToggleAudio}
        onGuide={onGuide}
        onPause={onPause}
      />,
    );
    expect(screen.getByText('MUTED')).toBeTruthy();
    expect(engine.setMobileFiring).toHaveBeenLastCalledWith(false);
    expect(engine.setMobileMove).toHaveBeenLastCalledWith(0, 0);

    // Verify CSS invariants preventing HUD/modal collisions across phone, tablet & Android Studio emulators
    const css = fs.readFileSync(path.join(repoRoot, 'src/theme/game.css'), 'utf8');
    expect(css).toContain(':root.is-touch-ui .leonida-minimap canvas');
    expect(css).toContain('@media (min-width: 768px) and (min-height: 540px)');
    expect(css).toContain('z-index: 48;');
    expect(css).toContain('z-index: 14;');
  });
});
