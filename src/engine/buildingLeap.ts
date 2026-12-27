import { MathUtils, Vector3 } from 'three';
import type { BuildingDirectory, InteriorIndex } from './world/buildingAccess';
import type { BuildingCollider } from './viceCityWorld';

interface City {
  buildings: BuildingDirectory;
  interiors: InteriorIndex;
  getGroundHeightAt?: (x: number, z: number, currentY?: number) => number;
}

export type LeapPhase = 'leap' | 'wall' | 'roof';
interface Landing {
  wall: BuildingCollider;
  roof: number;
  point: Vector3;
  normal: Vector3;
  upper?: Landing;
}

function wallPoint(wall: BuildingCollider, normal: Vector3, x: number, y: number, z: number, inset: number) {
  const margin = inset + 1.7;
  const point = new Vector3(x,y,z).addScaledVector(normal, inset-1.12);
  if (normal.x) point.z = MathUtils.clamp(z, wall.minZ + margin, wall.maxZ - margin);
  else point.x = MathUtils.clamp(x, wall.minX + margin, wall.maxX - margin);
  return point;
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
    if (current && p.y < current.roof - .1) {
      // A jump out of a wall must clear that wall. Moving into it climbs first.
      if (current.normal.x*dx + current.normal.z*dz > .1) return;
    }
    best = score;
    const inset = wall.access?.setback ?? 0;
    if (inset && y < wall.roofY) {
      // A low approach grabs the podium first. Bound across the terrace on ascent.
      landing = {wall, roof: wall.roofY, point: wallPoint(wall,normal,x,y,z,0), normal,
        upper: {wall,roof,normal,point: wallPoint(wall,normal,x,Math.min(roof,wall.roofY+5),z,inset)}};
    } else {
      landing = {wall,roof,point: wallPoint(wall,normal,x,y,z,inset),normal};
    }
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
  private runUp = 0;
  private roofEdge = 0;
  private pullTime = 0;

  get airProgress() {
    return MathUtils.clamp((this.progress-this.runUp)/(1-this.runUp),0,1);
  }

  get catchWeight() {
    return Math.sin(Math.PI * MathUtils.clamp(this.hold/.17,0,1));
  }

  get mantle() {
    return Math.sin(Math.PI*this.pullTime);
  }

  get running() {
    return this.phase === 'leap' && this.progress < this.runUp;
  }

  escapeYaw() {
    if (!this.target || this.phase === 'leap') return this.yaw;
    return Math.atan2(-this.target.normal.x,-this.target.normal.z);
  }

  stop() {
    this.phase = this.target = undefined;
    this.pullTime = 0;
    this.climbing = false;
  }

  launch(city: City, p: Vector3, heading = 0) {
    const next = findLanding(city,p,this.target,heading);
    if (!next) return false;
    return this.beginArc(city,p,next);
  }

  private beginArc(city: City, p: Vector3, next: Landing) {
    const dx = next.point.x-p.x, dz = next.point.z-p.z;
    const distance = Math.hypot(dx,dz);
    this.runUp = this.roofEdge = this.pullTime = 0;
    // Scan the approach too. The street can begin a few metres before an overpass.
    // Query from above so an underground metro ramp cannot hide the deck.
    if (city.getGroundHeightAt && distance > 4) {
      for (let i = 0; i < distance - 2; i += 1.5) {
        const x = p.x + dx*i/distance, z = p.z + dz*i/distance;
        const deck = city.getGroundHeightAt(x,z,p.y + 40);
        if (deck <= p.y + 5.5 || city.getGroundHeightAt(x,z,p.y) > p.y + 1) continue;
        const u = i/distance;
        const clearance = MathUtils.lerp(p.y,next.point.y,u) + Math.min(18,distance*.23)*4*u*(1-u);
        if (this.runUp > 0 || clearance < deck + 1) this.runUp = Math.min(.88,(i+4)/distance);
      }
    }
    // Do not descend through the roof when targeting a much shorter building.
    if (this.phase === 'roof' && this.target && next.point.y < p.y) {
      const b = this.target.wall;
      this.roofEdge = MathUtils.clamp(Math.min(
        dx ? ((dx > 0 ? b.maxX : b.minX)-p.x)/dx : Infinity,
        dz ? ((dz > 0 ? b.maxZ : b.minZ)-p.z)/dz : Infinity,
      ), 0, .99);
    }
    this.target = next;
    this.phase = 'leap';
    this.start.copy(p);
    this.yaw = Math.atan2(dx,dz);
    const d = next.point.distanceTo(p);
    this.duration = MathUtils.clamp(d/36,.43,2.1) + this.runUp*.46;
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
      const air = this.airProgress;
      const drop = Math.max(0,(air-this.roofEdge)/(1-this.roofEdge));
      p.y = MathUtils.lerp(this.start.y,t.point.y,drop) + this.height*4*air*(1-air);
      if (u >= 1) {
        this.phase = 'wall';
        this.yaw = Math.atan2(t.normal.x,t.normal.z);
        this.hold = .17;
      }
    } else if (this.pullTime > 0) {
      // Pull the body over the edge without teleporting through the parapet.
      this.pullTime = Math.min(1,this.pullTime + dt/.21);
      p.copy(t.point).addScaledVector(t.normal,2.34*MathUtils.smoothstep(this.pullTime,0,1));
      p.y = t.roof + .03 + .64*this.mantle;
      if (this.pullTime >= 1) {
        this.phase = 'roof';
        this.pullTime = 0;
        this.hold = .14;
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
          if (t.upper) {
            this.beginArc(city,p,t.upper);
          } else {
            this.pullTime = .001;
          }
        }
      } else if (tryingNext && !jumped) {
        this.hold = .2;
      }
    }
    velocity.subVectors(p,velocity).divideScalar(Math.max(dt,.001));
    if (this.phase !== 'leap' && !this.climbing) velocity.setScalar(0);
  }
}
