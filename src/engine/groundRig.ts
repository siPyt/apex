import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  APEX_HEIGHT_METERS, calibrateHumanSkeleton, playerShadow, poseCalibratedBone, type PlayerRig,
} from './imageCharacterForge';
import { TECHNIQUES, footballPose, katanaPose, tidePose, type GroundPowers } from './groundPowers';
import type { BuildingLeap } from './buildingLeap';
import { footballJersey } from './fighterUniforms';
import { forgeSaber, saberExtension } from './violetSaber';
import { EthanMotion } from './ethanMotion';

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

/** Each fighter has a fitted bind pose that differs from the avatar's T-pose. */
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
  private readonly saber?: ReturnType<typeof forgeSaber>;
  private extension = 0;
  private readonly monster?: EthanMotion;
  private readonly handRotation = new THREE.Quaternion();
  private readonly angle = new THREE.Euler(0,0,0,'YXZ');
  private readonly pivotOffset = new THREE.Vector3();
  private stride = 0;

  constructor(model: GLTF, readonly powers: GroundPowers) {
    const charlie = powers.character === 'charlie';
    this.rifle = model.scene.getObjectByName('Rifle');
    const nolyn = powers.character === 'nolyn';
    this.heightMeters = charlie ? 1.778 : this.rifle ? APEX_HEIGHT_METERS : nolyn ? 1.96 : 3.2;
    if (this.rifle) {
      // Fit the complete bind pose, including the helmet and rifle, before solving foot placement.
      const bounds = new THREE.Box3().setFromObject(model.scene);
      model.scene.scale.multiplyScalar(this.heightMeters / (bounds.max.y - bounds.min.y));
    }
    this.bones = calibrateHumanSkeleton(model.scene);
    this.rightHand = this.bones.rightHand!.bone;
    this.leftHand = this.bones.leftHand!.bone;
    this.auraLight = new THREE.PointLight(charlie ? 0x4defff : this.rifle ? 0xffad42 : 0xff173b, .22, 8, 1.8);
    this.auraLight.position.set(0, this.heightMeters * .68, .86);
    this.contactShadow.scale.setScalar(charlie ? .84 : this.rifle || nolyn ? 1 : 1.6);
    this.modelPivot.add(model.scene);
    if (this.rifle) {
      this.muzzle.position.set(.54, -.55, .12);
      this.rifle.add(this.muzzle);
    }
    this.root.add(this.modelPivot, this.auraLight, this.contactShadow);
    model.scene.traverse(obj => {
      if (obj instanceof THREE.SkinnedMesh) {
        if (nolyn) footballJersey(obj.material);
        obj.castShadow = obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });
    if (powers.character === 'ethan') this.monster = new EthanMotion(this.root,this.bones);
    if (nolyn) {
      this.saber = forgeSaber();
      this.rightHand.add(this.saber.grip);
      this.auraLight.color.setHex(0xa635ff);
      this.auraLight.distance = 2.4;
      this.auraLight.position.set(0,0,.56);
      this.saber.emitter.add(this.auraLight);
    }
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
    return this.saber?.emitter ?? this.sword?.grip;
  }

  /** Rotate around the hips to keep the feet from swinging the torso off course. */
  private spin(angle: number, bank: number, pitch: number) {
    const pivot = this.modelPivot;
    pivot.position.add(this.pivotOffset.set(0,.94,0).applyQuaternion(pivot.quaternion));
    pivot.rotateOnWorldAxis(up, angle);
    pivot.rotateZ(bank);
    pivot.rotateX(pitch);
    pivot.position.sub(this.pivotOffset.set(0,.94,0).applyQuaternion(pivot.quaternion));
  }

  animate(dt: number, time: number, speed: number, phase: number, bank: number, lifting: boolean,
    aimPitch = 0, leap?: BuildingLeap, dive = 0) {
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
      const kick = move ? Math.max(0, 1 - Math.abs(age - TECHNIQUES[move].contacts[0]) *
        (move === 'MG' ? 36 : 16)) : 0;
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
    if (this.saber) {
      const {grip,emitter} = this.saber;
      grip.visible = !lifting;
      this.extension = lifting ? 0 : saberExtension(this.extension,move === 'Saber' || move === 'Blitz',dt);
      emitter.visible = this.extension > 0;
      emitter.scale.z = Math.max(.001,smoothstep(this.extension,0,1));
      this.auraLight.intensity *= this.extension;
      if (lifting) return;
      if (move === 'Push') {
        const release = smoothstep(age,.085,.18) - smoothstep(age,.26,.66);
        const draw = smoothstep(age,0,.09)-smoothstep(age,.09,.18);
        this.spin(.32*draw-.36*release,0,.18*release);
        this.modelPivot.position.y -= .12*draw+.06*release;
        b.spine!.bone.rotateY(.2*draw-.29*release);
        b.head!.bone.rotateY(.57*release-.43*draw);
        poseCalibratedBone(b.leftArm,-.25-.45*draw-1.53*release,.21*weight);
        poseCalibratedBone(b.leftForeArm,-.46-1.19*draw+.36*release);
        poseCalibratedBone(b.leftHand,-.79*release);
        poseCalibratedBone(b.rightArm,-.26 + .57*release,-.21);
        poseCalibratedBone(b.rightForeArm,-.48-.74*draw);
        grip.rotation.set(-.37,0,0);
        return;
      }
      const blitz = move === 'Blitz';
      const step = footballPose(move ? age : 0,blitz);
      const {load,drive,turn,pivot,low,spring,land,arc} = step;
      const side = this.powers.hand;
      const rotation = side*turn*2*Math.PI;
      const twist = side*(.56*arc*weight - .32*load + .26*drive - .37*low);
      const reach = weight * (1 - Math.abs(arc));
      const lean = .28*load + (blitz ? .59 : .26)*drive + .33*low - .17*spring + .36*land;
      const roll = side*(.34*pivot-.24*low-.32*spring+.21*drive);
      this.spin(rotation+twist,roll,lean);
      this.modelPivot.position.y += step.lift;
      this.modelPivot.position.z += .17*drive + .21*reach - .12*load;
      const stride = this.stride*(1-weight);
      const pump = swing*(1-weight);
      b.hips!.bone.rotateY(.19*twist);
      b.spineLower!.bone.rotateX(.13 + .14*stride + .19*load);
      b.chest!.bone.rotateY(twist*.49+.19*pump);
      b.head!.bone.rotateY(-twist*.86 + side*.46*pivot);
      b.head!.bone.rotateX(-.13-.65*lean);
      for (const s of [-1,1]) {
        const right = s>0;
        const lead = s === side;
        if (right) {
          const overhead = blitz ? .83*spring : 1.46*spring*(1-smoothstep(age,.684,.803));
          poseCalibratedBone(b.rightArm, -.26 + pump*.56 - .71*weight - .64*reach
            - overhead + .37*low - .29*load,
            -.21 - .86*pivot + .36*twist, -.38*twist);
          poseCalibratedBone(b.rightForeArm, -.48 - .45*stride - .62*load - .29*weight + .63*reach);
        } else {
          poseCalibratedBone(b.leftArm, -.25 - pump*.83 + .74*reach - .91*load - .33*low,
            .16+.34*drive+.74*spring+.45*pivot);
          poseCalibratedBone(b.leftForeArm, -.46-.82*stride-.74*drive-.65*load);
        }
        const bend = .67*load + .82*land + (lead ? .9*drive + .36*low : .26*drive + .98*low);
        const thigh = (right ? b.rightUpLeg : b.leftUpLeg)!.bone;
        thigh.rotateX(-bend + (lead ? .57*spring - .61*pivot : -1.36*spring + .38*pivot));
        thigh.rotateZ(-s*(.29*low+.31*pivot+.16*spring));
        (right ? b.rightLeg : b.leftLeg)!.bone.rotateX(1.38*bend + .89*pivot + (lead ? .91 : 1.49)*spring);
        (right ? b.rightFoot : b.leftFoot)!.bone.rotateX(-.44*bend+.52*spring+.37*pivot);
      }
      // Include the complete pivot in the weapon's world orientation, so
      // the hand never spins independently of the blade.
      const pitch = lerp(-.77 + .95*this.stride, step.pitch, weight);
      const yaw = rotation + lerp(-.74 - 1.64*this.stride, side * (blitz ? 1.12 : 1.35)*arc, weight);
      this.rightHand.getWorldQuaternion(this.handRotation).invert();
      grip.quaternion.setFromEuler(this.angle.set(pitch, this.root.rotation.y+yaw, 0))
        .premultiply(this.handRotation);
      return;
    }
    if (!this.sword) {
      this.monster?.animate(this.modelPivot,this.powers,dt,time,this.stride,swing,leap,dive);
      return;
    }

    // The hand crosses the centre line at each damage frame. Reverse for the return cut.
    const combo = this.powers.slicing ? katanaPose(age,move==='Flurry') : undefined;
    const tide = move === 'Breath' ? tidePose(age) : undefined;
    const arc = combo?.arc ?? tide?.arc ?? 0;
    const ready = weight * (1 - Math.abs(arc));
    const twist = tide ? .54*(tide.land-tide.load) + .48*weight*arc : weight * arc;
    if (combo) {
      const { drive, low, spring, land, pivot, angle, sign } = combo;
      this.spin(angle, sign*(.37*pivot - .38*spring), .25*drive + .34*low - .21*spring + .29*land);
      this.modelPivot.position.z += .12*drive + .08*low + .21*spring + .14*land;
      this.modelPivot.position.y += combo.lift;
      this.modelPivot.position.x += sign*(.31*(drive - low) + .13*spring);
      b.hips!.bone.rotateY(.31*twist);
      b.leftUpLeg!.bone.rotateX(-1.22*drive - .76*low - 1.54*spring - .74*land);
      b.leftUpLeg!.bone.rotateZ(.48*low + .28*spring);
      b.leftLeg!.bone.rotateX(1.18*drive + 1.2*low + 1.65*spring + 1.25*land);
      b.leftFoot!.bone.rotateX(-.47*(low+land) + .61*spring);
      b.rightUpLeg!.bone.rotateX(.34*drive - .93*low + .45*spring - .76*land);
      b.rightUpLeg!.bone.rotateZ(-.52*pivot - .31*land);
      b.rightLeg!.bone.rotateX(.41*drive + 1.54*low + .9*spring + 1.11*land);
      b.rightFoot!.bone.rotateX(.21*drive - .65*low + .48*spring);
      b.spineLower!.bone.rotateX(.26*drive + .19*low - .18*spring);
      b.chest!.bone.rotateZ(.19*drive - .23*low + .21*spring);
    }
    if (tide) {
      const { angle, lift, load, land, extension, turn, leap } = tide;
      this.spin(angle, -.72*leap*Math.cos(turn*Math.PI) + .22*land,
        .38*load + .22*leap + .47*tide.dive + .41*land);
      this.modelPivot.position.y += lift;
      this.modelPivot.position.z += .42*extension - .18*load;
      this.modelPivot.position.x += .36*Math.sin(angle);
      const tuck = Math.abs(Math.sin(turn * Math.PI));
      const brace = land + load;
      b.leftUpLeg!.bone.rotateX(-.89*brace - 1.38*tuck);
      b.leftUpLeg!.bone.rotateZ(.49*tuck);
      b.leftLeg!.bone.rotateX(1.33*brace + 1.66*tuck);
      b.leftFoot!.bone.rotateX(-.42*brace + .44*tuck);
      b.rightUpLeg!.bone.rotateX(-.78*brace + .49*tuck - 1.02*tide.dive);
      b.rightUpLeg!.bone.rotateZ(-.62*tuck - .28*brace);
      b.rightLeg!.bone.rotateX(1.38*brace + .49*tuck + .87*tide.dive);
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
    if (combo) {
      const { drive, low, spring, pivot } = combo;
      poseCalibratedBone(b.rightArm, -.13 - .94*drive - .69*low - 1.38*spring - .48*ready - .93*combo.land,
        -.61*pivot + .32*twist, -.47*twist);
      poseCalibratedBone(b.rightForeArm, -.13 - .76*pivot - .45*spring, .3*ready);
      poseCalibratedBone(b.leftArm, .67*drive - .52*low + .52*spring, .67*pivot + .48*spring);
      poseCalibratedBone(b.leftForeArm, -.56*low - .77*drive);
    }
    if (tide) {
      const reach = tide.extension;
      poseCalibratedBone(b.rightArm, -.28 - .54*reach - .58*ready - .62*tide.dive,
        -.77*reach + .45*tide.load + .35*twist, -.53*twist);
      poseCalibratedBone(b.rightForeArm, -.66*tide.load - .48*reach + .51*ready);
      poseCalibratedBone(b.leftArm, -.45*tide.load + .59*reach - .48*twist, .48*reach+.29*ready);
    }
    if (this.hair) {
      this.hair.rotation.set(.12*Math.sin(time*2.9) + this.stride*(.39 + .1*Math.sin(phase)),
        .17 * twist - bank * 1.3 - .94*(tide?.extension ?? 0) + .88*(combo?.pivot ?? 0),
        .07*Math.sin(time*3.4) - .37*(tide?.leap ?? 0));
    }
    const { grip, steel } = this.sword;
    grip.visible = !lifting;
    steel.emissiveIntensity = .19 + weight * 1.9;
    // Keep the edge clear of the legs and trail the blade behind during a sprint.
    const pitch = lerp(.56 - .39 * this.stride,
      tide?.pitch ?? combo?.pitch ?? 0, weight);
    const yaw = lerp(-.54 - 1.94 * this.stride, tide ? -.92+1.05*arc : 1.23*arc, weight)
      + (tide?.angle ?? combo?.angle ?? 0);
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
