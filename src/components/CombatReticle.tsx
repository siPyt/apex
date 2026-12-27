import type { Character } from '../engine/characters';
import type { TelemetrySnapshot } from '../engine/gameState';
import { STORM_HITS } from '../engine/fighterCombat';

export function CombatReticle({character, telemetry: t}: {
  character: Character; telemetry: TelemetrySnapshot;
}) {
  const storm = character === 'apex' ? t.stormHits ?? 0 : 0;
  const message = t.travelHint || (t.breathQueued ? 'Breath queued' : t.frenzyDive ? 'Dive'
    : storm === STORM_HITS ? 'Storm Punch ready' : '');
  return <div className="aim-reticle" data-hero={character} aria-hidden="true">
    {storm > 0 && <div className="storm-charge">
      {Array.from({length:STORM_HITS},(_,i)=><i key={i} data-lit={i<storm} />)}
    </div>}
    {message && <span className="combat-prompt">{message}</span>}
    {t.impact && (
      <span key={t.impact.id} className="combat-contact">
        <span>{t.impact.move}{t.impact.hits > 1 && ` ×${t.impact.hits}`}</span>
      </span>
    )}
  </div>;
}
