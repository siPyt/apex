import * as THREE from 'three';
import { getSharedDetailMaps, isMobileTouchGpu, sharedCityNightGlowUniform } from './worldMaterials';

export interface BoxFacadeOptions {
  /** Bay width in meters (window spacing along each face). */
  bayW: number;
  /** Fraction of each bay occupied by glass (0..1). */
  winFrac: number;
  /** Story height in meters. 0 = one window row per box, sized by winBottomFrac/winTopFrac. */
  storyH: number;
  winBottom: number;
  winTop: number;
  winBottomFrac?: number;
  winTopFrac?: number;
  /** Round-arched window heads (classical civic architecture). */
  arched?: boolean;
  /** Dressed-stone ashlar coursing joints. */
  ashlar?: boolean;
  /** Probability a window is warmly lit. */
  litChance?: number;
  /** Faces with |normal.y| above this render as roof/floor (no windows). */
  roofColor?: THREE.Color;
  glassTint?: THREE.Color;
  frameColor?: THREE.Color;
  roughness?: number;
  /** Skip windows entirely on faces narrower than this (meters). */
  minFaceForWindows?: number;
}

/**
 * Box-local architectural facade material for InstancedMesh unit boxes.
 * Window grids are computed in each box's own meters (from instanceMatrix scale), so windows stay
 * perfectly aligned on houses sitting at any hillside elevation and on any rotated volume.
 * Includes framed glass with mullions, optional arched heads, ashlar stone joints,
 * 2K stone/stucco grain, sky-reflective glazing and grounded base AO.
 */
export function createBoxFacadeMaterial(
  texLoader: THREE.TextureLoader,
  opts: BoxFacadeOptions,
): THREE.MeshPhysicalMaterial {
  const { diff, nor } = getSharedDetailMaps(texLoader);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: opts.roughness ?? 0.82,
    metalness: 0.03,
    clearcoat: isMobileTouchGpu() ? 0 : 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.22,
  });

  const roof = opts.roofColor ?? new THREE.Color(0x4a4744);
  const glass = opts.glassTint ?? new THREE.Color(0x0d1820);
  const frame = opts.frameColor ?? new THREE.Color(0x2a2c2f);

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFacDiff = { value: diff };
    shader.uniforms.uFacNor = { value: nor };
    shader.uniforms.uRoofCol = { value: roof };
    shader.uniforms.uGlassCol = { value: glass };
    shader.uniforms.uFrameCol = { value: frame };
    shader.uniforms.uNightGlow = sharedCityNightGlowUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vFacLocal;
         varying vec3 vFacSize;
         varying vec3 vFacObjN;
         varying vec3 vFacWorld;
         varying vec3 vFacWorldN;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec3 facScale = vec3(1.0);
         mat4 facM = modelMatrix;
         #ifdef USE_INSTANCING
           facScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
           facM = modelMatrix * instanceMatrix;
         #endif
         vFacSize = facScale;
         vFacLocal = position * facScale;
         vFacObjN = normal;
         vec4 facW = facM * vec4(position, 1.0);
         vFacWorld = facW.xyz;
         vFacWorldN = normalize(mat3(facM) * normal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uFacDiff;
         uniform sampler2D uFacNor;
         uniform vec3 uRoofCol;
         uniform vec3 uGlassCol;
         uniform vec3 uFrameCol;
         uniform float uNightGlow;
         varying vec3 vFacLocal;
         varying vec3 vFacSize;
         varying vec3 vFacObjN;
         varying vec3 vFacWorld;
         varying vec3 vFacWorldN;
         float facHash(vec2 p) {
           p = fract(p * vec2(213.17, 467.31));
           p += dot(p, p + 31.7);
           return fract(p.x * p.y);
         }
         float gFacGlass = 0.0;
         vec2 gFacBevel = vec2(0.0);

         // True 3D ray-box interior room mapping: casts view ray into a 3D room behind each window pane!
         vec3 sampleInteriorRoom3D(vec2 paneUV, vec3 worldPos, vec3 worldN, vec3 tangU, float lit, float seed) {
           vec3 V = normalize(worldPos - cameraPosition);
           float rx = dot(V, tangU);
           float ry = V.y;
           float rz = max(0.08, dot(V, -worldN));
           float roomDepth = 0.85;

           float tx = ((rx > 0.0 ? 0.5 : -0.5) - (paneUV.x - 0.5)) / (abs(rx) < 1e-4 ? 1e-4 : rx);
           float ty = ((ry > 0.0 ? 0.5 : -0.5) - (paneUV.y - 0.5)) / (abs(ry) < 1e-4 ? 1e-4 : ry);
           float tz = roomDepth / rz;
           float tHit = min(min(tx, ty), tz);

           vec3 hit = vec3(paneUV.x - 0.5, paneUV.y - 0.5, 0.0) + vec3(rx, ry, rz) * tHit;
           float isCeil = step(0.495, hit.y);
           float isFloor = step(hit.y, -0.495);
           float isBack = step(roomDepth - 0.01, hit.z);

           vec3 backCol = mix(vec3(0.56, 0.51, 0.44), vec3(0.42, 0.47, 0.52), fract(seed * 7.3));
           vec3 sideCol = backCol * 0.76;
           vec3 floorCol = mix(vec3(0.26, 0.19, 0.14), vec3(0.38, 0.35, 0.31), fract(seed * 3.7));
           vec3 ceilCol = vec3(0.76, 0.73, 0.67);

           float ceilLamp = smoothstep(0.32, 0.06, length(vec2(hit.x * 0.85, hit.z - roomDepth * 0.48)));
           ceilCol += vec3(0.55, 0.46, 0.30) * ceilLamp;
           float wallArt = step(abs(hit.x), 0.24) * step(abs(hit.y - 0.06), 0.18);
           backCol = mix(backCol, backCol * 0.52 + vec3(0.12, 0.09, 0.06), wallArt * 0.65);
           float deskSil = step(hit.y, -0.18);
           backCol = mix(backCol, floorCol * 0.72, deskSil * 0.7);

           vec3 roomCol = sideCol;
           if (isBack > 0.5) roomCol = backCol;
           if (isFloor > 0.5) roomCol = floorCol;
           if (isCeil > 0.5) roomCol = ceilCol;

           float ao = 1.0 - smoothstep(0.0, roomDepth * 1.15, hit.z) * 0.42;
           roomCol *= ao;
           float blindDrop = 0.78 + 0.18 * fract(seed * 11.1);
           if (paneUV.y > blindDrop) {
             float slats = 0.72 + 0.28 * sin(paneUV.y * 95.0);
             roomCol = mix(roomCol, vec3(0.68, 0.64, 0.57) * slats, 0.85);
           }

           float lum = mix(0.24, 1.18, lit);
           float fRz = 1.0 - clamp(rz, 0.0, 1.0);
           float fresnel = fRz * fRz * fRz;
           vec3 skyRefl = vec3(0.36, 0.50, 0.66) * (0.28 + 0.55 * fresnel);
           return roomCol * lum + skyRefl * mix(0.55, 0.22, lit);
         }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         {
           vec3 grainUV = vFacWorld;
           float isRoof = step(0.6, abs(vFacObjN.y));
           if (isRoof > 0.5) {
             vec3 g = texture2D(uFacDiff, grainUV.xz / 3.0).rgb;
             diffuseColor.rgb = uRoofCol * (0.72 + 0.56 * g.r);
           } else {
             bool alongZ = abs(vFacObjN.x) > 0.5;
             float faceW = alongZ ? vFacSize.z : vFacSize.x;
             float u = (alongZ ? vFacLocal.z : vFacLocal.x) + faceW * 0.5;
             float v = vFacLocal.y + vFacSize.y * 0.5;
             float hCoord = alongZ ? vFacWorld.z : vFacWorld.x;
             vec3 g = texture2D(uFacDiff, vec2(hCoord, vFacWorld.y) / 2.2).rgb;
             float grain = clamp(0.78 + dot(g, vec3(0.333)) * 1.5, 0.68, 1.22);
             vec3 wallCol = diffuseColor.rgb * grain;
             ${opts.ashlar ? `
             float course = floor(v / 0.62);
             float jy = fract(v / 0.62);
             float jx = fract((u + mod(course, 2.0) * 0.6) / 1.2);
             float joint = max(1.0 - smoothstep(0.0, 0.035, jy), 1.0 - smoothstep(0.0, 0.018, min(jx, 1.0 - jx)));
             wallCol *= 1.0 - joint * 0.22;
             wallCol *= 0.94 + 0.12 * facHash(vec2(floor((u + mod(course, 2.0) * 0.6) / 1.2), course));
             ` : ''}
             float winMask = 0.0;
             float frameMask = 0.0;
             float litSeed = 0.0;
             vec2 paneUV = vec2(0.5);
             vec3 wNorm = normalize(vFacWorldN);
             vec3 tangU = alongZ ? vec3(0.0, 0.0, sign(vFacObjN.x)) : vec3(-sign(vFacObjN.z), 0.0, 0.0);
             gFacBevel = vec2(0.0);
             ${opts.ashlar ? `
             gFacBevel.y += (smoothstep(0.0, 0.04, jy) - smoothstep(0.96, 1.0, jy)) * 0.18;
             ` : ''}
             if (faceW >= ${(opts.minFaceForWindows ?? 2.4).toFixed(2)}) {
               float nBays = max(1.0, floor(faceW / ${opts.bayW.toFixed(2)}));
               float bayW = faceW / nBays;
               float bu = u / bayW;
               float bayId = floor(bu);
               float bx = fract(bu) - 0.5;
               float halfWin = ${(opts.winFrac * 0.5).toFixed(3)};
               float storyId = 0.0;
               float sv = v;
               float wb = ${opts.winBottom.toFixed(2)};
               float wt = ${opts.winTop.toFixed(2)};
               ${opts.storyH > 0 ? `
               storyId = floor(v / ${opts.storyH.toFixed(2)});
               sv = mod(v, ${opts.storyH.toFixed(2)});
               ` : `
               wb = vFacSize.y * ${(opts.winBottomFrac ?? 0.16).toFixed(3)};
               wt = vFacSize.y * ${(opts.winTopFrac ?? 0.82).toFixed(3)};
               `}
               paneUV = vec2(
                 clamp((bx + halfWin) / max(0.05, halfWin * 2.0), 0.0, 1.0),
                 clamp((sv - wb) / max(0.1, wt - wb), 0.0, 1.0)
               );
               float inX = step(abs(bx), halfWin);
               float inY = step(wb, sv) * step(sv, wt);
               ${opts.arched ? `
               float archR = halfWin * bayW;
               float archC = wt - archR;
               if (sv > archC) {
                 float ax = bx * bayW;
                 inY *= step(ax * ax + (sv - archC) * (sv - archC), archR * archR);
               }
               ` : ''}
               float rect = inX * inY;
               float fw = 0.11 / bayW;
               float innerX = step(abs(bx), halfWin - fw);
               float innerY = step(wb + 0.11, sv) * step(sv, wt - 0.11);
               ${opts.arched ? `
               if (sv > archC) {
                 float ax2 = bx * bayW;
                 float r2 = max(0.0, archR - 0.11);
                 innerY *= step(ax2 * ax2 + (sv - archC) * (sv - archC), r2 * r2);
               }
               ` : ''}
               float inner = innerX * innerY;
               float mullion = (1.0 - step(0.035 / bayW, abs(bx))) + (1.0 - step(0.035, abs(sv - (wb + (wt - wb) * 0.62))));
               winMask = inner * (1.0 - clamp(mullion, 0.0, 1.0));
               frameMask = clamp(rect - winMask, 0.0, 1.0);
               litSeed = facHash(vec2(bayId + floor(vFacWorld.x * 0.07), storyId + floor(vFacWorld.z * 0.07)));

               // 3D reveal AO & projecting stone sill/lintel bevels
               float revealShadow = inner * (
                 (1.0 - smoothstep(0.0, 0.14, paneUV.x)) * 0.38 +
                 (1.0 - smoothstep(0.0, 0.18, 1.0 - paneUV.y)) * 0.45
               );
               float sill = step(abs(bx), halfWin + 0.04) * step(wb - 0.18, sv) * step(sv, wb);
               float lintel = step(abs(bx), halfWin + 0.05) * step(wt, sv) * step(sv, wt + 0.16);
               wallCol *= 1.0 - sill * 0.36;
               wallCol *= 1.0 + lintel * 0.12;
               wallCol *= 1.0 - revealShadow * 0.25;
               gFacBevel.x += frameMask * sign(bx) * 0.55;
               gFacBevel.y += sill * 0.65 - lintel * 0.45;
             }
             float dynLitChance = clamp(${(opts.litChance ?? 0.18).toFixed(3)} + uNightGlow * 0.34, 0.0, 0.88);
             float isLit = step(litSeed, dynLitChance);
             vec3 room3D = sampleInteriorRoom3D(paneUV, vFacWorld, wNorm, tangU, isLit, litSeed);
             vec3 paneCol = uGlassCol * (0.14 + 0.12 * g.b) + room3D * 0.88;
             float paneEdgeAO = smoothstep(0.0, 0.09, min(min(paneUV.x, 1.0 - paneUV.x), min(paneUV.y, 1.0 - paneUV.y)));
             paneCol *= 0.62 + 0.38 * paneEdgeAO;
             vec3 col = mix(wallCol, uFrameCol, frameMask);
             col = mix(col, paneCol, winMask);
             // Rain streaks & grime under sills, darker grounded base
             float streakB = clamp(0.5 + 0.5 * sin(u * 7.3 + sin(u * 1.9) * 2.0), 0.0, 1.0);
             float streak2 = streakB * streakB;
             float streak4 = streak2 * streak2;
             float streak = streak4 * streak4 * 0.12;
             col *= 1.0 - streak * (1.0 - winMask);
             col *= mix(0.85, 1.0, smoothstep(0.0, 0.85, v));
             diffuseColor.rgb = col;
             gFacGlass = winMask;
           }
         }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(roughnessFactor, 0.05, gFacGlass);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         metalnessFactor = mix(metalnessFactor, 0.15, gFacGlass);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= gFacGlass;
         #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           vec3 wN = normalize(vFacWorldN);
           if (abs(wN.y) < 0.6 && gFacGlass < 0.5) {
             float hx = abs(wN.x) > 0.5 ? vFacWorld.z : vFacWorld.x;
             vec3 tn = texture2D(uFacNor, vec2(hx, vFacWorld.y) / 1.6).xyz * 2.0 - 1.0;
             vec3 up = vec3(0.0, 1.0, 0.0);
             vec3 tang = normalize(cross(up, wN));
             vec3 pn = normalize(wN + tang * (tn.x * 0.42 + gFacBevel.x) + up * (tn.y * 0.42 + gFacBevel.y));
             normal = normalize(mat3(viewMatrix) * pn);
           }
         }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (gFacGlass > 0.5) {
           totalEmissiveRadiance += diffuseColor.rgb * step(0.45, diffuseColor.r - diffuseColor.b) * mix(0.20, 0.52, clamp(uNightGlow, 0.0, 1.0));
         }`,
      );
  };
  return mat;
}

/**
 * Polished honed-marble checkerboard floor with veining (City Hall rotunda, corridors, chambers).
 */
export function createMarbleFloorMaterial(
  lightHex = '#e6e0d4',
  darkHex = '#3b3a38',
  tileM = 1.2,
): THREE.MeshPhysicalMaterial {
  const s = isMobileTouchGpu() ? 512 : 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cells = 4;
    const cs = s / cells;
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const dark = (x + y) % 2 === 1;
        ctx.fillStyle = dark ? darkHex : lightHex;
        ctx.fillRect(x * cs, y * cs, cs, cs);
        // Veining
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.10)' : 'rgba(90,80,70,0.20)';
        for (let v = 0; v < 6; v++) {
          ctx.lineWidth = 0.6 + rnd() * 1.8;
          ctx.beginPath();
          let px = x * cs + rnd() * cs;
          let py = y * cs + rnd() * cs;
          ctx.moveTo(px, py);
          for (let k = 0; k < 7; k++) {
            px += (rnd() - 0.4) * cs * 0.3;
            py += (rnd() - 0.5) * cs * 0.3;
            ctx.lineTo(
              Math.min(x * cs + cs, Math.max(x * cs, px)),
              Math.min(y * cs + cs, Math.max(y * cs, py)),
            );
          }
          ctx.stroke();
        }
        // Grout
        ctx.strokeStyle = 'rgba(40,36,32,0.55)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x * cs, y * cs, cs, cs);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tex,
    roughness: 0.18,
    metalness: 0.0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.1,
  });
  // World-space UVs so every floor slab tiles seamlessly regardless of size.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMarbleXZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 mwp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           mwp = instanceMatrix * mwp;
         #endif
         vMarbleXZ = (modelMatrix * mwp).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMarbleXZ;')
      .replace(
        '#include <map_fragment>',
        `vec4 sampledDiffuseColor = texture2D(map, vMarbleXZ / ${(tileM * 4).toFixed(2)});
         diffuseColor *= sampledDiffuseColor;`,
      );
  };
  return mat;
}

/**
 * Two-lane hillside asphalt with double-yellow centerline, white fog lines, patch seams and cracks.
 * U runs across the road (0..1), V runs along it in 12m repeats.
 */
export function createHillRoadMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#2a2b2d';
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    let seed = 99;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 48271) % 2147483647;
      const n = ((seed / 2147483647) - 0.5) * 26;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    // Tire-polished wheel paths
    ctx.fillStyle = 'rgba(14,14,16,0.25)';
    for (const px of [0.2, 0.33, 0.67, 0.8]) ctx.fillRect(px * w - 8, 0, 16, h);
    // Patch seams & cracks
    ctx.strokeStyle = 'rgba(10,10,10,0.55)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 9; k++) {
      ctx.beginPath();
      let x = Math.random() * w;
      let y = Math.random() * h;
      ctx.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (Math.random() - 0.5) * 40;
        y += Math.random() * 60;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(56,56,58,0.6)';
    ctx.fillRect(w * 0.55, h * 0.3, w * 0.3, h * 0.12);
    // White fog lines
    ctx.fillStyle = '#d9d6cc';
    ctx.fillRect(w * 0.06, 0, 6, h);
    ctx.fillRect(w * 0.94 - 6, 0, 6, h);
    // Double yellow centerline
    ctx.fillStyle = '#d7a521';
    ctx.fillRect(w * 0.5 - 9, 0, 6, h);
    ctx.fillRect(w * 0.5 + 3, 0, 6, h);
    // Gravel shoulder edges
    ctx.fillStyle = '#5a5246';
    ctx.fillRect(0, 0, w * 0.03, h);
    ctx.fillRect(w * 0.97, 0, w * 0.03, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.9,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}
