// Ember Circuit — the track. A closed Catmull-Rom spline through the control
// points is sampled into a dense centreline; everything else (progress, lap
// counting, off-track checks, the racing line, the minimap) reads off it.

import { TRACK_HALF_WIDTH } from './config.js';

/** Samples per spline segment: dense enough that the centreline looks smooth. */
const SAMPLES_PER_SEGMENT = 48;

/** How far ahead and behind the last known sample the nearest-point search looks. */
const SEARCH_WINDOW = 60;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Build a track from its control points: samples, length, bounds, curvature. */
export function buildTrack(points) {
  const count = points.length;
  const samples = [];
  for (let i = 0; i < count; i += 1) {
    const p0 = points[(i - 1 + count) % count];
    const p1 = points[i];
    const p2 = points[(i + 1) % count];
    const p3 = points[(i + 2) % count];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j += 1) {
      samples.push(catmullRom(p0, p1, p2, p3, j / SAMPLES_PER_SEGMENT));
    }
  }
  const n = samples.length;
  const dist = new Float64Array(n + 1);
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const [x, y] = samples[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    const [nx, ny] = samples[(i + 1) % n];
    dist[i + 1] = dist[i] + Math.hypot(nx - x, ny - y);
  }
  const length = dist[n];
  // Curvature at each sample: the turn of the centreline over a short window,
  // as radians per unit — the AI brakes on it, the renderer paints curbs on it.
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = samples[(i - 6 + n) % n];
    const b = samples[i];
    const c = samples[(i + 6) % n];
    const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const ang2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let turn = ang2 - ang1;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    curvature[i] = Math.abs(turn) / Math.max(1, dist[Math.min(i + 6, n)] - dist[Math.max(i - 6, 0)]);
  }
  return {
    samples, count: n, length, dist, curvature,
    halfWidth: TRACK_HALF_WIDTH,
    bounds: { minX, maxX, minY, maxY },
  };
}

/** The centreline sample nearest (x, y), searching around `hint` first. */
export function nearestSample(track, x, y, hint) {
  const n = track.count;
  let best = hint | 0;
  let bestD = Infinity;
  const scan = (i) => {
    const s = track.samples[((i % n) + n) % n];
    const d = (s[0] - x) * (s[0] - x) + (s[1] - y) * (s[1] - y);
    if (d < bestD) { bestD = d; best = ((i % n) + n) % n; }
  };
  for (let i = hint - SEARCH_WINDOW; i <= hint + SEARCH_WINDOW; i += 1) scan(i);
  // If the hint was stale (a teleport, a fresh start), fall back to a full scan.
  if (bestD > (TRACK_HALF_WIDTH + 200) * (TRACK_HALF_WIDTH + 200)) {
    for (let i = 0; i < n; i += 4) scan(i);
    for (let i = best - 4; i <= best + 4; i += 1) scan(i);
  }
  return { index: best, distance: Math.sqrt(bestD) };
}

/** Distance along the track of a sample index. */
export function distanceAt(track, index) {
  return track.dist[((index % track.count) + track.count) % track.count];
}

/** The centreline point `ahead` units past distance `s`, and the direction there. */
export function pointAhead(track, s, ahead) {
  const n = track.count;
  const target = (((s + ahead) % track.length) + track.length) % track.length;
  let lo = 0; let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track.dist[mid] < target) lo = mid + 1; else hi = mid;
  }
  const i = Math.max(0, lo - 1);
  const j = (i + 1) % n;
  const segLen = Math.max(1, track.dist[i + 1] - track.dist[i]);
  const t = Math.min(1, Math.max(0, (target - track.dist[i]) / segLen));
  const a = track.samples[i]; const b = track.samples[j];
  return {
    x: a[0] + (b[0] - a[0]) * t,
    y: a[1] + (b[1] - a[1]) * t,
    angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
    index: i,
    curvature: track.curvature[i],
  };
}

/** Direction of the centreline at sample `index`. */
export function directionAt(track, index) {
  const n = track.count;
  const a = track.samples[((index - 2 % n) + n) % n];
  const b = track.samples[(index + 2) % n];
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}
