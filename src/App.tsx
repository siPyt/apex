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
import { soundFX } from './engine/audioSynth';
import { MobileTouchDeck } from './components/MobileTouchDeck';
import { CharacterForgeModal } from './components/CharacterForgeModal';
import { PlatformUnityModal } from './components/PlatformUnityModal';
import { detectUnityBuild, UnityBuildManifest, UnityHost } from './unity/unityBridge';

setupIonicReact({ mode: 'md' });

type EngineMode = 'detecting' | 'unity' | 'three';

/** `?engine=three` forces the Three.js renderer even when a Unity build exists. */
function forcedEngine(): EngineMode | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('engine');
  return value === 'three' ? 'three' : null;
}

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<EngineMode>(() => forcedEngine() ?? 'detecting');
  const [manifest, setManifest] = useState<UnityBuildManifest | null>(null);
  const [controls, setControls] = useState<GameControls | null>(null);
  const [engine, setEngine] = useState<ApexOpenWorldEngine | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);
  const [banner, setBanner] = useState<{ title: string; sub?: string } | null>(null);
  const [forgeOpen, setForgeOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [unityProgress, setUnityProgress] = useState(0);
  const [unityReady, setUnityReady] = useState(false);

  // Prefer the Unity build (public/unity-build) when it has been built; otherwise Three.js.
  useEffect(() => {
    if (mode !== 'detecting') return;
    let cancelled = false;
    detectUnityBuild().then((found) => {
      if (cancelled) return;
      setManifest(found);
      setMode(found ? 'unity' : 'three');
    });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || mode === 'detecting') return;

    if (mode === 'unity' && manifest) {
      setUnityReady(false);
      setUnityProgress(0);
      const host = new UnityHost(viewport, manifest, createInitialTelemetry(), {
        onTelemetry: (snap) => setTelemetry(snap),
        onProgress: (p) => setUnityProgress(p),
        onReady: () => setUnityReady(true),
        onError: (error) => {
          console.warn('[APEX] Unity build failed to start, using the Three.js renderer.', error);
          setMode('three');
        },
      });
      setControls(host);
      void host.start();
      return () => {
        host.dispose();
        setControls(null);
      };
    }

    let bannerTimeout: number | undefined;
    const instance = new ApexOpenWorldEngine(viewport, {
      onTelemetry: (snap) => setTelemetry(snap),
      onAnnouncement: (title, sub) => {
        setBanner({ title, sub });
        window.clearTimeout(bannerTimeout);
        bannerTimeout = window.setTimeout(() => setBanner(null), 4200);
      },
    });
    setEngine(instance);
    setControls(instance);

    return () => {
      window.clearTimeout(bannerTimeout);
      instance.dispose();
      setEngine(null);
      setControls(null);
    };
  }, [mode, manifest]);

  const toggleAudio = () => {
    const next = !muted;
    soundFX.muted = next;
    setMuted(next);
  };

  // The Character Forge and the synth SFX belong to the Three.js renderer.
  const threeMode = mode === 'three';

  return (
    <IonApp>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* Full-screen 3D viewport (Unity WebGL when built, Three.js otherwise) */}
          <div ref={viewportRef} className="world-viewport" />

          {/* Crosshair Aim Reticle */}
          <div className="aim-reticle" />

          {/* Lower-Left Pop-Up Stack: event banners above the Forge / Controls / SFX buttons (sits above the touch joystick) */}
          <div className="hud-lower-left">
            {/* Initial 3D GLTF Unpacking Banner */}
            {threeMode && telemetry.isLoadingAssets && (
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
              {threeMode && (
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
              )}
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
              {threeMode && (
                <button
                  type="button"
                  className="hud-pill-btn"
                  onClick={toggleAudio}
                >
                  {muted ? '🔇 MUTED' : '🔊 SFX ON'}
                </button>
              )}
            </div>
          </div>

          {mode === 'unity' && !unityReady && (
            <div className="engine-loading" aria-live="polite">
              <div className="engine-loading-title">APEX</div>
              <div className="engine-loading-bar">
                <div className="engine-loading-fill" style={{ width: `${Math.round(unityProgress * 100)}%` }} />
              </div>
              <div className="engine-loading-text">LOADING LEONIDA {Math.round(unityProgress * 100)}%</div>
            </div>
          )}

          {/* Mobile & Tablet Dual-Stick + Unified Flight & Superhero Power Bar (drives either renderer) */}
          <MobileTouchDeck engine={controls} telemetry={telemetry} />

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