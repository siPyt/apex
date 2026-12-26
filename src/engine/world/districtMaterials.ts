import * as THREE from 'three';
import { BLOCK } from './importedDistricts';
import { sharedCityNightGlowUniform } from './worldMaterials';

/** Face coordinates in metres keep bays on the same scale from shops to skyscrapers. */
export function districtFacade() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.49, metalness: 0.14, envMapIntensity: 0.72 });
  material.onBeforeCompile = shader => {
    shader.uniforms.night = sharedCityNightGlowUniform;
    const vars = `varying vec3 localP, span, faceN, worldP;
      varying vec2 facade;`;
    shader.vertexShader = vars + '\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      span = vec3(instanceMatrix[0].x, instanceMatrix[1].y, instanceMatrix[2].z);
      localP = position * span;
      worldP = (modelMatrix * instanceMatrix * vec4(position,1.)).xyz;
      faceN = normal;
      facade = vec2(style, instanceMatrix[3].y - span.y * .5);
    `).replace('#include <common>', '#include <common>\nattribute float style;');
    shader.fragmentShader = vars + `
      uniform float night;
      float lights = 0.;
      float glazing = 0.;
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
        float tar = .16 + .026 * paneHash(floor(localP.xz / 2.4));
        diffuseColor.rgb = mix(stone * .7, vec3(tar,tar*1.07,tar*1.14), smoothstep(.35,.48,border));
        diffuseColor.rgb *= .74 + .26 * smoothstep(.52,1.45,border);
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
        float seed = paneHash(floor(grid) + floor(worldP.xz - axis*across + .25));
        vec2 aa = clamp(fwidth(grid)*.55, vec2(.006),vec2(.45));
        float visibility = 1.-smoothstep(.13,.43,max(aa.x,aa.y));
        vec2 limits = curtain ? vec2(.483,.427) : facade.x < 1.5 ? vec2(.341,.32) :
          facade.x < 2.5 ? vec2(.427,.36) : vec2(.295,.38);
        if(lobby) limits = vec2(.47,.42);
        vec2 pane = 1. - smoothstep(limits-aa,limits+aa,cell);
        float windowArea = pane.x * pane.y;
        float frame = smoothstep(.016,.024,cell.x) * smoothstep(.014,.021,cell.y);
        float reflection = smoothstep(-.65,.42,-eye.y+worldP.y*.00042);
        vec3 sky = mix(vec3(.018,.041,.067),vec3(.24,.48,.63),reflection);
        vec3 glass = mix(sky,stone,curtain?.32:.055) * (.7 + .38*seed);
        glass *= .78 + .22 * smoothstep(.0,.16,limits.y-cell.y);
        glass *= mix(.55,1.,mix(1.,frame,1.-smoothstep(.012,.059,max(aa.x,aa.y))));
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
        if(curtain) masonry *= .68;
        if(facade.x>1.5) masonry = mix(masonry,vec3(.67,.63,.55),lip);
        glazing = mix(4.*limits.x*limits.y,windowArea,visibility);
        // Keep floor bands on oblique faces even when individual panes become subpixel.
        float band = 1. - smoothstep(.20,.44,aa.y);
        vec3 farGlass = mix(sky*.65, stone*.44, .25);
        farGlass *= 1. + band*(.18 - .45*smoothstep(.28,.45,cell.y));
        diffuseColor.rgb = mix(mix(stone*.79,masonry,visibility),mix(farGlass,glass,visibility),glazing);
        diffuseColor.rgb *= .53 + .47*smoothstep(0.,12.,y);
        if(span.y-y<.48) diffuseColor.rgb = stone*.82;
        lights = night * glazing * mix(.18,step(.71,seed),visibility);
      }
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.,.64,.28)*lights*1.45;
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor = mix(.79,.23,glazing);
    `);
  };
  return material;
}

/** Road paint is evaluated on the ground itself so it cannot flicker against the asphalt. */
export function districtPaving() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.91, envMapIntensity: 0.38 });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 pad;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npad = position;');
    shader.fragmentShader = 'varying vec3 pad;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = pad.xz;
      vec2 d = abs(mod(p+${BLOCK/2}., ${BLOCK}.)-${BLOCK/2}.);
      float dist = min(d.x,d.y), along = max(d.x,d.y);
      float detail = 1.-smoothstep(.14,1.35,length(fwidth(p)));
      float aggregate = fract(52.982 * fract(dot(floor(p*10.),vec2(.06711056,.00583715))));
      vec3 road = vec3(.069,.081,.096) * (1.+(aggregate-.5)*.17*detail);
      float line = max(1.-step(.082,abs(dist-7.86)),(1.-step(.077,abs(dist-4.2)))*step(3.,mod(along,7.)));
      if(along>12.) {
        road = mix(road,vec3(.68,.71,.69),line*detail);
        road = mix(road,vec3(.94,.58,.12),(1.-step(.09,abs(dist-.18)))*detail);
      } else if (along>9. && dist<7.8) {
        road = mix(road,vec3(.7),step(.53,mod(dist,1.24))*detail);
      }
      vec2 joints = abs(fract(p/2.)-.5);
      vec3 walk = vec3(.44,.431,.4) * (1.-step(.493,max(joints.x,joints.y))*.22*detail);
      if(dist>12.) walk *= .73;
      if(dist<8.77) walk *= 1.28;
      if(dist>8. && dist<8.4) road *= .46;
      diffuseColor.rgb = pad.y<-.1 ? vec3(.22,.218,.21) : mix(road,walk,step(8.4,dist));
    `);
  };
  return mat;
}
