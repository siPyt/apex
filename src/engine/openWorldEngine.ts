import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import {
  ZombieArchetype,
  PlayerVitalState,
  createInitialPlayerState,
  getScaledZombieStats,
  applyDamageToPlayer,
  regeneratePlayerVitals,
  registerZombieKill,
  registerCivilianSaved,
  computeRadialImpact,
  pickZombieArchetype,
} from './combatMath';
import { TelemetrySnapshot, resolveDistrictName } from './gameState';
import {
  ApexHeroRig,
  RealZombieRig,
  CivilianExactRig,
  buildApexHero,
  buildRealZombie,
  buildRealisticCivilian,
  animateHumanLocomotion,
  poseCalibratedBone,
  synthesizePBRFromImage,
} from './imageCharacterForge';
import {
  BuildingCollider,
  WorldVehicle,
  AnimatedFlamingo,
  ViceCityEnvironment,
  buildViceCityWorld,
  spawnFerrariVehicle,
  spawnSouthBeachFlamingos,
} from './viceCityWorld';
import {
  applyPhotorealisticHDRI,
  createUltraHDSharpenPass,
} from './hdriEnvironment';
import { loadCoreGLBAssets, LoadedGameGLBs } from './glbAssetLoader';
import { soundFX } from './audioSynth';

type ZombieBehaviorRole = 'roving_horde' | 'lone_prowler';

interface RovingHordeDirector {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
}

interface ActiveZombie {
  id: number;
  archetype: ZombieArchetype;
  role: ZombieBehaviorRole;
  hordeId: number;
  hordeOffsetX: number;
  hordeOffsetZ: number;
  wanderAngle: number;
  wanderTimer: number;
  rig: RealZombieRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  speed: number;
  attackRange: number;
  attackCooldown: number;
  attackTimer: number;
  leapCooldown: number;
  ragdollTimer: number;
  animPhase: number;
}

interface ActiveCivilian {
  id: number;
  rig: CivilianExactRig;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  endangered: boolean;
  rescuedTimer: number;
}

interface TransientVFX {
  mesh: THREE.Object3D;
  age: number;
  lifetime: number;
  expandRate?: number;
  fadeOpacity?: boolean;
  velocity?: THREE.Vector3;
}

export interface EngineCallbacks {
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onAnnouncement: (headline: string, subtext?: string) => void;
}

export class ApexOpenWorldEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private sharpenPass!: ShaderPass;
  private sunLight!: THREE.DirectionalLight;

  private physicsWorld!: CANNON.World;
  private worldEnv!: ViceCityEnvironment;
  private glbs: LoadedGameGLBs | null = null;
  private flamingos: AnimatedFlamingo[] = [];

  private vehicles: WorldVehicle[] = [];
  private zombies: ActiveZombie[] = [];
  private rovingHordes: RovingHordeDirector[] = [];
  private civilians: ActiveCivilian[] = [];
  private vfxList: TransientVFX[] = [];
  private zombieRigPool: Record<ZombieArchetype, RealZombieRig[]> = {
    sprinter: [],
    leaper: [],
    brute: [],
  };
  private civilianRigPool: CivilianExactRig[] = [];
  private pendingSpawnQueue: Array<() => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private animTick = 0;

  private hero: ApexHeroRig | null = null;
  private heroAnimPhase = 0;
  private machPoseBlend = 0;
  private prevPlayerYaw = Math.PI;
  private bankRoll = 0;
  private castAnimTimer = 0;
  private castHandSide = 1;
  private clapAnimTimer = 0;
  private adaptiveDprScale = 1.0;
  private playerPos = new THREE.Vector3(0, 1.8, 16);
  private playerVel = new THREE.Vector3();
  private playerYaw = Math.PI;
  private camYaw = 0;
  private camPitch = 0.16;
  private cameraShake = 0;

  private isFlying = true;
  private isBoosting = false;
  private isSlamming = false;
  private spaceHoldTime = 0;

  private heldVehicle: WorldVehicle | null = null;
  private holdTetherLine!: THREE.Line;
  private throwAimLine!: THREE.Line;
  private contrailLeft!: THREE.Line;
  private contrailRight!: THREE.Line;
  private contrailHistoryL: THREE.Vector3[] = [];
  private contrailHistoryR: THREE.Vector3[] = [];

  private vitals: PlayerVitalState = createInitialPlayerState();
  private primaryCooldown = 0;
  private clapCooldown = 0;
  private slamCooldown = 0;
  private zombieSpawnTimer = 0;
  private civilianSpawnTimer = 0;
  private nextEntityId = 1;

  private keys = new Set<string>();
  private mouseDown = false;
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private mobileMove = { x: 0, y: 0 };
  private mobileAscend = 0;
  private mobileFiring = false;

  private rafId = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private telemetryTimer = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private elapsedTotal = 0;

  // Electric Neon-Blue APEX Palette
  private static readonly NEON_BLUE_CORE = 0xdffbff;
  private static readonly NEON_BLUE_BOLT = 0x00e5ff;
  private static readonly NEON_BLUE_DEEP = 0x0088ff;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.initScene();
    this.initWorldAndEntities();
    this.bindInputs();
    this.animate();
  }

  private initScene(): void {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1e182e, 0.00016);

    // Hardware 24/32-bit Early-Z depth buffer (near=0.6, far=12500) — zero custom-shader Z-fighting!
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.6, 12500);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      precision: 'highp',
      logarithmicDepthBuffer: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    // Infinite-resolution atmospheric scattering Sky + 32-bit Radiance .hdr IBL reflections!
    applyPhotorealisticHDRI(this.renderer, this.scene);

    // 64-Bit HDR RGBA16F 4x-MSAA RenderTarget sized cleanly ONCE at (width * dpr) — no dpr² bloat!
    const maxSamples = Math.min(4, this.renderer.capabilities.maxSamples || 0);
    const hdrRenderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.LinearSRGBColorSpace,
      samples: maxSamples,
    });

    this.composer = new EffectComposer(this.renderer, hdrRenderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(width * dpr), Math.floor(height * dpr)),
      0.32,
      0.26,
      0.92,
    );
    this.composer.addPass(bloomPass);

    // ACESFilmic OutputPass BEFORE CAS sharpen so HDR >1.0 highlights are tone-mapped cleanly first!
    this.composer.addPass(new OutputPass());
    this.sharpenPass = createUltraHDSharpenPass(width, height, dpr);
    this.composer.addPass(this.sharpenPass);

    const hemiLight = new THREE.HemisphereLight(0xffb3c6, 0x1e2f52, 0.88);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffbe7b, 2.85);
    this.sunLight.position.set(85, 110, -70);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 260;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.physicsWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -24, 0),
    });
    this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
    this.physicsWorld.defaultContactMaterial.restitution = 0.22;
  }

  private initWorldAndEntities(): void {
    this.worldEnv = buildViceCityWorld(this.scene, this.physicsWorld);

    this.rovingHordes = [
      { id: 1, x: 0, z: -85, dirX: 0, dirZ: 1, speed: 10.5 },
      { id: 2, x: 80, z: 55, dirX: -1, dirZ: 0, speed: 11.0 },
      { id: 3, x: -80, z: -45, dirX: 1, dirZ: 0, speed: 10.2 },
      { id: 4, x: 0, z: 110, dirX: 0, dirZ: -1, speed: 11.4 },
      { id: 5, x: 160, z: -70, dirX: 0, dirZ: 1, speed: 10.8 },
      { id: 6, x: -160, z: 85, dirX: 1, dirZ: 0, speed: 10.6 },
    ];

    // Electric Neon-Blue Car Tether, Ballistic Throw Arc & Mach Contrails!
    this.holdTetherLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 10 }, () => new THREE.Vector3()),
      ),
      new THREE.LineBasicMaterial({ color: ApexOpenWorldEngine.NEON_BLUE_BOLT }),
    );
    this.holdTetherLine.visible = false;
    this.scene.add(this.holdTetherLine);

    this.throwAimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 16 }, () => new THREE.Vector3()),
      ),
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.throwAimLine.visible = false;
    this.scene.add(this.throwAimLine);

    for (let i = 0; i < 18; i++) {
      this.contrailHistoryL.push(this.playerPos.clone());
      this.contrailHistoryR.push(this.playerPos.clone());
    }
    const trailMat = new THREE.LineBasicMaterial({
      color: ApexOpenWorldEngine.NEON_BLUE_BOLT,
      transparent: true,
      opacity: 0.85,
    });
    this.contrailLeft = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(this.contrailHistoryL),
      trailMat,
    );
    this.contrailRight = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(this.contrailHistoryR),
      trailMat,
    );
    this.contrailLeft.frustumCulled = false;
    this.contrailRight.frustumCulled = false;
    this.scene.add(this.contrailLeft, this.contrailRight);

    loadCoreGLBAssets()
      .then((glbs) => {
        if (this.disposed) return;
        this.glbs = glbs;

        // 1. Spawn Real 35k-Triangle Sculpted Human APEX (no chest bolt, neon-blue lightning!)
        this.hero = buildApexHero(glbs.readyPlayer);
        this.hero.root.position.copy(this.playerPos);
        this.scene.add(this.hero.root);

        // 2. Spawn 42 Live Traffic Ferraris with upright seated 3D Civilian Drivers
        const immediateConfigs: Array<{
          axis: 'x' | 'z';
          avenue: number;
          along: number;
          dir: number;
        }> = [
          { axis: 'z', avenue: 0, along: -18, dir: -1 },
          { axis: 'z', avenue: 0, along: -48, dir: 1 },
          { axis: 'z', avenue: 0, along: 42, dir: -1 },
          { axis: 'x', avenue: 0, along: -26, dir: 1 },
          { axis: 'x', avenue: 0, along: 34, dir: -1 },
          { axis: 'z', avenue: 0, along: -85, dir: 1 },
        ];

        const avenues = [-240, -160, -80, 0, 80, 160, 240, 320];
        for (let i = 0; i < 42; i++) {
          let axis: 'x' | 'z';
          let avenue: number;
          let along: number;
          let dir: number;

          if (i < immediateConfigs.length) {
            axis = immediateConfigs[i].axis;
            avenue = immediateConfigs[i].avenue;
            along = immediateConfigs[i].along;
            dir = immediateConfigs[i].dir;
          } else {
            axis = i % 2 === 0 ? 'z' : 'x';
            avenue = avenues[i % avenues.length];
            dir = i % 3 === 0 ? 1 : -1;
            along = -220 + ((i * 37) % 440);
            if (Math.abs(along) < 12) along += 22;
          }

          const laneCoord = avenue + (dir > 0 ? 5.2 : -5.2);
          const vx = axis === 'z' ? laneCoord : along;
          const vz = axis === 'z' ? along : laneCoord;

          const car = spawnFerrariVehicle(
            i + 1,
            glbs.ferrari,
            glbs.readyPlayer,
            vx,
            vz,
            axis,
            laneCoord,
            dir,
            this.scene,
            this.physicsWorld,
          );
          this.vehicles.push(car);
        }

        // 3. Spawn 18 100% Upright Pedestrians + 6 Roving Hordes (9 each = 54) + 22 Lone Zombies!
        for (let c = 0; c < 6; c++) {
          this.spawnSidewalkCivilian();
        }
        for (let h = 1; h <= 6; h++) {
          this.spawnZombie('roving_horde', h);
          this.spawnZombie('roving_horde', h);
        }

        for (let c = 0; c < 10; c++) {
          this.pendingSpawnQueue.push(() => this.spawnSidewalkCivilian());
        }
        for (let h = 1; h <= 6; h++) {
          for (let m = 0; m < 6; m++) {
            const hordeId = h;
            this.pendingSpawnQueue.push(() => this.spawnZombie('roving_horde', hordeId));
          }
        }
        for (let s = 0; s < 14; s++) {
          this.pendingSpawnQueue.push(() => this.spawnZombie('lone_prowler', 0));
        }

        this.flamingos = spawnSouthBeachFlamingos(glbs.flamingo, this.scene);

        this.callbacks.onAnnouncement(
          'APEX ONLINE // NEON-BLUE OVERDRIVE',
          'Fly to 5,500m [SPACE + SHIFT] • [E] Grab & Hurl Ferraris • [Click] Neon-Blue Chain Lightning',
        );
      })
      .catch((err) => {
        console.error('Failed loading GLB assets:', err);
      });
  }

  private bindInputs(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    dom.addEventListener('mouseup', this.handleMouseUp);
    dom.addEventListener('contextmenu', this.preventContext);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  private preventContext = (e: MouseEvent) => e.preventDefault();

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const baseDpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const dpr = Math.max(0.85, baseDpr * this.adaptiveDprScale);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.sharpenPass.uniforms['uTexel'].value.set(
      1 / Math.max(1, w * dpr),
      1 / Math.max(1, h * dpr),
    );
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const code = e.code;
    this.keys.add(code);

    if (code === 'KeyF') {
      this.toggleFlight();
    } else if (code === 'Space') {
      if (!this.isFlying && !this.isPlayerGrounded()) {
        this.isFlying = true;
      }
    } else if (code === 'KeyE') {
      this.triggerCarGrabOrThrow();
    } else if (code === 'KeyQ') {
      this.triggerThunderclap();
    } else if (code === 'KeyG') {
      this.triggerMeteorSlam();
    } else if (code === 'KeyR') {
      this.triggerShazamUltimate();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    const dom = this.renderer.domElement;
    if (
      document.pointerLockElement !== dom &&
      window.matchMedia('(pointer: fine)').matches &&
      dom.requestPointerLock
    ) {
      dom.requestPointerLock();
    }

    if (e.button === 0) {
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (this.heldVehicle) {
        this.throwHeldVehicle();
      } else {
        this.fireChainLightning();
      }
    } else if (e.button === 2) {
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.triggerCarGrabOrThrow();
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement === this.renderer.domElement) {
      this.camYaw -= e.movementX * 0.0028;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + e.movementY * 0.0025,
        -1.46,
        1.46,
      );
      return;
    }
    if (!this.isDraggingLook) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0052;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, -1.46, 1.46);
  };

  private handleMouseUp = (): void => {
    this.mouseDown = false;
    this.isDraggingLook = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    this.camPitch = THREE.MathUtils.clamp(
      this.camPitch + e.deltaY * 0.0005,
      -1.46,
      1.46,
    );
  };

  public setMobileMove(x: number, y: number): void {
    this.mobileMove.x = x;
    this.mobileMove.y = y;
  }

  public rotateCameraByTouch(dx: number, dy: number): void {
    this.camYaw -= dx * 0.0052;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, -1.46, 1.46);
  }

  public setMobileAscend(dir: number): void {
    this.mobileAscend = dir;
    if (dir > 0 && !this.isFlying) {
      this.isFlying = true;
    }
  }

  public setMobileFiring(active: boolean): void {
    this.mobileFiring = active;
    if (active) {
      if (this.heldVehicle) this.throwHeldVehicle();
      else this.fireChainLightning();
    }
  }

  public toggleFlight(): void {
    this.isFlying = !this.isFlying;
    if (this.isFlying) {
      this.playerVel.y = Math.max(this.playerVel.y, 18);
      this.spawnShockwaveRing(
        this.playerPos.clone(),
        ApexOpenWorldEngine.NEON_BLUE_BOLT,
        5.5,
        0.35,
      );
      soundFX.playThunderclap();
    }
  }

  public setBoost(active: boolean): void {
    this.isBoosting = active;
  }

  public async applyCustomTexture(
    role: 'hero' | 'zombie',
    imageUrl: string,
  ): Promise<void> {
    const maps = await synthesizePBRFromImage(
      imageUrl,
      role === 'hero' ? 'neon-blue' : 'crimson-necrotic',
    );
    if (role === 'hero' && this.hero) {
      this.hero.suitMaterial.map = maps.albedoMap;
      this.hero.suitMaterial.normalMap = maps.normalMap;
      this.hero.suitMaterial.emissiveMap = maps.emissiveMap;
      this.hero.suitMaterial.roughnessMap = maps.roughnessMap;
      this.hero.suitMaterial.needsUpdate = true;
    } else {
      for (const z of this.zombies) {
        z.rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.map = maps.albedoMap;
            obj.material.normalMap = maps.normalMap;
            obj.material.needsUpdate = true;
          }
        });
      }
    }
  }

  // --- APEX Electric Neon-Blue Powers ---

  public fireChainLightning(): void {
    if (this.primaryCooldown > 0) return;
    this.primaryCooldown = 0.2;
    this.castAnimTimer = 0.24;
    this.castHandSide *= -1;
    soundFX.playLightningZap();

    const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.45, 0));
    const aimDir = this.getAimDirection();

    let firstTarget: ActiveZombie | null = null;
    let bestScore = Infinity;

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const zPos = new THREE.Vector3(z.x, z.y + 1.1, z.z);
      const toZ = zPos.clone().sub(origin);
      const dist = toZ.length();
      if (dist > 52) continue;
      const align = aimDir.dot(toZ.normalize());
      if (align > 0.3 || dist < 9) {
        const score = dist * (1.35 - Math.max(0, align));
        if (score < bestScore) {
          bestScore = score;
          firstTarget = z;
        }
      }
    }

    if (!firstTarget) {
      const endPt = origin.clone().addScaledVector(aimDir, 44);
      if (endPt.y < 0.2 && this.playerPos.y < 40) endPt.y = 0.2;
      this.spawnJaggedLightningArc(
        origin,
        endPt,
        ApexOpenWorldEngine.NEON_BLUE_BOLT,
        0.22,
      );
      this.spawnSparkBurst(endPt, ApexOpenWorldEngine.NEON_BLUE_BOLT, 14);
      return;
    }

    const hitSet = new Set<number>();
    let prevPoint = origin;
    let current: ActiveZombie | null = firstTarget;

    for (let hop = 0; hop < 6 && current; hop++) {
      hitSet.add(current.id);
      const targetPt = new THREE.Vector3(current.x, current.y + 1.1, current.z);
      this.spawnJaggedLightningArc(
        prevPoint,
        targetPt,
        hop === 0
          ? ApexOpenWorldEngine.NEON_BLUE_CORE
          : ApexOpenWorldEngine.NEON_BLUE_BOLT,
        0.25,
      );
      this.spawnSparkBurst(targetPt, ApexOpenWorldEngine.NEON_BLUE_BOLT, 12);

      const dmg = hop === 0 ? 115 : 80;
      const knockDir = targetPt.clone().sub(origin).setY(0).normalize();
      this.damageZombie(current, dmg, knockDir.multiplyScalar(18).setY(7.5));

      prevPoint = targetPt;
      let nextCandidate: ActiveZombie | null = null;
      let nearest = 15.0;
      for (const other of this.zombies) {
        if (other.hp <= 0 || hitSet.has(other.id)) continue;
        const d = Math.hypot(other.x - current.x, other.z - current.z);
        if (d < nearest) {
          nearest = d;
          nextCandidate = other;
        }
      }
      current = nextCandidate;
    }
  }

  public triggerCarGrabOrThrow(): void {
    if (this.heldVehicle) {
      this.throwHeldVehicle();
      return;
    }

    let closest: WorldVehicle | null = null;
    let bestDist = 18.0;
    for (const v of this.vehicles) {
      if (v.exploded) continue;
      const dist = Math.hypot(
        v.body.position.x - this.playerPos.x,
        v.body.position.y - this.playerPos.y,
        v.body.position.z - this.playerPos.z,
      );
      if (dist < bestDist) {
        bestDist = dist;
        closest = v;
      }
    }

    if (closest) {
      if (closest.hasDriver) {
        closest.hasDriver = false;
        closest.driverMesh.visible = false;
        this.spawnSidewalkCivilian(
          closest.body.position.x + 2.2,
          closest.body.position.z,
          true,
        );
      }

      this.heldVehicle = closest;
      closest.isHeld = true;
      closest.isThrown = false;
      closest.body.collisionResponse = false;
      soundFX.playLightningZap();
      this.spawnShockwaveRing(
        new THREE.Vector3(
          closest.body.position.x,
          closest.body.position.y,
          closest.body.position.z,
        ),
        ApexOpenWorldEngine.NEON_BLUE_BOLT,
        4.5,
        0.28,
      );
    }
  }

  private throwHeldVehicle(): void {
    const car = this.heldVehicle;
    if (!car) return;
    this.heldVehicle = null;
    car.isHeld = false;
    car.isThrown = true;
    car.body.collisionResponse = true;
    this.holdTetherLine.visible = false;
    this.throwAimLine.visible = false;

    const aimDir = this.getAimDirection();
    if (!this.isFlying && aimDir.y < 0.06) {
      aimDir.y = 0.09;
      aimDir.normalize();
    }

    const launchSpeed = 84;
    car.body.velocity.set(
      aimDir.x * launchSpeed,
      aimDir.y * launchSpeed,
      aimDir.z * launchSpeed,
    );
    car.body.angularVelocity.set(3.5, 2.0, 4.2);

    soundFX.playThunderclap();
    this.cameraShake = Math.max(this.cameraShake, 0.45);
  }

  public triggerThunderclap(): void {
    if (this.clapCooldown > 0) return;
    this.clapCooldown = 2.0;
    this.clapAnimTimer = 0.38;
    soundFX.playThunderclap();
    this.cameraShake = Math.max(this.cameraShake, 0.6);

    const forward = this.getAimDirection().setY(0).normalize();
    const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0));

    for (let i = 1; i <= 3; i++) {
      const ringPos = origin.clone().addScaledVector(forward, i * 6.5);
      this.spawnShockwaveRing(ringPos, 0x67e8f9, 4.5 + i * 3.5, 0.36);
    }

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const toZ = new THREE.Vector3(z.x - origin.x, 0, z.z - origin.z);
      const dist = toZ.length();
      if (dist > 30 || dist < 0.01) continue;
      if (forward.dot(toZ.clone().normalize()) > -0.15) {
        const impact = computeRadialImpact(dist, 30, 190, 40);
        if (impact.hit) {
          this.damageZombie(
            z,
            impact.damage,
            toZ.normalize().multiplyScalar(impact.impulse).setY(14),
          );
        }
      }
    }

    for (const v of this.vehicles) {
      if (v.isHeld || v.exploded) continue;
      const toV = new THREE.Vector3(
        v.body.position.x - origin.x,
        0,
        v.body.position.z - origin.z,
      );
      const dist = toV.length();
      if (dist < 25 && forward.dot(toV.clone().normalize()) > 0) {
        const push = toV.normalize().multiplyScalar(34);
        v.body.velocity.set(push.x, 14, push.z);
        v.body.angularVelocity.set(5, 3, 4);
      }
    }
  }

  public triggerMeteorSlam(): void {
    if (this.slamCooldown > 0) return;
    this.slamCooldown = 2.5;
    if (this.playerPos.y < 6) this.playerPos.y += 9;
    this.isFlying = false;
    this.isSlamming = true;
    const diveSpeed = Math.min(220, 75 + this.playerPos.y * 0.25);
    this.playerVel.set(0, -diveSpeed, 0);
    soundFX.playLightningZap();
  }

  private executeMeteorImpact(impactSpeed: number): void {
    this.isSlamming = false;
    const altitudeBoost = Math.min(2.5, Math.max(1.0, impactSpeed / 70));
    const blastRadius = 24 * altitudeBoost;

    this.cameraShake = Math.max(this.cameraShake, 0.95 * altitudeBoost);
    soundFX.playCarExplosion(altitudeBoost > 1.4);
    soundFX.playLightningZap();

    const center = this.playerPos.clone();
    this.spawnShockwaveRing(
      center,
      ApexOpenWorldEngine.NEON_BLUE_BOLT,
      blastRadius,
      0.6,
    );
    this.spawnSparkBurst(
      center.clone().add(new THREE.Vector3(0, 0.8, 0)),
      ApexOpenWorldEngine.NEON_BLUE_CORE,
      36,
    );

    for (let a = 0; a < 10; a++) {
      const ang = (a / 10) * Math.PI * 2;
      const outer = center.clone().add(
        new THREE.Vector3(
          Math.cos(ang) * (blastRadius * 0.8),
          0.5,
          Math.sin(ang) * (blastRadius * 0.8),
        ),
      );
      this.spawnJaggedLightningArc(
        center.clone().add(new THREE.Vector3(0, 1.0, 0)),
        outer,
        ApexOpenWorldEngine.NEON_BLUE_BOLT,
        0.42,
      );
    }

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const dist = Math.hypot(z.x - center.x, z.z - center.z);
      const impact = computeRadialImpact(
        dist,
        blastRadius,
        360 * altitudeBoost,
        44 * altitudeBoost,
      );
      if (impact.hit) {
        const dir = new THREE.Vector3(z.x - center.x, 0, z.z - center.z)
          .normalize()
          .multiplyScalar(impact.impulse)
          .setY(18);
        this.damageZombie(z, impact.damage, dir);
      }
    }
  }

  public triggerShazamUltimate(): void {
    if (this.vitals.wrath < 100) return;
    this.vitals = { ...this.vitals, wrath: 0 };

    soundFX.playShazamSkyBolt();
    this.cameraShake = 1.4;

    const strikePos = this.playerPos.clone();
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 5.2, 600, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x80f8ff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      }),
    );
    pillar.position.set(strikePos.x, strikePos.y + 260, strikePos.z);
    this.scene.add(pillar);
    this.vfxList.push({ mesh: pillar, age: 0, lifetime: 0.9, fadeOpacity: true });

    this.spawnShockwaveRing(
      strikePos,
      ApexOpenWorldEngine.NEON_BLUE_BOLT,
      42,
      0.8,
    );
    this.spawnSparkBurst(
      strikePos.clone().add(new THREE.Vector3(0, 1.5, 0)),
      ApexOpenWorldEngine.NEON_BLUE_CORE,
      48,
    );

    this.callbacks.onAnnouncement(
      'APEX SURGE!! NEON MEGA-BOLT',
      'Orbital neon-blue plasma pillar vaporizes all surrounding infected!',
    );

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const dist = Math.hypot(z.x - strikePos.x, z.z - strikePos.z);
      const impact = computeRadialImpact(dist, 45, 950, 52);
      if (impact.hit) {
        const dir = new THREE.Vector3(z.x - strikePos.x, 0, z.z - strikePos.z)
          .normalize()
          .multiplyScalar(impact.impulse)
          .setY(24);
        this.damageZombie(z, impact.damage, dir);
      }
    }

    for (const v of this.vehicles) {
      if (v.isHeld || v.exploded) continue;
      const dist = Math.hypot(
        v.body.position.x - strikePos.x,
        v.body.position.z - strikePos.z,
      );
      if (dist < 28) this.detonateVehicle(v);
    }
  }

  private detonateVehicle(v: WorldVehicle): void {
    if (v.exploded) return;
    v.exploded = true;
    v.isThrown = false;
    v.hasDriver = false;
    v.driverMesh.visible = false;
    v.respawnTimer = 6.5;
    v.paintMat.color.setHex(0x181616);
    v.paintMat.roughness = 0.92;
    v.paintMat.metalness = 0.12;
    v.paintMat.clearcoat = 0.0;

    const pos = new THREE.Vector3(v.body.position.x, v.body.position.y, v.body.position.z);
    soundFX.playCarExplosion(true);
    this.cameraShake = Math.max(this.cameraShake, 0.9);

    const fireBall = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 18, 16),
      new THREE.MeshBasicMaterial({
        color: 0xff6d00,
        transparent: true,
        opacity: 0.95,
      }),
    );
    fireBall.position.copy(pos);
    this.scene.add(fireBall);
    this.vfxList.push({
      mesh: fireBall,
      age: 0,
      lifetime: 0.62,
      expandRate: 15.5,
      fadeOpacity: true,
    });

    this.spawnShockwaveRing(pos, 0x00e5ff, 24, 0.52);
    this.spawnSparkBurst(pos, 0xffaa00, 34);

    v.body.velocity.y += 16;
    v.body.angularVelocity.set(6, 5, 4);

    this.vitals = {
      ...this.vitals,
      carsDestroyed: this.vitals.carsDestroyed + 1,
    };

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const dist = Math.hypot(z.x - pos.x, z.z - pos.z);
      const impact = computeRadialImpact(dist, 24, 560, 48);
      if (impact.hit) {
        const kb = new THREE.Vector3(z.x - pos.x, 0, z.z - pos.z)
          .normalize()
          .multiplyScalar(impact.impulse)
          .setY(20);
        this.damageZombie(z, impact.damage, kb);
      }
    }
  }

  private acquireCivilianRig(seed: number): CivilianExactRig {
    const pooled = this.civilianRigPool.pop();
    if (pooled) {
      pooled.root.visible = true;
      pooled.beaconMesh.visible = false;
      return pooled;
    }
    const created = buildRealisticCivilian(this.glbs!.readyPlayer, seed);
    this.scene.add(created.root);
    return created;
  }

  private releaseCivilianRig(rig: CivilianExactRig): void {
    rig.root.visible = false;
    rig.beaconMesh.visible = false;
    this.civilianRigPool.push(rig);
  }

  private acquireZombieRig(archetype: ZombieArchetype): RealZombieRig {
    const pooled = this.zombieRigPool[archetype].pop();
    if (pooled) {
      pooled.root.visible = true;
      pooled.hpBarGroup.visible = false;
      pooled.hpBarFill.scale.x = 1;
      pooled.hpBarFill.position.x = 0;
      return pooled;
    }
    const created = buildRealZombie(this.glbs!.readyPlayer, archetype);
    this.scene.add(created.root);
    return created;
  }

  private releaseZombieRig(archetype: ZombieArchetype, rig: RealZombieRig): void {
    rig.root.visible = false;
    rig.hpBarGroup.visible = false;
    this.zombieRigPool[archetype].push(rig);
  }

  private spawnSidewalkCivilian(
    exactX?: number,
    exactZ?: number,
    panicked = false,
  ): void {
    if (!this.glbs || this.civilians.length >= 16) return;

    let cx = exactX ?? 0;
    let cz = exactZ ?? 0;

    if (exactX === undefined || exactZ === undefined) {
      const baseAveX =
        Math.round(THREE.MathUtils.clamp(this.playerPos.x, -800, 280) / 80) * 80;
      const offsetAve = ((this.nextEntityId % 3) - 1) * 80;
      const sidewalkSide = this.nextEntityId % 2 === 0 ? 15.5 : -15.5;
      cx = THREE.MathUtils.clamp(baseAveX + offsetAve + sidewalkSide, -1040, 335);
      cz =
        THREE.MathUtils.clamp(this.playerPos.z, -1000, 1000) +
        (Math.random() - 0.5) * 180;
    }

    const id = this.nextEntityId++;
    const rig = this.acquireCivilianRig(id);
    rig.root.position.set(cx, 0, cz);

    this.civilians.push({
      id,
      rig,
      x: cx,
      z: cz,
      dirX: 0,
      dirZ: id % 2 === 0 ? 1 : -1,
      speed: panicked ? 7.8 : 4.2 + Math.random() * 2.2,
      endangered: panicked,
      rescuedTimer: 0,
    });
  }

  private spawnZombie(role: ZombieBehaviorRole, hordeId: number): void {
    if (!this.glbs || this.zombies.length >= 62) return;

    const archetype = pickZombieArchetype(this.vitals.threatLevel, Math.random());
    const stats = getScaledZombieStats(archetype, this.vitals.threatLevel);

    let sx = 0;
    let sz = 0;
    let hordeOffsetX = 0;
    let hordeOffsetZ = 0;

    if (role === 'roving_horde') {
      const horde =
        this.rovingHordes.find((h) => h.id === hordeId) || this.rovingHordes[0];
      const ang = Math.random() * Math.PI * 2;
      const r = 4.0 + Math.random() * 12.0;
      hordeOffsetX = Math.cos(ang) * r;
      hordeOffsetZ = Math.sin(ang) * r;
      sx = horde.x + hordeOffsetX;
      sz = horde.z + hordeOffsetZ;
    } else {
      const anchorX = THREE.MathUtils.clamp(this.playerPos.x, -960, 320);
      const anchorZ = THREE.MathUtils.clamp(this.playerPos.z, -1100, 1100);
      for (let attempt = 0; attempt < 12; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 35 + Math.random() * 130;
        sx = anchorX + Math.cos(ang) * dist;
        sz = anchorZ + Math.sin(ang) * dist;
        if (!this.worldEnv.queryBuildingAt(sx, sz, 1.8)) break;
      }
    }

    const id = this.nextEntityId++;
    const rig = this.acquireZombieRig(archetype);
    rig.root.position.set(sx, 0, sz);

    this.zombies.push({
      id,
      archetype,
      role,
      hordeId,
      hordeOffsetX,
      hordeOffsetZ,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 2 + Math.random() * 4,
      rig,
      x: sx,
      y: 0,
      z: sz,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      speed: stats.speed * (0.88 + Math.random() * 0.2),
      attackRange: stats.attackRange,
      attackCooldown: stats.attackCooldown,
      attackTimer: 0,
      leapCooldown: 2 + Math.random() * 2.5,
      ragdollTimer: 0,
      animPhase: Math.random() * Math.PI * 2,
    });
  }

  private damageZombie(z: ActiveZombie, amount: number, knockback: THREE.Vector3): void {
    if (z.hp <= 0) return;
    z.hp -= amount;
    z.vx = knockback.x;
    z.vy = knockback.y;
    z.vz = knockback.z;
    z.ragdollTimer = 0.52;

    z.rig.hpBarGroup.visible = true;
    const pct = Math.max(0.01, z.hp / z.maxHp);
    z.rig.hpBarFill.scale.x = pct;
    z.rig.hpBarFill.position.x = -(1 - pct) * 0.42;

    if (z.hp <= 0) {
      this.vitals = registerZombieKill(this.vitals, z.archetype);
      this.spawnSparkBurst(
        new THREE.Vector3(z.x, z.y + 1.1, z.z),
        ApexOpenWorldEngine.NEON_BLUE_BOLT,
        12,
      );

      for (const civ of this.civilians) {
        if (civ.rescuedTimer <= 0 && civ.endangered) {
          if (Math.hypot(civ.x - z.x, civ.z - z.z) < 22) {
            this.completeCivilianRescue(civ);
            break;
          }
        }
      }
    }
  }

  private completeCivilianRescue(civ: ActiveCivilian): void {
    civ.endangered = false;
    civ.rescuedTimer = 4.5;
    this.vitals = registerCivilianSaved(this.vitals);
    this.spawnShockwaveRing(new THREE.Vector3(civ.x, 0.25, civ.z), 0x00e5ff, 5.5, 0.45);
    this.spawnSparkBurst(new THREE.Vector3(civ.x, 1.5, civ.z), 0x80f8ff, 16);
    this.callbacks.onAnnouncement(
      `CIVILIAN SAVED! +1,000+ PTS`,
      `Citizens Rescued: ${this.vitals.civiliansSaved}`,
    );
  }

  private getAimDirection(): THREE.Vector3 {
    return new THREE.Vector3(
      -Math.sin(this.camYaw) * Math.cos(this.camPitch),
      -Math.sin(this.camPitch),
      -Math.cos(this.camYaw) * Math.cos(this.camPitch),
    ).normalize();
  }

  private spawnJaggedLightningArc(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex: number,
    lifetime = 0.22,
  ): void {
    const segments = 10;
    const pts: THREE.Vector3[] = [];
    const span = start.distanceTo(end);
    const jitter = Math.min(1.6, span * 0.08);

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = new THREE.Vector3().lerpVectors(start, end, t);
      if (i > 0 && i < segments) {
        p.x += (Math.random() - 0.5) * jitter * 2;
        p.y += (Math.random() - 0.5) * jitter * 2;
        p.z += (Math.random() - 0.5) * jitter * 2;
      }
      pts.push(p);
    }

    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 1 }),
    );
    this.scene.add(line);
    this.vfxList.push({ mesh: line, age: 0, lifetime, fadeOpacity: true });
  }

  private spawnShockwaveRing(
    center: THREE.Vector3,
    colorHex: number,
    targetRadius: number,
    lifetime: number,
  ): void {
    const geo = new THREE.RingGeometry(0.5, 1.1, 32);
    geo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      }),
    );
    ring.position.set(center.x, Math.max(0.18, center.y), center.z);
    this.scene.add(ring);
    this.vfxList.push({
      mesh: ring,
      age: 0,
      lifetime,
      expandRate: targetRadius / lifetime,
      fadeOpacity: true,
    });
  }

  private spawnSparkBurst(center: THREE.Vector3, colorHex: number, count: number): void {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = center.x + (Math.random() - 0.5) * 1.6;
      positions[i * 3 + 1] = center.y + (Math.random() - 0.5) * 1.6;
      positions[i * 3 + 2] = center.z + (Math.random() - 0.5) * 1.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: colorHex,
        size: 0.42,
        transparent: true,
        opacity: 1,
      }),
    );
    this.scene.add(pts);
    this.vfxList.push({
      mesh: pts,
      age: 0,
      lifetime: 0.35,
      fadeOpacity: true,
      velocity: new THREE.Vector3(0, 3.6, 0),
    });
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    this.animTick++;

    // Frame-sliced progressive spawn queue (zero startup freeze!)
    for (let s = 0; s < 3 && this.pendingSpawnQueue.length > 0; s++) {
      const task = this.pendingSpawnQueue.shift();
      if (task) task();
    }

    const rawDt = this.clock.getDelta();
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsedTotal += dt;

    this.updatePlayerAndFlight(dt);
    this.physicsWorld.step(1 / 60, dt, 3);
    this.updateVehicles(dt);
    this.updateCivilians(dt);
    this.updateRovingHordesAndZombies(dt);
    this.updateFlamingos(dt);
    this.updateVFX(dt);
    this.updateCamera(dt);

    this.worldEnv.waterNormals.offset.x += dt * 0.022;
    this.worldEnv.waterNormals.offset.y += dt * 0.015;
    for (let i = 0; i < this.worldEnv.yachts.length; i++) {
      const y = this.worldEnv.yachts[i];
      y.position.y = -0.22 + Math.sin(this.elapsedTotal * 1.6 + i) * 0.16;
      y.rotation.z = Math.cos(this.elapsedTotal * 1.2 + i) * 0.03;
    }
    this.worldEnv.cloudGroup.position.x = Math.sin(this.elapsedTotal * 0.015) * 140;

    this.composer.render();
    this.emitTelemetryIfDue(rawDt);
  };

  private updateFlamingos(dt: number): void {
    for (const f of this.flamingos) {
      f.mixer.update(dt);
      f.angle += f.speed * dt;
      const fx = 365 + Math.cos(f.angle) * f.radius;
      const fz = Math.sin(f.angle) * (f.radius * 1.6);
      f.mesh.position.set(fx, f.alt + Math.sin(this.elapsedTotal * 2 + f.angle) * 1.5, fz);
      f.mesh.rotation.y = -f.angle;
    }
  }

  private updatePlayerAndFlight(dt: number): void {
    this.primaryCooldown = Math.max(0, this.primaryCooldown - dt);
    this.clapCooldown = Math.max(0, this.clapCooldown - dt);
    this.slamCooldown = Math.max(0, this.slamCooldown - dt);

    this.vitals = regeneratePlayerVitals(this.vitals, dt, 10);

    if ((this.mouseDown || this.mobileFiring) && !this.heldVehicle && this.primaryCooldown <= 0) {
      this.fireChainLightning();
    }

    if (this.keys.has('Space') || this.mobileAscend > 0) {
      this.spaceHoldTime += dt;
      if (!this.isFlying && this.spaceHoldTime > 0.14) {
        this.isFlying = true;
      }
    } else {
      this.spaceHoldTime = 0;
    }

    let moveForward = -this.mobileMove.y;
    let moveRight = this.mobileMove.x;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveForward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveRight -= 1;

    const len = Math.hypot(moveForward, moveRight);
    if (len > 1) {
      moveForward /= len;
      moveRight /= len;
    }

    const boostRequested =
      this.isBoosting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const isMoving = Math.abs(moveForward) > 0.04 || Math.abs(moveRight) > 0.04;

    if (!this.isSlamming) {
      if (this.isFlying) {
        const aim3D = this.getAimDirection();
        const right3D = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

        const flySpeed = boostRequested ? 175 : 54;
        const vertSpeed = boostRequested ? 155 : 52;

        let vertInput = this.mobileAscend;
        if (this.keys.has('Space')) vertInput += 1;
        if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) vertInput -= 1;

        const targetVel = new THREE.Vector3()
          .addScaledVector(aim3D, moveForward * flySpeed)
          .addScaledVector(right3D, moveRight * (flySpeed * 0.85));
        targetVel.y += vertInput * vertSpeed;

        this.playerVel.lerp(targetVel, Math.min(1, dt * 7.5));
      } else {
        const camFwdX = -Math.sin(this.camYaw);
        const camFwdZ = -Math.cos(this.camYaw);
        const camRightX = Math.cos(this.camYaw);
        const camRightZ = -Math.sin(this.camYaw);
        const runSpeed = boostRequested ? 28 : 16;

        this.playerVel.x = THREE.MathUtils.lerp(
          this.playerVel.x,
          (camFwdX * moveForward + camRightX * moveRight) * runSpeed,
          dt * 10,
        );
        this.playerVel.z = THREE.MathUtils.lerp(
          this.playerVel.z,
          (camFwdZ * moveForward + camRightZ * moveRight) * runSpeed,
          dt * 10,
        );

        if (this.keys.has('Space') && this.isPlayerGrounded()) {
          this.playerVel.y = 16;
        }
        this.playerVel.y -= 34 * dt;
      }
    }

    const nextX = THREE.MathUtils.clamp(this.playerPos.x + this.playerVel.x * dt, -5500, 5500);
    const nextZ = THREE.MathUtils.clamp(this.playerPos.z + this.playerVel.z * dt, -5500, 5500);
    let nextY = Math.min(5500, this.playerPos.y + this.playerVel.y * dt);

    let supportFloor = this.getGroundSupportHeight(nextX, nextZ);
    const bHit: BuildingCollider | null = this.worldEnv.queryBuildingAt(nextX, nextZ, 0.55);

    if (bHit) {
      if (this.playerPos.y >= bHit.roofY - 1.2) {
        supportFloor = bHit.roofY;
        this.playerPos.x = nextX;
        this.playerPos.z = nextZ;
      } else {
        if (!this.worldEnv.queryBuildingAt(nextX, this.playerPos.z, 0.55)) {
          this.playerPos.x = nextX;
        }
        if (!this.worldEnv.queryBuildingAt(this.playerPos.x, nextZ, 0.55)) {
          this.playerPos.z = nextZ;
        }
      }
    } else {
      this.playerPos.x = nextX;
      this.playerPos.z = nextZ;
    }

    if (nextY <= supportFloor) {
      const impactSpeed = Math.abs(this.playerVel.y);
      nextY = supportFloor;
      if (this.isSlamming || (impactSpeed > 95 && !this.isFlying)) {
        this.playerPos.y = supportFloor;
        this.executeMeteorImpact(impactSpeed);
      }
      this.playerVel.y = Math.max(0, this.playerVel.y);
    }
    this.playerPos.y = nextY;

    if (this.heldVehicle || this.mouseDown) {
      const aimYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
      this.smoothRotatePlayerYaw(aimYaw, dt * 18);
    } else if (Math.hypot(this.playerVel.x, this.playerVel.z) > 2.0) {
      const moveYaw = Math.atan2(this.playerVel.x, this.playerVel.z);
      this.smoothRotatePlayerYaw(moveYaw, dt * 12);
    }

    this.animateApexRig(dt, isMoving, boostRequested);

    this.sunLight.position.set(
      this.playerPos.x + 75,
      this.playerPos.y + 100,
      this.playerPos.z - 60,
    );
    this.sunLight.target.position.copy(this.playerPos);

    if (this.heldVehicle) {
      const holdPos = this.playerPos
        .clone()
        .add(new THREE.Vector3(0, 3.65 + Math.sin(this.elapsedTotal * 5) * 0.12, 0));
      this.heldVehicle.body.position.set(holdPos.x, holdPos.y, holdPos.z);
      this.heldVehicle.body.velocity.set(0, 0, 0);
      this.heldVehicle.body.quaternion.setFromEuler(
        -this.camPitch * 0.45,
        this.playerYaw,
        0,
      );

      this.holdTetherLine.visible = true;
      const tAttr = this.holdTetherLine.geometry.attributes.position as THREE.BufferAttribute;
      const handPt = this.playerPos.clone().add(new THREE.Vector3(0, 1.85, 0));
      for (let i = 0; i < tAttr.count; i++) {
        const t = i / (tAttr.count - 1);
        tAttr.setXYZ(
          i,
          THREE.MathUtils.lerp(handPt.x, holdPos.x, t) + (Math.random() - 0.5) * 0.25,
          THREE.MathUtils.lerp(handPt.y, holdPos.y, t),
          THREE.MathUtils.lerp(handPt.z, holdPos.z, t) + (Math.random() - 0.5) * 0.25,
        );
      }
      tAttr.needsUpdate = true;

      this.throwAimLine.visible = true;
      const aimDir = this.getAimDirection();
      const aAttr = this.throwAimLine.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < aAttr.count; i++) {
        const stepT = i * 0.045;
        const px = holdPos.x + aimDir.x * 84 * stepT;
        const py = holdPos.y + aimDir.y * 84 * stepT - 0.5 * 24 * stepT * stepT;
        const pz = holdPos.z + aimDir.z * 84 * stepT;
        aAttr.setXYZ(i, px, Math.max(0.2, py), pz);
      }
      aAttr.needsUpdate = true;
    }
  }

  private getGroundSupportHeight(x: number, z: number): number {
    const onPeninsula = x >= -1120 && x <= 415 && Math.abs(z) <= 1280;
    const onBridge = x >= 320 && x <= 810 && Math.abs(z) <= 13;
    const onStarIsland = x >= 800 && x <= 1280 && Math.abs(z) <= 480;
    if (onBridge) return 1.0;
    if (onPeninsula || onStarIsland) return 0;
    return 0.1;
  }

  private isPlayerGrounded(): boolean {
    const b = this.worldEnv.queryBuildingAt(this.playerPos.x, this.playerPos.z, 0.45);
    const floor =
      b && this.playerPos.y >= b.roofY - 0.6
        ? b.roofY
        : this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z);
    return Math.abs(this.playerPos.y - floor) < 0.22;
  }

  private smoothRotatePlayerYaw(targetYaw: number, rate: number): void {
    let diff = targetYaw - this.playerYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.playerYaw += diff * Math.min(1, rate);
  }

  private animateApexRig(dt: number, isMoving: boolean, boosting: boolean): void {
    if (!this.hero) return;
    this.hero.root.position.copy(this.playerPos);
    this.hero.root.rotation.y = this.playerYaw;
    this.hero.contactShadow.visible = this.isPlayerGrounded();

    this.castAnimTimer = Math.max(0, this.castAnimTimer - dt);
    this.clapAnimTimer = Math.max(0, this.clapAnimTimer - dt);

    const totalSpeed = this.playerVel.length();
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const b = this.hero.bones;

    // Natural human head-tracking toward camera aim reticle!
    const aimYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
    let relHeadYaw = aimYaw - this.playerYaw;
    while (relHeadYaw > Math.PI) relHeadYaw -= Math.PI * 2;
    while (relHeadYaw < -Math.PI) relHeadYaw += Math.PI * 2;
    relHeadYaw = THREE.MathUtils.clamp(relHeadYaw * 0.65, -0.52, 0.52);
    const relHeadPitch = THREE.MathUtils.clamp(this.camPitch * 0.45, -0.36, 0.4);

    // Smoothly blend into horizontal two-fist Superman pose when Mach flying!
    const wantsMachSuperman =
      this.isFlying && !this.heldVehicle && boosting && totalSpeed > 28;
    this.machPoseBlend = THREE.MathUtils.lerp(
      this.machPoseBlend,
      wantsMachSuperman ? 1.0 : 0.0,
      Math.min(1, dt * 7.0),
    );
    const m = this.machPoseBlend;

    // Smooth banking roll when turning in flight or sprinting sharply
    let yawDelta = this.playerYaw - this.prevPlayerYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    this.prevPlayerYaw = this.playerYaw;
    const turnRate = -yawDelta / Math.max(0.001, dt);
    const targetBank = this.isFlying
      ? THREE.MathUtils.clamp(turnRate * 0.14, -0.52, 0.52)
      : THREE.MathUtils.clamp(turnRate * 0.045 * Math.min(1, horizSpeed / 14), -0.16, 0.16);
    this.bankRoll = THREE.MathUtils.lerp(this.bankRoll, targetBank, Math.min(1, dt * 8));

    if (this.isSlamming) {
      // Aggressive downward fist-first Meteor Slam dive posture!
      this.machPoseBlend = 0;
      this.hero.modelPivot.rotation.x = THREE.MathUtils.lerp(
        this.hero.modelPivot.rotation.x,
        0.48,
        Math.min(1, dt * 12),
      );
      this.hero.modelPivot.rotation.z = 0;
      this.hero.modelPivot.position.set(0, 0, 0);
      poseCalibratedBone(b.spine, 0.36, 0, -0.18);
      poseCalibratedBone(b.head, 0.25);
      poseCalibratedBone(b.rightArm, -2.55, 0.22);
      poseCalibratedBone(b.rightForeArm, -0.18);
      poseCalibratedBone(b.leftArm, 0.45, -0.35);
      poseCalibratedBone(b.leftForeArm, -0.85);
      poseCalibratedBone(b.leftUpLeg, -0.78);
      poseCalibratedBone(b.leftLeg, 1.15);
      poseCalibratedBone(b.rightUpLeg, -0.32);
      poseCalibratedBone(b.rightLeg, 0.65);
    } else if (this.isFlying) {
      // Natural weightless levitation sway + velocity-driven cruise lean -> full 90° horizontal Mach Superman!
      const t = this.elapsedTotal;
      const breath = Math.sin(t * 2.1);
      const drift = Math.sin(t * 1.35 + 0.9);

      const climbAngle =
        totalSpeed > 5
          ? Math.asin(THREE.MathUtils.clamp(this.playerVel.y / totalSpeed, -0.98, 0.98))
          : 0;
      const cruiseRatio = THREE.MathUtils.clamp(horizSpeed / 54, 0, 1);
      const hoverLean = THREE.MathUtils.lerp(0.05 + breath * 0.02, 0.38, cruiseRatio);
      const supermanPitch = Math.PI * 0.5 - climbAngle;
      const targetLean = THREE.MathUtils.lerp(hoverLean, supermanPitch, m);

      this.hero.modelPivot.rotation.x = THREE.MathUtils.lerp(
        this.hero.modelPivot.rotation.x,
        targetLean,
        Math.min(1, dt * 8.5),
      );
      this.hero.modelPivot.rotation.z = this.bankRoll + drift * 0.022 * (1 - m);

      // Rotate smoothly around APEX's chest center-of-mass (y = 1.1m) instead of his ankles!
      const appliedPitch = this.hero.modelPivot.rotation.x;
      const hoverBob = (breath * 0.065 + drift * 0.025) * (1 - m * 0.8);
      const turb = m * Math.sin(t * 38) * 0.008; // Subtle supersonic airframe vibration!
      this.hero.modelPivot.position.y = 1.1 * (1 - Math.cos(appliedPitch)) + hoverBob + turb;
      this.hero.modelPivot.position.z = -1.1 * Math.sin(appliedPitch);

      // Spine & Head: Natural breathing & aim-tracking in hover -> straight forward gaze in Mach!
      poseCalibratedBone(
        b.spine,
        THREE.MathUtils.lerp(0.04 + breath * 0.025, -0.06, m),
        drift * 0.02 * (1 - m),
        relHeadYaw * 0.25 * (1 - m),
      );
      poseCalibratedBone(
        b.head,
        THREE.MathUtils.lerp(relHeadPitch - hoverLean * 0.55, -1.45, m),
        0,
        THREE.MathUtils.lerp(relHeadYaw * 0.75, 0, m),
      );

      // Legs: Iconic asymmetric superhero levitation (left knee raised, right leg trailing) -> sleek straight legs in Mach!
      const hoverKneeBlend = Math.max(m, cruiseRatio * 0.45);
      poseCalibratedBone(
        b.leftUpLeg,
        THREE.MathUtils.lerp(-0.44 + breath * 0.04, 0.02, hoverKneeBlend),
        0.03 * (1 - m),
      );
      poseCalibratedBone(
        b.leftLeg,
        THREE.MathUtils.lerp(0.72 + drift * 0.05, 0.02, hoverKneeBlend),
      );
      poseCalibratedBone(
        b.rightUpLeg,
        THREE.MathUtils.lerp(0.1 - breath * 0.03, 0.02, hoverKneeBlend),
        -0.03 * (1 - m),
      );
      poseCalibratedBone(
        b.rightLeg,
        THREE.MathUtils.lerp(0.22 + breath * 0.03, 0.02, hoverKneeBlend),
      );

      if (this.heldVehicle) {
        poseCalibratedBone(b.leftArm, -2.55, -0.15);
        poseCalibratedBone(b.rightArm, -2.55, 0.15);
        poseCalibratedBone(b.leftForeArm, -0.2);
        poseCalibratedBone(b.rightForeArm, -0.2);
      } else {
        // Organic air-current arm float in hover -> BOTH clenched fists punching straight forward in Mach!
        poseCalibratedBone(
          b.leftArm,
          THREE.MathUtils.lerp(-0.12 + drift * 0.04 + cruiseRatio * 0.22, -Math.PI, m),
          THREE.MathUtils.lerp(-0.24 - breath * 0.03, -0.52, m),
          0.08 * (1 - m),
        );
        poseCalibratedBone(
          b.rightArm,
          THREE.MathUtils.lerp(-0.16 - drift * 0.04 + cruiseRatio * 0.22, -Math.PI, m),
          THREE.MathUtils.lerp(0.24 + breath * 0.03, 0.52, m),
          -0.08 * (1 - m),
        );
        poseCalibratedBone(
          b.leftForeArm,
          THREE.MathUtils.lerp(-0.42 - breath * 0.04, 0, m),
          THREE.MathUtils.lerp(-0.06, -0.36, m),
        );
        poseCalibratedBone(
          b.rightForeArm,
          THREE.MathUtils.lerp(-0.38 - breath * 0.04, 0, m),
          THREE.MathUtils.lerp(0.06, 0.36, m),
        );
      }
    } else {
      // Grounded gritty combat stance, natural walk & weighty leaning sprint!
      this.machPoseBlend = 0;
      const moveIntensity = THREE.MathUtils.clamp(horizSpeed / (boosting ? 26 : 16), 0, 1) * (boosting ? 1.0 : 0.76);
      const targetGroundLean = isMoving ? (boosting ? 0.2 : 0.1) * moveIntensity : 0;

      this.hero.modelPivot.rotation.x = THREE.MathUtils.lerp(
        this.hero.modelPivot.rotation.x,
        targetGroundLean,
        Math.min(1, dt * 10),
      );
      this.hero.modelPivot.rotation.z = this.bankRoll;

      if (isMoving || horizSpeed > 0.8) {
        this.heroAnimPhase += dt * (4.5 + horizSpeed * 0.42);
      }
      const strideBob =
        horizSpeed > 0.8
          ? Math.abs(Math.sin(this.heroAnimPhase)) * (boosting ? 0.052 : 0.032)
          : 0;

      const appliedPitch = this.hero.modelPivot.rotation.x;
      this.hero.modelPivot.position.y = 1.1 * (1 - Math.cos(appliedPitch)) + strideBob;
      this.hero.modelPivot.position.z = -1.1 * Math.sin(appliedPitch);

      animateHumanLocomotion(
        b,
        this.heroAnimPhase,
        horizSpeed > 0.8 ? Math.max(0.25, moveIntensity) : 0,
        false,
        this.elapsedTotal,
        relHeadYaw,
        relHeadPitch,
      );

      if (this.heldVehicle) {
        poseCalibratedBone(b.leftArm, -2.55, -0.15);
        poseCalibratedBone(b.rightArm, -2.55, 0.15);
        poseCalibratedBone(b.leftForeArm, -0.2);
        poseCalibratedBone(b.rightForeArm, -0.2);
      }
    }

    // Upper-Body Combat Action Overlays (Thunderclap Slam & Chain-Lightning Gauntlet Punch!)
    if (!this.heldVehicle && m < 0.45) {
      if (this.clapAnimTimer > 0) {
        const p = 1 - this.clapAnimTimer / 0.38; // 0 -> 1
        // Quick wind-up (0..0.28) then explosive centerline shockwave clap (0.28..1.0)!
        const swing = p < 0.28 ? -0.65 * (p / 0.28) : THREE.MathUtils.lerp(-0.65, 0.36, Math.min(1, (p - 0.28) / 0.25));
        poseCalibratedBone(b.spine, 0.18, 0, 0);
        poseCalibratedBone(b.leftArm, -1.48, swing, 0.2);
        poseCalibratedBone(b.rightArm, -1.48, -swing, -0.2);
        poseCalibratedBone(b.leftForeArm, -0.18);
        poseCalibratedBone(b.rightForeArm, -0.18);
      } else if (this.castAnimTimer > 0) {
        const punch = Math.sin((this.castAnimTimer / 0.24) * Math.PI);
        if (this.castHandSide > 0) {
          poseCalibratedBone(b.spine, 0.08 * punch, 0, 0.22 * punch);
          poseCalibratedBone(
            b.rightArm,
            -1.52 * punch + relHeadPitch * punch,
            0.12 * (1 - punch),
            -0.15 * punch,
          );
          poseCalibratedBone(b.rightForeArm, -0.12 * punch);
        } else {
          poseCalibratedBone(b.spine, 0.08 * punch, 0, -0.22 * punch);
          poseCalibratedBone(
            b.leftArm,
            -1.52 * punch + relHeadPitch * punch,
            -0.12 * (1 - punch),
            0.15 * punch,
          );
          poseCalibratedBone(b.leftForeArm, -0.12 * punch);
        }
      }
    }

    this.contrailLeft.visible = this.isFlying && totalSpeed > 25;
    this.contrailRight.visible = this.contrailLeft.visible;
    if (this.contrailLeft.visible) {
      const rightOff = new THREE.Vector3(
        Math.cos(this.playerYaw) * 0.42,
        1.1,
        -Math.sin(this.playerYaw) * 0.42,
      );
      const leftOff = new THREE.Vector3(
        -Math.cos(this.playerYaw) * 0.42,
        1.1,
        Math.sin(this.playerYaw) * 0.42,
      );
      this.contrailHistoryL.pop();
      this.contrailHistoryL.unshift(this.playerPos.clone().add(leftOff));
      this.contrailHistoryR.pop();
      this.contrailHistoryR.unshift(this.playerPos.clone().add(rightOff));
      this.contrailLeft.geometry.setFromPoints(this.contrailHistoryL);
      this.contrailRight.geometry.setFromPoints(this.contrailHistoryR);
    }

    // Shoulder-Anchored Cloth Simulation: by=0.0 is locked to shoulders (dCollar=0), NEVER rising above head!
    const capeAttr = this.hero.capeMesh.geometry.attributes.position as THREE.BufferAttribute;
    const base = this.hero.capeBasePositions;
    const windAmp = 0.045 + Math.min(0.32, totalSpeed * 0.0038);
    for (let i = 0; i < capeAttr.count; i++) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1]; // 0.0 at collar -> -1.42 at frayed hem
      const bz = base[i * 3 + 2];
      const dCollar = Math.max(0, -by / 1.42);
      const waveZ =
        Math.sin(this.elapsedTotal * (6.5 + totalSpeed * 0.13) - dCollar * 4.8 + bx * 3.2) *
        windAmp *
        dCollar;
      const waveX =
        Math.cos(this.elapsedTotal * 4.2 - dCollar * 3.1 + by * 2.0) *
        (windAmp * 0.35) *
        dCollar;
      const trail = -dCollar * Math.min(0.68, totalSpeed * 0.011) * (1 - m * 0.88);
      capeAttr.setXYZ(i, bx + waveX, by, bz + waveZ + trail);
    }
    capeAttr.needsUpdate = true;

    for (const line of this.hero.fistArcs) {
      const pAttr = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pAttr.count; i++) {
        const ang = (i / pAttr.count) * Math.PI * 2 + this.elapsedTotal * 16;
        pAttr.setXYZ(
          i,
          Math.cos(ang) * 0.09 + (Math.random() - 0.5) * 0.05,
          0.22 + (Math.random() - 0.5) * 0.12,
          Math.sin(ang) * 0.09 + (Math.random() - 0.5) * 0.05,
        );
      }
      pAttr.needsUpdate = true;
    }
  }

  private updateVehicles(dt: number): void {
    const strobeOn = Math.floor(this.elapsedTotal * 10) % 2 === 0;

    for (const v of this.vehicles) {
      if (v.policeStrobe && !v.exploded) {
        v.policeStrobe.left.visible = strobeOn;
        v.policeStrobe.right.visible = !strobeOn;
      }

      const distFromPlayer = Math.hypot(
        v.body.position.x - this.playerPos.x,
        v.body.position.z - this.playerPos.z,
      );

      if (v.exploded) {
        v.respawnTimer -= dt;
        if (v.respawnTimer <= 0) {
          this.recycleCarNearPlayer(v);
        }
      } else if (!v.isHeld && !v.isThrown && distFromPlayer > 280 && this.playerPos.y < 300) {
        this.recycleCarNearPlayer(v);
      } else if (!v.isHeld && !v.isThrown) {
        if (v.body.position.y < 1.5 && v.hasDriver) {
          if (v.driveAxis === 'z') {
            v.body.velocity.z = THREE.MathUtils.lerp(
              v.body.velocity.z,
              v.driveDir * v.baseSpeed,
              dt * 3,
            );
            v.body.velocity.x = (v.laneCoord - v.body.position.x) * 2.5;
            v.body.quaternion.setFromEuler(0, v.driveDir > 0 ? 0 : Math.PI, 0);
          } else {
            v.body.velocity.x = THREE.MathUtils.lerp(
              v.body.velocity.x,
              v.driveDir * v.baseSpeed,
              dt * 3,
            );
            v.body.velocity.z = (v.laneCoord - v.body.position.z) * 2.5;
            v.body.quaternion.setFromEuler(
              0,
              v.driveDir > 0 ? Math.PI / 2 : -Math.PI / 2,
              0,
            );
          }

          const wheelSpin = v.body.velocity.length() * dt * 2.2;
          for (const w of v.wheels) {
            w.rotation.x += wheelSpin;
          }
        }
      } else if (v.isThrown) {
        const speed = v.body.velocity.length();
        for (const z of this.zombies) {
          if (z.hp <= 0) continue;
          const d = Math.hypot(
            z.x - v.body.position.x,
            z.y + 1 - v.body.position.y,
            z.z - v.body.position.z,
          );
          if (d < 4.0) {
            if (z.archetype === 'brute' || speed < 45) {
              this.detonateVehicle(v);
              break;
            } else {
              this.damageZombie(
                z,
                420,
                new THREE.Vector3(v.body.velocity.x * 0.65, 18, v.body.velocity.z * 0.65),
              );
            }
          }
        }

        if (
          !v.exploded &&
          (v.body.position.y <= 0.8 ||
            speed < 20 ||
            this.worldEnv.queryBuildingAt(v.body.position.x, v.body.position.z, 1.8) !== null)
        ) {
          this.detonateVehicle(v);
        }
      }

      v.mesh.position.set(v.body.position.x, v.body.position.y - 0.58, v.body.position.z);
      v.mesh.quaternion.set(
        v.body.quaternion.x,
        v.body.quaternion.y,
        v.body.quaternion.z,
        v.body.quaternion.w,
      );
    }
  }

  private recycleCarNearPlayer(v: WorldVehicle): void {
    v.exploded = false;
    v.isThrown = false;
    v.hasDriver = true;
    v.driverMesh.visible = true;
    v.paintMat.color.setHex(v.originalColor);
    v.paintMat.roughness = 0.1;
    v.paintMat.metalness = 0.88;
    v.paintMat.clearcoat = 1.0;

    const nearAveX =
      Math.round(THREE.MathUtils.clamp(this.playerPos.x, -960, 320) / 80) * 80;
    const nearAveZ =
      Math.round(THREE.MathUtils.clamp(this.playerPos.z, -1120, 1120) / 80) * 80;

    const laneOff = v.driveDir > 0 ? 5.2 : -5.2;
    const distAhead = (v.id % 2 === 0 ? 1 : -1) * (55 + (v.id % 5) * 28);

    if (v.driveAxis === 'z') {
      v.laneCoord = nearAveX + laneOff;
      v.body.position.set(v.laneCoord, 0.72, nearAveZ + distAhead);
      v.body.quaternion.setFromEuler(0, v.driveDir > 0 ? 0 : Math.PI, 0);
    } else {
      v.laneCoord = nearAveZ + laneOff;
      v.body.position.set(
        THREE.MathUtils.clamp(nearAveX + distAhead, -1040, 310),
        0.72,
        v.laneCoord,
      );
      v.body.quaternion.setFromEuler(0, v.driveDir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
    }
    v.body.velocity.set(0, 0, 0);
    v.body.angularVelocity.set(0, 0, 0);
  }

  private updateCivilians(dt: number): void {
    this.civilianSpawnTimer -= dt;
    if (this.civilianSpawnTimer <= 0) {
      this.civilianSpawnTimer = 1.8;
      this.spawnSidewalkCivilian();
    }

    for (let i = this.civilians.length - 1; i >= 0; i--) {
      const civ = this.civilians[i];

      const distPlayer = Math.hypot(civ.x - this.playerPos.x, civ.z - this.playerPos.z);
      if (distPlayer > 250) {
        this.releaseCivilianRig(civ.rig);
        this.civilians.splice(i, 1);
        continue;
      }

      const castShad = distPlayer < 56;
      for (const sm of civ.rig.shadowMeshes) sm.castShadow = castShad;

      if (civ.rescuedTimer > 0) {
        civ.rescuedTimer -= dt;
        civ.rig.beaconMesh.visible = false;
        if (civ.rescuedTimer <= 0) {
          this.releaseCivilianRig(civ.rig);
          this.civilians.splice(i, 1);
          continue;
        }
      } else {
        let nearestZ: ActiveZombie | null = null;
        let nearestDist = 20;
        for (const z of this.zombies) {
          if (z.hp <= 0) continue;
          const dz = Math.hypot(z.x - civ.x, z.z - civ.z);
          if (dz < nearestDist) {
            nearestDist = dz;
            nearestZ = z;
          }
        }

        civ.endangered = nearestZ !== null;
        civ.rig.beaconMesh.visible = civ.endangered;
        civ.rig.beaconMesh.rotation.y += dt * 4;
        civ.rig.beaconMesh.position.y = 2.15 + Math.sin(this.elapsedTotal * 6) * 0.14;

        if (nearestZ) {
          const awayX = civ.x - nearestZ.x;
          const awayZ = civ.z - nearestZ.z;
          const al = Math.hypot(awayX, awayZ) || 1;
          civ.dirX = awayX / al;
          civ.dirZ = awayZ / al;
          civ.speed = 7.6;

          if (
            Math.hypot(
              civ.x - this.playerPos.x,
              this.playerPos.y,
              civ.z - this.playerPos.z,
            ) < 7.0
          ) {
            this.completeCivilianRescue(civ);
          }
        }
      }

      const nx = civ.x + civ.dirX * civ.speed * dt;
      const nz = civ.z + civ.dirZ * civ.speed * dt;
      if (!this.worldEnv.queryBuildingAt(nx, nz, 0.9) && nx < 380 && nx > -1080) {
        civ.x = nx;
        civ.z = nz;
      } else {
        const oldX = civ.dirX;
        civ.dirX = -civ.dirZ;
        civ.dirZ = oldX;
      }

      civ.rig.animPhase += dt * civ.speed * 1.45;
      animateHumanLocomotion(
        civ.rig.bones,
        civ.rig.animPhase,
        civ.endangered ? 0.95 : 0.55,
        false,
      );

      civ.rig.root.position.set(civ.x, 0, civ.z);
      civ.rig.root.rotation.y = Math.atan2(civ.dirX, civ.dirZ);
    }
  }

  private updateRovingHordesAndZombies(dt: number): void {
    for (const horde of this.rovingHordes) {
      const distHero = Math.hypot(
        this.playerPos.x - horde.x,
        this.playerPos.z - horde.z,
      );
      if (distHero < 42 && this.playerPos.y < 18) {
        const dx = this.playerPos.x - horde.x;
        const dz = this.playerPos.z - horde.z;
        const d = Math.hypot(dx, dz) || 1;
        horde.dirX = dx / d;
        horde.dirZ = dz / d;
      } else if (distHero > 250) {
        const aveX =
          Math.round(THREE.MathUtils.clamp(this.playerPos.x, -880, 240) / 80) * 80;
        const aveOffset = ((horde.id % 3) - 1) * 80;
        horde.x = aveX + aveOffset;
        horde.z =
          this.playerPos.z + (horde.id % 2 === 0 ? 1 : -1) * (85 + horde.id * 18);
      }

      const hnx = horde.x + horde.dirX * horde.speed * dt;
      const hnz = horde.z + horde.dirZ * horde.speed * dt;
      if (!this.worldEnv.queryBuildingAt(hnx, hnz, 3.0) && hnx < 360 && hnx > -1040) {
        horde.x = hnx;
        horde.z = hnz;
      } else {
        const oldX = horde.dirX;
        horde.dirX = -horde.dirZ;
        horde.dirZ = oldX;
      }
    }

    this.zombieSpawnTimer -= dt;
    if (
      this.zombieSpawnTimer <= 0 &&
      this.pendingSpawnQueue.length === 0 &&
      this.playerPos.y < 240
    ) {
      this.zombieSpawnTimer = 0.35;
      const hordeCount = this.zombies.filter((z) => z.role === 'roving_horde').length;
      if (hordeCount < 46) {
        this.spawnZombie('roving_horde', (this.nextEntityId % 6) + 1);
      } else {
        this.spawnZombie('lone_prowler', 0);
      }
    }

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];

      if (z.hp <= 0) {
        this.releaseZombieRig(z.archetype, z.rig);
        this.zombies.splice(i, 1);
        continue;
      }

      z.attackTimer = Math.max(0, z.attackTimer - dt);
      z.leapCooldown = Math.max(0, z.leapCooldown - dt);

      const distToHero2D = Math.hypot(this.playerPos.x - z.x, this.playerPos.z - z.z);
      if (distToHero2D > 290) {
        this.releaseZombieRig(z.archetype, z.rig);
        this.zombies.splice(i, 1);
        continue;
      }

      const castShad = distToHero2D < 56;
      for (const sm of z.rig.shadowMeshes) sm.castShadow = castShad;

      if (z.ragdollTimer > 0 || z.y > 0.05) {
        z.ragdollTimer = Math.max(0, z.ragdollTimer - dt);
        z.vy -= 28 * dt;
        const nx = z.x + z.vx * dt;
        const nz = z.z + z.vz * dt;
        if (!this.worldEnv.queryBuildingAt(nx, nz, 0.5)) {
          z.x = nx;
          z.z = nz;
        }
        z.y += z.vy * dt;
        if (z.y <= 0) {
          z.y = 0;
          z.vy = 0;
          z.vx *= 0.35;
          z.vz *= 0.35;
        }
      } else {
        let goalX = z.x;
        let goalZ = z.z;
        let moveSpeed = z.speed;

        const heroClose =
          this.playerPos.y < 14 &&
          (z.role === 'roving_horde' ? distToHero2D < 38 : distToHero2D < 20);

        if (heroClose) {
          const slotAngle = z.id * 2.39996;
          const slotRadius = 2.4 + (z.id % 4) * 1.1;
          goalX = this.playerPos.x + Math.cos(slotAngle) * slotRadius;
          goalZ = this.playerPos.z + Math.sin(slotAngle) * slotRadius;
        } else if (z.role === 'roving_horde') {
          const horde =
            this.rovingHordes.find((h) => h.id === z.hordeId) || this.rovingHordes[0];
          goalX = horde.x + z.hordeOffsetX;
          goalZ = horde.z + z.hordeOffsetZ;
          moveSpeed = z.speed * 0.85;
        } else {
          let chasedCiv: ActiveCivilian | null = null;
          for (const civ of this.civilians) {
            if (civ.rescuedTimer <= 0 && Math.hypot(civ.x - z.x, civ.z - z.z) < 24) {
              chasedCiv = civ;
              break;
            }
          }

          if (chasedCiv) {
            goalX = chasedCiv.x;
            goalZ = chasedCiv.z;
          } else {
            z.wanderTimer -= dt;
            if (z.wanderTimer <= 0) {
              z.wanderTimer = 3 + Math.random() * 4;
              z.wanderAngle += (Math.random() - 0.5) * 1.8;
            }
            goalX = z.x + Math.cos(z.wanderAngle) * 15;
            goalZ = z.z + Math.sin(z.wanderAngle) * 15;
            moveSpeed = z.speed * 0.52;
          }
        }

        let dirX = goalX - z.x;
        let dirZ = goalZ - z.z;
        const gLen = Math.hypot(dirX, dirZ);
        if (gLen > 0.05) {
          dirX /= gLen;
          dirZ /= gLen;
        }

        let sepX = 0;
        let sepZ = 0;
        const minSpace = z.archetype === 'brute' ? 4.4 : 3.4;
        for (let j = 0; j < this.zombies.length; j++) {
          if (i === j) continue;
          const other = this.zombies[j];
          const ox = z.x - other.x;
          const oz = z.z - other.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > 0.0001 && dSq < minSpace * minSpace) {
            const dist = Math.sqrt(dSq);
            const push = (minSpace - dist) / minSpace;
            sepX += (ox / dist) * push * 2.4;
            sepZ += (oz / dist) * push * 2.4;
          }
        }

        const finalX = dirX + sepX;
        const finalZ = dirZ + sepZ;
        const fLen = Math.hypot(finalX, finalZ) || 1;
        const stepX = (finalX / fLen) * moveSpeed * dt;
        const stepZ = (finalZ / fLen) * moveSpeed * dt;

        if (!this.worldEnv.queryBuildingAt(z.x + stepX, z.z + stepZ, 0.7)) {
          z.x += stepX;
          z.z += stepZ;
        } else if (!this.worldEnv.queryBuildingAt(z.x + stepX, z.z, 0.7)) {
          z.x += stepX;
        } else if (!this.worldEnv.queryBuildingAt(z.x, z.z + stepZ, 0.7)) {
          z.z += stepZ;
        } else {
          z.wanderAngle += 1.6;
        }

        if (
          heroClose &&
          z.archetype === 'leaper' &&
          z.leapCooldown <= 0 &&
          distToHero2D > 4.5 &&
          distToHero2D < 15
        ) {
          z.leapCooldown = 3.2;
          z.vx = dirX * 21;
          z.vz = dirZ * 21;
          z.vy = 13.0;
          z.ragdollTimer = 0.35;
        }

        if (gLen > 0.15) {
          z.rig.root.rotation.y = Math.atan2(finalX, finalZ);
        }

        z.animPhase += dt * moveSpeed * 1.15;
      }

      if (distToHero2D < 52 || (this.animTick + z.id) % 2 === 0) {
        animateHumanLocomotion(z.rig.bones, z.animPhase, 1.0, true);
      }

      const distHero3D = Math.hypot(
        this.playerPos.x - z.x,
        this.playerPos.y - z.y,
        this.playerPos.z - z.z,
      );
      if (distHero3D <= z.attackRange + 0.5 && z.attackTimer <= 0) {
        z.attackTimer = z.attackCooldown;
        this.vitals = applyDamageToPlayer(this.vitals, 25, this.isFlying);
        this.spawnSparkBurst(
          this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
          ApexOpenWorldEngine.NEON_BLUE_BOLT,
          5,
        );
      }

      if (z.rig.hpBarGroup.visible) {
        z.rig.hpBarGroup.lookAt(this.camera.position);
      }

      z.rig.root.position.set(z.x, z.y, z.z);
    }
  }

  private updateVFX(dt: number): void {
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.age += dt;
      if (fx.age >= fx.lifetime) {
        this.scene.remove(fx.mesh);
        this.vfxList.splice(i, 1);
        continue;
      }

      const progress = fx.age / fx.lifetime;
      if (fx.expandRate) {
        fx.mesh.scale.setScalar(1 + fx.expandRate * fx.age);
      }
      if (fx.velocity) {
        fx.mesh.position.addScaledVector(fx.velocity, dt);
      }
      if (fx.fadeOpacity && 'material' in fx.mesh) {
        const mat = (fx.mesh as THREE.Mesh).material as THREE.Material & { opacity?: number };
        if (mat && typeof mat.opacity === 'number') {
          mat.opacity = Math.max(0, 1 - progress);
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const boosting =
      this.isBoosting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const targetFov = boosting && this.isFlying ? 84 : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    const followDist = this.heldVehicle ? 9.6 : this.isFlying ? 8.2 : 6.8;
    const heightOffset = this.heldVehicle ? 3.1 : 2.15;

    const desiredCamPos = new THREE.Vector3(
      this.playerPos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * followDist,
      Math.max(0.9, this.playerPos.y + heightOffset + Math.sin(this.camPitch) * followDist),
      this.playerPos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * followDist,
    );

    if (this.cameraShake > 0.01) {
      desiredCamPos.x += (Math.random() - 0.5) * this.cameraShake;
      desiredCamPos.y += (Math.random() - 0.5) * this.cameraShake;
      desiredCamPos.z += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    }

    this.camera.position.lerp(desiredCamPos, Math.min(1, dt * 16));
    const lookTarget = new THREE.Vector3(
      this.playerPos.x - Math.sin(this.camYaw) * Math.cos(this.camPitch) * 12,
      this.playerPos.y + 1.65 - Math.sin(this.camPitch) * 12,
      this.playerPos.z - Math.cos(this.camYaw) * Math.cos(this.camPitch) * 12,
    );
    this.camera.lookAt(lookTarget);
  }

  private emitTelemetryIfDue(rawDt: number): void {
    this.frameCounter++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.frameCounter / this.fpsAccum);
      this.frameCounter = 0;
      this.fpsAccum = 0;

      // Automatic Adaptive Resolution Governor: keeps all devices locked near 60 FPS!
      if (this.glbs && this.pendingSpawnQueue.length === 0) {
        if (this.currentFps < 46 && this.adaptiveDprScale > 0.65) {
          this.adaptiveDprScale = Math.max(0.65, this.adaptiveDprScale - 0.12);
          this.handleResize();
        } else if (this.currentFps >= 58 && this.adaptiveDprScale < 1.0) {
          this.adaptiveDprScale = Math.min(1.0, this.adaptiveDprScale + 0.06);
          this.handleResize();
        }
      }
    }

    this.telemetryTimer += rawDt;
    if (this.telemetryTimer < 0.08) return;
    this.telemetryTimer = 0;

    let nearbyVehiclePrompt = false;
    if (!this.heldVehicle) {
      for (const v of this.vehicles) {
        if (!v.exploded) {
          const d = Math.hypot(
            v.body.position.x - this.playerPos.x,
            v.body.position.y - this.playerPos.y,
            v.body.position.z - this.playerPos.z,
          );
          if (d < 17.5) {
            nearbyVehiclePrompt = true;
            break;
          }
        }
      }
    }

    const radarBlips: TelemetrySnapshot['radarBlips'] = [];
    let endangeredCount = 0;
    for (const civ of this.civilians) {
      if (civ.rescuedTimer <= 0) {
        if (civ.endangered) endangeredCount++;
        radarBlips.push({ x: civ.x, z: civ.z, kind: 'civilian' });
      }
    }
    for (let i = 0; i < Math.min(75, this.zombies.length); i++) {
      const z = this.zombies[i];
      radarBlips.push({ x: z.x, z: z.z, kind: z.archetype });
    }
    for (const v of this.vehicles) {
      if (!v.exploded && !v.isHeld) {
        radarBlips.push({ x: v.body.position.x, z: v.body.position.z, kind: 'car' });
      }
    }

    const alt = Math.round(this.playerPos.y);
    this.callbacks.onTelemetry({
      vitals: { ...this.vitals },
      isLoadingAssets: this.glbs === null,
      isFlying: this.isFlying,
      isBoosting:
        this.isBoosting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      altitude: alt,
      speedKmh: Math.round(this.playerVel.length() * 3.6),
      heldVehicleName: this.heldVehicle ? this.heldVehicle.name : null,
      nearbyVehiclePrompt,
      activeZombieCount: this.zombies.length,
      endangeredCivilians: endangeredCount,
      districtName: resolveDistrictName(this.playerPos.x, this.playerPos.z, alt),
      fps: this.currentFps,
      shazamReady: this.vitals.wrath >= 100,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerHeading: this.camYaw,
      radarBlips,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.composer.dispose();
    this.renderer.dispose();
  }
}
