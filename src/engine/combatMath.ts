/**
 * Pure combat, physics impulse, civilian rescue scoring, and sandbox progression math.
 * Black Adam / Sovereign is 100% invulnerable to zombie attacks.
 * Score is raised primarily by saving civilians (completely optional in total open world).
 */

import type { Character } from './characters';

export type ZombieArchetype = 'sprinter' | 'leaper' | 'brute';

export const POLICE_SHOT_DAMAGE_FRACTION = 1 / 3;

export function applyPoliceShots(maxHealth: number, shots: number): number {
  const safeHealth = Math.max(0, maxHealth);
  const safeShots = Math.max(0, Math.floor(shots));
  const remaining = safeHealth - safeHealth * POLICE_SHOT_DAMAGE_FRACTION * safeShots;
  return Math.abs(remaining) < safeHealth * 0.000001 ? 0 : Math.max(0, remaining);
}

export interface ZombieStats {
  archetype: ZombieArchetype;
  maxHp: number;
  speed: number;
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  leapImpulse: number;
  scale: number;
  scoreValue: number;
  wrathGain: number;
}

export interface PlayerVitalState {
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  invulnerable: boolean;
  wrath: number; // 0..100 Ultimate "SHAZAM!" meter
  energy: number; // 0..100 Lightning / Flight stamina
  combo: number;
  comboTimer: number;
  score: number;
  civiliansSaved: number;
  kills: number;
  carsDestroyed: number;
  threatLevel: number; // 1..5 skulls (Outbreak Intensity)
}

export const ZOMBIE_ARCHETYPE_BASE: Record<ZombieArchetype, ZombieStats> = {
  sprinter: {
    archetype: 'sprinter',
    maxHp: 65,
    speed: 7.4,
    attackDamage: 0,
    attackRange: 2.3,
    attackCooldown: 0.75,
    leapImpulse: 0,
    scale: 1.0,
    scoreValue: 25,
    wrathGain: 6,
  },
  leaper: {
    archetype: 'leaper',
    maxHp: 95,
    speed: 8.6,
    attackDamage: 0,
    attackRange: 3.1,
    attackCooldown: 0.95,
    leapImpulse: 18.0,
    scale: 1.06,
    scoreValue: 40,
    wrathGain: 10,
  },
  brute: {
    archetype: 'brute',
    maxHp: 320,
    speed: 5.4,
    attackDamage: 0,
    attackRange: 3.6,
    attackCooldown: 1.25,
    leapImpulse: 0,
    scale: 1.48,
    scoreValue: 75,
    wrathGain: 20,
  },
};

export function createInitialPlayerState(): PlayerVitalState {
  return {
    hp: 100,
    maxHp: 100,
    shield: 100,
    maxShield: 100,
    invulnerable: true,
    wrath: 50,
    energy: 100,
    combo: 0,
    comboTimer: 0,
    score: 0,
    civiliansSaved: 0,
    kills: 0,
    carsDestroyed: 0,
    threatLevel: 1,
  };
}

/**
 * Scales zombie stats based on current Outbreak Intensity (1 to 5 skulls).
 */
export function getScaledZombieStats(
  archetype: ZombieArchetype,
  threatLevel: number,
): ZombieStats {
  const clampedThreat = Math.max(1, Math.min(5, Math.floor(threatLevel)));
  const base = ZOMBIE_ARCHETYPE_BASE[archetype];
  const hpMultiplier = 1 + (clampedThreat - 1) * 0.2;
  const speedMultiplier = 1 + (clampedThreat - 1) * 0.08;

  return {
    ...base,
    maxHp: Math.round(base.maxHp * hpMultiplier),
    speed: Number((base.speed * speedMultiplier).toFixed(2)),
    attackDamage: 0,
  };
}

/**
 * Black Adam is 100% invulnerable — zombie claws and bites deflect harmlessly off his chest!
 */
export function applyDamageToPlayer(
  state: PlayerVitalState,
  _rawDamage: number,
  _isFlying: boolean,
): PlayerVitalState {
  return {
    ...state,
    hp: state.maxHp,
    shield: state.maxShield,
    invulnerable: true,
  };
}

/**
 * Updates combo decay and keeps Kahndaq godly energy topped up.
 */
export function regeneratePlayerVitals(
  state: PlayerVitalState,
  dt: number,
  _timeSinceLastHit: number,
): PlayerVitalState {
  if (dt <= 0) {
    return { ...state };
  }

  const nextComboTimer = Math.max(0, state.comboTimer - dt);
  const nextCombo = nextComboTimer > 0 ? state.combo : 0;

  return {
    ...state,
    hp: state.maxHp,
    shield: state.maxShield,
    energy: 100,
    combo: nextCombo,
    comboTimer: Number(nextComboTimer.toFixed(3)),
  };
}

/**
 * Primary way to raise score in the open world (100% optional): rescuing endangered civilians!
 */
export function registerCivilianSaved(state: PlayerVitalState): PlayerVitalState {
  const nextSaved = state.civiliansSaved + 1;
  const streakBonus = Math.min(3.0, 1 + Math.floor(nextSaved / 3) * 0.25);
  const rescuePoints = Math.round(1000 * streakBonus);

  return {
    ...state,
    civiliansSaved: nextSaved,
    score: state.score + rescuePoints,
    wrath: Math.min(100, state.wrath + 20),
    combo: state.combo + 1,
    comboTimer: 7.0,
  };
}

/**
 * Registers a zombie elimination, charging SHAZAM Wrath and escalating Outbreak Intensity.
 */
export function registerZombieKill(
  state: PlayerVitalState,
  archetype: ZombieArchetype,
): PlayerVitalState {
  const stats = ZOMBIE_ARCHETYPE_BASE[archetype];
  const nextCombo = state.combo + 1;
  const nextKills = state.kills + 1;
  const nextWrath = Math.min(100, state.wrath + stats.wrathGain);
  const nextThreat = Math.min(5, 1 + Math.floor(nextKills / 20));

  return {
    ...state,
    combo: nextCombo,
    comboTimer: 5.5,
    kills: nextKills,
    wrath: nextWrath,
    threatLevel: Math.max(state.threatLevel, nextThreat),
  };
}

/**
 * Computes radial falloff damage and knockback impulse for thrown car explosions,
 * Meteor Ground Slams, Thunderclaps, and Skyward SHAZAM Mega-Bolts.
 */
export function computeRadialImpact(
  distance: number,
  radius: number,
  peakDamage: number,
  peakImpulse: number,
): { damage: number; impulse: number; hit: boolean } {
  if (radius <= 0 || distance > radius || distance < 0) {
    return { damage: 0, impulse: 0, hit: false };
  }
  const normalized = 1 - distance / radius;
  const falloff = Math.max(0.25, normalized * normalized + 0.3 * normalized);
  return {
    damage: Math.round(peakDamage * Math.min(1, falloff)),
    impulse: Number((peakImpulse * Math.min(1, falloff)).toFixed(2)),
    hit: true,
  };
}

/**
 * Selects zombie archetype spawn probabilities according to Outbreak Intensity.
 */
export function pickZombieArchetype(
  threatLevel: number,
  randomRoll: number,
): ZombieArchetype {
  const clampedRoll = Math.max(0, Math.min(0.9999, randomRoll));
  if (threatLevel <= 1) {
    return clampedRoll < 0.78 ? 'sprinter' : 'leaper';
  }
  if (threatLevel === 2) {
    if (clampedRoll < 0.6) return 'sprinter';
    if (clampedRoll < 0.88) return 'leaper';
    return 'brute';
  }
  if (threatLevel < 4) {
    if (clampedRoll < 0.5) return 'sprinter';
    if (clampedRoll < 0.82) return 'leaper';
    return 'brute';
  }
  if (clampedRoll < 0.44) return 'sprinter';
  if (clampedRoll < 0.74) return 'leaper';
  return 'brute';
}

/**
 * Checks 3D rescue proximity using the relative vertical delta between civilian and hero.
 */
export function isCivilianWithinRescueRange(
  civX: number,
  civGroundY: number,
  civZ: number,
  playerX: number,
  playerY: number,
  playerZ: number,
  maxDistance = 7.0,
): boolean {
  return Math.hypot(civX - playerX, civGroundY - playerY, civZ - playerZ) < maxDistance;
}

/**
 * Samples points strictly between start and end along a 3D ray and returns the first
 * obstruction coordinate reported by `isBlockedAt`, or `null` when line-of-sight is clear.
 */
export function findSegmentObstruction(
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  isBlockedAt: (x: number, y: number, z: number) => boolean,
  stepMeters = 1.4,
): { x: number; y: number; z: number } | null {
  const dist = Math.hypot(endX - startX, endY - startY, endZ - startZ);
  if (dist <= 0.001) return null;
  const steps = Math.max(3, Math.ceil(dist / Math.max(0.25, stepMeters)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = startX + (endX - startX) * t;
    const y = startY + (endY - startY) * t;
    const z = startZ + (endZ - startZ) * t;
    if (isBlockedAt(x, y, z)) {
      return { x, y, z };
    }
  }
  return null;
}

export const SUPERMAN_PUNCH_RANGE = 8.5;
export const SUPER_PUNCH_RANGE_METERS = 5.8;
export const SUPER_PUNCH_OMNI_RANGE_METERS = 3.2;
export const SUPER_PUNCH_LAUNCH_SPEED = 84;
export function strengthMultiplier(character: Character) {
  return character === 'superman' ? 1.15 : 1;
}

/** Punches, throws and the aiming preview all use the same release speed. */
export function launchSpeed(character: Character) {
  return SUPER_PUNCH_LAUNCH_SPEED * strengthMultiplier(character);
}
export const SUPER_PUNCH_COOLDOWN_SEC = 0.20;
export const ZOMBIE_FLIGHT_GRAVITY = 28;

/**
 * Checks whether a zombie offset `(dx, dy, dz)` from the hero falls inside super-punch range.
 * Superman catches enemies all around at close range, then in a wider forward arc.
 * The vertical limit still keeps the punch on the same floor.
 */
export function isZombieWithinPunchReach(
  dx: number,
  dy: number,
  dz: number,
  fwdX: number,
  fwdZ: number,
  character: Character = 'apex',
): boolean {
  const wide = character === 'superman';
  if (Math.abs(dy) > 3.2) return false;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist > (wide ? SUPERMAN_PUNCH_RANGE : SUPER_PUNCH_RANGE_METERS)) return false;
  if (horizDist <= (wide ? 5.8 : SUPER_PUNCH_OMNI_RANGE_METERS)) return true;
  const fwdLen = Math.hypot(fwdX, fwdZ) || 1;
  const dot = (dx * (fwdX / fwdLen) + dz * (fwdZ / fwdLen)) / horizDist;
  return dot >= (wide ? -.5 : -.15);
}

/** Preserve the direction of the punch at each fighter's launch speed. */
export function computeSuperPunchVelocity(
  aimDir: { x: number; y: number; z: number },
  fallbackHoriz?: { x: number; z: number },
  character: Character = 'apex',
): { x: number; y: number; z: number } {
  const aimHorizLen = Math.hypot(aimDir.x, aimDir.z);
  let hx = 0;
  let hz = 1;
  if (aimHorizLen > 0.05) {
    hx = aimDir.x / aimHorizLen;
    hz = aimDir.z / aimHorizLen;
  } else if (fallbackHoriz) {
    const fbLen = Math.hypot(fallbackHoriz.x, fallbackHoriz.z);
    if (fbLen > 0.001) {
      hx = fallbackHoriz.x / fbLen;
      hz = fallbackHoriz.z / fbLen;
    }
  }
  const yComp = Math.max(0.26, Math.min(0.56, aimDir.y + 0.2));
  const horizScale = Math.sqrt(Math.max(0, 1 - yComp * yComp));
  const speed = launchSpeed(character);
  return {
    x: hx * horizScale * speed,
    y: yComp * speed,
    z: hz * horizScale * speed,
  };
}

/**
 * Returns the nearest horizontal lying-flat pitch angle (`pi/2 + k*pi`) so a flung zombie
 * settles naturally flat on its back or chest on pavement rather than freezing edgewise.
 */
export function resolveNearestFlatPitch(pitchRad: number): number {
  return Math.round((pitchRad - Math.PI * 0.5) / Math.PI) * Math.PI + Math.PI * 0.5;
}

/**
 * Computes initial chest-whip angular velocity (rad/s) for a zombie knocked backward by an
 * impact of horizontal speed `horizSpeed`: heavy punches flip backward across full arcs, while
 * non-lethal hits snap into a realistic weighted backward stagger.
 */
export function computeImpactFlipRate(
  horizSpeed: number,
  seedId: number,
  lethalLaunch: boolean,
): number {
  if (lethalLaunch && horizSpeed > 40) {
    return -(5.8 + (Math.abs(seedId) % 3) * 0.75);
  }
  return -Math.min(5.2, 2.2 + horizSpeed * 0.14);
}
