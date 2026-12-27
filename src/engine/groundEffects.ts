import * as THREE from 'three';
import { TECHNIQUES, type GroundPowers } from './groundPowers';
import { SABER_BASE, SABER_TIP } from './violetSaber';
import { clawStroke } from './ethanMotion';

const { sin, cos, PI } = Math;
const { clamp, smoothstep } = THREE.MathUtils;
const ice = new THREE.Color(0xdcffff);
const surf = new THREE.Color(0x1ce9ff);
const deep = new THREE.Color(0x2545eb);
const lilac = new THREE.Color(0xe395ff);
const violet = new THREE.Color(0x8505ff);
const blood = new THREE.Color(0xfe183e);
const shade = new THREE.Color(0x110516);

/** One dynamic draw per fighter. Each point along a ribbon has a fading inner
 * edge, coloured body and a narrow bright lip. Coordinates are local to the player. */
export class GroundEffects {
  private readonly xyz = new THREE.BufferAttribute(new Float32Array(4608 * 3), 3);
  private readonly rgba = new THREE.BufferAttribute(new Float32Array(4608 * 4), 4);
  private readonly history = Array.from({ length: 12 }, () => new THREE.Vector3());
  private readonly bladePath = Array.from({ length: 14 }, () => ({
    edge: new THREE.Vector3(), base: new THREE.Vector3(), age: -1,
  }));
  private readonly swordMatrix = new THREE.Matrix4();
  private readonly clawPaths = [1,-1].map(() =>
    Array.from({length:10},()=>({tip:new THREE.Vector3(),age:-1})));
  private lastStroke = -1;
  private readonly local = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private moving = false;
  private count = 0;
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, side: THREE.DoubleSide,
    depthWrite: false, toneMapped: false, fog: false,
  }));

  constructor(private readonly powers: GroundPowers, private readonly reduced: boolean) {
    this.mesh.frustumCulled = false;
    this.mesh.material.forceSinglePass = true;
    this.mesh.visible = false;
    const geo = this.mesh.geometry;
    geo.setAttribute('position', this.xyz.setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', this.rgba.setUsage(THREE.DynamicDrawUsage));
    const indices = [];
    for (let i = 0; i + 7 < this.xyz.count; i += 4) {
      for (let n = i; n < i + 3; n++) indices.push(n,n+1,n+4,n+1,n+5,n+4);
    }
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);
  }

  private point(
    x: number, y: number, z: number, dx: number, dy: number, dz: number,
    body: THREE.Color, rim: THREE.Color, alpha: number,
  ) {
    // Each stroke starts and ends at zero width. Collapse the joining strip too.
    const i = this.count;
    this.xyz.setXYZ(i, x-dx, y-dy, z-dz);
    this.xyz.setXYZ(i+1, x, y, z);
    this.xyz.setXYZ(i+2, x+dx*.31, y+dy*.31, z+dz*.31);
    this.xyz.setXYZ(i+3, x+dx*.42, y+dy*.42, z+dz*.42);
    this.rgba.setXYZW(i, body.r,body.g,body.b,0);
    this.rgba.setXYZW(i+1, body.r,body.g,body.b,alpha*.84);
    this.rgba.setXYZW(i+2, rim.r,rim.g,rim.b,alpha);
    this.rgba.setXYZW(i+3, rim.r,rim.g,rim.b,0);
    this.count += 4;
  }

  private cuts(age: number, reverse: boolean) {
    const spec = reverse ? TECHNIQUES.Flurry : TECHNIQUES.Katana;
    const pitch = reverse ? [.63,-.77,.13,.71,-.65,1.13] : [.67,-.19,-.83,.4,-.93];
    for (const [i,hit] of spec.contacts.entries()) {
      const t = (age - hit + .094) / .31;
      if (t < 0 || t > 1) continue;
      const side = (i%2 ? -1 : 1)*(reverse ? -1 : 1);
      const spin = i===(reverse ? 3 : 1);
      const end = smoothstep(t, 0, .58);
      const start = smoothstep(t, .32, 1);
      for (let j = 0; j <= 36; j++) {
        const u = j / 36;
        const a = side * (spin ? 2*PI : 3.2) * (start + u*(end-start)-.5);
        const width = sin(u * PI) * (1-t) * (i === spec.contacts.length-1 ? .84 : .49);
        const radius = 1.44 + t * (spec.range-1.44);
        this.point(radius*sin(a), 1.32 - sin(a)*pitch[i], radius*cos(a),
          width*sin(a), width*.46, width*cos(a), reverse || spin ? lilac : surf, ice, 1-t*t);
      }
    }
  }

  /** Sample the posed edge after skeletal animation, including the hop and torso turn. */
  private bladeTrail(blade: THREE.Object3D, age: number) {
    const saber = this.powers.character === 'nolyn';
    if (age < this.lastStroke) for (const p of this.bladePath) p.age = -1;
    this.lastStroke = age;
    blade.updateWorldMatrix(true, false);
    this.swordMatrix.copy(this.mesh.parent!.matrixWorld).invert().multiply(blade.matrixWorld);
    const current = this.bladePath.pop()!;
    current.age = age;
    current.edge.set(0,saber ? 0 : .074,saber ? SABER_TIP-SABER_BASE : 1.08).applyMatrix4(this.swordMatrix);
    current.base.set(0,0,saber ? 0 : .18).applyMatrix4(this.swordMatrix);
    this.bladePath.unshift(current);
    for (let i = 0; i < this.bladePath.length; i++) {
      const p = this.bladePath[i];
      if (p.age < 0 || age-p.age > .19) break;
      const end = this.bladePath[i+1];
      const tail = !end || end.age < 0 || age-end.age > .19;
      const t = 1-(age-p.age)/.19;
      const {x,y,z} = this.local.subVectors(p.edge,p.base).multiplyScalar(i && !tail ? .68*t : 0);
      this.point(p.edge.x-.3*x,p.edge.y-.3*y,p.edge.z-.3*z,x,y,z,saber ? violet : deep,saber ? lilac : ice,t);
    }
  }

  /** A narrow violet edge travels out from the cut at contact. The three
   * strokes follow a descending diagonal, a low return and an overhead chop. */
  private saberCuts(age: number, blitz: boolean) {
    const hits = blitz ? TECHNIQUES.Blitz.contacts : TECHNIQUES.Saber.contacts;
    for (const [i,hit] of hits.entries()) {
      const t = (age-hit+.055)/.27;
      if (t<0 || t>1) continue;
      const side = this.powers.hand*(i===1 ? -1 : 1);
      const r = 1.74 + 1.42*t;
      for (let j=0; j<=32; j++) {
        const u = j/32;
        const a = (u-.5)*2.55 + (t-.4)*.75;
        const w = sin(PI*u)*(1-t)*.37;
        const slope = blitz ? 1.2 : i===1 ? -.23 : i===2 ? -1.44 : -.76;
        const height = (i===1 ? 1 : 1.57)+sin(a)*slope;
        const x = side*sin(a)*(i===2 ? .48 : 1);
        this.point(r*x,height,r*cos(a),x*w,.16*w,w*cos(a),violet,lilac,(1-t*t)*.78);
      }
    }
  }

  private tide(age: number) {
    const spec = TECHNIQUES.Breath;
    const t = age / spec.duration;
    const hit = spec.contacts[1];
    const inhale = 1 - smoothstep(age, 0, hit);
    const release = smoothstep(age, hit - .09, hit + .47);
    const swell = 1 - smoothstep(t, .65, 1);
    const radius = .68 + inhale * .94 + release * (spec.range - .68);
    const spin = age * (this.reduced ? 2 : 7+age*4);
    if (!this.reduced) {
      for (const [i,contact] of spec.contacts.entries()) {
        const progress = (age-contact+.05)/.225;
        if (progress<0 || progress>1) continue;
        for (let j=0;j<=32;j++) {
          const u = j/32, a = (i%2 ? -1 : 1)*(u*4.9+progress*2.6)+i*2.4;
          const r = 1.18 + 4.9*progress;
          const width = .46*sin(PI*u)*(1-progress);
          this.point(r*sin(a),1.28+.81*sin(a+i),r*cos(a),
            width*sin(a),width*.8,width*cos(a),i%2?lilac:surf,ice,1-progress);
        }
      }
    }
    for (let k = 0; k < 5; k++) {
      for (let i = 0; i <= 72; i++) {
        const u = i/72;
        const taper = sin(u * PI);
        const a = u*4.35 + k*2*PI/5 + spin;
        const ripple = sin(a*5 + spin*2 + k*.6);
        const r = radius * (.69 + .31*u) + ripple*.084;
        const y = .32 + u * 1.4 + ripple * (.18+release*.19);
        const w = taper * (.21 + release*.73) * swell;
        this.point(r*sin(a), y, r*cos(a), w*sin(a), w*(.43+ripple*.27), w*cos(a),
          k%2 ? deep : surf, ice, swell*taper);
      }
    }
    // Foam curls away from the tide.
    for (let k = 0; k < 42; k++) {
      const a = k * 2.4 + spin * .23;
      const height = (.3 + .7*sin(k*27)**2) * 1.58;
      for (let i = 0; i <= 7; i++) {
        const u = i/7;
        const angle = a + u*.13;
        const r = radius*(.75+.26*sin(k*15)**2) + u*.27;
        const y = .12 + height*(.5+.5*sin(u*.83+age*9+k)) + inhale*u;
        const w = sin(u*PI) * .046 * swell;
        this.point(r*sin(angle),y,r*cos(angle), w*cos(angle), w*.6, -w*sin(angle),
          surf, ice, swell*(1-inhale));
      }
    }
  }

  /** Three parallel cuts travel with the attacking hand. Both hands strike on the finish. */
  private claws(age: number, frenzy: boolean) {
    const hits = frenzy ? TECHNIQUES.Frenzy.contacts : TECHNIQUES.Claws.contacts;
    for (let i = 0; i < hits.length; i++) {
      const t = (age-hits[i]+.09) / (frenzy ? .25 : .34);
      if (t < 0 || t > 1) continue;
      const {side,finish} = clawStroke(age,frenzy,i,this.powers.hand);
      const end = smoothstep(t,0,.69), start = smoothstep(t,.33,1);
      for (let k=0; k<(finish ? 6 : 3); k++) {
        const direction = k>=3 ? -side : side;
        for (let j=0; j<=26; j++) {
          const u = j/26;
          const sweep = start + (end-start)*u;
          const a = (sweep-.5)*2.8*direction;
          const r = 2.35 + t*1.65;
          const w = .18*sin(PI*u)*(1-t);
          const spacing = (k%3-1)*.19;
          const slope = (i===2 || i===3) ? .94 : i===1 ? -.25 : -.92;
          if (finish) {
            const arc = PI*sweep;
            this.point(direction*(.8+spacing),.24+3.9*(1-sweep),1+1.74*sin(arc),
              0,w*cos(arc),w*sin(arc),shade,blood,1-t*t);
          } else {
            this.point(r*sin(a),1.81+spacing+direction*sin(a)*slope,r*cos(a),
              w*sin(a),w,w*cos(a),shade,blood,1-t*t);
          }
        }
      }
    }
  }

  private traceClaw(hand: THREE.Object3D, side: number, age: number) {
    const path = this.clawPaths[side];
    if (path[0].age >= age) for (const p of path) p.age = -1;
    const sample = path.pop()!;
    sample.age = age;
    sample.tip.set(0,-.61,.08);
    hand.localToWorld(sample.tip);
    this.mesh.parent!.worldToLocal(sample.tip);
    path.unshift(sample);
    for (let i=0;i<path.length;i++) {
      const {tip,age:stamp} = path[i];
      const fade = 1-(age-stamp)/.13;
      if (stamp<0 || fade<0) break;
      const next = path[i+1];
      const w = i && next && next.age>=0 && age-next.age<.13 ? .15*fade : 0;
      this.point(tip.x,tip.y,tip.z,w*.49,w,-w*.36,blood,lilac,fade);
    }
  }

  private forcePush(age: number) {
    const {contacts,range} = TECHNIQUES.Push;
    const t = smoothstep(age,contacts[0]-.04,.63);
    if (t<=0 || t>=1) return;
    for (let j=0;j<3;j++) {
      const r = .45 + t*range*(1-.075*j);
      for (let k=0;k<=80;k++) {
        const a = k*PI/40;
        const w = k===0 || k===80 ? 0 : .37+.28*j;
        const y = .19 + (j*.6+.16*sin(a*6+t*4))*(1-t);
        this.point(sin(a)*r,y,cos(a)*r,sin(a)*w,.42*w,cos(a)*w,violet,ice,(1-t)*.86);
      }
    }
  }

  private trail(time: number) {
    const parent = this.mesh.parent!;
    parent.updateWorldMatrix(true, false);
    this.inverse.copy(parent.matrixWorld).invert();
    if (!this.moving) for (const p of this.history) p.copy(parent.position);
    this.moving = true;
    this.history.unshift(this.history.pop()!.copy(parent.position));
    for (let k = 0; k < 7; k++) {
      for (let j = 0; j < this.history.length; j++) {
        const u = j / (this.history.length - 1);
        const v = this.local.copy(this.history[j]).applyMatrix4(this.inverse);
        const wave = sin(j*1.9+k+time*39);
        const w = sin(PI*u) * .073;
        this.point(v.x + (k%2 ? 1 : -1)*(.25 + .17*wave + u*.5),
          v.y + .23+k*.19 + wave*.15, v.z, w*.5, w, 0,
          k%2 ? lilac : this.powers.character === 'nolyn' ? violet : deep, ice, 1-u);
      }
    }
  }

  update(time: number, speed: number, blade?: THREE.Object3D,
    hands?: {rightHand:THREE.Object3D; leftHand:THREE.Object3D}) {
    const { move, age } = this.powers;
    this.count = 0;
    if ((this.powers.speed || (this.powers.slicing && this.powers.dash) || move === 'Blitz') &&
        speed > 9 && !this.reduced) this.trail(time);
    else this.moving = false;
    if (this.powers.slicing) this.cuts(age,move==='Flurry');
    if (!this.reduced && (move === 'Saber' || move === 'Blitz')) this.saberCuts(age,move === 'Blitz');
    if (move === 'Claws' || move === 'Frenzy') {
      this.claws(age, move === 'Frenzy');
      if (hands && !this.reduced) {
        this.traceClaw(hands.rightHand,0,age);
        this.traceClaw(hands.leftHand,1,age);
      }
    }
    if (move === 'Breath') this.tide(age);
    if (move === 'Push') this.forcePush(age);
    if (blade?.visible && move && move !== 'Push') this.bladeTrail(blade, age);
    else this.lastStroke = Infinity;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.geometry.setDrawRange(0, (this.count/4 - 1)*18);
    this.xyz.needsUpdate = this.rgba.needsUpdate = true;
  }

  reset() {
    this.moving = this.mesh.visible = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
