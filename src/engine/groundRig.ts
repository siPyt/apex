import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  calibrateHumanSkeleton, playerShadow, poseCalibratedBone, type PlayerRig,
} from './imageCharacterForge';
import { TECHNIQUES, type GroundPowers } from './groundPowers';

const { smoothstep, lerp, damp } = THREE.MathUtils;

/** A tapered, curved steel blade. The spine, bevel and cutting edge catch light separately. */
function forgeKatana() {
  const grip = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0xffc35d, metalness: .65, roughness: .29 });
  const cord = new THREE.MeshStandardMaterial({ color: 0x221735, roughness: .8 });
  const collar = (z: number, radius: number, length: number, material: THREE.Material) => {
    const part = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
    part.rotation.x = Math.PI / 2;
    part.position.z = z;
    grip.add(part);
  };
  collar(-.04, .022, .31, cord);
  collar(-.194, .024, .018, brass);
  collar(.112, .072, .016, brass);
  collar(.133, .024, .035, brass);

  const vertices: number[] = [], faces: number[] = [], colors: number[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const width = (1 - .26 * t) * (1 - smoothstep(t, .89, 1));
    for (const [x,y,c] of [[0,.022,.31],[.006,.004,.63],[0,-.024,1],[-.006,.004,.63]]) {
      vertices.push(x * width, .074 * t * t + y * width, .14 + .94 * t);
      colors.push(.77 * c, .91 * c, c);
    }
    if (!i) continue;
    for (let j = 0; j < 4; j++) {
      const a = (i - 1) * 4 + j, b = (i - 1) * 4 + (j + 1) % 4;
      faces.push(a,b,a+4, b,b+4,a+4);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const steel = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, metalness: .56, roughness: .21,
    emissive: 0x82eaff, emissiveIntensity: .18,
  });
  const blade = new THREE.Mesh(geometry, steel);
  blade.castShadow = true;
  grip.add(blade);
  grip.position.set(.018, -.064, .036);
  return { grip, steel };
}

/** Both GLBs are already skinned. The fitted bind poses differ from the avatar's T-pose. */
export class GroundRig implements PlayerRig {
  readonly root = new THREE.Group();
  readonly modelPivot = new THREE.Group();
  readonly contactShadow = playerShadow();
  readonly auraLight: THREE.PointLight;
  readonly bones;
  readonly heightMeters;
  readonly rightHand;
  readonly leftHand;
  private readonly hair;
  private readonly sword;
  private readonly handRotation = new THREE.Quaternion();
  private readonly angle = new THREE.Euler(0,0,0,'YXZ');
  private stride = 0;

  constructor(model: GLTF, readonly powers: GroundPowers) {
    const charlie = powers.character === 'charlie';
    this.heightMeters = charlie ? 1.778 : 3.2;
    this.bones = calibrateHumanSkeleton(model.scene);
    this.rightHand = this.bones.rightHand!.bone;
    this.leftHand = this.bones.leftHand!.bone;
    this.auraLight = new THREE.PointLight(charlie ? 0x4defff : 0xff173b, .22, 8, 1.8);
    this.auraLight.position.set(0, this.heightMeters * .68, .86);
    this.contactShadow.scale.setScalar(charlie ? .84 : 1.6);
    this.modelPivot.add(model.scene);
    this.root.add(this.modelPivot, this.auraLight, this.contactShadow);
    model.scene.traverse(obj => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.castShadow = obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });
    if (charlie) {
      this.hair = model.scene.getObjectByName('Ponytail');
      this.sword = forgeKatana();
      this.rightHand.add(this.sword.grip);
      const sash = new THREE.Mesh(new THREE.CylinderGeometry(.174,.192,.083,32),
        new THREE.MeshStandardMaterial({ color: 0x351d34, roughness: .79 }));
      sash.position.set(.002,.034,.018);
      sash.scale.z = .91;
      this.bones.hips!.bone.add(sash);
    }
  }

  // Fingers are sculpted into the gauntlets. Move the wrist as a unit for vehicle lifts.
  setHandOpen() {}
  setWristExtension(side: 'left' | 'right', angle: number) {
    poseCalibratedBone(side === 'left' ? this.bones.leftHand : this.bones.rightHand, angle);
  }

  animate(dt: number, time: number, speed: number, phase: number, bank: number, lifting: boolean) {
    const { move, age } = this.powers;
    const b = this.bones;
    const wind = move ? smoothstep(age, 0, TECHNIQUES[move].contacts[0]) : 0;
    const weight = move ? smoothstep(age, 0, .1) *
      (1 - smoothstep(age, TECHNIQUES[move].duration - .21, TECHNIQUES[move].duration)) : 0;
    this.stride = damp(this.stride, smoothstep(speed, .1, 5), 13, dt);
    const swing = this.stride * Math.cos(phase + .65);
    this.auraLight.intensity = damp(this.auraLight.intensity, .23 + weight * (1 + wind * 3), 17, dt);
    poseCalibratedBone(b.rightHand, 0);
    poseCalibratedBone(b.leftHand, 0);
    if (!this.sword) {
      const claw = move === 'Grasp' ? weight * Math.sin(wind * 1.65 + Math.max(0,age-.23)*5) : 0;
      const howl = move === 'Howl' ? weight : 0;
      const reach = .7 * claw - .24 * howl;
      const tremor = Math.sin(time * 5) * .044 + Math.sin(time * 33) * .022;
      poseCalibratedBone(b.rightArm, -reach + swing*.36 + tremor, -.56*howl);
      poseCalibratedBone(b.leftArm, -reach - swing*.36 - tremor, .56*howl);
      poseCalibratedBone(b.rightForeArm, -.29*claw + tremor, .12 * claw);
      poseCalibratedBone(b.leftForeArm, -.29*claw - tremor, -.12 * claw);
      b.neck!.bone.rotateX(.19*claw - .65*howl*wind);
      b.head!.bone.rotateZ(.12 * Math.sin(time*2.3) + tremor + .17*howl);
      b.chest!.bone.rotateY(.11 * swing);
      return;
    }

    // The hand crosses the centre line at each damage frame. Reverse for the return cut.
    let arc = -1;
    if (move === 'Katana') {
      for (const [i,t] of TECHNIQUES.Katana.contacts.entries()) {
        arc += (i === 1 ? -2 : 2) * smoothstep(age, t - .096, t + .096);
      }
    } else if (move === 'Breath') {
      arc = -1 + 2*smoothstep(age, .24, .52);
    }
    const ready = weight * (1 - Math.abs(arc));
    const twist = weight * arc;
    b.chest!.bone.rotateY(.53 * twist);
    b.spine!.bone.rotateY(.28 * twist);
    b.head!.bone.rotateY(-.46 * twist);
    b.spineLower!.bone.rotateX(.13*ready);
    poseCalibratedBone(b.rightArm, -.13 - .81 * weight + .23 * swing, -.11 + .12*twist);
    poseCalibratedBone(b.rightForeArm, -.13 - .35 * weight, .16 * ready);
    poseCalibratedBone(b.leftArm, -.14 * swing, .08 * weight, -.12 * twist);
    poseCalibratedBone(b.leftForeArm, .05 * swing);
    if (this.hair) {
      this.hair.rotation.set(.12*Math.sin(time*2.9) + this.stride*(.39 + .1*Math.sin(phase)),
        .17 * twist - bank * 1.3, .07*Math.sin(time*3.4));
    }
    const { grip, steel } = this.sword;
    grip.visible = !lifting;
    steel.emissiveIntensity = .19 + weight * 1.9;
    // Keep the edge clear of the legs and trail the blade behind during a sprint.
    const pitch = lerp(.56 - .39 * this.stride, .38*arc - .15, weight);
    const yaw = lerp(-.54 - 1.94 * this.stride, 1.23*arc, weight);
    this.rightHand.getWorldQuaternion(this.handRotation).invert();
    grip.quaternion.setFromEuler(this.angle.set(pitch, this.root.rotation.y + yaw, weight * 1.3))
      .premultiply(this.handRotation);
  }

  dispose() {
    this.modelPivot.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      if (part instanceof THREE.SkinnedMesh) part.skeleton.dispose();
      part.geometry.dispose();
      part.material.map?.dispose();
      part.material.dispose();
    });
    this.auraLight.dispose();
  }
}
