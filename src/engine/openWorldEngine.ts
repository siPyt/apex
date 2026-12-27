import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { prepareOpeningView, primeActorShadows, waitForFirstDraw } from './sceneWarmup';
import { apocalypseHordes, apocalypseStreets, easyPopulation } from './apocalypse';
import type { HordeSpawnConfig } from './world/worldLayout';
import { advanceExposure, cityHordePositions, infectionCity, nearestHordeSite, openingStreet, outbreakSites, outbreakStatus, OUTBREAK_RULES, type Difficulty, type Resident } from './outbreak';
import { RuinedCity } from './world/ruinedCity';
import { renderDirectScene } from './renderScene';
import { doorway, indoorLanding, upperFloors, type BuildingSite } from './world/buildingAccess';
import { RELIEF_BONUS, RescueDispatch, type DispatchCue } from './rescueDispatch';
import { BuildingFloor, FLOOR_LAYER } from './world/buildingFloor';
import { roomFinishes } from './world/roomFinishes';
import { Capacitor } from '@capacitor/core';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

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
  POLICE_SHOT_DAMAGE_FRACTION,
  isCivilianWithinRescueRange,
  findSegmentObstruction,
  ZOMBIE_FLIGHT_GRAVITY,
  computeImpactFlipRate,
  computeSuperPunchVelocity,
  launchSpeed,
  strengthMultiplier,
  isZombieWithinPunchReach,
  resolveNearestFlatPitch,
} from './combatMath';
import { type CombatImpact, type DispatchStatus, type MinimapBlip, TelemetrySnapshot, resolveDistrictName, resolveStreetName } from './gameState';
import {
  ApexHeroRig,
  RealZombieRig,
  CivilianExactRig,
  buildApexHero,
  setApexDriving,
  buildRealisticCivilian,
  animateHumanLocomotion,
  animateZombieBiomechanics,
  aimCalibratedLimb,
  poseCalibratedBone,
  blendPoseCalibratedBone,
  poseHeroStraightPunch,
  poseDeadHumanRagdoll,
  synthesizePBRFromImage,
} from './imageCharacterForge';
import { animateTripoZombie, isTripoZombieRig } from './zombieForge';
import {
  computeAnimationLod,
  detectHardwareQualityTier,
  isBudgetGpu,
  nextQualityMode,
  QualityGovernor,
  syncCharacterShadowLod,
  type DeviceFormFactor,
  type QualityMode,
  type QualityProfile,
} from './qualityGovernor';
import {
  BuildingCollider,
  DestructibleProp,
  LiftableWorldAsset,
  WorldVehicle,
  AnimatedFlamingo,
  InteriorZone,
  ViceCityEnvironment,
  WORLD_BOUNDS,
  TRAFFIC_AVENUES_X,
  TRAFFIC_AVENUES_Z,
  RECOMMENDED_FOG_HEX,
  RECOMMENDED_FOG_DENSITY,
  buildViceCityWorldStages,
  spawnFerrariVehicle,
  spawnSwatBearcatVehicle,
  spawnSouthBeachFlamingos,
} from './viceCityWorld';
import {
  createLeonidaAtmosphereController,
  createUltraHDSharpenPass,
  type LeonidaAtmosphereController,
  type LeonidaAtmosphereMode,
} from './hdriEnvironment';
import { createLeonidaColorGradePass } from './leonidaColorGradePass';
import {
  loadCoreGLBAssets,
  loadFighter,
  streamExtendedGLBAssets,
  type LoadedGameGLBs,
} from './glbAssetLoader';
import { CHARACTERS, characterHints, type Character } from './characters';
import { GroundPowers, TECHNIQUES, feralPose, footballPose, inReach, strikePower, swordTravel, type Technique } from './groundPowers';
import { clawTargets, nearbyTargets, rushApproach, StormCharge } from './fighterCombat';
import { ApcTurret } from './apcTurret';
import { GroundRig } from './groundRig';
import { GroundEffects } from './groundEffects';
import { GrenadeBlast } from './grenadeBlast';
import { BuildingLeap } from './buildingLeap';
import { aimedZombie, GrenadeArc, apcPlacement } from './mason';
import { type FootstepSurface, soundFX } from './audioSynth';
import { GrittyLightningSystem } from './lightningFX';
import {
  IMPORTED_DISTRICTS,
  districtAt,
  getImportedDistrictsForTier,
} from './world/importedDistricts';
import { BoostCadence, canPlow, flightContact, flightFov, flightSpeed, flightStep, skimInFlight } from './flight';
import { buildDistrict, districtMaterials } from './world/buildDistrict';
import {
  type PoliceTacticalState,
  approachAngle,
  approachPlanarVelocity,
  humanCadenceStep,
  shortestAngleDelta,
  stepPoliceTacticalState,
  zombieCadenceStep,
  zombiePounce,
  zombieApproachSpeed,
} from './locomotionMath';
import { getCityDensityBudget } from './cityDensity';
import { ApexCape } from './apexCape';
import { CONTACT_PHASE, SuperPunch, jumpingCross, punchTargets, samplePunch } from './superPunch';
import { HEAT_REACH, SuperEffects, insideBreath } from './superman';
import { SupermanMotion } from './supermanMotion';
import { SuperPunchEffect } from './superPunchEffect';
import { buildZombieModel, chooseZombieModel, type ZombieModel } from './zombieModels';
import { ApexGait } from './apexGait';
import { CityInstanceVisibility, VisibleChildrenGroup } from './world/cityInstanceVisibility';
import { FollowMotion, cameraKick, groundFov } from './followMotion';
import { BOOST_SPEED, JOG_SPEED, chaseYaw, driveSpeed, driveYawRate, groundStride } from './playerMotion';
import {
  findCorridorAt,
  findCrossRoadForTurn,
  getRightHandLaneOffset,
  pickNearestRoadSpawns,
  pickSidewalkWalkSpots,
} from './world/roadNetwork';
import {
  computeVehicleKnockbackImpulse,
  constrainCalmPedestrianStep,
  createBridgeSafeTurnArc,
  evaluateBezierTurn,
  getVehicleHalfExtents,
  resolveActiveVehicleCollisions,
  resolveCharacterVsVehicles,
  testVehicleHitCharacter,
  type VehicleOBBContact,
} from './world/trafficPhysicsHelpers';
import {
  pickTrafficVehicleKind,
  spawnSculptedDrivingVehicle,
} from './world/vehicleModels';
import {
  spawnTripoWorldVehicle,
  type TripoVehiclePresetKey,
} from './world/tripoVehicles';
import {
  spawnSingleTripoBuildingPlot,
  TRIPO_BUILDING_PLOTS,
} from './world/tripoBuildings';
import {
  setWorldShaderTime,
  setWorldWindStrength,
} from './world/worldMaterials';

/**
 * Builds a zombie rig exclusively from the user's Tripo3D zombie graphics (`zombie_tripo`,
 * `zombie_shambler_tripo`, `zombie_stalker_tripo`, `zombie_leaper_tripo`, `zombie_rigged_tripo`,
 * `zombie_brute_tripo`) whenever any of them are loaded — never generic Michelle/Soldier NPC meshes.
 */
export function buildUserZombieGraphicRig(
  glbs: LoadedGameGLBs,
  archetype: ZombieArchetype,
  variantSeed: number,
): RealZombieRig {
  const roll = (Math.abs(variantSeed) % 6) / 6;
  return buildZombieModel(glbs, archetype, chooseZombieModel(glbs, roll, archetype), variantSeed);
}

/** One-handed car lift state machine (realistic body mechanics). */
type CarLiftPhase = 'none' | 'reach' | 'press' | 'hold' | 'windup' | 'follow';
const LIFT_REACH_TIME = 0.34; // Crouch, plant feet, hand slides under the sill (car yanked in by lightning)
const LIFT_PRESS_TIME = 0.62; // Leg drive -> shoulder rack -> one-arm overhead press lockout
const LIFT_WINDUP_TIME = 0.24; // Elbow cocks back behind head, torso arches
const LIFT_FOLLOW_TIME = 0.34; // Release + follow-through
const DOWNTOWN_LEONIDA_SPAWN = {
  x: 64.35,
  z: -65.7,
  playerYaw: Math.PI - 0.53,
  cameraYaw: -0.53,
} as const;

type ZombieBehaviorRole = 'roving_horde' | 'lone_prowler';

interface ZombieState {
  city?: string;
  model: ZombieModel | null;
  turned: boolean;
  id: number;
  archetype: ZombieArchetype;
  role: ZombieBehaviorRole;
  hordeId: number;
  hordeOffsetX: number;
  hordeOffsetZ: number;
  wanderAngle: number;
  wanderTimer: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  moveVx: number;
  moveVz: number;
  hp: number;
  maxHp: number;
  speed: number;
  attackRange: number;
  attackCooldown: number;
  attackTimer: number;
  clawTimer: number;
  clawDuration: number;
  clawVariant: number;
  clawStrikePending: boolean;
  frozenUntil?: number;
  isLeapingAirborne: boolean;
  currentMoveRatio: number;
  facingYaw: number;
  leapCooldown: number;
  ragdollTimer: number;
  burnTimer: number;
  deathFlightTimer?: number;
  ragdollElapsed?: number;
  ragdollPitch?: number;
  ragdollPitchRate?: number;
  ragdollRoll?: number;
  ragdollRollRate?: number;
  ragdollBounceDone?: boolean;
  ragdollSettled?: boolean;
  ragdollGroundedTimer?: number;
  cleanPunchFlight?: boolean;
  animPhase: number;
  biteTargetId: number | null;
  hitFlinchTimer?: number;
  hitFlinchSide?: number;
  lurkPauseTimer?: number;
  getUpTimer?: number;
  wasAggro?: boolean;
  turnBank?: number;
  headTrackYaw?: number;
  headTrackPitch?: number;
  hungerReach?: number;
}

interface ActiveZombie extends ZombieState {
  rig: RealZombieRig;
}

interface ActiveCivilian {
  id: number;
  rig: CivilianExactRig;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  targetDirX: number;
  targetDirZ: number;
  speed: number;
  currentSpeed: number;
  heading: number;
  wanderTimer: number;
  pauseTimer: number;
  hp: number;
  panicTimer: number;
  deadTimer: number;
  deadY: number;
  deadVx: number;
  deadVy: number;
  deadVz: number;
  isPolice: boolean;
  shootCooldown: number;
  shotTargetId: number | null;
  aimBlend: number;
  aimHoldTimer: number;
  recoilTimer: number;
  aimPitch: number;
  policeState?: PoliceTacticalState;
  wallSteerTimer?: number;
  wallSteerX?: number;
  wallSteerZ?: number;
  grappleSlowTimer?: number;
  endangered: boolean;
  underAttack: boolean;
  rescuedTimer: number;
}

interface TransientVFX {
  mesh: THREE.Object3D;
  age: number;
  lifetime: number;
  expandRate?: number;
  fadeOpacity?: boolean;
  velocity?: THREE.Vector3;
  gravity?: number;
  spin?: THREE.Vector3;
  trackZombie?: ActiveZombie;
  trackOffset?: THREE.Vector3;
  baseScale?: THREE.Vector3;
  flickerSeed?: number;
}

export interface EngineLoadProgress {
  /** Normalized 0..1 loading progress. */
  progress: number;
  /** Human-readable loading stage for the loading screen readout. */
  stage: string;
  /** True once APEX, initial traffic/hordes, shaders, and first 3D frame are rendered. */
  ready: boolean;
}

export interface EngineCallbacks {
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onAnnouncement: (headline: string, subtext?: string) => void;
  onLoadProgress?: (info: EngineLoadProgress) => void;
}

export class ApexOpenWorldEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;

  private scene!: THREE.Scene;
  private readonly actors = new VisibleChildrenGroup();
  private camera!: THREE.PerspectiveCamera;
  private cityVisibility!: CityInstanceVisibility;
  private populationTier: DeviceFormFactor = 'desktop';
  private readonly actorFrustum = new THREE.Frustum();
  private readonly actorProjection = new THREE.Matrix4();
  private readonly actorBounds = new THREE.Sphere();
  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradePass: ShaderPass | null = null;
  private sharpenPass: ShaderPass | null = null;
  private fxaaPass: ShaderPass | null = null;
  private qualityGovernor!: QualityGovernor;
  private qualityProfile!: QualityProfile;
  private formFactor: DeviceFormFactor = 'desktop';
  private ambientCrowdDtAccum = 0;
  private ambientTrafficDtAccum = 0;
  private transitDtAccum = 0;
  private isMobileDevice = false;
  private isPhoneDevice = false;
  private frameCapMs = 0;
  private lastFrameAt = 0;
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private ambientFillLight!: THREE.AmbientLight;
  private skyBounceLight!: THREE.DirectionalLight;
  private heroKeyLight!: THREE.PointLight;
  private atmoController!: LeonidaAtmosphereController;
  private atmoMode: LeonidaAtmosphereMode = 'noon';
  private isRaining = false;
  private rainLines: THREE.LineSegments | null = null;
  private maxDeviceDpr = 1.35;

  private physicsWorld!: CANNON.World;
  private worldEnv!: ViceCityEnvironment;
  private glbs: LoadedGameGLBs | null = null;
  private flamingos: AnimatedFlamingo[] = [];

  private vehicles: WorldVehicle[] = [];
  private zombies: ActiveZombie[] = [];
  private ruins?: RuinedCity;
  private readonly residents: Resident[] = [];
  private nextExposureCheck = 0;
  private infections = 0;
  private carrier?: { person: ActiveCivilian; turnsAt: number };
  private nextCarrierCheck?: number;
  private get apocalypse() { return this.difficulty === 'apocalypse'; }
  private rovingHordes: HordeSpawnConfig[] = [];
  private civilians: ActiveCivilian[] = [];
  private vfxList: TransientVFX[] = [];
  private readonly zombieRigPool = new Map<string, RealZombieRig[]>();
  private readonly distantZombies: ZombieState[] = [];
  private lastOutbreakX = Infinity;
  private lastOutbreakZ = Infinity;
  private civilianRigPool: CivilianExactRig[] = [];
  private pendingSpawnQueue: Array<() => void> = [];
  private readonly importedDistrictRoots: Array<ReturnType<typeof buildDistrict>> = [];
  private readonly districtKit = districtMaterials();
  private districtVisibilityTimer = 0;
  private parkedAssetGrid = new Map<number, LiftableWorldAsset[]>();
  private liftableAssetGrid = new Map<number, LiftableWorldAsset[]>();
  private destructibleGrid = new Map<number, DestructibleProp[]>();
  private resizeObserver: ResizeObserver | null = null;
  private animTick = 0;

  private hero: ApexHeroRig | GroundRig | null = null;
  private readonly powers?: GroundPowers;
  private groundEffects?: GroundEffects;
  private readonly leap = new BuildingLeap();
  private readonly storm = new StormCharge();
  private frenzyDive = false;
  private travelHintUntil = 0;
  private bearcat?: WorldVehicle;
  private turret?: ApcTurret;
  private readonly grenades: Array<{ arc: GrenadeArc; mesh: THREE.Mesh }> = [];
  private readonly blasts: GrenadeBlast[] = [];
  private heroAnimPhase = 0;
  private heroGait?: ApexGait;
  private gazeYaw = 0;
  private gazePitch = 0;
  private cameraDistance = 4.5;
  private cameraHeight = 1.66;
  private cameraLookHeight = 1.46;
  private prevStrideSin = 0;
  private currentInterior: InteriorZone | null = null;
  private floor: BuildingFloor | null = null;
  private readonly dispatch = new RescueDispatch();
  private readonly dispatchPoint = new THREE.Vector3();
  private readonly collectedSupplies = new Set<string>();
  private roofReturn?: { site: BuildingSite; street: THREE.Vector3 };
  private drivingVehicle: WorldVehicle | null = null;
  private drivingSpeed = 0;
  private drivingSteer = 0;
  private freeLookTime = 0;
  private hornFlashTimer = 0;
  private wantedHeat = 0;
  private wantedLevel = 0;
  private evadeTimer = 0;
  private wantedEvading = false;
  private vaultTimer = 0;
  private sirenCooldown = 14;
  private swatDeployCooldown = 5.5;
  private seagullScatterTimer = 0;
  private skidInst: THREE.InstancedMesh | null = null;
  private skidHead = 0;
  private seagullInst: THREE.InstancedMesh | null = null;
  private mothPoints: THREE.Points | null = null;
  private seagulls: Array<{
    cx: number;
    cz: number;
    angle: number;
    radius: number;
    alt: number;
    speed: number;
  }> = [];
  private readonly wildlifeDummy = new THREE.Object3D();
  private readonly tmpRagdollEuler = new THREE.Euler();
  private readonly tmpRagdollQuat = new THREE.Quaternion();
  private readonly tmpRagdollVec = new THREE.Vector3();
  private readonly tmpSunProjVec = new THREE.Vector3();
  private readonly tmpCamFwdVec = new THREE.Vector3();
  private readonly tmpAxisX = new THREE.Vector3(1, 0, 0);
  private readonly tmpAxisZ = new THREE.Vector3(0, 0, 1);
  private readonly tmpPitchQuat = new THREE.Quaternion();
  private readonly tmpBankQuat = new THREE.Quaternion();
  private readonly tmpVehQuat = new THREE.Quaternion();
  private readonly tmpVehQuat2 = new THREE.Quaternion();
  private readonly tmpVehEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpDriveEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpDriveQuat = new THREE.Quaternion();
  private readonly tmpComVec = new THREE.Vector3();
  private readonly tmpDesiredCamPos = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpFireVec = new THREE.Vector3();
  private machPoseBlend = 0;
  private prevPlayerYaw = Math.PI;
  private bankRoll = 0;
  private prevHorizSpeed = 0;
  private heroAccelPitch = 0;
  private heroAirborneBlend = 0;
  private capeDynamics?: ApexCape;
  private heroHandOpenL = 0.38;
  private heroHandOpenR = 0.38;
  private castAnimTimer = 0;
  private castHandSide = 1;
  private impact?: CombatImpact;
  private impactUntil = 0;
  private readonly punch = new SuperPunch();
  private superEffects?: SuperEffects;
  private superMotion?: SupermanMotion;
  private heatUntil = 0;
  private freezeUntil = 0;
  private readonly punchEffect = new SuperPunchEffect();
  private readonly punchAim = new THREE.Vector3();
  private readonly punchTarget = new THREE.Vector3();
  private readonly knuckle = new THREE.Vector3();
  private punchFovKick = 0;
  private carImpactAudioCooldown = 0;
  private adaptiveDprScale = 1.0;
  private camOcclusionFrac = 1.0;
  // Start grounded right on Downtown Leonida / Neon Palm Boulevard surrounded by bustling city life.
  private playerPos = new THREE.Vector3(DOWNTOWN_LEONIDA_SPAWN.x, 0, DOWNTOWN_LEONIDA_SPAWN.z);
  private playerVel = new THREE.Vector3();
  private playerYaw: number = DOWNTOWN_LEONIDA_SPAWN.playerYaw;
  private camYaw: number = DOWNTOWN_LEONIDA_SPAWN.cameraYaw;
  private camPitch = 0.09;
  private camZoom = 1.0;
  private cameraShake = 0;
  private readonly follow = new FollowMotion();
  private streetElapsed = 0;
  private readonly reduceMotion = typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  private isFlying = false;
  private heroPivotPitch = 0;
  private wasGrounded = true;
  private landingTimer = 0;
  private landingImpact = 0;
  private isBoosting = false;
  private readonly boostCadence = new BoostCadence();
  private readonly flightDelta = new THREE.Vector3();
  private readonly flightStart = new THREE.Vector3();
  private readonly flightHit = new THREE.Vector3();
  private readonly struckVehicles = new WeakMap<WorldVehicle,number>();
  private readonly flightVehicles: WorldVehicle[] = [];
  private isSlamming = false;
  private spaceHoldTime = 0;
  private airTimeSec = 0;
  private shoulderOffset = 0.46;

  private heldVehicle: WorldVehicle | null = null;
  private liftPhase: CarLiftPhase = 'none';
  private liftTimer = 0;
  private liftArcTimer = 0;
  private liftCarStart = new THREE.Vector3();
  private liftCarStartQuat = new THREE.Quaternion();
  private liftCatchPos = new THREE.Vector3();
  private liftSway = new THREE.Vector2();
  private liftSwayVel = new THREE.Vector2();
  private lightning!: GrittyLightningSystem;
  private holdTetherLine!: THREE.Line;
  private throwAimLine!: THREE.Line;
  private contrailLeft!: THREE.Line;
  private contrailRight!: THREE.Line;
  private contrailHistoryL: THREE.Vector3[] = [];
  private contrailHistoryR: THREE.Vector3[] = [];

  private vitals: PlayerVitalState = createInitialPlayerState();
  private primaryCooldown = 0;
  private slamCooldown = 0;
  private zombieGroanTimer = 3.2;
  private flameTexture: THREE.CanvasTexture | null = null;
  private sparkTexture: THREE.CanvasTexture | null = null;
  private readonly effectTemplates = new THREE.Group();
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
  private mobileBrake = false;

  private rafId = 0;
  private disposed = false;
  private paused = false;
  private awaitingReadyRender = false;
  private loadReadyEmitted = false;
  private openingPhase: 'population' | 'materials' | 'compiling' | 'presenting' | 'ready' = 'population';
  private openingWork?: AbortController;
  private readonly openingAdditions: THREE.Object3D[] = [];
  private buildingsPlaced = false;
  private webglContextLost = false;
  private clock = new THREE.Clock();
  private telemetryTimer = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private elapsedTotal = 0;

  // Electric Neon-Blue APEX Palette
  private static readonly NEON_BLUE_CORE = 0xdffbff;
  private static readonly NEON_BLUE_BOLT = 0x00e5ff;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, private readonly difficulty: Difficulty = 'medium',
    private readonly outbreakRoll = Math.random(), private readonly character: Character = 'apex') {
    if (character !== 'apex' && character !== 'superman') this.powers = new GroundPowers(character);
    this.vitals.threatLevel = OUTBREAK_RULES[difficulty].threat;
    if (this.apocalypse) this.atmoMode = 'sunset';
    this.container = container;
    this.callbacks = callbacks;
    this.reportLoadProgress(0.10, 'INITIALIZING HDR PIPELINE & LIGHTING');
    this.initScene();
    this.reportLoadProgress(0.18, 'BUILDING GREATER LEONIDA METROPOLIS');
    this.buildWorld();
  }

  private reportLoadProgress(progress: number, stage: string, ready = false): void {
    if (this.disposed) return;
    this.callbacks.onLoadProgress?.({
      progress: Math.max(0, Math.min(1, progress)),
      stage,
      ready,
    });
  }

  private initScene(): void {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    // Touch-first & native mobile devices: touchscreen laptops on web with a mouse/trackpad keep the desktop pipeline,
    // while native Android/iOS Capacitor builds always engage mobile touch controls & mobile GPU DPR scaling.
    const isTouchDevice =
      Capacitor.isNativePlatform() ||
      (typeof window !== 'undefined' &&
        (window.matchMedia('(pointer: coarse)').matches ||
          (typeof navigator !== 'undefined' &&
            navigator.maxTouchPoints > 0 &&
            !window.matchMedia('(any-pointer: fine)').matches)));
    this.isMobileDevice = isTouchDevice;
    const minViewportDim = Math.min(width, height);
    const maxViewportDim = Math.max(width, height);
    const isPhoneUa =
      typeof navigator !== 'undefined' &&
      /Android.*Mobile|iPhone|iPod/i.test(navigator.userAgent ?? '');
    const isTabletViewport = maxViewportDim >= 768 && minViewportDim >= 540;
    const isPhone = isTouchDevice && (isPhoneUa || !isTabletViewport);
    this.isPhoneDevice = isPhone;
    const formFactor: DeviceFormFactor = isPhone ? 'phone' : isTouchDevice ? 'tablet' : 'desktop';
    this.formFactor = formFactor;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // FXAA is applied once in the compositor.
      precision: 'highp',
      logarithmicDepthBuffer: false,
      powerPreference: 'high-performance',
    });
    const gl = this.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const budgetGpu = debug && isBudgetGpu(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    this.qualityGovernor = new QualityGovernor({
      formFactor,
      initialHardwareTier: budgetGpu ? 'low' : undefined,
    });
    this.qualityProfile = this.qualityGovernor.getProfile();
    this.adaptiveDprScale = this.qualityGovernor.getEffectiveDprScale();
    this.maxDeviceDpr = isPhone ? 1.0 : isTouchDevice ? 1.18 : 1.35;
    const dpr = Math.max(
      0.62,
      Math.min(window.devicePixelRatio || 1, this.maxDeviceDpr) * this.adaptiveDprScale,
    );
    // Cap 120Hz phones & ProMotion/high-refresh tablets to a steady 60 FPS ceiling to prevent mobile SoC thermal throttling.
    this.frameCapMs = isTouchDevice ? 1000 / 60 : 0;

    this.scene = new THREE.Scene();
    this.scene.add(this.actors);
    this.scene.add(this.punchEffect.mesh);
    this.scene.fog = new THREE.FogExp2(RECOMMENDED_FOG_HEX, RECOMMENDED_FOG_DENSITY);

    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.55, 24000);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.90;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.atmoController = createLeonidaAtmosphereController(this.renderer, this.scene);

    // Unified ACESFilmic + LeonidaColorGradePass (5-tap Cavity AO, highlight knee, S-curve grit & vignette)
    // across Phone, Tablet & Desktop so visuals match 1:1! Phones & tablets use a 0-MSAA 8-bit render target (skipping
    // the 11-pass HalfFloat bloom resolve) so mobile tile-based Adreno/Mali/Apple GPUs never stall on GMEM MSAA resolves.
    const targetSamples = isPhone ? 0 :
      !isTouchDevice && this.qualityProfile.tier === 'high' ? 2 : 0;
    const hdrRenderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: isTouchDevice || budgetGpu ? THREE.UnsignedByteType : THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.LinearSRGBColorSpace,
      samples: targetSamples,
    });

    this.composer = new EffectComposer(this.renderer, hdrRenderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    if (!isTouchDevice) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width * dpr), Math.floor(height * dpr)),
        0.26,
        0.24,
        1.18,
      );
      this.composer.addPass(this.bloomPass);
    }
    this.composer.addPass(new OutputPass());
    this.colorGradePass = createLeonidaColorGradePass(width, height, dpr, isPhone);
    if (isTouchDevice && this.colorGradePass.uniforms?.['uDither']) {
      this.colorGradePass.uniforms['uDither'].value = 1.0;
    }
    this.composer.addPass(this.colorGradePass);
    if (!isTouchDevice) {
      this.fxaaPass = new ShaderPass(FXAAShader);
      const pxW = 1 / Math.max(1, width * dpr);
      const pxH = 1 / Math.max(1, height * dpr);
      if (this.fxaaPass.uniforms?.resolution?.value?.set) {
        this.fxaaPass.uniforms.resolution.value.set(pxW, pxH);
      }
      this.composer.addPass(this.fxaaPass);
    }
    if (!isPhone) {
      this.sharpenPass = createUltraHDSharpenPass(width, height, dpr);
      this.composer.addPass(this.sharpenPass);
    }

    this.hemiLight = new THREE.HemisphereLight(0xb8d8ff, 0x8f8578, 1.68);
    this.scene.add(this.hemiLight);

    // Omnidirectional GI shadow-floor fill + anti-sun sky-bounce DirectionalLight so shaded building
    // facades, alleys, porticoes, overpasses, and interiors always stay crisp and clearly visible.
    this.ambientFillLight = new THREE.AmbientLight(0xdce8f8, 0.82);
    this.scene.add(this.ambientFillLight);

    this.skyBounceLight = new THREE.DirectionalLight(0xc4deff, 0.76);
    this.skyBounceLight.castShadow = false;
    this.scene.add(this.skyBounceLight);

    const shadowRes = isPhone ? 1024 : isTouchDevice ? 2048 : 4096;
    const d = isPhone ? 60 : isTouchDevice ? 76 : 102;
    this.sunLight = new THREE.DirectionalLight(0xffd2a6, 2.04);
    const sunDir = this.atmoController.apply(
      this.atmoMode,
      this.isRaining,
      this.sunLight,
      this.hemiLight,
      this.scene,
      this.renderer,
      this.ambientFillLight,
      this.skyBounceLight,
    );
    this.sunLight.position.copy(sunDir).multiplyScalar(185);
    this.sunLight.castShadow = true;
    const shadowPixels = this.qualityProfile.tier === 'low' ? Math.min(shadowRes, 1536) : shadowRes;
    this.sunLight.shadow.mapSize.set(shadowPixels, shadowPixels);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00028;
    // Normal offset scaled to ~0.52 shadow texels (136 m / 2048): removes shadow acne without peter-panning.
    this.sunLight.shadow.normalBias = ((2 * d) / shadowRes) * 0.52;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this.applyQualityProfile();

    void detectHardwareQualityTier({
      glContext: this.renderer.getContext(),
      formFactor,
    }).then((detected) => {
      if (this.disposed) return;
      if (this.qualityGovernor.applyHardwareDetection(detected)) {
        this.applyQualityProfile();
      }
    });

    // Lightweight GPU rain streaks centered around the camera when Rain [R] is active.
    const dropCount = 680;
    const rainPos = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i++) {
      const rx = (Math.random() - 0.5) * 30;
      const ry = Math.random() * 20;
      const rz = (Math.random() - 0.5) * 30;
      rainPos[i * 6] = rx;
      rainPos[i * 6 + 1] = ry;
      rainPos[i * 6 + 2] = rz;
      rainPos[i * 6 + 3] = rx - 0.14;
      rainPos[i * 6 + 4] = ry - 0.85;
      rainPos[i * 6 + 5] = rz - 0.08;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({
        color: 0xcbe2ff,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = this.isRaining;
    this.scene.add(this.rainLines);

    // Close-range character & alley key/rim fill light so APEX, nearby zombies, doorways, and vehicles stay easy to see in deep skyscraper shade
    this.heroKeyLight = new THREE.PointLight(0xf4f8ff, 1.58, 36, 1.05);
    this.scene.add(this.heroKeyLight);

    this.physicsWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -24, 0),
    });
    this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
    this.physicsWorld.defaultContactMaterial.restitution = 0.22;

    // Pooled circular buffer of 120 tire skidmarks (zero GC allocation during drifts/braking)
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x090a0d,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidInst = new THREE.InstancedMesh(skidGeo, skidMat, 120);
    this.skidInst.frustumCulled = false;
    const hideZero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let s = 0; s < 120; s++) this.skidInst.setMatrixAt(s, hideZero);
    this.scene.add(this.skidInst);

    // Coastal Leonida Beach & Marina Seagulls (react to thunder, explosions, and horns!)
    const gullGeo = new THREE.BufferGeometry();
    gullGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-0.55, 0.08, -0.05, 0, 0, 0.14, 0, 0, -0.14, 0.55, 0.08, -0.05, 0, 0, 0.14, 0, 0, -0.14],
        3,
      ),
    );
    gullGeo.computeVertexNormals();
    this.seagullInst = new THREE.InstancedMesh(
      gullGeo,
      new THREE.MeshBasicMaterial({ color: 0xf1f5f9, side: THREE.DoubleSide }),
      24,
    );
    this.seagullInst.frustumCulled = false;
    for (let g = 0; g < 24; g++) {
      this.seagulls.push({
        cx: g < 16 ? 385 + (g % 3) * 42 : 490 + (g % 2) * 55,
        cz: -360 + g * 58,
        angle: (g / 24) * Math.PI * 2,
        radius: 18 + (g % 5) * 9,
        alt: 8 + (g % 4) * 4.5,
        speed: 0.48 + (g % 3) * 0.14,
      });
    }
    this.seagullInst.visible = !this.apocalypse;
    this.scene.add(this.seagullInst);

    // Dusk/Night warm hovering insect/moth particles catching streetlamp haze (soft radial dot texture, never raw squares!)
    const mothTex = this.ensureSparkTexture();
    const mothCount = 52;
    const mothArr = new Float32Array(mothCount * 3);
    for (let m = 0; m < mothCount; m++) {
      const ang = (m / mothCount) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 4.2 + Math.random() * 10.5;
      mothArr[m * 3] = Math.cos(ang) * rad;
      mothArr[m * 3 + 1] = 2.4 + Math.random() * 6.2;
      mothArr[m * 3 + 2] = Math.sin(ang) * rad;
    }
    const mothGeo = new THREE.BufferGeometry();
    mothGeo.setAttribute('position', new THREE.BufferAttribute(mothArr, 3));
    this.mothPoints = new THREE.Points(
      mothGeo,
      new THREE.PointsMaterial({
        color: 0xffe49e,
        map: mothTex,
        alphaTest: 0.02,
        blending: THREE.AdditiveBlending,
        size: 0.045,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
      }),
    );
    this.mothPoints.frustumCulled = false;
    this.scene.add(this.mothPoints);
  }

  private buildWorld(): void {
    // Smaller simulation budgets on bandwidth-limited desktops, independent of touch UI.
    this.populationTier = this.qualityProfile.tier === 'low' && !this.isMobileDevice
      ? 'tablet' : this.formFactor;
    const stages = buildViceCityWorldStages(this.scene, this.physicsWorld, this.populationTier, this.apocalypse);
    let progress = 0.18;
    const advance = () => {
      if (this.disposed) return;
      const step = stages.next();
      if (!step.done) {
        progress += 0.01;
        this.reportLoadProgress(progress, step.value);
        this.rafId = requestAnimationFrame(advance);
        return;
      }
      this.worldEnv = step.value;
      this.initWorldAndEntities();
      this.bindInputs();
      this.animate();
    };
    this.rafId = requestAnimationFrame(advance);
  }

  private initWorldAndEntities(): void {
    this.cityVisibility = new CityInstanceVisibility(this.scene);
    this.ruins = new RuinedCity(this.worldEnv, this.isMobileDevice);
    this.scene.add(this.ruins.root);
    this.parkedAssetGrid.clear();
    this.liftableAssetGrid.clear();
    for (const a of this.worldEnv.liftableAssets) {
      const gx = Math.floor(a.x / 32);
      const gz = Math.floor(a.z / 32);
      const key = ((gx + 2048) << 12) ^ (gz + 2048);
      let allBucket = this.liftableAssetGrid.get(key);
      if (!allBucket) {
        allBucket = [];
        this.liftableAssetGrid.set(key, allBucket);
      }
      allBucket.push(a);

      if (a.category === 'boat' || a.category === 'prop') continue;
      let bucket = this.parkedAssetGrid.get(key);
      if (!bucket) {
        bucket = [];
        this.parkedAssetGrid.set(key, bucket);
      }
      bucket.push(a);
    }
    this.destructibleGrid.clear();
    for (const d of this.worldEnv.destructibles) {
      const gx = Math.floor(d.x / 32);
      const gz = Math.floor(d.z / 32);
      const key = ((gx + 2048) << 12) ^ (gz + 2048);
      let dBucket = this.destructibleGrid.get(key);
      if (!dBucket) {
        dBucket = [];
        this.destructibleGrid.set(key, dBucket);
      }
      dBucket.push(d);
    }
    this.lightning = new GrittyLightningSystem(this.scene);
    const sites = outbreakSites(this.difficulty, this.outbreakRoll);
    if (this.difficulty === 'easy') {
      // Centre initial traffic and pedestrian selection on this district.
      // Resolve the exact street after the district colliders are ready.
      this.playerPos.set(sites[0].x, 0, sites[0].z + 46);
    }
    const spawnGround = this.worldEnv.getGroundHeightAt(
      this.playerPos.x,
      this.playerPos.z,
      0, // Street elevation, even at crossings with an elevated expressway.
    );
    const spawnDeck = this.worldEnv.queryBuildingAt(
      this.playerPos.x,
      this.playerPos.z,
      0.42,
      spawnGround + 3,
    );
    this.playerPos.y = spawnDeck?.roofY ?? Math.max(0, spawnGround);
    this.prevPlayerYaw = this.playerYaw;
    this.wasGrounded = true;

    this.rovingHordes = this.apocalypse ? [] : sites.map((c) => {
      const directionLength = Math.hypot(c.dirX, c.dirZ) || 1;
      return {
        ...c,
        dirX: c.dirX / directionLength,
        dirZ: c.dirZ / directionLength,
      };
    });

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

    this.reportLoadProgress(0.24, 'STREAMING 3D MODELS (0 / 10)');

    Promise.all([loadCoreGLBAssets((p) => {
      this.reportLoadProgress(
        0.24 + p.fraction * 0.56,
        `STREAMING 3D MODELS (${p.loadedCount} / ${p.totalCount}) · ${p.label}`,
      );
    }), loadFighter(this.character)])
      .then(([glbs, fighter]) => {
        if (this.disposed) return;
        this.glbs = glbs;
        const name = CHARACTERS[this.character].name.toUpperCase();
        this.reportLoadProgress(0.84, this.apocalypse
          ? 'BUILDING THE RUINS OF LEONIDA' : `DEPLOYING ${name} AND THE OUTBREAKS`);

        // Give the hero's rig its own loading frame before constructing the street population.
        this.pendingSpawnQueue.push(() => {
          if (this.powers && fighter) {
            this.hero = new GroundRig(fighter, this.powers);
            if (this.character !== 'mason') {
              this.groundEffects = new GroundEffects(this.powers, this.reduceMotion);
              this.hero.root.add(this.groundEffects.mesh);
            }
          } else {
            this.hero = buildApexHero(glbs.readyPlayer, fighter ?? glbs.apexTripo, this.character === 'superman');
            if (this.character === 'superman') {
              this.superEffects = new SuperEffects(this.hero.root,this.hero.bones.head!.bone);
              this.superMotion = new SupermanMotion(this.hero);
              this.scene.add(this.superEffects.root);
              this.hero.auraLight.color.setHex(0xff652e);
            }
          }
          this.hero.root.position.copy(this.playerPos);
          this.scene.add(this.hero.root);
        });

        // Every neighborhood is reachable on every device. Scale the number of lots
        // per block, and prepare the shared materials before the first aerial view.
        const denseDistricts = getImportedDistrictsForTier(this.formFactor);
        for (const spec of IMPORTED_DISTRICTS) {
          this.pendingSpawnQueue.push(() => {
            if (this.disposed) return;
            const district = buildDistrict(spec, this.worldEnv, this.districtKit, denseDistricts.includes(spec), this.apocalypse);
            this.scene.add(district.root);
            this.importedDistrictRoots.push(district);
            district.root.traverse(child => {
              if (child instanceof THREE.Mesh || child instanceof THREE.Line) this.openingAdditions.push(child);
            });
            this.districtVisibilityTimer = 1;
          });
        }
        void streamExtendedGLBAssets(
          glbs,
          {
            onStreetFleetReady: (readyGlbs) => {
              if (this.disposed) return;
              this.prepareStreamedZombies(readyGlbs);
              if (this.apocalypse) return;
              const copies = this.isPhoneDevice ? 1 : 2;
              const suvCopies = this.isPhoneDevice ? 1 : 3;
              const fleetUpgrades: Array<{
                key: TripoVehiclePresetKey;
                gltf: NonNullable<LoadedGameGLBs['swatPoliceVehicleTripo']>;
              }> = [];
              const pushIfLoaded = (
                key: TripoVehiclePresetKey,
                g: LoadedGameGLBs['swatPoliceVehicleTripo'],
                count: number,
              ) => {
                if (!g) return;
                for (let c = 0; c < count; c++) fleetUpgrades.push({ key, gltf: g });
              };
              pushIfLoaded('swat_cruiser', readyGlbs.swatPoliceVehicleTripo, copies);
              pushIfLoaded('rock_tour_bus', readyGlbs.rockTourBusTripo, copies);
              pushIfLoaded('mercedes_suv', readyGlbs.mercedesSuvTripo, suvCopies);
              pushIfLoaded('black_suv', readyGlbs.blackSuvTripo, suvCopies);
              pushIfLoaded('tofas_kartal', readyGlbs.tofasKartalTripo, copies);
              pushIfLoaded('hyundai_i10', readyGlbs.hyundaiI10Tripo, copies);

            for (const item of fleetUpgrades) {
              this.pendingSpawnQueue.push(() => {
                if (this.disposed) return;
                // Upgrade a distant non-special procedural traffic car (>48m away) so new models roll naturally into view
                const idx = this.vehicles.findIndex(
                  (v) =>
                    !v.isHeld &&
                    !v.isThrown &&
                    !v.playerDriven &&
                    !v.exploded &&
                    !v.mesh.userData.isTripoVehicle &&
                    v.vehicleKind !== 'swat_apc' &&
                    v.vehicleKind !== 'swat_cruiser' &&
                    Math.hypot(
                      v.body.position.x - this.playerPos.x,
                      v.body.position.z - this.playerPos.z,
                    ) > 48,
                );
                if (idx < 0) return;
                const old = this.vehicles[idx];
                const ox = old.body.position.x;
                const oz = old.body.position.z;
                this.scene.remove(old.mesh);
                this.physicsWorld.removeBody(old.body);
                this.vehicles[idx] = spawnTripoWorldVehicle(
                  old.id,
                  item.key,
                  item.gltf,
                  readyGlbs.readyPlayer,
                  ox,
                  oz,
                  old.driveAxis,
                  old.laneCoord,
                  old.driveDir,
                  this.scene,
                  this.physicsWorld,
                  false,
                  old.roadCoord,
                  old.laneIndex ?? 0,
                );
                if (this.openingPhase === 'compiling') {
                  this.openingAdditions.push(this.vehicles[idx].mesh);
                }
              });
            }
          },
          onArchitectureReady: (readyGlbs) => {
            if (this.disposed) return;
            for (const plot of TRIPO_BUILDING_PLOTS) {
              this.pendingSpawnQueue.push(() => {
                if (this.disposed) return;
                const root = spawnSingleTripoBuildingPlot(
                  plot,
                  readyGlbs,
                  this.scene,
                  this.physicsWorld,
                  this.worldEnv.getGroundHeightAt,
                  this.worldEnv.registerCollider,
                  this.qualityProfile.tier === 'low',
                );
                if (root) this.ruins?.burnPlot(root);
                if (root && this.openingPhase === 'compiling') this.openingAdditions.push(root);
              });
            }
            this.pendingSpawnQueue.push(() => {
              this.worldEnv.streetSun.bake(this.worldEnv.buildings.streetBuildings());
              this.buildingsPlaced = true;
            });
          },
        },
        this.populationTier,
        );

        // 2. Fill the avenues with a diverse, fast-flowing GTA 6 vehicle fleet scaled to each device's budget & visible radius.
        const densityBudget = getCityDensityBudget(this.populationTier);
        const maxRoadCars = this.apocalypse ? 0 : densityBudget.roadVehicles;
        const initRoadCars = densityBudget.initialRoadVehicles;
        const remainingCars: Array<() => void> = [];
        const maxSpawnRadius = this.isPhoneDevice ? 118 : this.formFactor === 'tablet' ? 168 : 188;
        const spawnCandidates = pickNearestRoadSpawns(
          this.playerPos.x,
          this.playerPos.z,
          14,
          maxSpawnRadius,
          maxRoadCars,
          17,
        );

        for (let i = 0; i < maxRoadCars; i++) {
          const slot = spawnCandidates[i % Math.max(1, spawnCandidates.length)];
          const axis: 'x' | 'z' = slot ? slot.axis : i % 2 === 0 ? 'z' : 'x';
          const dir = slot ? slot.dir : (i % 2 === 0 ? 1 : -1);
          const roadCoord = slot ? slot.roadCoord : (axis === 'z' ? [-160, -80, 0, 80, 160, 240, 320][i % 7] : [-160, -80, 0, 80, 160][i % 5]);
          const laneIndex: 0 | 1 = slot ? slot.laneIndex : ((i >> 1) % 2 as 0 | 1);
          const laneCoord = slot ? slot.laneCoord : roadCoord + getRightHandLaneOffset(axis, dir, laneIndex);
          // Spread any wrapped slot indices slightly along road axis so initial spawns never overlap
          const wrapPass = Math.floor(i / Math.max(1, spawnCandidates.length));
          const wrapShift = wrapPass * 14 * dir;
          const vx = (slot ? slot.x : axis === 'z' ? laneCoord : -240 + ((i * 61) % 480)) + (axis === 'x' ? wrapShift : 0);
          const vz = (slot ? slot.z : axis === 'z' ? -240 + ((i * 61) % 480) : laneCoord) + (axis === 'z' ? wrapShift : 0);
          const vehicleIndex = i + 1;

          const spawnCar = () => {
            const pickTripoPreset = (): { key: TripoVehiclePresetKey; gltf: NonNullable<LoadedGameGLBs['swatPoliceVehicleTripo']> } | null => {
              if (glbs.swatPoliceVehicleTripo && (vehicleIndex === 3 || vehicleIndex % 16 === 3)) {
                return { key: 'swat_cruiser', gltf: glbs.swatPoliceVehicleTripo };
              }
              if (glbs.blueCityBusTripo && (vehicleIndex === 4 || vehicleIndex % 18 === 4)) {
                return { key: 'blue_city_bus', gltf: glbs.blueCityBusTripo };
              }
              if (glbs.rockTourBusTripo && (vehicleIndex === 6 || vehicleIndex % 22 === 6)) {
                return { key: 'rock_tour_bus', gltf: glbs.rockTourBusTripo };
              }
              if (glbs.mercedesSuvTripo && vehicleIndex % 13 === 1) {
                return { key: 'mercedes_suv', gltf: glbs.mercedesSuvTripo };
              }
              if (glbs.blackSuvTripo && vehicleIndex % 13 === 5) {
                return { key: 'black_suv', gltf: glbs.blackSuvTripo };
              }
              if (glbs.tofasKartalTripo && vehicleIndex % 13 === 8) {
                return { key: 'tofas_kartal', gltf: glbs.tofasKartalTripo };
              }
              if (glbs.hyundaiI10Tripo && vehicleIndex % 13 === 10) {
                return { key: 'hyundai_i10', gltf: glbs.hyundaiI10Tripo };
              }
              return null;
            };

            const spawnAsSwatApc =
              Boolean(glbs.swatVehicleTripo) && (vehicleIndex === 2 || vehicleIndex % 16 === 0);
            const tripoPreset = spawnAsSwatApc ? null : pickTripoPreset();
            const isLongBus =
              tripoPreset?.key === 'blue_city_bus' || tripoPreset?.key === 'rock_tour_bus';
            const minGap = isLongBus ? 14.5 : 8.2;
            const shiftStep = isLongBus ? 15.5 : 9.5;

            // Ensure no active car or bus is already parked/driving within safe bumper clearance
            let spawnX = vx;
            let spawnZ = vz;
            for (let pass = 0; pass < 3; pass++) {
              let shifted = false;
              for (const other of this.vehicles) {
                if (Math.hypot(other.body.position.x - spawnX, other.body.position.z - spawnZ) < minGap) {
                  if (axis === 'z') spawnZ += dir * shiftStep;
                  else spawnX += dir * shiftStep;
                  shifted = true;
                }
              }
              if (!shifted) break;
            }

            const car = spawnAsSwatApc
              ? spawnSwatBearcatVehicle(
                  vehicleIndex,
                  glbs.swatVehicleTripo!,
                  glbs.readyPlayer,
                  spawnX,
                  spawnZ,
                  axis,
                  laneCoord,
                  dir,
                  this.scene,
                  this.physicsWorld,
                  false,
                  roadCoord,
                  laneIndex,
                )
              : tripoPreset
                ? spawnTripoWorldVehicle(
                    vehicleIndex,
                    tripoPreset.key,
                    tripoPreset.gltf,
                    glbs.readyPlayer,
                    spawnX,
                    spawnZ,
                    axis,
                    laneCoord,
                    dir,
                    this.scene,
                    this.physicsWorld,
                    false,
                    roadCoord,
                    laneIndex,
                  )
                : vehicleIndex % 7 === 0
                  ? spawnFerrariVehicle(
                      vehicleIndex,
                      glbs.ferrari,
                      glbs.readyPlayer,
                      spawnX,
                      spawnZ,
                      axis,
                      laneCoord,
                      dir,
                      this.scene,
                      this.physicsWorld,
                      false,
                      roadCoord,
                      laneIndex,
                    )
                  : spawnSculptedDrivingVehicle(
                      vehicleIndex,
                      pickTrafficVehicleKind(vehicleIndex),
                      glbs.readyPlayer,
                      spawnX,
                      spawnZ,
                      axis,
                      roadCoord,
                      laneCoord,
                      laneIndex,
                      dir,
                      this.scene,
                      this.physicsWorld,
                      false,
                    );
            this.vehicles.push(car);
          };
          if (i < initRoadCars) this.pendingSpawnQueue.push(spawnCar);
          else remainingCars.push(spawnCar);
        }

        const initCivs = this.apocalypse ? 0 : densityBudget.initialPedestrians;
        const targetCivs = this.apocalypse ? 0 : densityBudget.pedestrians;
        for (let c = 0; c < initCivs; c++) {
          this.pendingSpawnQueue.push(() => this.spawnSidewalkCivilian());
        }
        // Establish every pack once, before play starts, including distant districts.
        if (this.apocalypse) {
          this.queueApocalypseHordes();
        } else {
          for (const horde of this.rovingHordes) {
            this.queueHorde(horde);
          }
        }

        this.pendingSpawnQueue.push(...remainingCars);
        const queuedCivilians = Math.max(0, targetCivs - initCivs);
        for (let c = 0; c < queuedCivilians; c++) {
          this.pendingSpawnQueue.push(() => this.spawnSidewalkCivilian());
        }

        // Armored patrols add officers beyond the normal pedestrian budget.
        // Assemble the reserve in separate loading tasks, before a vehicle
        // can request two expensive skeleton bindings in a single frame.
        const reserveSeeds = this.apocalypse ? [] : [7, 3, 6, 10, 4, 9];
        for (const seed of reserveSeeds.slice(0, this.patrolReserveSize)) {
          this.pendingSpawnQueue.push(() => {
            const officer = this.createCivilianRig(seed, true);
            this.releaseCivilianRig(officer);
          });
        }
        if (this.apocalypse) {
          for (const vehicle of [...this.worldEnv.skywayTrains, ...this.worldEnv.cityDrones]) vehicle.mesh.visible = false;
        } else {
          this.flamingos = spawnSouthBeachFlamingos(glbs.flamingo, this.scene);
        }

        // End the initial batch here. Background districts may keep arriving.
        this.pendingSpawnQueue.push(() => {
          this.reportLoadProgress(0.95, 'COMPILING GPU SHADERS & RENDERING LEONIDA');
          this.openingPhase = 'materials';
        });
        this.awaitingReadyRender = true;

        this.callbacks.onAnnouncement(
          `${name} // GREATER LEONIDA OUTBREAK`,
          characterHints(this.character),
        );
      })
      .catch((err) => {
        console.error('Failed loading GLB assets:', err);
        this.loadReadyEmitted = true;
        this.reportLoadProgress(1, 'READY', true);
      });
  }

  private bindInputs(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('mouseup', this.handleMouseUp);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    dom.addEventListener('contextmenu', this.preventContext);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private preventContext = (e: MouseEvent) => e.preventDefault();

  private clearTransientInputs(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.isDraggingLook = false;
    this.mobileMove.x = 0;
    this.mobileMove.y = 0;
    this.mobileAscend = 0;
    this.mobileFiring = false;
    this.mobileBrake = false;
    this.isBoosting = false;
    this.spaceHoldTime = 0;
  }

  private releasePointerLock(): void {
    if (document.pointerLockElement !== this.renderer.domElement) return;
    document.exitPointerLock();
  }

  private handleWindowBlur = (): void => {
    this.clearTransientInputs();
    this.releasePointerLock();
    soundFX.updateVehicleEngine(false, 0);
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearTransientInputs();
      this.releasePointerLock();
      soundFX.updateVehicleEngine(false, 0);
      soundFX.suspend();
      return;
    }
    this.clock.getDelta();
    if (!this.paused) soundFX.resumeIfUnmuted();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.webglContextLost = true;
    this.openingWork?.abort();
    this.openingAdditions.length = 0;
    if (this.awaitingReadyRender && this.openingPhase !== 'population') {
      this.openingPhase = 'materials';
    }
    this.clearTransientInputs();
    soundFX.updateVehicleEngine(false, 0);
    soundFX.suspend();
  };

  private handleContextRestored = (): void => {
    this.webglContextLost = false;
    this.lastFrameAt = 0;
    this.clock.getDelta();
    this.atmoController.apply(
      this.atmoMode,
      this.isRaining,
      this.sunLight,
      this.hemiLight,
      this.scene,
      this.renderer,
      this.ambientFillLight,
      this.skyBounceLight,
    );
    this.applyQualityProfile();
    this.renderer.shadowMap.needsUpdate = true;
    this.handleResize();
    if (!this.paused) soundFX.resumeIfUnmuted();
  };

  private handlePointerLockChange = (): void => {
    if (document.pointerLockElement !== this.renderer.domElement) {
      this.clearTransientInputs();
      this.lastFrameAt = 0;
    }
  };

  private handlePointerLockError = (): void => {
    this.clearTransientInputs();
    console.warn('Pointer lock was rejected; click the game to try again.');
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const baseDpr = Math.min(window.devicePixelRatio || 1, this.maxDeviceDpr);
    const dpr = Math.max(0.65, baseDpr * this.adaptiveDprScale);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // setPixelRatio already resizes the drawing buffer.
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h);
    // Low quality skips the full-screen postprocessing passes on every form factor.
    const useComposer = Boolean(this.composer) && this.qualityProfile.tier !== 'low';
    if (useComposer && this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      const tx = 1 / Math.max(1, w * dpr);
      const ty = 1 / Math.max(1, h * dpr);
      this.colorGradePass?.uniforms['uTexel'].value.set(tx, ty);
      this.sharpenPass?.uniforms['uTexel'].value.set(tx, ty);
      this.fxaaPass?.uniforms['resolution'].value.set(tx, ty);
    }
  };

  private tryVaultObstacle(): boolean {
    if (this.isFlying || !this.isPlayerGrounded() || this.drivingVehicle) return false;
    const fX = Math.sin(this.playerYaw);
    const fZ = Math.cos(this.playerYaw);
    const frontHit = this.worldEnv.queryBuildingAt(
      this.playerPos.x + fX * 0.95,
      this.playerPos.z + fZ * 0.95,
      0.42,
      this.playerPos.y,
    );
    const climbDelta = frontHit ? frontHit.roofY - this.playerPos.y : 0;
    if (climbDelta >= 0.45 && climbDelta <= 2.35) {
      this.vaultTimer = 0.28;
      this.playerVel.y = Math.max(10.5, climbDelta * 6.5);
      this.playerVel.x = fX * 7.2;
      this.playerVel.z = fZ * 7.2;
      soundFX.playFootstep(this.getGroundSurfaceAt(this.playerPos.x, this.playerPos.z), true, false);
      return true;
    }
    return false;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    soundFX.unlock();
    if (e.code === 'Escape') {
      e.preventDefault();
      this.clearTransientInputs();
      this.releasePointerLock();
      return;
    }
    if (this.paused || e.repeat) return;
    const code = e.code;
    this.keys.add(code);

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'KeyF') {
      this.toggleFlight();
    } else if (code === 'Space') {
      this.triggerJumpOrVault();
    } else if (code === 'KeyE') {
      this.triggerCarGrabOrThrow();
    } else if (code === 'KeyV') {
      this.toggleEnterExitVehicle();
    } else if (code === 'KeyQ') {
      this.triggerInteriorInteraction();
    } else if (code === 'KeyH') {
      this.triggerCarHorn();
    } else if (code === 'KeyG') {
      this.triggerMeteorSlam();
    } else if (code === 'KeyT') {
      this.cycleAtmosphereMode();
    } else if (code === 'KeyR') {
      this.toggleRain();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    // Ignore synthetic touch->mouse compatibility events on phones & tablets (MobileTouchDeck handles touch!)
    if (this.isMobileDevice || this.paused) return;
    soundFX.unlock();
    const dom = this.renderer.domElement;
    if (
      document.pointerLockElement !== dom &&
      window.matchMedia('(pointer: fine)').matches &&
      dom.requestPointerLock
    ) {
      try {
        const request = dom.requestPointerLock() as Promise<void> | void;
        request?.catch((error: unknown) => {
          this.clearTransientInputs();
          console.warn('Pointer lock request failed:', error);
        });
      } catch (error) {
        this.clearTransientInputs();
        console.warn('Pointer lock request failed:', error);
      }
    }

    if (e.button === 0) {
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (this.drivingVehicle && this.drivingVehicle !== this.bearcat) return;
      if (this.heldVehicle) {
        this.requestCarThrow();
      } else {
        this.fireChainLightning();
      }
    } else if (e.button === 2) {
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (!this.drivingVehicle) {
        if (this.heldVehicle) {
          this.requestCarThrow();
        } else {
          this.triggerPunch();
        }
      }
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.isMobileDevice || this.paused) return;
    if (document.pointerLockElement === this.renderer.domElement) {
      if (e.movementX || e.movementY) this.freeLookTime = 1.45;
      this.camYaw -= THREE.MathUtils.clamp(e.movementX, -160, 160) * 0.0028;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + THREE.MathUtils.clamp(e.movementY, -140, 140) * 0.0025,
        -1.46,
        1.46,
      );
      return;
    }
    if (!this.isDraggingLook) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    if (dx || dy) this.freeLookTime = 1.45;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0052;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0042, -1.46, 1.46);
  };

  private handleMouseUp = (): void => {
    this.mouseDown = false;
    this.isDraggingLook = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    // Scroll wheel zooms in (down to 0.42x to inspect APEX's face up close) or out (1.6x)
    if (this.paused) return;
    const wheel = THREE.MathUtils.clamp(e.deltaY, -180, 180);
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + wheel * 0.0007, 0.42, 1.6);
  };

  public setMobileMove(x: number, y: number): void {
    if (this.paused) return;
    this.mobileMove.x = x;
    this.mobileMove.y = y;
  }

  public rotateCameraByTouch(dx: number, dy: number): void {
    if (this.paused || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const clampedDx = THREE.MathUtils.clamp(dx, -72, 72);
    const clampedDy = THREE.MathUtils.clamp(dy, -72, 72);
    if (clampedDx || clampedDy) this.freeLookTime = 1.45;
    const sensScale = this.formFactor === 'tablet' ? 0.88 : 1.0;
    this.camYaw -= clampedDx * 0.0054 * sensScale;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + clampedDy * 0.0046 * sensScale, -1.46, 1.46);
  }

  public zoomCameraByPinch(pinchRatio: number): void {
    if (this.paused || !Number.isFinite(pinchRatio) || pinchRatio <= 0) return;
    this.camZoom = THREE.MathUtils.clamp(this.camZoom / pinchRatio, 0.42, 1.6);
  }

  public zoomCameraByDelta(delta: number): void {
    if (this.paused) return;
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + delta, 0.42, 1.6);
  }

  public setMobileAscend(dir: number): void {
    if (this.leap.phase && !this.paused) {
      this.mobileAscend = dir;
      return;
    }
    if (this.powers || this.paused || this.drivingVehicle || this.floor) {
      this.mobileAscend = 0;
      return;
    }
    this.mobileAscend = dir;
    if (dir > 0 && !this.isFlying) {
      if (this.superMotion && this.isPlayerGrounded()) this.superMotion.prepareLaunch();
      else this.isFlying = true;
    }
  }

  public setMobileFiring(active: boolean): void {
    if (this.paused) {
      this.mobileFiring = false;
      return;
    }
    this.mobileFiring = active;
    if (active && (!this.drivingVehicle || this.drivingVehicle === this.bearcat)) {
      if (this.heldVehicle) this.requestCarThrow();
      else this.fireChainLightning();
    }
  }

  public toggleFlight(): void {
    if (this.paused) return;
    if (this.drivingVehicle) {
      if (this.drivingVehicle === this.bearcat) this.exitDrivenVehicle();
      return;
    }
    if (this.character === 'mason') return this.deployBearcat();
    if (this.floor) return;
    if (this.character === 'ethan') {
      if (this.leap.phase) {
        this.leap.stop();
        this.mobileAscend = 0;
        this.playerVel.setScalar(0);
      }
      else if (!this.heldVehicle && !this.isSlamming) {
        this.travelHintUntil = this.leap.launch(this.worldEnv, this.playerPos)
          ? 0 : this.elapsedTotal+2;
      }
      return;
    }
    if (this.powers?.character === 'nolyn') {
      if (this.hero && !this.heldVehicle && !this.isSlamming && this.liftPhase === 'none' && this.powers.startPush()) {
        this.prevPlayerYaw = this.playerYaw = this.camYaw + Math.PI;
        soundFX.playTechnique('Push',true);
      }
      return;
    }
    if (this.powers) {
      this.powers.running = !this.powers.running;
      return;
    }
    if (this.superMotion?.launching) return this.superMotion.cancelLaunch();
    if (this.isFlying) this.isFlying = false;
    else if (this.superMotion && this.isPlayerGrounded() && !this.heldVehicle && !this.punch.active) {
      this.superMotion.prepareLaunch();
    } else this.takeOff();
  }

  private takeOff() {
    this.isFlying = true;
    this.playerVel.y = Math.max(this.playerVel.y, 18);
    this.spawnShockwaveRing(this.playerPos.clone(),
      this.superMotion ? 0xffe7c0 : ApexOpenWorldEngine.NEON_BLUE_BOLT,5.5,.35);
    if (this.superMotion) soundFX.playSuperPunch(false);
    else soundFX.playThunderclap();
  }

  public setBoost(active: boolean): void {
    if (this.paused) return;
    this.isBoosting = active;
  }

  public setMobileBrake(active: boolean): void {
    if (this.paused) return;
    this.mobileBrake = active;
  }

  public triggerCarHorn(): void {
    if (this.paused) return;
    if (this.drivingVehicle && !this.drivingVehicle.exploded) {
      soundFX.playCarHorn();
      this.hornFlashTimer = 0.45;
    }
  }

  public triggerJumpOrVault(): void {
    if (this.paused || this.drivingVehicle) return;
    if (this.floor) {
      if (this.isPlayerGrounded()) this.playerVel.y = 8;
      return;
    }
    if (!this.powers && !this.isFlying && !this.isPlayerGrounded() && this.airTimeSec > 0.16) {
      this.isFlying = true;
      this.playerVel.y = Math.max(this.playerVel.y, 16);
      return;
    }
    if (!this.isFlying && this.isPlayerGrounded()) {
      if (!this.tryVaultObstacle()) {
        this.playerVel.y = 14.2;
      }
    }
  }

  public cycleAtmosphereMode(): void {
    if (this.paused) return;
    const next: Record<LeonidaAtmosphereMode, LeonidaAtmosphereMode> = {
      sunset: 'night',
      night: 'noon',
      noon: 'sunset',
    };
    this.atmoMode = next[this.atmoMode];
    this.atmoController.apply(
      this.atmoMode,
      this.isRaining,
      this.sunLight,
      this.hemiLight,
      this.scene,
      this.renderer,
      this.ambientFillLight,
      this.skyBounceLight,
    );
  }

  public toggleRain(): void {
    if (this.paused) return;
    this.isRaining = !this.isRaining;
    this.atmoController.apply(
      this.atmoMode,
      this.isRaining,
      this.sunLight,
      this.hemiLight,
      this.scene,
      this.renderer,
      this.ambientFillLight,
      this.skyBounceLight,
    );
    if (this.rainLines) this.rainLines.visible = this.isRaining;
  }

  private applyQualityProfile(): void {
    this.qualityProfile = this.qualityGovernor.getProfile();
    this.adaptiveDprScale = this.qualityGovernor.getEffectiveDprScale();
    const prof = this.qualityProfile;

    if (this.bloomPass) this.bloomPass.enabled = prof.bloomEnabled;
    if (this.sharpenPass) this.sharpenPass.enabled = prof.sharpenEnabled;
    if (this.fxaaPass) this.fxaaPass.enabled = prof.fxaaEnabled;
    if (this.colorGradePass?.uniforms?.['uQualityLevel']) {
      this.colorGradePass.uniforms['uQualityLevel'].value =
        prof.tier === 'low' || this.isPhoneDevice ? 0.0 : prof.tier === 'medium' ? 1.0 : 2.0;
    }

    if (this.sunLight) {
      const d = prof.shadowFrustumRadius;
      const shadowMapW = Math.max(512, this.sunLight.shadow.mapSize.width);
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.sunLight.shadow.normalBias = ((2 * d) / shadowMapW) * 0.52;
    }

    if (prof.shadowUpdateStride <= 1) {
      this.renderer.shadowMap.autoUpdate = true;
    } else {
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.handleResize();
  }

  public setQualityMode(mode: QualityMode): void {
    this.qualityGovernor.setMode(mode);
    this.applyQualityProfile();
    this.telemetryTimer = 0.1;
    this.emitTelemetryIfDue(0);
  }

  public cycleQualityMode(): QualityMode {
    const next = nextQualityMode(this.qualityGovernor.getMode());
    this.setQualityMode(next);
    return next;
  }

  public toggleAudioMute(): boolean {
    return soundFX.setMuted(!soundFX.muted);
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.clearTransientInputs();
      this.releasePointerLock();
      soundFX.updateVehicleEngine(false, 0);
      soundFX.suspend();
    } else {
      this.clock.getDelta();
      this.lastFrameAt = 0;
      this.fpsAccum = 0;
      this.frameCounter = 0;
      soundFX.resumeIfUnmuted();
    }
  }

  public async applyCustomTexture(
    role: 'hero' | 'zombie',
    imageUrl: string,
  ): Promise<void> {
    if (role === 'hero' && this.powers) return;
    const maps = await synthesizePBRFromImage(
      imageUrl,
      role === 'hero' ? 'neon-blue' : 'crimson-necrotic',
    );
    if (role === 'hero' && this.hero && 'suitMaterial' in this.hero) {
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

  private raycastDestructibleProp(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxDist: number,
  ): { prop: DestructibleProp; dist: number; hitPoint: THREE.Vector3 } | null {
    let best: { prop: DestructibleProp; dist: number; hitPoint: THREE.Vector3 } | null = null;
    const bestT = maxDist;
    const invX = Math.abs(rayDir.x) > 1e-6 ? 1 / rayDir.x : 1e6;
    const invY = Math.abs(rayDir.y) > 1e-6 ? 1 / rayDir.y : 1e6;
    const invZ = Math.abs(rayDir.z) > 1e-6 ? 1 / rayDir.z : 1e6;

    // Ignore any barrier strictly behind the player relative to the camera
    const minCamDist = Math.max(0.2, rayOrigin.distanceTo(this.playerPos) - 1.6);

    for (const d of this.worldEnv.destructibles) {
      if (d.broken) continue;
      const dx = d.x - rayOrigin.x;
      const dz = d.z - rayOrigin.z;
      if (dx * dx + dz * dz > (maxDist + 10) * (maxDist + 10)) continue;

      const pad = 0.52;
      const minX = d.collider.minX - pad;
      const maxX = d.collider.maxX + pad;
      const minY = -0.25;
      const maxY = d.collider.roofY + pad;
      const minZ = d.collider.minZ - pad;
      const maxZ = d.collider.maxZ + pad;

      const t1 = (minX - rayOrigin.x) * invX;
      const t2 = (maxX - rayOrigin.x) * invX;
      const t3 = (minY - rayOrigin.y) * invY;
      const t4 = (maxY - rayOrigin.y) * invY;
      const t5 = (minZ - rayOrigin.z) * invZ;
      const t6 = (maxZ - rayOrigin.z) * invZ;

      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));

      if (tmax >= Math.max(minCamDist, tmin) && tmin < bestT && (!best || tmin < best.dist)) {
        const hitT = Math.max(minCamDist, tmin);
        best = {
          prop: d,
          dist: hitT,
          hitPoint: rayOrigin.clone().addScaledVector(rayDir, hitT),
        };
      }
    }
    return best;
  }

  private shatterDestructibleProp(prop: DestructibleProp, blastDir: THREE.Vector3): void {
    if (prop.broken) return;
    prop.broken = true;
    prop.collider.disabled = true;
    prop.hideInstance();

    // If this is half of a double wrought-iron or chain-link gate, blow its twin leaf open too!
    if (prop.kind === 'iron_gate' || prop.kind === 'chain_gate') {
      for (const other of this.worldEnv.destructibles) {
        if (!other.broken && other.kind === prop.kind) {
          if (Math.hypot(other.x - prop.x, other.z - prop.z) < 4.3) {
            other.broken = true;
            other.collider.disabled = true;
            other.hideInstance();
          }
        }
      }
    }

    const center = new THREE.Vector3(prop.x, prop.y, prop.z);
    const push = blastDir.clone().setY(0);
    if (push.lengthSq() < 1e-4) push.set(0, 0, 1);
    push.normalize();

    soundFX.playThunderclap();
    if (prop.kind === 'glass_door') {
      soundFX.playGlassShatter();
    }
    this.cameraShake = Math.max(this.cameraShake, 0.34);
    this.spawnSparkBurst(center, ApexOpenWorldEngine.NEON_BLUE_CORE, 20);
    this.spawnShockwaveRing(center, ApexOpenWorldEngine.NEON_BLUE_BOLT, 4.5, 0.28);
    this.lightning.spawnScorch(new THREE.Vector3(prop.x, 0.05, prop.z), 1.15);

    const isDoor =
      prop.kind === 'door' || prop.kind === 'glass_door' || prop.kind === 'rollup_door';
    const pieceCount = prop.kind === 'glass_door' ? 12 : isDoor ? 4 : 7;

    for (let i = 0; i < pieceCount; i++) {
      const cw = isDoor ? Math.max(0.7, prop.w * 0.44) : 0.45 + Math.random() * 0.65;
      const ch = isDoor ? Math.max(0.9, prop.h * 0.48) : 0.38 + Math.random() * 0.55;
      const cd = isDoor ? 0.14 : 0.26 + Math.random() * 0.28;

      const chunk = new THREE.Mesh(
        prop.kind === 'glass_door'
          ? new THREE.CylinderGeometry(0.14 + Math.random() * 0.14, 0.02, 0.34 + Math.random() * 0.26, 3)
          : new THREE.BoxGeometry(cw, ch, cd),
        prop.kind === 'glass_door'
          ? new THREE.MeshPhysicalMaterial({
              color: 0xd0eeff,
              roughness: 0.04,
              metalness: 0.12,
              clearcoat: 1.0,
              transparent: true,
              opacity: 0.84,
            })
          : new THREE.MeshStandardMaterial({
              color: prop.colorHex,
              roughness: 0.78,
              metalness: prop.kind === 'iron_gate' || prop.kind === 'rollup_door' ? 0.65 : 0.15,
              transparent: true,
              opacity: 1.0,
            }),
      );
      chunk.position.set(
        prop.x + (Math.random() - 0.5) * Math.min(2.4, prop.w * 0.6),
        Math.max(0.45, prop.y + (Math.random() - 0.5) * prop.h * 0.5),
        prop.z + (Math.random() - 0.5) * Math.min(2.4, prop.w * 0.4),
      );
      chunk.rotation.y = prop.rotY;
      this.scene.add(chunk);

      const speed = isDoor ? 14 + Math.random() * 9 : 11 + Math.random() * 12;
      const vel = push
        .clone()
        .multiplyScalar(speed)
        .add(new THREE.Vector3((Math.random() - 0.5) * 7, 4.5 + Math.random() * 5.5, (Math.random() - 0.5) * 7));

      this.vfxList.push({
        mesh: chunk,
        age: 0,
        lifetime: 1.45,
        fadeOpacity: true,
        velocity: vel,
        gravity: 24,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 11,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 11,
        ),
      });
    }
  }

  private shatterDestructiblesInRadius(center: THREE.Vector3, radius: number): void {
    const rSq = radius * radius;
    const minGx = Math.floor((center.x - radius) / 32);
    const maxGx = Math.floor((center.x + radius) / 32);
    const minGz = Math.floor((center.z - radius) / 32);
    const maxGz = Math.floor((center.z + radius) / 32);
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const bucket = this.destructibleGrid.get(((gx + 2048) << 12) ^ (gz + 2048));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const d = bucket[i];
          if (d.broken) continue;
          const dx = d.x - center.x;
          const dy = d.y - center.y;
          const dz = d.z - center.z;
          if (dx * dx + dy * dy + dz * dz <= rSq) {
            this.shatterDestructibleProp(d, new THREE.Vector3(dx, 0, dz));
          }
        }
      }
    }
  }

  private stampTireSkid(x: number, y: number, z: number, yaw: number): void {
    if (!this.skidInst) return;
    this.wildlifeDummy.position.set(x, y + 0.045, z);
    this.wildlifeDummy.rotation.set(0, yaw, 0);
    this.wildlifeDummy.scale.set(1, 1, 1);
    this.wildlifeDummy.updateMatrix();
    this.skidInst.setMatrixAt(this.skidHead, this.wildlifeDummy.matrix);
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidHead = (this.skidHead + 1) % 120;
  }

  private damageVehicle(v: WorldVehicle, dmg: number): void {
    if (v.exploded) return;
    const prevHp = v.hp ?? 100;
    const nextHp = Math.max(0, prevHp - dmg);
    v.hp = nextHp;
    if (nextHp < 28 && prevHp >= 28 && v.hasDriver && !v.playerDriven) {
      v.hasDriver = false;
      v.driverMesh.visible = false;
      this.spawnSidewalkCivilian(v.body.position.x + 2.1, v.body.position.z, true);
    }
    if (nextHp <= 0) {
      this.detonateVehicle(v);
    }
  }

  private findInteriorAction():
    | { kind: 'elevator_up' | 'elevator_down' | 'kiosk' | 'door'; zone: InteriorZone; prompt: string }
    | { kind: 'enter' | 'return'; site: BuildingSite; prompt: string }
    | { kind: 'search'; key: string; prompt: string }
    | { kind: 'floor'; floor: BuildingFloor; prompt: string }
    | null {
    if (!this.loadReadyEmitted || this.heldVehicle || this.isSlamming) return null;
    const floor = this.floor;
    if (floor) {
      const prompts = {
        supplies: 'Take supplies (+100 points)',
        next: `Lift to floor ${floor.level + 2}`,
        previous: `Lift to floor ${floor.level}`,
        street: floor.site.lobby ? 'Return to lobby' : 'Return to street',
        roof: 'Lift to roof',
      };
      return { kind: 'floor', floor, prompt: '[Q] ' + prompts[floor.action(this.playerPos)] };
    }
    const inside = this.currentInterior;
    if (inside) {
      const distCenter = Math.hypot(this.playerPos.x - inside.cx, this.playerPos.z - inside.cz);
      const isCounterTheme =
        inside.theme === 'bodega' ||
        inside.theme === 'club' ||
        inside.theme === 'hospital' ||
        inside.theme === 'bank' ||
        inside.theme === 'city_hall';
      const counterRadius = inside.theme === 'city_hall' ? 6.5 : 5.5;
      const counterFloorOk = inside.theme !== 'city_hall' || this.playerPos.y < 3.6;
      if (isCounterTheme && counterFloorOk && distCenter < counterRadius) {
        return {
          prompt:
            inside.theme === 'bank' || inside.theme === 'hospital' || inside.theme === 'city_hall'
              ? '[Q] Civic & Safe Harbor Refill (+35 HP, Clears Heat)'
              : '[Q] Counter Refill (+35 HP, +40 ⚡)',
          kind: 'kiosk',
          zone: inside,
        };
      }
      const facing = doorway(inside);
      const depth = (inside.cx - this.playerPos.x) * facing.dx + (inside.cz - this.playerPos.z) * facing.dz;
      if (depth > 1.5) {
        const site = upperFloors(inside);
        if (site) return { kind: 'enter', site, prompt: '[Q] Explore upper floors' };
      }
      if (inside.roofY > 10.5) {
        return {
          prompt: '[Q] Roof lift · Rooms at back of lobby',
          kind: 'elevator_up',
          zone: inside,
        };
      }
      if (!isCounterTheme && distCenter < 4.5) {
        const key = `room:${inside.cx}:${inside.cz}:${inside.floorY}`;
        if (!this.collectedSupplies.has(key)) {
          return { kind: 'search', key, prompt: '[Q] Search room for supplies (+100 points)' };
        }
      }
      return null;
    }

    const { x, y, z: playerZ } = this.playerPos;
    const fromRoof = this.roofReturn?.site;
    if (fromRoof && Math.hypot(x - fromRoof.roofX, playerZ - fromRoof.roofZ) < 6 &&
        Math.abs(y - fromRoof.roofY) < 6) {
      return { kind: 'return', site: fromRoof, prompt: '[Q] Take lift inside' };
    }
    if (!this.isFlying && districtAt(x, playerZ)) {
      const roof = this.worldEnv.buildings.nearby(x, playerZ).find(b =>
        !b.bounds.disabled && Math.abs(y - b.roofY) < 1.5 &&
        Math.hypot(x - b.roofX, playerZ - b.roofZ) < 5);
      if (roof) return { kind: 'return', site: roof, prompt: '[Q] Take lift inside' };
    }
    const site = this.worldEnv.buildings.entrance(x, y, playerZ, this.getGroundSupportHeight(x, playerZ));
    if (site && !this.isFlying) {
      return { kind: 'enter', site, prompt: `[Q] Enter ${site.use}` };
    }
    let facade: InteriorZone | undefined;
    for (const z of this.worldEnv.interiors.nearby(x, playerZ)) {
      if (!this.isFlying && Math.abs(y - z.floorY) < 1.2 &&
          x > z.minX - 5 && x < z.maxX + 5 && playerZ > z.minZ - 5 && playerZ < z.maxZ + 5) {
        const door = doorway(z);
        if (Math.hypot(x - door.x, playerZ - door.z) < 4.8) {
          return { kind: 'door', zone: z, prompt: `[Q] Enter ${z.theme.replace('_', ' ')}` };
        }
        const gap = Math.hypot(Math.max(z.minX - x, 0, x - z.maxX),
          Math.max(z.minZ - playerZ, 0, playerZ - z.maxZ));
        if (gap < 3.5) facade = z;
      }
      const rx = z.roofX ?? z.cx;
      const rz = z.roofZ ?? z.cz;
      const onRoofFootprint =
        (this.playerPos.x > z.minX - 2 &&
          this.playerPos.x < z.maxX + 2 &&
          this.playerPos.z > z.minZ - 2 &&
          this.playerPos.z < z.maxZ + 2) ||
        Math.hypot(this.playerPos.x - rx, this.playerPos.z - rz) < 12;
      if (
        z.roofY > 10.5 &&
        this.playerPos.y >= z.roofY - 1.5 &&
        this.playerPos.y <= z.roofY + 4.5 &&
        onRoofFootprint
      ) {
        return {
          prompt: '[Q] Ride Roof Elevator Down to Lobby',
          kind: 'elevator_down',
          zone: z,
        };
      }
    }
    return facade ? { kind: 'door', zone: facade, prompt: '[Q] Enter through front door' } : null;
  }

  private enterFloor(site: BuildingSite, level: number, street: THREE.Vector3): void {
    this.floor?.dispose();
    this.cancelPunch();
    const floor = this.floor = new BuildingFloor(site, level, street);
    floor.setCollected(this.collectedSupplies.has(floor.key));
    this.scene.add(floor.root);
    this.currentInterior = floor.zone;
    this.hero?.root.traverse(obj => obj.layers.enable(FLOOR_LAYER));
    this.scene.traverse(obj => {
      if (obj instanceof THREE.Light) obj.layers.enable(FLOOR_LAYER);
    });
    this.camera.layers.set(FLOOR_LAYER);
    this.playerPos.copy(floor.spawn);
    this.playerYaw = Math.PI;
    this.camYaw = 0;
    this.camPitch = 0.12;
    this.camOcclusionFrac = 1;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private takeSupplies(key: string): void {
    if (this.collectedSupplies.has(key)) return;
    this.collectedSupplies.add(key);
    if (this.dispatch.collect(this.elapsedTotal)) this.vitals.score += RELIEF_BONUS;
    this.vitals.hp = Math.min(this.vitals.maxHp, this.vitals.hp + 35);
    this.vitals.energy = Math.min(100, this.vitals.energy + 40);
    this.vitals.wrath = Math.min(100, this.vitals.wrath + 15);
    this.vitals.score += 100;
    soundFX.playCounterPurchase();
  }

  private useFloor(floor: BuildingFloor): void {
    const action = floor.action(this.playerPos);
    if (action === 'supplies') {
      this.takeSupplies(floor.key);
      floor.setCollected(true);
      return;
    }
    soundFX.playElevatorDing();
    if (action === 'next' || action === 'previous') {
      this.enterFloor(floor.site, floor.level + (action === 'next' ? 1 : -1), floor.street);
      return;
    }
    floor.dispose();
    this.floor = null;
    this.currentInterior = floor.site.lobby ?? null;
    this.camera.layers.set(0);
    this.renderer.shadowMap.needsUpdate = true;
    this.playerPos.copy(floor.street);
    if (action === 'roof') {
      const { lobby, roofY, roofX: cx, roofZ: cz } = floor.site;
      const deck = this.worldEnv.querySupportFloorAt(cx, cz, 0.42, roofY + 5);
      if (lobby || (deck !== null && deck >= roofY - 1)) {
        this.currentInterior = null;
        this.playerPos.set(cx, Math.max(roofY, deck ?? roofY) + 0.08, cz);
        if (!lobby) this.roofReturn = { site: floor.site, street: floor.street };
      }
    }
    this.camYaw = Math.atan2(floor.site.cx - this.playerPos.x, floor.site.cz - this.playerPos.z);
    this.playerYaw = this.camYaw + Math.PI;
  }

  public triggerInteriorInteraction(): void {
    if (this.paused || this.drivingVehicle || this.heldVehicle) return;
    const action = this.findInteriorAction();
    if (!action) return;

    this.isFlying = false;
    this.playerVel.set(0, 0, 0);
    this.telemetryTimer = 1;
    if (action.kind === 'floor') {
      this.useFloor(action.floor);
    } else if (action.kind === 'search') {
      this.takeSupplies(action.key);
    } else if (action.kind === 'enter' || action.kind === 'return') {
      const { site } = action;
      const returning = action.kind === 'return';
      const street = returning ? (this.roofReturn?.site === site ? this.roofReturn.street : undefined) ??
        new THREE.Vector3(site.cx, site.streetY, site.bounds.maxZ + 2.4) : this.playerPos.clone();
      this.enterFloor(site, returning ? site.floors - 1 : site.lobby ? 1 : 0, street);
      this.roofReturn = undefined;
      soundFX.playElevatorDing();
    } else if (action.kind === 'door' || action.kind === 'elevator_down') {
      const { x, z } = indoorLanding(action.zone, this.worldEnv.queryBuildingAt);
      this.playerPos.set(x, action.zone.floorY + 0.08, z);
      this.camYaw = action.zone.rotY;
      this.playerYaw = this.camYaw + Math.PI;
      this.currentInterior = action.zone;
      if (action.kind === 'elevator_down') soundFX.playElevatorDing();
    } else if (action.kind === 'elevator_up') {
      soundFX.playElevatorDing();
      this.playerPos.set(
        action.zone.roofX ?? action.zone.cx,
        action.zone.roofY + 0.15,
        action.zone.roofZ ?? action.zone.cz,
      );
      this.playerVel.set(0, 0, 0);
      this.cameraShake = 0.08;
      this.currentInterior = null;
    } else if (action.kind === 'kiosk') {
      soundFX.playCounterPurchase();
      this.vitals = {
        ...this.vitals,
        hp: Math.min(this.vitals.maxHp, this.vitals.hp + 35),
        energy: Math.min(100, this.vitals.energy + 40),
      };
      if (action.zone.theme === 'bank' || action.zone.theme === 'hospital' || action.zone.theme === 'city_hall') {
        this.wantedHeat = Math.max(0, this.wantedHeat - 120);
        this.addWantedHeat(0);
      }
      this.spawnSparkBurst(
        new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z),
        0x38bdf8,
        12,
      );
    }
  }

  private addWantedHeat(amount: number): void {
    if (this.apocalypse) return;
    this.wantedHeat = THREE.MathUtils.clamp(this.wantedHeat + amount, 0, 500);
    this.evadeTimer = 0;
    this.wantedEvading = false;
    this.wantedLevel =
      this.wantedHeat >= 380
        ? 5
        : this.wantedHeat >= 270
          ? 4
          : this.wantedHeat >= 170
            ? 3
            : this.wantedHeat >= 85
              ? 2
              : this.wantedHeat >= 30
                ? 1
                : 0;
  }

  private findClosestDriveableVehicle(maxDist = 4.6): {
    veh: WorldVehicle | null;
    asset: LiftableWorldAsset | null;
  } {
    let bestVeh: WorldVehicle | null = null;
    let bestAsset: LiftableWorldAsset | null = null;
    let bestDist = maxDist;

    for (const v of this.vehicles) {
      if (v.exploded || v.isHeld || v.isThrown || v === this.drivingVehicle) continue;
      const shape = v.body.shapes[0];
      const halfSpan =
        shape instanceof CANNON.Box ? Math.max(shape.halfExtents.x, shape.halfExtents.z) : 2.25;
      const centerDist = Math.hypot(
        v.body.position.x - this.playerPos.x,
        v.body.position.y - (this.playerPos.y + 1.0),
        v.body.position.z - this.playerPos.z,
      );
      // Account for 10.8m-11.4m transit/tour bus length so boarding works from the front cab door as well as mid-hull
      const d = Math.max(0, centerDist - Math.max(0, halfSpan - 2.15) * 0.82);
      if (d < bestDist) {
        bestDist = d;
        bestVeh = v;
        bestAsset = null;
      }
    }

    const gx = Math.floor(this.playerPos.x / 32);
    const gz = Math.floor(this.playerPos.z / 32);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.parkedAssetGrid.get(((gx + ox + 2048) << 12) ^ (gz + oz + 2048));
        if (!bucket) continue;
        for (const a of bucket) {
          if (a.claimed || a.category === 'boat' || a.category === 'aircraft' || a.category === 'prop') continue;
          const d = Math.max(
            0,
            Math.hypot(a.x - this.playerPos.x, a.z - this.playerPos.z) - Math.max(a.halfW, a.halfL) * 0.72,
          );
          if (d < bestDist) {
            bestDist = d;
            bestAsset = a;
            bestVeh = null;
          }
        }
      }
    }
    return { veh: bestVeh, asset: bestAsset };
  }

  private exitDrivenVehicle(): void {
    const v = this.drivingVehicle;
    if (!v) return;
    if (v === this.bearcat) {
      this.powers?.cancel();
      this.mobileFiring = this.mouseDown = false;
      this.turret?.update(this.camera,.25);
    }
    this.drivingVehicle = null;
    this.telemetryTimer = 1;
    v.playerDriven = false;
    v.body.type = CANNON.Body.DYNAMIC;
    v.body.wakeUp();
    v.hasDriver = false;
    v.driverMesh.visible = false;
    this.drivingSpeed = 0;
    this.drivingSteer = 0;
    soundFX.updateVehicleEngine(false, 0);

    const q = v.mesh.quaternion;
    const { halfW, halfL } = getVehicleHalfExtents(v);
    const exitSideDist = Math.max(2.35, halfW + 1.18);
    const exitEndDist = Math.max(3.1, halfL + 1.12);
    const exitOffsets: ReadonlyArray<[number, number]> = [
      [-exitSideDist, 0],
      [exitSideDist, 0],
      [0, -exitEndDist],
      [0, exitEndDist],
    ];
    let ex = v.body.position.x;
    let ez = v.body.position.z;
    let foundClearExit = false;
    for (const [ox, oz] of exitOffsets) {
      const off = new THREE.Vector3(ox, 0, oz).applyQuaternion(q);
      const cx = v.body.position.x + off.x;
      const cz = v.body.position.z + off.z;
      const gy = Math.max(0, this.worldEnv.getGroundHeightAt(cx, cz, this.playerPos.y));
      if (this.worldEnv.queryBuildingAt(cx, cz, 0.52, gy)) continue;
      const carCheck = resolveCharacterVsVehicles(cx, gy, cz, 0.46, this.vehicles);
      if (!carCheck.hit) {
        ex = cx;
        ez = cz;
        foundClearExit = true;
        break;
      }
      if (!foundClearExit) {
        ex = carCheck.x;
        ez = carCheck.z;
      }
    }
    if (!foundClearExit && ex === v.body.position.x && ez === v.body.position.z) {
      const fallback = new THREE.Vector3(-exitSideDist, 0, 0).applyQuaternion(q);
      ex = v.body.position.x + fallback.x;
      ez = v.body.position.z + fallback.z;
    }
    const groundY = Math.max(0, this.worldEnv.getGroundHeightAt(ex, ez, this.playerPos.y));
    const finalCarStep = resolveCharacterVsVehicles(ex, groundY, ez, 0.46, this.vehicles);
    this.playerPos.set(finalCarStep.x, groundY + 0.05, finalCarStep.z);
    this.playerVel.set(0, 0, 0);
    if (this.hero) setApexDriving(this.hero, this.scene, false);
  }

  public toggleEnterExitVehicle(): void {
    if (this.paused || this.floor) return;
    if (this.drivingVehicle) {
      this.exitDrivenVehicle();
      return;
    }
    if (this.heldVehicle) return;
    const { veh, asset } = this.findClosestDriveableVehicle(this.isMobileDevice ? 5.5 : 4.8);
    const chosen = asset ? this.promoteLiftableAsset(asset) : veh;
    if (!chosen) return;
    this.enterVehicle(chosen);
  }

  private deployBearcat() {
    const glbs = this.glbs;
    if (!glbs?.swatVehicleTripo || this.heldVehicle || this.liftPhase !== 'none') return;
    const origin = this.floor?.street ?? this.playerPos;
    const spot = apcPlacement(origin, this.camYaw + Math.PI,
      (x,z) => this.worldEnv.getGroundHeightAt(x,z,origin.y),
      (x,y,z) => !!this.worldEnv.queryBuildingAt(x,z,1.36,y+.2) ||
        !!this.worldEnv.queryInteriorAt(x,y+1,z) ||
        this.vehicles.some(v => v !== this.bearcat &&
          Math.hypot(v.body.position.x-x,v.body.position.z-z) < 3.5));
    if (!spot) return;
    if (this.floor) {
      this.floor.dispose();
      this.floor = null;
      this.camera.layers.set(0);
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.currentInterior = null;
    this.roofReturn = undefined;
    const { x, y, z, yaw } = spot;
    if (!this.bearcat || !this.vehicles.includes(this.bearcat)) {
      this.bearcat = spawnSwatBearcatVehicle(100001, glbs.swatVehicleTripo, glbs.readyPlayer,
        x, z, 'z', x, 1, this.scene, this.physicsWorld, true);
      this.bearcat.isPromotedAsset = true;
      this.turret?.dispose();
      this.turret = new ApcTurret(this.bearcat.mesh.getObjectByName('BearCat hatch')!);
      this.vehicles.push(this.bearcat);
    }
    const car = this.bearcat;
    car.hasDriver = car.exploded = false;
    car.hp = 350;
    car.shoveTimer = 0;
    car.body.collisionResponse = true;
    car.body.collisionFilterMask = 1;
    car.body.position.set(x, y + getVehicleHalfExtents(car).halfH + .04, z);
    car.body.quaternion.setFromEuler(0,yaw,0);
    car.body.velocity.setZero();
    car.body.aabbNeedsUpdate = true;
    car.body.wakeUp();
    car.mesh.position.set(x,y,z);
    car.mesh.rotation.set(0,yaw,0);
    car.mesh.visible = true;
    this.playerPos.set(x,y,z);
    this.playerYaw = yaw;
    this.camYaw = yaw - Math.PI;
    this.camPitch = .21;
    this.enterVehicle(car);
    this.telemetryTimer = 1;
  }

  private enterVehicle(chosen: WorldVehicle) {
    this.mobileFiring = this.mouseDown = false;

    if (chosen.hasDriver) {
      chosen.hasDriver = false;
      chosen.driverMesh.visible = false;
      const { halfW } = getVehicleHalfExtents(chosen);
      const ejectOff = new THREE.Vector3(-(halfW + 0.95), 0, 0).applyQuaternion(chosen.mesh.quaternion);
      this.spawnSidewalkCivilian(
        chosen.body.position.x + ejectOff.x,
        chosen.body.position.z + ejectOff.z,
        true,
      );
    }
    chosen.isHeld = false;
    chosen.isThrown = false;
    chosen.turnState = null;
    chosen.playerDriven = true;
    this.cancelPunch();
    this.drivingVehicle = chosen;
    chosen.body.type = CANNON.Body.KINEMATIC;
    chosen.body.angularVelocity.setZero();
    this.freeLookTime = 0;
    this.drivingSpeed = Math.hypot(chosen.body.velocity.x, chosen.body.velocity.z) * 0.65;
    this.drivingSteer = 0;
    this.isFlying = false;
    this.isSlamming = false;
    this.playerVel.set(0, 0, 0);
    if (this.hero) setApexDriving(this.hero, this.scene, true);
    soundFX.playCarHorn(true);
  }

  private updateDrivenVehicleControls(
    dt: number,
    moveForward: number,
    moveRight: number,
    boostRequested: boolean,
  ): void {
    const v = this.drivingVehicle;
    if (!v) return;
    if (v.exploded) {
      this.exitDrivenVehicle();
      return;
    }

    this.hornFlashTimer = Math.max(0, this.hornFlashTimer - dt);
    const handbrake = this.keys.has('Space') || this.mobileBrake;
    const { halfW, halfH, halfL } = getVehicleHalfExtents(v);
    const length = 2 * halfL;
    this.drivingSpeed = driveSpeed(
      this.drivingSpeed, moveForward, boostRequested, handbrake, length, dt,
    );

    const shapedRight = this.isMobileDevice
      ? Math.sign(moveRight) * Math.pow(Math.abs(moveRight), 1.18)
      : moveRight;
    const returnRate = Math.abs(moveRight) < 0.05 ? 10 : 5.8;
    this.drivingSteer = THREE.MathUtils.damp(this.drivingSteer, -shapedRight, returnRate, dt);
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.drivingSpeed) / 7, 0, 1);

    this.tmpDriveQuat.set(
      v.body.quaternion.x,
      v.body.quaternion.y,
      v.body.quaternion.z,
      v.body.quaternion.w,
    );
    const e = this.tmpDriveEuler.setFromQuaternion(this.tmpDriveQuat, 'YXZ');
    const yawRate = driveYawRate(this.drivingSpeed, this.drivingSteer, length, handbrake);
    const newYaw = e.y + yawRate * dt;
    const fwdX = Math.sin(newYaw);
    const fwdZ = Math.cos(newYaw);

    const nextX = THREE.MathUtils.clamp(
      v.body.position.x + fwdX * this.drivingSpeed * dt,
      -WORLD_BOUNDS.clampExtent,
      WORLD_BOUNDS.clampExtent,
    );
    const nextZ = THREE.MathUtils.clamp(
      v.body.position.z + fwdZ * this.drivingSpeed * dt,
      -WORLD_BOUNDS.clampExtent,
      WORLD_BOUNDS.clampExtent,
    );
    const groundY = Math.max(-0.1, this.worldEnv.getGroundHeightAt(nextX, nextZ, v.body.position.y));
    const axle = Math.max(0.15, halfL - halfW);
    const prevX = v.body.position.x;
    const prevZ = v.body.position.z;
    const frontStep = this.worldEnv.resolveCharacterWallStep(
      prevX + fwdX * axle,
      prevZ + fwdZ * axle,
      nextX + fwdX * axle,
      nextZ + fwdZ * axle,
      halfW + 0.08,
      groundY,
    );
    let resolvedX = frontStep.x - fwdX * axle;
    let resolvedZ = frontStep.z - fwdZ * axle;
    const rearStep = this.worldEnv.resolveCharacterWallStep(
      prevX - fwdX * axle,
      prevZ - fwdZ * axle,
      resolvedX - fwdX * axle,
      resolvedZ - fwdZ * axle,
      halfW + 0.08,
      groundY,
    );
    resolvedX = rearStep.x + fwdX * axle;
    resolvedZ = rearStep.z + fwdZ * axle;
    v.body.position.x = resolvedX;
    v.body.position.z = resolvedZ;
    if (frontStep.hitWall || rearStep.hitWall) {
      const wnX = frontStep.hitWall ? frontStep.normalX : rearStep.normalX;
      const wnZ = frontStep.hitWall ? frontStep.normalZ : rearStep.normalZ;
      const headOn = Math.abs(fwdX * wnX + fwdZ * wnZ);
      if (headOn > 0.72) {
        this.drivingSpeed *= -0.22;
        this.cameraShake = Math.max(this.cameraShake, 0.22);
      } else {
        this.drivingSpeed *= 0.88;
      }
    }
    v.body.position.y = THREE.MathUtils.lerp(v.body.position.y, groundY + halfH + 0.04, Math.min(1, dt * 20));
    // The wall sweeps above already moved the chassis. Cannon also advances
    // kinematic bodies, so publish velocity only after the physics step.
    v.body.velocity.setZero();
    v.body.aabbNeedsUpdate = true;

    const aheadY = Math.max(-0.1, this.worldEnv.getGroundHeightAt(nextX + fwdX * 2.8, nextZ + fwdZ * 2.8, groundY));
    const slopePitch = -Math.atan2(aheadY - groundY, 2.8);
    v.body.quaternion.setFromEuler(slopePitch, newYaw, 0, 'YXZ');

    // Visual lighting, steering wheels, suspension lean & drift smoke
    if (v.taillightMat) {
      v.taillightMat.color.setHex(moveForward < -0.05 || handbrake ? 0xff1e3c : 0x700c1a);
    }
    if (v.headlightBeam) {
      const lowLight = this.atmoMode !== 'noon' || this.isRaining || this.hornFlashTimer > 0;
      v.headlightBeam.visible = lowLight;
    }
    const prevSpd = v.lastSpeed ?? this.drivingSpeed;
    const accelVal = (this.drivingSpeed - prevSpd) / Math.max(0.01, dt);
    v.lastSpeed = this.drivingSpeed;
    v.suspPitch = THREE.MathUtils.lerp(
      v.suspPitch ?? 0,
      THREE.MathUtils.clamp(-accelVal * 0.0022, -0.05, 0.055),
      Math.min(1, dt * 10),
    );
    v.suspRoll = THREE.MathUtils.lerp(
      v.suspRoll ?? 0,
      THREE.MathUtils.clamp(yawRate * this.drivingSpeed * 0.006, -0.085, 0.085),
      Math.min(1, dt * 10),
    );
    if (v.chassisGroup) {
      v.chassisGroup.rotation.x = v.suspPitch;
      v.chassisGroup.rotation.z = v.suspRoll;
    }
    if (v.driverMesh) {
      v.driverMesh.rotation.y = this.drivingSteer * 0.16;
      v.driverMesh.rotation.z = -this.drivingSteer * 0.08 * speedFactor;
    }
    if (v.frontWheelPivots) {
      const wheelAngle = Math.abs(this.drivingSpeed) > 0.5
        ? Math.atan(yawRate * length * 0.59 / this.drivingSpeed)
        : this.drivingSteer * 0.56;
      for (const fp of v.frontWheelPivots) fp.rotation.y = wheelAngle;
    }
    for (const w of v.wheels) {
      w.rotation.x += this.drivingSpeed * dt * 2.2 * ((w.userData.spinSign as number | undefined) ?? 1);
    }

    const rearAxleOff = Math.max(1.35, halfL * 0.72);
    const trackHalfW = Math.max(0.72, halfW * 0.78);
    if (handbrake && Math.abs(this.drivingSpeed) > 10 && Math.random() < 0.45) {
      this.spawnSparkBurst(
        new THREE.Vector3(v.body.position.x - fwdX * rearAxleOff, groundY + 0.16, v.body.position.z - fwdZ * rearAxleOff),
        0x94a3b8,
        1,
      );
      this.stampTireSkid(
        v.body.position.x - fwdX * rearAxleOff + Math.cos(newYaw) * trackHalfW,
        groundY,
        v.body.position.z - fwdZ * rearAxleOff - Math.sin(newYaw) * trackHalfW,
        newYaw,
      );
      this.stampTireSkid(
        v.body.position.x - fwdX * rearAxleOff - Math.cos(newYaw) * trackHalfW,
        groundY,
        v.body.position.z - fwdZ * rearAxleOff + Math.sin(newYaw) * trackHalfW,
        newYaw,
      );
    } else if (this.isRaining && Math.abs(this.drivingSpeed) > 12 && Math.random() < 0.35) {
      this.spawnSparkBurst(
        new THREE.Vector3(v.body.position.x - fwdX * (rearAxleOff + 0.15), groundY + 0.14, v.body.position.z - fwdZ * (rearAxleOff + 0.15)),
        0xdbeafe,
        1,
      );
    }

    if (Math.abs(this.drivingSpeed) > 5) {
      this.shatterDestructiblesInRadius(
        new THREE.Vector3(v.body.position.x, v.body.position.y, v.body.position.z),
        Math.max(2.4, halfW + 1.2),
      );
    }

    soundFX.updateVehicleEngine(true, Math.abs(this.drivingSpeed) / 36);
    this.playerPos.set(v.body.position.x, groundY, v.body.position.z);
    this.playerVel.set(fwdX * this.drivingSpeed, 0, fwdZ * this.drivingSpeed);
    this.playerYaw = newYaw;
  }

  private heatVision(effects: SuperEffects) {
    if (this.heldVehicle || this.isSlamming || this.liftPhase !== 'none') return;
    this.primaryCooldown = .065;
    const aim = this.getAimDirection();
    const origin = effects.eyeOrigin();
    const z = aimedZombie(this.zombies,this.camera.position,aim,this.playerPos,false);
    const end = z ? new THREE.Vector3(z.x,z.y+1.24,z.z)
      : this.camera.position.clone().addScaledVector(aim,HEAT_REACH);
    const direction = end.clone().sub(origin).normalize();
    const wall = findSegmentObstruction(origin.x,origin.y,origin.z,end.x,end.y,end.z,
      (x,y,z)=>this.blocksStrike(x,y,z) || y <= this.worldEnv.getGroundHeightAt(x,z,y)+.05,.38);
    if (wall) end.set(wall.x,wall.y,wall.z);
    const prop = this.raycastDestructibleProp(origin,direction,origin.distanceTo(end)+.4);
    if (prop) {
      end.copy(prop.hitPoint);
      this.shatterDestructibleProp(prop.prop,direction);
    } else if (z && !wall) {
      const ice = (z.frozenUntil??0)>this.elapsedTotal;
      if (ice) this.spawnSparkBurst(end,0x96efff,18);
      this.damageZombie(z,ice ? z.hp : 92,direction.multiplyScalar(5).setY(1.2),!ice);
      this.confirmImpact(ice ? 'Shatter' : 'Heat',1);
    }
    if (wall || prop || z) this.spawnSparkBurst(end,0xff6721,this.reduceMotion ? 1 : 5);
    if (this.elapsedTotal>=this.heatUntil) soundFX.playTechnique('Breath',false);
    this.heatUntil = this.elapsedTotal+.12;
    effects.heat(end);
  }

  private freezeBreath(effects: SuperEffects) {
    if (this.heldVehicle || this.isSlamming || this.liftPhase !== 'none') return;
    this.slamCooldown = 2.5;
    this.freezeUntil = this.elapsedTotal+.62;
    const aim = this.getAimDirection();
    const from = effects.eyeOrigin();
    effects.breathe(aim);
    soundFX.playTechnique('Breath',true);
    this.prevPlayerYaw = this.playerYaw = this.camYaw + Math.PI;
    let count=0;
    for(const z of this.zombies) {
      if(z.hp<=0 || !insideBreath(z.x-from.x,z.y+1-from.y,z.z-from.z,aim) || !this.clearStrike(from,z)) continue;
      z.clawStrikePending=false;
      z.biteTargetId=null;
      z.vx=z.vy=z.vz=0;
      z.burnTimer=0;
      this.setZombieBurn(z.rig,0);
      effects.freeze(z,this.elapsedTotal);
      count++;
    }
    this.confirmImpact('Freeze',count);
  }

  public fireChainLightning(): void {
    if (this.paused || this.floor || this.primaryCooldown > 0) return;
    if (this.drivingVehicle) {
      if (this.drivingVehicle === this.bearcat) this.powers?.start(false);
      return;
    }
    if (this.powers) return this.startGroundAttack(false);
    if (this.superEffects) return this.heatVision(this.superEffects);
    this.primaryCooldown = 0.2;
    this.castAnimTimer = 0.24;
    this.castHandSide *= -1;
    soundFX.playLightningZap();

    const origin = this.getCastingFistPosition();
    const aimDir = this.getAimDirection();
    const camOffset = this.camera.position.distanceTo(origin);

    // Check if aiming at a destructible door, roll-up garage bay, security gate, fence, or wall!
    const barrierHit = this.raycastDestructibleProp(this.camera.position, aimDir, 54 + camOffset);

    let firstTarget: ActiveZombie | null = null;
    let bestScore = Infinity;
    let firstTargetCamDist = Infinity;

    // Score targets along the camera's crosshair ray so 3rd-person bolts converge on what is under the reticle.
    const minAlign = this.isMobileDevice ? 0.82 : 0.88;
    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const zx = z.x;
      const zy = z.y + 1.1;
      const zz = z.z;
      this.tmpFireVec.set(
        zx - this.camera.position.x,
        zy - this.camera.position.y,
        zz - this.camera.position.z,
      );
      const camDist = this.tmpFireVec.length();
      if (camDist < 1.2 || camDist > 52 + camOffset) continue;
      const align = aimDir.dot(this.tmpFireVec.divideScalar(camDist));
      const worldDist = Math.hypot(zx - origin.x, zy - origin.y, zz - origin.z);
      if (align > minAlign || (align > 0.38 && worldDist < 9.0)) {
        const score = camDist * (1.25 - align);
        if (score < bestScore && this.clearStrike(origin,z)) {
          bestScore = score;
          firstTarget = z;
          firstTargetCamDist = camDist;
        }
      }
    }

    const barrierCamDist = barrierHit ? barrierHit.dist : Infinity;
    if (barrierHit && (!firstTarget || barrierCamDist < firstTargetCamDist + 1.2)) {
      this.lightning.strike(origin, barrierHit.hitPoint, {
        thickness: 1.3,
        lifetime: 0.34,
        branches: 4,
        restrikes: 2,
        scorchRadius: 0,
      });
      this.shatterDestructibleProp(barrierHit.prop, aimDir);
      return;
    }

    if (!firstTarget) {
      let camReach = 46 + camOffset;
      let hitGround = false;
      if (aimDir.y < -0.02) {
        const groundT = (this.camera.position.y - 0.05) / -aimDir.y;
        if (groundT > 1 && groundT < camReach) {
          camReach = groundT;
          hitGround = true;
        }
      }
      const endPt = this.camera.position.clone().addScaledVector(aimDir, camReach);
      if (endPt.y < 0.05) endPt.y = 0.05;
      this.lightning.strike(origin, endPt, {
        thickness: 1.0,
        lifetime: 0.3,
        branches: 3,
        restrikes: 1,
        scorchRadius: hitGround ? 1.3 : 0,
      });
      this.worldEnv.ambientCrowds.triggerPanicPulse?.(endPt.x, endPt.z, 34);
      this.seagullScatterTimer = Math.max(this.seagullScatterTimer, 4.0);
      for (const v of this.vehicles) {
        if (!v.exploded && !v.isHeld && Math.hypot(v.body.position.x - endPt.x, v.body.position.z - endPt.z) < 5.5) {
          this.damageVehicle(v, 36);
        }
      }
      return;
    }

    const hitSet = new Set<number>();
    let prevPoint = origin;
    let current: ActiveZombie | null = firstTarget;

    for (let hop = 0; hop < 6 && current; hop++) {
      hitSet.add(current.id);
      const targetPt = new THREE.Vector3(current.x, current.y + 1.1, current.z);
      // Primary strike is a fat savage channel; each chained hop gets thinner and meaner-looking
      this.lightning.strike(prevPoint, targetPt, {
        thickness: hop === 0 ? 1.25 : Math.max(0.55, 1.0 - hop * 0.1),
        lifetime: hop === 0 ? 0.34 : 0.28,
        branches: hop === 0 ? 4 : 2,
        restrikes: hop === 0 ? 2 : 1,
        roughness: 0.38,
      });
      // Ground the arc: a secondary discharge from the victim into the asphalt
      if (current.y < 2 && Math.random() < 0.55) {
        const groundPt = targetPt.clone().add(
          new THREE.Vector3((Math.random() - 0.5) * 2.5, -targetPt.y + 0.05, (Math.random() - 0.5) * 2.5),
        );
        this.lightning.strike(targetPt, groundPt, {
          thickness: 0.5,
          lifetime: 0.2,
          branches: 1,
          restrikes: 0,
          scorchRadius: 0.9,
        });
      }

      const dmg = hop === 0 ? 115 : 80;
      const knockDir = targetPt.clone().sub(origin).setY(0).normalize();
      this.damageZombie(current, dmg, knockDir.multiplyScalar(18).setY(7.5), true);

      prevPoint = targetPt;
      let nextCandidate: ActiveZombie | null = null;
      let nearest = 15.0;
      for (const other of this.zombies) {
        if (other.hp <= 0 || hitSet.has(other.id)) continue;
        const d = Math.hypot(other.x - current.x, other.y - current.y, other.z - current.z);
        if (d < nearest && this.clearStrike(targetPt,other)) {
          nearest = d;
          nextCandidate = other;
        }
      }
      current = nextCandidate;
    }
    this.storm.add(hitSet.size);
    this.confirmImpact('Bolt', hitSet.size);
  }

  /**
   * Right-click close-range superhuman gauntlet punch: kills any zombie in reach in one hit and
   * launches them across the avenue at the fighter's vehicle throw speed.
   */
  public triggerPunch(): void {
    if (this.paused || !this.hero || this.floor || this.drivingVehicle || this.heldVehicle ||
        this.isSlamming || this.liftPhase !== 'none') return;
    if (this.leap.phase) {
      const direction = this.leap.escapeYaw();
      const onRoof = this.leap.phase === 'roof';
      this.cancelPunch();
      this.mobileAscend = 0;
      this.isSlamming = this.frenzyDive = true;
      this.playerYaw = this.prevPlayerYaw = direction;
      // Kick clear of the parapet before accelerating toward the street.
      const launch = onRoof ? 21 : 12;
      this.playerVel.set(Math.sin(direction)*launch, onRoof ? 14 : -12, Math.cos(direction)*launch);
      soundFX.playTechnique('Frenzy',true);
      return;
    }
    if (this.powers?.slicing) return this.powers.queueBreath();
    if (this.powers) return this.startGroundAttack(true);
    if (!this.punch.start(!!this.superEffects && !this.isFlying && this.isPlayerGrounded())) return;
    this.punchAim.copy(this.getAimDirection());
    this.prevPlayerYaw = this.playerYaw = Math.atan2(this.punchAim.x, this.punchAim.z);
  }

  private cancelPunch(): void {
    this.superMotion?.cancelLaunch();
    this.frenzyDive = false;
    this.powers?.cancel();
    this.leap.stop();
    this.groundEffects?.reset();
    this.punch.cancel();
    this.punchEffect.mesh.visible = false;
    this.punchFovKick = 0;
  }

  private startGroundAttack(special: boolean) {
    if (!this.hero || this.heldVehicle || this.isSlamming || this.liftPhase !== 'none' ||
        !this.powers?.start(special)) return;
    this.prevPlayerYaw = this.playerYaw = this.camYaw + Math.PI;
    if (this.powers.running) {
      this.playerVel.x = this.playerVel.z = 0;
      if (this.powers.character === 'charlie' && !special && this.isPlayerGrounded()) {
        const from = this.playerPos.clone();
        from.y += 1;
        const step = rushApproach(this.zombies,this.playerPos,this.playerYaw,z=>this.clearStrike(from,z));
        this.powers.dash = step.distance;
        this.prevPlayerYaw = this.playerYaw = step.yaw;
      }
    }
    if (this.character === 'ethan' && !this.leap.phase && this.isPlayerGrounded()) {
      const from = this.playerPos.clone();
      from.y += 1.6;
      const fx = Math.sin(this.playerYaw), fz = Math.cos(this.playerYaw);
      const [prey] = nearbyTargets(this.zombies,this.playerPos,8.5,1,z=>this.clearStrike(from,z),
        (x,y,z)=>Math.abs(y)<2 && fx*x+fz*z > .62*Math.hypot(x,z));
      if (prey) {
        const x = prey.x-this.playerPos.x, z = prey.z-this.playerPos.z;
        this.powers.dash = THREE.MathUtils.clamp(Math.hypot(x,z)-1.85,0,3.85);
        if (this.powers.dash) this.prevPlayerYaw = this.playerYaw = Math.atan2(x,z);
      }
    }
    if (special && this.character !== 'mason') soundFX.playTechnique(this.powers.move!, true);
  }

  /** The world query also returns walkable roof support below a ray. Only solid
   * geometry at the actual height of the ray can prevent a hit. */
  private readonly blocksStrike = (x: number,y: number,z: number) => {
    const b = this.worldEnv.queryBuildingAt(x,z,.08,y);
    return !!b && y < b.roofY && (b.minY === undefined || y >= b.minY);
  };

  private clearStrike(from: THREE.Vector3, z: ActiveZombie) {
    return !findSegmentObstruction(from.x,from.y,from.z,z.x,z.y+1,z.z,this.blocksStrike,.45);
  }

  /** Resolve against live positions on each blade crossing or pulse, never on button-down. */
  private readonly groundHit = (move: Technique, index: number) => {
    if (move === 'MG' || move === 'Grenade') return this.fireMasonWeapon(move === 'Grenade');
    const origin = this.playerPos;
    const fx = Math.sin(this.playerYaw), fz = Math.cos(this.playerYaw);
    const from = new THREE.Vector3(origin.x, origin.y + 1, origin.z);
    const barrier = this.raycastDestructibleProp(
      from,
      new THREE.Vector3(fx, 0, fz), TECHNIQUES[move].range,
    );
    if (barrier) this.shatterDestructibleProp(barrier.prop, new THREE.Vector3(fx, 0, fz));
    let hits = 0;
    const targets = move === 'Claws'
      ? clawTargets(this.zombies,origin,fx,fz,z=>this.clearStrike(from,z)) : this.zombies;
    for (const z of targets) {
      if (z.hp <= 0) continue;
      const dx = z.x - origin.x, dy = z.y - origin.y, dz = z.z - origin.z;
      if (move !== 'Claws' && (!inReach(move,dx,dy,dz,fx,fz,index) || !this.clearStrike(from,z))) continue;
      const distance = Math.hypot(dx, dz) || 1;
      const { damage, push, lift } = strikePower(move, index, z.hp);
      this.damageZombie(z, damage, new THREE.Vector3(dx/distance * push, lift, dz/distance * push));
      hits++;
    }
    if (move === 'Push') {
      this.spawnShockwaveRing(origin.clone().setY(origin.y+.22),0xbf86ff,TECHNIQUES.Push.range,.42);
      this.spawnSparkBurst(from,0xefe2ff,this.reduceMotion ? 4 : 24);
    }
    if (move === 'Blitz' || (move === 'Frenzy' && index === TECHNIQUES.Frenzy.contacts.length-1)) {
      this.spawnShockwaveRing(origin.clone().setY(origin.y+.16),move === 'Blitz' ? 0xae42ff : 0xbc1138,6,.32);
      this.spawnSparkBurst(from,move === 'Blitz' ? 0xe7caff : 0xff384e,this.reduceMotion ? 4 : 18);
    }
    if (move === 'Saber' && index === 2 && hits) {
      this.spawnSparkBurst(from.addScaledVector(new THREE.Vector3(fx,0,fz),1.56),
        0xd492ff,this.reduceMotion ? 3 : 14);
    }
    const sword = move === 'Katana' || move === 'Flurry' || move === 'Breath';
    const finisher = sword && index === TECHNIQUES[move].contacts.length-1;
    if (finisher && (hits || move === 'Breath')) {
      this.spawnShockwaveRing(origin.clone().setY(origin.y+.14),move==='Flurry' ? 0xbd86ff : 0x55eaff,TECHNIQUES[move].range,.26);
      this.spawnSparkBurst(from,0xabffff,this.reduceMotion ? 3 : 17);
    }
    this.confirmImpact(move, hits, index>0);
    soundFX.playTechnique(move, false, index);
    if (!this.reduceMotion) {
      this.punchFovKick = sword && !finisher ? 1.5 : 4;
      if (hits) this.cameraShake = Math.max(this.cameraShake, sword && !finisher ? .07 : .18);
    }
  };

  private fireMasonWeapon(grenade: boolean) {
    if (!(this.hero instanceof GroundRig)) return;
    const aim = this.camera.getWorldDirection(new THREE.Vector3());
    const target = aimedZombie(this.zombies, this.camera.position, aim, this.playerPos, grenade);
    const end = target ? new THREE.Vector3(target.x, target.y + 1.05, target.z)
      : this.camera.position.clone().addScaledVector(aim, grenade ? 45 : TECHNIQUES.MG.range);
    const start = this.drivingVehicle && this.turret
      ? this.turret.fireAt(end,this.reduceMotion) : this.hero.muzzlePosition();
    this.spawnSparkBurst(start, 0xffc243, grenade ? 8 : 3);
    soundFX.playPoliceGunshot(0, !grenade);
    if (grenade) {
      const arc = new GrenadeArc(start,end);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(.114, 9, 6),
        new THREE.MeshBasicMaterial({ color: 0xffad22, toneMapped: false }));
      mesh.position.copy(start);
      this.scene.add(mesh);
      this.grenades.push({ arc, mesh });
      return;
    }
    const wall = findSegmentObstruction(start.x,start.y,start.z,end.x,end.y,end.z,
      this.blocksStrike, .4);
    const direction = end.clone().sub(start);
    const distance = direction.length();
    direction.normalize();
    const barrier = this.raycastDestructibleProp(start, direction, distance);
    if (barrier && (!wall || barrier.dist <= start.distanceTo(new THREE.Vector3(wall.x, wall.y, wall.z))+.6)) {
      end.copy(barrier.hitPoint);
      this.shatterDestructibleProp(barrier.prop, direction);
    } else if (wall) {
      end.set(wall.x,wall.y,wall.z);
    } else if (target) {
      this.damageZombie(target, 46, direction.multiplyScalar(2.1).setY(.38));
      this.confirmImpact('MG',1);
    }
    this.shotTracer(start,end);
    if (target || wall || barrier) this.spawnSparkBurst(end,0xffbf61,3);
  }

  private updateGrenades(dt: number) {
    for (let i = this.blasts.length-1; i >= 0; i--) {
      const blast = this.blasts[i];
      if (!blast.advance(dt)) continue;
      blast.dispose();
      this.blasts.splice(i,1);
    }
    for (let i = this.grenades.length-1; i >= 0; i--) {
      const { arc, mesh } = this.grenades[i];
      const hit = arc.advance(dt, p =>
        p.y <= this.worldEnv.getGroundHeightAt(p.x,p.z,p.y) + .1 ||
        this.blocksStrike(p.x,p.y,p.z) ||
        this.zombies.some(z => z.hp > 0 && Math.abs(z.x-p.x) < .6 &&
          Math.abs(z.z-p.z) < .6 && Math.abs(z.y + 1 - p.y) < .95));
      this.shotTracer(mesh.position, arc.position);
      mesh.position.copy(arc.position);
      if (!hit) continue;
      this.grenades.splice(i,1);
      this.disposeOwnedObject(mesh);
      mesh.removeFromParent();
      const p = arc.position;
      const blast = new GrenadeBlast(p,this.reduceMotion);
      this.scene.add(blast.mesh);
      this.blasts.push(blast);
      if (!this.reduceMotion) {
        this.cameraShake = Math.max(this.cameraShake,.39*(1-THREE.MathUtils.smoothstep(p.distanceTo(this.playerPos),3,37)));
      }
      soundFX.playCarExplosion();
      this.spawnShockwaveRing(p,0xff9229,8,.43);
      this.spawnSparkBurst(p,0xff8812,32);
      this.shatterDestructiblesInRadius(p,6);
      let hits = 0;
      for (const z of this.zombies) {
        if (z.hp <= 0 || Math.hypot(z.x-p.x,z.y+1-p.y,z.z-p.z) > 8) continue;
        if (!this.clearStrike(p,z)) continue;
        const push = new THREE.Vector3(z.x-p.x, .9, z.z-p.z).normalize().multiplyScalar(13);
        this.damageZombie(z, 380, push);
        hits++;
      }
      this.confirmImpact('Grenade', hits);
    }
  }

  private confirmImpact(move: CombatImpact['move'], hits: number, continuing = false): void {
    if (!hits) return;
    if (continuing && this.impact?.move === move && this.elapsedTotal < this.impactUntil) {
      hits += this.impact.hits;
    }
    this.impact = { id: (this.impact?.id ?? 0) + 1, move, hits };
    this.impactUntil = this.elapsedTotal + 0.55;
  }

  private resolvePunch(): boolean {
    const aimDir = this.punchAim;
    const length = Math.hypot(aimDir.x, aimDir.z) || 1;
    const camFwdX = aimDir.x / length;
    const camFwdZ = aimDir.z / length;

    let primaryTarget: ActiveZombie | null = null;
    let bestScore = Infinity;
    const candidates: Array<{ z: ActiveZombie; dist: number; align: number }> = [];
    const fist = this.playerPos.clone();
    fist.y += 1.25;

    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const dx = z.x - this.playerPos.x;
      const dy = z.y - this.playerPos.y;
      const dz = z.z - this.playerPos.z;
      if (!isZombieWithinPunchReach(dx, dy, dz, camFwdX, camFwdZ) || !this.clearStrike(fist,z)) continue;

      const dist = Math.hypot(dx, dz);
      const align = dist > 0.05 ? (dx * camFwdX + dz * camFwdZ) / dist : 1;
      const score = dist * (1.35 - 0.55 * Math.max(0, align));
      candidates.push({ z, dist, align });
      if (score < bestScore) {
        bestScore = score;
        primaryTarget = z;
      }
    }

    if (!primaryTarget) {
      // If APEX throws a punch right into a blocking car, knock that car skidding out of his way!
      const probeX = this.playerPos.x + camFwdX * 1.15;
      const probeZ = this.playerPos.z + camFwdZ * 1.15;
      this.promoteNearbyParkedVehiclesForApex(probeX, this.playerPos.y, probeZ, 1.35);
      const carPunch = resolveCharacterVsVehicles(
        probeX,
        this.playerPos.y,
        probeZ,
        1.15,
        this.vehicles,
        camFwdX,
        camFwdZ,
      );
      if (carPunch.hit) {
        this.punchTarget.set(probeX, this.playerPos.y + 1.25, probeZ);
        this.confirmImpact('Car', 1);
        this.knockVehicleWithApexForce(carPunch.hit, camFwdX, camFwdZ, 23.5, strengthMultiplier(this.character));
        soundFX.playSuperPunch(true);
        soundFX.playCarStrain();
        return true;
      }
      soundFX.playSuperPunch(false);
      return false;
    }

    const toPrimaryX = primaryTarget.x - this.playerPos.x;
    const toPrimaryZ = primaryTarget.z - this.playerPos.z;
    const toPrimaryLen = Math.hypot(toPrimaryX, toPrimaryZ) || 1;
    const dirX = toPrimaryX / toPrimaryLen;
    const dirZ = toPrimaryZ / toPrimaryLen;
    const punchYaw = Math.atan2(dirX, dirZ);
    this.playerYaw = punchYaw;
    this.prevPlayerYaw = punchYaw;

    const struck = punchTargets(candidates,primaryTarget,this.character);

    soundFX.playSuperPunch(true);
    this.punchTarget.set(primaryTarget.x, primaryTarget.y + 1.32, primaryTarget.z);

    for (const c of struck) {
      const z = c.z;
      const toZX = z.x - this.playerPos.x;
      const toZZ = z.z - this.playerPos.z;
      const toZLen = Math.hypot(toZX, toZZ) || 1;
      // Fan the outer targets away from the fist instead of stacking
      // everyone on the same trajectory. Each keeps the full launch speed.
      const useCamAim = c.align > 0.35 && (!this.superMotion || z===primaryTarget);
      const velData = computeSuperPunchVelocity(
        useCamAim ? aimDir : { x: toZX / toZLen, y: Math.max(0.08, aimDir.y), z: toZZ / toZLen },
        { x: toZX / toZLen, z: toZZ / toZLen },
        this.character,
      );
      const punchVel = new THREE.Vector3(velData.x, velData.y, velData.z);
      z.y += 0.28;
      z.deathFlightTimer = 4.5;
      z.cleanPunchFlight = true;
      this.damageZombie(z, (Math.max(z.hp, z.maxHp) + 100)*strengthMultiplier(this.character), punchVel, false, true);
      z.ragdollRollRate = this.punch.hand * (2.1 + (z.id % 3) * 0.55);
    }
    if (this.superMotion) {
      this.spawnShockwaveRing(this.playerPos.clone().setY(this.playerPos.y+.18),0xffc85b,5.8,.29);
      this.spawnSparkBurst(this.punchTarget,0xffce77,this.reduceMotion ? 3 : 13);
    }
    if (this.storm.discharge()) {
      const center = this.punchTarget;
      const arcs = nearbyTargets(this.zombies, primaryTarget, 10, 8, z=>this.clearStrike(center,z));
      for (const z of arcs) {
        const end = new THREE.Vector3(z.x,z.y+1,z.z);
        this.lightning.strike(center,end,{thickness:.9, lifetime:.26, branches:1, restrikes:1});
        this.damageZombie(z,180,end.clone().sub(center).setY(.4).normalize().multiplyScalar(19).setY(8),true);
      }
      soundFX.playLightningZap();
      this.spawnShockwaveRing(center,0x54eaff,10,.38);
      this.spawnSparkBurst(center,0xdbfeff,this.reduceMotion ? 4 : 24);
      this.confirmImpact('Storm Punch',struck.length+arcs.length);
    } else {
      this.confirmImpact('Punch', struck.length);
    }
    return true;
  }

  /** World position of the fist that is throwing the current bolt (alternates L/R). */
  private getCastingFistPosition(): THREE.Vector3 {
    const hand = this.castHandSide > 0 ? this.hero?.rightHand : this.hero?.leftHand;
    if (hand && this.hero) {
      this.hero.root.updateMatrixWorld(true);
      const p = hand.getWorldPosition(new THREE.Vector3());
      // Bolt leaves slightly ahead of the knuckles
      return p.addScaledVector(this.getAimDirection(), 0.25);
    }
    return this.playerPos.clone().add(new THREE.Vector3(0, 1.35, 0));
  }

  /** Palm centre of APEX's right (lifting) hand in world space. */
  private getRightPalmPosition(target: THREE.Vector3): THREE.Vector3 {
    const hand = this.hero?.rightHand;
    if (!hand || !this.hero) {
      return target.copy(this.playerPos).add(new THREE.Vector3(0.25, 2.25, 0));
    }
    this.hero.root.updateMatrixWorld(true);
    hand.getWorldPosition(target);
    // Push ~9 cm from the wrist toward the knuckles along the hand bone's +Y axis
    const q = hand.getWorldQuaternion(new THREE.Quaternion());
    target.add(new THREE.Vector3(0, 0.09, 0).applyQuaternion(q));
    return target;
  }

  private promoteLiftableAsset(asset: LiftableWorldAsset): WorldVehicle {
    asset.claimed = true;
    const { group, paintMat, wheels } = asset.materializeMesh();
    const mass =
      asset.category === 'boat'
        ? 2600
        : asset.category === 'aircraft'
          ? 4100
        : asset.category === 'bus'
          ? 4200
          : asset.category === 'truck'
            ? 2200
            : 1350;
    const body = new CANNON.Body({
      mass,
      shape: new CANNON.Box(new CANNON.Vec3(asset.halfW, asset.halfH, asset.halfL)),
      position: new CANNON.Vec3(asset.x, Math.max(asset.halfH + 0.05, asset.y), asset.z),
      linearDamping: 0.16,
      angularDamping: 0.32,
    });
    body.quaternion.setFromEuler(0, asset.rotY, 0);
    body.collisionFilterGroup = 2;
    body.collisionFilterMask = 1;
    this.physicsWorld.addBody(body);

    const veh: WorldVehicle = {
      id: this.nextEntityId++,
      name: asset.name,
      mesh: group,
      driverMesh: new THREE.Group(),
      hasDriver: false,
      wheels,
      body,
      paintMat,
      originalColor: asset.colorHex,
      isHeld: false,
      isThrown: false,
      exploded: false,
      respawnTimer: 0,
      driveAxis: 'z',
      laneCoord: asset.x,
      driveDir: 1,
      baseSpeed: 0,
      sillOffsetY: asset.sillOffsetY,
      isPromotedAsset: true,
    };
    this.vehicles.push(veh);
    return veh;
  }

  public triggerCarGrabOrThrow(): void {
    if (this.paused || this.drivingVehicle || this.floor) return;
    if (this.heldVehicle) {
      this.requestCarThrow();
      return;
    }

    const aimDir = this.getAimDirection();
    let closestVeh: WorldVehicle | null = null;
    let closestAsset: LiftableWorldAsset | null = null;
    let bestScore = Infinity;

    for (const v of this.vehicles) {
      if (v.exploded) continue;
      const shape = v.body.shapes[0];
      const halfSpan =
        shape instanceof CANNON.Box ? Math.max(shape.halfExtents.x, shape.halfExtents.z) : 2.25;
      const dx = v.body.position.x - this.playerPos.x;
      const dy = v.body.position.y - (this.playerPos.y + 1.0);
      const dz = v.body.position.z - this.playerPos.z;
      const centerDist = Math.hypot(dx, dy, dz);
      const surfDist = Math.max(0, centerDist - halfSpan * 0.72);
      if (surfDist > 19.5) continue;

      const align = centerDist > 0.1 ? (dx * aimDir.x + dy * aimDir.y + dz * aimDir.z) / centerDist : 1;
      const score = surfDist * (1.35 - 0.55 * Math.max(0, align));
      if (score < bestScore) {
        bestScore = score;
        closestVeh = v;
        closestAsset = null;
      }
    }

    for (const asset of this.worldEnv.liftableAssets) {
      if (asset.claimed) continue;
      const halfSpan = Math.max(asset.halfW, asset.halfL);
      const dx = asset.x - this.playerPos.x;
      const dy = asset.y - (this.playerPos.y + 1.0);
      const dz = asset.z - this.playerPos.z;
      const centerDist = Math.hypot(dx, dy, dz);
      const surfDist = Math.max(0, centerDist - halfSpan * 0.75);
      if (surfDist > 19.5) continue;

      const align = centerDist > 0.1 ? (dx * aimDir.x + dy * aimDir.y + dz * aimDir.z) / centerDist : 1;
      const score = surfDist * (1.35 - 0.55 * Math.max(0, align));
      if (score < bestScore) {
        bestScore = score;
        closestAsset = asset;
        closestVeh = null;
      }
    }

    const closest = closestAsset ? this.promoteLiftableAsset(closestAsset) : closestVeh;

    if (closest) {
      if (closest.hasDriver) {
        closest.hasDriver = false;
        closest.driverMesh.visible = false;
        const { halfW } = getVehicleHalfExtents(closest);
        const ejectOff = new THREE.Vector3(-(halfW + 0.95), 0, 0).applyQuaternion(closest.mesh.quaternion);
        this.spawnSidewalkCivilian(
          closest.body.position.x + ejectOff.x,
          closest.body.position.z + ejectOff.z,
          true,
        );
      }

      this.cancelPunch();
      this.heldVehicle = closest;
      closest.isHeld = true;
      closest.isThrown = false;
      closest.body.collisionResponse = false;
      closest.body.velocity.set(0, 0, 0);
      closest.body.angularVelocity.set(0, 0, 0);

      // Begin realistic one-handed lift: square up to the car, crouch and reach under the sill
      this.liftPhase = 'reach';
      this.liftTimer = 0;
      this.liftArcTimer = 0;
      this.liftSway.set(0, 0);
      this.liftSwayVel.set(0, 0);
      this.liftCarStart.set(closest.body.position.x, closest.body.position.y, closest.body.position.z);
      this.liftCarStartQuat.set(
        closest.body.quaternion.x,
        closest.body.quaternion.y,
        closest.body.quaternion.z,
        closest.body.quaternion.w,
      );
      const toCarYaw = Math.atan2(
        closest.body.position.x - this.playerPos.x,
        closest.body.position.z - this.playerPos.z,
      );
      this.playerYaw = toCarYaw;
      this.prevPlayerYaw = toCarYaw;
      this.playerVel.x *= 0.2;
      this.playerVel.z *= 0.2;

      if (!this.superEffects) soundFX.playLightningZap();
      // Lightning lash from the reaching hand that yanks the car in
      if (!this.superEffects) this.lightning.strike(
        this.playerPos.clone().add(new THREE.Vector3(0, 1.0, 0)),
        this.liftCarStart.clone(),
        { thickness: 0.8, lifetime: 0.3, branches: 3, restrikes: 1, scorchRadius: 0 },
      );
    }
  }

  /** Throw button while holding: cock the arm back first (no instant teleport-throws). */
  private requestCarThrow(): void {
    if (!this.heldVehicle) return;
    if (this.liftPhase === 'hold') {
      this.liftPhase = 'windup';
      this.liftTimer = 0;
    } else if (this.liftPhase === 'press' && this.liftTimer > LIFT_PRESS_TIME * 0.7) {
      // Allow buffering a throw at the very end of the press
      this.liftPhase = 'windup';
      this.liftTimer = 0;
    }
  }

  private throwVelocity(): THREE.Vector3 {
    const aim = this.getAimDirection();
    if (!this.isFlying && aim.y < .06) aim.y = .09;
    return aim.normalize().multiplyScalar(launchSpeed(this.character));
  }

  private throwHeldVehicle(): void {
    const car = this.heldVehicle;
    if (!car) return;
    this.heldVehicle = null;
    this.liftPhase = 'follow';
    this.liftTimer = 0;
    car.isHeld = false;
    car.isThrown = true;
    car.body.collisionResponse = true;
    car.body.collisionFilterMask = -1;
    this.holdTetherLine.visible = false;
    this.throwAimLine.visible = false;
    if (this.hero) this.hero.setHandOpen('right', 0);

    const velocity = this.throwVelocity();
    car.body.velocity.set(velocity.x,velocity.y,velocity.z);
    const aimDir = velocity.normalize();
    // Overhand release => forward end-over-end tumble around the car's lateral axis
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    car.body.angularVelocity.set(right.x * 4.2, 0.6, right.z * 4.2);

    soundFX.playThunderclap();
    this.cameraShake = Math.max(this.cameraShake, 0.45);
    const carPos = new THREE.Vector3(car.body.position.x, car.body.position.y, car.body.position.z);
    const palm = this.getRightPalmPosition(new THREE.Vector3());
    if (!this.superEffects) this.lightning.strike(palm, carPos.clone().addScaledVector(aimDir, 2.5), {
      thickness: 1.1,
      lifetime: 0.26,
      branches: 4,
      restrikes: 1,
      impact: false,
    });
  }

  public triggerMeteorSlam(): void {
    if (this.paused || this.floor || this.drivingVehicle || this.slamCooldown > 0) return;
    if (this.superEffects) return this.freezeBreath(this.superEffects);
    this.slamCooldown = 2.5;
    if (this.playerPos.y < 6) this.playerPos.y += 9;
    this.isFlying = false;
    this.cancelPunch();
    this.isSlamming = true;
    const diveSpeed = Math.min(220, 75 + this.playerPos.y * 0.25);
    this.playerVel.set(0, -diveSpeed, 0);
    soundFX.playLightningZap();
  }

  private executeMeteorImpact(impactSpeed: number): void {
    this.isSlamming = false;
    if (this.frenzyDive) {
      this.frenzyDive = false;
      this.playerVel.setScalar(0);
      this.spawnShockwaveRing(this.playerPos.clone().setY(this.playerPos.y+.16),0xff2046,5.4,.31);
      this.startGroundAttack(true);
      return;
    }
    const altitudeBoost = Math.min(2.5, Math.max(1.0, impactSpeed / 70));
    const blastRadius = 24 * altitudeBoost;

    this.cameraShake = Math.max(this.cameraShake, 0.95 * altitudeBoost);
    soundFX.playCarExplosion(altitudeBoost > 1.4);
    if (!this.superEffects) soundFX.playLightningZap();

    const center = this.playerPos.clone();
    this.shatterDestructiblesInRadius(center, blastRadius * 0.85);
    this.worldEnv.ambientCrowds.triggerPanicPulse?.(center.x, center.z, 46);
    this.seagullScatterTimer = Math.max(this.seagullScatterTimer, 5.5);
    for (const v of this.vehicles) {
      if (!v.exploded && !v.isHeld && Math.hypot(v.body.position.x - center.x, v.body.position.z - center.z) < blastRadius * 0.7) {
        this.damageVehicle(v, 52);
      }
    }
    this.addWantedHeat(38);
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

    for (let a = 0; !this.superEffects && a < 10; a++) {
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

    let hits = 0;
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
        hits++;
      }
    }
    this.confirmImpact('Slam', hits);
  }

  private detonateVehicle(v: WorldVehicle): void {
    if (v.exploded) return;
    v.exploded = true;
    v.isThrown = false;
    v.hasDriver = false;
    v.driverMesh.visible = false;
    v.respawnTimer = 6.5;
    v.body.collisionResponse = true;
    v.body.collisionFilterMask = 1;
    v.paintMat.color.setHex(0x181616);
    v.paintMat.roughness = 0.92;
    v.paintMat.metalness = 0.12;
    v.paintMat.clearcoat = 0.0;

    if (this.drivingVehicle === v) {
      this.exitDrivenVehicle();
    }
    if (v.headlightBeam) v.headlightBeam.visible = false;
    if (v.leftSignalMesh) v.leftSignalMesh.visible = false;
    if (v.rightSignalMesh) v.rightSignalMesh.visible = false;
    if (v.taillightMat) v.taillightMat.color.setHex(0x220408);
    v.hp = 0;
    this.addWantedHeat(65);

    const pos = new THREE.Vector3(v.body.position.x, v.body.position.y, v.body.position.z);
    this.shatterDestructiblesInRadius(pos, 14);
    this.worldEnv.ambientCrowds.triggerPanicPulse?.(pos.x, pos.z, 48);
    this.seagullScatterTimer = Math.max(this.seagullScatterTimer, 6.0);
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

  private get patrolReserveSize(): number {
    return this.isPhoneDevice ? 2 : 6;
  }

  private acquireCivilianRig(seed: number, isPolice: boolean): CivilianExactRig {
    const pooledIndex = this.civilianRigPool.findIndex(
      (candidate) => candidate.isPolice === isPolice,
    );
    if (pooledIndex >= 0) {
      const [pooled] = this.civilianRigPool.splice(pooledIndex, 1);
      pooled.root.visible = true;
      pooled.beaconMesh.visible = false;
      return pooled;
    }
    return this.createCivilianRig(seed, isPolice);
  }

  private createCivilianRig(seed: number, isPolice: boolean): CivilianExactRig {
    if (isPolice) {
      const highAlert = this.vitals.threatLevel >= 2 || this.wantedLevel >= 2;
      const hasNewSwat = Boolean(
        this.glbs!.swatOfficerRigged ||
          this.glbs!.swatOfficerCarbineTripo ||
          this.glbs!.swatAgentTripo ||
          this.glbs!.scifiSoldierTripo ||
          this.glbs!.soldierGltf,
      );
      // Deploy all 5 SWAT tactical models onto outbreak avenues (and 80%+ under Wanted/high threat!)
      const deploySwat =
        hasNewSwat && (highAlert ? seed % 5 !== 0 : seed % 3 !== 2);

      if (deploySwat) {
        const swatSlot = Math.abs(seed) % 5;
        if (swatSlot === 0 && this.glbs!.swatOfficerRigged) {
          const created = buildRealisticCivilian(
            this.glbs!.swatOfficerRigged,
            seed,
            null,
            undefined,
            true,
          );
          this.actors.add(created.root);
          return created;
        }
        if (swatSlot === 1 && this.glbs!.swatOfficerCarbineTripo) {
          const created = buildRealisticCivilian(
            this.glbs!.readyPlayer,
            seed,
            this.glbs!.swatOfficerCarbineTripo,
            undefined,
            true,
            'carbine_ready',
          );
          this.actors.add(created.root);
          return created;
        }
        if (swatSlot === 2 && this.glbs!.swatAgentTripo) {
          const created = buildRealisticCivilian(
            this.glbs!.readyPlayer,
            seed,
            this.glbs!.swatAgentTripo,
            undefined,
            true,
          );
          this.actors.add(created.root);
          return created;
        }
        if (swatSlot === 3 && this.glbs!.scifiSoldierTripo) {
          const created = buildRealisticCivilian(
            this.glbs!.readyPlayer,
            seed,
            this.glbs!.scifiSoldierTripo,
            undefined,
            true,
          );
          this.actors.add(created.root);
          return created;
        }
        if (this.glbs!.swatOfficerRigged && !this.glbs!.soldierGltf) {
          const created = buildRealisticCivilian(
            this.glbs!.swatOfficerRigged,
            seed,
            null,
            undefined,
            true,
          );
          this.actors.add(created.root);
          return created;
        }
        if (this.glbs!.soldierGltf) {
          const created = buildRealisticCivilian(
            this.glbs!.soldierGltf,
            seed,
            null,
            undefined,
            true,
          );
          this.actors.add(created.root);
          return created;
        }
      }

      const created = buildRealisticCivilian(
        this.glbs!.readyPlayer,
        seed,
        this.glbs!.policeOfficerTripo ?? null,
        undefined,
        true,
      );
      this.actors.add(created.root);
      return created;
    }

    // Mix 35k-triangle ReadyPlayer male civilians with studio-rigged Michelle female civilians + 3D accessories!
    const useFemaleCiv = Boolean(this.glbs!.michelleGltf) && seed % 5 < 2;
    const baseCivGltf = useFemaleCiv ? this.glbs!.michelleGltf! : this.glbs!.readyPlayer;
    const created = buildRealisticCivilian(
      baseCivGltf,
      seed,
      null,
      undefined,
      false,
    );
    this.actors.add(created.root);
    return created;
  }

  private updateImportedDistrictVisibility(dt: number): void {
    this.districtVisibilityTimer += dt;
    if (this.districtVisibilityTimer < 0.08) return;
    this.districtVisibilityTimer = 0;
    const baseRange = 15000;
    const high = THREE.MathUtils.smoothstep(this.playerPos.y, 18, 250);
    const range = THREE.MathUtils.lerp(this.qualityProfile.tier === 'low' ? 3100 : 5500, baseRange, high);
    for (const district of this.importedDistrictRoots) {
      const dx = Math.abs(this.playerPos.x-district.x);
      const dz = Math.abs(this.playerPos.z-district.z);
      const edge = Math.max(dx,dz) - district.footprint / 2;
      district.root.visible = edge < range + (district.root.visible ? 350 : 0);
      district.mid.visible = edge < (district.mid.visible ? 2100 : 1900);
      const aboveStreet = this.playerPos.y - district.root.position.y;
      district.street.visible = Math.max(edge, aboveStreet) < (district.street.visible ? 420 : 330);
    }
  }

  /** Cull whole rigs before the renderer walks their parts. Simulation, combat
   * and world positions still advance off screen. Keep nearby shadow casters. */
  private actorVisible(x: number, y: number, z: number, distance: number): boolean {
    if (this.openingPhase === 'materials' && distance < 120) return true;
    if (this.isFlying) distance = Math.hypot(distance, this.playerPos.y - y);
    if (distance < Math.max(10, this.qualityProfile.charShadowDist)) return true;
    const range = this.qualityProfile.tier === 'low' ? 70 :
      this.qualityProfile.tier === 'medium' ? 104 : 168;
    this.actorBounds.center.set(x, y + 1, z);
    this.actorBounds.radius = 3.5;
    return distance < range && this.actorFrustum.intersectsSphere(this.actorBounds);
  }

  private releaseCivilianRig(rig: CivilianExactRig): void {
    rig.root.rotation.set(0, 0, 0);
    rig.root.visible = false;
    rig.beaconMesh.visible = false;
    this.civilianRigPool.push(rig);
  }

  /** Prewarm newly streamed models without adding infected to the world. */
  private prepareStreamedZombies(assets: LoadedGameGLBs): void {
    const queue = (type: ZombieArchetype, model: ZombieModel) => {
      if (!assets[model]) return;
      this.pendingSpawnQueue.push(() => {
        if (this.disposed) return;
        const rig = buildZombieModel(assets, type, model, 0);
        if (this.awaitingReadyRender) {
          rig.root.traverseVisible(obj => {
            if (obj instanceof THREE.Mesh) this.openingAdditions.push(obj);
          });
        }
        this.actors.add(rig.root);
        this.releaseZombieRig(type, model, rig);
      });
    };
    queue('brute', 'zombieBruteTripo');
    queue('sprinter', 'zombieRiggedTripo');
    queue('leaper', 'zombieStalkerTripo');
    queue('sprinter', 'zombieShamblerTripo');
  }

  private acquireZombieRig(type: ZombieArchetype, model: ZombieModel | null, id: number): RealZombieRig {
    const pooled = this.zombieRigPool.get(type + ':' + model)?.pop();
    if (pooled) {
      pooled.root.visible = true;
      pooled.hpBarGroup.visible = false;
      pooled.hpBarFill.scale.x = 1;
      pooled.hpBarFill.position.x = 0;
      this.setZombieBurn(pooled, 0);
      return pooled;
    }
    const created = buildZombieModel(this.glbs!, type, model, id);
    this.actors.add(created.root);
    return created;
  }

  private releaseZombieRig(type: ZombieArchetype, model: ZombieModel | null, rig: RealZombieRig): void {
    this.setZombieBurn(rig, 0);
    rig.root.visible = false;
    rig.root.rotation.set(0, 0, 0);
    if (rig.root.children[0]) rig.root.children[0].visible = true;
    rig.bodyPivot.quaternion.identity();
    rig.bodyPivot.position.set(0, 0, 0);
    rig.hpBarGroup.visible = false;
    const key = type + ':' + model;
    const pool = this.zombieRigPool.get(key);
    if (pool) pool.push(rig);
    else this.zombieRigPool.set(key, [rig]);
  }

  private spawnSidewalkCivilian(
    exactX?: number,
    exactZ?: number,
    panicked = false,
    resident?: Resident,
  ): void {
    if (this.apocalypse) return;
    const maxCivs = getCityDensityBudget(this.populationTier).pedestrians;
    if (!this.glbs || this.civilians.length >= maxCivs) return;

    let cx = exactX ?? 0;
    let cz = exactZ ?? 0;
    let initDirX = 0;
    let initDirZ = this.nextEntityId % 2 === 0 ? 1 : -1;

    if (exactX === undefined || exactZ === undefined) {
      const spots = pickSidewalkWalkSpots(
        this.playerPos.x,
        this.playerPos.z,
        14,
        this.isPhoneDevice ? 90 : this.formFactor === 'tablet' ? 160 : 220,
        16,
        this.nextEntityId,
      );
      let foundLand = false;
      for (let attempt = 0; attempt < Math.max(8, spots.length); attempt++) {
        let candX: number;
        let candZ: number;
        if (spots.length > 0) {
          const spot = spots[(this.nextEntityId + attempt) % spots.length];
          const jitterLat = (Math.random() - 0.5) * 1.4;
          const jitterLong = (Math.random() - 0.5) * 3.0;
          candX = spot.x + (Math.abs(spot.dirX) > 0.5 ? jitterLong : jitterLat);
          candZ = spot.z + (Math.abs(spot.dirZ) > 0.5 ? jitterLong : jitterLat);
          if (!panicked) {
            const snapped = constrainCalmPedestrianStep(spot.x, spot.z, candX, candZ);
            candX = snapped.x;
            candZ = snapped.z;
          }
          if (Math.hypot(spot.dirX, spot.dirZ) > 0.1) {
            initDirX = spot.dirX;
            initDirZ = spot.dirZ;
          }
        } else {
          const nearbyImportedDistrict = this.importedDistrictRoots.find(
            (district) =>
              Math.hypot(
                district.x - this.playerPos.x,
                district.z - this.playerPos.z,
              ) <= district.footprint * 0.9,
          );
          if (!nearbyImportedDistrict) return;
          const angle =
            this.nextEntityId * 2.39996 + attempt * 0.71 + Math.random() * 0.25;
          const distance = 34 + attempt * 13 + Math.random() * 8;
          candX = nearbyImportedDistrict.x + Math.cos(angle) * distance;
          candZ = nearbyImportedDistrict.z + Math.sin(angle) * distance;
        }
        const gh = this.worldEnv.getGroundHeightAt(candX, candZ, 0);
        if (
          gh >= -0.05 &&
          gh <= Math.max(this.playerPos.y + 4, 1400) &&
          (!this.loadReadyEmitted || (
            !this.actorVisible(candX, gh, candZ, Math.hypot(candX - this.playerPos.x, candZ - this.playerPos.z)) &&
            !this.zombies.some(z => (z.x-candX)**2 + (z.z-candZ)**2 < 12*12)
          )) &&
          !this.worldEnv.queryBuildingAt(candX, candZ, 1.0, gh)
        ) {
          cx = candX;
          cz = candZ;
          foundLand = true;
          break;
        }
      }
      if (!foundLand) return;
    }

    const id = resident?.id ?? this.nextEntityId++;
    const maxPolice = getCityDensityBudget(this.populationTier).policeOfficers;
    const activePolice = this.civilians.filter(
      (civilian) => civilian.isPolice && civilian.deadTimer <= 0,
    ).length;
    const desiredPolice = Math.min(
      maxPolice,
      Math.ceil((this.civilians.length + 1) * 0.18),
    );
    const isPolice = resident?.pursuit?.police ?? (!panicked && activePolice < desiredPolice);
    const rig = this.acquireCivilianRig(id, isPolice);
    const groundY = Math.max(0, this.worldEnv.getGroundHeightAt(cx, cz, 0));
    rig.root.position.set(cx, groundY, cz);

    this.civilians.push({
      id,
      rig,
      x: cx,
      z: cz,
      dirX: initDirX,
      dirZ: initDirZ,
      targetDirX: initDirX,
      targetDirZ: initDirZ,
      speed: panicked ? 5.6 : 1.35 + Math.random() * 0.9,
      currentSpeed: panicked ? 4.4 : 1.15,
      heading: resident?.pursuit?.heading ?? Math.atan2(initDirX, initDirZ),
      wanderTimer: 3 + Math.random() * 5,
      pauseTimer: panicked ? 0 : Math.random() < 0.16 ? Math.random() * 0.7 : 0,
      hp: resident?.pursuit?.hp ?? (isPolice ? 8 : 3),
      panicTimer: panicked ? 6.0 : 0,
      deadTimer: 0,
      deadY: 0,
      deadVx: 0,
      deadVy: 0,
      deadVz: 0,
      isPolice,
      shootCooldown: isPolice ? 0.4 : 0,
      shotTargetId: null,
      aimBlend: 0,
      aimHoldTimer: 0,
      recoilTimer: 0,
      aimPitch: 0,
      endangered: panicked,
      underAttack: false,
      rescuedTimer: 0,
    });
  }

  private get civilianRange() {
    return this.isPhoneDevice ? 98 : this.formFactor === 'tablet' ? 165 : 220;
  }

  private get zombieRange() {
    if (this.isPhoneDevice) return 130;
    if (this.apocalypse && this.qualityProfile.tier === 'low') return 145;
    return this.formFactor === 'tablet' ? 190 : 240;
  }

  private queueApocalypseHordes(): void {
    const population = easyPopulation(this.populationTier);
    const batchSize = 64;
    let roster: ReturnType<typeof apocalypseHordes>;
    // Resolve the extra streets only once the district colliders are ready.
    this.pendingSpawnQueue.push(() => {
      const sites = apocalypseStreets(this.worldEnv);
      this.rovingHordes = sites.map(site => ({ ...site }));
      roster = apocalypseHordes(this.worldEnv, population, sites);
    });
    for (let start = 0; start < population; start += batchSize) {
      this.pendingSpawnQueue.push(() => {
        for (let i = 0; i < batchSize; i++) {
          const next = roster.next();
          if (next.done) break;
          this.spawnZombie('roving_horde', next.value.hordeId, next.value);
        }
      });
    }
  }

  private queueHorde(horde: HordeSpawnConfig): void {
    if (this.difficulty === 'apocalypse') return;
    const rules = OUTBREAK_RULES[this.difficulty];
    const positions = cityHordePositions(this.worldEnv, horde, rules.flanks, this.rovingHordes);
    // Chunk nearby skeleton bindings just like the larger Apocalypse packs.
    const batch = this.withinZombieRange(horde.x,horde.z) ? 4 : rules.group;
    for (let start = 0; start < rules.group; start += batch) {
      this.pendingSpawnQueue.push(() => {
        for (let i = start; i < Math.min(start + batch, rules.group); i++) {
          const next = positions.next();
          if (next.done) break;
          const { x, z, site } = next.value;
          const attacker = this.spawnZombie('roving_horde', site.id, next.value);
          if (!attacker || this.withinZombieRange(x, z)) continue;
          // Reserve real residents who can be bitten on remote streets. Spread
          // their encounters over time, with several contacts per large pack.
          const angle = Math.atan2(z - site.z, x - site.x);
          const resident = {
            id: this.nextEntityId++, attacker: attacker.id,
            x: x + Math.cos(angle) * 1.3, z: z + Math.sin(angle) * 1.3,
            deadline: (1 + Math.floor(i / 16) + Math.random() * .9) * rules.exposureSeconds,
          };
          if (this.clearStrikePath(attacker, resident)) this.residents.push(resident);
        }
      });
    }
    if (this.difficulty === 'easy') {
      this.pendingSpawnQueue.push(() => {
        const start = openingStreet(this.worldEnv, this.zombies);
        if (!start) return;
        this.playerPos.set(start.x, start.y, start.z);
        this.camYaw = start.yaw;
        this.prevPlayerYaw = this.playerYaw = start.yaw + Math.PI;
        this.spawnSidewalkCivilian(start.civilian.x, start.civilian.z, true);
      });
    }
  }

  /** After startup every new zombie inherits the identity of a human. */
  private spawnZombie(
    role: ZombieBehaviorRole,
    hordeId: number,
    exactPos: { x: number; y: number; z: number; yaw?: number; district?: string },
    victimId?: number,
    offscreen = false,
  ): ZombieState | undefined {
    if (!this.glbs) return;
    const turned = victimId !== undefined;
    if (this.loadReadyEmitted && !turned) return;
    if (this.apocalypse && turned) return;
    const { x: sx, y: sy, z: sz } = exactPos;
    const id = victimId ?? this.nextEntityId++;
    const archetype = pickZombieArchetype(this.vitals.threatLevel, Math.random());
    const stats = getScaledZombieStats(archetype, this.vitals.threatLevel);
    // A victim can turn into any loaded zombie character, even at low threat.
    const model = chooseZombieModel(this.glbs, Math.random(), turned ? undefined : archetype);
    const angle = Math.random() * Math.PI * 2;
    const radius = 3.5 + Math.random() * 8;
    const state: ZombieState = {
      id,
      model,
      turned,
      biteTargetId: null,
      archetype,
      role,
      hordeId,
      city: turned ? infectionCity(sx, sz, hordeId) : exactPos.district,
      hordeOffsetX: Math.cos(angle) * radius,
      hordeOffsetZ: Math.sin(angle) * radius,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 2 + Math.random() * 4,
      x: sx,
      y: sy,
      z: sz,
      vx: 0,
      vy: 0,
      vz: 0,
      moveVx: 0,
      moveVz: 0,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      speed: stats.speed * (0.9 + Math.random() * 0.22),
      attackRange: Math.max(2.35, stats.attackRange),
      attackCooldown: stats.attackCooldown,
      attackTimer: 0,
      clawTimer: 0,
      clawDuration: 0.54,
      clawVariant: id % 3,
      clawStrikePending: false,
      isLeapingAirborne: false,
      currentMoveRatio: 0,
      facingYaw: exactPos.yaw ?? Math.random() * Math.PI * 2,
      leapCooldown: 2 + Math.random() * 2.5,
      ragdollTimer: 0,
      burnTimer: 0,
      animPhase: Math.random() * Math.PI * 2,
      lurkPauseTimer:
        !turned && role === 'lone_prowler' && Math.random() < 0.35
          ? 0.8 + Math.random() * 1.4
          : 0,
      getUpTimer: turned ? 0.44 : 0,
      wasAggro: false,
      turnBank: 0,
      headTrackYaw: 0,
      headTrackPitch: 0,
      hungerReach: 0,
    };
    if (turned) this.infections++;
    if (!offscreen && (turned || this.withinZombieRange(sx, sz))) {
      this.activateZombie(state);
    } else {
      this.distantZombies.push(state);
    }
    return state;
  }

  private withinZombieRange(x: number, z: number) {
    return (x - this.playerPos.x) ** 2 + (z - this.playerPos.z) ** 2 <= this.zombieRange ** 2;
  }

  /** Do not erase an attack just because Apex crossed the pedestrian
   * draw distance. Transfer a single living person per pursuing zombie. */
  private retainPursuit(civ: ActiveCivilian): void {
    if (civ.deadTimer > 0 || civ.rescuedTimer > 0 || civ.hp <= 0) return;
    let attacker: ActiveZombie | undefined;
    let nearest = 16 ** 2;
    for (const z of this.zombies) {
      if (z.hp <= 0 || (z.frozenUntil ?? 0) > this.elapsedTotal ||
          z.ragdollTimer > 0 || z.isLeapingAirborne || (z.getUpTimer ?? 0) > 0) continue;
      const contact = z.biteTargetId === civ.id;
      if (!contact && (!civ.underAttack || z.biteTargetId != null)) continue;
      const d = (z.x-civ.x)**2 + (z.z-civ.z)**2;
      if (d >= nearest || this.residents.some(r => r.attacker === z.id)) continue;
      attacker = z;
      nearest = d;
      if (contact) break;
    }
    if (!attacker) return;
    const now = this.elapsedTotal;
    const striking = attacker.biteTargetId === civ.id && this.canReachVictim(attacker, civ);
    this.residents.push({
      id: civ.id, x: civ.x, z: civ.z, attacker: attacker.id,
      deadline: striking ? now : now + Math.max(0,attacker.attackTimer),
      strikeAt: striking ? now + Math.max(0,attacker.clawTimer - attacker.clawDuration*.54) : undefined,
      pursuit: { hp: civ.hp, heading: civ.heading, police: civ.isPolice, lastStep: now },
    });
  }

  private stepDistantPursuit(attacker: ZombieState, person: Resident) {
    if (!person.pursuit) return;
    const dt = Math.min(.35, this.elapsedTotal - person.pursuit.lastStep);
    person.pursuit.lastStep = this.elapsedTotal;
    const dx = person.x - attacker.x, dz = person.z - attacker.z;
    const distance = Math.hypot(dx,dz);
    if (distance <= 1.45 || distance > 38 || dt <= 0) return;
    const step = Math.min(distance-1.35, dt*attacker.speed) / distance;
    const next = this.worldEnv.resolveCharacterWallStep(attacker.x, attacker.z,
      attacker.x + step*dx, attacker.z + step*dz, .55, attacker.y);
    const y = this.worldEnv.getGroundHeightAt(next.x, next.z, attacker.y);
    if (y < -.04 || Math.abs(y-attacker.y) > .8) return;
    attacker.x = next.x;
    attacker.y = y;
    attacker.z = next.z;
  }

  private updateDistantAttacks(): void {
    if (!this.residents.length || this.elapsedTotal < this.nextExposureCheck) return;
    this.nextExposureCheck = this.elapsedTotal + .3;
    const remote = new Map<number, ZombieState>();
    for (const z of this.distantZombies) remote.set(z.id, z);
    const capacity = getCityDensityBudget(this.populationTier).pedestrians;
    for (let i = this.residents.length - 1; i >= 0; i--) {
      const person = this.residents[i];
      const attacker = remote.get(person.attacker);
      if (!attacker || this.withinZombieRange(person.x, person.z)) {
        // Zombies stream farther than pedestrians. Cancel remote contact as
        // soon as the attacker comes into view. Keep the resident reserved
        // until they fit in the pedestrian budget and won't be culled.
        person.strikeAt = undefined;
        if (this.zombies.some(z => z.id === person.attacker && z.hp > 0) || attacker) {
          if (Math.hypot(person.x-this.playerPos.x, person.z-this.playerPos.z) > this.civilianRange ||
              this.civilians.length >= capacity || this.floor) continue;
          this.spawnSidewalkCivilian(person.x, person.z, true, person);
        }
      } else {
        if (this.elapsedTotal < person.deadline) continue;
        if (attacker.hp <= 0 || (attacker.frozenUntil ?? 0) > this.elapsedTotal ||
            attacker.ragdollTimer > 0 || attacker.isLeapingAirborne) {
          person.strikeAt = undefined;
          continue;
        }
        this.stepDistantPursuit(attacker, person);
        if (!advanceExposure(person, this.elapsedTotal, this.clearStrikePath(attacker, person))) continue;
        const y = this.worldEnv.getGroundHeightAt(person.x, person.z, 0);
        this.spawnZombie(attacker.role, attacker.hordeId,
          { x: person.x, y, z: person.z, yaw: person.pursuit?.heading }, person.id, true);
      }
      this.residents.splice(i, 1);
    }
  }

  private activateZombie(state: ZombieState): void {
    const rig = this.acquireZombieRig(state.archetype, state.model, state.id);
    rig.root.position.set(state.x, state.y, state.z);
    rig.root.rotation.y = state.facingYaw;
    this.zombies.push({ ...state, rig });
  }

  /** Restore the same survivors outside the draw distance. No position,
   * health, model or population rolls happen when crossing a district. */
  private restoreNearbyZombies(): void {
    const { x, z } = this.playerPos;
    if (Math.abs(x - this.lastOutbreakX) < 8 && Math.abs(z - this.lastOutbreakZ) < 8) return;
    this.lastOutbreakX = x;
    this.lastOutbreakZ = z;
    const rangeSq = this.zombieRange ** 2;
    const urgentSq = this.isFlying && this.playerVel.lengthSq() > 60 ** 2 ? 25 ** 2 : 60 ** 2;
    // Compact in one pass. Flying into a large pack should not bind every
    // skeleton in a single frame. Always bring close threats back immediately.
    let retained = 0;
    let budget = this.isMobileDevice ? 3 : 5;
    for (const state of this.distantZombies) {
      const distanceSq = (state.x - x) ** 2 + (state.z - z) ** 2;
      if (distanceSq <= rangeSq) {
        if (budget > 0 || distanceSq <= urgentSq) {
          this.activateZombie(state);
          budget--;
          continue;
        }
        this.lastOutbreakX = Infinity; // Finish this pack even if Apex stops.
      }
      this.distantZombies[retained++] = state;
    }
    this.distantZombies.length = retained;
  }

  private canReachVictim(z: ActiveZombie, civ: ActiveCivilian): boolean {
    if (civ.hp <= 0 || civ.deadTimer > 0 || civ.rescuedTimer > 0 ||
        z.hp <= 0 || (z.frozenUntil ?? 0) > this.elapsedTotal ||
        z.ragdollTimer > 0 || z.isLeapingAirborne) return false;
    return this.clearStrikePath(z, civ);
  }

  private clearStrikePath(z: ZombieState, civ: { x: number; z: number }): boolean {
    const reach = z.archetype === 'brute' ? 1.95 : 1.65;
    if ((civ.x-z.x)**2 + (civ.z-z.z)**2 > reach*reach) return false;
    const floor = this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0);
    if (floor < -.04 || Math.abs(floor-z.y) > .85) return false;
    return !findSegmentObstruction(z.x, z.y+1, z.z, civ.x, floor+1, civ.z, (x,y,sz) => {
      const wall = this.worldEnv.queryBuildingAt(x, sz, .09, y);
      return !!wall && wall.roofY > y;
    }, .25);
  }

  /** A quiet world can still have a carrier. Mark a real, living pedestrian
   * and keep that person simulated until rescue, death or transformation. */
  private updateCarrierRisk(): void {
    if (this.difficulty === 'apocalypse') return;
    const now = this.elapsedTotal;
    if (this.carrier) {
      const { person, turnsAt } = this.carrier;
      if (person.hp <= 0 || person.deadTimer > 0 || person.rescuedTimer > 0 ||
          !this.civilians.includes(person)) {
        this.carrier = undefined;
        return;
      }
      if (now >= turnsAt) {
        this.convertCivilianToZombie(person);
        this.carrier = undefined;
        return;
      }
      const y = this.worldEnv.getGroundHeightAt(person.x, person.z, 0);
      const hero = this.playerPos;
      if (!this.floor && !this.currentInterior &&
          isCivilianWithinRescueRange(person.x, y, person.z, hero.x, hero.y, hero.z, 7) &&
          !findSegmentObstruction(hero.x, hero.y+1, hero.z, person.x, y+1, person.z,
            (x, height, z) => !!this.worldEnv.queryBuildingAt(x, z, .1, height), .35)) {
        this.completeCivilianRescue(person);
        this.carrier = undefined;
      }
      return;
    }

    if (this.distantZombies.length || this.zombies.some(z => z.hp > 0)) {
      this.nextCarrierCheck = undefined;
      return;
    }
    const rules = OUTBREAK_RULES[this.difficulty];
    this.nextCarrierCheck ??= now + rules.exposureSeconds * (1 + Math.random() * .5);
    if (now < this.nextCarrierCheck || this.floor || this.currentInterior) return;
    this.nextCarrierCheck = now + 3;
    const candidates = this.civilians.filter(person => {
      if (person.isPolice || person.deadTimer > 0 || person.rescuedTimer > 0 || person.hp <= 0) return false;
      const d = Math.hypot(this.playerPos.x-person.x, this.playerPos.z-person.z);
      return d >= 15 && d <= 95;
    });
    if (!candidates.length) return;
    const person = candidates[Math.floor(Math.random() * candidates.length)];
    this.nextCarrierCheck = undefined;
    this.carrier = { person, turnsAt: now + rules.warningSeconds };
    this.callbacks.onAnnouncement('CARRIER DETECTED', 'Reach the marked civilian within 7 m to stop the infection.');
  }

  private convertCivilianToZombie(civ: ActiveCivilian, attacker?: ActiveZombie): void {
    if (this.apocalypse || (!attacker && this.carrier?.person !== civ)) return;
    const idx = this.civilians.indexOf(civ);
    if (idx < 0 || civ.rescuedTimer > 0 || civ.deadTimer > 0 || civ.hp <= 0 || (attacker && attacker.hp <= 0)) return;
    const standY = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
    const cx = civ.x;
    const cz = civ.z;
    const yaw = civ.heading;
    for (const zom of this.zombies) {
      if (zom.biteTargetId === civ.id) zom.biteTargetId = null;
    }
    // Keep the victim's identity, stance and position through the change.
    const role = attacker?.role ?? 'lone_prowler';
    const hordeId = attacker?.hordeId ?? nearestHordeSite(cx, cz).id;
    const distant = !this.withinZombieRange(cx, cz);
    this.spawnZombie(role, hordeId, { x: cx, y: standY, z: cz, yaw }, civ.id, distant);
    this.releaseCivilianRig(civ.rig);
    this.civilians.splice(idx, 1);
    if (distant) return;

    this.spawnBloodBurst(new THREE.Vector3(cx, standY + 1.1, cz), 22);
    this.spawnShockwaveRing(new THREE.Vector3(cx, standY + 0.12, cz), 0x991b1b, 3.8, 0.36);
    const distP = Math.hypot(cx - this.playerPos.x, cz - this.playerPos.z);
    if (distP < 65) {
      soundFX.playZombieAggroSnarl(distP);
    }

    // Nearby sidewalk pedestrians panic when they witness an infection turn!
    for (const nearby of this.civilians) {
      if (nearby.deadTimer > 0 || nearby.rescuedTimer > 0 || nearby.isPolice) continue;
      if (Math.hypot(nearby.x - cx, nearby.z - cz) < 22) {
        nearby.panicTimer = Math.max(nearby.panicTimer, 5.5);
        nearby.endangered = true;
        nearby.pauseTimer = 0;
      }
    }
  }

  private killCivilianByVehicle(civ: ActiveCivilian, v: WorldVehicle): void {
    if (civ.deadTimer > 0) return;
    const groundY = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
    const speed = Math.hypot(v.body.velocity.x, v.body.velocity.z);
    civ.deadTimer = 4.8;
    civ.deadY = groundY;
    civ.deadVx = v.body.velocity.x * 0.68 + (Math.random() - 0.5) * 2.5;
    civ.deadVz = v.body.velocity.z * 0.68 + (Math.random() - 0.5) * 2.5;
    civ.deadVy = 4.6 + Math.min(7.5, speed * 0.28);
    civ.endangered = false;
    civ.panicTimer = 0;
    civ.rescuedTimer = 0;
    civ.rig.beaconMesh.visible = false;
    v.brakeHoldTimer = Math.max(v.brakeHoldTimer ?? 0, 0.55);

    this.spawnBloodBurst(new THREE.Vector3(civ.x, groundY + 0.95, civ.z), 28);
    const bloodPool = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 14),
      new THREE.MeshBasicMaterial({
        color: 0x6b0b0b,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    bloodPool.rotation.x = -Math.PI / 2;
    bloodPool.position.set(civ.x, groundY + 0.04, civ.z);
    this.scene.add(bloodPool);
    this.vfxList.push({
      mesh: bloodPool,
      age: 0,
      lifetime: 5.5,
      fadeOpacity: true,
    });

    // Trigger panic among bystanders watching a car strike a pedestrian
    for (const other of this.civilians) {
      if (other === civ || other.deadTimer > 0 || other.isPolice) continue;
      if (Math.hypot(other.x - civ.x, other.z - civ.z) < 20) {
        other.panicTimer = Math.max(other.panicTimer, 5.0);
        other.endangered = true;
        other.pauseTimer = 0;
      }
    }
  }

  private applyZombieKnockback(
    z: ActiveZombie,
    knockback: { x: number; y: number; z: number },
    ragdollSeconds = 0.52,
  ): void {
    z.vx = knockback.x;
    z.vy = knockback.y;
    z.vz = knockback.z;
    z.ragdollTimer = Math.max(z.ragdollTimer, ragdollSeconds);
    z.clawTimer = 0;
    z.clawStrikePending = false;
    z.biteTargetId = null;
    z.isLeapingAirborne = false;

    const hSpd = Math.hypot(knockback.x, knockback.z);
    if (hSpd > 1.2) {
      z.facingYaw = Math.atan2(-knockback.x, -knockback.z);
      z.rig.root.rotation.y = z.facingYaw;
    }
    z.ragdollElapsed = 0;
    z.ragdollBounceDone = false;
    z.ragdollSettled = false;
    z.ragdollGroundedTimer = 0;
    z.cleanPunchFlight = false;
    z.ragdollPitch = 0;
    z.ragdollRoll = 0;
    z.ragdollPitchRate = computeImpactFlipRate(hSpd, z.id, z.hp <= 0);
    const sign = z.id % 2 === 0 ? 1 : -1;
    z.ragdollRollRate = z.hp <= 0 && hSpd > 40 ? sign * (1.8 + (z.id % 3) * 0.5) : sign * 0.85;
  }

  private applyZombieRagdollPivot(z: ActiveZombie, groundFloor: number, collapse: number): void {
    const pitch = z.ragdollPitch ?? 0;
    const roll = z.ragdollRoll ?? 0;
    if (Math.abs(pitch) < 0.005 && Math.abs(roll) < 0.005) {
      z.rig.bodyPivot.quaternion.identity();
      z.rig.bodyPivot.position.set(0, 0, 0);
      return;
    }
    const comY = z.archetype === 'brute' ? 1.08 : 0.92;
    this.tmpRagdollEuler.set(pitch, 0, roll, 'XYZ');
    this.tmpRagdollQuat.setFromEuler(this.tmpRagdollEuler);
    this.tmpRagdollVec.set(0, comY, 0).applyQuaternion(this.tmpRagdollQuat);
    const groundSupport = THREE.MathUtils.clamp(1 - Math.max(0, z.y - groundFloor) / 0.65, 0, 1);
    const horizontalness = 1 - Math.abs(Math.cos(pitch));
    const floorDrop = Math.max(groundSupport, collapse * 0.65) * horizontalness * (comY - 0.16);
    z.rig.bodyPivot.quaternion.copy(this.tmpRagdollQuat);
    z.rig.bodyPivot.position.set(
      -this.tmpRagdollVec.x,
      comY - this.tmpRagdollVec.y - floorDrop,
      -this.tmpRagdollVec.z,
    );
  }

  private stepZombieRagdollMotion(
    z: ActiveZombie,
    dt: number,
  ): { nextFloor: number; collapse: number } {
    z.ragdollElapsed = (z.ragdollElapsed ?? 0) + dt;
    z.ragdollTimer = Math.max(0, z.ragdollTimer - dt);
    z.vy -= ZOMBIE_FLIGHT_GRAVITY * dt;

    const nx = z.x + z.vx * dt;
    const nz = z.z + z.vz * dt;
    const wallStep = this.worldEnv.resolveCharacterWallStep(z.x, z.z, nx, nz, 0.48, z.y);
    const carStep = resolveCharacterVsVehicles(wallStep.x, z.y, wallStep.z, 0.45, this.vehicles);
    const finalWall = carStep.hit
      ? this.worldEnv.resolveCharacterWallStep(z.x, z.z, carStep.x, carStep.z, 0.48, z.y)
      : wallStep;
    z.x = finalWall.x;
    z.z = finalWall.z;
    if (finalWall.hitWall || carStep.hit) {
      if (!z.cleanPunchFlight && Math.hypot(z.vx, z.vz) > 14) {
        this.spawnSparkBurst(new THREE.Vector3(z.x, z.y + 1.0, z.z), 0xcbd5e1, 10);
        if (z.hp <= 0) this.spawnBloodBurst(new THREE.Vector3(z.x, z.y + 1.0, z.z), 8);
      }
      z.vx *= -0.18;
      z.vz *= -0.18;
      z.ragdollPitchRate = (z.ragdollPitchRate ?? 0) * 0.35;
      if (z.hp <= 0) {
        z.deathFlightTimer = Math.min(z.deathFlightTimer ?? 0, 0.9);
      }
    }

    z.y += z.vy * dt;
    const nextFloor = Math.max(0, this.worldEnv.getGroundHeightAt(z.x, z.z, 0));

    if (z.y <= nextFloor) {
      if (z.isLeapingAirborne) {
        z.y = nextFloor;
        z.isLeapingAirborne = false;
        z.ragdollTimer = 0;
        z.getUpTimer = 0.26;
        z.moveVx = z.vx * 0.10;
        z.moveVz = z.vz * 0.10;
        z.vx = z.vy = z.vz = 0;
        z.currentMoveRatio = 0.06;
        return { nextFloor, collapse: 0 };
      }
      if (z.vy < -6.5 && !z.ragdollBounceDone) {
        z.ragdollBounceDone = true;
        z.y = nextFloor + 0.08;
        z.vy = Math.min(8.4, -z.vy * 0.34);
        z.vx *= 0.62;
        z.vz *= 0.62;
        z.ragdollPitchRate = (z.ragdollPitchRate ?? 0) * 0.48;
        z.ragdollRollRate = (z.ragdollRollRate ?? 0) * 0.35;
        if (!z.cleanPunchFlight) {
          this.spawnSparkBurst(new THREE.Vector3(z.x, nextFloor + 0.2, z.z), 0x94a3b8, 9);
          if (z.hp <= 0) this.spawnBloodBurst(new THREE.Vector3(z.x, nextFloor + 0.25, z.z), 10);
        }
      } else {
        z.y = nextFloor;
        z.vy = 0;
        const skid = Math.exp(-4.4 * dt);
        z.vx *= skid;
        z.vz *= skid;
        z.moveVx = 0;
        z.moveVz = 0;
        z.isLeapingAirborne = false;
        z.ragdollGroundedTimer = (z.ragdollGroundedTimer ?? 0) + dt;
        const curPitch = z.ragdollPitch ?? 0;
        if (z.hp > 0 && z.ragdollTimer < 0.28) {
          z.ragdollPitch = THREE.MathUtils.lerp(curPitch, 0, Math.min(1, dt * 13));
          z.ragdollRoll = THREE.MathUtils.lerp(z.ragdollRoll ?? 0, 0, Math.min(1, dt * 13));
        } else {
          const flatTarget = resolveNearestFlatPitch(curPitch);
          z.ragdollPitch = THREE.MathUtils.lerp(curPitch, flatTarget, Math.min(1, dt * 14));
          z.ragdollRoll = THREE.MathUtils.lerp(z.ragdollRoll ?? 0, 0, Math.min(1, dt * 10));
        }
        if (z.hp <= 0 && !z.ragdollSettled) {
          z.ragdollSettled = true;
          z.deathFlightTimer = Math.min(z.deathFlightTimer ?? 0, 1.05);
        }
      }
    } else {
      z.ragdollPitchRate = (z.ragdollPitchRate ?? 0) * Math.exp(-0.35 * dt);
      z.ragdollRollRate = (z.ragdollRollRate ?? 0) * Math.exp(-0.45 * dt);
      z.ragdollPitch = (z.ragdollPitch ?? 0) + (z.ragdollPitchRate ?? 0) * dt;
      z.ragdollRoll = (z.ragdollRoll ?? 0) + (z.ragdollRollRate ?? 0) * dt;
    }

    const rawCollapse = THREE.MathUtils.clamp((z.ragdollGroundedTimer ?? 0) / 0.22, 0, 1);
    const collapse =
      z.hp > 0 && z.ragdollTimer < 0.28
        ? rawCollapse * (z.ragdollTimer / 0.28)
        : rawCollapse;
    return { nextFloor, collapse };
  }

  private knockZombieBack(
    z: ActiveZombie,
    knockback: { x: number; y: number; z: number },
    ragdollSeconds = 0.85,
  ): void {
    if (z.hp <= 0) return;
    this.applyZombieKnockback(z, knockback, ragdollSeconds);
  }

  private damageZombie(
    z: ActiveZombie,
    amount: number,
    knockback: THREE.Vector3,
    lightning = false,
    suppressDeathVfx = false,
  ): void {
    if (z.hp <= 0) return;
    z.hp = Math.max(0, z.hp - amount);
    if (Math.abs(z.hp) < z.maxHp * 0.000001) z.hp = 0;
    const isHardLaunch = z.hp <= 0 && knockback.lengthSq() > 49;
    this.applyZombieKnockback(z, knockback, isHardLaunch ? 4.5 : 0.52);
    if (z.hp > 0) {
      z.hitFlinchTimer = 0.26;
      z.hitFlinchSide = (z.id + Math.floor(this.elapsedTotal * 17)) % 2 === 0 ? 1 : -1;
    }
    if (suppressDeathVfx) {
      z.cleanPunchFlight = true;
    }
    if (isHardLaunch) {
      z.deathFlightTimer = Math.max(z.deathFlightTimer ?? 0, 4.5);
    }
    if (lightning) {
      z.burnTimer = Math.max(z.burnTimer, z.hp <= 0 ? 1.15 : 0.85);
      this.spawnZombieFire(z);
    }

    if (z.hp <= 0) {
      z.rig.hpBarGroup.visible = false;
    } else {
      z.rig.hpBarGroup.visible = true;
      const pct = Math.max(0.01, z.hp / z.maxHp);
      z.rig.hpBarFill.scale.x = pct;
      z.rig.hpBarFill.position.x = -(1 - pct) * 0.42;
    }

    if (z.hp <= 0) {
      this.vitals = registerZombieKill(this.vitals, z.archetype);
      soundFX.playZombieDeath(
        Math.hypot(
          this.playerPos.x - z.x,
          this.playerPos.y - z.y,
          this.playerPos.z - z.z,
        ),
        z.archetype === 'brute',
      );
      if (!suppressDeathVfx) {
        this.spawnSparkBurst(
          new THREE.Vector3(z.x, z.y + 1.1, z.z),
          lightning ? 0xffb02e : 0xb91c1c,
          12,
        );
      }

      // Give the marked survivor priority when a crowd surrounds the same attacker.
      let saved: ActiveCivilian | undefined;
      for (const civ of this.civilians) {
        if (civ.rescuedTimer > 0 || !civ.endangered || civ.deadTimer > 0 || civ.hp <= 0) continue;
        const tracked = this.dispatch.tracking(civ.id);
        if (Math.hypot(civ.x - z.x, civ.z - z.z) >= (tracked ? 28 : 22)) continue;
        if (tracked) {
          saved = civ;
          break;
        }
        saved ??= civ;
      }
      if (saved) this.completeCivilianRescue(saved);
    }
  }

  private completeCivilianRescue(civ: ActiveCivilian): void {
    civ.endangered = false;
    civ.rescuedTimer = 4.5;
    this.dispatch.rescued(civ.id);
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
    _colorHex: number,
    lifetime = 0.22,
  ): void {
    // All legacy arcs now route through the gritty forked-bolt renderer
    this.lightning.strike(start, end, {
      thickness: THREE.MathUtils.clamp(lifetime * 3.2, 0.6, 1.6),
      lifetime: Math.max(0.24, lifetime + 0.06),
      branches: 2,
      restrikes: 1,
      scorchRadius: end.y < 1.0 ? 1.1 : 0,
    });
  }

  private spawnShockwaveRing(
    center: THREE.Vector3,
    colorHex: number,
    targetRadius: number,
    lifetime: number,
    normalDir?: THREE.Vector3,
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
    if (normalDir && normalDir.lengthSq() > 0.001) {
      ring.position.copy(center);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normalDir.clone().normalize());
    } else {
      ring.position.set(center.x, Math.max(0.18, center.y), center.z);
    }
    this.scene.add(ring);
    this.vfxList.push({
      mesh: ring,
      age: 0,
      lifetime,
      expandRate: targetRadius / lifetime,
      fadeOpacity: true,
    });
  }

  /** Spawns a 3-talon crimson/steel claw-rake arc in front of an attacking zombie. */
  private spawnClawSlashArc(
    zombiePos: THREE.Vector3,
    yaw: number,
    variant: number,
  ): void {
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const center = zombiePos
      .clone()
      .addScaledVector(fwd, 0.92)
      .add(new THREE.Vector3(0, 1.28, 0));

    const segVerts: number[] = [];
    const steps = 7;
    const tilt = variant === 0 ? -0.72 : variant === 1 ? 0.22 : -0.95;
    const dirSign = variant === 1 ? -1 : 1;

    for (let claw = -1; claw <= 1; claw++) {
      const offset = claw * 0.085;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps - 0.5;
        const t1 = (s + 1) / steps - 0.5;
        for (const t of [t0, t1]) {
          const arcFwd = Math.cos(t * 2.1) * 0.34;
          const arcLat = t * 0.78 * dirSign + offset * 0.4;
          const arcY = t * tilt * 0.68 + offset;
          const px = center.x + fwd.x * arcFwd + right.x * arcLat;
          const py = center.y + arcY;
          const pz = center.z + fwd.z * arcFwd + right.z * arcLat;
          segVerts.push(px, py, pz);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(segVerts, 3));
    const slash = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: 0xdc2626,
        transparent: true,
        opacity: 0.92,
      }),
    );
    this.scene.add(slash);
    this.vfxList.push({
      mesh: slash,
      age: 0,
      lifetime: 0.2,
      fadeOpacity: true,
    });
  }

  private ensureSparkTexture(): THREE.CanvasTexture | null {
    if (this.sparkTexture) return this.sparkTexture;
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext?.('2d');
    if (!ctx) return null;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.14, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.82)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.sparkTexture = new THREE.CanvasTexture(c);
    this.sparkTexture.colorSpace = THREE.SRGBColorSpace;
    return this.sparkTexture;
  }

  /** Keep a material reference for each transient shader. Releasing the last
   * live spark, ring or tracer would otherwise evict its program mid-drive. */
  private queueEncounterMaterials(): void {
    // Include the empty pressure-wave mesh in shader preparation before the first strike.
    this.punchEffect.mesh.visible = true;
    if (!this.effectTemplates.children.length) {
      const map = this.ensureSparkTexture();
      // Match the instance-color shader variant used by BuildingFloor. Keep
      // one reference so changing floors doesn't evict the compiled programs.
      const template = roomFinishes([], { cx: 0, cz: 0, halfWidth: 1, halfDepth: 1, bays: 1 });
      for (const material of [template, new THREE.MeshBasicMaterial()]) {
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 1);
        mesh.setColorAt(0, new THREE.Color(0xffffff));
        mesh.receiveShadow = true;
        this.effectTemplates.add(mesh);
      }
      this.effectTemplates.add(
        new THREE.Mesh(new THREE.RingGeometry(0.5, 1, 3),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true })),
        new THREE.LineSegments(new THREE.BufferGeometry(),
          new THREE.LineBasicMaterial({ transparent: true })),
        new THREE.Points(new THREE.BufferGeometry(),
          new THREE.PointsMaterial({ map, alphaTest: 0.02, transparent: true, toneMapped: false })),
        new THREE.Points(new THREE.BufferGeometry(),
          new THREE.PointsMaterial({ map, alphaTest: 0.02, transparent: true })),
      );
    }
    this.openingAdditions.push(this.effectTemplates);
    // Include equipment and clothing on actors outside the initial frustum.
    const seen = new Set<THREE.Material>();
    const addMaterial = (object: THREE.Object3D) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = Array.isArray(object.material) ? object.material[0] : object.material;
      if (seen.has(material)) return;
      seen.add(material);
      this.openingAdditions.push(object);
    };
    for (const actor of this.civilians) actor.rig.root.traverse(addMaterial);
    for (const rig of this.civilianRigPool) rig.root.traverse(addMaterial);
    for (const actor of this.zombies) actor.rig.root.traverse(addMaterial);
    const armor = this.vehicles.find(vehicle => vehicle.vehicleKind === 'swat_apc')?.trafficLod;
    armor?.full.traverse(addMaterial);
    armor?.distant.traverse(addMaterial);
    for (const child of this.scene.children) {
      if (child.userData.prepareOnLoad) addMaterial(child);
    }
  }

  private spawnSparkBurst(center: THREE.Vector3, colorHex: number, count: number): void {
    this.ensureSparkTexture();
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
        map: this.sparkTexture,
        alphaTest: 0.02,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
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

  private spawnBloodBurst(center: THREE.Vector3, count = 20): void {
    this.spawnSparkBurst(center, 0x8f0b14, Math.min(8, Math.ceil(count * 0.3)));
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = center.x + (Math.random() - 0.5) * 0.9;
      positions[i * 3 + 1] = center.y + (Math.random() - 0.5) * 0.8;
      positions[i * 3 + 2] = center.z + (Math.random() - 0.5) * 0.9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0x990f18,
        size: 0.34,
        map: this.sparkTexture ?? undefined,
        alphaTest: 0.02,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    this.scene.add(pts);
    this.vfxList.push({
      mesh: pts,
      age: 0,
      lifetime: 0.55,
      fadeOpacity: true,
      gravity: 16,
      velocity: new THREE.Vector3((Math.random() - 0.5) * 3.5, 4.2, (Math.random() - 0.5) * 3.5),
    });
  }

  private getFlameTexture(): THREE.CanvasTexture {
    if (this.flameTexture) return this.flameTexture;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < 7; i++) {
      const x = 42 + Math.random() * 44;
      const baseY = 224 + Math.random() * 16;
      const height = 90 + Math.random() * 140;
      const width = 17 + Math.random() * 27;
      const grad = ctx.createLinearGradient(0, baseY, 0, baseY - height);
      grad.addColorStop(0, 'rgba(255,180,24,0.95)');
      grad.addColorStop(0.3, 'rgba(255,76,8,0.82)');
      grad.addColorStop(0.78, 'rgba(168,18,4,0.42)');
      grad.addColorStop(1, 'rgba(24,8,8,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x - width, baseY);
      ctx.bezierCurveTo(
        x - width * 1.5,
        baseY - height * 0.24,
        x - width * 0.3,
        baseY - height * 0.62,
        x + (Math.random() - 0.5) * width,
        baseY - height,
      );
      ctx.bezierCurveTo(
        x + width * 0.18,
        baseY - height * 0.56,
        x + width * 1.25,
        baseY - height * 0.25,
        x + width,
        baseY,
      );
      ctx.closePath();
      ctx.fill();
    }
    const core = ctx.createRadialGradient(64, 210, 2, 64, 210, 46);
    core.addColorStop(0, 'rgba(255,255,210,1)');
    core.addColorStop(0.25, 'rgba(255,220,70,0.95)');
    core.addColorStop(1, 'rgba(255,90,0,0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 150, 128, 106);
    this.flameTexture = new THREE.CanvasTexture(c);
    this.flameTexture.colorSpace = THREE.SRGBColorSpace;
    return this.flameTexture;
  }

  private spawnZombieFire(z: ActiveZombie): void {
    const map = this.getFlameTexture();
    const blastCenter = new THREE.Vector3(z.x, z.y + 1.05, z.z);
    const fireball = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 14, 10),
      new THREE.MeshBasicMaterial({
        color: 0xff7a12,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    fireball.position.copy(blastCenter);
    this.scene.add(fireball);
    this.vfxList.push({
      mesh: fireball,
      age: 0,
      lifetime: 0.22,
      expandRate: 8.5,
      fadeOpacity: true,
    });

    const heatRing = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.48, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffc54a,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    heatRing.position.copy(blastCenter);
    heatRing.rotation.x = -Math.PI / 2;
    this.scene.add(heatRing);
    this.vfxList.push({
      mesh: heatRing,
      age: 0,
      lifetime: 0.42,
      expandRate: 5.5,
      fadeOpacity: true,
      spin: new THREE.Vector3(0, 0, 1.4),
    });
    this.spawnSparkBurst(blastCenter, 0xffa21a, 22);

    const count = 6;
    for (let i = 0; i < count; i++) {
      const material = new THREE.SpriteMaterial({
        map,
        transparent: true,
        depthWrite: false,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const flame = new THREE.Sprite(material);
      const offset = new THREE.Vector3(
        (Math.random() - 0.5) * 0.58,
        0.18 + Math.random() * 1.25,
        (Math.random() - 0.5) * 0.58,
      );
      flame.position.set(z.x, z.y, z.z).add(offset);
      const w = 0.46 + Math.random() * 0.58;
      flame.scale.set(w, w * (1.7 + Math.random() * 0.55), 1);
      this.scene.add(flame);
      this.vfxList.push({
        mesh: flame,
        age: 0,
        lifetime: 1.0 + Math.random() * 0.5,
        fadeOpacity: true,
        trackZombie: z,
        trackOffset: offset,
        baseScale: flame.scale.clone(),
        flickerSeed: Math.random() * Math.PI * 2,
      });
    }
  }

  private setZombieBurn(rig: RealZombieRig, strength: number): void {
    rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const burned = mats.map((mat) => {
        if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
        let unique = mat;
        if (strength <= 0 && !mat.userData.apexBurnMat) return mat;
        if (!mat.userData.apexBurnMat) {
          unique = mat.clone();
          unique.userData.apexBurnMat = true;
          unique.userData.apexBaseColor = mat.color.getHex();
          unique.userData.apexBaseEmissive = mat.emissive.getHex();
          unique.userData.apexBaseEmissiveIntensity = mat.emissiveIntensity;
        }
        const baseColor = new THREE.Color(unique.userData.apexBaseColor ?? 0xffffff);
        const baseEmissive = new THREE.Color(unique.userData.apexBaseEmissive ?? 0);
        unique.color.copy(baseColor).lerp(new THREE.Color(0x150904), strength * 0.86);
        unique.emissive.copy(baseEmissive).lerp(new THREE.Color(0xff3500), strength);
        unique.emissiveIntensity = THREE.MathUtils.lerp(
          unique.userData.apexBaseEmissiveIntensity ?? 0,
          2.8,
          strength,
        );
        return unique;
      });
      obj.material = Array.isArray(obj.material) ? burned : burned[0];
    });
  }

  private isMovingAtBoostSpeed(): boolean {
    if (this.drivingVehicle || this.isSlamming) return false;
    if (this.isFlying) return this.playerVel.lengthSq() > 60 ** 2;
    const { x, z } = this.playerVel;
    return x * x + z * z > (JOG_SPEED * 2) ** 2;
  }

  private animate = (frameTime = performance.now()): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    if ((!this.glbs && !this.loadReadyEmitted) ||
        document.hidden || this.webglContextLost ||
        (this.paused && !this.awaitingReadyRender)) {
      this.clock.getDelta();
      return;
    }
    if (this.frameCapMs > 0) {
      // 60 fps cap on high-refresh phones & tablets: skip this vsync, keep the loop alive.
      // Use the display timestamp so time in a previous callback cannot
      // cause us to skip an otherwise on-time frame at 60 Hz.
      const elapsed = frameTime - this.lastFrameAt;
      if (elapsed < this.frameCapMs - 1.5) return;
      this.lastFrameAt = frameTime - THREE.MathUtils.clamp(elapsed - this.frameCapMs, 0, this.frameCapMs / 2);
    }
    this.animTick++;

    // Frame-sliced progressive spawn queue with strict per-frame ms budget so heavy building/district tasks never hitch gameplay
    const populating = this.awaitingReadyRender && this.openingPhase === 'population';
    const spawnBatchCap = populating ? 10 : this.qualityProfile.tier === 'low' ? 2 : this.isMobileDevice ? 3 : 5;
    const spawnBudgetMs = populating ? 10 : this.qualityProfile.tier === 'low' ? 1.6 :
      this.isMobileDevice ? 2.2 : 3;
    const spawnStartMs = performance.now();
    for (let s = 0; s < spawnBatchCap && this.pendingSpawnQueue.length > 0; s++) {
      const task = this.pendingSpawnQueue.shift();
      if (task) task();
      if (performance.now() - spawnStartMs >= spawnBudgetMs) break;
    }

    const rawDt = this.clock.getDelta();
    // Continue streaming while the GPU links programs, but don't advance the simulation.
    if (this.openingPhase === 'compiling' || this.openingPhase === 'presenting') return;
    if (this.awaitingReadyRender && this.openingPhase === 'population') return;
    const fast = this.isMovingAtBoostSpeed();
    const dt = this.boostCadence.sample(THREE.MathUtils.clamp(rawDt, .001, .05), fast);
    this.elapsedTotal += dt;
    setWorldShaderTime(this.elapsedTotal);
    setWorldWindStrength(this.isRaining ? 1.85 : 0.72);

    this.updatePlayerAndFlight(dt);
    this.superEffects?.update(dt,this.elapsedTotal);
    if (this.loadReadyEmitted && this.difficulty !== 'apocalypse') {
      this.updateDistantAttacks();
      this.updateCarrierRisk();
      this.worldEnv.damage?.update(this.difficulty, dt, this.zombies, this.distantZombies);
    }
    this.ruins?.update(this.playerPos, this.elapsedTotal);
    if (this.floor) {
      // Street actors cannot target a player behind the exterior shell.
      this.updateCamera(dt);
      this.renderer.shadowMap.needsUpdate = true;
      this.renderFrame(rawDt);
      return;
    }
    // Ambient traffic stays active. Skip fleet recycling during a flyover
    // unless a car is interacting with Apex or a rapid descent is underway.
    const overflight = this.isFlying && fast && this.playerVel.y > -65;
    const aboveTraffic = this.isFlying && this.playerPos.y -
      this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z) > (overflight ? 35 : 95);
    if (aboveTraffic && !this.drivingVehicle && !this.heldVehicle &&
        !this.vehicles.some(v => v.isThrown || v.isHeld || v.exploded || (v.shoveTimer ?? 0) > 0 || (v.hp ?? 100) < 100)) {
      for (const v of this.vehicles) v.mesh.visible = false;
    } else {
      this.physicsWorld.step(1 / 60, dt, this.isMobileDevice ? 2 : 3);
      this.drivingVehicle?.body.velocity.set(this.playerVel.x, 0, this.playerVel.z);
      this.updateVehicles(dt, aboveTraffic);
    }
    this.worldEnv.trafficSignals.update(dt);
    const bgStride = this.qualityProfile.ambientStepStride;
    this.transitDtAccum += dt;
    if (this.animTick % bgStride === 0) {
      this.worldEnv.transitNetwork.update(this.transitDtAccum, this.playerPos.x, this.playerPos.z);
      this.transitDtAccum = 0;
    }
    this.ambientTrafficDtAccum += dt;
    if ((this.animTick + 1) % bgStride === 0) {
      this.worldEnv.ambientTraffic.update(
        this.ambientTrafficDtAccum,
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
      );
      this.ambientTrafficDtAccum = 0;
    }
    this.ambientCrowdDtAccum += dt;
    if (this.animTick % this.qualityProfile.ambientStepStride === 0) {
      this.worldEnv.ambientCrowds.update(
        this.ambientCrowdDtAccum,
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
      );
      this.ambientCrowdDtAccum = 0;
    }
    if (this.qualityProfile.shadowUpdateStride > 1) {
      if (this.animTick % this.qualityProfile.shadowUpdateStride === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.updateCamera(dt);
    this.camera.updateMatrixWorld();
    this.actorProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.actorFrustum.setFromProjectionMatrix(this.actorProjection);
    // No character rig is visible from this height. Keep the simulation
    // clock advancing and resume full rate well before a boosted descent.
    const highAboveCity = aboveTraffic && this.loadReadyEmitted &&
      this.playerPos.y - (districtAt(this.playerPos.x, this.playerPos.z)?.streetY ?? 0) > 260 &&
      !this.zombies.some(z => (z.deathFlightTimer ?? 0) > 0);
    this.streetElapsed += dt;
    if (!highAboveCity || this.streetElapsed >= .06) {
      if (!this.apocalypse) this.updateCivilians(this.streetElapsed);
      this.updateRovingHordesAndZombies(this.streetElapsed);
      this.streetElapsed = 0;
    }
    this.updateFlamingos(dt);
    this.updateVFX(dt);
    this.lightning.update(dt);
    const detail = this.qualityProfile.tier === 'low' ? 0.42 :
      this.qualityProfile.tier === 'medium' ? 0.78 : 1;
    this.cityVisibility.update(this.camera, detail);
    this.updateImportedDistrictVisibility(dt);
    if (this.openingPhase === 'materials') {
      this.openingPhase = 'compiling';
      this.queueEncounterMaterials();
      const target = this.qualityProfile.tier === 'low' ? null : this.composer?.readBuffer ?? null;
      const work = this.openingWork = new AbortController();
      void prepareOpeningView(
        this.renderer, this.scene, this.camera, target, work.signal, this.openingAdditions,
        {
          reduceMaps: this.qualityProfile.tier === 'low' && this.qualityGovernor.getMode() === 'auto',
          awaitingBuildings: () => !this.buildingsPlaced,
        },
      )
        .catch(error => console.warn('Preparing the first view failed. Continuing with normal rendering.', error))
        .finally(() => {
          if (work.signal.aborted) return;
          this.openingAdditions.length = 0;
          this.openingPhase = 'ready';
        });
      return;
    }

    this.worldEnv.waterNormals.offset.x += dt * 0.022;
    this.worldEnv.waterNormals.offset.y += dt * 0.015;
    for (let i = 0; i < this.worldEnv.yachts.length; i++) {
      const y = this.worldEnv.yachts[i];
      y.position.y = -0.22 + Math.sin(this.elapsedTotal * 1.6 + i) * 0.16;
      y.rotation.z = Math.cos(this.elapsedTotal * 1.2 + i) * 0.03;
    }
    // Glide daytime Elevated Skyway Maglev Transit Trains along the Downtown elevated guideways!
    for (const tr of this.worldEnv.skywayTrains) {
      tr.pos += tr.dir * tr.speed * dt;
      if (tr.pos > tr.maxRange) {
        tr.pos = tr.maxRange;
        tr.dir = -1;
      } else if (tr.pos < tr.minRange) {
        tr.pos = tr.minRange;
        tr.dir = 1;
      }
      if (tr.axis === 'z') {
        tr.mesh.position.set(tr.fixedCoord, tr.y, tr.pos);
        tr.mesh.rotation.y = tr.dir > 0 ? 0 : Math.PI;
      } else {
        tr.mesh.position.set(tr.pos, tr.y, tr.fixedCoord);
        tr.mesh.rotation.y = tr.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
    }
    // Cruise & bank 3D Quad-Rotor City Camera / Delivery Drones through the sunlit Downtown canyons!
    for (const dr of this.worldEnv.cityDrones) {
      dr.phase += dr.speed * dt;
      const dx = dr.centerX + Math.cos(dr.phase) * dr.radiusX;
      const dz = dr.centerZ + Math.sin(dr.phase) * dr.radiusZ;
      const vx = -Math.sin(dr.phase) * dr.radiusX;
      const vz = Math.cos(dr.phase) * dr.radiusZ;
      dr.mesh.position.set(dx, dr.baseY + Math.sin(dr.phase * 2.4) * 0.85, dz);
      dr.mesh.rotation.set(0.09, Math.atan2(vx, vz), Math.sin(dr.phase) * 0.14);
      for (const r of dr.rotors) {
        r.rotation.y += dt * 36;
      }
    }
    this.atmoController.stepAdaptation?.(
      dt,
      Boolean(this.currentInterior),
      this.sunLight,
      this.hemiLight,
      this.scene,
      this.renderer,
      this.ambientFillLight,
      this.skyBounceLight,
    );

    // Coastal Leonida Beach Seagulls + startled flap bursts when thunder or detonations sound
    this.seagullScatterTimer = Math.max(0, this.seagullScatterTimer - dt);
    if (this.seagullInst?.visible) {
      const scareBoost = this.seagullScatterTimer > 0 ? 1.9 : 1.0;
      for (let i = 0; i < this.seagulls.length; i++) {
        const g = this.seagulls[i];
        g.angle += g.speed * scareBoost * dt;
        const r = g.radius * (this.seagullScatterTimer > 0 ? 1.35 : 1.0);
        const gx = g.cx + Math.cos(g.angle) * r;
        const gz = g.cz + Math.sin(g.angle) * (r * 1.45);
        const gy =
          g.alt +
          (this.seagullScatterTimer > 0 ? 7.5 : 0) +
          Math.sin(this.elapsedTotal * (this.seagullScatterTimer > 0 ? 8.5 : 3.2) + i) * 0.85;
        this.wildlifeDummy.position.set(gx, gy, gz);
        this.wildlifeDummy.rotation.set(
          Math.sin(this.elapsedTotal * 6 + i) * 0.14,
          -g.angle + Math.PI * 0.5,
          Math.sin(this.elapsedTotal * 7.5 + i) * 0.25,
        );
        this.wildlifeDummy.scale.setScalar(1 + (i % 3) * 0.15);
        this.wildlifeDummy.updateMatrix();
        this.seagullInst.setMatrixAt(i, this.wildlifeDummy.matrix);
      }
      this.seagullInst.instanceMatrix.needsUpdate = true;
    }

    // Dusk/Night sodium moth halos near player
    if (this.mothPoints) {
      this.mothPoints.visible = !this.apocalypse && !this.isRaining && this.atmoMode !== 'noon' && !this.currentInterior;
      if (this.mothPoints.visible) {
        this.mothPoints.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        this.mothPoints.rotation.y += dt * 0.45;
      }
    }

    // Distant VCPD siren echo only when player has active 2+ star Wanted pursuit
    this.sirenCooldown -= dt;
    if (this.sirenCooldown <= 0) {
      this.sirenCooldown = 24 + Math.random() * 18;
      if (this.wantedLevel >= 2) {
        soundFX.playDistantSirenEcho();
      }
    }

    this.renderFrame(rawDt);
  };

  private renderFrame(rawDt: number): void {
    if (!this.awaitingReadyRender || this.loadReadyEmitted) {
      this.drawScene();
      this.emitTelemetryIfDue(rawDt);
      return;
    }
    this.presentOpeningFrame();
  }

  private presentOpeningFrame(): void {
    const restore = primeActorShadows(this.scene);
    this.renderer.shadowMap.needsUpdate = true;
    try {
      this.drawScene();
    } finally {
      restore();
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.openingPhase = 'presenting';
    const work = this.openingWork = new AbortController();
    void waitForFirstDraw(this.renderer.getContext() as WebGL2RenderingContext, work.signal)
      .finally(() => {
        if (work.signal.aborted) return;
        this.clock.getDelta();
        this.openingPhase = 'ready';
        this.awaitingReadyRender = false;
        this.loadReadyEmitted = true;
        this.reportLoadProgress(1, 'LEONIDA READY', true);
      });
  }

  private drawScene(): void {
    const useComposer = Boolean(this.composer) && this.qualityProfile.tier !== 'low';
    if (useComposer && this.composer) {
      if (this.colorGradePass?.uniforms?.['uSunScreen']) {
        const sunDir = this.atmoController.sunDirection;
        this.camera.getWorldDirection(this.tmpCamFwdVec);
        const facingSun = this.tmpCamFwdVec.dot(sunDir);
        const indoorDamp = this.currentInterior ? 0.0 : 1.0;
        const weatherScale = this.isRaining ? 0.22 : this.atmoMode === 'night' ? 0.34 : 1.0;
        const visWeight =
          THREE.MathUtils.smoothstep(facingSun, 0.06, 0.78) * indoorDamp * weatherScale;
        if (visWeight > 0.002) {
          this.tmpSunProjVec
            .copy(this.camera.position)
            .addScaledVector(sunDir, 2000)
            .project(this.camera);
          this.colorGradePass.uniforms['uSunScreen'].value.set(
            this.tmpSunProjVec.x * 0.5 + 0.5,
            this.tmpSunProjVec.y * 0.5 + 0.5,
            visWeight,
          );
          const glowCol = this.colorGradePass.uniforms['uSunGlowColor']?.value as THREE.Color | undefined;
          if (glowCol) {
            if (this.atmoMode === 'night') glowCol.setRGB(0.62, 0.78, 1.0);
            else if (this.atmoMode === 'noon') glowCol.setRGB(1.0, 0.95, 0.84);
            else glowCol.setRGB(1.0, 0.78, 0.52);
          }
        } else {
          this.colorGradePass.uniforms['uSunScreen'].value.z = 0.0;
        }
      }
      this.composer.render();
    } else {
      renderDirectScene(this.renderer, this.scene, this.camera);
    }
  }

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

  private openNearbyDoors(): void {
    const { x, y, z } = this.playerPos;
    for (let gx = Math.floor((x-3.4)/32); gx <= Math.floor((x+3.4)/32); gx++) {
      for (let gz = Math.floor((z-3.4)/32); gz <= Math.floor((z+3.4)/32); gz++) {
        const props = this.destructibleGrid.get(((gx+2048)<<12) ^ (gz+2048));
        if (!props) continue;
        for (const prop of props) {
          if (prop.broken || y > prop.collider.roofY + .6) continue;
          if (prop.kind !== 'glass_door' && prop.kind !== 'door' && prop.kind !== 'rollup_door') continue;
          if ((prop.x-x)**2 + (prop.z-z)**2 >= 11.5) continue;
          prop.broken = true;
          prop.collider.disabled = true;
          prop.hideInstance();
        }
      }
    }
  }

  private updatePlayerAndFlight(dt: number): void {
    if (this.grenades.length || this.blasts.length) this.updateGrenades(dt);
    this.primaryCooldown = Math.max(0, this.primaryCooldown - dt);
    this.slamCooldown = Math.max(0, this.slamCooldown - dt);

    this.vitals = regeneratePlayerVitals(this.vitals, dt, 10);

    if (
      (this.mouseDown || this.mobileFiring) &&
      !this.heldVehicle &&
      (!this.drivingVehicle || this.drivingVehicle === this.bearcat) &&
      this.primaryCooldown <= 0
    ) {
      this.fireChainLightning();
    }

    const groundH = Math.max(0, this.worldEnv.getGroundHeightAt(this.playerPos.x, this.playerPos.z, this.playerPos.y));
    const space = this.floor?.grid ?? this.worldEnv;
    this.currentInterior = this.floor?.zone ?? this.worldEnv.queryInteriorAt(
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z,
    );
    const oceanProximity = THREE.MathUtils.clamp((this.playerPos.x - 140) / 340, 0, 1);
    soundFX.updateAmbientEnvironment({
      isIndoors: Boolean(this.currentInterior),
      interiorTheme: this.currentInterior?.theme ?? null,
      isRaining: this.isRaining,
      isFlying: this.isFlying,
      altitude: Math.max(0, this.playerPos.y - groundH),
      oceanProximity,
      speed: Math.hypot(this.playerVel.x, this.playerVel.z),
    });

    const groundedNow = this.isPlayerGrounded();
    this.airTimeSec = groundedNow ? 0 : this.airTimeSec + dt;
    if (this.keys.has('Space') || this.mobileAscend > 0) {
      this.spaceHoldTime += dt;
    } else {
      this.spaceHoldTime = 0;
    }

    // Automatically swing open walk-in doors (storefronts, hotel lobbies, clubs, banks, hospitals) on approach.
    if (!this.floor) this.openNearbyDoors();

    let moveForward = -this.mobileMove.y;
    let moveRight = this.mobileMove.x;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveForward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveRight -= 1;

    const len = Math.hypot(moveForward, moveRight);
    if (len > 1 && !this.drivingVehicle) {
      moveForward /= len;
      moveRight /= len;
    }

    const boostRequested =
      this.isBoosting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const isMoving = Math.abs(moveForward) > 0.04 || Math.abs(moveRight) > 0.04;

    if (this.drivingVehicle) {
      this.updateDrivenVehicleControls(dt, moveForward, moveRight, boostRequested);
      const v = this.drivingVehicle;
      if (!v) return;
      if (v === this.bearcat && this.turret) {
        this.turret.update(this.camera,dt);
        this.powers?.advance(dt,this.groundHit,this.mobileFiring || this.mouseDown);
      }
      this.updateSunShadowTarget();
      if (this.wantedLevel > 0) {
        this.updateWantedHeatState(dt);
      }
      return;
    }

    if (this.leap.phase) {
      const climb = this.keys.has('ArrowUp') || this.mobileAscend > 0;
      const forward = Math.hypot(moveForward,moveRight) > .25 && !climb;
      const heading = this.camYaw + Math.PI - (isMoving ? Math.atan2(moveRight,moveForward) : 0);
      this.leap.step(this.worldEnv, this.playerPos, this.playerVel, dt, heading, forward, climb);
      this.playerYaw = this.leap.yaw;
      this.wasGrounded = this.leap.phase === 'roof';
      this.powers?.advance(dt,this.groundHit);
      const run = this.leap.running;
      this.animateApexRig(dt, run, run, run ? this.playerVel.x : 0, run ? this.playerVel.z : 0);
      this.updateSunShadowTarget();
      this.heroKeyLight.position.copy(this.playerPos).y += 3;
      return;
    }

    if (this.superMotion?.advanceLaunch(dt)) this.takeOff();
    const rush = this.powers?.speed ?? 0;
    const sprintSpeed = this.character === 'mason' ? 7 : this.superEffects ? 72 : BOOST_SPEED;
    const runSpeed = this.punch.airborne ? 0 : this.powers?.move ? JOG_SPEED : rush || (boostRequested ? sprintSpeed : JOG_SPEED);
    const braking = (this.powers || this.superMotion) && Math.hypot(this.playerVel.x, this.playerVel.z) > BOOST_SPEED;
    if (!this.isSlamming) {
      if (this.isFlying) {
        let vertical = this.mobileAscend;
        if (this.keys.has('Space')) vertical++;
        if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) vertical--;
        const { x, y, z } = this.playerPos;
        const speed = flightSpeed(y, Math.hypot(x, z), boostRequested);
        flightStep(this.playerVel, this.flightDelta, dt, this.camYaw, this.camPitch,
          moveForward, moveRight, vertical, speed, boostRequested);
      } else {
        const camFwdX = -Math.sin(this.camYaw);
        const camFwdZ = -Math.cos(this.camYaw);
        const camRightX = Math.cos(this.camYaw);
        const camRightZ = -Math.sin(this.camYaw);
        const next = approachPlanarVelocity(
          this.playerVel,
          {
            x: (camFwdX * moveForward + camRightX * moveRight) * runSpeed,
            z: (camFwdZ * moveForward + camRightZ * moveRight) * runSpeed,
          },
          rush || (this.superEffects && boostRequested) ? 310 : boostRequested ? 48 : 12.5,
          rush || braking || this.punch.airborne ? 560 : Math.max(17, Math.hypot(this.playerVel.x, this.playerVel.z) * 5),
          dt,
        );
        this.playerVel.x = next.x;
        this.playerVel.z = next.z;

        this.playerVel.y -= 34 * dt;
      }
    }

    this.carImpactAudioCooldown = Math.max(0, this.carImpactAudioCooldown - dt);

    const motion = this.flightDelta;
    if (this.frenzyDive) {
      this.playerVel.y = Math.max(-105,this.playerVel.y-105*dt);
      this.playerVel.x *= Math.exp(-2.5*dt);
      this.playerVel.z *= Math.exp(-2.5*dt);
    }
    if (!this.isFlying || this.isSlamming) motion.copy(this.playerVel).multiplyScalar(dt);
    if (this.punch.airborne && !this.isFlying) {
      const step = this.punch.stepDistance(dt);
      motion.x += Math.sin(this.playerYaw)*step;
      motion.z += Math.cos(this.playerYaw)*step;
    }
    if (this.powers?.slicing && groundedNow && moveForward >= 0) {
      const {age,dash,move} = this.powers;
      const step = swordTravel(age+dt,dash,move==='Flurry') - swordTravel(age,dash,move==='Flurry');
      motion.x += Math.sin(this.playerYaw) * step;
      motion.z += Math.cos(this.playerYaw) * step;
    }
    if (groundedNow && (this.powers?.move === 'Claws' || this.powers?.move === 'Frenzy')) {
      const {age,move,hand,dash} = this.powers;
      const next = feralPose(age+dt,move==='Frenzy',dash);
      const current = feralPose(age,move==='Frenzy',dash);
      const step = next.travel-current.travel, cut = .25*hand*(next.weave-current.weave);
      const sin = Math.sin(this.playerYaw), cos = Math.cos(this.playerYaw);
      motion.x += sin*step + cos*cut;
      motion.z += cos*step - sin*cut;
    }
    if (groundedNow && (this.powers?.move === 'Saber' || this.powers?.move === 'Blitz')) {
      const {age,move,hand} = this.powers;
      const next = footballPose(age+dt,move==='Blitz');
      const current = footballPose(age,move==='Blitz');
      const step = next.travel-current.travel, cut = hand*(next.cut-current.cut);
      const sin = Math.sin(this.playerYaw), cos = Math.cos(this.playerYaw);
      motion.x += sin*step + cos*cut;
      motion.z += cos*step - sin*cut;
    }
    const nextX = THREE.MathUtils.clamp(
      this.playerPos.x + motion.x,
      -WORLD_BOUNDS.clampExtent,
      WORLD_BOUNDS.clampExtent,
    );
    const nextZ = THREE.MathUtils.clamp(
      this.playerPos.z + motion.z,
      -WORLD_BOUNDS.clampExtent,
      WORLD_BOUNDS.clampExtent,
    );
    let nextY = Math.min(WORLD_BOUNDS.maxAltitude, this.playerPos.y + motion.y);

    const camFwdMoveX = -Math.sin(this.camYaw);
    const camFwdMoveZ = -Math.cos(this.camYaw);
    const camRightMoveX = Math.cos(this.camYaw);
    const camRightMoveZ = -Math.sin(this.camYaw);
    const rawWishX = camFwdMoveX * moveForward + camRightMoveX * moveRight;
    const rawWishZ = camFwdMoveZ * moveForward + camRightMoveZ * moveRight;
    const wishMag = Math.hypot(rawWishX, rawWishZ);
    const wishDirX = wishMag > 0.02 ? rawWishX / wishMag : 0;
    const wishDirZ = wishMag > 0.02 ? rawWishZ / wishMag : 0;
    const wishSpeed = this.isFlying
      ? Math.hypot(this.playerVel.x, this.playerVel.z)
      : wishMag * runSpeed;

    const playerRadius = 0.42;
    const plowing = !this.floor && !this.heldVehicle && this.liftPhase === 'none' &&
      canPlow(this.character,this.isFlying,this.playerVel.length());
    if (plowing) this.flightStart.copy(this.playerPos);
    const totalMoveDist = Math.hypot(nextX - this.playerPos.x, nextZ - this.playerPos.z);
    const subSteps = Math.max(1, Math.ceil(totalMoveDist / 0.52));
    const strideX = (nextX - this.playerPos.x) / subSteps;
    const strideZ = (nextZ - this.playerPos.z) / subSteps;
    const highFlight = this.isFlying && Math.min(this.playerPos.y,nextY) >
      this.worldEnv.getGroundHeightAt(this.playerPos.x,this.playerPos.z,this.playerPos.y) + 35;
    const cars = this.floor || highFlight ? this.flightVehicles : this.vehicles;
    this.flightVehicles.length = 0;
    if (highFlight) {
      for (const v of this.vehicles) {
        if (v.body.position.y >= Math.min(this.playerPos.y, nextY) - 10) cars.push(v);
      }
    }
    const subDt = dt / subSteps;
    let curX = this.playerPos.x;
    let curZ = this.playerPos.z;
    let vehicleRoofSupport: number | null = null;
    let wallRoofSupport: number | null = null;

    for (let s = 1; s <= subSteps; s++) {
      // Start from the resolved point. Reapplying the blocked distance every
      // substep can push a boosted player around a corner or through a wall.
      const candX = curX + strideX;
      const candZ = curZ + strideZ;
      const footY = this.isFlying ? THREE.MathUtils.lerp(this.playerPos.y, nextY, (s-1)/subSteps)
        : this.playerPos.y;
      if (!this.floor && !highFlight) {
        this.promoteNearbyParkedVehiclesForApex(candX, footY, candZ,
          plowing ? .85 : playerRadius + .14,plowing);
      }

      const carRes = plowing ? null : resolveCharacterVsVehicles(
        candX,
        footY,
        candZ,
        playerRadius,
        cars,
        wishDirX,
        wishDirZ,
      );
      if (carRes && carRes.roofSupportY !== null) {
        vehicleRoofSupport =
          vehicleRoofSupport === null ? carRes.roofSupportY : Math.max(vehicleRoofSupport, carRes.roofSupportY);
      }
      if (carRes?.hit) {
        this.handleApexVehicleContact(carRes.hit, wishDirX, wishDirZ, wishSpeed,
          boostRequested || !!rush, subDt);
      }

      const wallRes = space.resolveCharacterWallStep(
        curX,
        curZ,
        carRes?.x ?? candX,
        carRes?.z ?? candZ,
        playerRadius,
        footY,
      );
      curX = wallRes.x;
      curZ = wallRes.z;
      if (wallRes.roofSupportY !== null) {
        wallRoofSupport =
          wallRoofSupport === null ? wallRes.roofSupportY : Math.max(wallRoofSupport, wallRes.roofSupportY);
      }
      if (wallRes.hitWall) {
        const intoWall = this.playerVel.x * wallRes.normalX + this.playerVel.z * wallRes.normalZ;
        if (intoWall < 0) {
          this.playerVel.x -= wallRes.normalX * intoWall;
          this.playerVel.z -= wallRes.normalZ * intoWall;
        }
      }
    }

    // Final guarantee against being wedged into a car after sliding off an adjacent wall
    const postCar = plowing ? null : resolveCharacterVsVehicles(curX, this.playerPos.y, curZ, playerRadius, cars);
    if (postCar?.hit) {
      const postWall = this.worldEnv.resolveCharacterWallStep(
        curX,
        curZ,
        postCar.x,
        postCar.z,
        playerRadius,
        this.playerPos.y,
      );
      curX = postWall.x;
      curZ = postWall.z;
    }

    const travelX = (curX - this.playerPos.x) / dt;
    const travelZ = (curZ - this.playerPos.z) / dt;
    this.playerPos.x = curX;
    this.playerPos.z = curZ;

    let supportFloor = this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z);
    if (wallRoofSupport !== null) supportFloor = Math.max(supportFloor, wallRoofSupport);
    if (vehicleRoofSupport !== null) supportFloor = Math.max(supportFloor, vehicleRoofSupport);

    // Always retain walkable elevated slab/stair/mezzanine support even when brushing against a taller wall or railing!
    const slabSupport = space.querySupportFloorAt(
      this.playerPos.x,
      this.playerPos.z,
      playerRadius,
      this.playerPos.y,
    );
    if (slabSupport !== null) {
      supportFloor = Math.max(supportFloor, slabSupport);
    }

    // Indoor ceiling / overpass soffit head-bump check so jumping inside a 4.5m room never snags upper floors!
    if (this.floor && nextY > this.floor.zone.ceilY - 1.94) {
      nextY = this.floor.zone.ceilY - 1.94;
      this.playerVel.y = 0;
    } else if (!this.floor && this.playerVel.y > 0) {
      const ceilHit = this.worldEnv.queryBuildingAt(this.playerPos.x, this.playerPos.z, 0.35, nextY);
      if (
        ceilHit &&
        ceilHit.minY !== undefined &&
        this.playerPos.y + 1.72 < ceilHit.minY &&
        nextY + 1.72 >= ceilHit.minY
      ) {
        nextY = ceilHit.minY - 1.74;
        this.playerVel.y = 0;
      }
    }

    const skim = this.isFlying && !this.isSlamming &&
      skimInFlight(Math.hypot(this.playerVel.x, this.playerVel.z), this.camPitch, moveForward,
        this.mobileAscend < 0 || this.keys.has('KeyC') || this.keys.has('ControlLeft'));
    if (skim && nextY <= supportFloor + .85) {
      // Ease off the deck without a touchdown, camera reset or landing effect.
      nextY = Math.max(supportFloor, nextY, Math.min(supportFloor + .85, this.playerPos.y + dt * 5));
      this.playerVel.y = Math.max(0, this.playerVel.y);
    } else if (nextY <= supportFloor) {
      const impactSpeed = Math.abs(this.playerVel.y);
      nextY = supportFloor;
      if (this.isSlamming || (impactSpeed > 95 && !this.isFlying)) {
        this.playerPos.y = supportFloor;
        this.executeMeteorImpact(impactSpeed);
      } else if (!this.wasGrounded && impactSpeed > 3.5) {
        // Athletic knee-flexion shock absorption when landing on pavement or a rooftop
        this.landingTimer = 0.24;
        this.landingImpact = THREE.MathUtils.clamp(impactSpeed / 26, 0.25, 1.0);
        if (impactSpeed > 4.8) {
          soundFX.playFootstep(this.getGroundSurfaceAt(this.playerPos.x, this.playerPos.z), true, true);
        }
        if (
          this.isFlying &&
          this.keys.has('Space') === false &&
          this.mobileAscend <= 0 &&
          this.playerVel.y < -1.2
        ) {
          this.isFlying = false;
        }
      } else if (
        this.isFlying &&
        this.playerVel.y < -0.8 &&
        !this.keys.has('Space') &&
        this.mobileAscend <= 0
      ) {
        // Smooth rooftop/street touchdown when descending without holding Ascend (prevents horizontal pavement skating!)
        this.isFlying = false;
        this.landingTimer = 0.18;
        this.landingImpact = 0.35;
      }
      this.playerVel.y = Math.max(0, this.playerVel.y);
    } else if (
      this.wasGrounded &&
      !this.isFlying &&
      nextY > supportFloor &&
      nextY - supportFloor <= 0.34 &&
      this.playerVel.y <= 0.2
    ) {
      // Smooth sidewalk curb & building threshold foot-step planting (no sudden snap!)
      nextY = THREE.MathUtils.lerp(nextY, supportFloor, Math.min(1, dt * 18));
    }
    this.playerPos.y = nextY;
    if (plowing) this.resolveFlightHits(cars);
    this.wasGrounded = this.isPlayerGrounded();
    this.landingTimer = Math.max(0, this.landingTimer - dt);
    if (this.wantedLevel > 0) {
      this.updateWantedHeatState(dt);
    }

    const liftLocked = this.liftPhase === 'reach' || this.liftPhase === 'press';
    if (this.powers?.move === 'MG' || (this.superEffects && !this.punch.active &&
          Math.max(this.heatUntil,this.freezeUntil) > this.elapsedTotal)) {
      this.playerYaw = this.camYaw + Math.PI;
    } else if (liftLocked || this.powers?.move || (this.punch.active && this.punch.phase < 0.48)) {
      // Hold the facing direction through the lift or strike.
    } else if (this.heldVehicle || this.mouseDown) {
      const aimYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
      this.smoothRotatePlayerYaw(aimYaw, dt * 18);
    } else if (Math.hypot(this.playerVel.x, this.playerVel.z) > 0.2) {
      const moveYaw = Math.atan2(this.playerVel.x, this.playerVel.z);
      this.smoothRotatePlayerYaw(moveYaw, dt * 12);
    }

    if (this.powers?.advance(dt, this.groundHit, this.mouseDown || this.mobileFiring)) {
      soundFX.playTechnique('Breath',true);
    }
    // The sword choreography supplies its own footwork during a lunge.
    const lunging = this.powers?.slicing || this.powers?.move === 'Breath' || this.powers?.move === 'Saber' || this.powers?.move === 'Blitz' ||
      this.powers?.move === 'Claws' || this.powers?.move === 'Frenzy' || (this.punch.airborne && !this.isFlying);
    this.animateApexRig(dt, isMoving, boostRequested || !!rush, lunging ? 0 : travelX, lunging ? 0 : travelZ);

    this.updateSunShadowTarget();
    // Position character fill light between camera and APEX so hero & nearby enemies stay 100% clear from every angle!
    this.heroKeyLight.position.set(
      this.playerPos.x + Math.sin(this.camYaw) * 2.4,
      this.playerPos.y + 2.45,
      this.playerPos.z + Math.cos(this.camYaw) * 2.4,
    );

    if (this.heldVehicle || this.liftPhase !== 'none') {
      this.updateOneHandCarLift(dt);
    }
  }

  /** Apply impact to the targets after the city has constrained the flight path. */
  private resolveFlightHits(cars: readonly WorldVehicle[]) {
    const a = this.flightStart, b = this.playerPos;
    const dx = b.x-a.x, dz = b.z-a.z;
    const horizontal = Math.hypot(dx,dz);
    if (horizontal<.001 && Math.abs(a.y-b.y)<.001) return;
    const fx = horizontal>.001 ? dx/horizontal : Math.sin(this.playerYaw);
    const fz = horizontal>.001 ? dz/horizontal : Math.cos(this.playerYaw);
    const speed = Math.min(launchSpeed('superman'),Math.max(32,this.playerVel.length()));
    const point = this.flightHit;
    let hits = 0;
    for (const v of cars) {
      if (v.isHeld || v.exploded || v.playerDriven || v.isThrown ||
          (this.struckVehicles.get(v) ?? 0)>this.elapsedTotal) continue;
      const {position:p,quaternion:q} = v.body;
      if (Math.abs(p.x-a.x)>Math.abs(dx)+11 || Math.abs(p.z-a.z)>Math.abs(dz)+11) continue;
      const {halfW,halfH,halfL} = getVehicleHalfExtents(v);
      const vx = 2*(q.x*q.z+q.w*q.y), vz = 1-2*(q.x*q.x+q.y*q.y);
      const len = Math.hypot(vx,vz);
      const t = flightContact(a,b,p.x,p.y,p.z,halfW,halfH,halfL,len ? vx/len : 0,len ? vz/len : 1);
      if (t<0) continue;
      point.lerpVectors(a,b,t);
      point.y += .86;
      if (findSegmentObstruction(point.x,point.y,point.z,p.x,p.y,p.z,this.blocksStrike,.45)) continue;
      this.struckVehicles.set(v,this.elapsedTotal+.52);
      const side = (p.x-point.x)*fz-(p.z-point.z)*fx > 0 ? 1 : -1;
      const force = speed*THREE.MathUtils.clamp(1620/Math.max(v.body.mass,600),.44,1.06);
      v.body.wakeUp();
      v.body.collisionFilterMask = 1;
      v.body.velocity.set(force*(fx*.69+side*fz*.44),7+.22*force,force*(fz*.69-side*fx*.44));
      v.body.angularVelocity.set(-fz*3.8,side*3.1,fx*3.8);
      v.shoveTimer = 2.6;
      v.turnState = null;
      v.hasDriver = false;
      v.brakeHoldTimer = 3;
      this.spawnSparkBurst(point,0xffb639,this.reduceMotion ? 4 : 16);
      hits++;
    }
    for (const z of this.zombies) {
      if (z.hp<=0) continue;
      const t = flightContact(a,b,z.x,z.y+1,z.z,.5,1,.5);
      if (t<0) continue;
      point.lerpVectors(a,b,t);
      point.y += .86;
      if (!this.clearStrike(point,z)) continue;
      const side = (z.x-point.x)*fz-(z.z-point.z)*fx > 0 ? 1 : -1;
      const direction = new THREE.Vector3(fx+side*.27*fz,.4,fz-side*.27*fx);
      this.damageZombie(z,z.hp,direction.normalize().multiplyScalar(speed),false,true);
      hits++;
    }
    if (!hits) return;
    this.confirmImpact('Flight',hits,true);
    if (this.carImpactAudioCooldown<=0) {
      this.carImpactAudioCooldown = .18;
      soundFX.playSuperPunch(true);
      this.spawnShockwaveRing(b.clone().setY(b.y+.18),0xffcc67,4.8,.26);
      if (!this.reduceMotion) this.cameraShake = Math.max(this.cameraShake,.13);
    }
  }

  /** Turn a parked car into a physics vehicle before resolving the contact. */
  private promoteNearbyParkedVehiclesForApex(
    px: number,
    footY: number,
    pz: number,
    radius: number,
    plowing = false,
  ): void {
    const gx = Math.floor(px / 32);
    const gz = Math.floor(pz / 32);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.parkedAssetGrid.get(((gx + ox + 2048) << 12) ^ (gz + oz + 2048));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const a = bucket[i];
          if (
            a.claimed ||
            (a.category !== 'car' && a.category !== 'truck' && a.category !== 'bus')
          ) {
            continue;
          }
          if (plowing ? footY-.66 > a.y+a.halfH || footY+2.38 < a.y-a.halfH :
              footY >= a.y + a.halfH - .35 || footY + 1.72 <= a.y - a.halfH + .1) continue;
          const dx = px - a.x;
          const dz = pz - a.z;
          if (Math.abs(dx) > a.halfL + radius + 0.6 || Math.abs(dz) > a.halfL + radius + 0.6) {
            continue;
          }
          const fx = Math.sin(a.rotY);
          const fz = Math.cos(a.rotY);
          const localFwd = Math.abs(dx * fx + dz * fz);
          const localSide = Math.abs(dx * fz - dz * fx);
          if (localSide <= a.halfW + radius && localFwd <= a.halfL + radius) {
            this.promoteLiftableAsset(a);
          }
        }
      }
    }
  }

  /**
   * Knocks a vehicle skidding and spinning out of APEX's path with realistic lever-arm yaw torque
   * and mass-scaled momentum (used by sprint/boost/low-flight ramming and direct car punches).
   */
  private knockVehicleWithApexForce(
    hit: VehicleOBBContact,
    travelDirX: number,
    travelDirZ: number,
    impactSpeed: number,
    punchStrength = 1,
  ): void {
    const v = hit.vehicle;
    const inX = -hit.nx;
    const inZ = -hit.nz;
    const massScale = THREE.MathUtils.clamp(1550 / Math.max(600, v.body.mass), 0.38, 1.22);

    // Blend surface-inward normal with APEX's travel direction + slight lateral lane-clearing bias
    let dirX = inX * 0.62 + travelDirX * 0.38;
    let dirZ = inZ * 0.62 + travelDirZ * 0.38;
    const sideCross = travelDirX * (v.body.position.z - this.playerPos.z) - travelDirZ * (v.body.position.x - this.playerPos.x);
    const latSign = sideCross >= 0 ? 1 : -1;
    dirX += -travelDirZ * latSign * 0.28;
    dirZ += travelDirX * latSign * 0.28;
    const dMag = Math.hypot(dirX, dirZ) || 1;
    dirX /= dMag;
    dirZ /= dMag;

    const knockSpeed = THREE.MathUtils.clamp(impactSpeed * 1.15 * massScale, 11.5, 30.0) * punchStrength;
    const hopVelY = THREE.MathUtils.clamp(2.1 + impactSpeed * 0.11, 2.1, 5.6) * massScale * punchStrength;
    const armX = hit.contactX - v.body.position.x;
    const armZ = hit.contactZ - v.body.position.z;
    const yawSpin = THREE.MathUtils.clamp((armZ * dirX - armX * dirZ) * 1.35 * massScale, -5.2, 5.2);

    v.body.wakeUp();
    v.body.collisionFilterMask = 1;
    v.body.velocity.set(dirX * knockSpeed, Math.max(v.body.velocity.y, hopVelY), dirZ * knockSpeed);
    v.body.angularVelocity.set(-dirZ * 0.75 * massScale, yawSpin, dirX * 0.75 * massScale);
    v.shoveTimer = Math.max(v.shoveTimer ?? 0, 2.1);
    v.turnState = null;
    v.hasDriver = false;
    v.brakeHoldTimer = Math.max(v.brakeHoldTimer ?? 0, 2.5);
  }

  /**
   * Handles APEX on-foot / low-flight contact with a vehicle:
   * - Glancing angle (`pushAlign < 0.38`): smoothly glides around the car's rounded bumper/fender.
   * - Walking into car (`pushAlign >= 0.38`): physically pushes and rotates the car out of the way.
   * - Sprinting / boosting / flying into car: knocks the car skidding & spinning out of the way!
   */
  private handleApexVehicleContact(
    hit: VehicleOBBContact,
    wishDirX: number,
    wishDirZ: number,
    wishSpeed: number,
    boostRequested: boolean,
    dt: number,
  ): void {
    const v = hit.vehicle;
    const inX = -hit.nx;
    const inZ = -hit.nz;
    const pushAlign = wishDirX * inX + wishDirZ * inZ;
    const relInSpeed =
      (this.playerVel.x - v.body.velocity.x) * inX + (this.playerVel.z - v.body.velocity.z) * inZ;

    const isKnockRam =
      (boostRequested && pushAlign > 0.25 && (relInSpeed > 7.2 || wishSpeed > 11.5)) ||
      relInSpeed >= 11.0;

    if (isKnockRam) {
      const travelMag = Math.hypot(this.playerVel.x, this.playerVel.z);
      const tX = travelMag > 0.2 ? this.playerVel.x / travelMag : (wishDirX || inX);
      const tZ = travelMag > 0.2 ? this.playerVel.z / travelMag : (wishDirZ || inZ);
      this.knockVehicleWithApexForce(hit, tX, tZ, Math.max(relInSpeed, wishSpeed));
      if (this.carImpactAudioCooldown <= 0) {
        this.carImpactAudioCooldown = 0.28;
        soundFX.playCarStrain();
        this.cameraShake = Math.max(this.cameraShake, 0.18);
      }
      const vDotIn = this.playerVel.x * inX + this.playerVel.z * inZ;
      if (vDotIn > 0) {
        this.playerVel.x -= inX * vDotIn * 0.28;
        this.playerVel.z -= inZ * vDotIn * 0.28;
      }
      return;
    }

    if (pushAlign >= 0.38) {
      // Steady superhero push: slides & pivots the car smoothly across the pavement
      const massScale = THREE.MathUtils.clamp(1550 / Math.max(600, v.body.mass), 0.42, 1.12);
      const pushSpeed = Math.min(5.8, Math.max(2.5, wishSpeed * 0.68) * massScale);
      const armX = hit.contactX - v.body.position.x;
      const armZ = hit.contactZ - v.body.position.z;
      const targetYawVel = THREE.MathUtils.clamp((armZ * inX - armX * inZ) * 0.68 * massScale, -2.2, 2.2);

      v.body.wakeUp();
      v.body.collisionFilterMask = 1;
      const blend = Math.min(1, dt * 15);
      v.body.velocity.x = THREE.MathUtils.lerp(v.body.velocity.x, inX * pushSpeed, blend);
      v.body.velocity.z = THREE.MathUtils.lerp(v.body.velocity.z, inZ * pushSpeed, blend);
      v.body.angularVelocity.y = THREE.MathUtils.lerp(v.body.angularVelocity.y, targetYawVel, blend);
      v.shoveTimer = Math.max(v.shoveTimer ?? 0, 0.48);
      v.turnState = null;
      v.brakeHoldTimer = Math.max(v.brakeHoldTimer ?? 0, 1.2);

      const vDotIn = this.playerVel.x * inX + this.playerVel.z * inZ;
      if (vDotIn > pushSpeed * 0.94) {
        const excess = vDotIn - pushSpeed * 0.94;
        this.playerVel.x -= inX * excess;
        this.playerVel.z -= inZ * excess;
      }
      return;
    }

    // Glancing contact: strip inward velocity only so APEX glides seamlessly around the car!
    const vDotIn = this.playerVel.x * inX + this.playerVel.z * inZ;
    if (vDotIn > 0) {
      this.playerVel.x -= inX * vDotIn;
      this.playerVel.z -= inZ * vDotIn;
    }
  }

  /**
   * Realistic one-handed car lift.
   * reach  -> APEX squares up, crouches and slides his right palm under the car's sill while a
   *           lightning lash drags the car into reach.
   * press  -> leg drive + shoulder rack, then one-arm overhead lockout; the car pivots on the palm.
   * hold   -> car balanced on a single open palm; inertia makes it sway/tilt as he moves.
   * windup -> elbow cocks behind the head before the overhand release.
   */
  /**
   * Texel-snaps the directional sun shadow frustum onto world shadow texels on foot AND while driving.
   */
  private updateSunShadowTarget(): void {
    const sunDir = this.atmoController.sunDirection;
    const zx = sunDir.x;
    const zy = sunDir.y;
    const zz = sunDir.z;
    const rLen = Math.hypot(zz, zx) || 1;
    const rx = zz / rLen;
    const rz = -zx / rLen;
    const ux = zy * rz;
    const uy = zz * rx - zx * rz;
    const uz = -zy * rx;
    const shadowSpan = Math.max(40, this.sunLight.shadow.camera.right);
    const shadowMapW = Math.max(512, this.sunLight.shadow.mapSize.width);
    const shadowTexel = (2 * shadowSpan) / shadowMapW;
    const qx = Math.round((this.playerPos.x * rx + this.playerPos.z * rz) / shadowTexel) * shadowTexel;
    const qy =
      Math.round((this.playerPos.x * ux + this.playerPos.y * uy + this.playerPos.z * uz) / shadowTexel) *
      shadowTexel;
    const qz = this.playerPos.x * zx + this.playerPos.y * zy + this.playerPos.z * zz;
    const snapX = rx * qx + ux * qy + zx * qz;
    const snapY = uy * qy + zy * qz;
    const snapZ = rz * qx + uz * qy + zz * qz;
    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(snapX + zx * 185, snapY + zy * 185, snapZ + zz * 185);
  }

  private updateOneHandCarLift(dt: number): void {
    this.liftTimer += dt;
    const car = this.heldVehicle;

    if (!car) {
      // Follow-through after release (pose only)
      if (this.liftPhase === 'follow' && this.liftTimer >= LIFT_FOLLOW_TIME) {
        this.liftPhase = 'none';
      }
      this.holdTetherLine.visible = false;
      this.throwAimLine.visible = false;
      return;
    }

    const shape = car.body.shapes[0];
    const halfH = shape instanceof CANNON.Box ? shape.halfExtents.y : 0.58;
    const halfW = shape instanceof CANNON.Box ? shape.halfExtents.x : 1.02;
    const halfL = shape instanceof CANNON.Box ? shape.halfExtents.z : 2.25;
    const floorPanY = car.sillOffsetY ?? 0.14;

    const yaw = this.playerYaw;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const charRight = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const palm = this.getRightPalmPosition(new THREE.Vector3());

    const yawQuat = (y: number) => new THREE.Quaternion().setFromAxisAngle(up, y);
    const sidewaysQuat = yawQuat(yaw + Math.PI / 2);
    const alongQuat = yawQuat(yaw);

    const meshPos = new THREE.Vector3();
    const carQuat = new THREE.Quaternion();

    if (this.hero) {
      this.hero.setHandOpen('right', this.liftPhase === 'reach' ? Math.min(1, this.liftTimer / 0.15) : 1);
    }

    if (this.liftPhase === 'reach') {
      const t = Math.min(1, this.liftTimer / LIFT_REACH_TIME);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      // Catch point: car side-on right in front of APEX, near rocker sill meeting his low right palm
      this.liftCatchPos
        .copy(palm)
        .addScaledVector(fwd, halfW * 0.85)
        .addScaledVector(up, -floorPanY);
      const startMeshPos = this.liftCarStart.clone().add(new THREE.Vector3(0, -halfH, 0));
      const dist = startMeshPos.distanceTo(this.liftCatchPos);
      meshPos.lerpVectors(startMeshPos, this.liftCatchPos, e);
      meshPos.y += Math.sin(Math.PI * e) * Math.min(1.4, dist * 0.1);
      carQuat.copy(this.liftCarStartQuat).slerp(sidewaysQuat, e);

      // Crackling gritty lightning lash yanking the chassis into APEX's grip
      this.liftArcTimer -= dt;
      if (!this.superEffects && this.liftArcTimer <= 0) {
        this.liftArcTimer = 0.065;
        this.lightning.strike(palm, meshPos.clone().addScaledVector(up, floorPanY + 0.12), {
          thickness: 0.5,
          lifetime: 0.12,
          branches: 2,
          restrikes: 0,
          impact: false,
        });
      }

      if (t >= 1) {
        this.liftPhase = 'press';
        this.liftTimer = 0;
        this.cameraShake = Math.max(this.cameraShake, 0.25);
        soundFX.playCarStrain();
        soundFX.playThunderclap();
        if (this.isPlayerGrounded()) {
          this.lightning.spawnScorch(this.playerPos, 0.95);
          this.spawnShockwaveRing(this.playerPos.clone(), 0x3355ff, 3.2, 0.3);
        }
      }
    } else if (this.liftPhase === 'press') {
      const t = Math.min(1, this.liftTimer / LIFT_PRESS_TIME);
      // Grip slides from the near rocker sill to dead-centre under the floor pan as he locks out overhead
      const centreBlend = THREE.MathUtils.smoothstep(t, 0.12, 0.86);
      const rotBlend = THREE.MathUtils.smoothstep(t, 0.42, 1.0);
      carQuat.copy(sidewaysQuat).slerp(alongQuat, rotBlend);
      meshPos
        .copy(palm)
        .add(new THREE.Vector3(0, -floorPanY, 0).applyQuaternion(carQuat))
        .addScaledVector(fwd, (1 - centreBlend) * (halfW * 0.85));
      const settle = Math.min(1, this.liftTimer / 0.08);
      if (settle < 1) meshPos.lerp(this.liftCatchPos, 1 - settle);

      if (t >= 1) {
        this.liftPhase = 'hold';
        this.liftTimer = 0;
      }
    } else {
      // hold / windup: car balanced on APEX's single open right palm with realistic inertial sway
      const accelFwd = -(this.playerVel.x * fwd.x + this.playerVel.z * fwd.z);
      const accelSide = -(this.playerVel.x * charRight.x + this.playerVel.z * charRight.z);
      const k = 38;
      const c = 7.5;
      const targetTiltF = THREE.MathUtils.clamp(accelFwd * 0.004, -0.12, 0.12);
      const targetTiltS = THREE.MathUtils.clamp(accelSide * 0.004, -0.1, 0.1);
      this.liftSwayVel.x += (k * (targetTiltF - this.liftSway.x) - c * this.liftSwayVel.x) * dt;
      this.liftSwayVel.y += (k * (targetTiltS - this.liftSway.y) - c * this.liftSwayVel.y) * dt;
      this.liftSway.x += this.liftSwayVel.x * dt;
      this.liftSway.y += this.liftSwayVel.y * dt;
      const tremble = Math.sin(this.elapsedTotal * 23) * 0.004 + Math.sin(this.elapsedTotal * 7.3) * 0.01;

      const windupTilt =
        this.liftPhase === 'windup'
          ? -0.18 * THREE.MathUtils.smoothstep(this.liftTimer / LIFT_WINDUP_TIME, 0, 1)
          : 0;
      const tilt = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          this.liftSway.x - this.camPitch * 0.12 + windupTilt + tremble,
          0,
          this.liftSway.y + tremble * 0.6,
          'XYZ',
        ),
      );
      carQuat.copy(alongQuat).multiply(tilt);
      // Floor pan (local y = floorPanY) rests flush on APEX's open palm
      meshPos.copy(palm).add(new THREE.Vector3(0, -floorPanY, 0).applyQuaternion(carQuat));

      const bodyCenter = meshPos.clone().add(new THREE.Vector3(0, halfH, 0).applyQuaternion(carQuat));
      if (this.liftPhase === 'windup' && this.liftTimer >= LIFT_WINDUP_TIME) {
        car.body.position.set(bodyCenter.x, bodyCenter.y, bodyCenter.z);
        car.body.quaternion.set(carQuat.x, carQuat.y, carQuat.z, carQuat.w);
        this.throwHeldVehicle();
        return;
      }

      // Menacing high-voltage arcs crawling across the underside of the chassis from APEX's palm
      this.liftArcTimer -= dt;
      if (!this.superEffects && this.liftArcTimer <= 0) {
        this.liftArcTimer = 0.09 + Math.random() * 0.15;
        const contact = palm
          .clone()
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * Math.min(2.4, halfW * 1.5),
              0.08 + Math.random() * 0.16,
              (Math.random() - 0.5) * Math.min(7.5, halfL * 1.35),
            ).applyQuaternion(carQuat),
          );
        this.lightning.strike(palm, contact, {
          thickness: 0.32,
          lifetime: 0.11,
          branches: 1,
          restrikes: 0,
          impact: false,
        });
      }
    }

    const bodyPos = meshPos.clone().add(new THREE.Vector3(0, halfH, 0).applyQuaternion(carQuat));
    car.body.position.set(bodyPos.x, bodyPos.y, bodyPos.z);
    car.body.velocity.set(0, 0, 0);
    car.body.angularVelocity.set(0, 0, 0);
    car.body.quaternion.set(carQuat.x, carQuat.y, carQuat.z, carQuat.w);
    car.mesh.position.copy(meshPos);
    car.mesh.quaternion.copy(carQuat);

    this.holdTetherLine.visible = false;
    const showAim = this.liftPhase === 'hold' || this.liftPhase === 'windup';
    this.throwAimLine.visible = showAim;
    if (showAim) {
      const velocity = this.throwVelocity();
      const aAttr = this.throwAimLine.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < aAttr.count; i++) {
        const stepT = i * 0.045;
        const px = bodyPos.x + velocity.x * stepT;
        const py = bodyPos.y + velocity.y * stepT - 0.5 * 24 * stepT * stepT;
        const pz = bodyPos.z + velocity.z * stepT;
        aAttr.setXYZ(i, px, Math.max(0.2, py), pz);
      }
      aAttr.needsUpdate = true;
    }
  }

  private getGroundSupportHeight(x: number, z: number): number {
    if (this.floor) return this.floor.zone.floorY;
    return this.worldEnv.getGroundHeightAt(x, z, this.playerPos.y);
  }

  private isPlayerGrounded(): boolean {
    const slabY = (this.floor?.grid ?? this.worldEnv).querySupportFloorAt(
      this.playerPos.x,
      this.playerPos.z,
      0.42,
      this.playerPos.y,
    );
    const baseGround = this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z);
    const floor = slabY !== null ? Math.max(baseGround, slabY) : baseGround;
    return this.playerVel.y <= 0.2 && Math.abs(this.playerPos.y - floor) < 0.085;
  }

  private smoothRotatePlayerYaw(targetYaw: number, rate: number): void {
    let diff = targetYaw - this.playerYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turn = diff * (1 - Math.exp(-rate));
    this.playerYaw += THREE.MathUtils.clamp(turn, -rate, rate);
  }

  private animateApexRig(
    dt: number, isMoving: boolean, boosting: boolean,
    travelX = this.playerVel.x, travelZ = this.playerVel.z,
  ): void {
    if (!this.hero) return;
    const gait = this.heroGait ??= new ApexGait(this.hero);
    const contact = this.punch.advance(dt);
    const connected = contact && this.resolvePunch();
    const strike = this.punch.active ? samplePunch(this.punch.phase) : undefined;
    if (connected) {
      this.punchFovKick = this.reduceMotion ? 0 : 4.2;
      this.cameraShake = Math.max(this.cameraShake, 0.15);
    }
    this.hero.root.position.copy(this.playerPos);
    this.hero.root.rotation.y = this.playerYaw;
    this.hero.contactShadow.visible = this.isPlayerGrounded();

    this.castAnimTimer = Math.max(0, this.castAnimTimer - dt);

    const totalSpeed = this.playerVel.length();
    const motion = this.superMotion;
    motion?.begin(dt,this.isFlying,totalSpeed,this.heatUntil>this.elapsedTotal,this.freezeUntil>this.elapsedTotal);
    const horizSpeed = this.isFlying
      ? Math.hypot(this.playerVel.x, this.playerVel.z)
      : Math.min(BOOST_SPEED, Math.hypot(travelX, travelZ));
    const b = this.hero.bones;

    // Natural human head-tracking toward camera aim reticle!
    const aimYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
    let relHeadYaw = aimYaw - this.playerYaw;
    while (relHeadYaw > Math.PI) relHeadYaw -= Math.PI * 2;
    while (relHeadYaw < -Math.PI) relHeadYaw += Math.PI * 2;
    // Relax gaze when orbiting past the face instead of snapping across the angle seam.
    const attention = 1 - THREE.MathUtils.smoothstep(Math.abs(relHeadYaw), 1.7, Math.PI);
    const look = THREE.MathUtils.clamp(relHeadYaw * 0.65, -0.52, 0.52) * attention;
    this.gazeYaw = THREE.MathUtils.damp(this.gazeYaw, look, 12, dt);
    this.gazePitch = THREE.MathUtils.damp(this.gazePitch,
      THREE.MathUtils.clamp(this.camPitch * 0.45, -0.36, 0.4), 12, dt);
    relHeadYaw = this.gazeYaw;
    const relHeadPitch = this.gazePitch;

    // Smoothly blend from poised hover -> angled aerodynamic cruise -> horizontal Mach Superman flight!
    const aeroCruiseTarget =
      this.isFlying && !this.heldVehicle
        ? motion ? THREE.MathUtils.smoothstep(totalSpeed, 6, 51) * .83 +
          THREE.MathUtils.smoothstep(totalSpeed, 55, 126) * .17
        : THREE.MathUtils.smoothstep(totalSpeed, 22, 52) * 0.72 +
          THREE.MathUtils.smoothstep(totalSpeed, 55, 125) * 0.28
        : 0.0;
    this.machPoseBlend = THREE.MathUtils.damp(this.machPoseBlend, aeroCruiseTarget, 7, dt);
    const m = this.machPoseBlend;

    // Smooth banking roll when turning in flight or sprinting sharply
    let yawDelta = this.playerYaw - this.prevPlayerYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    this.prevPlayerYaw = this.playerYaw;
    const turnRate = -yawDelta / Math.max(0.001, dt);
    const targetBank = this.isFlying
      ? THREE.MathUtils.clamp(turnRate * 0.15 * Math.min(1, 0.35 + totalSpeed / 28), -0.58, 0.58)
      : THREE.MathUtils.clamp(turnRate * 0.045 * Math.min(1, horizSpeed / 14), -0.16, 0.16);
    this.bankRoll = THREE.MathUtils.damp(this.bankRoll, targetBank, 8.5, dt);

    const applyPivotPitchAndBank = (pitchRad: number, bankRad: number): void => {
      this.heroPivotPitch = pitchRad;
      // Compose R_z(bank) * R_x(pitch) via pooled quaternions so banking at 90° horizontal Mach flight
      // rolls APEX's shoulders cleanly around his forward flight vector (zero Euler 'XYZ' compass yaw, zero GC!)
      this.tmpPitchQuat.setFromAxisAngle(this.tmpAxisX, pitchRad);
      this.tmpBankQuat.setFromAxisAngle(this.tmpAxisZ, bankRad);
      this.hero!.modelPivot.quaternion.copy(this.tmpBankQuat).multiply(this.tmpPitchQuat);
    };
    const prevPivotPitch = this.heroPivotPitch;
    if (this.isFlying || this.isSlamming) {
      this.heroAirborneBlend = 1;
      this.prevHorizSpeed = Math.min(BOOST_SPEED, horizSpeed);
    }

    if (this.isSlamming) {
      // Aggressive downward fist-first Meteor Slam dive posture!
      this.machPoseBlend = 0;
      const slamPitch = THREE.MathUtils.lerp(prevPivotPitch, 0.48, Math.min(1, dt * 12));
      applyPivotPitchAndBank(slamPitch, 0);
      this.hero.modelPivot.position.set(0, 0, 0);
      poseCalibratedBone(b.hips, 0, 0, 0);
      poseCalibratedBone(b.spine, 0.36, 0, -0.18);
      poseCalibratedBone(b.head, 0.25);
      poseCalibratedBone(b.rightArm, -2.55, 0.22);
      poseCalibratedBone(b.rightForeArm, -0.18);
      poseCalibratedBone(b.leftArm, 0.45, -0.35);
      poseCalibratedBone(b.leftForeArm, -0.85);
      poseCalibratedBone(b.leftUpLeg, -0.78);
      poseCalibratedBone(b.leftLeg, 1.15);
      poseCalibratedBone(b.leftFoot, 0.24);
      poseCalibratedBone(b.rightUpLeg, -0.32);
      poseCalibratedBone(b.rightLeg, 0.65);
      poseCalibratedBone(b.rightFoot, 0.22);
    } else if (this.isFlying) {
      // Natural weightless levitation sway + 3D climb/dive trajectory alignment -> horizontal Mach Superman!
      const t = this.elapsedTotal;
      const breath = Math.sin(t * 2.1);
      const drift = Math.sin(t * 1.35 + 0.9);

      const climbAngle =
        totalSpeed > 3.5
          ? Math.asin(THREE.MathUtils.clamp(this.playerVel.y / totalSpeed, -0.96, 0.96))
          : 0;
      const cruiseRatio = THREE.MathUtils.clamp(horizSpeed / 48, 0, 1);
      // Couple climb/dive pitch smoothly into both low-speed hover/cruise and full horizontal flight
      const hoverLean =
        THREE.MathUtils.lerp(0.05 + breath * 0.02, 0.56, cruiseRatio) -
        climbAngle * THREE.MathUtils.lerp(0.28, 0.65, cruiseRatio);
      const supermanPitch = Math.PI * 0.5 - climbAngle;
      const targetLean = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(hoverLean, supermanPitch, m) -
          (motion ? .32*motion.brake*(1-m) : 0),
        -0.55,
        Math.PI * 0.88,
      );

      const appliedPitch = THREE.MathUtils.lerp(
        prevPivotPitch,
        targetLean,
        Math.min(1, dt * 8.5),
      );
      const appliedBank = this.bankRoll + drift * 0.022 * (1 - m);
      applyPivotPitchAndBank(appliedPitch, appliedBank);

      // Rotate smoothly around APEX's chest center-of-mass (y = 1.1m) instead of his ankles!
      const hoverBob = (breath * 0.06 + drift * 0.024) * (1 - m * 0.82);
      const turb = m * Math.sin(t * 34) * 0.006;
      this.tmpComVec.set(0, 1.1, 0).applyQuaternion(this.hero.modelPivot.quaternion);
      this.hero.modelPivot.position.set(
        -this.tmpComVec.x,
        1.1 - this.tmpComVec.y + hoverBob + turb,
        -this.tmpComVec.z,
      );

      // Reset hips & toes so stale ground-sprint/punch twists never freeze onto APEX mid-flight!
      poseCalibratedBone(
        b.hips,
        THREE.MathUtils.lerp(0.02, 0, m),
        this.bankRoll * 0.08 * (1 - m),
        0,
      );

      // Spine, Chest, Clavicles & Head: Natural breathing & bank-coupled gaze in hover -> aerodynamic Mach posture!
      poseCalibratedBone(
        b.spineLower,
        THREE.MathUtils.lerp(0.02 + breath * 0.012, -0.04, m),
        this.bankRoll * 0.14 * (1 - m),
        relHeadYaw * 0.12 * (1 - m),
      );
      poseCalibratedBone(
        b.spine,
        THREE.MathUtils.lerp(0.04 + breath * 0.022, -0.06, m),
        (drift * 0.02 + this.bankRoll * 0.20) * (1 - m),
        relHeadYaw * 0.22 * (1 - m),
      );
      poseCalibratedBone(
        b.chest,
        THREE.MathUtils.lerp(0.02 + breath * 0.018, -0.04, m),
        this.bankRoll * 0.16 * (1 - m),
        relHeadYaw * 0.16 * (1 - m),
      );
      const hoverClav = Math.max(0, breath) * 0.03 * (1 - m);
      poseCalibratedBone(b.leftShoulder, 0, -hoverClav, -0.06 * m);
      poseCalibratedBone(b.rightShoulder, 0, hoverClav, -0.08 * m);

      // Head always looks cleanly forward along the flight trajectory (compensating body pitch!)
      const headPitchComp = -THREE.MathUtils.clamp(appliedPitch * 0.72, -0.35, 1.16);
      poseCalibratedBone(
        b.neck,
        THREE.MathUtils.lerp(-hoverLean * 0.18, -0.34, m),
        this.bankRoll * 0.12 * (1 - m),
        THREE.MathUtils.lerp(relHeadYaw * 0.25, relHeadYaw * 0.10, m),
      );
      poseCalibratedBone(
        b.head,
        THREE.MathUtils.lerp(relHeadPitch * 0.85 + headPitchComp * 0.55, -1.08 + relHeadPitch * 0.35, m),
        this.bankRoll * 0.08 * (1 - m),
        THREE.MathUtils.lerp(relHeadYaw * 0.65, relHeadYaw * 0.25, m),
      );

      // Legs & Boots: Poised asymmetric superhero levitation (left knee raised, toes pointed) -> streamlined straight legs in Mach!
      const legStreamline = THREE.MathUtils.clamp(Math.max(m, cruiseRatio * 0.65), 0, 1);
      poseCalibratedBone(
        b.leftUpLeg,
        THREE.MathUtils.lerp(-0.42 + breath * 0.035, 0.03, legStreamline),
        0.025 * (1 - legStreamline),
      );
      poseCalibratedBone(
        b.leftLeg,
        THREE.MathUtils.lerp(0.68 + drift * 0.04, 0.04, legStreamline),
      );
      poseCalibratedBone(
        b.leftFoot,
        THREE.MathUtils.lerp(0.24, 0.38, legStreamline),
      );
      poseCalibratedBone(b.leftToe, 0);

      poseCalibratedBone(
        b.rightUpLeg,
        THREE.MathUtils.lerp(0.08 - breath * 0.025, 0.03, legStreamline),
        -0.025 * (1 - legStreamline),
      );
      poseCalibratedBone(
        b.rightLeg,
        THREE.MathUtils.lerp(0.20 + breath * 0.025, 0.04, legStreamline),
      );
      poseCalibratedBone(
        b.rightFoot,
        THREE.MathUtils.lerp(0.20, 0.38, legStreamline),
      );
      poseCalibratedBone(b.rightToe, 0);

      // Arms: Sweep smoothly FORWARD (+Z) in a circular sagittal arc from poised hover into heroic Superman flight
      // (Right lead fist extends forward first in fast cruise, joined by left fist at full Mach boost — zero backward chicken-wing!)
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const isL = sideIdx === 0;
        const sgn = isL ? 1 : -1;
        const armBone = isL ? b.leftArm : b.rightArm;
        const foreBone = isL ? b.leftForeArm : b.rightForeArm;
        const handBone = isL ? b.leftHand : b.rightHand;

        // Right arm leads earlier in cruise; left arm stays swept cleanly beside hip until high-Mach lock!
        const armReach = motion
          ? isL ? THREE.MathUtils.smoothstep(m, .82, 1)
            : THREE.MathUtils.smoothstep(m + motion.drive*.24, .04, .76)
          : isL
          ? THREE.MathUtils.smoothstep(m, 0.42, 1.0)
          : THREE.MathUtils.smoothstep(m, 0.08, 0.88);
        const upperAng = THREE.MathUtils.lerp(-1.42 + (isL ? 0 : 0.08), 1.48, armReach);
        const foreAng = THREE.MathUtils.lerp(-1.02 + breath * 0.03, 1.53, armReach);

        const sweepFwdBoost = Math.sin(armReach * Math.PI) * 0.55;
        const trailDrag = (1 - armReach) * (-0.06 - cruiseRatio * 0.16);
        const uX = sgn * THREE.MathUtils.lerp(motion ? .29 : .18, 0.08, armReach);
        const uY = Math.sin(upperAng);
        const uZ = Math.max(trailDrag, Math.cos(upperAng) * 0.34 + sweepFwdBoost -
          (motion && isL ? .36*m*(1-armReach) : 0));

        const fX = sgn * THREE.MathUtils.lerp(0.06, -0.04, armReach);
        const fY = Math.sin(foreAng);
        const fZ = Math.max(0.12 * (1 - armReach), Math.cos(foreAng) * 0.52 + sweepFwdBoost * 0.75);

        // Continuous twist-free sagittal up-normal (0, cos(ang), -sin(ang)) rotates smoothly from +Z at rest (-90°)
        // to +Y forward (0°) to -Z overhead (+90°, skyward in horizontal Superman flight!) with ZERO 180° shoulder wring!
        const uUpY = Math.cos(upperAng);
        const uUpZ = -Math.sin(upperAng);
        const fUpX = -sgn * 0.28 * armReach;
        const fUpY = Math.cos(foreAng);
        const fUpZ = -Math.sin(foreAng);

        aimCalibratedLimb(armBone, b.modelRoot, uX, uY, uZ, 0, uUpY, uUpZ, 0, 0, 1);
        aimCalibratedLimb(foreBone, b.modelRoot, fX, fY, fZ, fUpX, fUpY, fUpZ, 0, 0, 1);
        if (handBone) {
          handBone.bone.quaternion.copy(handBone.restQuat);
        }
      }
    } else {
      // Grounded gritty combat stance, dynamic acceleration/braking weight shift, corner banking & jump suspension!
      this.machPoseBlend = 0;
      const loadFactor = this.heldVehicle ? 0.78 : 1.0;
      const moveIntensity = Math.min(1, horizSpeed / JOG_SPEED * 0.78);
      const rawAccel = (horizSpeed - this.prevHorizSpeed) / Math.max(0.008, dt);
      this.prevHorizSpeed = horizSpeed;
      this.heroAccelPitch = THREE.MathUtils.lerp(
        this.heroAccelPitch,
        THREE.MathUtils.clamp(rawAccel / 22, -0.85, 1.0),
        Math.min(1, dt * 9),
      );
      const grounded = this.isPlayerGrounded();
      this.heroAirborneBlend = THREE.MathUtils.lerp(
        this.heroAirborneBlend,
        !grounded && !this.isSlamming ? 1 : 0,
        Math.min(1, dt * 14),
      );

      const sprint = THREE.MathUtils.smoothstep(horizSpeed, JOG_SPEED, 11);
      const cruiseLean = isMoving ? (0.16 + sprint * 0.15) * moveIntensity * loadFactor : 0;
      const accelTilt = this.heroAccelPitch * 0.12 * loadFactor;
      const targetGroundLean = THREE.MathUtils.clamp(cruiseLean + accelTilt, -0.1, 0.38);
      const runningPitch = THREE.MathUtils.damp(
        grounded ? THREE.MathUtils.clamp(prevPivotPitch, -0.2, 0.38) : prevPivotPitch,
        targetGroundLean, 12, dt,
      );
      const appliedPitch = strike
        ? THREE.MathUtils.lerp(runningPitch, 0.055 + 0.145 * strike.shoulder, strike.weight)
        : runningPitch;
      applyPivotPitchAndBank(appliedPitch, this.bankRoll);

      if (horizSpeed > 0.1 && grounded) {
        const cadence = this.powers?.speed ? 1.28 : this.character === 'ethan' ? .73 : 1;
        this.heroAnimPhase += groundStride(horizSpeed, dt) * cadence;
        const sNow = Math.sin(this.heroAnimPhase);
        if (
          ((this.prevStrideSin <= 0 && sNow > 0) || (this.prevStrideSin >= 0 && sNow < 0))
        ) {
          soundFX.playFootstep(
            this.getGroundSurfaceAt(this.playerPos.x, this.playerPos.z),
            boosting,
            false,
          );
        }
        this.prevStrideSin = sNow;
      } else {
        this.prevStrideSin = 0;
      }
      const impact = motion?.compression || (this.landingTimer > 0
        ? Math.sin((this.landingTimer / 0.24) * Math.PI) * this.landingImpact : 0);
      // Bank around the centre of mass. Foot targets remain in unbanked player space.
      this.tmpComVec.set(0, 1.02, 0).applyQuaternion(this.hero.modelPivot.quaternion);
      this.hero.modelPivot.position.set(
        -this.tmpComVec.x, 1.02 - this.tmpComVec.y, -this.tmpComVec.z,
      );
      const lx = Math.cos(this.playerYaw) * 0.145;
      const lz = -Math.sin(this.playerYaw) * 0.145;
      const floor = this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z);
      const sampleFeet = grounded && Math.abs(floor - this.playerPos.y) < 0.25;
      const left = sampleFeet
        ? this.getGroundSupportHeight(this.playerPos.x + lx, this.playerPos.z + lz) - floor : 0;
      const right = sampleFeet
        ? this.getGroundSupportHeight(this.playerPos.x - lx, this.playerPos.z - lz) - floor : 0;
      const speedRatio = Math.min(1, horizSpeed / (Math.hypot(travelX, travelZ) || 1));
      gait.animate(dt, this.heroAnimPhase, horizSpeed, travelX * speedRatio, travelZ * speedRatio, this.elapsedTotal,
        this.heroAirborneBlend, this.playerVel.y, impact, relHeadYaw, relHeadPitch, left, right, strike, this.punch.hand,
        this.punch.airborne ? jumpingCross(this.punch.progress) : undefined);

      this.vaultTimer = Math.max(0, this.vaultTimer - dt);
      if (this.vaultTimer > 0) {
        const vp = Math.sin((this.vaultTimer / 0.28) * Math.PI);
        blendPoseCalibratedBone(b.spine, 0.28, 0, 0, vp);
        blendPoseCalibratedBone(b.rightArm, -1.25, 0, -0.18, vp);
        blendPoseCalibratedBone(b.leftUpLeg, -0.85, 0, 0, vp);
        blendPoseCalibratedBone(b.leftLeg, 1.35, 0, 0, vp);
      }
    }

    if (this.hero instanceof GroundRig) {
      if (!this.isSlamming || this.frenzyDive) {
        this.hero.animate(dt, this.elapsedTotal, horizSpeed, this.heroAnimPhase, this.bankRoll,
          this.liftPhase !== 'none', this.camPitch, this.leap,
          this.frenzyDive ? .1 + .9 * THREE.MathUtils.smoothstep(-this.playerVel.y,0,39) : 0);
      }
      this.applyOneHandCarLiftPose(horizSpeed, relHeadYaw, relHeadPitch);
      this.groundEffects?.update(this.elapsedTotal, Math.hypot(travelX, travelZ), this.hero.blade,this.hero);
      return;
    }

    // Realistic Single-Handed Car Lift, Overhead Balance & Overhand Hurl Biomechanics
    this.applyOneHandCarLiftPose(horizSpeed, relHeadYaw, relHeadPitch);

    if (strike) {
      poseHeroStraightPunch(b, {
        phase: this.punch.phase,
        handSide: this.punch.hand,
        planted: !this.isFlying,
        bodyPitch: this.heroPivotPitch,
        aimPitch: this.isFlying ? -Math.asin(this.punchAim.y) : relHeadPitch,
        aimYaw: relHeadYaw,
        isFlying: this.isFlying,
        horizSpeed,
      });
      if (this.punch.airborne && !this.isFlying) {
        const {load,up,kick,follow,land} = jumpingCross(this.punch.progress);
        const side = this.punch.hand;
        const roll = side*(.19*up-.24*follow+.13*land);
        const pitch = .16*load + .16*kick + .26*land;
        b.spine!.bone.rotateX(pitch);
        b.chest!.bone.rotateY(side*(.21*follow-.17*up));
        b.chest!.bone.rotateZ(roll);
        b.head!.bone.rotateX(-.82*pitch);
        b.neck!.bone.rotateZ(-.77*roll);
        b.head!.bone.rotateY(side*(.23*up-.31*follow));
      } else if (this.superMotion && this.isFlying) {
        const drive = strike.extension*strike.weight;
        const roll = this.punch.hand*(.32*drive-.13*strike.windup);
        this.hero.modelPivot.position.z += .37*drive-.11*strike.windup;
        b.chest!.bone.rotateZ(roll);
        b.hips!.bone.rotateZ(-.48*roll);
        b.neck!.bone.rotateZ(-roll);
        (this.punch.hand>0 ? b.leftUpLeg : b.rightUpLeg)!.bone.rotateX(-.49*drive);
        (this.punch.hand>0 ? b.leftLeg : b.rightLeg)!.bone.rotateX(.64*drive);
      }
    } else if (!this.heldVehicle && this.liftPhase === 'none' && m < 0.45 && this.castAnimTimer > 0) {
      const punch = Math.sin((this.castAnimTimer / 0.24) * Math.PI);
      if (this.castHandSide > 0) {
        poseCalibratedBone(b.spine, 0.1 * punch, 0, 0.24 * punch);
        poseCalibratedBone(
          b.rightArm,
          -1.56 * punch + relHeadPitch * punch,
          0.14 * (1 - punch),
          -0.16 * punch,
        );
        poseCalibratedBone(b.rightForeArm, -0.1 * punch);
      } else {
        poseCalibratedBone(b.spine, 0.1 * punch, 0, -0.24 * punch);
        poseCalibratedBone(
          b.leftArm,
          -1.56 * punch + relHeadPitch * punch,
          -0.14 * (1 - punch),
          0.16 * punch,
        );
        poseCalibratedBone(b.leftForeArm, -0.1 * punch);
      }
    }

    motion?.finish(m,this.bankRoll,relHeadPitch,!!strike || !!this.heldVehicle || this.liftPhase !== 'none');
    const showContrails = this.isFlying && totalSpeed > 25;
    const wasShowingContrails = this.contrailLeft.visible;
    this.contrailLeft.visible = showContrails;
    this.contrailRight.visible = showContrails;
    if (showContrails) {
      this.hero.root.updateMatrixWorld(true);
      const recL = this.contrailHistoryL.pop() ?? new THREE.Vector3();
      const recR = this.contrailHistoryR.pop() ?? new THREE.Vector3();
      if (this.hero.leftHand) {
        this.hero.leftHand.getWorldPosition(recL);
      } else {
        recL.set(
          this.playerPos.x - Math.cos(this.playerYaw) * 0.38,
          this.playerPos.y + 1.02,
          this.playerPos.z + Math.sin(this.playerYaw) * 0.38,
        );
      }
      if (this.hero.rightHand) {
        this.hero.rightHand.getWorldPosition(recR);
      } else {
        recR.set(
          this.playerPos.x + Math.cos(this.playerYaw) * 0.38,
          this.playerPos.y + 1.02,
          this.playerPos.z - Math.sin(this.playerYaw) * 0.38,
        );
      }
      this.contrailHistoryL.unshift(recL);
      this.contrailHistoryR.unshift(recR);
      if (!wasShowingContrails) {
        for (let i = 1; i < this.contrailHistoryL.length; i++) {
          this.contrailHistoryL[i].copy(recL);
          this.contrailHistoryR[i].copy(recR);
        }
      }
      const lAttr = this.contrailLeft.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      const rAttr = this.contrailRight.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (lAttr && rAttr && lAttr.count === this.contrailHistoryL.length) {
        for (let i = 0; i < this.contrailHistoryL.length; i++) {
          const pl = this.contrailHistoryL[i];
          const pr = this.contrailHistoryR[i];
          lAttr.setXYZ(i, pl.x, pl.y, pl.z);
          rAttr.setXYZ(i, pr.x, pr.y, pr.z);
        }
        lAttr.needsUpdate = true;
        rAttr.needsUpdate = true;
      } else {
        this.contrailLeft.geometry.setFromPoints(this.contrailHistoryL);
        this.contrailRight.geometry.setFromPoints(this.contrailHistoryR);
      }
    }

    // Dynamic anatomical hand & fist discipline (tight combat fist in punches/sprint/Mach, poised half-curl at rest, open palm in car lift)
    const clenchCombat =
      this.punch.active ||
      this.isSlamming ||
      this.castAnimTimer > 0 ||
      (this.isFlying && m > 0.32) ||
      (boosting && isMoving);
    const targetOpenL = this.heldVehicle || this.liftPhase !== 'none'
      ? 0.16
      : clenchCombat
        ? 0.0
        : this.isFlying
          ? 0.52
          : 0.38;
    this.heroHandOpenL = THREE.MathUtils.lerp(this.heroHandOpenL, targetOpenL, Math.min(1, dt * 16));
    this.hero.setHandOpen('left', this.heroHandOpenL);
    if (!this.heldVehicle && this.liftPhase === 'none') {
      const targetOpenR = clenchCombat ? 0.0 : this.isFlying ? 0.52 : 0.38;
      this.heroHandOpenR = THREE.MathUtils.lerp(this.heroHandOpenR, targetOpenR, Math.min(1, dt * 16));
      this.hero.setHandOpen('right', this.heroHandOpenR);
    }

    if (strike && (contact || this.punch.phase < CONTACT_PHASE)) {
      const hand = this.punch.hand === 1 ? this.hero.rightHand : this.hero.leftHand;
      if (hand) hand.getWorldPosition(this.knuckle);
      else this.knuckle.set(this.playerPos.x, this.playerPos.y + 1.4, this.playerPos.z);
      this.knuckle.addScaledVector(this.punchAim, 0.105);
      this.punchEffect.aim(this.knuckle, this.punchAim, connected ? this.punchTarget : undefined);
    }
    if (strike || this.punchEffect.mesh.visible) this.punchEffect.update(this.punch.phase, this.punch.hand, !!this.superMotion);
    const punchWhip = strike ? strike.shoulder * this.punch.hand * 0.47 : 0;
    const cape = this.capeDynamics ??= new ApexCape();
    cape.update(this.hero, dt, horizSpeed, this.playerVel.y, this.bankRoll, m, punchWhip,
      (1 - m) * Math.max(0, -relHeadPitch - 0.12));
    if (!this.isPhoneDevice || (this.animTick & 1) === 0) {
      if (this.animTick % this.qualityProfile.capeNormalStride === 0) {
        this.hero.capeMesh.geometry.computeVertexNormals();
      }
    }

    // Keep the idle light stable. Rapid flashes are reserved for active powers.
    const charged = this.castAnimTimer > 0 || this.heldVehicle !== null || this.isSlamming || this.storm.ready;
    const pulse = strike ? 0.32 + 1.5 * strike.windup + 3.4 * strike.extension :
      charged ? 1.8 + 0.37 * Math.sin(this.elapsedTotal * 32) :
      0.32 + 0.046 * Math.sin(this.elapsedTotal * 2);
    this.hero.auraLight.intensity = THREE.MathUtils.damp(
      this.hero.auraLight.intensity, pulse, 18, dt,
    );

    for (let aIdx = 0; aIdx < this.hero.fistArcs.length; aIdx++) {
      const line = this.hero.fistArcs[aIdx];
      const firingBoost = charged;
      line.visible = !this.superEffects && (charged || (boosting && isMoving));
      if (!line.visible) continue;
      const pAttr = line.geometry.attributes.position as THREE.BufferAttribute;
      let lx = (Math.random() - 0.5) * 0.05;
      let ly = 0.05;
      let lz = (Math.random() - 0.5) * 0.05;
      for (let i = 0; i < pAttr.count; i++) {
        const t = i / (pAttr.count - 1);
        const ang = t * Math.PI * 2.4 + this.elapsedTotal * 22 + aIdx * 2.1;
        const rad = 0.055 + (firingBoost ? 0.045 : 0.02) * Math.sin(t * Math.PI);
        lx = Math.cos(ang) * rad + (Math.random() - 0.5) * 0.065;
        ly = 0.06 + t * 0.22 + (Math.random() - 0.5) * 0.06;
        lz = Math.sin(ang) * rad + (Math.random() - 0.5) * 0.065;
        pAttr.setXYZ(i, lx, ly, lz);
      }
      pAttr.needsUpdate = true;
      const mat = line.material as THREE.LineBasicMaterial;
      mat.color.setHex(Math.random() > 0.35 ? 0xdbeafe : 0x3b6cff);
    }
  }

  /**
   * Poses APEX's spine, legs, counterbalance left arm, and right arm/wrist for a realistic
   * one-handed car lift (reach -> clean & press -> single-palm overhead hold -> windup -> hurl).
   */
  private applyOneHandCarLiftPose(
    horizSpeed: number,
    relHeadYaw: number,
    relHeadPitch: number,
  ): void {
    if (!this.hero) return;
    if (this.liftPhase === 'none') {
      return;
    }

    const b = this.hero.bones;
    const grounded = !this.isFlying;

    if (this.liftPhase === 'reach') {
      const t = Math.min(1, this.liftTimer / LIFT_REACH_TIME);
      const crouch = Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5);
      if (grounded) {
        this.hero.modelPivot.position.y -= 0.28 * crouch;
        poseCalibratedBone(b.leftUpLeg, -0.88 * crouch, 0.08 * crouch);
        poseCalibratedBone(b.leftLeg, 1.42 * crouch);
        poseCalibratedBone(b.rightUpLeg, -0.72 * crouch, -0.1 * crouch);
        poseCalibratedBone(b.rightLeg, 1.24 * crouch);
      }
      poseCalibratedBone(b.spine, 0.54 * crouch, 0.12 * crouch, -0.26 * crouch);
      poseCalibratedBone(b.head, 0.24 * crouch, 0, -0.18 * crouch);
      // Right hand reaches low under the rocker sill, palm supinated upward
      poseCalibratedBone(b.rightArm, -0.86 * crouch, 0.32 * crouch, 0.22 * crouch);
      poseCalibratedBone(b.rightForeArm, -0.62 * crouch, 0.1 * crouch, 1.05 * crouch);
      this.hero.setWristExtension('right', -0.95 * crouch);
      // Left arm sweeps out and back for natural human counterbalance
      poseCalibratedBone(b.leftArm, 0.34 * crouch, -0.48 * crouch, 0.12 * crouch);
      poseCalibratedBone(b.leftForeArm, -0.52 * crouch, -0.12 * crouch);
    } else if (this.liftPhase === 'press') {
      const t = Math.min(1, this.liftTimer / LIFT_PRESS_TIME);
      const legDrive = 1 - THREE.MathUtils.smoothstep(t, 0.0, 0.48);
      const rack = Math.sin(THREE.MathUtils.clamp(t / 0.55, 0, 1) * Math.PI);
      const lockout = THREE.MathUtils.smoothstep(t, 0.32, 1.0);
      const tremor = Math.sin(this.elapsedTotal * 34) * 0.012 * (1 - lockout * 0.6);

      if (grounded && horizSpeed < 1.2) {
        this.hero.modelPivot.position.y -= 0.28 * legDrive;
        poseCalibratedBone(
          b.leftUpLeg,
          THREE.MathUtils.lerp(-0.88, -0.1, 1 - legDrive),
          0.08,
        );
        poseCalibratedBone(b.leftLeg, THREE.MathUtils.lerp(1.42, 0.16, 1 - legDrive));
        poseCalibratedBone(
          b.rightUpLeg,
          THREE.MathUtils.lerp(-0.72, -0.04, 1 - legDrive),
          -0.1,
        );
        poseCalibratedBone(b.rightLeg, THREE.MathUtils.lerp(1.24, 0.1, 1 - legDrive));
      }

      poseCalibratedBone(
        b.spine,
        THREE.MathUtils.lerp(0.54, -0.06, THREE.MathUtils.smoothstep(t, 0, 0.65)),
        THREE.MathUtils.lerp(0.12, -0.1, lockout),
        THREE.MathUtils.lerp(-0.26, 0.08, lockout),
      );
      poseCalibratedBone(
        b.head,
        THREE.MathUtils.lerp(0.22, relHeadPitch - 0.08, lockout),
        0.04 * lockout,
        THREE.MathUtils.lerp(-0.15, relHeadYaw * 0.7, lockout),
      );

      const shoulderRackPitch = THREE.MathUtils.lerp(
        -0.86,
        -1.52,
        THREE.MathUtils.smoothstep(t, 0, 0.45),
      );
      const rPitch = THREE.MathUtils.lerp(shoulderRackPitch, -2.95, lockout) + tremor;
      const rAdduct = THREE.MathUtils.lerp(0.32, 0.46, lockout);
      const rYaw = THREE.MathUtils.lerp(0.22, -0.35, lockout);
      const elbowRack = THREE.MathUtils.lerp(-0.62, -1.32, rack);
      const rfPitch = THREE.MathUtils.lerp(elbowRack, -0.18, lockout);
      const rfYaw = THREE.MathUtils.lerp(1.05, -0.45, lockout);

      poseCalibratedBone(b.rightArm, rPitch, rAdduct, rYaw);
      poseCalibratedBone(b.rightForeArm, rfPitch, 0.12, rfYaw);
      this.hero.setWristExtension('right', THREE.MathUtils.lerp(-0.95, -1.42, lockout));

      poseCalibratedBone(
        b.leftArm,
        THREE.MathUtils.lerp(0.34, -0.18, lockout),
        THREE.MathUtils.lerp(-0.48, -0.54, lockout),
        0.12,
      );
      poseCalibratedBone(b.leftForeArm, -0.48, -0.12);
    } else if (this.liftPhase === 'hold') {
      // Single-arm overhead lockout; legs & left arm remain free to walk, sprint, or balance!
      const strain = Math.sin(this.elapsedTotal * 26) * 0.006;
      poseCalibratedBone(
        b.spine,
        (horizSpeed > 1 ? 0.08 : -0.05) + this.liftSway.x * 0.4,
        -0.1 + this.liftSway.y * 0.45,
        0.08,
      );
      if (horizSpeed < 0.8 || this.isFlying) {
        poseCalibratedBone(b.leftArm, -0.18, -0.52, 0.12);
        poseCalibratedBone(b.leftForeArm, -0.46, -0.1);
      }
      poseCalibratedBone(
        b.rightArm,
        -2.95 + this.liftSway.x * 0.55 + strain,
        0.46 + this.liftSway.y * 0.45,
        -0.35,
      );
      poseCalibratedBone(b.rightForeArm, -0.18 + strain, 0.12, -0.45);
      this.hero.setWristExtension('right', -1.42);
    } else if (this.liftPhase === 'windup') {
      const w = THREE.MathUtils.smoothstep(
        Math.min(1, this.liftTimer / LIFT_WINDUP_TIME),
        0,
        1,
      );
      poseCalibratedBone(
        b.spine,
        THREE.MathUtils.lerp(-0.05, -0.18, w),
        THREE.MathUtils.lerp(-0.1, -0.04, w),
        THREE.MathUtils.lerp(0.08, -0.44, w),
      );
      poseCalibratedBone(
        b.leftArm,
        THREE.MathUtils.lerp(-0.18, -1.28, w),
        THREE.MathUtils.lerp(-0.52, -0.16, w),
        0.1,
      );
      poseCalibratedBone(b.leftForeArm, THREE.MathUtils.lerp(-0.46, -0.24, w));
      poseCalibratedBone(
        b.rightArm,
        THREE.MathUtils.lerp(-2.95, -2.32, w),
        THREE.MathUtils.lerp(0.46, 0.56, w),
        THREE.MathUtils.lerp(-0.35, -0.58, w),
      );
      poseCalibratedBone(b.rightForeArm, THREE.MathUtils.lerp(-0.18, -0.72, w), 0.14, -0.42);
      this.hero.setWristExtension('right', THREE.MathUtils.lerp(-1.42, -1.15, w));
    } else if (this.liftPhase === 'follow') {
      const t = Math.min(1, this.liftTimer / LIFT_FOLLOW_TIME);
      const snap = t < 0.32 ? t / 0.32 : 1.0;
      const fade = t < 0.32 ? 1.0 : 1.0 - THREE.MathUtils.smoothstep(t, 0.32, 1.0);
      poseCalibratedBone(
        b.spine,
        THREE.MathUtils.lerp(-0.18, 0.3, snap) * fade,
        0.08 * snap * fade,
        THREE.MathUtils.lerp(-0.44, 0.46, snap) * fade,
      );
      poseCalibratedBone(
        b.rightArm,
        THREE.MathUtils.lerp(-2.32, -1.08, snap) * fade,
        THREE.MathUtils.lerp(0.56, -0.24, snap) * fade,
        -0.25 * fade,
      );
      poseCalibratedBone(b.rightForeArm, THREE.MathUtils.lerp(-0.72, -0.24, snap) * fade);
      poseCalibratedBone(
        b.leftArm,
        THREE.MathUtils.lerp(-1.28, 0.36, snap) * fade,
        -0.34 * fade,
      );
      poseCalibratedBone(b.leftForeArm, THREE.MathUtils.lerp(-0.24, -0.88, snap) * fade);
      this.hero.setWristExtension('right', -1.15 * (1 - snap) * fade);
    }
  }

  private updateVehicles(dt: number, aboveTraffic: boolean): void {
    const strobeOn = Math.floor(this.elapsedTotal * 10) % 2 === 0;
    const maxCarRadius = this.isPhoneDevice ? 126 : this.formFactor === 'tablet' ? 188 : 228;
    // Distant traffic stays on its own roads while flying overhead. Repopulate
    // gradually on descent instead of moving the whole fleet on one frame.
    let recycleBudget = aboveTraffic ? 0 : this.isFlying ? 1 : 2;
    const targetQuat = this.tmpVehQuat;
    const targetEuler = this.tmpVehEuler;

    for (let vi = this.vehicles.length - 1; vi >= 0; vi--) {
      const v = this.vehicles[vi];
      if (v.policeStrobe && !v.exploded) {
        v.policeStrobe.left.visible = strobeOn;
        v.policeStrobe.right.visible = !strobeOn;
      }

      const shape = v.body.shapes[0];
      const halfH = shape instanceof CANNON.Box ? shape.halfExtents.y : (v.halfHeight ?? 0.58);

      const distFromPlayer = Math.hypot(
        v.body.position.x - this.playerPos.x,
        this.isFlying ? v.body.position.y - this.playerPos.y : 0,
        v.body.position.z - this.playerPos.z,
      );
      const detailRange = this.qualityProfile.tier === 'high' ? 38 :
        this.qualityProfile.tier === 'medium' ? 22 : 8;
      const interactive = v.isHeld || v.isThrown || v.playerDriven;
      const low = this.qualityProfile.tier === 'low';
      v.mesh.visible = Boolean(interactive || (!aboveTraffic && (!low || distFromPlayer < (v.mesh.visible ? 145 : 130))));
      if (v.trafficLod) {
        const { full, distant } = v.trafficLod;
        const threshold = (v.mesh.userData.isTripoVehicle || v.vehicleKind === 'swat_apc'
          ? Math.max(22, detailRange) : detailRange)
          + (full.visible ? 4 : 0);
        full.visible = Boolean(interactive || distFromPlayer < threshold);
        distant.visible = !full.visible;
      }
      syncCharacterShadowLod(v.mesh, Boolean(interactive || distFromPlayer < detailRange + 3));
      if (v.driverMesh) {
        v.driverMesh.visible = v.hasDriver && distFromPlayer < detailRange;
      }

      if (v.exploded) {
        v.respawnTimer -= dt;
        if (v.respawnTimer <= 0) {
          if (this.apocalypse || v.isPromotedAsset) {
            this.scene.remove(v.mesh);
            this.physicsWorld.removeBody(v.body);
            this.vehicles.splice(vi, 1);
            continue;
          }
          this.recycleCarNearPlayer(v);
        }
      } else if (
        !this.apocalypse && !v.isPromotedAsset &&
        !v.isHeld &&
        !v.isThrown &&
        !v.playerDriven && distFromPlayer > maxCarRadius && recycleBudget > 0
      ) {
        recycleBudget--;
        this.recycleCarNearPlayer(v);
      } else if (!v.isHeld && !v.isThrown) {
        const vx = v.body.position.x;
        const vz = v.body.position.z;
        const roadFloorY = Math.max(-0.15, this.worldEnv.getGroundHeightAt(vx, vz, v.body.position.y));
        const isGroundedOnRoad = v.body.position.y <= roadFloorY + halfH + 2.0;

        if (isGroundedOnRoad && v.playerDriven) {
          // Player controls `this.drivingVehicle` directly in `updateDrivenVehicleControls`!
          v.body.collisionFilterMask = 1;
        } else if ((v.shoveTimer ?? 0) > 0) {
          // Vehicle is being physically pushed or knocked out of the way by APEX!
          v.shoveTimer = Math.max(0, (v.shoveTimer ?? 0) - dt);
          v.body.collisionFilterMask = 1;
          const minBodyY = roadFloorY + halfH + 0.02;
          if (v.body.position.y <= minBodyY + 0.05) {
            v.body.position.y = Math.max(minBodyY, v.body.position.y);
            if (v.body.velocity.y < 0) v.body.velocity.y = Math.max(0, -v.body.velocity.y * 0.2);
            const tireDrag = Math.exp(-3.3 * dt);
            v.body.velocity.x *= tireDrag;
            v.body.velocity.z *= tireDrag;
            v.body.angularVelocity.x *= Math.exp(-6.5 * dt);
            v.body.angularVelocity.z *= Math.exp(-6.5 * dt);
            v.body.angularVelocity.y *= Math.exp(-3.8 * dt);
            // Settle body roll/pitch back onto tires while preserving knocked compass yaw
            this.tmpVehQuat2.set(
              v.body.quaternion.x,
              v.body.quaternion.y,
              v.body.quaternion.z,
              v.body.quaternion.w,
            );
            const eSettle = targetEuler.setFromQuaternion(this.tmpVehQuat2, 'YXZ');
            eSettle.x = THREE.MathUtils.lerp(eSettle.x, 0, Math.min(1, dt * 7.5));
            eSettle.z = THREE.MathUtils.lerp(eSettle.z, 0, Math.min(1, dt * 7.5));
            targetQuat.setFromEuler(eSettle);
            v.body.quaternion.set(targetQuat.x, targetQuat.y, targetQuat.z, targetQuat.w);
          }

          // Keep pushed/knocked cars strictly outside building walls!
          const { halfW: sHalfW, halfL: sHalfL } = getVehicleHalfExtents(v);
          const q = v.body.quaternion;
          const rawFx = 2 * (q.x * q.z + q.w * q.y);
          const rawFz = 1 - 2 * (q.x * q.x + q.y * q.y);
          const fMag = Math.hypot(rawFx, rawFz) || 1;
          const fx = rawFx / fMag;
          const fz = rawFz / fMag;
          const axle = Math.max(0.15, sHalfL - sHalfW);
          const fWall = this.worldEnv.resolveCharacterWallStep(
            vx + fx * axle,
            vz + fz * axle,
            v.body.position.x + fx * axle,
            v.body.position.z + fz * axle,
            sHalfW + 0.08,
            roadFloorY,
          );
          let rxPos = fWall.x - fx * axle;
          let rzPos = fWall.z - fz * axle;
          const rWall = this.worldEnv.resolveCharacterWallStep(
            vx - fx * axle,
            vz - fz * axle,
            rxPos - fx * axle,
            rzPos - fz * axle,
            sHalfW + 0.08,
            roadFloorY,
          );
          v.body.position.x = rWall.x + fx * axle;
          v.body.position.z = rWall.z + fz * axle;
          if (fWall.hitWall || rWall.hitWall) {
            const wnX = fWall.hitWall ? fWall.normalX : rWall.normalX;
            const wnZ = fWall.hitWall ? fWall.normalZ : rWall.normalZ;
            const vInto = v.body.velocity.x * wnX + v.body.velocity.z * wnZ;
            if (vInto < 0) {
              v.body.velocity.x -= wnX * vInto * 1.25;
              v.body.velocity.z -= wnZ * vInto * 1.25;
            }
          }

          if ((v.shoveTimer ?? 0) <= 0 && v.hasDriver) {
            const latDisp = Math.abs((v.driveAxis === 'z' ? v.body.position.x : v.body.position.z) - v.laneCoord);
            if (latDisp > 3.6) {
              v.hasDriver = false;
            }
          }
        } else if (isGroundedOnRoad && v.hasDriver) {
          // Suspend ground/slab contact drag while driven on validated road corridors
          v.body.collisionFilterMask = 0;
          v.body.angularVelocity.set(0, 0, 0);
          v.brakeHoldTimer = Math.max(0, (v.brakeHoldTimer ?? 0) - dt);
          v.turnGraceTimer = Math.max(0, (v.turnGraceTimer ?? 0) - dt);

          const along = v.driveAxis === 'z' ? vz : vx;
          const roadCoord = v.roadCoord ?? Math.round(v.laneCoord / 80) * 80;
          const corridor = findCorridorAt(v.driveAxis, roadCoord, along, 16);

          let targetSpeed = Math.max(v.baseSpeed, corridor?.speedLimit ?? v.baseSpeed);
          if ((v.brakeHoldTimer ?? 0) > 0) {
            targetSpeed = 0;
          }

          // Smooth curved Quadratic-Bezier intersection/bridge turning with forward blocker yielding (scaled for 12.25m buses & trucks)
          const activeTurnSnap = v.turnState?.active ? v.turnState : null;
          let nearestBumperGap = Number.POSITIVE_INFINITY;
          let mergeLeftVel = 0;
          let laneMergeErr = 0;
          if (v.turnState?.active) {
            const turnMyExt = getVehicleHalfExtents(v);
            let turnSpeed = Math.min(targetSpeed, 13.5);
            const curPt = evaluateBezierTurn(v.turnState, v.turnState.progress);
            for (const other of this.vehicles) {
              if (other === v || other.exploded || other.isHeld || other.isThrown) continue;
              if (Math.abs(other.body.position.y - v.body.position.y) > 2.2) continue;
              const otherTurnExt = getVehicleHalfExtents(other);
              const dx = other.body.position.x - curPt.x;
              const dz = other.body.position.z - curPt.z;
              const fwdDist = dx * curPt.tangentX + dz * curPt.tangentZ;
              const latDist = Math.abs(-dx * curPt.tangentZ + dz * curPt.tangentX);
              if (
                fwdDist > 1.2 &&
                fwdDist < turnMyExt.halfL + otherTurnExt.halfL + 3.2 &&
                latDist < turnMyExt.halfW + otherTurnExt.halfW + 0.85
              ) {
                turnSpeed = 0;
                break;
              }
            }
            targetSpeed = turnSpeed;
            v.turnState.progress += (turnSpeed * dt) / Math.max(4, v.turnState.arcLen);
            const pt = evaluateBezierTurn(v.turnState, v.turnState.progress);
            const nextFloorY = Math.max(-0.15, this.worldEnv.getGroundHeightAt(pt.x, pt.z, v.body.position.y));
            if (nextFloorY >= -0.05) {
              v.body.position.set(pt.x, nextFloorY + halfH + 0.02, pt.z);
              v.body.velocity.set(pt.tangentX * turnSpeed, 0, pt.tangentZ * turnSpeed);
              const aheadTurnY = Math.max(
                -0.15,
                this.worldEnv.getGroundHeightAt(pt.x + pt.tangentX * 3.0, pt.z + pt.tangentZ * 3.0, nextFloorY),
              );
              const pitch = -Math.atan2(aheadTurnY - nextFloorY, 3.0);
              const yaw = Math.atan2(pt.tangentX, pt.tangentZ);
              targetEuler.set(pitch, yaw, 0, 'YXZ');
              targetQuat.setFromEuler(targetEuler);
              const cq = this.tmpVehQuat2.set(
                v.body.quaternion.x,
                v.body.quaternion.y,
                v.body.quaternion.z,
                v.body.quaternion.w,
              );
              cq.slerp(targetQuat, Math.min(1, dt * 12));
              v.body.quaternion.set(cq.x, cq.y, cq.z, cq.w);
              for (const w of v.wheels) {
                w.rotation.x += turnSpeed * dt * 2.2 * ((w.userData.spinSign as number | undefined) ?? 1);
              }
            }
            if (v.turnState.progress >= 1.0) {
              v.turnState = null;
            }
          } else {

          const targetBodyY = roadFloorY + halfH + 0.02;
          v.body.position.y = THREE.MathUtils.lerp(v.body.position.y, targetBodyY, Math.min(1, dt * 22));
          v.body.velocity.y = 0;

          // Edge-of-corridor / bridge-end turns: strictly execute mandatory bridge-end turns regardless of grace timer
          if (
            !corridor ||
            (v.driveDir > 0 && along >= corridor.maxAlong - 15) ||
            (v.driveDir < 0 && along <= corridor.minAlong + 15)
          ) {
            const edgeCross = findCrossRoadForTurn(v.driveAxis, roadCoord, along, 22);
            let startedEdgeTurn = false;
            if (edgeCross) {
              const dirs: Array<1 | -1> = v.id % 2 === 0 ? [1, -1] : [-1, 1];
              for (const tryDir of dirs) {
                const arc = createBridgeSafeTurnArc(v, edgeCross, tryDir, v.laneIndex ?? 0);
                if (arc) {
                  v.driveAxis = edgeCross.axis;
                  v.roadCoord = edgeCross.coord;
                  v.driveDir = tryDir;
                  v.laneCoord = arc.newLaneCoord;
                  v.turnState = arc.turnState;
                  v.turnGraceTimer = 2.8;
                  startedEdgeTurn = true;
                  break;
                }
              }
            }
            if (!startedEdgeTurn) {
              v.driveDir *= -1;
              v.laneCoord = roadCoord + getRightHandLaneOffset(v.driveAxis, v.driveDir, v.laneIndex ?? 0);
              v.turnGraceTimer = 2.0;
            }
          } else if ((v.turnGraceTimer ?? 0) <= 0) {
            const cross = findCrossRoadForTurn(v.driveAxis, roadCoord, along, 12.5);
            if (cross) {
              const turnHash = Math.abs(Math.imul(v.id + Math.round(cross.coord), 2654435761)) % 100;
              if (turnHash < 28) {
                const newDir: 1 | -1 = turnHash % 2 === 0 ? 1 : -1;
                const isRightTurn =
                  v.driveAxis === 'z'
                    ? (v.driveDir > 0 ? newDir < 0 : newDir > 0)
                    : (v.driveDir > 0 ? newDir > 0 : newDir < 0);
                const targetLaneOff = Math.abs(getRightHandLaneOffset(cross.axis, newDir, v.laneIndex ?? 0));
                const approachDist = isRightTurn ? -(targetLaneOff + 9.5) : -Math.max(4.5, 11.5 - targetLaneOff);
                const idealEntry = cross.coord + approachDist * v.driveDir;
                if (Math.abs(along - idealEntry) <= 4.2) {
                  const arc = createBridgeSafeTurnArc(v, cross, newDir, v.laneIndex ?? 0);
                  if (arc) {
                    v.driveAxis = cross.axis;
                    v.roadCoord = cross.coord;
                    v.driveDir = newDir;
                    v.laneCoord = arc.newLaneCoord;
                    v.turnState = arc.turnState;
                    v.turnGraceTimer = 3.0;
                  } else {
                    v.turnGraceTimer = 1.4;
                  }
                }
              } else {
                v.turnGraceTimer = 1.1;
              }
            }
          }

          let crossBlocking = false;
          let adjLaneClear = true;
          const myExt = getVehicleHalfExtents(v);
          const adjLaneIndex: 0 | 1 = (v.laneIndex ?? 0) === 0 ? 1 : 0;
          const adjLaneCoord =
            (v.roadCoord ?? roadCoord) +
            getRightHandLaneOffset(v.driveAxis, v.driveDir, adjLaneIndex);

          for (const other of this.vehicles) {
            if (other === v || other.exploded || other.isHeld || other.isThrown) continue;
            const ox = other.body.position.x;
            const oz = other.body.position.z;
            if (Math.abs(other.body.position.y - v.body.position.y) > 2.4) continue;
            const otherExt = getVehicleHalfExtents(other);

            if (other.driveAxis === v.driveAxis && other.driveDir === v.driveDir && !other.turnState?.active) {
              const centerGap = v.driveAxis === 'z' ? (oz - vz) * v.driveDir : (ox - vx) * v.driveDir;
              const bumperGap = centerGap - (myExt.halfL + otherExt.halfL);
              if (Math.abs(other.laneCoord - v.laneCoord) <= myExt.halfW + otherExt.halfW + 0.45) {
                if (centerGap > 0 && bumperGap < nearestBumperGap) nearestBumperGap = bumperGap;
              } else if (Math.abs(other.laneCoord - adjLaneCoord) <= 2.6 && centerGap > -(myExt.halfL + otherExt.halfL + 4) && bumperGap < 11) {
                adjLaneClear = false;
              }
            } else {
              // Yield cleanly when another car / turning car occupies our path ahead
              const fwdDot = v.driveAxis === 'z' ? (oz - vz) * v.driveDir : (ox - vx) * v.driveDir;
              const latDist = v.driveAxis === 'z' ? Math.abs(ox - vx) : Math.abs(oz - vz);
              if (fwdDot > 1.2 && fwdDot < myExt.halfL + otherExt.halfL + 7.5 && latDist < Math.max(4.2, myExt.halfW + otherExt.halfL)) {
                crossBlocking = true;
              }
            }
          }

          // Overtake slow vehicles smoothly mid-block when adjacent lane is open and no cross hazard
          const modAlong = Math.abs(((along % 80) + 80) % 80);
          const midBlock = modAlong > 22 && modAlong < 58;
          if (nearestBumperGap < 7.5 && adjLaneClear && midBlock && !crossBlocking) {
            v.laneIndex = adjLaneIndex;
            v.laneCoord = adjLaneCoord;
          } else if (nearestBumperGap < 7.2) {
            targetSpeed *= THREE.MathUtils.clamp((nearestBumperGap - 2.6) / 4.6, 0, 1);
          }
          if (crossBlocking) {
            targetSpeed = 0;
          }

          // Yield cleanly if APEX stands right in the car's lane at ground level
          if (this.playerPos.y < roadFloorY + 2.5) {
            const pAlong =
              v.driveAxis === 'z'
                ? (this.playerPos.z - vz) * v.driveDir
                : (this.playerPos.x - vx) * v.driveDir;
            const pLat =
              v.driveAxis === 'z'
                ? Math.abs(this.playerPos.x - vx)
                : Math.abs(this.playerPos.z - vz);
            if (pAlong > 0 && pAlong < 8.5 && pLat < 2.2) {
              targetSpeed *= THREE.MathUtils.clamp((pAlong - 3.2) / 5.3, 0, 1);
            }
          }

          if (
            corridor?.hasSignals &&
            this.worldEnv.trafficSignals.shouldStop(v.driveAxis, v.driveDir, vx, vz)
          ) {
            targetSpeed = 0;
          }

          const fwdX = v.driveAxis === 'x' ? v.driveDir : 0;
          const fwdZ = v.driveAxis === 'z' ? v.driveDir : 0;
          const aheadH = Math.max(
            -0.15,
            this.worldEnv.getGroundHeightAt(vx + fwdX * 3.0, vz + fwdZ * 3.0, roadFloorY),
          );
          const roadPitch = -Math.atan2(aheadH - roadFloorY, 3.0);

          if (v.driveAxis === 'z') {
            const accelRate = targetSpeed < Math.abs(v.body.velocity.z) ? 14.0 : 6.4;
            v.body.velocity.z = THREE.MathUtils.lerp(
              v.body.velocity.z,
              v.driveDir * targetSpeed,
              Math.min(1, dt * accelRate),
            );
            const fwdAbs = Math.abs(v.body.velocity.z);
            const latGain = THREE.MathUtils.clamp(fwdAbs / 4.0, 0, 1);
            laneMergeErr = v.laneCoord - vx;
            const latVel = THREE.MathUtils.clamp(laneMergeErr * 2.3, -3.8, 3.8) * latGain;
            v.body.velocity.x = latVel;
            const mergeYaw = Math.atan2(latVel, v.driveDir * Math.max(2.2, fwdAbs));
            targetEuler.set(roadPitch, mergeYaw, 0, 'YXZ');
          } else {
            const accelRate = targetSpeed < Math.abs(v.body.velocity.x) ? 14.0 : 6.4;
            v.body.velocity.x = THREE.MathUtils.lerp(
              v.body.velocity.x,
              v.driveDir * targetSpeed,
              Math.min(1, dt * accelRate),
            );
            const fwdAbs = Math.abs(v.body.velocity.x);
            const latGain = THREE.MathUtils.clamp(fwdAbs / 4.0, 0, 1);
            laneMergeErr = v.laneCoord - vz;
            const latVel = THREE.MathUtils.clamp(laneMergeErr * 2.3, -3.8, 3.8) * latGain;
            v.body.velocity.z = latVel;
            const mergeYaw = Math.atan2(v.driveDir * Math.max(2.2, fwdAbs), latVel);
            targetEuler.set(roadPitch, mergeYaw, 0, 'YXZ');
          }
          mergeLeftVel = v.body.velocity.x * fwdZ - v.body.velocity.z * fwdX;

          targetQuat.setFromEuler(targetEuler);
          const curQuat = this.tmpVehQuat2.set(
            v.body.quaternion.x,
            v.body.quaternion.y,
            v.body.quaternion.z,
            v.body.quaternion.w,
          );
          curQuat.slerp(targetQuat, Math.min(1, dt * 8.5));
          v.body.quaternion.set(curQuat.x, curQuat.y, curQuat.z, curQuat.w);

          const wheelSpin = Math.hypot(v.body.velocity.x, v.body.velocity.z) * dt * 2.2;
          for (const w of v.wheels) {
            w.rotation.x += wheelSpin * ((w.userData.spinSign as number | undefined) ?? 1);
          }
          }

          // Expressive vehicle taillights (brake flare), amber turn signals, headlight ground cones & spring suspension!
          const curSpd = Math.hypot(v.body.velocity.x, v.body.velocity.z);
          const prevSpd = v.lastSpeed ?? curSpd;
          const accel = (curSpd - prevSpd) / Math.max(0.01, dt);
          v.lastSpeed = curSpd;
          const isBraking = targetSpeed < 1.2 || targetSpeed < curSpd - 0.85 || accel < -2.4;

          if (v.taillightMat) {
            v.taillightMat.color.setHex(isBraking ? 0xff1e3c : 0x680b18);
          }
          if (v.headlightBeam) {
            const lowLight = this.atmoMode !== 'noon' || this.isRaining;
            v.headlightBeam.visible = lowLight && distFromPlayer < 105 && v.hasDriver;
          }
          const blinkOn = Math.floor(this.elapsedTotal * 3.6) % 2 === 0;
          const turnSnap = activeTurnSnap ?? (v.turnState?.active ? v.turnState : null);
          let steerTarget = 0;
          let rollTarget = 0;
          if (turnSnap) {
            const crossZ =
              (turnSnap.ctrlX - turnSnap.startX) * (turnSnap.endZ - turnSnap.ctrlZ) -
              (turnSnap.ctrlZ - turnSnap.startZ) * (turnSnap.endX - turnSnap.ctrlX);
            const isLeftTurn = crossZ < 0;
            if (v.leftSignalMesh) v.leftSignalMesh.visible = isLeftTurn && blinkOn;
            if (v.rightSignalMesh) v.rightSignalMesh.visible = !isLeftTurn && blinkOn;
            steerTarget = isLeftTurn ? 0.34 : -0.34;
            rollTarget = (isLeftTurn ? 0.055 : -0.055) * THREE.MathUtils.clamp(curSpd / 14, 0, 1);
          } else if (Math.abs(laneMergeErr) > 0.42 && Math.abs(mergeLeftVel) > 0.35 && curSpd > 2.5) {
            const mergeLeft = mergeLeftVel > 0;
            if (v.leftSignalMesh) v.leftSignalMesh.visible = mergeLeft && blinkOn;
            if (v.rightSignalMesh) v.rightSignalMesh.visible = !mergeLeft && blinkOn;
            const mergeFrac = THREE.MathUtils.clamp(Math.abs(mergeLeftVel) / 3.8, 0, 1);
            steerTarget = (mergeLeft ? 0.16 : -0.16) * mergeFrac;
            rollTarget = (mergeLeft ? 0.026 : -0.026) * mergeFrac;
          } else {
            if (v.leftSignalMesh) v.leftSignalMesh.visible = false;
            if (v.rightSignalMesh) v.rightSignalMesh.visible = false;
          }
          const pitchTarget = isBraking && curSpd > 1.5 ? 0.036 : accel > 3.2 ? -0.024 : 0;
          v.suspPitch = THREE.MathUtils.lerp(v.suspPitch ?? 0, pitchTarget, Math.min(1, dt * 10));
          v.suspRoll = THREE.MathUtils.lerp(v.suspRoll ?? 0, rollTarget, Math.min(1, dt * 9));
          v.steerAngle = THREE.MathUtils.lerp(v.steerAngle ?? 0, steerTarget, Math.min(1, dt * 10));
          if (v.chassisGroup) {
            v.chassisGroup.rotation.x = v.suspPitch;
            v.chassisGroup.rotation.z = v.suspRoll;
          }
          if (v.driverMesh) {
            v.driverMesh.rotation.y = v.steerAngle * 0.35;
            v.driverMesh.rotation.z = -v.suspRoll * 0.65;
          }
          if (v.frontWheelPivots) {
            for (const fp of v.frontWheelPivots) fp.rotation.y = v.steerAngle;
          }

          if (v.hp !== undefined && v.hp < 65 && v.hp > 0) {
            v.smokeCooldown = (v.smokeCooldown ?? 0) - dt;
            if (v.smokeCooldown <= 0) {
              v.smokeCooldown = v.hp < 28 ? 0.14 : 0.32;
              this.spawnSparkBurst(
                new THREE.Vector3(vx + (Math.random() - 0.5) * 0.4, v.body.position.y + halfH + 0.2, vz),
                v.hp < 28 ? 0xff6b00 : 0x64748b,
                v.hp < 28 ? 2 : 1,
              );
              if (v.hp < 28) this.damageVehicle(v, 5.5);
            }
          }

          const carYaw =
            v.driveAxis === 'z'
              ? (v.driveDir > 0 ? 0 : Math.PI)
              : (v.driveDir > 0 ? Math.PI / 2 : -Math.PI / 2);
          if (isBraking && curSpd > 6.5 && accel < -9) {
            this.stampTireSkid(vx, roadFloorY, vz, carYaw);
          } else if (
            isBraking &&
            curSpd < 0.4 &&
            nearestBumperGap < 6 &&
            !(corridor?.hasSignals && this.worldEnv.trafficSignals.shouldStop(v.driveAxis, v.driveDir, vx, vz))
          ) {
            v.brakeHoldTimer = (v.brakeHoldTimer ?? 0) - dt;
            if ((v.brakeHoldTimer ?? 0) < -3.4 && distFromPlayer < 32) {
              v.brakeHoldTimer = 0;
              soundFX.playCarHorn(true);
            }
          }

          if (curSpd > 19) {
            const dxCam = vx - this.camera.position.x;
            const dzCam = vz - this.camera.position.z;
            // A flyover is not a close pass. Avoid starting the audio
            // device or generating tire noise for cars far below Apex.
            const distCam = Math.hypot(dxCam, v.body.position.y - this.camera.position.y, dzCam);
            if (distCam < 7.5 && distCam > 0.5) {
              const camRightX = Math.cos(this.camYaw);
              const camRightZ = -Math.sin(this.camYaw);
              const pan = (dxCam * camRightX + dzCam * camRightZ) / distCam;
              soundFX.playCarPassWhoosh(pan, curSpd, distCam);
            }
          }
        } else {
          v.body.collisionFilterMask = 1;
          if (v.headlightBeam) v.headlightBeam.visible = false;
          if (v.leftSignalMesh) v.leftSignalMesh.visible = false;
          if (v.rightSignalMesh) v.rightSignalMesh.visible = false;
          if (v.taillightMat) v.taillightMat.color.setHex(0x28050a);
          if (v.chassisGroup) v.chassisGroup.rotation.set(0, 0, 0);
        }
      } else if (v.isThrown) {
        const speed = v.body.velocity.length();
        this.shatterDestructiblesInRadius(
          new THREE.Vector3(v.body.position.x, v.body.position.y, v.body.position.z),
          Math.max(3.6, halfH * 2.4),
        );
        for (const z of this.zombies) {
          if (z.hp <= 0) continue;
          const d = Math.hypot(
            z.x - v.body.position.x,
            z.y + 1 - v.body.position.y,
            z.z - v.body.position.z,
          );
          if (d < 4.0 + halfH) {
            if (z.archetype === 'brute' || speed < 45) {
              this.detonateVehicle(v);
              break;
            } else {
              this.knockZombieBack(
                z,
                { x: v.body.velocity.x * 0.72, y: 18, z: v.body.velocity.z * 0.72 },
                1.05,
              );
            }
          }
        }

        const groundImpactY = this.worldEnv.getGroundHeightAt(v.body.position.x, v.body.position.z);
        if (
          !v.exploded &&
          (v.body.position.y <= groundImpactY + halfH + 0.22 ||
            speed < 20 ||
            this.worldEnv.queryBuildingAt(v.body.position.x, v.body.position.z, 1.8) !== null)
        ) {
          this.detonateVehicle(v);
        }
      }
    }

    // Enforce hard non-overlapping capsule collision between ALL active vehicles + nearby 32m-bucketed parked cars
    resolveActiveVehicleCollisions(this.vehicles);
    for (const v of this.vehicles) {
      if (v.exploded || v.isHeld || v.isThrown) continue;
      const { halfW, halfL } = getVehicleHalfExtents(v);
      const vgx = Math.floor(v.body.position.x / 32);
      const vgz = Math.floor(v.body.position.z / 32);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.parkedAssetGrid.get(((vgx + ox + 2048) << 12) ^ (vgz + oz + 2048));
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi++) {
            const a = bucket[bi];
            if (a.claimed) continue;
            const dx = v.body.position.x - a.x;
            const dz = v.body.position.z - a.z;
            const minD = halfW + a.halfW + 0.15;
            if (dx * dx + dz * dz < (halfL + a.halfL) ** 2) {
              const dist = Math.hypot(dx, dz) || 1;
              if (dist < minD) {
                const push = minD - dist;
                v.body.position.x += (dx / dist) * push;
                v.body.position.z += (dz / dist) * push;
                v.brakeHoldTimer = Math.max(v.brakeHoldTimer ?? 0, 0.35);
              }
            }
          }
        }
      }
    }

    // Sync visual car meshes cleanly after final collision resolution
    for (const v of this.vehicles) {
      if (v.isHeld) continue;
      if (v === this.drivingVehicle) {
        const { position, velocity } = v.body;
        this.playerPos.x = position.x;
        this.playerPos.z = position.z;
        this.drivingSpeed = velocity.x * Math.sin(this.playerYaw) +
          velocity.z * Math.cos(this.playerYaw);
        this.lastFrameSpeedKmh = Math.round(Math.abs(this.drivingSpeed) * 3.6);
      }
      const shape = v.body.shapes[0];
      const halfH = shape instanceof CANNON.Box ? shape.halfExtents.y : (v.halfHeight ?? 0.58);
      v.mesh.quaternion.set(
        v.body.quaternion.x,
        v.body.quaternion.y,
        v.body.quaternion.z,
        v.body.quaternion.w,
      );
      if (v.isThrown || (v.shoveTimer ?? 0) > 0) {
        const off = new THREE.Vector3(0, -halfH, 0).applyQuaternion(v.mesh.quaternion);
        v.mesh.position.set(
          v.body.position.x + off.x,
          v.body.position.y + off.y,
          v.body.position.z + off.z,
        );
      } else {
        v.mesh.position.set(v.body.position.x, v.body.position.y - halfH, v.body.position.z);
      }
    }
  }

  private recycleCarNearPlayer(v: WorldVehicle): void {
    v.exploded = false;
    v.isThrown = false;
    v.shoveTimer = 0;
    v.hasDriver = true;
    v.driverMesh.visible = !v.mesh.userData.isTripoVehicle;
    v.paintMat.color.setHex(v.originalColor);
    v.paintMat.roughness = (v.paintMat.userData.baseRoughness as number | undefined) ?? 0.20;
    v.paintMat.metalness = (v.paintMat.userData.baseMetalness as number | undefined) ?? 0.34;
    v.paintMat.clearcoat =
      (v.paintMat.userData.baseClearcoat as number | undefined) ?? (this.isMobileDevice ? 0 : 1.0);
    v.body.collisionResponse = true;
    v.body.collisionFilterGroup = 2;
    v.body.collisionFilterMask = 1;

    v.turnState = null;
    v.playerDriven = false;
    v.brakeHoldTimer = 0;
    v.hp = 100;
    v.suspPitch = 0;
    v.suspRoll = 0;
    v.steerAngle = 0;
    v.lastSpeed = v.baseSpeed;
    if (v.taillightMat) v.taillightMat.color.setHex(0x680b18);
    if (v.chassisGroup) v.chassisGroup.rotation.set(0, 0, 0);
    const maxSpawnRadius = this.isPhoneDevice ? 120 : this.formFactor === 'tablet' ? 176 : 198;
    const candidates = pickNearestRoadSpawns(
      this.playerPos.x,
      this.playerPos.z,
      this.isPhoneDevice ? 38 : 58,
      maxSpawnRadius,
      16,
      v.id + Math.floor(this.elapsedTotal * 3),
    );

    const shape = v.body.shapes[0];
    const halfH = shape instanceof CANNON.Box ? shape.halfExtents.y : (v.halfHeight ?? 0.58);

    if (candidates.length > 0) {
      let bestCand = candidates[Math.abs(v.id) % candidates.length];
      let bestClearance = -1;
      for (const cand of candidates) {
        let clearance = Number.POSITIVE_INFINITY;
        for (const other of this.vehicles) {
          if (other === v || other.exploded || other.isHeld || other.isThrown) continue;
          clearance = Math.min(
            clearance,
            Math.hypot(other.body.position.x - cand.x, other.body.position.z - cand.z),
          );
        }
        if (clearance > bestClearance) {
          bestClearance = clearance;
          bestCand = cand;
        }
      }
      v.driveAxis = bestCand.axis;
      v.roadCoord = bestCand.roadCoord;
      v.laneCoord = bestCand.laneCoord;
      v.laneIndex = bestCand.laneIndex;
      v.driveDir = bestCand.dir;
      v.turnGraceTimer = 1.2;
      const gy = Math.max(0, this.worldEnv.getGroundHeightAt(bestCand.x, bestCand.z, 20));
      v.body.position.set(bestCand.x, gy + halfH + 0.04, bestCand.z);
      const yaw =
        v.driveAxis === 'z'
          ? (v.driveDir > 0 ? 0 : Math.PI)
          : (v.driveDir > 0 ? Math.PI / 2 : -Math.PI / 2);
      v.body.quaternion.setFromEuler(0, yaw, 0);
      if (v.driveAxis === 'z') v.body.velocity.set(0, 0, v.driveDir * v.baseSpeed);
      else v.body.velocity.set(v.driveDir * v.baseSpeed, 0, 0);
      v.body.angularVelocity.set(0, 0, 0);
      return;
    }

    // Fallback when hovering over open ocean far from all roads
    let nearAveX = TRAFFIC_AVENUES_X[0];
    let bestDX = Infinity;
    for (const ax of TRAFFIC_AVENUES_X) {
      const d = Math.abs(this.playerPos.x - ax);
      if (d < bestDX) {
        bestDX = d;
        nearAveX = ax;
      }
    }
    let nearAveZ = TRAFFIC_AVENUES_Z[0];
    let bestDZ = Infinity;
    for (const az of TRAFFIC_AVENUES_Z) {
      const d = Math.abs(this.playerPos.z - az);
      if (d < bestDZ) {
        bestDZ = d;
        nearAveZ = az;
      }
    }
    const laneIdx = v.laneIndex ?? 0;
    const roadCoord = v.driveAxis === 'z' ? nearAveX : nearAveZ;
    v.roadCoord = roadCoord;
    v.laneCoord = roadCoord + getRightHandLaneOffset(v.driveAxis, v.driveDir, laneIdx);
    const cx = v.driveAxis === 'z' ? v.laneCoord : nearAveX + 64;
    const cz = v.driveAxis === 'z' ? nearAveZ + 64 : v.laneCoord;
    const gy = Math.max(0, this.worldEnv.getGroundHeightAt(cx, cz, 20));
    v.body.position.set(cx, gy + halfH + 0.04, cz);
    const yaw =
      v.driveAxis === 'z'
        ? (v.driveDir > 0 ? 0 : Math.PI)
        : (v.driveDir > 0 ? Math.PI / 2 : -Math.PI / 2);
    v.body.quaternion.setFromEuler(0, yaw, 0);
    v.body.velocity.set(
      v.driveAxis === 'x' ? v.driveDir * v.baseSpeed : 0,
      0,
      v.driveAxis === 'z' ? v.driveDir * v.baseSpeed : 0,
    );
    v.body.angularVelocity.set(0, 0, 0);
  }

  private updateCivilians(rawStepDt: number): void {
    this.civilianSpawnTimer -= rawStepDt;
    if (this.civilianSpawnTimer <= 0) {
      this.civilianSpawnTimer = 0.35;
      const maxCivs = getCityDensityBudget(this.populationTier).pedestrians;
      if (this.civilians.length < maxCivs && (!this.isFlying || this.playerPos.y - this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z) < 110)) {
        const spawnBurst = this.isPhoneDevice || this.qualityProfile.tier === 'low' ? 1 : 3;
        for (let i = 0; i < spawnBurst; i++) {
          this.spawnSidewalkCivilian();
        }
      }
    }

    this.maybeDeploySwatSquadFromBearcat(rawStepDt);

    const civCullDist = this.civilianRange;
    for (let i = this.civilians.length - 1; i >= 0; i--) {
      const civ = this.civilians[i];

      const distPlayer = Math.hypot(civ.x - this.playerPos.x, civ.z - this.playerPos.z);
      if (distPlayer > civCullDist && civ !== this.carrier?.person) {
        this.retainPursuit(civ);
        this.releaseCivilianRig(civ.rig);
        this.civilians.splice(i, 1);
        continue;
      }

      civ.rig.root.visible = this.actorVisible(civ.x, civ.rig.root.position.y, civ.z, distPlayer);
      const civLodTop = computeAnimationLod(distPlayer, this.animTick, civ.id, this.qualityProfile);
      syncCharacterShadowLod(civ.rig.root, civLodTop.castShadow);

      const staggerFarCiv =
        civ.deadTimer <= 0 &&
        !civ.isPolice &&
        !civ.endangered &&
        distPlayer > (this.isPhoneDevice ? 48 : 74);
      if (staggerFarCiv && ((civ.id & 1) !== (this.animTick & 1))) {
        if (civ.currentSpeed > 0.02 && civ.pauseTimer <= 0) {
          const stepX = civ.x + civ.dirX * civ.currentSpeed * rawStepDt;
          const stepZ = civ.z + civ.dirZ * civ.currentSpeed * rawStepDt;
          const prevG = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
          const nextG = this.worldEnv.getGroundHeightAt(stepX, stepZ, prevG);
          if (
            nextG >= -0.04 &&
            Math.abs(nextG - prevG) <= 0.8 &&
            !this.worldEnv.queryBuildingAt(stepX, stepZ, 0.5, prevG)
          ) {
            civ.x = stepX;
            civ.z = stepZ;
          }
          civ.rig.animPhase += humanCadenceStep(civ.currentSpeed, rawStepDt);
          const sC = Math.sin(civ.rig.animPhase);
          const hipDrop = -0.028 * sC * sC * THREE.MathUtils.clamp(civ.currentSpeed / 2.6, 0, 1);
          civ.rig.root.position.set(civ.x, Math.max(0, nextG) + hipDrop, civ.z);
        }
        if (civ.rig.root.visible && civLodTop.shouldAnimate) {
          animateHumanLocomotion(
            civ.rig.bones,
            civ.rig.animPhase,
            THREE.MathUtils.clamp(civ.currentSpeed / 4.8, 0, 1),
            false,
            this.elapsedTotal + civ.id,
            0,
            0,
            { skipFineDetail: true },
          );
        }
        continue;
      }
      const dt = rawStepDt;

      if (civ.deadTimer > 0) {
        civ.deadTimer -= dt;
        civ.deadVy -= 26 * dt;
        const nextDeadX = civ.x + civ.deadVx * dt;
        const nextDeadZ = civ.z + civ.deadVz * dt;
        const deadCar = resolveCharacterVsVehicles(nextDeadX, civ.deadY, nextDeadZ, 0.42, this.vehicles);
        const deadWall = this.worldEnv.resolveCharacterWallStep(
          civ.x,
          civ.z,
          deadCar.x,
          deadCar.z,
          0.44,
          civ.deadY,
        );
        civ.x = deadWall.x;
        civ.z = deadWall.z;
        if (deadWall.hitWall || deadCar.hit) {
          civ.deadVx *= -0.25;
          civ.deadVz *= -0.25;
        }
        civ.deadY += civ.deadVy * dt;
        const floorY = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
        if (civ.deadY <= floorY) {
          civ.deadY = floorY;
          civ.deadVy = 0;
          civ.deadVx *= 0.65;
          civ.deadVz *= 0.65;
        }
        const elapsedFall = Math.max(0, 4.8 - civ.deadTimer);
        const fallTilt = Math.min(1, 0.25 + elapsedFall * 3.8) * (Math.PI / 2);
        poseDeadHumanRagdoll(civ.rig.bones, civ.id);
        civ.rig.root.position.set(civ.x, civ.deadY + 0.08, civ.z);
        civ.rig.root.rotation.set(fallTilt, civ.heading, 0);
        if (civ.deadTimer <= 0) {
          civ.rig.root.rotation.set(0, 0, 0);
          this.releaseCivilianRig(civ.rig);
          this.civilians.splice(i, 1);
        }
        continue;
      }

      // Reset upright orientation when pooled rig starts alive
      civ.rig.root.rotation.x = 0;
      civ.rig.root.rotation.z = 0;

      // Vehicles hitting pedestrians kill them realistically on impact!
      const civGroundNow = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
      let hitByCar = false;
      for (const v of this.vehicles) {
        if (v.exploded || v.isHeld) continue;
        if (
          Math.abs(v.body.position.x - civ.x) < 8.5 &&
          Math.abs(v.body.position.z - civ.z) < 8.5 &&
          testVehicleHitCharacter(v, civ.x, civGroundNow, civ.z)
        ) {
          this.killCivilianByVehicle(civ, v);
          hitByCar = true;
          break;
        }
      }
      if (hitByCar) continue;

      if (civ.rescuedTimer > 0) {
        civ.rescuedTimer -= dt;
        civ.rig.beaconMesh.visible = false;
        if (civ.rescuedTimer <= 0) {
          this.releaseCivilianRig(civ.rig);
          this.civilians.splice(i, 1);
          continue;
        }
      } else {
        civ.panicTimer = Math.max(0, civ.panicTimer - dt);
        civ.aimHoldTimer = Math.max(0, civ.aimHoldTimer - dt);
        civ.recoilTimer = Math.max(0, civ.recoilTimer - dt);
        civ.wallSteerTimer = Math.max(0, (civ.wallSteerTimer ?? 0) - dt);
        civ.grappleSlowTimer = Math.max(0, (civ.grappleSlowTimer ?? 0) - dt);

        // Keep sticky target lock on current live zombie unless another is clearly closer (prevents rapid head snapping)
        let nearestZ: ActiveZombie | null = null;
        let nearestDist = civ.isPolice ? 36 : 28;
        if (civ.isPolice && civ.shotTargetId !== null) {
          const currentTarget = this.zombies.find((z) => z.id === civ.shotTargetId && z.hp > 0);
          if (currentTarget) {
            const curDist = Math.hypot(currentTarget.x - civ.x, currentTarget.z - civ.z);
            if (curDist < 38) {
              nearestZ = currentTarget;
              nearestDist = curDist;
            }
          }
        }
        for (const z of this.zombies) {
          if (z.hp <= 0 || z === nearestZ) continue;
          const dz = Math.hypot(z.x - civ.x, z.z - civ.z);
          const switchMargin = nearestZ ? (dz < 6.2 ? 0.6 : 2.4) : 0;
          if (dz < nearestDist - switchMargin) {
            nearestDist = dz;
            nearestZ = z;
          }
        }

        civ.underAttack = !civ.isPolice && nearestZ !== null;
        civ.endangered = civ === this.carrier?.person || civ.underAttack || (!civ.isPolice && civ.panicTimer > 0);
        civ.rig.beaconMesh.visible = civ.endangered;
        civ.rig.beaconMesh.rotation.y += dt * 4;
        civ.rig.beaconMesh.position.y = 2.15 + Math.sin(this.elapsedTotal * 6) * 0.14;

        let policeTargetSpeed = 0;
        let policeAimWanted = false;
        let policeFaceVelocity = false;
        let pendingPoliceShotTarget: ActiveZombie | null = null;

        if (civ.isPolice && nearestZ) {
          const towardX = nearestZ.x - civ.x;
          const towardZ = nearestZ.z - civ.z;
          const distance = Math.hypot(towardX, towardZ) || 1;
          const dirToX = towardX / distance;
          const dirToZ = towardZ / distance;
          civ.shotTargetId = nearestZ.id;
          civ.shootCooldown = Math.max(0, civ.shootCooldown - dt);

          const dyAim = nearestZ.y + 1.15 - (civGroundNow + 1.42);
          civ.aimPitch = THREE.MathUtils.clamp(
            Math.atan2(dyAim, Math.max(1.5, distance)),
            -0.45,
            0.45,
          );

          const state = stepPoliceTacticalState(civ.policeState, distance);
          civ.policeState = state;
          const wallSteering = (civ.wallSteerTimer ?? 0) > 0 && state !== 'engage';

          if (state === 'reposition') {
            // Break away smoothly facing velocity with wide 5..9m hysteresis to avoid spin-jitter
            if (!wallSteering) {
              civ.targetDirX = -dirToX;
              civ.targetDirZ = -dirToZ;
            }
            policeTargetSpeed = 4.35;
            policeAimWanted = false;
            policeFaceVelocity = true;
            civ.aimHoldTimer = Math.min(civ.aimHoldTimer, 0.14);
          } else if (state === 'advance') {
            // Jog/sprint into 17.5m engagement pocket while facing travel path around obstacles
            if (!wallSteering) {
              civ.targetDirX = dirToX;
              civ.targetDirZ = dirToZ;
            }
            policeTargetSpeed = distance > 24.5 ? 4.35 : 3.25;
            policeAimWanted = distance <= 22.0;
            policeFaceVelocity = true;
          } else {
            // Planted tactical shooting pocket (up to 21.5m hysteresis): face target & fire steadily
            civ.targetDirX = dirToX;
            civ.targetDirZ = dirToZ;
            policeTargetSpeed = 0;
            policeAimWanted = true;
            civ.aimHoldTimer = Math.max(civ.aimHoldTimer, 0.35);
            const movingOpposite =
              civ.currentSpeed > 1.35 && civ.dirX * dirToX + civ.dirZ * dirToZ < 0.25;
            policeFaceVelocity = movingOpposite;
          }

          const targetYaw = Math.atan2(dirToX, dirToZ);
          const facingError = Math.abs(shortestAngleDelta(civ.heading, targetYaw));
          if (state === 'engage' && distance <= 21.5) {
            const shotBlocked =
              this.findPoliceShotWallHit(
                civ.x,
                civGroundNow + 1.44,
                civ.z,
                nearestZ.x,
                nearestZ.y + 1.12,
                nearestZ.z,
              ) !== null;
            if (shotBlocked) {
              // Sidestep cleanly around building corners rather than firing bullets into concrete walls
              const side = civ.id % 2 === 0 ? 1 : -1;
              civ.targetDirX = -dirToZ * side;
              civ.targetDirZ = dirToX * side;
              policeTargetSpeed = 2.8;
              policeAimWanted = false;
              policeFaceVelocity = true;
            } else if (
              civ.shootCooldown <= 0 &&
              civ.aimBlend >= 0.88 &&
              facingError < 0.42
            ) {
              civ.shootCooldown = 0.92 + Math.random() * 0.28;
              civ.recoilTimer = 0.22;
              civ.aimHoldTimer = 1.05;
              pendingPoliceShotTarget = nearestZ;
            }
          }
        } else if (nearestZ) {
          civ.panicTimer = Math.max(civ.panicTimer, 4.5);
          civ.shotTargetId = null;
          const awayX = civ.x - nearestZ.x;
          const awayZ = civ.z - nearestZ.z;
          const al = Math.hypot(awayX, awayZ) || 1;
          civ.targetDirX = awayX / al;
          civ.targetDirZ = awayZ / al;
          civ.pauseTimer = 0;

          if (
            isCivilianWithinRescueRange(
              civ.x,
              civGroundNow,
              civ.z,
              this.playerPos.x,
              this.playerPos.y,
              this.playerPos.z,
              7.0,
            )
          ) {
            this.completeCivilianRescue(civ);
          }
        } else if (civ.panicTimer > 0) {
          // Still fleeing terror away from outbreak even after breaking immediate zombie line-of-sight
          civ.shotTargetId = null;
          civ.pauseTimer = 0;
        } else {
          civ.wanderTimer -= dt;
          if (civ.pauseTimer > 0) {
            civ.pauseTimer = Math.max(0, civ.pauseTimer - dt);
          } else if (civ.wanderTimer <= 0) {
            civ.wanderTimer = 5 + Math.random() * 6;
            if (Math.random() < 0.22) {
              civ.pauseTimer = 1.4 + Math.random() * 2.2;
            }
            civ.speed = civ.isPolice
              ? Math.random() < 0.16
                ? 2.85 + Math.random() * 0.55
                : 1.55 + Math.random() * 0.65
              : Math.random() < 0.12
                ? 3.1 + Math.random() * 0.75
                : 1.35 + Math.random() * 0.9;
            // Keep calm pedestrians centered inside the 360° concrete sidewalk promenade (~16.1m offset, dead-center between 13.0m curbs & 19.2m building podiums)
            const modX = ((civ.x % 80) + 80) % 80;
            const modZ = ((civ.z % 80) + 80) % 80;
            const distX = Math.min(modX, 80 - modX);
            const distZ = Math.min(modZ, 80 - modZ);
            if (distX >= 13.2 && distX <= 19.0 && distZ > 15) {
              const steerX = (16.1 - distX) * (modX < 40 ? 0.16 : -0.16);
              const baseZ = civ.dirZ >= 0 ? 1 : -1;
              const len = Math.hypot(steerX, baseZ) || 1;
              civ.targetDirX = steerX / len;
              civ.targetDirZ = baseZ / len;
            } else if (distZ >= 13.2 && distZ <= 19.0 && distX > 15) {
              const steerZ = (16.1 - distZ) * (modZ < 40 ? 0.16 : -0.16);
              const baseX = civ.dirX >= 0 ? 1 : -1;
              const len = Math.hypot(baseX, steerZ) || 1;
              civ.targetDirX = baseX / len;
              civ.targetDirZ = steerZ / len;
            } else {
              const turn = (Math.random() - 0.5) * 0.45;
              const cos = Math.cos(turn);
              const sin = Math.sin(turn);
              const x = civ.targetDirX * cos - civ.targetDirZ * sin;
              const z = civ.targetDirX * sin + civ.targetDirZ * cos;
              civ.targetDirX = x;
              civ.targetDirZ = z;
            }
          }
          civ.shotTargetId = null;
          if (civ.isPolice) civ.policeState = 'patrol';
        }

        let desiredX = civ.targetDirX;
        let desiredZ = civ.targetDirZ;
        if ((civ.wallSteerTimer ?? 0) > 0 && (!civ.isPolice || civ.policeState !== 'engage')) {
          desiredX = civ.wallSteerX ?? civ.targetDirX;
          desiredZ = civ.wallSteerZ ?? civ.targetDirZ;
        }

        const wantAim = civ.isPolice && (policeAimWanted || civ.aimHoldTimer > 0) ? 1 : 0;
        const aimRate = wantAim > civ.aimBlend ? 7.8 : 4.4;
        civ.aimBlend = THREE.MathUtils.clamp(
          civ.aimBlend + Math.sign(wantAim - civ.aimBlend) * Math.min(Math.abs(wantAim - civ.aimBlend), aimRate * dt),
          0,
          1,
        );

        const inCombatPolice = civ.isPolice && civ.shotTargetId !== null;
        let targetSpeed =
          civ.rescuedTimer > 0 || civ.pauseTimer > 0
            ? 0
            : (civ.grappleSlowTimer ?? 0) > 0
              ? 1.1
              : inCombatPolice
                ? policeTargetSpeed
                : civ.isPolice
                  ? Math.max(1.45, civ.speed)
                  : civ.endangered
                    ? 5.8
                    : this.isRaining
                      ? civ.speed * 1.32
                      : civ.speed;

        for (const other of this.civilians) {
          if (other === civ || other.deadTimer > 0) continue;
          const ox = civ.x - other.x;
          const oz = civ.z - other.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > 0.0001 && dSq < 3.0 * 3.0) {
            const distance = Math.sqrt(dSq);
            const push = (3.0 - distance) / 3.0;
            desiredX += (ox / distance) * push * (civ.endangered ? 1.8 : 0.7);
            desiredZ += (oz / distance) * push * (civ.endangered ? 1.8 : 0.7);
          }
        }
        const desiredLength = Math.hypot(desiredX, desiredZ);
        if (desiredLength > 0.001) {
          desiredX /= desiredLength;
          desiredZ /= desiredLength;
        }
        const obeyTrafficRules = !civ.endangered && !inCombatPolice;
        if (targetSpeed > 0 && obeyTrafficRules) {
          // Calm pedestrians & patrolling officers strictly obey signalized crosswalks & wait behind curbs
          const modX = ((civ.x % 80) + 80) % 80;
          const modZ = ((civ.z % 80) + 80) % 80;
          const distX = Math.min(modX, 80 - modX);
          const distZ = Math.min(modZ, 80 - modZ);
          if (distX < 24 && distZ < 24) {
            const nearCurbX = distX >= 12.4 && distX <= 18.6;
            const nearCurbZ = distZ >= 12.4 && distZ <= 18.6;
            const crossingX = nearCurbX && distX - Math.abs(desiredX) * 0.8 < 13.3;
            const crossingZ = nearCurbZ && distZ - Math.abs(desiredZ) * 0.8 < 13.3;
            for (const candAxis of ['x', 'z'] as const) {
              if ((candAxis === 'x' && !crossingX) || (candAxis === 'z' && !crossingZ)) continue;
              const waitSignal = this.worldEnv.trafficSignals.shouldPedestrianWait
                ? this.worldEnv.trafficSignals.shouldPedestrianWait(candAxis, civ.x, civ.z)
                : this.worldEnv.trafficSignals.shouldStop(
                    candAxis,
                    Math.sign(candAxis === 'x' ? desiredX : desiredZ) || 1,
                    civ.x,
                    civ.z,
                  );
              let carInCrosswalk = false;
              if (!waitSignal) {
                const crossAxis = candAxis === 'x' ? 'z' : 'x';
                for (const v of this.vehicles) {
                  if (v.exploded || v.isHeld) continue;
                  const speed = Math.hypot(v.body.velocity.x, v.body.velocity.z);
                  if (speed < 1.8) continue;
                  if (v.driveAxis === crossAxis && Math.hypot(v.body.position.x - civ.x, v.body.position.z - civ.z) < 28) {
                    carInCrosswalk = true;
                    break;
                  }
                }
              }
              if (waitSignal || carInCrosswalk) {
                targetSpeed = 0;
                break;
              }
            }
          }
        }

        const accelRate = civ.endangered || inCombatPolice ? 8.4 : 2.8;
        const decelRate = inCombatPolice && civ.policeState === 'engage' ? 9.5 : 5.8;
        const velocity = approachPlanarVelocity(
          { x: civ.dirX * civ.currentSpeed, z: civ.dirZ * civ.currentSpeed },
          { x: desiredX * targetSpeed, z: desiredZ * targetSpeed },
          accelRate,
          decelRate,
          dt,
        );
        civ.currentSpeed = Math.hypot(velocity.x, velocity.z);
        if (civ.currentSpeed > 0.025) {
          civ.dirX = velocity.x / civ.currentSpeed;
          civ.dirZ = velocity.z / civ.currentSpeed;
        }

        const prevGround = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
        let nx = civ.x + velocity.x * dt;
        let nz = civ.z + velocity.z * dt;
        if (obeyTrafficRules) {
          const clamped = constrainCalmPedestrianStep(civ.x, civ.z, nx, nz);
          nx = clamped.x;
          nz = clamped.z;
          if (clamped.hitCurb) {
            // Turn cleanly along the sidewalk instead of continually pushing into traffic
            const oldX = civ.targetDirX;
            civ.targetDirX = -civ.targetDirZ;
            civ.targetDirZ = oldX;
          }
        }
        const civCarStep = resolveCharacterVsVehicles(
          nx,
          prevGround,
          nz,
          0.44,
          this.vehicles,
          desiredX,
          desiredZ,
        );
        if (civCarStep.hit) {
          civ.wallSteerX = civCarStep.hit.tangentX;
          civ.wallSteerZ = civCarStep.hit.tangentZ;
          civ.wallSteerTimer = Math.max(civ.wallSteerTimer ?? 0, 0.55);
          if (!inCombatPolice) {
            civ.targetDirX = civCarStep.hit.tangentX;
            civ.targetDirZ = civCarStep.hit.tangentZ;
          }
        }
        const civWallStep = this.worldEnv.resolveCharacterWallStep(
          civ.x,
          civ.z,
          civCarStep.x,
          civCarStep.z,
          0.48,
          prevGround,
        );
        const postCivCar = civWallStep.hitWall
          ? resolveCharacterVsVehicles(civWallStep.x, prevGround, civWallStep.z, 0.44, this.vehicles)
          : civCarStep;
        const resolvedCivX = civWallStep.hitWall ? postCivCar.x : civWallStep.x;
        const resolvedCivZ = civWallStep.hitWall ? postCivCar.z : civWallStep.z;
        const resolvedGround = this.worldEnv.getGroundHeightAt(resolvedCivX, resolvedCivZ, prevGround);

        if (resolvedGround >= -0.04 && Math.abs(resolvedGround - prevGround) <= 1.8) {
          civ.x = resolvedCivX;
          civ.z = resolvedCivZ;
          if (civWallStep.hitWall) {
            const t1x = -civWallStep.normalZ;
            const t1z = civWallStep.normalX;
            const sign = t1x * desiredX + t1z * desiredZ >= 0 ? 1 : -1;
            const tx = t1x * sign;
            const tz = t1z * sign;
            civ.wallSteerX = tx;
            civ.wallSteerZ = tz;
            civ.wallSteerTimer = Math.max(civ.wallSteerTimer ?? 0, 0.55);
            if (!inCombatPolice) {
              civ.targetDirX = tx;
              civ.targetDirZ = tz;
            }
          }
        } else {
          const side = civ.id % 2 === 0 ? 1 : -1;
          const perpX = -civ.targetDirZ * side;
          const perpZ = civ.targetDirX * side;
          const plen = Math.hypot(perpX, perpZ) || 1;
          civ.targetDirX = perpX / plen;
          civ.targetDirZ = perpZ / plen;
          civ.wallSteerX = civ.targetDirX;
          civ.wallSteerZ = civ.targetDirZ;
          civ.wallSteerTimer = 0.65;
          civ.currentSpeed *= 0.45;
        }

        // Biomechanical gait cadence locked cleanly to speed so standing still stays rock-steady
        civ.rig.animPhase += humanCadenceStep(civ.currentSpeed, dt);

        const standY = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
        const sCiv = Math.sin(civ.rig.animPhase);
        const civHipDrop = -0.028 * sCiv * sCiv * THREE.MathUtils.clamp(civ.currentSpeed / 2.6, 0, 1);
        civ.rig.root.position.set(civ.x, standY + civHipDrop, civ.z);
        let desiredHeading = civ.heading;
        if (civ.currentSpeed > 0.15) {
          desiredHeading = Math.atan2(civ.dirX, civ.dirZ);
        }
        if (civ.isPolice && civ.shotTargetId !== null && !policeFaceVelocity) {
          const target = this.zombies.find((candidate) => candidate.id === civ.shotTargetId);
          if (target) desiredHeading = Math.atan2(target.x - civ.x, target.z - civ.z);
        }
        const prevCivHeading = civ.heading;
        civ.heading = approachAngle(
          civ.heading,
          desiredHeading,
          civ.endangered || civ.isPolice ? 7.6 : 5.2,
          dt,
        );
        civ.rig.root.rotation.y = civ.heading;
        const civYawRate = shortestAngleDelta(prevCivHeading, civ.heading) / Math.max(0.001, dt);
        const civTurnBank = THREE.MathUtils.clamp(
          civYawRate * 0.14 * THREE.MathUtils.clamp(civ.currentSpeed / 3.0, 0, 1),
          -1,
          1,
        );

        const civLod = computeAnimationLod(distPlayer, this.animTick, civ.id, this.qualityProfile);
        syncCharacterShadowLod(civ.rig.root, civLod.castShadow);
        const activeGrapple = (civ.grappleSlowTimer ?? 0) > 0;
        const nearSmoothCivDist = this.isPhoneDevice ? 34 : 52;
        if (civ.rig.root.visible && (
          civLod.shouldAnimate ||
          distPlayer < nearSmoothCivDist ||
          civ.endangered ||
          activeGrapple ||
          (civ.isPolice && civ.aimBlend > 0.04)
        )) {
          let civHeadYaw = 0;
          let civHeadPitch = 0;
          if (!civLod.skipFineDetail && !civ.isPolice && distPlayer < 16 && distPlayer > 0.8) {
            const yawToHero = Math.atan2(this.playerPos.x - civ.x, this.playerPos.z - civ.z);
            const relGaze = shortestAngleDelta(civ.heading, yawToHero);
            if (Math.abs(relGaze) < 1.35) {
              const lookW = (1 - distPlayer / 16) * (1 - THREE.MathUtils.clamp(civ.panicTimer / 3, 0, 1) * 0.5);
              civHeadYaw = THREE.MathUtils.clamp(relGaze, -0.72, 0.72) * lookW;
              civHeadPitch = THREE.MathUtils.clamp(
                Math.atan2(this.playerPos.y - standY, distPlayer) * 0.65,
                -0.25,
                0.48,
              ) * lookW;
            }
          }
          const civPanic = !civ.isPolice ? THREE.MathUtils.clamp(civ.panicTimer / 2.6, 0, 1) : 0;
          const civDistress =
            !civ.isPolice && civ.endangered && civ.currentSpeed < 0.85 && distPlayer < 26 ? 1 : 0;
          const pv = civ.rig.propVariant ?? -1;
          const actKind: 'none' | 'phone' | 'coffee' | 'watch' =
            pv === 0 ? 'phone' : pv === 1 ? 'coffee' : civ.id % 2 === 0 ? 'watch' : 'none';
          const actBlend =
            civ.pauseTimer > 0.05
              ? THREE.MathUtils.clamp(civ.pauseTimer / 0.4, 0, 1)
              : pv === 0 && civ.currentSpeed < 1.75
                ? 0.48
                : 0;
          const heroProx = distPlayer < 12 ? 1 - distPlayer / 12 : 0;

          animateHumanLocomotion(
            civ.rig.bones,
            civ.rig.animPhase,
            THREE.MathUtils.clamp(civ.currentSpeed / 4.8, 0, 1),
            false,
            this.elapsedTotal + civ.id,
            civHeadYaw,
            civHeadPitch,
            civ.isPolice
              ? {
                  turnBank: civTurnBank,
                  leftArmAim: civ.aimBlend,
                  leftArmPitch: civ.aimPitch,
                  leftArmRecoil: THREE.MathUtils.clamp(civ.recoilTimer / 0.22, 0, 1),
                  faceMeshes: civ.rig.faceMeshes,
                  skipFineDetail: civLod.skipFineDetail,
                }
              : {
                  turnBank: civTurnBank,
                  panicLevel: civPanic,
                  distressWave: civDistress,
                  faceMeshes: civ.rig.faceMeshes,
                  idleActivity: actKind,
                  activityBlend: actBlend,
                  inRain: this.isRaining,
                  isGrappled: activeGrapple,
                  heroProximity: heroProx,
                  skipFineDetail: civLod.skipFineDetail && !civ.endangered && !activeGrapple,
                },
          );
        }
        if (pendingPoliceShotTarget) {
          this.firePoliceShot(civ, pendingPoliceShotTarget);
        }
        continue;
      }

      // Post-rescue sprint away from player (rescuedTimer > 0)
      const desiredX = civ.targetDirX;
      const desiredZ = civ.targetDirZ;
      const velocity = approachPlanarVelocity(
        { x: civ.dirX * civ.currentSpeed, z: civ.dirZ * civ.currentSpeed },
        { x: 0, z: 0 },
        3.5,
        5.8,
        dt,
      );
      civ.currentSpeed = Math.hypot(velocity.x, velocity.z);
      const rescuedGround = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
      const rescCar = resolveCharacterVsVehicles(
        civ.x + velocity.x * dt,
        rescuedGround,
        civ.z + velocity.z * dt,
        0.44,
        this.vehicles,
        desiredX,
        desiredZ,
      );
      const rescWall = this.worldEnv.resolveCharacterWallStep(
        civ.x,
        civ.z,
        rescCar.x,
        rescCar.z,
        0.48,
        rescuedGround,
      );
      civ.x = rescWall.x;
      civ.z = rescWall.z;
      civ.rig.animPhase += humanCadenceStep(civ.currentSpeed, dt);
      const rescuedLod = computeAnimationLod(distPlayer, this.animTick, civ.id, this.qualityProfile);
      syncCharacterShadowLod(civ.rig.root, rescuedLod.castShadow);
      if (rescuedLod.shouldAnimate || distPlayer < (this.isPhoneDevice ? 34 : 52)) {
        animateHumanLocomotion(
          civ.rig.bones,
          civ.rig.animPhase,
          THREE.MathUtils.clamp(civ.currentSpeed / 4.8, 0, 1),
          false,
          this.elapsedTotal + civ.id,
          0,
          0,
          { skipFineDetail: rescuedLod.skipFineDetail },
        );
      }
      const standY = Math.max(0, this.worldEnv.getGroundHeightAt(civ.x, civ.z, 0));
      const sResc = Math.sin(civ.rig.animPhase);
      const rescHipDrop = -0.028 * sResc * sResc * THREE.MathUtils.clamp(civ.currentSpeed / 2.6, 0, 1);
      civ.rig.root.position.set(civ.x, standY + rescHipDrop, civ.z);
      const desiredHeading = Math.atan2(desiredX, desiredZ);
      civ.heading = approachAngle(civ.heading, desiredHeading, 5.4, dt);
      civ.rig.root.rotation.y = civ.heading;
    }
  }

  private maybeDeploySwatSquadFromBearcat(dt: number): void {
    if (!this.glbs || this.pendingSpawnQueue.length > 0) return;
    this.swatDeployCooldown -= dt;
    if (this.swatDeployCooldown > 0) return;
    this.swatDeployCooldown = this.wantedLevel >= 2 ? 7.5 : 11.5;

    const budget = getCityDensityBudget(this.populationTier);
    const swatOverflow = this.patrolReserveSize;
    const activePolice = this.civilians.filter((c) => c.isPolice && c.deadTimer <= 0).length;
    if (activePolice >= budget.policeOfficers + swatOverflow || this.civilians.length >= budget.pedestrians + swatOverflow) {
      return;
    }

    // Find a nearby patrolling SWAT BearCat APC or SWAT Tactical Interceptor close to active zombies or Wanted player
    for (const v of this.vehicles) {
      if (
        (v.vehicleKind !== 'swat_apc' && v.vehicleKind !== 'swat_cruiser') ||
        v.exploded ||
        v.isHeld ||
        v.isThrown ||
        v.playerDriven
      ) {
        continue;
      }
      const vx = v.body.position.x;
      const vz = v.body.position.z;
      const distHero = Math.hypot(vx - this.playerPos.x, vz - this.playerPos.z);
      if (distHero < 14 || distHero > 68) continue;

      let threatX = this.playerPos.x;
      let threatZ = this.playerPos.z;
      let hasThreat = this.wantedLevel >= 2;
      if (!hasThreat) {
        for (const z of this.zombies) {
          if (z.hp <= 0) continue;
          if (Math.hypot(z.x - vx, z.z - vz) < 34) {
            threatX = z.x;
            threatZ = z.z;
            hasThreat = true;
            break;
          }
        }
      }
      if (!hasThreat) continue;

      // Brake the SWAT BearCat APC to a tactical stop while 2 SWAT operators disembark out the rear doors!
      v.brakeHoldTimer = Math.max(v.brakeHoldTimer ?? 0, 3.2);
      v.body.velocity.x *= 0.15;
      v.body.velocity.z *= 0.15;

      const yaw = v.mesh.rotation.y;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      const deployBack = getVehicleHalfExtents(v).halfL + 1.05;
      for (let slot = 0; slot < 2; slot++) {
        const lat = slot === 0 ? -1.05 : 1.05;
        const sx = vx - fwdX * deployBack + rightX * lat;
        const sz = vz - fwdZ * deployBack + rightZ * lat;
        const gh = this.worldEnv.getGroundHeightAt(sx, sz, 0);
        if (gh < -0.05 || this.worldEnv.queryBuildingAt(sx, sz, 0.85, gh)) continue;

        // Alternate seed parity so slot 0 spawns `swat_agent_tripo` and slot 1 spawns `scifi_soldier_tripo`
        const rawId = this.nextEntityId++;
        const swatSeed = rawId - (rawId % 3) + (slot % 2);
        const rig = this.acquireCivilianRig(swatSeed, true);
        const groundY = Math.max(0, gh);
        rig.root.position.set(sx, groundY, sz);

        const toThreatX = threatX - sx;
        const toThreatZ = threatZ - sz;
        const tLen = Math.hypot(toThreatX, toThreatZ) || 1;
        const dx = toThreatX / tLen;
        const dz = toThreatZ / tLen;
        const heading = Math.atan2(dx, dz);
        rig.root.rotation.y = heading;

        this.civilians.push({
          id: rawId,
          rig,
          x: sx,
          z: sz,
          dirX: dx,
          dirZ: dz,
          targetDirX: dx,
          targetDirZ: dz,
          speed: 2.1,
          currentSpeed: 1.6,
          heading,
          wanderTimer: 5,
          pauseTimer: 0,
          hp: 9,
          panicTimer: 0,
          deadTimer: 0,
          deadY: groundY,
          deadVx: 0,
          deadVy: 0,
          deadVz: 0,
          isPolice: true,
          shootCooldown: 0.25 + slot * 0.2,
          shotTargetId: null,
          aimBlend: 0.65,
          aimHoldTimer: 1.2,
          recoilTimer: 0,
          aimPitch: 0,
          endangered: false,
          underAttack: false,
          rescuedTimer: 0,
        });
      }
      break;
    }
  }

  private findPoliceShotWallHit(
    sx: number,
    sy: number,
    sz: number,
    ex: number,
    ey: number,
    ez: number,
  ): { x: number; y: number; z: number } | null {
    return findSegmentObstruction(sx, sy, sz, ex, ey, ez, (px, py, pz) =>
      Boolean(this.worldEnv.queryBuildingAt(px, pz, 0.28, py)),
    );
  }

  private shotTracer(start: THREE.Vector3, end: THREE.Vector3) {
    const tracer = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([start, end]),
      new THREE.LineBasicMaterial({ color: 0xffe8a3, transparent: true, opacity: .95 }),
    );
    this.scene.add(tracer);
    this.vfxList.push({ mesh: tracer, age: 0, lifetime: .075, fadeOpacity: true });
  }

  private firePoliceShot(officer: ActiveCivilian, zombie: ActiveZombie): void {
    if (zombie.hp <= 0) return;
    officer.rig.root.updateMatrixWorld(true);
    let start: THREE.Vector3;
    if (officer.rig.bones.leftHand) {
      start = officer.rig.bones.leftHand.bone.localToWorld(new THREE.Vector3(0, 0.175, 0));
    } else {
      const groundY = Math.max(0, this.worldEnv.getGroundHeightAt(officer.x, officer.z, 0));
      start = new THREE.Vector3(
        officer.x + Math.sin(officer.heading) * 0.56,
        groundY + 1.44,
        officer.z + Math.cos(officer.heading) * 0.56,
      );
    }
    const targetPos = new THREE.Vector3(zombie.x, zombie.y + 1.12, zombie.z);
    const wallHit = this.findPoliceShotWallHit(
      start.x,
      start.y,
      start.z,
      targetPos.x,
      targetPos.y,
      targetPos.z,
    );
    const end = wallHit
      ? new THREE.Vector3(wallHit.x, wallHit.y, wallHit.z)
      : targetPos;
    this.shotTracer(start, end);
    soundFX.playPoliceGunshot(
      Math.hypot(
        officer.x - this.playerPos.x,
        officer.z - this.playerPos.z,
      ),
    );
    if (wallHit) {
      this.spawnSparkBurst(end, 0xcbd5e1, 4);
      return;
    }
    this.spawnSparkBurst(end, 0xffb04a, 3);

    const knockX = zombie.x - officer.x;
    const knockZ = zombie.z - officer.z;
    const length = Math.hypot(knockX, knockZ) || 1;
    this.damageZombie(
      zombie,
      zombie.maxHp * POLICE_SHOT_DAMAGE_FRACTION,
      new THREE.Vector3((knockX / length) * 1.5, 0.7, (knockZ / length) * 1.5),
    );
  }

  private updateRovingHordesAndZombies(rawStepDt: number): void {
    if (this.apocalypse && !this.zombies.length && !this.distantZombies.length) return;
    const pursuitRange = this.apocalypse ? 95 : 40;
    this.restoreNearbyZombies();
    for (const horde of this.rovingHordes) {
      const distHero = Math.hypot(
        this.playerPos.x - horde.x,
        this.playerPos.z - horde.z,
      );
      if (distHero > this.zombieRange) continue;
      if (distHero < pursuitRange + 2 && this.playerPos.y < 18 +
          (this.apocalypse ? this.worldEnv.getGroundHeightAt(horde.x, horde.z, 0) : 0)) {
        const dx = this.playerPos.x - horde.x;
        const dz = this.playerPos.z - horde.z;
        const d = Math.hypot(dx, dz) || 1;
        horde.dirX = dx / d;
        horde.dirZ = dz / d;
      }

      const hnx = horde.x + horde.dirX * horde.speed * rawStepDt;
      const hnz = horde.z + horde.dirZ * horde.speed * rawStepDt;
      if (
        !this.worldEnv.queryBuildingAt(hnx, hnz, 3.0) &&
        this.worldEnv.getGroundHeightAt(hnx, hnz, 0) >= -0.04
      ) {
        horde.x = hnx;
        horde.z = hnz;
      } else {
        const oldX = horde.dirX;
        horde.dirX = -horde.dirZ;
        horde.dirZ = oldX;
      }
    }

    const aboveStreet = this.playerPos.y - (districtAt(this.playerPos.x, this.playerPos.z)?.streetY ?? 0);
    // Subtle close-range zombie groan director (only audible when infected are within 18m)
    this.zombieGroanTimer -= rawStepDt;
    if (this.zombieGroanTimer <= 0 && this.zombies.length > 0 && aboveStreet < 24) {
      this.zombieGroanTimer = 3.2 + Math.random() * 2.8;
      let bestZ: ActiveZombie | null = null;
      let bestDist = 18;
      // Sample a random offset so different nearby zombies groan rather than always index 0
      const startIdx = Math.floor(Math.random() * this.zombies.length);
      for (let k = 0; k < this.zombies.length; k++) {
        const cand = this.zombies[(startIdx + k) % this.zombies.length];
        if (cand.hp <= 0) continue;
        const d = Math.hypot(
          this.playerPos.x - cand.x,
          this.playerPos.y - cand.y,
          this.playerPos.z - cand.z,
        );
        if (d < bestDist) {
          bestDist = d;
          bestZ = cand;
          if (d < 8) break;
        }
      }
      if (bestZ) {
        soundFX.playZombieLowGroan(bestDist, bestZ.archetype === 'brute');
      }
    }

    const zombieCullDist = this.zombieRange + 40;
    // Reserve space before initiating an attack. Never delete a living
    // zombie or lose a victim to make room at the device limit.
    // A full Hard pack must still be able to bite civilians on a phone.
    const infectionLimit = OUTBREAK_RULES.hard.group / 2 +
      (this.isPhoneDevice ? 32 : this.populationTier === 'tablet' ? 56 : 88);
    let pendingBites = 0;
    for (const z of this.zombies) if (z.biteTargetId != null) pendingBites++;
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];

      if (z.hp>0 && (z.frozenUntil??0)>this.elapsedTotal) continue;
      if (z.hp <= 0) {
        const dt = rawStepDt;
        z.rig.hpBarGroup.visible = false;
        const distDead2D = Math.hypot(this.playerPos.x - z.x, this.playerPos.z - z.z);
        if (distDead2D > zombieCullDist) {
          this.releaseZombieRig(z.archetype, z.model, z.rig);
          this.zombies.splice(i, 1);
          continue;
        }
        if ((z.deathFlightTimer ?? 0) > 0) {
          z.deathFlightTimer = Math.max(0, (z.deathFlightTimer ?? 0) - dt);
          if (z.burnTimer > 0) {
            z.burnTimer = Math.max(0, z.burnTimer - dt);
            this.setZombieBurn(z.rig, z.burnTimer / 1.15);
          }
          const { nextFloor, collapse } = this.stepZombieRagdollMotion(z, dt);
          const ragParams = {
            phase: z.animPhase,
            speedRatio: 0,
            seedId: z.id,
            time: this.elapsedTotal,
            clawProgress: 0,
            clawVariant: z.clawVariant,
            isLeaping: false,
            isRagdolling: true,
            ragdollElapsed: z.ragdollElapsed ?? 0,
            ragdollCollapse: collapse,
          };
          if (isTripoZombieRig(z.rig)) animateTripoZombie(z.rig, ragParams);
          else animateZombieBiomechanics(z.rig, ragParams);
          this.applyZombieRagdollPivot(z, nextFloor, collapse);
          if (z.rig.root.children[0]) {
            z.rig.root.children[0].visible =
              z.y <= nextFloor + 0.16 && Math.abs(z.ragdollPitch ?? 0) < 0.35;
          }
          z.rig.root.position.set(z.x, z.y, z.z);
          if ((z.deathFlightTimer ?? 0) > 0) continue;
        } else if (z.burnTimer > 0) {
          z.burnTimer = Math.max(0, z.burnTimer - dt);
          this.setZombieBurn(z.rig, z.burnTimer / 1.15);
          z.rig.root.position.set(z.x, z.y, z.z);
          if (z.burnTimer > 0) continue;
        }
        this.releaseZombieRig(z.archetype, z.model, z.rig);
        this.zombies.splice(i, 1);
        continue;
      }

      const distToHero2D = Math.hypot(this.playerPos.x - z.x, this.playerPos.z - z.z);
      if (distToHero2D > zombieCullDist) {
        const { rig, ...state } = z;
        state.biteTargetId = null;
        this.distantZombies.push(state);
        this.releaseZombieRig(z.archetype, z.model, rig);
        this.zombies.splice(i, 1);
        continue;
      }

      z.rig.root.visible = this.actorVisible(z.x, z.y, z.z, distToHero2D);
      const zLodTop = computeAnimationLod(distToHero2D, this.animTick, z.id, this.qualityProfile);
      syncCharacterShadowLod(z.rig.root, zLodTop.castShadow);

      const staggerFarZom =
        z.burnTimer <= 0 &&
        z.ragdollTimer <= 0 && !z.isLeapingAirborne &&
        z.clawTimer <= 0 &&
        z.biteTargetId === null &&
        distToHero2D > (this.isPhoneDevice ? 50 : 76);
      if (staggerFarZom && ((z.id & 1) !== (this.animTick & 1))) {
        const zSpd = Math.hypot(z.moveVx, z.moveVz);
        if (zSpd > 0.02) {
          const stepX = z.x + z.moveVx * rawStepDt;
          const stepZ = z.z + z.moveVz * rawStepDt;
          const nextG = this.worldEnv.getGroundHeightAt(stepX, stepZ, z.y);
          if (
            nextG >= -0.04 &&
            Math.abs(nextG - z.y) <= 0.8 &&
            !this.worldEnv.queryBuildingAt(stepX, stepZ, 0.55, z.y)
          ) {
            z.x = stepX;
            z.z = stepZ;
            z.y = Math.max(0, nextG);
            z.animPhase += zombieCadenceStep(zSpd, z.archetype, rawStepDt);
          }
          z.rig.root.position.set(z.x, z.y, z.z);
        }
        if (z.rig.root.visible && zLodTop.shouldAnimate) {
          const farParams = {
            phase: z.animPhase,
            speedRatio: z.currentMoveRatio,
            groundSpeed: zSpd,
            seedId: z.id,
            time: this.elapsedTotal,
            clawProgress: 0,
            clawVariant: z.clawVariant,
            isLeaping: false,
            isRagdolling: false,
            skipFineDetail: true,
          };
          if (isTripoZombieRig(z.rig)) animateTripoZombie(z.rig, farParams);
          else animateZombieBiomechanics(z.rig, farParams);
        }
        continue;
      }
      const dt = rawStepDt;

      if (z.burnTimer > 0) {
        z.burnTimer = Math.max(0, z.burnTimer - dt);
        this.setZombieBurn(z.rig, z.burnTimer > 0 ? Math.min(1, z.burnTimer / 0.45) : 0);
      }

      z.attackTimer = Math.max(0, z.attackTimer - dt);
      z.leapCooldown = Math.max(0, z.leapCooldown - dt);
      if (z.clawTimer > 0) {
        z.clawTimer = Math.max(0, z.clawTimer - dt);
      }

      const groundFloor = Math.max(0, this.worldEnv.getGroundHeightAt(z.x, z.z, 0));

      let liveCollapse = 0;
      const hadRagdoll = z.ragdollTimer > 0 && !z.isLeapingAirborne;
      let groundSpeed = 0;
      if (z.isLeapingAirborne || z.ragdollTimer > 0 || z.y > groundFloor + 0.06) {
        const stepped = this.stepZombieRagdollMotion(z, dt);
        liveCollapse = stepped.collapse;
        if (hadRagdoll && z.ragdollTimer <= 0 && z.hp > 0 && !z.isLeapingAirborne) {
          z.getUpTimer = 0.44;
        }
      } else {
        z.y = groundFloor;
        z.isLeapingAirborne = false;
        z.getUpTimer = Math.max(0, (z.getUpTimer ?? 0) - dt);
        let goalX = z.x;
        let goalZ = z.z;
        let desiredSpeed = z.speed;

        const heroInRange =
          this.playerPos.y < groundFloor + 12 &&
          (z.role === 'roving_horde' ? distToHero2D < pursuitRange : distToHero2D < 24);

        // Moving cars knock zombies back cleanly without killing them!
        for (const v of this.vehicles) {
          if (v.exploded || v.isHeld) continue;
          const vSpeed = Math.hypot(v.body.velocity.x, v.body.velocity.z);
          if (
            vSpeed > 3.8 &&
            Math.abs(v.body.position.x - z.x) < 8.5 &&
            Math.abs(v.body.position.z - z.z) < 8.5 &&
            testVehicleHitCharacter(v, z.x, groundFloor, z.z)
          ) {
            this.spawnSparkBurst(new THREE.Vector3(z.x, groundFloor + 1.0, z.z), 0xcbd5e1, 5);
            this.knockZombieBack(z, computeVehicleKnockbackImpulse(v, z.x, z.z), 0.85);
            z.y += 0.09;
            break;
          }
        }
        if (z.hp <= 0 || z.ragdollTimer > 0) {
          // Immediately animate knockback pose & elevation on hit frame
        } else {

        let chasedCiv: ActiveCivilian | null = null;
        let closestCivDist = heroInRange ? Math.min(38, distToHero2D - 2) : 38;
        if (z.biteTargetId !== null) {
          chasedCiv = this.civilians.find(c => c.id === z.biteTargetId && c.rescuedTimer <= 0 && c.deadTimer <= 0) ?? null;
          if (chasedCiv) closestCivDist = Math.hypot(chasedCiv.x - z.x, chasedCiv.z - z.z);
          else z.biteTargetId = null;
        } else if ((!heroInRange || distToHero2D > 7) && this.zombies.length + pendingBites < infectionLimit) {
          for (const civ of this.civilians) {
            if (civ.rescuedTimer > 0 || civ.deadTimer > 0) continue;
            const civilDist = Math.hypot(civ.x - z.x, civ.z - z.z);
            const detectDist = civ.isPolice ? 26 : 38;
            if (civilDist < detectDist && civilDist < closestCivDist) {
              closestCivDist = civilDist;
              chasedCiv = civ;
            }
          }
        }
        const heroClose = heroInRange && !chasedCiv;
        const isAggroNow = Boolean(heroClose || chasedCiv);
        if (isAggroNow && !z.wasAggro) {
          z.lurkPauseTimer = 0;
          if (distToHero2D < 26 && Math.random() < 0.28) {
            soundFX.playZombieAggroSnarl(distToHero2D);
          }
        }
        z.wasAggro = isAggroNow;

        if (heroClose) {
          // Approach from the current side. A fixed world angle can send
          // an attacker straight through the player to reach the other side.
          const slotAngle = Math.atan2(z.z - this.playerPos.z, z.x - this.playerPos.x)
            + ((z.id % 5) - 2) * 0.13;
          const slotRadius = z.archetype === 'brute' ? 1.48 : 1.10;
          goalX = this.playerPos.x + Math.cos(slotAngle) * slotRadius;
          goalZ = this.playerPos.z + Math.sin(slotAngle) * slotRadius;
        } else if (chasedCiv) {
          goalX = chasedCiv.x;
          goalZ = chasedCiv.z;
          // Hungry pursuit adrenaline so zombies run down panicked victims & attach to bite
          desiredSpeed = Math.max(3.5, z.speed * 1.18);
        } else if (z.role === 'roving_horde') {
          const horde =
            this.rovingHordes.find((h) => h.id === z.hordeId) || this.rovingHordes[0];
          // Organic pack drift & individual surge rhythm so hordes move like a living crowd, not a marching grid
          const driftX = Math.sin(this.elapsedTotal * 0.65 + z.id * 2.1) * 1.85;
          const driftZ = Math.cos(this.elapsedTotal * 0.58 + z.id * 1.7) * 1.85;
          goalX = horde.x + z.hordeOffsetX + driftX;
          goalZ = horde.z + z.hordeOffsetZ + driftZ;
          const packPulse = 0.64 + 0.16 * Math.sin(this.elapsedTotal * 0.92 + z.id * 1.3);
          desiredSpeed = z.speed * packPulse;
        } else {
          if ((z.lurkPauseTimer ?? 0) > 0) {
            z.lurkPauseTimer = Math.max(0, (z.lurkPauseTimer ?? 0) - dt);
            desiredSpeed = 0;
          } else {
            z.wanderTimer -= dt;
            if (z.wanderTimer <= 0) {
              z.wanderTimer = 2.6 + Math.random() * 4.2;
              z.wanderAngle += (Math.random() - 0.5) * 1.55;
              if (Math.random() < 0.42) {
                z.lurkPauseTimer = 1.1 + Math.random() * 1.7;
              }
            }
            const meander = Math.sin(this.elapsedTotal * 0.8 + z.id * 2.7) * 0.25;
            goalX = z.x + Math.cos(z.wanderAngle + meander) * 14;
            goalZ = z.z + Math.sin(z.wanderAngle + meander) * 14;
            desiredSpeed = z.speed * (0.36 + ((z.id * 17) % 10) * 0.014);
          }
        }

        let dirX = goalX - z.x;
        let dirZ = goalZ - z.z;
        const gLen = Math.hypot(dirX, dirZ);
        if (gLen > 0.05) {
          dirX /= gLen;
          dirZ /= gLen;
        }

        // Slow down naturally as the zombie reaches its melee clawing slot instead of marching in place
        const arrivalScale = heroClose ? THREE.MathUtils.clamp(gLen / 1.15, 0, 1) : 1;
        const braking = z.archetype === 'brute' ? 8.5 : 12;
        const clawSlowdown = z.clawTimer > 0 ? 0.18 : 1;
        const getUpSlowdown = (z.getUpTimer ?? 0) > 0 ? 1 - ((z.getUpTimer ?? 0) / 0.44) * 0.72 : 1;
        z.hitFlinchTimer = Math.max(0, (z.hitFlinchTimer ?? 0) - dt);
        const isShamble = z.currentMoveRatio < 0.62;
        const limpSurge = isShamble
          ? 1 + 0.24 * Math.sin(z.animPhase) * (z.id % 2 === 0 ? 1 : -1)
          : 1;
        const approach = desiredSpeed * clawSlowdown * getUpSlowdown * limpSurge;
        const moveSpeed = zombieApproachSpeed(approach, gLen, braking);

        let sepX = 0;
        let sepZ = 0;
        // Realistic tight horde shoulder-to-shoulder spacing (1.15m normal, 1.65m brute)
        const minSpace = z.archetype === 'brute' ? 1.65 : 1.15;
        for (let j = 0; j < this.zombies.length; j++) {
          if (i === j) continue;
          const other = this.zombies[j];
          const ox = z.x - other.x;
          const oz = z.z - other.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > 0.0001 && dSq < minSpace * minSpace) {
            const dist = Math.sqrt(dSq);
            const push = (minSpace - dist) / minSpace;
            sepX += (ox / dist) * push * 1.6;
            sepZ += (oz / dist) * push * 1.6;
          }
        }

        const prevX = z.x;
        const prevZ = z.z;
        // Rabid sprinters/leapers weave slightly laterally as they close in rather than tracking on a laser line
        const weaveAmt =
          heroClose && z.archetype !== 'brute' && distToHero2D > 3.2 && distToHero2D < 22
            ? Math.sin(this.elapsedTotal * 3.4 + z.id * 1.9) * 0.22
            : 0;
        const finalX = dirX * arrivalScale - dirZ * weaveAmt + sepX * 0.65;
        const finalZ = dirZ * arrivalScale + dirX * weaveAmt + sepZ * 0.65;
        const fLen = Math.hypot(finalX, finalZ);
        // Look-ahead corner feelers (2.1m ahead) so zombies curve smoothly around buildings instead of nose-bouncing
        let steerX = finalX;
        let steerZ = finalZ;
        if (fLen > 0.04 && moveSpeed > 0.2) {
          const nxDir = finalX / fLen;
          const nzDir = finalZ / fLen;
          const probeX = z.x + nxDir * 2.0;
          const probeZ = z.z + nzDir * 2.0;
          const probeCar = resolveCharacterVsVehicles(probeX, z.y, probeZ, 0.52, this.vehicles, nxDir, nzDir);
          if (probeCar.hit) {
            steerX = (nxDir * 0.25 + probeCar.hit.tangentX * 0.95) * fLen;
            steerZ = (nzDir * 0.25 + probeCar.hit.tangentZ * 0.95) * fLen;
            if (!isAggroNow) z.wanderAngle = Math.atan2(steerZ, steerX);
          } else if (this.worldEnv.queryBuildingAt(probeX, probeZ, 0.6, z.y)) {
            const cosF = 0.743; // ~42 deg feeler fan
            const sinF = 0.669;
            const lx = nxDir * cosF - nzDir * sinF;
            const lz = nxDir * sinF + nzDir * cosF;
            const rx = nxDir * cosF + nzDir * sinF;
            const rz = -nxDir * sinF + nzDir * cosF;
            const leftOpen = !this.worldEnv.queryBuildingAt(z.x + lx * 2.2, z.z + lz * 2.2, 0.6, z.y);
            const rightOpen = !this.worldEnv.queryBuildingAt(z.x + rx * 2.2, z.z + rz * 2.2, 0.6, z.y);
            if (leftOpen && (!rightOpen || z.id % 2 === 0)) {
              steerX = lx * fLen;
              steerZ = lz * fLen;
              if (!isAggroNow) z.wanderAngle = Math.atan2(lz, lx);
            } else if (rightOpen) {
              steerX = rx * fLen;
              steerZ = rz * fLen;
              if (!isAggroNow) z.wanderAngle = Math.atan2(rz, rx);
            }
          }
        }
        const sLen = Math.hypot(steerX, steerZ);
        const steerYaw = Math.atan2(steerX, steerZ);
        const alignment = Math.cos(steerYaw - z.facingYaw);
        const turnScale = 0.16 + 0.84 * THREE.MathUtils.smoothstep(alignment, -0.58, 0.92);
        const speed = moveSpeed * turnScale;
        const targetVelocity = {
          x: sLen > 0.04 && speed > 0.12 ? (steerX / sLen) * speed : 0,
          z: sLen > 0.04 && speed > 0.12 ? (steerZ / sLen) * speed : 0,
        };
        const movementVelocity = approachPlanarVelocity(
          { x: z.moveVx, z: z.moveVz },
          targetVelocity,
          heroClose ? (z.archetype === 'brute' ? 4.8 : 7.4) : 3.5,
          braking,
          dt,
        );
        z.moveVx = movementVelocity.x;
        z.moveVz = movementVelocity.z;
        const zRadius = z.archetype === 'brute' ? 0.56 : 0.44;
        const candZX = z.x + z.moveVx * dt;
        const candZZ = z.z + z.moveVz * dt;
        const zCarStep = resolveCharacterVsVehicles(
          candZX,
          z.y,
          candZZ,
          zRadius,
          this.vehicles,
          dirX,
          dirZ,
        );
        if (zCarStep.hit) {
          const spd = Math.hypot(z.moveVx, z.moveVz);
          z.moveVx = zCarStep.hit.tangentX * spd;
          z.moveVz = zCarStep.hit.tangentZ * spd;
          if (!isAggroNow) z.wanderAngle = Math.atan2(zCarStep.hit.tangentZ, zCarStep.hit.tangentX);
        }
        const zWallStep = this.worldEnv.resolveCharacterWallStep(
          z.x,
          z.z,
          zCarStep.x,
          zCarStep.z,
          zRadius + 0.02,
          z.y,
        );
        const postZCar = zWallStep.hitWall
          ? resolveCharacterVsVehicles(zWallStep.x, z.y, zWallStep.z, zRadius, this.vehicles)
          : zCarStep;
        z.x = zWallStep.hitWall ? postZCar.x : zWallStep.x;
        z.z = zWallStep.hitWall ? postZCar.z : zWallStep.z;
        if (zWallStep.hitWall && Math.hypot(z.x - prevX, z.z - prevZ) < 0.01 * dt) {
          z.wanderAngle += 1.6;
          z.moveVx *= 0.25;
          z.moveVz *= 0.25;
        }

        const actualSpeed = Math.min(z.speed * 1.25, Math.hypot(z.x - prevX, z.z - prevZ) / Math.max(0.001, dt));
        groundSpeed = actualSpeed;
        z.currentMoveRatio = THREE.MathUtils.damp(
          z.currentMoveRatio,
          THREE.MathUtils.clamp(actualSpeed / Math.max(1, z.speed), 0, 1),
          11, dt,
        );

        if (
          heroClose &&
          z.archetype === 'leaper' &&
          z.leapCooldown <= 0 && z.clawTimer <= 0 &&
          alignment > 0.85 && Math.abs(this.playerPos.y - z.y) < 2 &&
          distToHero2D > 4.2 &&
          distToHero2D < 14
        ) {
          z.leapCooldown = 3.4;
          const targetYaw = Math.atan2(this.playerPos.x - z.x, this.playerPos.z - z.z);
          const leap = zombiePounce(Math.hypot(this.playerPos.x - z.x, this.playerPos.z - z.z), ZOMBIE_FLIGHT_GRAVITY);
          z.vx = Math.sin(targetYaw) * leap.speed;
          z.vz = Math.cos(targetYaw) * leap.speed;
          z.vy = leap.vertical;
          z.isLeapingAirborne = true;
          soundFX.playZombieAggroSnarl(distToHero2D);
        }

        // Archetype-weighted turning, centripetal turn lean, and head-first prey tracking!
        const prevYaw = z.facingYaw;
        let desiredYaw = z.facingYaw;
        if (heroClose && distToHero2D < 4.8) {
          desiredYaw = Math.atan2(this.playerPos.x - z.x, this.playerPos.z - z.z);
        } else if (sLen > 0.12 && moveSpeed > 0.12) {
          desiredYaw = actualSpeed > 0.35 && alignment > 0.35
            ? Math.atan2(z.x - prevX, z.z - prevZ) : steerYaw;
        }
        const maxTurnRate =
          z.archetype === 'leaper' ? 7.6 : z.archetype === 'brute' ? 3.5 : 5.4;
        z.facingYaw = approachAngle(z.facingYaw, desiredYaw, maxTurnRate, dt);
        z.rig.root.rotation.y = z.facingYaw;

        const yawRate = shortestAngleDelta(prevYaw, z.facingYaw) / Math.max(0.001, dt);
        const targetBank = THREE.MathUtils.clamp(
          yawRate * 0.18 * THREE.MathUtils.clamp(actualSpeed / 3.5, 0, 1),
          -1,
          1,
        );
        z.turnBank = THREE.MathUtils.lerp(z.turnBank ?? 0, targetBank, Math.min(1, dt * 8));

        // Eyes & head snap onto prey ahead of turning shoulders; reach claws hungrily when closing within ~9m!
        let targetHeadYaw = 0;
        let targetHeadPitch = 0;
        let targetHunger = 0;
        if (chasedCiv && !heroClose) {
          const yawToCiv = Math.atan2(chasedCiv.x - z.x, chasedCiv.z - z.z);
          targetHeadYaw = THREE.MathUtils.clamp(shortestAngleDelta(z.facingYaw, yawToCiv), -0.82, 0.82);
          targetHunger = THREE.MathUtils.clamp(1 - (closestCivDist - 1.6) / 6.4, 0, 1);
        } else if (distToHero2D < 28 && this.playerPos.y < groundFloor + 18) {
          const yawToHero = Math.atan2(this.playerPos.x - z.x, this.playerPos.z - z.z);
          targetHeadYaw = THREE.MathUtils.clamp(shortestAngleDelta(z.facingYaw, yawToHero), -0.82, 0.82);
          targetHeadPitch = THREE.MathUtils.clamp(
            Math.atan2(this.playerPos.y - z.y, Math.max(0.8, distToHero2D)) * 0.72,
            -0.35,
            0.48,
          );
          if (heroClose) {
            targetHunger = THREE.MathUtils.clamp(1 - (distToHero2D - 1.9) / 7.2, 0, 1);
          }
        }
        z.headTrackYaw = THREE.MathUtils.lerp(z.headTrackYaw ?? 0, targetHeadYaw, Math.min(1, dt * 11));
        z.headTrackPitch = THREE.MathUtils.lerp(z.headTrackPitch ?? 0, targetHeadPitch, Math.min(1, dt * 9));
        z.hungerReach = THREE.MathUtils.lerp(z.hungerReach ?? 0, targetHunger, Math.min(1, dt * 7));

        z.animPhase += zombieCadenceStep(actualSpeed, z.archetype, dt);

        // One windup locks one human. Resolve on arm extension, like an
        // attack on Apex, so a rescue or knockback can interrupt the strike.
        if (chasedCiv && z.clawTimer <= 0 && z.attackTimer <= 0 && !z.getUpTimer &&
            this.zombies.length + pendingBites < infectionLimit &&
            this.canReachVictim(z, chasedCiv)) {
          z.biteTargetId = chasedCiv.id;
          pendingBites++;
          z.clawVariant = (z.clawVariant + 1) % 3;
          z.clawTimer = z.clawDuration;
          z.attackTimer = z.attackCooldown;
          z.clawStrikePending = false;
          chasedCiv.panicTimer = Math.max(chasedCiv.panicTimer, 6.5);
          chasedCiv.grappleSlowTimer = .38;
          chasedCiv.endangered = !chasedCiv.isPolice;
          chasedCiv.pauseTimer = 0;
        }
        if (chasedCiv && z.biteTargetId === chasedCiv.id) {
          const yaw = Math.atan2(chasedCiv.x - z.x, chasedCiv.z - z.z);
          z.facingYaw = approachAngle(z.facingYaw, yaw, maxTurnRate, dt);
          z.rig.root.rotation.y = z.facingYaw;
        }
        }
      }

      const distHero3D = Math.hypot(
        this.playerPos.x - z.x,
        this.playerPos.y - z.y,
        this.playerPos.z - z.z,
      );

      const reach = Math.min(z.attackRange, z.archetype === 'brute' ? 2.12 : 1.74);
      const facingTarget = Math.cos(z.facingYaw - Math.atan2(this.playerPos.x - z.x, this.playerPos.z - z.z));
      if (
        distHero3D <= reach + 0.35 && facingTarget > 0.53 && !z.isLeapingAirborne &&
        z.attackTimer <= 0 &&
        z.clawTimer <= 0 &&
        z.ragdollTimer <= 0
      ) {
        z.attackTimer = z.attackCooldown;
        z.clawVariant = (z.clawVariant + 1) % 3;
        z.clawTimer = z.clawDuration;
        z.clawStrikePending = true;
        if (Math.random() < 0.55) {
          soundFX.playZombieAggroSnarl(distHero3D);
        }
      }

      const clawProgress =
        z.clawTimer > 0 ? 1 - z.clawTimer / z.clawDuration : 0;

      if (z.biteTargetId !== null && clawProgress >= .46) {
        const victim = this.civilians.find(c => c.id === z.biteTargetId);
        z.biteTargetId = null;
        pendingBites--;
        if (victim && this.canReachVictim(z, victim)) {
          soundFX.playZombieClawSlash(distToHero2D);
          this.convertCivilianToZombie(victim, z);
        }
      }

      // Resolve once at extension. Dodging the windup or moving behind cover avoids damage.
      if (z.clawStrikePending && clawProgress >= 0.46) {
        z.clawStrikePending = false;
        if (distHero3D <= reach && facingTarget > 0.35 &&
            !this.worldEnv.queryBuildingAt((z.x + this.playerPos.x) / 2, (z.z + this.playerPos.z) / 2, 0.08, z.y + 1)) {
          this.vitals = applyDamageToPlayer(this.vitals, 25, this.isFlying);
          soundFX.playZombieClawSlash(distHero3D);
          this.spawnClawSlashArc(
            new THREE.Vector3(z.x, z.y, z.z),
            z.facingYaw,
            z.clawVariant,
          );
          this.spawnSparkBurst(
            this.playerPos.clone().add(new THREE.Vector3(0, 1.22, 0)),
            0xfbbf24,
            6,
          );
          this.cameraShake = Math.max(this.cameraShake, z.archetype === 'brute' ? 0.16 : 0.07);
        }
      }

      const isKnockbackPose = z.ragdollTimer > 0 && !z.isLeapingAirborne;
      const wasTilted = Math.abs(z.ragdollPitch ?? 0) > 0.001 || Math.abs(z.ragdollRoll ?? 0) > 0.001;
      const zLod = zLodTop;
      const nearSmoothZomDist = this.isPhoneDevice ? 38 : 56;
      if (z.rig.root.visible && (
        zLod.shouldAnimate ||
        distToHero2D < nearSmoothZomDist ||
        z.clawTimer > 0 ||
        isKnockbackPose ||
        wasTilted ||
        (z.hitFlinchTimer ?? 0) > 0
      )) {
        const animParams = {
          phase: z.animPhase,
          speedRatio: z.currentMoveRatio,
          groundSpeed,
          verticalSpeed: z.vy,
          seedId: z.id,
          time: this.elapsedTotal,
          clawProgress,
          clawVariant: z.clawVariant,
          isLeaping: z.isLeapingAirborne,
          isRagdolling: isKnockbackPose,
          ragdollElapsed: z.ragdollElapsed ?? 0,
          ragdollCollapse: liveCollapse,
          hitFlinch:
            (z.hitFlinchTimer ?? 0) > 0
              ? Math.sin(((z.hitFlinchTimer ?? 0) / 0.26) * Math.PI)
              : 0,
          hitSide: z.hitFlinchSide ?? 1,
          skipFineDetail: zLod.skipFineDetail && z.clawTimer <= 0,
          headTrackYaw: z.headTrackYaw ?? 0,
          headTrackPitch: z.headTrackPitch ?? 0,
          turnBank: z.turnBank ?? 0,
          hungerReach: (z.hungerReach ?? 0) * (1 - Math.sin(Math.PI * clawProgress)),
          getUpBlend:
            (z.getUpTimer ?? 0) > 0
              ? THREE.MathUtils.smoothstep((z.getUpTimer ?? 0) / 0.44, 0, 1)
              : 0,
          lurkLookBlend:
            (z.lurkPauseTimer ?? 0) > 0
              ? THREE.MathUtils.clamp((z.lurkPauseTimer ?? 0) / 0.35, 0, 1)
              : 0,
        };
        if (isTripoZombieRig(z.rig)) animateTripoZombie(z.rig, animParams);
        else animateZombieBiomechanics(z.rig, animParams);
        if (isKnockbackPose) {
          this.applyZombieRagdollPivot(z, groundFloor, liveCollapse);
        }
      }
      if (!isKnockbackPose) {
        z.ragdollPitch = 0;
        z.ragdollRoll = 0;
        z.ragdollGroundedTimer = 0;
        z.ragdollBounceDone = false;
      }
      if (z.rig.root.children[0]) {
        z.rig.root.children[0].visible =
          z.y <= groundFloor + 0.16 && Math.abs(z.ragdollPitch ?? 0) < 0.35;
      }

      if (z.rig.hpBarGroup.visible) {
        z.rig.hpBarGroup.lookAt(this.camera.position);
      }

      z.rig.root.position.set(z.x, z.y, z.z);
    }
  }

  private getGroundSurfaceAt(x: number, z: number): FootstepSurface {
    if (this.currentInterior) {
      const th = this.currentInterior.theme;
      if (th === 'lobby' || th === 'bank' || th === 'hospital' || th === 'club') return 'marble';
      if (th === 'chop_shop' || th === 'precinct') return 'asphalt';
      return 'wood';
    }
    if (x > 334 && x < 354 && Math.abs(z) < 1850) return 'wood';
    if (x >= 354 && x < 515 && Math.abs(z) < 1900) return 'sand';
    if (this.isRaining && ((Math.floor(x * 0.45) + Math.floor(z * 0.45)) % 3 === 0)) {
      return 'puddle';
    }
    return 'asphalt';
  }

  private updateVFX(dt: number): void {
    if (this.isRaining && this.rainLines) {
      const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const cx = this.camera.position.x;
      const cy = this.camera.position.y;
      const cz = this.camera.position.z;
      const fallY = 26 * dt;
      const windX = -3.8 * dt;
      const interior = this.currentInterior;
      for (let i = 0; i < arr.length; i += 6) {
        arr[i] += windX;
        arr[i + 1] -= fallY;
        arr[i + 3] += windX;
        arr[i + 4] -= fallY;
        const inRoofedRoom =
          interior !== null &&
          arr[i] > interior.minX &&
          arr[i] < interior.maxX &&
          arr[i + 2] > interior.minZ &&
          arr[i + 2] < interior.maxZ &&
          arr[i + 1] < interior.ceilY + 0.5;
        if (
          inRoofedRoom ||
          arr[i + 1] < cy - 8 ||
          Math.abs(arr[i] - cx) > 16 ||
          Math.abs(arr[i + 2] - cz) > 16
        ) {
          let rx = cx + (Math.random() - 0.5) * 30;
          let ry = cy + 6 + Math.random() * 14;
          let rz = cz + (Math.random() - 0.5) * 30;
          if (
            interior !== null &&
            rx > interior.minX &&
            rx < interior.maxX &&
            rz > interior.minZ &&
            rz < interior.maxZ
          ) {
            ry = Math.max(ry, interior.ceilY + 2.5);
          }
          arr[i] = rx;
          arr[i + 1] = ry;
          arr[i + 2] = rz;
          arr[i + 3] = rx - 0.14;
          arr[i + 4] = ry - 0.85;
          arr[i + 5] = rz - 0.08;
        }
      }
      posAttr.needsUpdate = true;
    }

    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.age += dt;
      if (fx.age >= fx.lifetime) {
        this.scene.remove(fx.mesh);
        // Free GPU buffers (previously leaked one geometry + material per effect)
        const disposable = fx.mesh as THREE.Mesh;
        if (!(fx.mesh instanceof THREE.Sprite)) disposable.geometry?.dispose();
        const mat = disposable.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
        this.vfxList.splice(i, 1);
        continue;
      }

      const progress = fx.age / fx.lifetime;
      if (fx.trackZombie && fx.trackOffset) {
        fx.mesh.position.set(
          fx.trackZombie.x + fx.trackOffset.x,
          fx.trackZombie.y + fx.trackOffset.y,
          fx.trackZombie.z + fx.trackOffset.z,
        );
      }
      if (fx.expandRate) {
        fx.mesh.scale.setScalar(1 + fx.expandRate * fx.age);
      }
      if (fx.baseScale && fx.flickerSeed !== undefined) {
        const flicker =
          0.72 +
          Math.sin(fx.age * 43 + fx.flickerSeed) * 0.2 +
          Math.sin(fx.age * 71 + fx.flickerSeed * 2.4) * 0.1;
        fx.mesh.scale.set(
          fx.baseScale.x * flicker,
          fx.baseScale.y * (0.8 + flicker * 0.4),
          1,
        );
      }
      if (fx.velocity) {
        if (fx.gravity) {
          fx.velocity.y -= fx.gravity * dt;
          if (fx.mesh.position.y < 0.16 && fx.velocity.y < 0) {
            fx.mesh.position.y = 0.16;
            fx.velocity.y *= -0.32;
            fx.velocity.x *= 0.65;
            fx.velocity.z *= 0.65;
          }
        }
        fx.mesh.position.addScaledVector(fx.velocity, dt);
      }
      if (fx.spin) {
        fx.mesh.rotation.x += fx.spin.x * dt;
        fx.mesh.rotation.y += fx.spin.y * dt;
        fx.mesh.rotation.z += fx.spin.z * dt;
      }
      if (fx.fadeOpacity && 'material' in fx.mesh) {
        const mat = (fx.mesh as THREE.Mesh).material as THREE.Material & { opacity?: number };
        if (mat && typeof mat.opacity === 'number') {
          const flicker = fx.flickerSeed === undefined
            ? 1
            : 0.8 + Math.sin(fx.age * 53 + fx.flickerSeed) * 0.18;
          mat.opacity = Math.max(0, (1 - progress) * flicker);
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const roofGun = !!this.drivingVehicle && this.drivingVehicle === this.bearcat;
    if (this.drivingVehicle) {
      this.freeLookTime = Math.max(0, this.freeLookTime - dt);
      if (!this.freeLookTime && !(roofGun && (this.mouseDown || this.mobileFiring))) {
        this.camYaw = chaseYaw(this.camYaw, this.playerYaw, this.drivingSpeed, dt);
        this.camPitch = THREE.MathUtils.damp(this.camPitch, roofGun ? .21 : .14, 4.2, dt);
      }
    }
    this.punchFovKick = THREE.MathUtils.damp(this.punchFovKick, 0, 10, dt);
    const horizontalSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const onFoot = !this.drivingVehicle && !this.isFlying && !this.heldVehicle && !this.floor;
    const landing = this.landingTimer > 0 ? this.landingImpact * Math.sin(this.landingTimer * Math.PI / .24) : 0;
    this.follow.step(dt, horizontalSpeed, this.heroAnimPhase, this.bankRoll,
      onFoot && this.wasGrounded && !this.reduceMotion, this.isFlying, this.reduceMotion ? 0 : landing,
      this.drivingVehicle?.suspRoll ?? 0);
    const recoil = cameraKick(this.elapsedTotal, this.reduceMotion ? 0 : this.cameraShake,
      this.punch.hand * this.punchFovKick / 4.2);
    this.cameraShake = Math.max(0, Math.min(1, this.cameraShake) - dt * 2.8);
    const driveRatio = this.drivingVehicle ? THREE.MathUtils.clamp(Math.abs(this.drivingSpeed) / 36, 0, 1) : 0;
    const lookUpBlend =
      !this.isFlying && !this.drivingVehicle
        ? THREE.MathUtils.clamp((-this.camPitch - 0.06) / 1.15, 0, 1)
        : 0;
    const baseFov = this.drivingVehicle
      ? 53 + driveRatio * 10
      : this.isFlying
        ? flightFov(this.playerVel.length())
        : this.heldVehicle ? 60 + lookUpBlend * 6.5 : groundFov(horizontalSpeed, lookUpBlend);
    const rushFov = this.powers?.speed && !this.reduceMotion
      ? 12 * THREE.MathUtils.smoothstep(horizontalSpeed, BOOST_SPEED, 58) : 0;
    const targetFov = baseFov + this.punchFovKick + rushFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, this.punchFovKick > 1 ? 22 : 6, dt);
      this.camera.updateProjectionMatrix();
    }

    // Subtle over-the-right-shoulder framing on foot so HERO doesn't block center crosshair!
    // Shift the entire sightline past the gun, keeping the reticle on the
    // camera ray used for both touch aiming and the turret's shot direction.
    const targetShoulder = this.floor ? .25 : roofGun ? 1.38 : this.drivingVehicle || this.heldVehicle ? 0 :
      this.isFlying ? .59 : .68;
    const lead = this.reduceMotion ? 0 : this.follow.lead;
    this.shoulderOffset = THREE.MathUtils.damp(this.shoulderOffset, targetShoulder + lead, 8.5, dt);
    const rightX = Math.cos(this.camYaw) * this.shoulderOffset;
    const rightZ = -Math.sin(this.camYaw) * this.shoulderOffset;

    // True GTA6-style human eye-level 3rd-person framing for 6'2" (1.88 m) APEX (scales cleanly when hoisting buses/trucks/boats!)
    const heldShape =
      this.heldVehicle && this.heldVehicle.body.shapes[0] instanceof CANNON.Box
        ? this.heldVehicle.body.shapes[0]
        : null;
    const driveShape =
      this.drivingVehicle && this.drivingVehicle.body.shapes[0] instanceof CANNON.Box
        ? this.drivingVehicle.body.shapes[0]
        : null;
    const heldExtraHeight = heldShape ? Math.max(0, heldShape.halfExtents.y - 0.85) : 0;
    const heldExtraDist = heldShape
      ? Math.min(8.8, Math.max(0, heldShape.halfExtents.z - 2.4) * 0.92 + heldExtraHeight * 1.1)
      : 0;
    const driveExtraHeight = driveShape ? Math.max(0, driveShape.halfExtents.y - 0.8) : 0;
    const driveExtraDist = driveShape
      ? Math.min(9.8, Math.max(0, driveShape.halfExtents.z - 2.4) * 1.22 + Math.max(0, driveShape.halfExtents.y - 1.1) * 1.15)
      : 0;
    const driveRoofClearY = driveShape
      ? Math.max(1.66 + driveExtraHeight * 1.45, driveShape.halfExtents.y * 2 + 0.44)
      : 1.66;
    const driveLookY = driveShape
      ? Math.max(1.46 + driveExtraHeight * 1.05, driveShape.halfExtents.y * 1.68)
      : 1.46;
    const tall = this.character === 'ethan' && !this.drivingVehicle;
    const baseFollow = this.heldVehicle
      ? 7.4 + heldExtraDist
      : this.drivingVehicle
        ? (roofGun ? 8.8 : 7.2) + driveExtraDist + driveRatio * 0.85
        : this.isFlying
          ? 6.6
          : tall ? 6.8 : this.currentInterior
            ? 3.35
            : 4.5;
    this.cameraDistance = THREE.MathUtils.damp(this.cameraDistance, baseFollow * this.camZoom, 10, dt);
    const followDist = this.cameraDistance + recoil.pull;
    const closeBlend = 1 - THREE.MathUtils.smoothstep(this.camZoom, 0.42, 0.85);
    const heightOffset = this.heldVehicle
      ? 2.32 + heldExtraDist * 0.24 + heldExtraHeight * 1.15
      : this.drivingVehicle
        ? roofGun ? Math.max(driveRoofClearY,4.36) : driveRoofClearY
        : tall ? 2.88 : this.isFlying ? 1.74 + 0.88 * this.machPoseBlend : THREE.MathUtils.lerp(1.66, 1.68, closeBlend);
    const lookAnchorY = this.heldVehicle
      ? 1.88 + heldExtraHeight * 0.65
      : this.drivingVehicle
        ? roofGun ? 4.08 : driveLookY
        : tall ? 2.24 : THREE.MathUtils.lerp(1.46, 1.66, closeBlend);

    this.cameraHeight = THREE.MathUtils.damp(this.cameraHeight, heightOffset, 12, dt);
    this.cameraLookHeight = THREE.MathUtils.damp(this.cameraLookHeight, lookAnchorY, 12, dt);
    const anchorX = this.playerPos.x + rightX;
    const anchorY = this.playerPos.y + this.cameraHeight + this.follow.lift;
    const anchorZ = this.playerPos.z + rightZ;
    const space = this.floor?.grid ?? this.worldEnv;
    const camFloorSupport = space.querySupportFloorAt(
      this.playerPos.x,
      this.playerPos.z,
      0.42,
      this.playerPos.y,
    );
    const camMinGround = Math.max(
      this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z),
      camFloorSupport ?? -Infinity,
    );
    const horizDist = followDist * (Math.cos(this.camPitch) + lookUpBlend * 0.44);
    const rawCamX = anchorX + Math.sin(this.camYaw) * horizDist + Math.cos(this.camYaw) * recoil.side;
    const rawCamY = Math.min(this.floor ? this.floor.zone.ceilY - 0.25 : Infinity, Math.max(
      camMinGround + 0.44,
      anchorY + Math.sin(this.camPitch) * followDist + recoil.lift,
    ));
    const rawCamZ = anchorZ + Math.cos(this.camYaw) * horizDist - Math.sin(this.camYaw) * recoil.side;

    // Spring-arm camera obstruction check so walking through narrow alleys & interiors never clips inside walls!
    const safeFrac = space.queryCameraSafeFraction(
      anchorX,
      anchorY,
      anchorZ,
      rawCamX,
      rawCamY,
      rawCamZ,
    );
    this.camOcclusionFrac = Math.min(
      safeFrac,
      THREE.MathUtils.damp(this.camOcclusionFrac, safeFrac, 6, dt),
    );

    const desiredCamPos = this.tmpDesiredCamPos.set(
      anchorX + (rawCamX - anchorX) * this.camOcclusionFrac,
      anchorY + (rawCamY - anchorY) * this.camOcclusionFrac,
      anchorZ + (rawCamZ - anchorZ) * this.camOcclusionFrac,
    );
    if (this.floor) {
      const { minX, maxX, minZ, maxZ, ceilY } = this.floor.zone;
      desiredCamPos.x = THREE.MathUtils.clamp(desiredCamPos.x, minX + 0.22, maxX - 0.22);
      desiredCamPos.z = THREE.MathUtils.clamp(desiredCamPos.z, minZ + 0.32, maxZ - 0.32);
      desiredCamPos.y = Math.min(ceilY - 0.2, desiredCamPos.y);
    }

    // Lock camera directly to the spring-arm position (zero decoupled lerp lag vs lookTarget -> zero character jitter!)
    this.camera.position.copy(desiredCamPos);

    // Raise the near plane with altitude: far more depth precision, so distant roads, markings and
    // rooftops stop z-fighting (the shimmering stripes phones with 24-bit depth buffers showed).
    const armLength = followDist * this.camOcclusionFrac;
    const altitude = Math.max(0, this.playerPos.y - this.getGroundSupportHeight(this.playerPos.x, this.playerPos.z));
    const near = THREE.MathUtils.clamp(Math.min(armLength * 0.35, 0.52 + altitude * 0.008), 0.45, 5.5);
    if (Math.abs(near - this.camera.near) > 0.04) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    const lookTarget = this.tmpLookTarget.set(
      anchorX - Math.sin(this.camYaw) * Math.cos(this.camPitch) * 12,
      this.playerPos.y + this.cameraLookHeight + this.follow.lift * .55 - Math.sin(this.camPitch) * 12,
      anchorZ - Math.cos(this.camYaw) * Math.cos(this.camPitch) * 12,
    );
    this.camera.lookAt(lookTarget);
    if (!this.reduceMotion) this.camera.rotateZ(this.follow.roll);
  }

  private lastFrameSpeedKmh = 0;

  private updateWantedHeatState(dt: number): void {
    let policeHasLineOfSight = false;
    if (!this.currentInterior) {
      for (const civ of this.civilians) {
        if (!civ.isPolice || civ.deadTimer > 0) continue;
        const dx = this.playerPos.x - civ.x;
        const dz = this.playerPos.z - civ.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 44) {
          const midBlocked = this.worldEnv.queryBuildingAt(
            (this.playerPos.x + civ.x) * 0.5,
            (this.playerPos.z + civ.z) * 0.5,
            0.35,
            this.playerPos.y + 0.8,
          );
          if (!midBlocked) {
            policeHasLineOfSight = true;
            break;
          }
        }
      }
    }

    if (policeHasLineOfSight) {
      this.evadeTimer = 0;
      this.wantedEvading = false;
    } else {
      this.evadeTimer += dt;
      this.wantedEvading = this.evadeTimer > 1.5;
      if (this.evadeTimer > 9.0) {
        this.wantedHeat = Math.max(0, this.wantedHeat - dt * 55);
        this.wantedLevel =
          this.wantedHeat >= 380
            ? 5
            : this.wantedHeat >= 270
              ? 4
              : this.wantedHeat >= 170
                ? 3
                : this.wantedHeat >= 85
                  ? 2
                  : this.wantedHeat >= 30
                    ? 1
                    : 0;
      }
    }
  }

  private dispatchStatus(blips: MinimapBlip[]): DispatchStatus | undefined {
    const cue: DispatchCue | null = this.carrier ? {
      phase: 'rescue',
      instruction: 'Get within 7 m to stop the infection',
      destination: this.carrier.person,
    } : this.dispatch.cue(this.elapsedTotal, this.playerPos, this.civilians,
      this.worldEnv.buildings, this.collectedSupplies, this.floor, Boolean(this.currentInterior));
    if (!cue) return undefined;
    const { phase, instruction, destination } = cue;
    if (!destination || phase === 'complete') return { phase, instruction };
    const { x, z } = destination;
    const y = destination.y ?? Math.max(0, this.worldEnv.getGroundHeightAt(x, z, 0));
    blips.push({ dx: x - this.playerPos.x, dz: z - this.playerPos.z, kind: phase });
    const point = this.dispatchPoint.set(x, y, z);
    const distance = Math.round(this.playerPos.distanceTo(point));
    if (distance < 2) return { phase, instruction };
    point.y += this.floor ? 1.65 : 3.2;
    point.applyMatrix4(this.camera.matrixWorldInverse);
    // Pin behind-camera targets to the correct side instead of mirroring them.
    if (point.z >= -0.1) point.set(point.x < 0 ? -1 : 1, 0, 0);
    else point.applyMatrix4(this.camera.projectionMatrix);
    const edge = Math.abs(point.x) > 0.88 || Math.abs(point.y) > 0.62;
    const screenX = 50 + THREE.MathUtils.clamp(point.x, -0.88, 0.88) * 50;
    const screenY = 50 - THREE.MathUtils.clamp(point.y, -0.62, 0.62) * 50;
    return { phase, instruction, marker: { x: screenX, y: screenY, distance, edge } };
  }

  private emitTelemetryIfDue(rawDt: number): void {
    // Include slow rendering during streaming. Otherwise a persistently overloaded
    // renderer never collects enough samples to leave High.
    if (this.loadReadyEmitted && rawDt > 0 && rawDt <= 1) {
      this.frameCounter++;
      this.fpsAccum += rawDt;
    }
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.max(1, Math.round(this.frameCounter / this.fpsAccum));
      this.frameCounter = 0;
      this.fpsAccum = 0;

      // Stepped waterfall quality governor (DPR -> Bloom/Sharpen/FXAA -> Shadow Stride -> Animation LOD)
      // Reallocating render targets during a boost stalls the graphics
      // driver. Still allow an emergency downgrade if the GPU cannot keep up.
      const boosting = this.isMovingAtBoostSpeed();
      if (this.glbs && (!boosting || (this.currentFps < 24 && this.qualityProfile.tier !== 'low'))) {
        if (this.qualityGovernor.ingestFpsSample(this.currentFps)) {
          this.applyQualityProfile();
        }
      }
    }

    this.telemetryTimer += rawDt;
    if (this.telemetryTimer < (this.isPhoneDevice ? 0.16 : 0.08)) return;
    this.telemetryTimer = 0;

    let nearbyVehiclePrompt = false;
    if (!this.heldVehicle && !this.floor) {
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
      if (!nearbyVehiclePrompt) {
        const gx = Math.floor(this.playerPos.x / 32);
        const gz = Math.floor(this.playerPos.z / 32);
        for (let ox = -1; ox <= 1 && !nearbyVehiclePrompt; ox++) {
          for (let oz = -1; oz <= 1 && !nearbyVehiclePrompt; oz++) {
            const bucket = this.liftableAssetGrid.get(((gx + ox + 2048) << 12) ^ (gz + oz + 2048));
            if (!bucket) continue;
            for (const a of bucket) {
              if (a.claimed) continue;
              const halfSpan = Math.max(a.halfW, a.halfL);
              const d = Math.hypot(a.x - this.playerPos.x, a.y - this.playerPos.y, a.z - this.playerPos.z);
              if (Math.max(0, d - halfSpan * 0.75) < 18.0) {
                nearbyVehiclePrompt = true;
                break;
              }
            }
          }
        }
      }
    }

    let endangeredCount = 0;
    for (const civ of this.civilians) {
      if (civ.rescuedTimer <= 0 && civ.endangered) {
        endangeredCount++;
      }
    }

    const driveCand =
      !this.floor && !this.drivingVehicle && !this.heldVehicle
        ? this.findClosestDriveableVehicle(this.isMobileDevice ? 5.3 : 4.6)
        : { veh: null, asset: null };
    const nearbyDriveVehicleName = driveCand.veh?.name ?? driveCand.asset?.name ?? null;
    const interiorAction = !this.drivingVehicle ? this.findInteriorAction() : null;

    const minimapBlips: MinimapBlip[] = [];
    if (!this.floor) {
      for (const site of this.worldEnv.buildings.nearby(this.playerPos.x, this.playerPos.z)) {
        if (minimapBlips.length >= 8) break;
        minimapBlips.push({
          dx: site.cx - this.playerPos.x, dz: site.cz - this.playerPos.z, kind: 'lobby',
        });
      }
      for (const z of this.worldEnv.interiors.nearby(this.playerPos.x, this.playerPos.z)) {
        if (minimapBlips.length >= 18) break;
        const door = doorway(z);
        const dx = door.x - this.playerPos.x;
        const dz = door.z - this.playerPos.z;
        if (dx * dx + dz * dz < 165 * 165) {
          const kind: MinimapBlip['kind'] =
            z.theme === 'city_hall' ||
            z.theme === 'precinct' ||
            z.theme === 'bank' ||
            z.theme === 'club' ||
            z.theme === 'bodega' ||
            z.theme === 'hospital'
              ? z.theme
              : 'lobby';
          minimapBlips.push({ dx, dz, kind });
        }
      }
      for (let i = 0; i < this.civilians.length && minimapBlips.length < 28; i++) {
        const c = this.civilians[i];
        if (!c.isPolice || c.deadTimer > 0) continue;
        const dx = c.x - this.playerPos.x;
        const dz = c.z - this.playerPos.z;
        if (dx * dx + dz * dz < 160 * 160) minimapBlips.push({ dx, dz, kind: 'police' });
      }
      for (let i = 0; i < this.zombies.length && minimapBlips.length < 36; i++) {
        const z = this.zombies[i];
        if (z.hp <= 0) continue;
        const dx = z.x - this.playerPos.x;
        const dz = z.z - this.playerPos.z;
        if (dx * dx + dz * dz < 145 * 145) minimapBlips.push({ dx, dz, kind: 'zombie' });
      }
    } else {
      const { supplies, zone, key } = this.floor;
      minimapBlips.push({ dx: zone.cx - this.playerPos.x, dz: zone.minZ - this.playerPos.z, kind: 'lift' });
      minimapBlips.push({ dx: zone.cx - this.playerPos.x, dz: zone.maxZ - this.playerPos.z, kind: 'exit' });
      if (!this.collectedSupplies.has(key)) {
        minimapBlips.push({ dx: supplies.x - this.playerPos.x, dz: supplies.z - this.playerPos.z, kind: 'supplies' });
      }
    }
    const alt = Math.round(this.playerPos.y);
    this.callbacks.onTelemetry({
      impact: this.elapsedTotal < this.impactUntil ? this.impact : undefined,
      outbreak: outbreakStatus(this.difficulty, this.playerPos, this.camYaw,
        this.infections, this.zombies, this.distantZombies,
        {
          initialPopulation: this.apocalypse ? easyPopulation(this.populationTier) : undefined,
          carrierSeconds: this.carrier && Math.max(1, Math.ceil(this.carrier.turnsAt - this.elapsedTotal - 1e-6)),
          damage: this.worldEnv?.damage,
        }),
      dispatch: this.loadReadyEmitted && !this.apocalypse ? this.dispatchStatus(minimapBlips) : undefined,
      vitals: { ...this.vitals },
      isLoadingAssets: this.glbs === null,
      isFlying: this.isFlying,
      superRunning: this.powers?.running,
      stormHits: this.storm.hits,
      breathQueued: this.powers?.breathQueued,
      frenzyDive: this.frenzyDive,
      freezeCooldown: this.superEffects ? Math.ceil(this.slamCooldown*10)/10 : undefined,
      wallTravel: !!this.leap.phase,
      travelHint: this.elapsedTotal < this.travelHintUntil ? 'Move closer to a building' : undefined,
      isBoosting:
        this.isBoosting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      altitude: alt,
      speedKmh: this.drivingVehicle ? this.lastFrameSpeedKmh : Math.round(this.playerVel.length() * 3.6),
      heldVehicleName: this.heldVehicle ? this.heldVehicle.name : null,
      nearbyVehiclePrompt,
      drivingVehicleName: this.drivingVehicle ? this.drivingVehicle.name : null,
      inAPC: !!this.drivingVehicle && this.drivingVehicle === this.bearcat,
      nearbyDriveVehicleName,
      interiorTheme: this.floor
        ? `${this.floor.site.use} · Floor ${this.floor.level + 1}/${this.floor.site.floors}`
        : this.currentInterior?.theme ?? null,
      interiorActionPrompt: interiorAction?.prompt ?? null,
      floorMap: this.floor?.map,
      districtMap: this.floor ? undefined : this.importedDistrictRoots.find(({map}) =>
        Math.abs(this.playerPos.x-map.x) <= map.half+120 &&
        Math.abs(this.playerPos.z-map.z) <= map.half+120)?.map,
      streetName: this.floor
        ? this.floor.site.floors === 1 ? 'Roof lift' : 'Roof · Right'
        : resolveStreetName(this.playerPos.x, this.playerPos.z),
      wantedLevel: this.wantedLevel,
      wantedEvading: this.wantedEvading,
      minimapBlips,
      activeZombieCount: this.zombies.length,
      endangeredCivilians: endangeredCount,
      districtName: this.floor
        ? this.collectedSupplies.has(this.floor.key) ? 'Supplies taken' : 'Find the green case'
        : resolveDistrictName(this.playerPos.x, this.playerPos.z, alt),
      fps: this.currentFps,
      shazamReady: this.vitals.wrath >= 100,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerHeading: this.camYaw,
      atmosphereMode: this.atmoMode,
      isRaining: this.isRaining,
      qualityMode: this.qualityGovernor.getMode(),
      effectiveQualityTier: this.qualityGovernor.getEffectiveTier(),
      gpuLabel: this.qualityGovernor.getGpuLabel(),
    });
  }

  private disposeOwnedObject(obj: THREE.Object3D | null | undefined): void {
    if (!obj) return;
    obj.parent?.remove(obj);
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m?.dispose();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.floor?.dispose();
    this.openingWork?.abort();
    cancelAnimationFrame(this.rafId);
    this.pendingSpawnQueue.length = 0;
    this.clearTransientInputs();
    this.releasePointerLock();
    soundFX.updateVehicleEngine(false, 0);
    this.resizeObserver?.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.handleMouseDown);
    dom.removeEventListener('contextmenu', this.preventContext);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.atmoController?.dispose?.();
    this.punchEffect.dispose();
    this.superEffects?.dispose();
    this.turret?.dispose();
    this.groundEffects?.dispose();
    for (const blast of this.blasts) blast.dispose();
    for (const { mesh } of this.grenades) this.disposeOwnedObject(mesh);
    if (this.hero instanceof GroundRig) this.hero.dispose();
    this.disposeOwnedObject(this.rainLines);
    this.disposeOwnedObject(this.mothPoints);
    this.disposeOwnedObject(this.seagullInst);
    this.disposeOwnedObject(this.skidInst);
    this.disposeOwnedObject(this.holdTetherLine);
    this.disposeOwnedObject(this.throwAimLine);
    this.disposeOwnedObject(this.contrailLeft);
    this.disposeOwnedObject(this.contrailRight);
    this.lightning?.dispose();
    this.worldEnv?.streetSun.texture.dispose();
    for (const {root, sunMap} of this.importedDistrictRoots) {
      sunMap.texture.dispose();
      root.traverse(part => {
        if (part instanceof THREE.InstancedMesh) part.dispose();
        if (part instanceof THREE.Mesh || part instanceof THREE.Line) {
          part.geometry.dispose();
          if (!Object.values(this.districtKit).includes(part.material)) part.material.dispose();
        }
      });
      root.removeFromParent();
    }
    for (const material of Object.values(this.districtKit)) {
      material.map?.dispose();
      material.dispose();
    }
    this.ruins?.dispose();
    this.cityVisibility?.dispose();
    this.composer?.dispose();
    for (const mesh of [...this.effectTemplates.children]) this.disposeOwnedObject(mesh);
    this.flameTexture?.dispose();
    this.sparkTexture?.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
