import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeAIControl } from './ai';
import { DroneAudioEngine } from './audio';
import { buildArena, buildDroneModel, buildSoccerBall } from './models';
import type { ArenaVisualHandle, DroneVisualHandle } from './models';
import type { MultiplayerClient } from './multiplayer';
import { AMBER_AI_LOADOUT, deriveDroneSpecs } from './parts';
import {
  ARENA,
  checkGoalRingCrossing,
  clamp,
  computeWindVector,
  createBallEntity,
  createDroneEntity,
  createPracticeStats,
  evaluateFidaStrikerGoal,
  getPracticeOpponentArchetypes,
  hasClearedHalfLineForReset,
  recordPracticeGoal,
  resolveDroneBallCollision,
  resolveDroneDroneCollision,
  resolveGoalRingRimBounce,
  stepBallPhysics,
  stepDronePhysics,
} from './physics';
import { createProceduralTextures } from './textures';
import type { ProceduralTextureSet } from './textures';
import { pollTransmitter } from './transmitter';
import type {
  BallEntity,
  CameraMode,
  ControlConfig,
  DroneControlInput,
  DroneEntity,
  DroneLoadout,
  GameScreenState,
  MatchSettings,
  MatchStats,
  PIDRatesConfig,
  PracticeDrill,
  PracticeStats,
  TeamId,
  TelemetrySnapshot,
  TransmitterLiveState,
} from './types';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 180;
const WIND_STREAK_COUNT = 72;

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export interface EngineCallbacks {
  onTelemetry: (snap: TelemetrySnapshot) => void;
  onGameOver: (stats: MatchStats) => void;
  onTransmitterUpdate: (tx: TransmitterLiveState) => void;
}

export class DroneSoccerEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private arena: ArenaVisualHandle;
  private ballVisual: { group: THREE.Group; mesh: THREE.Mesh; shadowDisc: THREE.Mesh };
  private droneVisuals = new Map<string, DroneVisualHandle>();
  private audio = new DroneAudioEngine();
  private isSoftwareGl: boolean;
  private callbacks: EngineCallbacks;
  private multiplayer: MultiplayerClient | null = null;

  // Particle ring buffers
  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleCursor = 0;
  private windMesh: THREE.InstancedMesh;
  private windPositions: THREE.Vector3[] = [];
  private windSeeds: number[] = [];

  // Simulation state
  private screen: GameScreenState = 'title';
  private inspectWorkshop = false;
  private loadout: DroneLoadout;
  private pidConfig: PIDRatesConfig;
  private controlConfig: ControlConfig;
  private matchSettings: MatchSettings;
  private cameraMode: CameraMode = 'chase';
  private armed = true;

  private drones: DroneEntity[] = [];
  private ball: BallEntity = createBallEntity();
  private stats: MatchStats = {
    blueScore: 0,
    amberScore: 0,
    blueSets: 0,
    amberSets: 0,
    setNumber: 1,
    playerGoals: 0,
    playerShots: 0,
    playerSaves: 0,
    playerHits: 0,
    maxSpeedKmh: 0,
    timeRemainingSec: 180,
    elapsedSec: 0,
    matchWinner: null,
  };

  private simTime = 0;
  private physicsAccum = 0;
  private hitstopTimer = 0;
  private trauma = 0;
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private goalBanner: { team: TeamId; scorer: string; modeLabel: string } | null = null;
  private goalBannerTimer = 0;
  private goalResetTimer = 0;
  private blueGoalFlash = 0;
  private amberGoalFlash = 0;
  private keys = new Set<string>();
  private currentWindVec = { x: 0, y: 0, z: 0 };
  private netSyncTimer = 0;
  private lastTelemetryTime = 0;
  private lastTxTime = 0;
  private lastArmPress = false;
  private lastResetPress = false;
  private smoothedCamPos = new THREE.Vector3(0, 6.95, -14.7);
  private smoothedCamLook = new THREE.Vector3(0, 7.1, 4.0);
  private inspectAngle = 0.7;
  private inspectJustOpened = false;

  private frameId = 0;
  private isDisposed = false;
  private lastFrameMs = 0;
  private resizeObserver: ResizeObserver;
  private playerTeam: TeamId = 'blue';
  private multiplayerActive = false;
  private practiceMode = false;
  private practiceDrill: PracticeDrill = 'solo';
  private practiceStats: PracticeStats = createPracticeStats();

  constructor(
    container: HTMLElement,
    initial: {
      loadout: DroneLoadout;
      pid: PIDRatesConfig;
      controls: ControlConfig;
      match: MatchSettings;
      muted: boolean;
    },
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.loadout = { ...initial.loadout };
    this.pidConfig = structuredClone(initial.pid);
    this.controlConfig = structuredClone(initial.controls);
    this.matchSettings = structuredClone(initial.match);
    this.callbacks = callbacks;
    this.audio.setMuted(initial.muted);

    // Software WebGL detection (never user-agent)
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // WebGL context loss guard
    renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

    // Scene + crisp atmospheric horizon haze matched to daylight sky dome
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc2d6eb);
    scene.fog = new THREE.FogExp2(0xc2d6eb, 0.0056);
    this.scene = scene;

    // Mandatory RoomEnvironment PBR reflections (titanium, anodized copper, carbon weave, sapphire lens)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.12, 260);
    renderer.setSize(width, height, false);

    // 3-Point Warm/Cool Architectural Daylight Stadium Lighting Rig
    const hemi = new THREE.HemisphereLight(0xdcecff, 0x26382b, 0.85);
    hemi.position.set(0, 32, 0);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d4, 2.45);
    sun.position.set(16, 26, 12);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 78;
    sun.shadow.camera.left = -26;
    sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 28;
    sun.shadow.camera.bottom = -28;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.018;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88c9ff, 0.72);
    rim.position.set(-18, 14, -18);
    scene.add(rim);

    // Procedural PBR Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    // Stadium Arena
    this.arena = buildArena(this.textures, this.isSoftwareGl, this.matchSettings.droneClass);
    scene.add(this.arena.group);

    // Soccer Ball
    this.ballVisual = buildSoccerBall(this.textures, this.isSoftwareGl);
    scene.add(this.ballVisual.group);
    scene.add(this.ballVisual.shadowDisc);

    // Impact / Goal Burst Instanced Particles (zero GC)
    const pGeo = new THREE.OctahedronGeometry(0.11, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -50, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, _color);
    }
    scene.add(this.particleMesh);

    // Diegetic 3D Wind Streamline Particles (visibly fly with live wind vector!)
    const wGeo = new THREE.BoxGeometry(0.03, 0.03, 1.35);
    const wMat = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.windMesh = new THREE.InstancedMesh(wGeo, wMat, WIND_STREAK_COUNT);
    this.windMesh.frustumCulled = false;
    for (let i = 0; i < WIND_STREAK_COUNT; i++) {
      this.windPositions.push(
        new THREE.Vector3(
          (Math.random() - 0.5) * ARENA.halfWidth * 1.9,
          0.9 + Math.random() * (ARENA.height - 1.6),
          (Math.random() - 0.5) * ARENA.halfLength * 1.9,
        ),
      );
      this.windSeeds.push(0.7 + Math.random() * 0.65);
    }
    scene.add(this.windMesh);

    // Spawn initial exhibition match for the live title flyover
    this.setupMatchEntities(false);

    if (!this.isSoftwareGl) {
      renderer.compile(scene, this.camera);
    }

    // Input listeners
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastFrameMs = performance.now();
    this.tick();
  }

  private handleResize(): void {
    if (this.isDisposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (
      ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) &&
      this.screen === 'playing'
    ) {
      e.preventDefault();
    }
    this.keys.add(code);

    if (this.screen === 'playing') {
      if (code === 'KeyC') {
        this.cycleCamera();
      } else if (code === 'KeyM') {
        this.toggleMute();
      } else if (code === 'KeyR') {
        this.resetKickoff(false);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  private handleVisibility = (): void => {
    if (document.hidden) this.keys.clear();
  };

  public attachMultiplayer(client: MultiplayerClient | null): void {
    this.multiplayer = client;
  }

  public setInspectWorkshop(open: boolean): void {
    if (open && !this.inspectWorkshop) {
      this.inspectJustOpened = true;
      this.inspectAngle = 0.52; // Hero front-3/4 angle showcasing camera lens, 6S battery & geodesic lattice
    }
    this.inspectWorkshop = open;
  }

  public updateLoadout(loadout: DroneLoadout): void {
    this.loadout = { ...loadout };
    const player = this.drones.find((d) => d.isPlayer);
    if (player) {
      player.loadout = { ...loadout };
      const classScale = this.matchSettings.droneClass === '20' ? 0.72 : 1.0;
      player.specs = deriveDroneSpecs(loadout);
      player.specs.radiusM *= classScale;
      const vis = this.droneVisuals.get(player.id);
      vis?.updateLoadout(loadout, player.team, true);
      vis?.group.scale.setScalar(classScale);
    }
  }

  public updatePIDConfig(pid: PIDRatesConfig): void {
    this.pidConfig = structuredClone(pid);
  }

  public updateControlConfig(controls: ControlConfig): void {
    this.controlConfig = structuredClone(controls);
  }

  public updateMatchSettings(settings: MatchSettings): void {
    const squadChanged =
      settings.teamSize !== this.matchSettings.teamSize ||
      settings.droneClass !== this.matchSettings.droneClass ||
      settings.mode !== this.matchSettings.mode;
    this.matchSettings = structuredClone(settings);
    if (squadChanged) {
      this.setupMatchEntities(this.screen === 'playing');
    }
    this.pushTelemetry(true);
  }

  public setScreenState(next: GameScreenState): void {
    const leavingPracticeToTitle = next === 'title' && this.practiceMode;
    this.screen = next;
    document.body.dataset.state = next;
    if (leavingPracticeToTitle) {
      this.practiceMode = false;
      this.goalBanner = null;
      this.goalBannerTimer = 0;
      this.setupMatchEntities(false);
    }
    if (next !== 'playing') {
      this.keys.clear();
      this.audio.updateContinuous({
        active: false,
        throttle: 0,
        airspeedMs: 0,
        windSpeedMs: 0,
        boost: false,
      });
    } else {
      this.audio.unlock();
    }
  }

  public startNewMatch(multiplayerMode = false, team: TeamId = 'blue'): void {
    this.practiceMode = false;
    this.multiplayerActive = multiplayerMode;
    this.playerTeam = team;
    this.audio.unlock();
    this.stats = {
      blueScore: 0,
      amberScore: 0,
      blueSets: 0,
      amberSets: 0,
      setNumber: 1,
      playerGoals: 0,
      playerShots: 0,
      playerSaves: 0,
      playerHits: 0,
      maxSpeedKmh: 0,
      timeRemainingSec: this.matchSettings.durationSec,
      elapsedSec: 0,
      matchWinner: null,
    };
    this.goalBanner = null;
    this.goalBannerTimer = 0;
    this.goalResetTimer = 0;
    this.blueGoalFlash = 0;
    this.amberGoalFlash = 0;
    this.armed = !this.controlConfig.armRequired;
    this.setupMatchEntities(true);
    this.countdownTimer = 2.6;
    this.lastCountdownInt = 4;
    this.setScreenState('playing');
    this.pushTelemetry(true);
  }

  public startPractice(drill?: PracticeDrill): void {
    this.practiceMode = true;
    this.multiplayerActive = false;
    this.playerTeam = 'blue';
    if (drill) this.practiceDrill = drill;
    this.practiceStats = createPracticeStats();
    this.audio.unlock();
    this.stats = {
      ...this.stats,
      blueScore: 0,
      amberScore: 0,
      playerGoals: 0,
      playerShots: 0,
      playerSaves: 0,
      playerHits: 0,
      maxSpeedKmh: 0,
      timeRemainingSec: this.matchSettings.durationSec,
      elapsedSec: 0,
      matchWinner: null,
    };
    this.goalBanner = null;
    this.goalBannerTimer = 0;
    this.goalResetTimer = 0;
    this.blueGoalFlash = 0;
    this.amberGoalFlash = 0;
    this.armed = !this.controlConfig.armRequired;
    this.setupMatchEntities(true);
    this.countdownTimer = 0;
    this.lastCountdownInt = -1;
    this.setScreenState('playing');
    this.pushTelemetry(true);
  }

  public setPracticeDrill(drill: PracticeDrill): void {
    if (!this.practiceMode) return;
    this.practiceDrill = drill;
    this.practiceStats.currentSplitSec = 0;
    this.goalBanner = null;
    this.goalBannerTimer = 0;
    this.setupMatchEntities(this.screen === 'playing');
    this.pushTelemetry(true);
  }

  public startNextSet(): void {
    this.audio.unlock();
    this.stats.setNumber += 1;
    this.stats.blueScore = 0;
    this.stats.amberScore = 0;
    this.stats.timeRemainingSec = this.matchSettings.durationSec;
    this.stats.matchWinner = null;
    this.goalBanner = null;
    this.goalBannerTimer = 0;
    this.goalResetTimer = 0;
    this.setupMatchEntities(true);
    this.countdownTimer = 2.4;
    this.lastCountdownInt = 4;
    this.setScreenState('playing');
    this.pushTelemetry(true);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'broadcast', 'fpv'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.pushTelemetry(true);
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.pushTelemetry(true);
    return next;
  }

  public applyRemoteBall(p: [number, number, number], v: [number, number, number]): void {
    if (!this.multiplayerActive || this.multiplayer?.isHost()) return;
    this.ball.position.x = THREE.MathUtils.lerp(this.ball.position.x, p[0], 0.45);
    this.ball.position.y = THREE.MathUtils.lerp(this.ball.position.y, p[1], 0.45);
    this.ball.position.z = THREE.MathUtils.lerp(this.ball.position.z, p[2], 0.45);
    this.ball.velocity.x = v[0];
    this.ball.velocity.y = v[1];
    this.ball.velocity.z = v[2];
  }

  public applyRemotePlayer(payload: {
    id: string;
    team: TeamId;
    name: string;
    loadout: DroneLoadout;
    state: { p: [number, number, number]; v: [number, number, number]; e: [number, number, number]; t: number; b: boolean };
  }): void {
    if (!this.multiplayerActive) return;
    let d = this.drones.find((x) => x.id === payload.id);
    if (!d) {
      d = createDroneEntity({
        id: payload.id,
        name: payload.name,
        team: payload.team,
        isPlayer: false,
        isRemote: true,
        isStriker: true,
        archetype: 'striker',
        position: { x: payload.state.p[0], y: payload.state.p[1], z: payload.state.p[2] },
        yaw: payload.state.e[1],
        loadout: payload.loadout,
      });
      this.drones.push(d);
      const vis = buildDroneModel(payload.loadout, payload.team, true, this.textures, this.isSoftwareGl);
      this.droneVisuals.set(d.id, vis);
      this.scene.add(vis.group);
      this.scene.add(vis.shadowDisc);
    }
    d.position.x = THREE.MathUtils.lerp(d.position.x, payload.state.p[0], 0.5);
    d.position.y = THREE.MathUtils.lerp(d.position.y, payload.state.p[1], 0.5);
    d.position.z = THREE.MathUtils.lerp(d.position.z, payload.state.p[2], 0.5);
    d.velocity.x = payload.state.v[0];
    d.velocity.y = payload.state.v[1];
    d.velocity.z = payload.state.v[2];
    d.euler.x = payload.state.e[0];
    d.euler.y = payload.state.e[1];
    d.euler.z = payload.state.e[2];
    d.throttleActual = payload.state.t;
  }

  public applyRemoteGoal(team: TeamId, scorer: string, blueScore: number, amberScore: number): void {
    this.stats.blueScore = blueScore;
    this.stats.amberScore = amberScore;
    this.triggerGoalVisuals(team, scorer);
  }

  private clearDroneVisuals(): void {
    for (const vis of this.droneVisuals.values()) {
      this.scene.remove(vis.group);
      this.scene.remove(vis.shadowDisc);
      vis.dispose();
    }
    this.droneVisuals.clear();
  }

  private setupMatchEntities(isLiveMatch: boolean): void {
    this.clearDroneVisuals();
    this.drones = [];
    const teamSize = this.multiplayerActive ? Math.max(1, Math.min(5, this.matchSettings.teamSize)) : this.matchSettings.teamSize;
    const playerYaw = this.playerTeam === 'blue' ? Math.PI : 0;
    const classScale = this.matchSettings.droneClass === '20' ? 0.72 : 1.0;
    this.arena.setDroneClass(this.matchSettings.droneClass);

    // 1. Player Striker Drone
    const player = createDroneEntity({
      id: 'player',
      name: 'YOU',
      team: this.playerTeam,
      isPlayer: true,
      isStriker: true,
      archetype: 'striker',
      position: { x: 0, y: 5.4, z: this.playerTeam === 'blue' ? -10.5 : 10.5 },
      yaw: playerYaw,
      loadout: this.loadout,
    });
    this.drones.push(player);

    // 2. Official FIDA 5v5 Class 40 (Keeper, Sweeper, Guide Blocker, Interceptor) / 3v3 Class 20 formations
    const blueSlots: Array<{ archetype: 'striker' | 'keeper' | 'sweeper' | 'guide' | 'interceptor'; x: number; y: number; z: number; name: string }> = [
      { archetype: 'keeper', x: 0, y: ARENA.goalY, z: -ARENA.goalZ + 1.45, name: 'B-KEEP' },
      { archetype: 'guide', x: 3.6, y: 5.6, z: -7.8, name: 'B-GUIDE' },
      { archetype: 'sweeper', x: -3.2, y: ARENA.goalY - 1.2, z: -13.6, name: 'B-SWP' },
      { archetype: 'interceptor', x: -4.0, y: 5.4, z: -8.8, name: 'B-INTC' },
    ];
    const amberSlots: Array<{ archetype: 'striker' | 'keeper' | 'sweeper' | 'guide' | 'interceptor'; x: number; y: number; z: number; name: string }> = [
      { archetype: 'striker', x: 0, y: 5.4, z: 10.5, name: 'A-STRK' },
      { archetype: 'keeper', x: 0, y: ARENA.goalY, z: ARENA.goalZ - 1.45, name: 'A-KEEP' },
      { archetype: 'guide', x: -3.6, y: 5.6, z: 7.8, name: 'A-GUIDE' },
      { archetype: 'sweeper', x: 3.2, y: ARENA.goalY - 1.2, z: 13.6, name: 'A-SWP' },
      { archetype: 'interceptor', x: 4.0, y: 5.4, z: 8.8, name: 'A-INTC' },
    ];

    if (this.practiceMode) {
      const drillArchetypes = getPracticeOpponentArchetypes(this.practiceDrill);
      for (let i = 0; i < drillArchetypes.length; i++) {
        const arch = drillArchetypes[i];
        const slot = amberSlots.find((s) => s.archetype === arch);
        if (!slot) continue;
        this.drones.push(
          createDroneEntity({
            id: `amber_ai_${i}`,
            name: slot.name,
            team: 'amber',
            isPlayer: false,
            isStriker: false,
            archetype: slot.archetype,
            position: { x: slot.x, y: slot.y, z: slot.z },
            yaw: 0,
            loadout: AMBER_AI_LOADOUT,
          }),
        );
      }
    } else if (this.playerTeam === 'blue') {
      for (let i = 0; i < teamSize - 1; i++) {
        const slot = blueSlots[i];
        this.drones.push(
          createDroneEntity({
            id: `blue_ai_${i}`,
            name: slot.name,
            team: 'blue',
            isPlayer: false,
            isStriker: false,
            archetype: slot.archetype,
            position: { x: slot.x, y: slot.y, z: slot.z },
            yaw: Math.PI,
            loadout: { ...this.loadout, liveryId: 'cobalt-pulse' },
          }),
        );
      }
      for (let i = 0; i < teamSize; i++) {
        const slot = amberSlots[i];
        this.drones.push(
          createDroneEntity({
            id: `amber_ai_${i}`,
            name: slot.name,
            team: 'amber',
            isPlayer: false,
            isStriker: i === 0,
            archetype: slot.archetype,
            position: { x: slot.x, y: slot.y, z: slot.z },
            yaw: 0,
            loadout: AMBER_AI_LOADOUT,
          }),
        );
      }
    } else {
      for (let i = 0; i < teamSize; i++) {
        const slot = i === 0 ? { archetype: 'striker' as const, x: 0, y: 5.4, z: -10.5, name: 'B-STRK' } : blueSlots[i - 1];
        this.drones.push(
          createDroneEntity({
            id: `blue_ai_${i}`,
            name: slot.name,
            team: 'blue',
            isPlayer: false,
            isStriker: i === 0,
            archetype: slot.archetype,
            position: { x: slot.x, y: slot.y, z: slot.z },
            yaw: Math.PI,
            loadout: { ...this.loadout, liveryId: 'cobalt-pulse' },
          }),
        );
      }
      for (let i = 0; i < teamSize - 1; i++) {
        const slot = amberSlots[i + 1];
        this.drones.push(
          createDroneEntity({
            id: `amber_ai_${i}`,
            name: slot.name,
            team: 'amber',
            isPlayer: false,
            isStriker: false,
            archetype: slot.archetype,
            position: { x: slot.x, y: slot.y, z: slot.z },
            yaw: 0,
            loadout: AMBER_AI_LOADOUT,
          }),
        );
      }
    }

    for (const d of this.drones) {
      d.specs.radiusM *= classScale;
      const vis = buildDroneModel(d.loadout, d.team, d.isStriker, this.textures, this.isSoftwareGl);
      vis.group.scale.setScalar(classScale);
      this.droneVisuals.set(d.id, vis);
      this.scene.add(vis.group);
      this.scene.add(vis.shadowDisc);
    }

    this.ball = createBallEntity();
    const showBall = !this.practiceMode && this.matchSettings.mode === 'ball';
    this.ballVisual.group.visible = showBall;
    this.ballVisual.shadowDisc.visible = showBall;

    if (isLiveMatch) {
      const backDir = this.playerTeam === 'blue' ? -1 : 1;
      const startZ = this.playerTeam === 'blue' ? -10.5 : 10.5;
      this.smoothedCamPos.set(0, 6.95, startZ + backDir * 4.2);
      this.smoothedCamLook.set(0, 7.1, -backDir * 4.0);
      this.camera.position.copy(this.smoothedCamPos);
      this.camera.lookAt(this.smoothedCamLook);
    }
  }

  public resetKickoff(keepCountdown = true): void {
    this.ball.position = { x: 0, y: 5.2, z: 0 };
    this.ball.velocity = { x: 0, y: 0, z: 0 };
    this.ball.angularVel = { x: 0, y: 0, z: 0 };
    this.ball.lastTouchTeam = null;

    const blueSlots = [
      { x: 0, y: 5.4, z: -10.5 },
      { x: 0, y: ARENA.goalY, z: -ARENA.goalZ + 1.45 },
      { x: 3.6, y: 5.6, z: -7.8 },
      { x: -3.2, y: ARENA.goalY - 1.2, z: -13.6 },
      { x: -4.0, y: 5.4, z: -8.8 },
    ];
    const amberSlots = [
      { x: 0, y: 5.4, z: 10.5 },
      { x: 0, y: ARENA.goalY, z: ARENA.goalZ - 1.45 },
      { x: -3.6, y: 5.6, z: 7.8 },
      { x: 3.2, y: ARENA.goalY - 1.2, z: 13.6 },
      { x: 4.0, y: 5.4, z: 8.8 },
    ];
    let bi = 0;
    let ai = 0;
    for (const d of this.drones) {
      if (d.isRemote) continue;
      const slot = d.team === 'blue' ? blueSlots[bi++ % blueSlots.length] : amberSlots[ai++ % amberSlots.length];
      d.position = { ...slot };
      d.velocity = { x: 0, y: 0, z: 0 };
      d.euler = { x: 0, y: d.team === 'blue' ? Math.PI : 0, z: 0 };
      d.angularVel = { x: 0, y: 0, z: 0 };
      d.batteryPct = Math.min(100, d.batteryPct + 14);
      d.boostCharge = d.specs.boostCapacity;
      d.strikerNeedsReset = false;
    }

    if (this.practiceMode) {
      this.practiceStats.currentSplitSec = 0;
      for (const d of this.drones) {
        if (d.team === 'blue') {
          d.batteryPct = 100;
          d.boostCharge = d.specs.boostCapacity;
        }
      }
      this.countdownTimer = 0;
    } else if (keepCountdown) {
      this.countdownTimer = 1.8;
      this.lastCountdownInt = 3;
    }
    const backDir = this.playerTeam === 'blue' ? -1 : 1;
    const startZ = this.playerTeam === 'blue' ? -10.5 : 10.5;
    this.smoothedCamPos.set(0, 6.95, startZ + backDir * 4.2);
    this.smoothedCamLook.set(0, 7.1, -backDir * 4.0);
    this.camera.position.copy(this.smoothedCamPos);
    this.camera.lookAt(this.smoothedCamLook);
  }

  private spawnParticles(pos: { x: number; y: number; z: number }, count: number, colorHex: number, speed = 6.5, life = 0.55): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.pos.set(pos.x, pos.y, pos.z);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI;
      const spd = speed * (0.4 + Math.random() * 0.85);
      p.vel.set(Math.cos(theta) * Math.cos(phi) * spd, Math.abs(Math.sin(phi) * spd) + 1.2, Math.sin(theta) * Math.cos(phi) * spd);
      p.life = life * (0.7 + Math.random() * 0.5);
      p.maxLife = p.life;
      p.scale = 0.8 + Math.random() * 0.9;
      p.color.setHex(colorHex);
    }
  }

  private readPlayerInput(tx: TransmitterLiveState): DroneControlInput {
    // Physical RC transmitter takes priority when connected & active or mapped
    if (tx.connected && (this.controlConfig.scheme === 'transmitter' || Math.hypot(tx.mapped.roll, tx.mapped.pitch, tx.mapped.yaw, tx.mapped.throttle) > 0.08)) {
      if (this.controlConfig.armRequired && tx.mapped.arm && !this.lastArmPress) {
        this.armed = !this.armed;
      }
      this.lastArmPress = tx.mapped.arm;
      if (tx.mapped.reset && !this.lastResetPress) {
        this.resetKickoff(false);
      }
      this.lastResetPress = tx.mapped.reset;

      const throttleVal = this.controlConfig.throttleCentered ? tx.mapped.throttle : tx.mapped.throttle * 1.1;
      return {
        roll: tx.mapped.roll,
        pitch: tx.mapped.pitch,
        yaw: tx.mapped.yaw,
        throttle: throttleVal,
        boost: tx.mapped.boost || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
        brake: this.keys.has('KeyB') || this.keys.has('ControlLeft'),
      };
    }

    // Keyboard control schemes (WASD intuitive aerial soccer, Mode 2, Mode 1)
    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let throttle = 0;

    if (this.controlConfig.scheme === 'mode2') {
      if (this.keys.has('ArrowUp')) pitch += 1;
      if (this.keys.has('ArrowDown')) pitch -= 1;
      if (this.keys.has('ArrowRight')) roll += 1;
      if (this.keys.has('ArrowLeft')) roll -= 1;
      if (this.keys.has('KeyW')) throttle += 1;
      if (this.keys.has('KeyS')) throttle -= 1;
      if (this.keys.has('KeyD')) yaw += 1;
      if (this.keys.has('KeyA')) yaw -= 1;
    } else if (this.controlConfig.scheme === 'mode1') {
      if (this.keys.has('KeyW')) pitch += 1;
      if (this.keys.has('KeyS')) pitch -= 1;
      if (this.keys.has('ArrowRight')) roll += 1;
      if (this.keys.has('ArrowLeft')) roll -= 1;
      if (this.keys.has('ArrowUp')) throttle += 1;
      if (this.keys.has('ArrowDown')) throttle -= 1;
      if (this.keys.has('KeyD')) yaw += 1;
      if (this.keys.has('KeyA')) yaw -= 1;
    } else {
      // Intuitive WASD / Arrows hybrid
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitch += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitch -= 1;
      if (this.keys.has('KeyD')) roll += 1;
      if (this.keys.has('KeyA')) roll -= 1;
      if (this.keys.has('KeyE') || this.keys.has('ArrowRight')) yaw += 1;
      if (this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) yaw -= 1;
      if (this.keys.has('Space')) throttle += 1;
      if (this.keys.has('KeyC') === false && (this.keys.has('ControlLeft') || this.keys.has('KeyF') || this.keys.has('KeyZ'))) throttle -= 1;
    }

    return {
      roll: clamp(roll, -1, 1),
      pitch: clamp(pitch, -1, 1),
      yaw: clamp(yaw, -1, 1),
      throttle: clamp(throttle, -1, 1),
      boost: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      brake: this.keys.has('KeyX'),
    };
  }

  private triggerGoalVisuals(
    team: TeamId,
    scorer: string,
    continuousFida = false,
    practiceSplitSec?: number,
  ): void {
    const color = team === 'blue' ? 0x38bdf8 : 0xfbbf24;
    const gz = team === 'blue' ? ARENA.goalZ : -ARENA.goalZ;
    this.spawnParticles({ x: 0, y: ARENA.goalY, z: gz }, 44, color, 11.5, 1.35);
    this.spawnParticles({ x: 0, y: ARENA.goalY, z: gz }, 22, 0xffffff, 8.5, 1.0);
    if (team === 'blue') this.amberGoalFlash = 1.0;
    else this.blueGoalFlash = 1.0;
    this.trauma = continuousFida ? 0.45 : 0.85;
    this.hitstopTimer = this.practiceMode ? 0.02 : continuousFida ? 0.04 : 0.08;
    this.audio.playGoalFanfare();
    const isPracticeGoal = this.practiceMode && practiceSplitSec !== undefined;
    this.goalBanner = {
      team,
      scorer: isPracticeGoal ? `${practiceSplitSec.toFixed(1)}s Split` : scorer,
      modeLabel: isPracticeGoal
        ? 'Practice Goal · Reset at Half-Line'
        : this.matchSettings.mode === 'striker'
          ? 'FIDA Goal · Return to Half-Line'
          : 'Aerial Goal',
    };
    this.goalBannerTimer = isPracticeGoal ? 1.55 : continuousFida ? 1.85 : 2.4;
    // Authentic FIDA play is CONTINUOUS — no kickoff reset freeze after a Striker goal!
    this.goalResetTimer = continuousFida ? 0 : 2.2;
    this.pushTelemetry(true);
  }

  private stepSimulation(dt: number, tx: TransmitterLiveState): void {
    this.simTime += dt;

    // Live wind vector including dynamic turbulence gusts
    this.currentWindVec = computeWindVector(this.matchSettings.wind, this.simTime);

    // Pause physics cleanly when paused or gameover
    if (this.screen === 'paused' || this.screen === 'gameover') {
      return;
    }

    // Countdown tick before kickoff
    if (this.screen === 'playing' && this.countdownTimer > 0) {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const sec = Math.ceil(this.countdownTimer);
      if (sec !== this.lastCountdownInt && sec >= 0 && sec <= 3) {
        this.lastCountdownInt = sec;
        this.audio.playCountdownBeep(sec === 0);
      }
      if (this.goalBannerTimer > 0) this.goalBannerTimer = Math.max(0, this.goalBannerTimer - dt);
      return;
    }

    // Hitstop freeze frames for heavy impacts/goals
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    if (this.goalBannerTimer > 0) {
      this.goalBannerTimer = Math.max(0, this.goalBannerTimer - dt);
      if (this.goalBannerTimer === 0) this.goalBanner = null;
    }

    // Decay goal ring green flash timers
    this.blueGoalFlash = Math.max(0, this.blueGoalFlash - dt * 1.4);
    this.amberGoalFlash = Math.max(0, this.amberGoalFlash - dt * 1.4);

    // Goal reset celebration pause (used only in Ball Practice mode)
    if (this.goalResetTimer > 0) {
      this.goalResetTimer = Math.max(0, this.goalResetTimer - dt);
      if (this.goalResetTimer === 0) {
        this.goalBanner = null;
        this.resetKickoff(true);
      }
      this.stepParticles(dt);
      return;
    }

    const playerInput = this.screen === 'playing'
      ? this.readPlayerInput(tx)
      : { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, brake: false };

    const prevBallPos = { ...this.ball.position };
    const prevDronePos = new Map<string, { x: number; y: number; z: number }>();

    // Step every drone
    for (const d of this.drones) {
      prevDronePos.set(d.id, { ...d.position });
      if (d.isRemote) continue;

      let input: DroneControlInput;
      if (d.isPlayer && this.screen === 'playing') {
        input = playerInput;
      } else {
        input = computeAIControl(
          d,
          this.ball,
          this.drones,
          this.currentWindVec,
          this.screen === 'title' ? 'pro' : this.matchSettings.difficulty,
          this.matchSettings.mode,
          this.simTime,
        );
      }

      const dronePid = d.isPlayer ? this.pidConfig : this.pidConfig;
      const windAtDrone = computeWindVector(this.matchSettings.wind, this.simTime, d.position);
      stepDronePhysics(d, input, dronePid, windAtDrone, dt, {
        armed: d.isPlayer && this.screen === 'playing' ? this.armed : true,
        windAffects: true,
      });

      const rimHit = resolveGoalRingRimBounce(
        d.position,
        d.velocity,
        d.specs.radiusM,
        this.matchSettings.droneClass,
      );
      if (rimHit) {
        this.spawnParticles(d.position, 6, 0xfbbf24, 4.5, 0.35);
        if (this.screen === 'playing') this.audio.playCollision('rim', 0.45);
      }

      // Subtle low-altitude rotor prop-wash turf ripple/dust puffs when hovering close to the grass
      if (d.position.y < 2.25 && d.throttleActual > 0.25 && Math.random() < dt * (7.5 - d.position.y * 2.5)) {
        const angle = Math.random() * Math.PI * 2;
        this.spawnParticles(
          {
            x: d.position.x + Math.cos(angle) * 0.45,
            y: 0.06,
            z: d.position.z + Math.sin(angle) * 0.45,
          },
          1,
          0xa7c4a0,
          2.6,
          0.32,
        );
      }

      // Official FIDA Striker mode: non-stop continuous play + mandatory Half-Line Reset!
      if ((this.matchSettings.mode === 'striker' || this.practiceMode) && d.isStriker) {
        const prev = prevDronePos.get(d.id)!;
        if (d.strikerNeedsReset && hasClearedHalfLineForReset(d.team, d.position.z)) {
          d.strikerNeedsReset = false;
          if (d.isPlayer && this.practiceMode) {
            this.practiceStats.currentSplitSec = 0;
          }
          if (d.isPlayer && this.screen === 'playing') {
            this.audio.playCountdownBeep(true);
            this.spawnParticles(d.position, 14, d.team === 'blue' ? 0x38bdf8 : 0xfbbf24, 5.5, 0.48);
            this.pushTelemetry(true);
          }
        } else if (evaluateFidaStrikerGoal(d, prev, d.position, this.matchSettings.droneClass)) {
          d.goalCooldown = 1.6;
          d.strikerNeedsReset = true;
          if (this.screen === 'playing') {
            if (this.practiceMode && d.isPlayer) {
              const split = Math.max(0.1, this.practiceStats.currentSplitSec);
              this.practiceStats = recordPracticeGoal(this.practiceStats, split);
              this.stats.blueScore = this.practiceStats.goals;
              this.stats.playerGoals = this.practiceStats.goals;
              this.triggerGoalVisuals(d.team, d.name, true, split);
            } else {
              if (d.team === 'blue') this.stats.blueScore += 1;
              else this.stats.amberScore += 1;
              if (d.isPlayer) this.stats.playerGoals += 1;
              if (this.multiplayerActive && this.multiplayer?.isHost()) {
                this.multiplayer.sendGoal(d.team, d.name);
              }
              this.triggerGoalVisuals(d.team, d.name, true);
            }
          }
        }
      }
    }

    // Drone vs Drone collisions
    for (let i = 0; i < this.drones.length; i++) {
      for (let j = i + 1; j < this.drones.length; j++) {
        const ev = resolveDroneDroneCollision(this.drones[i], this.drones[j]);
        if (ev) {
          this.spawnParticles(ev.position, Math.round(4 + ev.intensity * 8), 0xf8fafc, 5.5, 0.32);
          if (this.screen === 'playing' && ev.intensity > 0.28) {
            this.audio.playCollision('drone-drone', ev.intensity);
            if (this.drones[i].isPlayer || this.drones[j].isPlayer) {
              this.stats.playerHits += 1;
              this.trauma = Math.min(1, this.trauma + ev.intensity * 0.4);
            }
          }
        }
      }
    }

    // Ball physics (in Ball Soccer mode, disabled in FIDA Practice mode)
    const isBallMode = !this.practiceMode && this.matchSettings.mode === 'ball';
    this.ballVisual.group.visible = isBallMode;
    this.ballVisual.shadowDisc.visible = isBallMode;

    if (isBallMode) {
      const ballWind = computeWindVector(this.matchSettings.wind, this.simTime, this.ball.position);
      stepBallPhysics(this.ball, ballWind, dt);
      const rimBallHit = resolveGoalRingRimBounce(
        this.ball.position,
        this.ball.velocity,
        this.ball.radiusM,
        this.matchSettings.droneClass,
      );
      if (rimBallHit) {
        this.spawnParticles(this.ball.position, 8, 0xe2e8f0, 5.0, 0.4);
        if (this.screen === 'playing') this.audio.playCollision('rim', 0.65);
      }

      for (const d of this.drones) {
        const ev = resolveDroneBallCollision(d, this.ball, this.simTime);
        if (ev) {
          this.spawnParticles(ev.position, Math.round(6 + ev.intensity * 12), d.team === 'blue' ? 0x38bdf8 : 0xfbbf24, 6.2, 0.42);
          if (this.screen === 'playing') {
            this.audio.playCollision('drone-ball', ev.intensity);
            if (d.isPlayer) {
              this.trauma = Math.min(1, this.trauma + ev.intensity * 0.25);
              const shotDir = d.team === 'blue' ? 1 : -1;
              if (this.ball.velocity.z * shotDir > 7) this.stats.playerShots += 1;
            }
          }
        }
      }

      // Check ball goal ring crossing
      const scoringTeam = checkGoalRingCrossing(
        prevBallPos,
        this.ball.position,
        this.ball.radiusM,
        this.matchSettings.droneClass,
      );
      if (scoringTeam) {
        if (this.screen === 'title') {
          this.resetKickoff(false);
        } else if (this.screen === 'playing' && (!this.multiplayerActive || this.multiplayer?.isHost())) {
          if (scoringTeam === 'blue') this.stats.blueScore += 1;
          else this.stats.amberScore += 1;
          const scorer = this.ball.lastTouchId === 'player' ? 'YOU' : this.ball.lastTouchTeam === scoringTeam ? (scoringTeam === 'blue' ? 'BLUE' : 'AMBER') : 'OWN GOAL';
          if (this.ball.lastTouchId === 'player' && scoringTeam === this.playerTeam) {
            this.stats.playerGoals += 1;
          }
          if (this.multiplayerActive && this.multiplayer?.isHost()) {
            this.multiplayer.sendGoal(scoringTeam, scorer);
          }
          this.triggerGoalVisuals(scoringTeam, scorer);
        }
      }
    }

    // Match timer & player stats
    if (this.screen === 'playing') {
      this.stats.elapsedSec += dt;
      if (this.practiceMode) {
        this.practiceStats.elapsedSec += dt;
      } else {
        this.stats.timeRemainingSec = Math.max(0, this.stats.timeRemainingSec - dt);
      }
      const p = this.drones.find((d) => d.isPlayer);
      if (p) {
        if (this.practiceMode) {
          // Unlimited battery & boost during practice tuning sessions
          p.batteryPct = 100;
          p.boostCharge = p.specs.boostCapacity;
          if (!p.strikerNeedsReset) {
            this.practiceStats.currentSplitSec += dt;
          }
        }
        const kmh = Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z) * 3.6;
        if (kmh > this.stats.maxSpeedKmh) this.stats.maxSpeedKmh = kmh;

        this.audio.updateContinuous({
          active: this.armed,
          throttle: p.throttleActual,
          airspeedMs: kmh / 3.6,
          windSpeedMs: Math.hypot(this.currentWindVec.x, this.currentWindVec.z),
          boost: playerInput.boost && p.boostCharge > 8,
        });
      }

      if (!this.practiceMode && this.stats.timeRemainingSec <= 0 && !this.goalResetTimer) {
        if (this.stats.blueScore > this.stats.amberScore) this.stats.blueSets += 1;
        else if (this.stats.amberScore > this.stats.blueScore) this.stats.amberSets += 1;

        const targetSets = this.matchSettings.bestOfThree ? 2 : 1;
        if (this.stats.blueSets >= targetSets) {
          this.stats.matchWinner = 'blue';
        } else if (this.stats.amberSets >= targetSets) {
          this.stats.matchWinner = 'amber';
        } else if (!this.matchSettings.bestOfThree) {
          this.stats.matchWinner = 'draw';
        } else {
          this.stats.matchWinner = null; // More sets to play!
        }

        this.setScreenState('gameover');
        this.callbacks.onGameOver({ ...this.stats });
        this.pushTelemetry(true);
      }

      // Broadcast multiplayer state at 20Hz
      if (this.multiplayerActive && this.multiplayer?.connected && p) {
        this.netSyncTimer += dt;
        if (this.netSyncTimer >= 0.05) {
          this.netSyncTimer = 0;
          this.multiplayer.sendPlayerState({
            p: [p.position.x, p.position.y, p.position.z],
            v: [p.velocity.x, p.velocity.y, p.velocity.z],
            e: [p.euler.x, p.euler.y, p.euler.z],
            t: p.throttleActual,
            b: playerInput.boost,
          });
          if (this.multiplayer.isHost() && isBallMode) {
            this.multiplayer.sendBallState(
              [this.ball.position.x, this.ball.position.y, this.ball.position.z],
              [this.ball.velocity.x, this.ball.velocity.y, this.ball.velocity.z],
            );
          }
        }
      }
    }

    this.stepParticles(dt);
    this.stepWindVisuals(dt);
  }

  private stepParticles(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vel.y -= 9.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const frac = p.life / p.maxLife;
      const s = p.scale * frac;
      _dummy.position.copy(p.pos);
      _dummy.rotation.set(this.simTime * 5 + i, this.simTime * 3 + i, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  private stepWindVisuals(dt: number): void {
    const wx = this.currentWindVec.x;
    const wz = this.currentWindVec.z;
    const windSpd = Math.hypot(wx, wz);

    // Update corner stadium windsocks to physically point downwind and flutter with speed!
    const windYaw = windSpd > 0.2 ? Math.atan2(wx, wz) : 0;
    const droop = clamp(1 - windSpd / 12, 0.08, 0.92);
    for (let i = 0; i < this.arena.windFlags.length; i++) {
      const wf = this.arena.windFlags[i];
      wf.pivot.rotation.y = windYaw;
      const flutter = Math.sin(this.simTime * (4 + windSpd * 0.9) + i * 1.4) * (0.04 + windSpd * 0.014);
      wf.mesh.rotation.x = droop * 0.72 + flutter;
      wf.mesh.rotation.y = flutter * 0.7;
    }

    // Update drifting wind streaks across arena
    const visible = windSpd > 0.4;
    this.windMesh.visible = visible;
    if (!visible) return;
    const stretch = clamp(0.45 + windSpd * 0.14, 0.45, 3.2);
    const mat = this.windMesh.material as THREE.MeshBasicMaterial;
    mat.opacity = clamp(windSpd / 28, 0.12, 0.5);

    for (let i = 0; i < WIND_STREAK_COUNT; i++) {
      const wp = this.windPositions[i];
      const spdMult = this.windSeeds[i];
      wp.x += wx * spdMult * dt * 0.85;
      wp.z += wz * spdMult * dt * 0.85;
      wp.y += Math.sin(this.simTime * 2 + i) * 0.2 * dt;

      if (wp.x > ARENA.halfWidth) wp.x = -ARENA.halfWidth;
      if (wp.x < -ARENA.halfWidth) wp.x = ARENA.halfWidth;
      if (wp.z > ARENA.halfLength) wp.z = -ARENA.halfLength;
      if (wp.z < -ARENA.halfLength) wp.z = ARENA.halfLength;

      _dummy.position.copy(wp);
      _dummy.rotation.set(0, windYaw, 0);
      _dummy.scale.set(1, 1, stretch);
      _dummy.updateMatrix();
      this.windMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.windMesh.instanceMatrix.needsUpdate = true;
  }

  private syncVisuals(dt: number): void {
    // Sync drones
    for (const d of this.drones) {
      const vis = this.droneVisuals.get(d.id);
      if (!vis) continue;
      vis.group.position.set(d.position.x, d.position.y, d.position.z);
      vis.group.rotation.order = 'YXZ';
      vis.group.rotation.set(d.euler.x, d.euler.y, d.euler.z);

      // Spin 4 propellers with opposite CW/CCW pairs + radial blur streak arcs
      for (let m = 0; m < vis.propRotors.length; m++) {
        const dir = m === 0 || m === 3 ? 1 : -1;
        vis.propRotors[m].rotation.y += dir * (18 + d.throttleActual * 52) * dt;
        vis.propBlurDiscs[m].rotation.z += dir * (14 + d.throttleActual * 38) * dt;
        const blurMat = vis.propBlurDiscs[m].material as THREE.MeshBasicMaterial;
        blurMat.opacity = clamp(d.throttleActual * 0.34, 0.05, 0.38);
      }

      // Hit flash emissive pulse on cage bounce
      const flash = d.hitFlashTimer > 0 ? 1 : 0;
      for (const hm of vis.hitFlashMeshes) {
        const mat = hm.material as THREE.MeshStandardMaterial;
        mat.emissive.setHex(flash ? 0xffffff : 0x000000);
        mat.emissiveIntensity = flash ? 1.4 : 0;
      }

      // Boost exhaust glow
      const bMat = vis.boostGlow.material as THREE.MeshBasicMaterial;
      const spd = Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z);
      bMat.opacity = clamp((spd - 10) / 14, 0, 0.55);

      // Grounded radial contact shadow scales and fades by height above turf
      vis.shadowDisc.position.set(d.position.x, 0.02, d.position.z);
      const hScale = clamp(1 - d.position.y / 11, 0.35, 1.0);
      vis.shadowDisc.scale.set(1.25 - hScale * 0.35, 1.25 - hScale * 0.35, 1);
      (vis.shadowDisc.material as THREE.MeshBasicMaterial).opacity = hScale * 0.52;
    }

    // Update FIDA Goal Ring Green Flash + Mandatory Half-Line Reset Curtain
    const playerDrone = this.drones.find((d) => d.isPlayer);
    const curtainMat = this.arena.halfLineCurtain.material as THREE.MeshBasicMaterial;
    const showCurtain =
      this.screen === 'playing' &&
      (this.matchSettings.mode === 'striker' || this.practiceMode) &&
      Boolean(playerDrone?.strikerNeedsReset);
    curtainMat.opacity = THREE.MathUtils.damp(
      curtainMat.opacity,
      showCurtain ? 0.22 + Math.sin(this.simTime * 7) * 0.08 : 0,
      9,
      dt,
    );

    const bPlaneMat = this.arena.blueGoalPlane.material as THREE.MeshBasicMaterial;
    const aPlaneMat = this.arena.amberGoalPlane.material as THREE.MeshBasicMaterial;
    const bRingMat = this.arena.blueRing.material as THREE.MeshStandardMaterial;
    const aRingMat = this.arena.amberRing.material as THREE.MeshStandardMaterial;
    if (this.blueGoalFlash > 0.02) {
      bPlaneMat.color.setHex(0x22c55e);
      bPlaneMat.opacity = 0.08 + this.blueGoalFlash * 0.52;
      bRingMat.color.setHex(0x4ade80);
      bRingMat.emissive.setHex(0x22c55e);
      bRingMat.emissiveIntensity = 1.75 + this.blueGoalFlash * 2.1;
    } else {
      bPlaneMat.color.setHex(0x0ea5e9);
      bPlaneMat.opacity = 0.08;
      bRingMat.color.setHex(0x0ea5e9);
      bRingMat.emissive.setHex(0x0ea5e9);
      bRingMat.emissiveIntensity = 1.75;
    }
    if (this.amberGoalFlash > 0.02) {
      aPlaneMat.color.setHex(0x22c55e);
      aPlaneMat.opacity = 0.08 + this.amberGoalFlash * 0.52;
      aRingMat.color.setHex(0x4ade80);
      aRingMat.emissive.setHex(0x22c55e);
      aRingMat.emissiveIntensity = 1.75 + this.amberGoalFlash * 2.1;
    } else {
      aPlaneMat.color.setHex(0xf97316);
      aPlaneMat.opacity = 0.08;
      aRingMat.color.setHex(0xf97316);
      aRingMat.emissive.setHex(0xf97316);
      aRingMat.emissiveIntensity = 1.75;
    }

    // Sync soccer ball
    this.ballVisual.group.position.set(this.ball.position.x, this.ball.position.y, this.ball.position.z);
    this.ballVisual.mesh.rotation.x += (this.ball.velocity.z * 0.4 + this.ball.angularVel.x) * dt;
    this.ballVisual.mesh.rotation.z -= (this.ball.velocity.x * 0.4 + this.ball.angularVel.y) * dt;
    this.ballVisual.shadowDisc.position.set(this.ball.position.x, 0.018, this.ball.position.z);
    const bh = clamp(1 - this.ball.position.y / 10, 0.3, 1.0);
    this.ballVisual.shadowDisc.scale.set(1.3 - bh * 0.35, 1.3 - bh * 0.35, 1);
    (this.ballVisual.shadowDisc.material as THREE.MeshBasicMaterial).opacity = bh * 0.55;
  }

  private updateCamera(dt: number): void {
    const player = this.drones.find((d) => d.isPlayer);

    // Close-up Workshop Drone Inspection Orbit (shifted so drone frames cleanly in open left half!)
    if (this.inspectWorkshop && player) {
      this.inspectAngle += dt * 0.38;
      const camDist = 2.65;
      _v1.set(
        player.position.x + Math.sin(this.inspectAngle) * camDist,
        player.position.y + 0.58,
        player.position.z + Math.cos(this.inspectAngle) * camDist,
      );
      // Offset look target right of camera so drone appears cleanly on the left open viewport
      const rightX = Math.cos(this.inspectAngle);
      const rightZ = -Math.sin(this.inspectAngle);
      _v2.set(
        player.position.x + rightX * 0.62,
        player.position.y - 0.04,
        player.position.z + rightZ * 0.62,
      );
      if (this.inspectJustOpened) {
        this.smoothedCamPos.copy(_v1);
        this.smoothedCamLook.copy(_v2);
        this.camera.fov = 44;
        this.inspectJustOpened = false;
      } else {
        const alpha = 1 - Math.exp(-10 * dt);
        this.smoothedCamPos.lerp(_v1, alpha);
        this.smoothedCamLook.lerp(_v2, alpha);
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 8, dt);
      }
      this.camera.position.copy(this.smoothedCamPos);
      this.camera.lookAt(this.smoothedCamLook);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Scenic Live World Stadium Flyover on Title Screen (elevated 3/4 sweep clear of elevated FIDA goal rings!)
    if (this.screen === 'title') {
      const t = this.simTime * 0.14 + 0.95;
      _v1.set(Math.sin(t) * 8.2, 8.2 + Math.sin(t * 1.3) * 0.9, Math.cos(t) * 14.5);
      _v2.set(this.ball.position.x * 0.25 - 1.0, 6.2, this.ball.position.z * 0.2);
      const alpha = 1 - Math.exp(-3.5 * dt);
      this.smoothedCamPos.lerp(_v1, alpha);
      this.smoothedCamLook.lerp(_v2, alpha);
      this.camera.position.copy(this.smoothedCamPos);
      this.camera.lookAt(this.smoothedCamLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (!player) return;

    const spd = Math.hypot(player.velocity.x, player.velocity.y, player.velocity.z);
    const targetFov = this.cameraMode === 'fpv' ? 84 : clamp(62 + spd * 0.65, 62, 78);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'fpv') {
      // Authentic Nose-Mounted FPV CMOS Camera positioned just clear of the front cage rim
      const cosY = Math.cos(player.euler.y);
      const sinY = Math.sin(player.euler.y);
      const noseClearance = player.specs.radiusM + 0.08;
      this.camera.position.set(
        player.position.x - sinY * noseClearance,
        player.position.y + 0.06,
        player.position.z - cosY * noseClearance,
      );
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(player.euler.x * 0.65 + 0.12, player.euler.y, player.euler.z * 0.7);
      return;
    }

    if (this.cameraMode === 'broadcast') {
      _v1.set(14.5, 9.8, player.position.z * 0.35);
      if (this.matchSettings.mode === 'striker') {
        _v2.set(player.position.x * 0.45, 6.4, player.position.z * 0.6);
      } else {
        _v2.set(this.ball.position.x * 0.5, 6.2, this.ball.position.z * 0.55);
      }
    } else {
      // Crisp Elevated Chase Camera behind Striker drone (fits inside official 4.2m rear bay!)
      const backX = Math.sin(player.euler.y);
      const backZ = Math.cos(player.euler.y);
      _v1.set(
        clamp(player.position.x + backX * 4.2, -ARENA.halfWidth + 0.9, ARENA.halfWidth - 0.9),
        clamp(player.position.y + 1.55, 1.45, ARENA.height - 0.8),
        clamp(player.position.z + backZ * 4.2, -ARENA.halfLength + 1.5, ARENA.halfLength - 1.5),
      );
      _v2.set(
        player.position.x - backX * 5.8,
        player.position.y + 0.65,
        player.position.z - backZ * 5.8,
      );
    }

    const dampAlpha = 1 - Math.exp(-8.5 * dt);
    this.smoothedCamPos.lerp(_v1, dampAlpha);
    this.smoothedCamLook.lerp(_v2, dampAlpha);
    this.camera.position.copy(this.smoothedCamPos);

    // Trauma-squared impact shake
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 1.9);
      const s = this.trauma * this.trauma * 0.38;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.smoothedCamLook);
  }

  private pushTelemetry(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastTelemetryTime < 100) return; // <= 10 Hz React updates
    this.lastTelemetryTime = now;

    const p = this.drones.find((d) => d.isPlayer);
    const tx = pollTransmitter(this.controlConfig);
    const speedKmh = p ? Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z) * 3.6 : 0;
    const windGustMs = Math.hypot(this.currentWindVec.x, this.currentWindVec.z);

    const enemyGoalZ = this.playerTeam === 'blue' ? ARENA.goalZ : -ARENA.goalZ;
    const goalDistM = p
      ? (p.strikerNeedsReset
          ? Math.abs(p.position.z)
          : Math.hypot(p.position.x, p.position.y - ARENA.goalY, p.position.z - enemyGoalZ)) / ARENA.simScale
      : 0;

    this.callbacks.onTelemetry({
      screen: this.screen,
      blueScore: this.stats.blueScore,
      amberScore: this.stats.amberScore,
      blueSets: this.stats.blueSets,
      amberSets: this.stats.amberSets,
      setNumber: this.stats.setNumber,
      bestOfThree: this.matchSettings.bestOfThree,
      timeRemainingSec: this.stats.timeRemainingSec,
      speedKmh,
      altitudeM: p ? p.position.y / ARENA.simScale : 0,
      throttlePct: p ? Math.round(p.throttleActual * 100) : 0,
      batteryPct: p ? Math.round(p.batteryPct) : 100,
      boostPct: p ? Math.round((p.boostCharge / p.specs.boostCapacity) * 100) : 100,
      windSpeedMs: this.matchSettings.wind.speedMs,
      windGustMs,
      windDirDeg: this.matchSettings.wind.directionDeg,
      headingDeg: p ? (((-p.euler.y * 180) / Math.PI) % 360 + 360) % 360 : 0,
      pitchDeg: p ? (p.euler.x * 180) / Math.PI : 0,
      rollDeg: p ? (p.euler.z * 180) / Math.PI : 0,
      flightMode: this.pidConfig.flightMode,
      cameraMode: this.cameraMode,
      matchMode: this.matchSettings.mode,
      droneClass: this.matchSettings.droneClass,
      strikerNeedsReset: Boolean(p?.strikerNeedsReset),
      goalDistM,
      armed: this.armed,
      transmitterConnected: tx.connected,
      transmitterName: tx.id,
      stickLeft: { x: tx.connected ? tx.mapped.yaw : 0, y: tx.connected ? tx.mapped.throttle : 0 },
      stickRight: { x: tx.connected ? tx.mapped.roll : 0, y: tx.connected ? tx.mapped.pitch : 0 },
      goalBanner: this.goalBanner,
      countdownSec: this.countdownTimer > 0 ? Math.ceil(this.countdownTimer) : 0,
      muted: this.audio.isMuted(),
      multiplayerConnected: Boolean(this.multiplayer?.connected),
      multiplayerRoom: this.multiplayer?.room?.code ?? null,
      multiplayerCount: this.multiplayer?.room?.players.length ?? 0,
      isPractice: this.practiceMode,
      practiceDrill: this.practiceDrill,
      practiceGoals: this.practiceStats.goals,
      practiceElapsedSec: this.practiceStats.elapsedSec,
      practiceLastSplitSec: this.practiceStats.lastSplitSec,
      practiceBestSplitSec: this.practiceStats.bestSplitSec,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.isDisposed) return;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private tick = (): void => {
    if (this.isDisposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameMs) / 1000;
    this.lastFrameMs = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    const tx = pollTransmitter(this.controlConfig);
    if (now - this.lastTxTime >= 60) {
      this.lastTxTime = now;
      this.callbacks.onTransmitterUpdate(tx);
    }

    // Sub-stepped fixed 120Hz physics accumulator for rock-solid deterministic flight across any refresh rate
    const FIXED_DT = 1 / 120;
    this.physicsAccum = Math.min(this.physicsAccum + dt, 0.05);
    let subSteps = 0;
    while (this.physicsAccum >= FIXED_DT && subSteps < 6) {
      this.stepSimulation(FIXED_DT, tx);
      this.physicsAccum -= FIXED_DT;
      subSteps++;
    }
    this.arena.updateAtmosphere(this.simTime);
    this.syncVisuals(dt);
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this.pushTelemetry(false);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.isDisposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.resizeObserver.disconnect();
    this.clearDroneVisuals();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
