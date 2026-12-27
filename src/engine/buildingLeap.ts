import { MathUtils, Vector3 } from 'three';
import type { BuildingDirectory, InteriorIndex } from './world/buildingAccess';
import type { BuildingCollider } from './viceCityWorld';

interface City {
  buildings: BuildingDirectory;
  interiors: InteriorIndex;
}

export type LeapPhase = 'leap' | 'wall' | 'roof';
interface Landing {
  wall: BuildingCollider;
  roof: number;
  point: Vector3;
  normal: Vector3;
}

/** Find the nearest face instead of measuring to building centres. Use the
 * directory of actual buildings, excluding vehicle colliders and scenery. */
function findLanding(city: City, p: Vector3, current?: Landing, yaw = 0): Landing | undefined {
  let best = Infinity;
  let landing: Landing | undefined;
  const seen = new Set<BuildingCollider>();
  function consider(wall: BuildingCollider, roof: number, street: number) {
    if (seen.has(wall) || wall.disabled || roof - street < 4 || wall === current?.wall) return;
    seen.add(wall);
    const x = MathUtils.clamp(p.x, wall.minX, wall.maxX);
    const z = MathUtils.clamp(p.z, wall.minZ, wall.maxZ);
    const dx = x-p.x, dz = z-p.z;
    const distance = Math.hypot(dx,dz);
    if (distance < .1 || distance > 156) return;
    const along = (dx*Math.sin(yaw)+dz*Math.cos(yaw))/distance;
    if (current && (along < .12 || distance < 2)) return;
    const score = current ? distance * (1.8 - along) : distance;
    if (score >= best) return;
    const normal = Math.abs(dx) >= Math.abs(dz)
      ? new Vector3(Math.sign(dx),0,0) : new Vector3(0,0,Math.sign(dz));
    const y = Math.min(roof, Math.max(street+6, p.y + Math.min(17, 8+distance*.2)));
    const point = new Vector3(x,y,z).addScaledVector(normal, -1.12);
    if (current && p.y < current.roof - .1) {
      // A jump out of a wall must clear that wall. Moving into it climbs first.
      if (current.normal.x*dx + current.normal.z*dz > .1) return;
    }
    best = score;
    landing = {wall,roof,point,normal};
  }
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const site of city.buildings.nearby(p.x + i*80, p.z + j*80)) {
        consider(site.bounds, site.roofY, site.streetY);
      }
    }
  }
  for (const zone of city.interiors.nearby(p.x,p.z)) consider(zone,zone.roofY,zone.floorY);
  return landing;
}

/** Free movement resumes on release. Only grounded wall and roof contacts can launch a new arc. */
export class BuildingLeap {
  phase?: LeapPhase;
  yaw = 0;
  progress = 0;
  climbing = false;
  private target?: Landing;
  private start = new Vector3();
  private duration = 0;
  private height = 0;
  private hold = 0;

  stop() {
    this.phase = this.target = undefined;
    this.climbing = false;
  }

  launch(city: City, p: Vector3, heading = 0) {
    const next = findLanding(city,p,this.target,heading);
    if (!next) return false;
    this.target = next;
    this.phase = 'leap';
    this.start.copy(p);
    this.yaw = Math.atan2(next.point.x-p.x,next.point.z-p.z);
    const d = next.point.distanceTo(p);
    this.duration = MathUtils.clamp(d/36,.43,2.1);
    this.height = MathUtils.clamp(d*.23,2,18);
    this.progress = 0;
    return true;
  }

  step(city: City, p: Vector3, velocity: Vector3, dt: number, heading: number,
    forward: boolean, climb: boolean) {
    const t = this.target;
    if (!t || t.wall.disabled) return this.stop();
    velocity.copy(p);
    this.climbing = false;
    if (this.phase === 'leap') {
      this.progress = Math.min(1, this.progress + dt/this.duration);
      const u = this.progress;
      p.lerpVectors(this.start,t.point,u);
      p.y += this.height*4*u*(1-u);
      if (u >= 1) {
        this.phase = 'wall';
        this.yaw = Math.atan2(t.normal.x,t.normal.z);
        this.hold = .17;
      }
    } else if ((this.hold -= dt) <= 0) {
      const wall = this.phase === 'wall';
      const upward = wall && (climb || p.y >= t.roof);
      const tryingNext = !upward && (forward || (!wall && climb));
      const jumped = tryingNext && this.launch(city,p,heading);
      if (!jumped && wall && (upward || forward)) {
        this.climbing = true;
        p.y = Math.min(t.roof, p.y + dt*21);
        if (p.y >= t.roof) {
          this.phase = 'roof';
          p.addScaledVector(t.normal,2.34);
          p.y = t.roof + .03;
          this.hold = .14;
        }
      } else if (tryingNext && !jumped) {
        this.hold = .2;
      }
    }
    velocity.subVectors(p,velocity).divideScalar(Math.max(dt,.001));
    if (this.phase !== 'leap' && !this.climbing) velocity.setScalar(0);
  }
}
