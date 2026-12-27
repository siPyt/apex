import * as THREE from 'three';

/** Project the uniform onto the rest mesh before skinning. The fabric and
 * numbers then follow the same joints, including across disconnected UV islands. */
function fitUniform(material: THREE.MeshStandardMaterial, name: string, fragment: string, lettering?: THREE.Texture) {
  material.customProgramCacheKey = () => name;
  material.onBeforeCompile = shader => {
    const varying = 'varying vec3 uniformPoint;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nuniformPoint = position;');
    if (lettering) {
      shader.uniforms.jerseyLetters = {value:lettering};
      shader.fragmentShader = 'uniform sampler2D jerseyLetters;\n' + shader.fragmentShader;
    }
    shader.fragmentShader = varying + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n' + fragment);
  };
  material.needsUpdate = true;
  return material;
}

/** Use the upright sculpt's own shield and seams with the supplied kneeling
 * model's blue fabric, red boots and trunks, and gold belt. */
export function flightSuit(source: THREE.MeshStandardMaterial) {
  const mat = source.clone();
  mat.metalness = .09;
  mat.roughness = .67;
  return fitUniform(mat,'flight-suit',`
    vec3 p = uniformPoint;
    float ax = abs(p.x);
    float luma = dot(diffuseColor.rgb,vec3(.21,.72,.07));
    vec3 blue = vec3(.014,.115,.55);
    vec3 scarlet = vec3(.8,.013,.035);
    vec3 gold = vec3(1.,.57,.045);
    float cloth = clamp(.45+sqrt(luma)*3.,.48,1.27);
    if (p.y < 1.589) {
      vec3 dye = blue;
      if (p.y < .396 - ax*.17 || (p.y > .89 + ax*.66 && p.y < 1.118 && ax < .204)) dye = scarlet;
      if (abs(p.y-1.107) < .031 && ax < .206) dye = gold;
      if (p.z > .026 && p.y > 1.24 && p.y < 1.56 && ax < .198) {
        float edge = min(min(1.539-p.y,p.y-1.273-ax*.92),.194-ax-abs(p.y-1.45)*.55);
        float insignia = smoothstep(.10,.48,luma);
        if (edge > 0. || insignia > .3) dye = mix(gold,scarlet,max(insignia,1.-smoothstep(.009,.016,edge)));
      }
      if (p.y < .977 && ax>.213) dye = vec3(.67,.35,.22);
      diffuseColor.rgb = dye * cloth;
    }
  `);
}

export function footballJersey(mat: THREE.MeshStandardMaterial) {
  const cloth = document.createElement('canvas');
  cloth.width = 1024;
  cloth.height = 384;
  const ctx = cloth.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 158px Arial, sans-serif';
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#390413';
  ctx.fillStyle = '#fff7e3';
  for (const [i,text] of ['K-wood','WILLIAMS'].entries()) {
    ctx.strokeText(text,512,100+i*192,996);
    ctx.fillText(text,512,100+i*192,996);
  }
  const letters = new THREE.CanvasTexture(cloth);
  letters.colorSpace = THREE.SRGBColorSpace;
  letters.anisotropy = 4;
  mat.addEventListener('dispose',()=>letters.dispose());
  return fitUniform(mat,'jersey-99',`
    vec3 p = uniformPoint;
    float ax = abs(p.x);
    float luma = dot(diffuseColor.rgb,vec3(.21,.72,.07));
    bool pads = ax>.18 && p.y>1.424 && p.y<1.635;
    bool jersey = ax<.208 && p.y>1.101 && p.y<1.618 && (p.z<0. || p.y<1.505+ax*.98);
    if (pads || jersey) {
      vec3 red = vec3(.78,.008,.026);
      float shade = clamp(.59+sqrt(luma)*1.24,.55,1.02);
      if (pads && abs(p.y-1.485+ax*.06)<.013) red=vec3(.94,.91,.78);
      // Cover the old print with red fabric. Face both sets of numerals outwards.
      float side = p.z>0. ? 1. : -1.;
      if (ax<.14 && p.y>1.235 && p.y<1.487) shade=.87;
      if (abs(p.z)>.037) {
        vec2 uv = vec2(p.x*side,p.y-1.332);
        uv.x -= uv.x<0. ? -.070 : .070;
        vec2 q = abs(uv);
        float edge = max(max(q.x-.061,q.y-.109),q.x+q.y-.151);
        float hole = max(abs(uv.x)-.024,abs(uv.y-.046)-.028);
        float gap = max(uv.x-.020,abs(uv.y+.045)-.025);
        float nine = max(edge,-min(hole,gap));
        float aa = clamp(fwidth(nine),.0006,.006);
        red = mix(red,vec3(.065,.003,.009),1.-smoothstep(.004,.004+aa,nine));
        red = mix(red,vec3(1.,.96,.87),1.-smoothstep(-aa,aa,nine));
        vec2 label = vec2(.5+p.x*side/.344, .5+(p.y-(side>0.?1.474:1.502))/.068);
        if (label.x>0. && label.x<1. && label.y>0. && label.y<1.) {
          label.y = label.y*.5+(side>0.?.5:0.);
          vec4 printColor = texture2D(jerseyLetters,label);
          red = mix(red, printColor.rgb,printColor.a);
        }
      }
      diffuseColor.rgb = red*shade;
    }
  `,letters);
}
