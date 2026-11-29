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
import { soundFX } from './engine/audioSynth';
import { MinimapRadar } from './components/MinimapRadar';
import { MobileTouchDeck } from './components/MobileTouchDeck';
import { CharacterForgeModal } from './components/CharacterForgeModal';
import { PlatformUnityModal } from './components/PlatformUnityModal';

setupIonicReact({ mode: 'md' });

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [engine, setEngine] = useState<ApexOpenWorldEngine | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);
  const [banner, setBanner] = useState<{ title: string; sub?: string } | null>(null);
  const [forgeOpen, setForgeOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [heroPortrait, setHeroPortrait] = useState('/assets/characters/sovereign_hero.jpg');

  useEffect(() => {
    if (!viewportRef.current) return;
    let bannerTimeout: number | undefined;

    const instance = new ApexOpenWorldEngine(viewportRef.current, {
      onTelemetry: (snap) => setTelemetry(snap),
      onAnnouncement: (title, sub) => {
        setBanner({ title, sub });
        window.clearTimeout(bannerTimeout);
        bannerTimeout = window.setTimeout(() => setBanner(null), 4200);
      },
    });

    setEngine(instance);

    return () => {
      window.clearTimeout(bannerTimeout);
      instance.dispose();
    };
  }, []);

  const toggleAudio = () => {
    const next = !muted;
    soundFX.muted = next;
    setMuted(next);
  };

  const { vitals } = telemetry;

  return (
    <IonApp>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* 3D Open-World WebGL2 PBR Viewport */}
          <div ref={viewportRef} className="world-viewport" />

          {/* Crosshair Aim Reticle */}
          <div className="aim-reticle" />

          {/* Top HUD: Sovereign Invulnerable God Card + SHAZAM Wrath */}
          <div className="hud-top-bar">
            <div className="hero-vitals-card">
              <div
                className="hero-avatar-frame"
                title="Open Image-to-3D Character Forge"
                onClick={() => {
                  if (document.pointerLockElement) document.exitPointerLock();
                  setForgeOpen(true);
                }}
              >
                <img src={heroPortrait} alt="Sovereign Portrait" />
              </div>

              <div className="vitals-bars">
                <div className="hero-title-row">
                  <span>SOVEREIGN // KAHNDAQ</span>
                  <span style={{ color: '#00f5d4', fontSize: 11 }}>
                    ★ INVULNERABLE GOD
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill-shield"
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="hero-title-row" style={{ fontSize: 10 }}>
                  <span style={{ color: '#ffc83d' }}>
                    {telemetry.shazamReady
                      ? '⚡ SHAZAM! SKY-BOLT READY [R]'
                      : 'KAHNDAQ WRATH METER'}
                  </span>
                  <span style={{ color: '#ffc83d' }}>{Math.floor(vitals.wrath)}%</span>
                </div>
                <div className="bar-track" style={{ height: 7 }}>
                  <div
                    className="bar-fill-wrath"
                    style={{ width: `${vitals.wrath}%` }}
                  />
                </div>

                <div
                  style={{
                    fontFamily: 'var(--font-hud)',
                    fontSize: 10.5,
                    color: '#cbd5e1',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>
                    {telemetry.pointerLocked
                      ? 'MOUSE AIM LOCKED ([ESC] FOR CURSOR)'
                      : 'CLICK SCREEN FOR 360° FLIGHT AIM'}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Cluster: Savior Score (from Saving Civilians), Kills, Altitude & Modals */}
            <div className="hud-right-cluster">
              <div className="threat-score-box">
                <div className="skull-row" title="Outbreak Horde Intensity">
                  <span
                    style={{
                      fontFamily: 'var(--font-hud)',
                      fontSize: 10,
                      color: '#00f5d4',
                      marginRight: 8,
                      alignSelf: 'center',
                    }}
                  >
                    SAVED: {vitals.civiliansSaved} CIVILIANS
                  </span>
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <span
                      key={lvl}
                      className={lvl <= vitals.threatLevel ? 'skull-active' : 'skull-dim'}
                    >
                      ☠
                    </span>
                  ))}
                </div>
                <div className="score-readout">
                  {vitals.score.toLocaleString()} PTS
                </div>
                <div className="sub-stats-row">
                  <span style={{ color: '#00f5d4' }}>64-BIT HDR</span>
                  <span>KILLS: {vitals.kills}</span>
                  <span>CARS: {vitals.carsDestroyed}</span>
                  <span>ALT: {telemetry.altitude}M</span>
                  <span>{telemetry.fps} FPS</span>
                </div>
              </div>

              <div className="toolbar-btns">
                <button
                  type="button"
                  className="hud-pill-btn"
                  onClick={() => {
                    if (document.pointerLockElement) document.exitPointerLock();
                    setForgeOpen(true);
                  }}
                >
                  🧬 CHARACTER FORGE
                </button>
                <button
                  type="button"
                  className="hud-pill-btn"
                  onClick={() => {
                    if (document.pointerLockElement) document.exitPointerLock();
                    setPlatformOpen(true);
                  }}
                >
                  🎮 CONTROLS &amp; PLATFORMS
                </button>
                <button
                  type="button"
                  className="hud-pill-btn"
                  onClick={toggleAudio}
                >
                  {muted ? '🔇 MUTED' : '🔊 SFX ON'}
                </button>
              </div>
            </div>
          </div>

          {/* Initial 3D GLTF Unpacking Banner */}
          {telemetry.isLoadingAssets && (
            <div className="announcement-banner">
              <h2>LOADING 3D RIGGED MODELS &amp; FERRARIS...</h2>
              <p>Unpacking Draco supercars, Mixamo skeletons, and Vice HDRI reflections</p>
            </div>
          )}

          {/* Dynamic Event Banner */}
          {!telemetry.isLoadingAssets && banner && (
            <div className="announcement-banner">
              <h2>{banner.title}</h2>
              {banner.sub && <p>{banner.sub}</p>}
            </div>
          )}

          {/* Context Prompt when near or holding a Car */}
          {(telemetry.heldVehicleName || telemetry.nearbyVehiclePrompt) && (
            <div className="vehicle-context-chip">
              {telemetry.heldVehicleName
                ? `⚡ HOLDING ${telemetry.heldVehicleName.toUpperCase()} — FACE TARGET & PRESS [E] OR CLICK TO THROW!`
                : '🏎️ PRESS [E] OR [THROW CAR] TO AUTOMATICALLY PICK UP & HOLD VEHICLE'}
            </div>
          )}

          {/* GTA-Style Rotating Street, Civilian & Horde Radar */}
          <MinimapRadar telemetry={telemetry} />

          {/* Mobile Dual-Stick + Unified Flight & Superhero Power Bar */}
          <MobileTouchDeck engine={engine} telemetry={telemetry} />

          {/* Image-to-3D Character Forge Modal */}
          <CharacterForgeModal
            isOpen={forgeOpen}
            onClose={() => setForgeOpen(false)}
            engine={engine}
            onHeroPortraitChange={(url) => setHeroPortrait(url)}
          />

          {/* Controls, Vercel/Android/iOS & Unity 2022.3 Modal */}
          <PlatformUnityModal
            isOpen={platformOpen}
            onClose={() => setPlatformOpen(false)}
          />
        </IonContent>
      </IonPage>
    </IonApp>
  );
};

export default App;
