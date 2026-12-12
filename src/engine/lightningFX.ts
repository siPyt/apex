import * as THREE from 'three';

/**
 * Gritty, menacing lightning VFX for APEX.
 *
 * - Fractal (midpoint-displacement) bolts with random forked branches
 * - Camera-facing ribbons expanded in the vertex shader (always face the viewer, any angle)
 * - Two layers per bolt: white-hot jagged core + wide deep-electric-blue/violet corona
 * - Per-fragment crackle noise + stutter flicker + re-strikes (bolt re-forms 1-2 times)
 * - Pooled impact flash lights, gravity embers, dark smoke puffs and scorch marks
 *
 * Everything is pooled / disposed so sustained chain-lightning spam never leaks GPU memory.
 */

export interface BoltOptions {
  /** Width multiplier (1 = standard hand-cast bolt). */
  thickness?: number;
  /** Seconds the bolt stays alive (including afterglow). */
  lifetime?: number;
  /** Number of forked side branches. */
  branches?: number;
  /** How many times the bolt re-forms with a new jagged path during its life. */
  restrikes?: number;
  /** Jaggedness (0.2 = mild, 0.45 = savage). */
  roughness?: number;
  /** Emit impact flash light / embers / smoke / scorch at the end point. */
  impact?: boolean;
  /** Scorch mark radius at impact (0 = none). */
  scorchRadius?: number;
  /** Peak brightness multiplier. */
  intensity?: number;
}

interface ActiveBolt {
  start: THREE.Vector3;
  end: THREE.Vector3;
  opts: Required<BoltOptions>;
  geometry: THREE.BufferGeometry;
  core: THREE.Mesh;
  glow: THREE.Mesh;
  coreMat: THREE.ShaderMaterial;
  glowMat: THREE.ShaderMaterial;
  age: number;
  restrikeTimes: number[];
  seed: number;
}

interface FlashLight {
  light: THREE.PointLight;
  age: number;
  life: number;
  peak: number;
}

interface SmokePuff {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  vel: THREE.Vector3;
  startScale: number;
  endScale: number;
}

interface ScorchMark {
  mesh: THREE.Mesh;
  age: number;
  life: number;
}

const BOLT_VERT = /* glsl */ `
  attribute vec3 aDir;
  attribute float aSide;
  attribute float aWidth;
  attribute float aT;
  uniform float uWidth;
  varying float vSide;
  varying float vT;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 toCam = normalize(cameraPosition - worldPos.xyz);
    vec3 c = cross(normalize(aDir), toCam);
    float l = length(c);
    vec3 side = l > 1e-4 ? c / l : vec3(0.0, 1.0, 0.0);
    worldPos.xyz += side * aSide * aWidth * uWidth;
    vSide = aSide;
    vT = aT;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BOLT_FRAG = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uHardness;
  uniform float uTime;
  uniform float uSeed;
  uniform float uGrit;
  varying float vSide;
  varying float vT;

  float hash(float n) { return fract(sin(n) * 43758.5453123); }

  void main() {
    float d = clamp(abs(vSide), 0.0, 1.0);
    float profile = pow(max(1.0 - d, 1e-4), uHardness);

    // Gritty crackle: stepped noise along the bolt that re-rolls ~45x per second
    float cell = floor(vT * 120.0 + uSeed * 17.0);
    float tick = floor(uTime * 45.0);
    float n1 = hash(cell + tick * 3.17);
    float n2 = hash(cell * 1.73 + tick * 7.31 + 11.0);
    float crackle = mix(1.0 - uGrit, 1.0, n1);
    // Random dark "breaks" in the plasma channel
    crackle *= step(0.06 * uGrit, n2);

    vec3 col = mix(uColorA, uColorB, smoothstep(0.0, 1.0, d + 0.25 * n1));
    float a = profile * crackle * uOpacity;
    gl_FragColor = vec4(col * uIntensity, a);
  }
`;

function makeBoltMaterial(
  colorA: number,
  colorB: number,
  width: number,
  hardness: number,
  intensity: number,
  grit: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BOLT_VERT,
    fragmentShader: BOLT_FRAG,
    uniforms: {
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uWidth: { value: width },
      uHardness: { value: hardness },
      uIntensity: { value: intensity },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uSeed: { value: Math.random() * 100 },
      uGrit: { value: grit },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function makeRadialTexture(stops: Array<[number, string]>, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 14; i++) {
    const x = size * (0.3 + Math.random() * 0.4);
    const y = size * (0.3 + Math.random() * 0.4);
    const r = size * (0.16 + Math.random() * 0.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(28, 28, 34, 0.42)');
    g.addColorStop(1, 'rgba(28, 28, 34, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeScorchTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(4, 4, 6, 0.95)');
  g.addColorStop(0.35, 'rgba(10, 9, 10, 0.75)');
  g.addColorStop(0.75, 'rgba(18, 16, 16, 0.25)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Radial fractured burn streaks
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  for (let i = 0; i < 26; i++) {
    const ang = Math.random() * Math.PI * 2;
    let x = size / 2;
    let y = size / 2;
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const len = size * (0.25 + Math.random() * 0.22);
    for (let s = 0; s < 6; s++) {
      x += Math.cos(ang + (Math.random() - 0.5) * 0.9) * (len / 6);
      y += Math.sin(ang + (Math.random() - 0.5) * 0.9) * (len / 6);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _perpA = new THREE.Vector3();
const _perpB = new THREE.Vector3();

export class GrittyLightningSystem {
  // Menacing palette: blinding blue-white core, deep cobalt -> bruised violet corona
  public static readonly CORE = 0xeaf2ff;
  public static readonly CORE_EDGE = 0x8fb4ff;
  public static readonly GLOW = 0x1f4dff;
  public static readonly GLOW_EDGE = 0x5a1fd6;

  private scene: THREE.Scene;
  private bolts: ActiveBolt[] = [];
  private flashes: FlashLight[] = [];
  private nextFlash = 0;
  private time = 0;

  // Embers (single pooled Points cloud)
  private static readonly MAX_EMBERS = 700;
  private emberPoints: THREE.Points;
  private emberPos: Float32Array;
  private emberCol: Float32Array;
  private emberVel: Float32Array;
  private emberLife: Float32Array;
  private emberMaxLife: Float32Array;
  private emberCursor = 0;

  // Smoke + scorch pools
  private smokeMat: THREE.SpriteMaterial;
  private smokePool: SmokePuff[] = [];
  private smokeActive: SmokePuff[] = [];
  private scorchGeo: THREE.PlaneGeometry;
  private scorchTex: THREE.CanvasTexture;
  private scorchPool: ScorchMark[] = [];
  private scorchCursor = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Two pooled flash lights created up-front so the light count never changes at runtime
    // (adding/removing lights forces every material to recompile -> frame hitches).
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0x6f86ff, 0, 34, 1.6);
      light.position.set(0, -500, 0);
      scene.add(light);
      this.flashes.push({ light, age: 1, life: 1, peak: 0 });
    }

    const n = GrittyLightningSystem.MAX_EMBERS;
    this.emberPos = new Float32Array(n * 3).fill(-9999);
    this.emberCol = new Float32Array(n * 3);
    this.emberVel = new Float32Array(n * 3);
    this.emberLife = new Float32Array(n);
    this.emberMaxLife = new Float32Array(n).fill(1);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(this.emberPos, 3));
    eg.setAttribute('color', new THREE.BufferAttribute(this.emberCol, 3));
    this.emberPoints = new THREE.Points(
      eg,
      new THREE.PointsMaterial({
        size: 0.16,
        map: makeRadialTexture([
          [0, 'rgba(255,255,255,1)'],
          [0.35, 'rgba(255,255,255,0.6)'],
          [1, 'rgba(255,255,255,0)'],
        ], 32),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.emberPoints.frustumCulled = false;
    scene.add(this.emberPoints);

    this.smokeMat = new THREE.SpriteMaterial({
      map: makeSmokeTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    });

    this.scorchTex = makeScorchTexture();
    this.scorchGeo = new THREE.PlaneGeometry(1, 1);
    this.scorchGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(
        this.scorchGeo,
        new THREE.MeshBasicMaterial({
          map: this.scorchTex,
          transparent: true,
          depthWrite: false,
          opacity: 0,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      );
      mesh.visible = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      this.scorchPool.push({ mesh, age: 0, life: 1 });
    }
  }

  /** Fire a gritty forked lightning bolt from start to end. */
  public strike(start: THREE.Vector3, end: THREE.Vector3, options: BoltOptions = {}): void {
    const opts: Required<BoltOptions> = {
      thickness: options.thickness ?? 1,
      lifetime: options.lifetime ?? 0.3,
      branches: options.branches ?? 3,
      restrikes: options.restrikes ?? 1,
      roughness: options.roughness ?? 0.34,
      impact: options.impact ?? true,
      scorchRadius: options.scorchRadius ?? 0,
      intensity: options.intensity ?? 1,
    };

    // Hard cap: under extreme spam recycle the oldest bolt instead of growing unbounded
    if (this.bolts.length > 48) this.removeBolt(0);

    const geometry = this.buildBoltGeometry(start, end, opts);
    const t = opts.thickness;
    const coreMat = makeBoltMaterial(
      GrittyLightningSystem.CORE,
      GrittyLightningSystem.CORE_EDGE,
      0.055 * t,
      1.6,
      3.4 * opts.intensity,
      0.55,
    );
    const glowMat = makeBoltMaterial(
      GrittyLightningSystem.GLOW,
      GrittyLightningSystem.GLOW_EDGE,
      0.42 * t,
      2.4,
      1.15 * opts.intensity,
      0.35,
    );
    const glow = new THREE.Mesh(geometry, glowMat);
    const core = new THREE.Mesh(geometry, coreMat);
    glow.frustumCulled = false;
    core.frustumCulled = false;
    glow.renderOrder = 5;
    core.renderOrder = 6;
    this.scene.add(glow, core);

    const restrikeTimes: number[] = [];
    for (let i = 0; i < opts.restrikes; i++) {
      restrikeTimes.push(opts.lifetime * (0.22 + 0.28 * i + Math.random() * 0.08));
    }

    this.bolts.push({
      start: start.clone(),
      end: end.clone(),
      opts,
      geometry,
      core,
      glow,
      coreMat,
      glowMat,
      age: 0,
      restrikeTimes,
      seed: Math.random() * 1000,
    });

    if (opts.impact) {
      this.flash(end, 38 * opts.intensity * Math.min(2.2, t), 0.16 + 0.05 * t);
      this.spawnEmbers(end, Math.round(14 * Math.min(3, t)), 1);
      if (Math.random() < 0.6 || t > 1.4) this.spawnSmoke(end, Math.min(3, 0.8 + t * 0.6));
      if (opts.scorchRadius > 0) this.spawnScorch(end, opts.scorchRadius);
    }
  }

  /** Brief harsh light pulse that actually lights up nearby geometry. */
  public flash(pos: THREE.Vector3, peak = 40, life = 0.16): void {
    const f = this.flashes[this.nextFlash];
    this.nextFlash = (this.nextFlash + 1) % this.flashes.length;
    f.light.position.copy(pos);
    f.light.position.y = Math.max(pos.y, 0.6);
    f.age = 0;
    f.life = life;
    f.peak = peak;
    f.light.intensity = peak;
  }

  public spawnEmbers(pos: THREE.Vector3, count: number, speed = 1): void {
    const n = GrittyLightningSystem.MAX_EMBERS;
    for (let i = 0; i < count; i++) {
      const k = this.emberCursor;
      this.emberCursor = (this.emberCursor + 1) % n;
      this.emberPos[k * 3] = pos.x + (Math.random() - 0.5) * 0.3;
      this.emberPos[k * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.3;
      this.emberPos[k * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.3;
      const ang = Math.random() * Math.PI * 2;
      const up = 2 + Math.random() * 6;
      const out = (2 + Math.random() * 9) * speed;
      this.emberVel[k * 3] = Math.cos(ang) * out;
      this.emberVel[k * 3 + 1] = up * speed;
      this.emberVel[k * 3 + 2] = Math.sin(ang) * out;
      const life = 0.35 + Math.random() * 0.6;
      this.emberLife[k] = life;
      this.emberMaxLife[k] = life;
    }
  }

  public spawnSmoke(pos: THREE.Vector3, scale = 1.2): void {
    let puff = this.smokePool.pop();
    if (!puff) {
      if (this.smokeActive.length > 40) return;
      const sprite = new THREE.Sprite(this.smokeMat.clone());
      sprite.renderOrder = 3;
      this.scene.add(sprite);
      puff = {
        sprite,
        age: 0,
        life: 1,
        vel: new THREE.Vector3(),
        startScale: 1,
        endScale: 1,
      };
    }
    puff.sprite.visible = true;
    puff.sprite.position.copy(pos);
    puff.age = 0;
    puff.life = 1.1 + Math.random() * 0.7;
    puff.vel.set((Math.random() - 0.5) * 1.2, 1.4 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2);
    puff.startScale = scale * 0.6;
    puff.endScale = scale * (2.2 + Math.random());
    puff.sprite.material.rotation = Math.random() * Math.PI * 2;
    this.smokeActive.push(puff);
  }

  public spawnScorch(pos: THREE.Vector3, radius: number): void {
    if (pos.y > 3) return; // Only scorch near ground level
    const s = this.scorchPool[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % this.scorchPool.length;
    s.mesh.visible = true;
    s.mesh.position.set(pos.x, 0.06 + Math.random() * 0.01, pos.z);
    s.mesh.rotation.y = Math.random() * Math.PI * 2;
    s.mesh.scale.setScalar(radius * 2);
    s.age = 0;
    s.life = 9;
    (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
  }

  public update(dt: number): void {
    this.time += dt;

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      if (b.age >= b.opts.lifetime) {
        this.removeBolt(i);
        continue;
      }

      // Re-strike: the channel re-forms along a new jagged path with a fresh brightness spike
      if (b.restrikeTimes.length > 0 && b.age >= b.restrikeTimes[0]) {
        b.restrikeTimes.shift();
        this.rebuildBoltGeometry(b);
      }

      const p = b.age / b.opts.lifetime;
      // Stutter flicker: violent on/off strobing early, smoldering afterglow late
      const strobe = Math.sin(b.age * 95 + b.seed) > -0.35 ? 1 : 0.25;
      const envelope = p < 0.12 ? 1 : Math.pow(1 - (p - 0.12) / 0.88, 1.6);
      const sinceRestrike = b.restrikeTimes.length < b.opts.restrikes ? 1 : 0;
      const opacity = envelope * (p < 0.6 ? strobe : 1) * (0.85 + 0.15 * sinceRestrike);

      b.coreMat.uniforms.uOpacity.value = opacity;
      b.glowMat.uniforms.uOpacity.value = opacity * 0.9;
      b.coreMat.uniforms.uTime.value = this.time;
      b.glowMat.uniforms.uTime.value = this.time;
    }

    for (const f of this.flashes) {
      if (f.age >= f.life) {
        f.light.intensity = 0;
        continue;
      }
      f.age += dt;
      const k = Math.max(0, 1 - f.age / f.life);
      // Harsh double-pulse flicker
      f.light.intensity = f.peak * k * k * (Math.random() > 0.3 ? 1 : 0.35);
    }

    // Embers with gravity + drag, colour cooling from white-blue to dull violet
    const n = GrittyLightningSystem.MAX_EMBERS;
    let anyAlive = false;
    for (let k = 0; k < n; k++) {
      if (this.emberLife[k] <= 0) continue;
      anyAlive = true;
      this.emberLife[k] -= dt;
      if (this.emberLife[k] <= 0) {
        this.emberPos[k * 3 + 1] = -9999;
        continue;
      }
      this.emberVel[k * 3 + 1] -= 18 * dt;
      const drag = Math.max(0, 1 - 2.2 * dt);
      this.emberVel[k * 3] *= drag;
      this.emberVel[k * 3 + 2] *= drag;
      this.emberPos[k * 3] += this.emberVel[k * 3] * dt;
      this.emberPos[k * 3 + 1] = Math.max(0.05, this.emberPos[k * 3 + 1] + this.emberVel[k * 3 + 1] * dt);
      this.emberPos[k * 3 + 2] += this.emberVel[k * 3 + 2] * dt;
      const life = this.emberLife[k] / this.emberMaxLife[k];
      this.emberCol[k * 3] = (0.35 + 0.65 * life) * 2.2;
      this.emberCol[k * 3 + 1] = (0.25 + 0.75 * life * life) * 2.2;
      this.emberCol[k * 3 + 2] = 2.6 * (0.6 + 0.4 * life);
    }
    if (anyAlive) {
      (this.emberPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.emberPoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }

    for (let i = this.smokeActive.length - 1; i >= 0; i--) {
      const s = this.smokeActive[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.sprite.visible = false;
        this.smokeActive.splice(i, 1);
        this.smokePool.push(s);
        continue;
      }
      const p = s.age / s.life;
      s.sprite.position.addScaledVector(s.vel, dt);
      s.sprite.scale.setScalar(THREE.MathUtils.lerp(s.startScale, s.endScale, 1 - Math.pow(1 - p, 2)));
      s.sprite.material.opacity = 0.75 * (p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85);
    }

    for (const s of this.scorchPool) {
      if (!s.mesh.visible) continue;
      s.age += dt;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      if (s.age >= s.life) {
        s.mesh.visible = false;
        mat.opacity = 0;
      } else if (s.age > s.life * 0.6) {
        mat.opacity = 0.9 * (1 - (s.age - s.life * 0.6) / (s.life * 0.4));
      }
    }
  }

  public dispose(): void {
    while (this.bolts.length) this.removeBolt(this.bolts.length - 1);
    for (const f of this.flashes) this.scene.remove(f.light);
    this.scene.remove(this.emberPoints);
    this.emberPoints.geometry.dispose();
    (this.emberPoints.material as THREE.Material).dispose();
    for (const s of [...this.smokeActive, ...this.smokePool]) {
      this.scene.remove(s.sprite);
      s.sprite.material.dispose();
    }
    this.smokeMat.dispose();
    for (const s of this.scorchPool) {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    }
    this.scorchGeo.dispose();
    this.scorchTex.dispose();
  }

  private removeBolt(index: number): void {
    const b = this.bolts[index];
    this.scene.remove(b.core, b.glow);
    b.geometry.dispose();
    b.coreMat.dispose();
    b.glowMat.dispose();
    this.bolts.splice(index, 1);
  }

  private rebuildBoltGeometry(b: ActiveBolt): void {
    const fresh = this.buildBoltGeometry(b.start, b.end, b.opts);
    b.geometry.dispose();
    b.geometry = fresh;
    b.core.geometry = fresh;
    b.glow.geometry = fresh;
    b.coreMat.uniforms.uSeed.value = Math.random() * 100;
    b.glowMat.uniforms.uSeed.value = Math.random() * 100;
  }

  /** Midpoint-displacement fractal path between two points. */
  private fractalPath(
    start: THREE.Vector3,
    end: THREE.Vector3,
    roughness: number,
    maxSegLen: number,
  ): THREE.Vector3[] {
    let pts = [start.clone(), end.clone()];
    const span = start.distanceTo(end);
    let disp = span * roughness * 0.5;
    const dir = _tmpV.subVectors(end, start).normalize();
    // Stable perpendicular basis for displacement
    _perpA.set(0, 1, 0);
    if (Math.abs(dir.dot(_perpA)) > 0.9) _perpA.set(1, 0, 0);
    _perpA.cross(dir).normalize();
    _perpB.crossVectors(dir, _perpA).normalize();

    let guard = 0;
    while (guard++ < 7) {
      const segLen = span / (pts.length - 1);
      if (segLen <= maxSegLen) break;
      const next: THREE.Vector3[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        next.push(a);
        const mid = new THREE.Vector3().lerpVectors(a, c, 0.5);
        const ang = Math.random() * Math.PI * 2;
        const mag = (Math.random() * 2 - 1) * disp;
        mid.addScaledVector(_perpA, Math.cos(ang) * mag);
        mid.addScaledVector(_perpB, Math.sin(ang) * mag);
        next.push(mid);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
      disp *= 0.52;
    }
    return pts;
  }

  private buildBoltGeometry(
    start: THREE.Vector3,
    end: THREE.Vector3,
    opts: Required<BoltOptions>,
  ): THREE.BufferGeometry {
    const span = Math.max(0.5, start.distanceTo(end));
    const maxSeg = THREE.MathUtils.clamp(span / 28, 0.18, 2.2);
    const strands: Array<{ pts: THREE.Vector3[]; width: number }> = [];

    const main = this.fractalPath(start, end, opts.roughness, maxSeg);
    strands.push({ pts: main, width: 1 });

    // Forked branches that peel off the main channel and die out
    const mainDir = _tmpV2.subVectors(end, start).normalize().clone();
    for (let i = 0; i < opts.branches; i++) {
      const idx = Math.floor(main.length * (0.15 + Math.random() * 0.65));
      const from = main[Math.min(main.length - 2, idx)];
      const remaining = span * (1 - idx / main.length);
      const len = remaining * (0.25 + Math.random() * 0.35) + 0.6;
      const dev = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(0.9);
      const bdir = mainDir.clone().add(dev).normalize();
      const to = from.clone().addScaledVector(bdir, len);
      const bpts = this.fractalPath(from, to, opts.roughness * 1.2, maxSeg * 0.8);
      strands.push({ pts: bpts, width: 0.45 + Math.random() * 0.2 });

      // Occasional sub-fork for a nastier, more organic look
      if (Math.random() < 0.4 && bpts.length > 4) {
        const sFrom = bpts[Math.floor(bpts.length * 0.5)];
        const sDir = bdir.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)).normalize();
        const sTo = sFrom.clone().addScaledVector(sDir, len * 0.4);
        strands.push({ pts: this.fractalPath(sFrom, sTo, opts.roughness * 1.3, maxSeg * 0.7), width: 0.25 });
      }
    }

    let vertCount = 0;
    let idxCount = 0;
    for (const s of strands) {
      vertCount += s.pts.length * 2;
      idxCount += (s.pts.length - 1) * 6;
    }

    const position = new Float32Array(vertCount * 3);
    const aDir = new Float32Array(vertCount * 3);
    const aSide = new Float32Array(vertCount);
    const aWidth = new Float32Array(vertCount);
    const aT = new Float32Array(vertCount);
    const index = new Uint32Array(idxCount);

    let v = 0;
    let ii = 0;
    for (const s of strands) {
      const n = s.pts.length;
      const base = v;
      for (let i = 0; i < n; i++) {
        const p = s.pts[i];
        const prev = s.pts[Math.max(0, i - 1)];
        const next = s.pts[Math.min(n - 1, i + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const dz = next.z - prev.z;
        const t = i / (n - 1);
        // Taper: thick at the source, ragged thinning toward tips (branches taper to nothing)
        const taper = s.width < 1 ? (1 - t) * s.width : 0.75 + 0.25 * (1 - t);
        const ragged = 0.7 + Math.random() * 0.6;
        for (const side of [-1, 1]) {
          position[v * 3] = p.x;
          position[v * 3 + 1] = p.y;
          position[v * 3 + 2] = p.z;
          aDir[v * 3] = dx;
          aDir[v * 3 + 1] = dy;
          aDir[v * 3 + 2] = dz;
          aSide[v] = side;
          aWidth[v] = Math.max(0.02, taper * ragged);
          aT[v] = t;
          v++;
        }
      }
      for (let i = 0; i < n - 1; i++) {
        const a = base + i * 2;
        index[ii++] = a;
        index[ii++] = a + 1;
        index[ii++] = a + 2;
        index[ii++] = a + 1;
        index[ii++] = a + 3;
        index[ii++] = a + 2;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(aDir, 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
    geo.setAttribute('aWidth', new THREE.BufferAttribute(aWidth, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    return geo;
  }
}
