import React, { useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { IonApp, IonPage, IonContent, setupIonicReact } from '@ionic/react';
import { canEnterGameFullscreen, enterGameFullscreen, lockGameLandscape } from './mobileFullscreen';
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
import { DifficultyMenu, OutbreakHud, type Run } from './components/DifficultyMenu';
import { CHARACTERS, characterHints } from './engine/characters';
import { MobileTouchDeck } from './components/MobileTouchDeck';
import { LeonidaMinimap } from './components/LeonidaMinimap';
import { GameLoadingScreen } from './components/GameLoadingScreen';
import {
  markWalkthroughCompleted,
  UiWalkthroughOverlay,
  type WalkthroughDeviceMode,
  type WalkthroughSpotlightZone,
} from './components/UiWalkthroughOverlay';
import {
  clearWebAuthSession,
  hasAuthenticatedWebSession,
  VercelLoginGate,
} from './components/VercelLoginGate';

setupIonicReact({ mode: 'md' });

function resolveDeviceMode(touchUi: boolean): WalkthroughDeviceMode {
  if (!touchUi) return 'desktop';
  if (typeof window === 'undefined') return 'phone';
  const w = window.innerWidth || 0;
  const h = window.innerHeight || 0;
  const maxDim = Math.max(w, h);
  const minDim = Math.min(w, h);
  return maxDim >= 768 && minDim >= 540 ? 'tablet' : 'phone';
}

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(() => hasAuthenticatedWebSession());
  const [run, setRun] = useState<Run | null>(null);
  const character = run?.character ?? 'apex';
  const fighter = CHARACTERS[character];
  const [choosing, setChoosing] = useState(false);
  const selectingRef = useRef(false);
  selectingRef.current = choosing;
  const [controls, setControls] = useState<GameControls | null>(null);
  const [loadState, setLoadState] = useState<EngineLoadProgress>({
    progress: 0.05,
    stage: 'PREPARING LEONIDA ENGINE...',
    ready: false,
  });
  const [showLoadingOverlay, setShowLoadingOverlay] = useState<boolean>(true);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);
  const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [walkthroughSpotlight, setWalkthroughSpotlight] = useState<WalkthroughSpotlightZone | null>(null);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => soundFX.muted);
  const autoWalkthroughCheckedRef = useRef(false);
  const telemetryRef = useRef(telemetry);
  const controlsRef = useRef<GameControls | null>(controls);
  const pauseMenuOpenRef = useRef(pauseMenuOpen);
  const walkthroughOpenRef = useRef(walkthroughOpen);
  const loadReadyRef = useRef(loadState.ready);
  telemetryRef.current = telemetry;
  controlsRef.current = controls;
  pauseMenuOpenRef.current = pauseMenuOpen;
  walkthroughOpenRef.current = walkthroughOpen;
  loadReadyRef.current = loadState.ready;
  const [isTouchUi, setIsTouchUi] = useState(() =>
    Capacitor.isNativePlatform() ||
    Boolean(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches),
  );
  const [deviceMode, setDeviceMode] = useState<WalkthroughDeviceMode>(() =>
    resolveDeviceMode(
      Capacitor.isNativePlatform() ||
        Boolean(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches),
    ),
  );
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [isPortraitTouch, setIsPortraitTouch] = useState(() => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return false;
    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    return coarse && window.innerWidth > 0 && window.innerHeight > window.innerWidth;
  });

  const handleToggleAudio = () => {
    if (controlsRef.current?.toggleAudioMute) {
      const next = controlsRef.current.toggleAudioMute();
      setAudioMuted(next);
    } else {
      const next = soundFX.setMuted(!soundFX.muted);
      setAudioMuted(next);
    }
  };

  useEffect(() => {
    const modalOpen = pauseMenuOpen || walkthroughOpen || (loadState.ready && (isPortraitTouch || showLoadingOverlay));
    controls?.setPaused?.(modalOpen);
    if (modalOpen && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }, [controls, pauseMenuOpen, walkthroughOpen, isPortraitTouch, loadState.ready, showLoadingOverlay]);

  useEffect(() => {
    if (!walkthroughOpen) {
      setWalkthroughSpotlight(null);
    }
  }, [walkthroughOpen]);

  useEffect(() => {
    if (
      loadState.ready &&
      !showLoadingOverlay &&
      !isPortraitTouch &&
      !autoWalkthroughCheckedRef.current
    ) {
      autoWalkthroughCheckedRef.current = true;
      if (run?.guide) {
        setWalkthroughOpen(true);
      }
    }
  }, [loadState.ready, showLoadingOverlay, isPortraitTouch, run]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('is-touch-ui', isTouchUi);
    }
  }, [isTouchUi]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const onPauseKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (selectingRef.current) {
        if (e.code === 'Escape') setChoosing(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'F1' || (e.code === 'Slash' && e.shiftKey)) {
        if (!loadReadyRef.current) return;
        e.preventDefault();
        setPauseMenuOpen(false);
        setWalkthroughOpen((prev) => !prev);
        return;
      }
      if (e.code === 'KeyP') {
        if (!loadReadyRef.current) return;
        e.preventDefault();
        if (walkthroughOpenRef.current) {
          markWalkthroughCompleted();
          setWalkthroughOpen(false);
        }
        setPauseMenuOpen((prev) => !prev);
        return;
      }
      if (e.code === 'Escape' && !walkthroughOpenRef.current) {
        if (pauseMenuOpenRef.current) {
          e.preventDefault();
          setPauseMenuOpen(false);
        } else if (loadReadyRef.current && typeof document !== 'undefined' && !document.pointerLockElement) {
          e.preventDefault();
          setPauseMenuOpen(true);
        }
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
        if (!loadReadyRef.current) return;
        if (selectingRef.current) { setChoosing(false); return; }
        if (walkthroughOpenRef.current) {
          markWalkthroughCompleted();
          setWalkthroughOpen(false);
          return;
        }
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
      const nextTouch = Capacitor.isNativePlatform() || coarse;
      setIsTouchUi(nextTouch);
      setDeviceMode(resolveDeviceMode(nextTouch));
      if (Capacitor.isNativePlatform()) {
        setIsPortraitTouch(false);
      } else {
        setIsPortraitTouch(coarse && window.innerWidth > 0 && window.innerHeight > window.innerWidth);
      }
    };
    syncOrientation();
    if (Capacitor.isNativePlatform() || window.matchMedia?.('(display-mode: fullscreen)').matches) {
      void lockGameLandscape();
    }
    const syncFullscreen = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      syncOrientation();
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    cleanups.push(() => document.removeEventListener('fullscreenchange', syncFullscreen));
    if (mq) {
      mq.addEventListener?.('change', syncOrientation);
      cleanups.push(() => mq.removeEventListener?.('change', syncOrientation));
    }
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    window.visualViewport?.addEventListener?.('resize', syncOrientation);
    cleanups.push(() => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      window.visualViewport?.removeEventListener?.('resize', syncOrientation);
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  useEffect(() => {
    if (!isAuthorized || !run) return;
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
        }, run.mode, run.roll, run.character);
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
  }, [isAuthorized, run]);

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

  // Browsers show an exit notice on entry, so only request fullscreen on an explicit tap.
  const renderFullscreenButton = (className: string) =>
    !fullscreen && canEnterGameFullscreen(isTouchUi) && (
      <button type="button" className={className} onClick={() => void enterGameFullscreen(isTouchUi)}>
        FULL SCREEN
      </button>
    );

  return (
    <IonApp
      className={isTouchUi ? 'is-touch-ui' : undefined}
      data-device-mode={deviceMode}
      data-walkthrough-spotlight={walkthroughSpotlight ?? undefined}
    >
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* Unified 64-bit HDR & Real-Time Shadow Pipeline across Desktop & Mobile */}
          <div ref={viewportRef} className="world-viewport" />

          {(!run || choosing) && !isPortraitTouch && (
            <DifficultyMenu initial={run?.mode} initialCharacter={character}
              onCancel={run ? () => setChoosing(false) : undefined}
              onStart={next => {
                if (!next.guide) markWalkthroughCompleted();
                autoWalkthroughCheckedRef.current = false;
                setChoosing(false);
                setPauseMenuOpen(false);
                setWalkthroughOpen(false);
                setLoadState({ ready: false, progress: .05, stage: 'PREPARING LEONIDA' });
                setShowLoadingOverlay(true);
                setTelemetry(createInitialTelemetry());
                setRun(next);
              }}
            />
          )}
          {run && showLoadingOverlay && (
            <GameLoadingScreen
              character={character}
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
          {loadState.ready && !telemetry.floorMap && (
            <div className="aim-reticle" aria-hidden="true">
              {telemetry.travelHint && <span className="combat-contact">{telemetry.travelHint}</span>}
              {telemetry.impact && (
                <span key={telemetry.impact.id} className="combat-contact">
                  <span>{telemetry.impact.move}{telemetry.impact.hits > 1 && ` \u00d7${telemetry.impact.hits}`}</span>
                </span>
              )}
            </div>
          )}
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
              {(telemetry.atmosphereMode ?? 'noon').toUpperCase()}
              {telemetry.isRaining ? ' · RAIN' : ''} · {telemetry.fps} FPS ·{' '}
              {(telemetry.qualityMode ?? 'auto') === 'auto'
                ? `AUTO·${(telemetry.effectiveQualityTier ?? 'high').toUpperCase()}`
                : (telemetry.qualityMode ?? 'high').toUpperCase()}
            </span>
            <span className="hud-hints">
              {telemetry.wallTravel
                ? isTouchUi ? 'Stick forward to leap · Climb to scale the wall · Drop to release'
                  : '[W] Leap ahead · [↑] Climb · [←/→] Steer · [F] Drop'
                : telemetry.inAPC
                ? isTouchUi ? 'Drive with the stick · Tap EXIT APC to get out'
                  : '[W/A/S/D] Steer · [Space] Drift · [H] Horn · [F] Exit APC'
                : isTouchUi
                ? telemetry.interiorActionPrompt
                  ? telemetry.interiorActionPrompt.replace(/^\[Q\]\s*/i, 'USE · ')
                  : telemetry.drivingVehicleName
                    ? 'Left Stick Drive · Swipe Look · Right Dock Brake / Horn / Exit'
                    : telemetry.nearbyDriveVehicleName
                      ? `Tap DRIVE for ${telemetry.nearbyDriveVehicleName} · Hold ${fighter.primary.toUpperCase()}`
                      : 'Left Stick Move · Swipe Screen Look · Right Dock Powers'
                : telemetry.interiorActionPrompt
                  ? telemetry.interiorActionPrompt
                  : telemetry.drivingVehicleName
                    ? '[W/A/S/D] Steer · [Space] Drift · [H] Horn · [V] Exit Car'
                    : telemetry.nearbyDriveVehicleName
                      ? `[RMB] ${fighter.special} · [V] Drive ${telemetry.nearbyDriveVehicleName} · [E] Lift · [T] Time`
                      : `${characterHints(character)} · [V] Cars · [T] Time · [R] Rain`}
            </span>
            {telemetry.outbreak && <OutbreakHud status={telemetry.outbreak} />}
            {telemetry.dispatch && (
              <div className={`dispatch-call dispatch-${telemetry.dispatch.phase}`}>
                <strong>
                  {telemetry.dispatch.phase === 'rescue' ? '01 / Civilian in danger'
                    : telemetry.dispatch.phase === 'supply' ? '02 / Medical supplies' : 'Rescue complete'}
                </strong>
                <span>{telemetry.dispatch.instruction}</span>
              </div>
            )}
          </div>
          )}
          {loadState.ready && telemetry.dispatch?.marker && (
            <div
              className={`dispatch-marker dispatch-${telemetry.dispatch.phase}`}
              style={{ left: `${telemetry.dispatch.marker.x}%`, top: `${telemetry.dispatch.marker.y}%` }}
              aria-hidden="true"
            >
              <i>{telemetry.dispatch.marker.edge ? '↻' : '+'}</i>
              {telemetry.dispatch.marker.distance} m
            </div>
          )}

          {/* Desktop Top-Right Quick Actions (Guide & Pause for Mouse Users) */}
          {loadState.ready && !isTouchUi && (
            <div className="desktop-quick-strip" onContextMenu={(e) => e.preventDefault()}>
              <button
                type="button"
                className="desktop-quick-btn"
                aria-label="Open controls walkthrough"
                onClick={() => {
                  setPauseMenuOpen(false);
                  setWalkthroughOpen(true);
                }}
              >
                GUIDE [?]
              </button>
              <button
                type="button"
                className="desktop-quick-btn"
                aria-label="Pause game"
                onClick={() => {
                  setWalkthroughOpen(false);
                  setPauseMenuOpen(true);
                }}
              >
                PAUSE [P]
              </button>
            </div>
          )}

          {loadState.ready && (
            <LeonidaMinimap
              playerX={telemetry.playerX}
              playerZ={telemetry.playerZ}
              playerHeading={telemetry.playerHeading}
              wantedLevel={telemetry.wantedLevel ?? 0}
              wantedEvading={telemetry.wantedEvading ?? false}
              floorMap={telemetry.floorMap}
              districtMap={telemetry.districtMap}
              blips={telemetry.minimapBlips ?? []}
              streetName={telemetry.streetName ?? 'Biscayne Blvd'}
            />
          )}

          {/* Streamlined Touch & Action Controls */}
          {loadState.ready && deviceMode === 'phone' && telemetry.interiorActionPrompt && (
            <div className="phone-use-prompt">
              {telemetry.interiorActionPrompt.replace(/^\[Q\]\s*/i, 'USE · ')}
            </div>
          )}
          {loadState.ready && (
            <MobileTouchDeck
              character={character}
              engine={controls}
              telemetry={telemetry}
              isMobilePhone={deviceMode === 'phone'}
              paused={pauseMenuOpen || walkthroughOpen || isPortraitTouch}
              audioMuted={audioMuted}
              onToggleAudio={handleToggleAudio}
              onGuide={() => {
                setPauseMenuOpen(false);
                setWalkthroughOpen(true);
              }}
              onPause={() => {
                setWalkthroughOpen(false);
                setPauseMenuOpen(true);
              }}
            />
          )}

          {walkthroughOpen && !isPortraitTouch && (
            <UiWalkthroughOverlay
              character={character}
              deviceMode={deviceMode}
              onStepChange={setWalkthroughSpotlight}
              onClose={() => setWalkthroughOpen(false)}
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
                <p>Turn your phone or tablet sideways to play.</p>
                {renderFullscreenButton('reawaken-btn')}
              </div>
            </div>
          )}

          {pauseMenuOpen && !choosing && (
            <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="Game Paused">
              <div className="pause-card">
                <h2>APEX SOVEREIGN</h2>
                <p>{fighter.name} · {telemetry.districtName}</p>
                {telemetry.outbreak && (
                  <div className="outbreak-summary">
                    <OutbreakHud status={telemetry.outbreak} />
                    {telemetry.outbreak.target && <span>Nearest outbreak &middot; {telemetry.outbreak.target.city}</span>}
                    {run?.mode !== 'apocalypse' && <span>{telemetry.outbreak.carrierSeconds !== undefined
                      ? 'Reach the marked civilian within 7 m before they turn.'
                      : telemetry.outbreak.remaining ? 'Clear each neighborhood to stop further damage.'
                        : 'Watch for carriers among the survivors.'}</span>}
                    {telemetry.outbreak.initialPopulation !== undefined && (
                      <span>{telemetry.outbreak.initialPopulation - telemetry.outbreak.remaining} of {telemetry.outbreak.initialPopulation} eliminated &middot; No respawns</span>
                    )}
                    {run?.mode !== 'apocalypse' && <span>{telemetry.vitals.civiliansSaved} rescued &middot; {telemetry.outbreak.turned} turned</span>}
                  </div>
                )}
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
                  {!isPortraitTouch && renderFullscreenButton('pause-secondary-btn')}
                  <button type="button" className="pause-secondary-btn" onClick={() => setChoosing(true)}>
                    NEW GAME
                  </button>
                  <button
                    type="button"
                    className="pause-secondary-btn"
                    onClick={() => {
                      setPauseMenuOpen(false);
                      setWalkthroughOpen(true);
                    }}
                  >
                    CONTROLS WALKTHROUGH
                  </button>
                  <button
                    type="button"
                    className="pause-secondary-btn"
                    onClick={() => controls?.cycleAtmosphereMode?.()}
                  >
                    TIME: {(telemetry.atmosphereMode ?? 'sunset').toUpperCase()}
                  </button>
                  <button
                    type="button"
                    className="pause-secondary-btn"
                    onClick={() => controls?.toggleRain?.()}
                  >
                    {telemetry.isRaining ? 'WEATHER: STORM' : 'WEATHER: CLEAR'}
                  </button>
                  <button
                    type="button"
                    className="pause-secondary-btn"
                    onClick={handleToggleAudio}
                  >
                    {audioMuted ? 'AUDIO: MUTED' : 'AUDIO: ON'}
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
                          setRun(null);
                          setLoadState({ready: false, progress: 0, stage: ''});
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
