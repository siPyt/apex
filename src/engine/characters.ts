export const CHARACTERS = {
  apex: {
    name: 'Apex', primary: 'Bolt', special: 'Punch', travel: 'Fly',
    summary: 'Chain lightning · Super punch · Flight', glyph: '⚡',
  },
  charlie: {
    name: 'Charlie', primary: 'Katana', special: 'Breath', travel: 'Rush',
    summary: 'Katana flurry · Tide Breathing · Super speed', glyph: '⚔',
  },
  ethan: {
    name: 'Ethan', primary: 'Claws', special: 'Frenzy', travel: 'Leap',
    summary: 'Claw sweep · Berserker frenzy · Wall leap', glyph: '☠',
  },
  mason: {
    name: 'Mason', primary: 'MG', special: 'Grenade', travel: 'APC',
    summary: 'Machine gun · Grenade launcher · SWAT APC', glyph: '⌖',
  },
} as const;

export type Character = keyof typeof CHARACTERS;
export type GroundCharacter = Exclude<Character, 'apex'>;

export function characterHints(id: Character) {
  const { primary, special, travel } = CHARACTERS[id];
  return `[LMB] ${primary} · [RMB] ${special} · [E] Lift · [F] ${travel}`;
}
