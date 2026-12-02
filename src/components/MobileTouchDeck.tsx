import React, { useEffect, useRef, useState } from 'react';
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
  const stickPointerId = useRef<number | null>(null);
  const stickRadius = useRef(46);
  const lookPointers = useRef(new Map<number, { x: number; y: number }>());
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
      e.preventDefault();
      pulseHaptic(heavy);
      action();
    },
  });

  const hold = (set: (active: boolean) => void, haptic = false) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!isPrimary(e)) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (haptic) pulseHaptic(false);
      set(true);
    },
    onPointerUp: () => set(false),
    onPointerCancel: () => set(false),
    onLostPointerCapture: () => set(false),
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
    // Slight deadzone (8%) so resting a thumb doesn't drift
    const normX = Math.abs(dx / maxR) < 0.08 ? 0 : dx / maxR;
    const normY = Math.abs(dy / maxR) < 0.08 ? 0 : dy / maxR;
    setKnobOffset({ x: dx, y: dy });
    engine?.setMobileMove(normX, normY);
  };

  const handleStickStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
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
    setKnobOffset({ x: 0, y: 0 });
    engine?.setMobileMove(0, 0);
  };

  const pinchDistance = (): number => {
    const [a, b] = [...lookPointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const handleLookStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lookPointers.current.size >= 2) {
      pinchLastDist.current = pinchDistance();
    }
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const previous = lookPointers.current.get(e.pointerId);
    if (!previous) return;
    e.preventDefault();
    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (lookPointers.current.size >= 2) {
      const dist = pinchDistance();
      if (pinchLastDist.current !== null) {
        engine?.zoomCameraByDelta((pinchLastDist.current - dist) * 0.0038);
      }
      pinchLastDist.current = dist;
      return;
    }

    pinchLastDist.current = null;
    engine?.rotateCameraByTouch(e.clientX - previous.x, e.clientY - previous.y);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    lookPointers.current.delete(e.pointerId);
    if (lookPointers.current.size < 2) {
      pinchLastDist.current = null;
    }
  };

  useEffect(() => {
    const reset = () => {
      stickPointerId.current = null;
      stickOrigin.current = null;
      lookPointers.current.clear();
      pinchLastDist.current = null;
      setKnobOffset({ x: 0, y: 0 });
      engine?.setMobileMove(0, 0);
      engine?.setMobileFiring(false);
      engine?.setMobileAscend(0);
      engine?.setBoost(false);
    };
    const handleVisibility = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', handleVisibility);
      engine?.setMobileMove(0, 0);
      engine?.setMobileFiring(false);
      engine?.setMobileAscend(0);
      engine?.setBoost(false);
    };
  }, [engine]);

  return (
    <>
      {/* Left Virtual Movement Thumbstick (Phone & Tablet Independent Multi-Touch) */}
      <div
        className="mobile-joystick-zone"
        onPointerDown={handleStickStart}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickEnd}
        onPointerCancel={handleStickEnd}
        onLostPointerCapture={handleStickEnd}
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
        onPointerDown={handleLookStart}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        onLostPointerCapture={handleLookEnd}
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
