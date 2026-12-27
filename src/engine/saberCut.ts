import * as THREE from 'three';
import type { RealZombieRig } from './imageCharacterForge';
import { isTripoZombieRig } from './zombieForge';

/** Cut after skinning, so the two edges match even on a hunched or leaping rig.
 * Keep the clip plane in the original mesh space while the halves tumble. */
function cutMaterial(source: THREE.Material, plane: THREE.Vector4) {
  const m = source.clone();
  m.side = THREE.DoubleSide;
  m.customProgramCacheKey = () => source.customProgramCacheKey() + '-saber';
  m.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    shader.uniforms.cutPlane = {value: plane};
    shader.vertexShader = 'uniform vec4 cutPlane; varying float cutDistance;\n' +
      shader.vertexShader.replace('#include <project_vertex>', `
        cutDistance = dot(vec4(transformed, 1.), cutPlane);
        #include <project_vertex>`);
    shader.fragmentShader = 'varying float cutDistance;\n' + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', 'if (cutDistance < 0.) discard;')
      .replace('#include <opaque_fragment>', `
        outgoingLight += vec3(2.2, .35, 6.) * (1. - smoothstep(.003, .037, cutDistance));
        #include <opaque_fragment>`);
  };
  return m;
}

/** Both pieces borrow the original, stationary skeleton. Its world-to-mesh
 * transform must stay fixed when a piece moves relative to the skeleton. */
class CutSkin extends THREE.SkinnedMesh {
  constructor(private readonly original: THREE.SkinnedMesh, material: THREE.Material | THREE.Material[]) {
    super(original.geometry, material);
    this.skeleton = original.skeleton;
    this.bindMatrix.copy(original.bindMatrix);
  }

  override updateMatrixWorld(force?: boolean) {
    super.updateMatrixWorld(force);
    this.bindMatrixInverse.copy(this.original.bindMatrixInverse);
  }
}

export class SaberCut {
  private age = 0;
  private readonly materials: THREE.Material[] = [];
  private readonly pieces: { group: THREE.Group; start: THREE.Vector3; sign: number }[] = [];
  private readonly axis: THREE.Vector3;
  private readonly side: number;
  private readonly floor: number;
  readonly center: THREE.Vector3;

  constructor(private readonly rig: RealZombieRig, scene: THREE.Scene, fx: number, fz: number,
    index: number, private readonly reduced: boolean) {
    rig.root.updateWorldMatrix(true, true);
    const hips = isTripoZombieRig(rig) ? rig.tripo.bones.hips : rig.bones.hips?.bone;
    this.floor = rig.root.position.y;
    this.center = hips ? hips.getWorldPosition(new THREE.Vector3()) :
      rig.root.position.clone().add(new THREE.Vector3(0,.86,0));
    this.center.y += index === 1 ? -.035 : .065;
    this.side = index === 1 ? -1 : 1;
    this.axis = new THREE.Vector3(fz,0,-fx);
    const normal = this.axis.clone().multiplyScalar([.29,-.12,.74][index] ?? .29).setY(1).normalize();
    const plane = new THREE.Vector4(normal.x,normal.y,normal.z,-normal.dot(this.center));

    for (const sign of [1,-1]) {
      const group = new THREE.Group();
      const start = this.center.clone();
      start.y += sign * .33;
      group.position.copy(start);
      rig.bodyPivot.traverseVisible(source => {
        if (!(source instanceof THREE.Mesh)) return;
        const local = plane.clone().applyMatrix4(source.matrixWorld.clone().transpose()).multiplyScalar(sign);
        const part = (m: THREE.Material) => {
          const material = cutMaterial(m,local);
          this.materials.push(material);
          return material;
        };
        const mat = Array.isArray(source.material) ? source.material.map(part) : part(source.material);
        const mesh = source instanceof THREE.SkinnedMesh
          ? new CutSkin(source,mat) : new THREE.Mesh(source.geometry,mat);
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.matrix.makeTranslation(-start.x,-start.y,-start.z).multiply(source.matrixWorld);
        group.add(mesh);
      });
      scene.add(group);
      this.pieces.push({group,start,sign});
    }
    rig.bodyPivot.visible = false;
  }

  update(dt: number) {
    this.age += dt;
    const t = this.age;
    for (const {group,start,sign} of this.pieces) {
      const travel = Math.min(t,.54) * (this.reduced ? .4 : 1);
      const angle = sign * Math.min(1.53, travel * (sign > 0 ? 3.8 : 3.1));
      group.quaternion.setFromAxisAngle(this.axis,angle);
      group.position.copy(start).addScaledVector(this.axis,this.side * sign * travel * 1.38);
      const push = travel * (sign > 0 ? 2.3 : .8);
      group.position.x -= this.axis.z * push;
      group.position.z += this.axis.x * push;
      const bottom = this.floor + .16 + .28 * Math.cos(angle);
      const rise = sign > 0 ? 1.95 : -.45;
      group.position.y = Math.max(bottom,start.y + rise*travel - 9.8*t*t);
      group.scale.setScalar(1 - THREE.MathUtils.smoothstep(t,.64,.99));
    }
    return t < .99;
  }

  dispose() {
    for (const {group} of this.pieces) group.removeFromParent();
    for (const material of this.materials) material.dispose();
    this.rig.bodyPivot.visible = true;
  }
}
