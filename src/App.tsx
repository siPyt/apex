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

  return (
    <IonApp>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* 3D Open-World WebGL2 PBR Viewport */}
          <div ref={viewportRef} className="world-viewport" />

          {/* Crosshair Aim Reticle */}
          <div className="aim-reticle" />

          {/* Lower-Left Pop-Up Stack: event banners above the Forge / Controls / SFX buttons (sits above the touch joystick) */}
          <div className="hud-lower-left">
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

          {/* Mobile & Tablet Dual-Stick + Unified Flight & Superhero Power Bar (No lower-left radar!) */}
          <MobileTouchDeck engine={engine} telemetry={telemetry} />

          {/* Image-to-3D Character Forge Modal */}
          <CharacterForgeModal
            isOpen={forgeOpen}
            onClose={() => setForgeOpen(false)}
            engine={engine}
          />

          {/* Controls, Vercel/Android/iOS & Unity 6 Modal */}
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
