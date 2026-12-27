import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  calibrateHumanSkeleton, playerShadow, poseCalibratedBone, type PlayerRig,
} from './imageCharacterForge';
import { TECHNIQUES, katanaPose, tidePose, type GroundPowers } from './groundPowers';
import type { BuildingLeap } from './buildingLeap';

const { smoothstep, lerp, damp } = THREE.MathUtils;
const up = new THREE.Vector3(0,1,0);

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
  private readonly rifle;
  private readonly muzzle = new THREE.Object3D();
  private readonly sword;
  private readonly handRotation = new THREE.Quaternion();
  private readonly angle = new THREE.Euler(0,0,0,'YXZ');
  private stride = 0;

  constructor(model: GLTF, readonly powers: GroundPowers) {
    const charlie = powers.character === 'charlie';
    this.rifle = model.scene.getObjectByName('Rifle');
    // Mason is 110% of the 2.14 m upright brute, Ethan twice the 1.60 m street sprinter.
    this.heightMeters = charlie ? 1.778 : this.rifle ? 2.14 * 1.1 : 3.2;
    this.bones = calibrateHumanSkeleton(model.scene);
    this.rightHand = this.bones.rightHand!.bone;
    this.leftHand = this.bones.leftHand!.bone;
    this.auraLight = new THREE.PointLight(charlie ? 0x4defff : this.rifle ? 0xffad42 : 0xff173b, .22, 8, 1.8);
    this.auraLight.position.set(0, this.heightMeters * .68, .86);
    this.contactShadow.scale.setScalar(charlie ? .84 : 1.6);
    this.modelPivot.add(model.scene);
    if (this.rifle) {
      this.muzzle.position.set(.54, -.55, .12);
      this.rifle.add(this.muzzle);
    }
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
      const sash = new THREE.Mesh(new THREE.CylinderGeometry(.154,.181,.065,32),
        new THREE.MeshStandardMaterial({ color: 0x181531, roughness: .79 }));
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

  muzzlePosition() {
    return this.muzzle.getWorldPosition(new THREE.Vector3());
  }

  get blade() {
    return this.sword?.grip;
  }

  animate(dt: number, time: number, speed: number, phase: number, bank: number, lifting: boolean,
    aimPitch = 0, leap?: BuildingLeap) {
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
    if (this.rifle) {
      const kick = move ? Math.max(0, 1 - Math.abs(age - TECHNIQUES[move].contacts[0]) * 16) : 0;
      const raise = lifting ? 0 : 1 - this.stride * (move ? 0 : .38);
      this.rifle.rotation.set(0, -1.03 * raise, (.79 - aimPitch*.52 + kick*.085)*raise, 'YZX');
      b.spine!.bone.rotateY(-.27 * raise);
      b.chest!.bone.rotateY(-.11 * raise);
      b.head!.bone.rotateY(.38 * raise);
      b.chest!.bone.rotateX(-.07 * kick);
      poseCalibratedBone(b.leftArm, -.25*raise);
      poseCalibratedBone(b.rightArm, -.1*raise);
      return;
    }
    if (!this.sword) {
      const tremor = Math.sin(time * 5) * .044 + Math.sin(time * 33) * .022;
      poseCalibratedBone(b.rightArm, swing*.36 + tremor);
      poseCalibratedBone(b.leftArm, -swing*.36 - tremor);
      poseCalibratedBone(b.rightForeArm, tremor);
      poseCalibratedBone(b.leftForeArm, -tremor);
      if (move === 'Claws' || move === 'Frenzy') {
        const hits = TECHNIQUES[move].contacts;
        for (let i=0; i<hits.length; i++) {
          const finish = i === 6;
          const t = (age-hits[i]) / (move === 'Claws' || finish ? .22 : .15);
          if (Math.abs(t) >= 1) continue;
          const reach = Math.cos(t * Math.PI/2);
          const side = this.powers.hand * (i%2 ? -1 : 1);
          const rotation = Math.sin(t*Math.PI)*side;
          if (!finish) b.chest!.bone.rotateY(.74*rotation);
          b.spine!.bone.rotateX(reach*(finish ? .67 : .2));
          for (const s of [-1,1]) {
            if (s !== side && !finish) continue;
            const arm = s > 0 ? b.rightArm : b.leftArm;
            const forearm = s > 0 ? b.rightForeArm : b.leftForeArm;
            poseCalibratedBone(arm, -reach*(finish ? 2.2 - t*2 : 1.17),
              -.33*reach*s, .91*rotation);
            poseCalibratedBone(forearm, -.32*reach, .18*s*reach, .25*rotation);
          }
        }
        b.head!.bone.rotateX(.14*weight);
      } else if (leap?.phase === 'wall' || leap?.phase === 'leap') {
        const attached = leap.phase === 'wall';
        const stroke = leap.climbing ? Math.sin(time*12) : .24;
        const stretch = attached ? 2.48 : 1.52 + .61*Math.sin(leap.progress*Math.PI);
        poseCalibratedBone(b.rightArm, -stretch + .34*stroke, -.18);
        poseCalibratedBone(b.leftArm, -stretch - .34*stroke, .18);
        poseCalibratedBone(b.rightForeArm, .26);
        poseCalibratedBone(b.leftForeArm, .26);
        poseCalibratedBone(b.rightUpLeg, -.64 - stroke*.41);
        poseCalibratedBone(b.leftUpLeg, -.64 + stroke*.41);
        poseCalibratedBone(b.rightLeg, .94 - stroke*.45);
        poseCalibratedBone(b.leftLeg, .94 + stroke*.45);
        b.spine!.bone.rotateX(attached ? .05 : .41);
        b.head!.bone.rotateX(-.31);
      }
      b.head!.bone.rotateZ(.12 * Math.sin(time*2.3) + tremor);
      b.chest!.bone.rotateY(.11 * swing);
      return;
    }

    // The hand crosses the centre line at each damage frame. Reverse for the return cut.
    const combo = move === 'Katana' ? katanaPose(age) : undefined;
    const arc = combo?.arc ?? (-1 + 2*smoothstep(age, .24, .52));
    const tide = move === 'Breath' ? tidePose(age) : undefined;
    const ready = weight * (1 - Math.abs(arc));
    const twist = tide ? .54*(tide.land-tide.load) : weight * arc;
    if (combo) {
      const { drive, low, spring, land } = combo;
      const sink = .6*drive + low + .72*land;
      this.modelPivot.position.z += .3*drive + .18*low + .47*spring + .23*land;
      this.modelPivot.position.y += .29*spring - .20*sink;
      this.modelPivot.position.x += .13*(drive - low);
      b.hips!.bone.rotateY(.31*twist);
      b.leftUpLeg!.bone.rotateX(-.87*drive - .39*low - 1.19*spring - .51*land);
      b.leftLeg!.bone.rotateX(.88*drive + .86*low + 1.2*spring + .92*land);
      b.leftFoot!.bone.rotateX(-.44*(low+land) + .38*spring);
      b.rightUpLeg!.bone.rotateX(-.77*low + .23*spring - .65*land);
      b.rightLeg!.bone.rotateX(.6*drive + 1.4*low + .58*spring + .82*land);
      b.rightFoot!.bone.rotateX(.21*drive - .65*low + .48*spring);
      b.spineLower!.bone.rotateX(.26*drive + .19*low - .18*spring);
      b.chest!.bone.rotateZ(.19*drive - .23*low + .21*spring);
    }
    if (tide) {
      const { angle, lift, load, land, extension, turn } = tide;
      // Turn the visual body independently of the aim, collision capsule and camera.
      // The supporting leg pushes off first. The trailing knee folds during the turn.
      this.modelPivot.rotateOnWorldAxis(up, angle);
      this.modelPivot.position.y += lift;
      this.modelPivot.position.z += .27*extension - .08*load;
      this.modelPivot.position.x += .14*Math.sin(angle);
      const tuck = Math.sin(turn * Math.PI);
      const brace = land + load;
      b.leftUpLeg!.bone.rotateX(-.64*brace - .93*tuck);
      b.leftLeg!.bone.rotateX(1.05*brace + 1.36*tuck);
      b.leftFoot!.bone.rotateX(-.42*brace + .44*tuck);
      b.rightUpLeg!.bone.rotateX(-.56*brace + .24*tuck);
      b.rightLeg!.bone.rotateX(1.09*brace + .38*tuck);
      b.rightFoot!.bone.rotateX(-.54*brace + .57*tuck);
      b.spine!.bone.rotateX(.25*brace + .12*tuck);
      b.chest!.bone.rotateZ(.21*tuck);
      b.head!.bone.rotateY(.52*extension);
    }
    b.chest!.bone.rotateY(.53 * twist);
    b.spine!.bone.rotateY(.28 * twist);
    b.head!.bone.rotateY(-.46 * twist);
    b.spineLower!.bone.rotateX(.13*ready);
    poseCalibratedBone(b.rightArm, -.13 - .81 * weight + .23 * swing, -.11 + .12*twist);
    poseCalibratedBone(b.rightForeArm, -.13 - .35 * weight, .16 * ready);
    poseCalibratedBone(b.leftArm, -.14 * swing + .47*ready, .31 * weight, -.12 * twist);
    poseCalibratedBone(b.leftForeArm, .05 * swing);
    if (tide) {
      const reach = tide.extension;
      poseCalibratedBone(b.rightArm, -.28 - .65*reach, -1.01*reach + .45*tide.load);
      poseCalibratedBone(b.rightForeArm, -.66*tide.load + .12*reach);
      poseCalibratedBone(b.leftArm, -.45*tide.load + .59*reach, .48*reach);
    }
    if (this.hair) {
      this.hair.rotation.set(.12*Math.sin(time*2.9) + this.stride*(.39 + .1*Math.sin(phase)),
        .17 * twist - bank * 1.3 - .94*(tide?.extension ?? 0), .07*Math.sin(time*3.4));
    }
    const { grip, steel } = this.sword;
    grip.visible = !lifting;
    steel.emissiveIntensity = .19 + weight * 1.9;
    // Keep the edge clear of the legs and trail the blade behind during a sprint.
    const pitch = lerp(.56 - .39 * this.stride,
      tide ? .45*Math.cos(tide.turn*Math.PI*2) : combo?.pitch ?? 0, weight);
    const yaw = lerp(-.54 - 1.94 * this.stride, tide ? -1.31 : 1.23*arc, weight)
      + (tide?.angle ?? 0);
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
