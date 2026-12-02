// Ember Circuit — every tuning number, track shape and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size. World units are the same
// as playfield pixels: a track is a few thousand units across and the camera
// follows the player's car around it.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Laps in a race. */
export const RACE_LAPS = 3;

/** Half the drivable width of the asphalt, in world units. */
export const TRACK_HALF_WIDTH = 56;

/** How far past the asphalt a car may run before the wall pushes it back. */
export const RUNOFF = 26;

/** Display speed: world units per second times this reads as km/h. */
export const KMH = 0.55;

// Three original tracks, each a closed loop of control points the spline runs
// through. Ember Loop is fast and flowing, Serpent Pass snakes, Cinder
// Hairpins is tight and technical.
export const TRACKS = [
  {
    name: 'Ember Loop',
    blurb: 'Fast and flowing, one hairpin sting in the tail.',
    points: [
      [420, 640], [700, 420], [1150, 360], [1650, 380], [2050, 520],
      [2220, 820], [2080, 1150], [1650, 1330], [1250, 1300], [1080, 1120],
      [880, 1300], [520, 1180], [360, 880],
    ],
  },
  {
    name: 'Serpent Pass',
    blurb: 'S-curves all the way down, then all the way back.',
    points: [
      [400, 500], [700, 400], [1000, 520], [1250, 700], [1500, 560],
      [1800, 420], [2100, 500], [2200, 800], [1950, 1050], [1600, 950],
      [1300, 1150], [1000, 1000], [700, 1200], [420, 1000], [330, 750],
    ],
  },
  {
    name: 'Cinder Hairpins',
    blurb: 'Tight and technical: brake late, live with it.',
    points: [
      [500, 450], [900, 380], [1400, 380], [1800, 420], [2100, 600],
      [2150, 900], [1900, 1100], [1750, 900], [1500, 1050], [1250, 850],
      [1000, 1100], [750, 900], [500, 1050], [380, 750],
    ],
  },
];

// Four original cars. Each plays differently: Falcon is fastest but loose,
// Badger grips, Mule punches out of corners, Comet sits in the middle.
export const CARS = [
  {
    name: 'Comet', driver: 'You', color: '#e5484d', dark: '#8f1d20',
    topSpeed: 520, accel: 340, grip: 6.5, steer: 2.6, blurb: 'Balanced all-rounder.',
  },
  {
    name: 'Badger', driver: 'Rook', color: '#46a758', dark: '#1f5c2e',
    topSpeed: 480, accel: 380, grip: 8.5, steer: 2.9, blurb: 'Grips like it means it.',
  },
  {
    name: 'Falcon', driver: 'Pip', color: '#3e8ef7', dark: '#174a94',
    topSpeed: 580, accel: 300, grip: 5.0, steer: 2.4, blurb: 'Fastest, loosest.',
  },
  {
    name: 'Mule', driver: 'Sable', color: '#f5b83d', dark: '#8a5f08',
    topSpeed: 460, accel: 430, grip: 7.0, steer: 2.7, blurb: 'Punches out of corners.',
  },
];

export const PALETTE = {
  backdrop: '#10131a',
  grass: '#2c4a26',
  grassDark: '#24401f',
  grassLight: '#33542c',
  asphalt: '#3a3f47',
  asphaltEdge: '#e8e8e8',
  curbRed: '#d43d2a',
  curbWhite: '#f2f0e6',
  dirt: '#6b5233',
  panel: '#1d222d',
  panelEdge: '#39415a',
  text: '#eef1f5',
  muted: '#9aa3b5',
  gold: '#f2c94c',
  checkerA: '#111111',
  checkerB: '#f5f5f5',
  smoke: '#c9c9c9',
  spark: '#ffd23d',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best results are kept between visits (this browser only). */
export const BEST_KEY = 'ember-circuit.best';
