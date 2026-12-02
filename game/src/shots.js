// The screenshot scenes behind ?shot=start|play|end. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by the
// same AI that drives the opponents, so the frame is what a short race really
// looks like and the same seed always gives the same frame.
import { STEP } from './config.js';
import { createAi } from './ai.js';
import { PHASE_FINISHED, stepWorld } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 2;
const PLAY_SECONDS = 30;
const END_LIMIT_SECONDS = 600;
const IDLE_DRIVE = { throttle: 0, brake: 0, steer: 0, drift: false };

/**
 * Set `world` to the named scene (start, play or end; any other name is start)
 * and return the screen to draw over it.
 */
export function stageShot(name, world) {
  if (name !== 'play' && name !== 'end') {
    // The title: the grid at the start line, the lights about to go out.
    for (let index = 0; index < START_SECONDS / STEP; index += 1) {
      stepWorld(world, IDLE_DRIVE, null, STEP);
    }
    return { screen: SCREEN_TITLE };
  }
  // The autopilot drives the player's car like a skilled rival would.
  const autopilot = createAi(0.97, 0, world.random.next.bind(world.random));
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  for (let index = 0; index < limit / STEP; index += 1) {
    stepWorld(world, IDLE_DRIVE, autopilot, STEP);
    if (world.phase === PHASE_FINISHED) break;
  }
  const over = world.phase === PHASE_FINISHED;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY };
}
