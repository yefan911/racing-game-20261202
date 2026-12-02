// Ember Circuit — the world. It owns the race: the countdown lights, the
// laps, the clock, the standings, and the marks the cars leave behind. The
// player drives one car; three AI drivers run the others.

import { CARS, RACE_LAPS, TRACKS } from './config.js';
import { buildTrack } from './track.js';
import { createCar, separateCars, stepCar } from './cars.js';
import { createAi, driveAi } from './ai.js';

export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;
export const EVENT_SCRAPE = 4;

/** Race phases: lights, racing, done. */
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_FINISHED = 'finished';

const COUNTDOWN_SECONDS = 3.2;
const FINISH_WAIT_SECONDS = 14;
const MAX_SKID_MARKS = 420;
const MAX_PARTICLES = 240;

/** AI pace: quick enough to race, never quite the player's equal on pace. */
const AI_SKILLS = [0.93, 0.96, 0.90];

export function createWorld(random, trackIndex, carIndex) {
  const world = {
    random,
    trackIndex,
    carIndex,
    track: buildTrack(TRACKS[trackIndex].points),
    cars: [],
    ais: [],
    phase: PHASE_COUNTDOWN,
    countdown: COUNTDOWN_SECONDS,
    raceTime: 0,
    finishWait: 0,
    lapFlash: 0,
    message: '',
    messageTimer: 0,
    skidMarks: [],
    particles: [],
    decorations: [],
    shake: 0,
  };
  resetWorld(world);
  return world;
}

/** Lay out the trackside dressing: trees and tyre stacks, clear of the asphalt. */
function decorate(world) {
  const { track, random } = world;
  world.decorations = [];
  for (let i = 0; i < 90; i += 1) {
    const s = random.next() * track.length;
    const idx = Math.floor((s / track.length) * track.count);
    const p = track.samples[idx];
    const side = random.next() < 0.5 ? -1 : 1;
    const off = track.halfWidth + 70 + random.next() * 260;
    const a = track.samples[(idx + 2) % track.count];
    const b = track.samples[(idx - 2 + track.count) % track.count];
    const ang = Math.atan2(a[1] - b[1], a[0] - b[0]);
    const x = p[0] - Math.sin(ang) * off * side;
    const y = p[1] + Math.cos(ang) * off * side;
    world.decorations.push({
      x, y,
      kind: random.next() < 0.72 ? 'tree' : 'tyres',
      size: 14 + random.next() * 16,
      shade: random.next(),
    });
  }
}

/** (Re)build the four cars for a fresh race. The player is slot 0 (pole); the
 * AI take the next three slots, each in a different car so the field is told
 * apart by silhouette and colour. */
function resetCars(world) {
  const { track, random } = world;
  world.cars = [];
  world.ais = [];
  const aiDefs = CARS.map((c, i) => i).filter((i) => i !== world.carIndex);
  for (let i = aiDefs.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random.next() * (i + 1));
    [aiDefs[i], aiDefs[j]] = [aiDefs[j], aiDefs[i]];
  }
  world.cars.push(createCar(CARS[world.carIndex], track, 0, true));
  aiDefs.forEach((defIndex, k) => {
    world.cars.push(createCar(CARS[defIndex], track, k + 1, false));
    world.ais.push(createAi(AI_SKILLS[k], (k - 1) * 22, random.next.bind(random)));
  });
}

export function resetWorld(world) {
  resetCars(world);
  world.phase = PHASE_COUNTDOWN;
  world.countdown = COUNTDOWN_SECONDS;
  world.raceTime = 0;
  world.finishWait = 0;
  world.lapFlash = 0;
  world.message = '';
  world.messageTimer = 0;
  world.skidMarks = [];
  world.particles = [];
  world.shake = 0;
  decorate(world);
}

/** Total progress: the continuous distance along the track. */
export function totalProgress(world, car) {
  return car.distance;
}

/** The running order, best first: finished cars by time, the rest by progress. */
export function standings(world) {
  return [...world.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return totalProgress(world, b) - totalProgress(world, a);
  });
}

/** The player's position, 1-based. */
export function playerPosition(world) {
  return standings(world).indexOf(world.cars[0]) + 1;
}

function addParticles(world, car, kind, count) {
  for (let i = 0; i < count; i += 1) {
    if (world.particles.length >= MAX_PARTICLES) return;
    const life = 0.5 + world.random.next() * 0.5;
    const back = car.angle + Math.PI + (world.random.next() - 0.5) * 0.9;
    world.particles.push({
      x: car.x - Math.cos(car.angle) * 14,
      y: car.y - Math.sin(car.angle) * 14,
      vx: Math.cos(back) * 40 + (world.random.next() - 0.5) * 50,
      vy: Math.sin(back) * 40 + (world.random.next() - 0.5) * 50,
      life,
      maxLife: life,
      size: 5 + world.random.next() * 8,
      kind,
    });
  }
}

function addSkid(world, car) {
  world.skidMarks.push({
    x: car.x - Math.cos(car.angle) * 12,
    y: car.y - Math.sin(car.angle) * 12,
    angle: car.angle,
    life: 4,
  });
  if (world.skidMarks.length > MAX_SKID_MARKS) world.skidMarks.shift();
}

/**
 * One fixed step. `drive` is the player's input; `autopilot` drives the
 * player car when set (the staged screenshots). Returns an event bitmask.
 */
export function stepWorld(world, drive, autopilot, dt) {
  let events = 0;
  const player = world.cars[0];

  if (world.phase === PHASE_COUNTDOWN) {
    world.countdown -= dt;
    if (world.countdown <= 0) {
      world.phase = PHASE_RACING;
      world.message = 'GO!';
      world.messageTimer = 1.1;
    }
  } else if (world.phase === PHASE_RACING) {
    world.raceTime += dt;
    // The race ends shortly after the player finishes, once the field sorts
    // itself out behind them.
    if (player.finished) {
      world.finishWait += dt;
      if (world.finishWait > FINISH_WAIT_SECONDS) world.phase = PHASE_FINISHED;
    }
  }
  world.lapFlash = Math.max(0, world.lapFlash - dt);
  world.messageTimer = Math.max(0, world.messageTimer - dt);
  world.shake = Math.max(0, world.shake - dt * 3);

  const locked = world.phase === PHASE_COUNTDOWN;
  const playerProgress = totalProgress(world, player);

  for (let i = 0; i < world.cars.length; i += 1) {
    const car = world.cars[i];
    let input;
    if (i === 0) {
      input = autopilot ? driveAi(autopilot, car, world.track, dt, playerProgress, car.def.topSpeed) : drive;
    } else {
      input = driveAi(world.ais[i - 1], car, world.track, dt, playerProgress, car.def.topSpeed);
    }
    const { scraping } = stepCar(car, input, world.track, dt, locked);
    if (scraping) {
      events |= EVENT_SCRAPE;
      if (car.isPlayer) {
        world.shake = Math.min(0.5, world.shake + 0.35);
        addParticles(world, car, 'spark', 2);
      }
    }
    if (car.drifting) {
      addSkid(world, car);
      if (world.random.next() < 0.5) addParticles(world, car, 'smoke', 1);
    } else if (car.offTrack && Math.abs(car.speed) > 120 && world.random.next() < 0.4) {
      addParticles(world, car, 'dust', 1);
    }

    // Lap counting on the continuous distance: a lap is done when the car
    // has covered the next whole multiple of the track length. Driving
    // backwards over the line only takes distance away, so the lap still
    // needs the full loop before it counts.
    const L = world.track.length;
    if (!car.finished && car.distance >= car.lap * L) {
      const lapTime = world.raceTime - car.lapStart;
      car.lapTimes.push(lapTime);
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStart = world.raceTime;
      car.lap += 1;
      if (car.lap > RACE_LAPS) {
        car.finished = true;
        car.finishTime = world.raceTime;
        if (car.isPlayer) {
          events |= EVENT_FINISH;
          world.message = 'FINISH!';
          world.messageTimer = 2.5;
          world.finishWait = 0;
        }
      } else if (car.isPlayer) {
        events |= EVENT_LAP;
        world.lapFlash = 1.4;
        world.message = car.lap === RACE_LAPS ? 'FINAL LAP' : `LAP ${car.lap}`;
        world.messageTimer = 1.6;
      }
    }
  }

  // The cars cannot occupy the same asphalt.
  for (let i = 0; i < world.cars.length; i += 1) {
    for (let j = i + 1; j < world.cars.length; j += 1) {
      separateCars(world.cars[i], world.cars[j]);
    }
  }

  // Age the marks and the smoke.
  for (let i = world.skidMarks.length - 1; i >= 0; i -= 1) {
    world.skidMarks[i].life -= dt;
    if (world.skidMarks[i].life <= 0) world.skidMarks.splice(i, 1);
  }
  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const p = world.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) world.particles.splice(i, 1);
  }
  return events;
}
