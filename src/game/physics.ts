import { deriveDroneSpecs } from './parts';
import type {
  AIArchetype,
  BallEntity,
  DroneControlInput,
  DroneEntity,
  DroneLoadout,
  FidaClass,
  PIDRatesConfig,
  PIDState,
  PracticeDrill,
  PracticeStats,
  TeamId,
  Vec3,
  WindConfig,
} from './types';

// Unified FIDA Class 40 scale factor: simulator drone Ø is 1.12m (2 × 0.56m) vs real 0.40m -> 2.80x.
// Every official FIDA Skyfence & Goal Ring measurement is scaled by exact 2.80x:
// - Skyfence: 16.0m (L) × 7.0m (W) × 4.5m (H)  ->  44.8m × 19.6m × 12.6m
// - Goal Ring: 60cm inner / 100cm outer Ø      ->  1.68m inner / 2.80m outer Ø
// - Goal Offset from End Wall: 1.50m           ->  4.20m (goalZ = 22.4 - 4.2 = 18.2m)
// - Goal Center Height: 3.25m (3.0–3.5m spec)  ->  9.10m (72.2% of ceiling)
export const ARENA = {
  simScale: 2.8,
  halfLength: 22.4, // 44.8m total (16.0m official FIDA length × 2.80)
  halfWidth: 9.8, // 19.6m total (7.0m official FIDA width × 2.80)
  height: 12.6, // 12.6m ceiling (4.5m official FIDA height × 2.80)
  goalZ: 18.2, // 4.2m inward from end wall (1.5m official FIDA offset × 2.80)
  goalY: 9.1, // 9.1m ring center height (3.25m official FIDA height × 2.80)
  goalRadius: 0.84, // Official FIDA Class 40 inner opening radius (1.68m Ø = 1.50 × 1.12m drone Ø)
  goalOuterRadius: 1.4, // Official FIDA Class 40 outer rim radius (2.80m Ø = 2.50 × 1.12m drone Ø)
  goalMidRadius: 1.12, // Centerline of the drum housing torus for collision
  goalTubeRadius: 0.28, // Half radial thickness of the drum housing (1.12 ± 0.28 → [0.84, 1.40])
  goalPlaneTolerance: 0.52,
  gravity: 9.81,
  airDensity: 1.225,
} as const;

export function getFidaGoalSpec(droneClass: FidaClass = '40'): {
  scale: number;
  innerRadius: number;
  outerRadius: number;
  midRadius: number;
  tubeRadius: number;
} {
  const scale = droneClass === '20' ? 0.72 : 1.0;
  return {
    scale,
    innerRadius: ARENA.goalRadius * scale,
    outerRadius: ARENA.goalOuterRadius * scale,
    midRadius: ARENA.goalMidRadius * scale,
    tubeRadius: ARENA.goalTubeRadius * scale,
  };
}

export const DEFAULT_PID_CONFIG: PIDRatesConfig = {
  roll: { p: 54, i: 42, d: 30 },
  pitch: { p: 56, i: 44, d: 32 },
  yaw: { p: 48, i: 38, d: 14 },
  rcRate: 1.15,
  superRate: 0.65,
  expo: 0.18,
  flightMode: 'angle',
  maxAngleDeg: 38,
  dTermFilter: 0.42,
};

export function createPIDState(): PIDState {
  return {
    integralRoll: 0,
    integralPitch: 0,
    integralYaw: 0,
    prevErrRoll: 0,
    prevErrPitch: 0,
    prevErrYaw: 0,
    dFiltRoll: 0,
    dFiltPitch: 0,
    dFiltYaw: 0,
  };
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

/**
 * Betaflight-inspired RC rate curve converting normalized stick (-1..1)
 * to target angular velocity in rad/s.
 */
export function evaluateRateCurve(
  stickInput: number,
  rcRate: number,
  superRate: number,
  expo: number,
): number {
  const s = clamp(stickInput, -1, 1);
  const absS = Math.abs(s);
  const expoed = s * (Math.pow(absS, 3) * expo + (1 - expo));
  const rcFactor = rcRate * 200; // deg/s base at full stick
  const superFactor = 1 / Math.max(0.12, 1 - absS * clamp(superRate, 0, 0.92));
  const degPerSec = expoed * rcFactor * superFactor;
  return (clamp(degPerSec, -1200, 1200) * Math.PI) / 180;
}

/**
 * Computes the instantaneous 3D wind vector (m/s) including layered gusts.
 */
export function computeWindVector(wind: WindConfig, timeSec: number, pos?: Vec3): Vec3 {
  if (wind.speedMs <= 0.01) {
    return { x: 0, y: 0, z: 0 };
  }
  const rad = (wind.directionDeg * Math.PI) / 180;
  let speed = wind.speedMs;
  let dirShift = 0;
  let verticalEddy = 0;

  if (wind.gustEnabled && wind.gustIntensity > 0) {
    const phasePos = pos ? pos.x * 0.14 + pos.z * 0.11 : 0;
    const g1 = Math.sin(timeSec * 1.15 + phasePos) * 0.55;
    const g2 = Math.sin(timeSec * 2.7 + phasePos * 0.6 + 1.3) * 0.3;
    const g3 = Math.cos(timeSec * 0.45 + 0.7) * 0.15;
    const gust = (g1 + g2 + g3) * wind.gustIntensity;
    speed = Math.max(0, wind.speedMs * (1 + gust * 0.55));
    dirShift = Math.sin(timeSec * 0.62 + phasePos * 0.35) * 0.28 * wind.gustIntensity;
    verticalEddy = Math.sin(timeSec * 1.9 + phasePos * 0.8) * wind.speedMs * 0.09 * wind.gustIntensity;
  }

  // Real-world atmospheric boundary-layer wind shear (calmer near turf, stronger at elevated goal ring)
  if (pos) {
    const heightRatio = clamp(pos.y / ARENA.goalY, 0.12, 1.45);
    const shearMult = clamp(0.68 + 0.38 * Math.pow(heightRatio, 0.26), 0.72, 1.12);
    speed *= shearMult;
    verticalEddy *= clamp(pos.y / 3.0, 0.15, 1.0);
  }

  const finalRad = rad + dirShift;
  return {
    x: Math.sin(finalRad) * speed,
    y: verticalEddy,
    z: Math.cos(finalRad) * speed,
  };
}

/**
 * Cheeseman-Bennett ground effect thrust multiplier when hovering near the stadium turf.
 */
export function computeGroundEffectFactor(altitudeM: number, rotorRadiusM: number): number {
  const z = Math.max(rotorRadiusM * 0.55, altitudeM);
  const ratio = rotorRadiusM / (4 * z);
  const denom = 1 - ratio * ratio;
  if (denom <= 0.2) return 1.24;
  return clamp(1 / denom, 1.0, 1.24);
}

/**
 * Pure PID step-response simulator for the live Workshop tuning graph.
 * Returns normalized angular velocity samples (0..1.5) over 0..0.6s.
 */
export function simulatePIDStepResponse(
  p: number,
  i: number,
  d: number,
  dFilter = 0.42,
): Array<{ t: number; v: number }> {
  const samples: Array<{ t: number; v: number }> = [];
  const dt = 0.0025;
  const totalTime = 0.6;
  let rate = 0;
  let vel = 0;
  let integral = 0;
  let prevRate = 0;
  let dFilt = 0;

  // True second-order quadcopter angular rate plant driven by P / I / D feedback:
  // Increasing P boosts natural frequency (faster rise + more overshoot),
  // increasing D adds derivative damping (suppresses overshoot),
  // increasing I eliminates steady-state wind/drag droop.
  const kp = p * 5.2;
  const ki = i * 4.5;
  const kd = d * 0.42;
  const alpha = clamp(dFilter, 0.1, 0.96);

  for (let step = 0; step <= Math.round(totalTime / dt); step++) {
    const t = step * dt;
    const target = t >= 0.04 ? 1.0 : 0.0;
    const err = target - rate;
    if (t >= 0.04) {
      integral = clamp(integral + err * dt, -0.8, 0.8);
    }
    const dMeas = (rate - prevRate) / dt;
    dFilt = dFilt + alpha * (dMeas - dFilt);
    prevRate = rate;

    const u = kp * err + ki * integral - kd * dFilt;
    // Plant includes mild aerodynamic damping (4.5) and constant external disturbance (0.12)
    const accel = u - 4.5 * vel - 1.2 * rate;
    vel += accel * dt;
    rate = clamp(rate + vel * dt, -0.25, 1.85);

    if (step % 4 === 0) {
      samples.push({ t, v: rate });
    }
  }
  return samples;
}

export function createDroneEntity(params: {
  id: string;
  name: string;
  team: TeamId;
  isPlayer: boolean;
  isRemote?: boolean;
  isStriker?: boolean;
  archetype: AIArchetype;
  position: Vec3;
  yaw: number;
  loadout: DroneLoadout;
}): DroneEntity {
  const specs = deriveDroneSpecs(params.loadout);
  return {
    id: params.id,
    name: params.name,
    team: params.team,
    isPlayer: params.isPlayer,
    isRemote: Boolean(params.isRemote),
    isStriker: Boolean(params.isStriker),
    archetype: params.archetype,
    position: { ...params.position },
    velocity: { x: 0, y: 0, z: 0 },
    euler: { x: 0, y: params.yaw, z: 0 },
    angularVel: { x: 0, y: 0, z: 0 },
    pid: createPIDState(),
    specs,
    loadout: { ...params.loadout },
    batteryPct: 100,
    boostCharge: specs.boostCapacity,
    throttleActual: 0.35,
    motorRpm: [4200, 4200, 4200, 4200],
    lastTouchTime: -10,
    hitFlashTimer: 0,
    aiTimer: Math.random() * 2,
    aiPhase: Math.random() * Math.PI * 2,
    goalCooldown: 0,
    strikerNeedsReset: false,
  };
}

export function createBallEntity(): BallEntity {
  return {
    position: { x: 0, y: 3.1, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    angularVel: { x: 0, y: 0, z: 0 },
    radiusM: 0.72,
    massKg: 0.44,
    lastTouchTeam: null,
    lastTouchId: null,
    trailTimer: 0,
  };
}

/**
 * Steps a single drone using real quadcopter attitude/rate PID control,
 * thrust vectoring, quadratic air drag, wind drift, and stadium bounds.
 */
export function stepDronePhysics(
  drone: DroneEntity,
  input: DroneControlInput,
  pidConfig: PIDRatesConfig,
  windVec: Vec3,
  dt: number,
  options?: { armed?: boolean; windAffects?: boolean },
): void {
  const armed = options?.armed ?? true;
  const windAffects = options?.windAffects ?? true;
  const specs = drone.specs;

  if (drone.hitFlashTimer > 0) drone.hitFlashTimer = Math.max(0, drone.hitFlashTimer - dt);
  if (drone.goalCooldown > 0) drone.goalCooldown = Math.max(0, drone.goalCooldown - dt);

  if (!armed) {
    // Disarmed gravity fall and rest on turf
    drone.velocity.y -= ARENA.gravity * dt;
    drone.position.x += drone.velocity.x * dt;
    drone.position.y += drone.velocity.y * dt;
    drone.position.z += drone.velocity.z * dt;
    if (drone.position.y < specs.radiusM) {
      drone.position.y = specs.radiusM;
      drone.velocity.y = 0;
      drone.velocity.x *= Math.exp(-8 * dt);
      drone.velocity.z *= Math.exp(-8 * dt);
    }
    drone.euler.x *= Math.exp(-5 * dt);
    drone.euler.z *= Math.exp(-5 * dt);
    drone.throttleActual = 0;
    drone.motorRpm = [0, 0, 0, 0];
    return;
  }

  // Boost management
  let boostMult = 1.0;
  if (input.boost && drone.boostCharge > 6) {
    boostMult = 1.48;
    drone.boostCharge = Math.max(0, drone.boostCharge - 46 * dt);
  } else {
    drone.boostCharge = Math.min(specs.boostCapacity, drone.boostCharge + 18 * dt);
  }

  // 1. Target angular rates from flight mode + Betaflight rate curve
  const maxAngleRad = (pidConfig.maxAngleDeg * Math.PI) / 180;
  let targetRatePitch = 0;
  let targetRateRoll = 0;
  const targetRateYaw = evaluateRateCurve(
    -input.yaw,
    pidConfig.rcRate * 0.85,
    pidConfig.superRate * 0.75,
    pidConfig.expo,
  );

  // Use intuitive Angle mode when player wants crisp self-leveling soccer control;
  // Horizon blends self-level near center; Acro gives pure rate control.
  const stickMag = Math.max(Math.abs(input.pitch), Math.abs(input.roll));
  if (pidConfig.flightMode === 'angle') {
    const desiredPitch = -input.pitch * maxAngleRad; // nose down (+input.pitch) = negative X tilt around forward -Z
    const desiredRoll = -input.roll * maxAngleRad; // right (+input.roll) = negative Z roll
    targetRatePitch = (desiredPitch - drone.euler.x) * 7.8;
    targetRateRoll = (desiredRoll - drone.euler.z) * 7.8;
  } else if (pidConfig.flightMode === 'horizon') {
    const angleWeight = clamp(1 - stickMag * 1.15, 0, 1);
    const ratePitch = evaluateRateCurve(-input.pitch, pidConfig.rcRate * 0.65, pidConfig.superRate * 0.5, pidConfig.expo);
    const rateRoll = evaluateRateCurve(-input.roll, pidConfig.rcRate * 0.65, pidConfig.superRate * 0.5, pidConfig.expo);
    const levelPitch = (-input.pitch * maxAngleRad - drone.euler.x) * 6.5;
    const levelRoll = (-input.roll * maxAngleRad - drone.euler.z) * 6.5;
    targetRatePitch = ratePitch * (1 - angleWeight) + levelPitch * angleWeight;
    targetRateRoll = rateRoll * (1 - angleWeight) + levelRoll * angleWeight;
  } else {
    // Acro mode with subtle max tilt guard so players never get stuck upside-down on the floor
    targetRatePitch = evaluateRateCurve(-input.pitch, pidConfig.rcRate * 0.75, pidConfig.superRate * 0.65, pidConfig.expo);
    targetRateRoll = evaluateRateCurve(-input.roll, pidConfig.rcRate * 0.75, pidConfig.superRate * 0.65, pidConfig.expo);
  }

  // 2. Real PID loop per axis with anti-windup and filtered D term
  const pidStepAxis = (
    targetRate: number,
    currentRate: number,
    gain: { p: number; i: number; d: number },
    integral: number,
    prevErr: number,
    dFilt: number,
  ) => {
    const err = targetRate - currentRate;
    const nextIntegral = clamp(integral + err * dt, -3.5, 3.5);
    const rawD = (err - prevErr) / Math.max(dt, 0.001);
    const alpha = clamp(pidConfig.dTermFilter, 0.1, 0.95);
    const nextDFilt = dFilt + alpha * (rawD - dFilt);
    const out =
      (gain.p / 50) * err * 9.2 +
      (gain.i / 50) * nextIntegral * 4.5 +
      (gain.d / 50) * nextDFilt * 0.24;
    return { out, integral: nextIntegral, err, dFilt: nextDFilt };
  };

  const rPid = pidStepAxis(
    targetRateRoll,
    drone.angularVel.z,
    pidConfig.roll,
    drone.pid.integralRoll,
    drone.pid.prevErrRoll,
    drone.pid.dFiltRoll,
  );
  const pPid = pidStepAxis(
    targetRatePitch,
    drone.angularVel.x,
    pidConfig.pitch,
    drone.pid.integralPitch,
    drone.pid.prevErrPitch,
    drone.pid.dFiltPitch,
  );
  const yPid = pidStepAxis(
    targetRateYaw,
    drone.angularVel.y,
    pidConfig.yaw,
    drone.pid.integralYaw,
    drone.pid.prevErrYaw,
    drone.pid.dFiltYaw,
  );

  drone.pid.integralRoll = rPid.integral;
  drone.pid.prevErrRoll = rPid.err;
  drone.pid.dFiltRoll = rPid.dFilt;
  drone.pid.integralPitch = pPid.integral;
  drone.pid.prevErrPitch = pPid.err;
  drone.pid.dFiltPitch = pPid.dFilt;
  drone.pid.integralYaw = yPid.integral;
  drone.pid.prevErrYaw = yPid.err;
  drone.pid.dFiltYaw = yPid.dFilt;

  // Apply rotational acceleration scaled by drone inertia & props/motors agility
  const rotDamp = Math.exp(-7.2 * dt);
  drone.angularVel.z = clamp((drone.angularVel.z + rPid.out * specs.angularAccelMult * dt) * rotDamp, -14, 14);
  drone.angularVel.x = clamp((drone.angularVel.x + pPid.out * specs.angularAccelMult * dt) * rotDamp, -14, 14);
  drone.angularVel.y = clamp((drone.angularVel.y + yPid.out * specs.angularAccelMult * dt) * rotDamp, -10, 10);

  drone.euler.x += drone.angularVel.x * dt;
  drone.euler.y += drone.angularVel.y * dt;
  drone.euler.z += drone.angularVel.z * dt;

  // Keep pitch/roll within reasonable athletic envelope in angle/horizon mode
  if (pidConfig.flightMode !== 'acro') {
    drone.euler.x = clamp(drone.euler.x, -maxAngleRad * 1.25, maxAngleRad * 1.25);
    drone.euler.z = clamp(drone.euler.z, -maxAngleRad * 1.25, maxAngleRad * 1.25);
  } else {
    drone.euler.x = clamp(drone.euler.x, -Math.PI * 0.85, Math.PI * 0.85);
    drone.euler.z = clamp(drone.euler.z, -Math.PI * 0.85, Math.PI * 0.85);
  }

  // Wrap yaw nicely
  if (drone.euler.y > Math.PI) drone.euler.y -= Math.PI * 2;
  if (drone.euler.y < -Math.PI) drone.euler.y += Math.PI * 2;

  // 3. Thrust vectoring + altitude hover assist so flying feels razor-sharp and fun
  const weightN = specs.totalMassKg * ARENA.gravity;
  const hoverThrottle = clamp(weightN / Math.max(0.1, specs.maxThrustN), 0.15, 0.72);
  // input.throttle is -1 (descend) .. 0 (hover) .. +1 (climb)
  const targetVerticalVel = input.throttle * (7.8 * boostMult);
  const vertErr = targetVerticalVel - drone.velocity.y;
  const verticalAssistN = vertErr * specs.totalMassKg * 5.2;

  // When pitched/rolled, compensate vertical thrust slightly like real flight controllers
  const cosTilt = Math.max(0.45, Math.cos(drone.euler.x) * Math.cos(drone.euler.z));
  const rawThrustN = clamp(
    (weightN + verticalAssistN) / cosTilt + Math.abs(stickMag) * specs.maxThrustN * 0.14 * boostMult,
    0,
    specs.maxThrustN * boostMult,
  );
  const targetThrottle = clamp(rawThrustN / Math.max(1, specs.maxThrustN), 0.05, 1.0);

  // First-order ESC + rotor inertia lag (heavier props spin up slightly slower than agile racing rigs)
  const lagAlpha = clamp(1 - Math.exp(-Math.max(6, specs.responseRate) * dt), 0.04, 1.0);
  drone.throttleActual += (targetThrottle - drone.throttleActual) * lagAlpha;
  const netThrustN = clamp(drone.throttleActual * specs.maxThrustN * boostMult, 0, specs.maxThrustN * boostMult);

  // Subtle battery voltage sag during heavy play (recharged gently after goals)
  drone.batteryPct = Math.max(18, drone.batteryPct - (0.045 + drone.throttleActual * 0.11) * specs.batteryDrainRate * dt);
  const sagMult = 0.88 + 0.12 * (drone.batteryPct / 100);

  // Real-world ground effect cushion + Effective Translational Lift (ETL)
  const groundEffect = computeGroundEffectFactor(drone.position.y, specs.radiusM * 0.82);
  const horizSpd = Math.hypot(drone.velocity.x - (windAffects ? windVec.x : 0), drone.velocity.z - (windAffects ? windVec.z : 0));
  const etlMult = 1 + 0.09 * Math.sin(clamp(horizSpd / 14, 0, 1) * Math.PI);

  // Compute local thrust direction tilted by pitch/roll, rotated by yaw
  const localThrustY = Math.cos(drone.euler.x) * Math.cos(drone.euler.z);
  const localThrustZ = Math.sin(drone.euler.x); // negative pitch (nose down) -> -Z forward thrust!
  const localThrustX = -Math.sin(drone.euler.z); // negative roll (right bank) -> +X right thrust!

  const cosY = Math.cos(drone.euler.y);
  const sinY = Math.sin(drone.euler.y);
  const worldDirX = localThrustX * cosY + localThrustZ * sinY;
  const worldDirZ = -localThrustX * sinY + localThrustZ * cosY;

  // Forward punch boost multiplier makes aerial ramming feel snappy and rewarding
  const thrustPower = netThrustN * sagMult * etlMult * (1 + 0.42 * boostMult);
  const fx = worldDirX * thrustPower;
  const fy = localThrustY * netThrustN * sagMult * groundEffect * etlMult - weightN;
  const fz = worldDirZ * thrustPower;

  // Air-brake damping when holding Brake (Shift / S-counter)
  const brakeFactor = input.brake ? 2.4 : 1.0;

  // 4. Aerodynamic drag + REAL WIND FORCE
  const wx = windAffects ? windVec.x : 0;
  const wy = windAffects ? windVec.y : 0;
  const wz = windAffects ? windVec.z : 0;
  const relVx = drone.velocity.x - wx;
  const relVy = drone.velocity.y - wy;
  const relVz = drone.velocity.z - wz;
  const relSpeed = Math.sqrt(relVx * relVx + relVy * relVy + relVz * relVz);
  const dragScalar = 0.5 * ARENA.airDensity * specs.dragArea * relSpeed * brakeFactor;

  const dragFx = -relVx * dragScalar - drone.velocity.x * (input.brake ? 2.8 : 0.65);
  const dragFy = -relVy * dragScalar * 0.85;
  const dragFz = -relVz * dragScalar - drone.velocity.z * (input.brake ? 2.8 : 0.65);

  drone.velocity.x += ((fx + dragFx) / specs.totalMassKg) * dt;
  drone.velocity.y += ((fy + dragFy) / specs.totalMassKg) * dt;
  drone.velocity.z += ((fz + dragFz) / specs.totalMassKg) * dt;

  // Soft speed cap matching part selection
  const maxSpd = specs.maxSpeedMs * (input.boost && drone.boostCharge > 6 ? 1.28 : 1.0);
  const curSpd = Math.hypot(drone.velocity.x, drone.velocity.y, drone.velocity.z);
  if (curSpd > maxSpd) {
    const s = maxSpd / curSpd;
    drone.velocity.x *= s;
    drone.velocity.y *= s;
    drone.velocity.z *= s;
  }

  // Integrate position
  drone.position.x += drone.velocity.x * dt;
  drone.position.y += drone.velocity.y * dt;
  drone.position.z += drone.velocity.z * dt;

  // 5. Update 4 individual motor RPM telemetry (for realistic audio & prop blur)
  const baseRpm = 3500 + drone.throttleActual * 24000 * sagMult;
  const rMix = clamp(rPid.out * 180, -3500, 3500);
  const pMix = clamp(pPid.out * 180, -3500, 3500);
  const yMix = clamp(yPid.out * 140, -2500, 2500);
  drone.motorRpm = [
    Math.max(1200, baseRpm + pMix + rMix - yMix), // FL
    Math.max(1200, baseRpm + pMix - rMix + yMix), // FR
    Math.max(1200, baseRpm - pMix + rMix + yMix), // BL
    Math.max(1200, baseRpm - pMix - rMix - yMix), // BR
  ];

  // Keep hover info accessible via subtle unused-avoiding logic
  void hoverThrottle;

  // 6. Arena netting containment bounce
  const r = specs.radiusM;
  const bounce = 0.52 * specs.durability;
  if (drone.position.x < -ARENA.halfWidth + r) {
    drone.position.x = -ARENA.halfWidth + r;
    drone.velocity.x = Math.abs(drone.velocity.x) * bounce;
  } else if (drone.position.x > ARENA.halfWidth - r) {
    drone.position.x = ARENA.halfWidth - r;
    drone.velocity.x = -Math.abs(drone.velocity.x) * bounce;
  }
  if (drone.position.z < -ARENA.halfLength + r) {
    drone.position.z = -ARENA.halfLength + r;
    drone.velocity.z = Math.abs(drone.velocity.z) * bounce;
  } else if (drone.position.z > ARENA.halfLength - r) {
    drone.position.z = ARENA.halfLength - r;
    drone.velocity.z = -Math.abs(drone.velocity.z) * bounce;
  }
  if (drone.position.y < r) {
    drone.position.y = r;
    drone.velocity.y = Math.abs(drone.velocity.y) * 0.25;
  } else if (drone.position.y > ARENA.height - r) {
    drone.position.y = ARENA.height - r;
    drone.velocity.y = -Math.abs(drone.velocity.y) * bounce;
  }
}

/**
 * Steps the aerial drone soccer ball with buoyancy-assisted gravity,
 * wind drift, air drag, and arena net bouncing.
 */
export function stepBallPhysics(ball: BallEntity, windVec: Vec3, dt: number): void {
  // Light floating feel so aerial volleys stay exhilarating inside the stadium
  ball.velocity.y -= ARENA.gravity * 0.34 * dt;

  // Wind aerodynamic drag on the ball
  const relVx = ball.velocity.x - windVec.x * 0.72;
  const relVy = ball.velocity.y - windVec.y * 0.5;
  const relVz = ball.velocity.z - windVec.z * 0.72;
  const relSpd = Math.hypot(relVx, relVy, relVz);
  const ballDrag = 0.048 * relSpd + 0.14;

  ball.velocity.x -= relVx * ballDrag * dt;
  ball.velocity.y -= relVy * ballDrag * 0.75 * dt;
  ball.velocity.z -= relVz * ballDrag * dt;

  // Gentle Magnus lift/curve from ball spin
  const spinMag = Math.hypot(ball.angularVel.x, ball.angularVel.y, ball.angularVel.z);
  if (spinMag > 0.1) {
    ball.velocity.x += (ball.angularVel.y * ball.velocity.z - ball.angularVel.z * ball.velocity.y) * 0.014 * dt;
    ball.velocity.z += (ball.angularVel.x * ball.velocity.y - ball.angularVel.y * ball.velocity.x) * 0.014 * dt;
    const sd = Math.exp(-0.55 * dt);
    ball.angularVel.x *= sd;
    ball.angularVel.y *= sd;
    ball.angularVel.z *= sd;
  }

  // Clamp max speed so the ball never tunnels
  const spd = Math.hypot(ball.velocity.x, ball.velocity.y, ball.velocity.z);
  if (spd > 32) {
    const s = 32 / spd;
    ball.velocity.x *= s;
    ball.velocity.y *= s;
    ball.velocity.z *= s;
  }

  ball.position.x += ball.velocity.x * dt;
  ball.position.y += ball.velocity.y * dt;
  ball.position.z += ball.velocity.z * dt;

  const r = ball.radiusM;
  const rest = 0.78;
  if (ball.position.x < -ARENA.halfWidth + r) {
    ball.position.x = -ARENA.halfWidth + r;
    ball.velocity.x = Math.abs(ball.velocity.x) * rest;
  } else if (ball.position.x > ARENA.halfWidth - r) {
    ball.position.x = ARENA.halfWidth - r;
    ball.velocity.x = -Math.abs(ball.velocity.x) * rest;
  }
  if (ball.position.z < -ARENA.halfLength + r) {
    ball.position.z = -ARENA.halfLength + r;
    ball.velocity.z = Math.abs(ball.velocity.z) * rest;
  } else if (ball.position.z > ARENA.halfLength - r) {
    ball.position.z = ARENA.halfLength - r;
    ball.velocity.z = -Math.abs(ball.velocity.z) * rest;
  }
  if (ball.position.y < r) {
    ball.position.y = r;
    ball.velocity.y = Math.abs(ball.velocity.y) * 0.74;
    ball.velocity.x *= 0.96;
    ball.velocity.z *= 0.96;
  } else if (ball.position.y > ARENA.height - r) {
    ball.position.y = ARENA.height - r;
    ball.velocity.y = -Math.abs(ball.velocity.y) * 0.7;
  }
}

export interface CollisionEvent {
  type: 'drone-drone' | 'drone-ball';
  position: Vec3;
  intensity: number;
  aId: string;
  bId: string;
}

/**
 * Resolves elastic sphere collisions between two drones (mass-weighted cage bounce).
 */
export function resolveDroneDroneCollision(a: DroneEntity, b: DroneEntity): CollisionEvent | null {
  const dx = b.position.x - a.position.x;
  const dy = b.position.y - a.position.y;
  const dz = b.position.z - a.position.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minDist = a.specs.radiusM + b.specs.radiusM;
  if (distSq >= minDist * minDist || distSq < 0.0001) return null;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;

  const overlap = minDist - dist;
  const invMa = 1 / a.specs.totalMassKg;
  const invMb = 1 / b.specs.totalMassKg;
  const invSum = invMa + invMb;

  // Positional separation
  a.position.x -= nx * overlap * (invMa / invSum);
  a.position.y -= ny * overlap * (invMa / invSum);
  a.position.z -= nz * overlap * (invMa / invSum);
  b.position.x += nx * overlap * (invMb / invSum);
  b.position.y += ny * overlap * (invMb / invSum);
  b.position.z += nz * overlap * (invMb / invSum);

  const rvx = b.velocity.x - a.velocity.x;
  const rvy = b.velocity.y - a.velocity.y;
  const rvz = b.velocity.z - a.velocity.z;
  const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;
  if (velAlongNormal > 0) return null;

  const e = 0.72 * ((a.specs.durability + b.specs.durability) * 0.5);
  const j = (-(1 + e) * velAlongNormal) / invSum;

  a.velocity.x -= nx * j * invMa;
  a.velocity.y -= ny * j * invMa;
  a.velocity.z -= nz * j * invMa;
  b.velocity.x += nx * j * invMb;
  b.velocity.y += ny * j * invMb;
  b.velocity.z += nz * j * invMb;

  // Tangential cage friction & rotational tumble impulse for authentic spherical polycarbonate clashes
  const tx = rvx - velAlongNormal * nx;
  const ty = rvy - velAlongNormal * ny;
  const tz = rvz - velAlongNormal * nz;
  const tMag = Math.hypot(tx, ty, tz);
  if (tMag > 0.05) {
    const ux = tx / tMag;
    const uy = ty / tMag;
    const uz = tz / tMag;
    const jt = clamp(tMag * 0.28 / invSum, 0, Math.abs(j) * 0.32);
    a.velocity.x += ux * jt * invMa * 0.2;
    a.velocity.z += uz * jt * invMa * 0.2;
    b.velocity.x -= ux * jt * invMb * 0.2;
    b.velocity.z -= uz * jt * invMb * 0.2;

    // Cross(normal, tangent) spin kick proportional to mass share
    const spinA = clamp(jt * invMa * 0.65, 0, 5.5);
    const spinB = clamp(jt * invMb * 0.65, 0, 5.5);
    a.angularVel.x = clamp(a.angularVel.x + (ny * uz - nz * uy) * spinA, -12, 12);
    a.angularVel.y = clamp(a.angularVel.y + (nz * ux - nx * uz) * spinA, -10, 10);
    a.angularVel.z = clamp(a.angularVel.z + (nx * uy - ny * ux) * spinA, -12, 12);
    b.angularVel.x = clamp(b.angularVel.x - (ny * uz - nz * uy) * spinB, -12, 12);
    b.angularVel.y = clamp(b.angularVel.y - (nz * ux - nx * uz) * spinB, -10, 10);
    b.angularVel.z = clamp(b.angularVel.z - (nx * uy - ny * ux) * spinB, -12, 12);
  }

  const intensity = clamp(Math.abs(velAlongNormal) / 14, 0.15, 1.0);
  if (intensity > 0.35) {
    a.hitFlashTimer = 0.07;
    b.hitFlashTimer = 0.07;
  }

  return {
    type: 'drone-drone',
    position: {
      x: a.position.x + nx * a.specs.radiusM,
      y: a.position.y + ny * a.specs.radiusM,
      z: a.position.z + nz * a.specs.radiusM,
    },
    intensity,
    aId: a.id,
    bId: b.id,
  };
}

/**
 * Resolves drone-to-ball impact with realistic energy transfer and spin kick.
 */
export function resolveDroneBallCollision(
  drone: DroneEntity,
  ball: BallEntity,
  timeSec: number,
): CollisionEvent | null {
  const dx = ball.position.x - drone.position.x;
  const dy = ball.position.y - drone.position.y;
  const dz = ball.position.z - drone.position.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minDist = drone.specs.radiusM + ball.radiusM;
  if (distSq >= minDist * minDist || distSq < 0.0001) return null;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;

  const overlap = minDist - dist;
  drone.position.x -= nx * overlap * 0.25;
  drone.position.y -= ny * overlap * 0.25;
  drone.position.z -= nz * overlap * 0.25;
  ball.position.x += nx * overlap * 0.75;
  ball.position.y += ny * overlap * 0.75;
  ball.position.z += nz * overlap * 0.75;

  const rvx = ball.velocity.x - drone.velocity.x;
  const rvy = ball.velocity.y - drone.velocity.y;
  const rvz = ball.velocity.z - drone.velocity.z;
  const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

  if (velAlongNormal < 0) {
    const invMd = 1 / drone.specs.totalMassKg;
    const invMb = 1 / ball.massKg;
    const restitution = 0.88;
    const j = (-(1 + restitution) * velAlongNormal) / (invMd + invMb);

    drone.velocity.x -= nx * j * invMd * 0.35;
    drone.velocity.y -= ny * j * invMd * 0.35;
    drone.velocity.z -= nz * j * invMd * 0.35;

    // Extra athletic strike pop on fast drone impacts
    const pop = 1.24;
    ball.velocity.x += nx * j * invMb * pop;
    ball.velocity.y += ny * j * invMb * pop + 0.6;
    ball.velocity.z += nz * j * invMb * pop;

    // Apply tangential spin from drone velocity
    ball.angularVel.y += (rvz * nx - rvx * nz) * 0.8;
    ball.angularVel.x += (rvy * nz - rvz * ny) * 0.5;
  }

  ball.lastTouchTeam = drone.team;
  ball.lastTouchId = drone.id;
  drone.lastTouchTime = timeSec;

  const intensity = clamp(Math.abs(velAlongNormal) / 12, 0.2, 1.0);
  return {
    type: 'drone-ball',
    position: {
      x: ball.position.x - nx * ball.radiusM,
      y: ball.position.y - ny * ball.radiusM,
      z: ball.position.z - nz * ball.radiusM,
    },
    intensity,
    aId: drone.id,
    bId: 'ball',
  };
}

/**
 * Checks if a spherical object crossed cleanly through either elevated goal ring.
 * Blue defends z = -ARENA.goalZ (scores into +ARENA.goalZ).
 * Amber defends z = +ARENA.goalZ (scores into -ARENA.goalZ).
 */
export function checkGoalRingCrossing(
  prevPos: Vec3,
  curPos: Vec3,
  radius: number,
  droneClass: FidaClass = '40',
): TeamId | null {
  const { innerRadius } = getFidaGoalSpec(droneClass);
  const effectiveRadius = Math.max(innerRadius * 0.45, innerRadius - radius * 0.15);

  const checkPlane = (goalZ: number): boolean => {
    const crossedForward = prevPos.z < goalZ && curPos.z >= goalZ;
    const crossedBackward = prevPos.z > goalZ && curPos.z <= goalZ;
    if (!crossedForward && !crossedBackward) return false;

    const denom = curPos.z - prevPos.z;
    const t = Math.abs(denom) < 0.0001 ? 0.5 : (goalZ - prevPos.z) / denom;
    const hitX = prevPos.x + (curPos.x - prevPos.x) * t;
    const hitY = prevPos.y + (curPos.y - prevPos.y) * t;
    const distFromCenter = Math.hypot(hitX, hitY - ARENA.goalY);
    return distFromCenter <= effectiveRadius;
  };

  if (checkPlane(ARENA.goalZ)) return 'blue';
  if (checkPlane(-ARENA.goalZ)) return 'amber';
  return null;
}

/**
 * Official FIDA Drone Soccer re-arm rule:
 * After a Striker scores, they MUST retreat back across the center half-line (z = 0)
 * into their own defensive half before their next goal through the opponent ring counts!
 * Blue defends z < 0; Amber defends z > 0.
 */
export function hasClearedHalfLineForReset(team: TeamId, posZ: number): boolean {
  if (team === 'blue') return posZ <= -0.35;
  return posZ >= 0.35;
}

/**
 * Validates a FIDA Striker goal: must be the designated Striker, must currently be armed
 * (not awaiting a half-line reset), and must cross into the OPPOSING team's ring.
 */
export function evaluateFidaStrikerGoal(
  drone: DroneEntity,
  prevPos: Vec3,
  curPos: Vec3,
  droneClass: FidaClass = '40',
): boolean {
  if (!drone.isStriker || drone.strikerNeedsReset || drone.goalCooldown > 0) {
    return false;
  }
  const scored = checkGoalRingCrossing(prevPos, curPos, drone.specs.radiusM, droneClass);
  return scored === drone.team;
}

/**
 * Resolves rim bounces off the official wide FIDA drum housing torus so near-misses clang realistically!
 */
export function resolveGoalRingRimBounce(
  entityPos: Vec3,
  entityVel: Vec3,
  entityRadius: number,
  droneClass: FidaClass = '40',
): boolean {
  let hit = false;
  const ringCenters = [-ARENA.goalZ, ARENA.goalZ];
  const { midRadius, tubeRadius } = getFidaGoalSpec(droneClass);

  for (const gz of ringCenters) {
    const dz = entityPos.z - gz;
    if (Math.abs(dz) > entityRadius + tubeRadius + 0.3) continue;

    const dy = entityPos.y - ARENA.goalY;
    const radialDist = Math.hypot(entityPos.x, dy);
    if (radialDist < 0.01) continue;

    // Closest point on the drum ring centerline in XY plane at z = gz
    const cx = (entityPos.x / radialDist) * midRadius;
    const cy = ARENA.goalY + (dy / radialDist) * midRadius;

    const vx = entityPos.x - cx;
    const vy = entityPos.y - cy;
    const vz = dz;
    const dist = Math.hypot(vx, vy, vz);
    const minDist = entityRadius + tubeRadius;

    if (dist < minDist && dist > 0.0001) {
      const nx = vx / dist;
      const ny = vy / dist;
      const nz = vz / dist;
      const overlap = minDist - dist;
      entityPos.x += nx * overlap;
      entityPos.y += ny * overlap;
      entityPos.z += nz * overlap;

      const vDot = entityVel.x * nx + entityVel.y * ny + entityVel.z * nz;
      if (vDot < 0) {
        const rest = 0.72;
        entityVel.x -= (1 + rest) * vDot * nx;
        entityVel.y -= (1 + rest) * vDot * ny;
        entityVel.z -= (1 + rest) * vDot * nz;
        hit = true;
      }
    }
  }
  return hit;
}

/**
 * Returns the Amber AI defender archetypes spawned for a given Practice Mode drill.
 */
export function getPracticeOpponentArchetypes(drill: PracticeDrill): AIArchetype[] {
  if (drill === 'keeper') return ['keeper'];
  if (drill === 'defense') return ['keeper', 'sweeper', 'guide'];
  return [];
}

/**
 * Creates a fresh Practice Mode telemetry accumulator.
 */
export function createPracticeStats(): PracticeStats {
  return {
    goals: 0,
    elapsedSec: 0,
    currentSplitSec: 0,
    lastSplitSec: null,
    bestSplitSec: null,
  };
}

/**
 * Records a completed Practice Mode striker goal and updates lap/cycle split records immutably.
 */
export function recordPracticeGoal(prev: PracticeStats, splitSec: number): PracticeStats {
  const validSplit = Number.isFinite(splitSec) && splitSec > 0.1 ? splitSec : prev.currentSplitSec;
  const bestSplitSec =
    prev.bestSplitSec === null ? validSplit : Math.min(prev.bestSplitSec, validSplit);
  return {
    ...prev,
    goals: prev.goals + 1,
    lastSplitSec: validSplit,
    bestSplitSec,
    currentSplitSec: 0,
  };
}
