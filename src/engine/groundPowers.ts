import type { GroundCharacter } from './characters';

/** Contact times in seconds, shared by sound, sword poses and damage resolution. */
export const TECHNIQUES = {
  Katana: { contacts: [.16, .43, .74], duration: 1.03, range: 3.6, facing: -.18 },
  Breath: { contacts: [.38], duration: 1.03, range: 7, facing: -1 },
  Claws: { contacts: [.22], duration: .56, range: 5.4, facing: -.26 },
  Frenzy: { contacts: [.15,.31,.47,.63,.8,.98,1.23], duration: 1.58, range: 6, facing: -1 },
  MG: { contacts: [.035], duration: .105, range: 90, facing: .98 },
  Grenade: { contacts: [.12], duration: .94, range: 54, facing: .96 },
} as const;
export type Technique = keyof typeof TECHNIQUES;

export const RUSH_SPEED = 78;

function curve(t: number, start: number, end: number) {
  const x = Math.min(1, Math.max(0, (t-start)/(end-start)));
  return x*x*(3-2*x);
}

/** A driving step, a low reverse cut and a rising finish. Contact is midway
 * through each cross, so the sword, trail and hit test stay in phase. */
export function katanaPose(age: number) {
  const [a,b,c] = TECHNIQUES.Katana.contacts;
  const drive = curve(age, 0, a) - curve(age, a, b);
  const low = curve(age, a, b) - curve(age, b+.08, c);
  const spring = curve(age, b+.12, c) - curve(age, c, c+.18);
  const land = curve(age, c+.05, c+.16) - curve(age, c+.16, TECHNIQUES.Katana.duration);
  const sweep = (hit: number) => curve(age, hit-.115, hit+.115);
  return {
    drive, low, spring, land,
    arc: -1 + 2*(sweep(a) - sweep(b) + sweep(c)),
    pitch: -.72 + 1.13*sweep(a) - .26*sweep(b) + .48*curve(age,b,b+.15) - 1.55*sweep(c),
  };
}

/** Wind against the cut, uncoil through one full revolution, then absorb the landing. */
export function tidePose(seconds: number) {
  const ease = (start: number, end: number) => curve(seconds, start, end);
  const load = ease(0,.19) - ease(.19,.36);
  const turn = ease(.17,.8);
  const land = ease(.63,.79) - ease(.79,1.03);
  const extension = ease(.13,.34) - ease(.7,.96);
  return {
    angle: 2*Math.PI*turn - .58*load + .31*land,
    lift: .21 * Math.sin(turn*Math.PI) - .18*load - .14*land,
    load, land, extension, turn,
  };
}

export class GroundPowers {
  move?: Technique;
  age = 0;
  running = false;
  hand = -1;
  private nextHit = 0;

  constructor(readonly character: GroundCharacter) {}

  start(special: boolean): boolean {
    if (this.move && !(special && this.move === 'MG')) return false;
    this.age = this.nextHit = 0;
    this.hand *= -1;
    this.move = this.character === 'mason' ? special ? 'Grenade' : 'MG'
      : this.character === 'charlie'
      ? special ? 'Breath' : 'Katana'
      : special ? 'Frenzy' : 'Claws';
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
    return this.character === 'charlie' ? RUSH_SPEED : 0;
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

export const CLAW_LIMIT = 10;

/** Early cuts keep prey within the next swing. */
export function strikePower(
  move: Exclude<Technique, 'MG' | 'Grenade'>, index: number, hp: number, distance: number,
) {
  switch (move) {
    case 'Katana': return { damage: [55, 65, 125][index], push: index === 2 ? 7 : .6, lift: .6 };
    case 'Breath': return { damage: hp, push: 10, lift: 4 };
    case 'Claws': return { damage: 170, push: 9, lift: 3 };
    case 'Frenzy': return index === TECHNIQUES.Frenzy.contacts.length-1
      ? { damage: hp, push: 14, lift: 5 }
      : { damage: 85, push: .6, lift: .3 };
  }
}
