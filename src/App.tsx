import React, { useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { IonApp, IonPage, IonContent, setupIonicReact } from '@ionic/react';
import { soundFX } from './engine/audioSynth';

/* Core Ionic CSS */
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import './theme/game.css';

import { ApexOpenWorldEngine, type EngineLoadProgress } from './engine/openWorldEngine';
import { createInitialTelemetry, TelemetrySnapshot } from './engine/gameState';
import type { GameControls } from './engine/gameControls';
import type { QualityMode } from './engine/qualityGovernor';
import { MobileTouchDeck } from './components/MobileTouchDeck';
import { LeonidaMinimap } from './components/LeonidaMinimap';
import { GameLoadingScreen } from './components/GameLoadingScreen';
import {
  clearWebAuthSession,
  hasAuthenticatedWebSession,
  VercelLoginGate,
} from './components/VercelLoginGate';

setupIonicReact({ mode: 'md' });

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(() => hasAuthenticatedWebSession());
  const [controls, setControls] = useState<GameControls | null>(null);
  const [loadState, setLoadState] = useState<EngineLoadProgress>({
    progress: 0.05,
    stage: 'PREPARING LEONIDA ENGINE...',
    ready: false,
  });
  const [showLoadingOverlay, setShowLoadingOverlay] = useState<boolean>(true);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);
  const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
  const telemetryRef = useRef(telemetry);
  const controlsRef = useRef<GameControls | null>(controls);
  const pauseMenuOpenRef = useRef(pauseMenuOpen);
  const loadReadyRef = useRef(loadState.ready);
  telemetryRef.current = telemetry;
  controlsRef.current = controls;
  pauseMenuOpenRef.current = pauseMenuOpen;
  loadReadyRef.current = loadState.ready;
  const [isTouchUi, setIsTouchUi] = useState(() =>
    Capacitor.isNativePlatform() ||
    (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches),
  );
  const [isPortraitTouch, setIsPortraitTouch] = useState(() => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return false;
    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    return coarse && window.innerWidth > 0 && window.innerHeight > window.innerWidth;
  });

  useEffect(() => {
    controls?.setPaused?.(pauseMenuOpen || isPortraitTouch);
  }, [controls, pauseMenuOpen, isPortraitTouch]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('is-touch-ui', isTouchUi);
    }
  }, [isTouchUi]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const onPauseKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyP' || (e.code === 'Escape' && pauseMenuOpenRef.current)) {
        e.preventDefault();
        setPauseMenuOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onPauseKey);
    cleanups.push(() => window.removeEventListener('keydown', onPauseKey));

    if (Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.hide().catch(() => {});

      const stateSub = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          soundFX.suspend();
          if (loadReadyRef.current) {
            setPauseMenuOpen(true);
          }
        } else if (!pauseMenuOpenRef.current) {
          soundFX.resumeIfUnmuted();
        }
      });
      const backSub = CapacitorApp.addListener('backButton', () => {
        if (telemetryRef.current.drivingVehicleName) {
          controlsRef.current?.toggleEnterExitVehicle?.();
          return;
        }
        setPauseMenuOpen((prev) => !prev);
      });
      cleanups.push(() => {
        stateSub.then((h) => h.remove()).catch(() => {});
        backSub.then((h) => h.remove()).catch(() => {});
      });
    }
    const mq = typeof window !== 'undefined' ? window.matchMedia?.('(pointer: coarse)') : null;
    const syncOrientation = () => {
      if (typeof window === 'undefined') return;
      const coarse = Boolean(mq?.matches);
      setIsTouchUi(Capacitor.isNativePlatform() || coarse);
      if (Capacitor.isNativePlatform()) {
        setIsPortraitTouch(false);
      } else {
        setIsPortraitTouch(coarse && window.innerWidth > 0 && window.innerHeight > window.innerWidth);
      }
    };
    const tryLockLandscape = () => {
      const orientationApi = (
        window.screen as Screen & {
          orientation?: { lock?: (mode: string) => Promise<void> };
        }
      )?.orientation;
      orientationApi?.lock?.('landscape')?.catch(() => {});
    };
    syncOrientation();
    tryLockLandscape();
    if (mq) {
      mq.addEventListener?.('change', syncOrientation);
      cleanups.push(() => mq.removeEventListener?.('change', syncOrientation));
    }
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    window.addEventListener('pointerdown', tryLockLandscape, { passive: true });
    cleanups.push(() => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      window.removeEventListener('pointerdown', tryLockLandscape);
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  useEffect(() => {
    if (!isAuthorized) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    setShowLoadingOverlay(true);
    setLoadState({
      progress: 0.05,
      stage: 'PREPARING LEONIDA ENGINE...',
      ready: false,
    });

    let cancelled = false;
    let instance: ApexOpenWorldEngine | null = null;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    let raf2 = 0;

    // Yield two animation frames so the browser paints the loading screen at t=0ms before heavy world gen begins
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        instance = new ApexOpenWorldEngine(viewport, {
          onTelemetry: (snap) => setTelemetry(snap),
          onAnnouncement: () => {
            // Keep viewport 100% unobstructed: no center/corner banner popups
          },
          onLoadProgress: (info) => {
            if (cancelled) return;
            setLoadState((prev) => ({
              progress: Math.max(prev.progress, info.progress),
              stage: info.stage,
              ready: info.ready,
            }));
            if (info.ready && !fadeTimer) {
              fadeTimer = setTimeout(() => {
                if (!cancelled) setShowLoadingOverlay(false);
              }, 420);
            }
          },
        });
        setControls(instance);
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (fadeTimer) clearTimeout(fadeTimer);
      instance?.dispose();
      setControls(null);
    };
  }, [isAuthorized]);

  if (!isAuthorized) {
    return (
      <IonApp>
        <IonPage>
          <IonContent fullscreen scrollY={false}>
            <VercelLoginGate onAuthenticated={() => setIsAuthorized(true)} />
          </IonContent>
        </IonPage>
      </IonApp>
    );
  }

  const damageRatio = Math.max(
    0,
    Math.min(1, 1 - telemetry.vitals.hp / Math.max(1, telemetry.vitals.maxHp)),
  );
  const dmgOpacity = damageRatio > 0.04 ? Math.min(0.85, damageRatio * 1.15) : 0;

  return (
    <IonApp className={isTouchUi ? 'is-touch-ui' : undefined}>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* Unified 64-bit HDR & Real-Time Shadow Pipeline across Desktop & Mobile */}
          <div ref={viewportRef} className="world-viewport" />

          {showLoadingOverlay && (
            <GameLoadingScreen
              progress={loadState.progress}
              stage={loadState.stage}
              ready={loadState.ready}
              isTouchUi={isTouchUi}
            />
          )}

          {/* Damage Feedback Vignette + Crisp Aim Crosshair + Compact Corner Telemetry */}
          {loadState.ready && dmgOpacity > 0 && (
            <div className="damage-vignette" style={{ opacity: dmgOpacity }} />
          )}
          {loadState.ready && <div className="aim-reticle" aria-hidden="true" />}
          {loadState.ready && (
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
              {telemetry.isRaining ? ' · RAIN' : ''} · {telemetry.fps} FPS ·{' '}
              {(telemetry.qualityMode ?? 'auto') === 'auto'
                ? `AUTO·${(telemetry.effectiveQualityTier ?? 'high').toUpperCase()}`
                : (telemetry.qualityMode ?? 'high').toUpperCase()}
            </span>
            <span className="hud-hints">
              {isTouchUi
                ? telemetry.interiorActionPrompt
                  ? telemetry.interiorActionPrompt.replace(/^\[Q\]\s*/i, 'Tap USE: ')
                  : telemetry.drivingVehicleName
                    ? 'Left Stick Drive · Swipe Look · Right Dock Brake / Horn / Exit'
                    : telemetry.nearbyDriveVehicleName
                      ? `Tap DRIVE for ${telemetry.nearbyDriveVehicleName} · Hold BOLT`
                      : 'Left Stick Move · Swipe Screen Look · Right Dock Powers'
                : telemetry.interiorActionPrompt
                  ? telemetry.interiorActionPrompt
                  : telemetry.drivingVehicleName
                    ? '[W/A/S/D] Steer · [Space] Drift · [H] Horn · [V] Exit Car'
                    : telemetry.nearbyDriveVehicleName
                      ? `[RMB] Punch · [V] Drive ${telemetry.nearbyDriveVehicleName} · [E] Lift · [T] Time`
                      : '[LMB] Bolt · [RMB] Punch · [E] Lift · [F] Fly · [V] Cars · [T] Time · [R] Rain'}
            </span>
          </div>
          )}

          {loadState.ready && (
            <LeonidaMinimap
              playerX={telemetry.playerX}
              playerZ={telemetry.playerZ}
              playerHeading={telemetry.playerHeading}
              wantedLevel={telemetry.wantedLevel ?? 0}
              wantedEvading={telemetry.wantedEvading ?? false}
              blips={telemetry.minimapBlips ?? []}
              streetName={telemetry.streetName ?? 'Biscayne Blvd'}
            />
          )}

          {/* Streamlined Touch & Action Controls */}
          {loadState.ready && (
            <MobileTouchDeck
              engine={controls}
              telemetry={telemetry}
              onPause={() => setPauseMenuOpen(true)}
            />
          )}

          {isPortraitTouch && (
            <div
              className="landscape-guard-overlay"
              role="alertdialog"
              aria-modal="true"
              aria-label="Rotate device to landscape"
              data-testid="landscape-orientation-guard"
            >
              <div className="landscape-guard-card">
                <div className="landscape-guard-icon" aria-hidden="true">
                  <span className="landscape-phone-frame" />
                </div>
                <h2>ROTATE TO LANDSCAPE</h2>
                <p>APEX SOVEREIGN ALWAYS PLAYS HORIZONTALLY FOR FULL WIDESCREEN CONTROLS</p>
              </div>
            </div>
          )}

          {pauseMenuOpen && (
            <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="Game Paused">
              <div className="pause-card">
                <h2>APEX SOVEREIGN</h2>
                <p>{telemetry.districtName}</p>
                <div className="pause-quality-block" role="group" aria-label="Graphics Quality">
                  <div className="pause-quality-label">
                    GRAPHICS:{' '}
                    {(telemetry.qualityMode ?? 'auto') === 'auto'
                      ? `AUTO (${(telemetry.effectiveQualityTier ?? 'high').toUpperCase()})`
                      : (telemetry.qualityMode ?? 'high').toUpperCase()}
                  </div>
                  <div className="pause-quality-pills">
                    {(
                      [
                        ['auto', 'AUTO'],
                        ['low', 'LOW'],
                        ['medium', 'MED'],
                        ['high', 'HIGH'],
                      ] as ReadonlyArray<readonly [QualityMode, string]>
                    ).map(([mode, label]) => {
                      const active = (telemetry.qualityMode ?? 'auto') === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          className={`pause-quality-pill ${active ? 'active' : ''}`}
                          aria-pressed={active}
                          onClick={() => controls?.setQualityMode?.(mode)}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="pause-actions">
                  <button
                    type="button"
                    className="reawaken-btn"
                    onClick={() => setPauseMenuOpen(false)}
                  >
                    RESUME
                  </button>
                  <button
                    type="button"
                    className="pause-secondary-btn"
                    onClick={() => controls?.toggleAudioMute?.()}
                  >
                    TOGGLE AUDIO
                  </button>
                  {Capacitor.isNativePlatform() ? (
                    <button
                      type="button"
                      className="pause-secondary-btn"
                      onClick={() => CapacitorApp.exitApp().catch(() => {})}
                    >
                      EXIT APP
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pause-secondary-btn"
                      onClick={() => {
                        setPauseMenuOpen(false);
                        void clearWebAuthSession().finally(() => {
                          setIsAuthorized(false);
                        });
                      }}
                    >
                      LOG OUT
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </IonContent>
      </IonPage>
    </IonApp>
  );
};

export default App;
