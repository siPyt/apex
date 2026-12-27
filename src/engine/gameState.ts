import type { OutbreakStatus } from './outbreak';
import type { DispatchCue } from './rescueDispatch';
import type { Technique } from './groundPowers';
import { PlayerVitalState, createInitialPlayerState } from './combatMath';
import type { QualityMode, QualityTier } from './qualityGovernor';
import { CITY_PARK_ZONES } from './world/worldLayout';
import { districtAt, resolveImportedDistrictName } from './world/importedDistricts';
import { resolveHillsideDistrictName } from './world/hillsideSuburbs';

export interface CharacterCustomSkin {
  id: string;
  name: string;
  role: 'hero' | 'sprinter' | 'brute';
  sourceImageUrl: string;
  albedoTextureUrl: string;
  description: string;
}

export interface MinimapBlip {
  dx: number;
  dz: number;
  kind:
    | 'bank'
    | 'club'
    | 'bodega'
    | 'hospital'
    | 'lobby'
    | 'city_hall'
    | 'precinct'
    | 'police'
    | 'lift'
    | 'exit'
    | 'supplies'
    | 'rescue'
    | 'supply'
    | 'zombie';
}

export interface DistrictMap {
  x: number;
  z: number;
  half: number;
  block: number;
  plots: readonly { x: number; z: number; width: number; depth: number }[];
  parks: readonly { x: number; z: number }[];
}

export interface FloorMap {
  cx: number;
  cz: number;
  halfWidth: number;
  halfDepth: number;
  bays: number;
}

export interface DispatchStatus {
  phase: DispatchCue['phase'];
  instruction: string;
  marker?: { x: number; y: number; distance: number; edge: boolean };
}

export interface CombatImpact {
  id: number;
  move: 'Punch' | 'Storm Punch' | 'Heat' | 'Freeze' | 'Shatter' | 'Bolt' | 'Slam' | 'Car' | 'Flight' | Technique;
  hits: number;
}

export interface TelemetrySnapshot {
  outbreak?: OutbreakStatus;
  impact?: CombatImpact;
  dispatch?: DispatchStatus;
  vitals: PlayerVitalState;
  isLoadingAssets: boolean;
  isFlying: boolean;
  superRunning?: boolean;
  stormHits?: number;
  breathQueued?: boolean;
  frenzyDive?: boolean;
  freezeCooldown?: number;
  wallTravel?: boolean;
  travelHint?: string;
  isBoosting: boolean;
  altitude: number;
  speedKmh: number;
  heldVehicleName: string | null;
  nearbyVehiclePrompt: boolean;
  drivingVehicleName?: string | null;
  inAPC?: boolean;
  nearbyDriveVehicleName?: string | null;
  interiorTheme?: string | null;
  interiorActionPrompt?: string | null;
  streetName?: string;
  wantedLevel?: number;
  wantedEvading?: boolean;
  floorMap?: FloorMap;
  districtMap?: DistrictMap;
  minimapBlips?: MinimapBlip[];
  activeZombieCount: number;
  endangeredCivilians: number;
  districtName: string;
  fps: number;
  shazamReady: boolean;
  pointerLocked: boolean;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  atmosphereMode?: 'sunset' | 'night' | 'noon';
  isRaining?: boolean;
  qualityMode?: QualityMode;
  effectiveQualityTier?: QualityTier;
  gpuLabel?: string;
}

export const DEFAULT_CHARACTER_SKINS: CharacterCustomSkin[] = [
  {
    id: 'apex-prime',
    name: 'APEX (Invulnerable Neon-Blue Champion)',
    role: 'hero',
    sourceImageUrl: '/assets/characters/apex_hero.jpg',
    albedoTextureUrl: '/assets/characters/apex_hero.jpg',
    description:
      '100% invulnerable superhuman champion wearing emblem-free micro-etched matte-obsidian & titanium armor, surging with volatile electric neon-blue lightning, unrestricted stratospheric flight, and supercar-hurling strength.',
  },
  {
    id: 'crimson-sprinter',
    name: 'Ravenous Crimson Runner (3D Human Horde)',
    role: 'sprinter',
    sourceImageUrl: '/assets/characters/zombie_sprinter.jpg',
    albedoTextureUrl: '/assets/characters/zombie_skin_albedo.jpg',
    description:
      'Vicious 35k-triangle sculpted infected sprinting down Vice avenues in torn tropical hibiscus shirts, chasing civilians with bloodstained claws.',
  },
  {
    id: 'colossus-brute',
    name: 'Mutated Bio-Colossus (Apex Juggernaut)',
    role: 'brute',
    sourceImageUrl: '/assets/characters/zombie_brute.jpg',
    albedoTextureUrl: '/assets/characters/zombie_skin_albedo.jpg',
    description:
      'Towering 2.55m mutated juggernaut in a shredded black riot vest with ruptured magma veins that batters traffic and hunts survivors.',
  },
];

export function resolveDistrictName(x: number, z: number, altitude = 0): string {
  if (altitude > 2200) return 'UPPER STRATOSPHERE // LEONIDA';

  const site = districtAt(x, z);
  const importedDistrict = altitude <= (site?.streetY ?? 0) + 340 ? resolveImportedDistrictName(x, z) : null;
  if (importedDistrict) return importedDistrict;

  if (altitude <= 215) {
    const hillsideDistrict = resolveHillsideDistrictName(x, z);
    if (hillsideDistrict) return hillsideDistrict;
  }

  // Expanded Port Vice Harbor, Airport, Bahia Key & Fisher Reef Districts
  if (altitude <= 120 && x >= 3100 && x <= 3920 && z >= -2400 && z <= -1060) {
    return 'PORT VICE HARBOR // MOUNT VICE BAY';
  }
  if (x >= 2960 && x <= 6280 && z >= -3840 && z <= -560) return 'MOUNT VICE VOLCANIC ISLAND';
  if (z < -4100) return 'MOUNT LEONIDA ALPINE PEAKS';
  if (z < -2480) return 'LEONIDA FOOTHILLS & PINE FORESTS';
  if (x < -3800) return 'BLUEHORN MOUNTAIN RANGE';
  if (x < -2640) return 'WESTERN FOOTHILLS & WOODLANDS';

  if (altitude > 950) return 'UPPER STRATOSPHERE // LEONIDA';
  if (altitude > 340) return 'CLOUD DECK // VICE SKYLINE';

  if (altitude <= 120) {
    for (let i = 0; i < CITY_PARK_ZONES.length; i++) {
      const pz = CITY_PARK_ZONES[i];
      if (x >= pz.minX && x <= pz.maxX && z >= pz.minZ && z <= pz.maxZ) {
        return pz.name;
      }
    }
  }

  // Expanded Greater Leonida Outer Districts (GTA 6 regions)
  if (x >= -2580 && x <= -1100 && z >= 2020 && z <= 2860) return 'VICE CITY INTL AIRPORT';
  if (z >= 3600 && x >= -620 && x <= 780) return 'BAHIA HONDA KEY // OVERSEAS HWY';
  if (x >= 1720 && z >= 1460) return 'FISHER REEF ISLAND // SOUTH BEACH';
  if (z > 1980) return 'LEONIDA KEYS // OVERSEAS HWY';
  if (x < -1400 && z > 880) return 'GRASSRIVERS WETLANDS // LEONIDA';
  if (x < -1120) {
    if (Math.abs(z) <= 120) return 'CALLE OCHO // LITTLE HAVANA';
    return 'PORT GELLHORN & WEST SUBURBS';
  }
  if (x < -680) return 'STOCKYARD INDUSTRIAL DISTRICT';
  if (x >= 700 && x <= 1560 && z >= -2400 && z <= -1400) return 'NORTH BAY HARBOR ISLAND';
  if (x >= 1720 && z < -1400) return 'NORTH VICE BEACH & PALM SHORES';
  if (z < -1400) return 'NORTH LEONIDA SHORES';
  if (x >= 1720) return 'VICE BEACH EAST & ATLANTIC';
  if (x > 345 && x < 760 && z > 540 && z <= 1200) return 'VICE MARINA & YACHT BASIN';
  if (z > 920 && x >= -680 && x <= 345) return 'VICE PORT CONTAINER TERMINAL';

  // Core Vice Metropolis, Bad Part of Town (Hood Alleys), Industrial Plants & Gated Districts
  if (x > 220 && x < 520) return 'OCEAN DRIVE & SOUTH BEACH';
  if (x >= 520) return 'STAR ISLAND BAY & ATLANTIC';
  if (x >= -680 && x <= -120 && z >= 100 && z <= 760) return 'SOUTHSIDE HOOD & BACK ALLEYS';
  if (x >= -680 && x <= -190 && z <= -60 && z >= -760) return 'STOCKYARD INDUSTRIAL PLANTS';
  if (x >= -160 && x <= 180 && z <= -240 && z >= -760) return 'CORAL GABLES GATED ESTATES';
  if (x < -340) return 'WEST VICE INDUSTRIAL & BAY';
  if (z < -300) return 'NORTH BEACH CONDOS';
  if (z > 300) return 'VICE PORT & HARBOR';
  if (Math.abs(x) < 180 && Math.abs(z) < 180) return 'DOWNTOWN LEONIDA SUPERTALLS';
  return 'NEON PALM BOULEVARD';
}

const AVENUE_X_NAMES: Record<number, string> = {
  [-240]: 'Brickell W Pkwy',
  [-160]: 'Flagler Terrace',
  [-80]: 'Biscayne West Ave',
  0: 'Biscayne Blvd',
  80: 'Collins Blvd',
  160: 'Bayfront Pkwy',
  240: 'Washington Ave',
  320: 'Ocean Drive',
};

const AVENUE_Z_NAMES: Record<number, string> = {
  [-240]: 'Miracle Mile',
  [-160]: 'Coral Way',
  [-80]: 'NE 2nd St',
  0: 'Calle Ocho / Flagler St',
  80: 'Venetian Cswy',
  160: 'MacArthur Pkwy',
  240: 'South Pointe Dr',
};

export function resolveStreetName(x: number, z: number): string {
  const gx = Math.round(x / 80) * 80;
  const gz = Math.round(z / 80) * 80;
  const dx = Math.abs(x - gx);
  const dz = Math.abs(z - gz);
  if (dx <= dz && dx < 22) {
    return AVENUE_X_NAMES[gx] ?? `${gx >= 0 ? 'East' : 'West'} ${Math.abs(gx / 80) + 1}th Ave`;
  }
  if (dz < 22) {
    return AVENUE_Z_NAMES[gz] ?? `${gz >= 0 ? 'South' : 'North'} ${Math.abs(gz / 80) + 1}st St`;
  }
  return AVENUE_X_NAMES[gx] ?? AVENUE_Z_NAMES[gz] ?? 'Leonida Plaza';
}

export function createInitialTelemetry(): TelemetrySnapshot {
  return {
    vitals: createInitialPlayerState(),
    isLoadingAssets: true,
    isFlying: false,
    isBoosting: false,
    altitude: 0,
    speedKmh: 0,
    heldVehicleName: null,
    nearbyVehiclePrompt: false,
    drivingVehicleName: null,
    nearbyDriveVehicleName: null,
    interiorTheme: null,
    interiorActionPrompt: null,
    streetName: 'Biscayne Blvd',
    wantedLevel: 0,
    wantedEvading: false,
    minimapBlips: [],
    activeZombieCount: 0,
    endangeredCivilians: 0,
    districtName: 'DOWNTOWN LEONIDA SUPERTALLS',
    fps: 60,
    shazamReady: false,
    pointerLocked: false,
    playerX: 0,
    playerZ: 0,
    playerHeading: 0,
    atmosphereMode: 'noon',
    isRaining: false,
    qualityMode: 'auto',
    effectiveQualityTier: 'high',
    gpuLabel: '',
  };
}
