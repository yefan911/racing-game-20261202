// Ember Circuit — keyboard and mouse. The loop reads the held keys every frame
// for driving and takes one-shot actions (confirm, pause, restart, mute) off a
// queue, so a key pressed between frames still lands exactly once.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;
export const ACTION_LEFT = 16;
export const ACTION_RIGHT = 32;
export const ACTION_UP = 64;
export const ACTION_DOWN = 128;

const KEY_ACTIONS = {
  Enter: ACTION_CONFIRM,
  Space: ACTION_CONFIRM,
  KeyP: ACTION_PAUSE,
  Escape: ACTION_PAUSE,
  KeyR: ACTION_RESTART,
  KeyM: ACTION_MUTE,
  ArrowLeft: ACTION_LEFT,
  KeyA: ACTION_LEFT,
  ArrowRight: ACTION_RIGHT,
  KeyD: ACTION_RIGHT,
  ArrowUp: ACTION_UP,
  KeyW: ACTION_UP,
  ArrowDown: ACTION_DOWN,
  KeyS: ACTION_DOWN,
};

/** Keys that drive: arrows and WASD, held down. Space is the handbrake. */
const DRIVE_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space',
]);

export function createInput(canvas) {
  const held = new Set();
  let queued = 0;
  let click = null;

  function onKeyDown(event) {
    if (DRIVE_KEYS.has(event.code) || event.code === 'Space') event.preventDefault();
    if (!event.repeat) {
      const action = KEY_ACTIONS[event.code];
      if (action !== undefined) queued |= action;
    }
    held.add(event.code);
  }
  function onKeyUp(event) {
    held.delete(event.code);
  }
  function onPointerDown(event) {
    const rect = canvas.getBoundingClientRect();
    click = {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);

  return {
    /** The driving input for this frame: throttle, brake, steer, handbrake. */
    drive() {
      const up = held.has('ArrowUp') || held.has('KeyW');
      const down = held.has('ArrowDown') || held.has('KeyS');
      const left = held.has('ArrowLeft') || held.has('KeyA');
      const right = held.has('ArrowRight') || held.has('KeyD');
      return {
        throttle: up ? 1 : 0,
        brake: down ? 1 : 0,
        steer: (left ? -1 : 0) + (right ? 1 : 0),
        drift: held.has('Space'),
      };
    },
    /** One-shot actions since the last call; the queue empties as it is read. */
    takeActions() {
      const actions = queued;
      queued = 0;
      return actions;
    },
    /** The last pointer click in canvas pixels, if one arrived since the call. */
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
  };
}
