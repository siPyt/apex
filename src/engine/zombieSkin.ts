import type { BufferGeometry } from 'three';

/** Diffuse skin weights over connected triangles, welding duplicate UV seams.
 * Vertices close in space on separate limbs never become neighbours. */
export function relaxZombieSkin(geometry: BufferGeometry, boneCount: number): void {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const index = geometry.index?.array;
  if (!index || index.length < 60) return;
  const weld = new Uint32Array(position.count);
  const ids = new Map<number, number>();
  for (let i = 0; i < position.count; i++) {
    const key = Math.round(position.getX(i) * 32768) * 4294967296 +
      Math.round(position.getY(i) * 32768) * 65536 + Math.round(position.getZ(i) * 32768);
    let id = ids.get(key);
    if (id === undefined) ids.set(key, id = ids.size);
    weld[i] = id;
  }
  let weights = new Float32Array(ids.size * boneCount);
  let next = new Float32Array(weights.length);
  const offsets = new Uint32Array(ids.size + 1);
  for (let i = 0; i < position.count; i++) {
    const base = weld[i] * boneCount;
    weights[base + skinIndex.getX(i)] = skinWeight.getX(i);
    if (skinWeight.getY(i)) weights[base + skinIndex.getY(i)] = skinWeight.getY(i);
  }
  for (let i = 0; i < index.length; i++) offsets[weld[index[i]] + 1] += 2;
  for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1];
  const start = offsets.slice();
  const edges = new Uint32Array(index.length * 2);
  for (let i = 0; i < index.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const id = weld[index[i + j]];
      edges[start[id]++] = weld[index[i + (j + 1) % 3]] * boneCount;
      edges[start[id]++] = weld[index[i + (j + 2) % 3]] * boneCount;
    }
  }
  for (let pass = 0; pass < 10; pass++) {
    for (let id = 0; id < ids.size; id++) {
      const base = id * boneCount;
      const begin = offsets[id], end = offsets[id + 1];
      const factor = 0.68 / Math.max(1, end - begin);
      for (let b = 0; b < boneCount; b++) {
        let sum = 0;
        for (let e = begin; e < end; e++) sum += weights[edges[e] + b];
        next[base + b] = weights[base + b] * 0.32 + sum * factor;
      }
    }
    [weights, next] = [next, weights];
  }
  const top = new Uint16Array(4), value = new Float32Array(4);
  for (let i = 0; i < position.count; i++) {
    value.fill(0);
    for (let b = 0; b < boneCount; b++) {
      const w = weights[weld[i] * boneCount + b];
      if (w <= value[3]) continue;
      let slot = 3;
      while (slot && value[slot - 1] < w) {
        value[slot] = value[slot - 1];
        top[slot] = top[slot - 1];
        slot--;
      }
      value[slot] = w;
      top[slot] = b;
    }
    const total = value[0] + value[1] + value[2] + value[3];
    if (total < 1e-8) continue;
    skinIndex.setXYZW(i, top[0], top[1], top[2], top[3]);
    skinWeight.setXYZW(i, value[0] / total, value[1] / total, value[2] / total, value[3] / total);
  }
}
