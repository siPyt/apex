import type { GroundCharacter } from './characters';

/** Contact times in seconds, shared by sound, sword poses and damage resolution. */
export const TECHNIQUES = {
  Katana: { contacts: [.16,.31,.43,.58,.74], duration: 1.03, range: 4.4, facing: -.24 },
  Flurry: { contacts: [.13,.285,.455,.637,.813,1.01], duration: 1.26, range: 4.6, facing: -.24 },
  Breath: { contacts: [.125,.265,.396,.516,.625,.724], duration: .94, range: 7, facing: -1 },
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
export function swordTravel(age: number, dash = 0, reverse = false) {
  if (reverse) return dash*curve(age,0,.12) + .62*curve(age,0,.17) +
    .57*curve(age,.31,.49) + .58*curve(age,.59,.84) + .49*curve(age,.87,1.04);
  return dash*curve(age,0,.145) + 1.05*curve(age, .025, .19) +
    .34*curve(age, .26, .46) + .56*curve(age, .55, .79);
}

/** Spring out of a crouch, then change lead feet on each pair of rakes.
 * Only the forward part changes with the distance to the selected prey. */
export function feralPose(age: number, frenzy: boolean, distance: number) {
  const load = frenzy ? curve(age,.76,.96)-curve(age,.96,1.09) :
    curve(age,0,.096)-curve(age,.096,.21);
  const start = frenzy ? .972 : .107, end = frenzy ? 1.235 : .318;
  const t = Math.max(0,Math.min(1,(age-start)/(end-start)));
  const air = 4*t*(1-t);
  const land = curve(age,end-.04,end+.051)-curve(age,end+.051,end+(frenzy ? .33 : .23));
  const travel = distance*(frenzy ? .53*curve(age,.027,.265)+.47*curve(age,.31,.84)
    : curve(age,.068,.234)) + (frenzy ? 1.54*curve(age,.952,1.23) : 0);
  const weave = frenzy ? Math.sin((age-.068)*Math.PI/.164)*curve(age,0,.12)*(1-curve(age,.81,1.06))
    : curve(age,0,.126)-2*curve(age,.126,.312)+curve(age,.312,.56);
  return {load,air,land,travel,weave};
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

/** Five cuts ending in an uppercut alternate with a six-cut counterspin
 * that rises earlier and drives the last cut back down on landing. */
export function katanaPose(age: number, reverse = false) {
  const spec = reverse ? TECHNIQUES.Flurry : TECHNIQUES.Katana;
  const [a,,b,,c] = spec.contacts;
  const drive = curve(age, 0, a) - curve(age, a, b);
  const low = reverse ? curve(age,.13,.286)-curve(age,.286,.51) :
    curve(age, a, b) - curve(age, b+.08, c);
  const spring = Math.max(0, 1 - ((age-(reverse ? .718 : c))/(reverse ? .263 : .175))**2);
  const land = reverse ? curve(age,.93,1.043)-curve(age,1.043,spec.duration) :
    curve(age, .87, .94) - curve(age, .94, spec.duration);
  const turn = reverse ? curve(age,.455,.819) : curve(age,.16,.46);
  const pivot = Math.sin(turn*Math.PI);
  const sign = reverse ? -1 : 1;
  let sweep = 0;
  for (let i=0;i<spec.contacts.length;i++) {
    const hit = spec.contacts[i];
    sweep += (i%2 ? -1 : 1)*curve(age,hit-.078,hit+.078);
  }
  return {
    drive, low, spring, land, pivot, turn, sign,
    angle: sign*(-2*Math.PI*turn - .46*drive + .43*low + .46*spring - .27*land),
    lift: (reverse ? 1.06 : .79)*spring - .15*drive - .24*low - .2*land,
    arc: sign*(-1+2*sweep),
    pitch: reverse ? .49-.98*sweep-.56*spring+1.12*curve(age,.867,1.066)
      : -.72+1.13*sweep+.45*low-1.46*curve(age,.65,.837),
  };
}

/** Successively shorter intervals drive the six cuts into a diving finish.
 * The first spin rises over the planted leg. The second unwinds in the air. */
export function tidePose(seconds: number) {
  const ease = (start: number, end: number) => curve(seconds, start, end);
  const load = ease(0,.096) - ease(.096,.24);
  const turn = ease(.105,.471) + ease(.432,.761);
  const flight = Math.min(1, Math.max(0, (seconds-.188)/.57));
  const leap = 4*flight*(1-flight);
  const land = ease(.71,.786) - ease(.786,TECHNIQUES.Breath.duration);
  const extension = ease(.02,.124) - ease(.74,.919);
  const dive = ease(.59,.717)-ease(.717,.873);
  const hits = TECHNIQUES.Breath.contacts;
  let arc = -1;
  for (let i=0;i<hits.length;i++) {
    arc += (i%2 ? -2 : 2)*ease(hits[i]-.062,hits[i]+.062);
  }
  return {
    angle: 2*Math.PI*turn - .88*load + .48*land + .25*arc*extension,
    lift: 1.37*leap - .31*load - .26*land,
    pitch: .51*arc + .33*load - .77*ease(.52,.661) + 1.74*ease(.66,.792),
    load, land, extension, turn, leap, arc, dive,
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
  private reverseCut = false;

  get slicing() {
    return this.move === 'Katana' || this.move === 'Flurry';
  }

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
      ? special ? 'Breath' : this.reverseCut ? 'Flurry' : 'Katana'
      : special ? 'Frenzy' : 'Claws';
    if (this.slicing) this.reverseCut = !this.reverseCut;
    return true;
  }

  queueBreath() {
    if (this.slicing) this.breathQueued = true;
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
  index = 0,
) {
  const { range, facing } = TECHNIQUES[move];
  if (Math.abs(dy) > (move === 'Katana' || move === 'Flurry' ? 2 : 3.4)) return false;
  const d = Math.hypot(dx, dz);
  const spinning = (move === 'Katana' && index === 1) || (move === 'Flurry' && index === 3);
  return d <= range && (spinning || facing === -1 || d < .65 || dx * forwardX + dz * forwardZ >= d * facing);
}

export const CLAW_LIMIT = 10;

/** A saber crossing is lethal. Charlie's katana keeps targets close until the finisher. */
export function strikePower(
  move: Exclude<Technique, 'MG' | 'Grenade'>, index: number, hp: number,
) {
  switch (move) {
    case 'Katana':
    case 'Flurry': {
      const finish = index === TECHNIQUES[move].contacts.length-1;
      return { damage: finish ? 235 : 102+index*12, push: finish ? 15 : .5, lift: finish ? 6 : .6 };
    }
    case 'Breath': return { damage: hp, push: 10, lift: 4 };
    case 'Claws': return { damage: 170, push: 9, lift: 3 };
    case 'Saber': return { damage: hp, push: 0, lift: 0 };
    case 'Blitz': return { damage: hp, push: 27, lift: 9 };
    case 'Push': return { damage: hp, push: 42, lift: 12 };
    case 'Frenzy': return index === TECHNIQUES.Frenzy.contacts.length-1
      ? { damage: hp, push: 14, lift: 5 }
      : { damage: 85, push: .6, lift: .3 };
  }
}
