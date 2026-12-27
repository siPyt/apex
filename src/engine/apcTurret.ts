import * as THREE from 'three';

/** Mason's remote weapon station sits on the existing hatch. The pivot is
 * above the light bar so the barrel can rotate independently of steering. */
export class ApcTurret {
  readonly pivot = new THREE.Group();
  private readonly slide = new THREE.Group();
  private readonly muzzle = new THREE.Object3D();
  private readonly steel = new THREE.MeshStandardMaterial({ color: 0x374351, metalness:.61, roughness:.47 });
  private readonly dark = new THREE.MeshStandardMaterial({ color: 0x151b22, metalness:.37, roughness:.65 });
  private readonly lens = new THREE.MeshBasicMaterial({color:0xffbf55});
  private readonly flash = new THREE.Mesh(new THREE.OctahedronGeometry(.14),this.lens);
  private readonly target = new THREE.Vector3();

  constructor(hatch: THREE.Object3D) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(.23,.32,.44,12),this.steel);
    base.position.y = .32;
    this.pivot.position.y = .61;
    hatch.add(base,this.pivot);
    const block = (parent: THREE.Group, x: number, y: number, z: number,
      width: number, height: number, length: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width,height,length),material);
      mesh.position.set(x,y,z);
      mesh.castShadow = true;
      parent.add(mesh);
    };
    for (const s of [-1,1]) block(this.pivot,.25*s,-.035,.01,.095,.42,.56,this.steel);
    block(this.pivot,-.44,0,-.1,.27,.35,.47,this.dark);
    block(this.pivot,.35,.1,.11,.13,.15,.34,this.dark);
    block(this.pivot,.35,.1,.29,.09,.09,.02,this.lens);
    this.pivot.add(this.slide);
    block(this.slide,0,0,0,.33,.32,.94,this.dark);
    for (const [z,r,len] of [[.79,.093,.7],[1.37,.052,.68],[1.72,.083,.24]]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,12),this.steel);
      tube.rotation.x = Math.PI/2;
      tube.position.z = z;
      this.slide.add(tube);
    }
    this.muzzle.position.z = 1.86;
    this.slide.add(this.muzzle);
    this.flash.position.z = .15;
    this.flash.visible = false;
    this.muzzle.add(this.flash);
    this.base = base;
  }

  private readonly base: THREE.Mesh;

  update(camera: THREE.Camera, dt: number) {
    this.slide.position.z = THREE.MathUtils.damp(this.slide.position.z,0,38,dt);
    this.flash.visible = false;
    camera.getWorldDirection(this.target).multiplyScalar(70).add(camera.position);
    this.pivot.lookAt(this.target);
  }

  fireAt(end: THREE.Vector3, reduced: boolean) {
    this.pivot.lookAt(end);
    this.slide.position.z = -.09;
    this.flash.visible = !reduced;
    this.flash.scale.set(.83,.83,2.45);
    return this.muzzle.getWorldPosition(new THREE.Vector3());
  }

  dispose() {
    this.base.removeFromParent();
    this.base.geometry.dispose();
    this.pivot.removeFromParent();
    this.pivot.traverse(o=>{ if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.dark.dispose();
    this.steel.dispose();
    this.lens.dispose();
  }
}
