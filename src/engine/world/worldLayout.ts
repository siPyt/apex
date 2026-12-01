import * as THREE from 'three';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  clampExtent: number;
  maxAltitude: number;
}

export interface HordeSpawnConfig {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  district: string;
}

/**
 * Expanded Greater Leonida / Vice Metropolis bounds (~5.5x–6x larger playable area: 5.4km x 6.6km core + 9km flight clamp).
 */
export const WORLD_BOUNDS: WorldBounds = {
  minX: -2800,
  maxX: 2600,
  minZ: -3200,
  maxZ: 3400,
  clampExtent: 9000,
  maxAltitude: 6500,
};

/**
 * Warm GTA6 Leonida humid golden-peach / sunset mauve-amber coastal haze recommendations.
 */
export const RECOMMENDED_FOG_HEX = 0x422a3a;
export const RECOMMENDED_FOG_DENSITY = 0.000088;

/**
 * North-South avenues aligned to the 80m world-space city grid (skipping the x = -1080 Bayshore Canal & I-95 corridor).
 */
export const TRAFFIC_AVENUES_X: number[] = [
  -2400, -2240, -2080, -1920, -1760, -1600, -1440, -1280, -1120,
  -960, -880, -800, -720, -640, -560, -480, -400, -320, -240, -160, -80,
  0, 80, 160, 240, 320,
];

/**
 * East-West avenues aligned to the 80m world-space city grid across North Beach, Downtown, Midtown, Little Havana & Vice Port.
 */
export const TRAFFIC_AVENUES_Z: number[] = [
  -2240, -2080, -1920, -1760, -1600, -1440, -1280, -1120, -960, -800,
  -640, -560, -480, -400, -320, -240, -160, -80, 0, 80, 160, 240, 320,
  400, 480, 560, 640, 800, 960, 1120, 1280, 1440, 1600, 1760,
];

/**
 * 10 roving zombie horde director starting configurations spanning the expanded Leonida districts.
 */
export const HORDE_SPAWN_CONFIGS: HordeSpawnConfig[] = [
  { id: 1, x: 0, z: -85, dirX: 0, dirZ: 1, speed: 10.6, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 2, x: 80, z: 60, dirX: -1, dirZ: 0, speed: 11.0, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 3, x: -80, z: -50, dirX: 1, dirZ: 0, speed: 10.4, district: 'DOWNTOWN LEONIDA SUPERTALLS' },
  { id: 4, x: 240, z: 120, dirX: 0, dirZ: -1, speed: 11.2, district: 'OCEAN DRIVE & SOUTH BEACH' },
  { id: 5, x: 320, z: -220, dirX: 0, dirZ: 1, speed: 10.8, district: 'OCEAN DRIVE & SOUTH BEACH' },
  { id: 6, x: -240, z: 240, dirX: 1, dirZ: 0, speed: 10.7, district: 'NEON PALM BOULEVARD' },
  { id: 7, x: -560, z: -160, dirX: 0, dirZ: 1, speed: 10.5, district: 'WEST VICE INDUSTRIAL & BAY' },
  { id: 8, x: -1440, z: 0, dirX: 1, dirZ: 0, speed: 10.3, district: 'LITTLE HAVANA & WEST LEONIDA SUBURBS' },
  { id: 9, x: -80, z: 960, dirX: 0, dirZ: -1, speed: 10.9, district: 'VICE PORT & HARBOR' },
  { id: 10, x: 1120, z: 0, dirX: 0, dirZ: 1, speed: 11.1, district: 'STAR ISLAND BAY & ATLANTIC' },
];

export const MARINA_FINGER_PIERS_Z = [620, 780, 940, 1100];
export const CANAL_CROSS_BRIDGES_Z = [-1600, -960, -320, 0, 640, 1280];

function smoothRamp(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function bridgeArchProfile(x: number, startX: number, endX: number, peakY: number): number {
  const t = THREE.MathUtils.clamp((x - startX) / (endX - startX), 0, 1);
  // Smooth cosine arch rising from 0 -> peakY -> 0
  return Math.sin(t * Math.PI) * peakY;
}

/**
 * Returns the exact walkable ground / causeway bridge / elevated interstate highway / marina pier / island elevation at (x, z).
 * Optional `currentY` allows disambiguating ground-level canal cross-bridges below the elevated I-95 viaduct when provided.
 */
export function getGroundHeightAt(x: number, z: number, currentY?: number): number {
  // 1. I-395 MacArthur Elevated Bay Skyway (z = 360, half-width 13.5m, x = 330..1790)
  // Smooth ramps on both ends (330..510 and 1610..1790) soaring 14.5m above Biscayne Bay & Star Island!
  if (Math.abs(z - 360) <= 13.5 && x >= 330 && x <= 1790) {
    const deckY = 14.5;
    let h = deckY;
    if (x < 510) {
      h = smoothRamp((x - 330) / 180) * deckY;
    } else if (x > 1610) {
      h = smoothRamp((1790 - x) / 180) * deckY;
    }
    if (currentY === undefined || currentY >= h - 5.5 || h < 4.5) {
      return h;
    }
  }

  // 2. I-95 Bayshore Elevated Interstate Viaduct (x = -1080, half-width 12.5m, z = -2380..1980)
  if (Math.abs(x - -1080) <= 12.5 && z >= -2380 && z <= 1980) {
    const deckY = 13.5;
    let h = deckY;
    if (z < -2200) {
      h = smoothRamp((z - -2380) / 180) * deckY;
    } else if (z > 1800) {
      h = smoothRamp((1980 - z) / 180) * deckY;
    }
    if (currentY === undefined || currentY >= h - 5.5 || h < 4.5) {
      return h;
    }
  }

  // I-95 Midtown Eastbound Connector Ramp (z = -360, half-width 9.5m, x = -1068..-885)
  if (Math.abs(z - -360) <= 9.5 && x >= -1068 && x <= -885) {
    const h = smoothRamp((-885 - x) / 183) * 13.5;
    if (currentY === undefined || currentY >= h - 5.0 || h < 4.0) {
      return h;
    }
  }

  // 3. Central Star Causeway Twin-Span Bridge (z = 0, half-width 15m)
  if (Math.abs(z) <= 15) {
    if (x >= 330 && x <= 800) {
      return bridgeArchProfile(x, 330, 800, 3.4);
    }
    if (x >= 1520 && x <= 1780) {
      return bridgeArchProfile(x, 1520, 1780, 3.0);
    }
  }

  // 4. North Venetian Causeway Bridge (z = -640, half-width 14m)
  if (Math.abs(z - -640) <= 14) {
    if (x >= 330 && x <= 800) {
      return bridgeArchProfile(x, 330, 800, 3.2);
    }
    if (x >= 1520 && x <= 1780) {
      return bridgeArchProfile(x, 1520, 1780, 2.8);
    }
  }

  // 5. Overseas Keys Causeway Bridge (x = 80, half-width 14m, z = 1995..2725)
  if (Math.abs(x - 80) <= 14 && z >= 1995 && z <= 2725) {
    const t = THREE.MathUtils.clamp((z - 1995) / (2725 - 1995), 0, 1);
    if (t < 0.16) return smoothRamp(t / 0.16) * 4.2;
    if (t > 0.84) return smoothRamp((1 - t) / 0.16) * 4.2;
    return 4.2;
  }

  // 6. Vice Marina Concrete Promenade & Timber Finger Piers (y = 0.85m)
  if (z >= 560 && z <= 1160) {
    if (x >= 350 && x <= 415) {
      return 0.85;
    }
    if (x > 415 && x <= 725) {
      for (const pz of MARINA_FINGER_PIERS_Z) {
        if (Math.abs(z - pz) <= 7.5) {
          return 0.85;
        }
      }
    }
  }

  // 7. Ocean Drive Raised Beachfront Boardwalk (x = 334..350, z = -2420..1940)
  if (x >= 334 && x <= 350 && z >= -2420 && z <= 1940) {
    return 0.26;
  }

  // 8. South & North Beach Golden Sand Slope (x = 350..495, z = -2480..2000, outside Marina)
  if (x > 350 && x <= 495 && z >= -2480 && z <= 2000 && !(z >= 555 && z <= 1165)) {
    const sandT = (x - 350) / 145;
    return THREE.MathUtils.lerp(0.12, -0.32, sandT);
  }

  // 9. Main Peninsula & West Leonida Mainland (with x = -1080 Bayshore Canal & 6 street cross-bridges)
  if (x >= -2640 && x <= 350 && z >= -2480 && z <= 2000) {
    if (Math.abs(x - -1080) < 22) {
      for (const cbz of CANAL_CROSS_BRIDGES_Z) {
        if (Math.abs(z - cbz) <= 14) {
          return 0.45;
        }
      }
      return -0.25; // Shallow canal water
    }
    return 0;
  }

  // 10. Star Island Luxury Island (x = 800..1520, z = -880..880)
  if (x >= 800 && x <= 1520 && z >= -880 && z <= 880) {
    return 0;
  }

  // 11. East Atlantic Barrier Island & Vice Beach East (x = 1760..2520, z = -1600..1400)
  if (x >= 1760 && x <= 2520 && z >= -1600 && z <= 1400) {
    if (x > 2380) {
      const eastSandT = (x - 2380) / 140;
      return THREE.MathUtils.lerp(0.08, -0.32, eastSandT);
    }
    return 0;
  }

  // 12. Key Leonida Tropical Island (x = -360..520, z = 2720..3360)
  if (x >= -360 && x <= 520 && z >= 2720 && z <= 3360) {
    return 0;
  }

  // Open Atlantic Ocean & Biscayne Bay shallow wade floor
  return -0.22;
}

/**
 * Checks whether a block center (bx, bz) conflicts with the Bayshore Canal, highway ramps, or causeway corridors.
 */
export function isReservedCorridorBlock(bx: number, bz: number): boolean {
  // Bayshore Canal & I-95 Viaduct right-of-way
  if (Math.abs(bx - -1080) < 42) return true;
  // I-95 Midtown Eastbound Connector Ramp at z = -360
  if (Math.abs(bz - -360) < 32 && bx >= -1120 && bx <= -840) return true;
  // I-395 Skyway eastern approach on Ocean Drive / Star Island / East Barrier Island
  if (Math.abs(bz - 360) < 34 && bx >= 260 && bx <= 1840) return true;
  return false;
}
