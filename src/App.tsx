import React, { useEffect, useRef, useState } from 'react';
import { IonApp, IonPage, IonContent, setupIonicReact } from '@ionic/react';

/* Core Ionic CSS */
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import './theme/game.css';

import { ApexOpenWorldEngine } from './engine/openWorldEngine';
import { createInitialTelemetry, TelemetrySnapshot } from './engine/gameState';
import type { GameControls } from './engine/gameControls';
import { MobileTouchDeck } from './components/MobileTouchDeck';
import { LeonidaMinimap } from './components/LeonidaMinimap';

setupIonicReact({ mode: 'md' });

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [controls, setControls] = useState<GameControls | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const instance = new ApexOpenWorldEngine(viewport, {
      onTelemetry: (snap) => setTelemetry(snap),
      onAnnouncement: () => {
        // Keep viewport 100% unobstructed: no center/corner banner popups
      },
    });
    setControls(instance);

    return () => {
      instance.dispose();
      setControls(null);
    };
  }, []);

  const damageRatio = Math.max(
    0,
    Math.min(1, 1 - telemetry.vitals.hp / Math.max(1, telemetry.vitals.maxHp)),
  );
  const dmgOpacity = damageRatio > 0.04 ? Math.min(0.85, damageRatio * 1.15) : 0;

  return (
    <IonApp>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* Pure Three.js Full-Screen 3D Open-World Viewport (32-bit direct on Mobile/Tablet, 64-bit HDR on PC) */}
          <div ref={viewportRef} className="world-viewport" />

          {/* Damage Feedback Vignette + Crisp Aim Crosshair + Compact Corner Telemetry */}
          {dmgOpacity > 0 && (
            <div className="damage-vignette" style={{ opacity: dmgOpacity }} />
          )}
          <div className="aim-reticle" aria-hidden="true" />
          <div className="hud-corner-strip">
            <div className="hud-top-row">
              <span className="hud-district">
                {telemetry.districtName}
                {telemetry.interiorTheme ? ` · ${telemetry.interiorTheme.toUpperCase()}` : ''}
              </span>
              {(telemetry.wantedLevel ?? 0) > 0 && (
                <span
                  className={`hud-wanted ${telemetry.wantedEvading ? 'evading' : ''}`}
                  aria-label={`Wanted level ${telemetry.wantedLevel}`}
                >
                  {'★'.repeat(telemetry.wantedLevel ?? 0)}
                </span>
              )}
            </div>
            <span className="hud-meta">
              {telemetry.drivingVehicleName
                ? `${telemetry.drivingVehicleName} · ${telemetry.speedKmh} km/h`
                : `${Math.round(telemetry.vitals.hp)} HP · ${Math.round(telemetry.vitals.energy)}⚡ · ${telemetry.speedKmh} km/h`}
              {' · '}
              {(telemetry.atmosphereMode ?? 'sunset').toUpperCase()}
              {telemetry.isRaining ? ' · RAIN' : ''} · {telemetry.fps} FPS
            </span>
            <span className="hud-hints">
              {telemetry.interiorActionPrompt
                ? telemetry.interiorActionPrompt
                : telemetry.drivingVehicleName
                  ? '[W/A/S/D] Steer · [Space] Drift · [H] Horn · [V] Exit Car'
                  : telemetry.nearbyDriveVehicleName
                    ? `[V] Drive ${telemetry.nearbyDriveVehicleName} · [E] Lift · [T] Time · [R] Rain`
                    : '[T] Time · [R] Rain · [F] Fly · [Q] Kiosk/Elevator · [V] Cars'}
            </span>
          </div>

          <LeonidaMinimap
            playerX={telemetry.playerX}
            playerZ={telemetry.playerZ}
            playerHeading={telemetry.playerHeading}
            wantedLevel={telemetry.wantedLevel ?? 0}
            wantedEvading={telemetry.wantedEvading ?? false}
            blips={telemetry.minimapBlips ?? []}
            streetName={telemetry.streetName ?? 'Biscayne Blvd'}
          />

          {/* Streamlined Touch & Action Controls */}
          <MobileTouchDeck engine={controls} telemetry={telemetry} />
        </IonContent>
      </IonPage>
    </IonApp>
  );
};

export default App;
