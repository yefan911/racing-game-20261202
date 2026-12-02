// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens: title,
// play, paused and results.
//
// ?seed=N fixes the trackside dressing and the AI quirks. ?shot=start|play|end
// (with &seed=N) stages that scene instead of running the loop, paints it
// twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, CARS, STEP, TRACKS } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_FINISH, EVENT_LAP, PHASE_FINISHED, PHASE_RACING, resetWorld, stepWorld } from './world.js';
import {
  ACTION_CONFIRM, ACTION_DOWN, ACTION_LEFT, ACTION_MUTE,
  ACTION_PAUSE, ACTION_RESTART, ACTION_RIGHT, ACTION_UP, createInput,
} from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const trackParam = Number.parseInt(params.get('track') ?? '', 10);
const carParam = Number.parseInt(params.get('car') ?? '', 10);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(
  createRandom(seed),
  Number.isInteger(trackParam) && trackParam >= 0 && trackParam < TRACKS.length ? trackParam : 0,
  Number.isInteger(carParam) && carParam >= 0 && carParam < CARS.length ? carParam : 0,
);
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') || {};
  } catch {
    return {};
  }
}

function saveBest(best) {
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify(best));
  } catch {
    // Storage can be off (private windows): bests then last this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  // A handle for the play-test: the world and the staged screen, read-only.
  window.__ember = { world, screen: scene.screen };
  let painted = 0;
  function paint() {
    renderer.draw({
      world, screen: scene.screen,
      trackIndex: world.trackIndex, carIndex: world.carIndex,
      best: readBest(), muted: false,
    });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  // A handle for the play-test: the world, the screen, the picks, the start.
  window.__ember = {
    world,
    getScreen: () => screen,
    getTrack: () => trackIndex,
    getCar: () => carIndex,
    start: startRace,
  };
  let screen = SCREEN_TITLE;
  let best = readBest();
  let trackIndex = world.trackIndex;
  let carIndex = world.carIndex;
  let accumulator = 0;
  let last = performance.now();
  let lastCountdown = world.countdown;

  // Screen readers (and anyone watching the page's text) hear the screen changes and each lap.
  function announce(message) {
    status.textContent = message;
  }

  function applySelection() {
    if (trackIndex !== world.trackIndex || carIndex !== world.carIndex) {
      world.trackIndex = trackIndex;
      world.carIndex = carIndex;
      // A new track means a new world: rebuild it on the fresh spline.
      const fresh = createWorld(createRandom(seed), trackIndex, carIndex);
      Object.assign(world, fresh);
      lastCountdown = world.countdown;
    }
  }

  function startRace() {
    applySelection();
    resetWorld(world);
    accumulator = 0;
    lastCountdown = world.countdown;
    screen = SCREEN_PLAY;
    audio.unlock();
    audio.countdown(false);
    announce(`Racing on ${TRACKS[trackIndex].name}. Three laps.`);
  }

  function recordFinish() {
    const player = world.cars[0];
    if (!player.finished) return;
    const total = player.finishTime;
    const lap = player.bestLap;
    const prev = best[trackIndex];
    if (!prev || total < prev.total || lap < prev.lap) {
      best[trackIndex] = {
        total: prev ? Math.min(prev.total, total) : total,
        lap: prev ? Math.min(prev.lap, lap) : lap,
      };
      saveBest(best);
    }
    audio.finish();
    announce(`Finished. ${player.def.driver} takes the flag.`);
  }

  function endRace() {
    screen = SCREEN_OVER;
    announce(`Finished. ${world.cars[0].def.driver} takes the flag.`);
  }

  function backToTitle() {
    applySelection();
    resetWorld(world);
    screen = SCREEN_TITLE;
    announce('Ember Circuit. Pick a track and a car.');
  }

  function handleTitleClick(click) {
    if (!click) return;
    const logical = renderer.toLogical(click.x, click.y);
    const { start, tracks, cars } = renderer.buttons;
    if (start && logical.x >= start.x && logical.x <= start.x + start.w && logical.y >= start.y && logical.y <= start.y + start.h) {
      startRace();
      return;
    }
    for (const rect of tracks || []) {
      if (logical.x >= rect.x && logical.x <= rect.x + rect.w && logical.y >= rect.y && logical.y <= rect.y + rect.h) {
        trackIndex = rect.index;
        return;
      }
    }
    for (const rect of cars || []) {
      if (logical.x >= rect.x && logical.x <= rect.x + rect.w && logical.y >= rect.y && logical.y <= rect.y + rect.h) {
        carIndex = rect.index;
      }
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE) {
      handleTitleClick(click);
      if (actions & ACTION_LEFT) trackIndex = (trackIndex + TRACKS.length - 1) % TRACKS.length;
      if (actions & ACTION_RIGHT) trackIndex = (trackIndex + 1) % TRACKS.length;
      if (actions & ACTION_UP) carIndex = (carIndex + CARS.length - 1) % CARS.length;
      if (actions & ACTION_DOWN) carIndex = (carIndex + 1) % CARS.length;
      if (actions & ACTION_CONFIRM) startRace();
      return;
    }
    if (screen === SCREEN_OVER) {
      if (actions & ACTION_RESTART) startRace();
      else if (actions & ACTION_CONFIRM) backToTitle();
      return;
    }
    if (actions & ACTION_RESTART) {
      startRace();
      return;
    }
    if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Racing.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      applySelection();
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    const events = stepWorld(world, input.drive(), null, STEP);
    // The countdown beeps once per light.
    const wholeBefore = Math.ceil(lastCountdown);
    const wholeAfter = Math.ceil(world.countdown);
    if (world.phase === PHASE_RACING && lastCountdown > 0) audio.countdown(true);
    else if (wholeAfter < wholeBefore && world.countdown > 0) audio.countdown(false);
    lastCountdown = world.countdown;
    if (events & EVENT_LAP) {
      audio.lap();
      announce(`Lap ${world.cars[0].lap} of 3.`);
    }
    // The player takes the flag, the fanfare plays, and the race runs on
    // behind them until the field sorts itself out — then the results show.
    if (events & EVENT_FINISH) recordFinish();
    if (world.phase === PHASE_FINISHED && screen === SCREEN_PLAY) endRace();
    const player = world.cars[0];
    audio.engine(Math.min(1, Math.abs(player.speed) / 580), player.drifting ? 0.8 : player.scraping ? 0.4 : 0);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw({
      world, screen, trackIndex, carIndex, best, muted: audio.muted,
    });
  }

  // Leaving the tab pauses a running race rather than letting cars run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Ember Circuit. Pick a track and a car, then start the race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
