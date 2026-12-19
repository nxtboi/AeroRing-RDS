import { ARENA, clamp } from './physics';
import type {
  AIDifficulty,
  BallEntity,
  DroneControlInput,
  DroneEntity,
  MatchMode,
  Vec3,
} from './types';

function difficultyParams(diff: AIDifficulty) {
  if (diff === 'rookie') {
    return { speedScale: 0.68, reaction: 0.62, windComp: 0.2, boostChance: 0.22 };
  }
  if (diff === 'ace') {
    return { speedScale: 1.0, reaction: 0.96, windComp: 0.88, boostChance: 0.78 };
  }
  return { speedScale: 0.85, reaction: 0.8, windComp: 0.55, boostChance: 0.48 };
}

/**
 * Steering helper converting a desired world-space target velocity into
 * intuitive drone-local Roll / Pitch / Yaw / Throttle controls.
 */
function steerTowardPoint(
  drone: DroneEntity,
  target: Vec3,
  desiredYawTarget: Vec3,
  windVec: Vec3,
  diffScale: ReturnType<typeof difficultyParams>,
  urgency: number,
  allowBoost: boolean,
): DroneControlInput {
  const dx = target.x - drone.position.x;
  const dy = target.y - drone.position.y;
  const dz = target.z - drone.position.z;
  const dist = Math.hypot(dx, dz);

  // Desired world velocity with wind compensation
  const desiredSpeed = clamp(dist * 2.1 * urgency, 1.5, 16.5 * diffScale.speedScale * urgency);
  const invDist = dist > 0.05 ? 1 / dist : 0;
  let vxDesired = dx * invDist * desiredSpeed - windVec.x * 0.22 * diffScale.windComp;
  let vzDesired = dz * invDist * desiredSpeed - windVec.z * 0.22 * diffScale.windComp;

  // Desired velocity delta in world space
  const dvx = vxDesired - drone.velocity.x;
  const dvz = vzDesired - drone.velocity.z;

  // Rotate world delta into drone-local frame (forward is -Z when yaw=0)
  const cosY = Math.cos(drone.euler.y);
  const sinY = Math.sin(drone.euler.y);
  const localX = dvx * cosY - dvz * sinY;
  const localZ = dvx * sinY + dvz * cosY;

  const pitch = clamp(-localZ * 0.14 * diffScale.reaction, -1, 1);
  const roll = clamp(localX * 0.14 * diffScale.reaction, -1, 1);
  const throttle = clamp(dy * 0.72, -1, 1);

  // Yaw toward facing point (ball or opponent goal)
  const ydx = desiredYawTarget.x - drone.position.x;
  const ydz = desiredYawTarget.z - drone.position.z;
  const targetYaw = Math.atan2(-ydx, -ydz);
  let yawErr = targetYaw - drone.euler.y;
  while (yawErr > Math.PI) yawErr -= Math.PI * 2;
  while (yawErr < -Math.PI) yawErr += Math.PI * 2;
  const yaw = clamp(-yawErr * 1.4, -1, 1);

  const shouldBoost = allowBoost && dist > 3.5 && urgency > 0.85 && drone.boostCharge > 32 && Math.random() < diffScale.boostChance;

  return {
    roll,
    pitch,
    yaw,
    throttle,
    boost: shouldBoost,
    brake: dist < 1.2 && Math.hypot(drone.velocity.x, drone.velocity.z) > 4.5,
  };
}

/**
 * Distinct multi-archetype AI controller:
 * - striker: dives behind the ball (or directly through opponent hoop in Striker mode)
 * - keeper: patrols own elevated ring opening and intercepts incoming threats
 * - interceptor: cuts off enemy striker / pressures ball carrier laterally
 */
export function computeAIControl(
  drone: DroneEntity,
  ball: BallEntity,
  allDrones: DroneEntity[],
  windVec: Vec3,
  difficulty: AIDifficulty,
  mode: MatchMode,
  timeSec: number,
): DroneControlInput {
  const diff = difficultyParams(difficulty);
  const attackDir = drone.team === 'blue' ? 1 : -1; // Blue attacks +Z, Amber attacks -Z
  const ownGoalZ = -attackDir * ARENA.goalZ;
  const enemyGoalZ = attackDir * ARENA.goalZ;

  // OFFICIAL FIDA STRIKER MODE (No ball — Striker drone IS the ball!)
  if (mode === 'striker' && drone.isStriker) {
    // 1. Mandatory FIDA Half-Line Reset: after scoring, sprint back across z = 0!
    if (drone.strikerNeedsReset) {
      const resetTarget: Vec3 = {
        x: Math.sin(timeSec * 1.4 + drone.aiPhase) * 3.8,
        y: clamp(ARENA.goalY - 1.5 + Math.cos(timeSec * 1.1) * 0.8, 3.2, ARENA.height - 2.0),
        z: -attackDir * 3.2,
      };
      return steerTowardPoint(
        drone,
        resetTarget,
        { x: 0, y: ARENA.goalY, z: 0 },
        windVec,
        diff,
        1.22,
        true,
      );
    }

    // 2. If behind enemy goal ring, swing cleanly back out in front to dive through the aperture
    const behindRing =
      (attackDir === 1 && drone.position.z > enemyGoalZ - 0.15) ||
      (attackDir === -1 && drone.position.z < enemyGoalZ + 0.15);
    if (behindRing) {
      const loopTarget: Vec3 = {
        x: Math.sin(timeSec * 1.2 + drone.aiPhase) * 3.4,
        y: ARENA.goalY,
        z: enemyGoalZ - attackDir * 5.2,
      };
      return steerTowardPoint(
        drone,
        loopTarget,
        { x: 0, y: ARENA.goalY, z: enemyGoalZ },
        windVec,
        diff,
        1.05,
        false,
      );
    }

    // 3. Line up vertically & horizontally on the enemy ring before full-boost dive
    const distZ = Math.abs(enemyGoalZ - drone.position.z);
    const weave = distZ > 5.5 ? Math.sin(timeSec * 2.1 + drone.aiPhase) * 1.4 : 0;
    const attackTarget: Vec3 = {
      x: weave,
      y: ARENA.goalY,
      z: distZ > 2.2 ? enemyGoalZ - attackDir * 0.8 : enemyGoalZ + attackDir * 2.0,
    };
    return steerTowardPoint(
      drone,
      attackTarget,
      { x: 0, y: ARENA.goalY, z: enemyGoalZ },
      windVec,
      diff,
      1.2,
      distZ < 9.5,
    );
  }

  // ARCHETYPE 1: KEEPER — guards own elevated goal ring aperture directly
  if (drone.archetype === 'keeper') {
    const enemyStriker = allDrones.find((d) => d.team !== drone.team && d.isStriker);
    const threatPos = mode === 'striker' ? enemyStriker?.position ?? ball.position : ball.position;
    const distFromOwnGoal = Math.abs(threatPos.z - ownGoalZ);

    if (mode === 'striker' && enemyStriker && distFromOwnGoal < 4.2 && Math.abs(threatPos.x) < 3.6 && !enemyStriker.strikerNeedsReset) {
      return steerTowardPoint(drone, threatPos, threatPos, windVec, diff, 1.12, true);
    }
    if (mode === 'ball' && distFromOwnGoal < 5.5 && Math.abs(threatPos.x) < 4.5) {
      return steerTowardPoint(drone, threatPos, threatPos, windVec, diff, 1.05, true);
    }

    const guardTarget: Vec3 = {
      x: clamp(threatPos.x * 0.28, -0.92, 0.92),
      y: clamp(threatPos.y * 0.35 + ARENA.goalY * 0.65, ARENA.goalY - 0.85, ARENA.goalY + 0.85),
      z: ownGoalZ + attackDir * 1.35,
    };
    return steerTowardPoint(drone, guardTarget, threatPos, windVec, diff, 0.92, false);
  }

  // ARCHETYPE 2: SWEEPER — guards the defensive funnel 3.2m–5.0m in front of own ring
  if (drone.archetype === 'sweeper') {
    const enemyStriker = allDrones.find((d) => d.team !== drone.team && d.isStriker);
    const threatPos = mode === 'striker' ? enemyStriker?.position ?? ball.position : ball.position;
    const inOwnHalf = (attackDir === 1 && threatPos.z < 1.5) || (attackDir === -1 && threatPos.z > -1.5);
    if (inOwnHalf && Math.abs(threatPos.z - ownGoalZ) < 11.5) {
      return steerTowardPoint(drone, threatPos, threatPos, windVec, diff, 1.08, true);
    }
    const patrolTarget: Vec3 = {
      x: clamp(threatPos.x * 0.55 + Math.sin(timeSec * 0.9 + drone.aiPhase) * 1.1, -3.8, 3.8),
      y: clamp(ARENA.goalY - 0.6 + Math.cos(timeSec * 0.8 + drone.aiPhase) * 0.9, 4.0, ARENA.height - 1.8),
      z: ownGoalZ + attackDir * 5.6,
    };
    return steerTowardPoint(drone, patrolTarget, threatPos, windVec, diff, 0.88, false);
  }

  // ARCHETYPE 3: GUIDE (Offensive Blocker/Escort) — clears enemy defenders away from friendly Striker's lane!
  if (drone.archetype === 'guide') {
    const friendlyStriker = allDrones.find((d) => d.team === drone.team && d.isStriker);
    const enemyDefenders = allDrones.filter((d) => d.team !== drone.team && (d.archetype === 'keeper' || d.archetype === 'sweeper'));
    const targetDefender = enemyDefenders.sort((a, b) => Math.abs(a.position.z - enemyGoalZ) - Math.abs(b.position.z - enemyGoalZ))[0];

    if (friendlyStriker && !friendlyStriker.strikerNeedsReset && targetDefender) {
      const strikerAttacking =
        (attackDir === 1 && friendlyStriker.position.z > -1) ||
        (attackDir === -1 && friendlyStriker.position.z < 1);
      if (strikerAttacking) {
        // Ram enemy keeper/sweeper off the goal centerline to open the hoop!
        return steerTowardPoint(
          drone,
          targetDefender.position,
          targetDefender.position,
          windVec,
          diff,
          1.15,
          true,
        );
      }
    }

    // Escort flank near midfield awaiting next Striker attack
    const escortTarget: Vec3 = {
      x: (drone.aiPhase > Math.PI ? 3.4 : -3.4) + Math.sin(timeSec + drone.aiPhase) * 1.0,
      y: clamp(ARENA.goalY - 0.8 + Math.cos(timeSec * 1.2 + drone.aiPhase) * 0.9, 4.2, ARENA.height - 2.0),
      z: attackDir * 5.2,
    };
    return steerTowardPoint(drone, escortTarget, { x: 0, y: ARENA.goalY, z: enemyGoalZ }, windVec, diff, 0.9, false);
  }

  // ARCHETYPE 4: INTERCEPTOR — hunts enemy Striker across midfield to disrupt dives
  if (drone.archetype === 'interceptor') {
    const enemyStriker = allDrones.find((d) => d.team !== drone.team && d.isStriker);
    const enemyFocus =
      mode === 'striker' && enemyStriker
        ? enemyStriker
        : enemyStriker && Math.hypot(enemyStriker.position.x - ball.position.x, enemyStriker.position.z - ball.position.z) < 5
          ? enemyStriker
          : null;

    if (enemyFocus) {
      const interceptTarget: Vec3 = {
        x: enemyFocus.position.x + enemyFocus.velocity.x * 0.25,
        y: clamp(enemyFocus.position.y + enemyFocus.velocity.y * 0.2, 1.5, ARENA.height - 1.5),
        z: enemyFocus.position.z + enemyFocus.velocity.z * 0.25,
      };
      return steerTowardPoint(drone, interceptTarget, enemyFocus.position, windVec, diff, 1.1, true);
    }

    const flankTarget: Vec3 = {
      x: clamp(ball.position.x + (drone.aiPhase > Math.PI ? 2.6 : -2.6), -ARENA.halfWidth + 2, ARENA.halfWidth - 2),
      y: clamp(ball.position.y + 0.3, 1.6, ARENA.height - 1.8),
      z: ball.position.z - attackDir * 2.1,
    };
    return steerTowardPoint(drone, flankTarget, ball.position, windVec, diff, 0.94, false);
  }

  // BALL PRACTICE MODE: Striker aligns behind ball relative to enemy goal ring, then drives through!
  const ballToGoalX = 0 - ball.position.x;
  const ballToGoalY = ARENA.goalY - ball.position.y;
  const ballToGoalZ = enemyGoalZ - ball.position.z;
  const btgLen = Math.max(0.1, Math.hypot(ballToGoalX, ballToGoalY, ballToGoalZ));
  const dirX = ballToGoalX / btgLen;
  const dirY = ballToGoalY / btgLen;
  const dirZ = ballToGoalZ / btgLen;

  const relBallX = ball.position.x - drone.position.x;
  const relBallZ = ball.position.z - drone.position.z;
  const alignment = (relBallX * dirX + relBallZ * dirZ) / Math.max(0.2, Math.hypot(relBallX, relBallZ));

  const leadBall: Vec3 = {
    x: ball.position.x + ball.velocity.x * 0.22,
    y: clamp(ball.position.y + ball.velocity.y * 0.16, 1.2, ARENA.height - 1.4),
    z: ball.position.z + ball.velocity.z * 0.22,
  };

  if (alignment > 0.55) {
    const strikeTarget: Vec3 = {
      x: leadBall.x + dirX * 0.4,
      y: clamp(leadBall.y + dirY * 0.25, 1.1, ARENA.height - 1.4),
      z: leadBall.z + dirZ * 0.4,
    };
    return steerTowardPoint(drone, strikeTarget, leadBall, windVec, diff, 1.18, true);
  }

  const approachTarget: Vec3 = {
    x: clamp(leadBall.x - dirX * 2.5, -ARENA.halfWidth + 1.8, ARENA.halfWidth - 1.8),
    y: clamp(leadBall.y - dirY * 1.4, 1.4, ARENA.height - 1.6),
    z: clamp(leadBall.z - dirZ * 2.5, -ARENA.halfLength + 1.8, ARENA.halfLength - 1.8),
  };
  return steerTowardPoint(drone, approachTarget, leadBall, windVec, diff, 1.0, false);
}
