import * as THREE from 'three';
import { TECHNIQUES, type GroundPowers } from './groundPowers';

const { sin, cos, PI } = Math;
const { clamp, smoothstep } = THREE.MathUtils;
const ice = new THREE.Color(0xdcffff);
const surf = new THREE.Color(0x1ce9ff);
const deep = new THREE.Color(0x2545eb);
const lilac = new THREE.Color(0xe395ff);
const blood = new THREE.Color(0xfe183e);
const shade = new THREE.Color(0x110516);

/** One dynamic draw per fighter. Each point along a ribbon has a fading inner
 * edge, coloured body and a narrow bright lip. Coordinates are local to the player. */
export class GroundEffects {
  private readonly xyz = new THREE.BufferAttribute(new Float32Array(4608 * 3), 3);
  private readonly rgba = new THREE.BufferAttribute(new Float32Array(4608 * 4), 4);
  private readonly targets = Array.from({ length: 9 }, () => new THREE.Vector3());
  private readonly history = Array.from({ length: 12 }, () => new THREE.Vector3());
  private readonly local = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private targetCount = 0;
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

  private cuts(age: number) {
    for (const [i,hit] of TECHNIQUES.Katana.contacts.entries()) {
      const t = (age - hit + .094) / .31;
      if (t < 0 || t > 1) continue;
      const side = i === 1 ? -1 : 1;
      const end = smoothstep(t, 0, .58);
      const start = smoothstep(t, .32, 1);
      for (let j = 0; j <= 36; j++) {
        const u = j / 36;
        const a = side * (-1.6 + 3.2 * (start + u*(end-start)));
        const width = sin(u * PI) * (1-t) * (i === 2 ? .73 : .49);
        const radius = 1.38 + t * 2.4;
        const pitch = [.67,-.72,.1][i];
        this.point(radius*sin(a), 1.23 - sin(a)*pitch, radius*cos(a),
          width*sin(a), width*.46, width*cos(a), i === 1 ? lilac : surf, ice, 1-t*t);
      }
    }
  }

  private pulse(age: number, howl: boolean) {
    const spec = howl ? TECHNIQUES.Howl : TECHNIQUES.Breath;
    const t = age / spec.duration;
    const hit = spec.contacts[0];
    const inhale = 1 - smoothstep(age, 0, hit);
    const release = smoothstep(age, hit - .09, hit + .47);
    const swell = 1 - smoothstep(t, .65, 1);
    const radius = .68 + inhale * .94 + release * (spec.range - .68);
    const spin = age * (this.reduced ? 2 : 7);
    for (let k = 0; k < 5; k++) {
      for (let i = 0; i <= 72; i++) {
        const u = i/72;
        const taper = sin(u * PI);
        const a = u*4.35 + k*2*PI/5 + spin;
        const ripple = sin(a*5 + spin*2 + k*.6);
        const r = radius * (.69 + .31*u) + ripple*.084;
        const y = .32 + u * (howl ? 2.4 : 1.4) + ripple * (.18+release*.19);
        const w = taper * (.21 + release*.73) * swell;
        this.point(r*sin(a), y, r*cos(a), w*sin(a), w*(.43+ripple*.27), w*cos(a),
          howl ? shade : k%2 ? deep : surf, howl ? blood : ice, swell*taper);
      }
    }
    // Foam curls away from the tide. In the howl these become rising red-edged spines.
    for (let k = 0; k < 42; k++) {
      const a = k * 2.4 + spin * .23;
      const height = (.3 + .7*sin(k*27)**2) * (howl ? 2.9 : 1.85);
      for (let i = 0; i <= 7; i++) {
        const u = i/7;
        const angle = a + u*(howl ? .07 : .29);
        const r = radius*(.75+.26*sin(k*15)**2) + u*.27;
        const y = .12 + height*(howl ? u : .5+.5*sin(u*PI+age*9+k)) + inhale*u;
        const w = sin(u*PI) * (howl ? .22 : .034) * swell;
        this.point(r*sin(angle),y,r*cos(angle), w*cos(angle), w*.6, -w*sin(angle),
          howl ? shade : surf, howl ? blood : ice, swell*(1-inhale));
      }
    }
  }

  tether(dx: number, dy: number, dz: number, yaw: number) {
    if (this.targetCount >= this.targets.length) return;
    this.targets[this.targetCount++].set(dx*cos(yaw) - dz*sin(yaw), dy, dx*sin(yaw) + dz*cos(yaw));
  }

  private grasp(age: number) {
    const reach = smoothstep(age, 0, .23) * (1 - smoothstep(age, .27, .69));
    for (let k = 0; k < (this.targetCount || 6); k++) {
      const target = this.targets[k];
      const x = this.targetCount ? target.x : (k - 2.5) * 2;
      const z = this.targetCount ? target.z : 7 + 2*sin(k);
      const y = this.targetCount ? target.y : .9;
      for (let i = 0; i <= 44; i++) {
        const u = i/44;
        const s = sin(u*PI);
        const a = 13*u + age*16 + k*5;
        const w = .21 * Math.sqrt(s) * reach;
        this.point(x*reach*u + .69*s*cos(a) + (k%2 ? 1 : -1)*(1-u),
          1.7 + (y-1.7)*u + .58*s*sin(a), .6*(1-u) + z*reach*u,
          w*cos(a*.3), w, 0, shade, blood, 1);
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
    const dark = this.powers.character === 'ethan';
    for (let k = 0; k < 7; k++) {
      for (let j = 0; j < this.history.length; j++) {
        const u = j / (this.history.length - 1);
        const v = this.local.copy(this.history[j]).applyMatrix4(this.inverse);
        const wave = sin(j*1.9+k+time*39);
        const w = sin(PI*u) * (dark ? .27 : .073);
        this.point(v.x + (k%2 ? 1 : -1)*(.25 + .17*wave + u*.5),
          v.y + (.23+k*.19)*(dark ? 1.6 : 1) + wave*.15, v.z, w*.5, w, 0,
          dark ? shade : k%2 ? lilac : deep, dark ? blood : ice, 1-u);
      }
    }
  }

  update(time: number, speed: number) {
    const { move, age } = this.powers;
    this.count = 0;
    if (move !== 'Grasp') this.targetCount = 0;
    if (this.powers.speed && speed > 9 && !this.reduced) this.trail(time);
    else this.moving = false;
    if (move === 'Katana') this.cuts(age);
    if (move === 'Grasp') this.grasp(age);
    if (move === 'Breath' || move === 'Howl') this.pulse(age, move === 'Howl');
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.geometry.setDrawRange(0, (this.count/4 - 1)*18);
    this.xyz.needsUpdate = this.rgba.needsUpdate = true;
  }

  reset() {
    this.moving = this.mesh.visible = false;
    this.targetCount = 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
