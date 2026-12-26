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

/** Inertial response travels down the cape in rows. Integrate the tangent of each
 * strip so a gust lifts the hem instead of stretching the fabric through the ground. */
export class ApexCape {
  private readonly neck = new THREE.Vector3();
  private readonly angles = new Float32Array(27);
  private readonly lateral = new Float32Array(27);
  private windTime = 0;

  update(hero: ApexHeroRig, dt: number, speed: number, vertical: number,
    turn: number, flight: number, punch: number, lookUp: number) {
    const { bones, modelPivot, capeMesh, capeBasePositions: base, capeLength } = hero;
    const { neckOffsetY, neckOffsetZ, neckRestZ } = capeMesh.userData;
    let reach = 0;
    if (bones.neck) {
      bones.neck.bone.getWorldPosition(this.neck);
      modelPivot.worldToLocal(this.neck);
      const offY = THREE.MathUtils.lerp(neckOffsetY, 0.004, flight) - lookUp * 0.032;
      capeMesh.position.set(this.neck.x, this.neck.y + offY, this.neck.z + neckOffsetZ);
      reach = Math.max(0, this.neck.z - neckRestZ);
    }

    const fall = clamp(-vertical / 18, 0, 1);
    const running = smoothstep(speed, 0.35, 3.55);
    const drag = Math.min(1.08, running * 0.66 + speed * 0.026 + fall * 0.54 + Math.abs(punch) * 1.4);
    const lift = THREE.MathUtils.lerp(drag, 0.12, flight);
    const sway = clamp(-turn * 1.7 + punch, -0.52, 0.52);
    const attr = capeMesh.geometry.attributes.position;
    const step = capeLength / (this.angles.length - 1);
    const columns = attr.count / this.angles.length;
    this.windTime += dt * (2.15 + Math.min(6, speed * 0.59));
    let dy = 0, dz = 0;
    for (let row = 0; row < this.angles.length; row++) {
      const t = row / (this.angles.length - 1);
      const t2 = t * t;
      const wave = Math.sin(this.windTime - t * 5.2);
      const flex = smoothstep(t, 0, 0.22);
      const angle = lift * flex * (0.66 + 0.54 * t) + t * wave * (0.055 + 0.21 * running);
      this.angles[row] = damp(this.angles[row], angle, 24 - 16 * t, dt);
      this.lateral[row] = damp(this.lateral[row], sway, 16 - t * 10, dt);
      const theta = Math.max(this.angles[row], lift * 0.58 * flex);
      if (row > 0) {
        dy += step * (1 - Math.cos(theta));
        dz -= step * Math.sin(theta);
      }
      const trail = dz - reach * flex - (flight * 0.052 + lookUp * 0.036) * (1 - flex);
      const drift = (this.lateral[row] + wave * 0.032) * t2;
      for (let j = 0; j < columns; j++) {
        const u = j / (columns - 1);
        const i = row * columns + j;
        const fold = Math.sin(u * 30.6 + t * 1.8 + wave * t * 0.59) +
          0.38 * Math.sin(u * 49 - t * 3.8);
        const pleat = (0.044 + 0.028 * fold) * flex;
        const flutter = (0.013 + 0.038 * running) * t2 * Math.sin(u * 9 - this.windTime * 1.48);
        const x = base[i * 3] * (1 - 0.12 * running * t) + drift;
        const y = base[i * 3 + 1] + dy + flutter;
        const z = base[i * 3 + 2] + trail - pleat + flutter * 0.65;
        attr.setXYZ(i, x, y, z);
      }
    }
    attr.needsUpdate = true;
  }
}
