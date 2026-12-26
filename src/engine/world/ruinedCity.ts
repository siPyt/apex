import * as THREE from 'three';
import type { ViceCityEnvironment } from '../viceCityWorld';
import { HORDE_SPAWN_CONFIGS } from './worldLayout';
import type { BuildingSite } from './buildingAccess';

// Fractures follow the actual wall in world space, including upper setbacks.
// Preserve the existing glass, shadow and day/night shader hooks.
export function scorchFacade(material: THREE.Material, damageMap?: THREE.DataTexture) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (damageMap ? '-district-damage' : '-scorched');
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    const varying = 'varying vec3 damagePoint;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 hitPos = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        hitPos = instanceMatrix * hitPos;
      #endif
      damagePoint = (modelMatrix * hitPos).xyz;
    `);
    if (damageMap) shader.uniforms.districtDamage = { value: damageMap };
    const sampler = damageMap ? 'uniform sampler2D districtDamage;\n' : '';
    const severity = damageMap
      ? 'texture2D(districtDamage, .5 + sign(damagePoint.xz) * sqrt(abs(damagePoint.xz)) * .005).r'
      : '1.';
    shader.fragmentShader = sampler + varying + noise + shader.fragmentShader.replace('#include <opaque_fragment>', `
      {
        float damageLevel = ${severity};
        if (damageLevel > 0.) {
          vec3 pristine = outgoingLight;
          vec2 wallUV = vec2(damagePoint.x + damagePoint.z, damagePoint.y);
          vec2 bay = wallUV / vec2(2.4, 4.);
          float soot = burnNoise(wallUV * vec2(.044,.073))
            + .23 * burnNoise(wallUV * .56) + .13 * burnNoise(wallUV * 4.);
          float gap = burnHash(floor(bay));
          float broken = smoothstep(.59,.78,soot + gap*.18);
          vec2 rim = abs(fract(bay) - .5);
          float burnCavity = smoothstep(.025, .075, .5 - max(rim.x,rim.y)) * broken;
          outgoingLight *= mix(vec3(.61,.55,.52),vec3(.069,.052,.045),broken);
          outgoingLight = mix(outgoingLight, vec3(.006,.004,.003), burnCavity);
          float ember = smoothstep(.76,.98,soot) * step(.48, gap) * burnCavity;
          outgoingLight += vec3(2.65,.31,.018) * ember * pow(1.-fract(bay.y),2.);
          outgoingLight = mix(pristine, outgoingLight, damageLevel);
        }
      }
      #include <opaque_fragment>
    `);
  };
}

const noise = `
float burnHash(vec2 p) {
  vec3 h = fract(p.xyx * vec3(.1031, .1030, .0973));
  h += dot(h,h.yzx + 33.33);
  return fract((h.x + h.y) * h.z);
}
float burnNoise(vec2 p) {
  vec2 a = floor(p), b = fract(p);
  b = b*b*(3.-2.*b);
  return mix(mix(burnHash(a),burnHash(a+vec2(1.,0.)),b.x),
             mix(burnHash(a+vec2(0.,1.)),burnHash(a+vec2(1.)),b.x), b.y);
}
`;

// Wind carries each plume away from its own fire. No global haze layer.
function fireMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { seconds: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `
      varying vec2 coord;
      varying float offset;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        vec3 right = vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
        coord = uv;
        offset = origin.x*.27 + origin.z*.11;
        vec3 p = origin + (right * position.x * 14. + vec3(4.,22.,-2.) * uv.y) * instanceMatrix[0].x;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: noise + `
      uniform float seconds;
      varying vec2 coord;
      varying float offset;
      void main() {
        float h = coord.y, x = coord.x-.5;
        vec2 flow = vec2(x*7.+offset,h*13.-seconds*1.8);
        float swirl = burnNoise(flow)*.65 + burnNoise(flow*2.8+seconds*.32)*.35;
        float width = .065 + h*.40;
        float d = abs(x+(swirl-.5)*width*1.9)/width;
        float plume = (1.-smoothstep(.05,1.,d))*(1.-smoothstep(.23,1.,h));
        float heat = clamp(1.32-h*6.-d*.63+(burnNoise(flow*2.2)-.55)*1.35,0.,1.);
        vec3 ash = mix(vec3(.018,.012,.012),vec3(.14,.12,.11),swirl*h);
        vec3 rgb = mix(ash,vec3(4.,1.4*heat*heat,.07),heat);
        gl_FragColor = vec4(rgb,clamp(plume*(.52+swirl*.58)+heat,0.,1.) * smoothstep(0.,.02,h));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Two draw calls, with bounded debris around the player. Fragments stay at
 * the ends of walls, away from the door in the middle of each facade. */
export class RuinedCity {
  readonly root = new THREE.Group();
  private readonly rubble = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ roughness: .94 }), 3600);
  private readonly fires = new THREE.InstancedMesh(new THREE.PlaneGeometry(), fireMaterial(), 64);
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Euler();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private lastX = Infinity;
  private lastZ = Infinity;
  private revision = -1;

  private readonly damaged = new Map<THREE.Material, THREE.Material>();

  constructor(private readonly world: Pick<ViceCityEnvironment, 'damage' | 'buildings' | 'getGroundHeightAt' | 'queryBuildingAt'>,
    private readonly mobile: boolean) {
    this.root.name = 'Burned street blocks';
    this.root.add(this.rubble, this.fires);
    this.rubble.receiveShadow = true;
    for (const mesh of [this.rubble, this.fires]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
  }

  // Streamed buildings share their original materials across runs. Give
  // these meshes a local copy so a restart can restore a pristine city.
  burnPlot(root: THREE.Group) {
    root.traverse(part => {
      if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial)) return;
      const source = part.material;
      let charred = this.damaged.get(source);
      if (!charred) {
        charred = source.clone();
        charred.onBeforeCompile = source.onBeforeCompile;
        charred.customProgramCacheKey = source.customProgramCacheKey;
        scorchFacade(charred, this.world.damage?.texture);
        this.damaged.set(source, charred);
      }
      part.material = charred;
    });
    this.lastX = Infinity;
  }

  update(player: { x: number; z: number }, seconds: number) {
    this.fires.material.uniforms.seconds.value = seconds;
    const { damage } = this.world;
    if (damage && damage.revision === 0) return;
    const revision = damage?.revision ?? 0;
    if (this.revision === revision && (player.x-this.lastX)**2 + (player.z-this.lastZ)**2 < 48**2) return;
    this.revision = revision;
    this.lastX = player.x;
    this.lastZ = player.z;
    const range = this.mobile ? 240 : 400;
    const visible = new Set<BuildingSite>();
    for (let x = -range; x <= range; x += 80) {
      for (let z = -range; z <= range; z += 80) {
        for (const site of this.world.buildings.nearby(player.x+x,player.z+z)) {
          if (!site.bounds.disabled) visible.add(site);
        }
      }
    }
    const distance = (s: BuildingSite) => (s.cx-player.x)**2 + (s.cz-player.z)**2;
    this.rubble.count = this.fires.count = 0;
    // Burnt roadblocks mark the original outbreak intersections. Leave
    // the centre lanes open and reject placements inside a wall or water.
    for (const origin of HORDE_SPAWN_CONFIGS) {
      if ((origin.x-player.x)**2 + (origin.z-player.z)**2 > range**2) continue;
      const level = damage?.at(origin.x,origin.z) ?? 1;
      if (level < .35) continue;
      for (const side of [-1, 1]) {
        if (side > 0 && level < .7) continue;
        const x = origin.x + side*7.7, z = origin.z + side*12;
        const y = this.world.getGroundHeightAt(x,z,0);
        if (y < -.04 || this.world.queryBuildingAt(x,z,1.6,y)) continue;
        this.roadblock(x,y,z,side);
      }
    }
    const sorted = [...visible].sort((a,b) => distance(a)-distance(b));
    for (const site of sorted.slice(0, this.mobile ? 52 : 118)) {
      const level = damage?.at(site.cx,site.cz) ?? 1;
      if (level > 0) this.damage(site, level);
    }
    this.rubble.instanceMatrix.needsUpdate = this.fires.instanceMatrix.needsUpdate = true;
    if (this.rubble.instanceColor) this.rubble.instanceColor.needsUpdate = true;
  }

  private roadblock(x: number, y: number, z: number, side: number) {
    const yaw = side*.64;
    const block = (dx: number, dy: number, dz: number, w: number, h: number, d: number,
      color: number, tilt = 0) => {
      this.matrix.makeRotationFromEuler(this.rotation.set(0,yaw,tilt,'YXZ'))
        .scale(this.scale.set(w,h,d)).setPosition(x+dx*Math.cos(yaw)+dz*Math.sin(yaw), y+dy, z+dz*Math.cos(yaw)-dx*Math.sin(yaw));
      this.rubble.setMatrixAt(this.rubble.count,this.matrix);
      this.rubble.setColorAt(this.rubble.count++,this.color.setHex(color));
    };
    block(0,.045,0,3.4,.06,5.8,0x24201f);
    block(0,.55,0,1.94,.63,4.48,0x352e2a);
    block(0,1.42,.19,1.74,.12,2.12,0x191a1a,.12);
    block(0,.91,-1.8,1.9,.16,1.3,0x614335,.19);
    for (const s of [-1,1]) {
      block(s*.95,.68,0,.12,.69,3.9,0x1e1e1e);
      for (const end of [-1,1]) {
        block(s*.83,1.13,end+.18,.1,.7,.13,0x171619,.12);
        block(s*.91,.34,end*1.4,.31,.63,.68,0x121213);
      }
    }
    if (side === -1) {
      this.matrix.makeScale(1.14,1.14,1.14).setPosition(x-.9,y+.66,z-1.4);
      this.fires.setMatrixAt(this.fires.count++,this.matrix);
    }
  }

  private damage(site: BuildingSite, level: number) {
    const { bounds: b, streetY, cx, cz } = site;
    let seed = Math.round(cx * 367 + cz * 977);
    const roll = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
    const sx = roll() < .5 ? -1 : 1, sz = roll() < .5 ? -1 : 1;
    const x = sx > 0 ? b.maxX : b.minX;
    const z = sz > 0 ? b.maxZ : b.minZ;
    const box = (px: number, py: number, pz: number, w: number, h: number, d: number,
      color: number, yaw: number, tilt: number) => {
      this.matrix.makeRotationFromEuler(this.rotation.set(0,yaw,tilt,'YXZ'))
        .scale(this.scale.set(w,h,d)).setPosition(px,py,pz);
      this.rubble.setMatrixAt(this.rubble.count,this.matrix);
      this.rubble.setColorAt(this.rubble.count++,this.color.setHex(color));
    };
    const concrete = [0x484340,0x70675f,0x29272a,0x908677];
    // Keep the random sequence stable so a growing debris pile never
    // moves its exposed frame or shifts a fire to a different building.
    const pieces = Math.ceil(18 * level);
    for (let i=0; i<18; i++) {
      const size = .16 + roll() ** 2 * 1.6;
      const angle = roll()*Math.PI*1.5 - Math.PI*.25;
      const r = .5 + roll()*3.8;
      const yaw = roll()*Math.PI, tilt = roll()*.9-.45;
      if (i < pieces) box(x+sx*Math.cos(angle)*r,streetY+.10+size*.12,z+sz*Math.sin(angle)*r,
        size*1.6,size*.63,size,concrete[i%4],yaw,tilt);
    }
    if (level < .5) return;
    // A broken lintel, snapped reinforcing bars and a buckled steel frame.
    box(x,streetY+1,z+sz*.85,4.3,.49,1.1,0x635d59,0,-sx*.51);
    for (let j=0;j<4;j++) {
      box(x+sx*(.4+j*.29),streetY+1.1,z+sz*.7,.08,2.1+roll()*1.9,.08,
        0x55322a,.2,roll()*1.1-.55);
    }
    box(x+sx*.72,streetY+2,z,.35,5.4,.38,0x292427,-.4, -sx*.68);
    if (level >= .65 && roll() < .38 && this.fires.count < this.fires.instanceMatrix.count) {
      const scale = .68 + roll()*1.25;
      this.matrix.makeScale(scale,scale,scale).setPosition(x+sx*1.65,streetY+.15,z+sz*1.35);
      this.fires.setMatrixAt(this.fires.count++,this.matrix);
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.world.damage?.texture.dispose();
    for (const material of this.damaged.values()) material.dispose();
    this.damaged.clear();
    for (const mesh of [this.rubble, this.fires]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}
