import React, { useRef, useState } from 'react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { GameControls } from '../engine/gameControls';
import { TelemetrySnapshot } from '../engine/gameState';

interface MobileTouchDeckProps {
  /** Three.js engine or Unity WebGL host. */
  engine: GameControls | null;
  telemetry: TelemetrySnapshot;
}

export const MobileTouchDeck: React.FC<MobileTouchDeckProps> = ({ engine, telemetry }) => {
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const stickOrigin = useRef<{ x: number; y: number } | null>(null);
  const stickTouchId = useRef<number | null>(null);
  const lookTouchId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number } | null>(null);
  const pinchLastDist = useRef<number | null>(null);

  const pulseHaptic = (heavy = false) => {
    Haptics.impact({ style: heavy ? ImpactStyle.Heavy : ImpactStyle.Light }).catch(() => {});
  };

  // Pointer events fire exactly once per press for touch, pen and mouse. (React registers touch
  // listeners as passive, so touch handlers can't cancel the follow-up click: every tap used to
  // fire twice — FLY toggled on and straight back off, LIFT grabbed then threw.)
  const isPrimary = (e: React.PointerEvent) => e.pointerType !== 'mouse' || e.button === 0;

  const press = (action: () => void, heavy = false) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!isPrimary(e)) return;
      pulseHaptic(heavy);
      action();
    },
  });

  const hold = (set: (active: boolean) => void, haptic = false) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!isPrimary(e)) return;
      if (haptic) pulseHaptic(false);
      set(true);
    },
    onPointerUp: () => set(false),
    onPointerCancel: () => set(false),
    onPointerLeave: () => set(false),
  });

  const updateStick = (clientX: number, clientY: number) => {
    if (!stickOrigin.current) return;
    const maxR = 46;
    let dx = clientX - stickOrigin.current.x;
    let dy = clientY - stickOrigin.current.y;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    // Slight deadzone (8%) so resting a thumb doesn't drift
    const normX = Math.abs(dx / maxR) < 0.08 ? 0 : dx / maxR;
    const normY = Math.abs(dy / maxR) < 0.08 ? 0 : dy / maxR;
    setKnobOffset({ x: dx, y: dy });
    engine?.setMobileMove(normX, normY);
  };

  const handleStickStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (stickTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    stickTouchId.current = touch.identifier;
    // True floating origin right under the player's thumb for zero initial jump on phones/tablets
    stickOrigin.current = {
      x: touch.clientX,
      y: touch.clientY,
    };
    updateStick(touch.clientX, touch.clientY);
  };

  const handleStickMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (stickTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === stickTouchId.current) {
        updateStick(t.clientX, t.clientY);
        break;
      }
    }
  };

  const handleStickEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (stickTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === stickTouchId.current) {
        stickTouchId.current = null;
        stickOrigin.current = null;
        setKnobOffset({ x: 0, y: 0 });
        engine?.setMobileMove(0, 0);
        break;
      }
    }
  };

  // Only fingers that started on the look pad count (targetTouches): the joystick thumb and held deck
  // buttons are separate elements, so aiming while moving or firing never turns into a pinch-zoom.
  const pinchDistance = (list: React.TouchList): number =>
    Math.hypot(list[0].clientX - list[1].clientX, list[0].clientY - list[1].clientY);

  const handleLookStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.targetTouches.length >= 2) {
      pinchLastDist.current = pinchDistance(e.targetTouches);
      return;
    }
    if (lookTouchId.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    lookTouchId.current = t.identifier;
    lookLast.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.targetTouches.length >= 2) {
      const dist = pinchDistance(e.targetTouches);
      if (pinchLastDist.current !== null) {
        engine?.zoomCameraByDelta((pinchLastDist.current - dist) * 0.0038);
      }
      pinchLastDist.current = dist;
      return;
    }
    pinchLastDist.current = null;
    if (lookTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === lookTouchId.current) {
        if (lookLast.current) {
          engine?.rotateCameraByTouch(
            t.clientX - lookLast.current.x,
            t.clientY - lookLast.current.y,
          );
        }
        lookLast.current = { x: t.clientX, y: t.clientY };
        break;
      }
    }
  };

  const handleLookEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.targetTouches.length < 2) {
      pinchLastDist.current = null;
    }
    if (lookTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchId.current) {
        // Hand looking over to a finger still on the pad (e.g. the one left after a pinch).
        const rest = e.targetTouches[0];
        lookTouchId.current = rest ? rest.identifier : null;
        lookLast.current = rest ? { x: rest.clientX, y: rest.clientY } : null;
        break;
      }
    }
  };

  return (
    <>
      {/* Left Virtual Movement Thumbstick (Phone & Tablet Independent Multi-Touch) */}
      <div
        className="mobile-joystick-zone"
        onTouchStart={handleStickStart}
        onTouchMove={handleStickMove}
        onTouchEnd={handleStickEnd}
        onTouchCancel={handleStickEnd}
      >
        <div
          className="mobile-joystick-knob"
          style={{
            transform: `translate(calc(-50% + ${knobOffset.x}px), calc(-50% + ${knobOffset.y}px))`,
          }}
        />
      </div>

      {/* Right Screen Touch-Look Region (Phone & Tablet Independent Multi-Touch) */}
      <div
        className="mobile-look-pad"
        onTouchStart={handleLookStart}
        onTouchMove={handleLookMove}
        onTouchEnd={handleLookEnd}
        onTouchCancel={handleLookEnd}
      />

      {/* Streamlined Action Bar (Lightning, One-Hand Car Lift, Slam & Flight) */}
      <div className="power-bar-dock" onContextMenu={(e) => e.preventDefault()}>
        <button type="button" className="power-slot-btn" {...hold((on) => engine?.setMobileFiring(on), true)}>
          <span className="power-key">CLICK</span>
          <span className="power-label">BOLT</span>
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

        <button
          type="button"
          className={`power-slot-btn ${!telemetry.isFlying ? 'flight-only-mobile' : ''}`}
          {...hold((on) => engine?.setMobileAscend(on ? 1 : 0))}
        >
          <span className="power-key">SPACE</span>
          <span className="power-label">UP</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${!telemetry.isFlying ? 'flight-only-mobile' : ''}`}
          {...hold((on) => engine?.setMobileAscend(on ? -1 : 0))}
        >
          <span className="power-key">[C]</span>
          <span className="power-label">DOWN</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${telemetry.isBoosting ? 'active-toggle' : ''}`}
          {...hold((on) => engine?.setBoost(on))}
        >
          <span className="power-key">SHIFT</span>
          <span className="power-label">MACH</span>
        </button>
      </div>
    </>
  );
};
