import * as THREE from 'three';

/** Fire, rolling smoke and ballistic embers share one instanced draw. Smoke
 * draws first so its darker edges frame the hot centre as the fire cools. */
export class GrenadeBlast {
  readonly mesh;
  private readonly time = {value:0};

  constructor(position: THREE.Vector3, reduced: boolean) {
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(2,2);
    geometry.setIndex(quad.index);
    geometry.setAttribute('position',quad.attributes.position);
    geometry.setAttribute('uv',quad.attributes.uv);
    const plumes: number[] = [];
    for (const [type,count] of [[0,9],[1,15],[2,reduced ? 6 : 32]]) {
      for (let i=0;i<count;i++) {
        const angle = i*2.4+type;
        const radius = Math.sqrt(i/count);
        plumes.push(Math.cos(angle)*radius, Math.sin(angle)*radius, type, (i*.618)%1);
      }
    }
    geometry.setAttribute('plume',new THREE.InstancedBufferAttribute(new Float32Array(plumes),4));
    geometry.instanceCount = plumes.length/4;
    const material = new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,toneMapped:false,
      uniforms:{time:this.time},
      vertexShader:`
        uniform float time;
        attribute vec4 plume;
        varying vec2 coords;
        varying vec3 phase;
        void main() {
          float seed = plume.w, kind = plume.z;
          float t = max(0.,time-.12*seed);
          float rise = 1.-exp(-8.*t);
          vec3 offset = vec3(plume.x,0.,plume.y);
          float size;
          if (kind < .5) {
            offset *= rise*2.35;
            offset.y = .48 + t*(1.52+seed*1.65);
            offset.x += .65*t*t;
            size = .68+1.37*rise+.41*t;
          } else if (kind < 1.5) {
            offset *= rise*3.16;
            offset.y = .19 + rise*(.53+1.16*seed) + t*seed*1.88;
            size = (.5+1.68*rise)*(1.-.45*length(plume.xy))*(1.-smoothstep(.44,1.,t));
          } else {
            offset *= 7.7*(1.-exp(-2.5*t));
            offset.y = .1+(3.2+seed*8.)*t-8.2*t*t;
            size = offset.y > 0. ? .034+.059*seed : 0.;
          }
          coords = uv*2.-1.;
          phase = vec3(t,kind,seed);
          vec4 view = modelViewMatrix * vec4(offset,1.);
          view.xy += position.xy * size;
          gl_Position = projectionMatrix*view;
        }`,
      fragmentShader:`
        varying vec2 coords;
        varying vec3 phase;
        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx)*.1031);
          q += dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float noise(vec2 p) {
          vec2 grid = floor(p), u = fract(p);
          u = u*u*(3.-2.*u);
          return mix(mix(hash(grid),hash(grid+vec2(1.,0.)),u.x),
            mix(hash(grid+vec2(0.,1.)),hash(grid+vec2(1.)),u.x),u.y);
        }
        void main() {
          float t=phase.x, kind=phase.y, seed=phase.z;
          float r=length(coords);
          if (r>=1. || t<=0.) discard;
          vec2 p=coords*3.6+vec2(seed*32.,-t*3.5);
          float f=noise(p)*.53+noise(p*2.7)*.3+noise(p*6.1)*.17;
          float edge=1.-smoothstep(.18,.93,r+.61*(f-.5));
          vec3 color;
          float alpha;
          if (kind<.5) {
            color=mix(vec3(.028,.019,.019),vec3(.18,.154,.146),f);
            alpha=edge*.77*smoothstep(.08,.42,t)*(1.-smoothstep(.6,2.,t));
          } else if (kind<1.5) {
            float heat=clamp(1.33-.65*r+.88*(f-.5)-t*.89-.31*seed,0.,1.);
            color=mix(vec3(.42,.018,.001),vec3(1.,.23,.004),smoothstep(.14,.68,heat));
            color=mix(color,vec3(1.,.96,.55),smoothstep(.66,.99,heat));
            alpha=edge*(1.-smoothstep(.28,.99,t));
          } else {
            color=vec3(1.,.34+.49*seed,.024);
            alpha=(1.-r)*(1.-smoothstep(.47,1.29,t));
          }
          gl_FragColor=vec4(color,alpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geometry,material);
    this.mesh.frustumCulled = false;
    this.mesh.position.copy(position);
  }

  advance(dt: number) {
    this.time.value += dt;
    return this.time.value >= 2.12;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
