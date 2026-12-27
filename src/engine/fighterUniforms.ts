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
    if (p.y < 1.589 || (p.y < 1.641 - .2*ax && p.z < .056 && luma < .08)) {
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

/** The gold relief on the supplied red cape. The cloth faces +Z, so draw the
 * shield in reverse UV order to read correctly from behind the player. */
export function flightCape(weave: THREE.Texture) {
  const cloth = document.createElement('canvas');
  cloth.width = 512;
  cloth.height = 1024;
  const ctx = cloth.getContext('2d')!;
  const fabric = ctx.createLinearGradient(0, 0, 0, cloth.height);
  fabric.addColorStop(0, '#b5071a');
  fabric.addColorStop(.25, '#dd0a1b');
  fabric.addColorStop(.97, '#bd061e');
  fabric.addColorStop(1, '#910419');
  ctx.fillStyle = fabric;
  ctx.fillRect(0, 0, cloth.width, cloth.height);
  ctx.translate(256, 112);
  ctx.scale(-1.53, 1.25);
  const shield = new Path2D('M-68 0 H68 L100 33 L0 141 L-100 33 Z');
  // Recessed fabric between the raised border and the sweeping S.
  const insets = new Path2D([
    'M-86 34 L-63 10 H-37 Q-73 18 -75 46 Z',
    'M30 10 H51 L47 19 Z',
    'M63 12 L86 34 L61 61 C50 43 -32 50 -32 28 C-32 7 34 6 43 34 H63 Z',
    'M-61 61 C-32 76 31 72 25 89 C22 97 -7 98 -17 88 Q-25 81 -38 86 Z',
    'M-21 104 Q-3 110 15 108 L0 125 Z',
  ].join(' '));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#7a1512';
  ctx.lineWidth = 5;
  ctx.stroke(shield);
  const gold = ctx.createLinearGradient(0, 0, 18, 140);
  gold.addColorStop(0, '#fff194');
  gold.addColorStop(.45, '#ffce17');
  gold.addColorStop(1, '#ec9b04');
  ctx.fillStyle = gold;
  ctx.fill(shield);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff387';
  ctx.stroke(shield);
  ctx.strokeStyle = '#bb6506';
  ctx.stroke(insets);
  ctx.fillStyle = '#9e1017';
  ctx.fill(insets);
  const map = new THREE.CanvasTexture(cloth);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshPhysicalMaterial({
    name: 'Crimson cape with gold shield', map, sheen: .48, sheenColor: 0xff5454,
    roughness: .72, normalMap: weave, normalScale: new THREE.Vector2(.12, .12), side: THREE.DoubleSide,
  });
  material.addEventListener('dispose', () => map.dispose());
  return material;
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
