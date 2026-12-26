import * as THREE from 'three';

const { smoothstep, lerp } = THREE.MathUtils;

// The packaged sculpt has bent arms, a wide stance and separate UV islands. Keep this
// fitting data local to that export. Replacement GLBs still use the generic fitter.
export const APEX_SCULPT_NODE = 'tripo_node_7046d165-25d1-4acb-aba8-a006d449b77b';

/** Flood from both forearms below the armpit. The inner knuckles are closer to a
 * thigh than to the wrist, so a distance threshold alone cuts holes in the gloves. */
function findArms(g: THREE.BufferGeometry): Uint8Array {
  const p = g.attributes.position;
  const labels = new Uint8Array(p.count);
  const parent = new Int32Array(p.count);
  const seams = new Map<number, number>();
  const root = (i: number) => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < p.count; i++) {
    parent[i] = i;
    if (p.getY(i) > 1.225) continue;
    const key = Math.round(p.getX(i) * 10000) * 1e9 +
      Math.round(p.getY(i) * 10000) * 10000 + Math.round(p.getZ(i) * 10000);
    parent[i] = seams.get(key) ?? i;
    seams.set(key, parent[i]);
  }
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    if (Math.max(p.getY(a), p.getY(b), p.getY(c)) > 1.225) continue;
    parent[root(b)] = root(a);
    parent[root(c)] = root(a);
  }
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0.81 && Math.abs(p.getX(i)) > 0.27) labels[root(i)] = 1;
  }
  for (let i = 0; i < p.count; i++) labels[i] = labels[root(i)];
  return labels;
}

/** Continuous bind-space envelopes give coincident UV vertices identical weights.
 * Keep the authored split normals and all triangles, including the inside of the boots. */
export function fitApexGeometry(source: THREE.BufferGeometry, bones: THREE.Bone[]) {
  const g = source.clone();
  g.scale(1.849, 1.849, 1.849);
  g.translate(0.003, 0, -0.0573);
  const p = g.attributes.position;
  const arms = findArms(g);
  const index = new THREE.Uint16BufferAttribute(new Uint16Array(p.count * 4), 4);
  const weight = new THREE.Float32BufferAttribute(new Float32Array(p.count * 4), 4);
  const ids = Object.fromEntries(bones.map((bone, i) => [bone.name, i]));
  const pair = (i: number, a: string, b: string, t: number) => {
    index.setXYZW(i, ids[a], ids[b], 0, 0);
    weight.setXYZW(i, 1 - t, t, 0, 0);
  };

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const sign = x > 0 ? 1 : -1;
    const side = x > 0 ? 'Left' : 'Right';
    const ax = Math.abs(x);
    const arm = y <= 1.225 ? arms[i] :
      smoothstep(ax, 0.205 - 0.065 * (y - 1.23), 0.264 + 0.1 * (y - 1.23)) *
      (1 - smoothstep(y, 1.47, 1.59));
    const head = smoothstep(y, 1.57, 1.665);

    // Bring the ankle and knee under the hip and rotate the splayed toes forward.
    const leg = (1 - arm) * (1 - smoothstep(y, 0.76, 0.97));
    const boot = 1 - smoothstep(y, 0.13, 0.36);
    const toe = boot * Math.max(0, z + 0.11);
    const taper = 0.115 * Math.max(0, 1 - y / 0.92) * smoothstep(ax, 0, 0.105);
    const bodyX = x * 0.89 - sign * (taper + 0.24 * toe) * leg;
    const bodyZ = z + leg * (0.096 * (1 - smoothstep(y, 0.36, 0.72)) - 0.10 * toe);
    // Give the brow and jaw a natural forward gaze, preserving the swept hairline.
    const hx = (x + 0.009) * 1.06;
    const hy = 1.72 + (y - 1.72) * 0.98 + z * 0.19;
    const hz = z - (y - 1.72) * 0.19;
    p.setXYZ(i, lerp(bodyX, hx, head), lerp(y, hy, head), lerp(bodyZ, hz, head));

    if (arm > 0 && y < 1.225) {
      if (y < 1.09) pair(i, side + 'Hand', side + 'ForeArm', smoothstep(y, 0.949, 1.034));
      else pair(i, side + 'ForeArm', side + 'Arm', smoothstep(y, 1.115, 1.255));
    } else if (y < 0.26) {
      pair(i, side + 'Foot', side + 'Leg', smoothstep(y, 0.085, 0.185));
    } else if (y < 0.74) {
      pair(i, side + 'Leg', side + 'UpLeg', smoothstep(y, 0.454, 0.626));
    } else if (y < 1.028) {
      const hip = smoothstep(y, 0.815, 1.01);
      const split = smoothstep(x, -0.055, 0.055);
      index.setXYZW(i, ids.Hips, ids.LeftUpLeg, ids.RightUpLeg, 0);
      weight.setXYZW(i, hip, (1 - hip) * split, (1 - hip) * (1 - split), 0);
    } else if (y < 1.225) {
      if (y < 1.133) pair(i, 'Hips', 'Spine', smoothstep(y, 1.028, 1.133));
      else pair(i, 'Spine', 'Spine1', smoothstep(y, 1.133, 1.225));
    } else if (y < 1.59) {
      const clavicle = smoothstep(ax, 0.12, 0.25) * smoothstep(y, 1.32, 1.54);
      const upper = smoothstep(y, 1.225, 1.405);
      const chest = (1 - arm) * (1 - clavicle);
      index.setXYZW(i, ids.Spine1, ids.Spine2, ids[side + 'Shoulder'], ids[side + 'Arm']);
      weight.setXYZW(i, chest * (1 - upper), chest * upper, (1 - arm) * clavicle, arm);
    } else {
      const neck = smoothstep(y, 1.59, 1.635);
      const skull = smoothstep(y + z * 0.19, 1.61, 1.665);
      index.setXYZW(i, ids.Spine2, ids.Neck, ids.Head, 0);
      weight.setXYZW(i, (1 - neck) * (1 - skull), neck * (1 - skull), skull, 0);
    }
  }
  g.setAttribute('skinIndex', index);
  g.setAttribute('skinWeight', weight);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
