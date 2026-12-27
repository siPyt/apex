import { scorchFacade } from './ruinedCity';
import { CitySunMap, type Massing } from './citySunMap';
import * as THREE from 'three';
import type { ViceCityEnvironment } from '../viceCityWorld';
import { BLOCK, districtRadius, type ImportedDistrictSpec } from './importedDistricts';
import { planDistrict } from './districtBlocks';
import { districtFacade, districtGarden, districtPaving, PARK_TREES } from './districtMaterials';
import { createStorefrontGlass, towerSign } from './storefront';

type DistrictWorld = Pick<ViceCityEnvironment, 'registerCollider' | 'buildings' | 'damage'>;

/** Collect parts at build time. A whole district shares draw calls by material and range. */
class Instances {
  private readonly transforms: THREE.Matrix4[] = [];
  private readonly colors: number[] = [];
  private readonly styles: number[] = [];
  private readonly roofTypes: number[] = [];

  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number,
    style = 0, yaw = 0, tilt = 0, roofType = 0) {
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, yaw, tilt, 'YXZ'));
    matrix.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    this.transforms.push(matrix);
    this.colors.push(color);
    this.styles.push(style);
    this.roofTypes.push(roofType);
  }

  draw(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material,
    name: string, cast = false, facade = false) {
    if (!this.transforms.length) return;
    if (facade) {
      geometry.setAttribute('style', new THREE.InstancedBufferAttribute(new Float32Array(this.styles),1));
      geometry.setAttribute('roofType', new THREE.InstancedBufferAttribute(new Float32Array(this.roofTypes),1));
    }
    const mesh = new THREE.InstancedMesh(geometry,material,this.transforms.length);
    mesh.name = name;
    const color = new THREE.Color();
    for (let i=0; i<this.transforms.length; i++) {
      mesh.setMatrixAt(i,this.transforms[i]);
      mesh.setColorAt(i,color.setHex(this.colors[i]));
    }
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export function districtMaterials() {
  return {
    facade: districtFacade(),
    paving: districtPaving(),
    trim: new THREE.MeshStandardMaterial({roughness: 0.76, metalness: 0.07}),
    lamps: new THREE.MeshBasicMaterial({ toneMapped: false }),
    lobby: createStorefrontGlass(true),
    displays: createStorefrontGlass(false),
    cafe: towerSign('Casa Palma') ?? new THREE.MeshBasicMaterial(),
    hotel: towerSign('The Mariner') ?? new THREE.MeshBasicMaterial(),
    workshop: towerSign('Foundry') ?? new THREE.MeshBasicMaterial(),
    residential: towerSign('Residences') ?? new THREE.MeshBasicMaterial(),
    commercial: towerSign('Exchange') ?? new THREE.MeshBasicMaterial(),
    market: towerSign('Market') ?? new THREE.MeshBasicMaterial(),
    canopy: new THREE.MeshLambertMaterial({vertexColors:true}),
    leaves: new THREE.MeshLambertMaterial({side: THREE.DoubleSide}),
  };
}

/** Perturb each unique position consistently so adjacent faces stay joined.
 * Keep the smooth normals and shade the lower branches inside the crown. */
function canopyGeometry(dense: boolean) {
  const geometry = new THREE.IcosahedronGeometry(1, dense ? 1 : 0);
  const points = geometry.getAttribute('position');
  const colors = new Float32Array(points.count*3);
  for (let i=0; i<points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    const edge = Math.sin(x*16 + z*3) * Math.cos(y*12 - z*7);
    const r = 1 + .15*edge + .085*Math.sin(z*13+y*6);
    points.setXYZ(i,x*r,y*r,z*r);
    const light = .77 + .39*y + .18*edge;
    colors[3*i] = light*(1+.17*y);
    colors[3*i+1] = light;
    colors[3*i+2] = light*.9;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors,3));
  return geometry;
}

function coolingTower(x: number, z: number, radius: number, height: number, root: THREE.Group,
  trim: THREE.Material) {
  const profile = [[.91,0],[1,.06],[.88,.23],[.73,.52],[.68,.74],[.69,.88],[.75,.98],
    [.77,1],[.72,1],[.66,.89],[.62,.73],[.65,.54],[.72,.32]];
  const geometry = new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(radius*r,height*h)),40);
  const shell = new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({
    color:0xadaca0, roughness:.92, side:THREE.DoubleSide,
  }));
  shell.position.set(x,0,z);
  shell.castShadow = shell.receiveShadow = true;
  root.add(shell);
  for (const [r,h] of [profile[1],profile[3],profile[6],profile[7]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r*radius,.68,5,40),trim);
    ring.rotation.x = Math.PI/2;
    ring.position.set(x,h*height,z);
    root.add(ring);
  }
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(radius*.726,radius*.726,1,40),trim);
  deck.position.set(x,height-1,z);
  root.add(deck);
}

export function buildDistrict(spec: ImportedDistrictSpec, world: DistrictWorld,
  materials: ReturnType<typeof districtMaterials>, dense: boolean, abandoned = false) {
  const root = new THREE.Group(), mid = new THREE.Group(), street = new THREE.Group();
  root.position.set(spec.x,spec.streetY,spec.z);
  root.name = spec.name;
  root.add(mid,street);
  const half = districtRadius(spec) + 22;
  const base = new THREE.BoxGeometry(half*2, 2, half*2).translate(0,-1,0);
  const sunMap = new CitySunMap(half * 2, dense ? 448 : 256);
  const massing: Massing[] = [];
  const paving = new THREE.Mesh(base, districtPaving(sunMap));
  paving.receiveShadow = true;
  root.add(paving);
  const towers = new Instances(), roofs = new Instances(), trim = new Instances(), entrances = new Instances();
  const trees = new Instances(), trunks = new Instances(), fronds = new Instances();
  const lawns = new Instances(), tanks = new Instances(), lamps = new Instances();
  const roofLights = new Instances();
  const displays = new Instances();
  const signs = {
    commercial: new Instances(), residential: new Instances(), market: new Instances(),
    hotel: new Instances(), cafe: new Instances(), workshop: new Instances(),
  };
  const {plots, parks} = planDistrict(spec,dense);
  const placed: typeof plots = [];
  const market = spec.asset === 'urban';
  const palms = spec.asset === 'melbourne' || spec.asset === 'coast';
  const roofMetal = 0x59646a, ivory = 0xe5e0ce;
  const bounds = (x:number,z:number,w:number,d:number,top:number) => ({
    minX:spec.x+x-w/2, maxX:spec.x+x+w/2, minZ:spec.z+z-d/2, maxZ:spec.z+z+d/2, roofY:spec.streetY+top,
  });
  function tree(x: number,z: number,palm: boolean) {
    const h = 5.4 + Math.sin(x*9+z)*1.6 + (palm ? 3 : 0);
    trunks.add(x,h/2,z,.38,h,.38,0x7c6143);
    if (palm) {
      for (let i=0; i<7; i++) {
        const a = i*2.4+x;
        fronds.add(x+Math.cos(a)*1.45,h+.4*Math.sin(i),z-Math.sin(a)*1.45,
          2.35,.32,.7,i%2 ? 0x618532 : 0x427346,0,a,.5*Math.cos(i));
      }
    } else {
      // Stagger the crowns so the street trees have individual silhouettes.
      const lean = Math.cos(x + z) * 1.35;
      trees.add(x,h,z,3.1,h*.63,3.1, h>5.3 ? 0x547445 : 0x324f35,0,lean);
      trees.add(x+lean,h*.81,z+1.45,2.38,h*.38,2.25,0x456835);
      trees.add(x-lean,h*.92,z-1.5,2.35,h*.46,2.2,0x66894a);
    }
  }
  for (const p of plots) {
    const x = p.x-spec.x, z = p.z-spec.z;
    const w = p.width, d = p.depth, top = p.floors*4.2;
    const plot = bounds(x,z,w,d,top);
    if (world.buildings.overlaps(plot.minX,plot.maxX,plot.minZ,plot.maxZ)) continue;
    placed.push(p);
    const inset = p.setback;
    if (p.podium) massing.push({ minX: x-w/2, maxX: x+w/2, minZ: z-d/2, maxZ: z+d/2, roofY: p.podium*4.2 });
    massing.push({ minX: x-w/2+inset, maxX: x+w/2-inset, minZ: z-d/2+inset, maxZ: z+d/2-inset, roofY: top });
    if (p.crown === 'plant') {
      const r = Math.min(w,d)/2;
      coolingTower(x,z,r,top,root,materials.trim);
      // Three stacked sections leave room to fly around the narrower waist.
      for (const [level,a,b,scale] of [[0,0,.23,1],[1,.23,.52,.87],[2,.52,1,.73]]) {
        const size = 2*r*scale;
        world.registerCollider({...bounds(x,z,size,size,b*top), minY:level ? spec.streetY+a*top : undefined,
          access:level ? undefined : {use:p.use,streetY:spec.streetY,topY:spec.streetY+top}});
      }
      continue;
    }
    const podium = p.podium*4.2;
    const tw = w-2*p.setback, td = d-2*p.setback;
    if (podium) {
      towers.add(x,podium/2,z,w,podium,d,p.style ? 0xb6a89d : 0xadbcc0,2);
      world.registerCollider({...bounds(x,z,tw,td,top),minY:spec.streetY+podium});
      // Recess each trim slab below the walkable surface so the top faces
      // do not fight for the same depth when viewed from a moving camera.
      roofs.add(x,podium-.58,z,w+.6,.52,d+.6,ivory);
    }
    const variant = Math.abs(Math.floor(x*2 + z*3 + p.floors*7)) % 7;
    const pad = !p.crown && !market && p.floors >= 9 && Math.min(tw,td) >= 23 &&
      !(spec.asset === 'newYork' && p.floors > 26) && variant <= 1;
    const terrace = !market && !p.crown && !pad && Math.min(tw,td) >= 18 &&
      (p.use === 'Hotel' || p.use === 'Apartments' || variant === 4);
    towers.add(x,(top+podium)/2,z,tw,top-podium,td,p.tint,p.style,0,0,pad ? 1 : terrace ? 2 : 0);
    // Keep the lift landing beside the core, clear of roof equipment and masts.
    world.registerCollider({...plot,roofY:spec.streetY+(podium||top),access:{
      use:p.use,streetY:spec.streetY,topY:spec.streetY+top+(market ? 2.12 : 0),roofX:p.x,roofZ:p.z+td*.36,
      setback:p.setback,
    }});
    roofs.add(x,top-.62,z,tw+.45,.54,td+.45,p.style===0 ? roofMetal : ivory);
    if (p.crown || (spec.asset==='newYork' && p.floors>26)) {
      const spire = p.crown==='spire', blue = p.crown==='pyramid';
      const side = Math.min(tw,td);
      const height = blue ? 43 : spire ? 28 : 8;
      const color = blue ? 0x184464 : spire ? 0x95b4c5 : 0xd9cfbb;
      const tiers = blue ? 10 : 4;
      for (let j=0; j<tiers; j++) {
        const s = side*.61*(1-j/tiers);
        roofs.add(x,top+(j+.5)*height/tiers,z,s,height/tiers,s,color);
        world.registerCollider({...bounds(x,z,s,s,top+(j+1)*height/tiers),minY:spec.streetY+top+j*height/tiers});
      }
      const needle = spire ? 54 : blue ? 19 : 7;
      roofs.add(x,top+height+needle/2,z,.84,needle,.84,roofMetal);
      if (spire || blue) {
        for (const side of [-1,1]) for (const sign of [-1,1]) {
          roofs.add(x+side*tw*.49,(top+podium)/2,z+sign*td*.49,1.6,top-podium,1.6,0xabc3cf);
        }
      }
    } else if (pad) {
      // Keep the entire landing circle unobstructed. Perimeter lights are
      // recessed into the deck, beyond the roof lift and the circle.
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        roofLights.add(x+a*tw*.42,top+.06,z+b*td*.42,.45,.12,.45,0xff613e);
      }
    } else if (terrace) {
      for (const side of [-1, 1]) {
        const px = x + side * tw * .35;
        const pz = z - td * .14;
        const length = td * .49;
        roofs.add(px,top+.31,pz,2,.62,length,0xd4c4a8);
        roofs.add(px,top+.87,pz,1.8,.66,length-.22,0x487346);
        world.registerCollider({...bounds(px,pz,2,length,top+1.2),minY:spec.streetY+top});
        for (const row of [-1, 1]) {
          const seatZ = pz+row*length*.26;
          trim.add(px-side*1.47,top+.27,seatZ,.77,.54,2.35,0x9e6a42);
          world.registerCollider({...bounds(px-side*1.47,seatZ,.77,2.35,top+.54),minY:spec.streetY+top});
        }
      }
    } else if (market) {
      // Paired eaves and a shallow ridged metal roof over each street shop.
      for (const dir of [-1,1]) {
        roofs.add(x+dir*w*.25,top+1.04,z,w*.54,.24,d+.95,roofMetal,0,0,-dir*.20);
      }
      for (let j=0;j<4;j++) {
        const roof = bounds(x,z,w*(1-(j+.5)/4),d,top+(j+1)*.53);
        world.registerCollider({...roof,minY:spec.streetY+top});
      }
    } else {
      const rh = (p.floors > 14 ? 3.2 : 1.8) + variant*.33;
      const rw = Math.min(13,tw*.33), rd = Math.min(11,td*.25);
      const coreX = x + (variant % 3 - 1) * tw * .2;
      roofs.add(coreX,top+rh/2,z-td*.13,rw,rh,rd,p.style===0 ? 0x80969d : 0xb0aaa0);
      world.registerCollider({...bounds(coreX,z-td*.13,rw,rd,top+rh),minY:spec.streetY+top});
      roofs.add(coreX,top+rh-.39,z-td*.13,rw+.42,.28,rd+.42,roofMetal);
      for(let j=-1; j<=1; j++) {
        trim.add(coreX+j*rw*.25,top+rh+.26,z-td*.13,rw*.2,.52,rd*.66,0x424f54);
      }
    }
    if(p.floors>10 && p.style!==0) {
      for (let h=podium+4.2;h<top-1;h+=8.4)
        trim.add(x,h,z,tw+.96,.32,td+.96,ivory);
    } else if (p.style===0) {
      for(const sign of [-1,1]) for(const i of [-.38, .38])
        trim.add(x+i*tw,(top+podium)/2,z+sign*td*.5,.46,top-podium,.84,0xb4c6cf);
    }
    const signage = p.use === 'Apartments' ? signs.residential : p.use === 'Hotel' ? signs.hotel :
      p.use === 'Workshop' ? signs.workshop : p.use === 'Cafe' ?
        (variant < 4 ? signs.market : signs.cafe) : signs.commercial;
    const awning = market ? (p.floors===1 ? 0xb04230 : 0x306661) : palms ? 0x328985 : 0x304450;
    for (const sign of [-1,1]) {
      const face = z+sign*d/2;
      trim.add(x,3.28,face+sign*.96,market?w-.12:8.6,.28,2.15,awning);
      if (market && p.floors === 1) {
        // Cream canvas stripes and a hanging valance over each shopfront.
        for (let stripe = -4; stripe <= 4; stripe++) {
          trim.add(x + stripe * w / 9, 3.45, face + sign * .96, w / 18, .055, 2.15, ivory);
          trim.add(x + stripe * w / 9, 3.18, face + sign * 2.05, w / 18, .27, .08, ivory);
        }
      }
      signage.add(x,3.57,face+sign*2.07,6.4,.8,1,0xffffff,0,sign>0 ? 0 : Math.PI);
      for(const side of [-1,1]) {
        trim.add(x+side*2.47,1.62,face+sign*.16,.29,3.24,.55,0xb3aea3);
      }
      trim.add(x,3.12,face+sign*1.93,market?w-.15:8.4,.085,.1,0xfadc9c);
      entrances.add(x,1.54,face+sign*.055,4.6,3.08,.095,0xffffff);
      // Glazed display bays flank each actual entrance. Leave the middle
      // five metres open to foot traffic, even on compact market lots.
      const count = Math.max(1, Math.floor((w-6)/12));
      const bayWidth = (w/2-3.05)/count;
      for (const side of [-1,1]) {
        for (let i=0; i<count; i++) {
          const px = x + side * (2.78 + (i+.5)*bayWidth);
          displays.add(px,1.58,face+sign*.14,bayWidth-.16,2.79,1,0xffffff,0,sign>0 ? 0 : Math.PI);
          trim.add(px, .14, face+sign*.13, bayWidth, .28, .35, roofMetal);
          trim.add(px+side*bayWidth*.5,1.63,face+sign*.11,.19,3.26,.38,0x475159);
        }
      }
    }
    if (palms && p.width > 28) {
      tree(x-w*.38,z+d/2+2.8,true);
      tree(x+w*.38,z+d/2+2.8,true);
    }
    if (spec.asset==='energyPlant' && p.width>35) {
      for(const side of [-1,1]) tanks.add(x+side*w*.26,top+2.2,z+td*.12,4,4.4,4,0xbcbbb4);
    }
  }
  for (const park of parks) {
    const x=park.x-spec.x, z=park.z-spec.z;
    const pool = spec.asset==='coast' && z<0;
    // Face the benches toward the paved crossing, keeping both paths open.
    for (const side of [-1, 1]) {
      const bx = x + side * 3.1;
      for (const dz of [-8, 8]) {
        const bz = z + dz;
        if (world.buildings.overlaps(spec.x+bx-1,spec.x+bx+1,spec.z+bz-2,spec.z+bz+2)) continue;
        trim.add(bx,.48,bz,.68,.14,2.6,0x995d37);
        for (const row of [.72,.96]) trim.add(bx+side*.32,row,bz,.11,.19,2.6,0xb47c4b);
        for (const leg of [-.95,.95]) trim.add(bx+side*.16,.53,bz+leg,.36,.93,.11,0x314249);
        world.registerCollider(bounds(bx,bz,.76,2.6,1.06));
      }
    }
    for(const i of [-1,1]) for(const j of [-1,1]) {
      lawns.add(x+i*20,.04,z+j*20,36,.08,36,pool ? 0x438c97 : 0x719359);
      for (let n=0; n<PARK_TREES.length; n++) {
        const lawnTree = n === PARK_TREES.length-1;
        if (pool && lawnTree) continue;
        const [dx,dz] = PARK_TREES[n];
        tree(x+i*dx,z+j*dz,!lawnTree && palms);
      }
    }
  }
  // Two opposing street lamps per block share the street detail range.
  // Keep them outside both the driving lanes and the building entrance paths.
  const radius = half - 22;
  for (let x = -radius; x < radius; x += BLOCK) {
    for (let z = -radius; z < radius; z += BLOCK) {
      for (const side of [-1, 1]) {
        const px = x + BLOCK / 2 + side * 40;
        const pz = z + BLOCK / 2 - side * 32;
        const pole = bounds(px,pz,.28,.28,6.45);
        if (world.buildings.overlaps(pole.minX,pole.maxX,pole.minZ,pole.maxZ)) continue;
        world.registerCollider(pole);
        trim.add(px,3.2,pz,.16,6.4,.16,0x32404a);
        trim.add(px,.5,pz,.3,1,.3,0x27323c);
        trim.add(px+side*.94,6.39,pz,2.04,.15,.19,0x354452);
        trim.add(px+side*1.96,6.39,pz,1.06,.2,.49,0x43505a);
        lamps.add(px+side*1.96,6.24,pz,.96,.12,.43,palms ? 0xffdda7 : 0xffedcc);
      }
    }
  }
  if (market) {
    const cablePoints: number[]=[];
    for(let dz=-half+22;dz<half;dz+=BLOCK) {
      for(let dx=-half+22;dx<half-22;dx+=BLOCK) {
        const x=dx+15,z=dz+10.5;
        trim.add(x,4.85,z,.24,9.7,.24,0x51433a);
        trim.add(x,8.95,z,.25,.17,3.1,0x51433a);
        if(dx+BLOCK>=half-22) continue;
        for(const line of [-1,0,1]) for(let k=0;k<8;k++) {
          for(const t of [k/8,(k+1)/8]) cablePoints.push(x+BLOCK*t,9.2-1.95*Math.sin(Math.PI*t),z+line);
        }
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(cablePoints,3));
    street.add(new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:0x352e2a})));
  }
  sunMap.bake(massing);
  const facade = districtFacade(sunMap);
  if (abandoned || world.damage) scorchFacade(facade, world.damage?.texture);
  towers.draw(root,new THREE.BoxGeometry(),facade,'Buildings',true,true);
  roofs.draw(mid,new THREE.BoxGeometry(),materials.trim,'Rooftops',true);
  lawns.draw(mid,new THREE.BoxGeometry(),districtGarden(sunMap),'Gardens');
  tanks.draw(mid,new THREE.CylinderGeometry(1,1,1,12),materials.trim,'Tanks');
  trim.draw(street,new THREE.BoxGeometry(),materials.trim,'Awnings and balconies');
  roofLights.draw(mid,new THREE.BoxGeometry(),materials.lamps,'Landing lights');
  lamps.draw(street,new THREE.BoxGeometry(),materials.lamps,'Street lights');
  entrances.draw(street,new THREE.BoxGeometry(),materials.lobby,'Street entrances');
  displays.draw(street,new THREE.PlaneGeometry(),materials.displays,'Shop windows');
  for (const type of ['commercial','residential','market','hotel','cafe','workshop'] as const)
    signs[type].draw(street,new THREE.PlaneGeometry(),materials[type],'Entrance signs');
  trunks.draw(mid,new THREE.CylinderGeometry(.36,.68,1,6,1,true),materials.trim,'Tree trunks');
  trees.draw(mid,canopyGeometry(dense),materials.canopy,'Trees');
  fronds.draw(mid,new THREE.OctahedronGeometry(1),materials.leaves,'Palms');
  const map = {x:spec.x, z:spec.z, half, block:BLOCK, plots:placed, parks};
  return {root,mid,street,map,sunMap,x:spec.x,z:spec.z,footprint:half*2};
}
