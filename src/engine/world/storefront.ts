import * as THREE from 'three';
import { sharedCityNightGlowUniform } from './worldMaterials';

/** A single enamel sign texture is shared by the entrances on all four streets. */
export function towerSign(name: string): THREE.MeshBasicMaterial | null {
  if (typeof document === 'undefined' || typeof CanvasRenderingContext2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#102938';
  ctx.fillRect(0, 0, 768, 96);
  ctx.fillStyle = '#d8ad72';
  ctx.fillRect(0, 3, 768, 3);
  ctx.fillRect(0, 90, 768, 3);
  for (let i = 0; i < 3; i++) {
    const h = 23 + i * 10;
    ctx.fillRect(43 + i * 13, 69 - h, 9, h);
    ctx.fillRect(716 - i * 13, 69 - h, 9, h);
  }
  ctx.fillStyle = '#ffefc9';
  ctx.font = 'bold 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(name.toUpperCase().split('').join(' '), 384, 65, 540);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

// Bake the room behind the windows once. The exterior reflections still respond
// to the camera, and the warm interior lighting follows the city's night cycle.
function makeWindowMap(entrance: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof CanvasRenderingContext2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  };
  const wash = (start: number, end: number, a: string, b: string) => {
    const gradient = ctx.createLinearGradient(0, start, 0, end);
    gradient.addColorStop(0, a);
    gradient.addColorStop(1, b);
    return gradient;
  };
  const line = (x: number, y: number, u: number, v: number, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  };

  rect(0, 0, 768, 512, wash(0, 420, '#142c39', '#98644a'));
  rect(0, 410, 768, 102, wash(410, 512, '#d4ad80', '#26313b'));
  for (let i = -7; i <= 7; i++) {
    line(384 + i * 140, 0, 384 + i * 54, 211, '#2a2222', 7);
    line(384 + i * 58, 410, 384 + i * 134, 512, '#836952', 2);
  }
  // Recessed ceiling strips and timber fins along the back wall.
  for (const y of [68, 135, 184]) {
    const scale = 1 - y / 320;
    for (let i = -4; i <= 4; i++) {
      const x = 384 + (i * 148 - 47) * scale;
      rect(x, y - 9, 94 * scale, 23, '#ffc57522');
      rect(x, y, 94 * scale, 6 * scale, '#fff4cd');
    }
  }
  rect(0, 211, 768, 199, wash(211, 410, '#e4b479', '#50322a'));
  for (let i = 0; i < 768; i += 15) rect(i, 211, 5, 199, '#392f28aa');
  rect(0, 208, 768, 4, '#ffe6ae');
  if (entrance) {
    rect(231, 238, 306, 172, '#29333a');
    rect(257, 252, 254, 158, wash(252, 410, '#0e212a', '#745946'));
    rect(382, 252, 4, 158, '#b79971');
    rect(150, 355, 114, 61, '#584639');
    rect(144, 350, 126, 6, '#ffe1a4');
  } else {
    for (const start of [42, 282, 522]) {
      rect(start, 246, 204, 158, '#201f22');
      for (let shelf = 0; shelf < 3; shelf++) {
        const y = 295 + shelf * 48;
        rect(start, y, 204, 3, '#ffde93');
        for (let i = 0; i < 9; i++) {
          const h = 9 + ((i * 17 + shelf * 13 + start) % 25);
          rect(start + 7 + i * 21, y - h, 16, h, i % 3 ? '#bd865d' : '#dfcaa1');
        }
      }
    }
  }
  // Silhouettes of palms in stone pots frame each display.
  for (const x of [88, 680]) {
    rect(x - 4, 307, 8, 103, '#293833');
    for (let i = 0; i < 17; i++) {
      const angle = i * 2.4;
      ctx.fillStyle = ['#223c34', '#355b42', '#527349'][i % 3];
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(angle) * 31, 315 + Math.sin(angle) * 52, 13, 44, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    rect(x - 30, 389, 60, 54, wash(389, 443, '#ae9780', '#473c38'));
  }
  // Reflected skyline, shopfront glazing and brushed metal transoms.
  rect(0, 0, 768, 512, wash(0, 445, '#90c4e3cf', '#31556e40'));
  for (let i = 0; i < 12; i++) rect(i * 67, 60 + (i * 107) % 229, 70, 375, '#0a263732');
  for (const x of [-40, 480, 534]) line(x, 0, x + 260, 512, '#c6efff14', x === 534 ? 18 : 54);
  for (const x of [0, 128, 256, 384, 512, 640, 768]) {
    rect(x - 6, 0, 12, 512, '#14212a');
    rect(x - 5, 0, 2, 512, '#afbfbd');
  }
  for (const y of [0, 105, 220, 501]) {
    rect(0, y, 768, 11, '#152027');
    rect(0, y, 768, 2, '#abbcc1');
  }
  if (entrance) {
    for (const x of [362, 402]) {
      rect(x, 335, 9, 75, '#17222a');
      rect(x, 335, 5, 75, '#f8d69a');
    }
    rect(0, 367, 768, 8, '#eaeedf66');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createStorefrontGlass(entrance: boolean): THREE.MeshStandardMaterial {
  const map = makeWindowMap(entrance);
  const material = new THREE.MeshStandardMaterial({
    map,
    color: map ? 0xffffff : 0x49748c,
    roughness: 0.24,
    metalness: 0.18,
    emissiveMap: map,
    emissive: map ? 0xffe2b2 : 0x142839,
    envMapIntensity: 0.62,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindowGlow = sharedCityNightGlowUniform;
    shader.fragmentShader = 'uniform float uWindowGlow;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       totalEmissiveRadiance *= 0.24 + uWindowGlow * 1.25;`,
    );
  };
  return material;
}
