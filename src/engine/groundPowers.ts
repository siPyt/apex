import type { GroundCharacter } from './characters';

/** Contact times in seconds, shared by sound, sword poses and damage resolution. */
export const TECHNIQUES = {
  Katana: { contacts: [.13, .34, .57], duration: .8, range: 3.6, facing: -.18 },
  Breath: { contacts: [.38], duration: 1.03, range: 7, facing: -1 },
  Grasp: { contacts: [.23], duration: .72, range: 16, facing: .48 },
  Howl: { contacts: [.46], duration: 1.32, range: 10, facing: -1 },
} as const;
export type Technique = keyof typeof TECHNIQUES;

export const RUSH_SPEED = 78;
export const HAUNT_SPEED = 42;

export class GroundPowers {
  move?: Technique;
  age = 0;
  running = false;
  private nextHit = 0;

  constructor(readonly character: GroundCharacter) {}

  start(special: boolean): boolean {
    if (this.move) return false;
    this.age = this.nextHit = 0;
    this.move = this.character === 'charlie'
      ? special ? 'Breath' : 'Katana'
      : special ? 'Howl' : 'Grasp';
    return true;
  }

  advance(dt: number, hit: (move: Technique, index: number) => void) {
    const move = this.move;
    if (!move) return;
    this.age += dt;
    const { contacts, duration } = TECHNIQUES[move];
    while (this.nextHit < contacts.length && this.age >= contacts[this.nextHit]) {
      hit(move, this.nextHit++);
    }
    if (this.age >= duration) this.move = undefined;
  }

  cancel() {
    this.move = undefined;
    this.running = false;
  }

  get speed() {
    if (!this.running || this.move) return 0;
    return this.character === 'charlie' ? RUSH_SPEED : HAUNT_SPEED;
  }
}

export function inReach(
  move: Technique, dx: number, dy: number, dz: number, forwardX: number, forwardZ: number,
) {
  const { range, facing } = TECHNIQUES[move];
  if (Math.abs(dy) > (move === 'Katana' ? 2 : 3.4)) return false;
  const d = Math.hypot(dx, dz);
  return d <= range && (facing === -1 || d < .65 || dx * forwardX + dz * forwardZ >= d * facing);
}

/** Pull live targets toward Ethan. Early cuts keep prey within the next swing. */
export function strikePower(move: Technique, index: number, hp: number, distance: number) {
  switch (move) {
    case 'Katana': return { damage: [55, 65, 125][index], push: index === 2 ? 7 : .6, lift: .6 };
    case 'Breath': return { damage: hp, push: 10, lift: 4 };
    case 'Grasp': return { damage: 58, push: -Math.max(0, distance - 1.7) * 2.3, lift: 2 };
    case 'Howl': return { damage: hp, push: 15, lift: 6 };
  }
}
