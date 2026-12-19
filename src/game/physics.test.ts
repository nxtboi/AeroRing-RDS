import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAIControl } from './ai';
import { DEFAULT_LOADOUT, deriveDroneSpecs } from './parts';
import {
  ARENA,
  checkGoalRingCrossing,
  computeGroundEffectFactor,
  computeWindVector,
  createBallEntity,
  createDroneEntity,
  createPracticeStats,
  DEFAULT_PID_CONFIG,
  evaluateRateCurve,
  getFidaGoalSpec,
  getPracticeOpponentArchetypes,
  recordPracticeGoal,
  resolveDroneBallCollision,
  resolveDroneDroneCollision,
  resolveGoalRingRimBounce,
  simulatePIDStepResponse,
  stepBallPhysics,
  stepDronePhysics,
} from './physics';

test('deriveDroneSpecs reflects part upgrades accurately', () => {
  const light = deriveDroneSpecs({
    ...DEFAULT_LOADOUT,
    frameId: 'ultra-light',
    motorId: '2507-2450',
    propId: 'penta-5048',
    batteryId: '6s-1300',
  });
  const heavy = deriveDroneSpecs({
    ...DEFAULT_LOADOUT,
    frameId: 'titanium-hex',
    motorId: '2004-1750',
    propId: 'bi-5135',
    batteryId: '6s-1800',
  });
  assert.ok(light.twr > heavy.twr, 'light high-KV rig should have higher thrust-to-weight ratio');
  assert.ok(heavy.totalMassKg > light.totalMassKg, 'titanium hex rig should be heavier');
  assert.ok(heavy.durability > light.durability, 'titanium hex rig should be more durable');
});

test('Betaflight rate curve is monotonic, odd-symmetric, and respects expo', () => {
  const posHalf = evaluateRateCurve(0.5, 1.15, 0.65, 0.25);
  const negHalf = evaluateRateCurve(-0.5, 1.15, 0.65, 0.25);
  const full = evaluateRateCurve(1.0, 1.15, 0.65, 0.25);
  assert.equal(evaluateRateCurve(0, 1.15, 0.65, 0.25), 0);
  assert.ok(Math.abs(posHalf + negHalf) < 1e-6, 'rate curve must be odd-symmetric');
  assert.ok(full > posHalf * 2.2, 'superRate + expo should accelerate near full stick');
});

test('PID step response converges near target 1.0 and responds to higher P gain', () => {
  const lowP = simulatePIDStepResponse(25, 30, 24);
  const tunedP = simulatePIDStepResponse(75, 45, 24);
  const lowPeak = Math.max(...lowP.map((s) => s.v));
  const tunedPeak = Math.max(...tunedP.map((s) => s.v));
  assert.ok(tunedPeak > lowPeak, `higher P peak (${tunedPeak}) should exceed low P peak (${lowPeak})`);
  const highD = simulatePIDStepResponse(75, 45, 65);
  const highDPeak = Math.max(...highD.map((s) => s.v));
  assert.ok(highDPeak < tunedPeak, `higher D (${highDPeak}) should damp overshoot (${tunedPeak})`);
  const finalVal = tunedP[tunedP.length - 1].v;
  assert.ok(finalVal > 0.7 && finalVal < 1.35, `final response (${finalVal}) should settle near 1.0`);
});

test('wind vector pushes drone and ball proportionally to wind speed', () => {
  const calm = computeWindVector({ speedMs: 0, directionDeg: 90, gustEnabled: false, gustIntensity: 0 }, 1);
  assert.deepEqual(calm, { x: 0, y: 0, z: 0 });

  const gale = computeWindVector({ speedMs: 20, directionDeg: 90, gustEnabled: false, gustIntensity: 0 }, 1);
  assert.ok(gale.x > 19.5 && Math.abs(gale.z) < 0.01, '90 deg wind should blow along +X');

  const droneCalm = createDroneEntity({
    id: 'd1', name: 'P1', team: 'blue', isPlayer: true, archetype: 'striker',
    position: { x: 0, y: 3, z: 0 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const droneWind = createDroneEntity({
    id: 'd2', name: 'P2', team: 'blue', isPlayer: true, archetype: 'striker',
    position: { x: 0, y: 3, z: 0 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const neutral = { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, brake: false };
  for (let i = 0; i < 60; i++) {
    stepDronePhysics(droneCalm, neutral, DEFAULT_PID_CONFIG, calm, 1 / 60);
    stepDronePhysics(droneWind, neutral, DEFAULT_PID_CONFIG, gale, 1 / 60);
  }
  assert.ok(droneWind.position.x > droneCalm.position.x + 0.8, 'strong +X wind must drift drone positively along X');

  const ball = createBallEntity();
  for (let i = 0; i < 60; i++) {
    stepBallPhysics(ball, gale, 1 / 60);
  }
  assert.ok(ball.position.x > 1.2, 'strong +X wind must push soccer ball along X');
});

test('collisions transfer velocity and separate overlapping bodies', () => {
  const a = createDroneEntity({
    id: 'a', name: 'A', team: 'blue', isPlayer: true, archetype: 'striker',
    position: { x: 0, y: 3, z: 0 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const b = createDroneEntity({
    id: 'b', name: 'B', team: 'amber', isPlayer: false, archetype: 'interceptor',
    position: { x: 0, y: 3, z: 0.7 }, yaw: 0, loadout: DEFAULT_LOADOUT,
  });
  a.velocity.z = 8;
  b.velocity.z = -6;
  const ev = resolveDroneDroneCollision(a, b);
  assert.ok(ev && ev.type === 'drone-drone');
  assert.ok(a.velocity.z < 8 && b.velocity.z > -6, 'collision should reverse/transfer momentum');

  const ball = createBallEntity();
  ball.position = { x: 0, y: 3, z: 0.8 };
  a.position = { x: 0, y: 3, z: 0 };
  a.velocity = { x: 0, y: 0, z: 12 };
  const bev = resolveDroneBallCollision(a, ball, 1.0);
  assert.ok(bev && bev.type === 'drone-ball');
  assert.ok(ball.velocity.z > 8, 'drone strike should launch the ball forward');
  assert.equal(ball.lastTouchTeam, 'blue');
});

test('goal ring crossing accurately detects scoring and ignores wide misses', () => {
  assert.equal(
    checkGoalRingCrossing(
      { x: 0, y: ARENA.goalY, z: ARENA.goalZ - 0.5 },
      { x: 0, y: ARENA.goalY, z: ARENA.goalZ + 0.5 },
      0.5,
    ),
    'blue',
  );
  assert.equal(
    checkGoalRingCrossing(
      { x: 0, y: ARENA.goalY, z: -ARENA.goalZ + 0.5 },
      { x: 0, y: ARENA.goalY, z: -ARENA.goalZ - 0.5 },
      0.5,
    ),
    'amber',
  );
  assert.equal(
    checkGoalRingCrossing(
      { x: 4.5, y: ARENA.goalY, z: ARENA.goalZ - 0.5 },
      { x: 4.5, y: ARENA.goalY, z: ARENA.goalZ + 0.5 },
      0.5,
    ),
    null,
  );
});

test('AI archetypes produce distinct positioning policies', () => {
  const ball = createBallEntity();
  ball.position = { x: 2, y: 3.5, z: 4 };
  const striker = createDroneEntity({
    id: 's', name: 'S', team: 'blue', isPlayer: false, isStriker: true, archetype: 'striker',
    position: { x: 0, y: 3.5, z: -2 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const keeper = createDroneEntity({
    id: 'k', name: 'K', team: 'blue', isPlayer: false, archetype: 'keeper',
    position: { x: 0, y: 3.5, z: -2 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const sCtrl = computeAIControl(striker, ball, [striker, keeper], { x: 0, y: 0, z: 0 }, 'pro', 'ball', 2.0);
  const kCtrl = computeAIControl(keeper, ball, [striker, keeper], { x: 0, y: 0, z: 0 }, 'pro', 'ball', 2.0);
  assert.ok(sCtrl.pitch > 0, `striker should push forward toward ball, got pitch=${sCtrl.pitch}`);
  assert.ok(kCtrl.pitch < 0, `keeper should fall back to protect own ring, got pitch=${kCtrl.pitch}`);
});

import { evaluateFidaStrikerGoal, hasClearedHalfLineForReset } from './physics';

test('FIDA Striker rules enforce designated striker, half-line reset, and prevent double scoring', () => {
  const striker = createDroneEntity({
    id: 'st', name: 'Striker', team: 'blue', isPlayer: true, isStriker: true, archetype: 'striker',
    position: { x: 0, y: ARENA.goalY, z: ARENA.goalZ }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  const defender = createDroneEntity({
    id: 'df', name: 'Def', team: 'blue', isPlayer: false, isStriker: false, archetype: 'keeper',
    position: { x: 0, y: ARENA.goalY, z: ARENA.goalZ }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });

  const prev = { x: 0, y: ARENA.goalY, z: ARENA.goalZ - 0.5 };
  const cur = { x: 0, y: ARENA.goalY, z: ARENA.goalZ + 0.5 };

  assert.equal(evaluateFidaStrikerGoal(defender, prev, cur), false, 'non-striker must NOT score in FIDA');
  assert.equal(evaluateFidaStrikerGoal(striker, prev, cur), true, 'armed striker scores through enemy ring');

  striker.strikerNeedsReset = true;
  assert.equal(evaluateFidaStrikerGoal(striker, prev, cur), false, 'striker cannot double-score before half-line reset');
  assert.equal(hasClearedHalfLineForReset('blue', 4.0), false, 'still in enemy half');
  assert.equal(hasClearedHalfLineForReset('blue', -1.0), true, 'returned to own half resets striker');
  assert.equal(hasClearedHalfLineForReset('amber', 1.0), true, 'amber returned to own half resets striker');
});

test('FIDA AI striker retreats toward half-line when reset is required', () => {
  const ball = createBallEntity();
  const striker = createDroneEntity({
    id: 's', name: 'S', team: 'blue', isPlayer: false, isStriker: true, archetype: 'striker',
    position: { x: 0, y: ARENA.goalY, z: ARENA.goalZ - 1.0 }, yaw: Math.PI, loadout: DEFAULT_LOADOUT,
  });
  striker.strikerNeedsReset = true;
  const ctrl = computeAIControl(striker, ball, [striker], { x: 0, y: 0, z: 0 }, 'pro', 'striker', 1.0);
  assert.ok(ctrl.pitch < 0, `blue striker facing +Z must fly backward (-Z) toward half-line, got pitch=${ctrl.pitch}`);
});

test('official FIDA goal ring ratios match 1.50x inner and 2.50x outer diameter for Class 40 and Class 20', () => {
  const c40DroneDiam = 0.56 * 2;
  const c40 = getFidaGoalSpec('40');
  assert.ok(Math.abs(c40.innerRadius * 2 - c40DroneDiam * 1.5) < 1e-6, 'Class 40 inner Ø must be 1.50× drone Ø (60cm:40cm)');
  assert.ok(Math.abs(c40.outerRadius * 2 - c40DroneDiam * 2.5) < 1e-6, 'Class 40 outer Ø must be 2.50× drone Ø (100cm:40cm)');
  assert.ok(Math.abs((c40.midRadius - c40.tubeRadius) - c40.innerRadius) < 1e-6);
  assert.ok(Math.abs((c40.midRadius + c40.tubeRadius) - c40.outerRadius) < 1e-6);

  const c20DroneDiam = c40DroneDiam * 0.72;
  const c20 = getFidaGoalSpec('20');
  assert.ok(Math.abs(c20.innerRadius * 2 - c20DroneDiam * 1.5) < 1e-6, 'Class 20 inner Ø must be 1.50× drone Ø (30cm:20cm)');
  assert.ok(Math.abs(c20.outerRadius * 2 - c20DroneDiam * 2.5) < 1e-6, 'Class 20 outer Ø must be 2.50× drone Ø (50cm:20cm)');

  // Centered Class 40 drone passes cleanly with zero rim bounce
  const posCenter = { x: 0, y: ARENA.goalY, z: ARENA.goalZ };
  const velCenter = { x: 0, y: 0, z: 10 };
  assert.equal(resolveGoalRingRimBounce(posCenter, velCenter, 0.56, '40'), false);

  // Off-center Class 40 drone grazing inner rim bounces off drum housing
  const posRim = { x: 0.36, y: ARENA.goalY, z: ARENA.goalZ - 0.1 };
  const velRim = { x: 0, y: 0, z: 10 };
  assert.equal(resolveGoalRingRimBounce(posRim, velRim, 0.56, '40'), true);

  // Crossing just outside official 0.84m inner radius must NOT score
  assert.equal(
    checkGoalRingCrossing(
      { x: 0.90, y: ARENA.goalY, z: ARENA.goalZ - 0.5 },
      { x: 0.90, y: ARENA.goalY, z: ARENA.goalZ + 0.5 },
      0.56,
      '40',
    ),
    null,
  );
  // Centered Class 20 drone passes cleanly through Class 20 ring
  assert.equal(resolveGoalRingRimBounce({ x: 0, y: ARENA.goalY, z: ARENA.goalZ }, { x: 0, y: 0, z: 10 }, 0.56 * 0.72, '20'), false);
});

test('official FIDA Skyfence arena dimensions match 16m × 7m × 4.5m, 1.5m wall offset, and 3.0–3.5m ring height', () => {
  const realLength = (ARENA.halfLength * 2) / ARENA.simScale;
  const realWidth = (ARENA.halfWidth * 2) / ARENA.simScale;
  const realHeight = ARENA.height / ARENA.simScale;
  const realWallOffset = (ARENA.halfLength - ARENA.goalZ) / ARENA.simScale;
  const realGoalHeight = ARENA.goalY / ARENA.simScale;

  assert.ok(Math.abs(realLength - 16.0) < 1e-6, `length should be 16.0m, got ${realLength}`);
  assert.ok(Math.abs(realWidth - 7.0) < 1e-6, `width should be 7.0m, got ${realWidth}`);
  assert.ok(Math.abs(realHeight - 4.5) < 1e-6, `height should be 4.5m, got ${realHeight}`);
  assert.ok(Math.abs(realWallOffset - 1.5) < 1e-6, `goal offset from wall should be 1.5m, got ${realWallOffset}`);
  assert.ok(realGoalHeight >= 3.0 && realGoalHeight <= 3.5, `goal center height ${realGoalHeight}m must be within 3.0–3.5m FIDA spec`);
});

test('practice mode drill opponents and split-time tracking behave accurately', () => {
  assert.deepEqual(getPracticeOpponentArchetypes('solo'), []);
  assert.deepEqual(getPracticeOpponentArchetypes('keeper'), ['keeper']);
  assert.deepEqual(getPracticeOpponentArchetypes('defense'), ['keeper', 'sweeper', 'guide']);

  const initial = createPracticeStats();
  assert.equal(initial.goals, 0);
  assert.equal(initial.bestSplitSec, null);

  const afterFirst = recordPracticeGoal(initial, 6.4);
  assert.equal(afterFirst.goals, 1);
  assert.equal(afterFirst.lastSplitSec, 6.4);
  assert.equal(afterFirst.bestSplitSec, 6.4);
  assert.equal(afterFirst.currentSplitSec, 0);

  const afterFaster = recordPracticeGoal(afterFirst, 4.2);
  assert.equal(afterFaster.goals, 2);
  assert.equal(afterFaster.lastSplitSec, 4.2);
  assert.equal(afterFaster.bestSplitSec, 4.2);

  const afterSlower = recordPracticeGoal(afterFaster, 8.9);
  assert.equal(afterSlower.goals, 3);
  assert.equal(afterSlower.lastSplitSec, 8.9);
  assert.equal(afterSlower.bestSplitSec, 4.2, 'best split should preserve fastest recorded cycle');
});

test('real-world aerodynamics model ground effect, wind shear, motor lag, and clash spin', () => {
  // 1. Cheeseman-Bennett ground effect increases lift near turf and fades at altitude
  const lowGe = computeGroundEffectFactor(0.45, 0.46);
  const highGe = computeGroundEffectFactor(6.5, 0.46);
  assert.ok(lowGe > 1.05, `expected strong ground effect near turf, got ${lowGe}`);
  assert.ok(lowGe > highGe, 'ground effect must decay with altitude');
  assert.ok(Math.abs(highGe - 1.0) < 0.01, `ground effect far above turf should be ~1.0, got ${highGe}`);

  // 2. Atmospheric boundary-layer wind shear is stronger at the elevated goal ring than near turf
  const steadyWind = { speedMs: 10, directionDeg: 90, gustEnabled: false, gustIntensity: 0 };
  const nearGround = computeWindVector(steadyWind, 1.0, { x: 0, y: 0.6, z: 0 });
  const nearGoal = computeWindVector(steadyWind, 1.0, { x: 0, y: ARENA.goalY, z: 0 });
  assert.ok(
    Math.hypot(nearGoal.x, nearGoal.z) > Math.hypot(nearGround.x, nearGround.z),
    'wind speed at goal altitude should exceed near-ground wind speed',
  );

  // 3. First-order ESC motor lag prevents instant throttle jump in a single short step
  const drone = createDroneEntity({
    id: 'lag_test',
    name: 'LAG',
    team: 'blue',
    isPlayer: true,
    archetype: 'striker',
    position: { x: 0, y: 5, z: 0 },
    yaw: 0,
    loadout: DEFAULT_LOADOUT,
  });
  const startThr = drone.throttleActual;
  stepDronePhysics(
    drone,
    { roll: 0, pitch: 0, yaw: 0, throttle: 1, boost: false, brake: false },
    DEFAULT_PID_CONFIG,
    { x: 0, y: 0, z: 0 },
    1 / 120,
  );
  assert.ok(drone.throttleActual > startThr, 'throttle should ramp upward under climb command');
  assert.ok(drone.throttleActual < 0.85, `ESC lag should prevent instant full throttle jump, got ${drone.throttleActual}`);

  // 4. Glancing spherical cage clash imparts tangential angular velocity (tumble)
  const dA = createDroneEntity({
    id: 'a',
    name: 'A',
    team: 'blue',
    isPlayer: false,
    archetype: 'striker',
    position: { x: 0, y: 5, z: 0 },
    yaw: 0,
    loadout: DEFAULT_LOADOUT,
  });
  const dB = createDroneEntity({
    id: 'b',
    name: 'B',
    team: 'amber',
    isPlayer: false,
    archetype: 'keeper',
    position: { x: 0.7, y: 5, z: 0 },
    yaw: 0,
    loadout: DEFAULT_LOADOUT,
  });
  dA.velocity = { x: 8, y: 0, z: 6 };
  dB.velocity = { x: -4, y: 0, z: -2 };
  const clash = resolveDroneDroneCollision(dA, dB);
  assert.ok(clash !== null, 'overlapping drones should resolve collision');
  assert.ok(Math.abs(dA.angularVel.y) > 0.05 || Math.abs(dB.angularVel.y) > 0.05, 'glancing cage clash should impart spin');
});

test('throttle works freely from idle to 100% thrust with no boost gating', () => {
  const calm = { x: 0, y: 0, z: 0 };
  const spawn = (id: string) =>
    createDroneEntity({
      id,
      name: id,
      team: 'blue',
      isPlayer: true,
      archetype: 'striker',
      position: { x: 0, y: 5, z: 0 },
      yaw: 0,
      loadout: DEFAULT_LOADOUT,
    });

  const hover = spawn('hover');
  const climb = spawn('climb');
  const climbBoostFlag = spawn('climb_boost');
  const descend = spawn('descend');

  for (let i = 0; i < 60; i++) {
    stepDronePhysics(hover, { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, brake: false }, DEFAULT_PID_CONFIG, calm, 1 / 120);
    stepDronePhysics(climb, { roll: 0, pitch: 0, yaw: 0, throttle: 1, boost: false, brake: false }, DEFAULT_PID_CONFIG, calm, 1 / 120);
    stepDronePhysics(climbBoostFlag, { roll: 0, pitch: 0, yaw: 0, throttle: 1, boost: true, brake: false }, DEFAULT_PID_CONFIG, calm, 1 / 120);
    stepDronePhysics(descend, { roll: 0, pitch: 0, yaw: 0, throttle: -1, boost: false, brake: false }, DEFAULT_PID_CONFIG, calm, 1 / 120);
  }

  assert.ok(climb.throttleActual > hover.throttleActual + 0.25, 'full throttle should drive significantly higher rotor output than hover trim');
  assert.ok(climb.velocity.y > hover.velocity.y + 1.5, 'full throttle should climb freely above neutral hover');
  assert.ok(descend.throttleActual < hover.throttleActual - 0.15, 'negative throttle should cut thrust below hover trim');
  assert.ok(descend.velocity.y < hover.velocity.y - 0.8, 'negative throttle should descend freely below neutral hover');

  assert.equal(climbBoostFlag.position.y, climb.position.y, 'legacy boost flag must not alter vertical position');
  assert.equal(climbBoostFlag.velocity.y, climb.velocity.y, 'legacy boost flag must not alter vertical velocity');
  assert.equal(climbBoostFlag.throttleActual, climb.throttleActual, 'legacy boost flag must not alter motor throttle');
  assert.equal(climbBoostFlag.boostCharge, climbBoostFlag.specs.boostCapacity, 'boost charge must remain unused/full');
});

