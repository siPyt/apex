import * as THREE from 'three';

export const FREEZE_TIME = 4;
export const FREEZE_REACH = 20;
export const HEAT_REACH = 96;

export function insideBreath(x: number,y: number,z: number,aim: THREE.Vector3) {
  const distance = Math.hypot(x,y,z);
  return distance <= FREEZE_REACH && (distance<1.9 || aim.x*x+aim.y*y+aim.z*z > distance*.85);
}

type Iced = {x:number; y:number; z:number; hp:number; frozenUntil?:number};
const up = new THREE.Vector3(0,1,0);

/** Two converging beams and ice particles. Attach the emitters in the bind
 * pose so neck turns, flight roll and jumps all carry the eyes with them. */
export class SuperEffects {
  readonly root = new THREE.Group();
  private readonly beams = new THREE.Group();
  private readonly eyes: THREE.Object3D[] = [];
  private readonly mouth = new THREE.Object3D();
  private readonly aimPoint = new THREE.Vector3();
  private readonly blastDirection = new THREE.Vector3();
  private readonly mist = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshBasicMaterial({color:0xc0f3ff,transparent:true,opacity:.42,depthWrite:false}),108);
  private readonly ice = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({color:0x6ce5ff,roughness:.23,transparent:true,
      opacity:.58,flatShading:true,depthWrite:false}),256);
  private readonly frozen = new Set<Iced>();
  private readonly temp = new THREE.Object3D();
  private readonly origin = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private heatTime = 0;
  private frostTime = 0;

  constructor(body: THREE.Group, head: THREE.Object3D) {
    body.updateMatrixWorld(true);
    const pin = (x:number,y:number,z:number) => {
      const pos = body.localToWorld(new THREE.Vector3(x,y,z));
      return head.worldToLocal(pos);
    };
    this.mouth.position.copy(pin(0,1.68,.135));
    head.add(this.mouth);
    for (const side of [-1,1]) {
      const eye = new THREE.Object3D();
      eye.position.copy(pin(.034*side,1.748,.128));
      head.add(eye);
      this.eyes.push(eye);
      const beam = new THREE.Group();
      for (const [radius,color,opacity] of [[.012,0xfff3d2,1],[.031,0xff3008,.88],[.074,0xff1900,.19]]) {
        const geo = new THREE.CylinderGeometry(radius*1.36,radius,1,8,1,true).translate(0,.5,0);
        beam.add(new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
          color,transparent:true,opacity,depthWrite:false,toneMapped:false,
          blending:opacity<.5?THREE.AdditiveBlending:THREE.NormalBlending,
        })));
      }
      this.beams.add(beam);
    }
    this.ice.frustumCulled = this.mist.frustumCulled = false;
    this.ice.visible = this.mist.visible = this.beams.visible = false;
    this.root.add(this.beams,this.ice,this.mist);
  }

  eyeOrigin() {
    return this.eyes[0].getWorldPosition(new THREE.Vector3())
      .lerp(this.eyes[1].getWorldPosition(this.origin),.5);
  }

  heat(end:THREE.Vector3) {
    this.heatTime = .105;
    this.aimPoint.copy(end);
  }

  breathe(aim: THREE.Vector3) {
    this.blastDirection.copy(aim);
    this.frostTime = .73;
  }

  freeze(z:Iced, now:number) {
    z.frozenUntil = now + FREEZE_TIME;
    this.frozen.add(z);
  }

  update(dt:number,now:number) {
    this.beams.visible = this.heatTime>0;
    if (this.beams.visible) {
      this.heatTime -= dt;
      this.eyes.forEach((eye,i)=>{
        const beam = this.beams.children[i];
        eye.getWorldPosition(beam.position);
        this.dir.subVectors(this.aimPoint,beam.position);
        beam.scale.y = this.dir.length();
        beam.quaternion.setFromUnitVectors(up,this.dir.normalize());
      });
    }
    this.mist.visible = this.frostTime>0;
    const v = this.temp;
    if (this.mist.visible) {
      const t = 1-this.frostTime/.73;
      this.frostTime-=dt;
      this.mouth.getWorldPosition(this.origin);
      this.mist.material.opacity = .47*(1-t);
      this.mist.position.copy(this.origin);
      this.mist.quaternion.setFromUnitVectors(up,this.blastDirection);
      for(let i=0;i<this.mist.count;i++){
        const u = Math.max(0,(t-(i%17)*.018)*1.5);
        const a = i*2.4+u*3, r = u*(1+i%7)*.68;
        v.position.set(r*Math.sin(a),u*FREEZE_REACH,r*Math.cos(a));
        v.scale.setScalar(u>0 ? (.08+.49*u)*(1-(i%4)*.17) : 0);
        v.rotation.set(i,u*4,i*3);
        v.updateMatrix();
        this.mist.setMatrixAt(i,v.matrix);
      }
      this.mist.instanceMatrix.needsUpdate=true;
    }
    let count=0;
    for(const z of this.frozen){
      if(z.hp<=0 || (z.frozenUntil??0)<=now) {
        this.frozen.delete(z);
        continue;
      }
      if(count>=this.ice.instanceMatrix.count) continue;
      v.position.set(z.x,z.y+.94,z.z);
      v.scale.set(.79,1.31,.72);
      v.rotation.set(0,z.x,0);
      v.updateMatrix();
      this.ice.setMatrixAt(count++,v.matrix);
    }
    this.ice.visible = count>0;
    this.ice.count = count;
    if(count) this.ice.instanceMatrix.needsUpdate=true;
  }

  dispose() {
    this.mouth.removeFromParent();
    this.eyes.forEach(o=>o.removeFromParent());
    this.root.removeFromParent();
    this.root.traverse(o=>{
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); }
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.frozen.clear();
  }
}
