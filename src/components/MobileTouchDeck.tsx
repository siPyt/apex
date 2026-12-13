import React, { useEffect, useRef, useState } from 'react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { GameControls } from '../engine/gameControls';
import { TelemetrySnapshot } from '../engine/gameState';
import { soundFX } from '../engine/audioSynth';

interface MobileTouchDeckProps {
  /** Three.js engine or Unity WebGL host. */
  engine: GameControls | null;
  telemetry: TelemetrySnapshot;
  /** Opens the pause menu (desktop uses [P] / [Esc]). */
  onPause?: () => void;
  /** Opens the interactive UI controls walkthrough. */
  onGuide?: () => void;
  /** Controlled audio mute flag kept in sync with the Pause menu. */
  audioMuted?: boolean;
  /** Controlled audio mute handler kept in sync with the Pause menu. */
  onToggleAudio?: () => void;
  /** True while Pause, Walkthrough, or Portrait Guard is open so active thumbsticks/holds reset cleanly. */
  paused?: boolean;
}

export const MobileTouchDeck: React.FC<MobileTouchDeckProps> = React.memo(({
  engine,
  telemetry,
  onPause,
  onGuide,
  audioMuted: controlledMuted,
  onToggleAudio,
  paused = false,
}) => {
  const [stickActive, setStickActive] = useState(false);
  const [localAudioMuted, setLocalAudioMuted] = useState(() => soundFX.muted);
  const audioMuted = controlledMuted ?? localAudioMuted;
  const knobRef = useRef<HTMLDivElement | null>(null);
  const stickOrigin = useRef<{ x: number; y: number } | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const stickRadius = useRef(46);
  const heldPointers = useRef(new Map<string, number>());
  const lookPointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchLastDist = useRef<number | null>(null);
  const skipNextSingleLookDelta = useRef(false);

  const setKnobDomOffset = (x: number, y: number) => {
    if (knobRef.current) {
      knobRef.current.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
    }
  };

  const pulseHaptic = (heavy = false) => {
    Haptics.impact({ style: heavy ? ImpactStyle.Heavy : ImpactStyle.Light }).catch(() => {});
  };

  // Pointer events fire exactly once per press for touch, pen and mouse. (React registers touch
  // listeners as passive, so touch handlers can't cancel the follow-up click: every tap used to
  // fire twice — FLY toggled on and straight back off, LIFT grabbed then threw.)
  const isPrimary = (e: React.PointerEvent) => e.pointerType !== 'mouse' || e.button === 0;

  const tryCapturePointer = (el: EventTarget & Element, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Android/iOS WebViews may drop touch pointerIds between fast multi-touch frames.
    }
  };

  const press = (action: () => void, heavy = false) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!isPrimary(e)) return;
      e.preventDefault();
      e.stopPropagation();
      soundFX.unlock();
      pulseHaptic(heavy);
      action();
    },
  });

  const hold = (slotKey: string, set: (active: boolean) => void, haptic = false) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!isPrimary(e)) return;
      e.preventDefault();
      e.stopPropagation();
      soundFX.unlock();
      heldPointers.current.set(slotKey, e.pointerId);
      tryCapturePointer(e.currentTarget, e.pointerId);
      if (haptic) pulseHaptic(false);
      set(true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      const activeId = heldPointers.current.get(slotKey);
      if (activeId !== undefined && activeId !== e.pointerId) return;
      heldPointers.current.delete(slotKey);
      set(false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      const activeId = heldPointers.current.get(slotKey);
      if (activeId !== undefined && activeId !== e.pointerId) return;
      heldPointers.current.delete(slotKey);
      set(false);
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      const activeId = heldPointers.current.get(slotKey);
      if (activeId !== undefined && activeId !== e.pointerId) return;
      heldPointers.current.delete(slotKey);
      set(false);
    },
  });

  const updateStick = (clientX: number, clientY: number) => {
    if (!stickOrigin.current) return;
    const maxR = stickRadius.current;
    let dx = clientX - stickOrigin.current.x;
    let dy = clientY - stickOrigin.current.y;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    // Smooth radial deadzone (8%) so resting a thumb never drifts and diagonals never snap to axes
    const clampedLen = Math.min(len, maxR);
    const radialMag = clampedLen / maxR;
    const dead = 0.08;
    let normX = 0;
    let normY = 0;
    if (radialMag > dead && clampedLen > 1e-5) {
      const rescaled = (radialMag - dead) / (1 - dead);
      normX = (dx / clampedLen) * rescaled;
      normY = (dy / clampedLen) * rescaled;
    }
    setKnobDomOffset(dx, dy);
    engine?.setMobileMove(normX, normY);
  };

  const handleStickStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    soundFX.unlock();
    tryCapturePointer(e.currentTarget, e.pointerId);
    stickPointerId.current = e.pointerId;
    const knob = e.currentTarget.querySelector<HTMLElement>('.mobile-joystick-knob');
    stickRadius.current = Math.max(
      34,
      (e.currentTarget.clientWidth - (knob?.clientWidth ?? 46)) * 0.5 - 4,
    );
    // True floating origin right under the player's thumb for zero initial jump on phones/tablets
    stickOrigin.current = {
      x: e.clientX,
      y: e.clientY,
    };
    setStickActive(true);
    updateStick(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    stickPointerId.current = null;
    stickOrigin.current = null;
    setStickActive(false);
    setKnobDomOffset(0, 0);
    engine?.setMobileMove(0, 0);
  };

  const pinchDistance = (): number => {
    const [a, b] = [...lookPointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const handleLookStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    e.preventDefault();
    soundFX.unlock();
    tryCapturePointer(e.currentTarget, e.pointerId);
    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lookPointers.current.size >= 2) {
      pinchLastDist.current = pinchDistance();
      skipNextSingleLookDelta.current = true;
    }
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const previous = lookPointers.current.get(e.pointerId);
    if (!previous) return;
    e.preventDefault();
    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (lookPointers.current.size >= 2) {
      skipNextSingleLookDelta.current = true;
      const dist = pinchDistance();
      if (pinchLastDist.current !== null && dist > 0) {
        const clampedPinchDelta = Math.max(-90, Math.min(90, pinchLastDist.current - dist));
        engine?.zoomCameraByDelta(clampedPinchDelta * 0.0038);
      }
      pinchLastDist.current = dist;
      return;
    }

    pinchLastDist.current = null;
    if (skipNextSingleLookDelta.current) {
      skipNextSingleLookDelta.current = false;
      return;
    }
    const dx = Math.max(-72, Math.min(72, e.clientX - previous.x));
    const dy = Math.max(-72, Math.min(72, e.clientY - previous.y));
    engine?.rotateCameraByTouch(dx, dy);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMultiTouch = lookPointers.current.size >= 2;
    lookPointers.current.delete(e.pointerId);
    if (lookPointers.current.size < 2) {
      pinchLastDist.current = null;
      if (wasMultiTouch && lookPointers.current.size === 1) {
        skipNextSingleLookDelta.current = true;
      }
    }
    if (lookPointers.current.size === 0) {
      skipNextSingleLookDelta.current = false;
    }
  };

  const resetActiveTouches = () => {
    stickPointerId.current = null;
    stickOrigin.current = null;
    heldPointers.current.clear();
    lookPointers.current.clear();
    pinchLastDist.current = null;
    skipNextSingleLookDelta.current = false;
    setStickActive(false);
    setKnobDomOffset(0, 0);
    engine?.setMobileMove(0, 0);
    engine?.setMobileFiring(false);
    engine?.setMobileAscend(0);
    engine?.setMobileBrake?.(false);
    engine?.setBoost(false);
  };

  useEffect(() => {
    if (paused) {
      resetActiveTouches();
    }
  }, [paused]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) resetActiveTouches();
    };
    window.addEventListener('blur', resetActiveTouches);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', resetActiveTouches);
      document.removeEventListener('visibilitychange', handleVisibility);
      resetActiveTouches();
    };
  }, [engine]);

  const isDriving = Boolean(telemetry.drivingVehicleName);

  return (
    <>
      {/* Left Virtual Movement Thumbstick (Phone & Tablet Independent Multi-Touch) */}
      <div
        className={`mobile-joystick-zone ${stickActive ? 'is-active' : ''}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleStickStart}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickEnd}
        onPointerCancel={handleStickEnd}
        onLostPointerCapture={handleStickEnd}
      >
        <div
          ref={knobRef}
          className="mobile-joystick-knob"
          style={{
            transform: 'translate(-50%, -50%)',
          }}
        />
      </div>

      {/* Right Screen Touch-Look Region (Phone & Tablet Independent Multi-Touch) */}
      <div
        className="mobile-look-pad"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleLookStart}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        onLostPointerCapture={handleLookEnd}
      />

      {/* Touch Utility Strip (Time of Day, Rain & Audio Mute beside Top-Right Radar) */}
      <div className="mobile-utility-strip" onContextMenu={(e) => e.preventDefault()}>
        <button
          type="button"
          className="mobile-util-btn"
          {...press(() => engine?.cycleAtmosphereMode?.())}
        >
          {(telemetry.atmosphereMode ?? 'sunset').toUpperCase()}
        </button>
        <button
          type="button"
          className={`mobile-util-btn ${telemetry.isRaining ? 'active-toggle' : ''}`}
          {...press(() => engine?.toggleRain?.())}
        >
          RAIN
        </button>
        <button
          type="button"
          className={`mobile-util-btn ${audioMuted ? 'muted' : ''}`}
          {...press(() => {
            if (onToggleAudio) {
              onToggleAudio();
              return;
            }
            const next = engine?.toggleAudioMute?.();
            if (typeof next === 'boolean') setLocalAudioMuted(next);
          })}
        >
          {audioMuted ? 'MUTED' : 'SFX'}
        </button>
        {onGuide && (
          <button
            type="button"
            className="mobile-util-btn"
            aria-label="Open controls walkthrough"
            {...press(onGuide)}
          >
            GUIDE
          </button>
        )}
        {onPause && (
          <button type="button" className="mobile-util-btn" aria-label="Pause" {...press(onPause)}>
            PAUSE
          </button>
        )}
      </div>

      {/* Contextual Action Bar: Driving Deck vs On-Foot Powers */}
      <div className="power-bar-dock" onContextMenu={(e) => e.preventDefault()}>
        {isDriving ? (
          <>
            <button
              type="button"
              className="power-slot-btn"
              {...hold('drift', (on) => engine?.setMobileBrake?.(on), true)}
            >
              <span className="power-key">SPACE</span>
              <span className="power-label">DRIFT</span>
            </button>

            <button
              type="button"
              className="power-slot-btn"
              {...press(() => engine?.triggerCarHorn?.())}
            >
              <span className="power-key">[H]</span>
              <span className="power-label">HORN</span>
            </button>

            <button
              type="button"
              className={`power-slot-btn ${telemetry.isBoosting ? 'active-toggle' : ''}`}
              {...hold('turbo', (on) => engine?.setBoost(on))}
            >
              <span className="power-key">SHIFT</span>
              <span className="power-label">TURBO</span>
            </button>

            <button
              type="button"
              className="power-slot-btn active-toggle"
              {...press(() => engine?.toggleEnterExitVehicle?.(), true)}
            >
              <span className="power-key">[V]</span>
              <span className="power-label">EXIT</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" className="power-slot-btn" {...hold('bolt', (on) => engine?.setMobileFiring(on), true)}>
              <span className="power-key">LMB</span>
              <span className="power-label">BOLT</span>
            </button>

            <button
              type="button"
              className="power-slot-btn"
              {...press(() => engine?.triggerPunch?.(), true)}
            >
              <span className="power-key">RMB</span>
              <span className="power-label">PUNCH</span>
            </button>

            <button
              type="button"
              className={`power-slot-btn ${telemetry.heldVehicleName ? 'ult-ready' : ''}`}
              {...press(() => engine?.triggerCarGrabOrThrow(), true)}
            >
              <span className="power-key">[E]</span>
              <span className="power-label">
                {telemetry.heldVehicleName ? 'HURL' : 'LIFT CAR'}
              </span>
            </button>

            <button type="button" className="power-slot-btn" {...press(() => engine?.triggerMeteorSlam(), true)}>
              <span className="power-key">[G]</span>
              <span className="power-label">SLAM</span>
            </button>

            <button
              type="button"
              className={`power-slot-btn ${telemetry.isFlying ? 'active-toggle' : ''}`}
              {...press(() => engine?.toggleFlight())}
            >
              <span className="power-key">[F]</span>
              <span className="power-label">{telemetry.isFlying ? 'LAND' : 'FLY'}</span>
            </button>

            {telemetry.isFlying ? (
              <>
                <button
                  type="button"
                  className="power-slot-btn"
                  {...hold('fly-up', (on) => engine?.setMobileAscend(on ? 1 : 0))}
                >
                  <span className="power-key">SPACE</span>
                  <span className="power-label">UP</span>
                </button>

                <button
                  type="button"
                  className="power-slot-btn"
                  {...hold('fly-down', (on) => engine?.setMobileAscend(on ? -1 : 0))}
                >
                  <span className="power-key">[C]</span>
                  <span className="power-label">DOWN</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="power-slot-btn touch-only-action"
                {...press(() => engine?.triggerJumpOrVault?.())}
              >
                <span className="power-key">SPACE</span>
                <span className="power-label">JUMP</span>
              </button>
            )}

            <button
              type="button"
              className={`power-slot-btn ${telemetry.isBoosting ? 'active-toggle' : ''}`}
              {...hold('mach', (on) => engine?.setBoost(on))}
            >
              <span className="power-key">SHIFT</span>
              <span className="power-label">MACH</span>
            </button>

            {telemetry.nearbyDriveVehicleName && !telemetry.heldVehicleName && (
              <button
                type="button"
                className="power-slot-btn ult-ready touch-only-action"
                {...press(() => engine?.toggleEnterExitVehicle?.(), true)}
              >
                <span className="power-key">[V]</span>
                <span className="power-label">DRIVE</span>
              </button>
            )}

            {telemetry.interiorActionPrompt && !telemetry.heldVehicleName && (
              <button
                type="button"
                className="power-slot-btn ult-ready touch-only-action"
                {...press(() => engine?.triggerInteriorInteraction?.(), true)}
              >
                <span className="power-key">[Q]</span>
                <span className="power-label">USE</span>
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
});
