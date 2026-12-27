import React from 'react';
import { characterHints, type Character } from '../engine/characters';

export interface GameLoadingScreenProps {
  character?: Character;
  /** Normalized 0..1 loading progress. */
  progress: number;
  /** Current loading subsystem label. */
  stage: string;
  /** True once the first full 3D frame has rendered and the overlay is fading out. */
  ready: boolean;
  /** Shows touch control hints on phones/tablets and keyboard/mouse hints on desktop. */
  isTouchUi: boolean;
}

export const GameLoadingScreen: React.FC<GameLoadingScreenProps> = ({
  character = 'apex',
  progress,
  stage,
  ready,
  isTouchUi,
}) => {
  const clamped = Math.max(0, Math.min(1, progress));
  const pct = Math.round(clamped * 100);

  return (
    <div
      className={`game-loading-overlay ${ready ? 'is-fading-out' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy={!ready}
      aria-label={`Loading APEX Sovereign ${pct}%`}
    >
      <div className="game-loading-glow" aria-hidden="true" />
      <div className="game-loading-content">
        <span className="game-loading-badge">GREATER LEONIDA · 35 KM² OPEN WORLD</span>
        <h1 className="game-loading-title">APEX SOVEREIGN</h1>
        <p className="game-loading-tagline">OUTBREAK CONTAINMENT &amp; METROPOLIS SANDBOX</p>

        <div className="game-loading-progress-card">
          <div className="game-loading-status-row">
            <span className="game-loading-stage">{stage}</span>
            <span className="game-loading-percent">{pct}%</span>
          </div>
          <div
            className="game-loading-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div className="game-loading-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="game-loading-tips" aria-hidden="true">
          {isTouchUi
            ? 'LEFT STICK MOVE · SWIPE SCREEN LOOK · RIGHT DOCK POWERS & DRIVE'
            : `[W/A/S/D] MOVE · [SHIFT] BOOST · ${characterHints(character).toUpperCase()} · [V] DRIVE`}
        </div>
      </div>
    </div>
  );
};
