export type TeamId = 'blue' | 'amber';
export type GameScreenState = 'title' | 'playing' | 'paused' | 'gameover';
export type MatchMode = 'striker' | 'ball';
export type FidaClass = '40' | '20';
export type AIDifficulty = 'rookie' | 'pro' | 'ace';
export type FlightMode = 'angle' | 'horizon' | 'acro';
export type CameraMode = 'chase' | 'broadcast' | 'fpv';
export type ControlScheme = 'wasd' | 'mode2' | 'mode1' | 'transmitter';
export type AIArchetype = 'striker' | 'keeper' | 'sweeper' | 'guide' | 'interceptor';
export type PracticeDrill = 'solo' | 'keeper' | 'defense';

export interface PracticeStats {
  goals: number;
  elapsedSec: number;
  currentSplitSec: number;
  lastSplitSec: number | null;
  bestSplitSec: number | null;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface FramePart {
  id: string;
  name: string;
  subtitle: string;
  massKg: number;
  dragCoeff: number;
  radiusM: number;
  cageStyle: 'geodesic' | 'aero-rib' | 'titanium-hex' | 'ultra-light';
  color: number;
  roughness: number;
  metalness: number;
  durability: number; // bounce restitution efficiency
}

export interface MotorPart {
  id: string;
  name: string;
  kv: number;
  massKg: number;
  thrustFactor: number;
  responseRate: number;
  efficiency: number;
  bellColor: number;
  accentColor: number;
}

export interface PropPart {
  id: string;
  name: string;
  blades: 2 | 3 | 5;
  pitchInch: number;
  massKg: number;
  thrustMult: number;
  agilityMult: number;
  dragMult: number;
  color: number;
}

export interface BatteryPart {
  id: string;
  name: string;
  cells: 4 | 6;
  capacityMah: number;
  massKg: number;
  voltageMult: number;
  boostCapacity: number;
  drainRate: number;
}

export interface LiveryOption {
  id: string;
  name: string;
  primary: string;
  accent: string;
  ledHex: number;
  secondaryHex: number;
}

export interface DroneLoadout {
  frameId: string;
  motorId: string;
  propId: string;
  batteryId: string;
  liveryId: string;
}

export interface DerivedDroneSpecs {
  totalMassKg: number;
  maxThrustN: number;
  twr: number; // thrust-to-weight ratio
  maxSpeedMs: number;
  dragArea: number;
  angularAccelMult: number;
  responseRate: number;
  boostCapacity: number;
  batteryDrainRate: number;
  radiusM: number;
  durability: number;
}

export interface PIDAxisGains {
  p: number; // 0 - 120
  i: number; // 0 - 120
  d: number; // 0 - 80
}

export interface PIDRatesConfig {
  roll: PIDAxisGains;
  pitch: PIDAxisGains;
  yaw: PIDAxisGains;
  rcRate: number; // 0.5 - 2.5
  superRate: number; // 0.0 - 0.9
  expo: number; // 0.0 - 0.6
  flightMode: FlightMode;
  maxAngleDeg: number; // for Angle/Horizon mode
  dTermFilter: number; // 0.1 - 0.95 (low-pass smoothing)
}

export interface WindConfig {
  speedMs: number; // 0 - 25 m/s
  directionDeg: number; // 0 - 360 deg (0 = +Z, 90 = +X)
  gustEnabled: boolean;
  gustIntensity: number; // 0 - 1
}

export interface TransmitterAxisMap {
  axisIndex: number;
  inverted: boolean;
}

export interface ControlConfig {
  scheme: ControlScheme;
  deadzone: number; // 0.0 - 0.2
  armRequired: boolean;
  throttleCentered: boolean; // true for gamepads, false for real RC sticks (-1..1 full sweep)
  mapping: {
    roll: TransmitterAxisMap;
    pitch: TransmitterAxisMap;
    yaw: TransmitterAxisMap;
    throttle: TransmitterAxisMap;
    boostButton: number;
    armButton: number;
    resetButton: number;
  };
  calibration: Record<number, { min: number; center: number; max: number }>;
  channelOrder: 'AETR' | 'TAER';
}

export interface MatchSettings {
  mode: MatchMode;
  droneClass: FidaClass;
  difficulty: AIDifficulty;
  durationSec: number;
  teamSize: 1 | 2 | 3 | 5;
  bestOfThree: boolean;
  wind: WindConfig;
}

export interface DroneControlInput {
  roll: number; // -1..1 (right +)
  pitch: number; // -1..1 (forward/nose-down +)
  yaw: number; // -1..1 (right/turn CW +)
  throttle: number; // -1..1 (vertical climb/descend or 0..1 mapped)
  boost: boolean;
  brake: boolean;
}

export interface PIDState {
  integralRoll: number;
  integralPitch: number;
  integralYaw: number;
  prevErrRoll: number;
  prevErrPitch: number;
  prevErrYaw: number;
  dFiltRoll: number;
  dFiltPitch: number;
  dFiltYaw: number;
}

export interface DroneEntity {
  id: string;
  name: string;
  team: TeamId;
  isPlayer: boolean;
  isRemote: boolean;
  isStriker: boolean;
  archetype: AIArchetype;
  position: Vec3;
  velocity: Vec3;
  // Euler orientation (radians): pitch (X), yaw (Y), roll (Z)
  euler: Vec3;
  angularVel: Vec3;
  pid: PIDState;
  specs: DerivedDroneSpecs;
  loadout: DroneLoadout;
  batteryPct: number;
  boostCharge: number; // 0..100
  throttleActual: number; // 0..1 for motor RPM audio & prop blur
  motorRpm: [number, number, number, number];
  lastTouchTime: number;
  hitFlashTimer: number;
  // AI internal timers
  aiTimer: number;
  aiPhase: number;
  goalCooldown: number;
  strikerNeedsReset: boolean;
}

export interface BallEntity {
  position: Vec3;
  velocity: Vec3;
  angularVel: Vec3;
  radiusM: number;
  massKg: number;
  lastTouchTeam: TeamId | null;
  lastTouchId: string | null;
  trailTimer: number;
}

export interface MatchStats {
  blueScore: number;
  amberScore: number;
  blueSets: number;
  amberSets: number;
  setNumber: number;
  playerGoals: number;
  playerShots: number;
  playerSaves: number;
  playerHits: number;
  maxSpeedKmh: number;
  timeRemainingSec: number;
  elapsedSec: number;
  matchWinner: TeamId | 'draw' | null;
}

export interface TelemetrySnapshot {
  screen: GameScreenState;
  blueScore: number;
  amberScore: number;
  blueSets: number;
  amberSets: number;
  setNumber: number;
  bestOfThree: boolean;
  timeRemainingSec: number;
  speedKmh: number;
  altitudeM: number;
  throttlePct: number;
  batteryPct: number;
  boostPct: number;
  windSpeedMs: number;
  windGustMs: number;
  windDirDeg: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  flightMode: FlightMode;
  cameraMode: CameraMode;
  matchMode: MatchMode;
  droneClass: FidaClass;
  strikerNeedsReset: boolean;
  goalDistM: number;
  armed: boolean;
  transmitterConnected: boolean;
  transmitterName: string;
  stickLeft: { x: number; y: number };
  stickRight: { x: number; y: number };
  goalBanner: { team: TeamId; scorer: string; modeLabel: string } | null;
  countdownSec: number;
  muted: boolean;
  multiplayerConnected: boolean;
  multiplayerRoom: string | null;
  multiplayerCount: number;
  isPractice: boolean;
  practiceDrill: PracticeDrill;
  practiceGoals: number;
  practiceElapsedSec: number;
  practiceLastSplitSec: number | null;
  practiceBestSplitSec: number | null;
}

export interface TransmitterLiveState {
  connected: boolean;
  id: string;
  axes: number[];
  buttons: boolean[];
  mapped: {
    roll: number;
    pitch: number;
    yaw: number;
    throttle: number;
    boost: boolean;
    arm: boolean;
    reset: boolean;
  };
}

export interface MultiplayerPlayerInfo {
  id: string;
  name: string;
  team: TeamId;
  ready: boolean;
  isHost: boolean;
  loadout: DroneLoadout;
}

export interface MultiplayerRoomSnapshot {
  code: string;
  hostId: string;
  started: boolean;
  wind: WindConfig;
  mode: MatchMode;
  droneClass: FidaClass;
  bestOfThree: boolean;
  durationSec: number;
  blueScore: number;
  amberScore: number;
  timeRemainingSec: number;
  players: MultiplayerPlayerInfo[];
}

export interface PlayerNetState {
  id: string;
  p: [number, number, number];
  v: [number, number, number];
  e: [number, number, number];
  t: number;
  b: boolean;
}
