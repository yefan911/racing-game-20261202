// Ember Circuit — the AI drivers. Each one chases a point up the road on the
// racing line, brakes for the corner it can see coming, and carries a lane
// offset that drifts from side to side so the field does not run in a train.
// A rubber band keeps the field close: a car behind the player runs a touch
// quicker, one ahead a touch slower, so a race stays a race to the line.

import { directionAt, pointAhead } from './track.js';

/** Lateral pull: how sharply a car turns toward its target point. */
const STEER_GAIN = 2.4;

/** Slowest a car will go for a corner, so it never crawls. */
const MIN_CORNER_SPEED = 150;

export function createAi(skill, lane, random) {
  return {
    skill, lane,
    laneTimer: 0,
    targetLane: lane,
    // The world's seeded random, so a staged race always plays out the same.
    random: random || Math.random,
  };
}

/**
 * Drive `car` for one step. `raceProgress` is the player's total progress, so
 * the rubber band knows who is ahead; `topSpeed` is the car's own cap.
 * Returns { throttle, brake, steer, drift }.
 */
export function driveAi(ai, car, track, dt, raceProgress, topSpeed) {
  // Look further ahead the faster the car goes, and brake for the worst
  // corner inside that lookahead.
  const lookahead = 120 + Math.abs(car.speed) * 0.55;
  const ahead = pointAhead(track, car.progress, lookahead);
  let worstCurve = ahead.curvature;
  for (let d = 40; d < lookahead; d += 40) {
    const p = pointAhead(track, car.progress, d);
    if (p.curvature > worstCurve) worstCurve = p.curvature;
  }
  // Corner speed from lateral grip: v = sqrt(a / curvature), floored.
  const cornerSpeed = Math.max(MIN_CORNER_SPEED, Math.sqrt(620 / Math.max(0.0004, worstCurve)));

  // Rubber band: up to 7% quicker from behind, 5% slower from ahead.
  const gap = raceProgress - car.distance;
  const band = gap > 0 ? 1 + Math.min(0.07, gap / track.length * 0.5) : 1 - Math.min(0.05, -gap / track.length * 0.4);
  const targetSpeed = Math.min(topSpeed, cornerSpeed) * ai.skill * band;

  // The lane wanders: pick a new offset every few seconds, more often when
  // the car is slow, so overtakes happen without a script.
  ai.laneTimer -= dt;
  if (ai.laneTimer <= 0) {
    ai.laneTimer = 2.5 + ai.random() * 3.5;
    ai.targetLane = (ai.random() * 2 - 1) * 30;
  }
  ai.lane += (ai.targetLane - ai.lane) * Math.min(1, dt * 0.8);

  // Aim at the point ahead, shifted sideways into the lane.
  const aimAngle = ahead.angle;
  const tx = ahead.x - Math.sin(aimAngle) * ai.lane;
  const ty = ahead.y + Math.cos(aimAngle) * ai.lane;
  const dx = tx - car.x;
  const dy = ty - car.y;
  const wantAngle = Math.atan2(dy, dx);
  let diff = wantAngle - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, diff * STEER_GAIN));

  const speed = Math.abs(car.speed);
  const throttle = speed < targetSpeed ? 1 : 0;
  const brake = speed > targetSpeed + 25 ? 1 : 0;
  // Drift only when the corner is tight and the car is quick: it looks fast
  // and costs little at this pace.
  const drift = worstCurve > 0.0045 && speed > 300 && Math.abs(diff) > 0.25;
  return { throttle, brake, steer, drift };
}

/** The direction of the track under a car, for wrong-way checks and the like. */
export function trackDirectionAt(track, car) {
  return directionAt(track, car.sample);
}
