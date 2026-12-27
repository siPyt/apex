import { Vector3 } from 'three';
import { TECHNIQUES } from './groundPowers';

interface Target { x: number; y: number; z: number; hp: number }

/** Assist near the reticle, using camera space so the shoulder offset doesn't spoil close shots. */
export function aimedZombie<T extends Target>(
  zombies: readonly T[], camera: Vector3, aim: Vector3, player: Vector3, grenade: boolean,
) {
  let best: T | undefined;
  let score = Infinity;
  const range = (grenade ? TECHNIQUES.Grenade : TECHNIQUES.MG).range;
  const v = new Vector3();
  for (const z of zombies) {
    if (z.hp <= 0) continue;
    v.set(z.x, z.y + 1, z.z);
    const distance = v.distanceTo(player);
    if (distance > range) continue;
    v.sub(camera);
    const depth = aim.dot(v);
    if (depth < .5 || (distance > 2 && depth < player.distanceTo(camera))) continue;
    const miss = Math.sqrt(Math.max(0, v.lengthSq() - depth*depth));
    const radius = 1.15 + depth * (grenade ? .105 : .055);
    if (miss > radius) continue;
    const rank = miss / radius + distance * .012;
    if (rank < score) {
      score = rank;
      best = z;
    }
  }
  return best;
}

/** Evaluate a short ballistic arc in substeps so grenades can't skip thin walls at low FPS. */
export class GrenadeArc {
  readonly duration: number;
  readonly position: Vector3;
  private time = 0;

  constructor(private start: Vector3, private end: Vector3) {
    this.position = start.clone();
    this.duration = Math.max(.14, start.distanceTo(end)/47);
  }

  advance(dt: number, hit: (p: Vector3) => boolean) {
    const next = Math.min(this.duration, this.time + dt);
    while (this.time < next) {
      this.time = Math.min(next, this.time + .007);
      this.position.lerpVectors(this.start, this.end, this.time / this.duration);
      this.position.y += 12 * this.time * (this.duration - this.time);
      if (hit(this.position)) return true;
    }
    return next >= this.duration;
  }
}

/** Probe the entire BearCat footprint at the player's position first. Try the
 * perpendicular heading and progressively wider rings around obstructed entrances. */
export function apcPlacement(
  position: Vector3, facing: number, ground: (x: number, z: number) => number,
  blocked: (x: number, y: number, z: number) => boolean,
) {
  for (const radius of [0, 4, 8, 14, 22, 32, 48, 65, 90, 130, 190, 260, 380]) {
    const count = radius === 0 ? 1 : Math.min(112, Math.ceil(radius * 1.6));
    for (let i = 0; i < count; i++) {
      const angle = facing + i * 2 * Math.PI / count;
      const x = position.x + radius * Math.sin(angle);
      const z = position.z + radius * Math.cos(angle);
      const y = ground(x,z);
      if (y < -.05 || blocked(x,y,z)) continue;
      for (const yaw of [facing, facing + Math.PI/2, 0, Math.PI/2]) {
        const clear = [-2,2].every(offset => {
          const px = x+offset*Math.sin(yaw), pz = z+offset*Math.cos(yaw);
          return Math.abs(ground(px,pz) - y) < 1 && !blocked(px,y,pz);
        });
        if (clear) return { x, y, z, yaw };
      }
    }
  }
}
