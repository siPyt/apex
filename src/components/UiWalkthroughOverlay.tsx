import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CHARACTERS, type Character } from '../engine/characters';

export type WalkthroughDeviceMode = 'phone' | 'tablet' | 'desktop';
export type WalkthroughSpotlightZone = 'movement' | 'powers' | 'flight' | 'vehicles' | 'hud';

export const WALKTHROUGH_STORAGE_KEY = 'apex_ui_walkthrough_seen_v1';

export function hasCompletedWalkthrough(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(WALKTHROUGH_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markWalkthroughCompleted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WALKTHROUGH_STORAGE_KEY, '1');
  } catch {
    // Ignore storage write errors in private / restricted WebViews
  }
}

export interface WalkthroughControlChip {
  badge: string;
  action: string;
}

export interface WalkthroughStepSpec {
  id: string;
  kicker: string;
  title: string;
  summary: string;
  spotlight: WalkthroughSpotlightZone;
  zoneLabel: string;
  chips: readonly WalkthroughControlChip[];
  tip: string;
}

export function getWalkthroughSteps(
  deviceMode: WalkthroughDeviceMode, character: Character = 'apex',
): readonly WalkthroughStepSpec[] {
  const steps = baseSteps(deviceMode);
  if (character === 'apex') {
    steps[1] = { ...steps[1], tip: 'Land six lightning hits to charge Storm Punch. Connect a punch to arc lightning into up to eight more zombies.' };
    return steps;
  }
  const touch = deviceMode !== 'desktop';
  const { name, primary, special, travel } = CHARACTERS[character];
  const swordswoman = character === 'charlie';
  const key = (label: string, control: string) =>
    (touch ? label : `[${control}] ${label}`).toUpperCase();
  if (character === 'superman') {
    steps[1] = {
      ...steps[1],title:'HEAT AND ICE', summary:'Aim with the camera. Freeze a group, then shatter the ice with heat vision.',
      chips:[
        {badge:key('Heat','LMB'),action:'Hold for twin heat beams'},
        {badge:key('Punch','RMB'),action:'Leap into a punch that launches up to 10 zombies'},
        {badge:key('Lift','E'),action:'Lift a vehicle and throw it'},
        {badge:key('Freeze','G'),action:'Freeze enemies ahead for four seconds'},
      ],
      tip:'Use freeze breath again after 2.5 seconds. Walls block both powers.',
    };
    steps[2] = {...steps[2],summary:'Fly fast and low to blast through vehicles and zombies. Buildings stop your flight.',
      tip:touch ? 'Hold MACH to sprint or fly faster. Drag on HEAT to aim while firing.'
      : 'Hold Shift to sprint or fly faster. Press F to switch between running and flying.'};
    return steps;
  }
  if (character === 'nolyn') {
    steps[1] = {...steps[1],title:'VIOLET SABER',summary:'Plant your feet for three heavy cuts or lower your shoulder and charge the pack.',
      chips:[
        {badge:key(primary,'LMB'),action:'Swing through three alternating saber cuts'},
        {badge:key(special,'RMB'),action:'Charge into a rising sweep that launches nearby zombies'},
        ...steps[1].chips.slice(2),
      ],tip:'The blade extends during attacks and retracts when you stop.'};
    steps[2] = {...steps[2],id:'ground-travel',title:'FORCE PUSH',
      summary:'Drive enemies away in every direction, even behind you.',
      chips:[{badge:key('Push','F'),action:'Clear exposed zombies within 12 metres'},
        {badge:key('Sprint','Shift'),action:'Hold to sprint'},
        {badge:key('Jump','Space'),action:'Jump or vault low walls'}],
      tip:'Push can interrupt Saber or Blitz. Walls block the shockwave.'};
    return steps;
  }
  if (character === 'mason') {
    steps[1] = {
      ...steps[1], title: 'SWAT FIRE SUPPORT',
      chips: [
        { badge: key('MG', 'LMB'), action: 'Hold to fire 25 rounds per second' },
        { badge: key('Grenade', 'RMB'), action: 'Launch an explosive round into a pack' },
        ...steps[1].chips.slice(2),
      ],
      tip: 'Keep the crosshair on the nearest zombie. The grenade bursts on impact.',
    };
    steps[2] = {
      ...steps[2], id: 'apc', title: 'ARMORED RESPONSE',
      summary: 'Call your SWAT BearCat anywhere and take the wheel immediately.',
      zoneLabel: 'SWAT VEHICLE CONTROLS',
      chips: [
        { badge: key('APC', 'F'), action: 'Deploy and enter. Press again to exit.' },
        { badge: key('MG', 'LMB'), action: 'Aim with the camera and fire the roof gun while driving' },
      ],
      tip: 'In tight spaces or indoors the APC meets you at the nearest clear spot outside.',
    };
    return steps;
  }
  steps[1] = {
    ...steps[1], title: swordswoman ? 'TIDE BREATHING' : 'BERSERKER FRENZY',
    chips: [
      { badge: key(primary, 'LMB'), action: swordswoman
        ? 'Hold to alternate five and six cuts' : 'Lunge and rake up to 10 zombies per swipe' },
      { badge: key(special, 'RMB'), action: swordswoman
        ? 'Six lethal cuts in two spins within 7 m' : 'Six alternating swipes, then pounce with both hands' },
      ...steps[1].chips.slice(2),
    ],
    tip: swordswoman ? 'Use Katana during Rush to dash to a target. Tap Breath during the combo to queue the spinning finish.'
      : 'Hold Claws to alternate hands. Use Frenzy during a leap or climb to dive into the attack.',
  };
  steps[2] = {
    ...steps[2], id: 'ground-travel', title: swordswoman ? 'SUPER SPEED' : 'BUILDING LEAPS',
    summary: swordswoman ? `${name} stays on foot. Toggle Rush and steer to cover long distances.`
      : 'Leap grabs the nearest building. Move forward to keep leaping between buildings.',
    zoneLabel: 'MOVEMENT POWERS',
    chips: [
      { badge: key(travel, 'F'), action: swordswoman ? 'Toggle super speed' : 'Leap or drop' },
      { badge: key('Sprint', 'SHIFT'), action: 'Hold for a normal sprint' },
      swordswoman ? { badge: key('Jump', 'SPACE'), action: 'Jump or vault low walls' }
        : { badge: key('Climb', '↑'), action: 'Climb the wall to the roof' },
    ],
    tip: swordswoman ? 'Release movement to brake. Tap Rush again to return to walking speed.'
      : touch ? 'Aim with the camera and push the stick forward. Tap Drop to let go.'
        : 'Hold W to chain leaps. Hold ↑ to climb first and leap again from the roof.',
  };
  return steps;
}

function baseSteps(deviceMode: WalkthroughDeviceMode): WalkthroughStepSpec[] {
  const isTouch = deviceMode !== 'desktop';
  const deviceLabel =
    deviceMode === 'phone' ? 'MOBILE TOUCH' : deviceMode === 'tablet' ? 'TABLET TOUCH' : 'DESKTOP MOUSE & KEYBOARD';

  if (isTouch) {
    return [
      {
        id: 'move-look',
        kicker: `${deviceLabel} · STEP 1 OF 5`,
        title: '360° STREET MOVEMENT & CAMERA LOOK',
        summary:
          'Walk freely around massive skyscrapers, landmarks, and waterfront blocks using independent dual-thumb controls.',
        spotlight: 'movement',
        zoneLabel: 'LOWER-LEFT THUMBSTICK + SCREEN SWIPE',
        chips: [
          { badge: 'LEFT STICK', action: 'Walk, Strafe & Steer' },
          { badge: 'SWIPE SCREEN', action: '360° Camera & Skyscraper Look-Up' },
          { badge: 'PINCH 2 FINGERS', action: 'Zoom Camera In / Out' },
          { badge: 'JUMP', action: 'Jump & Vault Low Walls' },
        ],
        tip: 'Every city block has unobstructed 360° sidewalks—swipe upward to crane the wide-angle camera up supertall towers.',
      },
      {
        id: 'combat-powers',
        kicker: `${deviceLabel} · STEP 2 OF 5`,
        title: 'SUPERHUMAN COMBAT & CAR HURLING',
        summary:
          'One hit turns a human into a zombie. Get within 7 m of a civilian or knock the attacker back before it connects.',
        spotlight: 'powers',
        zoneLabel:
          deviceMode === 'phone' ? 'RIGHT THUMB CIRCLES + BOTTOM HOTBAR' : 'BOTTOM-RIGHT ACTION DOCK',
        chips: [
          { badge: 'HOLD BOLT', action: 'Forked Chain Lightning & Breach Gates' },
          { badge: 'PUNCH', action: 'Rear-Cross Knockback Punch' },
          { badge: 'LIFT CAR -> HURL', action: 'Hoist & Launch Cars, Buses or Carts' },
          { badge: 'SLAM', action: 'Shockwave Meteor Strike' },
        ],
        tip: 'APEX cannot walk through cars—walk around them, sprint/punch to knock them aside, or tap LIFT CAR to hurl them.',
      },
      {
        id: 'supersonic-flight',
        kicker: `${deviceLabel} · STEP 3 OF 5`,
        title: 'SUPERSONIC FLIGHT ACROSS 35 KM²',
        summary:
          'Launch from street canyons into unrestricted flight over Downtown, Ocean Drive, Star Island, and 18 skyline districts.',
        spotlight: 'flight',
        zoneLabel: 'FLIGHT & ALTITUDE CONTROLS',
        chips: [
          { badge: 'FLY / LAND', action: 'Toggle Takeoff or Street/Roof Landing' },
          { badge: 'HOLD UP', action: 'Climb Above Supertall Spires' },
          { badge: 'HOLD DOWN', action: 'Dive Back Toward Street Level' },
          { badge: 'HOLD MACH', action: 'Supersonic Flight & Sprint Boost' },
        ],
        tip: 'Move with the left stick. Drag on MACH, UP or DOWN to steer, or drag on BOLT to aim while firing.',
      },
      {
        id: 'vehicles-interiors',
        kicker: `${deviceLabel} · STEP 4 OF 5`,
        title: 'DRIVING VEHICLES & WALK-IN BUILDINGS',
        summary:
          'Approach a vehicle to drive it. Walk through open doors or tap USE beside a building to enter.',
        spotlight: 'vehicles',
        zoneLabel: 'CONTEXTUAL DRIVE & USE ACTIONS',
        chips: [
          { badge: 'DRIVE', action: 'Board Cars, Ferraris, Buses & SWAT APCs' },
          { badge: 'DRIFT / TURBO', action: 'Handbrake Drift, Horn & Boost in Cars' },
          { badge: 'EXIT', action: 'Step Out Onto the Nearest Clear Curb' },
          { badge: 'USE', action: 'Enter, collect supplies, use lifts or leave' },
        ],
        tip: 'Look for green supply cases, amber lifts and blue exits. Tap USE at the Bank, City Hall or Hospital counter to clear heat.',
      },
      {
        id: 'radar-settings',
        kicker: `${deviceLabel} · STEP 5 OF 5`,
        title: 'GPS RADAR, WEATHER & QUALITY GOVERNOR',
        summary:
          'Track threats on the top-right radar and customize time of day, tropical rainstorms, audio, and GPU quality anytime.',
        spotlight: 'hud',
        zoneLabel:
          deviceMode === 'phone' ? 'TOP BAR & CORNER RADAR' : 'TOP-RIGHT RADAR & UTILITY STRIP',
        chips: [
          { badge: 'SUNSET / NIGHT / NOON', action: 'Cycle Dynamic Time of Day' },
          { badge: 'RAIN', action: 'Toggle Tropical Storm & Wet Roads' },
          { badge: 'PAUSE', action: 'Auto / Low / Med / High Graphics' },
          { badge: 'GUIDE', action: 'Replay This Walkthrough Anytime' },
        ],
        tip: 'AUTO graphics self-tunes resolution and effects for your phone or tablet to keep frame rates smooth.',
      },
    ];
  }

  return [
    {
      id: 'move-look',
      kicker: `${deviceLabel} · STEP 1 OF 5`,
      title: '360° STREET MOVEMENT & MOUSE AIM',
      summary:
        'Explore full-scale urban canyons, wraparound sidewalks, bridges, and interiors with responsive third-person controls.',
      spotlight: 'movement',
      zoneLabel: 'KEYBOARD MOVEMENT + POINTER LOCK',
      chips: [
        { badge: 'W / A / S / D', action: 'Walk, Strafe & Steer Vehicles' },
        { badge: 'CLICK VIEWPORT', action: 'Lock Mouse Aim & Look Up Skyscrapers' },
        { badge: 'SCROLL WHEEL', action: 'Zoom Camera In / Out' },
        { badge: 'SPACE / SHIFT', action: 'Jump / Vault Obstacles & Sprint' },
      ],
      tip: 'Press [Esc] once to release the mouse cursor, or press [P] / [Esc] to open the Pause & Graphics menu.',
    },
    {
      id: 'combat-powers',
      kicker: `${deviceLabel} · STEP 2 OF 5`,
      title: 'SUPERHUMAN COMBAT & CAR HURLING',
      summary:
        'One hit turns a human into a zombie. Get within 7 m of a civilian or knock the attacker back before it connects.',
      spotlight: 'powers',
      zoneLabel: 'MOUSE & POWER HOTKEYS',
      chips: [
        { badge: 'LEFT CLICK [LMB]', action: 'Chain Lightning & Blast Locked Gates' },
        { badge: 'RIGHT CLICK [RMB]', action: 'Rear-Cross Knockback Punch' },
        { badge: '[E] LIFT / HURL', action: 'Hoist Cars, Trucks, Buses & Left-Click Throw' },
        { badge: '[G] METEOR SLAM', action: 'Ground-Shattering Shockwave Strike' },
      ],
      tip: 'Locked iron alley gates, estate gates, and building doors shatter open when struck with lightning or punches.',
    },
    {
      id: 'supersonic-flight',
      kicker: `${deviceLabel} · STEP 3 OF 5`,
      title: 'SUPERSONIC FLIGHT ACROSS 35 KM²',
      summary:
        'Soar from street-level arcades to 500m supertall spires and across 18 skyline districts without boundaries.',
      spotlight: 'flight',
      zoneLabel: 'FLIGHT & MACH BOOST KEYS',
      chips: [
        { badge: '[F] FLY / LAND', action: 'Toggle Flight or Touch Down Cleanly' },
        { badge: 'HOLD [SPACE]', action: 'Ascend Vertically' },
        { badge: 'HOLD [C]', action: 'Descend Toward Streets or Helipads' },
        { badge: 'HOLD [SHIFT]', action: 'Engage Mach Supersonic Flight' },
      ],
      tip: 'Double-tapping [Space] while already in mid-air also engages flight without interrupting normal street jumps.',
    },
    {
      id: 'vehicles-interiors',
      kicker: `${deviceLabel} · STEP 4 OF 5`,
      title: 'DRIVING VEHICLES & WALK-IN BUILDINGS',
      summary:
        'Commandeer street vehicles or step inside multi-story landmarks, skyscraper lobbies, bodegas, and clubs.',
      spotlight: 'vehicles',
      zoneLabel: 'VEHICLE & INTERIOR INTERACTION',
      chips: [
        { badge: '[V] ENTER / EXIT', action: 'Drive Cars, Ferraris, Buses & SWAT APCs' },
        { badge: '[SPACE] / [H]', action: 'Handbrake Drift & Horn While Driving' },
        { badge: '[Q] INTERACT', action: 'Enter, collect supplies, use lifts or leave' },
        { badge: 'SAFE HARBORS', action: 'Clear Wanted Stars at Bank, City Hall & Hospital' },
      ],
      tip: 'Walk through open doors or press Q beside a building. Green marks supplies, amber marks the lift and blue marks the exit.',
    },
    {
      id: 'radar-settings',
      kicker: `${deviceLabel} · STEP 5 OF 5`,
      title: 'GPS RADAR, WEATHER & QUALITY GOVERNOR',
      summary:
        'Monitor nearby landmarks, police, and infected on the GPS radar while controlling atmosphere and GPU quality.',
      spotlight: 'hud',
      zoneLabel: 'WORLD ATMOSPHERE & HUD CONTROLS',
      chips: [
        { badge: '[T] TIME OF DAY', action: 'Cycle Vice Sunset, Neon Night & Noon' },
        { badge: '[R] RAINSTORM', action: 'Toggle Tropical Rain & Wet Asphalt' },
        { badge: '[P] PAUSE MENU', action: 'Auto / Low / Med / High Quality & Audio' },
        { badge: 'GUIDE [?]', action: 'Reopen This Walkthrough Anytime' },
      ],
      tip: 'Click GUIDE [?] in the top-right corner or inside the Pause menu whenever you want a quick controls refresher.',
    },
  ];
}

export interface UiWalkthroughOverlayProps {
  character?: Character;
  deviceMode: WalkthroughDeviceMode;
  onClose: () => void;
  onStepChange?: (zone: WalkthroughSpotlightZone) => void;
}

export const UiWalkthroughOverlay: React.FC<UiWalkthroughOverlayProps> = ({
  character = 'apex',
  deviceMode,
  onClose,
  onStepChange,
}) => {
  const [previewMode, setPreviewMode] = useState<WalkthroughDeviceMode>(deviceMode);
  useEffect(() => {
    setPreviewMode(deviceMode);
  }, [deviceMode]);

  const steps = getWalkthroughSteps(previewMode, character);
  const [stepIndex, setStepIndex] = useState(0);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const safeIndex = Math.min(steps.length - 1, Math.max(0, stepIndex));
  const current = steps[safeIndex];
  const isLastStep = safeIndex === steps.length - 1;

  useEffect(() => {
    onStepChange?.(current.spotlight);
  }, [current.spotlight, onStepChange]);

  useEffect(() => {
    if (previewMode === 'desktop') {
      primaryBtnRef.current?.focus();
    }
  }, [previewMode]);

  const finishAndClose = useCallback(() => {
    markWalkthroughCompleted();
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishAndClose();
      } else if (e.code === 'ArrowRight' || e.code === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (safeIndex < steps.length - 1) {
          setStepIndex((i) => Math.min(steps.length - 1, i + 1));
        } else {
          finishAndClose();
        }
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setStepIndex((i) => Math.max(0, i - 1));
      } else if (e.code === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        setStepIndex(0);
      } else if (e.code === 'End') {
        e.preventDefault();
        e.stopPropagation();
        setStepIndex(steps.length - 1);
      } else if (/^Digit[1-5]$/.test(e.code)) {
        const targetIdx = Number(e.code.slice(5)) - 1;
        if (targetIdx >= 0 && targetIdx < steps.length) {
          e.preventDefault();
          e.stopPropagation();
          setStepIndex(targetIdx);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [finishAndClose, safeIndex, steps.length]);

  const applySwipeDelta = (dx: number, dy: number) => {
    if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0 && safeIndex < steps.length - 1) {
        setStepIndex((i) => Math.min(steps.length - 1, i + 1));
      } else if (dx > 0 && safeIndex > 0) {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    }
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.pointerType === 'mouse') return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || e.pointerType === 'mouse') return;
    applySwipeDelta(e.clientX - start.x, e.clientY - start.y);
  };

  const handleCardTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const t = e.touches[0];
    if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleCardTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    applySwipeDelta(t.clientX - start.x, t.clientY - start.y);
  };

  const clearSwipe = () => {
    swipeStartRef.current = null;
  };

  const showingTouch = previewMode !== 'desktop';
  const progressPct = Math.round(((safeIndex + 1) / steps.length) * 100);

  return (
    <div
      className="walkthrough-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-step-title"
      data-testid="ui-walkthrough-dialog"
      data-device-mode={previewMode}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="walkthrough-card"
        onPointerDown={handleCardPointerDown}
        onPointerUp={handleCardPointerUp}
        onPointerCancel={clearSwipe}
        onTouchStart={handleCardTouchStart}
        onTouchEnd={handleCardTouchEnd}
        onTouchCancel={clearSwipe}
      >
        <div
          className="walkthrough-progress-track"
          role="progressbar"
          aria-label="Walkthrough progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={safeIndex + 1}
        >
          <div className="walkthrough-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="walkthrough-header">
          <div className="walkthrough-header-badges">
            <span className="walkthrough-kicker">{current.kicker}</span>
            <span className="walkthrough-zone-pill">{current.zoneLabel}</span>
          </div>
          <div className="walkthrough-header-actions">
            <div className="walkthrough-mode-switch" role="group" aria-label="Control scheme preview">
              <button
                type="button"
                className={`walkthrough-mode-btn ${showingTouch ? 'active' : ''}`}
                aria-pressed={showingTouch}
                onClick={() => setPreviewMode(deviceMode === 'tablet' ? 'tablet' : 'phone')}
              >
                TOUCH
              </button>
              <button
                type="button"
                className={`walkthrough-mode-btn ${!showingTouch ? 'active' : ''}`}
                aria-pressed={!showingTouch}
                onClick={() => setPreviewMode('desktop')}
              >
                KEYS
              </button>
            </div>
            <button
              type="button"
              className="walkthrough-skip-btn"
              aria-label="Skip walkthrough"
              onClick={finishAndClose}
            >
              SKIP
            </button>
          </div>
        </div>

        <div className="walkthrough-body">
          <div className="walkthrough-copy">
            <h2 id="walkthrough-step-title">{current.title}</h2>
            <p className="walkthrough-summary">{current.summary}</p>
            <div className="walkthrough-tip-box">
              <span className="walkthrough-tip-tag">TIP</span>
              <span>{current.tip}</span>
            </div>
          </div>

          <div className="walkthrough-chips-grid" role="list" aria-label="Step controls">
            {current.chips.map((chip) => (
              <div key={chip.badge} className="walkthrough-chip" role="listitem">
                <span className="walkthrough-chip-badge">{chip.badge}</span>
                <span className="walkthrough-chip-action">{chip.action}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="walkthrough-footer">
          <div className="walkthrough-dots" role="tablist" aria-label="Walkthrough steps">
            {steps.map((s, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Step ${idx + 1}: ${s.title}`}
                  className={`walkthrough-dot ${active ? 'active' : ''}`}
                  onClick={() => setStepIndex(idx)}
                />
              );
            })}
          </div>

          <div className="walkthrough-nav-btns">
            {safeIndex > 0 && (
              <button
                type="button"
                className="walkthrough-nav-secondary"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                BACK
              </button>
            )}
            <button
              ref={primaryBtnRef}
              type="button"
              className="walkthrough-nav-primary"
              onClick={() => {
                if (!isLastStep) {
                  setStepIndex((i) => Math.min(steps.length - 1, i + 1));
                } else {
                  finishAndClose();
                }
              }}
            >
              {isLastStep ? 'START PLAYING' : 'NEXT'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
