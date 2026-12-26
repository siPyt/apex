import * as THREE from 'three';
import { BLOCK } from './importedDistricts';
import { CitySunMap, shadeCitySurface } from './citySunMap';
import { sharedCityNightGlowUniform, sharedRoadWetnessUniform, sharedSunDirectionUniform } from './worldMaterials';

/** Face coordinates in metres keep bays on the same scale from shops to skyscrapers. */
export function districtFacade(sunMap = new CitySunMap(1, 1)) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.49, metalness: 0.14, envMapIntensity: 0.72 });
  material.onBeforeCompile = shader => {
    shader.uniforms.night = sharedCityNightGlowUniform;
    const vars = `varying vec3 localP, span, faceN, worldP;
      varying vec2 facade, blockXZ, towerOrigin;
      varying float roofUse;`;
    shader.vertexShader = vars + '\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      span = vec3(instanceMatrix[0].x, instanceMatrix[1].y, instanceMatrix[2].z);
      localP = position * span;
      towerOrigin = instanceMatrix[3].xz;
      roofUse = roofType;
      blockXZ = localP.xz + towerOrigin;
      worldP = (modelMatrix * instanceMatrix * vec4(position,1.)).xyz;
      faceN = normal;
      facade = vec2(style, instanceMatrix[3].y - span.y * .5);
    `).replace('#include <common>', '#include <common>\nattribute float style;\nattribute float roofType;');
    shader.fragmentShader = vars + `
      uniform float night;
      float lights = 0.;
      float glazing = 0.;
      vec3 skyTint = vec3(0.);
      float paneHash(vec2 p) {
        p = fract(p * vec2(.1031, .1379));
        p += dot(p, p.yx + 19.19);
        return fract(p.x * p.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 stone = diffuseColor.rgb;
      vec3 eye = normalize(cameraPosition - worldP);
      if (abs(faceN.y) > .5) {
        vec2 edge = span.xz*.5 - abs(localP.xz);
        float border = min(edge.x,edge.y);
        vec2 roll = blockXZ * vec2(.32,.085);
        vec2 seam = abs(fract(roll)-.5);
        float wear = 1.-smoothstep(.08,.45,length(fwidth(roll)));
        float tar = .115 + .025 * paneHash(floor(roll)) + .025 * paneHash(floor(blockXZ / .24)) * wear;
        tar *= 1.-.44*step(.475,max(seam.x,seam.y))*wear;
        diffuseColor.rgb = mix(stone * .7, vec3(tar,tar*1.07,tar*1.14), smoothstep(.35,.48,border));
        diffuseColor.rgb *= .74 + .26 * smoothstep(.52,1.45,border);
        if (roofUse > 1.5) {
          vec2 tile = abs(fract(localP.xz / 1.9) - .5);
          float grout = smoothstep(.47,.49,max(tile.x,tile.y));
          diffuseColor.rgb = mix(vec3(.46,.34,.22),vec3(.17,.135,.096),grout*wear);
          if (abs(localP.x) < 2.1) diffuseColor.rgb *= 1.35;
        } else if (roofUse > .5) {
          vec2 pos = localP.xz / min(16.,min(span.x,span.z)*.36);
          float radius = length(pos);
          float line = max(fwidth(radius),.008);
          vec2 q = abs(pos);
          float paint = min(max(abs(q.x-.23)-.064,q.y-.42),max(q.x-.23,q.y-.07));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.045,.12,.122),1.-smoothstep(.98-line,.98+line,radius));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.99,.69,.085),1.-smoothstep(.025-line,.025+line,abs(radius-.89)));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.94),1.-smoothstep(-line,line,paint));
        }
      } else {
        vec2 axis = abs(faceN.zx);
        float width = dot(span.xz,axis);
        float across = dot(localP.xz,axis);
        float y = localP.y + .5 * span.y;
        bool lobby = y < 4.2 && facade.y < .1;
        bool curtain = facade.x < .5;
        float bays = max(1.,floor(width / (curtain ? 2.45 : 3.7)));
        vec2 grid = vec2((across/width + .5) * bays, y/4.2);
        vec2 cell = abs(fract(grid) - .5);
        float seed = paneHash(floor(grid) + towerOrigin + faceN.xz*19.);
        vec2 aa = clamp(fwidth(grid)*.55, vec2(.006),vec2(.45));
        float visibility = 1.-smoothstep(.13,.43,max(aa.x,aa.y));
        vec2 limits = curtain ? vec2(.483,.427) : facade.x < 1.5 ? vec2(.341,.32) :
          facade.x < 2.5 ? vec2(.427,.36) : vec2(.295,.38);
        if(lobby) limits = vec2(.47,.42);
        vec2 pane = 1. - smoothstep(limits-aa,limits+aa,cell);
        float windowArea = pane.x * pane.y;
        float frame = smoothstep(.016,.024,cell.x) * smoothstep(.014,.021,cell.y);
        float reflection = smoothstep(-.65,.42,-eye.y+worldP.y*.00042);
        vec3 reflected = reflect(-eye, faceN);
        float floorY = y + facade.y;
        float blockSeed = paneHash(towerOrigin);
        vec3 blueSky = mix(vec3(.19,.42,.62),vec3(.51,.73,.84),reflection);
        float warm = 1.-smoothstep(.28,.6,citySun.y);
        blueSky = mix(blueSky,vec3(.87,.47,.26),warm*.63);
        vec3 sky = mix(vec3(.026,.052,.078),blueSky,reflection);
        // Trace two distances into the local height field. The reflected
        // silhouettes move across windows as the player changes viewpoint.
        float occluded = 0.;
        for(int i=0; i<2; i++){
          float walk = i==0 ? 38. : 82.;
          vec2 probe = blockXZ + reflected.xz * walk;
          float obstacle = cityBlock(probe).b*510.;
          float mirrorY = max(0.,floorY + reflected.y * walk);
          occluded = max(occluded,smoothstep(1.,6.,obstacle-mirrorY));
        }
        sky *= mix(vec3(1.),vec3(.31,.41,.56),occluded);
        skyTint = sky * (.085 + .24 * pow(1.-clamp(dot(faceN,eye),0.,1.),3.));
        skyTint += vec3(1.,.74,.4)*pow(max(0.,dot(citySun,reflected)),170.)*.97;
        skyTint *= 1.-.88*night;
        vec3 glass = mix(sky,stone,curtain?.32:.055) * (.7 + .38*seed);
        glass *= .78 + .22 * smoothstep(.0,.16,limits.y-cell.y);
        glass *= mix(.55,1.,mix(1.,frame,1.-smoothstep(.012,.059,max(aa.x,aa.y))));
        // Recessed windows, floor-to-ceiling blinds and deep reveals.
        float inset = min(limits.x-cell.x,limits.y-cell.y);
        float slat = .5+.5*cos(fract(grid.y)*112.);
        float blind = step(.71,seed)*smoothstep(.2+.54*fract(seed*13.),.85,fract(grid.y));
        glass = mix(glass,vec3(.46,.43,.345) * (.72+.18*slat),blind*.57*visibility);
        glass *= mix(1.,.56+.44*smoothstep(.0,.067,inset),visibility);
        if(lobby) {
          glass *= .48;
          if(abs(across)<1.76 && y<3.15) {
            windowArea = 1.;
            glass = vec3(.027,.066,.088) + vec3(.18,.12,.07) * smoothstep(.75,2.95,y);
            if(abs(across)<.052 || abs(across)>1.68 || y>3.04) glass=vec3(.021);
            if(abs(abs(across)-.19)<.03 && abs(y-1.4)<.44) glass=vec3(.82,.66,.38);
          }
        }
        float lip = smoothstep(.431,.468,cell.y);
        vec3 masonry = stone * mix(.61,1.,smoothstep(.25,.48,cell.y));
        if(curtain) {
          masonry *= .57;
          float pier = 1.-smoothstep(.025,.075,abs(fract(grid.x/4.+.5)-.5));
          glass = mix(glass,stone*.52,pier*.77*visibility);
        } else {
          float brick = 1.-smoothstep(.035,.095,max(aa.x,aa.y));
          vec2 tile = vec2(across*2.4+.5*mod(floor(y*5.),2.),y*5.);
          float grout = smoothstep(.41,.49,max(abs(fract(tile.x)-.5),abs(fract(tile.y)-.5)));
          masonry *= 1. + brick * (.24*grout+.16*(paneHash(floor(tile))-.5));
        }
        if(facade.x>1.5) masonry = mix(masonry,vec3(.67,.63,.55),lip);
        glazing = mix(4.*limits.x*limits.y,windowArea,visibility);
        // Keep floor bands on oblique faces even when individual panes become subpixel.
        float band = 1. - smoothstep(.20,.44,aa.y);
        vec3 farGlass = mix(sky*.68, stone*.6, .18 + .28*blockSeed);
        farGlass *= 1. + band*(.18 - .45*smoothstep(.28,.45,cell.y));
        diffuseColor.rgb = mix(mix(stone*.79,masonry,visibility),mix(farGlass,glass,visibility),glazing);
        diffuseColor.rgb *= .53 + .47*smoothstep(0.,12.,y);
        if(span.y-y<.48) diffuseColor.rgb = stone*.82;
        float suite = paneHash(floor(grid*vec2(.33,1.)) + towerOrigin);
        lights = night * glazing * mix(.12,step(.7,suite)*(.27+.73*seed),visibility);
        if(lobby) lights = glazing * night * (.05+.14*seed);
      }
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      totalEmissiveRadiance += skyTint * glazing + vec3(1.,.64,.28)*lights*1.03;
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor = mix(.79,.23,glazing);
    `);
    shadeCitySurface(shader, sunMap,
      'vec3(blockXZ.x, facade.y + localP.y + span.y*.5, blockXZ.y) + faceN*2.3',
      sharedSunDirectionUniform, sharedRoadWetnessUniform, sharedCityNightGlowUniform);
  };
  return material;
}

// Tree positions relative to the crossing at the centre of a park. Each
// quadrant mirrors the same plan. The last tree is omitted over water.
export const PARK_TREES = [[37,36],[12,37],[28,13]] as const;

export function districtGarden(sunMap: CitySunMap) {
  const mat = new THREE.MeshStandardMaterial({ roughness: .93, envMapIntensity: .55 });
  mat.onBeforeCompile = shader => {
    const vars = 'varying vec3 gardenPoint;\n';
    shader.vertexShader = vars + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      gardenPoint = (instanceMatrix * vec4(position, 1.)).xyz;
    `);
    const offset = (index: number) => 'vec2(' + PARK_TREES[index].map(n=>n.toFixed(1)).join(',') + ')';
    shader.fragmentShader = vars + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = gardenPoint.xz;
      vec2 q = abs(mod(p, ${BLOCK}.) - ${BLOCK/2}.);
      bool pool = diffuseColor.b > diffuseColor.r;
      float shade = min(distance(q,${offset(0)}),distance(q,${offset(1)}));
      if(!pool) shade = min(shade,distance(q,${offset(2)}));
      float detail = 1. - smoothstep(.09,.7,length(fwidth(p)));
      float grain = fract(52.982 * fract(dot(floor(p*9.),vec2(.06711056,.00583715))));
      float waves = sin(p.x*1.7 + sin(p.y*1.8)) * cos(p.y*2.7 + p.x*.7);
      if(pool) {
        diffuseColor.rgb *= 1. + detail * (.24 * waves + .13 * (grain - .5));
      } else {
        float worn = 1.-smoothstep(2.,3.5,min(q.x,q.y));
        float stripes = .055 * sin(p.y * .91 + p.x * .24);
        float blades = (grain - .5)*detail;
        diffuseColor.rgb *= .81 + stripes + .36 * blades + .036 * waves * detail;
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.24,.18,.095),.47*worn);
      }
      diffuseColor.rgb *= .46 + .54*smoothstep(.28,4.9,shade + .45*(grain-.5)*detail);
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      if (pool) roughnessFactor = .14 + .07*waves;
    `);
    shadeCitySurface(shader, sunMap, 'gardenPoint', sharedSunDirectionUniform, sharedRoadWetnessUniform, sharedCityNightGlowUniform);
  };
  return mat;
}

/** Road paint is evaluated on the ground itself so it cannot flicker against the asphalt. */
export function districtPaving(sunMap = new CitySunMap(1, 1)) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.91, envMapIntensity: 0.38 });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 pad;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npad = position;');
    shader.fragmentShader = 'varying vec3 pad;\nfloat sheen = 0.;\nvec3 poolLight = vec3(0.);\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = pad.xz;
      vec2 d = abs(mod(p+${BLOCK/2}., ${BLOCK}.)-${BLOCK/2}.);
      float dist = min(d.x,d.y), along = max(d.x,d.y);
      float detail = 1.-smoothstep(.14,1.35,length(fwidth(p)));
      float aggregate = fract(52.982 * fract(dot(floor(p*10.),vec2(.06711056,.00583715))));
      float grain = fract(52.982*fract(dot(floor(p*2.),vec2(.06711056,.00583715))));
      vec3 road = vec3(.062,.071,.081) * (1.+(aggregate-.5)*.32*detail + (grain-.5)*.11);
      float wheel = abs(abs(mod(dist,4.2)-2.1)-.83);
      road *= 1.-.24*(1.-smoothstep(.03,.55,wheel))*smoothstep(9.,17.,along);
      float damp = .49+.21*sin(p.x*.63+sin(p.y*.7))+.18*sin(p.y*1.11+p.x*.33)+grain*.12;
      sheen = cityRain*smoothstep(.29,.74,damp)*(.55+.45*step(dist,8.4));
      road *= 1.-.48*sheen;
      float line = max(1.-step(.082,abs(dist-7.86)),(1.-step(.077,abs(dist-4.2)))*step(3.,mod(along,7.)));
      if(along>12.) {
        road = mix(road,vec3(.68,.71,.69),line*detail);
        road = mix(road,vec3(.94,.58,.12),(1.-step(.09,abs(dist-.18)))*detail);
      } else if (along>9. && dist<7.8) {
        road = mix(road,vec3(.7),step(.53,mod(dist,1.24))*detail);
      }
      vec2 joints = abs(fract(p/2.)-.5);
      vec3 walk = vec3(.44,.431,.4) * (1.-step(.493,max(joints.x,joints.y))*.22*detail);
      walk *= (.93 + .11*grain + (aggregate-.5)*.18*detail) * (1.-.31*sheen);
      if(dist>12.) walk *= .73;
      if(dist>8.4 && dist<8.65) walk *= .56;
      if(dist>7.42 && dist<8.35 && along>13. && along<14.35) {
        road = mix(road,vec3(.019,.024,.026),.9);
        road += vec3(.065)*step(.61,fract(along*8.))*detail;
      }
      vec2 lampCell = mod(p,100.)-50.;
      float lampDist = length(lampCell - sign(lampCell.x)*vec2(41.96,-32.));
      poolLight = vec3(1.,.63,.26)*cityNight*pow(max(0.,1.-lampDist/10.),2.)*(.62+1.2*sheen);
      if(dist<8.77) walk *= 1.28;
      if(dist>8. && dist<8.4) road *= .46;
      diffuseColor.rgb = pad.y<-.1 ? vec3(.22,.218,.21) : mix(road,walk,step(8.4,dist));
    `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.89,.115,sheen);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += poolLight;');
    shadeCitySurface(shader, sunMap, 'pad', sharedSunDirectionUniform, sharedRoadWetnessUniform, sharedCityNightGlowUniform);
  };
  return mat;
}
