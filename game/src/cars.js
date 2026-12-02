// Ember Circuit — the cars. Arcade physics: a velocity vector split into
// forward and sideways parts, so a car grips through a corner and slides when
// the handbrake is pulled. Steering bites harder the faster the car goes, up
// to a point, then washes out; grass drags; the wall scrapes and shoves back.

import { KMH, RUNOFF } from './config.js';
import { directionAt, distanceAt, nearestSample } from './track.js';

/** Car body half-length and half-width, in world units. */
export const CAR_HALF_LENGTH = 17;
export const CAR_HALF_WIDTH = 9;

/** Create a car on the grid: `slot` 0 is pole, the rest line up behind it. */
export function createCar(def, track, slot, isPlayer) {
  const start = track.samples[0];
  const angle = directionAt(track, 0);
  // Stagger the grid: two cars a row, a car-length apart, behind the line.
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  const back = 26 + row * 44;
  const lateral = side * 26;
  const x = start[0] - Math.cos(angle) * back - Math.sin(angle) * lateral;
  const y = start[1] - Math.sin(angle) * back + Math.cos(angle) * lateral;
  const near = nearestSample(track, x, y, 0);
  const raw = distanceAt(track, near.index);
  return {
    def, isPlayer, slot,
    x, y, angle,
    vx: 0, vy: 0,
    speed: 0,
    sample: near.index,
    // Distance along the track, continuous and signed: the grid sits a little
    // behind the line, so it starts negative and grows as the car advances.
    // A lap is done when it reaches the next whole multiple of the length —
    // rocking over the line can never farm one, because the distance only
    // grows by driving forward.
    distance: raw - track.length,
    rawProgress: raw,
    progress: raw,
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    finished: false,
    finishTime: null,
    offTrack: false,
    scraping: false,
    drifting: false,
    wrongWay: 0,
    steer: 0,
    smoke: 0,
  };
}

/**
 * One physics step. `drive` is { throttle 0..1, brake 0..1, steer -1..1,
 * drift bool } and `locked` holds the car still (the countdown).
 * Returns true while the car is scraping the wall.
 */
export function stepCar(car, drive, track, dt, locked) {
  const def = car.def;
  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  const rightX = -forwardY;
  const rightY = forwardX;
  let forwardSpeed = car.vx * forwardX + car.vy * forwardY;
  let sideSpeed = car.vx * rightX + car.vy * rightY;

  if (!locked && !car.finished) {
    forwardSpeed += drive.throttle * def.accel * dt;
    forwardSpeed -= drive.brake * 720 * dt;
    if (drive.brake > 0 && forwardSpeed < 0) forwardSpeed = Math.max(forwardSpeed, -170);
    // Rolling drag, and a hard cap that grass lowers.
    const top = car.offTrack ? def.topSpeed * 0.48 : def.topSpeed;
    forwardSpeed -= forwardSpeed * 0.22 * dt;
    if (forwardSpeed > top) forwardSpeed = Math.max(top, forwardSpeed - 500 * dt);
    if (forwardSpeed < -170) forwardSpeed = -170;
  } else if (car.finished) {
    // A finished car coasts to a stop past the line.
    forwardSpeed -= forwardSpeed * 0.8 * dt;
  }

  // Steering: full lock at low speed, washing out as speed rises. A car held
  // on the grid by the countdown lights cannot steer in place.
  const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 240);
  const steerAuthority = def.steer * (0.35 + 0.65 * speedFactor) * (forwardSpeed >= 0 ? 1 : -1);
  if (!locked) car.angle += drive.steer * steerAuthority * dt * (car.drifting ? 1.35 : 1);
  car.steer = locked ? 0 : drive.steer;

  // Sideways grip: the handbrake (or a loose car at speed) lets the tail out.
  const grip = car.offTrack ? def.grip * 0.55 : def.grip;
  const gripNow = drive.drift ? grip * 0.22 : grip;
  sideSpeed -= sideSpeed * Math.min(1, gripNow * dt);
  car.drifting = drive.drift && Math.abs(forwardSpeed) > 180 && Math.abs(sideSpeed) > 40;

  const newForwardX = Math.cos(car.angle);
  const newForwardY = Math.sin(car.angle);
  const newRightX = -newForwardY;
  const newRightY = newForwardX;
  car.vx = newForwardX * forwardSpeed + newRightX * sideSpeed;
  car.vy = newForwardY * forwardSpeed + newRightY * sideSpeed;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Where the car is on the track, and whether it is on the asphalt at all.
  // The distance is unwrapped: the raw sample distance jumps at the line, so
  // the step is wrapped to the short way round and added on.
  const near = nearestSample(track, car.x, car.y, car.sample);
  car.sample = near.index;
  car.offTrack = near.distance > track.halfWidth;
  const raw = distanceAt(track, near.index);
  let delta = raw - car.rawProgress;
  const L = track.length;
  if (delta > L / 2) delta -= L;
  else if (delta < -L / 2) delta += L;
  car.rawProgress = raw;
  car.distance += delta;
  car.progress = (((car.distance % L) + L) % L);

  // The wall: past the runoff the car is shoved back and scrubbed of speed.
  const limit = track.halfWidth + RUNOFF;
  car.scraping = false;
  if (near.distance > limit) {
    const s = track.samples[near.index];
    const dx = car.x - s[0];
    const dy = car.y - s[1];
    const d = Math.max(1, Math.hypot(dx, dy));
    const push = near.distance - limit;
    car.x -= (dx / d) * push;
    car.y -= (dy / d) * push;
    // Kill the velocity pointing out of the track.
    const outX = dx / d; const outY = dy / d;
    const outSpeed = car.vx * outX + car.vy * outY;
    if (outSpeed > 0) {
      car.vx -= outX * outSpeed * 1.4;
      car.vy -= outY * outSpeed * 1.4;
    }
    car.scraping = true;
  }

  // Wrong way: moving against the track direction for a while.
  const trackAngle = directionAt(track, near.index);
  const along = Math.cos(car.angle - trackAngle);
  if (!locked && forwardSpeed > 60 && along < -0.3) car.wrongWay += dt;
  else car.wrongWay = Math.max(0, car.wrongWay - dt * 2);

  return { scraping: car.scraping };
}

/** Push two overlapping cars apart so they cannot drive through each other. */
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 30;
  if (d >= min || d === 0) return;
  const push = (min - d) / 2;
  const nx = dx / d; const ny = dy / d;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    a.vx += nx * rel * 0.5; a.vy += ny * rel * 0.5;
    b.vx -= nx * rel * 0.5; b.vy -= ny * rel * 0.5;
  }
}

/** Speed in km/h for the readout. */
export function speedKmh(car) {
  return Math.round(Math.abs(car.speed) * KMH);
}
