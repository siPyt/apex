import { PlayerVitalState, createInitialPlayerState } from './combatMath';

export interface CharacterCustomSkin {
  id: string;
  name: string;
  role: 'hero' | 'sprinter' | 'brute';
  sourceImageUrl: string;
  albedoTextureUrl: string;
  description: string;
}

export interface TelemetrySnapshot {
  vitals: PlayerVitalState;
  isLoadingAssets: boolean;
  isFlying: boolean;
  isBoosting: boolean;
  altitude: number;
  speedKmh: number;
  heldVehicleName: string | null;
  nearbyVehiclePrompt: boolean;
  activeZombieCount: number;
  endangeredCivilians: number;
  districtName: string;
  fps: number;
  shazamReady: boolean;
  pointerLocked: boolean;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  radarBlips: Array<{
    x: number;
    z: number;
    kind: 'sprinter' | 'leaper' | 'brute' | 'car' | 'civilian';
  }>;
}

export const DEFAULT_CHARACTER_SKINS: CharacterCustomSkin[] = [
  {
    id: 'sovereign-prime',
    name: 'Teth-Sovereign (Invulnerable God of Kahndaq)',
    role: 'hero',
    sourceImageUrl: '/assets/characters/sovereign_hero.jpg',
    albedoTextureUrl: '/assets/characters/sovereign_suit_albedo.jpg',
    description:
      '100% invulnerable ancient champion mapped onto a Mixamo-rigged 3D skeletal physique with clearcoat obsidian armor, molten-gold lightning chest emblem, unrestricted stratospheric flight, and supercar-hurling strength.',
  },
  {
    id: 'crimson-sprinter',
    name: 'Ravenous Crimson Runner (Skinned 3D Horde)',
    role: 'sprinter',
    sourceImageUrl: '/assets/characters/zombie_sprinter.jpg',
    albedoTextureUrl: '/assets/characters/zombie_skin_albedo.jpg',
    description:
      'Vicious Mixamo-skinned infected sprinting relentlessly through Vice streets, chasing civilians with bloodstained claws and glowing crimson eyes.',
  },
  {
    id: 'colossus-brute',
    name: 'Mutated Bio-Colossus (Apex Juggernaut)',
    role: 'brute',
    sourceImageUrl: '/assets/characters/zombie_brute.jpg',
    albedoTextureUrl: '/assets/characters/zombie_skin_albedo.jpg',
    description:
      'Towering bone-spiked mutated juggernaut with ruptured bio-luminescent veins that smashes traffic and hunts survivors.',
  },
];

export function resolveDistrictName(x: number, z: number, altitude = 0): string {
  if (altitude > 950) return 'UPPER STRATOSPHERE // LEONIDA';
  if (altitude > 340) return 'CLOUD DECK // VICE SKYLINE';
  if (x > 220 && x < 520) return 'OCEAN DRIVE & SOUTH BEACH';
  if (x >= 520) return 'STAR ISLAND BAY & ATLANTIC';
  if (x < -340) return 'WEST VICE INDUSTRIAL & BAY';
  if (z < -300) return 'NORTH BEACH CONDOS';
  if (z > 300) return 'VICE PORT & HARBOR';
  if (Math.abs(x) < 180 && Math.abs(z) < 180) return 'DOWNTOWN LEONIDA SUPERTALLS';
  return 'NEON PALM BOULEVARD';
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
    activeZombieCount: 0,
    endangeredCivilians: 0,
    districtName: 'DOWNTOWN LEONIDA SUPERTALLS',
    fps: 60,
    shazamReady: false,
    pointerLocked: false,
    playerX: 0,
    playerZ: 0,
    playerHeading: 0,
    radarBlips: [],
  };
}
