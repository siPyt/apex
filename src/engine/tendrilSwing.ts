import { MathUtils, Vector3 } from 'three';
import type { BuildingDirectory, InteriorIndex } from './world/buildingAccess';
import { findSegmentObstruction } from './combatMath';

interface City {
  buildings: BuildingDirectory;
  interiors: InteriorIndex;
  queryBuildingAt(x: number, z: number, pad: number, height: number): unknown;
}

/** Fixed anchor on the visible face of a real building. The rope can pull but never push. */
export class TendrilSwing {
  readonly anchor = new Vector3();
  active = false;
  coasting = false;
  private readonly direction = new Vector3();
  private readonly radial = new Vector3();
  private length = 0;
  private time = 0;

  release() {
    this.active = false;
  }

  latch(city: City, p: Vector3, velocity: Vector3, yaw: number) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best = Infinity;
    const consider = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, roof: number) => {
      const x = MathUtils.clamp(p.x+fx*26, b.minX, b.maxX);
      const z = MathUtils.clamp(p.z+fz*26, b.minZ, b.maxZ);
      const dx = x-p.x, dz = z-p.z;
      const dist = Math.hypot(dx, dz);
      const along = dx*fx + dz*fz;
      if (dist < 6 || dist > 93 || along < (this.active ? 8 : -3) || roof < p.y+6) return;
      const height = Math.min(roof-.4, p.y + 16 + dist*.63);
      const score = Math.abs(dist-33) + Math.abs(along-23)*.55 - (height-p.y)*.44;
      if (score >= best) return;
      const first = findSegmentObstruction(p.x,p.y+2,p.z,x,height,z,
        (xx,yy,zz) => !!city.queryBuildingAt(xx,zz,.05,yy), 1);
      if (first && first.y < p.y+6) return;
      if (first) this.anchor.set(first.x,first.y,first.z);
      else this.anchor.set(x,height,z);
      best = score;
    };
    for (let i=-1; i<=1; i++) {
      for (let j=-1; j<=1; j++) {
        for (const site of city.buildings.nearby(p.x+80*i,p.z+80*j)) {
          if (!site.bounds.disabled) consider(site.bounds, site.roofY);
        }
      }
    }
    for (const zone of city.interiors.nearby(p.x,p.z)) consider(zone, zone.roofY);
    if (!Number.isFinite(best)) {
      this.release();
      return false;
    }
    this.length = p.distanceTo(this.anchor);
    this.direction.set(fx,0,fz);
    if (!this.active) {
      velocity.addScaledVector(this.direction, Math.max(0, 22 - velocity.dot(this.direction)));
      velocity.y = Math.max(velocity.y, Math.min(21, this.anchor.y-p.y));
    }
    this.active = this.coasting = true;
    this.time = 0;
    return true;
  }

  step(city: City, p: Vector3, velocity: Vector3, yaw: number,
    forward: number, right: number, dt: number) {
    const x = -Math.sin(yaw), z = -Math.cos(yaw);
    velocity.y -= 33*dt;
    velocity.x += (x*forward-z*right)*dt*21;
    velocity.z += (z*forward+x*right)*dt*21;
    if (!this.active) return;
    this.time += dt;
    const line = this.radial.subVectors(this.anchor, p);
    const distance = line.length();
    const passed = line.dot(this.direction) < -3;
    if (passed || this.time > 1.48 || distance < 4) {
      this.latch(city, p, velocity, yaw);
      return;
    }
    line.normalize();
    this.length = Math.max(5, this.length - dt*13);
    const extension = distance - this.length;
    if (extension > 0) {
      const force = MathUtils.clamp(extension*37 - velocity.dot(line)*8, 0, 108);
      velocity.addScaledVector(line, force*dt);
    }
    velocity.addScaledVector(this.direction, dt*12).clampLength(0, 56);
  }
}
