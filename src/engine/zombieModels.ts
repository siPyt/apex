import type { LoadedGameGLBs } from './glbAssetLoader';
import type { ZombieArchetype } from './combatMath';
import { buildRealZombie, type RealZombieRig } from './imageCharacterForge';
import { buildTripoZombie } from './zombieForge';

// Only infected characters belong here. The desktop and mobile asset sets
// differ, and optional characters may finish loading during play.
export const ZOMBIE_MODELS = [
  'zombieTripo', 'zombieShamblerTripo', 'zombieStalkerTripo',
  'zombieRiggedTripo', 'zombieLeaperTripo', 'zombieBruteTripo',
] as const;
export type ZombieModel = typeof ZOMBIE_MODELS[number];

export function chooseZombieModel(assets: LoadedGameGLBs, roll: number, prefer?: ZombieArchetype) {
  const loaded = ZOMBIE_MODELS.filter(key => assets[key]);
  const preferred = prefer === 'brute'
    ? loaded.filter(key => key === 'zombieBruteTripo' || key === 'zombieShamblerTripo')
    : prefer === 'leaper'
      ? loaded.filter(key => key === 'zombieLeaperTripo' || key === 'zombieStalkerTripo')
      : loaded;
  const choices = preferred.length ? preferred : loaded;
  return choices[Math.floor(roll * choices.length)] ?? null;
}

export function buildZombieModel(
  assets: LoadedGameGLBs, type: ZombieArchetype, model: ZombieModel | null, seed: number,
): RealZombieRig {
  const start = model ? ZOMBIE_MODELS.indexOf(model) : 0;
  for (let i = 0; i < ZOMBIE_MODELS.length; i++) {
    const key = ZOMBIE_MODELS[(start + i) % ZOMBIE_MODELS.length];
    const source = assets[key];
    if (!source) continue;
    if (key === 'zombieRiggedTripo') return buildRealZombie(source, type, null, seed);
    if (key === 'zombieBruteTripo') return buildRealZombie(assets.readyPlayer, type, source, seed);
    const variant = key === 'zombieStalkerTripo' ? 'stalker' : key === 'zombieShamblerTripo'
      ? 'shambler' : key === 'zombieLeaperTripo' ? 'leaper' : 'default';
    const rig = buildTripoZombie(source, type, variant);
    if (rig) return rig;
  }
  return buildRealZombie(assets.readyPlayer, type, null, seed);
}
