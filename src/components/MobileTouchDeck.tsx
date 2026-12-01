import React, { useRef, useState } from 'react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { ApexOpenWorldEngine } from '../engine/openWorldEngine';
import { TelemetrySnapshot } from '../engine/gameState';

interface MobileTouchDeckProps {
  engine: ApexOpenWorldEngine | null;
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

  const handleLookStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length >= 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchLastDist.current = Math.hypot(dx, dy);
      return;
    }
    if (lookTouchId.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    lookTouchId.current = t.identifier;
    lookLast.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length >= 2 && stickTouchId.current === null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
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
    if (e.touches.length < 2) {
      pinchLastDist.current = null;
    }
    if (lookTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchId.current) {
        lookTouchId.current = null;
        lookLast.current = null;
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
      <div className="power-bar-dock">
        <button
          type="button"
          className="power-slot-btn"
          onMouseDown={() => {
            pulseHaptic(false);
            engine?.setMobileFiring(true);
          }}
          onMouseUp={() => engine?.setMobileFiring(false)}
          onMouseLeave={() => engine?.setMobileFiring(false)}
          onTouchStart={(e) => {
            e.preventDefault();
            pulseHaptic(false);
            engine?.setMobileFiring(true);
          }}
          onTouchEnd={() => engine?.setMobileFiring(false)}
          onTouchCancel={() => engine?.setMobileFiring(false)}
        >
          <span className="power-key">CLICK</span>
          <span className="power-label">BOLT</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${telemetry.heldVehicleName ? 'ult-ready' : ''}`}
          onClick={() => {
            pulseHaptic(true);
            engine?.triggerCarGrabOrThrow();
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            pulseHaptic(true);
            engine?.triggerCarGrabOrThrow();
          }}
        >
          <span className="power-key">[E]</span>
          <span className="power-label">
            {telemetry.heldVehicleName ? 'HURL' : 'LIFT CAR'}
          </span>
        </button>

        <button
          type="button"
          className="power-slot-btn"
          onClick={() => {
            pulseHaptic(true);
            engine?.triggerMeteorSlam();
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            pulseHaptic(true);
            engine?.triggerMeteorSlam();
          }}
        >
          <span className="power-key">[G]</span>
          <span className="power-label">SLAM</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${telemetry.isFlying ? 'active-toggle' : ''}`}
          onClick={() => {
            pulseHaptic(false);
            engine?.toggleFlight();
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            pulseHaptic(false);
            engine?.toggleFlight();
          }}
        >
          <span className="power-key">[F]</span>
          <span className="power-label">{telemetry.isFlying ? 'LAND' : 'FLY'}</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${!telemetry.isFlying ? 'flight-only-mobile' : ''}`}
          onMouseDown={() => engine?.setMobileAscend(1)}
          onMouseUp={() => engine?.setMobileAscend(0)}
          onMouseLeave={() => engine?.setMobileAscend(0)}
          onTouchStart={(e) => {
            e.preventDefault();
            engine?.setMobileAscend(1);
          }}
          onTouchEnd={() => engine?.setMobileAscend(0)}
          onTouchCancel={() => engine?.setMobileAscend(0)}
        >
          <span className="power-key">SPACE</span>
          <span className="power-label">UP</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${!telemetry.isFlying ? 'flight-only-mobile' : ''}`}
          onMouseDown={() => engine?.setMobileAscend(-1)}
          onMouseUp={() => engine?.setMobileAscend(0)}
          onMouseLeave={() => engine?.setMobileAscend(0)}
          onTouchStart={(e) => {
            e.preventDefault();
            engine?.setMobileAscend(-1);
          }}
          onTouchEnd={() => engine?.setMobileAscend(0)}
          onTouchCancel={() => engine?.setMobileAscend(0)}
        >
          <span className="power-key">[C]</span>
          <span className="power-label">DOWN</span>
        </button>

        <button
          type="button"
          className={`power-slot-btn ${telemetry.isBoosting ? 'active-toggle' : ''}`}
          onMouseDown={() => engine?.setBoost(true)}
          onMouseUp={() => engine?.setBoost(false)}
          onMouseLeave={() => engine?.setBoost(false)}
          onTouchStart={(e) => {
            e.preventDefault();
            engine?.setBoost(true);
          }}
          onTouchEnd={() => engine?.setBoost(false)}
          onTouchCancel={() => engine?.setBoost(false)}
        >
          <span className="power-key">SHIFT</span>
          <span className="power-label">MACH</span>
        </button>
      </div>
    </>
  );
};
