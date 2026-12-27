import type { GroundCharacter } from './characters';

/** Contact times in seconds, shared by sound, sword poses and damage resolution. */
export const TECHNIQUES = {
  Katana: { contacts: [.16, .43, .74], duration: 1.03, range: 3.6, facing: -.18 },
  Breath: { contacts: [.38], duration: 1.03, range: 7, facing: -1 },
  Claws: { contacts: [.22], duration: .56, range: 5.4, facing: -.26 },
  Frenzy: { contacts: [.15,.31,.47,.63,.8,.98,1.23], duration: 1.58, range: 6, facing: -1 },
  MG: { contacts: [.008], duration: .04, range: 90, facing: .98 },
  Grenade: { contacts: [.12], duration: .94, range: 54, facing: .96 },
  Saber: { contacts: [.17,.46,.81], duration: 1.12, range: 3.8, facing: -.11 },
  Blitz: { contacts: [.48], duration: .98, range: 7, facing: -1 },
  Push: { contacts: [.18], duration: .82, range: 12, facing: -1 },
} as const;
export type Technique = keyof typeof TECHNIQUES;

export const RUSH_SPEED = 78;

function curve(t: number, start: number, end: number) {
  const x = Math.min(1, Math.max(0, (t-start)/(end-start)));
  return x*x*(3-2*x);
}

/** Total forward displacement. Apply differences through the normal collision solver. */
export function swordTravel(age: number, dash = 0) {
  return dash*curve(age,0,.145) + 1.05*curve(age, .025, .19) +
    .34*curve(age, .26, .46) + .56*curve(age, .55, .79);
}

/** Nolyn plants hard on the outside foot, spins low over the other leg,
 * then springs forward for an overhead cut. Blitz accelerates from a
 * three-point stance into a shoulder check and rising saber sweep. */
export function footballPose(age: number, blitz: boolean) {
  const pulse = (start: number, peak: number, end: number) =>
    curve(age,start,peak)-curve(age,peak,end);
  const crossing = (t: number) => curve(age,t-.117,t+.117);
  const [a,b,c] = TECHNIQUES.Saber.contacts;
  const arc = 2*(blitz ? crossing(TECHNIQUES.Blitz.contacts[0]) : crossing(a)-crossing(b)+crossing(c))-1;
  const load = blitz ? pulse(0,.13,.38) : pulse(0,.084,a);
  const drive = blitz ? pulse(.09,.36,.57) : pulse(.06,a,.34);
  const turn = blitz ? 0 : curve(age,a+.018,b-.006);
  const pivot = Math.sin(Math.PI*turn);
  const low = blitz ? 0 : pulse(.25,b,.635);
  const spring = blitz ? pulse(.38,.56,.74) : pulse(.598,.756,.94);
  const land = blitz ? pulse(.69,.787,.98) : pulse(.892,.973,1.12);
  const travel = blitz ? 4.9*curve(age,.105,.53) :
    1.02*curve(age,.032,.2) + .45*curve(age,.22,b) + .83*curve(age,.61,.89);
  const cut = blitz ? .48*pulse(.04,.22,.51) : .24*drive - .36*low + .1*spring;
  const lift = (blitz ? .46 : .74)*spring - .24*load - .16*drive - .3*low - .23*land;
  const pitch = blitz ? -.94*arc :
    -.75 + 1.03*crossing(a) - .24*crossing(b) - 1.25*curve(age,.5,.68) + 2.06*curve(age,.66,.87);
  return {load,drive,turn,pivot,low,spring,land,travel,cut,lift,pitch,arc};
}

/** A lunging cut, a low spinning reversal and a rising finish. */
export function katanaPose(age: number) {
  const [a,b,c] = TECHNIQUES.Katana.contacts;
  const drive = curve(age, 0, a) - curve(age, a, b);
  const low = curve(age, a, b) - curve(age, b+.08, c);
  const spring = Math.max(0, 1 - ((age-c)/.175)**2);
  const land = curve(age, .87, .94) - curve(age, .94, TECHNIQUES.Katana.duration);
  const turn = curve(age, .16, .46);
  const pivot = Math.sin(turn*Math.PI);
  const sweep = (hit: number) => curve(age, hit-.115, hit+.115);
  return {
    drive, low, spring, land, pivot, turn,
    angle: -2*Math.PI*turn - .46*drive + .43*low + .46*spring - .27*land,
    lift: .79*spring - .15*drive - .24*low - .2*land,
    arc: -1 + 2*(sweep(a) - sweep(b) + sweep(c)),
    pitch: -.72 + 1.13*sweep(a) - .26*sweep(b) + .48*curve(age,b,b+.15) - 1.55*sweep(c),
  };
}

/** Wind against the cut, uncoil through one full revolution, then absorb the landing. */
export function tidePose(seconds: number) {
  const ease = (start: number, end: number) => curve(seconds, start, end);
  const load = ease(0,.19) - ease(.19,.36);
  const turn = ease(.17,.8);
  const flight = Math.min(1, Math.max(0, (seconds-.21)/.57));
  const leap = 4*flight*(1-flight);
  const land = ease(.73,.82) - ease(.82,1.03);
  const extension = ease(.13,.34) - ease(.7,.96);
  return {
    angle: 2*Math.PI*turn - .95*load + .53*land,
    lift: 1.24*leap - .24*load - .25*land,
    load, land, extension, turn, leap,
  };
}

export class GroundPowers {
  move?: Technique;
  age = 0;
  running = false;
  dash = 0;
  breathQueued = false;
  hand = -1;
  private nextHit = 0;

  constructor(readonly character: GroundCharacter) {}

  startPush() {
    if (this.character !== 'nolyn' || this.move === 'Push') return false;
    this.cancel();
    this.age = this.nextHit = 0;
    this.move = 'Push';
    return true;
  }

  start(special: boolean): boolean {
    if (this.move && !(special && (this.move === 'MG' || this.move === 'Claws' || this.move === 'Saber'))) return false;
    this.age = this.nextHit = 0;
    this.dash = 0;
    this.breathQueued = false;
    this.hand *= -1;
    this.move = this.character === 'mason' ? special ? 'Grenade' : 'MG'
      : this.character === 'nolyn' ? special ? 'Blitz' : 'Saber'
      : this.character === 'charlie'
      ? special ? 'Breath' : 'Katana'
      : special ? 'Frenzy' : 'Claws';
    return true;
  }

  queueBreath() {
    if (this.move === 'Katana') this.breathQueued = true;
  }

  advance(dt: number, hit: (move: Technique, index: number) => void, triggerHeld = false) {
    const move = this.move;
    if (!move) return;
    this.age += dt;
    const { contacts, duration } = TECHNIQUES[move];
    while (this.nextHit < contacts.length && this.age >= contacts[this.nextHit]) {
      hit(move, this.nextHit++);
    }
    // Keep fractional time between rounds, including frames longer than a firing cycle.
    if (move === 'MG' && triggerHeld) {
      while (this.age >= duration + contacts[0]) {
        this.age -= duration;
        hit(move, 0);
      }
      return;
    }
    if (this.age >= duration) {
      this.move = undefined;
      if (this.breathQueued) return this.start(true);
    }
  }

  cancel() {
    this.move = undefined;
    this.breathQueued = false;
    this.dash = 0;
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
  move: Exclude<Technique, 'MG' | 'Grenade'>, index: number, hp: number,
) {
  switch (move) {
    case 'Katana': return { damage: [55, 65, 125][index], push: index === 2 ? 7 : .6, lift: .6 };
    case 'Breath': return { damage: hp, push: 10, lift: 4 };
    case 'Claws': return { damage: 170, push: 9, lift: 3 };
    case 'Saber': return { damage: index === 2 ? 170 : 77, push: index === 2 ? 17 : 2, lift: 1 };
    case 'Blitz': return { damage: hp, push: 27, lift: 9 };
    case 'Push': return { damage: hp, push: 42, lift: 12 };
    case 'Frenzy': return index === TECHNIQUES.Frenzy.contacts.length-1
      ? { damage: hp, push: 14, lift: 5 }
      : { damage: 85, push: .6, lift: .3 };
  }
}
