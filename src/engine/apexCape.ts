import * as THREE from 'three';
import type { ApexHeroRig } from './imageCharacterForge';

const { clamp, damp, smoothstep } = THREE.MathUtils;

export function createCapeMaterial(weave: THREE.Texture) {
  const mat = new THREE.MeshPhysicalMaterial({
    name: 'Apex woven mantle',
    color: 0x303c50, roughness: 0.81, sheen: 0.39, sheenRoughness: 0.7,
    sheenColor: 0x657c99, specularIntensity: 0.5,
    normalMap: weave, normalScale: new THREE.Vector2(0.18, 0.18), side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = shader => {
    const varying = '#include <common>\nvarying vec2 mantleUv;';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', varying)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nmantleUv = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', varying)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float x = abs(mantleUv.x - 0.5);
        float y = 1.0 - mantleUv.y;
        float edge = min(0.5 - x, (1.0 - y) * 1.8);
        float aa = clamp(fwidth(x) * 0.65, 0.001, 0.009);
        float hem = abs(edge - 0.027);
        float seam = min(hem, abs(edge - 0.05));
        float yoke = abs(y - 0.228 + x * 0.235);
        float panel = smoothstep(0.222, 0.23, y + x * 0.235);
        diffuseColor.rgb *= mix(1.52, 0.96, panel) * mix(0.42, 1.0, smoothstep(0.,0.055,edge));
        diffuseColor.rgb *= 0.62 + 0.38 * smoothstep(0., 0.033, abs(x - 0.34 + y * 0.08));
        float piping = 1.0 - smoothstep(0.001, 0.003 + aa, min(seam,yoke));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.121, 0.17), piping);
        // Split chevron in the reinforced back panel.
        float mark = max(abs(y - 0.089 - x * 0.57) - 0.009, x - 0.136);
        float cut = max(abs(y - 0.13 - x * 0.42) - 0.006, x - 0.067);
        float thread = 1.0 - smoothstep(-aa, aa, min(mark, cut));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22,0.32,0.43), thread);
        totalEmissiveRadiance += vec3(0.009,0.032,0.067) * thread;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor -= 0.38 * max(piping, thread);`);
  };
  return mat;
}

/** Cut the cloth around the shoulder line. The first folds hang in arcs between
 * the fastenings, then open into wider, irregular folds below the shoulder blades. */
export function createCapeGeometry(length: number, backDepth: number) {
  const geo = new THREE.PlaneGeometry(.8, length, 40, 40);
  const { position, uv } = geo.attributes;
  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const u = 2 * uv.getX(i) - 1, row = 1 - uv.getY(i);
    // Spend more of the grid on the short folds just below the collar.
    const t = row * (.48 + .52 * row);
    uv.setY(i, 1 - t);
    const edge = u * u;
    const collar = 1 - smoothstep(t, 0, .105);
    const drop = smoothstep(t, .055, .49);
    const width = .192 + .063 * (1 - collar) + .104 * t - .023 * Math.sin(t * Math.PI);
    const gather = t + .126 * edge * (1 - drop);
    const cowl = Math.sin(91 * gather + .7 * Math.sin(20 * gather)) *
      (1 - smoothstep(t, .068, .214)) * smoothstep(t, 0, .034) * (1 - .72 * edge);
    const phase = 10.7 * u + 1.28 * Math.sin(3 * u + 4 * t) - 1.7 * t;
    const folds = Math.cos(phase) + .35 * Math.sin(22 * u - 4 * t + 1.2 * Math.sin(phase));
    const depth = (.009 + .022 * drop + .009 * edge) * smoothstep(t, .052, .24);
    const hem = t * t * (.085 * edge + .011 * folds - .008 * u);
    const y = -length * t - (.006 + .051 * edge) * collar -
      .046 * (1 - edge) * (1 - drop) * smoothstep(t, 0, .14) + hem;
    const wrap = .066 * edge * edge * (1 - smoothstep(t, 0, .044));
    const z = wrap - backDepth * smoothstep(t, 0, .081) -
      .009 * cowl - depth * folds + (.022 + .061 * edge) * drop;
    position.setXYZ(i, width * u, y, z);
    const shade = 1 - .17 * Math.max(0, -cowl) - .19 * Math.max(0, -folds) * drop;
    colors.setXYZ(i, shade, shade, shade);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  return geo;
}

/** Integrate the direction of successive strips to preserve their length.
 * The hem has more inertia than the cloth pinned over the shoulders. */
export class ApexCape {
  private readonly neck = new THREE.Vector3();
  private readonly left = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private angles = new Float32Array(0);
  private rates = new Float32Array(0);
  private lateral = new Float32Array(0);
  private windTime = 0;

  update(hero: ApexHeroRig, dt: number, speed: number, vertical: number,
    turn: number, flight: number, punch: number, lookUp: number) {
    const { bones, modelPivot, capeMesh, capeBasePositions: base, capeLength } = hero;
    const { neckOffsetY, neckOffsetZ, neckRestZ } = capeMesh.userData;
    const attr = capeMesh.geometry.attributes.position;
    const rows = (capeMesh.geometry as THREE.PlaneGeometry).parameters.heightSegments + 1;
    const columns = attr.count / rows;
    if (this.angles.length !== rows) {
      this.angles = new Float32Array(rows);
      this.rates = new Float32Array(rows);
      this.lateral = new Float32Array(rows);
    }

    let reach = 0;
    if (bones.neck) {
      modelPivot.worldToLocal(bones.neck.bone.getWorldPosition(this.neck));
      capeMesh.position.set(this.neck.x, this.neck.y + neckOffsetY - flight * .046 - lookUp * .024,
        this.neck.z + neckOffsetZ - flight * .022);
      reach = Math.max(0, this.neck.z - neckRestZ);
    }
    const axis = this.left.set(1,0,0);
    if (bones.leftArm && bones.rightArm) {
      modelPivot.worldToLocal(bones.leftArm.bone.getWorldPosition(this.left));
      modelPivot.worldToLocal(bones.rightArm.bone.getWorldPosition(this.right));
      axis.sub(this.right).normalize();
      if (axis.x < 0) axis.negate();
    }

    const up = this.up.set(0,1,0).applyQuaternion(modelPivot.quaternion);
    const lean = clamp(Math.atan2(up.z, up.y), -.48, .55);
    const run = smoothstep(speed, .4, 4);
    const wind = .66 * run + .43 * smoothstep(speed, 4, 19);
    const fall = clamp(-vertical / 24, 0, 1);
    const lift = THREE.MathUtils.lerp(wind + .63 * fall + Math.abs(punch) * 1.4 - lean * .42,
      .02, flight);
    const sway = clamp(-turn * 1.18 + punch * .6, -.46, .46);
    const uv = capeMesh.geometry.attributes.uv;
    this.windTime += dt * (1.4 + run * 5 + flight * 3);
    let dy = 0, dz = 0, lastT = 0;
    for (let row = 0; row < rows; row++) {
      const t = 1 - uv.getY(row * columns);
      const step = capeLength * (t - lastT);
      lastT = t;
      const free = smoothstep(t, .035, .22);
      const shoulders = 1 - smoothstep(t, .07, .58);
      const wave = Math.sin(this.windTime - t * 6.8);
      const target = free * (lift * (1.12 - .24*t) + (.021 + .15*run) * t * wave);
      // Exact underdamped spring for this strip, stable through slow frames.
      const w = 27 - 19*t;
      const delta = this.angles[row] - target;
      const v = this.rates[row];
      const decay = Math.exp(-w * dt), sin = Math.sin(w * dt), cos = Math.cos(w * dt);
      const angle = target + decay * (delta * cos + (delta + v/w) * sin);
      this.rates[row] = decay * (v * cos - (v + 2*w*delta) * sin);
      this.angles[row] = angle;
      this.lateral[row] = damp(this.lateral[row], sway, 21 - t*16, dt);
      if (row) {
        dy += step * (1 - Math.cos(angle));
        dz -= step * Math.sin(angle);
      }
      const drift = (this.lateral[row] + wave * (.009 + .027 * run)) * t * t;
      const fit = .015 + .013 * (1 - smoothstep(t, .026, .1));
      // Carry the nape offset around with the chest. Taper the twist toward
      // the hips, leaving clearance on the side of the trailing elbow.
      const turnX = -(neckOffsetZ ?? 0) * axis.z * shoulders;
      const clearance = Math.min(.07, .031 * run + Math.abs(axis.z) * .065) *
        smoothstep(t, 0, .068) * (1 - smoothstep(t, .16, .36));
      const trail = dz - reach * free - fit * smoothstep(t, 0, .026) - lookUp * .03 * shoulders;
      for (let j = 0; j < columns; j++) {
        const i = row * columns + j;
        const u = j / (columns - 1) * 2 - 1;
        const side = base[3*i];
        const ripple = t*t * (.005 + .036 * run) * Math.sin(4.8*u - this.windTime*1.28 + 3*t);
        const x = side * (1 + (axis.x - 1)*shoulders + (.094*flight - .04*run)*free) + drift + turnX;
        const y = base[3*i+1] + dy + side * axis.y * shoulders + ripple * .53;
        const z = base[3*i+2] + trail + side * axis.z * shoulders + ripple - clearance * u*u;
        attr.setXYZ(i, x, y, z);
      }
    }
    attr.needsUpdate = true;
  }
}
