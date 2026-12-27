import * as THREE from 'three';
import { CONTACT_PHASE } from './superPunch';

const forward = new THREE.Vector3(0, 0, 1);
const turn = Math.PI * 2;
const cyan = new THREE.Color(0x43caff);
const ice = new THREE.Color(0xe2fcff);
const gold = new THREE.Color(0xffb64c);

/** A shared triangle buffer for the knuckle glow, pressure fronts and sparks.
 * Local +Z points down the strike, so the rings are edge-on from the side. */
export class SuperPunchEffect {
  private readonly positions = new THREE.BufferAttribute(new Float32Array(3072 * 3), 3);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(3072 * 3), 3);
  private readonly axis = new THREE.Vector3();
  private count = 0;
  private distance = 0;
  private hit = false;
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, vertexColors: true,
    side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false,
  }));

  constructor() {
    this.mesh.name = 'Apex / pressure wave';
    this.mesh.material.forceSinglePass = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.geometry.setAttribute('position', this.positions.setUsage(THREE.DynamicDrawUsage));
    this.mesh.geometry.setAttribute('color', this.colors.setUsage(THREE.DynamicDrawUsage));
    this.mesh.geometry.setDrawRange(0, 0);
  }

  private vertex(angle: number, radius: number, depth: number, tint: THREE.Color, power: number) {
    const i = this.count++;
    this.positions.setXYZ(i, Math.cos(angle) * radius, Math.sin(angle) * radius, depth);
    // Additive blending happens after conversion to screen color.
    const scale = power * power;
    this.colors.setXYZ(i, tint.r * scale, tint.g * scale, tint.b * scale);
  }

  private band(radius: number, width: number, depth: number, bevel: number, tint: THREE.Color,
    power: number, rotation: number, arc = turn) {
    const segments = 40;
    for (let i = 0; i < segments; i++) {
      const a = rotation + i / segments * arc, b = a + arc / segments;
      const edge = arc === turn ? 1 : Math.sin(Math.PI * (i + 0.5) / segments);
      const inner = Math.max(0, radius - width * edge);
      this.vertex(a, inner, depth - bevel, tint, 0);
      this.vertex(a, radius, depth, tint, power * edge);
      this.vertex(b, radius, depth, tint, power * edge);
      this.vertex(a, inner, depth - bevel, tint, 0);
      this.vertex(b, radius, depth, tint, power * edge);
      this.vertex(b, inner, depth - bevel, tint, 0);
    }
  }

  /** Uneven strands peel off the wrist and spiral along the line of force.
   * Each strand has a narrow white center over a wider blue falloff. */
  private filaments(length: number, radius: number, twist: number, power: number) {
    for (let strand = 0; strand < 6; strand++) {
      const start = strand * turn / 6 + twist;
      let a = start, z = -0.22, r = 0.068;
      for (let step = 1; step <= 8; step++) {
        const t = step / 8;
        const b = start + t * 1.9 + 0.21 * Math.sin(13 * step + strand * 21);
        const end = -0.22 + (length + 0.22) * t;
        const next = 0.08 + radius * Math.sin(Math.PI * t) * (0.62 + 0.21 * Math.cos(strand * 7 + step * 9));
        const intensity = power * Math.sin(Math.PI * (t - 0.0625));
        for (let pass = 0; pass < 2; pass++) {
          const w = pass ? 0.046 : 0.19;
          const color = pass ? ice : cyan;
          const light = intensity * (pass ? 0.92 : 0.49);
          this.vertex(a - w, r, z, color, light);
          this.vertex(b - w, next, end, color, light);
          this.vertex(b + w, next, end, color, light);
          this.vertex(a - w, r, z, color, light);
          this.vertex(b + w, next, end, color, light);
          this.vertex(a + w, r, z, color, light);
        }
        a = b;
        r = next;
        z = end;
      }
    }
  }

  /** Follow the moving glove during windup. Freeze the origin at contact
   * so a retracting hand or a running player cannot drag the impact along. */
  aim(fist: THREE.Vector3, direction: THREE.Vector3, target?: THREE.Vector3) {
    this.mesh.position.copy(fist);
    this.hit = !!target;
    this.axis.copy(direction);
    this.distance = 0.38;
    if (target) {
      this.axis.subVectors(target, fist);
      this.distance = Math.max(0.18, this.axis.length());
      if (this.axis.dot(direction) < 0.1) {
        this.axis.copy(direction);
        this.distance = 0.18;
      }
    }
    this.mesh.quaternion.setFromUnitVectors(forward, this.axis.normalize());
  }

  update(phase: number, hand: number, superman = false) {
    this.count = 0;
    const rim = superman ? gold : cyan;
    const t = (phase - CONTACT_PHASE) / 0.58;
    if (t < 0) {
      const charge = phase / CONTACT_PHASE;
      const r = 0.105 + 0.09 * charge;
      this.filaments(0.13, r * 0.65, hand * charge * 2.6, charge);
      this.band(r, 0.11, 0, 0.16, rim, charge * 0.55, 0);
      this.band(r, 0.15, 0, -0.15, rim, charge * 0.55, 0);
    } else if (t < 1) {
      const spread = 1 - (1 - t) ** 3;
      const fade = 1 - t;
      const r = 0.24 + spread * (this.hit ? superman ? 2.79 : 1.56 : 0.54);
      const z = this.distance + t * (this.hit ? 0.68 : 1.55);
      const power = fade * (this.hit ? 1 : 0.55);
      this.filaments(z, 0.18 + spread * 0.38, hand * t * 5, power * fade);
      this.band(r, 0.16 + 0.25 * spread, z, 0.28, rim, power * 0.59, 0);
      this.band(r, 0.044, z, 0.055, ice, power * 0.83, 0);
      for (let i = 0; i < 3; i++) {
        this.band(r * 0.77, 0.1, z - 0.16, 0.15, rim, power, i * turn / 3 + hand * t * 2, 1.52);
      }
      if (this.hit) {
        // Deterministic radial splinters extend out of the impact plane.
        for (let i = 0; i < 30; i++) {
          const angle = i * 2.4;
          const end = r * (0.63 + (i * 13 % 23) / 24);
          const start = end * (0.12 + t * 0.87);
          const tint = i % 3 ? ice : gold;
          const dz = Math.sin(i * 13) * r * 0.48;
          this.vertex(angle - 0.038, start, z + dz * t, tint, power);
          this.vertex(angle + 0.038, start, z + dz * t, tint, power);
          this.vertex(angle, end, z + dz, tint, 0);
        }
      }
    }
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.setDrawRange(0, this.count);
    if (this.count) this.positions.needsUpdate = this.colors.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
