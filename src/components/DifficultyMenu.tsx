import React, { useState } from 'react';
import { CITIES, DIFFICULTIES, OUTBREAK_RULES, outbreakSites, type Difficulty, type OutbreakStatus } from '../engine/outbreak';
import { hasCompletedWalkthrough } from './UiWalkthroughOverlay';
import { CHARACTERS, type Character } from '../engine/characters';
import '../theme/outbreak.css';

export interface Run {
  character: Character;
  mode: Difficulty;
  roll: number;
  guide: boolean;
}

const descriptions: Record<Difficulty, string> = {
  easy: `${OUTBREAK_RULES.easy.group} zombies in one random city.`,
  medium: `${OUTBREAK_RULES.medium.group} zombies in every other city.`,
  hard: `${OUTBREAK_RULES.hard.group} zombies in every city. Faster spread.`,
  apocalypse: 'Clear the ruined cities. Zombies stay dead.',
};

// Schematic positions separate the closely spaced central neighborhoods.
const nodes = [
  [247,201],[276,193],[228,221],[210,192],[174,206],[250,247],[310,204],
  [79,99],[360,64],[150,33],[372,245],[217,21],[34,216],[119,156],[327,135],
  [178,116],[348,279],[257,92],[64,263],[42,145],[394,173],[111,53],[395,299],
  [283,141],[32,296],[151,253],[254,325],[300,273],[345,177],
];

function OutbreakMap({ mode, roll }: Pick<Run, 'mode' | 'roll'>) {
  const sites = outbreakSites(mode, roll);
  const hot = new Set(sites.map(s => s.district));
  return (
    <div className="outbreak-map">
      <div className="outbreak-map-heading"><span>Greater Leonida</span><b>{hot.size} / {CITIES.length} cities</b></div>
      <svg aria-hidden="true" viewBox="0 0 430 352">
        <defs>
          <pattern id="blocks" width="18" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
            <path fill="#153246" d="M0 0h17v12H0z" />
            <path stroke="#285067" strokeWidth=".65" d="M7 0v12M0 6h17" />
          </pattern>
        </defs>
        <path fill="url(#blocks)" stroke="#397089" d="M6 45L173 5 286 10 322 34 389 32 404 102 419 200 384 220 420 267 414 317 329 304 340 244 326 218 308 228 292 187 306 157 278 169 283 223 256 282 194 265 154 284 119 232 92 238 104 294 35 324 11 302 27 257 5 236Z M265 258L305 241 319 280 269 322 234 344 219 314Z" />
        <path fill="none" stroke="#6496ac" opacity=".66" strokeWidth="1.45" d="M34 216L42 145 79 99 111 53 150 33 217 21 360 64 394 173 345 177 327 135 283 141 257 92 178 116 119 156 42 145 M34 216L64 263 32 296 M64 263L151 253 174 206 210 192 247 201 276 193 310 204 345 177 372 245 395 299 348 279 300 273 254 325 M150 33L178 116 210 192 228 221 250 247 300 273 310 204 M217 21L257 92 247 201 228 221 174 206 119 156 79 99 M151 253L250 247 254 325 M250 247L276 193 283 141 360 64 327 135 M228 221L151 253 M372 245L348 279" />
        {CITIES.map((site,i) => {
          const [x,y] = nodes[i];
          const infected = hot.has(site.district);
          return <g key={site.id} transform={`translate(${x} ${y})`}>
            {infected && <circle r={mode === 'easy' ? 22 : 12} fill="currentColor" opacity=".24" />}
            <circle r={infected ? 5 : 3} stroke={infected ? '#fff' : '#8ab9ca'} strokeWidth="1.4"
              fill={infected ? 'currentColor' : '#0d2433'} />
          </g>;
        })}
      </svg>
      <div className="outbreak-legend"><i />{mode === 'easy' ? sites[0].district : mode === 'apocalypse' ? 'No survivors' : `${sites.length} active outbreaks`}</div>
    </div>
  );
}

export function DifficultyMenu({ initial, initialCharacter = 'apex', onStart, onCancel }: {
  initial?: Difficulty;
  initialCharacter?: Character;
  onStart: (run: Run) => void;
  onCancel?: () => void;
}) {
  const [mode, select] = useState<Difficulty>(initial ?? 'easy');
  const [character, choose] = useState<Character>(initialCharacter);
  const [roll] = useState(Math.random);
  const [guide, showGuide] = useState(() => !initial && !hasCompletedWalkthrough());
  return (
    <div className="outbreak-screen" role="dialog" aria-modal="true" aria-labelledby="difficulty-heading">
      <div className="outbreak-panel" data-level={mode}>
        <div className="outbreak-title">
          <div className="outbreak-brand"><svg viewBox="0 0 40 29" aria-hidden="true">
            <path fill="currentColor" d="M0 29L20 0 40 29 20 10ZM10 29L20 15 30 29 20 22Z" />
          </svg> APEX SOVEREIGN</div>
          <h1 id="difficulty-heading">Choose your fighter</h1>
        </div>
        <div className="fighter-choices" role="group" aria-label="Choose character">
          {(Object.keys(CHARACTERS) as Character[]).map(id => (
            <button type="button" key={id} data-fighter={id} aria-pressed={character === id}
              onClick={() => choose(id)}>
              <img src={`/assets/characters/${id}-portrait.webp`} alt="" />
              <span><b>{CHARACTERS[id].name}</b><small>{CHARACTERS[id].summary}</small></span>
            </button>
          ))}
        </div>
        <div className="outbreak-choices" role="group" aria-label="Difficulty">
          {DIFFICULTIES.map((level, i) => (
            <button type="button" aria-pressed={mode === level} key={level} onClick={() => select(level)}
              autoFocus={level === (initial ?? 'easy')} data-level={level}>
              <span className="risk-bars" aria-hidden="true">{[0,1,2,3].map(j => <i key={j} className={j <= i ? 'lit' : ''} />)}</span>
              <span><b>{OUTBREAK_RULES[level].label}</b><small>{descriptions[level]}</small></span>
              <span className="risk-check" aria-hidden="true" />
            </button>
          ))}
        </div>
        <OutbreakMap mode={mode} roll={roll} />
        <div className="outbreak-footer">
          {onCancel
            ? <button type="button" className="cancel-run" onClick={onCancel}>Back to pause</button>
            : <label><input type="checkbox" checked={guide} onChange={e => showGuide(e.target.checked)} /> Show controls guide</label>}
          {onCancel && <small>This will replace your current game.</small>}
          <button type="button" className="start-run"
            onClick={() => onStart({character, mode, roll, guide})}>
            {onCancel ? 'Start new game' : 'Start game'} <span aria-hidden="true">&#8594;</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function OutbreakHud({ status }: { status: OutbreakStatus }) {
  const { active, mode, remaining, target, carrierSeconds } = status;
  const km = (target?.distance ?? 0) / 1000;
  const count = remaining.toLocaleString('en-US');
  return <div className="outbreak-hud">
    <strong>{OUTBREAK_RULES[mode].label}</strong>
    {target ? <>
      <span>{mode === 'apocalypse' ? `${count} left` : `${count} infected in ${active} ${active === 1 ? 'city' : 'cities'}`}</span>
      <span className="outbreak-range" title={target.city}>
        <i aria-hidden="true" style={{ transform: `rotate(${target.bearing}rad)` }}>&#8593;</i>
        {km >= 1 ? km.toFixed(1) + ' km' : target.distance + ' m'}
      </span>
      {!!target.damage && <span className="outbreak-damage">{Math.round(100 * target.damage)}% damage</span>}
    </> : carrierSeconds !== undefined
      ? <span className="outbreak-damage">Carrier turns in {carrierSeconds}s</span>
      : <span>{mode === 'apocalypse' ? 'All hordes cleared' : 'Outbreak contained'}</span>}
  </div>;
}
