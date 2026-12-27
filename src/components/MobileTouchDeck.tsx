import React, { useEffect, useRef, useState } from 'react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { GameControls } from '../engine/gameControls';
import { STORM_HITS } from '../engine/fighterCombat';
import { TelemetrySnapshot } from '../engine/gameState';
import { soundFX } from '../engine/audioSynth';
import { CHARACTERS, type Character } from '../engine/characters';

interface MobileTouchDeckProps {
  character?: Character;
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
  /** True strictly on mobile phones (never on tablets or desktops) to render the Minecraft-style minimal HUD. */
  isMobilePhone?: boolean;
}

export const MobileTouchDeck: React.FC<MobileTouchDeckProps> = React.memo(({
  character = 'apex',
  engine,
  telemetry,
  onPause,
  onGuide,
  audioMuted: controlledMuted,
  onToggleAudio,
  paused = false,
  isMobilePhone = false,
}) => {
  const fighter = CHARACTERS[character];
  const specialLabel = telemetry.wallTravel ? 'DIVE' : telemetry.breathQueued ? 'QUEUED'
    : character === 'apex' && telemetry.stormHits === STORM_HITS ? 'STORM' : fighter.special.toUpperCase();
  const slamLabel = character !== 'superman' ? 'SLAM' :
    telemetry.freezeCooldown ? `${telemetry.freezeCooldown.toFixed(1)}s` : 'FREEZE';
  const travelActive = telemetry.isFlying || telemetry.superRunning || telemetry.wallTravel;
  const travelLabel = telemetry.isFlying ? 'LAND' : telemetry.wallTravel
    ? 'DROP' : fighter.travel.toUpperCase();
  const boostLabel = character === 'apex' || character === 'superman' ? 'MACH' : 'SPRINT';
  const [stickActive, setStickActive] = useState(false);
  const [localAudioMuted, setLocalAudioMuted] = useState(() => soundFX.muted);
  const audioMuted = controlledMuted ?? localAudioMuted;
  const knobRef = useRef<HTMLDivElement | null>(null);
  const stickOrigin = useRef<{ x: number; y: number } | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const stickRadius = useRef(46);
  const heldPointers = useRef(new Map<string, number>());
  const buttonLooks = useRef(new Map<string, { x: number; y: number; moving: boolean }>());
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
  const isPrimary = (e: React.PointerEvent) => !paused && (e.pointerType !== 'mouse' || e.button === 0);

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

  const hold = (slotKey: string, set: (active: boolean) => void, haptic = false) => {
    const vertical = slotKey === 'fly-up' || slotKey === 'fly-down';
    const release = (e: React.PointerEvent<HTMLButtonElement>) => {
      const held = heldPointers.current;
      if (!held.has(slotKey) || held.get(slotKey) !== e.pointerId) return;
      held.delete(slotKey);
      buttonLooks.current.delete(slotKey);
      if (vertical) {
        // Releasing one altitude button must not cancel the other thumb.
        engine?.setMobileAscend(held.has('fly-up') ? 1 : held.has('fly-down') ? -1 : 0);
      } else set(false);
    };

    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (!isPrimary(e) || heldPointers.current.has(slotKey)) return;
        e.preventDefault();
        e.stopPropagation();
        soundFX.unlock();
        heldPointers.current.set(slotKey, e.pointerId);
        tryCapturePointer(e.currentTarget, e.pointerId);
        if (haptic) pulseHaptic(false);
        if ((vertical || slotKey === 'bolt' || slotKey === 'mach') && e.pointerType === 'touch') {
          buttonLooks.current.set(slotKey, { x: e.clientX, y: e.clientY, moving: false });
        }
        set(true);
      },
      onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
        const look = buttonLooks.current.get(slotKey);
        if (!look || heldPointers.current.get(slotKey) !== e.pointerId) return;
        // A thumb on a held action can still aim. Ignore small resting movements.
        const dx = e.clientX - look.x, dy = e.clientY - look.y;
        if (!look.moving && Math.hypot(dx, dy) < 7) return;
        look.moving = true;
        look.x = e.clientX;
        look.y = e.clientY;
        engine?.rotateCameraByTouch(Math.max(-72, Math.min(72, dx)), Math.max(-72, Math.min(72, dy)));
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
    };
  };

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
    if (stickPointerId.current !== null || !isPrimary(e)) return;
    e.preventDefault();
    e.stopPropagation();
    soundFX.unlock();
    tryCapturePointer(e.currentTarget, e.pointerId);
    stickPointerId.current = e.pointerId;
    const knob = e.currentTarget.querySelector<HTMLElement>('.mobile-joystick-knob');
    stickRadius.current = Math.max(
      isMobilePhone ? 25 : 34,
      (e.currentTarget.clientWidth - (knob?.clientWidth ?? (isMobilePhone ? 36 : 46))) * 0.5 - 4,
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
    if (!isPrimary(e)) return;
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
    buttonLooks.current.clear();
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

  const indoors = Boolean(telemetry.floorMap);
  useEffect(() => {
    // Removed buttons may never get pointerup. Keep movement and look active
    // through takeoff, but release any button that no longer exists.
    const held = heldPointers.current;
    if ((!telemetry.isFlying && !telemetry.wallTravel) || indoors || isDriving) {
      buttonLooks.current.delete('fly-up');
      buttonLooks.current.delete('fly-down');
      if (held.delete('fly-up')) engine?.setMobileAscend(0);
      if (held.delete('fly-down')) engine?.setMobileAscend(0);
    }
    if (indoors || isDriving) {
      if (held.delete('bolt')) engine?.setMobileFiring(false);
      if (held.delete('mach')) engine?.setBoost(false);
      buttonLooks.current.clear();
    }
    if (!isDriving) {
      if (held.delete('turbo')) engine?.setBoost(false);
      if (held.delete('drift')) engine?.setMobileBrake?.(false);
    }
  }, [engine, telemetry.isFlying, telemetry.wallTravel, isDriving, indoors]);

  if (isMobilePhone) {
    return (
      <>
        {/* Left Virtual Movement Thumbstick (Compact Translucent Minecraft Mobile Style) */}
        <div
          className={`mobile-joystick-zone mc-phone-stick ${stickActive ? 'is-active' : ''}`}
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

        {/* Full-Screen Touch-Look Region (Unobstructed Right Side Camera Aim & Pinch Zoom) */}
        <div
          className="mobile-look-pad"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handleLookStart}
          onPointerMove={handleLookMove}
          onPointerUp={handleLookEnd}
          onPointerCancel={handleLookEnd}
          onLostPointerCapture={handleLookEnd}
        />

        {/* Minecraft-Style Slim Top-Center System Pills (Frees Top-Right Sky & Radar Area) */}
        <div
          className="mobile-utility-strip mc-phone-top-bar"
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="mobile-util-btn mc-top-pill"
            {...press(() => engine?.cycleAtmosphereMode?.())}
          >
            {(telemetry.atmosphereMode ?? 'noon').toUpperCase()}
          </button>
          <button
            type="button"
            className={`mobile-util-btn mc-top-pill ${telemetry.isRaining ? 'active-toggle' : ''}`}
            {...press(() => engine?.toggleRain?.())}
          >
            RAIN
          </button>
          <button
            type="button"
            className={`mobile-util-btn mc-top-pill ${audioMuted ? 'muted' : ''}`}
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
              className="mobile-util-btn mc-top-pill"
              aria-label="Open controls walkthrough"
              {...press(onGuide)}
            >
              GUIDE
            </button>
          )}
          {onPause && (
            <button
              type="button"
              className="mobile-util-btn mc-top-pill"
              aria-label="Pause"
              {...press(onPause)}
            >
              PAUSE
            </button>
          )}
        </div>

        {/* Minecraft-Style Slim Translucent Bottom-Center Hotbar (Zero Right-Side Footprint) */}
        <div
          className="mc-phone-hotbar"
          role="toolbar"
          aria-label="Powers hotbar"
          onContextMenu={(e) => e.preventDefault()}
        >
          {isDriving ? (
            <>
              <button
                type="button"
                className="mc-hotbar-slot"
                {...press(() => engine?.triggerCarHorn?.())}
              >
                <span className="mc-slot-glyph" aria-hidden="true">♪</span>
                <span className="mc-slot-label">HORN</span>
              </button>
              <button
                type="button"
                className={`mc-hotbar-slot ${telemetry.isBoosting ? 'is-selected' : ''}`}
                {...hold('turbo', (on) => engine?.setBoost(on))}
              >
                <span className="mc-slot-glyph" aria-hidden="true">⚡</span>
                <span className="mc-slot-label">TURBO</span>
              </button>
              <button
                type="button"
                className="mc-hotbar-slot is-context"
                {...(telemetry.inAPC
                  ? press(() => engine?.toggleFlight(), true)
                  : press(() => engine?.toggleEnterExitVehicle?.(), true))}
              >
                <span className="mc-slot-glyph" aria-hidden="true">↩</span>
                <span className="mc-slot-label">{telemetry.inAPC ? 'EXIT APC' : 'EXIT'}</span>
              </button>
              {telemetry.inAPC && (
                <span className="mc-hotbar-slot">
                  <span className="mc-slot-glyph">{telemetry.speedKmh}</span>
                  <span className="mc-slot-label">KM/H</span>
                </span>
              )}
            </>
          ) : (
            <>
              {!telemetry.floorMap && (<>
                <button
                  type="button"
                  className={`mc-hotbar-slot ${telemetry.heldVehicleName ? 'is-context' : ''}`}
                  {...press(() => engine?.triggerCarGrabOrThrow(), true)}
                >
                  <span className="mc-slot-glyph" aria-hidden="true">
                    {telemetry.heldVehicleName ? '↗' : '⊞'}
                  </span>
                  <span className="mc-slot-label">
                    {telemetry.heldVehicleName ? 'HURL' : 'LIFT CAR'}
                  </span>
                </button>

                <button
                  type="button"
                  className="mc-hotbar-slot"
                  {...press(() => engine?.triggerMeteorSlam(), true)}
                >
                  <span className="mc-slot-glyph" aria-hidden="true">☄</span>
                  <span className="mc-slot-label">{slamLabel}</span>
                </button>

                <button
                  type="button"
                  className={`mc-hotbar-slot ${travelActive ? 'is-selected' : ''}`}
                  aria-pressed={!!travelActive}
                  {...press(() => engine?.toggleFlight())}
                >
                  <span className="mc-slot-glyph" aria-hidden="true">✦</span>
                  <span className="mc-slot-label">{travelLabel}</span>
                </button>

                <button
                  type="button"
                  className={`mc-hotbar-slot ${telemetry.isBoosting ? 'is-selected' : ''}`}
                  {...hold('mach', (on) => engine?.setBoost(on))}
                >
                  <span className="mc-slot-glyph" aria-hidden="true">»</span>
                  <span className="mc-slot-label">{boostLabel}</span>
                </button>

                {telemetry.nearbyDriveVehicleName && !telemetry.heldVehicleName && (
                  <button
                    type="button"
                    className="mc-hotbar-slot is-context"
                    {...press(() => engine?.toggleEnterExitVehicle?.(), true)}
                  >
                    <span className="mc-slot-glyph" aria-hidden="true">◈</span>
                    <span className="mc-slot-label">DRIVE</span>
                  </button>
                )}
              </>)}

              {character === 'mason' && indoors && (
                <button type="button" className="mc-hotbar-slot" {...press(() => engine?.toggleFlight())}>
                  <span className="mc-slot-label">APC</span>
                </button>
              )}
              {telemetry.interiorActionPrompt && !telemetry.heldVehicleName && (
                <button
                  type="button"
                  className="mc-hotbar-slot is-context"
                  {...press(() => engine?.triggerInteriorInteraction?.(), true)}
                >
                  <span className="mc-slot-glyph" aria-hidden="true">◉</span>
                  <span className="mc-slot-label">USE</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Minecraft-Style Minimal Semi-Transparent Floating Right-Thumb Circles (No Container Box) */}
        <div className="mc-phone-right-pad" onContextMenu={(e) => e.preventDefault()}>
          {isDriving ? (
            <>
            {telemetry.inAPC && (
              <button type="button" className="mc-circle-btn mc-btn-primary mc-pos-bolt"
                {...hold('bolt', (on) => engine?.setMobileFiring(on), true)}>
                <span className="mc-circle-glyph" aria-hidden="true">{fighter.glyph}</span>
                <span className="mc-circle-label">MG</span>
              </button>
            )}
            <button
              type="button"
              className="mc-circle-btn mc-btn-primary mc-pos-drift"
              {...hold('drift', (on) => engine?.setMobileBrake?.(on), true)}
            >
              <span className="mc-circle-label">DRIFT</span>
            </button>
            </>
          ) : (
            <>
              {!telemetry.floorMap && (<>
                <button
                  type="button"
                  className="mc-circle-btn mc-btn-primary mc-pos-bolt"
                  {...hold('bolt', (on) => engine?.setMobileFiring(on), true)}
                >
                  <span className="mc-circle-glyph" aria-hidden="true">{fighter.glyph}</span>
                  <span className="mc-circle-label">{fighter.primary.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  className="mc-circle-btn mc-pos-punch"
                  {...press(() => engine?.triggerPunch?.(), true)}
                >
                  <span className="mc-circle-label">{specialLabel}</span>
                </button>
              </>)}

              {telemetry.wallTravel ? (
                <button type="button" className="mc-circle-btn mc-pos-jump"
                  {...hold('fly-up', on => engine?.setMobileAscend(on ? 1 : 0))}>
                  <span className="mc-circle-glyph" aria-hidden="true">▲</span>
                  <span className="mc-circle-label">CLIMB</span>
                </button>
              ) : telemetry.isFlying ? (
                <>
                  <button
                    type="button"
                    className="mc-circle-btn mc-btn-flight mc-pos-up"
                    {...hold('fly-up', (on) => engine?.setMobileAscend(on ? 1 : 0))}
                  >
                    <span className="mc-circle-glyph" aria-hidden="true">▲</span>
                    <span className="mc-circle-label">UP</span>
                  </button>

                  <button
                    type="button"
                    className="mc-circle-btn mc-btn-flight mc-pos-down"
                    {...hold('fly-down', (on) => engine?.setMobileAscend(on ? -1 : 0))}
                  >
                    <span className="mc-circle-glyph" aria-hidden="true">▼</span>
                    <span className="mc-circle-label">DOWN</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="mc-circle-btn mc-pos-jump"
                  {...press(() => engine?.triggerJumpOrVault?.())}
                >
                  <span className="mc-circle-glyph" aria-hidden="true">⤒</span>
                  <span className="mc-circle-label">JUMP</span>
                </button>
              )}
            </>
          )}
        </div>
      </>
    );
  }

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
          {(telemetry.atmosphereMode ?? 'noon').toUpperCase()}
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
            {telemetry.inAPC && (
              <button type="button" className="power-slot-btn"
                {...hold('bolt', (on) => engine?.setMobileFiring(on), true)}>
                <span className="power-key">LMB</span>
                <span className="power-label">MG</span>
              </button>
            )}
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

            {telemetry.inAPC && (
              <button type="button" className="power-slot-btn active-toggle"
                {...press(() => engine?.toggleFlight(), true)}>
                <span className="power-key">[F]</span>
                <span className="power-label">EXIT APC</span>
              </button>
            )}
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
            {!telemetry.floorMap && (<>
              <button type="button" className="power-slot-btn" {...hold('bolt', (on) => engine?.setMobileFiring(on), true)}>
                <span className="power-key">LMB</span>
                <span className="power-label">{fighter.primary.toUpperCase()}</span>
              </button>

              <button
                type="button"
                className="power-slot-btn"
                {...press(() => engine?.triggerPunch?.(), true)}
              >
                <span className="power-key">RMB</span>
                <span className="power-label">{specialLabel}</span>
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
                <span className="power-label">{slamLabel}</span>
              </button>

              <button
                type="button"
                className={`power-slot-btn ${travelActive ? 'active-toggle' : ''}`}
                aria-pressed={!!travelActive}
                {...press(() => engine?.toggleFlight())}
              >
                <span className="power-key">[F]</span>
                <span className="power-label">{travelLabel}</span>
              </button>

              {telemetry.wallTravel ? (
                <button type="button" className="power-slot-btn"
                  {...hold('fly-up', on => engine?.setMobileAscend(on ? 1 : 0))}>
                  <span className="power-key">↑</span>
                  <span className="power-label">CLIMB</span>
                </button>
              ) : telemetry.isFlying ? (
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
                <span className="power-label">{boostLabel}</span>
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
            </>)}

            {character === 'mason' && indoors && (
              <button type="button" className="power-slot-btn" {...press(() => engine?.toggleFlight())}>
                <span className="power-key">[F]</span>
                <span className="power-label">APC</span>
              </button>
            )}
            {telemetry.interiorActionPrompt && !telemetry.heldVehicleName && (
              <button
                type="button"
                className="power-slot-btn ult-ready"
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
